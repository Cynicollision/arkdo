import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import { userEvent } from 'vitest/browser';
import './app.css';
import App from './App.svelte';
import {
    chooseFakeMenuItem,
    deleteFakeFile,
    fakeSearches,
    fakeSettings,
    fakeStarted,
    installFakeCore,
    setFakeFile,
    setFakeFilesUnreported,
    type FakeCoreOptions,
} from './fake/fake-core.ts';
import { isMac } from './lib/shortcuts.ts';

// Searching the folder (SRCH-2), in the window as a whole. What counts as a match is the core's (`search.rs`).

afterEach(() => {
    cleanup();
    clearMocks();
});

const repo = 'C:\\repo';
const guide = `${repo}\\docs\\guide.md`;
const readme = `${repo}\\README.md`;
const filler = Array.from({ length: 40 }, (_, i) => `Filler ${i}. ${'Some words. '.repeat(12)}`).join('\n\n');
const files = {
    [readme]: '# Read me\n\nAn ark and an **ark**',
    [guide]: `# Guide\n\n${filler}\n\nOne ark, another ark\nand a third ark\n\n- the last ark\n\n[here](ark.md)`,
    [`${repo}\\docs\\step-10.md`]: 'ten arks',
    [`${repo}\\docs\\step-2.md`]: 'two arks',
    'C:\\loose.md': 'A loose ark',
};

async function started(options: FakeCoreOptions = {}) {
    installFakeCore({ files, startupPaths: [repo], ...options });
    const screen = await render(App);
    screen.container.style.height = '500px';
    screen.container.style.width = '900px';
    await expect.poll(fakeStarted).toBe(true);
    await expect.poll(() => document.querySelector('.sidebar, .document-pane')).not.toBeNull();
    return screen;
}

function press(key: string, options: KeyboardEventInit = {}): void {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
    (document.activeElement ?? document.body).dispatchEvent(event);
}

const panel = () => document.querySelector<HTMLElement>('aside[aria-label="Search"]');
const tree = () => document.querySelector<HTMLElement>('aside[aria-label="Folder"]');
const box = () => panel()?.querySelector<HTMLInputElement>('input[type="text"]') ?? null;
const total = () => panel()?.querySelector('.total')?.textContent;
/** The rows of the results: a document's as its name, folder and count, and a result's as its text. */
const rows = () =>
    [...(panel()?.querySelectorAll('[role="treeitem"]') ?? [])].map((row) =>
        row.classList.contains('document')
            ? [...row.querySelectorAll('span:not(.icon)')].map((part) => part.textContent).join('|')
            : `  ${row.textContent.trim()}`,
    );
const findCount = () => document.querySelector('.find [role="status"]')?.textContent;
const current = () =>
    [...(CSS.highlights.get('arkdo-find-current') ?? [])].map(
        (range) => range.startContainer.parentElement?.textContent,
    );

async function search(text: string): Promise<void> {
    press('f', { shiftKey: true, ...(isMac() ? { metaKey: true } : { ctrlKey: true }) });
    await expect.poll(() => document.activeElement === box() && box() !== null).toBe(true);
    await userEvent.fill(box()!, text);
}

const result = (text: string) =>
    [...panel()!.querySelectorAll<HTMLElement>('.result')].find((row) => row.textContent.includes(text))!;

test('SRCH-2.1 the panel takes the tree’s place, and Esc or the arrow goes back to it as it was', async () => {
    const screen = await started();
    await screen.getByRole('treeitem', { name: 'docs' }).click();
    await screen.getByRole('button', { name: 'Search Folder' }).click();
    await expect.poll(() => document.activeElement === box()).toBe(true);
    expect(tree()?.offsetWidth).toBe(0);
    expect(panel()?.offsetWidth).toBeGreaterThan(100);
    press('Escape');
    await expect.poll(panel).toBeNull();
    await expect.element(screen.getByRole('treeitem', { name: 'guide.md' })).toBeVisible();
    await chooseFakeMenuItem('search-folder');
    await screen.getByRole('button', { name: 'Back to the folder' }).click();
    await expect.poll(panel).toBeNull();
});

