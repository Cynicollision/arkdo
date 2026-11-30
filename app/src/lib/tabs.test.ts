import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test } from 'vitest';
import { deleteFakeFile, fakeWatched, installFakeCore, setFakeDelay, setFakeFile } from '../fake/fake-core.ts';
import { pathKey, tabLabels } from './tabs.ts';
import { CLOSED_TABS, WindowState } from './window-state.svelte.ts';

afterEach(() => {
    clearMocks();
});

const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((name) => `C:\\docs\\${name}.md`) as [string, string, string, string];

async function withTabs(...paths: string[]): Promise<WindowState> {
    installFakeCore({ files: Object.fromEntries(paths.map((path) => [path, `# ${path}`])) });
    const state = new WindowState();
    for (const path of paths) await state.openDocument(path);
    return state;
}

function order(state: WindowState): string[] {
    return state.tabs.map((tab) => `${tab.document.name.replace('.md', '')}${tab.pinned ? ' (pinned)' : ''}`);
}

function tab(state: WindowState, path: string) {
    const found = state.tabOf(path);
    if (!found) throw new Error(`no tab for ${path}`);
    return found;
}

test('TAB-1.2 tabs of files with the same name add the nearest folder that tells them apart', () => {
    expect(tabLabels(['C:\\repo\\README.md', 'C:\\repo\\docs\\README.md', 'C:\\repo\\notes.md'], true)).toEqual([
        { name: 'README.md', folder: 'repo' },
        { name: 'README.md', folder: 'docs' },
        { name: 'notes.md' },
    ]);
    expect(tabLabels(['C:\\a\\docs\\README.md', 'C:\\b\\docs\\README.md'], true)).toEqual([
        { name: 'README.md', folder: 'a' },
        { name: 'README.md', folder: 'b' },
    ]);
});

test('TAB-1.2 when no one folder tells them apart, the whole folder path does, as the system writes it', () => {
    expect(tabLabels(['/a/docs/README.md', '/b/docs/README.md', '/b/notes/README.md'], false)[1]).toEqual({
        name: 'README.md',
        folder: '/b/docs',
    });
    expect(tabLabels(['/README.md', '/docs/README.md'], false)[0]).toEqual({ name: 'README.md', folder: '/' });
});

test('FILE-1.4 paths are compared case-insensitively on Windows only, where / and \\ are the same', () => {
    expect(pathKey('C:\\Docs\\A.md', true)).toBe(pathKey('c:\\docs\\a.md', true));
    expect(pathKey('C:\\repo\\docs/notes.md', true)).toBe(pathKey('C:\\repo\\docs\\notes.md', true));
    expect(pathKey('/Docs/A.md', false)).not.toBe(pathKey('/docs/a.md', false));
});

test('TAB-1.4 a new tab opens to the right of the active one and becomes active', async () => {
    const state = await withTabs(a, b, c);
    state.activate(tab(state, a));
    await state.openDocument(d);
    expect(order(state)).toEqual(['a', 'd', 'b', 'c']);
    expect(state.document?.path).toBe(d);
});

test('FILE-1.3 FILE-2.1 FILE-3.1 every document given opens in a tab, in order, the last active', async () => {
    installFakeCore({ files: { [a]: '# A', [b]: '# B', [c]: '# C' } });
    const state = new WindowState();
    await state.open([a, b, c]);
    expect(order(state)).toEqual(['a', 'b', 'c']);
    expect(state.document?.path).toBe(c);
});

test('FILE-1.4 opening a document already in a tab switches to that tab', async () => {
    const state = await withTabs(a, b);
    await state.openDocument(a);
    expect(order(state)).toEqual(['a', 'b']);
    expect(state.document?.path).toBe(a);
});

test('TAB-1.7 closing the active tab activates the one to its right, or else its left, and the last leaves none', async () => {
    const state = await withTabs(a, b, c);
    state.activate(tab(state, b));
    state.closeTab();
    expect(state.document?.path).toBe(c);
    state.closeTab();
    expect(state.document?.path).toBe(a);
    state.closeTab();
    expect(state.active).toBeUndefined();
    expect(fakeWatched().size).toBe(0);
});

test('TAB-1.6 closing a tab that isn’t active keeps the active one', async () => {
    const state = await withTabs(a, b, c);
    state.closeTab(tab(state, a));
    expect(state.document?.path).toBe(c);
    expect(fakeWatched().has(a)).toBe(false);
});

