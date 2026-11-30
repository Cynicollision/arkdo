/**
 * The window's state: what it has open and what it shows. There's one per window, so nothing assumes a single
 * window (M01, decision 10).
 *
 * Until tabs (M01 T6) the window has at most one document open, and opening another replaces it.
 */
import type { Target } from '../document/addresses.ts';
import { prepareImages } from '../document/images.ts';
import { renderInWorker } from '../document/render-client.ts';
import {
    allowImages,
    assetUrl,
    inspectPaths,
    isReadError,
    openLink,
    readDocument,
    revealPath,
    unwatchDocument,
    watchDocument,
    type DocumentChanged,
    type Theme,
    type WebImages,
    type Width,
} from './core.ts';
import { Settings } from './settings.svelte.ts';

/** A file over this many bytes is shown as plain text until the reader asks for it rendered (VIEW-7.4). */
export const RENDER_LIMIT = 1024 * 1024;

/** What the document area shows of a document. */
export type Shown =
    /** The rendered HTML, its images settled (`images.ts`), and whether it has images from the web (VIEW-4.2). */
    | { kind: 'rendered'; html: string; hasWebImages: boolean }
    | { kind: 'empty' }
    /** The source as text: too large to render quickly (VIEW-7.4), or rendering failed (APP-4.2). */
    | { kind: 'plain'; text: string; reason: 'tooLarge' }
    | { kind: 'plain'; text: string; reason: 'failed'; error: string };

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
    /** The reader asked to render a file over the limit, which holds for as long as it's open. */
    renderAnyway = $state(false);
    /** The reader chose **Load Images**, which holds for as long as it's open, reloads included (VIEW-4.3). */
    loadWebImages = $state(false);
    /**
     * A heading to scroll to, by its id, or the top for none. The document view scrolls there once the document is
     * shown, then clears it. A new object each time, so going to the same heading again scrolls again.
     */
    scrollTo = $state<{ id: string | undefined }>();

    /** Counts reads, so an older one finishing late never replaces a newer one. */
    #version = 0;
    #text: string | undefined;
    /** The renderer's HTML before its images were settled, so they can be settled again without rendering. */
    #rendered: { html: string; hasWebImages: boolean } | undefined;
    /**
     * Counts settlings of the images, so an older one finishing late never replaces a newer one or a newer render.
     * It's apart from the reads' count, so settling the images again never cancels a reload.
     */
    #settling = 0;
    readonly #settings: Settings;

    constructor(path: string, settings: Settings = new Settings()) {
        this.path = path;
        this.name = path.split(/[\\/]/).pop() ?? path;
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
        const shown = await this.#prepare(rendered);
        if (version === this.#version && settling === this.#settling) this.shown = shown;
    }

    /** Reads the file and shows it. With `reload`, a file caught mid-save is read again (VIEW-5.5). */
    async load(reload: boolean): Promise<void> {
        const version = ++this.#version;
        try {
            const { text, size, notUtf8 } = await readDocument(this.path, reload);
            if (version !== this.#version) return;
            this.#text = text;
            this.notUtf8 = notUtf8;
            this.deleted = false;
            this.readError = undefined;
            await this.#show(version, text, size);
        } catch (error) {
            if (version !== this.#version) return;
            if (isReadError(error) && error.kind === 'notFound') this.markDeleted();
            else {
                this.deleted = false;
                this.readError = isReadError(error) && error.kind === 'unreadable' ? error.message : String(error);
            }
        }
    }

    /**
     * The file was deleted or moved: what's shown stays, under a banner (FILE-6.3). A read still running is
     * outdated by it, so it can't clear the banner when it finishes.
     */
    markDeleted(): void {
        this.#version++;
        this.deleted = true;
        this.readError = undefined;
    }

    async showAnyway(): Promise<void> {
        this.renderAnyway = true;
        if (this.#text !== undefined) await this.#show(++this.#version, this.#text, 0);
    }

    async #show(version: number, text: string, size: number): Promise<void> {
        let shown: Shown;
        if (text === '') shown = { kind: 'empty' };
        else if (size > RENDER_LIMIT && !this.renderAnyway) shown = { kind: 'plain', text, reason: 'tooLarge' };
        else {
            try {
                const rendered = await renderInWorker(text);
                if (version !== this.#version) return;
                this.#rendered = { html: rendered.html, hasWebImages: rendered.hasWebImages };
                // What may load can change while the images are settled (Load Images, say), so they're settled
                // again until it holds still.
                let loads: boolean;
                do {
                    loads = this.webImagesLoad;
                    shown = await this.#prepare(this.#rendered);
                } while (loads !== this.webImagesLoad && version === this.#version);
            } catch (error) {
                shown = { kind: 'plain', text, reason: 'failed', error: String(error) };
            }
        }
        if (version !== this.#version) return;
        // A settling of the previous HTML that's still running is outdated by this.
        this.#settling++;
        this.shown = shown;
    }

    async #prepare({ html, hasWebImages }: { html: string; hasWebImages: boolean }): Promise<Shown> {
        const settled = await prepareImages(html, {
            documentPath: this.path,
            loadWebImages: this.webImagesLoad,
            allowImages,
            assetUrl,
        });
        return { kind: 'rendered', html: settled, hasWebImages };
    }
}

export class WindowState {
    readonly settings: Settings;
    document = $state<OpenDocument>();
    /** A one-line message about something that couldn't be opened (FILE-1.5). */
    notice = $state<string>();
    /** Where the link under the pointer goes, for the status bar (APP-2.4). */
    hoveredLink = $state<string>();
    /** Where the link a context menu was opened on goes, for **Copy Link** (VIEW-6.4). */
    menuLink: string | undefined;
    /** The source of the diagram a context menu was opened on, for **Copy Source** (DIAG-4.3). */
    menuDiagram: string | undefined;

    /** Counts calls to `open`, so an older one finishing late never replaces what a newer one opened. */
    #opening = 0;

    /** The window's title (APP-2.1). Folders come with M01 T7. */
    title = $derived(this.document ? `${this.document.name} — Arkdo` : 'Arkdo');

    constructor(settings: Settings = new Settings()) {
        this.settings = settings;
    }

    /**
     * Opens what the app was given: from the command line, the file dialog or a drop. Documents open, and anything
     * else is refused with a notice (FILE-1.5). Until tabs, only the first document opens. Folders open from T7.
     */
    async open(paths: string[]): Promise<void> {
        if (paths.length === 0) return;
        const opening = ++this.#opening;
        const inspected = await inspectPaths(paths);
        if (opening !== this.#opening) return;
        const first = inspected.find(({ kind }) => kind === 'document');
        const missing = inspected.find(({ kind }) => kind === 'missing');
        if (inspected.some(({ kind }) => kind === 'other')) this.notice = 'Arkdo opens Markdown files (.md, .markdown)';
        else if (missing) this.notice = `File not found: ${missing.path}`;
        else this.notice = undefined;
        if (first) await this.openDocument(first.path);
    }

    /** Opens a document in place of the one shown, scrolled to `heading` if one is given (VIEW-3.1). */
    async openDocument(path: string, heading?: string): Promise<void> {
        if (this.document?.path === path) {
            if (heading !== undefined) this.document.goToHeading(heading);
            return;
        }
        this.close();
        const opened = new OpenDocument(path, this.settings);
        if (heading !== undefined) opened.goToHeading(heading);
        this.document = opened;
        await watchDocument(path).catch(() => undefined);
        // Another document may have taken its place while the watching started. Its close ran before this watch
        // existed, so the watch is stopped here, unless the same file was opened again and shares it.
        if (this.document !== opened) {
            if (this.document?.path !== path) void unwatchDocument(path).catch(() => undefined);
            return;
        }
        await opened.load(false);
    }

    close(): void {
        if (!this.document) return;
        void unwatchDocument(this.document.path).catch(() => undefined);
        this.document = undefined;
        this.hoveredLink = undefined;
    }

    /**
     * Follows a link from the document to outside it (VIEW-3): a web or mail link opens in the system's app, a
     * document opens in the window, any other file or folder is shown in the file manager, and a file that isn't
     * there says so. A heading in the document itself is the document view's to scroll to.
     */
    async follow(target: Target): Promise<void> {
        if (target.kind === 'web') {
            await openLink(target.url).catch((error: unknown) => {
                this.notice = `The link couldn't be opened: ${String(error)}`;
            });
            return;
        }
        if (target.kind !== 'local') return;
        // An open started meanwhile, by another link or a drop, wins over this one.
        const opening = ++this.#opening;
        const [inspected] = await inspectPaths([target.path]);
        if (opening !== this.#opening) return;
        switch (inspected?.kind) {
            case 'document':
                this.notice = undefined;
                await this.openDocument(target.path, target.heading);
                return;
            case 'folder':
            case 'other':
                await revealPath(target.path).catch((error: unknown) => {
                    this.notice = `This couldn't be shown in the file manager: ${String(error)}`;
                });
                return;
            default:
                this.notice = `File not found: ${target.path}`;
        }
    }

    /** Changes **Web images** (VIEW-4.4), and loads or holds back the open document's images to match. */
    async setWebImages(value: WebImages): Promise<void> {
        const stored = this.settings.setWebImages(value);
        const settled = this.document?.settleImages();
        await this.#saving(stored);
        await settled;
    }

    /** **View → Width** (VIEW-2.2). */
    async setWidth(value: Width): Promise<void> {
        await this.#saving(this.settings.setWidth(value));
    }

    /** **View → Theme** (APP-1.3). */
    async setTheme(value: Theme): Promise<void> {
        await this.#saving(this.settings.setTheme(value));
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

    /** **Reveal in File Explorer** for the document shown (FILE-7.1). */
    async revealDocument(): Promise<void> {
        if (!this.document) return;
        await revealPath(this.document.path).catch((error: unknown) => {
            this.notice = `This couldn't be shown in the file manager: ${String(error)}`;
        });
    }

    /** A watched document changed on disk: reload it, or mark it deleted and keep what's shown (FILE-6.3). */
    async changed({ path, exists }: DocumentChanged): Promise<void> {
        const changed = this.document;
        if (changed?.path !== path) return;
        if (exists) await changed.load(true);
        else changed.markDeleted();
    }
}
