import { render as renderMarkdown } from '@arkdo/render';
import { tick } from 'svelte';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-svelte';
import '../theme.css';
import type { WebImages, Width } from '../lib/core.ts';
import { Settings } from '../lib/settings.svelte.ts';
import { OpenDocument, type Reader } from '../lib/window-state.svelte.ts';
import type { Target } from './addresses.ts';
import { fakeDiagramsAsked, fakeDiagramsOpened, installFakeCore, setFakeDiagrams } from '../fake/fake-core.ts';
import { DIAGRAM_TIME_LIMITS, drawDiagram, type DiagramTheme } from './diagrams.ts';
import DocumentView from './DocumentView.svelte';
import { capturePlace, PLACE_TEXT, placeText, type Place } from './place.ts';

const timeLimits = { ...DIAGRAM_TIME_LIMITS };

beforeEach(() => {
    // Diagrams are drawn in the diagrams window, which the fake core stands in for (DIAG-1.8).
    installFakeCore();
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Object.assign(DIAGRAM_TIME_LIMITS, timeLimits);
});

function paragraphs(from: number, to: number): string {
    return Array.from({ length: to - from + 1 }, (_, i) => `Paragraph ${from + i}. ${'Some words. '.repeat(12)}`).join(
        '\n\n',
    );
}

type Menu = { link: string | undefined; selection: boolean; diagram: string | undefined };

interface Shown {
    open: OpenDocument;
    scroller: HTMLElement;
    container: HTMLElement;
    followed: Target[];
    chosen: WebImages[];
    hovered: (string | undefined)[];
    menus: Menu[];
    copied: string[];
    /** Changes the zoom, width and theme, as the View menu does. */
    view: (change: { zoom?: number; width?: Width; theme?: DiagramTheme }) => Promise<void>;
}

/** Shows the renderer's HTML as it comes, without settling its images, which `images.test.ts` covers. */
async function show(
    markdown: string,
    settings = new Settings(),
    { zoom = 100, width = '80', theme = 'light' }: { zoom?: number; width?: Width; theme?: DiagramTheme } = {},
    place?: Place,
): Promise<Shown> {
    const open = new OpenDocument('C:\\docs\\a.md', settings);
    open.shown = { kind: 'rendered', ...(await renderMarkdown(markdown)) };
    const followed: Target[] = [];
    const chosen: WebImages[] = [];
    const hovered: (string | undefined)[] = [];
    const menus: Menu[] = [];
    const copied: string[] = [];
    const props = {
        document: open,
        place,
        zoom,
        width,
        theme,
        onclose: () => undefined,
        onfollow: (target: Target) => followed.push(target),
        // The window adds the heading to its history, then asks the document to scroll there (TAB-5.2).
        onheading: (id: string | undefined) => open.goToHeading(id),
        onwebimages: (value: WebImages) => chosen.push(value),
        onreveal: () => undefined,
        oncopycode: (code: string) => copied.push(code),
        onhover: (address: string | undefined) => hovered.push(address),
        oncontextmenu: (menu: Menu) => menus.push(menu),
    };
    // Sized first, since a view given a place goes there as it's first shown.
    const sized = document.createElement('div');
    sized.style.height = '400px';
    sized.style.width = '600px';
    document.body.append(sized);
    onTestFinished(() => sized.remove());
    const screen = await render(DocumentView, { target: sized, props });
    const view = async (change: { zoom?: number; width?: Width; theme?: DiagramTheme }) => {
        await screen.rerender({ ...props, ...change });
        await tick();
    };
    await tick();
    const scroller = screen.container.querySelector<HTMLElement>('.scroller');
    if (!scroller) throw new Error('no scrolling area');
    return { open, scroller, container: screen.container, followed, chosen, hovered, menus, copied, view };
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

test('VIEW-5.2 a block that reads like others keeps its own place, wherever lines are added', async () => {
    const section = (name: string, from: number) => `## ${name}\n\n${paragraphs(from, from + 4)}\n\nExample:\n\nCode.`;
    const markdown = ['One', 'Two', 'Three', 'Four'].map((name, at) => section(name, at * 10)).join('\n\n');
    const { open, scroller } = await show(`${markdown}\n\n${paragraphs(90, 99)}`);
    const examples = () => [...scroller.querySelectorAll('p')].filter((p) => p.textContent === 'Example:');
    const fromTop = (p?: Element) => (p?.getBoundingClientRect().top ?? NaN) - scroller.getBoundingClientRect().top;
    scroller.scrollTop += fromTop(examples()[1]) - 5;
    // As many lines as a section has, so the first section's is where the second's was.
    await reload(open, `${section('Added', 70)}\n\n${markdown}\n\n${paragraphs(90, 99)}`);
    expect(examples()).toHaveLength(5);
    expectNear(fromTop(examples()[2]), 5);
});

test('VIEW-5.2 when the paragraph read is deleted, a footnote defined beside it doesn’t take its place', async () => {
    const markdown = (middle: string) =>
        `${paragraphs(1, 10)} A note[^n].\n\n${middle}\n\n[^n]: The note.\n\n${paragraphs(12, 40)}`;
    const { open, scroller } = await show(markdown(paragraphs(11, 11)));
    scrollTo(scroller, 'Paragraph 11.', 0);
    await reload(open, markdown(''));
    expect(Math.abs(topOf(scroller, 'Paragraph 12.'))).toBeLessThan(200);
});

test('VIEW-5.2 a place in a footnote comes back to it, though the text that reads the same comes first', async () => {
    const note = 'The same words. '.repeat(20).trim();
    const text = `${note}\n\nA note[^n].\n\n[^n]: ${note}\n\n${paragraphs(1, 20)}`;
    const { open, scroller } = await show(text);
    const footnote = () => scroller.querySelector('.footnotes li p')!.getBoundingClientRect().top;
    scroller.scrollTop = 100_000;
    const before = footnote();
    const place = capturePlace(scroller, scroller.querySelector('article') as HTMLElement);
    scroller.scrollTop = 0;
    open.goToPlace(place);
    await tick();
    expectNear(footnote(), before);
});

const folded = (inside: string, open = false) =>
    `<details${open ? ' open' : ''}>\n<summary>More</summary>\n\n${inside}\n\n</details>`;

test('VIEW-5.2 VIEW-5.3 a <details> the reader opened or closed stays so through a reload, with their place', async () => {
    const markdown = `${paragraphs(1, 5)}\n\n${folded(paragraphs(20, 40))}\n\n${folded('Shown.', true)}`;
    const { open, scroller } = await show(markdown);
    const details = () => [...scroller.querySelectorAll('details')].map((each) => each.open);
    const [first, second] = scroller.querySelectorAll('details');
    if (!first || !second) throw new Error('no details');
    first.open = true;
    second.open = false;
    scrollTo(scroller, 'Paragraph 30.', -10);
    await reload(open, `# Added\n\n${markdown}`);
    expect(details()).toEqual([true, false]);
    expectNear(topOf(scroller, 'Paragraph 30.'), -10);
    // An edit inside it, and one that moves it after another, keep it open too.
    await reload(open, `${folded('New.')}\n\n${markdown.replace('Paragraph 25.', 'Edited.')}`);
    expect(details()).toEqual([false, true, false]);
    expectNear(topOf(scroller, 'Paragraph 30.'), -10);
});

test('VIEW-5.3 a <details> whose own open is changed in the document opens or closes', async () => {
    const { open, scroller } = await show(folded('Text.'));
    await reload(open, folded('Text.', true));
    expect(scroller.querySelector('details')?.open).toBe(true);
    await reload(open, folded('Text.'));
    expect(scroller.querySelector('details')?.open).toBe(false);
});

test('VIEW-5.2 a <details> the document closes stays closed, though the reader’s place is in it', async () => {
    const markdown = (open: boolean) =>
        `${paragraphs(1, 10)}\n\n${folded(paragraphs(20, 40), open)}\n\n${paragraphs(41, 60)}`;
    const { open, scroller } = await show(markdown(true));
    scrollTo(scroller, 'Paragraph 30.', -10);
    await reload(open, markdown(false));
    const details = scroller.querySelector('details');
    expect(details?.open).toBe(false);
    // What's left of it on screen takes the place.
    const top = (details?.getBoundingClientRect().top ?? NaN) - scroller.getBoundingClientRect().top;
    expect(Math.abs(top)).toBeLessThan(30);
});

test('VIEW-5.2 deleting the block read opens no <details> that hides one like it', async () => {
    const example = '\n\nExample:\n\n';
    const markdown = (read: string) => `${folded(`Example:`)}\n\n${paragraphs(1, 10)}${read}${paragraphs(11, 40)}`;
    const { open, scroller } = await show(markdown(example));
    const read = [...scroller.querySelectorAll('p')].filter((p) => p.textContent === 'Example:')[1];
    scroller.scrollTop += (read?.getBoundingClientRect().top ?? NaN) - scroller.getBoundingClientRect().top;
    await reload(open, markdown('\n\n'));
    expect(scroller.querySelector('details')?.open).toBe(false);
    expect(Math.abs(topOf(scroller, 'Paragraph 11.'))).toBeLessThan(100);
});

test('VIEW-5.2 the block read keeps the place when it’s edited, though another reads as it did', async () => {
    const markdown = (read: string) =>
        `${paragraphs(1, 10)}\n\n${read}\n\n${paragraphs(11, 30)}\n\nExample:\n\n${paragraphs(31, 40)}`;
    const { open, scroller } = await show(markdown('Example:'));
    scrollTo(scroller, 'Example:', 5);
    const before = topOf(scroller, 'Example:');
    await reload(open, markdown('Worked example:'));
    expectNear(topOf(scroller, 'Worked example:'), before);
});

test('VIEW-5.3 a block added at the top that reads like the first one leaves the first its own element', async () => {
    const first = `${folded('Notes.')}\n\n## One\n\nText.`;
    const { open, scroller } = await show(first);
    const details = scroller.querySelector('details');
    if (!details) throw new Error('no details');
    details.open = true;
    await reload(open, `${folded('Notes.')}\n\n## Zero\n\n${first}`);
    const after = [...scroller.querySelectorAll('details')];
    expect(after[1]).toBe(details);
    expect(after.map((each) => each.open)).toEqual([false, true]);
});

test('TAB-1.3 a place in a <details> the reader opened opens it again', async () => {
    const { open, scroller } = await show(`${paragraphs(1, 5)}\n\n${folded(paragraphs(20, 40))}`);
    const details = scroller.querySelector('details');
    if (!details) throw new Error('no details');
    details.open = true;
    scrollTo(scroller, 'Paragraph 30.', 10);
    const place = capturePlace(scroller, scroller.querySelector('article') as HTMLElement);
    details.open = false;
    open.goToPlace(place);
    await tick();
    expect(details.open).toBe(true);
    expectNear(topOf(scroller, 'Paragraph 30.'), 10);
});

test('TAB-1.3 VIEW-5.2 APP-4.2 a place in a <details> holds as slow images come and a save adds text above', async () => {
    const written = (above: string, image: string) =>
        `${above}${image}\n\n<details>\n<summary>More</summary>\n\n${paragraphs(1, 30)}\n\n</details>\n\n${paragraphs(40, 60)}`;
    const waiting = '<p><span>An image that’s waiting</span></p>';
    const first = await show(written('', waiting));
    first.scroller.querySelector('details')!.open = true;
    scrollTo(first.scroller, 'Paragraph 12.', -20);
    const place = capturePlace(first.scroller, first.scroller.querySelector('article')!);
    cleanup();

    // Shown again, its `<details>` closed, before the core has said what its images are.
    const { open, scroller } = await show(written('', waiting), undefined, {}, place);
    expectNear(topOf(scroller, 'Paragraph 12.'), -20);
    await reload(open, written('', `<p>${'An image that came<br>'.repeat(20)}</p>`));
    expectNear(topOf(scroller, 'Paragraph 12.'), -20);
    await reload(open, written(`# Added\n\n${paragraphs(70, 75)}\n\n`, waiting));
    expectNear(topOf(scroller, 'Paragraph 12.'), -20);
    expect(scroller.querySelector('details')?.open).toBe(true);
});

test('VIEW-5.2 what’s in a closed <details> is never the place', async () => {
    const { scroller } = await show(`${paragraphs(1, 10)}\n\n${folded(paragraphs(50, 80))}\n\n${paragraphs(11, 40)}`);
    scrollTo(scroller, 'Paragraph 14.', -10);
    const place = capturePlace(scroller, scroller.querySelector('article') as HTMLElement);
    expect(place?.text).toMatch(/^Paragraph 14\./);
});

/** Lines of a plain-text document, every tenth of them the same. */
const lines = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) =>
        (from + i) % 10 === 0 ? 'Example:' : `Line ${from + i}. ${'Words. '.repeat(30)}`,
    ).join('\n\n');

