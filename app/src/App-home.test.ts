import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-svelte';
import App from './App.svelte';
import {
    chooseFakeMenuItem,
    fakeContextMenus,
    fakeOpenFolder,
    fakeRecents,
    fakeRevealed,
    fakeSettings,
    fakeStarted,
    installFakeCore,
    setFakeOffline,
    type FakeCoreOptions,
} from './fake/fake-core.ts';
import type { Session } from './lib/core.ts';

// The app stops listening to the core as it's unmounted, so it goes before the fake core does.
afterEach(() => {
    cleanup();
    clearMocks();
    vi.restoreAllMocks();
});

const repo = 'C:\\repo';
const files = {
    [`${repo}\\README.md`]: '# Readme',
    [`${repo}\\docs\\guide.md`]: '# Guide',
    'C:\\loose.md': '# Loose',
};

const last: Session = {
    folder: repo,
    tabs: [
        { path: `${repo}\\docs\\guide.md`, pinned: true },
        { path: `${repo}\\README.md`, pinned: false },
        { path: 'C:\\loose.md', pinned: false },
    ],
    active: 1,
    expanded: [],
};

async function started(options: FakeCoreOptions = {}) {
    installFakeCore({ files, settings: { reopenSession: false }, ...options });
    const screen = await render(App);
    screen.container.style.height = '600px';
    await expect.poll(fakeStarted).toBe(true);
    return screen;
}

/** The tabs' documents' names, without the folder some show. */
function tabNames(): string[] {
    return [...document.querySelectorAll('[role="tab"] .name')].map((name) => name.textContent);
}

test('HOME-1.1 HOME-1.2 with nothing open, Home shows the open buttons, the hint and the setting', async () => {
    const screen = await started();
    await expect.element(screen.getByRole('heading', { name: 'Arkdo' })).toBeVisible();
    await expect.element(screen.getByRole('button', { name: 'Open File…' })).toBeVisible();
    await expect.element(screen.getByRole('button', { name: 'Open Folder…' })).toBeVisible();
    await expect.element(screen.getByText('Or drop files and folders anywhere in the window.')).toBeVisible();
    await expect.element(screen.getByRole('checkbox', { name: 'Reopen last session at startup' })).not.toBeChecked();
    expect(screen.getByRole('heading', { name: 'Last session' }).query()).toBeNull();
    expect(screen.getByRole('heading', { name: 'Recent folders' }).query()).toBeNull();
});

test('HOME-1.4 the last session shows its folder and tabs, and Reopen brings it back', async () => {
    const screen = await started({ session: last });
    await expect.element(screen.getByText('3 tabs, 1 of them pinned')).toBeVisible();
    await expect.element(screen.getByText('repo', { exact: true })).toBeVisible();
    await screen.getByRole('button', { name: 'Reopen' }).click();
    await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
    expect(tabNames()).toEqual(['guide.md', 'README.md', 'loose.md']);
    expect(fakeOpenFolder()).toBe(repo);
});

test('HOME-1.4 a last session without a folder is Files', async () => {
    const screen = await started({
        session: { folder: null, tabs: [{ path: 'C:\\loose.md', pinned: false }], active: 0, expanded: [] },
    });
    await expect.element(screen.getByText('Files', { exact: true })).toBeVisible();
    await expect.element(screen.getByText('1 tab', { exact: true })).toBeVisible();
});

test('HOME-1.3 recents show their name and folder, open when clicked, and one that’s gone is Not found', async () => {
    const screen = await started({ recentFolders: [repo, 'C:\\gone'], recentFiles: ['C:\\loose.md'] });
    await expect.element(screen.getByRole('heading', { name: 'Recent folders' })).toBeVisible();
    const gone = screen.getByRole('button', { name: /gone/ });
    await expect.element(gone).toBeVisible();
    expect([...(gone.element().querySelectorAll('span') ?? [])].map((span) => span.textContent)).toEqual([
        '',
        'gone',
        'C:\\',
        'Not found',
    ]);
    await expect.element(gone).toHaveAttribute('aria-disabled', 'true');
    // Playwright won't click what's marked disabled unless forced.
    await gone.click({ force: true });
    expect(fakeOpenFolder()).toBeUndefined();
    await screen.getByRole('button', { name: /loose\.md/ }).click();
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
});

