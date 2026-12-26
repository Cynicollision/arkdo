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
    /** The file isn't UTF-8 (or UTF-16 with a byte-order mark), so some characters may be wrong (VIEW-7.2). */
    notUtf8: boolean;
}

/** Why a document couldn't be read. */
export type ReadError =
    | { kind: 'notMarkdown' }
    | { kind: 'notFound' }
    | { kind: 'unreadable'; message: string }
    /** The file is over 10 MB, so it wasn't read (VIEW-7.6). Its size is in bytes. */
    | { kind: 'tooLarge'; size: number };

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

/**
 * Starts watching a document, which then reports its changes through {@link onDocumentChanged}. Where the system can't
 * watch it, the core checks it every 2 seconds instead (FILE-6.6).
 */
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

/**
 * How the window is starting: with the paths the app was started with, made absolute (FILE-1.3), the first time; or,
 * after **Reload Window** (APP-4.4), with none, as a reload.
 */
export function startup(): Promise<{ paths: string[]; reload: boolean }> {
    return invoke('startup');
}

/**
 * Paths to open in this window, from outside it or from **Open Recent**, and whether it was closed until now (APP-8.4).
 * Without paths, it came back from being closed by itself.
 */
export interface OpenPaths {
    paths: string[];
    closed: boolean;
}

/** Something was opened from outside while Arkdo runs (FILE-1.2), or its window came back from being closed. */
export function onOpenPaths(handler: (sent: OpenPaths) => void): Promise<UnlistenFn> {
    return listen<OpenPaths>('open-paths', (event) => handler(event.payload));
}

/** The window is closing, or the app quitting: the session is saved, then {@link finishClosing} called (APP-4.5). */
export function onClosing(handler: () => void): Promise<UnlistenFn> {
    return listen('closing', () => handler());
}

/** The window closed and the app stays running, on the Mac: the session is saved (APP-8.4). */
export function onWindowClosed(handler: () => void): Promise<UnlistenFn> {
    return listen('window-closed', () => handler());
}

/** A swipe on the Mac's trackpad that has ended: -1 for Back, 1 for Forward, and how long it took, in milliseconds. */
export interface Swipe {
    by: 1 | -1;
    duration: number;
}

/** The Mac's trackpad was swiped sideways (APP-3.3). */
export function onSwipe(handler: (swipe: Swipe) => void): Promise<UnlistenFn> {
    return listen<Swipe>('swipe', (event) => handler(event.payload));
}

/** Closes the window, as its close button does (APP-3.4). */
export function closeWindow(): Promise<void> {
    return invoke('close_window');
}

/** The session is saved as the window closes: the window closes, or the app quits. */
export function finishClosing(): Promise<void> {
    return invoke('finish_closing');
}

/**
 * A recent folder or file, and whether it's still there (HOME-1.3). `unavailable` when the drive or share it's on
 * can't be reached now, so whether it's there can't be told, and `exists` is false.
 */
export interface Recent {
    path: string;
    exists: boolean;
    unavailable: boolean;
}

/** The recent folders and files, the most recent first (HOME-2). */
export interface Recents {
    folders: Recent[];
    files: Recent[];
}

export type RecentList = 'folders' | 'files';

/** The recents, each looked at on disk. */
export function getRecents(): Promise<Recents> {
    return invoke<Recents>('get_recents');
}

/** Documents opened from outside the app, **Open File…** or a drop go to the top of the recent files (HOME-2.1). */
export function noteRecentFiles(paths: string[]): Promise<void> {
    return invoke('note_recent_files', { paths });
}

/** **Remove from List** (HOME-1.3). */
export function removeRecent(list: RecentList, path: string): Promise<void> {
    return invoke('remove_recent', { list, path });
}

/** The recents changed: opened, removed or cleared (HOME-2). */
export function onRecentsChanged(handler: () => void): Promise<UnlistenFn> {
    return listen('recents-changed', () => handler());
}

/** A tab as the session keeps it (HOME-3.1). Its place is the document view's, which the core keeps as it is. */
export interface SavedTab {
    path: string;
    pinned: boolean;
    place?: unknown;
}

/**
 * What the window has open (HOME-3.1), or a folder's own session, whose tabs are the ones inside it (HOME-3.4): the
 * folder, the tabs in order, the active one by its place among them, and the tree's expanded folders by their keys.
 */
