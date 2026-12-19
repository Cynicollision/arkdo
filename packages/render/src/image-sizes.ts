/**
 * Images' sizes (VIEW-1.8), as GitHub sets them: an image given a height keeps its proportions, and the height is the
 * most it takes. Otherwise one wider than the document would shrink to its width but keep its height, and look
 * squashed. It runs after sanitizing, which removes every style a document gives.
 */
import type { Element, Root } from 'hast';
import { visit } from 'unist-util-visit';

export function rehypeImageSizes() {
    return (tree: Root) => {
        visit(tree, 'element', (node: Element) => {
            if (node.tagName !== 'img') return;
            const height = /^(\d{1,6})(?:px)?$/.exec(String(node.properties.height ?? ''))?.[1];
            if (height === undefined || Number(height) === 0) return;
            node.properties.style = `height: auto; max-height: ${Number(height)}px;`;
        });
    };
}
