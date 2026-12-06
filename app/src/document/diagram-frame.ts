/**
 * Runs in `diagram.html`, the page diagrams are drawn in (`diagrams.ts`). It draws one diagram when the document
 * view asks, with Mermaid's defaults in strict mode (DIAG-1.1, DIAG-1.4): its `default` theme in light and `dark` in
 * dark, as GitHub does (DIAG-1.3).
 *
 * In the app it's the hidden diagrams window (`diagrams.rs`, DIAG-1.8): it hears what to draw from the core, and
 * answers through it. Under the fake core it's a frame in the window's page, whose answers the fake core takes
 * directly, as plain data, since they cross from this page's realm.
 */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import mermaid from 'mermaid';
import type { DiagramTheme, Drawing } from '../lib/core.ts';

// Under Vitest's browser mode, dynamic imports, such as Mermaid's for each kind of diagram, go through a runner that
// only the test's page has. This page is the same origin, so it borrows it. A build for the app leaves this out.
if (import.meta.env.MODE === 'test') {
    const runner = '__vitest_browser_runner__';
    Object.assign(globalThis, { [runner]: (window.parent as unknown as Record<string, unknown>)[runner] });
}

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

if (window.top !== window) {
    window.arkdoDraw = draw;
    window.parent.postMessage('arkdo-diagrams-ready', window.location.origin);
} else if ('__TAURI_INTERNALS__' in window && getCurrentWebviewWindow().label.startsWith('diagrams-')) {
    void answerTheCore();
} else {
    // Should anything make the page another window, the app comes back in its place, with its session (APP-5.5).
    location.replace('/');
}

/**
 * Draws what the core sends, and answers through it, once it's said it's ready. It says so again when asked, for a
 * main window that started while this page was open.
 */
async function answerTheCore(): Promise<void> {
    // One at a time, since Mermaid holds its settings globally.
    let drawing = Promise.resolve();
    await listen<{ id: number; source: string; theme: DiagramTheme }>('draw-diagram', (event) => {
        const { id, source, theme } = event.payload;
        drawing = drawing.then(async () => {
            await invoke('diagram_drawn', { id, drawing: await draw(source, theme) }).catch(() => undefined);
        });
    });
    await listen('say-diagrams-ready', () => void invoke('diagrams_ready'));
    await invoke('diagrams_ready');
}
