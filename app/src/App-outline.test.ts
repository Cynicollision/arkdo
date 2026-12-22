import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import { userEvent } from 'vitest/browser';
import './app.css';
import App from './App.svelte';
import {
    chooseFakeMenuItem,
    fakeSettings,
    fakeStarted,
    installFakeCore,
    setFakeFile,
    type FakeCoreOptions,
} from './fake/fake-core.ts';
import { isMac } from './lib/shortcuts.ts';

// The outline (VIEW-8), in the window as a whole.

afterEach(() => {
    cleanup();
    clearMocks();
    vi.restoreAllMocks();
});

const path = 'C:\\docs\\notes.md';

const filler = (n: number) =>
    Array.from({ length: n }, (_, i) => `Filler ${i}. ${'Some words. '.repeat(12)}`).join('\n\n');

/** A long document: an h1, then sections of filler under h2s and an h3. */
const long = [
    '# Notes',
    filler(3),
    '## Alpha',
    filler(6),
    '### Alpha detail',
    filler(6),
    '## Beta',
    filler(6),
    '## Gamma',
    filler(6),
    '## Omega',
    'The end.',
].join('\n\n');

async function start(text: string, options: FakeCoreOptions = {}) {
    installFakeCore({ files: { [path]: text }, startupPaths: [path], ...options });
    const screen = await render(App);
    screen.container.style.height = '500px';
    screen.container.style.width = '900px';
    await expect.poll(() => document.querySelector('article')?.textContent ?? '').not.toBe('');
    return screen;
}

const panel = () => document.querySelector<HTMLElement>('aside.outline');
const rows = () => [...document.querySelectorAll<HTMLElement>('aside.outline [role="treeitem"]')];
const names = () => rows().map((row) => row.textContent.trim());
const marked = () => document.querySelector('aside.outline .current')?.textContent.trim();
const focused = () => (document.activeElement as HTMLElement | null)?.textContent.trim();
const scroller = () => document.querySelector<HTMLElement>('.document-pane .scroller')!;
/** Where a heading is, from the document area's top. */
const fromTop = (text: string) => {
    const heading = [...document.querySelectorAll('article h1, article h2, article h3')].find(
        (element) => element.textContent.trim() === text,
    );
    return heading!.getBoundingClientRect().top - scroller().getBoundingClientRect().top;
};

function press(key: string, options: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
}
const showOutlineKeys = () => press('B', { shiftKey: true, ...(isMac() ? { metaKey: true } : { ctrlKey: true }) });
const back = () => press(isMac() ? '[' : 'ArrowLeft', isMac() ? { metaKey: true } : { altKey: true });

test('VIEW-8.1 the outline lists the headings in order, indented by nesting, and named as they read', async () => {
    await start(
        [
            '# Title[^1]',
            '## Emoji :tada: and `code`',
            '###### Deep',
            '## Math $x^2$',
            '## ![Logo](logo.png)',
            '<h2></h2>',
            'A footnote[^1].',
            '[^1]: The note.',
        ].join('\n\n'),
        { settings: { outline: true } },
    );
    await expect.poll(names).toEqual(['Title', 'Emoji 🎉 and code', 'Deep', 'Math x^2', 'Logo']);
    expect(rows().map((row) => row.getAttribute('aria-level'))).toEqual(['1', '2', '3', '2', '2']);
    expect(rows().map((row) => row.style.paddingLeft)).toEqual(['8px', '22px', '36px', '22px', '22px']);
    expect(rows()[1]?.title).toBe('Emoji 🎉 and code');
});

test('VIEW-8.1 a document with no headings says so, as one shown as plain text does', async () => {
    await start('Just a paragraph.', { settings: { outline: true } });
    await expect.poll(() => panel()?.textContent).toContain('No headings in this document');
    await setFakeFile(path, `# Heading\n\n${'Words. '.repeat(200_000)}`);
    await expect.poll(() => document.querySelector('article pre') !== null).toBe(true);
    expect(panel()?.textContent).toContain('No headings in this document');
});

