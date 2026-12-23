/**
 * The window's state: what it has open and what it shows. There's one per window, so nothing assumes a single
 * window (M01, decision 10).
 *
 * Each open document has a tab (TAB), which keeps it for as long as it's open: a link opens its document in a tab of
 * its own, or switches to the tab that has it (TAB-5.1). The window remembers what it showed, for **Back** and
 * **Forward** (TAB-5). It has at most one folder open (FILE-4.1), whose tree the sidebar shows (TREE).
 *
 * What it has open is its session (HOME-3), which it saves as it changes and brings back at startup, and each folder
 * keeps its own, brought back as the folder opens again.
 */
import type { Target } from '../document/addresses.ts';
import { prepareImages } from '../document/images.ts';
import type { Place } from '../document/place.ts';
import { RenderReplaced, renderInWorker } from '../document/render-client.ts';
import {
    allowImages,
    assetUrl,
    closeFolder,
    confirmOpenFolder,
    folderSession,
    openFolder,
    saveSession,
    type SavedTab,
    type Session,
    stopFolderScan,
    type FolderChanged,
    type FolderScan,
    type Found,
    inspectPaths,
    isReadError,
    type PathKind,
    noteRecentFiles,
    openLink,
    readDocument,
    revealPath,
    unwatchDocument,
    watchDocument,
    type DocumentChanged,
    type ImageAccess,
    type Theme,
    type WebImages,
    type Settings as Stored,
    type Width,
} from './core.ts';
import { Folder } from './folder.svelte.ts';
import { targetsOf, type SearchScope, type SearchTargets } from './search.svelte.ts';
import { candidate, type Candidate } from './quick-open.ts';
import { Settings } from './settings.svelte.ts';
import { namesOf, pathKey, withoutTrailing } from './tabs.ts';
import { documentsOf, type TreeRow } from './tree.ts';

/** A file over this many bytes is shown as plain text until the reader asks for it rendered (VIEW-7.4). */
export const RENDER_LIMIT = 1024 * 1024;

/** What the document area shows of a document. */
export type Shown =
    /** The rendered HTML, its images settled (`images.ts`), and whether it has images from the web (VIEW-4.2). */
    | { kind: 'rendered'; html: string; hasWebImages: boolean }
    | { kind: 'empty' }
    /** Nothing, since the file is too large to read (VIEW-7.6): its size in bytes. */
    | { kind: 'tooLarge'; size: number }
    /** The source as text: too large to render quickly (VIEW-7.4), or rendering failed (APP-4.2). */
    | { kind: 'plain'; text: string; reason: 'tooLarge' }
    | { kind: 'plain'; text: string; reason: 'failed'; error: string };

/** What to show now, and what to show in its place once its images are settled, when that's taking long. */
interface Prepared {
    shown: Shown;
    later?: Promise<Shown> | undefined;
}

export class OpenDocument {
    readonly path: string;
    readonly name: string;
    /** Nothing until the first read and render are done. */
    shown = $state<Shown>();
    notUtf8 = $state(false);
    /** The file was deleted or moved, and the last content stays on screen (FILE-6.3). */
    deleted = $state(false);
    /** Why the last read failed, with the content before it kept (VIEW-7.5). */
    readError = $state<string>();
    /** It's being read, so what's shown may be about to change. */
    reading = $state(false);
    /** The reader asked to render a file over the limit, which holds for as long as it's open. */
    renderAnyway = $state(false);
    /** The reader chose **Load Images**, which holds for as long as it's open, reloads included (VIEW-4.3). */
    loadWebImages = $state(false);
    /**
     * Where to scroll to: a heading, by its id, or the top for none; or a place the reader left, or the top for none.
     * The document view scrolls there once the document is shown, then clears it. A new object each time, so going
     * to the same heading again scrolls again.
     */
    scrollTo = $state<{ id: string | undefined } | { place: Place | undefined }>();

    /** Counts reads, so an older one finishing late never replaces a newer one. */
    #version = 0;
    #text: string | undefined;
    /** The file's size in bytes, as last read. */
    #size = 0;
    /** The renderer's HTML before its images were settled, so they can be settled again without rendering. */
    #rendered: { html: string; hasWebImages: boolean } | undefined;
    /**
     * Counts settlings of the images, so an older one finishing late never replaces a newer one or a newer render.
     * It's apart from the reads' count, so settling the images again never cancels a reload.
     */
    #settling = 0;
    /** What the core last said of its images on disk (`images.ts`). */
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing shows it
    readonly #images = new Map<string, ImageAccess>();
    /** The newest read, while it's under way and after. */
    #loading: Promise<void> = Promise.resolve();
    readonly #settings: Settings;

    constructor(path: string, settings: Settings = new Settings()) {
        this.path = path;
        this.name = namesOf(path).at(-1) ?? path;
        this.#settings = settings;
    }

    /** Whether this document's web images load: as the setting says, or as the reader chose for it (VIEW-4). */
    get webImagesLoad(): boolean {
        return this.#settings.webImages === 'always' || (this.#settings.webImages === 'ask' && this.loadWebImages);
    }

    /** Whether the web images bar shows (VIEW-4.2). */
    get asksAboutWebImages(): boolean {
        return (
            this.shown?.kind === 'rendered' &&
            this.shown.hasWebImages &&
            this.#settings.webImages === 'ask' &&
            !this.loadWebImages
        );
    }

    goToHeading(id: string | undefined): void {
        this.scrollTo = { id };
    }

    /** Returns to a place the reader left, or the top for none (TAB-5.3). */
    goToPlace(place: Place | undefined): void {
        this.scrollTo = { place };
    }

    /** **Load Images**: this document's web images load while it's open (VIEW-4.3). */
    async showWebImages(): Promise<void> {
        this.loadWebImages = true;
        await this.settleImages();
    }