test('TAB-2.1 Pin moves a tab to the end of the pinned row, and Unpin to the start of the rest', async () => {
    const state = await withTabs(a, b, c);
    state.pin(tab(state, c));
    state.pin(tab(state, b));
    expect(order(state)).toEqual(['c (pinned)', 'b (pinned)', 'a']);
    state.unpin(tab(state, c));
    expect(order(state)).toEqual(['b (pinned)', 'c', 'a']);
});

test('TAB-1.5 TAB-2.5 dragging a tab moves it within its row, or pins or unpins it where it’s dropped', async () => {
    const state = await withTabs(a, b, c, d);
    state.move(tab(state, a), false, 3);
    expect(order(state)).toEqual(['b', 'c', 'd', 'a']);
    state.move(tab(state, d), true, 0);
    state.move(tab(state, b), true, 0);
    expect(order(state)).toEqual(['b (pinned)', 'd (pinned)', 'c', 'a']);
    state.move(tab(state, d), false, 1);
    expect(order(state)).toEqual(['b (pinned)', 'c', 'd', 'a']);
});

test('TAB-1.4 a new tab opened from a pinned one goes first in the unpinned row', async () => {
    const state = await withTabs(a, b);
    state.pin(tab(state, b));
    await state.openDocument(c);
    expect(order(state)).toEqual(['b (pinned)', 'c', 'a']);
});

test('TAB-3.2 Close Others, Close to the Right and Close All close only unpinned tabs', async () => {
    const state = await withTabs(a, b, c, d);
    state.pin(tab(state, a));
    state.closeToRight(tab(state, b));
    expect(order(state)).toEqual(['a (pinned)', 'b']);
    await state.reopenClosed();
    await state.reopenClosed();
    state.closeOthers(tab(state, c));
    expect(order(state)).toEqual(['a (pinned)', 'c']);
    expect(state.document?.path).toBe(c);
    state.closeAll();
    expect(order(state)).toEqual(['a (pinned)']);
    expect(state.document?.path).toBe(a);
});

test('TAB-2.3 TAB-4.1 a pinned tab closes from its menu or Ctrl+W', async () => {
    const state = await withTabs(a, b);
    state.pin(tab(state, b));
    state.closeTab();
    expect(order(state)).toEqual(['a']);
});

test('TAB-4.2 Next Tab and Previous Tab go through the pinned row, then the rest, wrapping around', async () => {
    const state = await withTabs(a, b, c);
    state.pin(tab(state, c));
    state.activate(tab(state, c));
    state.cycle(1);
    expect(state.document?.path).toBe(a);
    state.cycle(1);
    state.cycle(1);
    expect(state.document?.path).toBe(c);
    state.cycle(-1);
    expect(state.document?.path).toBe(b);
});

test('TAB-4.3 Reopen Closed Tab brings back the last closed, pinned if it was, where it was', async () => {
    const state = await withTabs(a, b, c);
    state.pin(tab(state, b));
    state.closeTab(tab(state, b));
    state.closeTab(tab(state, c));
    await state.reopenClosed();
    expect(order(state)).toEqual(['a', 'c']);
    await state.reopenClosed();
    expect(order(state)).toEqual(['b (pinned)', 'a', 'c']);
    expect(state.document?.path).toBe(b);
    expect(state.document?.shown?.kind).toBe('rendered');
    expect(fakeWatched().has(b)).toBe(true);
    await state.reopenClosed();
    expect(order(state)).toEqual(['b (pinned)', 'a', 'c']);
});

test('TAB-4.3 Reopen Closed Tab keeps the last 20 closed tabs, and their places', async () => {
    const paths = Array.from({ length: CLOSED_TABS + 2 }, (_, index) => `C:\\docs\\${index}.md`);
    const state = await withTabs(...paths);
    const first = tab(state, paths[0] ?? '');
    first.place = { line: 3, tag: 'P', text: 'x', offset: 0, height: 10 };
    state.closeTab(first);
    for (const path of paths.slice(1)) state.closeTab(tab(state, path));
    expect(state.closed).toHaveLength(CLOSED_TABS);
    expect(state.closed.some((closed) => closed.path === paths[0])).toBe(false);
});

