import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test, vi } from 'vitest';
import { deleteFakeFile, installFakeCore, setFakeDelay, setFakeFile } from '../fake/fake-core.ts';
import { WindowState } from './window-state.svelte.ts';

const rendering = vi.hoisted(() => ({ fails: false, delay: 0 }));

vi.mock('../document/render-client.ts', async (original) => {
    const real = await original<typeof import('../document/render-client.ts')>();
    return {
        renderInWorker: async (source: string) => {
            await new Promise((resolve) => setTimeout(resolve, rendering.delay));
            if (rendering.fails) throw new Error('the renderer broke');
            return real.renderInWorker(source);
        },
    };
});

afterEach(() => {
    rendering.fails = false;
    rendering.delay = 0;
    clearMocks();
});

const path = 'C:\\docs\\notes.md';

test('APP-4.2 a document that fails to render shows its source and the error, never an empty page', async () => {
    installFakeCore({ files: { [path]: '# Notes' } });
    rendering.fails = true;
    const state = new WindowState();
    await state.openDocument(path);
    expect(state.document?.shown).toEqual({
        kind: 'plain',
        text: '# Notes',
        reason: 'failed',
        error: 'Error: the renderer broke',
    });
});

test('FILE-6.3 a reload still finishing when the file is deleted doesn’t clear the banner', async () => {
    installFakeCore({ files: { [path]: '# Notes' } });
    const state = new WindowState();
    await state.openDocument(path);
    await setFakeFile(path, '# Saved');
    setFakeDelay('read_document', 200);
    const reloading = state.changed({ path, exists: true });
    await deleteFakeFile(path);
    await state.changed({ path, exists: false });
    await reloading;
    expect(state.document?.deleted).toBe(true);
    expect(state.document?.readError).toBeUndefined();
});

test('FILE-1.3 an older open finishing late doesn’t replace a newer one', async () => {
    const other = 'C:\\docs\\other.md';
    installFakeCore({ files: { [path]: '# Notes', [other]: '# Other' } });
    const state = new WindowState();
    setFakeDelay('inspect_paths', 200);
    const first = state.open([path]);
    setFakeDelay('inspect_paths', 0);
    const second = state.open([other]);
    await Promise.all([first, second]);
    expect(state.document?.path).toBe(other);
});