async function showPlain(open: OpenDocument, text: string): Promise<void> {
    open.shown = { kind: 'plain', text, reason: 'tooLarge' };
    await tick();
}

/** Where a line of a plain-text document is, from the area's top. */
function lineTop(scroller: HTMLElement, line: string, nth = 0): number {
    const node = scroller.querySelector('pre')?.firstChild;
    if (!(node instanceof Text)) throw new Error('no plain text');
    let start = -1;
    for (let at = 0; at <= nth; at++) start = node.data.indexOf(line, start + 1);
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + 1);
    return range.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
}

test('VIEW-5.2 VIEW-7.4 a document shown as plain text keeps its place through a reload', async () => {
    const { open, scroller } = await show('Text.');
    await showPlain(open, lines(1, 99));
    scroller.scrollTop += lineTop(scroller, 'Line 41.') + 12;
    const read = lineTop(scroller, 'Line 41.');
    await showPlain(open, `${lines(200, 215)}\n\n${lines(1, 99)}`);
    expectNear(lineTop(scroller, 'Line 41.'), read);
    // A line that reads the same as others is still itself, with only what's above it changed.
    scroller.scrollTop += lineTop(scroller, 'Example:', 5);
    const before = lineTop(scroller, 'Example:', 5);
    await showPlain(open, `${lines(300, 329)}\n\n${lines(200, 215)}\n\n${lines(1, 99)}`);
    expectNear(lineTop(scroller, 'Example:', 8), before);
    // Rendered, it stays about where it was.
    scroller.scrollTop += lineTop(scroller, 'Line 71.');
    await reload(open, `${lines(300, 329)}\n\n${lines(200, 215)}\n\n${lines(1, 99)}`);
    expect(Math.abs(topOf(scroller, 'Line 71.'))).toBeLessThan(100);
});

test('TAB-1.3 TAB-5.3 a document shown as plain text returns to a place it was left at, or its top', async () => {
    const { open, scroller } = await show('Text.');
    await showPlain(open, lines(1, 99));
    scroller.scrollTop += lineTop(scroller, 'Line 55.') - 7;
    const place = capturePlace(scroller, scroller.querySelector('article') as HTMLElement);
    open.goToPlace(undefined);
    await tick();
    expect(scroller.scrollTop).toBe(0);
    open.goToPlace(place);
    await tick();
    expectNear(lineTop(scroller, 'Line 55.'), 7);
});

test('VIEW-5.2 a document that’s empty for a moment comes back at its place', async () => {
    const { open, scroller } = await show(paragraphs(1, 30));
    scrollTo(scroller, 'Paragraph 12.', -20);
    open.shown = { kind: 'empty' };
    await tick();
    await reload(open, paragraphs(1, 30));
    expectNear(topOf(scroller, 'Paragraph 12.'), -20);
});

