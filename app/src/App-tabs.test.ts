import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import App from './App.svelte';
import {
    chooseFakeMenuItem,
    deleteFakeFile,
    fakeContextMenus,
    fakeMenuState,
    fakeTitle,
    installFakeCore,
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
    expect(tabNames()).toEqual(['a.md', 'b.md *']);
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

test('TAB-4.2 Ctrl+Tab goes to the next tab, wrapping around, and the Go menu’s items are on with several tabs', async () => {
    const screen = await started();
    await expect.poll(() => fakeMenuState().severalTabs).toBe(true);
    press('Tab');
    await expect.element(screen.getByRole('heading', { name: 'a' })).toBeVisible();
    await chooseFakeMenuItem('previous-tab');
    await expect.element(screen.getByRole('heading', { name: 'c' })).toBeVisible();
});

test('TAB-2.1 TAB-2.2 TAB-2.3 a pinned tab moves to the pinned row, which shows only while a tab is pinned', async () => {
    const screen = await started();
    expect(screen.getByRole('tablist', { name: 'Pinned tabs' }).query()).toBeNull();
    tabElement('a.md').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(fakeContextMenus()).toEqual([{ kind: 'tab', pinned: false, others: true, right: true }]);
    await chooseFakeMenuItem('tab-pin');
    await expect.element(screen.getByRole('tablist', { name: 'Pinned tabs' })).toHaveTextContent('a.md');
    expect(screen.getByRole('button', { name: 'Close a.md' }).query()).toBeNull();
    tabElement('a.md').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(fakeContextMenus().at(-1)).toEqual({ kind: 'tab', pinned: true, others: false, right: false });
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

test('TAB-1.8 ▾ lists the row’s tabs, and choosing one switches to it', async () => {
    const screen = await started();
    await screen.getByRole('button', { name: 'All tabs' }).click();
    expect(fakeContextMenus()).toEqual([
        expect.objectContaining({ kind: 'tabList', names: ['a.md', 'b.md', 'c.md'], active: 2 }),
    ]);
    await chooseFakeMenuItem('tab-list-1');
    await expect.element(screen.getByRole('heading', { name: 'b' })).toBeVisible();
});

test('TAB-1.5 a tab dragged along its row moves there', async () => {
    await started();
    const dragged = tabElement('a.md');
    const start = dragged.getBoundingClientRect();
    const end = tabElement('c.md').getBoundingClientRect();
    const at = (x: number) => ({ bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: start.top + 10 });
    dragged.dispatchEvent(new PointerEvent('pointerdown', at(start.left + 10)));
    dragged.dispatchEvent(new PointerEvent('pointermove', at(end.right - 5)));
    dragged.dispatchEvent(new PointerEvent('pointerup', at(end.right - 5)));
    await expect.poll(() => tabNames()).toEqual(['b.md', 'c.md', 'a.md *']);
});

test('TAB-1.9 the tab of a deleted document is marked', async () => {
    await started();
    await deleteFakeFile(a);
    await expect.poll(() => tabElement('a.md').querySelector('.deleted')).toBeTruthy();
    expect(tabElement('a.md').title).toBe(`${a} (deleted or moved)`);
});
