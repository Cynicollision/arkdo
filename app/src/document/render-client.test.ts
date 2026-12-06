import type { RenderResult } from '@arkdo/render';
import { expect, test } from 'vitest';
import {
    createRenderer,
    RenderReplaced,
    type RenderRequest,
    type RenderResponse,
    type RenderWorker,
} from './render-client.ts';

/** A worker that answers only when the test says, and can die. */
class FakeWorker implements RenderWorker {
    onmessage: ((event: MessageEvent<RenderResponse>) => void) | null = null;
    onerror: ((event: ErrorEvent) => void) | null = null;
    requests: RenderRequest[] = [];
    terminated = false;

    postMessage(request: RenderRequest): void {
        this.requests.push(request);
    }

    terminate(): void {
        this.terminated = true;
    }

    /** Answers the last request with its source as the HTML. */
    answer(): void {
        const request = this.requests.at(-1);
        if (!request) throw new Error('Nothing to answer');
        const result: RenderResult = { html: request.source, hasWebImages: false };
        this.onmessage?.({ data: { id: request.id, result } } as MessageEvent<RenderResponse>);
    }

    die(): void {
        this.onerror?.({ message: 'The worker died', preventDefault: () => undefined } as ErrorEvent);
    }
}

/** `failing` says which workers, counting from 0, can't be made. */
function setUp(limits = { ordinary: 1000, large: 5000 }, failing: number[] = []) {
    const workers: FakeWorker[] = [];
    let made = 0;
    const renderer = createRenderer(() => {
        if (failing.includes(made++)) throw new Error('No worker');
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
    }, limits);
    return { renderer, workers };
}

const html = (promise: Promise<RenderResult>) => promise.then((result) => result.html);

test('a worker renders one document at a time, in turn', async () => {
    const { renderer, workers } = setUp();
    const [one, two] = [renderer.render('one'), renderer.render('two')];
    expect(workers).toHaveLength(1);
    expect(workers[0]?.requests.map((request) => request.source)).toEqual(['one']);
    workers[0]?.answer();
    await expect(html(one)).resolves.toBe('one');
    expect(workers[0]?.requests.map((request) => request.source)).toEqual(['one', 'two']);
    workers[0]?.answer();
    await expect(html(two)).resolves.toBe('two');
});

test('APP-4.2 a render past its time limit fails, and the next render runs in a new worker', async () => {
    const { renderer, workers } = setUp({ ordinary: 50, large: 5000 });
    const [hung, next] = [renderer.render('hung'), renderer.render('next')];
    await expect(hung).rejects.toThrow('Rendering took longer than 0.05 seconds, so it was stopped.');
    expect(workers[0]?.terminated).toBe(true);
    expect(workers[1]?.requests.map((request) => request.source)).toEqual(['next']);
    workers[1]?.answer();
    await expect(html(next)).resolves.toBe('next');
});

test('APP-4.2 a worker that dies fails only what it was rendering, and the next render runs in a new one', async () => {
    const { renderer, workers } = setUp();
    const [dying, next] = [renderer.render('dying'), renderer.render('next')];
    workers[0]?.die();
    await expect(dying).rejects.toThrow('The worker died');
    expect(workers[0]?.terminated).toBe(true);
    workers[1]?.answer();
    await expect(html(next)).resolves.toBe('next');
    // A late answer from the worker that died is ignored.
    workers[0]?.answer();
    const later = renderer.render('later');
    workers[1]?.answer();
    await expect(html(later)).resolves.toBe('later');
});

test('a render still waiting is dropped when a newer one of the same document replaces it', async () => {
    const { renderer, workers } = setUp();
    const [document, other] = [{}, {}];
    const running = renderer.render('running', { document });
    const waiting = renderer.render('waiting', { document });
    const others = renderer.render('other', { document: other });
    const newest = renderer.render('newest', { document });
    await expect(waiting).rejects.toBeInstanceOf(RenderReplaced);
    // The render already running finishes, and the others wait their turn.
    workers[0]?.answer();
    await expect(html(running)).resolves.toBe('running');
    workers[0]?.answer();
    await expect(html(others)).resolves.toBe('other');
    workers[0]?.answer();
    await expect(html(newest)).resolves.toBe('newest');
    expect(workers[0]?.requests.map((request) => request.source)).toEqual(['running', 'other', 'newest']);
});

test('VIEW-7.4 Render Anyway renders in a worker of its own, with its own time limit, holding up no other render', async () => {
    const { renderer, workers } = setUp({ ordinary: 50, large: 5000 });
    const document = {};
    const large = renderer.render('large', { document, large: true });
    const ordinary = renderer.render('ordinary', { document: {} });
    expect(workers).toHaveLength(2);
    workers[1]?.answer();
    await expect(html(ordinary)).resolves.toBe('ordinary');
    // Past the ordinary limit, it's still rendering.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(workers[0]?.terminated).toBe(false);
    workers[0]?.answer();
    await expect(html(large)).resolves.toBe('large');
});

test('a newer render of a document replaces one waiting in the other worker too', async () => {
    const { renderer, workers } = setUp();
    const document = {};
    const busy = renderer.render('busy', { large: true });
    const waiting = renderer.render('large', { document, large: true });
    const ordinary = renderer.render('ordinary', { document });
    await expect(waiting).rejects.toBeInstanceOf(RenderReplaced);
    workers[1]?.answer();
    await expect(html(ordinary)).resolves.toBe('ordinary');
    // The render running in the other worker isn't dropped.
    workers[0]?.answer();
    await expect(html(busy)).resolves.toBe('busy');
});

test('APP-4.2 a worker that can’t be made fails the render, and the next render tries a new one', async () => {
    const { renderer, workers } = setUp(undefined, [1]);
    const [dying, failed, next] = [renderer.render('dying'), renderer.render('failed'), renderer.render('next')];
    // The worker dies, and the one made for the next render can't be.
    workers[0]?.die();
    await expect(dying).rejects.toThrow('The worker died');
    await expect(failed).rejects.toThrow('No worker');
    expect(workers[1]?.requests.map((request) => request.source)).toEqual(['next']);
    workers[1]?.answer();
    await expect(html(next)).resolves.toBe('next');
});
