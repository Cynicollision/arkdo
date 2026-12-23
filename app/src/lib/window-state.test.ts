import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test, vi } from 'vitest';
import {
    deleteFakeFile,
    fakeFolderOpenings,
    fakeFolderSession,
    fakeOpenedLinks,
    fakeOpenFolder,
    fakeRevealed,
    fakeSession,
    fakeSettings,
    fakeWatched,
    installFakeCore,
    setFakeDelay,
    setFakeFailing,
    setFakeFile,
    setFakeFilesUnreported,
    setFakeOffline,
} from '../fake/fake-core.ts';
import type { RenderOptions } from '../document/render-client.ts';
import { Settings } from './settings.svelte.ts';
import { WindowState } from './window-state.svelte.ts';

const rendering = vi.hoisted(() => ({
    fails: false,
    replaced: false,
    delay: 0,
    options: [] as (RenderOptions | undefined)[],
}));

vi.mock('../document/render-client.ts', async (original) => {
    const real = await original<typeof import('../document/render-client.ts')>();
    return {
        ...real,
        renderInWorker: async (source: string, options?: RenderOptions) => {
            rendering.options.push(options);
            await new Promise((resolve) => setTimeout(resolve, rendering.delay));
            if (rendering.fails) throw new Error('the renderer broke');
            if (rendering.replaced) throw new real.RenderReplaced();
            return real.renderInWorker(source);
        },
    };
});

afterEach(() => {
    rendering.fails = false;
    rendering.replaced = false;
    rendering.delay = 0;
    rendering.options = [];
    clearMocks();
});

const path = 'C:\\docs\\notes.md';

test('APP-4.2 a document that fails to render shows its source and the error, never an empty page', async () => {
    installFakeCore({ files: { [path]: '# Notes' } });
    rendering.fails = true;
    const state = new WindowState();
    await state.openDocument(path);
    expect(state.document?.shown).toEqual({
        kind: 'plain',
        text: '# Notes',
        reason: 'failed',
        error: 'Error: the renderer broke',
    });
});

test('APP-4.2 a render a newer one replaced leaves what’s shown to the newer one', async () => {
    installFakeCore({ files: { [path]: '# Notes' } });
    const state = new WindowState();
    await state.openDocument(path);
    const shown = state.document?.shown;
    await setFakeFile(path, '# Saved');
    rendering.replaced = true;
    await state.changed({ path, exists: true });
    expect(state.document?.shown).toBe(shown);
});

test('VIEW-7.4 Render Anyway renders a file over the limit as a large one, and others as ordinary', async () => {
    const small = 'C:\\docs\\small.md';
    installFakeCore({ files: { [path]: 'Text. '.repeat(200_000), [small]: '# Small' } });
    const state = new WindowState();
    await state.openDocument(small);
    await state.openDocument(path);
    await state.document?.showAnyway();
    expect(state.document?.shown?.kind).toBe('rendered');
    expect(rendering.options.map((options) => options?.large)).toEqual([false, true]);
    expect(rendering.options[1]?.document).toBe(state.document);
});

test('VIEW-7.4 Render Anyway during a reload renders what the reload reads', async () => {
    const large = 'Text. '.repeat(200_000);
    installFakeCore({ files: { [path]: large } });
    const state = new WindowState();
    await state.openDocument(path);
    await setFakeFile(path, `# Saved\n\n${large}`);
    setFakeDelay('read_document', 200);
    const reloading = state.changed({ path, exists: true });
    await state.document?.showAnyway();
    await reloading;
    const shown = state.document?.shown;
    expect(shown?.kind === 'rendered' && shown.html).toContain('Saved</h1>');
    expect(rendering.options).toHaveLength(1);
});

test('FILE-6.3 a reload still finishing when the file is deleted doesn’t clear the banner', async () => {
    installFakeCore({ files: { [path]: '# Notes' } });
    const state = new WindowState();
    await state.openDocument(path);
    await setFakeFile(path, '# Saved');
    setFakeDelay('read_document', 200);
    const reloading = state.changed({ path, exists: true });
    await deleteFakeFile(path);
    await state.changed({ path, exists: false });
    await reloading;
    expect(state.document?.deleted).toBe(true);
    expect(state.document?.readError).toBeUndefined();
});

test('FILE-1.3 an older open finishing late still opens its tab, behind the newer one', async () => {
    const other = 'C:\\docs\\other.md';
    installFakeCore({ files: { [path]: '# Notes', [other]: '# Other' } });
    const state = new WindowState();
    setFakeDelay('inspect_paths', 200);
    const first = state.open([path]);
    setFakeDelay('inspect_paths', 0);
    const second = state.open([other]);
    await Promise.all([first, second]);
    expect(state.document?.path).toBe(other);
    expect(state.tabs.map((tab) => tab.document.path)).toEqual([other, path]);
});

