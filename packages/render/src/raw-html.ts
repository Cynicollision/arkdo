/**
 * The document's own HTML, before it's sanitized (VIEW-1.8, APP-5.3).
 *
 * `remarkTagFilter` is GFM's tag filter: `<script>`, `<style>`, `<iframe>` and the other tags it names are shown as
 * text, as GitHub shows them, rather than dropped with their contents left behind.
 * `rehypeDropInputs` removes `<input>`s other than checkboxes. The sanitizer would otherwise turn a text box into a
 * disabled checkbox, since that's the only input it allows, for task lists.
 */
import type { Element, Root as HastRoot } from 'hast';
import type { Root as MdastRoot } from 'mdast';
import { SKIP, visit } from 'unist-util-visit';

const FILTERED = /<(?=\/?(?:title|textarea|style|xmp|iframe|noembed|noframes|script|plaintext)(?:[\s/>]|$))/gi;

export function remarkTagFilter() {
    return (tree: MdastRoot) => {
        visit(tree, 'html', (node) => {
            node.value = node.value.replace(FILTERED, '&lt;');
        });
    };
}

export function rehypeDropInputs() {
    return (tree: HastRoot) => {
        visit(tree, 'element', (node: Element, index, parent) => {
            if (node.tagName !== 'input' || node.properties.type === 'checkbox' || !parent || index === undefined) {
                return;
            }
            parent.children.splice(index, 1);
            return [SKIP, index];
        });
    };
}
