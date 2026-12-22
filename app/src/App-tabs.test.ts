import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-svelte';
import './app.css';
import App from './App.svelte';
import {
    chooseFakeMenuItem,
    deleteFakeFile,
    fakeContextMenus,
    fakeMenuState,
    fakeSettings,
    fakeTitle,
    installFakeCore,
    setFakeDelay,
    setFakeFile,
    swipeFakeTrackpad,
} from './fake/fake-core.ts';
import { isMac } from './lib/shortcuts.ts';

// The app stops listening to the core as it's unmounted, so it goes before the fake core does.
afterEach(() => {
    cleanup();
    clearMocks();
    vi.restoreAllMocks();
});

const [a, b, c] = ['a', 'b', 'c'].map((name) => `C:\\docs\\${name}.md`) as [string, string, string];
const long = (name: string) =>
    `# ${name}\n\n${Array.from({ length: 80 }, (_, index) => `Paragraph ${index} of ${name}.`).join('\n\n')}`;

async function started(paths = [a, b, c]) {
    installFakeCore({
        files: Object.fromEntries(paths.map((path) => [path, long(path.slice(-4, -3))])),
        startupPaths: paths,
    });
    const screen = await render(App);
    // A window's height, so the document scrolls within its area.
    screen.container.style.height = '500px';
    await expect.element(screen.getByRole('heading', { name: paths.at(-1)?.slice(-4, -3) })).toBeVisible();
    return screen;
}

function tabNames(): string[] {
    return [...document.querySelectorAll('[role="tab"]')].map(
        (tab) => `${tab.textContent.trim()}${tab.getAttribute('aria-selected') === 'true' ? ' *' : ''}`,
    );
}

function tabElement(name: string): HTMLElement {
    const found = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((tab) =>
        tab.textContent.includes(name),
    );
    if (!found) throw new Error(`no tab ${name}`);
    return found;
}

function documentArea(): HTMLElement {
    const area = document.querySelector<HTMLElement>('.area .scroller');
    if (!area) throw new Error('no document area');
    return area;
}

function press(key: string, modifiers: KeyboardEventInit = {}): void {
    const command = isMac() ? { metaKey: true } : { ctrlKey: true };
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...command, ...modifiers });
    (document.querySelector('article') ?? document.body).dispatchEvent(event);
}

test('TAB-1.1 each document has a tab with its name, and its full path on hover', async () => {
    await started();
    expect(tabNames()).toEqual(['a.md', 'b.md', 'c.md *']);
    expect(tabElement('a.md').title).toBe(a);
    await expect.poll(() => fakeTitle()).toBe('c.md — Arkdo');
});

test('TAB-1.3 clicking a tab switches to its document at the place it was left', async () => {
    const screen = await started();
    documentArea().scrollTop = 600;
    await expect.poll(() => documentArea().scrollTop).toBe(600);
    await screen.getByRole('tab', { name: 'a.md' }).click();
    await expect.element(screen.getByRole('heading', { name: 'a' })).toBeVisible();
    expect(documentArea().scrollTop).toBe(0);
    await screen.getByRole('tab', { name: 'c.md' }).click();
    await expect.element(screen.getByText('Paragraph 0 of c.')).toBeInTheDocument();
    await expect.poll(() => Math.abs(documentArea().scrollTop - 600)).toBeLessThan(2);
});

test('TAB-1.6 the × and a middle click close an unpinned tab', async () => {
    const screen = await started();
    await screen.getByRole('button', { name: 'Close c.md' }).click();
    await expect.poll(tabNames).toEqual(['a.md', 'b.md *']);
    tabElement('a.md').dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true }));
    await expect.poll(() => tabNames()).toEqual(['b.md *']);
});

test('TAB-4.1 TAB-4.3 Ctrl+W closes the active tab and Ctrl+Shift+T reopens it', async () => {
    const screen = await started();
    press('w');
    await expect.element(screen.getByRole('heading', { name: 'b' })).toBeVisible();
    expect(tabNames()).toEqual(['a.md', 'b.md *']);
    await expect.poll(() => fakeMenuState().closedTabs).toBe(true);
    press('T', { shiftKey: true });
    await expect.element(screen.getByRole('heading', { name: 'c' })).toBeVisible();
    expect(tabNames()).toEqual(['a.md', 'b.md', 'c.md *']);
});

