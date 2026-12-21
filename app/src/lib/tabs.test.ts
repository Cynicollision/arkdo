import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test } from 'vitest';
import { deleteFakeFile, fakeWatched, installFakeCore, setFakeDelay, setFakeFile } from '../fake/fake-core.ts';
import { Folder } from './folder.svelte.ts';
import { pathKey, splitPath, tabLabels } from './tabs.ts';
import { partsKey } from './tree.ts';
import type { Place } from '../document/place.ts';
import { CLOSED_TABS, HISTORY, WindowState, type OpenDocument } from './window-state.svelte.ts';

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

/**
 * Stands in for the document view, saying where the reader is in whichever document is shown, or that no view is
 * mounted.
 */
function reading(state: WindowState, place: (() => Place | undefined) | undefined): void {
    state.reader = place && {
        get document() {
            return state.document as OpenDocument;
        },
        place,
    };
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
    expect(
        tabLabels(['C:\\repo\\README.md', 'C:\\repo\\docs\\README.md', 'C:\\repo\\notes.md'], undefined, 'windows'),
    ).toEqual([{ name: 'README.md', folder: 'repo' }, { name: 'README.md', folder: 'docs' }, { name: 'notes.md' }]);
    expect(tabLabels(['C:\\a\\docs\\README.md', 'C:\\b\\docs\\README.md'], undefined, 'windows')).toEqual([
        { name: 'README.md', folder: 'a' },
        { name: 'README.md', folder: 'b' },
    ]);
});

test('TAB-1.2 when no one folder tells them apart, the whole folder path does, as the system writes it', () => {
    expect(tabLabels(['/a/docs/README.md', '/b/docs/README.md', '/b/notes/README.md'], undefined, 'linux')[1]).toEqual({
        name: 'README.md',
        folder: '/b/docs',
    });
    expect(tabLabels(['/README.md', '/docs/README.md'], undefined, 'linux')[0]).toEqual({
        name: 'README.md',
        folder: '/',
    });
});

test('TAB-1.10 a tab outside the open folder shows its parent, or the folder that tells it apart, and is marked', () => {
    const repo = new Folder('C:\\repo', 'windows');
    const paths = ['C:\\repo\\a.md', 'C:\\repo\\docs\\README.md', 'D:\\x\\docs\\README.md', 'D:\\x\\b.md', 'D:\\c.md'];
    expect(tabLabels(paths, repo, 'windows')).toEqual([
        { name: 'a.md' },
        { name: 'README.md', folder: 'repo' },
        { name: 'README.md', folder: 'x', outside: true },
        { name: 'b.md', folder: 'x', outside: true },
        { name: 'c.md', folder: 'D:\\', outside: true },
    ]);
    expect(tabLabels(['/a.md', '/Users/me/b:/c.md'], new Folder('/Users/me/repo', 'mac'), 'mac')).toEqual([
        { name: 'a.md', folder: '/', outside: true },
        { name: 'c.md', folder: 'b:', outside: true },
    ]);
    expect(tabLabels(['/a.md'], undefined, 'mac')).toEqual([{ name: 'a.md' }]);
});

test('FILE-1.4 paths are compared without case on Windows and the Mac, and / and \\ are the same on Windows only', () => {
    expect(pathKey('C:\\Docs\\A.md', 'windows')).toBe(pathKey('c:\\docs\\a.md', 'windows'));
    expect(pathKey('C:\\repo\\docs/notes.md', 'windows')).toBe(pathKey('C:\\repo\\docs\\notes.md', 'windows'));
    expect(pathKey('/Docs/A.md', 'mac')).toBe(pathKey('/docs/a.md', 'mac'));
    expect(pathKey('/docs/a\\b.md', 'mac')).not.toBe(pathKey('/docs/a/b.md', 'mac'));
    expect(pathKey('/Docs/A.md', 'linux')).not.toBe(pathKey('/docs/a.md', 'linux'));
});

test('FILE-1.4 on the Mac, an accented name is the same file whether its accents are characters of their own or not', () => {
    const [one, two] = ['/docs/Café.md'.normalize('NFC'), '/docs/café.md'.normalize('NFD')];
    expect(one.toLowerCase()).not.toBe(two);
    expect(pathKey(one, 'mac')).toBe(pathKey(two, 'mac'));
    expect(partsKey(['docs', one], 'mac')).toBe(partsKey(['docs', two], 'mac'));
    // Windows and Linux keep the two as different files.
    expect(pathKey(one, 'windows')).not.toBe(pathKey(two, 'windows'));
    expect(pathKey(one, 'linux')).not.toBe(pathKey(two, 'linux'));
});

