import { clearMocks } from '@tauri-apps/api/mocks';
import { emit } from '@tauri-apps/api/event';
import { afterEach, expect, test } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import App from './App.svelte';
import {
    chooseFakeMenuItem,
    deleteFakeFolder,
    fakeFolderOpenings,
    fakeFolderQuestions,
    fakeMenuState,
    fakeOpenFolder,
    fakeStarted,
    fakeTitle,
    installFakeCore,
    setFakeFile,
    type FakeCoreOptions,
} from './fake/fake-core.ts';

// The app stops listening to the core as it's unmounted, so it goes before the fake core does.
afterEach(() => {
    cleanup();
    clearMocks();
});

const repo = 'C:\\repo';
const other = 'C:\\other';
const files = {
    [`${repo}\\README.md`]: '# Readme',
    [`${repo}\\docs\\guide.md`]: '# Guide',
    [`${repo}\\docs\\notes.txt`]: 'not a document',
    [`${repo}\\node_modules\\lib\\README.md`]: '# Skipped',
    [`${other}\\index.md`]: '# Other',
    'C:\\loose.md': '# Loose',
};

async function started(options: FakeCoreOptions = {}) {
    installFakeCore({ files, startupPaths: [repo], ...options });
    const screen = await render(App);
    screen.container.style.height = '500px';
    // It listens for drops and menu items before it asks what it started with.
    await expect.poll(fakeStarted).toBe(true);
    return screen;
}

function rows(): string[] {
    return [...document.querySelectorAll('[role="treeitem"]')].map(
        (row) => `${row.textContent.trim()}${row.getAttribute('aria-selected') === 'true' ? ' *' : ''}`,
    );
}

function tabNames(): string[] {
    return [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent.trim());
}

/** Drops paths on the window, as the system does. */
async function drop(paths: string[]): Promise<void> {
    await emit('tauri://drag-drop', { paths, position: { x: 0, y: 0 } });
}

test('FILE-1.3 TREE-1.1 a folder on the command line opens with its name and tree, and the title says it', async () => {
    const screen = await started();
    await expect.element(screen.getByRole('tree', { name: 'repo' })).toBeVisible();
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    expect(document.querySelector('.sidebar .name')?.textContent).toBe('repo');
    await expect.poll(fakeTitle).toBe('repo — Arkdo');
    expect(fakeMenuState().folderOpen).toBe(true);
});

test('TREE-2.1 TREE-2.2 clicking a folder expands it, and clicking a document opens it in a tab', async () => {
    const screen = await started();
    await screen.getByRole('treeitem', { name: 'docs' }).click();
    await expect.poll(rows).toEqual(['docs', 'guide.md', 'README.md']);
    await screen.getByRole('treeitem', { name: 'guide.md' }).click();
    await expect.element(screen.getByRole('heading', { name: 'Guide' })).toBeVisible();
    expect(tabNames()).toEqual(['guide.md']);
    await expect.poll(fakeTitle).toBe('guide.md — repo — Arkdo');
    await screen.getByRole('treeitem', { name: 'docs' }).click();
    await expect.poll(rows).toEqual(['docs', 'README.md']);
});

test('TREE-3.1 TREE-3.2 the active document is highlighted, its folders expanded, and one outside highlights none', async () => {
    const screen = await started({ startupPaths: [repo, `${repo}\\docs\\guide.md`] });
    await expect.poll(rows).toEqual(['docs', 'guide.md *', 'README.md']);
    await drop(['C:\\loose.md']);
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
    expect(rows()).toEqual(['docs', 'guide.md', 'README.md']);
    await expect.poll(fakeTitle).toBe('loose.md — Arkdo');
});

test('TREE-3.1 the active document comes back into view after a tab outside the folder', async () => {
    const screen = await started({ startupPaths: [repo, `${repo}\\docs\\guide.md`, 'C:\\loose.md'] });
    await screen.getByRole('tab', { name: 'guide.md' }).click();
    await expect.poll(rows).toEqual(['docs', 'guide.md *', 'README.md']);
    await screen.getByRole('treeitem', { name: 'docs' }).click();
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    await screen.getByRole('tab', { name: 'loose.md' }).click();
    await screen.getByRole('tab', { name: 'guide.md' }).click();
    await expect.poll(rows).toEqual(['docs', 'guide.md *', 'README.md']);
});

test('TREE-1.7 a folder with no documents says so', async () => {
    const screen = await started({ startupPaths: ['C:\\repo\\docs\\empty'], folders: ['C:\\repo\\docs\\empty'] });
    await expect.element(screen.getByText('No Markdown files in this folder.')).toBeVisible();
});

test('FILE-6.2 a document saved into a subfolder appears in the tree, and goes when its folder does', async () => {
    const screen = await started();
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    await setFakeFile(`${repo}\\new\\deeper\\idea.md`, '# Idea');
    await expect.poll(rows).toEqual(['docs', 'new', 'README.md']);
    await deleteFakeFolder(`${repo}\\new`);
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    expect(screen.container.textContent).not.toContain('idea.md');
});

