import { svelte } from '@sveltejs/vite-plugin-svelte';
import { renderAliases } from '@arkdo/render/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Tauri's dev window loads the front end from this server, at the address in tauri.conf.json's `devUrl`.
export default defineConfig({
    plugins: [svelte()],
    resolve: { alias: renderAliases },
    // The document view's render worker loads code highlighting's languages as it needs them, which takes ES modules.
    worker: { format: 'es' },
    // Only the diagrams' page imports Mermaid, which the dev server would otherwise find late and reload the page for.
    optimizeDeps: { include: ['mermaid'] },
    clearScreen: false,
    server: {
        port: 5173,
        strictPort: true,
        watch: { ignored: ['**/src-tauri/**'] },
    },
    build: {
        outDir: 'dist',
        emptyOutDir: true,
        // The window, and the hidden page diagrams are drawn in (src/document/diagrams.ts).
        rollupOptions: {
            input: {
                main: fileURLToPath(new URL('index.html', import.meta.url)),
                diagram: fileURLToPath(new URL('diagram.html', import.meta.url)),
            },
        },
    },
});
