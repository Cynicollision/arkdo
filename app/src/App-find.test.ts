import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import { userEvent } from 'vitest/browser';
import './app.css';
import App from './App.svelte';
import { chooseFakeMenuItem, installFakeCore, setFakeFile } from './fake/fake-core.ts';
import { isMac } from './lib/shortcuts.ts';

// Find in the document (SRCH-1), in the window as a whole. What counts as a match is in `find-text.test.ts`.

afterEach(() => {
    cleanup();
    clearMocks();
    vi.restoreAllMocks();
});

const path = 'C:\\docs\\notes.md';
const other = 'C:\\docs\\other.md';

const filler = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => `Filler ${from + i}. ${'Some words. '.repeat(12)}`).join('\n\n');

async function start(files: Record<string, string>, startupPaths = [path]) {
    installFakeCore({ files, startupPaths });
    const screen = await render(App);
    screen.container.style.height = '500px';
    screen.container.style.width = '800px';
    await expect.poll(() => document.querySelector('article')?.textContent ?? '').not.toBe('');
    return screen;
}

function press(key: string, options: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
}
const command = () => (isMac() ? { metaKey: true } : { ctrlKey: true });

const bar = () => document.querySelector<HTMLElement>('[role="search"]');
const box = () => bar()?.querySelector('input') ?? null;
const count = () => bar()?.querySelector('[role="status"]')?.textContent;
const scroller = () => document.querySelector<HTMLElement>('.document-pane .scroller')!;

/** The highlighted text: every match, or the current one's. */
function highlighted(name = 'arkdo-find'): string[] {
    return [...(CSS.highlights.get(name) ?? [])].map((at) => rangeOf(at).toString());
}
function rangeOf(at: AbstractRange): Range {
    const range = document.createRange();
    range.setStart(at.startContainer, at.startOffset);
    range.setEnd(at.endContainer, at.endOffset);
    return range;
}
/** The current match's range. */
function current(): Range {
    const [at] = CSS.highlights.get('arkdo-find-current') ?? [];
    if (!at) throw new Error('there is no current match');
    return rangeOf(at);
}
/** The text of the block the current match is in. */
const currentBlock = () => current().startContainer.parentElement?.closest('p, li, td, pre, h1, h2')?.textContent;

function expectCurrentInView(): void {
    const match = current().getBoundingClientRect();
    const area = scroller().getBoundingClientRect();
    expect(match.height).toBeGreaterThan(0);
    expect(match.top).toBeGreaterThanOrEqual(area.top);
    expect(match.bottom).toBeLessThanOrEqual(area.bottom);
    const over = bar()!.getBoundingClientRect();
    const apart =
        match.bottom <= over.top || match.top >= over.bottom || match.right <= over.left || match.left >= over.right;
    expect(apart).toBe(true);
}

async function find(text: string): Promise<void> {
    press('f', command());
    await expect.poll(() => document.activeElement === box() && box() !== null).toBe(true);
    await userEvent.fill(box()!, text);
}

test('SRCH-1.1 Ctrl+F opens the find bar with its box focused, and the menu’s Find… does too', async () => {
    await start({ [path]: 'Some text.' });
    expect(press('f', command()).defaultPrevented).toBe(true);
    await expect.poll(() => document.activeElement === box() && box() !== null).toBe(true);
    press('Escape');
    await expect.poll(bar).toBeNull();
    await chooseFakeMenuItem('find');
    await expect.poll(() => document.activeElement === box() && box() !== null).toBe(true);
});

test('SRCH-1.1 the bar is filled with the selected text, and what’s in it is selected', async () => {
    await start({ [path]: 'One fish.\n\nTwo fish.' });
    const second = document.querySelectorAll('article p')[1]!.firstChild!;
    window.getSelection()?.setBaseAndExtent(second, 4, second, 8);
    press('f', command());
    await expect.poll(() => box()?.value).toBe('fish');
    await expect.poll(() => [box()?.selectionStart, box()?.selectionEnd]).toEqual([0, 4]);
    // The one selected is the current one.
    expect(count()).toBe('2 of 2');
});

