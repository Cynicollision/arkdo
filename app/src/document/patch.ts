/**
 * Puts a document's new HTML into the page, changing only what changed (VIEW-5.3), so a reload doesn't flash,
 * reload images or lose the selection outside what was edited. A drawn diagram keeps its drawing, and takes the new
 * source to be drawn from (`diagrams.ts`, DIAG-3.1).
 */
import morphdom from 'morphdom';
import { keepDrawn } from './diagrams.ts';

export function patchDocument(article: HTMLElement, html: string): void {
    const next = document.createElement('article');
    next.innerHTML = html;
    morphdom(article, next, {
        childrenOnly: true,
        // A block that hasn't changed is left exactly as it is, children and all.
        onBeforeElUpdated: (from, to) => !from.isEqualNode(to) && !keepDrawn(from, to),
    });
}
