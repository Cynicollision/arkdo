/**
 * YAML front matter (VIEW-1.6), shown as GitHub shows it: a table with a column per key, a nested table for a list
 * or a mapping, and a code block when the front matter isn't valid YAML or isn't a mapping.
 */
import type { Element, ElementContent } from 'hast';
import type { Node, Root } from 'mdast';
import { parseDocument } from 'yaml';

export function remarkFrontMatterTable() {
    return (tree: Root) => {
        const first = tree.children[0];
        if (first?.type !== 'yaml') return;
        if (first.value.trim() === '') {
            tree.children.shift();
            return;
        }
        const document = parseDocument(first.value);
        const value: unknown = document.errors.length === 0 ? document.toJS() : undefined;
        if (!isMapping(value)) {
            tree.children[0] = { type: 'code', lang: 'yaml', value: first.value, position: first.position };
            return;
        }
        // remark-rehype skips yaml nodes, but turns a node of a type it doesn't know into its `hName` and
        // `hChildren`, keeping its position.
        tree.children[0] = {
            type: 'frontMatterTable',
            position: first.position,
            data: { hName: 'table', hChildren: mappingRows(value) },
        };
    };
}

function isMapping(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mappingRows(value: Record<string, unknown>): ElementContent[] {
    const keys = Object.keys(value);
    return [
        element('thead', [
            element(
                'tr',
                keys.map((key) => element('th', [text(key)])),
            ),
        ]),
        element('tbody', [
            element(
                'tr',
                keys.map((key) => element('td', [cell(value[key])])),
            ),
        ]),
    ];
}

function cell(value: unknown): Element {
    if (Array.isArray(value)) {
        return element('table', [
            element('tbody', [
                element(
                    'tr',
                    value.map((item) => element('td', [cell(item)])),
                ),
            ]),
        ]);
    }
    if (isMapping(value)) return element('table', mappingRows(value));
    return element('div', value === null || value === undefined ? [] : [text(scalar(value))]);
}

function scalar(value: unknown): string {
    if (value instanceof Date) return value.toISOString();
    return typeof value === 'string' ? value : JSON.stringify(value);
}

function element(tagName: string, children: ElementContent[]): Element {
    return { type: 'element', tagName, properties: {}, children };
}

function text(value: string): ElementContent {
    return { type: 'text', value };
}

declare module 'mdast' {
    interface FrontMatterTable extends Node {
        type: 'frontMatterTable';
    }
    interface RootContentMap {
        frontMatterTable: FrontMatterTable;
    }
}