test('SRCH-1.2 every match is highlighted, the current one by itself too, with a count', async () => {
    await start({ [path]: 'A cat, a Cat and a dog.' });
    await find('cat');
    await expect.poll(count).toBe('1 of 2');
    expect(highlighted()).toEqual(['cat', 'Cat']);
    expect(highlighted('arkdo-find-current')).toEqual(['cat']);
    await userEvent.fill(box()!, 'cow');
    await expect.poll(count).toBe('No results');
    expect(highlighted()).toEqual([]);
    expect(highlighted('arkdo-find-current')).toEqual([]);
});

test('SRCH-1.3 Enter and F3 go to the next match, with Shift to the one before, wrapping around', async () => {
    await start({ [path]: `needle one\n\n${filler(1, 30)}\n\nneedle two\n\n${filler(31, 60)}\n\nneedle three` });
    await find('needle');
    await expect.poll(count).toBe('1 of 3');
    press('Enter');
    await expect.poll(count).toBe('2 of 3');
    expect(currentBlock()).toBe('needle two');
    expectCurrentInView();
    press('F3');
    await expect.poll(count).toBe('3 of 3');
    expectCurrentInView();
    press('F3');
    await expect.poll(count).toBe('1 of 3');
    press('Enter', { shiftKey: true });
    await expect.poll(count).toBe('3 of 3');
    press('F3', { shiftKey: true });
    await expect.poll(count).toBe('2 of 3');
    await chooseFakeMenuItem('find-next');
    await expect.poll(count).toBe('3 of 3');
});

test('SRCH-1.3 F3 with the bar closed opens it again with the last text, and goes to a match', async () => {
    await start({ [path]: `${filler(1, 30)}\n\nneedle one\n\nneedle two` });
    await find('needle');
    press('Escape');
    await expect.poll(bar).toBeNull();
    scroller().scrollTop = 0;
    press('F3');
    await expect.poll(() => box()?.value).toBe('needle');
    await expect.poll(count).toBe('1 of 2');
    expectCurrentInView();
});

test('SRCH-1.4 the toggles are on the bar and on their keys while it’s focused', async () => {
    await start({ [path]: 'cat Cat concat' });
    await find('cat');
    await expect.poll(count).toBe('1 of 3');
    const held = isMac() ? { altKey: true, metaKey: true } : { altKey: true };
    press(isMac() ? 'ç' : 'c', { code: 'KeyC', ...held });
    await expect.poll(count).toBe('1 of 2');
    press(isMac() ? '∑' : 'w', { code: 'KeyW', ...held });
    await expect.poll(count).toBe('1 of 1');
    const toggle = (name: string) => bar()!.querySelector<HTMLElement>(`[aria-label="${name}"]`)!;
    expect(toggle('Match Case').ariaPressed).toBe('true');
    toggle('Match Case').click();
    await expect.poll(count).toBe('1 of 2');
});

test('SRCH-1.4 the keyboard stays in the box after clicking the bar’s buttons', async () => {
    const screen = await start({ [path]: 'cat Cat concat' });
    await find('cat');
    const held = isMac() ? { altKey: true, metaKey: true } : { altKey: true };
    for (const name of ['Match Case', 'Whole Word', 'Next Match', 'Previous Match']) {
        await screen.getByRole('button', { name }).click();
        expect(document.activeElement).toBe(box());
    }
    await expect.poll(count).toBe('1 of 1');
    press(isMac() ? 'ç' : 'c', { code: 'KeyC', ...held });
    await expect.poll(count).toBe('1 of 2');
    // From the document too, a click on the bar brings the keyboard to it.
    box()!.blur();
    await screen.getByRole('button', { name: 'Whole Word' }).click();
    await expect.poll(() => document.activeElement).toBe(box());
});

