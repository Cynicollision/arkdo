/**
 * A fake Rust core, for running the front end in a plain browser (`npm run dev:web`) and in tests.
 * It answers the commands in `src/lib/core.ts` through Tauri's own mocks, so the front end can't tell it apart.
 * Its files live in memory: change one with {@link setFakeFile} or {@link deleteFakeFile}, and a watched document
 * hears about it as it would from the real core.
 */
import { emit } from '@tauri-apps/api/event';
import { mockConvertFileSrc, mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { forgetDiagramsPage } from '../document/diagrams.ts';
import { assumeSystem } from '../lib/tabs.ts';
import { LATEST_RELEASE } from '../lib/updates.svelte.ts';
import type {
    AppInfo,
    DiagramTheme,
    DocumentChanged,
    DocumentText,
    FolderChanged,
    FolderScan,
    Found,
    ImageAccess,
    PathKind,
    ContextMenu,
    MenuState,
    ReadError,
    SearchFound,
    RecentList,
    Recent,
    Recents,
    Session,
    Settings,
} from '../lib/core.ts';

export const fakeAppInfo: AppInfo = { name: 'Arkdo', version: '0.0.0-fake' };

export const welcomePath = 'C:\\fake\\welcome.md';

const welcome = `# Welcome

This is the fake core's document, for \`npm run dev:web\`. In the browser's console,
\`fakeCore.setFile(path, text)\` changes it as an editor would, and \`fakeCore.deleteFile(path)\` deletes it.

\`\`\`ts
const answer: number = 42;
\`\`\`

Math: $e^{i\\pi} + 1 = 0$
`;

interface FakeFile {
    text: string;
    notUtf8?: boolean;
    /** Its size on disk in bytes, when it isn't the text's: one over 10 MB isn't read (VIEW-7.6). */
    size?: number;
}

/** The largest file the core reads, as `READ_LIMIT` in `document.rs` (VIEW-7.6). */
const READ_LIMIT = 10 * 1024 * 1024;

let files = new Map<string, FakeFile>();
let watched = new Set<string>();
let startup: string[] = [];
let picks: string[] = [];
let dialogs = 0;
let title = '';
let unreadable = new Map<string, string>();
let delays = new Map<string, number>();
/** Commands that fail, whatever they're asked. */
let failing = new Set<string>();
const defaultSettings: Settings = {
    webImages: 'ask',
    width: '80',
    theme: 'system',
    font: 'sans',
    zoom: 100,
    sidebar: true,
    sidebarWidth: 260,
    outline: false,
    outlineWidth: 240,
    reopenSession: true,
    smoothScrolling: true,
    checkForUpdates: true,
    updatesCheckedAt: null,
    updateDismissed: null,
};
/** What GitHub answers when it's asked for the latest release, and how many times it was (APP-7.4). */
let release: FakeRelease = '';
let releasesAsked = 0;
let settings: Settings = { ...defaultSettings };
let settingsNote: string | undefined;
let settingsFail: string | undefined;
/** How many times the Preferences window was opened, and Restore Defaults asked about (PREF-1). */
let preferencesOpened = 0;
let defaultsQuestions = 0;
let opened: string[] = [];
let repositoryOpened = 0;
let creditsOpened = 0;
let revealed: string[] = [];
let menus: ContextMenu[] = [];
let menuPlaces: ([number, number] | null)[] = [];
const noMenuState: MenuState = {
    documentOpen: false,
    folderOpen: false,
    severalTabs: false,
    closedTabs: false,
    canGoBack: false,
    canGoForward: false,
    textBox: false,
};
let menuState: MenuState = { ...noMenuState };
let emptyFolders = new Set<string>();
let unreadableFolders = new Set<string>();
let unwatchable = new Set<string>();
/** The drives or shares that can't be reached, by their root. */
let offline = new Set<string>();
/** The drives or shares that don't answer yet, by their root, and what waits for each. */
let silent = new Map<string, Promise<void>>();
let pickedFolder: string | undefined;
let confirmAnswer = true;
let confirmDefaults = true;
let folderQuestions: { path: string; current: string | null }[] = [];
let holdScan = false;
let holdSearch = false;
let searchesHeld = new Map<number, number>();
let searches: { id: number; paths: string[]; text: string; changed: boolean }[] = [];
/** The folder open in the fake core, and the opening it was numbered with. */
let openFolder: { path: string; id: number } | undefined;
/** The newest number an opening or closing of a folder has carried. */
let newestOpening = 0;
/** The numbers the window's closings of folders carried, in order. */
let closedFolders: number[] = [];
let startupAsked = false;
let folderOpenings = 0;
let lastSession: Session | null = null;
let endedEmpty = false;
let sessionNote: string | undefined;
/** The recent folders' own sessions, by the folder's path in lower case; a recent folder without one has `null`. */
let folderSessions = new Map<string, Session | null>();
let sessionSaves = 0;
let closed = false;
/** How many times the window asked to be closed (**Close Window**, APP-3.4). */
let windowCloses = 0;
/** The recent folders and files, the most recent first. */
let recentFolders: string[] = [];
let recentFiles: string[] = [];

/**
 * The diagrams window (`diagrams.rs`), as a hidden frame of the page drawing with `diagram.html`, as the app's window
 * does. It's kept from one install to the next, since Mermaid takes a while to load, until the window closes it.
 */
let diagramsFrame: Promise<HTMLIFrameElement> | undefined;
/** Whether the diagrams' page gets ready, and which diagrams it never finishes drawing. */
let diagramsLoad = true;
let diagramsHang: (source: string) => boolean = () => false;
let diagramsOpened = 0;
let diagramsAsked: string[] = [];
/** Counts installs, so what the diagrams' page says for an earlier one is never heard by a later one. */
let installs = 0;

/** GitHub's latest release by its tag, the error it answers with instead, or that it can't be reached. */
export type FakeRelease = string | number | 'offline';

export interface FakeCoreOptions {
    /** What GitHub answers when it's asked for the latest release (APP-7.4). By default, the version that's running. */
    release?: FakeRelease;
    /** The files on the fake disk, by path. */
    files?: Record<string, string | FakeFile>;
    /** What the app was started with (FILE-1.3). */
    startupPaths?: string[];
    /** What the file dialog answers (FILE-2.1). */
    picks?: string[];
    /** The stored settings (PREF). */
    settings?: Partial<Settings>;
    /** Why the settings file couldn't be read, said the first time they're asked for (PREF-3.1). */
    settingsNote?: string;
    /** Makes storing a setting fail with this reason. */
    settingsFail?: string;
    /** Folders on the fake disk with no files in them. A folder with files in it is there anyway. */
    folders?: string[];
    /** Folders that are there but can't be read, so opening one fails. */
    unreadableFolders?: string[];
    /** Drives or shares that can't be reached, by their root, as when a share is offline. */
    offline?: string[];
    /** Drives or shares that never answer, by their root: whatever is asked of them waits. */
    silent?: string[];
    /** Documents the core can't watch, so watching one fails. */
    unwatchable?: string[];
    /** What the folder dialog answers (FILE-2.2). */
    pickFolder?: string;
    /** What the questions before opening a folder are answered (FILE-3.3, FILE-5.3). Yes by default. */
    confirmFolder?: boolean;
    /** What the question before restoring the defaults is answered (PREF-1.3). Yes by default. */
    confirmDefaults?: boolean;
    /** Keeps a folder's walk going after it has found everything, until it's stopped (FILE-5.2). */
    holdScan?: boolean;
    /** Keeps a search going after it has found everything, until it's stopped (SRCH-2.6). */
    holdSearch?: boolean;
    /** The last session (HOME-3.2), and whether the window was emptied since. */
    session?: Session;
    endedEmpty?: boolean;
    /** Why the session file couldn't be read, said the first time it's asked for (HOME-3.6). */
    sessionNote?: string;
    /** The recent folders' own sessions, by the folder's path (HOME-3.4). */
    folderSessions?: Record<string, Session>;
    /** The recent folders and files, the most recent first (HOME-2). */
    recentFolders?: string[];
    recentFiles?: string[];
}

export function installFakeCore(options: FakeCoreOptions = {}): void {
    // Its paths are Windows', so the front end splits and compares them as on Windows, wherever it runs.
    assumeSystem('windows');
    files = new Map(
        Object.entries(options.files ?? { [welcomePath]: welcome }).map(([path, file]) => [
            path,
            typeof file === 'string' ? { text: file } : file,
        ]),
    );
    watched = new Set();
    startup = options.startupPaths ?? [];
    picks = options.picks ?? [];
    dialogs = 0;
    title = '';
    unreadable = new Map();
    delays = new Map();
    failing = new Set();
    settings = { ...defaultSettings, ...options.settings };
    settingsNote = options.settingsNote;
    settingsFail = options.settingsFail;
    release = options.release ?? `v${fakeAppInfo.version}`;
    releasesAsked = 0;
    answerForGitHub();
    preferencesOpened = 0;
    defaultsQuestions = 0;
    opened = [];
    repositoryOpened = 0;
    creditsOpened = 0;
    revealed = [];
    menus = [];
    menuPlaces = [];
    menuState = { ...noMenuState };
    emptyFolders = new Set([...(options.folders ?? []), ...(options.unreadableFolders ?? [])]);
    unreadableFolders = new Set(options.unreadableFolders ?? []);
    unwatchable = new Set(options.unwatchable ?? []);
    offline = new Set(options.offline ?? []);
    silent = new Map((options.silent ?? []).map((root) => [root, new Promise<void>(() => undefined)]));
    pickedFolder = options.pickFolder;
    confirmAnswer = options.confirmFolder ?? true;
    confirmDefaults = options.confirmDefaults ?? true;
    folderQuestions = [];
    holdScan = options.holdScan ?? false;
    holdSearch = options.holdSearch ?? false;
    searchesHeld = new Map();
    searches = [];
    openFolder = undefined;
    newestOpening = 0;
    closedFolders = [];
    startupAsked = false;
    folderOpenings = 0;
    lastSession = options.session ?? null;
    endedEmpty = options.endedEmpty ?? false;
    sessionNote = options.sessionNote;
    folderSessions = new Map(
        Object.entries(options.folderSessions ?? {}).map(([path, session]) => [folderKey(path), session]),
    );
    sessionSaves = 0;
    closed = false;
    windowCloses = 0;
    recentFolders = [...(options.recentFolders ?? [])];
    recentFiles = [...(options.recentFiles ?? [])];
    diagramsLoad = true;
    diagramsHang = () => false;
    diagramsOpened = 0;
    diagramsAsked = [];
    installs++;
    // The window's listeners go with the mocks, so the document view opens the diagrams window again.
    forgetDiagramsPage();
    mockWindows('main');
    mockConvertFileSrc('windows');
    mockIPC(answerLater, { shouldMockEvents: true });
}

let answersForGitHub = false;

/** Answers in GitHub's place from now on, so nothing that runs on the fake core ever asks it (APP-7.4). */
function answerForGitHub(): void {
    if (answersForGitHub) return;
    answersForGitHub = true;
    const fetch = globalThis.fetch.bind(globalThis);
    globalThis.fetch = (input, init) => {
        if (input !== LATEST_RELEASE) return fetch(input, init);
        releasesAsked++;
        if (release === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
        if (typeof release === 'number') return Promise.resolve(new Response('{}', { status: release }));
        return Promise.resolve(Response.json({ tag_name: release }));
    };
}

/** Changes what GitHub answers when it's asked for the latest release. */
export function setFakeRelease(answer: FakeRelease): void {
    release = answer;
}

/** How many times GitHub was asked for the latest release. */
export function fakeReleasesAsked(): number {
    return releasesAsked;
}

/** The last session as the fake core keeps it, and whether the window was emptied since (HOME-3.2). */
export function fakeSession(): { session: Session | null; endedEmpty: boolean; saves: number } {
    return { session: lastSession, endedEmpty, saves: sessionSaves };
}

/** Closes the window as its close button or Exit would, which the front end answers once it has saved (APP-4.5). */
export async function closeFakeWindow(): Promise<void> {
    await emit('closing', null);
}

/** Closes the window as on the Mac, where it's only hidden and the app stays running (APP-8.4). */
export async function hideFakeWindow(): Promise<void> {
    await emit('window-closed', null);
}

/** Swipes the Mac's trackpad for `duration` milliseconds, until now: -1 for Back, 1 for Forward (APP-3.3). */
export async function swipeFakeTrackpad(by: 1 | -1, duration = 200): Promise<void> {
    await emit('swipe', { by, duration });
}

/** How many times the window asked to be closed (APP-3.4). */
export function fakeWindowCloses(): number {
    return windowCloses;
}

/** The recent folders and files as the fake core keeps them (HOME-2). */
export function fakeRecents(): { folders: readonly string[]; files: readonly string[] } {
    return { folders: recentFolders, files: recentFiles };
}

/** Puts paths at the top of a list of recents, the last first, as the core does, and says so. */
function noteRecents(list: string[], paths: string[]): string[] {
    let noted = list;
    for (const path of paths) noted = [path, ...noted.filter((other) => folderKey(other) !== folderKey(path))];
    noted = noted.slice(0, 10);
    void emit('recents-changed', null).catch(() => undefined);
    return noted;
}

/** Whether the front end has said the window can close. */
export function fakeClosed(): boolean {
    return closed;
}

/** A recent folder's own session as the fake core keeps it (HOME-3.4). */
export function fakeFolderSession(path: string): Session | null | undefined {
    return folderSessions.get(folderKey(path));
}

/** Starts Arkdo again while it runs, with these paths, which the running window opens (FILE-1.2). */
export async function openFakePaths(paths: string[]): Promise<void> {
    await emit('open-paths', { paths, closed: false });
}

/** Brings back a window closed on the Mac (APP-8.4): from the Dock, or to open these paths from outside. */
export async function showFakeWindow(paths: string[] = []): Promise<void> {
    await emit('open-paths', { paths, closed: true });
}

function folderKey(path: string): string {
    return path.toLowerCase().replace(/[\\/]+$/, '');
}

/** The settings as the fake core stores them. */
export function fakeSettings(): Settings {
    return settings;
}

/** Changes settings in the app's other window, which this one hears of (PREF-1.2). */
export async function changeFakeSettings(change: Partial<Settings>): Promise<void> {
    settings = { ...settings, ...change };
    await emit('settings-changed', change);
}

/** How many times the Preferences window was opened (PREF-1.1). */
export function fakePreferencesOpened(): number {
    return preferencesOpened;
}

/** How many times restoring the defaults was asked about (PREF-1.3). */
export function fakeDefaultsQuestions(): number {
    return defaultsQuestions;
}

/** How many times the project's page on GitHub was opened (APP-6.1). */
export function fakeRepositoryOpened(): number {
    return repositoryOpened;
}

/** How many times the project's credits were opened in the browser. */
export function fakeCreditsOpened(): number {
    return creditsOpened;
}

/** The web and mail links opened in the system's apps (VIEW-3.3), in order. */
export function fakeOpenedLinks(): readonly string[] {
    return opened;
}

/** The paths shown in the file manager (VIEW-3.4), in order. */
export function fakeRevealed(): readonly string[] {
    return revealed;
}

/**
 * The context menus the front end asked for, in order. The fake core shows none: a test chooses an item by sending
 * its id as the core would, with {@link chooseFakeMenuItem}.
 */
export function fakeContextMenus(): readonly ContextMenu[] {
    return menus;
}

/** Where each of those was asked to open, in the window, or null for one with a place of its own. */
export function fakeMenuPlaces(): readonly ([number, number] | null)[] {
    return menuPlaces;
}

/** Chooses a menu item, of the menu bar or a context menu, as the core would send it. */
export async function chooseFakeMenuItem(id: string): Promise<void> {
    await emit('menu', id);
}

/** What the front end last said the menu bar's greyed-out items depend on. */
export function fakeMenuState(): MenuState {
    return menuState;
}

const IMAGE = /\.(apng|avif|bmp|gif|ico|jpe?g|png|svg|tiff?|webp)$/i;

/** How many times the file dialog has been opened. */
export function fakeDialogsOpened(): number {
    return dialogs;
}

/**
 * The questions asked before opening a folder: the folder, and the one it would replace (FILE-3.3, FILE-5.3). As in
 * the core, there's one only when a folder would be replaced or the folder is a drive's root.
 */
export function fakeFolderQuestions(): readonly { path: string; current: string | null }[] {
    return folderQuestions;
}

/** Whether the front end has asked for the paths it started with, which it does once it listens to the core. */
export function fakeStarted(): boolean {
    return startupAsked;
}

/** How many times a folder has been opened in the fake core, Rescan included. */
export function fakeFolderOpenings(): number {
    return folderOpenings;
}

/** The numbers the window's closings of folders carried, in order. */
export function fakeClosedFolders(): readonly number[] {
    return closedFolders;
}

/** The searches asked for, in order: the documents each looked in, and for what. */
export function fakeSearches(): readonly { id: number; paths: string[]; text: string; changed: boolean }[] {
    return searches;
}

/** The folder open in the fake core, if one is. */
export function fakeOpenFolder(): string | undefined {
    return openFolder?.path;
}

/** Deletes a folder and everything in it, as the file manager would. */
export async function deleteFakeFolder(path: string): Promise<void> {
    for (const file of [...files.keys()]) {
        if (file.startsWith(`${path}\\`)) files.delete(file);
    }
    emptyFolders.delete(path);
    if (!openFolder) return;
    if (openFolder.path === path) {
        await emitChange({ added: [], removed: [], exists: false });
        return;
    }
    const parts = partsIn(openFolder.path, path);
    if (parts) await emitChange({ added: [], removed: [parts], exists: null });
}

/**
 * Writes files on the fake disk in a burst too big for the watcher to keep, as a `git checkout` can: the open folder's
 * watcher reports only that it missed changes.
 */
export async function setFakeFilesUnreported(written: Record<string, string>): Promise<void> {
    for (const [path, text] of Object.entries(written)) files.set(path, { text });
    await emitChange({ added: [], removed: [], exists: null, rescan: true });
}

/** Writes a file on the fake disk, as an editor saving it would. */
export async function setFakeFile(path: string, text: string | FakeFile): Promise<void> {
    files.set(path, typeof text === 'string' ? { text } : text);
    await changed(path);
}

export async function deleteFakeFile(path: string): Promise<void> {
    files.delete(path);
    await changed(path);
}

/** Makes reading a file fail as a locked file's does (VIEW-7.5), or read again with no reason. */
export function setFakeUnreadable(path: string, reason: string | undefined): void {
    if (reason === undefined) unreadable.delete(path);
    else unreadable.set(path, reason);
}

/** The window's title, as the front end last set it. */
export function fakeTitle(): string {
    return title;
}

/**
 * Whether the diagrams' page gets ready when it's opened, and which diagrams it never finishes drawing, until the
 * next install (DIAG-1.8).
 */
export function setFakeDiagrams(change: { loads?: boolean; hangs?: (source: string) => boolean }): void {
    diagramsLoad = change.loads ?? diagramsLoad;
    diagramsHang = change.hangs ?? diagramsHang;
}

/** How many times the window asked for the diagrams window to be opened since the install. */
export function fakeDiagramsOpened(): number {
    return diagramsOpened;
}

/** The sources the window asked the diagrams window to draw since the install, in order. */
export function fakeDiagramsAsked(): string[] {
    return [...diagramsAsked];
}

/** The diagrams' page, once Mermaid is ready in it, made if it isn't there. */
function diagramsPage(): Promise<HTMLIFrameElement> {
    diagramsFrame ??= new Promise<HTMLIFrameElement>((resolve) => {
        const element = document.createElement('iframe');
        element.src = '/diagram.html';
        element.title = 'Diagrams';
        element.tabIndex = -1;
        element.setAttribute('aria-hidden', 'true');
        element.style.cssText =
            'position:fixed;top:0;left:0;width:1280px;height:800px;border:0;visibility:hidden;pointer-events:none;';
        const ready = (event: MessageEvent) => {
            if (event.source !== element.contentWindow || event.data !== 'arkdo-diagrams-ready') return;
            window.removeEventListener('message', ready);
            resolve(element);
        };
        window.addEventListener('message', ready);
        document.body.append(element);
    });
    return diagramsFrame;
}

async function drawInFrame(id: number, source: string, theme: DiagramTheme): Promise<void> {
    const install = installs;
    const draw = (await diagramsPage()).contentWindow?.arkdoDraw;
    if (!draw) return;
    // The drawing comes from the frame's realm, so it's copied into this one, as it would be sent.
    const drawing: unknown = JSON.parse(JSON.stringify(await draw(source, theme)));
    if (install === installs) await emit('diagram-drawn', { id, drawing });
}

async function sayDiagramsReady(): Promise<void> {
    const install = installs;
    await diagramsPage();
    if (install === installs) await emit('diagrams-ready', null);
}

/** Makes the commands named answer after `ms` milliseconds, for calls made from now on, as a slow disk would. */
export function setFakeDelay(command: string, ms: number): void {
    delays.set(command, ms);
}

/** Makes a command fail from now on. */
export function setFakeFailing(command: string): void {
    failing.add(command);
}

/** A drive or share goes offline, or comes back. */
export function setFakeOffline(root: string, isOffline: boolean): void {
    if (isOffline) offline.add(root);
    else offline.delete(root);
}

/** Makes a drive or share keep what's asked of it waiting, until the function given back has it answer. */
export function silenceFake(root: string): () => void {
    let answer = () => {};
    silent.set(root, new Promise<void>((resolve) => (answer = resolve)));
    return () => {
        silent.delete(root);
        answer();
    };
}

/** The commands that look at the disk, so wait for a drive or share that doesn't answer. */
const REACHES_DISK = new Set([
    'inspect_paths',
    'open_folder',
    'read_document',
    'watch_document',
    'allow_images',
    'get_recents',
]);

/** What the drives and shares a command looks at keep it waiting for. */
function waitsFor(command: string, args: unknown): Promise<void>[] {
    if (!REACHES_DISK.has(command)) return [];
    const { path, paths } = (args ?? {}) as { path?: string; paths?: string[] };
    const asked =
        command === 'get_recents'
            ? [...recentFolders, ...recentFiles]
            : [...(paths ?? []), ...(path === undefined ? [] : [path])];
    return [...silent]
        .filter(([root]) => asked.some((path) => path.toLowerCase().startsWith(root.toLowerCase())))
        .map(([, answered]) => answered);
}

/** Whether a path is on a drive or share that can't be reached. */
function unreachable(path: string): boolean {
    return [...offline].some((root) => path.toLowerCase().startsWith(root.toLowerCase()));
}

/** The documents the front end is watching. */
export function fakeWatched(): ReadonlySet<string> {
    return watched;
}

async function changed(path: string): Promise<void> {
    if (watched.has(path)) await emit('document-changed', { path, exists: files.has(path) } satisfies DocumentChanged);
    const parts = openFolder && partsIn(openFolder.path, path);
    if (!parts || !isMarkdown(path) || parts.some(isSkipped)) return;
    if (files.has(path)) await emitChange({ added: [{ path, parts }], removed: [], exists: null });
    else await emitChange({ added: [], removed: [parts], exists: null });
}

async function emitChange(change: Omit<FolderChanged, 'id' | 'rescan'> & { rescan?: boolean }): Promise<void> {
    if (openFolder) {
        await emit('folder-changed', { id: openFolder.id, rescan: false, ...change } satisfies FolderChanged);
    }
}

/** The names from a folder down to a path inside it, or nothing for a path outside it. */
function partsIn(folder: string, path: string): string[] | undefined {
    const root = folder.replace(/\\+$/, '');
    if (!path.toLowerCase().startsWith(`${root.toLowerCase()}\\`)) return undefined;
    return path
        .slice(root.length + 1)
        .split('\\')
        .filter((part) => part !== '');
}

/** The folders a walk skips, as the core's does (TREE-1.3). */
function isSkipped(name: string): boolean {
    return /^(\.git|\.claude|node_modules)$/i.test(name);
}

/** The documents in a folder on the fake disk, as a walk finds them. */
function documentsIn(path: string): Found[] {
    return [...files.keys()].filter(isMarkdown).flatMap((file) => {
        const parts = partsIn(path, file);
        return parts && !parts.some(isSkipped) ? [{ path: file, parts }] : [];
    });
}

/** Walks a folder on the fake disk, as the core does: its documents, in batches of one, then how it ended. */
function walkFolder(path: string, id: number): void {
    const found = documentsIn(path);
    setTimeout(() => {
        void (async () => {
            if (openFolder?.id !== id) return;
            for (const [index, document] of found.entries()) {
                const scan: FolderScan = { id, found: [document], documents: index + 1, end: null };
                await emit('folder-scan', scan);
                if (openFolder?.id !== id) return;
            }
            if (!holdScan && openFolder?.id === id) {
                await emit('folder-scan', {
                    id,
                    found: [],
                    documents: found.length,
                    end: 'complete',
                } satisfies FolderScan);
            }
            // A test that ends before the walk does has taken the fake core away.
        })().catch(() => undefined);
    }, 0);
}

/**
 * Searches documents as the core does, more simply: each line on its own, without its emphasis, its backticks, its
 * footnotes' marks and its links' addresses, which are found as not shown. It first says it has found nothing yet, as
 * a search that takes a while does.
 */
function searchFiles(
    id: number,
    paths: string[],
    query: { text: string; matchCase: boolean; wholeWord: boolean },
): void {
    const escaped = query.text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&').replace(/\s+/g, '\\s+');
    const pattern = new RegExp(query.wholeWord ? `(?<!\\w)${escaped}(?!\\w)` : escaped, query.matchCase ? 'gu' : 'giu');
    const matchesIn = (text: string, line: number, shown: boolean) =>
        [...text.matchAll(pattern)].map((match) => ({
            line,
            before: text.slice(0, match.index),
            text: match[0],
            after: text.slice(match.index + match[0].length),
            shown,
        }));
    const found = paths.flatMap((path) => {
        const matches = (files.get(path)?.text ?? '').split('\n').flatMap((source, index) => {
            const addresses = [...source.matchAll(/\]\(([^)]*)\)/g)].map((link) => link[1] ?? '');
            const text = source.replace(/\]\([^)]*\)/g, '').replace(/\[\^[^\]]*\]|^#+ |[*`[]/g, '');
            return [
                ...matchesIn(text, index + 1, true),
                ...addresses.flatMap((address) => matchesIn(address, index + 1, false)),
            ];
        });
        return matches.length > 0 ? [{ path, matches }] : [];
    });
    if (holdSearch) searchesHeld.set(id, paths.length);
    setTimeout(() => {
        void (async () => {
            await emit('search', { id, found: [], searched: 0, end: null } satisfies SearchFound);
            await emit('search', { id, found, searched: paths.length, end: null } satisfies SearchFound);
            if (!holdSearch) {
                await emit('search', { id, found: [], searched: paths.length, end: 'complete' } satisfies SearchFound);
            }
        })().catch(() => undefined);
    }, 0);
}

