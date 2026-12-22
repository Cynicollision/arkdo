/**
 * The document's blocks that scroll sideways within themselves (VIEW-2.4). While one is wider than its place it's a
 * stop for Tab, so ← and → can scroll it (APP-3.2): Chromium makes it one by itself, and WebKit doesn't.
 */
const BLOCKS = 'pre, table, .arkdo-math';

/** What a screen reader calls one as it takes the keyboard (APP-9.2). A table is one already. */
function nameOf(block: HTMLElement): string | undefined {
    if (block.matches('table')) return undefined;
    return block.matches('.arkdo-math') ? 'Math' : 'Code';
}

const marked = new WeakMap<HTMLElement, HTMLElement[]>();

function mark(block: HTMLElement): void {
    block.tabIndex = 0;
    const name = nameOf(block);
    if (name === undefined) return;
    block.setAttribute('role', 'group');
    block.setAttribute('aria-label', name);
}

function unmark(block: HTMLElement): void {
    block.removeAttribute('tabindex');
    if (nameOf(block) === undefined) return;
    block.removeAttribute('role');
    block.removeAttribute('aria-label');
}

/** Takes the marks off, so a patch compares the document as it was rendered. */
export function unmarkWide(article: HTMLElement): void {
    for (const block of marked.get(article) ?? []) unmark(block);
    marked.delete(article);
}

/** Makes the blocks that are too wide now stops for Tab, and the others not. */
export function markWide(article: HTMLElement): void {
    const wide = [...article.querySelectorAll<HTMLElement>(BLOCKS)].filter(
        (block) => block.scrollWidth > block.clientWidth + 1 && getComputedStyle(block).overflowX !== 'visible',
    );
    const was = marked.get(article) ?? [];
    for (const block of was) if (!wide.includes(block)) unmark(block);
    for (const block of wide) if (!was.includes(block)) mark(block);
    marked.set(article, wide);
}