test('VIEW-3.1 a link to another document opens it in the window, at its heading', async () => {
    const other = 'C:\\docs\\other.md';
    installFakeCore({ files: { [path]: '# Notes', [other]: '# Other' } });
    const state = new WindowState();
    await state.openDocument(path);
    await state.follow({ kind: 'local', path: other, heading: 'user-content-other' });
    expect(state.document?.path).toBe(other);
    expect(state.document?.scrollTo).toEqual({ id: 'user-content-other' });
});

test('VIEW-3.1 a link to the document itself with a heading scrolls there', async () => {
    installFakeCore({ files: { [path]: '# Notes' } });
    const state = new WindowState();
    await state.openDocument(path);
    const open = state.document;
    await state.follow({ kind: 'local', path, heading: 'user-content-notes' });
    expect(state.document).toBe(open);
    expect(open?.scrollTo).toEqual({ id: 'user-content-notes' });
});

test('VIEW-3.3 a web link opens in the system’s browser', async () => {
    installFakeCore({ files: { [path]: '# Notes' } });
    const state = new WindowState();
    await state.follow({ kind: 'web', url: 'https://example.com/' });
    expect(fakeOpenedLinks()).toEqual(['https://example.com/']);
});

test('VIEW-3.4 a link to another file or a folder shows it in the file manager', async () => {
    const program = 'C:\\docs\\setup.exe';
    installFakeCore({ files: { [path]: '# Notes', [program]: '' } });
    const state = new WindowState();
    await state.openDocument(path);
    await state.follow({ kind: 'local', path: program, heading: undefined });
    await state.follow({ kind: 'local', path: 'C:\\docs', heading: undefined });
    expect(fakeRevealed()).toEqual([program, 'C:\\docs']);
    expect(state.document?.path).toBe(path);
});

test('VIEW-3.5 a link to a file that doesn’t exist says so and goes nowhere', async () => {
    installFakeCore({ files: { [path]: '# Notes' } });
    const state = new WindowState();
    await state.openDocument(path);
    await state.follow({ kind: 'local', path: 'C:\\docs\\gone.md', heading: undefined });
    expect(state.notice).toBe('File not found: C:\\docs\\gone.md');
    expect(state.document?.path).toBe(path);
    expect(fakeRevealed()).toEqual([]);
});

const withImages = '# Images\n\n![Here](a.png)\n\n![Web](https://example.com/b.png)';

function images(state: WindowState): { srcs: (string | null)[]; held: number } {
    const shown = state.document?.shown;
    const template = document.createElement('template');
    template.innerHTML = shown?.kind === 'rendered' ? shown.html : '';
    return {
        srcs: [...template.content.querySelectorAll('img')].map((image) => image.getAttribute('src')),
        held: template.content.querySelectorAll('[data-image="held"]').length,
    };
}

test('VIEW-3.6 VIEW-4.2 a document’s images on disk show and its web images are held back', async () => {
    installFakeCore({ files: { [path]: withImages, 'C:\\docs\\a.png': '' } });
    const state = new WindowState();
    await state.openDocument(path);
    expect(images(state)).toEqual({ srcs: ['http://asset.localhost/C%3A%5Cdocs%5Ca.png'], held: 1 });
    expect(state.document?.asksAboutWebImages).toBe(true);
});

/** How many of the document's images on disk wait for the core. */
function waiting(state: WindowState): number {
    const shown = state.document?.shown;
    return shown?.kind === 'rendered' ? shown.html.split('data-image="waiting"').length - 1 : 0;
}

test('APP-4.2 VIEW-3.6 a document shows before the core has looked at its images, which show once it has', async () => {
    installFakeCore({ files: { [path]: withImages, 'C:\\docs\\a.png': '' } });
    const state = new WindowState();
    setFakeDelay('allow_images', 1500);
    await state.openDocument(path);
    expect([images(state).srcs, waiting(state)]).toEqual([[], 1]);
    // Loading the web images meanwhile holds.
    await state.document?.showWebImages();
    expect([images(state).srcs, waiting(state)]).toEqual([['https://example.com/b.png'], 1]);
    await expect
        .poll(() => images(state).srcs)
        .toEqual(['http://asset.localhost/C%3A%5Cdocs%5Ca.png', 'https://example.com/b.png']);
    expect(waiting(state)).toBe(0);
});

