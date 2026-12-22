import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import { userEvent } from 'vitest/browser';
import './app.css';
import App from './App.svelte';
import {
    chooseFakeMenuItem,
    deleteFakeFile,
    fakeContextMenus,
    fakeMenuPlaces,
    fakeSettings,
    fakeStarted,
    installFakeCore,
    setFakeFile,
    setFakeFilesUnreported,
    type FakeCoreOptions,
} from './fake/fake-core.ts';
import { isMac } from './lib/shortcuts.ts';

// Using the window from the keyboard alone, and where the keyboard goes when what had it closes (APP-3.2, APP-3.7).

afterEach(() => {
    cleanup();
    clearMocks();
});

const repo = 'C:\\repo';
const [a, b, c] = ['a', 'b', 'c'].map((name) => `${repo}\\${name}.md`) as [string, string, string];
const long = (name: string) =>
    `# ${name}\n\n[A link](b.md)\n\n${Array.from({ length: 60 }, (_, i) => `Ark ${i} of ${name}.`).join('\n\n')}`;
const files = { [a]: long('a'), [b]: long('b'), [c]: long('c') };

async function started(options: FakeCoreOptions = {}) {
    installFakeCore({ files, startupPaths: [repo, a, b, c], ...options });
    const screen = await render(App);
    screen.container.style.height = '500px';
    screen.container.style.width = '900px';
    await expect.poll(fakeStarted).toBe(true);
    return screen;
}

/** The window with its folder and three tabs, the last active and shown. */
async function reading(options: FakeCoreOptions = {}) {
    const screen = await started(options);
    await expect.poll(() => document.querySelector('article h1')?.textContent).toBe('c');
    await expect.poll(() => document.querySelectorAll('aside .tree .row').length).toBe(3);
    await expect.poll(part).toBe('document');
    return screen;
}

const scroller = () => document.querySelector<HTMLElement>('.document-pane .scroller');
const focused = () => document.activeElement as HTMLElement;
const part = () => focused().closest<HTMLElement>('[data-part]')?.dataset.part;
const heading = () => document.querySelector('article h1')?.textContent;
const tabNames = () => [...document.querySelectorAll('[role="tab"] .name')].map((name) => name.textContent);
const isWebKit = !/Chrome/.test(navigator.userAgent);
const command = isMac() ? 'Meta' : 'Control';
const keys = (text: string) => userEvent.keyboard(text);
const withCommand = (key: string) => keys(`{${command}>}${key}{/${command}}`);
/** A key the test's browser would take for itself, sent to what has the keyboard. */
function press(key: string, options: KeyboardEventInit = {}): void {
    focused().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }));
}
const pressCommand = (key: string, options: KeyboardEventInit = {}) =>
    press(key, { ...(isMac() ? { metaKey: true } : { ctrlKey: true }), ...options });

// Playwright's WebKit scrolls for Space, but not for the arrow keys, which the system's own turns into scrolling.
test('APP-3.2 the keyboard scrolls the document as soon as it’s shown, and after another tab is', async () => {
    await reading();
    expect(focused()).toBe(scroller());
    await keys(' ');
    await expect.poll(() => scroller()?.scrollTop).toBeGreaterThan(0);
    pressCommand('PageUp');
    await expect.poll(heading).toBe('b');
    await expect.poll(() => focused() === scroller()).toBe(true);
    await keys(' ');
    await expect.poll(() => scroller()?.scrollTop).toBeGreaterThan(0);
});

test('APP-3.2 a click on a tab leaves the keyboard with the document', async () => {
    const screen = await reading();
    await screen.getByRole('tab', { name: 'a.md' }).click();
    await expect.poll(heading).toBe('a');
    await expect.poll(() => focused() === scroller()).toBe(true);
});

test('APP-3.2 a click beside every control gives the keyboard back', async () => {
    await reading();
    await userEvent.click(document.querySelector('.sidebar .header .name')!);
    await expect.poll(part).toBe('document');
});

test('TAB-4.5 the active tab moves along its row, stopping at its ends, and keeps the keyboard', async () => {
    await reading();
    pressCommand('PageUp', { shiftKey: true });
    await expect.poll(tabNames).toEqual(['a.md', 'c.md', 'b.md']);
    pressCommand('PageUp', { shiftKey: true });
    pressCommand('PageUp', { shiftKey: true });
    await expect.poll(tabNames).toEqual(['c.md', 'a.md', 'b.md']);
    expect(part()).toBe('document');
    document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')!.focus();
    pressCommand('PageDown', { shiftKey: true });
    await expect.poll(tabNames).toEqual(['a.md', 'c.md', 'b.md']);
    await expect.poll(() => focused().textContent).toContain('c.md');
});