function isMarkdown(path: string): boolean {
    return /\.(md|markdown)$/i.test(path);
}

function kindOf(path: string): PathKind {
    if (unreachable(path)) return 'unavailable';
    if (files.has(path)) return isMarkdown(path) ? 'document' : 'other';
    if (path.endsWith('\\')) return kindOf(path.slice(0, -1));
    if (emptyFolders.has(path)) return 'folder';
    // Folders are compared without case, as on Windows.
    if ([...files.keys()].some((file) => partsIn(path, file))) return 'folder';
    return 'missing';
}

/** A recent, as `get_recents` sees it: there as the kind it was, gone, or out of reach for now. */
function recent(path: string, kind: 'folder' | 'document'): Recent {
    const found = kindOf(path);
    return { path, exists: found === kind, unavailable: found === 'unavailable' };
}

async function answerLater(command: string, args: unknown): Promise<unknown> {
    if (failing.has(command)) throw new Error(`${command} failed`);
    const waits = waitsFor(command, args);
    if (waits.length > 0) await Promise.all(waits);
    const delay = delays.get(command) ?? 0;
    if (delay > 0) {
        // The answer is what the fake disk holds when the call is made, as a read that started then would see.
        const answered = (async () => answer(command, args))();
        await new Promise((resolve) => setTimeout(resolve, delay));
        return answered;
    }
    return answer(command, args);
}