test('APP-4.2 VIEW-5.3 a reload whose images are slow to look at keeps those it showed', async () => {
    installFakeCore({ files: { [path]: withImages, 'C:\\docs\\a.png': '' } });
    const state = new WindowState();
    await state.openDocument(path);
    setFakeDelay('allow_images', 1500);
    await setFakeFile(path, `${withImages}\n\nSaved.`);
    await state.changed({ path, exists: true });
    const shown = state.document?.shown;
    expect(shown?.kind === 'rendered' && shown.html).toContain('Saved.');
    expect(images(state).srcs).toEqual(['http://asset.localhost/C%3A%5Cdocs%5Ca.png']);
});

test('VIEW-4.3 Load Images loads this document’s web images, reloads included', async () => {
    installFakeCore({ files: { [path]: withImages, 'C:\\docs\\a.png': '' } });
    const state = new WindowState();
    await state.openDocument(path);
    await state.document?.showWebImages();
    expect(images(state).srcs).toContain('https://example.com/b.png');
    expect(state.document?.asksAboutWebImages).toBe(false);
    await setFakeFile(path, `${withImages}\n\nMore.`);
    await state.changed({ path, exists: true });
    expect(images(state).srcs).toContain('https://example.com/b.png');
    expect(fakeSettings().webImages).toBe('ask');
});

test('VIEW-4.4 Always Load stores the setting and loads the images', async () => {
    installFakeCore({ files: { [path]: withImages } });
    const state = new WindowState();
    await state.openDocument(path);
    await state.setWebImages('always');
    expect(fakeSettings().webImages).toBe('always');
    expect(images(state)).toEqual({ srcs: ['https://example.com/b.png'], held: 0 });
    expect(state.document?.asksAboutWebImages).toBe(false);
});

test('VIEW-4.5 with Never load, web images stay placeholders and nothing asks', async () => {
    installFakeCore({ files: { [path]: withImages }, settings: { webImages: 'never' } });
    const settings = new Settings();
    await settings.load();
    const state = new WindowState(settings);
    await state.openDocument(path);
    expect(images(state).held).toBe(1);
    expect(state.document?.asksAboutWebImages).toBe(false);
    await state.document?.showWebImages();
    expect(images(state).held).toBe(1);
});

test('PREF-1.2 a setting that can’t be stored still holds, and says so', async () => {
    installFakeCore({ files: { [path]: withImages }, settingsFail: 'the disk is full' });
    const state = new WindowState();
    await state.openDocument(path);
    await state.setWebImages('always');
    expect(state.settings.webImages).toBe('always');
    expect(state.notice).toContain('the disk is full');
});

test('VIEW-4.3 Load Images during a reload doesn’t cancel the reload, and its images load', async () => {
    installFakeCore({ files: { [path]: withImages } });
    const state = new WindowState();
    await state.openDocument(path);
    await setFakeFile(path, `${withImages}\n\nSaved.`);
    setFakeDelay('read_document', 200);
    const reloading = state.changed({ path, exists: true });
    await state.document?.showWebImages();
    await reloading;
    const shown = state.document?.shown;
    expect(shown?.kind === 'rendered' && shown.html).toContain('Saved.');
    expect(images(state).srcs).toContain('https://example.com/b.png');
});

test('VIEW-3.1 a link followed while another open is under way doesn’t replace what opened later', async () => {
    const slow = 'C:\\docs\\slow.md';
    const fast = 'C:\\docs\\fast.md';
    installFakeCore({ files: { [path]: '# Notes', [slow]: '# Slow', [fast]: '# Fast' } });
    const state = new WindowState();
    await state.openDocument(path);
    setFakeDelay('inspect_paths', 200);
    const following = state.follow({ kind: 'local', path: slow, heading: undefined });
    setFakeDelay('inspect_paths', 0);
    await state.open([fast]);
    await following;
    expect(state.document?.path).toBe(fast);
});

test('PREF-3.1 the note about settings that couldn’t be read is given once', async () => {
    installFakeCore({ settingsNote: 'Your settings couldn’t be read.' });
    expect(await new Settings().load()).toBe('Your settings couldn’t be read.');
    expect(await new Settings().load()).toBeUndefined();
});

test('HOME-3.1 the session keeps the tabs in order with their pins and places, and the active one', async () => {
    const [a, b] = ['C:\\docs\\a.md', 'C:\\docs\\b.md'];
    installFakeCore({ files: { [a]: '# A', [b]: '# B' } });
    const state = new WindowState();
    await state.open([a, b]);
    const place = { line: 3, tag: 'p', text: 'Hello', offset: -2, height: 20 };
    const [first] = state.tabs;
    if (first) {
        state.pin(first);
        first.place = place;
    }
    expect(state.session()).toEqual({
        folder: null,
        tabs: [
            { path: a, pinned: true, place },
            { path: b, pinned: false },
        ],
        active: 1,
        expanded: [],
    });
    expect(state.folderSession()).toBeNull();
});

