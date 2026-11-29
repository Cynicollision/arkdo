/**
 * Marks on the rendered blocks, added after sanitizing so a document can't forge them.
 * `rehypeSourceLines` gives every block its source line in `data-line`, which the document view uses to keep the
 * reader's place on a reload (VIEW-5.2). `rehypeMermaidPlaceholders` wraps each `mermaid` code block in a
 * `div.arkdo-mermaid`, which the document view draws as a diagram (DIAG), keeping the source as its text.
 */
import type { Element, Root } from 'hast';
import { visit } from 'unist-util-visit';
import { classes } from './alerts.ts';

const BLOCKS = new Set([
    'p',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'ul',
    'ol',
    'li',
    'blockquote',
    'pre',
    'table',
    'tr',
    'hr',
    'div',
    'details',
    'summary',
    'dl',
    'dt',
    'dd',
    'section',
    'picture',
]);

export function rehypeSourceLines() {
    return (tree: Root) => {
        visit(tree, 'element', (node: Element) => {
            const line = node.position?.start.line;
            if (BLOCKS.has(node.tagName) && line !== undefined) node.properties.dataLine = line;
        });
    };
}

export function rehypeMermaidPlaceholders() {
    return (tree: Root) => {
        visit(tree, 'element', (node: Element, index, parent) => {
            if (node.tagName !== 'pre' || index === undefined || !parent) return;
            const code = node.children[0];
            if (code?.type !== 'element' || code.tagName !== 'code' || !classes(code).includes('language-mermaid')) {
                return;
            }
            parent.children[index] = {
                type: 'element',
                tagName: 'div',
                properties: { className: ['arkdo-mermaid'], dataLine: node.properties.dataLine },
                children: [node],
                position: node.position,
            };
            return 'skip';
        });
    };
}