test('VIEW-3.1 a link to a heading that isn’t there yet waits for the reload under way', async () => {
    const { open, scroller } = await show(paragraphs(1, 30));
    open.reading = true;
    open.goToHeading('user-content-new');
    await tick();
    expect(scroller.scrollTop).toBe(0);
    open.shown = {
        kind: 'rendered',
        ...(await renderMarkdown(`${paragraphs(1, 30)}\n\n## New\n\n${paragraphs(31, 60)}`)),
    };
    open.reading = false;
    await tick();
    const top = scroller.querySelector('h2')?.getBoundingClientRect().top ?? NaN;
    expectNear(top, scroller.getBoundingClientRect().top);
    // One that isn't there after it either is given up, so nothing scrolls later.
    open.goToHeading('user-content-gone');
    await tick();
    expect(open.scrollTo).toBeUndefined();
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

/** An image that loads only once the test gives it its address, and is then 600 px tall. */
function tallImage(): string {
    return '<p data-line="1"><img alt=""></p>';
}

function tallImageData(): string {
    const canvas = document.createElement('canvas');
    canvas.width = 100;
    canvas.height = 600;
    return canvas.toDataURL('image/png');
}

/** Shows HTML with images in it as it is, returning to `place` or doing `setup` first. */
async function showWithImages(html: string, place?: Place, setup: (open: OpenDocument) => void = () => undefined) {
    const open = new OpenDocument('C:\\docs\\a.md');
    open.shown = { kind: 'rendered', html, hasWebImages: false };
    setup(open);
    // Sized before the view mounts, as the window is, so the place is returned to as the document is first shown.
    const target = document.createElement('div');
    target.style.cssText = 'height:400px;width:600px;display:flex;flex-direction:column';
    document.body.append(target);
    onTestFinished(() => target.remove());
    const props = {
        document: open,
        place,
        zoom: 100,
        width: '80' as Width,
        theme: 'light' as DiagramTheme,
        onclose: () => undefined,
        onfollow: () => undefined,
        onheading: (id: string | undefined) => open.goToHeading(id),
        onwebimages: () => undefined,
        onreveal: () => undefined,
        oncopycode: () => undefined,
        onhover: () => undefined,
        oncontextmenu: () => undefined,
    };
    await render(DocumentView, { target, props });
    await tick();
    const scroller = target.querySelector<HTMLElement>('.scroller');
    if (!scroller) throw new Error('no scrolling area');
    // The image loads late, as one read from a slow disk does, after the view has scrolled.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const image = scroller.querySelector('img');
    if (image) image.src = tallImageData();
    await expect.poll(() => image?.complete && image.naturalHeight).toBe(600);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return { open, scroller };
}

test('VIEW-3.1 a heading gone to stays at the top as an image above it loads', async () => {
    const { html } = await renderMarkdown(`${paragraphs(1, 10)}\n\n## Target\n\n${paragraphs(11, 30)}`);
    const { scroller } = await showWithImages(tallImage() + html, undefined, (open) =>
        open.goToHeading('user-content-target'),
    );
    const heading = scroller.querySelector('h2');
    expectNear((heading?.getBoundingClientRect().top ?? 0) - scroller.getBoundingClientRect().top, 0);
});

test('TAB-1.3 a place returned to stays as an image above it loads', async () => {
    const markdown = paragraphs(1, 30);
    const shown = await show(markdown);
    scrollTo(shown.scroller, 'Paragraph 12.', 15);
    const place = capturePlace(shown.scroller, shown.scroller.querySelector('article') as HTMLElement);
    cleanup();
    const { html } = await renderMarkdown(markdown);
    const { scroller } = await showWithImages(tallImage() + html, place);
    expectNear(topOf(scroller, 'Paragraph 12.'), 15);
});

/** Where a paragraph is on screen. */
function onScreen(scroller: HTMLElement, text: string): number {
    return (
        [...scroller.querySelectorAll('p')].find((p) => p.textContent.startsWith(text))?.getBoundingClientRect().top ??
        0
    );
}

test('VIEW-5.2 a bar appearing or going over the document leaves the text being read where it is', async () => {
    const { open, scroller } = await show(paragraphs(1, 30));
    scrollTo(scroller, 'Paragraph 12.', 20);
    const [top, before] = [scroller.getBoundingClientRect().top, onScreen(scroller, 'Paragraph 12.')];
    open.markDeleted();
    await expect.poll(() => scroller.getBoundingClientRect().top).toBeGreaterThan(top);
    await expect.poll(() => Math.abs(onScreen(scroller, 'Paragraph 12.') - before)).toBeLessThanOrEqual(1);
    open.deleted = false;
    await expect.poll(() => scroller.getBoundingClientRect().top).toBe(top);
    await expect.poll(() => Math.abs(onScreen(scroller, 'Paragraph 12.') - before)).toBeLessThanOrEqual(1);
});

test('VIEW-5.2 a reload that brings a bar with it leaves the text being read where it is', async () => {
    const { open, scroller } = await show(paragraphs(1, 30));
    scrollTo(scroller, 'Paragraph 12.', 20);
    const [top, before] = [scroller.getBoundingClientRect().top, onScreen(scroller, 'Paragraph 12.')];
    // A web image, held back with Ask, brings the web images bar in with the reload (VIEW-4.2).
    await reload(open, `${paragraphs(1, 30)}\n\n![Web](https://example.com/a.png)`);
    await expect.poll(() => scroller.getBoundingClientRect().top).toBeGreaterThan(top);
    await expect.poll(() => Math.abs(onScreen(scroller, 'Paragraph 12.') - before)).toBeLessThanOrEqual(1);
});

test('VIEW-5.2 the window’s own bar appearing above the document leaves the text being read where it is', async () => {
    const { scroller, container } = await show(paragraphs(1, 30));
    // The window lays the document area out in a column, under its own bars.
    container.style.display = 'flex';
    container.style.flexDirection = 'column';
    await new Promise((resolve) => requestAnimationFrame(resolve));
    scrollTo(scroller, 'Paragraph 12.', 20);
    const [top, before] = [scroller.getBoundingClientRect().top, onScreen(scroller, 'Paragraph 12.')];
    const notice = document.createElement('div');
    notice.style.cssText = 'flex:none;height:36px';
    container.prepend(notice);
    await expect.poll(() => scroller.getBoundingClientRect().top).toBeGreaterThan(top);
    await expect.poll(() => Math.abs(onScreen(scroller, 'Paragraph 12.') - before)).toBeLessThanOrEqual(1);
});

test('VIEW-5.2 a bar appearing over a document read from the top leaves it at the top', async () => {
    const { open, scroller } = await show(paragraphs(1, 30));
    const top = scroller.getBoundingClientRect().top;
    open.markDeleted();
    await expect.poll(() => scroller.getBoundingClientRect().top).toBeGreaterThan(top);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(scroller.scrollTop).toBe(0);
});

test('VIEW-1.4 a code block’s Copy button copies its code', async () => {
    const { scroller, copied } = await show('```js\nconst a = 1;\n```\n');
    scroller.querySelector<HTMLButtonElement>('.arkdo-copy')?.click();
    expect(copied).toEqual(['const a = 1;\n']);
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

test('TAB-5.1 a middle click and a Ctrl+click follow a link as a click does, which opens it in a tab', async () => {
    const { scroller, followed } = await show('[Next](next.md)');
    const link = scroller.querySelector('a');
    link?.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
    const ctrlClick = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    link?.dispatchEvent(ctrlClick);
    expect(ctrlClick.defaultPrevented).toBe(true);
    expect(followed).toEqual([
        { kind: 'local', path: 'C:\\docs\\next.md', heading: undefined },
        { kind: 'local', path: 'C:\\docs\\next.md', heading: undefined },
    ]);
});

test('TAB-5.3 the document returns to a place it was left at, or to its top for none', async () => {
    const { scroller, open } = await show(paragraphs(1, 40));
    scrollTo(scroller, 'Paragraph 20.', 10);
    const article = scroller.querySelector('article');
    if (!article) throw new Error('no document');
    const place = capturePlace(scroller, article);
    scroller.scrollTop = 0;
    open.goToPlace(place);
    await tick();
    expectNear(topOf(scroller, 'Paragraph 20.'), 10);
    open.goToPlace(undefined);
    await tick();
    expect(scroller.scrollTop).toBe(0);
    expect(open.scrollTo).toBeUndefined();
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

// Diagrams (DIAG). Mermaid draws in the page, a diagram at a time, after the text is shown.

const fixtures = import.meta.glob<string>('../../../packages/render/fixtures/mermaid.md', {
    query: '?raw',
    import: 'default',
    eager: true,
});
const diagramsFixture = Object.values(fixtures)[0] ?? '';

function diagrams(scroller: HTMLElement): HTMLElement[] {
    return [...scroller.querySelectorAll<HTMLElement>('.arkdo-mermaid')];
}

/** Waits until this many diagrams in the document are drawn, or show their error. */
async function drawn(scroller: HTMLElement, count: number): Promise<void> {
    await expect
        .poll(() => diagrams(scroller).filter((diagram) => diagram.hasAttribute('data-drawn')).length, {
            timeout: 30_000,
        })
        .toBe(count);
}

const flowchart = (label: string) => `\`\`\`mermaid\ngraph TD\n    A[${label}] --> B[End]\n\`\`\``;

function expandedView(): HTMLElement {
    const expanded = document.querySelector<HTMLElement>('[role="dialog"]');
    if (!expanded) throw new Error('not expanded');
    return expanded;
}

test('DIAG-1.1 DIAG-1.6 a mermaid block draws as a diagram, after the text around it shows', async () => {
    const { scroller } = await show(`Before.\n\n${flowchart('Start')}\n\nAfter.`);
    expect(scroller.textContent).toContain('After.');
    await drawn(scroller, 1);
    const svg = scroller.querySelector('.arkdo-mermaid .arkdo-diagram > svg');
    expect(svg?.textContent).toContain('Start');
    expect(scroller.querySelector('.arkdo-mermaid pre')).toBeNull();
});

test('DIAG-1.2 every kind of diagram in the fixtures draws, and only the ones meant to fail show an error', async () => {
    const { scroller } = await show(diagramsFixture);
    await drawn(scroller, diagrams(scroller).length);
    const failed = diagrams(scroller).filter((diagram) => diagram.querySelector('.arkdo-diagram-error'));
    expect(failed.map((diagram) => diagram.querySelector('code')?.textContent.split('\n')[0])).toEqual([
        'graph TD',
        'not a diagram',
        'flowchart LR',
    ]);
}, 90_000);

test('DIAG-1.3 a diagram is drawn in the theme shown, and again when it changes', async () => {
    const { scroller, view } = await show(flowchart('Start'));
    await drawn(scroller, 1);
    const style = () => scroller.querySelector('.arkdo-diagram style')?.textContent.toLowerCase() ?? '';
    // Mermaid's default theme fills a node with #ececff, and its dark theme with #1f2020.
    expect(style()).toMatch(/#ececff|rgb\(236, 236, 255\)/);
    await view({ theme: 'dark' });
    await expect.poll(style, { timeout: 10_000 }).toMatch(/#1f2020|rgb\(31, 32, 32\)/);
    expect(style()).not.toMatch(/#ececff|rgb\(236, 236, 255\)/);
});

test('DIAG-1.4 a diagram runs no click handlers or scripts, and HTML in a label is cleaned', async () => {
    const { scroller } = await show(
        '```mermaid\nflowchart LR\n    A["<b>Bold</b> <img src=x onerror=alert(1)> <script>alert(1)</script>"] --> B[Link]\n' +
            '    click A callback "A tooltip"\n    click B "javascript:alert(1)"\n```',
    );
    await drawn(scroller, 1);
    const svg = scroller.querySelector('.arkdo-diagram > svg');
    expect(svg?.querySelector('b')?.textContent).toBe('Bold');
    expect(svg?.querySelector('script')).toBeNull();
    const attributes = [...(svg?.querySelectorAll('*') ?? [])].flatMap((element) => [...element.attributes]);
    expect(attributes.filter(({ name }) => name.startsWith('on'))).toEqual([]);
    expect(attributes.filter(({ value }) => value.includes('javascript:'))).toEqual([]);
});

test('DIAG-1.4 Markdown strings in labels work', async () => {
    const { scroller } = await show('```mermaid\nflowchart LR\n    A["`**Bold** and _italic_`"] --> B\n```');
    await drawn(scroller, 1);
    const svg = scroller.querySelector('.arkdo-diagram > svg');
    expect(svg?.querySelector('strong')?.textContent).toBe('Bold');
    expect(svg?.querySelector('em')?.textContent).toBe('italic');
});

test('DIAG-1.5 a diagram is centered, and shrinks to fit the document but is never enlarged', async () => {
    const wide = Array.from({ length: 30 }, (_, i) => `N${i}[A node with a long label ${i}]`).join(' --> ');
    const { scroller } = await show(`${flowchart('Small')}\n\n\`\`\`mermaid\ngraph LR\n    ${wide}\n\`\`\``);
    await drawn(scroller, 2);
    const [small, large] = [...scroller.querySelectorAll<SVGSVGElement>('.arkdo-diagram > svg')];
    const article = scroller.querySelector('article')?.getBoundingClientRect();
    if (!small || !large || !article) throw new Error('no diagrams');
    const smallBox = small.getBoundingClientRect();
    expect(smallBox.width).toBeCloseTo(small.viewBox.baseVal.width, 0);
    expect(smallBox.left - article.left).toBeCloseTo(article.right - smallBox.right, 0);
    expect(large.getBoundingClientRect().width).toBeCloseTo(article.width, 0);
    expect(large.viewBox.baseVal.width).toBeGreaterThan(article.width);
    expect(scroller.scrollWidth).toBe(scroller.clientWidth);
});

/**
 * What the page and the diagrams' page loaded from this host. A request the policy blocked never left, and is listed
 * with no time and nothing transferred, if at all.
 */
/** The addresses a page's Content Security Policy refused, as its reports named them, since {@link heedRefusals}. */
const refused = new Set<string>();

/**
 * Forgets what the window's pages, its own and the diagrams' page, have loaded so far, since earlier tests' requests
 * weren't heeded, and notes what they refuse to load from now on.
 */
async function heedRefusals(): Promise<void> {
    // Drawing a diagram makes the diagrams' page, if it isn't there yet.
    await drawDiagram('flowchart LR\n    Ready', 'light');
    for (const page of pages()) {
        page?.performance.clearResourceTimings();
        page?.addEventListener('securitypolicyviolation', (event) => refused.add(event.blockedURI));
    }
}

function pages(): (Window | null)[] {
    return [window, ...[...document.querySelectorAll('iframe')].map((frame) => frame.contentWindow)];
}

/**
 * The addresses at `host` the window's pages loaded or tried to, other than those their policy refused. Chromium lists
 * a request its policy refused among the resources too, taking next to no time but sometimes a little, so a refusal is
 * known by the policy's own report, never by how long it took.
 */
function loaded(host: string): string[] {
    return pages().flatMap((page) =>
        (page?.performance.getEntriesByType('resource') ?? [])
            .map(({ name }) => name)
            .filter((name) => name.includes(host) && !refused.has(name)),
    );
}

test('DIAG-1.7 nothing in a diagram loads from the web, neither while it’s drawn nor once it’s shown', async () => {
    await heedRefusals();
    const { scroller } = await show(
        [
            '```mermaid',
            '%%{init: {"themeCSS": ".node rect { fill: url(https://example.com/css.png) } ' +
                '.label div { background: var(--c, transparent) url(https://example.com/var.png) }"}}%%',
            'flowchart LR',
            `    A["An image: <img src='https://example.com/label.png'>"] --> B`,
            `    B --> C["Another: <img srcset='#a 0.1x, https://example.com/list.png 1x'>"]`,
            '```',
            '',
            '```mermaid',
            'flowchart LR',
            '    A@{ img: "https://example.com/node.png", label: "An image", pos: "b", w: 60, h: 60 }',
            '```',
        ].join('\n'),
    );
    await drawn(scroller, 2);
    const [labelled, node] = diagrams(scroller);
    expect(labelled?.querySelector('.arkdo-diagram > svg')).not.toBeNull();
    expect(labelled?.innerHTML).not.toContain('example.com');
    // The drawing's references within itself stay, such as its arrowheads.
    expect(labelled?.innerHTML).toMatch(/url\(["']?#/);
    expect(node?.querySelector('.arkdo-diagram-error')).not.toBeNull();
    // A refusal is reported a moment after it's made.
    await expect.poll(() => loaded('example.com')).toEqual([]);
});

test('DIAG-1.4 DIAG-1.7 APP-5.3 hostile diagrams ask nothing of the web and run nothing', async () => {
    await heedRefusals();
    const web = 'https://hostile.example';
    const run = 'parent.arkdoRan=1;top.arkdoRan=1';
    const sources = [
        // The document's own settings can't loosen Mermaid's.
        `%%{init: {"securityLevel": "loose", "htmlLabels": true}}%%\nflowchart LR\n    A["<img src='${web}/1.png' onerror='${run}'>"] --> B`,
        `flowchart LR\n    A["<script>${run}</script><iframe src='${web}/2'></iframe><object data='${web}/3'></object>"] --> B`,
        `flowchart LR\n    A["<svg onload='${run}'><image href='${web}/4.png'/><use href='${web}/5.svg#a'/></svg>"] --> B`,
        `flowchart LR\n    A["<style>@import '${web}/6.css'; * { background: url(${web}/7.png) }</style><link rel='stylesheet' href='${web}/8.css'>"] --> B`,
        `flowchart LR\n    A["<video src='${web}/9.mp4' poster='${web}/10.png'></video><input type='image' src='${web}/11.png'>"] --> B`,
        `flowchart LR\n    A --> B\n    style A fill:url(${web}/12.svg)\n    classDef x background:url(${web}/13.png)\n    class B x`,
        `%%{init: {"fontFamily": "a; } @import '${web}/14.css'; b {", "themeVariables": {"primaryColor": "url(${web}/15.png)"}}}%%\nflowchart LR\n    A --> B`,
        `flowchart LR\n    A --> B\n    click A "javascript:${run}"\n    click B call ${run}()`,
        `sequenceDiagram\n    participant A as <img src='${web}/16.png' onerror='${run}'>\n    A->>A: <img src='${web}/17.png'>`,
        `classDiagram\n    class A["<img src='${web}/18.png'>"]\n    A : <img src='${web}/19.png'>`,
    ];
    const { scroller } = await show(sources.map((source) => `\`\`\`mermaid\n${source}\n\`\`\``).join('\n\n'));
    await drawn(scroller, sources.length);
    // Most of them draw, so it's the drawing that's tested, not only Mermaid turning them down.
    expect(scroller.querySelectorAll('.arkdo-diagram > svg').length).toBeGreaterThan(sources.length / 2);
    for (const drawing of scroller.querySelectorAll('.arkdo-diagram')) {
        expect(drawing.innerHTML).not.toContain('hostile.example');
        expect(drawing.querySelector('script, iframe, object, link, video, input, [onerror], [onload]')).toBeNull();
        expect(drawing.innerHTML).not.toMatch(/=["']?javascript:/i);
    }
    // A refusal is reported a moment after it's made.
    await expect.poll(() => loaded('hostile.example')).toEqual([]);
    expect(pages().filter((page) => page && 'arkdoRan' in page)).toEqual([]);
});

test('DIAG-2.1 DIAG-2.2 a diagram that doesn’t parse shows the error above its source, and the others still draw', async () => {
    const broken = '```mermaid\ngraph TD\n    A --> B -->\n```';
    const { scroller } = await show(`${flowchart('One')}\n\n${broken}\n\n${flowchart('Two')}\n\nThe end.`);
    await drawn(scroller, 3);
    const [one, failed, two] = diagrams(scroller);
    expect(one?.querySelector('svg')?.textContent).toContain('One');
    expect(two?.querySelector('svg')?.textContent).toContain('Two');
    expect(failed?.querySelector('.arkdo-diagram-message')?.textContent).toMatch(/^Parse error on line \d+:/);
    expect(failed?.querySelector('.arkdo-diagram-message + pre code')?.textContent).toBe('graph TD\n    A --> B -->');
    expect(scroller.textContent).toContain('The end.');
});

/** What a diagram shows in place of its drawing: Mermaid's error, or why it couldn't be drawn. */
function errorOf(diagram: HTMLElement | undefined): string | null | undefined {
    return diagram?.querySelector('.arkdo-diagram-message')?.textContent;
}

/** Waits until each diagram shows a drawing with its label, in order. */
async function drawnAs(scroller: HTMLElement, labels: string[]): Promise<void> {
    await expect
        .poll(() => diagrams(scroller).map((diagram) => diagram.querySelector('.arkdo-diagram svg')?.textContent), {
            timeout: 30_000,
        })
        .toEqual(labels.map((label) => expect.stringContaining(label)));
}

test('DIAG-1.8 a diagrams page that doesn’t load fails each diagram at once, and the next reload tries again', async () => {
    // Drawings are cached, so each test here draws diagrams no other test does.
    DIAGRAM_TIME_LIMITS.load = 200;
    setFakeDiagrams({ loads: false });
    const markdown = `${flowchart('Unloaded')}\n\n${flowchart('Unloaded2')}\n\nThe end.`;
    const { open, scroller } = await show(markdown);
    await drawn(scroller, 2);
    expect(diagrams(scroller).map(errorOf)).toEqual([
        "The diagrams' page didn't load.",
        "The diagrams' page didn't load.",
    ]);
    // The second diagram failed with the first, rather than waiting for a page of its own.
    expect(fakeDiagramsOpened()).toBe(1);
    expect(diagrams(scroller)[0]?.querySelector('pre code')?.textContent).toContain('A[Unloaded]');
    setFakeDiagrams({ loads: true });
    DIAGRAM_TIME_LIMITS.load = timeLimits.load;
    await reload(open, markdown);
    await drawnAs(scroller, ['Unloaded', 'Unloaded2']);
});

test('DIAG-1.8 a diagram that never finishes drawing shows so, and a new page draws the ones after it', async () => {
    // Long enough for a new page's first drawing, which loads that kind of diagram.
    DIAGRAM_TIME_LIMITS.draw = 2000;
    setFakeDiagrams({ hangs: (source) => source.includes('Hangs') });
    const { scroller } = await show(`${flowchart('Hangs')}\n\n${flowchart('AfterHang')}`);
    await drawn(scroller, 2);
    const [hung, after] = diagrams(scroller);
    expect(errorOf(hung)).toBe('Drawing this diagram took longer than 2 seconds, so it was stopped.');
    expect(after?.querySelector('svg')?.textContent).toContain('AfterHang');
    expect(fakeDiagramsOpened()).toBe(2);
});

test('DIAG-1.8 a diagram that reloads took away before its turn isn’t drawn', async () => {
    DIAGRAM_TIME_LIMITS.draw = 2000;
    setFakeDiagrams({ hangs: (source) => source.includes('Hangs') });
    const { open, scroller } = await show(`${flowchart('Hangs')}\n\n${flowchart('Waiting')}`);
    await expect.poll(() => fakeDiagramsAsked().length).toBe(1);
    // A reload's diagram waits behind the one hanging, and a second reload replaces it before its turn.
    await reload(open, flowchart('Superseded'));
    await reload(open, flowchart('Replacing'));
    await expect
        .poll(() => diagrams(scroller)[0]?.querySelector('svg')?.textContent, { timeout: 30_000 })
        .toContain('Replacing');
    expect(fakeDiagramsAsked().map((source) => /A\[(\w+)\]/.exec(source)?.[1])).toEqual(['Hangs', 'Replacing']);
});

test('DIAG-3.1 editing one diagram of five redraws only that one', async () => {
    const markdown = (third: string) =>
        ['One', 'Two', third, 'Four', 'Five']
            .map((label) => `${flowchart(label)}\n\nText after ${label}.`)
            .join('\n\n');
    const { open, scroller } = await show(markdown('Three'));
    await drawn(scroller, 5);
    const before = diagrams(scroller).map((diagram) => diagram.querySelector('svg'));
    await reload(open, markdown('Three, edited'));
    // Until it's drawn again, the edited diagram keeps its old drawing rather than showing its source.
    expect(diagrams(scroller)[2]?.querySelector('svg')).toBe(before[2]);
    await expect.poll(() => diagrams(scroller)[2]?.querySelector('svg')?.textContent).toContain('Three, edited');
    const after = diagrams(scroller).map((diagram) => diagram.querySelector('svg'));
    expect(after.map((svg, index) => svg === before[index])).toEqual([true, true, false, true, true]);
});

test('DIAG-3.1 DIAG-4.2 a diagram added inside a list or a <details> leaves the others’ drawings with them', async () => {
    const item = (label: string) => `- ${label}\n\n${flowchart(label).replace(/^/gm, '  ')}`;
    const markdown = (...labels: string[]) =>
        [...labels.map(item), folded(labels.map((label) => flowchart(`In ${label}`)).join('\n\n'), true)].join('\n\n');
    const { open, scroller } = await show(markdown('One', 'Two'));
    await drawn(scroller, 4);
    const before = diagrams(scroller);
    before[0]?.querySelector<HTMLElement>('.arkdo-expand')?.click();
    await tick();
    await reload(open, markdown('New', 'One', 'Two'));
    const after = diagrams(scroller);
    expect([after[1], after[2], after[4], after[5]]).toEqual(before);
    // The new ones show their source until they're drawn, never another's drawing.
    expect([after[0], after[3]].map((diagram) => diagram?.querySelector('svg'))).toEqual([null, null]);
    expect(expandedView().textContent).toContain('One');
    await drawn(scroller, 6);
    expect(
        after.map((diagram) => /(In )?(New|One|Two)/.exec(diagram.querySelector('svg')?.textContent ?? '')?.[0]),
    ).toEqual(['New', 'One', 'Two', 'In New', 'In One', 'In Two']);
});

test('DIAG-3.2 a diagram growing above the reader’s place doesn’t move the text being read', async () => {
    const nodes = (count: number) => Array.from({ length: count }, (_, i) => `    N${i} --> N${i + 1}`).join('\n');
    const markdown = (count: number) => `\`\`\`mermaid\ngraph TD\n${nodes(count)}\n\`\`\`\n\n${paragraphs(1, 12)}`;
    const { open, scroller } = await show(markdown(2));
    await drawn(scroller, 1);
    const paragraph = () => [...scroller.querySelectorAll('p')].find((p) => p.textContent.startsWith('Paragraph 4.'));
    const offset = () => (paragraph()?.getBoundingClientRect().top ?? 0) - scroller.getBoundingClientRect().top;
    scroller.scrollTop += offset() - 10;
    const before = offset();
    const height = () => diagrams(scroller)[0]?.getBoundingClientRect().height ?? 0;
    const small = height();
    await reload(open, markdown(6));
    await expect.poll(height).toBeGreaterThan(small + 100);
    expect(offset()).toBeCloseTo(before, 0);
});

test('VIEW-5.2 a place in a long code block keeps only the start of its text, and still comes back', async () => {
    const code = Array.from({ length: 200 }, (_, i) => `line ${i} ${'x'.repeat(40)}`).join('\n');
    const markdown = `${paragraphs(1, 3)}\n\n\`\`\`\n${code}\n\`\`\`\n\n${paragraphs(4, 6)}`;
    const { open, scroller } = await show(markdown);
    const article = scroller.querySelector<HTMLElement>('article');
    const offset = () =>
        (scroller.querySelector('pre')?.getBoundingClientRect().top ?? 0) - scroller.getBoundingClientRect().top;
    if (!article) throw new Error('no article');
    scroller.scrollTop += offset() + 300;
    const place = capturePlace(scroller, article);
    expect(place?.text.length).toBe(PLACE_TEXT);
    expect(place?.text.startsWith('line 0 ')).toBe(true);
    const before = offset();
    await reload(open, `${paragraphs(0, 0)}\n\n${markdown}`);
    expectNear(offset(), before);
});

test('VIEW-5.2 a place’s text never ends in half a character, which the session couldn’t store', () => {
    const block = document.createElement('p');
    block.textContent = `${'a'.repeat(PLACE_TEXT - 1)}😀 and more`;
    const text = placeText(block);
    expect(text).toBe('a'.repeat(PLACE_TEXT - 1));
    expect(JSON.stringify(text)).not.toContain('\\u');
    block.textContent = `${'a'.repeat(PLACE_TEXT - 2)}😀 and more`;
    expect(placeText(block)).toBe(`${'a'.repeat(PLACE_TEXT - 2)}😀`);
});

test('VIEW-5.2 a place in a diagram leaves out its style, whose id changes each time it’s drawn', async () => {
    const markdown = `${paragraphs(1, 3)}

${flowchart('Start')}

${paragraphs(4, 12)}`;
    const { scroller } = await show(markdown);
    await drawn(scroller, 1);
    const article = scroller.querySelector<HTMLElement>('article');
    const diagram = diagrams(scroller)[0]?.closest<HTMLElement>('[data-line]');
    if (!article || !diagram) throw new Error('no diagram');
    expect(diagram.querySelector('style')).not.toBeNull();
    scroller.scrollTop += diagram.getBoundingClientRect().top - scroller.getBoundingClientRect().top + 10;
    const place = capturePlace(scroller, article);
    expect(place?.text).toContain('Start');
    expect(place?.text).not.toContain('{');
});

test('DIAG-4.1 the expand button opens the diagram filling the window, which zooms, fits and closes with Esc', async () => {
    const { scroller } = await show(flowchart('Start'));
    await drawn(scroller, 1);
    scroller.querySelector<HTMLElement>('.arkdo-expand')?.click();
    await tick();
    const expanded = expandedView();
    expect(expanded.querySelector('.canvas > svg')?.textContent).toContain('Start');
    const zoom = () => parseInt(expanded.querySelector('.zoom')?.textContent ?? '');
    const fitted = zoom();
    expanded.querySelector<HTMLElement>('[aria-label="Zoom in"]')?.click();
    await tick();
    expect(zoom()).toBeGreaterThan(fitted);
    expanded.dispatchEvent(new KeyboardEvent('keydown', { key: '-', bubbles: true }));
    expanded.dispatchEvent(new KeyboardEvent('keydown', { key: '-', bubbles: true }));
    await tick();
    expect(zoom()).toBeLessThan(fitted);
    [...expanded.querySelectorAll<HTMLElement>('button')].find((button) => button.textContent === 'Fit')?.click();
    await tick();
    expect(zoom()).toBe(fitted);
    expanded.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await tick();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(scroller.querySelector('.arkdo-expand'));
});

test('DIAG-4.1 dragging pans the expanded diagram, and the wheel zooms it', async () => {
    vi.spyOn(Navigator.prototype, 'platform', 'get').mockReturnValue('Win32');
    const { scroller } = await show(flowchart('Start'));
    await drawn(scroller, 1);
    scroller.querySelector<HTMLElement>('.arkdo-expand')?.click();
    await tick();
    const expanded = expandedView();
    const stage = expanded.querySelector<HTMLElement>('.stage');
    const svg = () => expanded.querySelector('.canvas > svg')?.getBoundingClientRect();
    if (!stage) throw new Error('no stage');
    const start = svg();
    stage.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, button: 0, clientX: 100, clientY: 100 }),
    );
    stage.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, pointerId: 1, buttons: 1, clientX: 140, clientY: 130 }),
    );
    stage.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientX: 140, clientY: 130 }));
    await tick();
    expect((svg()?.left ?? 0) - (start?.left ?? 0)).toBeCloseTo(40, 0);
    expect((svg()?.top ?? 0) - (start?.top ?? 0)).toBeCloseTo(30, 0);
    const width = svg()?.width ?? 0;
    const wheel = new WheelEvent('wheel', {
        deltaY: -100,
        clientX: 200,
        clientY: 200,
        bubbles: true,
        cancelable: true,
    });
    stage.dispatchEvent(wheel);
    await tick();
    expect(wheel.defaultPrevented).toBe(true);
    expect(svg()?.width).toBeGreaterThan(width);

    // A pinch comes in small amounts, each about the percentage pinched, where the wheel's would hardly show.
    const before = svg()?.width ?? 0;
    stage.dispatchEvent(new WheelEvent('wheel', { deltaY: -10, ctrlKey: true, bubbles: true, cancelable: true }));
    await tick();
    expect((svg()?.width ?? 0) / before).toBeCloseTo(Math.exp(0.1), 2);
});

test('DIAG-4.1 on the Mac, scrolling pans the expanded diagram, pinching or ⌘ + wheel zooms it, and a ⌃-click never drags it', async () => {
    vi.spyOn(Navigator.prototype, 'platform', 'get').mockReturnValue('MacIntel');
    const { scroller } = await show(flowchart('Start'));
    await drawn(scroller, 1);
    scroller.querySelector<HTMLElement>('.arkdo-expand')?.click();
    await tick();
    const stage = expandedView().querySelector<HTMLElement>('.stage');
    if (!stage) throw new Error('no stage');
    const rect = () => {
        const drawing = stage.querySelector('.canvas > svg');
        if (!drawing) throw new Error('no drawing');
        return drawing.getBoundingClientRect();
    };
    const wheel = async (init: WheelEventInit) => {
        stage.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init }));
        await tick();
    };
    const start = rect();
    await wheel({ deltaX: 30, deltaY: 20 });
    expect(rect().left - start.left).toBeCloseTo(-30, 0);
    expect(rect().top - start.top).toBeCloseTo(-20, 0);
    expect(rect().width).toBeCloseTo(start.width, 0);

    await wheel({ deltaY: -10, ctrlKey: true });
    const pinched = rect().width;
    expect(pinched).toBeGreaterThan(start.width);
    await wheel({ deltaY: -100, metaKey: true });
    expect(rect().width).toBeGreaterThan(pinched);

    const before = rect();
    const at = (type: string, x: number, init: PointerEventInit = {}) =>
        stage.dispatchEvent(
            new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: 100, ...init }),
        );
    at('pointerdown', 100, { ctrlKey: true });
    at('pointermove', 160, { buttons: 1 });
    await tick();
    expect(rect().left).toBeCloseTo(before.left, 0);
});