test('HOME-3.2 a file or link on a share that can’t be reached says so, rather than that it isn’t found', async () => {
    const shared = '\\\\nas\\notes\\a.md';
    installFakeCore({ files: { [path]: '# Notes', [shared]: '# A' }, offline: ['\\\\nas\\notes'] });
    const state = new WindowState();
    await state.open([shared]);
    expect(state.notice).toBe(`Can't be reached right now: ${shared}`);
    expect(state.tabs).toEqual([]);
    await state.openDocument(path);
    state.notice = undefined;
    await state.follow({ kind: 'local', path: shared, heading: undefined });
    expect(state.notice).toBe(`Can't be reached right now: ${shared}`);
    expect(state.tabs.map((tab) => tab.document.path)).toEqual([path]);
});

test('TAB-4.4 a folder replaced takes its tabs, its closed tabs and its history steps with it', async () => {
    const [repo, other] = ['C:\\repo', 'C:\\other'];
    const [readme, guide, loose, index] = [`${repo}\\README.md`, `${repo}\\guide.md`, 'C:\\loose.md', `${other}\\i.md`];
    installFakeCore({ files: { [readme]: '# R', [guide]: '# G', [loose]: '# L', [index]: '# I' } });
    const state = new WindowState();
    const paths = () => state.tabs.map((tab) => tab.document.path);
    await state.openFolder(repo, { how: 'replace' });
    await state.open([guide]);
    state.closeTab();
    await state.open([readme]);
    await state.open([loose]);
    expect(state.closed.map((record) => record.path)).toEqual([guide]);
    expect(state.canGoBack).toBe(true);

    await state.openFolder(other, { how: 'replace' });
    expect(paths()).toEqual([loose]);
    expect(state.closed).toEqual([]);
    expect(state.canGoBack).toBe(false);
    await state.reopenClosed();
    expect(paths()).toEqual([loose]);

    // Opening the folder again is what brings its tabs back (HOME-3.4).
    await state.openFolder(repo, { how: 'replace' });
    expect(paths()).toEqual([loose, readme]);
});

test('TAB-4.4 Close Folder keeps the history around the steps it drops', async () => {
    const repo = 'C:\\repo';
    const [readme, a, b] = [`${repo}\\README.md`, 'C:\\a.md', 'C:\\b.md'];
    installFakeCore({ files: { [readme]: '# R', [a]: '# A', [b]: '# B' } });
    const state = new WindowState();
    await state.openFolder(repo, { how: 'replace' });
    await state.open([a]);
    await state.open([readme]);
    await state.open([a]);
    await state.open([b]);
    await state.closeFolder();
    // a, README, a, b becomes a, b: Back goes to a, and no further.
    await state.goBy(-1);
    expect(state.active?.document.path).toBe(a);
    expect(state.canGoBack).toBe(false);
    expect(state.canGoForward).toBe(true);
});

test('TAB-4.4 TAB-5.2 Close Folder keeps a heading’s steps in a document outside it', async () => {
    const repo = 'C:\\repo';
    const [readme, loose] = [`${repo}\\README.md`, 'C:\\loose.md'];
    installFakeCore({ files: { [readme]: '# R', [loose]: '# L\n\n## Part' } });
    const state = new WindowState();
    await state.openFolder(repo, { how: 'replace' });
    await state.open([loose]);
    state.goToHeading('part');
    await state.closeFolder();
    expect(state.canGoBack).toBe(true);
    await state.goBy(-1);
    expect(state.active?.document.path).toBe(loose);
    expect(state.canGoBack).toBe(false);
});

test('TAB-5.3 Back to a tab whose step has no place keeps the tab’s place', async () => {
    const [a, b] = ['C:\\docs\\a.md', 'C:\\docs\\b.md'];
    installFakeCore({ files: { [a]: '# A', [b]: '# B' } });
    const state = new WindowState();
    // Opened at once, a is left before its view takes over, so its step has no place.
    await state.open([a, b]);
    const place = { line: 3, tag: 'p', text: 'Hello', offset: -2, height: 20 };
    const first = state.tabOf(a);
    if (first) first.place = place;
    await state.goBy(-1);
    expect(state.active).toBe(first);
    expect(first?.place).toEqual(place);
});