test('TAB-3.1 Move Left and Move Right move the tab right-clicked, and are off at its row’s ends', async () => {
    await reading();
    const menu = (index: number) => {
        const tab = document.querySelectorAll('[role="tab"]')[index]!;
        tab.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        return fakeContextMenus().at(-1);
    };
    expect(menu(2)).toMatchObject({ moveLeft: true, moveRight: false });
    expect(menu(0)).toMatchObject({ moveLeft: false, moveRight: true });
    await chooseFakeMenuItem('tab-move-right');
    await expect.poll(tabNames).toEqual(['b.md', 'a.md', 'c.md']);
    expect(heading()).toBe('c');
    await chooseFakeMenuItem('tab-move-left');
    await expect.poll(tabNames).toEqual(['a.md', 'b.md', 'c.md']);
});

test('APP-3.7 F6 goes through the tree, the tabs, the document and the outline, and Shift+F6 back', async () => {
    await reading({ settings: { outline: true } });
    for (const next of ['outline', 'tree', 'tabs', 'document']) {
        await keys('{F6}');
        await expect.poll(part).toBe(next);
    }
    for (const next of ['tabs', 'tree', 'outline', 'document']) {
        await keys('{Shift>}{F6}{/Shift}');
        await expect.poll(part).toBe(next);
    }
});

test('TREE-2.8 showing the sidebar gives the tree the keyboard, and hiding it gives it back', async () => {
    await reading();
    await withCommand('b');
    await expect.poll(() => document.querySelector('.sidebar')).toBeNull();
    expect(part()).toBe('document');
    await withCommand('b');
    await expect.poll(part).toBe('tree');
    expect(focused().textContent).toContain('c.md');
    await withCommand('b');
    await expect.poll(part).toBe('document');
});

test('APP-3.2 closing a tab from the tabs keeps the keyboard there, and closing the last gives it to the tree', async () => {
    await reading();
    document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')!.focus();
    pressCommand('w');
    await expect.poll(() => focused().textContent).toContain('b.md');
    pressCommand('w');
    pressCommand('w');
    await expect.poll(tabNames).toEqual([]);
    await expect.poll(part).toBe('tree');
});

test('APP-3.2 Esc in the find bar gives the keyboard back to the link that had it', async () => {
    await reading();
    const link = document.querySelector<HTMLElement>('article a')!;
    link.focus();
    await withCommand('f');
    await expect.poll(part).toBe('find');
    await keys('{Escape}');
    await expect.poll(() => focused() === link).toBe(true);
});

test('SRCH-2.1 Esc closes the search panel from its results, back to where the keyboard was', async () => {
    await reading();
    focused().blur();
    await chooseFakeMenuItem('search-folder');
    await expect.poll(part).toBe('search');
    await keys('ark');
    await expect.poll(() => document.querySelectorAll('.results .document').length).toBe(3);
    await keys('{ArrowDown}{ArrowDown}');
    expect(focused().getAttribute('role')).toBe('treeitem');
    await keys('{Escape}');
    await expect.poll(() => document.querySelector('[aria-label="Search"][data-part]')).toBeNull();
    await expect.poll(part).toBe('document');
});

test('SRCH-3.3 a document opened from Quick Open gets the keyboard, also with only a tree before', async () => {
    await started({ startupPaths: [repo] });
    await expect.poll(() => document.querySelectorAll('aside .tree .row').length).toBe(3);
    await expect.poll(part).toBe('tree');
    await chooseFakeMenuItem('quick-open');
    await expect.poll(() => focused().getAttribute('role')).toBe('combobox');
    await keys('b.md{Enter}');
    await expect.poll(heading).toBe('b');
    await expect.poll(() => focused() === scroller()).toBe(true);
});

test('SRCH-3.3 Esc in Quick Open leaves the keyboard where it was', async () => {
    await reading();
    await keys('{F6}');
    await expect.poll(part).toBe('tree');
    await chooseFakeMenuItem('quick-open');
    await expect.poll(() => focused().getAttribute('role')).toBe('combobox');
    await keys('{Escape}');
    await expect.poll(part).toBe('tree');
});

