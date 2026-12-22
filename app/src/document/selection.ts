/**
 * Selecting and copying the document's text (VIEW-6). Ctrl+C is the webview's own copy, which puts the selection on
 * the clipboard as plain and formatted text. The context menu's **Copy** does the same here, since a menu chosen in
 * the core arrives as an event the webview's copy can't be run from.
 */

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

/** The selection as plain text and as HTML, for pasting into rich editors (VIEW-6.1). */
export function selectionContents(): { text: string; html: string } | undefined {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return undefined;
    const holder = document.createElement('div');
    for (let index = 0; index < selection.rangeCount; index++) {
        holder.append(withFormatting(selection.getRangeAt(index)));
    }
    // A code block's Copy button and the blocks' source lines are the app's, not the document's.
    holder.querySelectorAll('.arkdo-copy').forEach((button) => button.remove());
    holder.querySelectorAll('[data-line]').forEach((block) => block.removeAttribute('data-line'));
    // Nor are the stops for Tab at blocks too wide for it.
    holder.querySelectorAll('[tabindex]').forEach((block) => block.removeAttribute('tabindex'));
    return { text: selection.toString(), html: holder.innerHTML };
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