test('DIAG-4.2 the expanded view updates when the diagram changes on disk', async () => {
    const { open, scroller } = await show(flowchart('Start'));
    await drawn(scroller, 1);
    scroller.querySelector<HTMLElement>('.arkdo-expand')?.click();
    await tick();
    await reload(open, flowchart('Edited'));
    await expect
        .poll(() => expandedView().querySelector('.canvas > svg')?.textContent, { timeout: 10_000 })
        .toContain('Edited');
});

test('VIEW-5.3 DIAG-4.2 a block added above a drawn diagram keeps it, its expanded view and the blocks after it', async () => {
    const markdown = `${paragraphs(1, 2)}\n\n${flowchart('Start')}\n\n${paragraphs(3, 4)}`;
    const { open, scroller } = await show(markdown);
    await drawn(scroller, 1);
    const [diagram] = diagrams(scroller);
    const drawing = diagram?.querySelector('svg');
    const paragraph = (text: string) => [...scroller.querySelectorAll('p')].find((p) => p.textContent.startsWith(text));
    const [first, last] = [paragraph('Paragraph 1.'), paragraph('Paragraph 4.')];
    scroller.querySelector<HTMLElement>('.arkdo-expand')?.click();
    await tick();
    await reload(open, `# Added above\n\nA new paragraph.\n\n${markdown}`);
    expect(diagrams(scroller)[0]).toBe(diagram);
    expect(diagram?.querySelector('svg')).toBe(drawing);
    expect(paragraph('Paragraph 1.')).toBe(first);
    expect(paragraph('Paragraph 4.')).toBe(last);
    expect(scroller.querySelector('h1')?.textContent).toBe('Added above');
    expect(expandedView().querySelector('.canvas > svg')?.textContent).toContain('Start');
    // The blocks are in the new order, with their new source lines.
    expect([...(scroller.querySelector('article')?.children ?? [])].map((block) => block.localName)).toEqual([
        'h1',
        'p',
        'p',
        'p',
        'div',
        'p',
        'p',
    ]);
    expect(first?.getAttribute('data-line')).toBe('5');
});

