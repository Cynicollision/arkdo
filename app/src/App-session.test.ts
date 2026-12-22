import { emit } from '@tauri-apps/api/event';
import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import App from './App.svelte';
import {
    chooseFakeMenuItem,
    closeFakeWindow,
    fakeClosed,
    fakeFolderQuestions,
    fakeFolderSession,
    fakeOpenFolder,
    fakeSession,
    hideFakeWindow,
    fakeStarted,
    fakeWatched,
    installFakeCore,
    openFakePaths,
    setFakeDelay,
    setFakeOffline,
    showFakeWindow,
    silenceFake,
    type FakeCoreOptions,
} from './fake/fake-core.ts';
import type { Session } from './lib/core.ts';

// The app stops listening to the core as it's unmounted, so it goes before the fake core does.
afterEach(() => {
    cleanup();
    clearMocks();
    sessionStorage.clear();
});

const repo = 'C:\\repo';
const other = 'C:\\other';
const files = {
    [`${repo}\\README.md`]: '# Readme',
    [`${repo}\\docs\\guide.md`]: '# Guide',
    [`${other}\\index.md`]: '# Other',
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
    expanded: ['docs'],
};

async function started(options: FakeCoreOptions = {}) {
    installFakeCore({ files, ...options });
    const screen = await render(App);
    screen.container.style.height = '500px';
    await expect.poll(fakeStarted).toBe(true);
    return screen;
}

/** The tabs' documents' names, without the folder some show. */
function tabNames(): string[] {
    return [...document.querySelectorAll('[role="tab"] .name')].map((name) => name.textContent);
}

function rows(): string[] {
    return [...document.querySelectorAll('[role="treeitem"]')].map((row) => row.textContent.trim());
}

test('HOME-3.2 TAB-2.6 TREE-1.6 starting with nothing to open brings back the last session', async () => {
    const screen = await started({ session: last });
    await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
    expect(tabNames()).toEqual(['guide.md', 'README.md', 'loose.md']);
    expect(document.querySelector('[role="tab"][aria-selected="true"]')?.textContent.trim()).toBe('README.md');
    expect(fakeOpenFolder()).toBe(repo);
    await expect.poll(rows).toEqual(['docs', 'guide.md', 'README.md']);
    expect(fakeFolderQuestions()).toEqual([]);
});

test('HOME-3.2 HOME-3.4 tabs whose files are gone are left out without a word, and forgotten', async () => {
    const session = { ...last, tabs: [...last.tabs, { path: `${repo}\\gone.md`, pinned: false }] };
    const screen = await started({ session, folderSessions: { [repo]: session } });
    await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
    expect(tabNames()).toEqual(['guide.md', 'README.md', 'loose.md']);
    expect(document.body.textContent).not.toContain('no longer exist');
    // With nothing else changed in the window.
    await expect.poll(() => fakeSession().session?.tabs.length, { timeout: 3000 }).toBe(3);
    expect(fakeFolderSession(repo)?.tabs.map(({ path }) => path)).toEqual([
        `${repo}\\docs\\guide.md`,
        `${repo}\\README.md`,
    ]);
});

test('HOME-3.2 a session with nothing left, reopened from Home, is noted as emptied', async () => {
    const session = { folder: null, tabs: [{ path: 'C:\\gone.md', pinned: false }], active: 0, expanded: [] };
    const screen = await started({ session, settings: { reopenSession: false } });
    await screen.getByRole('button', { name: 'Reopen', exact: true }).click();
    await expect.element(screen.getByText("The last session's files no longer exist.")).toBeVisible();
    await expect.poll(() => fakeSession().endedEmpty, { timeout: 3000 }).toBe(true);
});