    /**
     * Settles the images again, after what may load changed, without rendering again. A read or render still
     * running settles them itself when it finishes (`#show`).
     */
    async settleImages(): Promise<void> {
        const rendered = this.#rendered;
        if (!rendered || this.shown?.kind !== 'rendered') return;
        const [version, settling] = [this.#version, ++this.#settling];
        const prepared = await this.#prepare(rendered);
        if (version === this.#version && settling === this.#settling) this.#present(prepared);
    }

    /** Reads the file and shows it. With `reload`, a file caught mid-save is read again (VIEW-5.5). */
    load(reload: boolean): Promise<void> {
        this.#loading = this.#load(reload);
        return this.#loading;
    }

    async #load(reload: boolean): Promise<void> {
        const version = ++this.#version;
        this.reading = true;
        try {
            const { text, size, notUtf8 } = await readDocument(this.path, reload);
            if (version !== this.#version) return;
            this.#text = text;
            this.#size = size;
            this.notUtf8 = notUtf8;
            this.deleted = false;
            this.readError = undefined;
            await this.#show(version, text, size);
        } catch (error) {
            if (version !== this.#version) return;
            if (isReadError(error) && error.kind === 'notFound') this.markDeleted();
            else if (isReadError(error) && error.kind === 'tooLarge') this.#tooLarge(error.size);
            else {
                this.deleted = false;
                this.readError = isReadError(error) && error.kind === 'unreadable' ? error.message : String(error);
            }
        } finally {
            if (version === this.#version) this.reading = false;
        }
    }

    /**
     * The file was deleted or moved: what's shown stays, under a banner (FILE-6.3). A read still running is
     * outdated by it, so it can't clear the banner when it finishes.
     */
    markDeleted(): void {
        this.#version++;
        this.reading = false;
        this.deleted = true;
        this.readError = undefined;
    }

    /** The file is too large to read, so nothing of it is shown, what was shown before included (VIEW-7.6). */
    #tooLarge(size: number): void {
        this.#text = undefined;
        this.#rendered = undefined;
        this.notUtf8 = false;
        this.deleted = false;
        this.readError = undefined;
        // A settling of the previous HTML that's still running is outdated by this.
        this.#settling++;
        this.shown = { kind: 'tooLarge', size };
    }

    /** **Render Anyway** (VIEW-7.4). A read under way shows what it reads rendered, which is newer than what's here. */
    async showAnyway(): Promise<void> {
        this.renderAnyway = true;
        while (this.reading) await this.#loading;
        const waiting = this.shown?.kind === 'plain' && this.shown.reason === 'tooLarge';
        if (waiting && this.#text !== undefined) await this.#show(++this.#version, this.#text, this.#size);
    }

    async #show(version: number, text: string, size: number): Promise<void> {
        let prepared: Prepared;
        if (text === '') prepared = { shown: { kind: 'empty' } };
        else if (size > RENDER_LIMIT && !this.renderAnyway)
            prepared = { shown: { kind: 'plain', text, reason: 'tooLarge' } };
        else {
            try {
                // Render Anyway renders in a worker of its own, so it never holds up another tab's render.
                const rendered = await renderInWorker(text, { document: this, large: size > RENDER_LIMIT });
                if (version !== this.#version) return;
                this.#rendered = { html: rendered.html, hasWebImages: rendered.hasWebImages };
                // What may load can change while the images are settled (Load Images, say), so they're settled
                // again until it holds still.
                let loads: boolean;
                do {
                    loads = this.webImagesLoad;
                    prepared = await this.#prepare(this.#rendered);
                } while (loads !== this.webImagesLoad && version === this.#version);
            } catch (error) {
                // A newer render of this document took its place, and shows instead.
                if (error instanceof RenderReplaced) return;
                prepared = { shown: { kind: 'plain', text, reason: 'failed', error: String(error) } };
            }
        }
        if (version !== this.#version) return;
        // A settling of the previous HTML that's still running is outdated by this.
        this.#settling++;
        this.#present(prepared);
        // With what's shown, so the two are seen to change at once.
        this.reading = false;
    }

    async #prepare({ html, hasWebImages }: { html: string; hasWebImages: boolean }): Promise<Prepared> {
        const settled = await prepareImages(html, {
            documentPath: this.path,
            loadWebImages: this.webImagesLoad,
            allowImages,
            assetUrl,
            known: this.#images,
        });
        const shown = (html: string): Shown => ({ kind: 'rendered', html, hasWebImages });
        const now = shown(settled.html);
        // If the core can't say, the placeholders stay.
        return { shown: now, later: settled.later?.then(shown, () => now) };
    }

    /** Shows what was prepared, and again with all its images once the core has answered, if nothing's newer by then. */
    #present({ shown, later }: Prepared): void {
        this.shown = shown;
        const settling = this.#settling;
        void later?.then((settled) => {
            if (settling === this.#settling) this.shown = settled;
        });
    }
}

/** A tab: its document, whether it's pinned, and the reader's place while another tab is shown. */
export class Tab {
    /** A tab keeps its document for as long as it's open (TAB-5.1). */
    readonly document: OpenDocument;
    pinned = $state(false);
    /** Another object each time its file changes on disk, so its search is kept up to date (SRCH-2.7). */
    revision = $state.raw<object>({});
    /** Where the reader left it, so switching back returns there (TAB-1.3). */
    place: Place | undefined;
    /** Its file changed while another tab was shown, so it reloads when it's shown (VIEW-5.4). */
    stale = false;
    /**
     * It isn't watched yet, since the drive or share its file is on couldn't be reached as its session came back. It's
     * watched once its file can be read (HOME-3.2).
     */
    unwatched = false;
    /**
     * Its watching while it's being set up, for a tab brought back with a session. It's read only after, so a
     * save in between isn't missed (FILE-6.1).
     */
    watching: Promise<void> | undefined;

    constructor(document: OpenDocument, pinned = false) {
        this.document = document;
        this.pinned = pinned;
    }
}

/** The document view shown, which says where the reader is in its document. */
export interface Reader {
    document: OpenDocument;
    place: () => Place | undefined;
}

/** A closed tab, for **Reopen Closed Tab** (TAB-4.3). */
interface ClosedTab {
    path: string;
    pinned: boolean;
    /** Its place in the tab order when it closed. */
    index: number;
    place: Place | undefined;
}

/** Where the page's own storage keeps the session of a window opened for a document, for **Reload Window**. */
const ALONE = 'alone';

/** How many closed tabs can be reopened (TAB-4.3). */
export const CLOSED_TABS = 20;

/** Something the window showed, for **Back** and **Forward** (TAB-5): a document, and the place it was left at. */
interface Visit {
    path: string;
    /** Where it was left, `null` for the top, or nothing if it was left before its view took over. */
    place: Place | null | undefined;
}

/** How many things shown the history keeps (TAB-5.4). */
export const HISTORY = 100;

/** How many documents shown lately Quick Open lists, besides the open ones (SRCH-3.2). */
export const SHOWN_LATELY = 20;

/** How a folder opens: asking first (the default), without asking to replace the one open, or brought back. */
export interface FolderOpening {
    /**
     * `ask` asks before replacing the open folder and before opening a very large one (FILE-3.3, FILE-5.3), as a drop
     * does. `replace` replaces the open folder without asking, as the menus, Home and a folder given at startup do
     * (FILE-3.3, HOME-3.3), and still asks about a very large one. `restore` asks nothing and leaves the folder's own session be, since the window's
     * session is bringing back its tabs (HOME-3.2).
     */
    how?: 'ask' | 'replace' | 'restore';
    /** The tree's folders to expand, by key, for a folder brought back (TREE-1.6). */
    expanded?: string[];
}

/** The notice for a path whose drive or share can't be reached now (HOME-3.2). */
function unreachable(path: string): string {
    return `Can't be reached right now: ${path}`;
}

/** How long a drive or share has to answer before the window goes on without it, in milliseconds (HOME-3.5). */
export const ANSWER_WAIT = 500;

/** Waits for an answer, but no longer than {@link ANSWER_WAIT}: past it, there's none yet. */
export async function inTime<T>(answer: Promise<T>): Promise<T | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), ANSWER_WAIT);
    });
    try {
        return await Promise.race([answer, late]);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * What each path is, each looked at on its own, so one on a share that doesn't answer holds up none of the others.
 * Nothing for one that hasn't answered in time, or that couldn't be looked at.
 */
function lookAt(paths: string[]): Promise<(PathKind | undefined)[]> {
    const look = async (path: string) => (await inspectPaths([path]))[0]?.kind;
    return Promise.all(paths.map((path) => inTime(look(path)).catch(() => undefined)));
}

/** Whether a path has a document's name (FILE-1.5), for one that can't be looked at yet. */
function namedAsDocument(path: string): boolean {
    return /\.(md|markdown)$/i.test(path);
}

/** Whether a place read from the session file is one the document view can return to. */
function isPlace(value: unknown): value is Place {
    if (typeof value !== 'object' || value === null) return false;
    const place = value as Record<string, unknown>;
    return (
        typeof place.line === 'number' &&
        typeof place.tag === 'string' &&
        typeof place.text === 'string' &&
        typeof place.offset === 'number' &&
        typeof place.height === 'number'
    );
}

export class WindowState {
    readonly settings: Settings;
    /** The tabs in order: the pinned ones first, then the rest, which is also Ctrl+Tab's order (TAB-4.2). */
    tabs = $state<Tab[]>([]);
    active = $state<Tab>();
    /** The folder open, if one is (FILE-4.1). */
    folder = $state<Folder>();
    /** The most recently closed tab last (TAB-4.3). */
    closed = $state.raw<ClosedTab[]>([]);
    /**
     * The window was opened for a document alone, while Arkdo was closed (HOME-3.3). Until a folder is opened in it,
     * its session isn't saved, so the last session stays what it was.
     */
    get alone(): boolean {
        return this.#alone;
    }
    set alone(alone: boolean) {
        this.#alone = alone;
        // What **Reload Window** would bring back goes with it.
        if (!alone) sessionStorage.removeItem(ALONE);
    }
    #alone = false;
    /** A one-line message about something that couldn't be opened (FILE-1.5). */
    notice = $state<string>();
    /** Where the link under the pointer goes, for the status bar (APP-2.4). */
    hoveredLink = $state<string>();
    /** Where the link a context menu was opened on goes, for **Copy Link** (VIEW-6.4). */
    menuLink: string | undefined;
    /** The source of the diagram a context menu was opened on, for **Copy Source** (DIAG-4.3). */
    menuDiagram: string | undefined;
    /** The tab a context menu was opened on, for the tab menu's items (TAB-3). */
    menuTab: Tab | undefined;
    /** The tree's row a context menu was opened on, for its items (TREE-2.5). */
    menuRow: TreeRow | undefined;
    /**
     * Asks the document view for the reader's place in its document. The view sets it while it's mounted, so for a
     * moment after a switch it's still the last tab's view, whose place isn't the tab's shown.
     */
    reader: Reader | undefined;

    /** Counts calls to `open` and links followed, so one finishing late leaves a newer one's notice alone. */
    #opening = 0;
    /**
     * Counts what the user asked to be shown: something opened, a tab chosen, a session brought back. What arrives
     * late, from a slow disk or share, takes over only if nothing was asked for since (FILE-1.2, TAB-1.4).
     */
    #asked = 0;
    /** Counts the times the window started again, so what was still arriving before never arrives after (HOME-3.3). */
    #start = 0;
    /**
     * Numbers what the core is asked of the folder, each walk of it from scratch and each closing, so the core keeps to
     * the newest and its events about an older one are told apart. A folder can be walked again by itself, so this says
     * nothing of what was asked for, which `#folderTurn` does.
     */
    #folderOpening = 0;
    /**
     * Turns taken by `open`, `openFolder` and `closeFolder` as each is called, and the turn of the latest that asked
     * for a folder, or to close it, so a folder asked for later wins over one still being asked about. `open` looks at its paths before it knows whether one is a folder, so a folder it
     * finds opens only if no folder was asked for since it was called (FILE-4.1).
     */
    #turn = 0;
    #folderTurn = 0;

    /**
     * What the window showed, oldest first, for **Back** and **Forward** (TAB-5). It lasts while the window is open
     * and isn't saved (TAB-5.4). Each visit's place is noted as the window leaves it.
     */
    #history = $state.raw<Visit[]>([]);
    /** The visit shown, in the history. */
    #at = $state(-1);

    /**
     * The documents the window showed, the latest first and each once, for Quick Open (SRCH-3.2). Like the history, it
     * isn't saved, and a folder's documents leave it with the folder.
     */
    #shownLately = $state.raw<string[]>([]);

    /** Whether **Back** has somewhere to go (TAB-5.3). */
    canGoBack = $derived(this.#at > 0);
    /** Whether **Forward** has somewhere to go (TAB-5.3). */
    canGoForward = $derived(this.#at < this.#history.length - 1);

    /** The active tab's document. */
    document = $derived(this.active?.document);
    pinnedTabs = $derived(this.tabs.filter((tab) => tab.pinned));
    unpinnedTabs = $derived(this.tabs.filter((tab) => !tab.pinned));

    /**
     * The window's title (APP-2.1): the document and the folder when the document is in it, the document alone when
     * it isn't or no folder is open, and the folder alone with no tab.
     */
    title = $derived.by(() => {
        const document = this.document;
        const folder = this.folder;
        if (document && folder?.contains(document.path)) return `${document.name} — ${folder.name} — Arkdo`;
        if (document) return `${document.name} — Arkdo`;
        if (folder) return `${folder.name} — Arkdo`;
        return 'Arkdo';
    });

    constructor(settings: Settings = new Settings()) {
        this.settings = settings;
    }

    /**
     * Opens what the app was given: from the command line, the file dialog or a drop. Each document opens in a tab,
     * in order, and the last becomes active (TAB-1.4). If something else was opened or shown while these were looked
     * at, they open behind it, still in order, and leave a newer opening's notice alone. A folder opens as the folder (FILE-1.3, FILE-3.2),
     * but two or more open none of them (FILE-3.4). Anything else is refused with a notice (FILE-1.5).
     */
    async open(paths: string[], how: FolderOpening['how'] = 'ask'): Promise<void> {
        if (paths.length === 0) return;
        const opening = ++this.#opening;
        const asked = ++this.#asked;
        const turn = ++this.#turn;
        const start = this.#start;
        const inspected = await inspectPaths(paths);
        if (start !== this.#start) return;
        const latest = opening === this.#opening;
        const folders = inspected.filter(({ kind }) => kind === 'folder');
        if (latest) {
            const missing = inspected.find(({ kind }) => kind === 'missing');
            const unavailable = inspected.find(({ kind }) => kind === 'unavailable');
            if (folders.length > 1) this.notice = 'Only one folder can be open at a time.';
            else if (inspected.some(({ kind }) => kind === 'other')) {
                this.notice = 'Arkdo opens Markdown files (.md, .markdown)';
            } else if (missing) this.notice = `File not found: ${missing.path}`;
            else if (unavailable) this.notice = unreachable(unavailable.path);
            else this.notice = undefined;
        }
        const [folder] = folders;
        // The folder first, so its own session's tabs (HOME-3.4) come before these, and the folder it replaces closes
        // its tabs before these open.
        if (folder && folders.length === 1 && turn > this.#folderTurn) {
            this.#folderTurn = turn;
            await this.#openFolder(folder.path, asked, { how });
            if (start !== this.#start) return;
        }
        const activate = asked === this.#asked;
        const documents = inspected.filter(({ kind }) => kind === 'document').map(({ path }) => path);
        // Each way into here is one HOME-2.1 counts: from outside the app, Open File… or a drop.
        if (documents.length > 0) void noteRecentFiles(documents).catch(() => undefined);
        let at = this.#newTabIndex();
        const loads = inspected
            .filter(({ kind }) => kind === 'document')
            .map(({ path }) => {
                const opened = this.tabOf(path) === undefined;
                const load = this.#openDocumentAt(path, undefined, activate, at);
                if (opened) at++;
                return load;
            });
        await Promise.all(loads);
    }

    /**
     * Whether these paths, opened from outside while Arkdo is closed, open alone rather than in the last session
     * (HOME-3.3): there's a document among them, and no folder, which replaces the session's folder instead. One that
     * hasn't answered in time is told by its name.
     */
    async opensAlone(paths: string[]): Promise<boolean> {
        if (paths.length === 0) return false;
        const kinds = (await lookAt(paths)).map(
            (kind, index) => kind ?? (namedAsDocument(paths[index] ?? '') ? 'document' : 'folder'),
        );
        return kinds.includes('document') && !kinds.includes('folder');
    }

    /**
     * Empties the window to start again, once its session is saved: the folder, the tabs, the closed tabs and the
     * history go, and so does what was still opening or coming back. The window is `alone` from then on, so being
     * emptied isn't saved.
     */
    async startAgain(): Promise<void> {
        // The session is taken as it is now, and what was still arriving let go of at once, so none of it goes on
        // while the session is written.
        const saving = this.saveSession();
        this.#start++;
        this.#opening++;
        this.#asked++;
        this.#folderTurn = ++this.#turn;
        this.#arriving = 0;
        this.alone = true;
        await saving;
        // Letting go of a folder on a slow share can take a while, which nothing here needs.
        await inTime(this.closeFolder());
        this.#close(this.tabs, undefined, false);
        this.closed = [];
        this.#history = [];
        this.#at = -1;
        this.#shownLately = [];
        this.notice = undefined;
        // What it had was kept for Reload Window as it emptied. The last session has it.
        sessionStorage.removeItem(ALONE);
    }

    /**
     * Opens a folder (FILE-4). The folder already open stays as it is (FILE-4.3). Replacing another asks first
     * (FILE-3.3), and so does a drive's root or the home folder (FILE-5.3), unless `how` says otherwise. The old one's
     * session is saved, then its tabs close, pinned ones too (FILE-4.2). The new one brings back its own session, if
     * it has one (HOME-3.4), and is walked in the background (FILE-5.1).
     */
    async openFolder(path: string, opening: FolderOpening = {}): Promise<void> {
        this.#folderTurn = ++this.#turn;
        await this.#openFolder(path, ++this.#asked, opening);
    }

    /**
     * {@link openFolder}, as what was asked for `asked`th, so its own tabs come behind what was asked for since. One
     * brought back with a session doesn't wait for its walk to be set up (HOME-3.5).
     */
    async #openFolder(path: string, asked: number, { how = 'ask', expanded = [] }: FolderOpening = {}): Promise<void> {
        if (this.folder && withoutTrailing(pathKey(this.folder.path)) === withoutTrailing(pathKey(path))) {
            return;
        }
        const turn = this.#folderTurn;
        const go =
            how === 'restore' ||
            (await confirmOpenFolder(path, how === 'ask' ? this.folder?.path : undefined).catch((error: unknown) => {
                this.notice = `The folder couldn't be opened: ${String(error)}`;
                return false;
            }));
        if (!go || turn !== this.#folderTurn) return;
        const own = how === 'restore' ? null : await folderSession(path).catch(() => null);
        if (turn !== this.#folderTurn || !(await this.#leaveFolder(turn))) return;
        const folder = new Folder(path);
        folder.expandSaved(own?.expanded ?? expanded);
        this.folder = folder;
        // A folder brought back stays open even if it can't be read now, as when its share is offline, so it isn't
        // forgotten, and Rescan tries again (HOME-3.2).
        if (how === 'restore') {
            void this.#walk(folder).then(() => {
                // The core has it among the recent folders now, so its own session can be saved (HOME-3.4).
                if (this.folder === folder) this.#saved = undefined;
            });
            return;
        }
        // Until the core has it among the recent folders and its tabs are back, its session isn't saved, since it
        // would be saved half there (HOME-3.4).
        await this.#arrive(async () => {
            const walking = this.#walk(folder, true);
            if (own) {
                const kinds = await lookAt(own.tabs.map(({ path }) => path));
                if (this.folder === folder) this.#restoreTabs(own.tabs, kinds, own.active, asked);
            }
            await walking;
            // One that couldn't be read didn't open, so a window opened for a document is still that.
            if (this.folder === folder) this.alone = false;
        });
    }

    /**
     * Saves the open folder's session, then closes its tabs, pinned ones too (FILE-2.3, FILE-4.2), unless another
     * opening or closing of a folder was asked for after `turn`. Says whether it went ahead.
     */
    async #leaveFolder(turn: number): Promise<boolean> {
        if (!this.folder) return true;
        await this.saveSession();
        if (turn !== this.#folderTurn) return false;
        this.#closeTabsIn(this.folder);
        return true;
    }

    /**
     * Walks the folder from scratch, as a new opening in the core. A folder just chosen (`fresh`) that can't be read
     * isn't opened, and the core closes the one it had. Otherwise it stays, its walk stopped: on a **Rescan**, the core
     * keeps the opening before, and its watchers, so their events are taken again.
     */
    async #walk(folder: Folder, fresh = false): Promise<void> {
        const id = ++this.#folderOpening;
        const before = folder.id;
        folder.restart(id);
        try {
            const polling = await openFolder(folder.path, id);
            if (folder.id === id) folder.polling = polling;
        } catch (error) {
            // A folder replaced or closed since, or walked again, is no longer this opening's to report on.
            if (this.folder !== folder || folder.id !== id) return;
            this.notice = `The folder couldn't be read: ${String(error)}`;
            if (fresh) {
                this.folder = undefined;
                // Numbered as this opening, so the core closes the folder before it, and nothing newer.
                await closeFolder(id).catch(() => undefined);
                return;
            }
            folder.id = before;
            folder.scan = { state: 'stopped', documents: 0 };
        }
    }

    /**
     * **Rescan**: walks the open folder again from scratch (FILE-5.2, TREE-2.7). A folder that's gone isn't, since
     * it's walked again when it comes back (FILE-6.5).
     */
    async rescan(): Promise<void> {
        if (this.folder && !this.folder.gone) await this.#walk(this.folder);
    }

    /** **Stop**: the walk ends, keeping what it found (FILE-5.2). */
    async stopScan(): Promise<void> {
        if (this.folder) await stopFolderScan(this.folder.id).catch(() => undefined);
    }

    /**
     * **Close Folder**: saves the folder's session, then closes it and the tabs of the documents inside it. Tabs of
     * documents outside it stay (FILE-2.3).
     */
    async closeFolder(): Promise<void> {
        // A folder still being asked about, or looked at by `open`, doesn't open after this.
        const turn = ++this.#turn;
        this.#folderTurn = turn;
        if (!this.folder) return;
        if (!(await this.#leaveFolder(turn))) return;
        this.folder = undefined;
        // Numbered only now, after any walk started meanwhile, or the core would ignore it.
        await closeFolder(++this.#folderOpening).catch(() => undefined);
    }

    /**
     * Closes the tabs of the documents inside a folder, pinned ones too (FILE-4.2). They leave with the folder, whose
     * session has them, so they aren't among the closed tabs, and the closed tabs and the history's steps inside it go
     * too: only opening the folder again brings them back (TAB-4.4).
     */
    #closeTabsIn(folder: Folder | undefined): void {
        if (!folder) return;
        const inside = (path: string) => folder.contains(path);
        this.#close(
            this.tabs.filter((tab) => inside(tab.document.path)),
            undefined,
            false,
        );
        this.closed = this.closed.filter((record) => !inside(record.path));
        this.#forgetVisits(inside);
        this.#shownLately = this.#shownLately.filter((path) => !inside(path));
    }

    /**
     * Drops the history's steps to documents `inside` says, keeping the step shown where it was, or at the step before
     * it if it's dropped. Two steps to the same document that come together once those between are dropped become one,
     * the later; two that were already together, a heading followed (TAB-5.2), stay.
     */
    #forgetVisits(inside: (path: string) => boolean): void {
        const kept: Visit[] = [];
        let at = -1;
        let dropped = false;
        this.#history.forEach((visit, index) => {
            if (inside(visit.path)) dropped = true;
            else {
                const last = kept.at(-1);
                if (dropped && last && pathKey(last.path) === pathKey(visit.path)) kept[kept.length - 1] = visit;
                else kept.push(visit);
                dropped = false;
            }
            if (index === this.#at) at = kept.length - 1;
        });
        // Nothing shown: the history stays stepped past its end.
        if (this.#at >= this.#history.length) at = kept.length;
        this.#history = kept;
        this.#at = at;
    }

    /** What the open folder's walk found, or how it ended. */
    scanned(scan: FolderScan): void {
        const folder = this.folder;
        if (folder?.id !== scan.id) return;
        folder.scanned(scan);
        if (scan.end !== null && folder.missed) {
            folder.missed = false;
            if (scan.end === 'complete') void this.#walk(folder);
        }
    }

    /**
     * Something changed in the open folder (FILE-6.2), or the folder itself was deleted or moved (FILE-6.5). A folder
     * that comes back is walked again, since its watching ended with it.
     *
     * A watcher that missed changes, in a burst such as a `git checkout` or when it failed, has the folder walked
     * again, as **Rescan** does: at once if its walk was complete, or once a walk still going is complete. A walk that
     * was stopped, or reached the limit, is left as it is (FILE-5.2, FILE-5.4).
     */
    folderChanged(change: FolderChanged): void {
        const folder = this.folder;
        if (folder?.id !== change.id) return;
        folder.changed(change);
        if (change.exists === false) folder.gone = true;
        else if (change.exists === true && folder.gone) void this.#walk(folder);
        else if (change.rescan && !folder.gone) {
            if (folder.scan.state === 'scanning') folder.missed = true;
            else if (folder.scan.state === 'complete') void this.#walk(folder);
        }
    }

    /** The documents a search looks in (SRCH-2.2): the folder's, in the tree's order, or the open ones, in the tabs'. */
    searchTargets(scope: SearchScope): SearchTargets {
        const folder = this.folder;
        const open = this.tabs.map((tab): [string, object] => [tab.document.path, tab.revision]);
        if (!folder || scope === 'open') return targetsOf('open', open);
        if (folder.gone) return targetsOf(folder, []);
        // A folder that's only checked every 2 seconds says nothing of a document saved, but an open one's tab does. The
        // tab's path can be written another way than the folder's.
        const saved = folder.polling ? this.tabs.map((tab) => ({ key: pathKey(tab.document.path), tab })) : [];
        const tokenOf = (document: Found) => {
            const key = saved.length > 0 && pathKey(document.path);
            return saved.find((open) => open.key === key)?.tab.revision ?? document;
        };
        const found = folder.found().map((document): [string, object] => [document.path, tokenOf(document)]);
        return targetsOf(folder, found, folder.scan.state !== 'scanning');
    }

    /**
     * What Quick Open lists (SRCH-3). `recent` is before anything is typed: the documents shown lately, the other open
     * ones, and with no folder open the recent files, without the one being read. `all` is what typing looks in: those,
     * the one being read, and the folder's documents.
     */
    quickOpenLists(recentFiles: readonly string[]): { recent: Candidate[]; all: Candidate[] } {
        const tabs = this.tabs.map((tab) => tab.document.path);
        const paths = [...this.#shownLately, ...tabs, ...(this.folder ? [] : recentFiles)];
        const keys = paths.map((path) => pathKey(path));
        const reading = this.document && pathKey(this.document.path);
        const listed = paths
            .map((path, at) => ({ key: keys[at], path }))
            .filter(({ key }, at) => keys.indexOf(key ?? '') === at)
            .map(({ key, path }) => ({ key, document: candidate(path, this.relativePath(path)) }));
        const tree = this.folder?.gone ? undefined : this.folder;
        const inTree = tree ? documentsOf(tree.tree) : [];
        return {
            recent: listed.filter(({ key }) => key !== reading).map(({ document }) => document),
            all: [
                ...listed.map(({ document }) => document).filter(({ path }) => !tree?.has(path)),
                ...inTree.map(({ path, relative }) => candidate(path, relative)),
            ],
        };
    }

    /** Opens a document chosen in Quick Open, or switches to its tab. One that's gone says so, as a link to it does. */
    async openListed(path: string): Promise<boolean> {
        const tab = this.tabOf(path);
        if (tab) this.activate(tab);
        else await this.follow({ kind: 'local', path, heading: undefined });
        return this.active !== undefined && this.active === this.tabOf(path);
    }

    /** The tab that has this file open, if one does (FILE-1.4). */
    tabOf(path: string): Tab | undefined {
        const key = pathKey(path);
        return this.tabs.find((tab) => pathKey(tab.document.path) === key);
    }

    /**
     * Opens a document in a new tab to the right of the active one, or switches to its tab if it's open already
     * (FILE-1.4), scrolled to `heading` if one is given (VIEW-3.1).
     */
    async openDocument(path: string, heading?: string): Promise<void> {
        this.#asked++;
        await this.#openDocumentAt(path, heading, true, this.#newTabIndex());
    }

    /**
     * {@link openDocument} at `at` in the tab order. With `activate` false, the tab opens behind, unless the window has
     * no active tab.
     */
    async #openDocumentAt(path: string, heading: string | undefined, activate: boolean, at: number): Promise<void> {
        const existing = this.tabOf(path);
        if (existing) {
            if (activate || !this.active) this.#activate(existing);
            if (heading !== undefined) existing.document.goToHeading(heading);
            return;
        }
        const opened = new OpenDocument(path, this.settings);
        if (heading !== undefined) opened.goToHeading(heading);
        const tab = new Tab(opened);
        this.#insert(tab, at);
        if (activate || !this.active) this.#activate(tab);
        await this.#watchAndLoad(tab, opened);
    }

    /** Where a new tab goes: right of the active one, or first in the unpinned row when a pinned one is active. */
    #newTabIndex(): number {
        if (!this.active) return this.tabs.length;
        if (this.active.pinned) return this.pinnedTabs.length;
        return this.tabs.indexOf(this.active) + 1;
    }

    #insert(tab: Tab, index: number): void {
        const tabs = [...this.tabs];
        tabs.splice(index, 0, tab);
        this.tabs = tabs;
    }

