import { clearMocks } from '@tauri-apps/api/mocks';
import { emit } from '@tauri-apps/api/event';
import { afterEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-svelte';
import App from './App.svelte';
import { isMac } from './lib/shortcuts.ts';
import {
    chooseFakeMenuItem,
    deleteFakeFile,
    deleteFakeFolder,
    fakeClosedFolders,
    fakeContextMenus,
    fakeFolderOpenings,
    fakeFolderQuestions,
    fakeMenuState,
    fakeOpenFolder,
    fakeRevealed,
    fakeSettings,
    fakeStarted,
    fakeTitle,
    installFakeCore,
    setFakeDelay,
    setFakeFile,
    setFakeFilesUnreported,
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
    [`${repo}\\.claude\\skills\\SKILL.md`]: '# Skipped',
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

/** The tabs' documents' names, without the folder some show. */
function tabNames(): string[] {
    return [...document.querySelectorAll('[role="tab"] .name')].map((name) => name.textContent);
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
    await screen.getByRole('tab', { name: /^loose\.md/ }).click();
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

test('FILE-6.2 changes the watcher missed are found by walking the folder again', async () => {
    await started();
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    const openings = fakeFolderOpenings();
    await setFakeFilesUnreported({ [`${repo}\\checked-out.md`]: '# Checked out' });
    await expect.poll(rows).toEqual(['docs', 'checked-out.md', 'README.md']);
    expect(fakeFolderOpenings()).toBe(openings + 1);
});

test('FILE-5.2 FILE-6.2 changes missed during a walk that’s then stopped don’t start it again', async () => {
    const screen = await started({ holdScan: true });
    await expect.element(screen.getByText('Scanning… 2 files')).toBeVisible();
    const openings = fakeFolderOpenings();
    await setFakeFilesUnreported({ [`${repo}\\checked-out.md`]: '# Checked out' });
    await screen.getByRole('button', { name: 'Stop' }).click();
    await expect.element(screen.getByText(/Scan stopped at/)).toBeVisible();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(fakeFolderOpenings()).toBe(openings);
    expect(rows()).toEqual(['docs', 'README.md']);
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

test('FILE-3.3 FILE-4.2 a dropped folder asks before replacing the open one, then closes its tabs, pinned ones too, and keeps the rest', async () => {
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

test('FILE-3.3 answering Cancel to a drop keeps the folder open', async () => {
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

test('FILE-3.2 FILE-2.2 FILE-3.3 a folder dropped on the window opens, and one from Open Folder… replaces it without asking', async () => {
    // Every question is answered Cancel, so one asked would keep the first folder open.
    const screen = await started({ startupPaths: [], pickFolder: other, confirmFolder: false });
    await drop([repo]);
    await expect.element(screen.getByRole('tree', { name: 'repo' })).toBeVisible();
    await chooseFakeMenuItem('open-folder');
    await expect.element(screen.getByRole('tree', { name: 'other' })).toBeVisible();
    expect(fakeFolderQuestions()).toEqual([]);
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

test('FILE-2.2 a folder that can’t be read isn’t opened, says why, and the core closes the folder it replaced', async () => {
    const locked = 'C:\\locked';
    const screen = await started({
        startupPaths: [repo, `${repo}\\README.md`],
        unreadableFolders: [locked],
        pickFolder: locked,
    });
    await expect.element(screen.getByRole('tree', { name: 'repo' })).toBeVisible();
    await chooseFakeMenuItem('open-folder');
    await expect.element(screen.getByText(/The folder couldn't be read: Access is denied\./)).toBeVisible();
    expect(document.querySelector('.sidebar')).toBeNull();
    expect(tabNames()).toEqual([]);
    expect(fakeOpenFolder()).toBeUndefined();
    expect(fakeClosedFolders()).toHaveLength(1);
});

test('FILE-2.2 FILE-4.1 a folder that turns out unreadable after a newer one opened leaves the newer one open', async () => {
    const locked = 'C:\\locked';
    const screen = await started({ startupPaths: [], unreadableFolders: [locked], pickFolder: locked });
    // The core's answers arrive late, so the unreadable folder's failure comes after the next folder has opened.
    setFakeDelay('open_folder', 300);
    await chooseFakeMenuItem('open-folder');
    // The unreadable folder shows while the core's answer is on its way, and then the next folder is dropped.
    await expect.element(screen.getByRole('tree', { name: 'locked' })).toBeVisible();
    await drop([repo]);
    await expect.element(screen.getByRole('tree', { name: 'repo' })).toBeVisible();
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(fakeOpenFolder()).toBe(repo);
    expect(fakeClosedFolders()).toEqual([]);
    expect(screen.getByRole('tree', { name: 'repo' }).query()).not.toBeNull();
});

test('FILE-2.3 FILE-5.2 Close Folder and Stop carry the opening’s number, so the core never applies them to a newer one', async () => {
    const screen = await started({ holdScan: true });
    await expect.element(screen.getByRole('button', { name: 'Stop' })).toBeVisible();
    await screen.getByRole('button', { name: 'Stop' }).click();
    await expect.element(screen.getByRole('button', { name: 'Rescan' })).toBeVisible();
    await chooseFakeMenuItem('close-folder');
    await expect.poll(() => fakeClosedFolders().length).toBe(1);
});

test('TAB-1.7 closing the last tab with a folder open shows the folder with no tab', async () => {
    const screen = await started({ startupPaths: [repo, `${repo}\\README.md`] });
    await expect.poll(tabNames).toEqual(['README.md']);
    await chooseFakeMenuItem('close-tab');
    await expect.poll(tabNames).toEqual([]);
    await expect.element(screen.getByRole('tree', { name: 'repo' })).toBeVisible();
    await expect.poll(fakeTitle).toBe('repo — Arkdo');
});

/** Right-clicks a tab. */
function tabMenu(name: string): void {
    const tab = [...document.querySelectorAll('[role="tab"]')].find(
        (element) => element.querySelector('.name')?.textContent === name,
    );
    tab?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
}

/** The focused row's name. */
function focused(): string | undefined {
    return document.activeElement?.closest('[role="treeitem"]')?.textContent.trim();
}

test('TREE-2.4 the tree is one stop for Tab, and its keys move, expand, collapse, open and jump', async () => {
    const screen = await started();
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    const tabStops = [...document.querySelectorAll('[role="treeitem"]')].map((row) => row.getAttribute('tabindex'));
    expect(tabStops).toEqual(['0', '-1']);
    document.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus();
    expect(focused()).toBe('docs');
    await userEvent.keyboard('{ArrowRight}');
    await expect.poll(rows).toEqual(['docs', 'guide.md', 'README.md']);
    await userEvent.keyboard('{ArrowRight}');
    await expect.poll(focused).toBe('guide.md');
    await userEvent.keyboard('{Enter}');
    await expect.element(screen.getByRole('heading', { name: 'Guide' })).toBeVisible();
    document.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus();
    expect(focused()).toBe('guide.md');
    await userEvent.keyboard('{ArrowLeft}');
    await expect.poll(focused).toBe('docs');
    await userEvent.keyboard('{ArrowLeft}');
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    await userEvent.keyboard('r');
    await expect.poll(focused).toBe('README.md');
    await userEvent.keyboard('{Home}');
    await expect.poll(focused).toBe('docs');
    await userEvent.keyboard('{End}');
    await expect.poll(focused).toBe('README.md');
    await userEvent.keyboard('{ArrowUp}');
    await expect.poll(focused).toBe('docs');
});

test('TREE-2.3 the header’s one button collapses all while a folder is open, else expands all, as the View menu does', async () => {
    const screen = await started();
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    await screen.getByRole('button', { name: 'Expand All' }).click();
    await expect.poll(rows).toEqual(['docs', 'guide.md', 'README.md']);
    await screen.getByRole('button', { name: 'Collapse All' }).click();
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    await screen.getByRole('treeitem', { name: 'docs' }).click();
    await expect.poll(rows).toEqual(['docs', 'guide.md', 'README.md']);
    await expect.element(screen.getByRole('button', { name: 'Collapse All' })).toBeInTheDocument();
    await chooseFakeMenuItem('collapse-all');
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    await expect.element(screen.getByRole('button', { name: 'Expand All' })).toBeInTheDocument();
    await chooseFakeMenuItem('expand-all');
    await expect.poll(rows).toEqual(['docs', 'guide.md', 'README.md']);
});

test('TREE-2.5 a row’s menu opens, reveals and copies its path, relative in forward slashes', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const screen = await started();
    await chooseFakeMenuItem('expand-all');
    await screen.getByRole('treeitem', { name: 'docs' }).click({ button: 'right' });
    await expect.poll(() => fakeContextMenus().at(-1)).toEqual({ kind: 'treeRow', document: false });
    await chooseFakeMenuItem('tree-copy-relative-path');
    expect(writeText).toHaveBeenLastCalledWith('docs');
    await screen.getByRole('treeitem', { name: 'guide.md' }).click({ button: 'right' });
    await expect.poll(() => fakeContextMenus().at(-1)).toEqual({ kind: 'treeRow', document: true });
    await chooseFakeMenuItem('tree-copy-relative-path');
    expect(writeText).toHaveBeenLastCalledWith('docs/guide.md');
    await chooseFakeMenuItem('tree-copy-path');
    expect(writeText).toHaveBeenLastCalledWith(`${repo}\\docs\\guide.md`);
    await chooseFakeMenuItem('tree-reveal');
    expect(fakeRevealed()).toEqual([`${repo}\\docs\\guide.md`]);
    await chooseFakeMenuItem('tree-open');
    await expect.element(screen.getByRole('heading', { name: 'Guide' })).toBeVisible();
});

test('TAB-3.1 APP-2.3 Copy Relative Path is offered for a document in the folder, and only there', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const screen = await started({ startupPaths: [repo, `${repo}\\docs\\guide.md`, 'C:\\loose.md'] });
    tabMenu('guide.md');
    expect(fakeContextMenus().at(-1)).toMatchObject({ kind: 'tab', relative: true });
    await chooseFakeMenuItem('tab-copy-relative-path');
    expect(writeText).toHaveBeenLastCalledWith('docs/guide.md');
    await screen.getByRole('tab', { name: 'guide.md' }).click();
    await expect.poll(() => document.querySelector('.status-bar .path')?.textContent).toContain('guide.md');
    document.querySelector('.status-bar .path')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    expect(fakeContextMenus().at(-1)).toEqual({ kind: 'path', relative: true });
    await chooseFakeMenuItem('copy-relative-path');
    expect(writeText).toHaveBeenLastCalledWith('docs/guide.md');
    tabMenu('loose.md');
    expect(fakeContextMenus().at(-1)).toMatchObject({ kind: 'tab', relative: false });
});

test('TREE-2.7 the header’s ⋯ menu rescans the folder and reveals it', async () => {
    const screen = await started();
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    await screen.getByRole('button', { name: 'More' }).click();
    await expect.poll(() => fakeContextMenus().at(-1)).toMatchObject({ kind: 'folderMenu' });
    await chooseFakeMenuItem('rescan');
    await expect.poll(fakeFolderOpenings).toBe(2);
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    await chooseFakeMenuItem('folder-reveal');
    expect(fakeRevealed()).toEqual([repo]);
});

test('TREE-2.6 the sidebar hides and shows with Show Sidebar and Ctrl+B, and both are remembered', async () => {
    await started();
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    await chooseFakeMenuItem('show-sidebar');
    await expect.poll(() => document.querySelector('.sidebar')).toBeNull();
    expect(fakeSettings().sidebar).toBe(false);
    await chooseFakeMenuItem('show-sidebar');
    await expect.poll(() => document.querySelector('.sidebar')).not.toBeNull();
    const press = new KeyboardEvent('keydown', {
        key: 'b',
        bubbles: true,
        cancelable: true,
        ctrlKey: !isMac(),
        metaKey: isMac(),
    });
    document.body.dispatchEvent(press);
    await expect.poll(() => document.querySelector('.sidebar')).toBeNull();
    expect(fakeSettings().sidebar).toBe(false);
});

test('TREE-2.6 a hidden sidebar stays hidden at the next start, at its remembered width', async () => {
    await started({ settings: { sidebar: false, sidebarWidth: 320 } });
    await expect.poll(fakeTitle).toBe('repo — Arkdo');
    expect(document.querySelector('.sidebar')).toBeNull();
    await chooseFakeMenuItem('show-sidebar');
    await expect.poll(() => document.querySelector<HTMLElement>('.sidebar')?.style.width).toBe('320px');
});

test('TREE-2.6 the sidebar’s edge resizes it, within its limits, and the width is remembered', async () => {
    const screen = await started({ settings: { sidebarWidth: 590 } });
    // Room for the sidebar at its widest.
    screen.container.style.width = '1000px';
    const edge = document.querySelector<HTMLElement>('[role="separator"]');
    edge?.focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect.poll(() => fakeSettings().sidebarWidth).toBe(600);
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard('{ArrowLeft}');
    await expect.poll(() => fakeSettings().sidebarWidth).toBe(590);
    expect(document.querySelector<HTMLElement>('.sidebar')?.style.width).toBe('590px');
    const { left, top } = edge!.getBoundingClientRect();
    edge?.dispatchEvent(
        new PointerEvent('pointerdown', { button: 0, clientX: left, clientY: top + 50, pointerId: 1, bubbles: true }),
    );
    edge?.dispatchEvent(
        new PointerEvent('pointermove', { clientX: left - 1000, clientY: top + 50, pointerId: 1, bubbles: true }),
    );
    await expect.poll(() => document.querySelector<HTMLElement>('.sidebar')?.style.width).toBe('160px');
    edge?.dispatchEvent(
        new PointerEvent('pointerup', { clientX: left - 1000, clientY: top + 50, pointerId: 1, bubbles: true }),
    );
    await expect.poll(() => fakeSettings().sidebarWidth).toBe(160);
});

test('FILE-3.5 while something is dragged over the window, an overlay says what dropping it will do', async () => {
    const screen = await started();
    await emit('tauri://drag-enter', { paths: [other], position: { x: 0, y: 0 } });
    await expect.element(screen.getByText('Open folder')).toBeVisible();
    await emit('tauri://drag-leave', null);
    await expect.element(screen.getByText('Open folder')).not.toBeInTheDocument();
    await emit('tauri://drag-enter', { paths: ['C:\\loose.md', `${repo}\\README.md`], position: { x: 0, y: 0 } });
    await expect.element(screen.getByText('Open 2 files')).toBeVisible();
    await drop(['C:\\loose.md', `${repo}\\README.md`]);
    await expect.element(screen.getByText('Open 2 files')).not.toBeInTheDocument();
    await expect.poll(tabNames).toEqual(['loose.md', 'README.md']);
    await emit('tauri://drag-enter', { paths: ['C:\\picture.png'], position: { x: 0, y: 0 } });
    await expect.element(screen.getByText('Arkdo opens Markdown files')).toBeVisible();
});

test('FILE-3.5 the overlay shows over the empty window too', async () => {
    const screen = await started({ startupPaths: [] });
    await emit('tauri://drag-enter', { paths: [repo], position: { x: 0, y: 0 } });
    await expect.element(screen.getByText('Open folder')).toBeVisible();
});

test('TREE-2.5 a row’s menu still acts after the tree changes while it’s open', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const screen = await started();
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    await screen.getByRole('treeitem', { name: 'README.md' }).click({ button: 'right' });
    await expect.poll(() => fakeContextMenus().at(-1)).toEqual({ kind: 'treeRow', document: true });
    await setFakeFile(`${repo}\\added.md`, '# Added');
    await expect.poll(rows).toEqual(['docs', 'added.md', 'README.md']);
    await chooseFakeMenuItem('tree-copy-relative-path');
    expect(writeText).toHaveBeenLastCalledWith('README.md');
});

test('TREE-2.7 FILE-6.5 Rescan does nothing while the folder is gone', async () => {
    const screen = await started({ startupPaths: [repo, 'C:\\loose.md'] });
    await expect.poll(rows).toEqual(['docs', 'README.md']);
    await deleteFakeFolder(repo);
    await expect.element(screen.getByText('This folder no longer exists')).toBeVisible();
    await chooseFakeMenuItem('rescan');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fakeFolderOpenings()).toBe(1);
    await expect.element(screen.getByText('This folder no longer exists')).toBeVisible();
});

test('TREE-2.6 Alt+← on the sidebar’s edge goes Back, and leaves the width alone', async () => {
    await started();
    document.querySelector<HTMLElement>('[role="separator"]')?.focus();
    await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fakeSettings().sidebarWidth).toBe(260);
});

test('TAB-1.10 a tab outside the open folder has an arrow and its parent folder, pinned or not, until the folder closes', async () => {
    const todo = 'C:\\notes\\todo.md';
    const screen = await started({
        files: { ...files, [todo]: '# Todo' },
        startupPaths: [repo, `${repo}\\docs\\guide.md`, todo, 'C:\\loose.md'],
    });
    const tab = (name: string) => screen.getByRole('tab', { name: new RegExp(`^${name}`) });
    const arrow = (name: string) => tab(name).element().querySelector('.outside svg');
    await expect.element(tab('loose.md')).toHaveAccessibleName('loose.md, C:\\, outside the open folder');
    await expect.element(tab('todo.md')).toHaveAccessibleName('todo.md, notes, outside the open folder');
    expect(arrow('todo.md')).not.toBeNull();
    expect(tab('todo.md').element().getAttribute('title')).toBe(`${todo} (outside the open folder)`);
    await expect.element(tab('guide.md')).toHaveTextContent('guide.md');
    expect(arrow('guide.md')).toBeNull();

    await screen.getByRole('button', { name: 'All tabs' }).click();
    await expect
        .poll(() => fakeContextMenus().at(-1))
        .toMatchObject({
            kind: 'tabList',
            names: ['guide.md', 'todo.md ↗ notes', 'loose.md ↗ C:\\'],
        });

    tabMenu('todo.md');
    await chooseFakeMenuItem('tab-pin');
    await expect.element(screen.getByRole('tablist', { name: 'Pinned tabs' })).toMatchTextContent('todo.md notes');
    expect(arrow('todo.md')).not.toBeNull();

    await chooseFakeMenuItem('close-folder');
    await expect.poll(tabNames).toEqual(['todo.md', 'loose.md']);
    expect(document.querySelector('[role="tab"] .outside')).toBeNull();
    expect(tab('todo.md').element().getAttribute('title')).toBe(todo);
});

test('TAB-1.10 TAB-1.9 a tab outside the open folder whose document is deleted says both', async () => {
    const screen = await started({ startupPaths: [repo, 'C:\\loose.md'] });
    await expect.element(screen.getByRole('tab', { name: /^loose\.md/ })).toBeVisible();
    await deleteFakeFile('C:\\loose.md');
    await expect
        .poll(() => document.querySelector('[role="tab"]')?.getAttribute('title'))
        .toBe('C:\\loose.md (deleted or moved, outside the open folder)');
    expect(document.querySelector('[role="tab"] .outside')).not.toBeNull();
});

test('TAB-1.10 in a tab too narrow for its name, the arrow stays whole and in view', async () => {
    const path = `C:\\a-folder-with-a-long-name\\${'a-long-name-'.repeat(6)}.md`;
    await started({ files: { ...files, [path]: '# Long' }, startupPaths: [repo, path] });
    await expect.poll(() => document.querySelector('[role="tab"] .outside')).not.toBeNull();
    const tab = document.querySelector('[role="tab"]')?.getBoundingClientRect();
    const arrow = document.querySelector('[role="tab"] .outside')?.getBoundingClientRect();
    expect(arrow?.width).toBe(16);
    expect(arrow?.right).toBeLessThan(tab?.right ?? 0);
});
