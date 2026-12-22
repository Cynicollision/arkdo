import { render } from '@arkdo/render';
import '@arkdo/render/document.css';
import { afterEach, expect, test } from 'vitest';
import '../theme.css';
import { copyWithMath, selectDocument, selectionContents } from './selection.ts';
import { markWide } from './wide.ts';

let host: HTMLElement | undefined;

afterEach(() => {
    host?.remove();
    window.getSelection()?.removeAllRanges();
});

async function show(markdown: string): Promise<HTMLElement> {
    host = document.createElement('article');
    host.className = 'arkdo-document';
    host.style.width = '400px';
    host.innerHTML = (await render(markdown)).html;
    document.body.append(host);
    return host;
}

/** What a copy by the webview, as Ctrl+C's, is given, or nothing if it's left to the webview. */
function copied(): { text: string; html: string } | undefined {
    const event = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
    copyWithMath(event);
    if (!event.defaultPrevented) return undefined;
    return {
        text: event.clipboardData?.getData('text/plain') ?? '',
        html: event.clipboardData?.getData('text/html') ?? '',
    };
}

function select(from: [Node, number], to: [Node, number]): void {
    window.getSelection()?.setBaseAndExtent(...from, ...to);
}

test('VIEW-6.1 math copies as its TeX source with its dollar signs, by Ctrl+C and the menu alike', async () => {
    await show('The area is $x^2$ **here**.');
    selectDocument();
    expect(selectionContents()?.text.trim()).toBe('The area is $x^2$ here.');
    expect(selectionContents()?.html).toBe('<p>The area is $x^2$ <strong>here</strong>.</p>');
    expect(copied()).toEqual(selectionContents());
});

test('VIEW-6.1 display math copies with two dollar signs, a block of it on lines of its own', async () => {
    await show('Before $$a < b$$ after.\n\n$$\n\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned}\n$$\n\nThe end.');
    selectDocument();
    const { text, html } = selectionContents() ?? { text: '', html: '' };
    expect(text).toContain('Before $$a < b$$ after.');
    expect(text).toMatch(/after\.\n+\$\$\n\\begin\{aligned\}\na &= b \\\\\nc &= d\n\\end\{aligned\}\n\$\$\n+The end\./);
    expect(html).toContain('Before $$a &lt; b$$ after.');
    expect(html).not.toMatch(/katex|<math/);
});

test('VIEW-6.1 selecting part of an expression copies the whole of it, and only touching one copies none', async () => {
    const article = await show('Before $x+y$ after.\n\n$$\nz\n$$');
    const [paragraph, block] = [...article.children];
    const drawn = paragraph?.querySelector('.katex-html .mord')?.firstChild;
    const [before, after] = [paragraph?.firstChild, paragraph?.lastChild];
    const hidden = document.createTreeWalker(block ?? article, NodeFilter.SHOW_TEXT).nextNode();
    if (!drawn || !before || !after || !hidden) throw new Error('nothing to select');
    select([drawn, 0], [drawn, 1]);
    expect(selectionContents()?.text.trim()).toBe('$x+y$');
    expect(copied()).toEqual(selectionContents());
    select([before, 3], [drawn, 1]);
    expect(selectionContents()?.text.trim()).toBe('ore $x+y$');
    // To the left edge of the drawing, which the hidden MathML comes before.
    select([before, 0], [drawn, 0]);
    expect(copied()?.text.trim()).toBe('Before');
    expect(copied()).toEqual(selectionContents());
    // As three clicks on the paragraph may leave it.
    select([after, 0], [hidden, 0]);
    expect(copied()?.text.trim()).toBe('after.');
    expect(copied()?.html).not.toMatch(/\$|katex/);
});

test('VIEW-6.1 a selection without math is the webview’s own to copy', async () => {
    const article = await show('No math here.\n\nSome $x$.');
    window.getSelection()?.selectAllChildren(article.firstElementChild ?? article);
    expect(copied()).toBeUndefined();
});

test('VIEW-6.1 what the app adds to a document isn’t copied: its buttons, stops for Tab and names', async () => {
    const article = await show(`\`\`\`\n${'wide '.repeat(80)}\n\`\`\`\n\n| ${'wide'.repeat(80)} |\n|---|\n\nText.`);
    const diagram = document.createElement('div');
    diagram.innerHTML = '<button class="arkdo-expand" aria-label="Expand diagram"></button>';
    article.append(diagram);
    markWide(article);
    expect(article.querySelectorAll('[tabindex]')).toHaveLength(2);
    selectDocument();
    expect(selectionContents()?.html).not.toMatch(/<button|tabindex|role=|aria-label|data-line/);
    // The document keeps them.
    expect(article.querySelectorAll('[tabindex]')).toHaveLength(2);
});
