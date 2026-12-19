/** Starts the Preferences window's page, `preferences.html` (PREF-1). */
import { mount } from 'svelte';
import './app.css';
import Preferences from './lib/Preferences.svelte';

async function start(): Promise<void> {
    // In a plain browser (`npm run dev:web`), a fake core of the page's own answers, so nothing reaches the main page.
    if (import.meta.env.MODE === 'web') (await import('./fake/fake-core.ts')).installFakeCore();
    const target = document.getElementById('app');
    if (!target) throw new Error('preferences.html has no #app element');
    mount(Preferences, { target });
}

void start();
