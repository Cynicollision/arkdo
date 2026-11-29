/**
 * Renders Markdown in the document view's Web Worker, one request at a time per answer, by id. The worker is made
 * the first time a document is rendered and lives as long as the page.
 */
import type { RenderResult } from '@arkdo/render';

export interface RenderRequest {
    id: number;
    source: string;
}

export type RenderResponse = { id: number; result: RenderResult } | { id: number; error: string };

let worker: Worker | undefined;
let nextId = 0;
const pending = new Map<number, { resolve: (result: RenderResult) => void; reject: (error: Error) => void }>();

function start(): Worker {
    const started = new Worker(new URL('./render-worker.ts', import.meta.url), { type: 'module' });
    started.onmessage = (event: MessageEvent<RenderResponse>) => {
        const request = pending.get(event.data.id);
        pending.delete(event.data.id);
        if (!request) return;
        if ('result' in event.data) request.resolve(event.data.result);
        else request.reject(new Error(event.data.error));
    };
    // A worker that fails to load or dies fails what it was asked, and the next request starts a new one.
    started.onerror = (event) => {
        event.preventDefault();
        for (const request of pending.values()) request.reject(new Error(event.message || 'The renderer stopped'));
        pending.clear();
        started.terminate();
        if (worker === started) worker = undefined;
    };
    return started;
}

/** Renders a document's Markdown off the main thread. */
export function renderInWorker(source: string): Promise<RenderResult> {
    worker ??= start();
    const id = nextId++;
    const promise = new Promise<RenderResult>((resolve, reject) => pending.set(id, { resolve, reject }));
    worker.postMessage({ id, source } satisfies RenderRequest);
    return promise;
}
