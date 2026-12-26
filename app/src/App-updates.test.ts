import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import tauri from '../src-tauri/tauri.conf.json?raw';
import App from './App.svelte';
import {
    changeFakeSettings,
    chooseFakeMenuItem,
    fakeOpenedLinks,
    fakeReleasesAsked,
    fakeSettings,
    fakeAppInfo,
    installFakeCore,
    setFakeRelease,
    type FakeCoreOptions,
} from './fake/fake-core.ts';
import { Settings } from './lib/settings.svelte.ts';
import { CHECK_EVERY, DAY, isNewer, LATEST_RELEASE, Updates } from './lib/updates.svelte.ts';

// The app stops listening to the core as it's unmounted, so it goes before the fake core does.
afterEach(() => {
    cleanup();
    clearMocks();
    vi.useRealTimers();
});

const path = 'C:\\repo\\README.md';
const newer = `Arkdo 9.1.0 is available. You have ${fakeAppInfo.version}.`;
const upToDate = `Arkdo is up to date (${fakeAppInfo.version}).`;

async function started(options: FakeCoreOptions = {}) {
    installFakeCore({ files: { [path]: '# Readme' }, ...options });
    const screen = await render(App);
    await expect.element(screen.getByRole('button', { name: 'Open Folder…' })).toBeVisible();
    return screen;
}

test('APP-7.4 a newer version is one whose numbers are higher, or the release a pre-release led to', () => {
    for (const [latest, installed] of [
        ['1.0.1', '1.0.0'],
        ['1.10.0', '1.9.3'],
        ['2.0.0', '1.9.9'],
        ['v1.0.0', '1.0.0-beta.1'],
    ] as const) {
        expect(isNewer(latest, installed), `${latest} after ${installed}`).toBe(true);
        expect(isNewer(installed, latest), `${installed} after ${latest}`).toBe(false);
    }
    expect(isNewer('1.0.0', '1.0.0')).toBe(false);
    expect(isNewer('nightly', '1.0.0')).toBe(false);
    expect(isNewer('2.0.0-beta.1', '1.0.0'), 'a pre-release is never offered').toBe(false);
});

test('APP-5.2 the window may reach the latest release’s address, by the name it asks for', () => {
    const { csp, devCsp } = (JSON.parse(tauri) as { app: { security: Record<string, Record<string, string>> } }).app
        .security;
    for (const policy of [csp, devCsp]) expect(policy?.['connect-src']?.split(' ')).toContain(LATEST_RELEASE);
});

test('APP-7.4 a newer version is said on Home, and Download opens its page', async () => {
    const screen = await started({ release: 'v9.1.0' });
    await expect.element(screen.getByText(newer)).toBeVisible();
    await screen.getByRole('button', { name: 'Download' }).click();
    await expect.poll(fakeOpenedLinks).toEqual(['https://github.com/Cynicollision/arkdo/releases/tag/v9.1.0']);
    expect(fakeReleasesAsked()).toBe(1);
});

test('APP-7.4 a version dismissed isn’t mentioned again by itself, but the next one is', async () => {
    let screen = await started({ release: 'v9.1.0' });
    await screen.getByRole('button', { name: 'Dismiss' }).click();
    await expect.element(screen.getByText(newer)).not.toBeInTheDocument();
    await expect.poll(() => fakeSettings().updateDismissed).toBe('9.1.0');
    cleanup();

    const settings = { updateDismissed: '9.1.0' };
    screen = await started({ release: 'v9.1.0', settings });
    await expect.poll(fakeReleasesAsked).toBe(1);
    // Asked for, it's said all the same.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.getByText(newer).query()).toBeNull();
    await chooseFakeMenuItem('check-for-updates');
    await expect.element(screen.getByText(newer)).toBeVisible();
    cleanup();

    screen = await started({ release: 'v9.2.0', settings });
    await expect.element(screen.getByText(/Arkdo 9\.2\.0 is available/)).toBeVisible();
});

