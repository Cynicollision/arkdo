import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import { userEvent } from 'vitest/browser';
import './app.css';
import App from './App.svelte';
import {
    chooseFakeMenuItem,
    deleteFakeFile,
    fakeMenuState,
    fakeRecents,
    fakeStarted,
    installFakeCore,
    setFakeDelay,
    setFakeFile,
    type FakeCoreOptions,
} from './fake/fake-core.ts';
import { removeRecent } from './lib/core.ts';
import { isMac } from './lib/shortcuts.ts';

// Quick Open (SRCH-3), in the window as a whole. What matches, and in what order, is tested in `quick-open.test.ts`.

afterEach(() => {
    cleanup();
    clearMocks();
});

const repo = 'C:\\repo';
const readme = `${repo}\\README.md`;
const guide = `${repo}\\docs\\guide.md`;
const loose = 'C:\\loose.md';
const files = {
    [readme]: '# Read me',
    [guide]: '# Guide',
    [`${repo}\\docs\\plan.md`]: '# Plan',
    [loose]: '# Loose',
    'C:\\old\\other.md': '# Other',
};

async function started(options: FakeCoreOptions = {}) {
    installFakeCore({ files, startupPaths: [repo, readme], settings: { reopenSession: false }, ...options });
    const screen = await render(App);
    screen.container.style.height = '500px';
    screen.container.style.width = '900px';
    await expect.poll(fakeStarted).toBe(true);
    await expect.poll(() => document.querySelector('.sidebar, .document-pane, .home')).not.toBeNull();
    return screen;
}

function press(key: string, options: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
}

const quickOpen = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Quick Open"]');
const box = () => quickOpen()?.querySelector('input') ?? null;
const note = () => quickOpen()?.querySelector('.note')?.textContent;
/** The rows, as their name, folder and whether they're open, the chosen one starred. */
const rows = () =>
    [...(quickOpen()?.querySelectorAll('[role="option"]') ?? [])].map(
        (row) =>
            (row.getAttribute('aria-selected') === 'true' ? '*' : '') +
            [...row.querySelectorAll(':scope > span:not(.icon)')].map((part) => part.textContent).join('|'),
    );
const tabs = () => [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent.trim());
const heading = () => document.querySelector('article h1')?.textContent;

async function open(): Promise<void> {
    // Ctrl+P prints in a browser, so the app has to take it.
    await expect
        .poll(
            () => quickOpen() !== null || press('p', isMac() ? { metaKey: true } : { ctrlKey: true }).defaultPrevented,
        )
        .toBe(true);
    await expect.poll(() => box() !== null && document.activeElement === box()).toBe(true);
}

test('SRCH-3.1 SRCH-3.3 part of a path and Enter opens the document, without the mouse', async () => {
    await started();
    await expect.poll(heading).toBe('Read me');
    await open();
    await userEvent.fill(box()!, 'docs gui');
    await expect.poll(rows).toEqual(['*guide.md|docs']);
    expect([...quickOpen()!.querySelectorAll('b')].map((hit) => hit.textContent)).toEqual(['gui', 'docs']);
    press('Enter');
    await expect.poll(heading).toBe('Guide');
    expect(quickOpen()).toBeNull();
    // As from the tree, it isn't a recent file (HOME-2.1).
    expect(fakeRecents().files).not.toContain(guide);
});

test('SRCH-3.2 before anything is typed, the recent documents are listed without the one being read', async () => {
    const screen = await started();
    await screen.getByRole('treeitem', { name: 'docs' }).click();
    await screen.getByRole('treeitem', { name: 'guide.md' }).click();
    await screen.getByRole('treeitem', { name: 'plan.md' }).click();
    await expect.poll(heading).toBe('Plan');
    await chooseFakeMenuItem('close-tab');
    await expect.poll(heading).toBe('Guide');
    await open();
    expect(note()).toBe('Recent');
    expect(rows()).toEqual(['*plan.md|docs', 'README.md||Open']);
    press('Enter');
    // Enter goes back to the one before, again and again.
    await expect.poll(heading).toBe('Plan');
    await open();
    press('Enter');
    await expect.poll(heading).toBe('Guide');
    expect(tabs()).toHaveLength(3);
});

test('SRCH-3.2 a folder’s documents leave the recent ones with it', async () => {
    // From the tree, so it isn't a recent file either (HOME-2.1).
    const screen = await started({ startupPaths: [repo, loose] });
    await screen.getByRole('treeitem', { name: 'README.md' }).click();
    await expect.poll(heading).toBe('Read me');
    await chooseFakeMenuItem('close-folder');
    await expect.poll(heading).toBe('Loose');
    await open();
    expect(rows()).toEqual([]);
    expect(note()).toBe('No documents match');
});

test('SRCH-3.3 ↑ and ↓ choose, wrapping around, and Esc closes and gives the focus back', async () => {
    const screen = await started();
    const row = screen.getByRole('treeitem', { name: 'README.md' });
    await row.click();
    await open();
    await userEvent.fill(box()!, 'md');
    await expect.poll(rows).toEqual(['*plan.md|docs', 'guide.md|docs', 'README.md||Open']);
    press('ArrowDown');
    await expect.poll(() => rows()[1]).toBe('*guide.md|docs');
    expect(quickOpen()!.querySelector(`#${box()!.getAttribute('aria-activedescendant')}`)?.textContent).toContain(
        'guide.md',
    );
    press('ArrowUp');
    press('ArrowUp');
    await expect.poll(() => rows()[2]).toBe('*README.md||Open');
    // A document found meanwhile leaves the one chosen chosen.
    setFakeFile(`${repo}\\a.md`, '# A');
    await expect.poll(() => rows().length).toBe(4);
    expect(rows().find((text) => text.startsWith('*'))).toBe('*README.md||Open');
    // Typing again chooses the best match.
    await userEvent.fill(box()!, 'gu');
    await expect.poll(() => rows()[0]).toBe('*guide.md|docs');
    press('Escape');
    await expect.poll(quickOpen).toBeNull();
    expect(document.activeElement).toBe(row.element());
    expect(heading()).toBe('Read me');
});

