/**
 * Selecting and copying the document's text (VIEW-6). Ctrl+C is the webview's own copy, which puts the selection on
 * the clipboard as plain and formatted text. The context menu's **Copy** does the same here, since a menu chosen in
 * the core arrives as an event the webview's copy can't be run from.
 */

/** The document being read, or nothing when none is shown. */
export function documentElement(root: ParentNode = document): HTMLElement | null {
    return root.querySelector<HTMLElement>('article.arkdo-document');
}

/** Selects the whole document and nothing outside it (VIEW-6.2). */
export function selectDocument(root: ParentNode = document): boolean {
    const article = documentElement(root);
    const selection = window.getSelection();
    if (!article || !selection) return false;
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
        holder.append(selection.getRangeAt(index).cloneContents());
    }
    // A code block's Copy button is the app's, not the document's.
    holder.querySelectorAll('.arkdo-copy').forEach((button) => button.remove());
    return { text: selection.toString(), html: holder.innerHTML };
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
