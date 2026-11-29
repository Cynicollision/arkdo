/**
 * Headings' anchor ids (VIEW-1.3), made as GitHub makes them: github-slugger over the heading's text as written, so
 * `## Emoji :tada:` is `#emoji-tada` even though it shows 🎉, and a repeated heading gets `-1`, `-2` and so on.
 * `remarkHeadingIds` runs before emoji shortcodes are replaced, and `rehypeHeadingIds` then gives the headings in
 * the document's own HTML theirs, with the same slugger so the two never collide. Sanitizing adds GitHub's
 * `user-content-` prefix to every id afterwards.
 */
import GithubSlugger from 'github-slugger';
import type { Element, Root as HastRoot } from 'hast';
import { toString as hastText } from 'hast-util-to-string';
import type { Root as MdastRoot } from 'mdast';
import { toString as mdastText } from 'mdast-util-to-string';
import { visit } from 'unist-util-visit';
import type { VFile } from 'vfile';

const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

function slugger(file: VFile): GithubSlugger {
    file.data.slugger ??= new GithubSlugger();
    return file.data.slugger;
}

export function remarkHeadingIds() {
    return (tree: MdastRoot, file: VFile) => {
        const slugs = slugger(file);
        visit(tree, 'heading', (node) => {
            node.data = { ...node.data, hProperties: { ...node.data?.hProperties, id: slugs.slug(mdastText(node)) } };
        });
    };
}

export function rehypeHeadingIds() {
    return (tree: HastRoot, file: VFile) => {
        const slugs = slugger(file);
        visit(tree, 'element', (node: Element) => {
            if (HEADINGS.has(node.tagName) && node.properties.id === undefined) {
                node.properties.id = slugs.slug(hastText(node));
            }
        });
    };
}

declare module 'vfile' {
    interface DataMap {
        slugger: GithubSlugger;
    }
}
