import { render as renderMarkdown } from '@arkdo/render';
import { tick } from 'svelte';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import '../theme.css';
import { OpenDocument } from '../lib/window-state.svelte.ts';
import DocumentView from './DocumentView.svelte';

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

function paragraphs(from: number, to: number): string {
    return Array.from({ length: to - from + 1 }, (_, i) => `Paragraph ${from + i}. ${'Some words. '.repeat(12)}`).join(
        '\n\n',
    );
}

async function show(markdown: string): Promise<{ open: OpenDocument; scroller: HTMLElement }> {
    const open = new OpenDocument('C:\\docs\\a.md');
    open.shown = { kind: 'rendered', html: (await renderMarkdown(markdown)).html };
    const screen = await render(DocumentView, { document: open, onclose: () => undefined });
    screen.container.style.height = '400px';
    screen.container.style.width = '600px';
    await tick();
    const scroller = screen.container.querySelector<HTMLElement>('.scroller');
    if (!scroller) throw new Error('no scrolling area');
    return { open, scroller };
}

async function reload(open: OpenDocument, markdown: string): Promise<void> {
    open.shown = { kind: 'rendered', html: (await renderMarkdown(markdown)).html };
    await tick();
}

function topOf(scroller: HTMLElement, text: string): number {
    const block = [...scroller.querySelectorAll('p')].find((p) => p.textContent.startsWith(text));
    if (!block) throw new Error(`no paragraph ${text}`);
    return block.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
}

/** Scrolling is in whole pixels in some engines, so a place comes back to within a pixel. */
function expectNear(actual: number, expected: number): void {
    expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1);
}

function scrollTo(scroller: HTMLElement, text: string, offset: number): void {
    scroller.scrollTop += topOf(scroller, text) - offset;
}

test('VIEW-5.2 the text at the top stays there when content above it grows', async () => {
    const { open, scroller } = await show(paragraphs(1, 30));
    scrollTo(scroller, 'Paragraph 12.', -20);
    await reload(open, `# Added above\n\n${paragraphs(100, 105)}\n\n${paragraphs(1, 30)}`);
    expectNear(topOf(scroller, 'Paragraph 12.'), -20);
});

test('VIEW-5.2 the text at the top stays there when content above it shrinks', async () => {
    const { open, scroller } = await show(paragraphs(1, 30));
    scrollTo(scroller, 'Paragraph 20.', 10);
    await reload(open, paragraphs(15, 30));
    expectNear(topOf(scroller, 'Paragraph 20.'), 10);
});

test('VIEW-5.2 when the text at the top was edited, the block nearest its place takes it', async () => {
    const { open, scroller } = await show(paragraphs(1, 30));
    scrollTo(scroller, 'Paragraph 12.', 0);
    await reload(open, paragraphs(1, 30).replace('Paragraph 12.', 'Paragraph twelve, edited.'));
    expectNear(topOf(scroller, 'Paragraph twelve, edited.'), 0);
});

test('VIEW-5.2 a document read from the very top stays at the top', async () => {
    const { open, scroller } = await show(paragraphs(1, 30));
    await reload(open, `# New heading\n\n${paragraphs(1, 30)}`);
    expect(scroller.scrollTop).toBe(0);
});

test('VIEW-5.3 a reload leaves the blocks that didn’t change as they were', async () => {
    const { open, scroller } = await show(paragraphs(1, 5));
    const before = [...scroller.querySelectorAll('p')];
    await reload(open, paragraphs(1, 5).replace('Paragraph 3.', 'Paragraph three.'));
    const after = [...scroller.querySelectorAll('p')];
    expect(after[0]).toBe(before[0]);
    expect(after[4]).toBe(before[4]);
    expect(after[2]?.textContent).toMatch(/^Paragraph three\./);
});

test('VIEW-1.4 a code block’s Copy button copies its code', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const { scroller } = await show('```js\nconst a = 1;\n```\n');
    scroller.querySelector<HTMLButtonElement>('.arkdo-copy')?.click();
    expect(writeText).toHaveBeenCalledWith('const a = 1;\n');
});
