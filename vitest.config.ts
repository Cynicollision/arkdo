import { svelte } from '@sveltejs/vite-plugin-svelte';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';
import type { BrowserCommand } from 'vitest/node';
import { renderAliases } from './packages/render/vite.ts';

// Chromium is the engine behind Windows' webview, and WebKit the one behind the Mac's.
// Each project needs its own copy, since Vitest expands the instances into projects in place.
function browsers() {
    return {
        enabled: true,
        provider: playwright(),
        headless: true,
        commands: { reduceMotion },
        instances: [{ browser: 'chromium' as const }, { browser: 'webkit' as const }],
    };
}

/** Has the test's page say the system is set to reduce motion, or not (APP-9.3). */
const reduceMotion: BrowserCommand<[reduce: boolean]> = async ({ page }, reduce) => {
    await page.emulateMedia({ reducedMotion: reduce ? 'reduce' : 'no-preference' });
};

// Vitest's limits (5 s a test in Node, 15 s in a browser, 1 s for `expect.poll` and `expect.element`) suit an idle
// machine. With every project running at once on a busy one, a click or a first render can take several seconds, so
// the limits are wider: a test that's wrong still fails, only later.
const limits = { testTimeout: 30_000, expect: { poll: { timeout: 5_000 } } };

// A dependency of the renderer's that Vite sometimes finds only mid-run, and then reloads the tests' pages for, which
// fails whatever is running in them.
const FOUND_LATE = ['mdast-util-gfm-autolink-literal'];

export default defineConfig({
    resolve: { alias: renderAliases },
    test: {
        projects: [
            {
                test: {
                    // The repository's own tooling.
                    name: 'repo',
                    ...limits,
                    include: ['tests/**/*.test.ts'],
                    // The built app's, which have a config of their own (`vitest.app.config.ts`).
                    exclude: ['tests/app/**'],
                    environment: 'node',
                },
            },
            {
                test: {
                    name: 'render-node',
                    ...limits,
                    root: 'packages/render',
                    include: ['src/**/*.test.ts'],
                    environment: 'node',
                },
            },
            {
                optimizeDeps: { include: FOUND_LATE },
                test: {
                    name: 'render-browser',
                    ...limits,
                    root: 'packages/render',
                    include: ['src/**/*.test.ts'],
                    browser: browsers(),
                },
            },
            {
                plugins: [svelte({ configFile: false, compilerOptions: { runes: true } })],
                // Only the diagrams' page imports Mermaid and the webview window's API, which Vite would otherwise
                // find mid-run and reload the test's page for.
                optimizeDeps: { include: ['mermaid', '@tauri-apps/api/webviewWindow', ...FOUND_LATE] },
                test: {
                    name: 'app',
                    ...limits,
                    root: 'app',
                    include: ['src/**/*.test.ts'],
                    setupFiles: ['src/test-setup.ts'],
                    browser: browsers(),
                },
            },
        ],
    },
});
