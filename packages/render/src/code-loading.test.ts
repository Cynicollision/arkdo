import { createHighlighterCore } from 'shiki/core';
import { describe, expect, test, vi } from 'vitest';
import { render } from './index.ts';

// The highlighter is made once per module, so these run in their own file, in order: the first render here is the
// first time the highlighter is asked for.
vi.mock('shiki/core', async (importOriginal) => {
    const actual = await importOriginal<typeof import('shiki/core')>();
    return { ...actual, createHighlighterCore: vi.fn(actual.createHighlighterCore) };
});

// The first render of a Markdown block loads about 60 grammars, which takes well under a second on an idle machine
// and far longer on a busy one.
describe('VIEW-1.4 loading code highlighting', { timeout: 60_000 }, () => {
    test('a highlighter that fails to start leaves code plain, and the next render tries again', async () => {
        vi.mocked(createHighlighterCore).mockRejectedValueOnce(new Error('The theme failed to load'));
        const failed = await render('```js\nconst a = 1;\n```');
        expect(failed.html).toContain('<code class="language-js">const a = 1;\n</code>');
        const next = await render('```js\nconst a = 1;\n```');
        expect(next.html).toContain('<span class="pl-k">const</span>');
    });

    test('renders at once that need the same language both wait for it to load', async () => {
        // The worker renders the next request while one is still loading languages.
        const document = '```haskell\nmain = putStrLn "hi"\n```';
        const [first, second] = await Promise.all([render(document), render(document)]);
        expect(first.html).toContain('<span class=');
        expect(second.html).toBe(first.html);
    });

    test('VIEW-5.3 the same document renders the same, whatever was rendered before it', async () => {
        // Markdown highlights code fenced inside it only in a language that's loaded.
        const document = '```markdown\n~~~python\ndef f(): pass\n~~~\n```';
        const first = await render(document);
        expect(first.html).toContain('<span class="pl-k">def</span>');
        await render('```python\nx = 1\n```');
        expect((await render(document)).html).toBe(first.html);
    });
});