test('APP-7.4 it asks at most once a day, however often Arkdo starts', async () => {
    const before = Date.now();
    await started({ release: 'v9.1.0' });
    await expect.poll(() => fakeSettings().updatesCheckedAt).toBeGreaterThanOrEqual(before);
    cleanup();

    await started({ release: 'v9.1.0', settings: { updatesCheckedAt: Date.now() - DAY + 60_000 } });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fakeReleasesAsked()).toBe(0);
    cleanup();

    await started({ settings: { updatesCheckedAt: Date.now() - DAY } });
    await expect.poll(fakeReleasesAsked).toBe(1);
    cleanup();

    // A time from a clock that was wrong doesn't put it off.
    await started({ settings: { updatesCheckedAt: Date.now() + 100 * DAY } });
    await expect.poll(fakeReleasesAsked).toBe(1);
});

test('APP-7.4 it asks again once a day has passed while it runs', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: Date.now() });
    const screen = await started();
    await expect.poll(fakeReleasesAsked).toBe(1);
    setFakeRelease('v9.1.0');
    vi.advanceTimersByTime(DAY - CHECK_EVERY);
    expect(fakeReleasesAsked()).toBe(1);
    vi.advanceTimersByTime(CHECK_EVERY);
    await expect.element(screen.getByText(newer)).toBeVisible();
    expect(fakeReleasesAsked()).toBe(2);
});

test('PREF-2.6 with the setting off it never asks by itself, and Check for Updates… still works', async () => {
    const screen = await started({ release: 'v9.1.0', settings: { checkForUpdates: false } });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fakeReleasesAsked()).toBe(0);
    await chooseFakeMenuItem('check-for-updates');
    await expect.element(screen.getByText(newer)).toBeVisible();
    expect(fakeSettings().updatesCheckedAt).toBeNull();
});

test('PREF-2.6 turned off while it looks, it says nothing', async () => {
    let answer: (response: Response) => void = () => undefined;
    installFakeCore({ files: { [path]: '# Readme' } });
    const fetched = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const screen = await render(App);
    await expect.poll(() => fetched.mock.calls.length).toBe(1);
    await changeFakeSettings({ checkForUpdates: false });
    answer(Response.json({ tag_name: 'v9.1.0' }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.getByText(newer).query()).toBeNull();
    fetched.mockRestore();
});

test('APP-7.4 a check that falls due while Check for Updates… looks doesn’t take its answer away', async () => {
    let answer: (response: Response) => void = () => undefined;
    installFakeCore();
    const fetched = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const updates = new Updates(new Settings());
    const asked = updates.checkNow();
    await updates.checkIfDue();
    expect(fetched).toHaveBeenCalledTimes(1);
    answer(Response.json({ tag_name: 'v0.0.0-fake' }));
    await asked;
    expect(updates.notice?.message).toBe(upToDate);
    fetched.mockRestore();
});

test('APP-7.4 by itself it says nothing when there’s no newer version or it can’t look', async () => {
    for (const release of ['v0.0.0-fake', 'offline', 403, 'nightly'] as const) {
        const screen = await started({ release });
        await expect.poll(fakeReleasesAsked).toBe(1);
        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(screen.container.querySelector('[data-part="bar"]'), String(release)).toBeNull();
        cleanup();
    }
});

test('APP-7.4 Check for Updates… says when Arkdo is up to date, and why it couldn’t look', async () => {
    const screen = await started();
    for (const [release, said] of [
        ['v0.0.0-fake', upToDate],
        ['offline', "Arkdo couldn't check for updates. GitHub couldn't be reached."],
        [403, "Arkdo couldn't check for updates. GitHub answered with an error (403)."],
        ['nightly', "Arkdo couldn't check for updates. GitHub's answer couldn't be read."],
        ['9.1.0', "Arkdo couldn't check for updates. GitHub's answer couldn't be read."],
    ] as const) {
        setFakeRelease(release);
        await chooseFakeMenuItem('check-for-updates');
        await expect.element(screen.getByText(said)).toBeVisible();
        expect(screen.getByRole('button', { name: 'Download' }).query()).toBeNull();
    }
    await screen.getByRole('button', { name: 'Dismiss' }).click();
    expect(fakeSettings().updateDismissed).toBeNull();
});
