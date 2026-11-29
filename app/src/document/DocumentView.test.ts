import { render as renderMarkdown } from '@arkdo/render';
import { tick } from 'svelte';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import '../theme.css';
import type { WebImages, Width } from '../lib/core.ts';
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
    hovered: (string | undefined)[];
    menus: { link: string | undefined; selection: boolean }[];
    /** Changes the zoom and width, as the View menu does. */
    view: (change: { zoom?: number; width?: Width }) => Promise<void>;
}

/** Shows the renderer's HTML as it comes, without settling its images, which `images.test.ts` covers. */
async function show(
    markdown: string,
    settings = new Settings(),
    { zoom = 100, width = '80' }: { zoom?: number; width?: Width } = {},
): Promise<Shown> {
    const open = new OpenDocument('C:\\docs\\a.md', settings);
    open.shown = { kind: 'rendered', ...(await renderMarkdown(markdown)) };
    const followed: Target[] = [];
    const chosen: WebImages[] = [];
    const hovered: (string | undefined)[] = [];
    const menus: { link: string | undefined; selection: boolean }[] = [];
    const props = {
        document: open,
        zoom,
        width,
        onclose: () => undefined,
        onfollow: (target: Target) => followed.push(target),
        onwebimages: (value: WebImages) => chosen.push(value),
        onhover: (address: string | undefined) => hovered.push(address),
        oncontextmenu: (menu: { link: string | undefined; selection: boolean }) => menus.push(menu),
    };
    const screen = await render(DocumentView, props);
    const view = async (change: { zoom?: number; width?: Width }) => {
        await screen.rerender({ ...props, ...change });
        await tick();
    };
    screen.container.style.height = '400px';
    screen.container.style.width = '600px';
    await tick();
    const scroller = screen.container.querySelector<HTMLElement>('.scroller');
    if (!scroller) throw new Error('no scrolling area');
    return { open, scroller, container: screen.container, followed, chosen, hovered, menus, view };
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

function column(container: HTMLElement): HTMLElement {
    const found = container.querySelector<HTMLElement>('.column');
    if (!found) throw new Error('no column');
    return found;
}

test('VIEW-2.2 the column is its share of the area, and Full is the whole area', async () => {
    const { container, view } = await show('# Width\n\nSome text.');
    const area = container.querySelector<HTMLElement>('.scroller')?.clientWidth ?? 0;
    const outer = () => column(container).getBoundingClientRect().width;
    expect(outer()).toBeCloseTo(area * 0.8, 0);
    await view({ width: '50' });
    expect(outer()).toBeCloseTo(area * 0.5, 0);
    await view({ width: 'full' });
    expect(outer()).toBeCloseTo(area, 0);
});

test('VIEW-2.2 the text is never wider than 980 px at 100% zoom, and the cap grows with the zoom', async () => {
    const { container, view } = await show('# Wide\n\nSome text.');
    container.style.width = '3000px';
    await tick();
    const text = () => column(container).clientWidth - 2 * 32;
    expect(text()).toBeCloseTo(980, 0);
    await view({ zoom: 150 });
    expect(text()).toBeCloseTo(1470, 0);
});

test('VIEW-6.3 the zoom applies to the document', async () => {
    const { container, view } = await show('# Zoomed\n\nSome text.');
    const heading = () => container.querySelector('h1')?.getBoundingClientRect().height ?? 0;
    const before = heading();
    await view({ zoom: 200 });
    expect(heading()).toBeCloseTo(before * 2, 0);
});

test('APP-2.4 hovering a link says where it goes, and leaving it says so too', async () => {
    const { scroller, hovered } = await show('[Setup](../setup.md#install) and [web](https://example.com/)');
    const link = [...scroller.querySelectorAll('a')].find((a) => a.textContent === 'Setup');
    link?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    scroller.querySelector('p')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    expect(hovered).toEqual(['C:\\setup.md#install', undefined]);
});

test('VIEW-6.4 right-clicking says whether it was on a link and whether text is selected', async () => {
    const { scroller, menus } = await show('Some [text](https://example.com/) here.');
    const link = scroller.querySelector('a');
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    link?.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    window.getSelection()?.selectAllChildren(scroller.querySelector('p') ?? scroller);
    scroller.querySelector('p')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(menus).toEqual([
        { link: 'https://example.com/', selection: false },
        { link: undefined, selection: true },
    ]);
});

test('VIEW-6.3 a block partway read keeps the same share of it read when the zoom changes', async () => {
    const long = `Start of the long one. ${'More words in the same paragraph. '.repeat(200)}`;
    const { scroller, view } = await show(`${paragraphs(1, 3)}\n\n${long}\n\n${paragraphs(4, 8)}`, undefined, {
        zoom: 200,
    });
    const block = () => {
        const found = [...scroller.querySelectorAll('p')].find((p) => p.textContent.startsWith('Start of the long'));
        if (!found) throw new Error('no long paragraph');
        return found.getBoundingClientRect();
    };
    const share = () => (scroller.getBoundingClientRect().top - block().top) / block().height;
    scroller.scrollTop += block().top - scroller.getBoundingClientRect().top + block().height * 0.6;
    const before = share();
    expect(before).toBeCloseTo(0.6, 1);
    await view({ zoom: 100 });
    expect(share()).toBeCloseTo(before, 1);
    await view({ width: 'full' });
    expect(share()).toBeCloseTo(before, 1);
});

test('VIEW-6.4 right-clicking the margin beside or below a short document opens the document’s menu', async () => {
    const { container, scroller, menus } = await show('A short document.');
    container.style.width = '1600px';
    await tick();
    const margin = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    scroller.dispatchEvent(margin);
    expect(margin.defaultPrevented).toBe(true);
    expect(menus).toEqual([{ link: undefined, selection: false }]);
});