test('TAB-5.3 Back to a step left at the top returns to the top, whatever the tab’s place since', async () => {
    const [a, b] = ['C:\\docs\\a.md', 'C:\\docs\\b.md'];
    installFakeCore({ files: { [a]: '# A', [b]: '# B' } });
    const state = new WindowState();
    const place = { line: 3, tag: 'p', text: 'Hello', offset: -2, height: 20 };
    const reading = (path: string, at: typeof place | undefined) => {
        const tab = state.tabOf(path);
        if (tab) state.reader = { document: tab.document, place: () => at };
    };
    await state.open([a]);
    reading(a, undefined);
    await state.open([b]);
    reading(b, undefined);
    const first = state.tabOf(a);
    if (first) state.activate(first);
    reading(a, place);
    const second = state.tabOf(b);
    if (second) state.activate(second);
    // a (left at the top), b, a (left at `place`), b: three steps back is a at the top.
    await state.goBy(-1);
    expect(first?.place).toEqual(place);
    await state.goBy(-1);
    await state.goBy(-1);
    expect(state.active).toBe(first);
    expect(first?.place).toBeUndefined();
});

test('TAB-1.5 a tab closed during a drag isn’t moved back', async () => {
    const [a, b] = ['C:\\docs\\a.md', 'C:\\docs\\b.md'];
    installFakeCore({ files: { [a]: '# A', [b]: '# B' } });
    const state = new WindowState();
    await state.open([a, b]);
    const first = state.tabOf(a);
    state.closeTab(first);
    if (first) state.move(first, true, 0);
    expect(state.tabs.map((tab) => [tab.document.path, tab.pinned])).toEqual([[b, false]]);
});

test('HOME-3.2 a session brought back returns each tab to its place, and ignores a place it can’t read', async () => {
    const [a, b] = ['C:\\docs\\a.md', 'C:\\docs\\b.md'];
    installFakeCore({ files: { [a]: '# A', [b]: '# B' } });
    const state = new WindowState();
    const place = { line: 3, tag: 'p', text: 'Hello', offset: -2, height: 20 };
    await state.restore({
        folder: null,
        tabs: [
            { path: a, pinned: false, place },
            { path: b, pinned: true, place: { line: 'three' } },
        ],
        active: 0,
        expanded: [],
    });
    expect(state.tabs.map((tab) => [tab.document.path, tab.pinned, tab.place])).toEqual([
        [b, true, undefined],
        [a, false, place],
    ]);
    expect(state.active?.document.path).toBe(a);
    // Only the tab shown is read now; the other is read when it's shown (VIEW-5.4).
    await expect.poll(() => state.active?.document.shown?.kind).toBe('rendered');
    expect(state.tabs[0]?.document.shown).toBeUndefined();
});

const repo = 'C:\\repo';
const other = 'C:\\other';
const readme = `${repo}\\README.md`;
const folders = { [readme]: '# Readme', [`${other}\\index.md`]: '# Other' };

test('FILE-5.1 FILE-6.2 the core’s events about an older opening of the folder are ignored', async () => {
    installFakeCore({ files: folders });
    const state = new WindowState();
    await state.openFolder(repo, { how: 'replace' });
    const older = state.folder?.id ?? 0;
    await state.rescan();
    const newer = state.folder?.id ?? 0;
    expect(newer).toBeGreaterThan(older);
    // The window state is told the core's events here, as App does.
    state.scanned({ id: newer, found: [{ path: readme, parts: ['README.md'] }], documents: 1, end: 'complete' });
    const found = [{ path: `${repo}\\late.md`, parts: ['late.md'] }];
    state.scanned({ id: older, found, documents: 2, end: null });
    state.folderChanged({ id: older, added: found, removed: [], exists: false, rescan: false });
    expect(state.folder?.rows.map((row) => row.name)).toEqual(['README.md']);
    expect(state.folder?.gone).toBe(false);
    state.folderChanged({ id: newer, added: found, removed: [], exists: null, rescan: false });
    expect(state.folder?.rows.map((row) => row.name)).toEqual(['late.md', 'README.md']);
});

test('FILE-4.1 of two folder openings that overlap, the later wins', async () => {
    installFakeCore({ files: folders });
    const state = new WindowState();
    setFakeDelay('folder_session', 100);
    const first = state.openFolder(repo, { how: 'replace' });
    setFakeDelay('folder_session', 0);
    const second = state.openFolder(other, { how: 'replace' });
    await Promise.all([first, second]);
    expect(state.folder?.path).toBe(other);
    expect(fakeOpenFolder()).toBe(other);
});

