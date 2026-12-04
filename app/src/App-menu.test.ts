import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import App from './App.svelte';
import { fakeContextMenus, installFakeCore, type FakeCoreOptions } from './fake/fake-core.ts';
import { isMac } from './lib/shortcuts.ts';

// The app stops listening to the core as it's unmounted, so it goes before the fake core does.
afterEach(() => {
    cleanup();
    clearMocks();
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

// The Mac's menus are the system's menu bar, so it has no ☰ button.
test.skipIf(isMac())('APP-3.5 the ☰ button starts the sidebar header with a folder open', async () => {
    const screen = await started({ startupPaths: [folder, path] });
    await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
    expect(menuButtons()).toEqual(['header']);
    const button = screen.getByRole('button', { name: 'Menu' });
    await button.click();
    // In the header it opens under the button.
    expect(lastMenu()).toMatchObject({ kind: 'appMenu', y: button.element().getBoundingClientRect().bottom });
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
        expect(lastMenu()).toMatchObject({ kind: 'appMenu', y: button.element().getBoundingClientRect().top });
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