test('TAB-4.2 APP-3.4 Ctrl+Tab (⌃Tab on the Mac) goes to the next tab, wrapping around, and the Go menu’s items are on with several tabs', async () => {
    const screen = await started();
    await expect.poll(() => fakeMenuState().severalTabs).toBe(true);
    // On the Mac, ⌘Tab is the system's, and Next Tab is ⌃Tab.
    press('Tab', isMac() ? { metaKey: false, ctrlKey: true } : {});
    await expect.element(screen.getByRole('heading', { name: 'a' })).toBeVisible();
    await chooseFakeMenuItem('previous-tab');
    await expect.element(screen.getByRole('heading', { name: 'c' })).toBeVisible();
});

test('TAB-2.1 TAB-2.2 TAB-2.3 a pinned tab moves to the pinned row, which shows only while a tab is pinned', async () => {
    const screen = await started();
    expect(screen.getByRole('tablist', { name: 'Pinned tabs' }).query()).toBeNull();
    tabElement('a.md').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(fakeContextMenus()).toEqual([
        {
            kind: 'tab',
            pinned: false,
            others: true,
            right: true,
            unpinned: false,
            moveLeft: false,
            moveRight: true,
            relative: false,
        },
    ]);
    await chooseFakeMenuItem('tab-pin');
    await expect.element(screen.getByRole('tablist', { name: 'Pinned tabs' })).toHaveTextContent('a.md');
    expect(screen.getByRole('button', { name: 'Close a.md' }).query()).toBeNull();
    tabElement('a.md').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(fakeContextMenus().at(-1)).toEqual({
        kind: 'tab',
        pinned: true,
        others: false,
        right: false,
        unpinned: true,
        moveLeft: false,
        moveRight: false,
        relative: false,
    });
    await chooseFakeMenuItem('tab-unpin');
    await expect.element(screen.getByRole('tablist', { name: 'Pinned tabs' })).not.toBeInTheDocument();
});

test('TAB-3.1 the tab menu’s items act on the tab right-clicked, not the active one', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    await started();
    tabElement('a.md').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await chooseFakeMenuItem('tab-copy-path');
    expect(writeText).toHaveBeenCalledWith(a);
    await chooseFakeMenuItem('tab-close-right');
    expect(tabNames()).toEqual(['a.md *']);
});

test('TAB-3.3 Close Unpinned Tabs on a pinned tab closes the rest, and is greyed out with none left', async () => {
    await started();
    tabElement('a.md').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await chooseFakeMenuItem('tab-pin');
    tabElement('a.md').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(fakeContextMenus().at(-1)).toMatchObject({ pinned: true, unpinned: true });
    await chooseFakeMenuItem('tab-close-unpinned');
    await expect.poll(tabNames).toEqual(['a.md *']);
    tabElement('a.md').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(fakeContextMenus().at(-1)).toMatchObject({ pinned: true, unpinned: false });
});

test('TAB-1.8 ▾ lists the row’s tabs, and choosing one switches to it', async () => {
    const screen = await started();
    const button = screen.getByRole('button', { name: 'All tabs' });
    await expect.element(button).toHaveAttribute('aria-haspopup', 'menu');
    await button.click();
    await expect
        .poll(fakeContextMenus)
        .toEqual([expect.objectContaining({ kind: 'tabList', names: ['a.md', 'b.md', 'c.md'], active: 2 })]);
    await chooseFakeMenuItem('tab-list-1');
    await expect.element(screen.getByRole('heading', { name: 'b' })).toBeVisible();
});

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/** A pointer event at `x` and `y` in the window. */
function pointer(type: string, x: number, y: number): PointerEvent {
    return new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: y });
}

/** Drags a tab through these points, a frame apart as a hand would, so the rows can change between moves. */
async function dragTab(name: string, points: { x: number; y: number }[]): Promise<void> {
    const dragged = tabElement(name);
    const [first, ...rest] = points;
    if (!first) return;
    dragged.dispatchEvent(pointer('pointerdown', first.x, first.y));
    for (const { x, y } of rest) {
        await frame();
        dragged.dispatchEvent(pointer('pointermove', x, y));
    }
    await frame();
    const last = rest.at(-1) ?? first;
    dragged.dispatchEvent(pointer('pointerup', last.x, last.y));
}

