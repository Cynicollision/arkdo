import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';

async function start(): Promise<void> {
    // `npm run dev:web` runs the front end in a plain browser, with the fake core standing in for Tauri's.
    // The mode is fixed when Vite builds, so the real app's bundle leaves the fake out.
    if (import.meta.env.MODE === 'web') {
        const fake = await import('./fake/fake-core.ts');
        const { webFiles } = await import('./fake/web-files.ts');
        fake.installFakeCore({
            files: webFiles(),
            startupPaths: ['C:\\fake', fake.welcomePath],
            picks: [fake.welcomePath],
            pickFolder: 'C:\\fake\\fixtures',
        });
        // For changing the fake's files from the browser's console, as an editor would.
        // `fakeCore.menu('theme-dark')` chooses a menu item, since the fake core shows no menus, and
        // `fakeCore.open([path, …])` opens files as a drop on the window would. `fakeCore.drag([path, …])` drags files
        // over the window, showing the drop overlay, and `fakeCore.drag()` takes them away again. `fakeCore.release('v9.0.0')`
        // is what GitHub then answers `fakeCore.menu('check-for-updates')`.
        const { emit } = await import('@tauri-apps/api/event');
        const open = (paths: string[]) => emit('tauri://drag-drop', { paths, position: { x: 0, y: 0 } });
        const drag = (paths?: string[]) =>
            paths ? emit('tauri://drag-enter', { paths, position: { x: 0, y: 0 } }) : emit('tauri://drag-leave', null);
        Object.assign(globalThis, {
            fakeCore: {
                setFile: fake.setFakeFile,
                deleteFile: fake.deleteFakeFile,
                deleteFolder: fake.deleteFakeFolder,
                menu: fake.chooseFakeMenuItem,
                open,
                drag,
                release: fake.setFakeRelease,
            },
        });
        // Real files dropped on the page go on the fake disk and open, as a drop on the app's window would.
        window.addEventListener('dragover', (event) => event.preventDefault());
        window.addEventListener('drop', (event) => {
            event.preventDefault();
            const dropped = [...(event.dataTransfer?.files ?? [])];
            const paths = dropped.map((file) => `C:\\fake\\dropped\\${file.name}`);
            const written = dropped.map(async (file, index) => fake.setFakeFile(paths[index] ?? '', await file.text()));
            void Promise.all(written).then(() => open(paths));
        });
    }
    const target = document.getElementById('app');
    if (!target) throw new Error('index.html has no #app element');
    mount(App, { target });
}

void start();
