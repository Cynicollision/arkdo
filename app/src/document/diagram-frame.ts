/**
 * Runs in `diagram.html`, the hidden page diagrams are drawn in (`diagrams.ts`). It draws one diagram when the
 * document view asks, with Mermaid's defaults in strict mode (DIAG-1.1, DIAG-1.4): its `default` theme in light and
 * `dark` in dark, as GitHub does (DIAG-1.3). Its answers are plain data, since they cross from this page's realm.
 */
import mermaid from 'mermaid';
import type { DiagramTheme, Drawing } from './diagrams.ts';

// Under Vitest's browser mode, dynamic imports, such as Mermaid's for each kind of diagram, go through a runner that
// only the test's page has. This page is the same origin, so it borrows it. A build for the app leaves this out.
if (import.meta.env.MODE === 'test') {
    const runner = '__vitest_browser_runner__';
    Object.assign(globalThis, { [runner]: (window.parent as unknown as Record<string, unknown>)[runner] });
}

// The page is only ever a frame inside the app's own. Should anything make it the whole window, the app comes back in
// its place, with its session (APP-5.5).
if (window.top === window) location.replace('/');

let drawn = 0;

async function draw(source: string, theme: DiagramTheme): Promise<Drawing> {
    try {
        mermaid.initialize({
            startOnLoad: false,
            securityLevel: 'strict',
            theme: theme === 'dark' ? 'dark' : 'default',
            // A diagram that doesn't parse throws, rather than drawing Mermaid's own error picture.
            suppressErrorRendering: true,
        });
        const { svg } = await mermaid.render(`arkdo-diagram-${++drawn}`, source);
        return { kind: 'svg', svg };
    } catch (error) {
        return { kind: 'error', message: error instanceof Error ? error.message : String(error) };
    }
}

declare global {
    interface Window {
        arkdoDraw?: typeof draw;
    }
}

window.arkdoDraw = draw;
window.parent.postMessage('arkdo-diagrams-ready', window.location.origin);