test('FILE-4.1 a folder still being looked at doesn’t replace one asked for after it', async () => {
    installFakeCore({ files: { ...folders, [path]: '# Notes' } });
    const state = new WindowState();
    setFakeDelay('inspect_paths', 100);
    const first = state.open([repo], 'replace');
    setFakeDelay('inspect_paths', 0);
    await state.openFolder(other, { how: 'replace' });
    await first;
    expect(state.folder?.path).toBe(other);
    expect(fakeOpenFolder()).toBe(other);
    // Of two opens that overlap, the later one's folder wins, and a document opened since doesn't stop it.
    setFakeDelay('inspect_paths', 100);
    const older = state.open([repo], 'replace');
    setFakeDelay('inspect_paths', 0);
    const newer = state.open([other], 'replace');
    await Promise.all([older, newer]);
    expect(state.folder?.path).toBe(other);
    setFakeDelay('inspect_paths', 100);
    const folder = state.open([repo], 'replace');
    setFakeDelay('inspect_paths', 0);
    await state.open([path]);
    await folder;
    expect(state.folder?.path).toBe(repo);
});

test('FILE-2.3 Close Folder while another folder is looked at leaves none open', async () => {
    installFakeCore({ files: folders });
    const state = new WindowState();
    await state.openFolder(repo, { how: 'replace' });
    setFakeDelay('inspect_paths', 100);
    const opening = state.open([other], 'replace');
    await state.closeFolder();
    await opening;
    expect(state.folder).toBeUndefined();
});

test('FILE-2.3 Close Folder while another folder is opening leaves none open', async () => {
    installFakeCore({ files: folders });
    const state = new WindowState();
    await state.openFolder(repo, { how: 'replace' });
    setFakeDelay('folder_session', 100);
    const opening = state.openFolder(other, { how: 'replace' });
    await state.closeFolder();
    await opening;
    expect(state.folder).toBeUndefined();
    expect(fakeOpenFolder()).toBeUndefined();
});

test('FILE-4.1 FILE-6.2 a rescan doesn’t stop another folder that’s being opened', async () => {
    installFakeCore({ files: folders });
    const state = new WindowState();
    await state.openFolder(repo, { how: 'replace' });
    state.scanned({ id: state.folder?.id ?? 0, found: [], documents: 0, end: 'complete' });
    // As when a branch is switched while the question about replacing the folder shows.
    setFakeDelay('confirm_open_folder', 100);
    const opening = state.openFolder(other);
    state.folderChanged({ id: state.folder?.id ?? 0, added: [], removed: [], exists: null, rescan: true });
    await opening;
    expect(state.folder?.path).toBe(other);
    expect(fakeOpenFolder()).toBe(other);
});

test('FILE-2.3 FILE-6.2 a rescan doesn’t stop Close Folder', async () => {
    installFakeCore({ files: folders });
    const state = new WindowState();
    await state.openFolder(repo, { how: 'replace' });
    state.scanned({ id: state.folder?.id ?? 0, found: [], documents: 0, end: 'complete' });
    setFakeDelay('save_session', 100);
    const closing = state.closeFolder();
    state.folderChanged({ id: state.folder?.id ?? 0, added: [], removed: [], exists: null, rescan: true });
    await closing;
    expect(state.folder).toBeUndefined();
    expect(fakeOpenFolder()).toBeUndefined();
});

test('HOME-3.2 a folder and tabs that can’t be looked at are kept, not forgotten', async () => {
    installFakeCore({ files: folders });
    setFakeFailing('inspect_paths');
    const state = new WindowState();
    await state.restore({ folder: repo, tabs: [{ path: readme, pinned: true }], active: 0, expanded: [] });
    expect(state.folder?.path).toBe(repo);
    expect(state.tabs.map((tab) => tab.document.path)).toEqual([readme]);
    expect(state.notice).toBeUndefined();
});

test('HOME-3.4 a folder’s session isn’t saved while its tabs are coming back', async () => {
    installFakeCore({
        files: folders,
        folderSessions: { [repo]: { folder: repo, tabs: [{ path: readme, pinned: true }], active: 0, expanded: [] } },
    });
    const state = new WindowState();
    state.markSessionSaved();
    setFakeDelay('inspect_paths', 100);
    const opening = state.openFolder(repo, { how: 'replace' });
    await expect.poll(() => state.folder?.path).toBe(repo);
    await state.saveSession();
    // Saved now, the folder's session would have lost its tabs.
    expect(fakeSession().saves).toBe(0);
    expect(fakeFolderSession(repo)?.tabs).toEqual([{ path: readme, pinned: true }]);
    await opening;
    await state.saveSession();
    expect(fakeSession().saves).toBe(1);
    expect(fakeFolderSession(repo)?.tabs).toEqual([{ path: readme, pinned: true }]);
});

