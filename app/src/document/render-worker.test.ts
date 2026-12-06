import { render } from '@arkdo/render';
import { expect, test } from 'vitest';
import { renderInWorker } from './render-client.ts';

test('the renderer runs in a Web Worker, with code highlighting and math, and renders as it does in the page', async () => {
    const markdown = '# Title\n\n```js\nconst a = 1;\n```\n\nInline $x^2$.\n\n$$\n\frac{1}{2}\n$$\n';
    const result = await renderInWorker(markdown);
    expect(result.html).toContain('<span class="pl-k">const</span>');
    expect(result.html).toContain('class="katex"');
    expect(result).toEqual(await render(markdown));
});

test('answers each request with its own document, however many are in flight', async () => {
    const results = await Promise.all(['# One', '# Two', '# Three'].map((source) => renderInWorker(source)));
    expect(results.map((result) => /<h1[^>]*>(.*?)<\/h1>/.exec(result.html)?.[1])).toEqual(['One', 'Two', 'Three']);
});
