import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';

async function start(): Promise<void> {
    // `npm run dev:web` runs the front end in a plain browser, with the fake core standing in for Tauri's.
    // The mode is fixed when Vite builds, so the real app's bundle leaves the fake out.
    if (import.meta.env.MODE === 'web') {
        const { installFakeCore } = await import('./fake/fake-core.ts');
        installFakeCore();
    }
    const target = document.getElementById('app');
    if (!target) throw new Error('index.html has no #app element');
    mount(App, { target });
}

void start();
