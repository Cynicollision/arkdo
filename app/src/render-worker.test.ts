import { render, type RenderResult } from '@arkdo/render';
import { expect, test } from 'vitest';

test('the renderer runs in a Web Worker, with code highlighting and math, and renders as it does in the page', async () => {
    const markdown = '# Title\n\n```js\nconst a = 1;\n```\n\nInline $x^2$.\n\n$$\n\\frac{1}{2}\n$$\n';
    const worker = new Worker(new URL('./render-worker.test-worker.ts', import.meta.url), { type: 'module' });
    try {
        const result = await new Promise<RenderResult>((resolve, reject) => {
            worker.onmessage = (event: MessageEvent<RenderResult>) => resolve(event.data);
            worker.onerror = (event) => reject(new Error(event.message));
            worker.postMessage(markdown);
        });
        expect(result.html).toContain('<span class="pl-k">const</span>');
        expect(result.html).toContain('class="katex"');
        expect(result).toEqual(await render(markdown));
    } finally {
        worker.terminate();
    }
});
