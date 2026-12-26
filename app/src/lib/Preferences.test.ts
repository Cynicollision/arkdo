import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import core from '../../src-tauri/src/small_window.rs?raw';
import '../app.css';
import {
    changeFakeSettings,
    fakeDefaultsQuestions,
    fakeSettings,
    fakeWindowCloses,
    installFakeCore,
    type FakeCoreOptions,
} from '../fake/fake-core.ts';
import Preferences from './Preferences.svelte';
import { isMac } from './shortcuts.ts';

// The page stops listening to the core as it's unmounted, so it goes before the fake core does.
afterEach(() => {
    cleanup();
    clearMocks();
    document.documentElement.removeAttribute('data-theme');
});

async function opened(options: FakeCoreOptions = {}) {
    installFakeCore(options);
    const screen = await render(Preferences);
    await expect.element(screen.getByRole('button', { name: 'Restore Defaults…' })).toBeVisible();
    return screen;
}

const changed = {
    webImages: 'never',
    width: '60',
    theme: 'dark',
    font: 'serif',
    reopenSession: false,
    smoothScrolling: false,
    checkForUpdates: false,
} as const;

const SMOOTH = 'Smooth scrolling with a mouse wheel';

test('PREF-2 the window shows each setting as it’s stored', async () => {
    const screen = await opened({ settings: changed });
    await expect.element(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
    await expect.element(screen.getByRole('combobox', { name: 'Width' })).toHaveDisplayValue('Document, 60%');
    await expect.element(screen.getByRole('radio', { name: 'Serif', exact: true })).toBeChecked();
    await expect.element(screen.getByRole('combobox', { name: 'Web images' })).toHaveDisplayValue('Never load');
    await expect.element(screen.getByRole('checkbox', { name: 'Reopen last session at startup' })).not.toBeChecked();
});

test('PREF-1.2 each setting is stored as it’s changed', async () => {
    const screen = await opened();
    await screen.getByRole('radio', { name: 'Dark' }).click();
    await expect.poll(() => fakeSettings().theme).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    await screen.getByRole('combobox', { name: 'Width' }).selectOptions('Full');
    await expect.poll(() => fakeSettings().width).toBe('full');
    await screen.getByRole('radio', { name: 'Serif', exact: true }).click();
    await expect.poll(() => fakeSettings().font).toBe('serif');
    await screen.getByRole('combobox', { name: 'Web images' }).selectOptions('Always load');
    await expect.poll(() => fakeSettings().webImages).toBe('always');
    await screen.getByRole('checkbox', { name: 'Reopen last session at startup' }).click();
    await expect.poll(() => fakeSettings().reopenSession).toBe(false);
});

test('PREF-2.6 checking for updates is on until it’s turned off', async () => {
    const screen = await opened();
    const check = screen.getByRole('checkbox', { name: 'Check for updates automatically' });
    await expect.element(check).toBeChecked();
    await check.click();
    await expect.poll(() => fakeSettings().checkForUpdates).toBe(false);
    await screen.getByRole('button', { name: 'Restore Defaults…' }).click();
    await expect.element(check).toBeChecked();
});

test.runIf(isMac())('PREF-2.7 smooth scrolling is a setting on the Mac', async () => {
    const screen = await opened();
    const smooth = screen.getByRole('checkbox', { name: SMOOTH });
    await expect.element(smooth).toBeChecked();
    await smooth.click();
    await expect.poll(() => fakeSettings().smoothScrolling).toBe(false);
    await screen.getByRole('button', { name: 'Restore Defaults…' }).click();
    await expect.element(smooth).toBeChecked();
});

test.skipIf(isMac())('PREF-2.7 elsewhere there is no setting for smooth scrolling', async () => {
    const screen = await opened();
    expect(screen.getByRole('checkbox', { name: SMOOTH }).query()).toBeNull();
});

test('PREF-1.2 a setting changed in the main window shows here too', async () => {
    const screen = await opened();
    await changeFakeSettings({ width: 'full', theme: 'light' });
    await expect.element(screen.getByRole('combobox', { name: 'Width' })).toHaveDisplayValue('Full');
    await expect.element(screen.getByRole('radio', { name: 'Light' })).toBeChecked();
});

test('PREF-1.1 the page fits its window, which isn’t resizable', async () => {
    const screen = await opened();
    // The Mac's is the first.
    const sizes = [...core.matchAll(/PREFERENCES_SIZE: \(f64, f64\) = \(([\d.]+), ([\d.]+)\)/g)];
    expect(sizes).toHaveLength(2);
    const [, width, height] = sizes[isMac() ? 0 : 1] ?? [];
    expect(Number(height)).toBeGreaterThan(0);
    screen.container.style.cssText = `width:${width}px;height:${height}px`;
    const page = screen.container.querySelector('.preferences');
    expect(page?.clientHeight).toBe(Number(height));
    expect(page?.scrollHeight).toBe(page?.clientHeight);
});

test('PREF-1.2 a setting that can’t be stored says so, and holds', async () => {
    const screen = await opened({ settingsFail: 'The disk is full.' });
    await screen.getByRole('radio', { name: 'Dark' }).click();
    await expect
        .element(screen.getByText("The setting couldn't be saved, so it lasts until Arkdo closes: The disk is full."))
        .toBeVisible();
    await expect.element(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
});

test('PREF-1.3 Restore Defaults… asks, then sets every setting back', async () => {
    const screen = await opened({ settings: { ...changed, zoom: 130 } });
    await screen.getByRole('button', { name: 'Restore Defaults…' }).click();
    await expect.element(screen.getByRole('radio', { name: 'System' })).toBeChecked();
    await expect.element(screen.getByRole('radio', { name: 'Sans-serif' })).toBeChecked();
    await expect.element(screen.getByRole('combobox', { name: 'Width' })).toHaveDisplayValue('Document, 80%');
    await expect.element(screen.getByRole('combobox', { name: 'Web images' })).toHaveDisplayValue('Ask');
    await expect.element(screen.getByRole('checkbox', { name: 'Reopen last session at startup' })).toBeChecked();
    expect(fakeDefaultsQuestions()).toBe(1);
    expect(fakeSettings().zoom).toBe(130);
});

test('PREF-1.3 answering no to Restore Defaults… changes nothing', async () => {
    const screen = await opened({ settings: changed, confirmDefaults: false });
    const restore = screen.getByRole('button', { name: 'Restore Defaults…' });
    await restore.click();
    await expect.poll(fakeDefaultsQuestions).toBe(1);
    await expect.element(restore).toBeEnabled();
    expect(fakeSettings()).toMatchObject(changed);
    await expect.element(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
});

test('Esc, and Ctrl+W or ⌘W, close the window', async () => {
    await opened();
    const press = (key: string, init: KeyboardEventInit = {}) =>
        window.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true, ...init }));
    press('w');
    expect(fakeWindowCloses()).toBe(0);
    press('Escape');
    await expect.poll(fakeWindowCloses).toBe(1);
    press('w', isMac() ? { metaKey: true } : { ctrlKey: true });
    await expect.poll(fakeWindowCloses).toBe(2);
});
