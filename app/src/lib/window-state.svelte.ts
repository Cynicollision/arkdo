/**
 * The window's state: what it has open and what it shows. There's one per window, so nothing assumes a single
 * window (M01, decision 10).
 *
 * Until tabs (M01 T6) the window has at most one document open, and opening another replaces it.
 */
import { renderInWorker } from '../document/render-client.ts';
import {
    inspectPaths,
    isReadError,
    readDocument,
    unwatchDocument,
    watchDocument,
    type DocumentChanged,
} from './core.ts';

/** A file over this many bytes is shown as plain text until the reader asks for it rendered (VIEW-7.4). */
export const RENDER_LIMIT = 1024 * 1024;

/** What the document area shows of a document. */
export type Shown =
    | { kind: 'rendered'; html: string }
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

    /** Counts reads, so an older one finishing late never replaces a newer one. */
    #version = 0;
    #text: string | undefined;

    constructor(path: string) {
        this.path = path;
        this.name = path.split(/[\\/]/).pop() ?? path;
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
                shown = { kind: 'rendered', html: (await renderInWorker(text)).html };
            } catch (error) {
                shown = { kind: 'plain', text, reason: 'failed', error: String(error) };
            }
        }
        if (version === this.#version) this.shown = shown;
    }
}

export class WindowState {
    document = $state<OpenDocument>();
    /** A one-line message about something that couldn't be opened (FILE-1.5). */
    notice = $state<string>();

    /** Counts calls to `open`, so an older one finishing late never replaces what a newer one opened. */
    #opening = 0;

    /** The window's title (APP-2.1). Folders come with M01 T7. */
    title = $derived(this.document ? `${this.document.name} — Arkdo` : 'Arkdo');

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

    async openDocument(path: string): Promise<void> {
        if (this.document?.path === path) return;
        this.close();
        const opened = new OpenDocument(path);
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
    }

    /** A watched document changed on disk: reload it, or mark it deleted and keep what's shown (FILE-6.3). */
    async changed({ path, exists }: DocumentChanged): Promise<void> {
        const changed = this.document;
        if (changed?.path !== path) return;
        if (exists) await changed.load(true);
        else changed.markDeleted();
    }
}