function answer(command: string, args: unknown): unknown {
    const { path, paths } = (args ?? {}) as { path?: string; paths?: string[] };
    switch (command) {
        case 'app_info':
            return fakeAppInfo;
        case 'startup': {
            const reload = startupAsked;
            startupAsked = true;
            // As in the core, a reloaded window opens its folder again from scratch, numbered from the start.
            if (reload) {
                openFolder = undefined;
                newestOpening = 0;
                watched.clear();
            }
            return { paths: reload ? [] : startup, reload };
        }
        case 'get_session': {
            const note = sessionNote ?? null;
            sessionNote = undefined;
            return { session: lastSession, endedEmpty, note };
        }
        case 'save_session': {
            const { window, folder } = args as { window: Session; folder: Session | null };
            sessionSaves++;
            if (window.folder === null && window.tabs.length === 0) endedEmpty = true;
            else [lastSession, endedEmpty] = [window, false];
            if (folder?.folder != null && folderSessions.has(folderKey(folder.folder))) {
                folderSessions.set(folderKey(folder.folder), folder);
            }
            return null;
        }
        case 'get_recents':
            return {
                folders: recentFolders.map((folder) => recent(folder, 'folder')),
                files: recentFiles.map((file) => recent(file, 'document')),
            } satisfies Recents;
        case 'note_recent_files':
            recentFiles = noteRecents(recentFiles, paths ?? []);
            return null;
        case 'remove_recent': {
            const { list } = args as { list: RecentList };
            const keep = (other: string) => folderKey(other) !== folderKey(path ?? '');
            if (list === 'folders') {
                recentFolders = recentFolders.filter(keep);
                if (path !== undefined) folderSessions.delete(folderKey(path));
            } else recentFiles = recentFiles.filter(keep);
            void emit('recents-changed', null).catch(() => undefined);
            return null;
        }
        case 'close_window':
            windowCloses++;
            return null;
        case 'finish_closing':
            closed = true;
            return null;
        case 'folder_session':
            return path === undefined ? null : (folderSessions.get(folderKey(path)) ?? null);
        case 'pick_documents':
            dialogs++;
            return picks;
        case 'pick_folder':
            dialogs++;
            return pickedFolder ?? null;
        case 'confirm_open_folder': {
            const { current } = args as { current: string | null };
            if (current === null && !/^[a-z]:\\?$/i.test(path ?? '')) return true;
            folderQuestions.push({ path: path ?? '', current });
            return confirmAnswer;
        }
        case 'open_folder': {
            const { id } = args as { id: number };
            // As in the core, only the newest opening or closing counts.
            if (id < newestOpening) return false;
            newestOpening = id;
            if (path !== undefined && unreachable(path)) throw 'The network path was not found.';
            if (path === undefined || kindOf(path) !== 'folder') throw 'The folder was not found';
            if (unreadableFolders.has(path)) throw 'Access is denied.';
            openFolder = { path, id };
            folderOpenings++;
            if (!folderSessions.has(folderKey(path))) folderSessions.set(folderKey(path), null);
            recentFolders = noteRecents(recentFolders, [path]);
            walkFolder(path, id);
            return false;
        }
        case 'stop_folder_scan': {
            const open = openFolder;
            if (open?.id !== (args as { id: number }).id) return null;
            if (holdScan) {
                const documents = documentsIn(open.path).length;
                void emit('folder-scan', { id: open.id, found: [], documents, end: 'stopped' } satisfies FolderScan);
            }
            return null;
        }
        case 'close_folder': {
            const { id } = args as { id: number };
            if (id < newestOpening) return null;
            newestOpening = id;
            closedFolders.push(id);
            openFolder = undefined;
            return null;
        }
        case 'search_documents': {
            const { id, query, changed } = args as {
                id: number;
                query: { text: string; matchCase: boolean; wholeWord: boolean };
                changed: boolean;
            };
            searches.push({ id, paths: paths ?? [], text: query.text, changed });
            searchFiles(id, paths ?? [], query);
            return null;
        }
        case 'stop_search': {
            const { id } = args as { id: number };
            const searched = searchesHeld.get(id);
            if (searched !== undefined) {
                void emit('search', { id, found: [], searched, end: 'stopped' } satisfies SearchFound);
            }
            searchesHeld.delete(id);
            return null;
        }
        case 'inspect_paths':
            return (paths ?? []).map((path) => ({ path, kind: kindOf(path) }));
        case 'read_document': {
            const file = path === undefined ? undefined : files.get(path);
            if (path === undefined || !isMarkdown(path)) throw { kind: 'notMarkdown' } satisfies ReadError;
            if (unreachable(path)) {
                throw {
                    kind: 'unreadable',
                    message: "The drive or share it's on can't be reached.",
                } satisfies ReadError;
            }
            if (!file) throw { kind: 'notFound' } satisfies ReadError;
            const reason = unreadable.get(path);
            if (reason !== undefined) throw { kind: 'unreadable', message: reason } satisfies ReadError;
            const size = file.size ?? new TextEncoder().encode(file.text).length;
            if (size > READ_LIMIT) throw { kind: 'tooLarge', size } satisfies ReadError;
            return {
                text: file.text,
                size,
                notUtf8: file.notUtf8 ?? false,
            } satisfies DocumentText;
        }
        case 'watch_document':
            if (path !== undefined && unwatchable.has(path)) throw 'The system refused to watch it.';
            if (path !== undefined && unreachable(path)) throw 'The network path was not found.';
            if (path !== undefined) watched.add(path);
            return null;
        case 'unwatch_document':
            if (path !== undefined) watched.delete(path);
            return null;
        case 'get_settings': {
            const note = settingsNote ?? null;
            settingsNote = undefined;
            return { settings, note };
        }
        case 'update_settings': {
            if (settingsFail !== undefined) throw settingsFail;
            const { change } = args as { change: Partial<Settings> };
            settings = { ...settings, ...change };
            return settings;
        }
        case 'restore_defaults': {
            defaultsQuestions++;
            if (!confirmDefaults) return null;
            const { webImages, width, theme, font, reopenSession, smoothScrolling, checkForUpdates } = defaultSettings;
            const defaults = { webImages, width, theme, font, reopenSession, smoothScrolling, checkForUpdates };
            void changeFakeSettings(defaults).catch(() => undefined);
            if (settingsFail !== undefined) throw settingsFail;
            return null;
        }
        case 'open_preferences':
            preferencesOpened++;
            return null;
        case 'open_link': {
            const { url } = args as { url: string };
            if (!/^(https?|mailto):/i.test(url)) throw 'Only web and mail links open outside Arkdo';
            opened.push(url);
            return null;
        }
        case 'open_repository':
            repositoryOpened++;
            return null;
        case 'open_credits':
            creditsOpened++;
            return null;
        case 'reveal_path':
            if (path === undefined || kindOf(path) === 'missing') throw 'The path was not found';
            revealed.push(path);
            return null;
        case 'allow_images':
            return (paths ?? []).map((image): ImageAccess => {
                if (!files.has(image)) return 'missing';
                return IMAGE.test(image) ? 'allowed' : 'notImage';
            });
        case 'show_context_menu':
            menus.push((args as { menu: ContextMenu }).menu);
            menuPlaces.push((args as { at: [number, number] | null }).at);
            return null;
        case 'set_menu_state':
            menuState = (args as { state: MenuState }).state;
            return null;
        case 'open_diagrams':
            diagramsOpened++;
            // A page that fails to load never says it's ready.
            if (diagramsLoad) void sayDiagramsReady().catch(() => undefined);
            return null;
        case 'draw_diagram': {
            const { id, source, theme } = args as { id: number; source: string; theme: DiagramTheme };
            diagramsAsked.push(source);
            if (!diagramsHang(source)) void drawInFrame(id, source, theme).catch(() => undefined);
            return null;
        }
        case 'close_diagrams':
            void diagramsFrame?.then((frame) => frame.remove());
            diagramsFrame = undefined;
            return null;
        case 'plugin:window|set_title':
            title = String((args as { value?: unknown }).value);
            return null;
        default:
            throw new Error(`The fake core has no command ${command}`);
    }
}
