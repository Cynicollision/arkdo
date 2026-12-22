import { emit } from '@tauri-apps/api/event';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-svelte';
import App from './App.svelte';
import {
    deleteFakeFile,
    chooseFakeMenuItem,
    fakeContextMenus,
    fakeDialogsOpened,
    fakeMenuState,
    fakeRevealed,
    fakeSettings,
    fakeTitle,
    fakeWatched,
    installFakeCore,
    setFakeFile,
    setFakeUnreadable,
} from './fake/fake-core.ts';
import { isMac } from './lib/shortcuts.ts';

// The app stops listening to the core as it's unmounted, so it goes before the fake core does.
afterEach(() => {
    cleanup();
    clearMocks();
    vi.restoreAllMocks();
    delete document.documentElement.dataset.theme;
});

const path = 'C:\\docs\\notes.md';

function start(options: Parameters<typeof installFakeCore>[0]) {
    installFakeCore(options);
    return render(App);
}

test('FILE-1.3 opens the document the app was started with, and APP-2.1 names it in the title', async () => {
    const screen = await start({ files: { [path]: '# Notes\n\nHello.' }, startupPaths: [path] });
    await expect.element(screen.getByRole('heading', { name: 'Notes' })).toBeVisible();
    await expect.poll(() => fakeTitle()).toBe('notes.md — Arkdo');
});

test('APP-2.1 the title is Arkdo with nothing open', async () => {
    const screen = await start({ files: {} });
    await expect.element(screen.getByRole('button', { name: 'Open File…' })).toBeVisible();
    await expect.poll(() => fakeTitle()).toBe('Arkdo');
});

test('FILE-2.1 Open File… opens the document chosen in the dialog', async () => {
    const screen = await start({ files: { [path]: '# Chosen' }, picks: [path] });
    await screen.getByRole('button', { name: 'Open File…' }).click();
    await expect.element(screen.getByRole('heading', { name: 'Chosen' })).toBeVisible();
});

test('FILE-2.1 the File menu’s Open File… opens the dialog too', async () => {
    const screen = await start({ files: { [path]: '# From the menu' }, picks: [path] });
    await expect.element(screen.getByRole('button', { name: 'Open File…' })).toBeVisible();
    await emit('menu', 'open-file');
    await expect.element(screen.getByRole('heading', { name: 'From the menu' })).toBeVisible();
});

test('APP-3.1 Ctrl+O opens the dialog while a document has the focus, and the menu firing too opens no second one', async () => {
    const other = 'C:\\docs\\other.md';
    const screen = await start({
        files: { [path]: '# Notes', [other]: '# Other' },
        startupPaths: [path],
        picks: [other],
    });
    await expect.element(screen.getByRole('heading', { name: 'Notes' })).toBeVisible();
    const command = isMac() ? { metaKey: true } : { ctrlKey: true };
    const press = new KeyboardEvent('keydown', { key: 'o', bubbles: true, cancelable: true, ...command });
    document.querySelector('article')?.dispatchEvent(press);
    await emit('menu', 'open-file');
    expect(press.defaultPrevented).toBe(true);
    await expect.element(screen.getByRole('heading', { name: 'Other' })).toBeVisible();
    expect(fakeDialogsOpened()).toBe(1);
});

test('FILE-3.1 dropping a document on the window opens it', async () => {
    const screen = await start({ files: { [path]: '# Dropped' } });
    await expect.element(screen.getByRole('button', { name: 'Open File…' })).toBeVisible();
    await emit('tauri://drag-drop', { paths: [path], position: { x: 0, y: 0 } });
    await expect.element(screen.getByRole('heading', { name: 'Dropped' })).toBeVisible();
});

test('FILE-1.5 refuses a file that isn’t Markdown, and still opens the documents given with it', async () => {
    const other = 'C:\\docs\\notes.txt';
    const screen = await start({ files: { [other]: 'text', [path]: '# Notes' }, startupPaths: [other, path] });
    await expect.element(screen.getByText('Arkdo opens Markdown files (.md, .markdown)')).toBeVisible();
    await expect.element(screen.getByRole('heading', { name: 'Notes' })).toBeVisible();
});

test('FILE-6.1 and VIEW-5.1 a saved change is shown', async () => {
    const screen = await start({ files: { [path]: '# Before' }, startupPaths: [path] });
    await expect.element(screen.getByRole('heading', { name: 'Before' })).toBeVisible();
    expect(fakeWatched().has(path)).toBe(true);
    await setFakeFile(path, '# After');
    await expect.element(screen.getByRole('heading', { name: 'After' })).toBeVisible();
});

