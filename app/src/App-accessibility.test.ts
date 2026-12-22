import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import { commands, page, userEvent } from 'vitest/browser';
import './app.css';
import App from './App.svelte';
import {
    chooseFakeMenuItem,
    deleteFakeFile,
    fakeStarted,
    installFakeCore,
    setFakeFile,
    type FakeCoreOptions,
} from './fake/fake-core.ts';
import About from './lib/About.svelte';
import Preferences from './lib/Preferences.svelte';

// What a screen reader is told, reduced motion and larger text (APP-9.2, APP-9.3).

declare module 'vitest/browser' {
    interface BrowserCommands {
        reduceMotion: (reduce: boolean) => Promise<void>;
    }
}

afterEach(async () => {
    cleanup();
    clearMocks();
    await commands.reduceMotion(false);
});

const repo = 'C:\\repo';
const [a, b] = [`${repo}\\a.md`, `${repo}\\b.md`];
const outside = 'C:\\elsewhere\\notes.md';
const paragraphs = Array.from({ length: 40 }, (_, i) => `Ark ${i}.`).join('\n\n');
const text = `# Top\n\n[Down](#lower)\n\n${paragraphs}\n\n## Lower\n\n[After](a.md)\n\n${paragraphs}`;
const files = { [a]: '# a', [b]: text, [outside]: '# Notes' };

async function started(options: FakeCoreOptions = {}) {
    installFakeCore({ files, startupPaths: [repo, a, b], ...options });
    const screen = await render(App);
    screen.container.style.height = '500px';
    screen.container.style.width = '900px';
    await expect.poll(fakeStarted).toBe(true);
    await expect.poll(() => document.querySelector('article')?.textContent).toBeTruthy();
    return screen;
}

const said = () => [...document.querySelectorAll('[data-announcer] p')].map((one) => one.textContent);
const tabs = () => [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.getAttribute('aria-label'));

/** A control's name as a screen reader has it, near enough: its label, what labels it, or its words. */
function nameOf(control: Element): string {
    const labelled = control.getAttribute('aria-labelledby');
    return (
        control.getAttribute('aria-label') ??
        (labelled && document.getElementById(labelled)?.textContent) ??
        ((control as HTMLInputElement).labels?.[0]?.textContent || control.textContent)
    ).trim();
}

const CONTROLS =
    'button, input, select, [role="tab"], [role="treeitem"], [role="separator"], [role="dialog"], [role="tabpanel"], [role="tablist"], [role="tree"], [tabindex="0"]:not([aria-hidden])';
const unnamed = () =>
    [...document.querySelectorAll(CONTROLS)]
        .filter((control) => !control.closest('article') && nameOf(control) === '')
        .map((control) => control.outerHTML.slice(0, 200));

test('APP-9.2 every control has a name, in the window, on Home, in Preferences and in About', async () => {
    await started({ settings: { outline: true, zoom: 110 }, settingsNote: 'Set aside.' });
    expect(unnamed()).toEqual([]);
    await chooseFakeMenuItem('find');
    await chooseFakeMenuItem('search-folder');
    await expect.poll(() => document.querySelector('.find')).not.toBeNull();
    expect(unnamed()).toEqual([]);
    await chooseFakeMenuItem('quick-open');
    await expect.poll(() => document.querySelector('.quick-open')).not.toBeNull();
    expect(unnamed()).toEqual([]);
    cleanup();
    installFakeCore({ files });
    const home = await render(App);
    await expect.element(home.getByRole('button', { name: 'Open Folder…' })).toBeVisible();
    expect(unnamed()).toEqual([]);
    cleanup();
    for (const small of [Preferences, About]) {
        installFakeCore();
        await render(small);
        await expect.poll(() => document.querySelectorAll('button').length).toBeGreaterThan(0);
        expect(unnamed()).toEqual([]);
        cleanup();
    }
});

