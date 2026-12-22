import { render } from '@arkdo/render';
import '@arkdo/render/document.css';
import { afterEach, expect, test } from 'vitest';
import '../theme.css';
import { markWide, unmarkWide } from './wide.ts';

let host: HTMLElement | undefined;

afterEach(() => host?.remove());

async function show(markdown: string, width: number): Promise<HTMLElement> {
    host = document.createElement('article');
    host.className = 'arkdo-document';
    host.style.width = `${width}px`;
    host.innerHTML = (await render(markdown)).html;
    document.body.append(host);
    return host;
}

const wide = 'word '.repeat(80).trim();

test('VIEW-2.4 a wide table or code block scrolls within itself, and the document never scrolls sideways', async () => {
    const table = `| ${Array.from({ length: 12 }, (_, i) => `column ${i}`).join(' | ')} |\n|${'---|'.repeat(12)}\n| ${'x | '.repeat(12)}`;
    const article = await show(`${table}\n\n\`\`\`\n${wide.replaceAll(' ', '_')}\n\`\`\`\n\n${wide}`, 400);

    expect(article.scrollWidth).toBeLessThanOrEqual(article.clientWidth);
    for (const selector of ['table', 'pre']) {
        const block = article.querySelector<HTMLElement>(selector);
        expect(block?.clientWidth).toBeLessThanOrEqual(400);
        expect(block?.scrollWidth).toBeGreaterThan(400);
    }
});

const longText = String.raw`\text{${'words that never wrap '.repeat(12)}}`;

test('VIEW-2.4 wide math scrolls within itself, on one line, on lines of its own or in a sentence', async () => {
    for (const [markdown, selector] of [
        [`$$${longText}$$`, '.katex-display'],
        [`Before $$${longText}$$ after.`, '.katex-display'],
        [`$$\n${longText}\n$$`, '.katex-display'],
        [`Some $x$ and $${longText}$ in a sentence.`, '.katex[data-wide]'],
        [`- An item\n\n  > Quoted $${longText}$.`, '.katex[data-wide]'],
    ] as const) {
        const article = await show(markdown, 400);
        const before = article.innerHTML;
        markWide(article);
        expect(article.scrollWidth, markdown).toBeLessThanOrEqual(article.clientWidth);
        const wide = [...article.querySelectorAll<HTMLElement>(selector)];
        expect(wide, markdown).toHaveLength(1);
        expect(wide[0]?.scrollWidth, markdown).toBeGreaterThan(400);
        // It's a stop for Tab with a name (APP-3.2, APP-9.2), and a patch sees none of the marks.
        expect([wide[0]?.tabIndex, wide[0]?.getAttribute('aria-label')], markdown).toEqual([0, 'Math']);
        unmarkWide(article);
        expect(article.innerHTML, markdown).toBe(before);
        article.remove();
    }
});

test('VIEW-2.4 inline math that fits or can wrap isn’t marked, and one marked is let go when there’s room', async () => {
    const article = await show(`$x^2$ and $${'a + b + '.repeat(40)}c$ and $${longText}$.`, 400);
    const marked = () => [...article.querySelectorAll('.katex')].map((math) => math.hasAttribute('data-wide'));
    markWide(article);
    expect(marked()).toEqual([false, false, true]);
    markWide(article);
    expect(marked()).toEqual([false, false, true]);
    article.style.width = '4000px';
    markWide(article);
    expect(marked()).toEqual([false, false, false]);
    expect(article.querySelector('[tabindex], [role="group"]')).toBeNull();
});

/** The space between the bottom of one element and the top of another. */
function gap(article: HTMLElement, above: string, below: string): number {
    const box = (selector: string) => article.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
    return box(below).top - box(above).bottom;
}

test('VIEW-2.1 a nested list, a table cell and the footnotes are spaced as on GitHub', async () => {
    const list = await show('1. one\n   - nested\n2. two', 600);
    expect(gap(list, 'ul', 'ol > li + li')).toBe(4);
    host?.remove();

    const cell = await show('<table><tr><td><p>text</p></td></tr></table>', 600);
    expect(getComputedStyle(cell.querySelector('td p') ?? cell).marginBottom).toBe('0px');
    host?.remove();

    const notes = await show('text[^1]\n\n[^1]: note', 600);
    const section = notes.querySelector('.footnotes')?.getBoundingClientRect() ?? new DOMRect();
    const note = notes.querySelector('.footnotes p')?.getBoundingClientRect() ?? new DOMRect();
    expect(note.top - section.top).toBe(17);
});

test("VIEW-2.1 code in a heading is the heading's size, and a rule is 1 px", async () => {
    const article = await show('## `code`\n\n***\n\ntext', 600);
    const size = (selector: string) => getComputedStyle(article.querySelector(selector) ?? article).fontSize;
    expect(size('h2 code')).toBe(size('h2'));
    expect(article.querySelector('hr')?.getBoundingClientRect().height).toBe(1);
});

test('VIEW-1.8 an image wider than the document keeps its proportions when its height is set', async () => {
    const article = await show('<img src="wide.png" width="1000" height="100">', 500);
    const image = article.querySelector('img');
    if (!image) throw new Error('No image');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="100"/>';
    image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    await image.decode();
    const { width, height } = image.getBoundingClientRect();
    expect([width, height]).toEqual([500, 50]);
});
