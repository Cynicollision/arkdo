import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, expect, test } from 'vitest';
import { Settings } from './settings.svelte.ts';

afterEach(() => clearMocks());

test('PREF-1.2 quick changes are stored one after another, in the order they were made', async () => {
    const events: string[] = [];
    let first = true;
    mockIPC(async (command, args) => {
        if (command !== 'update_settings') return null;
        const { zoom } = (args as { change: { zoom: number } }).change;
        events.push(`start ${zoom}`);
        // The first store is slow, as a busy disk would make it, so a second one sent at once would finish first.
        if (first) await new Promise((resolve) => setTimeout(resolve, 50));
        first = false;
        events.push(`end ${zoom}`);
        return null;
    });
    const settings = new Settings();
    await Promise.all([settings.zoomBy(1), settings.zoomBy(1), settings.zoomBy(1)]);
    expect(settings.zoom).toBe(130);
    expect(events).toEqual(['start 110', 'end 110', 'start 120', 'end 120', 'start 130', 'end 130']);
});

test('PREF-1.2 a change that couldn’t be stored doesn’t stop the next one', async () => {
    const stored: number[] = [];
    mockIPC((command, args) => {
        if (command !== 'update_settings') return null;
        const { zoom } = (args as { change: { zoom: number } }).change;
        if (zoom === 110) throw new Error('disk full');
        stored.push(zoom);
        return null;
    });
    const settings = new Settings();
    await expect(settings.zoomBy(1)).rejects.toThrow('disk full');
    await settings.zoomBy(1);
    expect(stored).toEqual([120]);
});

test('PREF-1.2 a change in the other window while the settings are read isn’t undone by them', async () => {
    let answer: (loaded: unknown) => void = () => undefined;
    mockIPC((command) => (command === 'get_settings' ? new Promise((resolve) => (answer = resolve)) : null));
    const settings = new Settings();
    const loading = settings.load();
    settings.follow({ theme: 'dark' });
    // What was stored before the change.
    answer({ settings: { theme: 'light', width: '60' }, note: null });
    await loading;
    expect(settings.theme).toBe('dark');
    expect(settings.width).toBe('60');
});