export interface Session {
    folder: string | null;
    tabs: SavedTab[];
    active: number | null;
    expanded: string[];
}

/**
 * The last session that wasn't empty, whether the window was emptied since (HOME-3.2), and a note if the session file
 * couldn't be read, given the first time it's asked for (HOME-3.6).
 */
export function getSession(): Promise<{ session: Session | null; endedEmpty: boolean; note: string | null }> {
    return invoke('get_session');
}

/** Keeps the window's session, and the open folder's own (HOME-3.1, HOME-3.4). */
export function saveSession(window: Session, folder: Session | null): Promise<void> {
    return invoke('save_session', { window, folder });
}

/** A recent folder's own session, if it has one (HOME-3.4). */
export function folderSession(path: string): Promise<Session | null> {
    return invoke<Session | null>('folder_session', { path });
}

/** `unavailable`: the drive or share it's on can't be reached now, so whether it's there can't be told. */
export type PathKind = 'document' | 'folder' | 'other' | 'missing' | 'unavailable';

/** What each path is, so documents open and other files are refused (FILE-1.5). */
export function inspectPaths(paths: string[]): Promise<{ path: string; kind: PathKind }[]> {
    return invoke('inspect_paths', { paths });
}

/** A document found in the open folder: its path, and the names from the folder down to it, its own last. */
export interface Found {
    path: string;
    parts: string[];
}

/** How a folder's walk ended: it visited every folder, it was stopped (FILE-5.2), or it reached the limit (FILE-5.4). */
export type ScanEnd = 'complete' | 'stopped' | 'limit';

/** What the open folder's walk found, and how many documents so far; or, as its last word, how it ended. */
export interface FolderScan {
    /** The opening it belongs to, as {@link openFolder} numbered it. */
    id: number;
    found: Found[];
    documents: number;
    end: ScanEnd | null;
}

/**
 * What changed in the open folder (FILE-6.2): documents added, and paths removed by their names from the folder down,
 * with whatever was under them; or whether the folder itself is there (FILE-6.5), when `exists` isn't null. With
 * `rescan`, the core's watcher missed changes (a burst of them, or an error), so the folder must be walked again.
 */
export interface FolderChanged {
    id: number;
    added: Found[];
    removed: string[][];
    exists: boolean | null;
    rescan: boolean;
}

/**
 * Opens a folder in the core, numbered `id`: it's watched, and walked in the background, its documents coming through
 * {@link onFolderScan} (FILE-5.1). The folder open before is closed. The core keeps only the newest opening or
 * closing, by number, so one that arrives after a newer one does nothing. Resolves to whether the system can't watch it,
 * so it's checked every 2 seconds instead (FILE-6.6).
 */
export function openFolder(path: string, id: number): Promise<boolean> {
    return invoke<boolean>('open_folder', { path, id });
}

/** **Stop**: the walk of the opening numbered `id` ends, keeping what it found (FILE-5.2). */
export function stopFolderScan(id: number): Promise<void> {
    return invoke('stop_folder_scan', { id });
}

/**
 * Closes the open folder in the core, numbered `id` as an opening would be: its walk and its watching stop, and an
 * older opening still being set up doesn't open after it.
 */
export function closeFolder(id: number): Promise<void> {
    return invoke('close_folder', { id });
}

/** The system's folder dialog (FILE-2.2). Resolves to nothing when it's cancelled. */
export function pickFolder(): Promise<string | null> {
    return invoke<string | null>('pick_folder');
}

/**
 * Asks, in the system's dialogs, what opening this folder needs asked first: whether to replace `current` (FILE-3.3),
 * and whether to open a drive's root or the home folder (FILE-5.3). Resolves to whether to go ahead.
 */
export function confirmOpenFolder(path: string, current: string | undefined): Promise<boolean> {
    return invoke<boolean>('confirm_open_folder', { path, current: current ?? null });
}

export function onFolderScan(handler: (scan: FolderScan) => void): Promise<UnlistenFn> {
    return listen<FolderScan>('folder-scan', (event) => handler(event.payload));
}

export function onFolderChanged(handler: (change: FolderChanged) => void): Promise<UnlistenFn> {
    return listen<FolderChanged>('folder-changed', (event) => handler(event.payload));
}