test('VIEW-1.5 HTML shown as text between blocks shows, and changes with a reload', async () => {
    const { open, scroller } = await show('Before.\n\n<iframe src="https://example.com"></iframe>\n\nAfter.');
    expect(scroller.querySelector('article')?.textContent).toContain('<iframe src="https://example.com"></iframe>');
    await reload(open, 'Before.\n\n<style>body { display: none }</style>\n\nAfter.');
    const text = scroller.querySelector('article')?.textContent;
    expect(text).toContain('<style>body { display: none }</style>');
    expect(text).not.toContain('iframe');
});

test('VIEW-5.3 a block taken out leaves the blocks after it where they are', async () => {
    const { open, scroller } = await show(paragraphs(1, 6));
    const article = scroller.querySelector('article');
    const moved: Node[] = [];
    const observer = new MutationObserver((records) => records.forEach((record) => moved.push(...record.addedNodes)));
    if (article) observer.observe(article, { childList: true });
    await reload(open, paragraphs(2, 6));
    await reload(open, `# Now a heading\n\n${paragraphs(3, 6)}`);
    observer.disconnect();
    // Only the new heading is put in: the paragraphs after it stay where they are.
    expect(moved.filter((node) => node.nodeType === Node.ELEMENT_NODE).map((node) => node.nodeName)).toEqual(['H1']);
});

