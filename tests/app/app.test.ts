/** The built app, end to end: what only the real core, webview and front end together can show. */
import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { expect } from 'vitest';
import { test } from './arkdo.ts';

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const row = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true });

/** The tabs as a screen reader says them, the pinned ones first. */
const tabs = (page: Page) =>
    page.getByRole('tab').evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')));

test('FILE-1.3, DIAG-1.1 a document given on the command line is shown, with its diagram', async ({ arkdo }) => {
    const file = path.join(arkdo.folder, 'notes.md');
    await writeFile(file, '# Notes\n\n```mermaid\ngraph TD\n    A[Start here] --> B[End here]\n```\n');
    await arkdo.start(file);
    await heading(arkdo.page, 'Notes').waitFor();
    expect(await tabs(arkdo.page)).toEqual(['notes.md']);
    await arkdo.page.locator('[data-drawn] svg').getByText('Start here').waitFor();
});

test('VIEW-5.1 a save shows up', async ({ arkdo }) => {
    const file = path.join(arkdo.folder, 'notes.md');
    await writeFile(file, '# Before\n');
    await arkdo.start(file);
    await heading(arkdo.page, 'Before').waitFor();
    await writeFile(file, '# After\n');
    await heading(arkdo.page, 'After').waitFor();
    await heading(arkdo.page, 'Before').waitFor({ state: 'detached' });
});

test("TREE-2.1 a folder's tree opens a document", async ({ arkdo }) => {
    await mkdir(path.join(arkdo.folder, 'guides'));
    await writeFile(path.join(arkdo.folder, 'readme.md'), '# Read me\n');
    await writeFile(path.join(arkdo.folder, 'guides', 'setup.md'), '# Setting up\n');
    await arkdo.start(arkdo.folder);
    await row(arkdo.page, 'guides').click();
    await row(arkdo.page, 'setup.md').click();
    await heading(arkdo.page, 'Setting up').waitFor();
    expect(await tabs(arkdo.page)).toEqual(['setup.md']);
});

test('FILE-6.7 a folder above an open document can be renamed, and put back', async ({ arkdo }) => {
    const above = path.join(arkdo.folder, 'project');
    const file = path.join(above, 'docs', 'notes.md');
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, '# Before\n');
    await arkdo.start(file);
    await heading(arkdo.page, 'Before').waitFor();
    await rename(above, `${above}-renamed`);
    await tab(arkdo.page, 'notes.md, deleted or moved').waitFor();
    await rename(`${above}-renamed`, above);
    await tab(arkdo.page, 'notes.md').waitFor();
    await writeFile(file, '# After\n');
    await heading(arkdo.page, 'After').waitFor();
});

test('HOME-3.2 starting again brings the session back', async ({ arkdo }) => {
    for (const name of ['one', 'two', 'three']) {
        await writeFile(path.join(arkdo.folder, `${name}.md`), `# Document ${name}\n`);
    }
    await arkdo.start(arkdo.folder);
    for (const name of ['one', 'two', 'three']) {
        await row(arkdo.page, `${name}.md`).click();
        await heading(arkdo.page, `Document ${name}`).waitFor();
    }
    await pin(arkdo.page, 'three.md');
    await tab(arkdo.page, 'two.md').click();
    await heading(arkdo.page, 'Document two').waitFor();
    const open = ['three.md, pinned', 'one.md', 'two.md'];
    expect(await tabs(arkdo.page)).toEqual(open);

    await arkdo.close();
    await arkdo.start();

    await heading(arkdo.page, 'Document two').waitFor();
    expect(await tabs(arkdo.page)).toEqual(open);
    expect(await tab(arkdo.page, 'two.md').getAttribute('aria-selected')).toBe('true');
    await row(arkdo.page, 'one.md').waitFor();
});

test("TAB-5.4 F5 isn't the browser's, so it never reloads the window", async ({ arkdo }) => {
    const file = path.join(arkdo.folder, 'notes.md');
    await writeFile(file, '# Notes\n');
    await arkdo.start(file);
    await heading(arkdo.page, 'Notes').waitFor();
    // A reload would take these away, the window's history with them.
    await arkdo.page.evaluate(`{
        window.keys = [];
        window.addEventListener('keydown', (event) => window.keys.push(event.key), true);
    }`);
    const keys = () => arkdo.page.evaluate('window.keys');
    // Each is seen by the page, so it did reach the window. The second comes once a reload would have begun.
    arkdo.press('{F5}');
    await expect.poll(keys, { timeout: 10_000 }).toEqual(['F5']);
    arkdo.press('{F6}');
    await expect.poll(keys, { timeout: 10_000 }).toEqual(['F5', 'F6']);
});

/** Pins a tab by dragging it to the pinned row, since its menu is the system's, which Playwright can't choose from. */
async function pin(page: Page, name: string): Promise<void> {
    await tab(page, name).hover();
    await page.mouse.down();
    const from = await tab(page, name).boundingBox();
    if (!from) throw new Error(`${name} has no place on screen.`);
    await page.mouse.move(from.x + from.width / 2 + 20, from.y + from.height / 2);
    await page.getByText('Drop here to pin').hover();
    await page.mouse.up();
    await tab(page, `${name}, pinned`).waitFor();
}