test('TAB-1.5 a tab dragged along its row moves there, the row staying under the pointer', async () => {
    await started();
    const start = tabElement('a.md').getBoundingClientRect();
    const end = tabElement('c.md').getBoundingClientRect();
    const y = start.top + 10;
    await dragTab('a.md', [
        { x: start.left + 10, y },
        { x: start.left + 30, y },
        { x: end.left + 10, y },
        { x: end.right - 5, y },
    ]);
    await expect.poll(() => tabNames()).toEqual(['b.md', 'c.md', 'a.md *']);
});

test('TAB-2.5 with none pinned, a dragged tab can drop on a pinned row shown under the tab row, and is pinned', async () => {
    const screen = await started();
    const dragged = tabElement('a.md');
    const start = dragged.getBoundingClientRect();
    dragged.dispatchEvent(pointer('pointerdown', start.left + 10, start.top + 10));
    await frame();
    // Pressed, it's the active tab, which is a pixel taller.
    const pressed = tabElement('a.md').getBoundingClientRect().top;
    dragged.dispatchEvent(pointer('pointermove', start.left + 30, start.top + 10));
    const zone = screen.getByRole('tablist', { name: 'Pinned tabs' });
    await expect.element(zone).toBeVisible();
    expect(tabElement('a.md').getBoundingClientRect().top).toBe(pressed);
    const rect = zone.element().getBoundingClientRect();
    expect(rect.top).toBeGreaterThanOrEqual(document.querySelector('.tab-row')?.getBoundingClientRect().bottom ?? 0);
    await frame();
    dragged.dispatchEvent(pointer('pointermove', rect.left + 40, rect.top + 10));
    await frame();
    dragged.dispatchEvent(pointer('pointerup', rect.left + 40, rect.top + 10));
    await expect.element(screen.getByRole('tablist', { name: 'Pinned tabs' })).toHaveTextContent('a.md');
});

test('TAB-2.2 TAB-2.5 with every tab pinned there’s no tab row, but a dragged tab can drop on one to be unpinned', async () => {
    const screen = await started([a]);
    const row = screen.getByRole('tablist', { name: 'Tabs', exact: true });
    await expect.element(row).toBeVisible();
    tabElement('a.md').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await chooseFakeMenuItem('tab-pin');
    await expect.element(row).not.toBeInTheDocument();
    const dragged = tabElement('a.md');
    const start = dragged.getBoundingClientRect();
    dragged.dispatchEvent(pointer('pointerdown', start.left + 10, start.top + 10));
    await frame();
    dragged.dispatchEvent(pointer('pointermove', start.left + 30, start.top + 10));
    await expect.element(screen.getByText('Drop here to unpin')).toBeVisible();
    expect(tabElement('a.md').getBoundingClientRect().top).toBe(start.top);
    const rect = row.element().getBoundingClientRect();
    dragged.dispatchEvent(pointer('pointermove', rect.left + 40, rect.top + 10));
    await frame();
    dragged.dispatchEvent(pointer('pointerup', rect.left + 40, rect.top + 10));
    await expect.element(row).toHaveTextContent('a.md');
    await expect.element(screen.getByRole('tablist', { name: 'Pinned tabs' })).not.toBeInTheDocument();
});

test('TAB-1.5 TAB-4.1 a tab closed while it’s dragged stays closed, and the drag ends', async () => {
    await started();
    const dragged = tabElement('a.md');
    const start = dragged.getBoundingClientRect();
    const end = tabElement('c.md').getBoundingClientRect();
    dragged.dispatchEvent(pointer('pointerdown', start.left + 10, start.top + 10));
    await frame();
    dragged.dispatchEvent(pointer('pointermove', start.left + 30, start.top + 10));
    await expect.poll(() => document.querySelector('[role="tablist"][aria-label="Pinned tabs"]')).not.toBeNull();
    press('w');
    await expect.poll(() => tabNames()).toEqual(['b.md *', 'c.md']);
    // The pointer is released over a tab still there, as the closed one's element is gone.
    const over = tabElement('c.md');
    over.dispatchEvent(pointer('pointermove', end.right - 5, end.top + 10));
    over.dispatchEvent(pointer('pointerup', end.right - 5, end.top + 10));
    await frame();
    expect(tabNames()).toEqual(['b.md *', 'c.md']);
    expect(document.querySelector('[role="tablist"][aria-label="Pinned tabs"]')).toBeNull();
});