test('FILE-6.1 a document that can’t be watched is still shown, and says it won’t reload', async () => {
    const screen = await start({ files: { [path]: '# Shown' }, startupPaths: [path], unwatchable: [path] });
    await expect.element(screen.getByRole('heading', { name: 'Shown' })).toBeVisible();
    await expect
        .element(screen.getByText(/notes\.md can't be watched, so it won't reload when it changes/))
        .toBeVisible();
});

test('FILE-6.3 a deleted document keeps its content under a banner, and comes back when the file does', async () => {
    const screen = await start({ files: { [path]: '# Kept' }, startupPaths: [path] });
    await expect.element(screen.getByRole('heading', { name: 'Kept' })).toBeVisible();
    await deleteFakeFile(path);
    await expect.element(screen.getByText('This file was deleted or moved.')).toBeVisible();
    await expect.element(screen.getByRole('heading', { name: 'Kept' })).toBeVisible();
    await setFakeFile(path, '# Back');
    await expect.element(screen.getByRole('heading', { name: 'Back' })).toBeVisible();
    await expect.element(screen.getByText('This file was deleted or moved.')).not.toBeInTheDocument();
});

test('FILE-6.3 Close Tab closes a deleted document', async () => {
    const screen = await start({ files: { [path]: '# Gone' }, startupPaths: [path] });
    await expect.element(screen.getByRole('heading', { name: 'Gone' })).toBeVisible();
    await deleteFakeFile(path);
    // Held until the bar has been announced, which mustn't move the button from under the click.
    await screen.getByRole('button', { name: 'Close Tab' }).click({ delay: 250 });
    await expect.element(screen.getByRole('button', { name: 'Open File…' })).toBeVisible();
    expect(fakeWatched().has(path)).toBe(false);
});

test('VIEW-7.2 says when a file isn’t UTF-8', async () => {
    const screen = await start({ files: { [path]: { text: 'Caf\uFFFD', notUtf8: true } }, startupPaths: [path] });
    await expect.element(screen.getByText("This file isn't UTF-8, so some characters may be wrong.")).toBeVisible();
    await expect.element(screen.getByText('Caf\uFFFD')).toBeVisible();
});

test('VIEW-7.3 an empty file says so', async () => {
    const screen = await start({ files: { [path]: '' }, startupPaths: [path] });
    await expect.element(screen.getByText('This file is empty.')).toBeVisible();
});

test('VIEW-7.4 a file over 1 MB shows as plain text until Render Anyway', async () => {
    const big = `# Big\n\n${'word '.repeat(220_000)}`;
    const screen = await start({ files: { [path]: big }, startupPaths: [path] });
    await expect.element(screen.getByText(/too large to render quickly/)).toBeVisible();
    await expect.element(screen.getByText(/^# Big/)).toBeVisible();
    await screen.getByRole('button', { name: 'Render Anyway' }).click();
    // Rendering 1 MB takes a second or two on an idle machine, and far longer on a busy one.
    await expect.element(screen.getByRole('heading', { name: 'Big' }), { timeout: 50_000 }).toBeVisible();
}, 60_000);

test('VIEW-7.6 a file over 10 MB isn’t shown, and can be revealed', async () => {
    const screen = await start({ files: { [path]: '# Small' }, startupPaths: [path] });
    await expect.element(screen.getByRole('heading', { name: 'Small' })).toBeVisible();
    await setFakeFile(path, { text: '# Huge', size: 12.5 * 1024 * 1024 });
    await expect.element(screen.getByText('This file is too large to show (12.5 MB).')).toBeVisible();
    await expect.element(screen.getByRole('heading', { name: 'Small' })).not.toBeInTheDocument();
    await expect.element(screen.getByRole('heading', { name: 'Huge' })).not.toBeInTheDocument();
    await screen.getByRole('button', { name: isMac() ? 'Reveal in Finder' : 'Reveal in File Explorer' }).click();
    await expect.poll(fakeRevealed).toEqual([path]);
    await setFakeFile(path, '# Smaller');
    await expect.element(screen.getByRole('heading', { name: 'Smaller' })).toBeVisible();
    await expect.element(screen.getByText(/too large to show/)).not.toBeInTheDocument();
});

test('VIEW-7.5 a file that can’t be read says why and offers Retry', async () => {
    installFakeCore({ files: { [path]: '# Readable' }, startupPaths: [path] });
    setFakeUnreadable(path, 'locked');
    const screen = await render(App);
    await expect.element(screen.getByText("This file can't be read: locked")).toBeVisible();
    setFakeUnreadable(path, undefined);
    await screen.getByRole('button', { name: 'Retry' }).click();
    await expect.element(screen.getByRole('heading', { name: 'Readable' })).toBeVisible();
});

test("says so when the core doesn't answer", async () => {
    mockIPC(() => {
        throw new Error('no core');
    });
    const screen = await render(App);
    await expect.element(screen.getByRole('alert')).toMatchTextContent(/^The app's core didn't answer: /);
});

const command = () => (isMac() ? { metaKey: true } : { ctrlKey: true });

function press(key: string, modifiers: KeyboardEventInit = command()): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers });
    (document.querySelector('article') ?? document.body).dispatchEvent(event);
    return event;
}