test('TAB-4.3 a reopened tab comes back at the place it was closed at', async () => {
    const state = await withTabs(a, b);
    const place = { line: 3, tag: 'P', text: 'x', offset: -20, height: 10 };
    state.capturePlace = () => place;
    state.closeTab();
    state.capturePlace = undefined;
    await state.reopenClosed();
    expect(state.document?.path).toBe(b);
    expect(state.active?.place).toBe(place);
});

test('FILE-1.3 an open finishing after a newer one opens its documents behind it, in order, keeping its notice', async () => {
    installFakeCore({ files: { [a]: '# A', [b]: '# B', [c]: '# C', [d]: '# D' } });
    const state = new WindowState();
    await state.openDocument(a);
    setFakeDelay('inspect_paths', 200);
    const slow = state.open([b, c]);
    setFakeDelay('inspect_paths', 0);
    await state.open([d, 'C:\\docs\\gone.md']);
    await slow;
    expect(order(state)).toEqual(['a', 'd', 'b', 'c']);
    expect(state.document?.path).toBe(d);
    expect(state.notice).toBe('File not found: C:\\docs\\gone.md');
});

test('FILE-1.3 an open finishing after a newer one that opened nothing shows its first document', async () => {
    installFakeCore({ files: { [a]: '# A' } });
    const state = new WindowState();
    setFakeDelay('inspect_paths', 200);
    const slow = state.open([a]);
    setFakeDelay('inspect_paths', 0);
    await state.open(['C:\\docs\\gone.md']);
    await slow;
    expect(state.document?.path).toBe(a);
});

test('VIEW-3.1 a link doesn’t open in another tab switched to while it was looked at', async () => {
    const state = await withTabs(a, b);
    await setFakeFile(c, '# C');
    state.pin(tab(state, b));
    setFakeDelay('inspect_paths', 200);
    const following = state.follow({ kind: 'local', path: c, heading: undefined });
    state.activate(tab(state, a));
    await following;
    expect(order(state)).toEqual(['b (pinned)', 'a']);
    expect(state.document?.path).toBe(a);
});

test('TAB-1.3 a tab keeps the place it was left at while another is shown', async () => {
    const state = await withTabs(a, b);
    const place = { line: 3, tag: 'P', text: 'x', offset: 0, height: 10 };
    state.capturePlace = () => place;
    state.activate(tab(state, a));
    expect(tab(state, b).place).toBe(place);
});

test('VIEW-5.4 a document whose tab isn’t active is brought up to date when its tab is shown', async () => {
    const state = await withTabs(a, b);
    await setFakeFile(a, '# Saved');
    await state.changed({ path: a, exists: true });
    const before = tab(state, a).document.shown;
    expect(before?.kind === 'rendered' && before.html).not.toContain('Saved');
    state.activate(tab(state, a));
    await expect
        .poll(() => {
            const shown = state.document?.shown;
            return shown?.kind === 'rendered' && shown.html;
        })
        .toContain('Saved');
});

test('TAB-1.9 a document deleted while its tab isn’t active is marked straight away, and unmarked when it’s back', async () => {
    const state = await withTabs(a, b);
    await deleteFakeFile(a);
    await state.changed({ path: a, exists: false });
    expect(tab(state, a).document.deleted).toBe(true);
    await setFakeFile(a, '# Back');
    await state.changed({ path: a, exists: true });
    expect(tab(state, a).document.deleted).toBe(false);
});

test('TAB-2.7 a link followed in a pinned tab opens a new tab, and the pinned one keeps its document', async () => {
    const state = await withTabs(a, b);
    state.pin(tab(state, a));
    state.activate(tab(state, a));
    await setFakeFile(c, '# C');
    await state.follow({ kind: 'local', path: c, heading: undefined });
    expect(order(state)).toEqual(['a (pinned)', 'c', 'b']);
    expect(state.document?.path).toBe(c);
});

test('VIEW-3.1 a link in an unpinned tab shows the document in that tab, and stops watching the one it left', async () => {
    const state = await withTabs(a, b);
    await setFakeFile(c, '# C');
    await state.follow({ kind: 'local', path: c, heading: undefined });
    expect(order(state)).toEqual(['a', 'c']);
    expect(fakeWatched().has(b)).toBe(false);
    expect(fakeWatched().has(c)).toBe(true);
});

test('FILE-1.4 a link to a document open in another tab switches to it', async () => {
    const state = await withTabs(a, b);
    await state.follow({ kind: 'local', path: a, heading: undefined });
    expect(order(state)).toEqual(['a', 'b']);
    expect(state.document?.path).toBe(a);
});