test('VIEW-5.3 DIAG-4.2 a block added above a block holding a drawn diagram keeps the diagram', async () => {
    const holding = `<details open>\n<summary>Diagram</summary>\n\n${flowchart('Inside')}\n\n</details>`;
    const { open, scroller } = await show(holding);
    await drawn(scroller, 1);
    const drawing = diagrams(scroller)[0]?.querySelector('svg');
    await reload(open, `<details>\n<summary>Other</summary>\n\nText.\n\n</details>\n\n${holding}`);
    expect(diagrams(scroller)[0]?.querySelector('svg')).toBe(drawing);
    expect(scroller.querySelectorAll('details')).toHaveLength(2);
});

test('VIEW-5.3 a reload that adds, removes and edits blocks shows the new document exactly', async () => {
    const { open, scroller } = await show(`# Title\n\n${paragraphs(1, 4)}\n\n- one\n- two`);
    const markdown = `${paragraphs(2, 2)}\n\n# Title\n\n${paragraphs(3, 3).replace('Paragraph 3.', 'Third.')}\n\n${paragraphs(4, 6)}\n\n- one\n- two\n- three`;
    await reload(open, markdown);
    const article = scroller.querySelector('article');
    const fresh = document.createElement('article');
    fresh.innerHTML = (await renderMarkdown(markdown)).html;
    expect(article?.innerHTML).toBe(fresh.innerHTML);
});