test('FILE-5.1 FILE-5.2 the walk shows its count with Stop, and once stopped offers Rescan', async () => {
    const screen = await started({ holdScan: true });
    await expect.element(screen.getByText('Scanning… 2 files')).toBeVisible();
    await screen.getByRole('button', { name: 'Stop' }).click();
    await expect.element(screen.getByText('Scan stopped at 2 files. The tree is incomplete.')).toBeVisible();
    expect(rows()).toEqual(['docs', 'README.md']);
    await screen.getByRole('button', { name: 'Rescan' }).click();
    await expect.element(screen.getByText('Scanning… 2 files')).toBeVisible();
});

test('FILE-6.5 a folder that is deleted says so, with Close Folder', async () => {
    const screen = await started({ startupPaths: [repo, 'C:\\loose.md'] });
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    await deleteFakeFolder(repo);
    await expect.element(screen.getByText('This folder no longer exists')).toBeVisible();
    await screen.getByRole('button', { name: 'Close Folder' }).click();
    await expect.poll(() => document.querySelector('.sidebar')).toBeNull();
    expect(tabNames()).toEqual(['loose.md']);
});

test('FILE-3.3 FILE-4.2 replacing the folder asks first, then closes its tabs, pinned ones too, and keeps the rest', async () => {
    const screen = await started({ startupPaths: [repo, `${repo}\\README.md`, 'C:\\loose.md'] });
    await expect.poll(tabNames).toEqual(['README.md', 'loose.md']);
    await screen.getByRole('tab', { name: 'README.md' }).click({ button: 'right' });
    await chooseFakeMenuItem('tab-pin');
    await expect.element(screen.getByRole('tablist', { name: 'Pinned tabs' })).toBeVisible();
    await drop([other]);
    await expect.element(screen.getByRole('tree', { name: 'other' })).toBeVisible();
    expect(fakeFolderQuestions()).toEqual([{ path: other, current: repo }]);
    expect(tabNames()).toEqual(['loose.md']);
    expect(fakeOpenFolder()).toBe(other);
    await expect.poll(fakeTitle).toBe('loose.md — Arkdo');
});

test('FILE-3.3 answering Cancel keeps the folder open', async () => {
    const screen = await started({ confirmFolder: false });
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    await drop([other]);
    await expect.poll(() => fakeFolderQuestions().length).toBe(1);
    expect(screen.container.querySelector('.sidebar .name')?.textContent).toBe('repo');
    expect(fakeOpenFolder()).toBe(repo);
});

test('FILE-4.3 opening the folder already open asks nothing and changes nothing', async () => {
    await started();
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    await drop([`${repo}\\`]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fakeFolderQuestions()).toEqual([]);
    expect(fakeFolderOpenings()).toBe(1);
    expect(document.querySelector('.bar')).toBeNull();
    expect(rows()).toEqual(['docs', 'README.md']);
});

test('FILE-5.3 opening a drive’s root asks first, and Cancel opens nothing', async () => {
    await started({ startupPaths: [], confirmFolder: false, folders: ['C:\\'] });
    await drop(['C:\\']);
    await expect.poll(fakeFolderQuestions).toEqual([{ path: 'C:\\', current: null }]);
    expect(document.querySelector('.sidebar')).toBeNull();
    expect(fakeOpenFolder()).toBeUndefined();
});

test('FILE-3.4 dropping two folders opens neither, and the documents dropped with them still open', async () => {
    const screen = await started({ startupPaths: [] });
    await drop([repo, other, 'C:\\loose.md']);
    await expect.element(screen.getByText('Only one folder can be open at a time.')).toBeVisible();
    await expect.poll(tabNames).toEqual(['loose.md']);
    expect(document.querySelector('.sidebar')).toBeNull();
    expect(fakeOpenFolder()).toBeUndefined();
});

test('FILE-3.2 FILE-2.2 a folder dropped on the window opens, and so does one from Open Folder…', async () => {
    const screen = await started({ startupPaths: [], pickFolder: other });
    await drop([repo]);
    await expect.element(screen.getByRole('tree', { name: 'repo' })).toBeVisible();
    await chooseFakeMenuItem('open-folder');
    await expect.element(screen.getByRole('tree', { name: 'other' })).toBeVisible();
});

test('FILE-2.3 Close Folder closes its tabs, keeps the others, and with none left shows the empty window', async () => {
    const screen = await started({ startupPaths: [repo, `${repo}\\README.md`, 'C:\\loose.md'] });
    await expect.poll(tabNames).toEqual(['README.md', 'loose.md']);
    await chooseFakeMenuItem('close-folder');
    await expect.poll(() => document.querySelector('.sidebar')).toBeNull();
    expect(tabNames()).toEqual(['loose.md']);
    expect(fakeOpenFolder()).toBeUndefined();
    await expect.poll(() => fakeMenuState().folderOpen).toBe(false);
    await chooseFakeMenuItem('close-tab');
    await expect.element(screen.getByRole('button', { name: 'Open File…' })).toBeVisible();
});

test('TAB-1.7 closing the last tab with a folder open shows the folder with no tab', async () => {
    const screen = await started({ startupPaths: [repo, `${repo}\\README.md`] });
    await expect.poll(tabNames).toEqual(['README.md']);
    await chooseFakeMenuItem('close-tab');
    await expect.poll(tabNames).toEqual([]);
    await expect.element(screen.getByRole('tree', { name: 'repo' })).toBeVisible();
    await expect.poll(fakeTitle).toBe('repo — Arkdo');
});