test('SRCH-2.1 SRCH-2.2 with no folder open the sidebar shows for the search alone, in the open documents', async () => {
    const screen = await started({ startupPaths: ['C:\\loose.md'] });
    expect(document.querySelector('.sidebar')).toBeNull();
    await search('ark');
    await expect.poll(total).toBe('1 result in 1 document');
    expect(panel()?.querySelector('[role="radiogroup"]')).toBeNull();
    await screen.getByRole('button', { name: 'Close Search' }).click();
    await expect.poll(() => document.querySelector('.sidebar')).toBeNull();
});

test('SRCH-2.1 a hidden sidebar shows for the search, and hiding it again leaves the setting be', async () => {
    await started({ settings: { sidebar: false }, startupPaths: [repo, readme] });
    await search('ark');
    await chooseFakeMenuItem('show-sidebar');
    await expect.poll(() => document.querySelector('.sidebar')).toBeNull();
    expect(fakeSettings().sidebar).toBe(false);
});

test('SRCH-2.1 Home has no search', async () => {
    await started({ startupPaths: ['C:\\loose.md'] });
    await search('ark');
    await chooseFakeMenuItem('close-tab');
    await expect.poll(panel).toBeNull();
    await chooseFakeMenuItem('search-folder');
    expect(panel()).toBeNull();
});

test('SRCH-2.2 SRCH-2.4 results are under their documents, in the tree’s order, with counts and a total', async () => {
    const screen = await started({ startupPaths: [repo, 'C:\\loose.md'] });
    await search('ark');
    await expect.poll(total).toBe('9 results in 4 documents');
    expect(rows()).toEqual([
        'guide.md|docs|5',
        '  One ark, another ark',
        '  One ark, another ark',
        '  and a third ark',
        '  - the last ark',
        '  ark.md',
        'step-2.md|docs|1',
        '  two arks',
        'step-10.md|docs|1',
        '  ten arks',
        'README.md||2',
        '  An ark and an ark',
        '  An ark and an ark',
    ]);
    expect(panel()?.querySelector('mark')?.textContent).toBe('ark');
    // A document's row collapses its results.
    await screen.getByRole('treeitem', { name: /guide\.md/ }).click();
    await expect.poll(() => rows()[1]).toBe('step-2.md|docs|1');
    await screen.getByText('Open documents').click();
    await expect.poll(rows).toEqual(['loose.md|C:\\|1', '  A loose ark']);
});

test('SRCH-2.3 Match Case and Whole Word narrow the search, and nothing found says so', async () => {
    const screen = await started();
    await search('ark');
    await expect.poll(total).toBe('9 results in 4 documents');
    await screen.getByRole('button', { name: 'Whole Word' }).click();
    await expect.poll(total).toBe('7 results in 2 documents');
    press('c', isMac() ? { altKey: true, metaKey: true, code: 'KeyC' } : { altKey: true });
    await userEvent.fill(box()!, 'Ark');
    await expect.poll(total).toBe('No results');
    await userEvent.fill(box()!, '');
    await expect.poll(total).toBe('');
});

test('SRCH-2.5 a result opens its document with the find bar at that match, and leaves the focus in the results', async () => {
    const screen = await started();
    await search('ark');
    await expect.poll(total).toBe('9 results in 4 documents');
    result('third').click();
    await expect.element(screen.getByRole('heading', { name: 'Guide' })).toBeInTheDocument();
    // The third of the paragraph's matches, though the paragraph starts a line before it.
    await expect.poll(findCount).toBe('3 of 4');
    expect(document.querySelector('.document-pane .scroller')!.scrollTop).toBeGreaterThan(500);
    expect(document.activeElement).toBe(result('third'));
    expect(result('third').getAttribute('aria-selected')).toBe('true');
    // In the document already shown, and on to the next one from the keyboard.
    press('ArrowDown');
    expect(document.activeElement).toBe(result('last'));
    result('last').click();
    await expect.poll(findCount).toBe('4 of 4');
    expect(current()).toEqual(['the last ark']);
    // The second in bold, in another document.
    [...panel()!.querySelectorAll<HTMLElement>('.result')].at(-1)!.click();
    await expect.element(screen.getByRole('heading', { name: 'Read me' })).toBeVisible();
    await expect.poll(findCount).toBe('2 of 2');
    expect(current()).toEqual(['ark']);
});

