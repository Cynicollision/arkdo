/**
 * `@arkdo/render` turns a document's Markdown into HTML for the document view.
 *
 * It has no DOM, Svelte or Tauri in it, so it runs the same in Node, in a browser and in a worker.
 * For now `render` shows the source as plain text; the Markdown pipeline replaces it in M01 T3.
 */

/** What `render` returns. */
export interface RenderResult {
    /** HTML that's safe to put in the page as it is. */
    html: string;
}

/** Renders a document's source as HTML. */
export function render(source: string): RenderResult {
    return { html: `<pre class="arkdo-source">${escapeHtml(source)}</pre>` };
}

const ESCAPES: Readonly<Record<string, string>> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
};

/** Escapes text so it can go in HTML, as an element's content or an attribute's value, and is never read as markup. */
export function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}