test('TAB-1.8 ‹ and › show while the tabs don’t fit, and scroll the row', async () => {
    const screen = await started(Array.from({ length: 12 }, (_, index) => `C:\\docs\\a-rather-long-name-${index}.md`));
    screen.container.style.width = '600px';
    const left = screen.getByRole('button', { name: 'Scroll Tabs Left' });
    const right = screen.getByRole('button', { name: 'Scroll Tabs Right' });
    const row = () => document.querySelector<HTMLElement>('[role="tablist"][aria-label="Tabs"]')?.scrollLeft ?? 0;
    // The last tab is active, so the row is scrolled to its end.
    await expect.element(right).toBeDisabled();
    await expect.element(left).toBeEnabled();
    const end = row();
    await left.click();
    await expect.poll(row).toBeLessThan(end);
    await expect.element(right).toBeEnabled();
    // Wide enough for the tabs, though not for them and ‹ and › too: ‹ and › go, all 34 px of ▾ and its margin aside.
    const tabs = document.querySelector<HTMLElement>('[role="tablist"][aria-label="Tabs"]')?.scrollWidth ?? 0;
    screen.container.style.width = `${tabs + 34 + 20}px`;
    await expect.element(left).not.toBeInTheDocument();
    await expect.element(right).not.toBeInTheDocument();
    // The pointer leaves the row, so the next test's tabs aren't hovered, which shows their × and adds it to their names.
    await userEvent.hover(documentArea());
});

test('TAB-1.8 the active tab stays in view as its row narrows', async () => {
    const screen = await started(Array.from({ length: 12 }, (_, index) => `C:\\docs\\a-rather-long-name-${index}.md`));
    screen.container.style.width = '900px';
    const row = document.querySelector<HTMLElement>('[role="tablist"][aria-label="Tabs"]')!;
    const inView = (tab: Element) => {
        const [{ left, right }, bounds] = [tab.getBoundingClientRect(), row.getBoundingClientRect()];
        return left >= bounds.left - 1 && right <= bounds.right + 1;
    };
    await expect.element(screen.getByRole('button', { name: 'Scroll Tabs Left' })).toBeEnabled();
    row.scrollLeft = 0;
    const last = [...row.querySelectorAll<HTMLElement>('[role="tab"]')].findLast(inView)!;
    last.dispatchEvent(pointer('pointerdown', 0, 0));
    last.dispatchEvent(pointer('pointerup', 0, 0));
    await expect.poll(() => last.getAttribute('aria-selected')).toBe('true');
    screen.container.style.width = '500px';
    await expect.poll(() => row.clientWidth).toBeLessThan(500);
    await expect.poll(() => inView(last)).toBe(true);
});

test('TAB-1.8 ‹ and › aren’t shown while the tabs fit, and ▾ goes with the row when every tab is pinned', async () => {
    const screen = await started([a]);
    expect(screen.getByRole('button', { name: 'Scroll Tabs Left' }).query()).toBeNull();
    expect(screen.getByRole('button', { name: 'Scroll Tabs Right' }).query()).toBeNull();
    tabElement('a.md').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await chooseFakeMenuItem('tab-pin');
    await expect.element(screen.getByRole('button', { name: 'All tabs' })).not.toBeInTheDocument();
});

test('APP-3.2 Enter shows the tab focused, and an arrow with Alt is left to the window, as Back or Forward', async () => {
    const screen = await started();
    tabElement('c.md').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await chooseFakeMenuItem('tab-pin');
    await expect.element(screen.getByRole('tablist', { name: 'Pinned tabs' })).toHaveTextContent('c.md');
    const first = tabElement('a.md');
    const alt = new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true, cancelable: true });
    first.dispatchEvent(alt);
    // The window takes it as Forward, which is Alt+→ but on the Mac (TAB-5.3).
    expect(alt.defaultPrevented).toBe(!isMac());
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await expect.element(screen.getByRole('heading', { name: 'a' })).toBeVisible();
});

