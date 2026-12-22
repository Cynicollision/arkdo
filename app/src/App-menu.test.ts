import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import App from './App.svelte';
import {
    fakeContextMenus,
    fakeMenuPlaces,
    fakeWindowCloses,
    installFakeCore,
    type FakeCoreOptions,
} from './fake/fake-core.ts';
import { isMac } from './lib/shortcuts.ts';

// The app stops listening to the core as it's unmounted, so it goes before the fake core does.
afterEach(() => {
    cleanup();
    clearMocks();
    vi.restoreAllMocks();
});

const folder = 'C:\\repo';
const path = `${folder}\\README.md`;
const files = { [path]: '# Readme' };

async function started(options: FakeCoreOptions) {
    installFakeCore({ files, ...options });
    const screen = await render(App);
    screen.container.style.height = '500px';
    return screen;
}

/** The ☰ buttons the window shows, by what they're in. */
function menuButtons(): string[] {
    return [...document.querySelectorAll('[data-app-menu]')].map(
        (button) => button.closest('header, footer, main')?.tagName.toLowerCase() ?? '',
    );
}

function lastMenu() {
    return fakeContextMenus().at(-1);
}

function key(type: 'keydown' | 'keyup', key: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...init });
    window.dispatchEvent(event);
    return event;
}

test('APP-9.3 a menu opens where it’s asked for when the system makes the page larger', async () => {
    const screen = await started({ startupPaths: [folder, path] });
    await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
    vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(1.5);
    const tab = screen.getByRole('tab').element();
    tab.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 20 }));
    await expect.poll(() => fakeMenuPlaces().at(-1)).toEqual([150, 30]);
    const button = screen.getByRole('button', { name: 'All tabs' });
    await button.click();
    const { left, bottom } = button.element().getBoundingClientRect();
    await expect.poll(lastMenu).toMatchObject({ kind: 'tabList', x: left * 1.5, y: bottom * 1.5 });
});

// The Mac's menus are the system's menu bar, so it has no ☰ button.
test.skipIf(isMac())('APP-3.5 the ☰ button starts the sidebar header with a folder open', async () => {
    const screen = await started({ startupPaths: [folder, path] });
    await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
    expect(menuButtons()).toEqual(['header']);
    const button = screen.getByRole('button', { name: 'Menu' });
    await button.click();
    // In the header it opens under the button.
    await expect.poll(lastMenu).toMatchObject({ kind: 'appMenu', y: button.element().getBoundingClientRect().bottom });
});

test.skipIf(isMac())(
    'APP-3.5 with no sidebar the ☰ button starts the status bar, which then always shows',
    async () => {
        const screen = await started({ startupPaths: [folder], settings: { sidebar: false } });
        await expect.poll(menuButtons).toEqual(['footer']);
        // A folder with no tab has no path to show.
        expect(screen.container.querySelector('footer')?.textContent.trim()).toBe('');
        const button = screen.getByRole('button', { name: 'Menu' });
        await button.click();
        // It opens from the button's top, so the system puts it above when it doesn't fit below.
        await expect.poll(lastMenu).toMatchObject({ kind: 'appMenu', y: button.element().getBoundingClientRect().top });
    },
);

test.skipIf(isMac())('APP-3.5 the ☰ button shows with only documents open, and with nothing open', async () => {
    const screen = await started({ startupPaths: [path] });
    await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
    expect(menuButtons()).toEqual(['footer']);
    cleanup();
    await started({ startupPaths: [] });
    await expect.poll(menuButtons).toEqual(['main']);
});

test.skipIf(isMac())('APP-3.5 Alt and F10 open the menu', async () => {
    const screen = await started({ startupPaths: [path] });
    await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
    key('keydown', 'Alt', { altKey: true });
    expect(key('keyup', 'Alt').defaultPrevented).toBe(true);
    expect(lastMenu()).toMatchObject({ kind: 'appMenu' });
    expect(key('keydown', 'F10').defaultPrevented).toBe(true);
    expect(fakeContextMenus()).toHaveLength(2);
    // Alt let go after another key, as in Alt+← for Back, opens nothing, even after Alt repeats while it's held.
    key('keydown', 'Alt', { altKey: true });
    key('keydown', 'ArrowLeft', { altKey: true });
    key('keydown', 'Alt', { altKey: true, repeat: true });
    key('keyup', 'Alt');
    expect(fakeContextMenus()).toHaveLength(2);
    // Nor does Alt let go after the window lost the focus while it was held, as with Alt+Tab.
    key('keydown', 'Alt', { altKey: true });
    window.dispatchEvent(new FocusEvent('blur'));
    key('keyup', 'Alt');
    expect(fakeContextMenus()).toHaveLength(2);
});

test.runIf(isMac())(
    'TAB-4.1 APP-3.4 ⌘W closes the tab, then the window once no tab is open, and ⌘⇧W the window',
    async () => {
        const screen = await started({ startupPaths: [folder, path] });
        await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
        key('keydown', 'w', { metaKey: true, shiftKey: true });
        await expect.poll(fakeWindowCloses).toBe(1);
        key('keydown', 'w', { metaKey: true });
        await expect.element(screen.getByRole('heading', { name: 'Readme' })).not.toBeInTheDocument();
        expect(fakeWindowCloses()).toBe(1);
        // The folder is still open, with no tab.
        key('keydown', 'w', { metaKey: true });
        await expect.poll(fakeWindowCloses).toBe(2);
    },
);

test.skipIf(isMac())('TAB-4.1 Ctrl+W with no tab open leaves the window open', async () => {
    await started({ startupPaths: [] });
    key('keydown', 'w', { ctrlKey: true });
    await new Promise((done) => setTimeout(done, 100));
    expect(fakeWindowCloses()).toBe(0);
});