/** A match the folder's search found: the line of the file it starts on, from 1, and the text around it on its line. */
export interface SearchMatch {
    line: number;
    before: string;
    text: string;
    after: string;
    /** Whether it's in the text the reader sees, rather than an address, an image's alt text or a diagram's source. */
    shown: boolean;
}

/** How a search ended: it searched every document, it was stopped, or it found as many matches as it will (SRCH-2.6). */
export type SearchEnd = 'complete' | 'stopped' | 'limit';

/**
 * What a search found: documents with matches, and how many it has searched so far; or, as its last word, how it
 * ended.
 */
export interface SearchFound {
    id: number;
    found: { path: string; matches: SearchMatch[] }[];
    searched: number;
    end: SearchEnd | null;
}

/**
 * Searches documents (SRCH-2) in the background, numbered `id`, what it finds coming through {@link onSearch}. With
 * `changed`, they've just changed on disk, so one caught mid-save is read again. Rejects for text too long to search
 * for.
 */
export function searchDocuments(
    id: number,
    paths: string[],
    query: { text: string; matchCase: boolean; wholeWord: boolean },
    changed: boolean,
): Promise<void> {
    return invoke('search_documents', { id, paths, query, changed });
}

/** **Stop**: the search numbered `id` ends, keeping what it found. */
export function stopSearch(id: number): Promise<void> {
    return invoke('stop_search', { id });
}

export function onSearch(handler: (found: SearchFound) => void): Promise<UnlistenFn> {
    return listen<SearchFound>('search', (event) => handler(event.payload));
}

/** The system's file dialog, filtered to Markdown (FILE-2.1). Resolves to nothing when it's cancelled. */
export function pickDocuments(): Promise<string[]> {
    return invoke<string[]>('pick_documents');
}

/** Whether a document's images from the web load (VIEW-4.1, PREF-2.5). */
export type WebImages = 'ask' | 'always' | 'never';

/** The document column's width: the whole document area, or a share of it, in percent (VIEW-2.2). */
export type Width = 'full' | '50' | '60' | '70' | '80' | '90';

/** Light or dark: as the system is, or set (APP-1.3). */
export type Theme = 'system' | 'light' | 'dark';

/** The document's font, for its body text and headings (VIEW-2.1). */
export type Font = 'sans' | 'serif';

export interface Settings {
    webImages: WebImages;
    width: Width;
    theme: Theme;
    font: Font;
    /** The document's zoom, in percent: 50 to 300 in steps of 10 (VIEW-6.3). */
    zoom: number;
    /** Whether the sidebar shows while a folder is open (TREE-2.6). */
    sidebar: boolean;
    /** The sidebar's width, in pixels: 160 to 600 (TREE-2.6). */
    sidebarWidth: number;
    /** Whether the outline shows beside a document (VIEW-8.5). */
    outline: boolean;
    /** The outline's width, in pixels: 160 to 600 (VIEW-8.5). */
    outlineWidth: number;
    /** **Reopen last session at startup** (PREF-2.1, HOME-3.2). */
    reopenSession: boolean;
    /** **Smooth scrolling with a mouse wheel**, on the Mac (PREF-2.7). */
    smoothScrolling: boolean;
    /** **Check for updates automatically** (PREF-2.6). */
    checkForUpdates: boolean;
    /** When Arkdo last looked for a newer version by itself, in milliseconds since 1970 (APP-7.4). */
    updatesCheckedAt: number | null;
    /** The newer version whose notice was dismissed (APP-7.4). */
    updateDismissed: string | null;
}

/** The stored settings, and a note if the file couldn't be read, given the first time they're asked for (PREF-3.1). */
export function getSettings(): Promise<{ settings: Settings; note: string | null }> {
    return invoke('get_settings');
}

/** Changes some settings and stores them. Resolves to the settings as stored. */
export function updateSettings(change: Partial<Settings>): Promise<Settings> {
    return invoke<Settings>('update_settings', { change });
}

/** Settings were changed in the app's other window: what changed, and nothing else (PREF-1.2). */
export function onSettingsChanged(handler: (change: Partial<Settings>) => void): Promise<UnlistenFn> {
    return listen<Partial<Settings>>('settings-changed', (event) => handler(event.payload));
}

/**
 * Asks, then sets every setting in Preferences back to its default (PREF-1.3), which comes through
 * {@link onSettingsChanged}. Rejects if they couldn't be stored, though they hold anyway.
 */
export function restoreDefaults(): Promise<void> {
    return invoke('restore_defaults');
}