test('SRCH-1.1 a footnote’s mark in the selected text is left out of the box', async () => {
    await start({ [path]: 'A word[^1] here.\n\n[^1]: The note[^1] itself.' });
    const select = (node: Node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(range);
    };
    select(document.querySelector('article p')!);
    press('f', command());
    await expect.poll(() => box()?.value).toBe('A word here.');
    await expect.poll(count).toBe('1 of 1');
    // Nor is the arrow back to it.
    select(document.querySelector('article li p')!);
    press('f', command());
    await expect.poll(() => box()?.value).toBe('The note itself.');
    await expect.poll(count).toBe('1 of 1');
    // A mark alone is nothing to find, so the box keeps what it had.
    select(document.querySelector('[data-footnote-ref]')!.firstChild!);
    press('f', command());
    await expect.poll(count).toBe('1 of 1');
    expect(box()?.value).toBe('The note itself.');
});

test('SRCH-1.1 the box has room for what’s typed, beside its count and toggles', async () => {
    await start({ [path]: 'A needle in some hay.' });
    await find('needle in some hay');
    await expect.poll(count).toBe('1 of 1');
    expect(box()!.scrollWidth).toBeLessThanOrEqual(box()!.clientWidth);
});

// The Mac's webview leaves the old colors on the page unless a highlight is emptied before another takes its place.
// The browsers the tests run in don't, so what's checked is that it was emptied.
test('SRCH-1.2 a highlight that’s replaced or cleared is emptied first', async () => {
    await start({ [path]: 'An install here.\n\nAnother install.' });
    await find('install');
    await expect.poll(count).toBe('1 of 2');
    const first = CSS.highlights.get('arkdo-find-current')!;
    press('Enter');
    await expect.poll(count).toBe('2 of 2');
    expect(first.size).toBe(0);
    const [all, second] = ['arkdo-find', 'arkdo-find-current'].map((name) => CSS.highlights.get(name)!);
    await userEvent.fill(box()!, 'nowhere');
    await expect.poll(count).toBe('No results');
    expect([all!.size, second!.size]).toEqual([0, 0]);
});

test('SRCH-1.5 a collapsed details opens when the current match is inside it, and not for the others', async () => {
    const details = (text: string) => `<details>\n<summary>More</summary>\n\n${text}\n\n</details>`;
    await start({ [path]: `needle first\n\n${details('needle hidden')}\n\n${details('needle deeper')}` });
    await find('needle');
    await expect.poll(count).toBe('1 of 3');
    const open = () => [...document.querySelectorAll('details')].map((each) => each.open);
    expect(open()).toEqual([false, false]);
    // Those out of sight aren't highlighted, which WebKit would paint over the summary.
    expect(highlighted()).toHaveLength(1);
    press('Enter');
    await expect.poll(open).toEqual([true, false]);
    expectCurrentInView();
    expect(highlighted()).toHaveLength(2);
    // One the reader opens shows its matches too.
    document.querySelectorAll('details')[1]!.open = true;
    await expect.poll(() => highlighted().length).toBe(3);
});

test('SRCH-1.5 a match out of sight in a wide code block is scrolled to sideways', async () => {
    await start({ [path]: `\`\`\`\n${'x'.repeat(300)} needle\n\`\`\`` });
    await find('needle');
    await expect.poll(() => document.querySelector('pre')!.scrollLeft).toBeGreaterThan(0);
    const [match, block] = [current(), document.querySelector('pre')!].map((each) => each.getBoundingClientRect());
    expect(match!.right).toBeLessThanOrEqual(block!.right);
});

test('SRCH-1.1 the bar moves down when the current match can’t be scrolled from under it', async () => {
    await start({ [path]: `${'word '.repeat(60)}\n\n${filler(1, 30)}` });
    await find('nowhere');
    await expect.poll(count).toBe('No results');
    const place = () => bar()!.getBoundingClientRect().top;
    const before = place();
    // The first line runs the column's whole width, so one of its matches is under the bar.
    await userEvent.fill(box()!, 'word');
    let lowest = before;
    for (let at = 0; at < 12; at++) {
        press('Enter');
        await new Promise((resolve) => requestAnimationFrame(resolve));
        expectCurrentInView();
        lowest = Math.max(lowest, place());
    }
    expect(scroller().scrollTop).toBe(0);
    expect(lowest).toBeGreaterThan(before);
});