test('HOME-3.2 a session with nothing left to bring back says so', async () => {
    const session = { folder: null, tabs: [{ path: 'C:\\gone.md', pinned: false }], active: 0, expanded: [] };
    const screen = await started({ session });
    await expect.element(screen.getByText("The last session's files no longer exist.")).toBeVisible();
    await expect.element(screen.getByRole('button', { name: 'Open File…' })).toBeVisible();
    // It ended empty, so the next start doesn't try it again.
    await expect.poll(() => fakeSession().endedEmpty, { timeout: 3000 }).toBe(true);
});

test('HOME-3.2 PREF-2.1 with Reopen last session at startup off, the last session stays put', async () => {
    const screen = await started({ session: last, settings: { reopenSession: false } });
    await expect.element(screen.getByRole('button', { name: 'Open File…' })).toBeVisible();
    expect(tabNames()).toEqual([]);
    // A window left as it started saves nothing, so it doesn't count as emptied.
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(fakeSession()).toEqual({ session: last, endedEmpty: false, saves: 0 });
});

test('HOME-3.2 a window emptied before Arkdo quit starts with nothing open, keeping the last session', async () => {
    const screen = await started({ session: last, endedEmpty: true });
    await expect.element(screen.getByRole('button', { name: 'Open File…' })).toBeVisible();
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(fakeSession()).toMatchObject({ session: last, endedEmpty: true });
});

test('HOME-3.3 starting to open a folder brings back the session first, then replaces its folder without asking', async () => {
    const screen = await started({ session: last, startupPaths: [other, 'C:\\loose.md'] });
    await expect.poll(fakeOpenFolder).toBe(other);
    expect(fakeFolderQuestions()).toEqual([]);
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
    // The session's folder closed with its tabs, and the document outside it stayed.
    expect(tabNames()).toEqual(['loose.md']);
});

test('HOME-3.1 APP-4.5 the session is saved as it changes', async () => {
    const screen = await started({ startupPaths: [repo, 'C:\\loose.md'] });
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
    await expect
        .poll(() => fakeSession().session, { timeout: 3000 })
        .toMatchObject({
            folder: repo,
            tabs: [{ path: 'C:\\loose.md', pinned: false }],
            active: 0,
        });
    await screen.getByRole('treeitem', { name: 'README.md' }).click();
    await expect.poll(() => fakeSession().session?.tabs.length, { timeout: 3000 }).toBe(2);
});

test('HOME-3.4 FILE-2.3 a folder closed keeps its session, which comes back when it opens again', async () => {
    const screen = await started({ startupPaths: [repo], pickFolder: repo });
    await screen.getByRole('treeitem', { name: 'docs' }).click();
    await screen.getByRole('treeitem', { name: 'guide.md' }).click();
    await expect.element(screen.getByRole('heading', { name: 'Guide' })).toBeVisible();
    await chooseFakeMenuItem('close-folder');
    await expect.element(screen.getByRole('button', { name: 'Open File…' })).toBeVisible();
    expect(fakeFolderSession(repo)).toMatchObject({
        tabs: [{ path: `${repo}\\docs\\guide.md` }],
        active: 0,
        expanded: ['docs'],
    });
    await chooseFakeMenuItem('open-folder');
    await expect.element(screen.getByRole('heading', { name: 'Guide' })).toBeVisible();
    await expect.poll(rows).toEqual(['docs', 'guide.md', 'README.md']);
});

test('APP-4.4 a reloaded window brings back the session as it was, whatever the setting', async () => {
    const first = await started({ picks: ['C:\\loose.md'], settings: { reopenSession: false } });
    await chooseFakeMenuItem('open-file');
    await expect.element(first.getByRole('heading', { name: 'Loose' })).toBeVisible();
    await expect.poll(() => fakeSession().session?.tabs.length, { timeout: 3000 }).toBe(1);
    cleanup();
    // The fake core keeps going, as the real one does while its window reloads.
    const again = await render(App);
    await expect.element(again.getByRole('heading', { name: 'Loose' })).toBeVisible();
    expect(tabNames()).toEqual(['loose.md']);
});

