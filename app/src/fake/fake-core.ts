/**
 * A fake Rust core, for running the front end in a plain browser (`npm run dev:web`) and in tests.
 * It answers the commands in `src/lib/core.ts` through Tauri's own mocks, so the front end can't tell it apart.
 * Its files live in memory: change one with {@link setFakeFile} or {@link deleteFakeFile}, and a watched document
 * hears about it as it would from the real core.
 */
import { emit } from '@tauri-apps/api/event';
import { mockConvertFileSrc, mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import type {
    AppInfo,
    DocumentChanged,
    DocumentText,
    ImageAccess,
    PathKind,
    ContextMenu,
    MenuState,
    ReadError,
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
}

let files = new Map<string, FakeFile>();
let watched = new Set<string>();
let startup: string[] = [];
let picks: string[] = [];
let dialogs = 0;
let title = '';
let unreadable = new Map<string, string>();
let delays = new Map<string, number>();
const defaultSettings: Settings = { webImages: 'ask', width: '80', theme: 'system', zoom: 100 };
let settings: Settings = { ...defaultSettings };
let settingsNote: string | undefined;
let settingsFail: string | undefined;
let opened: string[] = [];
let revealed: string[] = [];
let menus: ContextMenu[] = [];
const noMenuState: MenuState = {
    documentOpen: false,
    severalTabs: false,
    closedTabs: false,
    canGoBack: false,
    canGoForward: false,
};
let menuState: MenuState = { ...noMenuState };

export interface FakeCoreOptions {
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
}

export function installFakeCore(options: FakeCoreOptions = {}): void {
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
    settings = { ...defaultSettings, ...options.settings };
    settingsNote = options.settingsNote;
    settingsFail = options.settingsFail;
    opened = [];
    revealed = [];
    menus = [];
    menuState = { ...noMenuState };
    mockWindows('main');
    mockConvertFileSrc('windows');
    mockIPC(answerLater, { shouldMockEvents: true });
}

/** The settings as the fake core stores them. */
export function fakeSettings(): Settings {
    return settings;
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

/** Makes the commands named answer after `ms` milliseconds, for calls made from now on, as a slow disk would. */
export function setFakeDelay(command: string, ms: number): void {
    delays.set(command, ms);
}

/** The documents the front end is watching. */
export function fakeWatched(): ReadonlySet<string> {
    return watched;
}

async function changed(path: string): Promise<void> {
    if (watched.has(path)) await emit('document-changed', { path, exists: files.has(path) } satisfies DocumentChanged);
}

function isMarkdown(path: string): boolean {
    return /\.(md|markdown)$/i.test(path);
}

function kindOf(path: string): PathKind {
    if (files.has(path)) return isMarkdown(path) ? 'document' : 'other';
    if (path.endsWith('\\')) return kindOf(path.slice(0, -1));
    if ([...files.keys()].some((file) => file.startsWith(`${path}\\`))) return 'folder';
    return 'missing';
}

async function answerLater(command: string, args: unknown): Promise<unknown> {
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
        case 'startup_paths':
            return startup;
        case 'pick_documents':
            dialogs++;
            return picks;
        case 'inspect_paths':
            return (paths ?? []).map((path) => ({ path, kind: kindOf(path) }));
        case 'read_document': {
            const file = path === undefined ? undefined : files.get(path);
            if (path === undefined || !isMarkdown(path)) throw { kind: 'notMarkdown' } satisfies ReadError;
            if (!file) throw { kind: 'notFound' } satisfies ReadError;
            const reason = unreadable.get(path);
            if (reason !== undefined) throw { kind: 'unreadable', message: reason } satisfies ReadError;
            return {
                text: file.text,
                size: new TextEncoder().encode(file.text).length,
                notUtf8: file.notUtf8 ?? false,
            } satisfies DocumentText;
        }
        case 'watch_document':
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
        case 'open_link': {
            const { url } = args as { url: string };
            if (!/^(https?|mailto):/i.test(url)) throw 'Only web and mail links open outside Arkdo';
            opened.push(url);
            return null;
        }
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
            return null;
        case 'set_menu_state':
            menuState = (args as { state: MenuState }).state;
            return null;
        case 'plugin:window|set_title':
            title = String((args as { value?: unknown }).value);
            return null;
        default:
            throw new Error(`The fake core has no command ${command}`);
    }
}