test('APP-9.2 a tab says its marks in words, and the document is its panel', async () => {
    await started({ startupPaths: [repo, a, outside] });
    await expect.poll(tabs).toEqual(['a.md', 'notes.md, elsewhere, outside the open folder']);
    await deleteFakeFile(outside);
    await expect.poll(tabs).toContain('notes.md, elsewhere, outside the open folder, deleted or moved');
    await expect.poll(said).toContain('This file was deleted or moved.');
    const panel = document.getElementById('document-panel')!;
    expect(panel.getAttribute('role')).toBe('tabpanel');
    expect(panel.getAttribute('aria-label')).toBe('notes.md');
    expect(document.querySelector('[aria-selected="true"][role="tab"]')?.getAttribute('aria-controls')).toBe(panel.id);
});

test('APP-9.2 a reload that changed the document is said, once for many in a row, and opening one isn’t', async () => {
    await started();
    await setFakeFile(b, `${text}\n\nMore`);
    await expect.poll(said).toEqual(['Document updated']);
    await setFakeFile(b, `${text}\n\nMore and more`);
    await expect.poll(() => document.querySelector('article p:last-child')?.textContent).toBe('More and more');
    await new Promise((done) => setTimeout(done, 300));
    expect(said()).toEqual(['Document updated']);
});

test('APP-9.2 a reload while another app is in front is said once the window is back', async () => {
    await started();
    vi.mocked(document.hasFocus).mockReturnValue(false);
    await setFakeFile(b, `${text}\n\nMore`);
    await expect.poll(() => document.querySelector('article p:last-child')?.textContent).toBe('More');
    await new Promise((done) => setTimeout(done, 300));
    expect(said()).toEqual([]);
    vi.mocked(document.hasFocus).mockReturnValue(true);
    window.dispatchEvent(new FocusEvent('focus'));
    await expect.poll(said).toEqual(['Document updated']);
});

test('APP-9.2 the zoom and what a search found are said', async () => {
    const screen = await started();
    await chooseFakeMenuItem('zoom-in');
    await chooseFakeMenuItem('zoom-in');
    await expect.poll(said).toEqual(['Zoom 120%']);
    await chooseFakeMenuItem('search-folder');
    await screen.getByRole('textbox', { name: 'Search' }).fill('lower');
    await expect.poll(said).toContain('2 results in 1 document');
    await expect.element(screen.getByRole('treeitem', { name: 'b.md, 2 results' })).toBeVisible();
    await screen.getByRole('textbox', { name: 'Search' }).fill('nowhere to be found');
    await expect.poll(said).toContain('No results');
});

test('APP-9.2 the same outcome of a search is said again in another scope, and after clearing the box', async () => {
    const screen = await started();
    await chooseFakeMenuItem('search-folder');
    const box = screen.getByRole('textbox', { name: 'Search' });
    const times = () => said().filter((one) => one === 'No results').length;
    await box.fill('nowhere to be found');
    await expect.poll(times).toBe(1);
    await screen.getByText('Open documents').click();
    await expect.poll(times).toBe(2);
    await box.fill('');
    await box.fill('nowhere to be found');
    await expect.poll(times).toBe(3);
});

test('FILE-5 APP-9.2 a scan that’s stopped says so', async () => {
    const screen = await started({ holdScan: true });
    await screen.getByRole('button', { name: 'Stop' }).click();
    await expect
        .poll(said)
        .toContainEqual(expect.stringMatching(/^Scan stopped at \d+ files\. The tree is incomplete\.$/));
});

test('APP-9.2 a block too wide for the document has a name while it’s a stop for Tab, and a table stays one', async () => {
    const wide = `\`\`\`\n${'wide '.repeat(200)}\n\`\`\`\n\n| ${'wide'.repeat(200)} |\n|---|\n| b |`;
    await started({ files: { ...files, [b]: wide } });
    await expect.poll(() => document.querySelector('article pre')?.getAttribute('aria-label')).toBe('Code');
    expect(document.querySelector('article pre')?.getAttribute('role')).toBe('group');
    const table = document.querySelector<HTMLElement>('article table')!;
    expect(table.tabIndex).toBe(0);
    expect(table.hasAttribute('role')).toBe(false);
});