test('HOME-1.3 a recent on a share that can’t be reached says so, and is tried when clicked', async () => {
    const share = '\\\\server\\notes';
    const screen = await started({
        files: { ...files, [`${share}\\a.md`]: '# On the share' },
        recentFolders: [share],
        offline: [share],
    });
    const away = screen.getByRole('button', { name: /^notes/ });
    await expect.element(away).toBeVisible();
    expect([...away.element().querySelectorAll('span')].map((span) => span.textContent).at(-1)).toBe(
        "Can't be reached",
    );
    await expect.element(away).not.toHaveAttribute('aria-disabled', 'true');
    await away.click({ button: 'right' });
    await expect.poll(() => fakeContextMenus().at(-1)).toEqual({ kind: 'recent', exists: false });
    await away.click();
    await expect.element(screen.getByText(`Can't be reached right now: ${share}`)).toBeVisible();
    setFakeOffline(share, false);
    await away.click();
    await expect.poll(fakeOpenFolder).toBe(share);
});

test('HOME-1.3 a recent folder opens as the folder', async () => {
    const screen = await started({ recentFolders: [repo] });
    await screen.getByRole('button', { name: /^repo/ }).click();
    await expect.poll(fakeOpenFolder).toBe(repo);
    await expect.element(screen.getByRole('treeitem', { name: 'README.md' })).toBeVisible();
});

test('HOME-1.3 FILE-7.1 a recent’s menu removes it, copies its path, and reveals it while it exists', async () => {
    const screen = await started({ recentFolders: [repo, 'C:\\gone'] });
    const gone = screen.getByRole('button', { name: /gone/ });
    await gone.click({ button: 'right', force: true });
    await expect.poll(() => fakeContextMenus().at(-1)).toEqual({ kind: 'recent', exists: false });
    await screen.getByRole('button', { name: /^repo/ }).click({ button: 'right' });
    await expect.poll(() => fakeContextMenus().at(-1)).toEqual({ kind: 'recent', exists: true });
    await chooseFakeMenuItem('recent-reveal');
    expect(fakeRevealed()).toEqual([repo]);
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await chooseFakeMenuItem('recent-copy-path');
    expect(writeText).toHaveBeenCalledWith(repo);
    await chooseFakeMenuItem('recent-remove');
    await expect.poll(() => fakeRecents().folders).toEqual(['C:\\gone']);
    await expect.element(screen.getByRole('button', { name: /^repo/ })).not.toBeInTheDocument();
});

test('HOME-1.5 the checkbox is the Reopen last session at startup setting', async () => {
    const screen = await started();
    await screen.getByRole('checkbox', { name: 'Reopen last session at startup' }).click();
    await expect.poll(() => fakeSettings().reopenSession).toBe(true);
});

test('HOME-1.6 ↑ and ↓ move through Home’s items and Enter opens one', async () => {
    const screen = await started({ recentFiles: ['C:\\loose.md'] });
    await expect.element(screen.getByRole('button', { name: /loose\.md/ })).toBeVisible();
    // Nothing has focus yet, so the first ↓ goes to the first item.
    await userEvent.keyboard('{ArrowDown}');
    await expect.poll(() => document.activeElement?.textContent).toContain('Open File…');
    await userEvent.keyboard('{ArrowDown}');
    await expect.poll(() => document.activeElement?.textContent).toContain('Open Folder…');
    await userEvent.keyboard('{ArrowDown}');
    await expect.poll(() => document.activeElement?.textContent).toContain('loose.md');
    await userEvent.keyboard('{ArrowUp}{ArrowDown}{Enter}');
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
});

test('HOME-2.1 a document opened from outside the app is a recent file, and one opened from the tree isn’t', async () => {
    const screen = await started({ startupPaths: [repo, 'C:\\loose.md'] });
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
    await screen.getByRole('treeitem', { name: 'README.md' }).click();
    await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
    expect(fakeRecents()).toEqual({ folders: [repo], files: ['C:\\loose.md'] });
});

test('TAB-1.7 HOME-3.2 closing the last tab shows Home, whose last session is what was just open', async () => {
    const screen = await started({ picks: ['C:\\loose.md'] });
    await chooseFakeMenuItem('open-file');
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
    await chooseFakeMenuItem('close-tab');
    await expect.element(screen.getByRole('heading', { name: 'Last session' })).toBeVisible();
    await expect.element(screen.getByText('Files', { exact: true })).toBeVisible();
    await expect.element(screen.getByText('1 tab', { exact: true })).toBeVisible();
    await expect.element(screen.getByRole('button', { name: /loose\.md/ })).toBeVisible();
});