test('APP-3.2 dismissing a bar gives the keyboard back', async () => {
    const screen = await reading({ settingsNote: 'Your settings were set aside.' });
    const dismiss = screen.getByRole('button', { name: 'Dismiss' });
    (dismiss.element() as HTMLElement).focus();
    await keys('{Enter}');
    await expect.element(dismiss).not.toBeInTheDocument();
    await expect.poll(part).toBe('document');
});

test('APP-3.2 a menu asked for from the keyboard opens at what has it', async () => {
    await reading();
    await keys('{F6}{F6}');
    await expect.poll(part).toBe('tabs');
    // Shift+F10 is the webview's own on Windows, and its event has a place in the same way.
    if (!isMac()) return;
    await keys('{Control>}{Enter}{/Control}');
    await expect.poll(() => fakeContextMenus().at(-1)?.kind).toBe('tab');
    const [x, y] = fakeMenuPlaces().at(-1)!;
    const { left, right, top, bottom } = focused().getBoundingClientRect();
    expect(x).toBeGreaterThanOrEqual(left);
    expect(x).toBeLessThanOrEqual(right);
    expect(y).toBeGreaterThanOrEqual(top);
    expect(y).toBeLessThanOrEqual(bottom);
});

test('APP-3.2 every control outside the document says it’s a stop for Tab, or that it isn’t', async () => {
    await reading({ settings: { outline: true, zoom: 110 }, settingsNote: 'Set aside.' });
    const without = () =>
        [...document.querySelectorAll('button, input, select')]
            .filter((control) => !control.closest('article') && !control.hasAttribute('tabindex'))
            .map((control) => control.outerHTML);
    expect(without()).toEqual([]);
    await chooseFakeMenuItem('find');
    await chooseFakeMenuItem('search-folder');
    await expect.poll(part).toBe('search');
    expect(without()).toEqual([]);
});

test('APP-3.2 Tab goes from the document back through the tabs and the tree to the sidebar’s buttons', async () => {
    await reading();
    const seen = new Set<string>();
    for (let step = 0; step < 14; step++) {
        await keys('{Shift>}{Tab}{/Shift}');
        seen.add(focused().getAttribute('aria-label') ?? '');
        seen.add(focused().getAttribute('role') ?? '');
    }
    for (const stop of ['All tabs', 'tab', 'Resize the sidebar', 'treeitem', 'More', 'Expand All', 'Search Folder'])
        expect([...seen]).toContain(stop);
});

test('APP-2.4 a link the keyboard is on shows where it goes', async () => {
    await reading();
    await keys('{F6}');
    document.querySelector<HTMLElement>('article a')!.focus();
    await expect.poll(() => document.querySelector('.status-bar .link')?.textContent).toBe(b);
    scroller()!.focus();
    await expect.poll(() => document.querySelector('.status-bar .link')).toBeNull();
});

test('APP-3.2 a code block or table too wide for the document takes the keyboard to scroll, through a reload', async () => {
    const wide = (text: string) => `# c\n\n${text}\n\n\`\`\`\n${'wide '.repeat(200)}\n\`\`\`\n\n\`\`\`\nnarrow\n\`\`\``;
    await reading({ files: { ...files, [c]: wide('Before') } });
    const blocks = () => [...document.querySelectorAll<HTMLElement>('article pre')];
    const [block, narrow] = blocks();
    expect(block!.tabIndex).toBe(0);
    expect(narrow!.hasAttribute('tabindex')).toBe(false);
    block!.focus();
    if (!isWebKit) {
        await keys('{ArrowRight}');
        await expect.poll(() => block!.scrollLeft).toBeGreaterThan(0);
    }
    await setFakeFile(c, wide('After'));
    await expect.poll(() => document.querySelector('article p')?.textContent).toBe('After');
    expect(blocks()[0]).toBe(block);
    expect(focused()).toBe(block);
});

test('DIAG-4.1 Tab stays in an expanded diagram, and closing it gives the keyboard back', async () => {
    await reading({ files: { ...files, [c]: '# c\n\n```mermaid\ngraph TD\n    K[Keyboard] --> S[Stays]\n```' } });
    await expect.poll(() => document.querySelector('.arkdo-expand'), { timeout: 30_000 }).not.toBeNull();
    const expand = document.querySelector<HTMLElement>('.arkdo-expand')!;
    expand.focus();
    await keys('{Enter}');
    const view = () => document.querySelector('.expanded');
    await expect.poll(() => focused() === view()).toBe(true);
    for (const tab of ['{Tab}', '{Shift>}{Tab}{/Shift}']) {
        for (let step = 0; step < 7; step++) {
            await keys(tab);
            expect(view()?.contains(focused())).toBe(true);
        }
    }
    await keys('{F6}');
    expect(view()?.contains(focused())).toBe(true);
    await keys('{Escape}');
    await expect.poll(() => focused() === document.querySelector('.arkdo-expand')).toBe(true);
});

