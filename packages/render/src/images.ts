/**
 * Images as GitHub lays them out (VIEW-1.8). Every step runs after sanitizing, which removes every style a document
 * gives.
 *
 * `rehypeCrowdedPictures` takes apart a `<picture>` with many images in it. HTML allows one, and a browser goes through
 * all of them for each it adds, so thousands would freeze the window (APP-4.1).
 * `rehypeImageParagraphs` puts each image standing on its own in the document, as HTML rather than in a paragraph, in
 * a paragraph, so it's spaced as one.
 * `rehypeImageSizes` has an image given a height keep its proportions, with the height as the most it takes.
 * Otherwise one wider than the document would shrink to its width but keep its height, and look squashed.
 */
import type { Element, Root } from 'hast';
import { visit } from 'unist-util-visit';

/** The most images a `<picture>` keeps. */
const MOST_IN_PICTURE = 10;

export function rehypeCrowdedPictures() {
    return (tree: Root) => {
        visit(tree, 'element', (node: Element) => {
            if (node.tagName !== 'picture') return;
            const has = (name: string) => (child: Element['children'][number]) =>
                child.type === 'element' && child.tagName === name;
            if (node.children.filter(has('img')).length <= MOST_IN_PICTURE) return;
            node.tagName = 'span';
            node.children = node.children.filter((child) => !has('source')(child));
        });
    };
}

export function rehypeImageParagraphs() {
    return (tree: Root) => {
        tree.children = tree.children.map((node) =>
            node.type === 'element' && node.tagName === 'img'
                ? { type: 'element', tagName: 'p', properties: {}, children: [node], position: node.position }
                : node,
        );
    };
}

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