async function opened(text = '# Notes\n\nHello.') {
    const screen = await start({ files: { [path]: text }, startupPaths: [path] });
    await expect.element(screen.getByRole('heading', { name: 'Notes' })).toBeVisible();
    return screen;
}

function articleZoom(): string {
    return getComputedStyle(document.querySelector('article') ?? document.body).zoom;
}

test('VIEW-6.3 and APP-2.5 Zoom In, Zoom Out and Actual Size zoom the document, and the status bar shows it', async () => {
    const screen = await opened();
    await chooseFakeMenuItem('zoom-in');
    await chooseFakeMenuItem('zoom-in');
    await expect.element(screen.getByRole('button', { name: 'Zoom 120%' })).toBeVisible();
    expect(articleZoom()).toBe('1.2');
    expect(fakeSettings().zoom).toBe(120);
    press('-');
    await expect.element(screen.getByRole('button', { name: 'Zoom 110%' })).toBeVisible();
    await chooseFakeMenuItem('actual-size');
    await expect.element(screen.getByRole('button', { name: 'Zoom 110%' })).not.toBeInTheDocument();
    expect(fakeSettings().zoom).toBe(100);
});

test('VIEW-6.3 the zoom stops at 50% and 300%', async () => {
    const screen = await start({ files: { [path]: '# Notes' }, startupPaths: [path], settings: { zoom: 290 } });
    await expect.element(screen.getByRole('button', { name: 'Zoom 290%' })).toBeVisible();
    press('=');
    press('+', { ...command(), shiftKey: true });
    await expect.element(screen.getByRole('button', { name: 'Zoom 300%' })).toBeVisible();
    for (let step = 0; step < 30; step++) await chooseFakeMenuItem('zoom-out');
    await expect.element(screen.getByRole('button', { name: 'Zoom 50%' })).toBeVisible();
});

test('APP-2.5 clicking the zoom resets it to 100%', async () => {
    const screen = await start({ files: { [path]: '# Notes' }, startupPaths: [path], settings: { zoom: 150 } });
    await screen.getByRole('button', { name: 'Zoom 150%' }).click();
    await expect.element(screen.getByRole('button', { name: 'Zoom 150%' })).not.toBeInTheDocument();
    expect(fakeSettings().zoom).toBe(100);
});

test('APP-3.3 Ctrl + mouse wheel zooms the document', async () => {
    const screen = await opened();
    const wheel = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true, ...command() });
    document.querySelector('article')?.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    await expect.element(screen.getByRole('button', { name: 'Zoom 110%' })).toBeVisible();
});

test('APP-3.3 pinching the Mac’s trackpad zooms the document, a step at most for each event', async () => {
    vi.spyOn(Navigator.prototype, 'platform', 'get').mockReturnValue('MacIntel');
    const screen = await opened();
    const pinch = (deltaY: number) => {
        const event = new WheelEvent('wheel', { deltaY, ctrlKey: true, bubbles: true, cancelable: true });
        document.querySelector('article')?.dispatchEvent(event);
        return event;
    };
    expect(pinch(-6).defaultPrevented).toBe(true);
    pinch(-6);
    await expect.element(screen.getByRole('button', { name: 'Zoom 110%' })).toBeVisible();
    pinch(-500);
    await expect.element(screen.getByRole('button', { name: 'Zoom 120%' })).toBeVisible();
});

test('APP-3.3 on Windows, pinching the touchpad zooms as on the Mac, and Ctrl + scrolling takes a notch a step', async () => {
    vi.spyOn(Navigator.prototype, 'platform', 'get').mockReturnValue('Win32');
    const screen = await opened();
    const turn = (deltaY: number) => {
        const event = new WheelEvent('wheel', { deltaY, ctrlKey: true, bubbles: true, cancelable: true });
        document.querySelector('article')?.dispatchEvent(event);
        return event;
    };
    expect(turn(-6).defaultPrevented).toBe(true);
    turn(-6);
    await expect.element(screen.getByRole('button', { name: 'Zoom 110%' })).toBeVisible();
    // With the key itself down, it's the wheel, so these two are far from a step.
    press('Control', { ctrlKey: true });
    turn(-6);
    turn(-6);
    document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', bubbles: true }));
    turn(-10);
    await expect.element(screen.getByRole('button', { name: 'Zoom 120%' })).toBeVisible();
});