test('VIEW-8.4 VIEW-8.5 Show Outline and its keys show and hide it, remembered, moving the keyboard in and out', async () => {
    await start(long);
    expect(panel()).toBeNull();
    await chooseFakeMenuItem('show-outline');
    await expect.poll(panel).not.toBeNull();
    expect(fakeSettings().outline).toBe(true);
    // At the top, no heading is above the area's top, so the keyboard goes to the first.
    await expect.poll(focused).toBe('Notes');
    expect(marked()).toBeUndefined();
    showOutlineKeys();
    await expect.poll(panel).toBeNull();
    expect(fakeSettings().outline).toBe(false);
    expect(document.activeElement).toBe(scroller());
    showOutlineKeys();
    await expect.poll(panel).not.toBeNull();
    await expect.poll(focused).toBe('Notes');
    // The × hides it too.
    panel()?.querySelector<HTMLElement>('button[aria-label="Hide Outline"]')?.click();
    await expect.poll(panel).toBeNull();
    expect(document.activeElement).toBe(scroller());
});

test('VIEW-8.4 hiding it leaves the keyboard alone if the outline didn’t have it', async () => {
    await start(long, { settings: { outline: true } });
    await expect.poll(() => rows().length).toBe(6);
    const box = document.createElement('input');
    document.body.append(box);
    box.focus();
    await chooseFakeMenuItem('show-outline');
    await expect.poll(panel).toBeNull();
    expect(document.activeElement).toBe(box);
    box.remove();
});

test('VIEW-8.3 VIEW-8.4 the heading the reader is under is marked, and showing the outline puts the keyboard on it', async () => {
    await start(long);
    scroller().scrollTop += fromTop('Beta') + 40;
    await chooseFakeMenuItem('show-outline');
    await expect.poll(marked).toBe('Beta');
    await expect.poll(focused).toBe('Beta');
    scroller().scrollTop += fromTop('Alpha detail') - 1;
    await expect.poll(marked).toBe('Alpha detail');
    scroller().scrollTop = 0;
    await expect.poll(marked).toBeUndefined();
});

test('VIEW-8.2 VIEW-8.4 the tree’s keys move, Enter goes to a heading with a step for Back, and Esc returns to the document', async () => {
    await start(long);
    await chooseFakeMenuItem('show-outline');
    await expect.poll(focused).toBe('Notes');
    press('ArrowDown');
    await expect.poll(focused).toBe('Alpha');
    press('End');
    await expect.poll(focused).toBe('Omega');
    press('Home');
    await expect.poll(focused).toBe('Notes');
    press('g');
    await expect.poll(focused).toBe('Gamma');
    press('ArrowUp');
    await expect.poll(focused).toBe('Beta');
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => Math.abs(fromTop('Beta'))).toBeLessThan(2);
    expect(marked()).toBe('Beta');
    // The keyboard stays in the outline.
    expect(focused()).toBe('Beta');
    back();
    await expect.poll(() => scroller().scrollTop).toBe(0);
    await expect.poll(marked).toBeUndefined();
    press('Escape');
    expect(document.activeElement).toBe(scroller());
    expect(panel()).not.toBeNull();
});

test('VIEW-8.4 Esc goes to the heading just chosen, or to the document once it’s been scrolled', async () => {
    await start(long);
    await chooseFakeMenuItem('show-outline');
    await expect.poll(focused).toBe('Notes');
    press('b');
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => Math.abs(fromTop('Beta'))).toBeLessThan(2);
    expect(document.activeElement?.getAttribute('role')).toBe('treeitem');
    press('Escape');
    expect(document.activeElement?.tagName).toBe('H2');
    expect(focused()).toBe('Beta');
    await chooseFakeMenuItem('show-outline');
    await chooseFakeMenuItem('show-outline');
    await expect.poll(() => document.activeElement?.getAttribute('role')).toBe('treeitem');
    scroller().scrollTop += 40;
    press('Escape');
    expect(document.activeElement).toBe(scroller());
});