test('FILE-1.2 FILE-3.3 HOME-2.3 a second Arkdo’s paths and Open Recent’s items open in this window, replacing the folder without asking', async () => {
    // Every question is answered Cancel, so one asked would keep the first folder open.
    const screen = await started({ startupPaths: [repo], confirmFolder: false });
    await expect.poll(fakeOpenFolder).toBe(repo);
    await openFakePaths(['C:\\loose.md', other]);
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
    await expect.poll(fakeOpenFolder).toBe(other);
    expect(fakeFolderQuestions()).toEqual([]);
});

test('HOME-3.6 a session file that couldn’t be read says so, and nothing is brought back', async () => {
    const screen = await started({ sessionNote: 'Your last session couldn’t be read, so it was set aside.' });
    await expect.element(screen.getByText('Your last session couldn’t be read, so it was set aside.')).toBeVisible();
    expect(tabNames()).toEqual([]);
});

test('HOME-3.2 a session whose folder is gone brings back its other tabs, and says so', async () => {
    const screen = await started({ session: { ...last, folder: 'C:\\gone' } });
    await expect.element(screen.getByText('The folder C:\\gone no longer exists.')).toBeVisible();
    expect(fakeOpenFolder()).toBeUndefined();
    expect(tabNames()).toEqual(['guide.md', 'README.md', 'loose.md']);
});

test('APP-4.5 closing the window saves what changed just before', async () => {
    const screen = await started({ picks: ['C:\\loose.md'] });
    await chooseFakeMenuItem('open-file');
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
    await expect.poll(() => fakeSession().session?.tabs.length, { timeout: 3000 }).toBe(1);
    await chooseFakeMenuItem('close-tab');
    await closeFakeWindow();
    await expect.poll(fakeClosed).toBe(true);
    expect(fakeSession()).toMatchObject({ endedEmpty: true });
});

test('APP-8.4 closing the window on the Mac saves the session each time, and the window goes on', async () => {
    // Without the save that comes every second, only the closing saves.
    const ticking = vi.spyOn(window, 'setInterval').mockReturnValue(0 as unknown as ReturnType<typeof setInterval>);
    try {
        const screen = await started({ picks: ['C:\\loose.md', `${repo}\\README.md`] });
        await chooseFakeMenuItem('open-file');
        await expect.poll(tabNames).toEqual(['loose.md', 'README.md']);
        await expect.element(screen.getByRole('heading').first()).toBeVisible();
        expect(fakeSession().session).toBeNull();
        await hideFakeWindow();
        await expect.poll(() => fakeSession().session?.tabs.length).toBe(2);
        await chooseFakeMenuItem('close-tab');
        await hideFakeWindow();
        await expect.poll(() => fakeSession().session?.tabs.length).toBe(1);
        expect(fakeClosed()).toBe(false);
    } finally {
        ticking.mockRestore();
    }
});

test('HOME-3.4 a document opened with a folder stays in front of the folder’s own tabs', async () => {
    const screen = await started({
        folderSessions: {
            [other]: { folder: other, tabs: [{ path: `${other}\\index.md`, pinned: false }], active: 0, expanded: [] },
        },
    });
    await openFakePaths([other, 'C:\\loose.md']);
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
    expect(tabNames()).toEqual(['index.md', 'loose.md']);
    // The walk is done before the fake core goes.
    await expect.poll(rows).toEqual(['index.md']);
});