test('SRCH-2.5 a result in a link’s address goes to the block it’s in', async () => {
    const screen = await started();
    await search('ark.md');
    await expect.poll(total).toBe('1 result in 1 document');
    result('ark.md').click();
    await expect.element(screen.getByRole('link', { name: 'here' })).toBeVisible();
    await expect.poll(findCount).toBe('No results');
    expect(document.querySelector('.document-pane .scroller')!.scrollTop).toBeGreaterThan(500);
});

test('SRCH-2.5 a result in a file shown as plain text goes to its line', async () => {
    const path = `${repo}\\large.md`;
    const text = `# Large\n\n${filler}\n\nsee [one](needle.md)\n\n**the** needle`;
    await started({ files: { [path]: { text, size: 2 * 1024 * 1024 } } });
    await search('needle');
    await expect.poll(total).toBe('2 results in 1 document');
    result('the needle').click();
    // The address is found as text here, since the source is what's shown.
    await expect.poll(findCount).toBe('2 of 2');
});

test('SRCH-2.5 a result beside a footnote’s mark, in one, or in front matter is gone to', async () => {
    const text = `---\ntitle: One ark\ntags: [ark]\n---\n\nAn ark[^1] and arks\n\n${filler}\n\n[^1]: The note's ark`;
    await started({ files: { [readme]: text } });
    await search('ark');
    await expect.poll(total).toBe('5 results in 1 document');
    result('tags').click();
    await expect.poll(findCount).toBe('2 of 5');
    [...panel()!.querySelectorAll<HTMLElement>('.result')][3]!.click();
    await expect.poll(findCount).toBe('4 of 5');
    await userEvent.fill(box()!, 'ark and');
    await expect.poll(total).toBe('1 result in 1 document');
    result('An ark').click();
    await expect.poll(findCount).toBe('1 of 1');
    await userEvent.fill(box()!, 'note');
    await expect.poll(() => panel()?.querySelector('mark')?.textContent).toBe('note');
    result('note').click();
    await expect.poll(findCount).toBe('1 of 1');
});

test('SRCH-2.7 the result last opened keeps its mark when one is added above it', async () => {
    await started();
    await search('ark');
    await expect.poll(total).toBe('9 results in 4 documents');
    result('third').click();
    await expect.poll(() => result('third').getAttribute('aria-selected')).toBe('true');
    await setFakeFile(guide, `A new ark\n\n${files[guide]}`);
    await expect.poll(total).toBe('10 results in 4 documents');
    const marked = [...panel()!.querySelectorAll('[aria-selected="true"]')];
    expect(marked.map((row) => row.textContent.trim())).toEqual(['and a third ark']);
});

test('SRCH-2.6 a search can be stopped, keeping what it found, and started again', async () => {
    const screen = await started({ holdSearch: true });
    await search('ark');
    await expect.element(screen.getByText('Searching… 4 of 4 files')).toBeVisible();
    await screen.getByRole('button', { name: 'Stop' }).click();
    await expect.element(screen.getByText('Search stopped. There may be more results.')).toBeVisible();
    expect(total()).toBe('9 results in 4 documents');
    await screen.getByRole('button', { name: 'Search Again' }).click();
    await expect.element(screen.getByText('Searching… 4 of 4 files')).toBeVisible();
});

test('SRCH-2.7 only a document that changes is searched again, and one added or deleted comes or goes', async () => {
    await started();
    await search('ark');
    await expect.poll(total).toBe('9 results in 4 documents');
    const before = fakeSearches().length;
    await setFakeFile(readme, 'One ark');
    await expect.poll(total).toBe('8 results in 4 documents');
    expect(
        fakeSearches()
            .slice(before)
            .map(({ paths, changed }) => ({ paths, changed })),
    ).toEqual([{ paths: [readme], changed: true }]);
    await setFakeFile(`${repo}\\new.md`, 'A new ark');
    await expect.poll(total).toBe('9 results in 5 documents');
    await deleteFakeFile(guide);
    await expect.poll(total).toBe('4 results in 4 documents');
    await setFakeFile(readme, 'None');
    await expect.poll(total).toBe('3 results in 3 documents');
    // Changes the watcher missed are found as the folder is walked again.
    await setFakeFilesUnreported({ [readme]: 'ark ark' });
    await expect.poll(total).toBe('5 results in 4 documents');
});

