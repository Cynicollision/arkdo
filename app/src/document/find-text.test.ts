import { render } from '@arkdo/render';
import { expect, test } from 'vitest';
import { DocumentText, type FindOptions } from './find-text.ts';

const plain: FindOptions = { matchCase: false, wholeWord: false };

async function textOf(markdown: string): Promise<DocumentText> {
    const article = document.createElement('article');
    article.innerHTML = (await render(markdown)).html;
    return new DocumentText(article);
}

async function count(markdown: string, query: string, options: Partial<FindOptions> = {}): Promise<number> {
    return (await textOf(markdown)).matches(query, { ...plain, ...options }).length;
}

test('SRCH-1.5 finds text across bold, links and code, and the range covers it all', async () => {
    const text = await textOf('It is **very** [important](a.md) to `run` it.');
    const [match] = text.matches('very important to run', plain);
    expect(match).toBeDefined();
    const at = match && text.range(match);
    expect(at?.startContainer.textContent).toBe('very');
    expect(at?.endContainer.textContent).toBe('run');
    expect([at?.startOffset, at?.endOffset]).toEqual([0, 3]);
});

test('SRCH-1.5 finds text in tables, code, alerts and collapsed details', async () => {
    expect(await count('| A | B |\n|---|---|\n| needle | x |', 'needle')).toBe(1);
    expect(await count('```js\nconst needle = 1;\n```', 'const needle = 1')).toBe(1);
    expect(await count('> [!NOTE]\n> A needle.', 'needle')).toBe(1);
    expect(await count('<details>\n<summary>S</summary>\n\nA needle.\n\n</details>', 'needle')).toBe(1);
});

test('SRCH-1.5 a match never runs from one block into the next', async () => {
    expect(await count('One\n\ntwo', 'one two')).toBe(0);
    expect(await count('One\n\ntwo', 'onetwo')).toBe(0);
    expect(await count('| one | two |\n|---|---|', 'onetwo')).toBe(0);
    expect(await count('- one\n- two', 'onetwo')).toBe(0);
});

test('SRCH-1.5 a line break in a paragraph is a space, as it shows', async () => {
    expect(await count('one\ntwo', 'one two')).toBe(1);
    expect(await count('one<br>two', 'one two')).toBe(1);
});

test('SRCH-1.5 doesn’t search diagrams, nor find math twice', async () => {
    expect(await count('```mermaid\nflowchart LR\n  needle --> b\n```', 'needle')).toBe(0);
    expect(await count('$\\text{needle}$', 'needle')).toBe(1);
});

// The documents `search.rs`'s tests read too, each beside its passages as the page shows them (05-testing.md).
const documents = import.meta.glob<string>('../../fixtures/passages/*.md', {
    query: '?raw',
    import: 'default',
    eager: true,
});

test('SRCH-2.3 there are documents both searches read', () => {
    expect(Object.keys(documents).length).toBeGreaterThan(0);
});

for (const [path, source] of Object.entries(documents)) {
    test(`SRCH-2.3 ${path.replace(/^.*\//, '')} reads the same to find and to the folder's search`, async () => {
        const passages = (await textOf(source)).text
            .split('\0')
            .map((passage) => passage.trim().replace(/\s+/g, ' '))
            .filter((passage) => passage !== '');
        await expect(passages.join('\n') + '\n').toMatchFileSnapshot(path.replace(/\.md$/, '.txt'));
    });
}

test('SRCH-1.5 footnotes’ marks and the arrows back to them are no part of the text', async () => {
    const text = await textOf('A word[^1], twice[^1].\n\n[^1]: The note.');
    expect(text.matches('word, twice.', plain)).toHaveLength(1);
    expect(text.matches('1', plain)).toHaveLength(0);
    expect(text.matches('↩', plain)).toHaveLength(0);
});

test('SRCH-1.4 Match Case and Whole Word', async () => {
    const markdown = 'Cat cat concatenate café_cat CAT';
    expect(await count(markdown, 'cat')).toBe(5);
    expect(await count(markdown, 'cat', { matchCase: true })).toBe(3);
    expect(await count(markdown, 'cat', { wholeWord: true })).toBe(3);
    expect(await count(markdown, 'cat', { matchCase: true, wholeWord: true })).toBe(1);
    // A letter with an accent is part of the word.
    expect(await count('café', 'caf', { wholeWord: true })).toBe(0);
    // Punctuation at the query's ends is no part of a word, so nothing is asked of what's beside it.
    expect(await count('`npm--install`', '--install', { wholeWord: true })).toBe(1);
});

test('SRCH-1 what’s typed is taken as it is, not as a regular expression', async () => {
    expect(await count('`a.b(c)[d]*` and `axb`', 'a.b(c)[d]*')).toBe(1);
    expect(await count('`C:\\docs/a-b`', 'C:\\docs/a-b')).toBe(1);
    expect(await count('text', '')).toBe(0);
});

test('SRCH-1.5 a line break before any text, or at a block’s start, is no match', async () => {
    const text = await textOf('<br>\n\nHello there');
    for (const match of text.matches(' ', plain)) expect(text.range(match)?.startOffset).toBe(5);
    expect(text.matches(' ', plain)).toHaveLength(1);
    expect(await count('<p>one</p><p><br>two</p>', 'one ')).toBe(0);
});

test('SRCH-1.5 the spaces between blocks, which don’t show, are no match', async () => {
    expect(await count('Hello\n\nWorld\n\n- one\n- two\n\n| a | b |\n|---|---|\n| c | d |', ' ')).toBe(0);
    expect(await count('one **two** *three*', ' ')).toBe(2);
});

test('SRCH-1.6 a place past the end of a text that became shorter stays in it', async () => {
    const text = await textOf('Short.\n\nneedle');
    const node = document.createElement('p');
    expect(text.placeOf(node, 3)).toBeUndefined();
    const [short] = text.matches('Short.', plain);
    const at = text.range(short!)!.startContainer;
    expect(text.placeOf(at, 42)).toBe(short!.end);
});
