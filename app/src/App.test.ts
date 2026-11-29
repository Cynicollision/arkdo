import { emit } from '@tauri-apps/api/event';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, expect, test } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import App from './App.svelte';
import {
    deleteFakeFile,
    fakeDialogsOpened,
    fakeTitle,
    fakeWatched,
    installFakeCore,
    setFakeFile,
    setFakeUnreadable,
} from './fake/fake-core.ts';
import { isMac } from './lib/shortcuts.ts';

// The app stops listening to the core as it's unmounted, so it goes before the fake core does.
afterEach(() => {
    cleanup();
    clearMocks();
});

const path = 'C:\\docs\\notes.md';

function start(options: Parameters<typeof installFakeCore>[0]) {
    installFakeCore(options);
    return render(App);
}

test('FILE-1.3 opens the document the app was started with, and APP-2.1 names it in the title', async () => {
    const screen = await start({ files: { [path]: '# Notes\n\nHello.' }, startupPaths: [path] });
    await expect.element(screen.getByRole('heading', { name: 'Notes' })).toBeVisible();
    await expect.poll(() => fakeTitle()).toBe('notes.md — Arkdo');
});

test('APP-2.1 the title is Arkdo with nothing open', async () => {
    const screen = await start({ files: {} });
    await expect.element(screen.getByRole('button', { name: 'Open File…' })).toBeVisible();
    await expect.poll(() => fakeTitle()).toBe('Arkdo');
});

test('FILE-2.1 Open File… opens the document chosen in the dialog', async () => {
    const screen = await start({ files: { [path]: '# Chosen' }, picks: [path] });
    await screen.getByRole('button', { name: 'Open File…' }).click();
    await expect.element(screen.getByRole('heading', { name: 'Chosen' })).toBeVisible();
});

test('FILE-2.1 the File menu’s Open File… opens the dialog too', async () => {
    const screen = await start({ files: { [path]: '# From the menu' }, picks: [path] });
    await expect.element(screen.getByRole('button', { name: 'Open File…' })).toBeVisible();
    await emit('menu', 'open-file');
    await expect.element(screen.getByRole('heading', { name: 'From the menu' })).toBeVisible();
});

test('APP-3.1 Ctrl+O opens the dialog while a document has the focus, and the menu firing too opens no second one', async () => {
    const other = 'C:\\docs\\other.md';
    const screen = await start({
        files: { [path]: '# Notes', [other]: '# Other' },
        startupPaths: [path],
        picks: [other],
    });
    await expect.element(screen.getByRole('heading', { name: 'Notes' })).toBeVisible();
    const command = isMac() ? { metaKey: true } : { ctrlKey: true };
    const press = new KeyboardEvent('keydown', { key: 'o', bubbles: true, cancelable: true, ...command });
    document.querySelector('article')?.dispatchEvent(press);
    await emit('menu', 'open-file');
    expect(press.defaultPrevented).toBe(true);
    await expect.element(screen.getByRole('heading', { name: 'Other' })).toBeVisible();
    expect(fakeDialogsOpened()).toBe(1);
});

test('FILE-3.1 dropping a document on the window opens it', async () => {
    const screen = await start({ files: { [path]: '# Dropped' } });
    await expect.element(screen.getByRole('button', { name: 'Open File…' })).toBeVisible();
    await emit('tauri://drag-drop', { paths: [path], position: { x: 0, y: 0 } });
    await expect.element(screen.getByRole('heading', { name: 'Dropped' })).toBeVisible();
});

test('FILE-1.5 refuses a file that isn’t Markdown, and still opens the documents given with it', async () => {
    const other = 'C:\\docs\\notes.txt';
    const screen = await start({ files: { [other]: 'text', [path]: '# Notes' }, startupPaths: [other, path] });
    await expect.element(screen.getByText('Arkdo opens Markdown files (.md, .markdown)')).toBeVisible();
    await expect.element(screen.getByRole('heading', { name: 'Notes' })).toBeVisible();
});

test('FILE-6.1 and VIEW-5.1 a saved change is shown', async () => {
    const screen = await start({ files: { [path]: '# Before' }, startupPaths: [path] });
    await expect.element(screen.getByRole('heading', { name: 'Before' })).toBeVisible();
    expect(fakeWatched().has(path)).toBe(true);
    await setFakeFile(path, '# After');
    await expect.element(screen.getByRole('heading', { name: 'After' })).toBeVisible();
});

test('FILE-6.3 a deleted document keeps its content under a banner, and comes back when the file does', async () => {
    const screen = await start({ files: { [path]: '# Kept' }, startupPaths: [path] });
    await expect.element(screen.getByRole('heading', { name: 'Kept' })).toBeVisible();
    await deleteFakeFile(path);
    await expect.element(screen.getByText('This file was deleted or moved.')).toBeVisible();
    await expect.element(screen.getByRole('heading', { name: 'Kept' })).toBeVisible();
    await setFakeFile(path, '# Back');
    await expect.element(screen.getByRole('heading', { name: 'Back' })).toBeVisible();
    await expect.element(screen.getByText('This file was deleted or moved.')).not.toBeInTheDocument();
});

test('FILE-6.3 Close Tab closes a deleted document', async () => {
    const screen = await start({ files: { [path]: '# Gone' }, startupPaths: [path] });
    await expect.element(screen.getByRole('heading', { name: 'Gone' })).toBeVisible();
    await deleteFakeFile(path);
    await screen.getByRole('button', { name: 'Close Tab' }).click();
    await expect.element(screen.getByRole('button', { name: 'Open File…' })).toBeVisible();
    expect(fakeWatched().has(path)).toBe(false);
});

test('VIEW-7.2 says when a file isn’t UTF-8', async () => {
    const screen = await start({ files: { [path]: { text: 'Caf\uFFFD', notUtf8: true } }, startupPaths: [path] });
    await expect.element(screen.getByText("This file isn't UTF-8, so some characters may be wrong.")).toBeVisible();
    await expect.element(screen.getByText('Caf\uFFFD')).toBeVisible();
});

test('VIEW-7.3 an empty file says so', async () => {
    const screen = await start({ files: { [path]: '' }, startupPaths: [path] });
    await expect.element(screen.getByText('This file is empty.')).toBeVisible();
});

test('VIEW-7.4 a file over 1 MB shows as plain text until Render Anyway', async () => {
    const big = `# Big\n\n${'word '.repeat(220_000)}`;
    const screen = await start({ files: { [path]: big }, startupPaths: [path] });
    await expect.element(screen.getByText(/too large to render quickly/)).toBeVisible();
    await expect.element(screen.getByText(/^# Big/)).toBeVisible();
    await screen.getByRole('button', { name: 'Render Anyway' }).click();
    await expect.element(screen.getByRole('heading', { name: 'Big' })).toBeVisible();
});

test('VIEW-7.5 a file that can’t be read says why and offers Retry', async () => {
    installFakeCore({ files: { [path]: '# Readable' }, startupPaths: [path] });
    setFakeUnreadable(path, 'locked');
    const screen = await render(App);
    await expect.element(screen.getByText("This file can't be read: locked")).toBeVisible();
    setFakeUnreadable(path, undefined);
    await screen.getByRole('button', { name: 'Retry' }).click();
    await expect.element(screen.getByRole('heading', { name: 'Readable' })).toBeVisible();
});

test("says so when the core doesn't answer", async () => {
    mockIPC(() => {
        throw new Error('no core');
    });
    const screen = await render(App);
    await expect.element(screen.getByRole('alert')).toMatchTextContent(/^The app's core didn't answer: /);
});