test('SRCH-1.6 Esc closes the bar and clears the highlights, wherever the focus is', async () => {
    await start({ [path]: 'A needle.' });
    await find('needle');
    await expect.poll(() => highlighted()).toEqual(['needle']);
    box()!.blur();
    press('Escape');
    await expect.poll(bar).toBeNull();
    expect(highlighted()).toEqual([]);
    expect(highlighted('arkdo-find-current')).toEqual([]);
});

test('SRCH-1.6 the highlights follow a live reload, on the same match, without moving the reader', async () => {
    const before = `needle one\n\n${filler(1, 20)}\n\nA needle two and needle three here.\n\n${filler(21, 40)}`;
    await start({ [path]: before });
    await find('needle');
    press('Enter');
    press('Enter');
    await expect.poll(count).toBe('3 of 3');
    const top = current().getBoundingClientRect().top;
    // A match is added above, and the current one's own paragraph grows.
    await setFakeFile(path, `A new needle.\n\n${before.replace('three here.', 'three here, and more.')}`);
    await expect.poll(count).toBe('4 of 4');
    expect(currentBlock()).toContain('and more');
    expect(highlighted()).toHaveLength(4);
    expect(Math.abs(current().getBoundingClientRect().top - top)).toBeLessThan(2);
    // The current one goes.
    await setFakeFile(path, 'needle alone');
    await expect.poll(count).toBe('1 of 1');
});

test('SRCH-1.6 a reload keeps the details open that the current match is in', async () => {
    const markdown = '<details>\n<summary>More</summary>\n\nA needle.\n\n</details>';
    await start({ [path]: markdown });
    await find('needle');
    await expect.poll(() => document.querySelector('details')?.open).toBe(true);
    await setFakeFile(path, `Added.\n\n${markdown}`);
    await expect.element(document.querySelector<HTMLElement>('article')!).toMatchTextContent('Added.');
    await expect.poll(() => document.querySelector('details')?.open).toBe(true);
});

test('SRCH-1.7 the text carries over to another tab, with its focus, and F3 goes to the first match there', async () => {
    const screen = await start({ [path]: 'needle here', [other]: `${filler(1, 30)}\n\nneedle there\n\nneedle again` }, [
        path,
        other,
    ]);
    await screen.getByRole('tab', { name: 'notes.md' }).click();
    await expect.poll(() => document.querySelector('article')?.textContent).toContain('needle here');
    await find('needle');
    await expect.poll(count).toBe('1 of 1');
    await chooseFakeMenuItem('next-tab');
    await expect.poll(count).toBe('1 of 2');
    expect(document.activeElement).toBe(box());
    // Showing the tab doesn't move the reader.
    expect(scroller().scrollTop).toBe(0);
    press('F3');
    await expect.poll(() => scroller().scrollTop).toBeGreaterThan(0);
    expect(count()).toBe('1 of 2');
    expectCurrentInView();
    press('F3');
    await expect.poll(count).toBe('2 of 2');
});

test('VIEW-6.2 Select All in the find bar selects its text, not the document', async () => {
    await start({ [path]: 'A needle.' });
    await find('needle');
    box()!.setSelectionRange(0, 0);
    await chooseFakeMenuItem('select-all');
    await expect.poll(() => [box()!.selectionStart, box()!.selectionEnd]).toEqual([0, 6]);
});

test('SRCH-1.1 nothing opens on Home', async () => {
    installFakeCore({ files: {} });
    const screen = await render(App);
    await expect.element(screen.getByRole('button', { name: 'Open File…' })).toBeVisible();
    expect(press('f', command()).defaultPrevented).toBe(true);
    press('F3');
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(bar()).toBeNull();
});

test('SRCH-1.2 a common letter in a 1 MB document is found without holding the window up', async () => {
    const line = 'The quick brown fox jumps over the lazy dog, then everyone sees the needle here. ';
    await start({ [path]: `${line.repeat(6)}\n\n`.repeat(2000) });
    await expect.poll(() => document.querySelectorAll('article p').length, { timeout: 30_000 }).toBe(2000);
    press('f', command());
    await expect.poll(box).not.toBeNull();
    const began = performance.now();
    const input = box()!;
    input.value = 'e';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    const took = performance.now() - began;
    expect(took).toBeLessThan(1500);
    // Emptying a highlight of many is as quick.
    const cleared = performance.now();
    input.value = 'needle';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    expect(performance.now() - cleared).toBeLessThan(1500);
}, 60_000);

