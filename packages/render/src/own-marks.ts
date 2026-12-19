/**
 * Classes only Arkdo's own output keeps (VIEW-1.8). GitHub drops every class in a document's own HTML, so a
 * document can't write a `div` that looks like an alert, or a `code` that's drawn as math or a diagram.
 *
 * The classes have to last until after sanitizing, where the steps that draw alerts, math, diagrams and code find
 * them, but once `rehype-raw` has parsed the document's HTML, nothing tells its elements from Markdown's. So
 * `rehypeMarkOwn` runs before it, while the document's HTML is still unparsed text, and marks each element that has a
 * class with a value picked for this render, which the document can't know. `rehypeDropForeignClasses` runs after it,
 * removes the classes of every element without that mark, and then the marks.
 */
import type { Element, Root } from 'hast';
import { visit } from 'unist-util-visit';
import type { VFile } from 'vfile';

export function rehypeMarkOwn() {
    return (tree: Root, file: VFile) => {
        const mark = `${Math.random().toString(36)}${Math.random().toString(36)}`;
        file.data.ownMark = mark;
        visit(tree, 'element', (node: Element) => {
            if (node.properties.className !== undefined) node.properties.dataOwn = mark;
        });
    };
}

export function rehypeDropForeignClasses() {
    return (tree: Root, file: VFile) => {
        visit(tree, 'element', (node: Element) => {
            if (node.properties.dataOwn !== file.data.ownMark) delete node.properties.className;
            delete node.properties.dataOwn;
        });
    };
}

declare module 'vfile' {
    interface DataMap {
        ownMark: string;
    }
}