test('APP-3.2 Tab past the window’s last control goes on at its first, and Shift+Tab the other way', async () => {
    await reading();
    // The webview leaves the keyboard nowhere there, which a test's page, in a frame, wouldn't.
    const path = document.querySelector<HTMLElement>('.status-bar .path')!;
    path.focus();
    press('Tab');
    path.blur();
    await expect.poll(() => focused().getAttribute('aria-label')).toMatch(/^(Menu|Search Folder)$/);
    const first = focused();
    press('Tab', { shiftKey: true });
    first.blur();
    await expect.poll(() => focused() === path).toBe(true);
});

test('SRCH-3.3 a file Quick Open can’t open gives the keyboard back to where it was', async () => {
    // A document read lately is listed after its tab closes, and outside the folder nothing says it's gone.
    const loose = 'C:\\loose.md';
    const screen = await started({ files: { ...files, [loose]: '# loose' }, startupPaths: [repo, c, loose] });
    await expect.poll(heading).toBe('loose');
    pressCommand('w');
    await expect.poll(heading).toBe('c');
    await deleteFakeFile(loose);
    await keys('{F6}');
    await expect.poll(part).toBe('tree');
    await chooseFakeMenuItem('quick-open');
    await expect.poll(() => focused().getAttribute('role')).toBe('combobox');
    await keys('loose{Enter}');
    await expect.element(screen.getByText(/File not found/)).toBeVisible();
    await expect.poll(part).toBe('tree');
});

test('SRCH-3.3 the first document opened from Quick Open gets the keyboard after the tree was used', async () => {
    await started({ startupPaths: [repo] });
    await expect.poll(() => document.querySelectorAll('aside .tree .row').length).toBe(3);
    // On its first row, though there was none to have it when the folder opened.
    await expect.poll(() => focused().textContent.trim()).toBe('a.md');
    await keys('{ArrowDown}');
    expect(focused().textContent.trim()).toBe('b.md');
    await chooseFakeMenuItem('quick-open');
    await expect.poll(() => focused().getAttribute('role')).toBe('combobox');
    await keys('c.md{Enter}');
    await expect.poll(heading).toBe('c');
    await expect.poll(() => focused() === scroller()).toBe(true);
});

test('APP-3.2 a press whose release never comes doesn’t stop the keyboard being put back', async () => {
    await reading();
    const path = document.querySelector<HTMLElement>('.status-bar .path')!;
    for (const button of [2, 0]) {
        path.focus();
        path.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button }));
        if (button === 0) window.dispatchEvent(new FocusEvent('blur'));
        path.blur();
        await expect.poll(() => focused() !== document.body).toBe(true);
    }
});

test('VIEW-8.5 the outline hidden by a narrow window gives the keyboard to the document, also after Tab', async () => {
    const screen = await reading({ settings: { outline: true } });
    press('Tab');
    document.querySelector<HTMLElement>('.outline [role="treeitem"]')!.focus();
    screen.container.style.width = '560px';
    await expect.poll(() => document.querySelector('.outline')!.getClientRects().length).toBe(0);
    window.dispatchEvent(new Event('resize'));
    await expect.poll(part).toBe('document');
});

test('APP-2.4 the path is still a stop for Tab while a link’s address shows over it', async () => {
    await reading();
    document.querySelector<HTMLElement>('article a')!.focus();
    await keys('{Shift>}{/Shift}');
    const path = document.querySelector<HTMLElement>('.status-bar .path')!;
    expect(path.tabIndex).toBe(0);
    path.focus();
    expect(focused()).toBe(path);
    await expect.poll(() => document.querySelector('.status-bar .link')).toBeNull();
});

test('APP-2.4 a reload that takes away the link the keyboard is on clears its address', async () => {
    await reading();
    await keys('{F6}');
    document.querySelector<HTMLElement>('article a')!.focus();
    await expect.poll(() => document.querySelector('.status-bar .link')?.textContent).toBe(b);
    await setFakeFile(c, '# c\n\nNo link now.');
    await expect.poll(() => document.querySelector('article a')).toBeNull();
    await expect.poll(() => document.querySelector('.status-bar .link')).toBeNull();
    await expect.poll(part).toBe('document');
});

