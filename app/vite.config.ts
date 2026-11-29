import { svelte } from '@sveltejs/vite-plugin-svelte';
import { renderAliases } from '@arkdo/render/vite';
import { defineConfig } from 'vite';

// Tauri's dev window loads the front end from this server, at the address in tauri.conf.json's `devUrl`.
export default defineConfig({
    plugins: [svelte()],
    resolve: { alias: renderAliases },
    clearScreen: false,
    server: {
        port: 5173,
        strictPort: true,
        watch: { ignored: ['**/src-tauri/**'] },
    },
    build: {
        outDir: 'dist',
        emptyOutDir: true,
    },
});
