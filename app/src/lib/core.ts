/**
 * The front end's calls into the Rust core. Every Tauri command and event the front end uses has a typed wrapper
 * here, and the fake core in `src/fake/` answers the same commands when the front end runs in a browser.
 */
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';

/** The app's name and version, as the core was built with them. */
export interface AppInfo {
    name: string;
    version: string;
}

export function appInfo(): Promise<AppInfo> {
    return invoke<AppInfo>('app_info');
}

/** A document's text, as the core read it. */
export interface DocumentText {
    /** The text, without a byte-order mark. */
    text: string;
    /** The file's size on disk, in bytes. */
    size: number;
    /** The file isn't UTF-8 (or UTF-16 with a byte-order mark), so some characters were replaced (VIEW-7.2). */
    notUtf8: boolean;
}

/** Why a document couldn't be read. */
export type ReadError = { kind: 'notMarkdown' } | { kind: 'notFound' } | { kind: 'unreadable'; message: string };

/**
 * Reads a document. With `reload`, a file caught mid-save is read again for up to a second (VIEW-5.5).
 * Rejects with a {@link ReadError}.
 */
export function readDocument(path: string, reload: boolean): Promise<DocumentText> {
    return invoke<DocumentText>('read_document', { path, reload });
}

export function isReadError(error: unknown): error is ReadError {
    return typeof error === 'object' && error !== null && 'kind' in error;
}

/** Starts watching a document, which then reports its changes through {@link onDocumentChanged}. */
export function watchDocument(path: string): Promise<void> {
    return invoke('watch_document', { path });
}

export function unwatchDocument(path: string): Promise<void> {
    return invoke('unwatch_document', { path });
}

/** A watched document changed on disk: saved, deleted, or back again. */
export interface DocumentChanged {
    path: string;
    exists: boolean;
}

export function onDocumentChanged(handler: (change: DocumentChanged) => void): Promise<UnlistenFn> {
    return listen<DocumentChanged>('document-changed', (event) => handler(event.payload));
}

/** The paths the app was started with, made absolute (FILE-1.3). */
export function startupPaths(): Promise<string[]> {
    return invoke<string[]>('startup_paths');
}

export type PathKind = 'document' | 'folder' | 'other' | 'missing';

/** What each path is, so documents open and other files are refused (FILE-1.5). */
export function inspectPaths(paths: string[]): Promise<{ path: string; kind: PathKind }[]> {
    return invoke('inspect_paths', { paths });
}

/** The system's file dialog, filtered to Markdown (FILE-2.1). Resolves to nothing when it's cancelled. */
export function pickDocuments(): Promise<string[]> {
    return invoke<string[]>('pick_documents');
}

/** Whether a document's images from the web load (VIEW-4.1, PREF-2.5). */
export type WebImages = 'ask' | 'always' | 'never';

export interface Settings {
    webImages: WebImages;
}

/** The stored settings, and a note if the file couldn't be read, given the first time they're asked for (PREF-3.1). */
export function getSettings(): Promise<{ settings: Settings; note: string | null }> {
    return invoke('get_settings');
}

/** Changes some settings and stores them. Resolves to the settings as stored. */
export function updateSettings(change: Partial<Settings>): Promise<Settings> {
    return invoke<Settings>('update_settings', { change });
}

/** Opens a web or mail link in the system's browser or mail app (VIEW-3.3). The core refuses any other kind. */
export function openLink(url: string): Promise<void> {
    return invoke('open_link', { url });
}

/** Shows a file or folder in the system's file manager, selected (VIEW-3.4, FILE-7). */
export function revealPath(path: string): Promise<void> {
    return invoke('reveal_path', { path });
}

/** What an image on disk turned out to be: let through the asset protocol, not there, or not an image file. */
export type ImageAccess = 'allowed' | 'missing' | 'notImage';

/** Lets the asset protocol serve these image files (VIEW-3.6), and says what each one is. */
export function allowImages(paths: string[]): Promise<ImageAccess[]> {
    return invoke<ImageAccess[]>('allow_images', { paths });
}

/** The address the asset protocol serves a file at, once {@link allowImages} has let it through. */
export function assetUrl(path: string): string {
    return convertFileSrc(path);
}

/** The menu bar's items that the front end handles, by id (`src-tauri/src/menu.rs`). */
export type MenuItem = 'open-file';

export function onMenu(handler: (item: MenuItem) => void): Promise<UnlistenFn> {
    return listen<MenuItem>('menu', (event) => handler(event.payload));
}

/** Files dropped on the window (FILE-3.1). */
export async function onDrop(handler: (paths: string[]) => void): Promise<UnlistenFn> {
    return await getCurrentWebview().onDragDropEvent((event) => {
        if (event.payload.type === 'drop') handler(event.payload.paths);
    });
}

/** The window's title (APP-2.1). */
export async function setWindowTitle(title: string): Promise<void> {
    await getCurrentWindow().setTitle(title);
}