test('TAB-1.9 the tab of a deleted document is marked', async () => {
    await started();
    await deleteFakeFile(a);
    await expect.poll(() => tabElement('a.md').querySelector('.deleted')).toBeTruthy();
    expect(tabElement('a.md').title).toBe(`${a} (deleted or moved)`);
});

/** Back or Forward from the keyboard: Alt+← and Alt+→, or ⌘[ and ⌘] on the Mac (TAB-5.3, APP-3.4). */
function pressHistory(by: 'back' | 'forward'): void {
    const init = isMac()
        ? { key: by === 'back' ? '[' : ']', metaKey: true }
        : { key: by === 'back' ? 'ArrowLeft' : 'ArrowRight', altKey: true };
    document.body.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true }));
}

/** The mouse's back (3) or forward (4) button. */
function mouseButton(button: 3 | 4): void {
    for (const type of ['mousedown', 'mouseup']) {
        document.body.dispatchEvent(new MouseEvent(type, { button, bubbles: true, cancelable: true }));
    }
}

test('TAB-5.3 APP-3.3 Back and Forward, from the keys, the Go menu and the mouse, return to the place left', async () => {
    const screen = await started();
    expect(fakeMenuState().canGoForward).toBe(false);
    documentArea().scrollTop = 600;
    await expect.poll(() => documentArea().scrollTop).toBe(600);
    await screen.getByRole('tab', { name: 'a.md' }).click();
    await expect.element(screen.getByRole('heading', { name: 'a' })).toBeVisible();
    await expect.poll(() => fakeMenuState().canGoBack).toBe(true);

    pressHistory('back');
    await expect.element(screen.getByText('Paragraph 0 of c.')).toBeInTheDocument();
    await expect.poll(() => Math.abs(documentArea().scrollTop - 600)).toBeLessThan(2);
    await expect.poll(() => fakeMenuState().canGoForward).toBe(true);

    await chooseFakeMenuItem('forward');
    await expect.element(screen.getByRole('heading', { name: 'a' })).toBeVisible();
    await chooseFakeMenuItem('back');
    await expect.element(screen.getByText('Paragraph 0 of c.')).toBeInTheDocument();
    mouseButton(4);
    await expect.element(screen.getByRole('heading', { name: 'a' })).toBeVisible();
    mouseButton(3);
    await expect.element(screen.getByText('Paragraph 0 of c.')).toBeInTheDocument();
    pressHistory('back');
    await expect.element(screen.getByRole('heading', { name: 'b' })).toBeVisible();
    pressHistory('forward');
    await expect.element(screen.getByText('Paragraph 0 of c.')).toBeInTheDocument();
    await expect.poll(() => Math.abs(documentArea().scrollTop - 600)).toBeLessThan(2);
});

test('TAB-5.1 a link opens its document in a tab of its own, and Back returns to the tab it was followed from', async () => {
    installFakeCore({ files: { [a]: '# a\n\n[To b](b.md)', [b]: '# b' }, startupPaths: [a] });
    const screen = await render(App);
    await screen.getByRole('link', { name: 'To b' }).click();
    await expect.element(screen.getByRole('heading', { name: 'b' })).toBeVisible();
    expect(tabNames()).toEqual(['a.md', 'b.md *']);
    pressHistory('back');
    await expect.element(screen.getByRole('heading', { name: 'a' })).toBeVisible();
    expect(tabNames()).toEqual(['a.md *', 'b.md']);
});

