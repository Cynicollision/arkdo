/**
 * YAML front matter (VIEW-1.6), shown as GitHub shows it: a table with a column per key, a nested table for a list
 * or a mapping, and a code block when the front matter isn't valid YAML or isn't a mapping.
 *
 * Front matter is untrusted like the rest of the document, so YAML that would make the table loop forever (an alias
 * to itself), nest deeper than `MAX_DEPTH`, or expand too many aliases (which `yaml` refuses) shows as code too.
 */
import type { Element, ElementContent } from 'hast';
import type { Node, Root } from 'mdast';
import { parseDocument } from 'yaml';

const MAX_DEPTH = 20;

/** Thrown while building the table when the front matter can't be shown as one. */
class NotATable extends Error {}

export function remarkFrontMatterTable() {
    return (tree: Root) => {
        const first = tree.children[0];
        if (first?.type !== 'yaml') return;
        if (first.value.trim() === '') {
            tree.children.shift();
            return;
        }
        const rows = tableRows(first.value);
        if (!rows) {
            tree.children[0] = { type: 'code', lang: 'yaml', value: first.value, position: first.position };
            return;
        }
        // remark-rehype skips yaml nodes, but turns a node of a type it doesn't know into its `hName` and
        // `hChildren`, keeping its position.
        tree.children[0] = {
            type: 'frontMatterTable',
            position: first.position,
            data: { hName: 'table', hChildren: rows },
        };
    };
}

/** The front matter's table rows, or nothing when it should show as code. */
function tableRows(yaml: string): ElementContent[] | undefined {
    try {
        const document = parseDocument(yaml);
        if (document.errors.length > 0) return undefined;
        const value: unknown = document.toJS();
        return isMapping(value) ? mappingRows(value, []) : undefined;
    } catch {
        // `toJS` throws on too many aliases, and `cell` on a loop or deep nesting.
        return undefined;
    }
}

function isMapping(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mappingRows(value: Record<string, unknown>, ancestors: readonly object[]): ElementContent[] {
    const keys = Object.keys(value);
    const inside = [...ancestors, value];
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
                keys.map((key) => element('td', [cell(value[key], inside)])),
            ),
        ]),
    ];
}

function cell(value: unknown, ancestors: readonly object[]): Element {
    if (typeof value === 'object' && value !== null) {
        if (ancestors.includes(value)) throw new NotATable('The front matter refers to itself');
        if (ancestors.length >= MAX_DEPTH) throw new NotATable('The front matter nests too deeply');
    }
    if (Array.isArray(value)) {
        const inside = [...ancestors, value];
        return element('table', [
            element('tbody', [
                element(
                    'tr',
                    value.map((item) => element('td', [cell(item, inside)])),
                ),
            ]),
        ]);
    }
    if (isMapping(value)) return element('table', mappingRows(value, ancestors));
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
