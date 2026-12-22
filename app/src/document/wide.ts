/**
 * The document's blocks that scroll sideways within themselves (VIEW-2.4). While one is wider than its place it's a
 * stop for Tab, so ← and → can scroll it (APP-3.2): Chromium makes it one by itself, and WebKit doesn't.
 *
 * Inline math scrolls only while a part of it is wider than the document, and is marked so for `document.css`.
 */
const BLOCKS = 'pre, table, .katex-display, .katex[data-wide]';

/** What a screen reader calls one as it takes the keyboard (APP-9.2). A table is one already. */
function nameOf(block: HTMLElement): string | undefined {
    if (block.matches('table')) return undefined;
    return block.matches('.katex-display, .katex') ? 'Math' : 'Code';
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
    block.removeAttribute('data-wide');
    if (nameOf(block) === undefined) return;
    block.removeAttribute('role');
    block.removeAttribute('aria-label');
}

/** Takes the marks off, so a patch compares the document as it was rendered. */
export function unmarkWide(article: HTMLElement): void {
    for (const block of marked.get(article) ?? []) unmark(block);
    marked.delete(article);
}

/** Takes the marks off a copy of some of the document, which are the app's (VIEW-6.1). */
export function unmarkCopied(copy: ParentNode): void {
    copy.querySelectorAll<HTMLElement>(BLOCKS).forEach((block) => {
        if (block.hasAttribute('tabindex')) unmark(block);
    });
}

/** Makes the blocks that are too wide now stops for Tab, and the others not. */
export function markWide(article: HTMLElement): void {
    const reaching = wideInlineMath(article);
    for (const math of reaching) math.dataset.wide = '';
    const wide = [...article.querySelectorAll<HTMLElement>(BLOCKS)].filter(
        (block) => block.scrollWidth > block.clientWidth + 1 && getComputedStyle(block).overflowX !== 'visible',
    );
    const was = marked.get(article) ?? [];
    for (const block of [...was, ...reaching]) if (!wide.includes(block)) unmark(block);
    for (const block of wide) if (!was.includes(block)) mark(block);
    marked.set(article, wide);
}

/**
 * The inline math that reaches past the document's edge and isn't marked yet. KaTeX's `.katex-base` is a part of an
 * expression that never wraps. Math in a table scrolls with it.
 */
function wideInlineMath(article: HTMLElement): HTMLElement[] {
    // Only what isn't in a box that scrolls makes the document wider than its place.
    if (article.scrollWidth <= article.clientWidth) return [];
    const edge = article.getBoundingClientRect().right + 1;
    const found = new Set<HTMLElement>();
    for (const part of article.querySelectorAll('.katex .katex-base')) {
        const math = part.closest<HTMLElement>('.katex');
        if (!math || found.has(math) || math.closest('.katex-display, table, [data-wide]')) continue;
        if (part.getBoundingClientRect().right > edge) found.add(math);
    }
    return [...found];
}