test('DIAG-4.3 right-clicking a diagram says so, with its source', async () => {
    const { scroller, menus } = await show(flowchart('Start'));
    await drawn(scroller, 1);
    scroller
        .querySelector('.arkdo-diagram svg')
        ?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(menus).toEqual([{ link: undefined, selection: false, diagram: 'graph TD\n    A[Start] --> B[End]\n' }]);
});

test('APP-5.5 VIEW-3.1 a link in an expanded diagram is followed by the app, and closes the view', async () => {
    const { scroller, followed } = await show(
        '```mermaid\nflowchart LR\n    A["<a href=\'other.md\'>Other</a>"] --> B\n```',
    );
    await drawn(scroller, 1);
    scroller.querySelector<HTMLElement>('.arkdo-expand')?.click();
    await tick();
    const link = expandedView().querySelector('.canvas a[href]');
    expect(link).not.toBeNull();
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link?.dispatchEvent(click);
    await tick();
    expect(click.defaultPrevented).toBe(true);
    expect(followed).toEqual([{ kind: 'local', path: 'C:\\docs\\other.md', heading: undefined }]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
});

const linked = '```mermaid\nflowchart LR\n    A["<a href=\'other.md\'>Other</a>"] --> B\n```';
const other = { kind: 'local', path: 'C:\\docs\\other.md', heading: undefined };

/** Expands the document's first diagram, and gives the link in it. */
async function expandedLink(scroller: HTMLElement): Promise<HTMLElement> {
    await drawn(scroller, 1);
    scroller.querySelector<HTMLElement>('.arkdo-expand')?.click();
    await tick();
    const link = expandedView().querySelector<HTMLElement>('.canvas a[href]');
    if (!link) throw new Error('no link');
    return link;
}

test('VIEW-3.1 DIAG-4.1 clicking a link in an expanded diagram with the mouse follows it', async () => {
    const { scroller, followed } = await show(linked);
    await userEvent.click(await expandedLink(scroller));
    await expect.poll(() => followed).toEqual([other]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
});

test('VIEW-3.1 DIAG-4.1 dragging an expanded diagram by a link pans it, and Enter on the link follows it after', async () => {
    const { scroller, followed } = await show(linked);
    const link = await expandedLink(scroller);
    const stage = expandedView().querySelector<HTMLElement>('.stage');
    if (!stage) throw new Error('no stage');
    const before = link.getBoundingClientRect();
    const area = stage.getBoundingClientRect();
    await userEvent.dragAndDrop(link, stage, {
        targetPosition: { x: before.x - area.x + before.width / 2 + 60, y: before.y - area.y + before.height / 2 + 40 },
    });
    await expect.poll(() => link.getBoundingClientRect().x - before.x).toBeGreaterThan(40);
    expect(followed).toEqual([]);
    link.focus();
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => followed).toEqual([other]);
});

test('DIAG-4.1 a press let go outside the diagram before it was a drag doesn’t pan it later', async () => {
    const { scroller } = await show(flowchart('Start'));
    await drawn(scroller, 1);
    scroller.querySelector<HTMLElement>('.arkdo-expand')?.click();
    await tick();
    const stage = expandedView().querySelector<HTMLElement>('.stage');
    const left = () => stage?.querySelector('.canvas > svg')?.getBoundingClientRect().left;
    const before = left();
    const at = (type: string, x: number, buttons: number) =>
        stage?.dispatchEvent(
            new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, buttons, clientX: x, clientY: 100 }),
        );
    at('pointerdown', 100, 1);
    at('pointermove', 180, 0);
    at('pointermove', 200, 0);
    await tick();
    expect(left()).toBe(before);
});