test('FILE-6.1 a tab closed while its watching starts isn’t left watched', async () => {
    installFakeCore({ files: { [path]: '# Notes' } });
    const state = new WindowState();
    setFakeDelay('watch_document', 100);
    const opening = state.openDocument(path);
    state.closeTab();
    await opening;
    expect(state.tabs).toEqual([]);
    await expect.poll(() => fakeWatched().has(path)).toBe(false);
});

/** The HTML of the document shown. */
function html(state: WindowState): string | undefined {
    const shown = state.document?.shown;
    return shown?.kind === 'rendered' ? shown.html : undefined;
}

test('FILE-6.1 a save while a session’s tab is still being watched for the first time is shown', async () => {
    installFakeCore({ files: { [path]: '# Notes' } });
    const state = new WindowState();
    setFakeDelay('watch_document', 200);
    const restoring = state.restore({ folder: null, tabs: [{ path, pinned: false }], active: 0, expanded: [] });
    await expect.poll(() => state.tabs.length).toBe(1);
    // Long enough for a read that didn't wait. No watcher is there yet to tell of the save.
    await new Promise((resolve) => setTimeout(resolve, 100));
    await setFakeFilesUnreported({ [path]: '# Saved' });
    await restoring;
    await expect.poll(() => html(state)).toContain('Saved</h1>');
});

test('FILE-6.1 a session’s tab closed while its watching starts isn’t read or left watched', async () => {
    installFakeCore({ files: { [path]: '# Notes' } });
    const state = new WindowState();
    setFakeDelay('watch_document', 100);
    const restoring = state.restore({ folder: null, tabs: [{ path, pinned: false }], active: 0, expanded: [] });
    await expect.poll(() => state.tabs.length).toBe(1);
    const closed = state.document;
    state.closeTab();
    await restoring;
    await expect.poll(() => fakeWatched().has(path)).toBe(false);
    expect(closed?.reading).toBe(false);
    expect(closed?.shown).toBeUndefined();
});

test('FILE-6.1 HOME-3.2 a save as a tab back in reach is first watched is shown', async () => {
    const share = '\\\\server\\share';
    const shared = `${share}\\notes.md`;
    installFakeCore({ files: { [shared]: '# Notes' }, offline: [share] });
    const state = new WindowState();
    await state.restore({ folder: null, tabs: [{ path: shared, pinned: false }], active: 0, expanded: [] });
    await expect.poll(() => state.document?.readError).toBeDefined();
    setFakeOffline(share, false);
    setFakeDelay('watch_document', 200);
    const retrying = state.retry();
    await expect.poll(() => html(state)).toContain('Notes</h1>');
    await setFakeFilesUnreported({ [shared]: '# Saved' });
    await retrying;
    expect(html(state)).toContain('Saved</h1>');
});

test('FILE-4.2 replacing a folder saves its session, then closes and unwatches its tabs', async () => {
    installFakeCore({ files: folders });
    const state = new WindowState();
    await state.openFolder(repo, { how: 'replace' });
    await state.open([readme]);
    const [tab] = state.tabs;
    if (tab) state.pin(tab);
    expect(fakeWatched().has(readme)).toBe(true);
    await state.openFolder(other, { how: 'replace' });
    expect(state.tabs).toEqual([]);
    expect(fakeWatched().has(readme)).toBe(false);
    expect(fakeFolderSession(repo)?.tabs).toEqual([{ path: readme, pinned: true }]);
});

test('SRCH-2.7 in a folder that’s polled, an open document is searched once, however its path is written', async () => {
    installFakeCore({ files: { 'C:\\docs\\notes.md': 'Notes' } });
    const state = new WindowState();
    await state.openFolder('C:\\docs');
    const folder = state.folder!;
    folder.polling = true;
    state.scanned({
        id: folder.id,
        found: [{ path: 'C:\\docs\\notes.md', parts: ['notes.md'] }],
        end: 'complete',
    } as never);
    await state.openDocument('c:/docs/Notes.md');
    const before = [...state.searchTargets('folder').documents];
    expect(before.map(([at]) => at)).toEqual(['C:\\docs\\notes.md']);
    state.tabs[0]!.revision = {};
    expect(state.searchTargets('folder').documents.get('C:\\docs\\notes.md')).not.toBe(before[0]![1]);
});

const loose = 'C:\\loose.md';
const paths = (state: WindowState) => state.tabs.map((tab) => tab.document.path);

