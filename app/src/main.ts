import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';

async function start(): Promise<void> {
    // `npm run dev:web` runs the front end in a plain browser, with the fake core standing in for Tauri's.
    // The mode is fixed when Vite builds, so the real app's bundle leaves the fake out.
    if (import.meta.env.MODE === 'web') {
        const fake = await import('./fake/fake-core.ts');
        const { webFiles } = await import('./fake/web-files.ts');
        fake.installFakeCore({ files: webFiles(), startupPaths: [fake.welcomePath], picks: [fake.welcomePath] });
        // For changing the fake's files from the browser's console, as an editor would.
        // `fakeCore.menu('theme-dark')` chooses a menu item, since the browser has no menu bar.
        Object.assign(globalThis, {
            fakeCore: { setFile: fake.setFakeFile, deleteFile: fake.deleteFakeFile, menu: fake.chooseFakeMenuItem },
        });
        // A real file dropped on the page goes on the fake disk and opens, as a drop on the app's window would.
        const { emit } = await import('@tauri-apps/api/event');
        window.addEventListener('dragover', (event) => event.preventDefault());
        window.addEventListener('drop', (event) => {
            event.preventDefault();
            const file = event.dataTransfer?.files[0];
            if (!file) return;
            const path = `C:\\fake\\dropped\\${file.name}`;
            void file
                .text()
                .then((text) => fake.setFakeFile(path, text))
                .then(() => emit('tauri://drag-drop', { paths: [path], position: { x: 0, y: 0 } }));
        });
    }
    const target = document.getElementById('app');
    if (!target) throw new Error('index.html has no #app element');
    mount(App, { target });
}

void start();