/** Opens the Preferences window, or brings it to the front (PREF-1.1). */
export function openPreferences(): Promise<void> {
    return invoke('open_preferences');
}

/** Opens a web or mail link in the system's browser or mail app (VIEW-3.3). The core refuses any other kind. */
export function openLink(url: string): Promise<void> {
    return invoke('open_link', { url });
}

/** Opens the project's page on GitHub in the browser, whose address the core has (APP-6.1). */
export function openRepository(): Promise<void> {
    return invoke('open_repository');
}

/** Opens the project's credits on GitHub in the browser, whose address the core has (APP-6.2). */
export function openCredits(): Promise<void> {
    return invoke('open_credits');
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

/**
 * The menu items that the front end handles, the context menus' included, by id (`src-tauri/src/menu.rs`).
 * **Preferences…** is here for its shortcut alone, since the core handles its menu item itself.
 */
export type MenuItem =
    | 'preferences'
    | 'open-file'
    | 'open-folder'
    | 'close-folder'
    | 'close-window'
    | 'reveal'
    | 'zoom-in'
    | 'zoom-out'
    | 'actual-size'
    | `width-${Width}`
    | `theme-${Theme}`
    | 'copy'
    | 'select-all'
    | 'select-document'
    | 'copy-link'
    | 'copy-path'
    | 'reveal-path'
    | 'copy-source'
    | 'close-tab'
    | 'next-tab'
    | 'previous-tab'
    | 'reopen-tab'
    | 'back'
    | 'forward'
    | 'find'
    | 'find-next'
    | 'find-previous'
    | 'search-folder'
    | 'quick-open'
    | 'tab-close'
    | 'tab-close-others'
    | 'tab-close-right'
    | 'tab-close-all'
    | 'tab-close-unpinned'
    | 'tab-pin'
    | 'tab-move-left'
    | 'tab-move-right'
    | 'tab-unpin'
    | 'tab-copy-path'
    | 'tab-reveal'
    | 'tab-copy-relative-path'
    | `tab-list-${number}`
    | 'copy-relative-path'
    | 'show-sidebar'
    | 'show-outline'
    | 'check-for-updates'
    | 'expand-all'
    | 'collapse-all'
    | 'rescan'
    | 'folder-reveal'
    | 'tree-open'
    | 'tree-reveal'
    | 'tree-copy-path'
    | 'tree-copy-relative-path'
    | 'recent-remove'
    | 'recent-copy-path'
    | 'recent-reveal';

/**
 * The context menus the core can show (APP-1.5): the document's (VIEW-6.4), with **Copy Source** on a diagram
 * (DIAG-4.3); the status bar path's (APP-2.3); a tab's (TAB-3), with **Close Others** and **Close to the Right**
 * greyed out when there's nothing to close; the ▾ list of the unpinned row's tabs (TAB-1.8), under the button at `x`
 * and `y` in the window, with the active one checked; a row of the tree's (TREE-2.5); and the sidebar header's ⋯
 * menu (TREE-2.7), under its button; a recent's on Home (HOME-1.3); and the ☰ button's menu, the app's items in one, at `x`
 * and `y` (APP-3.5). `relative` offers **Copy Relative Path**, for a document in the open folder.
 */
export type ContextMenu =
    | { kind: 'document'; selection: boolean; link: boolean; diagram: boolean }
    | { kind: 'path'; relative: boolean }
    | {
          kind: 'tab';
          pinned: boolean;
          others: boolean;
          right: boolean;
          unpinned: boolean;
          moveLeft: boolean;
          moveRight: boolean;
          relative: boolean;
      }
    | { kind: 'tabList'; names: string[]; active: number | null; x: number; y: number }
    | { kind: 'treeRow'; document: boolean }
    | { kind: 'folderMenu'; x: number; y: number }
    | { kind: 'recent'; exists: boolean }
    | { kind: 'appMenu'; x: number; y: number };

/** Where a context menu opens, in the page's pixels from the window's top left. */
export interface MenuPlace {
    x: number;
    y: number;
}

/** The place of the event that asked for a menu: the pointer, or what has the keyboard (APP-3.2). */
export function menuPlace({ clientX, clientY }: MouseEvent): MenuPlace {
    return { x: clientX, y: clientY };
}

/**
 * A place in the screen's own pixels, as the core takes it. Only the page knows how many of them one of its pixels is:
 * on Windows the text size makes it larger too, on top of the screen's scale (APP-9.3).
 */
function onScreen({ x, y }: MenuPlace): MenuPlace {
    return { x: x * window.devicePixelRatio, y: y * window.devicePixelRatio };
}

/**
 * Opens a context menu, at `at` or else the pointer. A button's menu says its own place. The item chosen comes through
 * {@link onMenu}.
 */
export function showContextMenu(menu: ContextMenu, at?: MenuPlace): Promise<void> {
    const placed = 'x' in menu ? { ...menu, ...onScreen(menu) } : menu;
    const place = at && onScreen(at);
    return invoke('show_context_menu', { menu: placed, at: place ? [place.x, place.y] : null });
}

/** What the menu bar's greyed-out items depend on. */
export interface MenuState {
    /** A document is open, for **Close Tab**, **Find…** and its steps, **Search Folder…**, **Reveal in File Explorer** and the tab items (FILE-7.1, TAB-4). */
    documentOpen: boolean;
    /** A folder is open, for **Close Folder**, **Search Folder…**, **Show Sidebar**, **Expand All** and **Collapse All** (FILE-2.3, TREE-2). */
    folderOpen: boolean;
    /** More than one tab is open, for **Next Tab** and **Previous Tab** (TAB-4.2). */
    severalTabs: boolean;
    /** A closed tab can be reopened (TAB-4.3). */
    closedTabs: boolean;
    /** **Back** has somewhere to go (TAB-5.3). */
    canGoBack: boolean;
    /** **Forward** has somewhere to go (TAB-5.3). */
    canGoForward: boolean;
    /** Quick Open or the search panel shows, so the Mac's **Select All** has its box's text to select. */
    textBox: boolean;
}

/** Greys out the menu bar's items that can't apply. */
export function setMenuState(state: MenuState): Promise<void> {
    return invoke('set_menu_state', { state });
}

export function onMenu(handler: (item: MenuItem) => void): Promise<UnlistenFn> {
    return listen<MenuItem>('menu', (event) => handler(event.payload));
}

/** Files dragged over the window, then dropped on it (FILE-3.1) or taken away again (FILE-3.5). */
export interface DragHandlers {
    /** Something was dragged over the window: these paths. */
    enter: (paths: string[]) => void;
    /** It was dropped. */
    drop: (paths: string[]) => void;
    /** It left the window without being dropped. */
    leave: () => void;
}

export async function onDrag({ enter, drop, leave }: DragHandlers): Promise<UnlistenFn> {
    return await getCurrentWebview().onDragDropEvent((event) => {
        if (event.payload.type === 'enter') enter(event.payload.paths);
        else if (event.payload.type === 'drop') drop(event.payload.paths);
        else if (event.payload.type === 'leave') leave();
    });
}

/** The window's title (APP-2.1). */
export async function setWindowTitle(title: string): Promise<void> {
    await getCurrentWindow().setTitle(title);
}

/** A diagram's theme: Mermaid's `default` in light, `dark` in dark (DIAG-1.3). */
export type DiagramTheme = 'light' | 'dark';

/** A diagram as Mermaid drew it: its SVG, or why it couldn't (DIAG-2.1). */
export type Drawing = { kind: 'svg'; svg: string } | { kind: 'error'; message: string };

/**
 * Opens the hidden window diagrams are drawn in, unless it's open (DIAG-1.8). It says when it's ready
 * ({@link onDiagramsReady}).
 */
export function openDiagrams(): Promise<void> {
    return invoke('open_diagrams');
}

/** Asks the diagrams window to draw a diagram, answered by {@link onDiagramDrawn} with the same `id`. */
export function drawInDiagrams(id: number, source: string, theme: DiagramTheme): Promise<void> {
    return invoke('draw_diagram', { id, source, theme });
}

/** Closes the diagrams window, ending whatever it's drawing. */
export function closeDiagrams(): Promise<void> {
    return invoke('close_diagrams');
}

export function onDiagramsReady(handler: () => void): Promise<UnlistenFn> {
    return listen('diagrams-ready', () => handler());
}

export function onDiagramDrawn(handler: (drawn: { id: number; drawing: Drawing }) => void): Promise<UnlistenFn> {
    return listen<{ id: number; drawing: Drawing }>('diagram-drawn', (event) => handler(event.payload));
}