test('TAB-1.4 FILE-1.2 what arrives late opens behind what was opened or chosen since', async () => {
    const [a, b] = ['C:\\docs\\a.md', 'C:\\docs\\b.md'];
    for (const since of ['tree', 'tab'] as const) {
        installFakeCore({ files: { [a]: '# A', [b]: '# B', [loose]: '# Loose' } });
        const state = new WindowState();
        await state.open([a, b]);
        setFakeDelay('inspect_paths', 100);
        const dropped = state.open([loose]);
        const first = state.tabOf(a);
        if (since === 'tree') await state.openDocument(a);
        else if (first) state.activate(first);
        await dropped;
        expect(state.document?.path).toBe(a);
        expect(paths(state)).toEqual([a, loose, b]);
    }
});

test('TAB-1.4 closing a tab meanwhile doesn’t put what arrives late behind', async () => {
    const [a, b] = ['C:\\docs\\a.md', 'C:\\docs\\b.md'];
    installFakeCore({ files: { [a]: '# A', [b]: '# B', [loose]: '# Loose' } });
    const state = new WindowState();
    await state.open([a, b]);
    setFakeDelay('inspect_paths', 100);
    const dropped = state.open([loose]);
    state.closeTab();
    await dropped;
    expect(state.document?.path).toBe(loose);
});

test('HOME-3.4 FILE-1.2 a folder’s own tabs come back behind a document opened meanwhile', async () => {
    installFakeCore({
        files: { ...folders, [loose]: '# Loose' },
        folderSessions: { [repo]: { folder: repo, tabs: [{ path: readme, pinned: false }], active: 0, expanded: [] } },
    });
    const state = new WindowState();
    setFakeDelay('inspect_paths', 100);
    const opening = state.openFolder(repo, { how: 'replace' });
    await expect.poll(() => state.folder?.path).toBe(repo);
    await state.openDocument(loose);
    await opening;
    expect(paths(state)).toEqual([loose, readme]);
    expect(state.document?.path).toBe(loose);
});

test('HOME-3.2 FILE-4.1 a session comes back behind the document and the folder opened meanwhile', async () => {
    installFakeCore({ files: { ...folders, [loose]: '# Loose', [path]: '# Notes' } });
    const state = new WindowState();
    setFakeDelay('inspect_paths', 100);
    const restoring = state.restore({
        folder: repo,
        tabs: [
            { path: readme, pinned: false },
            { path: loose, pinned: false },
        ],
        active: 0,
        expanded: [],
    });
    await state.openFolder(other, { how: 'replace' });
    await state.openDocument(path);
    await restoring;
    expect(state.folder?.path).toBe(other);
    // The session's folder was replaced, so its tabs aren't here either (FILE-4.2).
    expect(paths(state)).toEqual([path, loose]);
    expect(state.document?.path).toBe(path);
});

test('HOME-3.3 starting again lets go of what was still opening', async () => {
    installFakeCore({ files: { ...folders, [loose]: '# Loose' } });
    const state = new WindowState();
    setFakeDelay('inspect_paths', 100);
    const dropped = state.open([loose]);
    setFakeDelay('folder_session', 100);
    const opening = state.openFolder(repo, { how: 'replace' });
    await state.startAgain();
    await Promise.all([dropped, opening]);
    expect(state.folder).toBeUndefined();
    expect(state.tabs).toEqual([]);
    expect(state.alone).toBe(true);
    expect(fakeOpenFolder()).toBeUndefined();
});

test('HOME-3.3 HOME-3.4 a folder that answers while starting again saves the session doesn’t open', async () => {
    const own = { folder: repo, tabs: [{ path: readme, pinned: false }], active: 0, expanded: [] };
    installFakeCore({ files: { ...folders, [loose]: '# Loose' }, folderSessions: { [repo]: own } });
    const state = new WindowState();
    await state.openDocument(loose);
    setFakeDelay('folder_session', 50);
    const opening = state.openFolder(repo, { how: 'replace' });
    setFakeDelay('save_session', 200);
    await state.startAgain();
    await opening;
    expect(fakeFolderOpenings()).toBe(0);
    expect(fakeSession().session?.tabs).toEqual([{ path: loose, pinned: false }]);
    // Nor is a session arriving later saved half there.
    setFakeDelay('save_session', 0);
    const saves = fakeSession().saves;
    setFakeDelay('inspect_paths', 100);
    const restoring = state.restore({ ...own, folder: null });
    state.alone = false;
    await state.saveSession();
    expect(fakeSession().saves).toBe(saves);
    await restoring;
});