/** Every id in the page, and those that a drawing points to and that aren't in it. */
function idsIn(drawings: Element[]): { ids: string[]; lost: string[] } {
    const ids: string[] = [];
    const lost: string[] = [];
    for (const svg of drawings) {
        const own = [svg, ...svg.querySelectorAll('[id]')].map(({ id }) => id);
        ids.push(...own);
        const pointed = [...svg.outerHTML.matchAll(/url\((?:&quot;|["'])?#([^"')&]+)/g)].map(([, id]) => id ?? '');
        lost.push(...pointed.filter((id) => !own.includes(id)));
    }
    return { ids, lost };
}

test('DIAG-1.1 the same diagram twice has ids of its own each time, in the expanded view too', async () => {
    const sankey = '```mermaid\nsankey-beta\n\nA,B,10\nA,C,5\n```';
    const { scroller } = await show([flowchart('Twice'), flowchart('Twice'), sankey, sankey].join('\n\n'));
    await drawn(scroller, 4);
    scroller.querySelector<HTMLElement>('.arkdo-expand')?.click();
    await tick();
    const drawings = [...document.querySelectorAll('.arkdo-diagram > svg, .canvas > svg')];
    expect(drawings).toHaveLength(5);
    const { ids, lost } = idsIn(drawings);
    expect(new Set(ids).size).toBe(ids.length);
    expect(lost).toEqual([]);
    // Each is still styled by its own stylesheet, whose rules start with its id.
    for (const svg of drawings.slice(0, 2)) {
        expect(svg.querySelector('style')?.textContent).toContain(`#${svg.id} `);
        const shape = svg.querySelector('.node rect');
        expect(shape && getComputedStyle(shape).fill).toBe('rgb(236, 236, 255)');
    }
});

test('DIAG-1.1 diagrams drawn by one page and the next, after one ran out of time, share no ids', async () => {
    DIAGRAM_TIME_LIMITS.draw = 2000;
    setFakeDiagrams({ hangs: (source) => source.includes('RunsOut') });
    // Each that runs out ends the page, so the one after it is the first its new page draws.
    const labels = ['RunsOut1', 'AfterFirst', 'RunsOut2', 'AfterSecond'];
    const { scroller } = await show(labels.map(flowchart).join('\n\n'));
    await drawn(scroller, 4);
    expect(fakeDiagramsOpened()).toBe(3);
    const drawings = [...scroller.querySelectorAll('.arkdo-diagram > svg')];
    expect(drawings).toHaveLength(2);
    const { ids, lost } = idsIn(drawings);
    expect(new Set(ids).size).toBe(ids.length);
    expect(lost).toEqual([]);
});

test('DIAG-3.1 a diagram drawn again keeps the keyboard on its expand button', async () => {
    const { open, scroller } = await show(flowchart('Focused'));
    await drawn(scroller, 1);
    const was = scroller.querySelector<HTMLElement>('.arkdo-expand');
    was?.focus();
    await reload(open, flowchart('Focused, edited'));
    await drawnAs(scroller, ['Focused, edited']);
    const now = scroller.querySelector('.arkdo-expand');
    expect(now).not.toBe(was);
    expect(document.activeElement).toBe(now);
});

test('APP-5.5 VIEW-3.1 a Mermaid click link is followed by the app, in the document and the expanded view', async () => {
    const { scroller, followed, hovered } = await show(
        '```mermaid\nflowchart LR\n    A[Other] --> B[Web]\n    click A "other.md"\n    click B "https://example.com/" _blank\n```',
    );
    await drawn(scroller, 1);
    const inDocument = scroller.querySelectorAll('.arkdo-diagram a');
    expect(inDocument).toHaveLength(2);
    for (const link of inDocument) {
        link.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
        const click = new MouseEvent('click', { bubbles: true, cancelable: true });
        link.dispatchEvent(click);
        expect(click.defaultPrevented).toBe(true);
    }
    expect(hovered.filter((address) => address !== undefined)).toEqual(['C:\\docs\\other.md', 'https://example.com/']);
    scroller.querySelector<HTMLElement>('.arkdo-expand')?.click();
    await tick();
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    expandedView().querySelector('.canvas a')?.dispatchEvent(click);
    await tick();
    expect(click.defaultPrevented).toBe(true);
    expect(followed).toEqual([
        { kind: 'local', path: 'C:\\docs\\other.md', heading: undefined },
        { kind: 'web', url: 'https://example.com/' },
        { kind: 'local', path: 'C:\\docs\\other.md', heading: undefined },
    ]);
    expect(location.href).not.toContain('other.md');
});

test('DIAG-4.2 an expanded diagram that stops parsing shows its error, fitted at its own size', async () => {
    const { open, scroller } = await show(flowchart('Start'));
    await drawn(scroller, 1);
    scroller.querySelector<HTMLElement>('.arkdo-expand')?.click();
    await tick();
    await reload(open, '```mermaid\ngraph TD\n    A --> B -->\n```');
    await expect.poll(() => expandedView().querySelector('.arkdo-diagram-error')).not.toBeNull();
    [...expandedView().querySelectorAll<HTMLElement>('button')].find((button) => button.textContent === 'Fit')?.click();
    await tick();
    expect(parseInt(expandedView().querySelector('.zoom')?.textContent ?? '')).toBeLessThanOrEqual(200);
});

test('DIAG-4.2 the expanded view closes when its diagram is removed on disk', async () => {
    const { open, scroller } = await show(`${flowchart('Start')}\n\nText.`);
    await drawn(scroller, 1);
    scroller.querySelector<HTMLElement>('.arkdo-expand')?.click();
    await tick();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    await reload(open, 'Text.');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
});

test('TAB-1.3 until the document is first shown, the view says the reader is at the place it will return to', async () => {
    const { scroller, open } = await show(paragraphs(1, 40));
    scrollTo(scroller, 'Paragraph 20.', 10);
    const article = scroller.querySelector('article');
    if (!article) throw new Error('no document');
    const left = capturePlace(scroller, article);
    cleanup();

    const again = new OpenDocument(open.path);
    const readers: (Reader | undefined)[] = [];
    const screen = await render(DocumentView, {
        document: again,
        place: left,
        oncapture: (reader: Reader | undefined) => readers.push(reader),
        zoom: 100,
        width: '80',
        theme: 'light',
        onclose: () => undefined,
        onfollow: () => undefined,
        onheading: () => undefined,
        onwebimages: () => undefined,
        onreveal: () => undefined,
        oncopycode: () => undefined,
        onhover: () => undefined,
        oncontextmenu: () => undefined,
    });
    screen.container.style.height = '400px';
    screen.container.style.width = '600px';
    await tick();
    const reader = readers.at(-1);
    expect(reader?.document).toBe(again);
    expect(reader?.place()).toEqual(left);
    again.shown = { kind: 'rendered', ...(await renderMarkdown(paragraphs(1, 40))) };
    await tick();
    expect(reader?.place()?.text).toBe(left?.text);
});