test('VIEW-3.2 a link to a heading gives it the keyboard, so Tab goes on from it, through a reload', async () => {
    await started();
    document.querySelector<HTMLElement>('article a')!.focus();
    await userEvent.keyboard('{Enter}');
    const lower = () => document.querySelector<HTMLElement>('article h2')!;
    await expect.poll(() => document.activeElement === lower()).toBe(true);
    expect(getComputedStyle(lower()).outlineStyle).toBe('none');
    await setFakeFile(b, text.replace('# Top', '# New top'));
    await expect.poll(() => document.querySelector('article h1')?.textContent).toBe('New top');
    expect(document.activeElement).toBe(lower());
    const after = [...document.querySelectorAll<HTMLElement>('article a')].at(-1)!;
    after.focus();
    expect(lower().hasAttribute('tabindex')).toBe(false);
});

test('APP-9.3 nothing moves under reduced motion, a diagram’s edges included', async () => {
    const moving = '```mermaid\nflowchart LR\n    A e1@--> B\n    e1@{ animate: true }\n```';
    await started({ files: { ...files, [b]: moving } });
    await expect.poll(() => document.querySelector('.arkdo-diagram svg'), { timeout: 30_000 }).not.toBeNull();
    const running = () => document.getAnimations().length;
    expect(running()).toBeGreaterThan(0);
    await commands.reduceMotion(true);
    await expect.poll(running).toBe(0);
});

test('APP-9.3 no style in the interface moves without saying what it does under reduced motion', () => {
    const styles = import.meta.glob<string>(['./**/*.svelte', './**/*.css'], {
        query: '?raw',
        import: 'default',
        eager: true,
    });
    const moves = Object.entries(styles)
        .filter(([, style]) => /^\s*(animation|transition)[a-z-]*:/m.test(style))
        .filter(([, style]) => !style.includes('prefers-reduced-motion: reduce'))
        .map(([file]) => file);
    expect(moves).toEqual([]);
});

/** The controls that show but reach outside their part of the window, or whose words are cut off top or bottom. */
function cutOff(container: HTMLElement): string[] {
    return [...container.querySelectorAll<HTMLElement>('button, input, select, .message, .name, .label')]
        .filter((element) => !element.closest('article, .scroller, .tree, .list, .results, .spoken'))
        .filter((element) => element.getClientRects().length > 0)
        .filter((element) => {
            const part = (element.closest('aside, .tabs, .find, .quick-open') ?? container).getBoundingClientRect();
            const { left, right, top, bottom } = element.getBoundingClientRect();
            return (
                left < part.left - 1 ||
                right > part.right + 1 ||
                top < part.top - 1 ||
                bottom > part.bottom + 1 ||
                element.scrollHeight > element.clientHeight + 4
            );
        })
        .map((element) => element.outerHTML.slice(0, 160));
}

// Windows' webview makes the whole page larger by the text size, so the page has that much less room. The
// smallest window grows with it (`text_size.rs`), so there the page has as much as ever.
const LARGER = 1.5;
test('APP-9.3 with text at 150% the whole interface fits, in the usual window and the smallest', async () => {
    for (const [width, height] of [
        [1100 / LARGER, 800 / LARGER],
        [480, 360],
    ] as const) {
        await page.viewport(Math.round(width), Math.round(height));
        const screen = await started({ settings: { outline: true, zoom: 110 } });
        const { container } = screen;
        container.style.width = `${width}px`;
        container.style.height = `${height}px`;
        await deleteFakeFile(b);
        await expect.element(screen.getByRole('button', { name: 'Close Tab' })).toBeVisible();
        expect(cutOff(container)).toEqual([]);
        await chooseFakeMenuItem('find');
        await expect.poll(() => document.querySelector('.find')).not.toBeNull();
        expect(cutOff(container)).toEqual([]);
        await chooseFakeMenuItem('search-folder');
        await expect.poll(() => document.querySelector('[data-part="search"]')).not.toBeNull();
        expect(cutOff(container)).toEqual([]);
        await chooseFakeMenuItem('quick-open');
        await expect.poll(() => document.querySelector('.quick-open')).not.toBeNull();
        expect(cutOff(container)).toEqual([]);
        cleanup();
        clearMocks();
    }
});
