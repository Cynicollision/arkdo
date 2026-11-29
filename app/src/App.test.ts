import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, expect, test } from 'vitest';
import { render } from 'vitest-browser-svelte';
import App from './App.svelte';
import { fakeAppInfo, installFakeCore } from './fake/fake-core.ts';

afterEach(() => {
    clearMocks();
});

test('shows the name and version the core reports', async () => {
    installFakeCore();
    const screen = await render(App);
    await expect.element(screen.getByText(`${fakeAppInfo.name} ${fakeAppInfo.version}`)).toBeVisible();
});

test("says so when the core doesn't answer", async () => {
    mockIPC(() => {
        throw new Error('no core');
    });
    const screen = await render(App);
    await expect.element(screen.getByRole('alert')).toMatchTextContent(/^The app's core didn't answer: /);
});
