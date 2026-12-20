import { svelte } from '@sveltejs/vite-plugin-svelte';
import { leaveOutGrammars, renderAliases } from '@arkdo/render/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Tauri's dev window loads the front end from this server, at the address in tauri.conf.json's `devUrl`.
export default defineConfig({
    plugins: [svelte(), leaveOutGrammars()],
    resolve: { alias: renderAliases },
    // The document view's render worker loads code highlighting's languages as it needs them, which takes ES modules.
    worker: { format: 'es', plugins: () => [leaveOutGrammars()] },
    // Only the diagrams' page imports Mermaid and the webview window's API, which the dev server would otherwise find
    // late and reload the page for.
    optimizeDeps: { include: ['mermaid', '@tauri-apps/api/webviewWindow'] },
    clearScreen: false,
    server: {
        port: 5173,
        strictPort: true,
        watch: { ignored: ['**/src-tauri/**'] },
    },
    build: {
        outDir: 'dist',
        emptyOutDir: true,
        // A font is never inlined as a `data:` URL, as Vite would inline KaTeX's smallest, since the Content Security
        // Policy lets fonts load only from the app (`font-src 'self'`). Anything else is left to Vite's own limit.
        assetsInlineLimit: (file) => (/\.(?:woff2?|ttf|otf|eot)$/i.test(file) ? false : undefined),
        // The window, the Preferences and About windows, and the hidden page diagrams are drawn in (src/document/diagrams.ts).
        rollupOptions: {
            input: {
                main: fileURLToPath(new URL('index.html', import.meta.url)),
                preferences: fileURLToPath(new URL('preferences.html', import.meta.url)),
                about: fileURLToPath(new URL('about.html', import.meta.url)),
                diagram: fileURLToPath(new URL('diagram.html', import.meta.url)),
            },
        },
    },
});
