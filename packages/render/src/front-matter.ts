/**
 * YAML front matter (VIEW-1.6), shown as GitHub shows it: a table with a row per key, a nested table for a list or
 * a mapping, and a code block when the front matter isn't valid YAML or isn't a mapping. Keys keep their order, and
 * values show as they're written, so it's built from YAML's nodes rather than the JavaScript values they stand for.
 *
 * Front matter is untrusted like the rest of the document, so YAML that would make the table loop forever (an alias
 * to itself), nest deeper than `MAX_DEPTH`, or expand too many aliases (which `yaml` refuses) shows as code too.
 */
import type { Element, ElementContent } from 'hast';
import type { Node as MdastNode, Paragraph, Root } from 'mdast';
import { gfmAutolinkLiteralFromMarkdown } from 'mdast-util-gfm-autolink-literal';
import { toString as mdastText } from 'mdast-util-to-string';
import { isAlias, isCollection, isMap, isScalar, parseDocument, type Document, type Node, type Scalar } from 'yaml';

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
        const body = tableBody(first.value);
        if (!body) {
            const value = `---\n${first.value}\n---`;
            tree.children[0] = { type: 'code', lang: 'yaml', value, position: first.position };
            return;
        }
        // remark-rehype skips yaml nodes, but turns a node of a type it doesn't know into its `hName` and
        // `hChildren`, keeping its position.
        tree.children[0] = {
            type: 'frontMatterTable',
            position: first.position,
            data: { hName: 'table', hChildren: body },
        };
    };
}

/** The front matter's table, or nothing when it should show as code. */
function tableBody(yaml: string): ElementContent[] | undefined {
    try {
        const document = parseDocument(yaml);
        if (document.errors.length > 0 || !isMap(document.contents)) return undefined;
        // Expands the aliases, which throws on too many of them. `cell` then throws on a loop or deep nesting.
        document.toJS();
        const { contents } = document;
        const rows = contents.items.map(({ key, value }) =>
            element('tr', [
                element('th', [text(keyText(key, document))]),
                element('td', cell(value, document, [contents])),
            ]),
        );
        return [element('tbody', rows)];
    } catch {
        return undefined;
    }
}

/** What a value's cell holds: its text, or a table inside it for a list or a mapping. */
function cell(value: unknown, document: Document, ancestors: readonly Node[]): ElementContent[] {
    const node = isAlias(value) ? value.resolve(document) : value;
    if (isScalar(node)) return linked(scalarText(node));
    if (!isCollection(node)) return [];
    if (ancestors.includes(node)) throw new NotATable('The front matter refers to itself');
    if (ancestors.length >= MAX_DEPTH) throw new NotATable('The front matter nests too deeply');

    const inner = (item: unknown) => {
        const content = cell(item, document, [...ancestors, node]);
        return element('td', content.some(isTable) ? content : [element('div', content)]);
    };
    if (isMap(node)) {
        const keys = node.items.map(({ key }) => element('th', [text(keyText(key, document))]));
        const values = node.items.map(({ value }) => inner(value));
        return [element('table', [element('thead', [element('tr', keys)]), element('tbody', [element('tr', values)])])];
    }
    const items = node.items.length === 0 ? [] : [element('tr', node.items.map(inner))];
    return [element('table', [element('tbody', items)])];
}

function isTable(node: ElementContent): boolean {
    return node.type === 'element' && node.tagName === 'table';
}

function keyText(key: unknown, document: Document): string {
    const node = isAlias(key) ? key.resolve(document) : key;
    return isScalar(node) ? scalarText(node) : String(node);
}

/** A value as it's written, so `1.0` and `.inf` stay as they are, and nothing for an empty one. */
function scalarText(scalar: Scalar): string {
    const { value, source } = scalar;
    if (value === null || value === undefined) return '';
    return typeof value === 'string' ? value : (source ?? String(value));
}

/** A value's text with its web and email addresses as links, as GFM finds them in the document's text. */
function linked(value: string): ElementContent[] {
    if (value === '') return [];
    const paragraph: Paragraph = { type: 'paragraph', children: [{ type: 'text', value }] };
    const root: Root = { type: 'root', children: [paragraph] };
    for (const transform of gfmAutolinkLiteralFromMarkdown().transforms ?? []) transform(root);
    return paragraph.children.map((node) =>
        node.type === 'link'
            ? { ...element('a', [text(mdastText(node))]), properties: { href: node.url } }
            : text(mdastText(node)),
    );
}

function element(tagName: string, children: ElementContent[]): Element {
    return { type: 'element', tagName, properties: {}, children };
}

function text(value: string): ElementContent {
    return { type: 'text', value };
}

declare module 'mdast' {
    interface FrontMatterTable extends MdastNode {
        type: 'frontMatterTable';
    }
    interface RootContentMap {
        frontMatterTable: FrontMatterTable;
    }
}