test('TAB-1.2 on the Mac, \\ is part of a name, and names differing only in case are the same file', () => {
    expect(tabLabels(['/a/x\\README.md', '/b/README.md'], undefined, 'mac')).toEqual([
        { name: 'x\\README.md' },
        { name: 'README.md' },
    ]);
    expect(tabLabels(['/Users/me/Docs/README.md', '/Users/me/notes/readme.md'], undefined, 'mac')).toEqual([
        { name: 'README.md', folder: 'Docs' },
        { name: 'readme.md', folder: 'notes' },
    ]);
});

test('HOME-1.3 a recent shows its name and folder, a root keeping its separator, and a drive only on Windows', () => {
    expect(splitPath('C:\\notes\\a.md', 'windows')).toEqual({ name: 'a.md', folder: 'C:\\notes' });
    expect(splitPath('C:\\a.md', 'windows')).toEqual({ name: 'a.md', folder: 'C:\\' });
    expect(splitPath('C:\\', 'windows')).toEqual({ name: 'C:\\', folder: '' });
    expect(splitPath('/Users/me/notes/', 'mac')).toEqual({ name: 'notes', folder: '/Users/me' });
    expect(splitPath('/a.md', 'mac')).toEqual({ name: 'a.md', folder: '/' });
    expect(splitPath('/Users/me/notes:/a.md', 'mac')).toEqual({ name: 'a.md', folder: '/Users/me/notes:' });
    expect(splitPath('/Users/me/a\\b.md', 'mac')).toEqual({ name: 'a\\b.md', folder: '/Users/me' });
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

test('TAB-3.2 TAB-3.3 Close Unpinned Tabs on a pinned tab leaves the pinned tabs, and each comes back in turn', async () => {
    const state = await withTabs(a, b, c, d);
    state.pin(tab(state, a));
    state.pin(tab(state, b));
    state.activate(tab(state, a));
    state.closeAll(tab(state, b));
    expect(order(state)).toEqual(['a (pinned)', 'b (pinned)']);
    expect(state.document?.path).toBe(a);
    await state.reopenClosed();
    expect(order(state)).toEqual(['a (pinned)', 'b (pinned)', 'd']);
    await state.reopenClosed();
    expect(order(state)).toEqual(['a (pinned)', 'b (pinned)', 'c', 'd']);
    // With an unpinned tab active, the pinned tab right-clicked takes over.
    state.closeAll(tab(state, a));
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
    reading(state, () => place);
    state.closeTab();
    reading(state, undefined);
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
    reading(state, () => place);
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

test('TAB-5.1 TAB-2.7 a link opens its document in a new tab, from a pinned tab or not, and each tab keeps its own', async () => {
    const state = await withTabs(a, b);
    state.pin(tab(state, a));
    state.activate(tab(state, a));
    await setFakeFile(c, '# C');
    await state.follow({ kind: 'local', path: c, heading: undefined });
    expect(order(state)).toEqual(['a (pinned)', 'c', 'b']);
    expect(state.document?.path).toBe(c);
    await setFakeFile(d, '# D');
    await state.follow({ kind: 'local', path: d, heading: undefined });
    expect(order(state)).toEqual(['a (pinned)', 'c', 'd', 'b']);
    expect(fakeWatched().has(c)).toBe(true);
    expect(fakeWatched().has(d)).toBe(true);
});

test('FILE-1.4 a link to a document open in another tab switches to it, at its heading if it names one', async () => {
    const state = await withTabs(a, b);
    await state.follow({ kind: 'local', path: a, heading: 'user-content-x' });
    expect(order(state)).toEqual(['a', 'b']);
    expect(state.document?.path).toBe(a);
    expect(state.document?.scrollTo).toEqual({ id: 'user-content-x' });
});

/** A place in a document, told apart by its line. */
function placeAt(line: number) {
    return { line, tag: 'P', text: String(line), offset: 0, height: 10 };
}

test('TAB-5.3 Back and Forward go through the tabs shown, returning each to the place it was left at', async () => {
    const state = await withTabs(a);
    let at = placeAt(1);
    reading(state, () => at);
    await setFakeFile(b, '# B');
    await state.follow({ kind: 'local', path: b, heading: undefined });
    at = placeAt(2);
    state.pin(tab(state, b));
    await setFakeFile(c, '# C');
    await state.follow({ kind: 'local', path: c, heading: undefined });
    at = placeAt(3);
    expect(state.canGoBack).toBe(true);
    expect(state.canGoForward).toBe(false);

    await state.goBy(-1);
    expect(state.document?.path).toBe(b);
    expect(tab(state, b).place).toEqual(placeAt(2));
    await state.goBy(-1);
    expect(state.document?.path).toBe(a);
    expect(tab(state, a).place).toEqual(placeAt(1));
    expect(state.canGoBack).toBe(false);
    await state.goBy(-1);
    expect(state.document?.path).toBe(a);

    at = placeAt(10);
    await state.goBy(1);
    await state.goBy(1);
    expect(state.document?.path).toBe(c);
    expect(tab(state, c).place).toEqual(placeAt(3));
    expect(state.canGoForward).toBe(false);
    await state.goBy(-1);
    await state.goBy(-1);
    expect(tab(state, a).place).toEqual(placeAt(10));
});

test('TAB-5.3 switching tabs adds to the history, and a new step drops what Forward would have gone to', async () => {
    const state = await withTabs(a, b, c);
    state.activate(tab(state, a));
    await state.goBy(-1);
    expect(state.document?.path).toBe(c);
    state.activate(tab(state, b));
    expect(state.canGoForward).toBe(false);
    await state.goBy(-1);
    expect(state.document?.path).toBe(c);
    await state.goBy(-1);
    expect(state.document?.path).toBe(b);
});

test('TAB-5.2 a #heading link adds to the history, and Back returns to the place it was followed from', async () => {
    const state = await withTabs(a);
    reading(state, () => placeAt(4));
    state.goToHeading('user-content-x');
    expect(state.document?.scrollTo).toEqual({ id: 'user-content-x' });
    reading(state, () => placeAt(40));
    await state.goBy(-1);
    expect(state.document?.scrollTo).toEqual({ place: placeAt(4) });
    await state.goBy(1);
    expect(state.document?.scrollTo).toEqual({ place: placeAt(40) });
});

test('TAB-5.2 a link to the document shown that names a heading adds to the history too', async () => {
    const state = await withTabs(a);
    await state.follow({ kind: 'local', path: a, heading: 'user-content-x' });
    expect(state.document?.scrollTo).toEqual({ id: 'user-content-x' });
    expect(state.canGoBack).toBe(true);
});

test('TAB-5.3 Back to a document whose tab has closed opens it again, pinned and where it was', async () => {
    const state = await withTabs(a, b, c);
    state.pin(tab(state, a));
    state.activate(tab(state, a));
    reading(state, () => placeAt(7));
    state.activate(tab(state, b));
    reading(state, () => undefined);
    state.closeTab(tab(state, a));
    await state.goBy(-1);
    expect(order(state)).toEqual(['a (pinned)', 'b', 'c']);
    expect(state.document?.path).toBe(a);
    expect(tab(state, a).place).toEqual(placeAt(7));
    expect(state.closed).toEqual([]);
    expect(fakeWatched().has(a)).toBe(true);
});

test('TAB-5.4 the history starts empty and keeps the last 100 documents shown', async () => {
    const state = await withTabs(a, b);
    expect(new WindowState().canGoBack).toBe(false);
    for (let step = 0; step < HISTORY + 10; step++) state.activate(tab(state, step % 2 === 0 ? a : b));
    let back = 0;
    while (state.canGoBack) {
        await state.goBy(-1);
        back++;
    }
    expect(back).toBe(HISTORY - 1);
});

test('TAB-1.3 TAB-5.3 a tab left before its view took over keeps its place, and isn’t given the last view’s', async () => {
    const state = await withTabs(a, b, c);
    // c's view stays shown while Back steps through b and a before the page catches up.
    const view = tab(state, c).document;
    state.reader = { document: view, place: () => placeAt(30) };
    await state.goBy(-1);
    await state.goBy(-1);
    expect(tab(state, c).place).toEqual(placeAt(30));
    expect(tab(state, b).place).toBeUndefined();
    expect(tab(state, a).place).toBeUndefined();
    await state.goBy(1);
    expect(tab(state, b).place).toBeUndefined();
});

test('TAB-5.3 with the last tab closed, Back opens the last document shown again, and Forward has nowhere to go', async () => {
    const state = await withTabs(a, b);
    state.activate(tab(state, a));
    state.closeTab(tab(state, b));
    state.closeTab(tab(state, a));
    expect(state.canGoBack).toBe(true);
    expect(state.canGoForward).toBe(false);
    await state.goBy(-1);
    expect(order(state)).toEqual(['a']);
    expect(state.canGoForward).toBe(false);
    await state.goBy(-1);
    expect(order(state)).toEqual(['a', 'b']);
    expect(state.document?.path).toBe(b);
});
