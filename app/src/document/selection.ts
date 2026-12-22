/**
 * Selecting and copying the document's text (VIEW-6). Ctrl+C is the webview's own copy, which puts the selection on
 * the clipboard as plain and formatted text, but for a selection with math in it (`copyWithMath`). The context menu's
 * **Copy** does the same here, since a menu chosen in the core arrives as an event the webview's copy can't be run from.
 */
import { unmarkCopied } from './wide.ts';

/** The document being read, or nothing when none is shown. */
export function documentElement(root: ParentNode = document): HTMLElement | null {
    return root.querySelector<HTMLElement>('article.arkdo-document');
}

/**
 * **Select All**, from the keyboard or the Mac's **Edit** menu: a text box's text while one has the focus, or else the
 * document.
 */
export function selectAll(): void {
    const field = document.activeElement;
    if (field instanceof HTMLInputElement && field.type === 'text') field.select();
    else selectDocument();
}

/** Selects the whole document and nothing outside it (VIEW-6.2). A text box gives up the focus, so Ctrl+C copies it. */
export function selectDocument(root: ParentNode = document): boolean {
    const article = documentElement(root);
    const selection = window.getSelection();
    if (!article || !selection) return false;
    const field = document.activeElement;
    if (field instanceof HTMLInputElement) {
        const area = article.closest<HTMLElement>('[tabindex="-1"]');
        if (area) area.focus({ preventScroll: true });
        else field.blur();
    }
    selection.selectAllChildren(article);
    return true;
}

/** Whether some of the document's text is selected. */
export function hasSelection(article: HTMLElement): boolean {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
    return article.contains(selection.getRangeAt(0).commonAncestorContainer) || selection.containsNode(article, true);
}

/**
 * The selection as plain text and as HTML, for pasting into rich editors (VIEW-6.1). Math is its TeX source in both, an
 * expression whole if any of it is selected.
 */
export function selectionContents(): { text: string; html: string } | undefined {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return undefined;
    const holder = document.createElement('div');
    for (let index = 0; index < selection.rangeCount; index++) {
        holder.append(withFormatting(aroundMath(selection.getRangeAt(index))));
    }
    // A code block's Copy button, a diagram's expand button and the blocks' source lines are the app's, not the
    // document's.
    holder.querySelectorAll('.arkdo-copy, .arkdo-expand').forEach((button) => button.remove());
    holder.querySelectorAll('[data-line]').forEach((block) => block.removeAttribute('data-line'));
    // Nor are the stops for Tab at blocks too wide for it, and their names, or at a heading gone to.
    unmarkCopied(holder);
    holder.querySelectorAll('[tabindex]').forEach((block) => block.removeAttribute('tabindex'));
    replaceMath(holder);
    return { text: touchesMath(selection) ? textOf(holder) : selection.toString(), html: holder.innerHTML };
}

const MATH = '.katex';

/**
 * Whether a selection reaches into math, which the webview's own copy would give in pieces. One that ends at the left
 * edge of an expression's drawing does, since KaTeX's hidden MathML comes before the drawing.
 */
function touchesMath(selection: Selection): boolean {
    return Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index)).some((range) => {
        const around = range.commonAncestorContainer;
        const element = around instanceof Element ? around : around.parentElement;
        if (element?.closest(MATH)) return true;
        return [...(element?.querySelectorAll(MATH) ?? [])].some((math) => range.intersectsNode(math));
    });
}

/**
 * A range that takes in the whole of an expression it starts or ends in, which has no source for a part of it. One that
 * only touches an expression's edge, as three clicks on the paragraph before it may leave, takes none of it. The edge is
 * the drawing's for one that ends in it, whatever hidden MathML is before that.
 */