test('SRCH-2.7 changes made while the panel is closed are there when it opens, and open documents follow their tabs', async () => {
    await started({ startupPaths: ['C:\\loose.md'] });
    await search('ark');
    await expect.poll(total).toBe('1 result in 1 document');
    press('Escape');
    await expect.poll(panel).toBeNull();
    await setFakeFile('C:\\loose.md', 'ark ark ark');
    await chooseFakeMenuItem('search-folder');
    await expect.poll(total).toBe('3 results in 1 document');
    await setFakeFile('C:\\loose.md', 'ark');
    await expect.poll(total).toBe('1 result in 1 document');
});

test('SRCH-2.5 a result in a document that changed behind another waits for its reload', async () => {
    const screen = await started({ startupPaths: [repo, guide, readme] });
    await expect.element(screen.getByRole('heading', { name: 'Read me' })).toBeVisible();
    await screen.getByRole('tab', { name: 'guide.md' }).click();
    await expect.element(screen.getByRole('heading', { name: 'Guide' })).toBeVisible();
    await screen.getByRole('tab', { name: 'README.md' }).click();
    await expect.element(screen.getByRole('heading', { name: 'Read me' })).toBeVisible();
    await search('ark');
    await expect.poll(total).toBe('9 results in 4 documents');
    await setFakeFile(guide, `${files[guide]}\n\nA newer ark`);
    await expect.poll(total).toBe('10 results in 4 documents');
    result('newer').click();
    await expect.poll(current).toEqual(['A newer ark']);
    expect(findCount()).toBe('5 of 5');
});

test('SRCH-2.6 results from searches of changed documents count towards the limit too', async () => {
    await started({ files: { [readme]: 'ark\n'.repeat(6000) } });
    await search('ark');
    await expect.poll(total).toBe('6,000 results in 1 document');
    await setFakeFile(`${repo}\\new.md`, 'ark\n'.repeat(6000));
    await expect.poll(total).toBe('10,000 results in 2 documents');
    await expect.poll(() => panel()?.querySelector('.foot')?.textContent).toContain('Stopped at 10,000 results');
});

test('SRCH-2.7 a folder walked again has its documents read once, as none of them just changed', async () => {
    await started();
    await search('ark');
    await expect.poll(total).toBe('9 results in 4 documents');
    const before = fakeSearches().length;
    await setFakeFilesUnreported({ [readme]: 'ark' });
    await expect.poll(total).toBe('8 results in 4 documents');
    const walked = fakeSearches().slice(before);
    expect(walked.length).toBeGreaterThan(0);
    expect(walked.filter(({ changed }) => changed)).toEqual([]);
});

test('SRCH-2.6 going Home stops the search, and what’s opened after is searched from scratch', async () => {
    await started({ startupPaths: ['C:\\loose.md'], holdSearch: true });
    await search('ark');
    await expect.poll(total).toBe('1 result in 1 document');
    await chooseFakeMenuItem('close-tab');
    await expect.poll(panel).toBeNull();
    await chooseFakeMenuItem('reopen-tab');
    await expect.poll(() => document.querySelector('.document-pane')).not.toBeNull();
    await chooseFakeMenuItem('search-folder');
    await expect.poll(total).toBe('1 result in 1 document');
});

test('SRCH-2 the results are used from the keyboard', async () => {
    await started();
    await search('ark');
    await expect.poll(total).toBe('9 results in 4 documents');
    const focused = () => document.activeElement?.textContent.trim().replace(/\s+/g, ' ');
    press('ArrowDown');
    expect(focused()).toContain('guide.md');
    press('ArrowLeft');
    await expect.poll(() => rows()[1]).toBe('step-2.md|docs|1');
    press('ArrowDown');
    press('ArrowRight');
    expect(focused()).toBe('two arks');
    press('End');
    expect(focused()).toBe('An ark and an ark');
    press('ArrowLeft');
    expect(focused()).toContain('README.md');
    press('Home');
    press('ArrowUp');
    expect(document.activeElement).toBe(box());
});
