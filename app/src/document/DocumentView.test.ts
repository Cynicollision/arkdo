import { render as renderMarkdown } from '@arkdo/render';
import { tick } from 'svelte';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import '../theme.css';
import type { WebImages } from '../lib/core.ts';
import { Settings } from '../lib/settings.svelte.ts';
import { OpenDocument } from '../lib/window-state.svelte.ts';
import type { Target } from './addresses.ts';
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

interface Shown {
    open: OpenDocument;
    scroller: HTMLElement;
    container: HTMLElement;
    followed: Target[];
    chosen: WebImages[];
}

/** Shows the renderer's HTML as it comes, without settling its images, which `images.test.ts` covers. */
async function show(markdown: string, settings = new Settings()): Promise<Shown> {
    const open = new OpenDocument('C:\\docs\\a.md', settings);
    open.shown = { kind: 'rendered', ...(await renderMarkdown(markdown)) };
    const followed: Target[] = [];
    const chosen: WebImages[] = [];
    const screen = await render(DocumentView, {
        document: open,
        onclose: () => undefined,
        onfollow: (target) => followed.push(target),
        onwebimages: (value) => chosen.push(value),
    });
    screen.container.style.height = '400px';
    screen.container.style.width = '600px';
    await tick();
    const scroller = screen.container.querySelector<HTMLElement>('.scroller');
    if (!scroller) throw new Error('no scrolling area');
    return { open, scroller, container: screen.container, followed, chosen };
}

async function reload(open: OpenDocument, markdown: string): Promise<void> {
    open.shown = { kind: 'rendered', ...(await renderMarkdown(markdown)) };
    await tick();
}

function clickLink(scroller: HTMLElement, text: string): void {
    const link = [...scroller.querySelectorAll('a')].find((a) => a.textContent === text);
    if (!link) throw new Error(`no link ${text}`);
    link.click();
}

function buttonNamed(container: HTMLElement, label: string): HTMLButtonElement {
    const button = [...container.querySelectorAll('button')].find((b) => b.textContent === label);
    if (!button) throw new Error(`no button ${label}`);
    return button;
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

test('VIEW-5.2 a place in the gap between a list’s items stays with the item below it as items are added above', async () => {
    const items = (from: number, to: number) =>
        Array.from({ length: to - from + 1 }, (_, i) => `- Item ${from + i}. ${'Some words. '.repeat(12)}`).join('\n');
    const { open, scroller } = await show(`# List\n\n${items(1, 40)}\n`);
    const item = (text: string) => [...scroller.querySelectorAll('li')].find((li) => li.textContent.startsWith(text));
    const top = () => (item('Item 20.')?.getBoundingClientRect().top ?? NaN) - scroller.getBoundingClientRect().top;
    // Just above item 20: the top is inside the list, in the gap between items 19 and 20.
    scroller.scrollTop += top() - 2;
    await reload(open, `# List\n\n${items(100, 105)}\n${items(1, 40)}\n`);
    expectNear(top(), 2);
});

test('APP-5.5 clicking a link in the document never navigates the window', async () => {
    const { scroller } = await show('[Away](https://example.com) and [another](other.md)');
    for (const link of scroller.querySelectorAll('a')) {
        const click = new MouseEvent('click', { bubbles: true, cancelable: true });
        link.dispatchEvent(click);
        expect(click.defaultPrevented).toBe(true);
        const middle = new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 });
        link.dispatchEvent(middle);
        expect(middle.defaultPrevented).toBe(true);
    }
    expect(location.href).not.toContain('example.com');
});

test('VIEW-3.2 a #heading link scrolls to that heading, found by the id the renderer gave it', async () => {
    const { scroller } = await show(
        `[Down](#far-below)\n\n${paragraphs(1, 30)}\n\n## Far below\n\n${paragraphs(31, 40)}`,
    );
    clickLink(scroller, 'Down');
    await tick();
    const heading = scroller.querySelector('#user-content-far-below');
    expectNear(heading?.getBoundingClientRect().top ?? NaN, scroller.getBoundingClientRect().top);
});

test('VIEW-3.2 a footnote’s link scrolls to the footnote', async () => {
    const { scroller } = await show(`Said[^1].\n\n${paragraphs(1, 30)}\n\n[^1]: The note.`);
    scroller.querySelector<HTMLAnchorElement>('a[href^="#fn-"]')?.click();
    await tick();
    expect(scroller.scrollTop).toBeGreaterThan(0);
});

test('VIEW-3.1 VIEW-3.3 a link out of the document is followed by the window, resolved against the document', async () => {
    const { scroller, followed } = await show(
        '[Web](https://example.com/a) [Mail](mailto:a@example.com) [Next](next.md#a-heading) [Up](../up.md)',
    );
    for (const text of ['Web', 'Mail', 'Next', 'Up']) clickLink(scroller, text);
    expect(followed).toEqual([
        { kind: 'web', url: 'https://example.com/a' },
        { kind: 'web', url: 'mailto:a@example.com' },
        { kind: 'local', path: 'C:\\docs\\next.md', heading: 'user-content-a-heading' },
        { kind: 'local', path: 'C:\\up.md', heading: undefined },
    ]);
});

test('TAB-5.1 until tabs, a middle click follows a link as a click does', async () => {
    const { scroller, followed } = await show('[Next](next.md)');
    const link = scroller.querySelector('a');
    link?.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
    expect(followed).toEqual([{ kind: 'local', path: 'C:\\docs\\next.md', heading: undefined }]);
});

test('VIEW-4.2 a document with web images asks, with three answers', async () => {
    const { container, open, chosen } = await show('![Web](https://example.com/a.png)');
    expect(container.textContent).toContain('This document has images from the web.');
    buttonNamed(container, 'Always Load').click();
    buttonNamed(container, "Don't Ask Again").click();
    expect(chosen).toEqual(['always', 'never']);
    buttonNamed(container, 'Load Images').click();
    await tick();
    expect(open.loadWebImages).toBe(true);
    expect(container.textContent).not.toContain('This document has images from the web.');
});

test('VIEW-4.5 with Never load, or Always load, no bar asks', async () => {
    for (const webImages of ['never', 'always'] as const) {
        const settings = new Settings();
        settings.webImages = webImages;
        const { container } = await show('![Web](https://example.com/a.png)', settings);
        expect(container.textContent).not.toContain('images from the web');
        cleanup();
    }
});

test('VIEW-4.2 a document without web images doesn’t ask', async () => {
    const { container } = await show('![Local](a.png)');
    expect(container.textContent).not.toContain('images from the web');
});