test('HOME-3.2 a session on a share that can’t be reached comes back, and is read once the share is back', async () => {
    const share = '\\\\nas\\notes';
    const [readme, guide] = [`${share}\\README.md`, `${share}\\guide.md`];
    const session: Session = {
        folder: share,
        tabs: [
            { path: readme, pinned: false },
            { path: guide, pinned: false },
            { path: 'C:\\loose.md', pinned: false },
        ],
        active: 0,
        expanded: [],
    };
    const screen = await started({
        files: { ...files, [readme]: '# Shared readme', [guide]: '# Shared guide' },
        session,
        offline: [share],
    });
    await expect
        .element(screen.getByText("This file can't be read: The drive or share it's on can't be reached."))
        .toBeVisible();
    expect(tabNames()).toEqual(['README.md', 'guide.md', 'loose.md']);
    await expect.element(screen.getByRole('tree', { name: 'notes' })).toBeInTheDocument();
    await expect
        .element(screen.getByText("The folder couldn't be read: The network path was not found."))
        .toBeVisible();
    expect(fakeWatched().has(readme)).toBe(false);

    setFakeOffline(share, false);
    await screen.getByRole('button', { name: 'Retry' }).click();
    await expect.element(screen.getByRole('heading', { name: 'Shared readme' })).toBeVisible();
    await expect.poll(() => fakeWatched().has(readme)).toBe(true);
    await screen.getByRole('tab', { name: 'guide.md' }).click();
    await expect.element(screen.getByRole('heading', { name: 'Shared guide' })).toBeVisible();
    await expect.poll(() => fakeWatched().has(guide)).toBe(true);
    await chooseFakeMenuItem('rescan');
    await expect.poll(rows).toEqual(['guide.md', 'README.md']);

    await closeFakeWindow();
    expect(fakeSession().session?.folder).toBe(share);
    expect(fakeSession().session?.tabs.map(({ path }) => path)).toEqual([readme, guide, 'C:\\loose.md']);
});

