import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';

async function start(): Promise<void> {
    // `npm run dev:web` runs the front end in a plain browser, with the fake core standing in for Tauri's.
    // The mode is fixed when Vite builds, so the real app's bundle leaves the fake out.
    if (import.meta.env.MODE === 'web') {
        const fake = await import('./fake/fake-core.ts');
        fake.installFakeCore({ startupPaths: [fake.welcomePath], picks: [fake.welcomePath] });
        // For changing the fake's files from the browser's console, as an editor would.
        Object.assign(globalThis, { fakeCore: { setFile: fake.setFakeFile, deleteFile: fake.deleteFakeFile } });
    }
    const target = document.getElementById('app');
    if (!target) throw new Error('index.html has no #app element');
    mount(App, { target });
}

void start();