test('TAB-1.3 TAB-5.3 a place in a <details> the reader opened, or in plain text, is returned to', async () => {
    const more = `<details>\n<summary>More</summary>\n\n${long('x').slice(4)}\n\n</details>`;
    installFakeCore({
        files: { [a]: '# a', [b]: `Plain text.\n\n${'A line of it.\n\n'.repeat(80_000)}`, [c]: `# c\n\n${more}` },
        startupPaths: [a, b, c],
    });
    const screen = await render(App);
    screen.container.style.height = '500px';
    await expect.element(screen.getByRole('heading', { name: 'c' })).toBeVisible();
    document.querySelector('details')!.open = true;
    documentArea().scrollTop = 600;
    await screen.getByRole('tab', { name: 'b.md' }).click();
    await expect.poll(() => document.querySelector('article pre')).not.toBeNull();
    documentArea().scrollTop = 5000;
    await screen.getByRole('tab', { name: 'c.md' }).click();
    await expect.poll(() => document.querySelector('details')?.open).toBe(true);
    await expect.poll(() => Math.abs(documentArea().scrollTop - 600)).toBeLessThan(2);
    pressHistory('back');
    await expect.poll(() => document.querySelector('article pre')).not.toBeNull();
    await expect.poll(() => Math.abs(documentArea().scrollTop - 5000)).toBeLessThan(2);
    pressHistory('forward');
    await expect.poll(() => document.querySelector('details')?.open).toBe(true);
    await expect.poll(() => Math.abs(documentArea().scrollTop - 600)).toBeLessThan(2);
});

test('VIEW-3.1 a link to a heading just added to a document open in another tab goes to it', async () => {
    installFakeCore({ files: { [a]: '# a\n\n[To new](b.md#new)', [b]: long('b') }, startupPaths: [b, a] });
    const screen = await render(App);
    screen.container.style.height = '500px';
    await screen.getByRole('tab', { name: 'b.md' }).click();
    await expect.element(screen.getByRole('heading', { name: 'b' })).toBeVisible();
    await screen.getByRole('tab', { name: 'a.md' }).click();
    await setFakeFile(b, `${long('b')}\n\n## New\n\n${long('y').slice(4)}`);
    setFakeDelay('read_document', 300);
    await screen.getByRole('link', { name: 'To new' }).click();
    const heading = screen.getByRole('heading', { name: 'New' });
    await expect.element(heading).toBeInTheDocument();
    const area = documentArea().getBoundingClientRect().top;
    await expect.poll(() => Math.abs(heading.element().getBoundingClientRect().top - area)).toBeLessThan(2);
});

test('TAB-5.2 a #heading link adds to the history, so Back returns to where it was followed from', async () => {
    const text = `# a\n\n[Down](#far-below)\n\n${long('x').slice(4)}\n\n## Far below\n\nThe end.`;
    installFakeCore({ files: { [a]: text }, startupPaths: [a] });
    const screen = await render(App);
    screen.container.style.height = '500px';
    await screen.getByRole('link', { name: 'Down' }).click();
    await expect.poll(() => documentArea().scrollTop).toBeGreaterThan(0);
    const far = documentArea().scrollTop;
    pressHistory('back');
    await expect.poll(() => documentArea().scrollTop).toBe(0);
    pressHistory('forward');
    await expect.poll(() => Math.abs(documentArea().scrollTop - far)).toBeLessThan(2);
});

test('TAB-1.5 a ⌃-click on the Mac, whose menu takes the release, never starts a drag', async () => {
    vi.spyOn(Navigator.prototype, 'platform', 'get').mockReturnValue('MacIntel');
    await started();
    const tab = tabElement('a.md');
    const { left, top } = tab.getBoundingClientRect();
    const [x, y] = [left + 10, top + 10];
    tab.dispatchEvent(
        new PointerEvent('pointerdown', {
            bubbles: true,
            pointerId: 1,
            button: 0,
            ctrlKey: true,
            clientX: x,
            clientY: y,
        }),
    );
    tab.dispatchEvent(pointer('pointermove', x + 60, y));
    await frame();
    expect(document.querySelector('.dragged')).toBeNull();
    expect(tabNames()).toEqual(['a.md', 'b.md', 'c.md *']);
});

test('VIEW-6.1 double-clicking a tab selects none of its name, and double-clicking the document selects a word', async () => {
    const screen = await started();
    await userEvent.dblClick(tabElement('c.md'));
    expect(window.getSelection()?.toString()).toBe('');
    await userEvent.dblClick(screen.getByText('Paragraph 0 of c.'), { position: { x: 12, y: 8 } });
    await expect.poll(() => window.getSelection()?.toString().trim()).toBe('Paragraph');
});

