/**
 * Headings' anchor ids (VIEW-1.3), made as GitHub makes them: github-slugger over the heading's text, in document
 * order, so a repeated heading gets `-1`, `-2` and so on.
 *
 * The text is the heading's as written: `## Emoji :tada:` is `#emoji-tada` even though it shows 🎉, and inline HTML
 * counts only for its text, so `## H<sub>2</sub>O` is `#h2o`. `remarkHeadingIds` notes each Markdown heading's text
 * in `data-heading-text` before emoji shortcodes are replaced. `rehypeHeadingIds` then slugs every heading, those in
 * the document's own HTML too, in the order they appear, and removes the note. Sanitizing adds GitHub's
 * `user-content-` prefix to every id afterwards.
 */
import GithubSlugger from 'github-slugger';
import type { Element, Root as HastRoot } from 'hast';
import { toString as hastText } from 'hast-util-to-string';
import type { Root as MdastRoot } from 'mdast';
import { toString as mdastText } from 'mdast-util-to-string';
import { visit } from 'unist-util-visit';

const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

export function remarkHeadingIds() {
    return (tree: MdastRoot) => {
        visit(tree, 'heading', (node) => {
            const text = mdastText(node, { includeHtml: false, includeImageAlt: false });
            node.data = { ...node.data, hProperties: { ...node.data?.hProperties, dataHeadingText: text } };
        });
    };
}

export function rehypeHeadingIds() {
    return (tree: HastRoot) => {
        const slugs = new GithubSlugger();
        visit(tree, 'element', (node: Element) => {
            if (!HEADINGS.has(node.tagName)) return;
            const noted = node.properties.dataHeadingText;
            delete node.properties.dataHeadingText;
            if (node.properties.id !== undefined) return;
            node.properties.id = slugs.slug(typeof noted === 'string' ? noted : hastText(node));
        });
    };
}
