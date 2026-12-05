import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test, vi } from 'vitest';
import {
    deleteFakeFile,
    fakeOpenedLinks,
    fakeRevealed,
    fakeSettings,
    installFakeCore,
    setFakeDelay,
    setFakeFile,
} from '../fake/fake-core.ts';
import { Settings } from './settings.svelte.ts';
import { WindowState } from './window-state.svelte.ts';

const rendering = vi.hoisted(() => ({ fails: false, delay: 0 }));

vi.mock('../document/render-client.ts', async (original) => {
    const real = await original<typeof import('../document/render-client.ts')>();
    return {
        renderInWorker: async (source: string) => {
            await new Promise((resolve) => setTimeout(resolve, rendering.delay));
            if (rendering.fails) throw new Error('the renderer broke');
            return real.renderInWorker(source);
        },
    };
});

afterEach(() => {
    rendering.fails = false;
    rendering.delay = 0;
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