test('APP-3.2 Tab goes on from a link in the document, and Shift+Tab back', async () => {
    await reading();
    const link = document.querySelector<HTMLElement>('article a')!;
    // On the Mac, WebKit goes to a link only with ⌥ held too, and from one without it.
    for (const tab of ['{Tab}', '{Shift>}{Tab}{/Shift}']) {
        link.focus();
        await expect.poll(() => document.querySelector('.status-bar .link')?.textContent).toBe(b);
        await keys(tab);
        await expect.poll(() => document.querySelector('.status-bar .link')).toBeNull();
        expect(focused()).not.toBe(link);
        expect(focused()).not.toBe(document.body);
    }
});

test('APP-3.2 a folder walked again gives the keyboard back to the row it was on, and never to a button', async () => {
    await reading();
    await keys('{F6}');
    await expect.poll(part).toBe('tree');
    await keys('{ArrowUp}');
    expect(focused().textContent.trim()).toBe('b.md');
    const had: string[] = [];
    const note = (event: FocusEvent) => had.push((event.target as Element).getAttribute('role') ?? 'button');
    window.addEventListener('focusin', note);
    try {
        const row = focused();
        // The watcher missed changes, so the folder's walked again by itself.
        await setFakeFilesUnreported({ [`${repo}\\d.md`]: '# d' });
        await expect.poll(() => document.querySelectorAll('aside .tree .row').length).toBe(4);
        await expect.poll(() => focused().textContent.trim()).toBe('b.md');
        expect(focused()).not.toBe(row);
        await keys('{ArrowDown}');
        expect(focused().textContent.trim()).toBe('c.md');
    } finally {
        window.removeEventListener('focusin', note);
    }
    expect(had).not.toContain('button');
    expect(had[0]).toBe('tree');
});

test('APP-3.2 a folder walked again while another app is in front gives the keyboard back to its row too', async () => {
    // The page hears nothing of the keyboard moving then.
    let away = false;
    const unheard = (event: Event) => away && event.stopImmediatePropagation();
    for (const type of ['focusin', 'focusout']) window.addEventListener(type, unheard, true);
    try {
        await reading();
        await keys('{F6}');
        await expect.poll(part).toBe('tree');
        await keys('{ArrowUp}');
        expect(focused().textContent.trim()).toBe('b.md');
        away = true;
        await setFakeFilesUnreported({ [`${repo}\\d.md`]: '# d' });
        await expect.poll(() => document.querySelectorAll('aside .tree .row').length).toBe(4);
        await expect.poll(() => focused().textContent.trim()).toBe('b.md');
    } finally {
        for (const type of ['focusin', 'focusout']) window.removeEventListener(type, unheard, true);
    }
});

test('TREE-2.6 VIEW-8.5 in a narrow window, ← and → move a panel’s edge from where it’s drawn', async () => {
    const screen = await reading({ settings: { sidebarWidth: 400 } });
    screen.container.style.width = '500px';
    const panel = document.querySelector<HTMLElement>('.sidebar')!;
    await expect.poll(() => panel.clientWidth).toBe(260);
    panel.querySelector<HTMLElement>('.edge')!.focus();
    // It has no room to widen, and the width it has in a wider window stays.
    press('ArrowRight');
    expect(panel.style.width).toBe('400px');
    // Nor does a click on the edge change it.
    for (const type of ['pointerdown', 'pointerup'])
        focused().dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: 260 }));
    await keys('{Shift>}{/Shift}');
    expect(panel.style.width).toBe('400px');
    press('ArrowLeft');
    await expect.poll(() => panel.clientWidth).toBe(250);
    await expect.poll(() => fakeSettings().sidebarWidth).toBe(250);
});

test('VIEW-8.5 an outline held under its least width by the window keeps its stored width', async () => {
    const screen = await reading({ settings: { sidebarWidth: 160, outline: true, outlineWidth: 160 } });
    // The sidebar and its border take 161, and the document 240.
    screen.container.style.width = '541px';
    const panel = document.querySelector<HTMLElement>('.outline')!;
    await expect.poll(() => panel.clientWidth).toBe(140);
    panel.querySelector<HTMLElement>('.edge')!.focus();
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowLeft']) press(key);
    // A press of its own, so what those did has been drawn.
    await keys('{Shift>}{/Shift}');
    expect(panel.style.width).toBe('160px');
    expect(fakeSettings().outlineWidth).toBe(160);
});
