/**
 * The document's blocks that scroll sideways within themselves (VIEW-2.4). While one is wider than its place it's a
 * stop for Tab, so ← and → can scroll it (APP-3.2): Chromium makes it one by itself, and WebKit doesn't.
 */
const BLOCKS = 'pre, table, .arkdo-math';

const marked = new WeakMap<HTMLElement, HTMLElement[]>();

/** Takes the marks off, so a patch compares the document as it was rendered. */
export function unmarkWide(article: HTMLElement): void {
    for (const block of marked.get(article) ?? []) block.removeAttribute('tabindex');
    marked.delete(article);
}

/** Makes the blocks that are too wide now stops for Tab, and the others not. */
export function markWide(article: HTMLElement): void {
    const wide = [...article.querySelectorAll<HTMLElement>(BLOCKS)].filter(
        (block) => block.scrollWidth > block.clientWidth + 1 && getComputedStyle(block).overflowX !== 'visible',
    );
    const was = marked.get(article) ?? [];
    for (const block of was) if (!wide.includes(block)) block.removeAttribute('tabindex');
    for (const block of wide) if (!was.includes(block)) block.tabIndex = 0;
    marked.set(article, wide);
}