    /** Starts watching a document. One that can't be watched says so, since its tab won't reload (FILE-6.1). */
    async #watch(document: OpenDocument): Promise<void> {
        try {
            await watchDocument(document.path);
        } catch (error) {
            this.notice = `${document.name} can't be watched, so it won't reload when it changes: ${String(error)}`;
        }
    }

    async #watchAndLoad(tab: Tab, opened: OpenDocument): Promise<void> {
        await this.#watch(opened);
        // The tab may have closed while the watching started. Its close ran before this watch existed, so the watch is
        // stopped here, unless the file has been opened again meanwhile.
        if (!this.tabs.includes(tab)) {
            if (!this.tabOf(opened.path)) void unwatchDocument(opened.path).catch(() => undefined);
            return;
        }
        await opened.load(false);
    }

    /**
     * Shows a tab, at the place it was left (TAB-1.3), brought up to date if its file changed meanwhile (VIEW-5.4),
     * and adds it to what the window showed (TAB-5).
     */
    activate(tab: Tab): void {
        this.#asked++;
        this.#activate(tab);
    }

    /** {@link activate}, for a tab the user didn't choose: one that opened, or takes over from one closed. */
    #activate(tab: Tab): void {
        if (tab === this.active) return;
        this.#leave();
        this.#show(tab);
        this.#visit(tab.document.path, false);
    }

    /**
     * Notes the reader's place in the tab shown, and in the visit shown, as the window leaves them. A tab left before
     * its view took over (a second step before the page caught up, or several documents opened at once) keeps the
     * place it had.
     */
    #leave(): void {
        const active = this.active;
        if (!active || this.reader?.document !== active.document) return;
        const place = this.reader.place();
        active.place = place;
        const visit = this.#history[this.#at];
        if (visit && pathKey(visit.path) === pathKey(active.document.path)) visit.place = place ?? null;
    }

    /** Shows a tab, without noting the place left, which the caller has done. */
    #show(tab: Tab): void {
        this.active = tab;
        const key = pathKey(tab.document.path);
        const others = this.#shownLately.filter((path) => pathKey(path) !== key);
        this.#shownLately = [tab.document.path, ...others].slice(0, SHOWN_LATELY);
        this.hoveredLink = undefined;
        // A tab whose last read failed tries again each time it's shown, as when its share was offline (HOME-3.2).
        if (tab.stale || tab.document.readError !== undefined) {
            tab.stale = false;
            void this.#read(tab);
        }
    }

    /** **Retry**: reads the tab's document again after a read failed (VIEW-7.5), and watches it if it isn't yet. */
    async retry(tab: Tab | undefined = this.active): Promise<void> {
        if (tab) await this.#read(tab);
    }

    /**
     * Reads a tab's document as it's shown, once its watching is set up. One that isn't watched yet, since it was out
     * of reach, is watched if it could be read, then read again for what was saved in between (FILE-6.1).
     */
    async #read(tab: Tab): Promise<void> {
        // Any other tab is read at once, so what goes to a place in it knows that what's shown is about to change.
        if (tab.watching) {
            await tab.watching;
            if (!this.tabs.includes(tab)) return;
        }
        // A tab brought back with a session is read for the first time, which isn't a reload (VIEW-5.5).
        await tab.document.load(tab.document.shown !== undefined);
        if (!tab.unwatched || tab.document.readError !== undefined) return;
        tab.unwatched = false;
        await this.#watched(tab);
        if (this.tabs.includes(tab)) await tab.document.load(true);
    }

    /** Watches a tab's document, and stops if the tab closed meanwhile and no other has the file open. */
    async #watched(tab: Tab): Promise<void> {
        await this.#watch(tab.document);
        if (!this.tabs.includes(tab) && !this.tabOf(tab.document.path)) {
            void unwatchDocument(tab.document.path).catch(() => undefined);
        }
    }

    /**
     * Adds a document shown to the history after the visit shown, dropping the ones **Forward** would have gone to.
     * The same document again is a new visit only when `again` says so, for a heading followed in it (TAB-5.2).
     */
    #visit(path: string, again: boolean): void {
        const shown = this.#history[this.#at];
        if (!again && shown && pathKey(shown.path) === pathKey(path)) return;
        const history = [...this.#history.slice(0, this.#at + 1), { path, place: undefined }].slice(-HISTORY);
        this.#history = history;
        this.#at = history.length - 1;
    }

    /** Follows a link to a heading in the document shown, or to its top, adding to the history (TAB-5.2, VIEW-3.2). */
    goToHeading(id: string | undefined): void {
        const tab = this.active;
        if (!tab) return;
        this.#leave();
        this.#visit(tab.document.path, true);
        tab.document.goToHeading(id);
    }

    /**
     * **Back** and **Forward**: shows what the window showed before or after, at the place it was left (TAB-5.3).
     * A document whose tab has closed since opens again, pinned and where it was if it's among the closed tabs
     * (TAB-4.3), or else as a new tab.
     */
    async goBy(by: 1 | -1): Promise<void> {
        const to = this.#at + by;
        const visit = this.#history[to];
        if (!visit) return;
        // A link still being looked at, or anything else still opening, is outdone by this.
        this.#opening++;
        this.#asked++;
        this.#leave();
        this.#at = to;
        const tab = this.tabOf(visit.path);
        if (tab && tab === this.active) {
            tab.document.goToPlace(visit.place ?? undefined);
            return;
        }
        if (tab) {
            // A step left before its view took over has no place, and the tab's own is the latest.
            if (visit.place !== undefined) tab.place = visit.place ?? undefined;
            tab.document.scrollTo = undefined;
            this.#show(tab);
            return;
        }
        const closed = this.closed.findLastIndex((record) => pathKey(record.path) === pathKey(visit.path));
        const record = this.closed[closed];
        if (record) this.closed = this.closed.toSpliced(closed, 1);
        const place = visit.place === undefined ? record?.place : (visit.place ?? undefined);
        await this.#reopen(visit.path, record?.pinned ?? false, record?.index ?? this.#newTabIndex(), place);
    }

    /** **Next Tab** and **Previous Tab**: through the pinned tabs, then the rest, wrapping around (TAB-4.2). */
    cycle(by: 1 | -1): void {
        if (!this.active || this.tabs.length < 2) return;
        const index = this.tabs.indexOf(this.active);
        const next = this.tabs[(index + by + this.tabs.length) % this.tabs.length];
        if (next) this.activate(next);
    }

    /**
     * Closes a tab, pinned or not (TAB-1.6, TAB-4.1). If it's the active one, the tab to its right takes over, or
     * else the one to its left (TAB-1.7).
     */
    closeTab(tab: Tab | undefined = this.active): void {
        if (tab) this.#close([tab]);
    }

    /** **Close Others**: every unpinned tab but this one (TAB-3.2). */
    closeOthers(tab: Tab): void {
        this.#close(
            this.unpinnedTabs.filter((other) => other !== tab),
            tab,
        );
    }

    /** **Close to the Right**: the unpinned tabs right of this one (TAB-3.2). */
    closeToRight(tab: Tab): void {
        const unpinned = this.unpinnedTabs;
        this.#close(unpinned.slice(unpinned.indexOf(tab) + 1), tab);
    }

    /**
     * **Close All** on an unpinned tab, and **Close Unpinned Tabs** on a pinned one: every unpinned tab (TAB-3.2). If
     * the active one goes, the pinned tab given takes over, or else the last pinned tab.
     */
    closeAll(pinned: Tab | undefined = this.pinnedTabs.at(-1)): void {
        this.#close(this.unpinnedTabs, pinned);
    }

    /**
     * Closes tabs, remembering each for **Reopen Closed Tab** unless `remember` is false. If the active one goes,
     * `fallback` takes over, or else the tab that was to its right, or else the one to its left (TAB-1.7). With none
     * left, nothing is open.
     */
    #close(closing: Tab[], fallback?: Tab, remember = true): void {
        if (closing.length === 0) return;
        const active = this.active;
        this.#leave();
        // Emptying the window: what it had is saved first, as the last session Home offers (HOME-3.2).
        if (!this.folder && this.tabs.every((tab) => closing.includes(tab))) void this.saveSession();
        const activeIndex = active ? this.tabs.indexOf(active) : -1;
        const closed = [...this.closed];
        for (const tab of remember ? closing : []) {
            closed.push({
                path: tab.document.path,
                pinned: tab.pinned,
                index: this.tabs.indexOf(tab),
                place: tab.place,
            });
        }
        this.closed = closed.slice(-CLOSED_TABS);
        const staying = (tab: Tab) => !closing.includes(tab);
        // The tabs that stay left of the active one: the next after them was to its right, or else the last to its left.
        const before = this.tabs.slice(0, activeIndex).filter(staying).length;
        const tabs = this.tabs.filter(staying);
        this.tabs = tabs;
        for (const tab of closing) {
            if (!this.tabOf(tab.document.path)) void unwatchDocument(tab.document.path).catch(() => undefined);
        }
        if (!active || !closing.includes(active)) return;
        const neighbour = tabs[Math.min(before, tabs.length - 1)];
        const next = fallback && tabs.includes(fallback) ? fallback : neighbour;
        this.active = undefined;
        this.hoveredLink = undefined;
        if (next) this.#activate(next);
        else {
            // Nothing is shown, so the history steps past its end: Back opens the last document shown again, and
            // Forward has nowhere to go.
            this.#history = this.#history.slice(0, this.#at + 1);
            this.#at = this.#history.length;
        }
    }

    /**
     * **Reopen Closed Tab**: the most recently closed tab, pinned if it was, where it was and at its place (TAB-4.3).
     * A file that's open again meanwhile is switched to.
     */
    async reopenClosed(): Promise<void> {
        const last = this.closed.at(-1);
        if (!last) return;
        this.#asked++;
        this.closed = this.closed.slice(0, -1);
        const existing = this.tabOf(last.path);
        if (existing) {
            this.activate(existing);
            return;
        }
        await this.#reopen(last.path, last.pinned, last.index, last.place, true);
    }

    /**
     * Opens a closed document again in a tab, pinned or not, as near `index` as its row allows, at `place`. With
     * `visit`, it's added to the history; without, **Back** or **Forward** is showing it.
     */
    async #reopen(
        path: string,
        pinned: boolean,
        index: number,
        place: Place | undefined,
        visit = false,
    ): Promise<void> {
        const opened = new OpenDocument(path, this.settings);
        const tab = new Tab(opened, pinned);
        tab.place = place;
        const pinnedCount = this.pinnedTabs.length;
        const at = pinned ? Math.min(index, pinnedCount) : Math.min(Math.max(index, pinnedCount), this.tabs.length);
        this.#insert(tab, at);
        if (visit) this.#activate(tab);
        else this.#show(tab);
        await this.#watchAndLoad(tab, opened);
    }

    /** **Pin**: to the end of the pinned row (TAB-2.1). */
    pin(tab: Tab): void {
        this.move(tab, true, Number.MAX_SAFE_INTEGER);
    }

    /** **Unpin**: to the start of the unpinned row (TAB-2.1). */
    unpin(tab: Tab): void {
        this.move(tab, false, 0);
    }

    /**
     * Moves a tab to `index` in the pinned row or the unpinned one, pinning or unpinning it (TAB-1.5, TAB-2.5). A tab
     * that closed meanwhile, during a drag, stays closed.
     */
    move(tab: Tab, pinned: boolean, index: number): void {
        if (!this.tabs.includes(tab)) return;
        const rest = this.tabs.filter((other) => other !== tab);
        const pinnedRow = rest.filter((other) => other.pinned);
        const unpinnedRow = rest.filter((other) => !other.pinned);
        const row = pinned ? pinnedRow : unpinnedRow;
        row.splice(Math.max(0, Math.min(index, row.length)), 0, tab);
        tab.pinned = pinned;
        this.tabs = [...pinnedRow, ...unpinnedRow];
    }

    /** The tabs in a tab's own row, the pinned or the unpinned one. */
    rowOf(tab: Tab): Tab[] {
        return tab.pinned ? this.pinnedTabs : this.unpinnedTabs;
    }

    /** **Move Left** and **Move Right**: moves a tab, the active one by default, a place along its row (TAB-4.5). */
    moveBy(by: 1 | -1, tab: Tab | undefined = this.active): void {
        if (!tab) return;
        const row = this.rowOf(tab);
        const to = row.indexOf(tab) + by;
        if (to >= 0 && to < row.length) this.move(tab, tab.pinned, to);
    }

    /**
     * The window's session (HOME-3.1): the folder, the tabs in order with their pins and places, the active tab and the
     * tree's expanded folders. The active tab's place is where the reader is now.
     */
    session(): Session {
        return {
            folder: this.folder?.path ?? null,
            tabs: this.tabs.map((tab) => this.#savedTab(tab)),
            active: this.active ? this.tabs.indexOf(this.active) : null,
            expanded: this.folder ? [...this.folder.expanded] : [],
        };
    }

    /** The open folder's own session (HOME-3.4): the window's, with only the tabs inside the folder. */
    folderSession(): Session | null {
        const folder = this.folder;
        if (!folder) return null;
        const tabs = this.tabs.filter((tab) => folder.contains(tab.document.path));
        const active = this.active ? tabs.indexOf(this.active) : -1;
        return {
            folder: folder.path,
            tabs: tabs.map((tab) => this.#savedTab(tab)),
            active: active < 0 ? null : active,
            expanded: [...folder.expanded],
        };
    }

    #savedTab(tab: Tab): SavedTab {
        const reading = tab === this.active && this.reader?.document === tab.document;
        const place = reading ? this.reader?.place() : tab.place;
        return place
            ? { path: tab.document.path, pinned: tab.pinned, place }
            : { path: tab.document.path, pinned: tab.pinned };
    }

    /** What was last sent to be saved, so an unchanged session isn't sent again. */
    #saved: string | undefined;
    /** How many folders and sessions are arriving, which aren't saved until they're here (HOME-3.4). */
    #arriving = 0;

    /**
     * Waits for a folder or a session to arrive, without saving the session meanwhile, since it would be saved half
     * there. It's saved again after even if the window is as it was, so a session with nothing left is noted as
     * emptied. Starting again lets go of what was arriving.
     */
    async #arrive(arrival: () => Promise<void>): Promise<void> {
        const start = this.#start;
        this.#arriving++;
        try {
            await arrival();
        } finally {
            if (start === this.#start) {
                this.#arriving--;
                this.#saved = undefined;
            }
        }
    }

    /**
     * Takes the session as it is now as saved, so a window that starts with nothing brought back and is left as it is
     * saves nothing, and never marks the last session as emptied (HOME-3.2).
     */
    markSessionSaved(): void {
        this.#saved = JSON.stringify([this.session(), this.folderSession()]);
    }
    /** The last save, so saves reach the core in the order they were made. */
    #sessionSaving: Promise<void> = Promise.resolve();

    /**
     * Saves the session and the open folder's own, if either changed since the last save (APP-4.5, HOME-3.4). A
     * session that can't be saved is tried again at the next save.
     */
    saveSession(): Promise<void> {
        if (this.#arriving > 0) return this.#sessionSaving;
        // Kept only for Reload Window, in the page's own storage, which goes when the window does.
        if (this.alone) {
            sessionStorage.setItem(ALONE, JSON.stringify(this.session()));
            return this.#sessionSaving;
        }
        const window = this.session();
        const folder = this.folderSession();
        const json = JSON.stringify([window, folder]);
        if (json === this.#saved) return this.#sessionSaving;
        this.#saved = json;
        this.#sessionSaving = this.#sessionSaving.then(() =>
            saveSession(window, folder).catch(() => {
                if (this.#saved === json) this.#saved = undefined;
            }),
        );
        return this.#sessionSaving;
    }

    /**
     * After **Reload Window**, brings back what a window opened for a document had, or nothing if it was emptied
     * (APP-4.4). Says whether it was one.
     */
    async restoreAlone(): Promise<boolean> {
        const kept = sessionStorage.getItem(ALONE);
        if (kept === null) return false;
        const session = JSON.parse(kept) as Session;
        this.alone = true;
        if (session.tabs.length > 0) await this.#arrive(() => this.#restore(session));
        // Kept at once as it is now, for the next Reload Window.
        await this.saveSession();
        return true;
    }

    /**
     * Brings back a session (HOME-3.2): its folder, without asking, and its tabs. Tabs whose files no longer exist are
     * left out, and forgotten at the next save. Those on a drive or share that can't be reached now, or that hasn't
     * answered in time, are kept, so nothing here waits for one (HOME-3.5). A notice says when the folder is gone, or
     * when nothing was left to bring back.
     */
    async restore(session: Session): Promise<void> {
        const start = this.#start;
        await this.#arrive(async () => {
            await this.#restore(session);
            if (start === this.#start) this.alone = false;
        });
    }

    async #restore({ folder, tabs, active, expanded }: Session): Promise<void> {
        const start = this.#start;
        const asked = ++this.#asked;
        const turn = ++this.#turn;
        const [[found], kinds] = await Promise.all([
            lookAt(folder === null ? [] : [folder]),
            lookAt(tabs.map(({ path }) => path)),
        ]);
        if (start !== this.#start) return;
        // One that couldn't be looked at is kept, as a tab is, since what's gone is forgotten.
        const gone = folder !== null && found !== undefined && found !== 'folder' && found !== 'unavailable';
        // A folder asked for meanwhile takes this one's place, and its tabs go with it, as when it's replaced (FILE-4.2).
        const replaced = folder !== null && !gone && turn < this.#folderTurn ? new Folder(folder) : undefined;
        if (folder !== null && !gone && !replaced) {
            this.#folderTurn = turn;
            await this.#openFolder(folder, asked, { how: 'restore', expanded });
            if (start !== this.#start) return;
        }
        this.#restoreTabs(tabs, kinds, active, asked, (path) => !replaced?.contains(path));
        if (gone) this.notice = `The folder ${folder} no longer exists.`;
        else if (!this.folder && !replaced && this.tabs.length === 0) {
            this.notice = "The last session's files no longer exist.";
        }
    }

    /**
     * Opens a session's tabs after the tabs open, pinned ones at the end of the pinned row, with their places. The one
     * that was active becomes active, or else the first, unless something was asked for after `asked`. Only it is read
     * now, and the others when they're shown (VIEW-5.4). `kinds` is what each tab's path is ({@link lookAt}). Files open
     * already, no longer there, or that `wanted` says no to are left out. Files on a drive or share that can't be
     * reached now, or hasn't answered, open and are watched once they can be read, and so do any that couldn't be
     * looked at, since what's left out is forgotten.
     */
    #restoreTabs(
        saved: SavedTab[],
        kinds: (PathKind | undefined)[],
        active: number | null,
        asked: number,
        wanted: (path: string) => boolean = () => true,
    ): void {
        const restored: Tab[] = [];
        let activeTab: Tab | undefined;
        saved.forEach((savedTab, index) => {
            const kind = kinds[index] ?? 'unavailable';
            if ((kind !== 'document' && kind !== 'unavailable') || !wanted(savedTab.path)) return;
            const existing = this.tabOf(savedTab.path);
            if (existing) {
                if (index === active) activeTab = existing;
                return;
            }
            const tab = new Tab(new OpenDocument(savedTab.path, this.settings), savedTab.pinned);
            if (isPlace(savedTab.place)) tab.place = savedTab.place;
            tab.stale = true;
            tab.unwatched = kind === 'unavailable';
            this.#insert(tab, tab.pinned ? this.pinnedTabs.length : this.tabs.length);
            restored.push(tab);
            if (index === active) activeTab = tab;
        });
        for (const tab of restored) {
            if (tab.unwatched) continue;
            tab.watching = this.#watched(tab).finally(() => (tab.watching = undefined));
        }
        const shown = activeTab ?? restored[0];
        // Showing a stale tab reads it, so only the one shown is read now.
        if (shown && (asked === this.#asked || !this.active)) this.#activate(shown);
    }

    /**
     * Follows a link from the document to outside it (VIEW-3): a web or mail link opens in the system's app, a
     * document opens in a new tab or switches to the tab that has it (TAB-5.1, FILE-1.4), any other file or folder
     * is shown in the file manager, and a file that isn't there says so. A link naming a heading in the document
     * shown goes there as a `#heading` link does (TAB-5.2).
     */
    async follow(target: Target): Promise<void> {
        if (target.kind === 'web') {
            await openLink(target.url).catch((error: unknown) => {
                this.notice = `The link couldn't be opened: ${String(error)}`;
            });
            return;
        }
        if (target.kind !== 'local') return;
        // An open started meanwhile, by another link or a drop, wins over this one, and so does switching tabs, so
        // the link never changes a tab it wasn't followed in.
        const opening = ++this.#opening;
        this.#asked++;
        const from = this.active;
        const [inspected] = await inspectPaths([target.path]);
        if (opening !== this.#opening || this.active !== from) return;
        switch (inspected?.kind) {
            case 'document':
                this.notice = undefined;
                if (target.heading !== undefined && from && pathKey(from.document.path) === pathKey(target.path)) {
                    this.goToHeading(target.heading);
                } else await this.openDocument(target.path, target.heading);
                return;
            case 'folder':
            case 'other':
                await this.reveal(target.path);
                return;
            case 'unavailable':
                this.notice = unreachable(target.path);
                return;
            default:
                this.notice = `File not found: ${target.path}`;
        }
    }

    /** Changes **Web images** (VIEW-4.4), and loads or holds back every open document's images to match. */
    async setWebImages(value: WebImages): Promise<void> {
        const stored = this.settings.setWebImages(value);
        const settled = Promise.all(this.tabs.map((tab) => tab.document.settleImages()));
        await this.#saving(stored);
        await settled;
    }

    /** Follows settings changed in the Preferences window (PREF-1.2), the open documents' web images included. */
    async settingsChanged(change: Partial<Stored>): Promise<void> {
        this.settings.follow(change);
        if (change.webImages !== undefined) await Promise.all(this.tabs.map((tab) => tab.document.settleImages()));
    }

    /** **View → Width** (VIEW-2.2). */
    async setWidth(value: Width): Promise<void> {
        await this.#saving(this.settings.setWidth(value));
    }

    /** **View → Theme** (APP-1.3). */
    async setTheme(value: Theme): Promise<void> {
        await this.#saving(this.settings.setTheme(value));
    }

    /** **Reopen last session at startup** (HOME-1.5, PREF-2.1). */
    async setReopenSession(value: boolean): Promise<void> {
        await this.#saving(this.settings.setReopenSession(value));
    }

    /** **View → Show Sidebar** (TREE-2.6), while a folder is open. */
    async toggleSidebar(): Promise<void> {
        if (!this.folder) return;
        await this.#saving(this.settings.setSidebar(!this.settings.sidebar));
    }

    /** The sidebar's width, once its edge is dragged (TREE-2.6). */
    async setSidebarWidth(width: number): Promise<void> {
        await this.#saving(this.settings.setSidebarWidth(width));
    }

    /** **Show Outline** (VIEW-8.4), while a document is shown. */
    async toggleOutline(): Promise<void> {
        if (!this.document) return;
        await this.#saving(this.settings.setOutline(!this.settings.outline));
    }

    /** The outline's width, once its edge is dragged (VIEW-8.5). */
    async setOutlineWidth(width: number): Promise<void> {
        await this.#saving(this.settings.setOutlineWidth(width));
    }

    /** A path relative to the open folder, in forward slashes, if it's inside it (TREE-2.5, TAB-3.1, APP-2.3). */
    relativePath(path: string): string | undefined {
        return this.folder?.relativePath(path);
    }

    /** **Zoom In**, **Zoom Out** by `steps`, or **Actual Size** for none (VIEW-6.3). */
    async zoom(steps: number | undefined): Promise<void> {
        await this.#saving(this.settings.zoomBy(steps));
    }

    async #saving(stored: Promise<unknown>): Promise<void> {
        try {
            await stored;
        } catch (error) {
            this.notice = `The setting couldn't be saved, so it lasts until Arkdo closes: ${String(error)}`;
        }
    }

    /** **Reveal in File Explorer** (FILE-7.1): the document shown, or another path. */
    async reveal(path: string | undefined = this.document?.path): Promise<void> {
        if (path === undefined) return;
        await revealPath(path).catch((error: unknown) => {
            this.notice = `This couldn't be shown in the file manager: ${String(error)}`;
        });
    }

    /**
     * A watched document changed on disk. The active tab reloads it, and another tab does when it's shown
     * (VIEW-5.4). A deleted one is marked straight away and keeps what's shown (FILE-6.3, TAB-1.9), and one that's
     * back again reloads straight away, so its mark goes.
     */
    async changed({ path, exists }: DocumentChanged): Promise<void> {
        const tab = this.tabs.find((open) => open.document.path === path);
        if (!tab) return;
        const changed = tab.document;
        tab.revision = {};
        if (!exists) changed.markDeleted();
        else if (tab === this.active || changed.deleted) await changed.load(true);
        else tab.stale = true;
    }
}