test('VIEW-8.3 a heading chosen near the end stays marked until the document is scrolled', async () => {
    await start(long, { settings: { outline: true } });
    await expect.poll(() => rows().length).toBe(6);
    rows()
        .find((row) => row.textContent.trim() === 'Omega')
        ?.click();
    await expect.poll(marked).toBe('Omega');
    // It can't reach the top, but it's still the one marked a few frames on.
    expect(fromTop('Omega')).toBeGreaterThan(2);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(marked()).toBe('Omega');
    scroller().scrollTop -= 200;
    await expect.poll(marked).toBe('Gamma');
});

test('VIEW-8.3 a heading chosen near the end stays marked through a reload that moves the document', async () => {
    await start(long, { settings: { outline: true } });
    await expect.poll(() => rows().length).toBe(6);
    rows()
        .find((row) => row.textContent.trim() === 'Omega')
        ?.click();
    await expect.poll(marked).toBe('Omega');
    const at = scroller().scrollTop;
    await setFakeFile(path, long.replace('## Alpha', `Added.\n\n${filler(3)}\n\n## Alpha`));
    await expect.poll(() => scroller().scrollTop).toBeGreaterThan(at);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(marked()).toBe('Omega');
});

test('VIEW-8.3 a heading in a closed <details> is never the one marked, nor hides those below it', async () => {
    const hidden = `<details><summary>More</summary>\n\n## Hidden\n\n${filler(20)}\n\n## Hidden too\n\n</details>`;
    await start(['# Notes', filler(3), hidden, '## Below', filler(20)].join('\n\n'), { settings: { outline: true } });
    await expect.poll(() => rows().length).toBe(4);
    scroller().scrollTop += fromTop('Below') + 40;
    await expect.poll(marked).toBe('Below');
});

test('VIEW-8.3 a reload updates the outline, and the keyboard stays on the same heading', async () => {
    await start(long, { settings: { outline: true } });
    await expect.poll(() => rows().length).toBe(6);
    rows()
        .find((row) => row.textContent.trim() === 'Gamma')
        ?.focus();
    await setFakeFile(path, long.replace('## Beta', '## Added\n\nNew text.\n\n## Beta'));
    await expect.poll(names).toEqual(['Notes', 'Alpha', 'Alpha detail', 'Added', 'Beta', 'Gamma', 'Omega']);
    expect(focused()).toBe('Gamma');
});

test('VIEW-8.5 its edge resizes it within its limits, from the keyboard and by dragging, and the width is remembered', async () => {
    await start(long, { settings: { outline: true, outlineWidth: 590 } });
    await expect.poll(() => panel()?.style.width).toBe('590px');
    const edge = panel()!.querySelector<HTMLElement>('[role="separator"]')!;
    expect(edge.getAttribute('aria-label')).toBe('Resize the outline');
    edge.focus();
    // Its edge is at its left, so ← widens it.
    await userEvent.keyboard('{ArrowLeft}');
    await expect.poll(() => fakeSettings().outlineWidth).toBe(600);
    await userEvent.keyboard('{ArrowRight}');
    await expect.poll(() => fakeSettings().outlineWidth).toBe(590);
    const { left, top } = edge.getBoundingClientRect();
    const at = (x: number) => ({ clientX: x, clientY: top + 50, pointerId: 1, bubbles: true });
    edge.dispatchEvent(new PointerEvent('pointerdown', { button: 0, ...at(left) }));
    edge.dispatchEvent(new PointerEvent('pointermove', at(left + 1000)));
    await expect.poll(() => panel()?.style.width).toBe('160px');
    edge.dispatchEvent(new PointerEvent('pointerup', at(left + 1000)));
    await expect.poll(() => fakeSettings().outlineWidth).toBe(160);
});

