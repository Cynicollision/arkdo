import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import App from './App.svelte';
import './app.css';
import { changeFakeSettings, fakePreferencesOpened, installFakeCore, type FakeCoreOptions } from './fake/fake-core.ts';
import { isMac } from './lib/shortcuts.ts';

// The app stops listening to the core as it's unmounted, so it goes before the fake core does.
afterEach(() => {
    cleanup();
    clearMocks();
});

const path = 'C:\\repo\\README.md';

async function started(text: string, options: FakeCoreOptions = {}) {
    installFakeCore({ files: { [path]: text }, startupPaths: [path], ...options });
    const screen = await render(App);
    screen.container.style.height = '500px';
    await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
    return screen;
}

function font(selector: string): string {
    const element = document.querySelector(`.arkdo-document ${selector}`);
    return element ? getComputedStyle(element).fontFamily : '';
}

test('PREF-1.1 Ctrl+, or ⌘, opens the Preferences window', async () => {
    await started('# Readme');
    window.dispatchEvent(
        new KeyboardEvent('keydown', {
            key: ',',
            cancelable: true,
            ...(isMac() ? { metaKey: true } : { ctrlKey: true }),
        }),
    );
    await expect.poll(fakePreferencesOpened).toBe(1);
});

test('VIEW-2.1 PREF-2.4 the serif is for the body text and headings, and code keeps its own font', async () => {
    await started('# Readme\n\n### Third\n\nText and `code`.');
    const mono = font('code');
    expect(font('p')).not.toContain('Georgia');
    await changeFakeSettings({ font: 'serif' });
    await expect.poll(() => font('p')).toContain('Georgia');
    expect(font('h1')).toContain('Georgia');
    expect(font('h3')).toContain('Georgia');
    expect(font('code')).toBe(mono);
    await changeFakeSettings({ font: 'sans' });
    await expect.poll(() => font('h1')).not.toContain('Georgia');
});

test('PREF-1.2 a change in Preferences leaves the rest as it was', async () => {
    const screen = await started('# Readme', { settings: { zoom: 130 } });
    await changeFakeSettings({ width: 'full', theme: 'dark' });
    await expect.poll(() => document.querySelector('.column')?.classList.contains('full')).toBe(true);
    expect(document.documentElement.dataset.theme).toBe('dark');
    await expect.element(screen.getByText('130%')).toBeVisible();
    await changeFakeSettings({ theme: 'system' });
    await expect.poll(() => document.documentElement.dataset.theme).toBeUndefined();
});

test('VIEW-4.4 Web images changed in Preferences reaches the open document', async () => {
    // An address nothing answers, so the test reaches no one.
    const screen = await started('# Readme\n\n![A chart](https://images.invalid/a.png)', {
        settings: { webImages: 'never' },
    });
    const image = () => document.querySelector('.arkdo-document img')?.getAttribute('src');
    expect(image()).toBeUndefined();
    await changeFakeSettings({ webImages: 'ask' });
    await expect.element(screen.getByRole('button', { name: "Don't Ask Again" })).toBeVisible();
    await changeFakeSettings({ webImages: 'always' });
    await expect.poll(image).toBe('https://images.invalid/a.png');
});