test('HOME-3.2 a tab on a share still offline is read again each time it’s shown', async () => {
    const share = '\\\\nas\\notes';
    const readme = `${share}\\README.md`;
    const screen = await started({
        files: { ...files, [readme]: '# Shared readme' },
        session: {
            folder: null,
            tabs: [
                { path: readme, pinned: false },
                { path: 'C:\\loose.md', pinned: false },
            ],
            active: 0,
            expanded: [],
        },
        offline: [share],
    });
    await expect.element(screen.getByText(/This file can't be read/)).toBeVisible();
    await screen.getByRole('tab', { name: /^loose\.md/ }).click();
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
    setFakeOffline(share, false);
    await screen.getByRole('tab', { name: 'README.md' }).click();
    await expect.element(screen.getByRole('heading', { name: 'Shared readme' })).toBeVisible();
    await expect.poll(() => fakeWatched().has(readme)).toBe(true);
});

test('FILE-1.2 HOME-3.3 what a second Arkdo sends while the last session comes back opens after it', async () => {
    installFakeCore({ files, session: last });
    // The session's files are looked at slowly, so what's sent arrives while they are.
    setFakeDelay('inspect_paths', 150);
    const screen = await render(App);
    await expect.poll(fakeStarted).toBe(true);
    await openFakePaths([other]);
    await openFakePaths([`${other}\\index.md`]);
    await expect.element(screen.getByRole('heading', { name: 'Other' })).toBeVisible();
    await expect.poll(fakeOpenFolder).toBe(other);
    expect(tabNames()).toEqual(['loose.md', 'index.md']);
    expect(document.querySelector('[role="tab"][aria-selected="true"]')?.textContent.trim()).toBe('index.md');
    expect(fakeFolderQuestions()).toEqual([]);
});

test('HOME-3.3 starting to open a document opens it alone, and the last session stays saved', async () => {
    const screen = await started({ session: last, startupPaths: ['C:\\loose.md'] });
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
    expect(tabNames()).toEqual(['loose.md']);
    expect(fakeOpenFolder()).toBeUndefined();
    // What's read in it changes, and is closed, and still nothing is saved over the last session.
    await openFakePaths([`${other}\\index.md`]);
    await expect.poll(tabNames).toEqual(['loose.md', 'index.md']);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await chooseFakeMenuItem('close-tab');
    await chooseFakeMenuItem('close-tab');
    // Home offers the last session.
    await expect.element(screen.getByRole('button', { name: 'Reopen' })).toBeVisible();
    await closeFakeWindow();
    await expect.poll(fakeClosed).toBe(true);
    expect(fakeSession()).toEqual({ session: last, endedEmpty: false, saves: 0 });
});

test('HOME-3.3 a folder opened in a window opened for a document makes it the session', async () => {
    const screen = await started({ session: last, startupPaths: ['C:\\loose.md'], pickFolder: other });
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
    await chooseFakeMenuItem('open-folder');
    await expect
        .poll(() => fakeSession().session, { timeout: 3000 })
        .toMatchObject({ folder: other, tabs: [{ path: 'C:\\loose.md' }] });
});

test('HOME-3.3 starting with something that can’t open alone brings back the last session', async () => {
    const screen = await started({ session: last, startupPaths: ['C:\\gone.md'] });
    await expect.element(screen.getByText('File not found: C:\\gone.md')).toBeVisible();
    expect(tabNames()).toEqual(['guide.md', 'README.md', 'loose.md']);
});

test('HOME-3.3 APP-8.4 a document opened with the window closed opens alone, and the Dock brings the session back', async () => {
    const screen = await started({ session: last });
    await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
    await screen.getByRole('tab', { name: /^loose\.md/ }).click();
    await hideFakeWindow();
    await showFakeWindow([`${other}\\index.md`]);
    // Sent while the window starts again, it opens after.
    await openFakePaths(['C:\\loose.md']);
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
    expect(tabNames()).toEqual(['index.md', 'loose.md']);
    expect(fakeOpenFolder()).toBeUndefined();
    expect(fakeSession().session).toMatchObject({ folder: repo, active: 2 });

    // Another, with that window closed, replaces it.
    await hideFakeWindow();
    await showFakeWindow([`${repo}\\README.md`]);
    await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
    expect(tabNames()).toEqual(['README.md']);

    await hideFakeWindow();
    await showFakeWindow();
    await expect.poll(tabNames).toEqual(['guide.md', 'README.md', 'loose.md']);
    await expect.poll(fakeOpenFolder).toBe(repo);
    expect(document.querySelector('[role="tab"][aria-selected="true"] .name')?.textContent).toBe('loose.md');
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
    // It's the session again, saved as it changes.
    await screen.getByRole('tab', { name: 'README.md' }).click();
    await expect.poll(() => fakeSession().session?.active, { timeout: 3000 }).toBe(1);
});

test('APP-8.4 a closed window brought back by itself, or to open a folder, goes on as it was', async () => {
    const screen = await started({ session: last });
    await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
    await hideFakeWindow();
    await showFakeWindow();
    await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
    expect(tabNames()).toEqual(['guide.md', 'README.md', 'loose.md']);
    await hideFakeWindow();
    await showFakeWindow([other]);
    await expect.poll(fakeOpenFolder).toBe(other);
    expect(tabNames()).toEqual(['loose.md']);
});

test('APP-4.4 Reload Window brings back a window opened for a document, not the last session', async () => {
    const first = await started({ session: last, startupPaths: ['C:\\loose.md'] });
    await expect.element(first.getByRole('heading', { name: 'Loose' })).toBeVisible();
    await expect.poll(() => sessionStorage.length, { timeout: 3000 }).toBe(1);
    cleanup();
    const screen = await render(App);
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
    expect(tabNames()).toEqual(['loose.md']);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(fakeSession()).toEqual({ session: last, endedEmpty: false, saves: 0 });
});

test('APP-8.4 a file chosen while a closed window brings the session back opens after it', async () => {
    const screen = await started({ session: last, startupPaths: [`${other}\\index.md`], picks: ['C:\\loose.md'] });
    await expect.element(screen.getByRole('heading', { name: 'Other' })).toBeVisible();
    await hideFakeWindow();
    // The session's files are looked at slowly, so the file is chosen while they are.
    setFakeDelay('inspect_paths', 150);
    await showFakeWindow();
    await chooseFakeMenuItem('open-file');
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
    expect(tabNames()).toEqual(['guide.md', 'README.md', 'loose.md']);
    await expect.poll(fakeOpenFolder).toBe(repo);
});

test('HOME-3.3 Home never shows while a closed window starts again, however slowly', async () => {
    const screen = await started({ session: last });
    await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
    await hideFakeWindow();
    setFakeDelay('inspect_paths', 400);
    let home = false;
    const watching = new MutationObserver(() => (home ||= document.querySelector('.home') !== null));
    watching.observe(document.body, { subtree: true, childList: true });
    await showFakeWindow([`${other}\\index.md`]);
    await expect.element(screen.getByRole('heading', { name: 'Other' })).toBeVisible();
    watching.disconnect();
    expect(home).toBe(false);
});

test('APP-4.4 what Reload Window brings back changes as soon as the window does', async () => {
    const kept = () => sessionStorage.getItem('alone');
    // Without the save that comes every second, only the changes themselves keep it or drop it.
    const ticking = vi.spyOn(window, 'setInterval').mockReturnValue(0 as unknown as ReturnType<typeof setInterval>);
    try {
        const screen = await started({ session: last });
        await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
        await hideFakeWindow();
        await showFakeWindow(['C:\\loose.md']);
        await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
        await expect
            .poll(() => kept() && (JSON.parse(kept() ?? '') as Session))
            .toMatchObject({
                folder: null,
                tabs: [{ path: 'C:\\loose.md' }],
            });
        await hideFakeWindow();
        await showFakeWindow();
        await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
        expect(kept()).toBeNull();
    } finally {
        ticking.mockRestore();
    }
});

const share = '\\\\nas\\notes';
const [sharedReadme, sharedGuide] = [`${share}\\README.md`, `${share}\\guide.md`];
const withShare = { ...files, [sharedReadme]: '# Shared readme', [sharedGuide]: '# Shared guide' };

function activeTab(): string | undefined {
    return document.querySelector('[role="tab"][aria-selected="true"] .name')?.textContent;
}

async function drop(paths: string[]): Promise<void> {
    await emit('tauri://drag-drop', { paths, position: { x: 0, y: 0 } });
}

/** Whether Home shows at any time from now until the function given back is called. */
function watchForHome(): () => boolean {
    let home = document.querySelector('.home') !== null;
    const watching = new MutationObserver(() => (home ||= document.querySelector('.home') !== null));
    watching.observe(document.body, { subtree: true, childList: true });
    return () => {
        watching.disconnect();
        return home;
    };
}

test('HOME-3.5 FILE-1.2 a share that doesn’t answer holds up only its own tabs and folder', async () => {
    const session: Session = {
        folder: share,
        tabs: [
            { path: sharedReadme, pinned: false },
            { path: 'C:\\loose.md', pinned: false },
        ],
        active: 0,
        expanded: [],
    };
    installFakeCore({ files: withShare, session });
    const answer = silenceFake(share);
    const screen = await render(App);
    await expect.poll(tabNames).toEqual(['README.md', 'loose.md']);
    await expect.element(screen.getByRole('button', { name: 'Stop' })).toBeVisible();
    // What's opened meanwhile opens, and is saved.
    await openFakePaths([`${other}\\index.md`]);
    await expect.element(screen.getByRole('heading', { name: 'Other' })).toBeVisible();
    await expect.poll(() => fakeSession().session?.tabs.length, { timeout: 3000 }).toBe(3);
    expect(fakeSession().session?.folder).toBe(share);
    await screen.getByRole('tab', { name: /^README\.md/ }).click();

    answer();
    await expect.element(screen.getByRole('heading', { name: 'Shared readme' })).toBeVisible();
    await expect.poll(() => fakeWatched().has(sharedReadme)).toBe(true);
    await expect.poll(rows).toEqual(['guide.md', 'README.md']);
});

test('HOME-3.5 HOME-3.3 a document Arkdo starts with on a share that doesn’t answer holds up no other', async () => {
    installFakeCore({ files: withShare, session: last, startupPaths: [sharedReadme] });
    const answer = silenceFake(share);
    const homeShown = watchForHome();
    const screen = await render(App);
    await expect.poll(fakeStarted).toBe(true);
    await openFakePaths(['C:\\loose.md']);
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
    expect(tabNames()).toEqual(['loose.md']);
    expect(homeShown()).toBe(false);
    answer();
    // It was asked for first, so it opens behind.
    await expect.poll(tabNames).toEqual(['loose.md', 'README.md']);
    expect(activeTab()).toBe('loose.md');
    // It opened alone, by its name.
    expect(fakeSession()).toEqual({ session: last, endedEmpty: false, saves: 0 });
});

test('HOME-3.3 APP-8.4 what a closed window had never shows before a document on a share that doesn’t answer', async () => {
    const screen = await started({ files: withShare, session: last });
    await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
    await hideFakeWindow();
    const answer = silenceFake(share);
    // The tabs there are at the moment the window shows again.
    let shownWith: string[] | undefined;
    const area = document.querySelector('.window')!;
    const watching = new MutationObserver(() => {
        if (!area.classList.contains('starting-again')) shownWith ??= tabNames();
    });
    await showFakeWindow([sharedReadme]);
    await expect.poll(() => area.classList.contains('starting-again')).toBe(true);
    watching.observe(area, { attributes: true, attributeFilter: ['class'] });
    await expect.poll(() => shownWith).toEqual([]);
    watching.disconnect();
    answer();
    await expect.element(screen.getByRole('heading', { name: 'Shared readme' })).toBeVisible();
    expect(tabNames()).toEqual(['README.md']);
});

test('HOME-3.3 HOME-3.5 a folder given at the start replaces a session’s folder on a share that doesn’t answer', async () => {
    const session: Session = {
        folder: share,
        tabs: [
            { path: sharedReadme, pinned: false },
            { path: 'C:\\loose.md', pinned: false },
        ],
        active: 0,
        expanded: [],
    };
    const screen = await started({ files: withShare, silent: [share], session, startupPaths: [other] });
    await expect.poll(fakeOpenFolder).toBe(other);
    await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
    expect(tabNames()).toEqual(['loose.md']);
    await expect.poll(rows).toEqual(['index.md']);
});

test('HOME-3.3 FILE-5.3 answering Cancel to a very large folder given at the start keeps the session’s', async () => {
    const screen = await started({
        files: { ...files, 'D:\\a.md': '# A' },
        session: last,
        startupPaths: ['D:\\'],
        confirmFolder: false,
    });
    await expect.element(screen.getByRole('heading', { name: 'Readme' })).toBeVisible();
    await expect.poll(() => fakeFolderQuestions().length).toBe(1);
    expect(fakeOpenFolder()).toBe(repo);
    expect(tabNames()).toEqual(['guide.md', 'README.md', 'loose.md']);
});

test('FILE-1.2 what’s dropped or chosen in a dialog while the last session comes back stays in front of it', async () => {
    for (const open of [() => drop([`${other}\\index.md`]), () => chooseFakeMenuItem('open-file')]) {
        installFakeCore({ files, session: last, picks: [`${other}\\index.md`] });
        setFakeDelay('inspect_paths', 150);
        const screen = await render(App);
        await expect.poll(fakeStarted).toBe(true);
        await open();
        await expect.element(screen.getByRole('heading', { name: 'Other' })).toBeVisible();
        expect(tabNames()).toEqual(['guide.md', 'README.md', 'index.md', 'loose.md']);
        expect(activeTab()).toBe('index.md');
        cleanup();
        clearMocks();
    }
});

test('FILE-1.2 a folder chosen in Open Folder… while the last session comes back replaces its folder', async () => {
    installFakeCore({ files, session: last, pickFolder: other });
    setFakeDelay('inspect_paths', 150);
    await render(App);
    await expect.poll(fakeStarted).toBe(true);
    await chooseFakeMenuItem('open-folder');
    await expect.poll(fakeOpenFolder).toBe(other);
    await expect.poll(tabNames).toEqual(['loose.md']);
    await expect.poll(rows).toEqual(['index.md']);
});

test('HOME-3.2 closing the window before it has started leaves the last session as it was', async () => {
    installFakeCore({ files, session: last });
    setFakeDelay('get_session', 1000);
    await render(App);
    await expect.poll(fakeStarted).toBe(true);
    await hideFakeWindow();
    await closeFakeWindow();
    await expect.poll(fakeClosed).toBe(true);
    expect(fakeSession()).toEqual({ session: last, endedEmpty: false, saves: 0 });
    // It goes on starting, as the Mac's hidden window does.
    await expect.poll(tabNames).toEqual(['guide.md', 'README.md', 'loose.md']);
});

test('HOME-3.3 APP-8.4 a session still coming back never joins a document opened alone since, nor is lost to it', async () => {
    const gone: Session = { folder: null, tabs: [{ path: 'C:\\gone.md', pinned: false }], active: 0, expanded: [] };
    for (const session of [last, gone]) {
        const screen = await started({ session, settings: { reopenSession: false } });
        const reopen = screen.getByRole('button', { name: 'Reopen', exact: true });
        await expect.element(reopen).toBeVisible();
        setFakeDelay('inspect_paths', 400);
        await reopen.click();
        setFakeDelay('inspect_paths', 0);
        await hideFakeWindow();
        await showFakeWindow([`${other}\\index.md`]);
        await expect.element(screen.getByRole('heading', { name: 'Other' })).toBeVisible();
        // Past when the session would have come, and a save after it.
        await new Promise((resolve) => setTimeout(resolve, 1600));
        expect(tabNames()).toEqual(['index.md']);
        expect(fakeOpenFolder()).toBeUndefined();
        expect(fakeSession()).toEqual({ session, endedEmpty: false, saves: 0 });
        cleanup();
        clearMocks();
        sessionStorage.clear();
    }
});

test('APP-4.4 Reload Window in a window opened for a document and emptied leaves it empty, without a word', async () => {
    const first = await started({ session: last, startupPaths: ['C:\\loose.md'] });
    await expect.element(first.getByRole('heading', { name: 'Loose' })).toBeVisible();
    await chooseFakeMenuItem('close-tab');
    await expect.element(first.getByRole('button', { name: 'Reopen', exact: true })).toBeVisible();
    // Twice, the second at once.
    for (let reload = 0; reload < 2; reload++) {
        cleanup();
        const screen = await render(App);
        await expect.element(screen.getByRole('button', { name: 'Reopen', exact: true })).toBeVisible();
        expect(document.body.textContent).not.toContain('no longer exist');
        expect(tabNames()).toEqual([]);
    }
    expect(fakeSession()).toEqual({ session: last, endedEmpty: false, saves: 0 });
});

test('APP-4.4 a second Reload Window at once brings back the document’s window again', async () => {
    // Without the save that comes every second.
    const ticking = vi.spyOn(window, 'setInterval').mockReturnValue(0 as unknown as ReturnType<typeof setInterval>);
    try {
        const first = await started({ session: last, startupPaths: ['C:\\loose.md'] });
        await expect.element(first.getByRole('heading', { name: 'Loose' })).toBeVisible();
        await expect.poll(() => sessionStorage.length).toBe(1);
        for (let reload = 0; reload < 2; reload++) {
            cleanup();
            const screen = await render(App);
            await expect.element(screen.getByRole('heading', { name: 'Loose' })).toBeVisible();
            expect(tabNames()).toEqual(['loose.md']);
        }
    } finally {
        ticking.mockRestore();
    }
});