test('VIEW-8.5 in a narrow window the document keeps 240 px, and the outline is left out with less than 120 px', async () => {
    const screen = await start(long, { settings: { outline: true, sidebar: false } });
    await expect.poll(() => panel()?.offsetWidth).toBeGreaterThan(200);
    const pane = () => document.querySelector<HTMLElement>('.document-pane')!;
    screen.container.style.width = '420px';
    await expect.poll(() => pane().offsetWidth).toBeGreaterThanOrEqual(239);
    expect(panel()!.offsetWidth).toBeLessThan(200);
    screen.container.style.width = '340px';
    await expect.poll(() => panel()!.offsetWidth).toBe(0);
    expect(fakeSettings().outline).toBe(true);
});

test('VIEW-8.4 Show Outline does nothing with no document open', async () => {
    installFakeCore({ files: {}, startupPaths: [] });
    await render(App);
    await expect.poll(fakeStarted).toBe(true);
    await chooseFakeMenuItem('show-outline');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fakeSettings().outline).toBe(false);
});

test('VIEW-8.4 two headings with the same id are each reached with the keys', async () => {
    await start(['<h2 id="same">First</h2>', '<h2 id="same">Second</h2>', '## Third'].join('\n\n'), {
        settings: { outline: true },
    });
    await expect.poll(names).toEqual(['First', 'Second', 'Third']);
    rows()[0]?.focus();
    press('ArrowDown');
    await expect.poll(focused).toBe('Second');
    press('ArrowDown');
    await expect.poll(focused).toBe('Third');
});

test('VIEW-8.2 choosing a heading in a closed <details> opens it and goes there', async () => {
    await start([filler(8), '<details><summary>More</summary>', '## Hidden', filler(8), '</details>'].join('\n\n'), {
        settings: { outline: true },
    });
    await expect.poll(names).toEqual(['Hidden']);
    const details = document.querySelector('article details') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    rows()[0]?.click();
    await expect.poll(() => details.open).toBe(true);
    await expect.poll(() => Math.abs(fromTop('Hidden'))).toBeLessThan(2);
    expect(marked()).toBe('Hidden');
});

test('VIEW-8.4 with no headings, showing the outline gives it the keyboard, and Esc returns it to the document', async () => {
    await start('Just a paragraph.');
    await chooseFakeMenuItem('show-outline');
    await expect.poll(() => document.activeElement?.textContent).toBe('No headings in this document');
    press('Escape');
    expect(document.activeElement).toBe(scroller());
    expect(panel()).not.toBeNull();
});

test('VIEW-8.3 Back to where the document already is takes away the mark of the heading chosen', async () => {
    await start(long, { settings: { outline: true } });
    await expect.poll(() => rows().length).toBe(6);
    scroller().scrollTop = scroller().scrollHeight;
    await expect.poll(marked).toBe('Gamma');
    rows()
        .find((row) => row.textContent.trim() === 'Omega')
        ?.click();
    await expect.poll(marked).toBe('Omega');
    // At the end already, choosing Omega didn't move the document, and nor does going Back.
    back();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(marked()).toBe('Gamma');
});

test('VIEW-8.4 Show Outline does nothing while an expanded diagram covers the window', async () => {
    await start('# Title');
    const cover = document.createElement('div');
    cover.setAttribute('aria-modal', 'true');
    cover.tabIndex = -1;
    document.body.append(cover);
    cover.focus();
    await chooseFakeMenuItem('show-outline');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(cover);
    cover.remove();
});

test('VIEW-8.4 another tab’s outline starts at the heading its reader is under', async () => {
    const other = 'C:\\docs\\other.md';
    await start(long, {
        files: { [path]: long, [other]: long.replace('# Notes', '# Other') },
        startupPaths: [path, other],
        settings: { outline: true },
    });
    // The last document given is the active one.
    await expect.poll(() => rows()[0]?.textContent.trim()).toBe('Other');
    rows()
        .find((row) => row.textContent.trim() === 'Alpha')
        ?.click();
    await chooseFakeMenuItem('previous-tab');
    await expect.poll(() => rows()[0]?.textContent.trim()).toBe('Notes');
    scroller().scrollTop += fromTop('Beta') + 40;
    await expect.poll(marked).toBe('Beta');
    const stop = rows().find((row) => row.tabIndex === 0);
    expect(stop?.textContent.trim()).toBe('Beta');
});