test('SRCH-1.2 the current match isn’t highlighted while a closed details hides it', async () => {
    await start({ [path]: 'needle', [other]: '<details>\n<summary>More</summary>\n\nA needle.\n\n</details>' }, [
        other,
        path,
    ]);
    await find('needle');
    await chooseFakeMenuItem('next-tab');
    await expect.poll(() => document.querySelector('details')).not.toBeNull();
    await expect.poll(count).toBe('1 of 1');
    const now = () => highlighted('arkdo-find-current');
    expect(now()).toEqual([]);
    press('F3');
    await expect.poll(now).toEqual(['needle']);
    document.querySelector('details')!.open = false;
    await expect.poll(now).toEqual([]);
    document.querySelector('details')!.open = true;
    await expect.poll(now).toEqual(['needle']);
});

test('SRCH-1.1 the bar never opens over the current match, with the selected text or F3', async () => {
    await start({ [path]: `${'a '.repeat(400)}\n\n${filler(1, 30)}` });
    await find('zzz');
    const place = bar()!.getBoundingClientRect();
    press('Escape');
    await expect.poll(bar).toBeNull();
    // A letter under where the bar will be.
    const node = document.querySelector('article p')!.firstChild!;
    const range = document.createRange();
    let at = -2;
    let rect: DOMRect;
    do {
        at += 2;
        range.setStart(node, at);
        range.setEnd(node, at + 1);
        rect = range.getBoundingClientRect();
    } while (rect.left < place.left + 40 || rect.bottom < place.top + 8);
    expect(rect.top).toBeLessThan(place.bottom);
    window.getSelection()?.setBaseAndExtent(node, at, node, at + 1);
    press('f', command());
    await expect.poll(count).toBe(`${at / 2 + 1} of 400`);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expectCurrentInView();
});

test('SRCH-1.1 F3 with the bar closed doesn’t open it over the match it goes to', async () => {
    // One wide line, so its only match is at the top right, where the bar floats.
    await start({ [path]: `${'i'.repeat(95)} needle\n\n${filler(1, 30)}` });
    await find('needle');
    press('Escape');
    await expect.poll(bar).toBeNull();
    press('F3');
    await expect.poll(count).toBe('1 of 1');
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expectCurrentInView();
});

test.for([50, 300])('SRCH-1.5 a wide code block is scrolled to the match at %i% zoom too', async (zoom) => {
    installFakeCore({
        files: { [path]: `\`\`\`\n${'x'.repeat(900)} needle ${'y'.repeat(900)}\n\`\`\`` },
        startupPaths: [path],
    });
    const screen = await render(App);
    screen.container.style.height = '500px';
    screen.container.style.width = '800px';
    await expect.poll(() => document.querySelector('pre')).not.toBeNull();
    const steps = (zoom - 100) / 10;
    for (let step = 0; step < Math.abs(steps); step++) await chooseFakeMenuItem(steps > 0 ? 'zoom-in' : 'zoom-out');
    await expect.poll(() => getComputedStyle(document.querySelector('article')!).zoom).toBe(String(zoom / 100));
    await find('needle');
    await expect.poll(count).toBe('1 of 1');
    const [match, block] = [current(), document.querySelector('pre')!].map((each) => each.getBoundingClientRect());
    expect(match!.left).toBeGreaterThanOrEqual(block!.left);
    expect(match!.right).toBeLessThanOrEqual(block!.right);
});

test('VIEW-6.4 the document menu’s Select All selects the document, though the find bar has the keyboard', async () => {
    await start({ [path]: 'A needle in hay.' });
    await find('needle');
    await chooseFakeMenuItem('select-document');
    await expect.poll(() => window.getSelection()?.toString().trim()).toBe('A needle in hay.');
});