test('VIEW-6.3 the zoom is the one stored, so it’s the same after a restart', async () => {
    const screen = await start({ files: { [path]: '# Notes' }, startupPaths: [path], settings: { zoom: 130 } });
    await expect.element(screen.getByRole('button', { name: 'Zoom 130%' })).toBeVisible();
    await expect.poll(articleZoom).toBe('1.3');
});

test('VIEW-2.2 View → Width changes the column and is stored', async () => {
    await opened();
    await chooseFakeMenuItem('width-full');
    await expect.poll(() => document.querySelector('.column')?.classList.contains('full')).toBe(true);
    expect(fakeSettings().width).toBe('full');
});

test('APP-1.3 View → Theme sets light or dark, or follows the system, and is stored', async () => {
    await opened();
    await chooseFakeMenuItem('theme-dark');
    await expect.poll(() => document.documentElement.dataset.theme).toBe('dark');
    expect(fakeSettings().theme).toBe('dark');
    await chooseFakeMenuItem('theme-system');
    await expect.poll(() => document.documentElement.dataset.theme).toBeUndefined();
});

test('APP-1.3 the stored theme applies at startup', async () => {
    await start({ files: {}, settings: { theme: 'light' } });
    await expect.poll(() => document.documentElement.dataset.theme).toBe('light');
});

test('APP-2.2 the status bar shows the path, and clicking it copies it and says Copied', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const screen = await opened();
    await screen.getByRole('button', { name: path }).click();
    await expect.poll(() => writeText).toHaveBeenCalledWith(path);
    await expect.element(screen.getByText('Copied')).toBeVisible();
    await expect.element(screen.getByText('Copied')).not.toBeInTheDocument();
});

test('APP-2.3 right-clicking the path opens its menu, whose items copy and reveal it', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const screen = await opened();
    await screen.getByRole('button', { name: path }).click({ button: 'right' });
    await expect.poll(fakeContextMenus).toEqual([{ kind: 'path', relative: false }]);
    await chooseFakeMenuItem('copy-path');
    expect(writeText).toHaveBeenCalledWith(path);
    await chooseFakeMenuItem('reveal-path');
    await expect.poll(() => fakeRevealed()).toEqual([path]);
});

test('APP-2.4 the status bar shows where a hovered link goes', async () => {
    const screen = await opened('# Notes\n\n[Setup](setup.md)');
    await screen.getByRole('link', { name: 'Setup' }).hover();
    await expect.element(screen.getByText('C:\\docs\\setup.md')).toBeVisible();
    await screen.getByRole('heading', { name: 'Notes' }).hover();
    await expect.element(screen.getByRole('button', { name: path })).toBeVisible();
});

test('FILE-7.1 File → Reveal in File Explorer shows the document in the file manager', async () => {
    await opened();
    await expect.poll(() => fakeMenuState().documentOpen).toBe(true);
    await chooseFakeMenuItem('reveal');
    await expect.poll(() => fakeRevealed()).toEqual([path]);
});

test('FILE-7.1 Reveal in File Explorer is greyed out with nothing open', async () => {
    const screen = await start({ files: {} });
    await expect.element(screen.getByRole('button', { name: 'Open File…' })).toBeVisible();
    expect(fakeMenuState().documentOpen).toBe(false);
});

test('VIEW-6.4 Copy Link copies where the link right-clicked goes', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const screen = await opened('# Notes\n\n[Web](https://example.com/a)');
    await screen.getByRole('link', { name: 'Web' }).click({ button: 'right' });
    // WebKit on the Mac selects the word right-clicked, as Safari does, so the menu may offer Copy too.
    await expect
        .poll(fakeContextMenus)
        .toEqual([{ kind: 'document', selection: expect.any(Boolean) as boolean, link: true, diagram: false }]);
    await chooseFakeMenuItem('copy-link');
    expect(writeText).toHaveBeenCalledWith('https://example.com/a');
});

test('DIAG-4.3 right-clicking a diagram offers Copy Source, which copies its Mermaid text', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const screen = await opened('# Notes\n\n```mermaid\ngraph TD\n    A --> B\n```');
    const diagram = screen.container.querySelector('.arkdo-mermaid');
    // The first diagram in a page waits for Mermaid to load in the diagrams' page.
    await expect.poll(() => diagram?.querySelector('svg'), { timeout: 30_000 }).toBeTruthy();
    diagram?.querySelector('svg')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(fakeContextMenus()).toEqual([{ kind: 'document', selection: false, link: false, diagram: true }]);
    await chooseFakeMenuItem('copy-source');
    expect(writeText).toHaveBeenCalledWith('graph TD\n    A --> B\n');
});

