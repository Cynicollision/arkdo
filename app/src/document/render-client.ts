/**
 * Renders Markdown in Web Workers, so rendering never holds up the window (02-architecture.md, How a document is
 * shown).
 *
 * - Each worker renders one document at a time, and each render has a time limit. A render past its limit, or a
 *   worker that dies, fails that render (APP-4.2): the worker is ended, and the next render starts a new one.
 * - A render a newer one of the same document replaces is dropped while it waits, so quick saves never build a
 *   backlog. One already running finishes, and its result is ignored, since ending it would also lose the code
 *   languages its worker has loaded.
 * - **Render Anyway** on a file over the limit (VIEW-7.4) renders in a worker of its own, with a longer limit, so it
 *   never holds up another tab's render.
 */
import type { RenderResult } from '@arkdo/render';

export interface RenderRequest {
    id: number;
    source: string;
}

export type RenderResponse = { id: number; result: RenderResult } | { id: number; error: string };

/** How long a render may take, in milliseconds: one of a file over the limit, by Render Anyway, may take longer. */
export interface RenderLimits {
    ordinary: number;
    large: number;
}

export const RENDER_TIME_LIMITS: RenderLimits = { ordinary: 10_000, large: 120_000 };

export interface RenderOptions {
    /** What's rendered, so a newer render of it replaces one still waiting. */
    document?: object;
    /** A file over the limit, rendered by Render Anyway (VIEW-7.4). */
    large?: boolean;
}

/** A render a newer one of the same document replaced before it started. */
export class RenderReplaced extends Error {
    constructor() {
        super('A newer render replaced this one');
        this.name = 'RenderReplaced';
    }
}

/** The part of a Worker the renderer uses, so tests can stand in for one. */
export interface RenderWorker {
    onmessage: ((event: MessageEvent<RenderResponse>) => void) | null;
    onerror: ((event: ErrorEvent) => void) | null;
    postMessage(request: RenderRequest): void;
    terminate(): void;
}

interface Job {
    id: number;
    source: string;
    document: object | undefined;
    resolve: (result: RenderResult) => void;
    reject: (error: Error) => void;
}

/** One worker, rendering what it's given in turn. */
class Lane {
    readonly #make: () => RenderWorker;
    readonly #limit: number;
    #worker: RenderWorker | undefined;
    #waiting: Job[] = [];
    #running: { job: Job; timer: ReturnType<typeof setTimeout> } | undefined;

    constructor(make: () => RenderWorker, limit: number) {
        this.#make = make;
        this.#limit = limit;
    }

    add(job: Job): void {
        this.#waiting.push(job);
        this.#next();
    }

    /** Drops a document's render still waiting, which a newer one replaces. */
    drop(document: object): void {
        this.#waiting = this.#waiting.filter((job) => {
            if (job.document !== document) return true;
            job.reject(new RenderReplaced());
            return false;
        });
    }

    #next(): void {
        if (this.#running) return;
        const job = this.#waiting.shift();
        if (!job) return;
        try {
            this.#worker ??= this.#start();
            this.#worker.postMessage({ id: job.id, source: job.source });
        } catch (error) {
            // A worker that can't be made, or sent the render, fails it, and the next render tries a new one.
            this.#worker?.terminate();
            this.#worker = undefined;
            job.reject(error instanceof Error ? error : new Error(String(error)));
            this.#next();
            return;
        }
        const seconds = this.#limit / 1000;
        const timer = setTimeout(
            () => this.#stop(new Error(`Rendering took longer than ${seconds} seconds, so it was stopped.`)),
            this.#limit,
        );
        this.#running = { job, timer };
    }

    #start(): RenderWorker {
        const worker = this.#make();
        worker.onmessage = (event) => {
            const running = this.#running;
            if (worker !== this.#worker || running?.job.id !== event.data.id) return;
            clearTimeout(running.timer);
            this.#running = undefined;
            if ('result' in event.data) running.job.resolve(event.data.result);
            else running.job.reject(new Error(event.data.error));
            this.#next();
        };
        // A worker that fails to load or dies fails what it was rendering, and the next render starts a new one.
        worker.onerror = (event) => {
            event.preventDefault();
            if (worker === this.#worker) this.#stop(new Error(event.message || 'The renderer stopped.'));
        };
        return worker;
    }

    /** Ends the worker, failing the render it was running, and starts the next render on a new one. */
    #stop(error: Error): void {
        const running = this.#running;
        this.#worker?.terminate();
        this.#worker = undefined;
        this.#running = undefined;
        if (running) {
            clearTimeout(running.timer);
            running.job.reject(error);
        }
        this.#next();
    }
}

export interface Renderer {
    render(source: string, options?: RenderOptions): Promise<RenderResult>;
}

/** A renderer whose workers `make` starts, with these time limits. */
export function createRenderer(make: () => RenderWorker, limits: RenderLimits = RENDER_TIME_LIMITS): Renderer {
    const ordinary = new Lane(make, limits.ordinary);
    const large = new Lane(make, limits.large);
    let nextId = 0;
    return {
        render(source, { document, large: isLarge = false } = {}) {
            if (document) {
                ordinary.drop(document);
                large.drop(document);
            }
            return new Promise<RenderResult>((resolve, reject) =>
                (isLarge ? large : ordinary).add({ id: nextId++, source, document, resolve, reject }),
            );
        },
    };
}

/** The renderer in workers of `render-worker.ts`, each made the first time it's needed. */
const renderer = createRenderer(
    () => new Worker(new URL('./render-worker.ts', import.meta.url), { type: 'module' }) as unknown as RenderWorker,
);

/** Renders a document's Markdown off the main thread. */
export function renderInWorker(source: string, options?: RenderOptions): Promise<RenderResult> {
    return renderer.render(source, options);
}