test('SRCH-3.3 a click opens a row, and one outside closes the box', async () => {
    const screen = await started();
    await chooseFakeMenuItem('quick-open');
    await expect.poll(box).not.toBeNull();
    await screen.getByRole('treeitem', { name: 'docs' }).click();
    await expect.poll(quickOpen).toBeNull();
    await open();
    await userEvent.fill(box()!, 'plan');
    await screen.getByRole('option', { name: 'plan.md, docs' }).click();
    await expect.poll(heading).toBe('Plan');
    expect(quickOpen()).toBeNull();
});

test('SRCH-3.1 with nothing that matches it says so, and Enter does nothing', async () => {
    await started();
    await open();
    await userEvent.fill(box()!, 'zzz');
    await expect.poll(note).toBe('No documents match');
    press('ArrowDown');
    press('Enter');
    expect(quickOpen()).not.toBeNull();
});

test('SRCH-3.4 with no folder open, it lists the open tabs and the recent files that are there', async () => {
    await started({ startupPaths: [loose, readme], recentFiles: ['C:\\old\\other.md', 'C:\\gone.md'] });
    await expect.poll(heading).toBe('Read me');
    await open();
    await expect.poll(rows).toEqual(['*loose.md|C:\\|Open', 'other.md|C:\\old']);
    await userEvent.fill(box()!, 'other');
    press('Enter');
    await expect.poll(heading).toBe('Other');
});

test('SRCH-3.4 on Home it lists the recent files', async () => {
    await started({ startupPaths: [], recentFiles: [loose, guide] });
    await open();
    await expect.poll(rows).toEqual(['*loose.md|C:\\', 'guide.md|C:\\repo\\docs']);
    // The arrow keys are the box's, not Home's (HOME-1.6).
    press('ArrowDown');
    await expect.poll(() => rows()[1]).toBe('*guide.md|C:\\repo\\docs');
    expect(document.activeElement).toBe(box());
    press('Enter');
    await expect.poll(heading).toBe('Guide');
});

test('SRCH-3.3 a document deleted since says it isn’t found', async () => {
    const screen = await started({ startupPaths: [repo, loose, readme] });
    await expect.poll(heading).toBe('Read me');
    await open();
    press('Enter');
    await expect.poll(heading).toBe('Loose');
    await chooseFakeMenuItem('close-tab');
    deleteFakeFile(loose);
    await expect.poll(heading).toBe('Read me');
    await open();
    expect(rows()).toEqual(['*loose.md|C:\\']);
    press('Enter');
    await expect.element(screen.getByText(`File not found: ${loose}`)).toBeVisible();
});

test('SRCH-3.1 another of the app’s commands closes it, and then does what it does', async () => {
    await started();
    await open();
    press('f', isMac() ? { metaKey: true } : { ctrlKey: true });
    await expect.poll(quickOpen).toBeNull();
    await expect.poll(() => document.querySelector('.find')?.contains(document.activeElement)).toBe(true);
});

test('SRCH-3.1 while a word is being composed on Home, the arrow keys are the keyboard’s', async () => {
    await started({ startupPaths: [], recentFiles: [loose, guide] });
    await open();
    await expect.poll(() => rows().length).toBe(2);
    expect(press('ArrowDown', { isComposing: true }).defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(box());
    expect(rows()[0]).toBe('*loose.md|C:\\');
});

test('SRCH-3.4 recent files read late never replace those read since', async () => {
    await started({ startupPaths: [], recentFiles: [loose, guide] });
    setFakeDelay('get_recents', 400);
    await open();
    press('Escape');
    await expect.poll(quickOpen).toBeNull();
    setFakeDelay('get_recents', 0);
    await removeRecent('files', guide);
    await open();
    await expect.poll(rows).toEqual(['*loose.md|C:\\']);
    await new Promise((done) => setTimeout(done, 600));
    expect(rows()).toEqual(['*loose.md|C:\\']);
});

test('SRCH-3.1 the Mac’s Select All has the box’s text to select with no document open', async () => {
    await started({ startupPaths: [] });
    expect(fakeMenuState().textBox).toBe(false);
    await open();
    await expect.poll(() => fakeMenuState().textBox).toBe(true);
    await userEvent.fill(box()!, 'guide');
    await chooseFakeMenuItem('select-all');
    await expect.poll(() => [box()!.selectionStart, box()!.selectionEnd]).toEqual([0, 5]);
    press('Escape');
    await expect.poll(() => fakeMenuState().textBox).toBe(false);
});

test('TAB-5.3 the mouse’s Back closes Quick Open, pressed over it too, as Back from anywhere else does', async () => {
    await started({ startupPaths: [repo, readme, guide] });
    await expect.poll(() => document.querySelector('article h1')?.textContent).toBe('Guide');
    await chooseFakeMenuItem('quick-open');
    await expect.poll(quickOpen).not.toBeNull();
    for (const type of ['mousedown', 'mouseup'])
        box()!.dispatchEvent(new MouseEvent(type, { button: 3, bubbles: true, cancelable: true }));
    await expect.poll(() => document.querySelector('article h1')?.textContent).toBe('Read me');
    expect(quickOpen()).toBeNull();
});