test('VIEW-6.2 Ctrl+A and Select All select the whole document and nothing outside it', async () => {
    await opened('# Notes\n\nHello.');
    // WebKit ends the text with the last block's line break.
    expect(press('a').defaultPrevented).toBe(true);
    expect(window.getSelection()?.toString()).toMatch(/^Notes\s+Hello\.\s*$/);
    window.getSelection()?.removeAllRanges();
    await chooseFakeMenuItem('select-all');
    expect(window.getSelection()?.toString()).toMatch(/^Notes\s+Hello\.\s*$/);
});

test('VIEW-6.1 Copy puts the selection on the clipboard as plain and formatted text', async () => {
    const write = vi.spyOn(navigator.clipboard, 'write').mockResolvedValue(undefined);
    await opened('# Notes\n\nSome **bold** text.');
    window.getSelection()?.selectAllChildren(document.querySelector('article p') ?? document.body);
    await chooseFakeMenuItem('copy');
    await expect.poll(() => write.mock.calls.length).toBe(1);
    const [item] = write.mock.calls[0]?.[0] ?? [];
    expect(item?.types).toEqual(['text/plain', 'text/html']);
    expect(await (await item?.getType('text/plain'))?.text()).toBe('Some bold text.');
    expect(await (await item?.getType('text/html'))?.text()).toContain('<strong>bold</strong>');
});

test('VIEW-6.1 Copy keeps the formatting of text selected inside one element', async () => {
    const write = vi.spyOn(navigator.clipboard, 'write').mockResolvedValue(undefined);
    await opened('# Notes\n\nSome **bold** and a [link](https://example.com/).');
    const select = (element: Element | null | undefined) => {
        const text = element?.firstChild;
        if (!text) throw new Error('nothing to select');
        const range = document.createRange();
        range.setStart(text, 1);
        range.setEnd(text, 3);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);
    };
    const html = async () => {
        const [item] = write.mock.calls.at(-1)?.[0] ?? [];
        return (await item?.getType('text/html'))?.text();
    };
    select(document.querySelector('article strong'));
    await chooseFakeMenuItem('copy');
    await expect.poll(() => write.mock.calls.length).toBe(1);
    expect(await html()).toBe('<p><strong>ol</strong></p>');
    select(document.querySelector('article a'));
    await chooseFakeMenuItem('copy');
    await expect.poll(() => write.mock.calls.length).toBe(2);
    expect(await html()).toBe('<p><a href="https://example.com/">in</a></p>');
});

test('VIEW-6.1 Ctrl+C with math selected gives the clipboard its TeX source', async () => {
    await opened('# Notes\n\nThe area is $x^2$ here.');
    window.getSelection()?.selectAllChildren(document.querySelector('article p') ?? document.body);
    let text: string | undefined;
    const heard = (event: ClipboardEvent) => (text = event.clipboardData?.getData('text/plain'));
    window.addEventListener('copy', heard);
    onTestFinished(() => window.removeEventListener('copy', heard));
    await userEvent.keyboard(isMac() ? '{Meta>}c{/Meta}' : '{Control>}c{/Control}');
    await expect.poll(() => text?.trim()).toBe('The area is $x^2$ here.');
});

test('VIEW-1.4 a code block’s Copy button copies its code, and says so if it couldn’t', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const screen = await opened('# Notes\n\n```js\nconst a = 1;\n```');
    const button = document.querySelector<HTMLElement>('.arkdo-copy');
    button?.click();
    expect(writeText).toHaveBeenCalledWith('const a = 1;\n');
    writeText.mockRejectedValue(new Error('not allowed'));
    button?.click();
    await expect.element(screen.getByText("That couldn't be copied: Error: not allowed")).toBeVisible();
    await expect.element(screen.getByRole('button', { name: 'Reload Window' })).not.toBeInTheDocument();
});

test('APP-4.4 an unexpected error says so and offers Reload Window', async () => {
    const screen = await start({ files: {} });
    await expect.element(screen.getByRole('button', { name: 'Open File…' })).toBeVisible();
    window.dispatchEvent(new ErrorEvent('error', { message: 'the tabs broke', error: new Error('the tabs broke') }));
    await expect.element(screen.getByText('Something went wrong: Error: the tabs broke')).toBeVisible();
    await expect.element(screen.getByRole('button', { name: 'Reload Window' })).toBeVisible();
});