test('APP-3.3 TAB-5.3 swiping the Mac’s trackpad goes Back and Forward, unless it scrolls something sideways', async () => {
    const wide = `# a\n\n\`\`\`\n${'wide '.repeat(400)}\n\`\`\``;
    installFakeCore({ files: { [a]: wide, [b]: '# b' }, startupPaths: [b, a] });
    const screen = await render(App);
    await expect.element(screen.getByRole('heading', { name: 'a' })).toBeVisible();
    await screen.getByRole('tab', { name: 'b.md' }).click();
    await expect.element(screen.getByRole('heading', { name: 'b' })).toBeVisible();
    await swipeFakeTrackpad(-1);
    await expect.element(screen.getByRole('heading', { name: 'a' })).toBeVisible();

    // The code block can go right, so the swipe is its scrolling. It can't go left, so that swipe is Back or Forward.
    const code = document.querySelector('article pre code');
    const scroll = (deltaX: number) => code?.dispatchEvent(new WheelEvent('wheel', { deltaX, bubbles: true }));
    expect(code).not.toBeNull();
    // From the text itself, as well as the element it's in.
    code?.firstChild?.dispatchEvent(new WheelEvent('wheel', { deltaX: 50, bubbles: true }));
    await swipeFakeTrackpad(1);
    await frame();
    expect(tabNames()).toEqual(['b.md', 'a.md *']);
    await new Promise((resolve) => setTimeout(resolve, 350));
    // WebKit scrolls for a wheel event made here, so it's put back at its edge.
    if (code?.parentElement) code.parentElement.scrollLeft = 0;
    scroll(-50);
    await swipeFakeTrackpad(1);
    await expect.element(screen.getByRole('heading', { name: 'b' })).toBeVisible();
});

test('APP-3.3 DIAG-4.1 over an expanded diagram, swiping and pinching leave the document behind it alone', async () => {
    vi.spyOn(Navigator.prototype, 'platform', 'get').mockReturnValue('MacIntel');
    installFakeCore({ files: { [a]: '# a', [b]: '# b\n\n```mermaid\ngraph LR\n  A-->B\n```' }, startupPaths: [a, b] });
    const screen = await render(App);
    await expect.element(screen.getByRole('heading', { name: 'b' })).toBeVisible();
    await chooseFakeMenuItem('previous-tab');
    await expect.element(screen.getByRole('heading', { name: 'a' })).toBeVisible();
    await chooseFakeMenuItem('next-tab');
    await expect.poll(() => document.querySelector('.arkdo-expand'), { timeout: 10_000 }).toBeTruthy();
    document.querySelector<HTMLElement>('.arkdo-expand')?.click();
    await expect.element(screen.getByRole('dialog', { name: 'Diagram' })).toBeInTheDocument();

    await swipeFakeTrackpad(-1);
    await frame();
    expect(tabNames()).toEqual(['a.md', 'b.md *']);
    const close = document.querySelector('[role="dialog"] [aria-label="Close"]');
    close?.dispatchEvent(new WheelEvent('wheel', { deltaY: -50, ctrlKey: true, bubbles: true, cancelable: true }));
    await frame();
    expect(fakeSettings().zoom).toBe(100);

    document.querySelector<HTMLElement>('[role="dialog"] [aria-label="Close"]')?.click();
    await expect.element(screen.getByRole('dialog', { name: 'Diagram' })).not.toBeInTheDocument();
    await swipeFakeTrackpad(-1);
    await expect.element(screen.getByRole('heading', { name: 'a' })).toBeVisible();
});

test('the active tab covers the line under the row, and joins its document', async () => {
    await started();
    const row = document.querySelector<HTMLElement>('.tab-row');
    const scroller = row?.querySelector<HTMLElement>('.scroller');
    if (!row || !scroller) throw new Error('no tab row');
    const bottom = (element: Element) => element.getBoundingClientRect().bottom;
    expect(bottom(tabElement('c'))).toBe(bottom(row));
    expect(bottom(row)).toBe(documentArea().getBoundingClientRect().top);
    expect(bottom(tabElement('a'))).toBe(bottom(row) - 1);
    // The part that scrolls cuts off what's past its edge.
    expect(bottom(scroller)).toBe(bottom(row));
    expect(scroller.scrollHeight).toBe(scroller.clientHeight);
});
