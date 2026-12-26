import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import core from '../../src-tauri/src/small_window.rs?raw';
import '../app.css';
import {
    fakeAppInfo,
    fakeCreditsOpened,
    fakeRepositoryOpened,
    fakeWindowCloses,
    installFakeCore,
    setFakeFailing,
} from '../fake/fake-core.ts';
import About from './About.svelte';
import { isMac } from './shortcuts.ts';

afterEach(() => {
    cleanup();
    clearMocks();
});

async function opened() {
    installFakeCore();
    const screen = await render(About);
    await expect.element(screen.getByText(`Version ${fakeAppInfo.version}`)).toBeVisible();
    return screen;
}

test('APP-6.1 About says what Arkdo is, its version, its license and who made it', async () => {
    const screen = await opened();
    await expect.element(screen.getByRole('heading', { name: 'Arkdo' })).toBeVisible();
    await expect.element(screen.getByText('A viewer for Markdown files.')).toBeVisible();
    await expect.element(screen.getByText('Open source, under the MIT license.')).toBeVisible();
    await expect.element(screen.getByText('Made by Sean Normoyle.')).toBeVisible();
    const icon = screen.container.querySelector('img');
    await expect.poll(() => icon?.naturalWidth).toBeGreaterThan(0);
});

test('APP-6.1 the version can be selected, to copy', async () => {
    const screen = await opened();
    const version = screen.getByText(`Version ${fakeAppInfo.version}`).element();
    getSelection()?.selectAllChildren(version);
    expect(getSelection()?.toString()).toBe(`Version ${fakeAppInfo.version}`);
});

test('APP-6.1 its link opens the project on GitHub', async () => {
    const screen = await opened();
    await screen.getByRole('link', { name: 'Arkdo on GitHub' }).click();
    await expect.poll(fakeRepositoryOpened).toBe(1);
    expect(fakeCreditsOpened()).toBe(0);
});

test('APP-6.2 Credits and Licenses opens the credits on GitHub', async () => {
    const screen = await opened();
    await screen.getByRole('link', { name: 'Credits and Licenses' }).click();
    await expect.poll(fakeCreditsOpened).toBe(1);
    expect(fakeRepositoryOpened()).toBe(0);
});

test('APP-6.1 a page that can’t be opened says so', async () => {
    const screen = await opened();
    setFakeFailing('open_repository');
    await screen.getByRole('link', { name: 'Arkdo on GitHub' }).click();
    await expect.element(screen.getByText("The page couldn't be opened: Error: open_repository failed")).toBeVisible();
});

test('APP-6.1 the page fits its window, which isn’t resizable', async () => {
    const screen = await opened();
    const [, width, height] = /ABOUT_SIZE: \(f64, f64\) = \(([\d.]+), ([\d.]+)\)/.exec(core) ?? [];
    expect(Number(height)).toBeGreaterThan(0);
    const page = screen.container.querySelector('.page');
    screen.container.style.cssText = `width:${width}px;height:${height}px`;
    // With no more than a little to spare at the bottom.
    const spare = Number(height) - (page?.getBoundingClientRect().height ?? 0);
    expect(spare).toBeGreaterThanOrEqual(0);
    expect(spare).toBeLessThan(8);
    expect(page?.scrollWidth).toBeLessThanOrEqual(Number(width));
});

test('APP-6.1 Esc, and Ctrl+W or ⌘W, close the window', async () => {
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