function aroundMath(range: Range): Range {
    const mathAt = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest(MATH);
    const whole = range.cloneRange();
    const [first, last] = [mathAt(range.startContainer), mathAt(range.endContainer)];
    if (first) {
        const rest = document.createRange();
        rest.selectNodeContents(first);
        rest.setStart(range.startContainer, range.startOffset);
        if (rest.toString() === '') whole.setStartAfter(first);
        else whole.setStartBefore(first);
    }
    if (last) {
        const before = document.createRange();
        const drawing = last.querySelector('.katex-html');
        before.selectNodeContents(drawing?.contains(range.endContainer) ? drawing : last);
        before.setEnd(range.endContainer, range.endOffset);
        if (before.toString() === '') whole.setEndBefore(last);
        else whole.setEndAfter(last);
    }
    return whole;
}

/**
 * Puts each expression's TeX source in its place, with its dollar signs: `$…$` inline, `$$…$$` for display math, and on
 * lines of their own for a block of it.
 */
function replaceMath(holder: HTMLElement): void {
    for (const math of holder.querySelectorAll(MATH)) {
        const source = math.querySelector('annotation[encoding="application/x-tex"]')?.textContent ?? '';
        const display = math.closest('.katex-display');
        const block = math.closest<HTMLElement>('.arkdo-math');
        if (block) {
            // The line breaks, and any in the source, show in a page as they are.
            block.style.whiteSpace = 'pre-wrap';
            block.replaceChildren(`$$\n${source}\n$$`);
        } else (display ?? math).replaceWith(display ? `$$${source}$$` : `$${source}$`);
    }
    // What was around an expression the selection only touched.
    holder.querySelectorAll('.arkdo-math:empty, .katex-display:empty').forEach((left) => left.remove());
}

/** The text of what's to be copied, as it would show: it's laid out in the page for a moment, out of sight. */
function textOf(holder: HTMLElement): string {
    const page = document.createElement('div');
    page.className = 'arkdo-document';
    page.style.cssText = 'position:fixed;top:0;left:-10000px;width:1000px;user-select:text;-webkit-user-select:text;';
    page.append(...holder.cloneNode(true).childNodes);
    document.body.append(page);
    try {
        return page.innerText;
    } finally {
        page.remove();
    }
}

/**
 * The webview's own copy, by Ctrl+C or the Mac's **Edit** menu. With math in the selection, it's given what the context
 * menu's **Copy** copies; anything else is the webview's to copy.
 */
export function copyWithMath(event: ClipboardEvent): void {
    const selection = window.getSelection();
    if (event.defaultPrevented || !event.clipboardData || !selection || selection.isCollapsed) return;
    const article = documentElement();
    if (!article || event.target instanceof HTMLInputElement) return;
    if (!hasSelection(article) || !touchesMath(selection)) return;
    const contents = selectionContents();
    if (!contents) return;
    event.clipboardData.setData('text/plain', contents.text);
    event.clipboardData.setData('text/html', contents.html);
    event.preventDefault();
}

/**
 * A range's contents in the elements around it, up to the document. A range's own contents leave out the element
 * it's all inside, so text selected within `<strong>` or a link would lose its bold or its address.
 */
function withFormatting(range: Range): Node {
    let contents: Node = range.cloneContents();
    const start = range.commonAncestorContainer;
    let element = start instanceof Element ? start : start.parentElement;
    while (element && !element.matches('article.arkdo-document') && element.closest('article.arkdo-document')) {
        const shell = element.cloneNode(false);
        shell.appendChild(contents);
        contents = shell;
        element = element.parentElement;
    }
    return contents;
}

/** Puts the selection on the clipboard as plain and formatted text. Resolves to whether there was one. */
export async function copySelection(): Promise<boolean> {
    const contents = selectionContents();
    if (!contents) return false;
    await navigator.clipboard.write([
        new ClipboardItem({
            'text/plain': new Blob([contents.text], { type: 'text/plain' }),
            'text/html': new Blob([contents.html], { type: 'text/html' }),
        }),
    ]);
    return true;
}
