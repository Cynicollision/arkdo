import { svelte } from '@sveltejs/vite-plugin-svelte';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';
import { renderAliases } from './packages/render/vite.ts';

// Chromium is the engine behind Windows' webview, and WebKit the one behind the Mac's.
// Each project needs its own copy, since Vitest expands the instances into projects in place.
function browsers() {
    return {
        enabled: true,
        provider: playwright(),
        headless: true,
        instances: [{ browser: 'chromium' as const }, { browser: 'webkit' as const }],
    };
}

export default defineConfig({
    resolve: { alias: renderAliases },
    test: {
        projects: [
            {
                test: {
                    // The repository's own tooling.
                    name: 'repo',
                    include: ['tests/**/*.test.ts'],
                    environment: 'node',
                },
            },
            {
                test: {
                    name: 'render-node',
                    root: 'packages/render',
                    include: ['src/**/*.test.ts'],
                    environment: 'node',
                },
            },
            {
                test: {
                    name: 'render-browser',
                    root: 'packages/render',
                    include: ['src/**/*.test.ts'],
                    browser: browsers(),
                },
            },
            {
                plugins: [svelte({ configFile: false, compilerOptions: { runes: true } })],
                // Only the diagrams' page imports Mermaid and the webview window's API, which Vite would otherwise
                // find mid-run and reload the test's page for.
                optimizeDeps: { include: ['mermaid', '@tauri-apps/api/webviewWindow'] },
                test: {
                    name: 'app',
                    root: 'app',
                    include: ['src/**/*.test.ts'],
                    browser: browsers(),
                },
            },
        ],
    },
});
