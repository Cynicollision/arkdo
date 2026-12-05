/**
 * GitHub's alerts (VIEW-1.2): a blockquote whose first line is `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`
 * or `[!CAUTION]`, in any case, alone on its line. `remarkAlerts` turns it into a `div.markdown-alert` with a title
 * paragraph, before sanitizing; `rehypeAlertIcons` adds the title's icon after, since sanitizing removes SVG.
 */
import type { Element, Root as HastRoot } from 'hast';
import type { Blockquote, Paragraph, Root as MdastRoot } from 'mdast';
import { visit } from 'unist-util-visit';
import { octicon, type OcticonName } from './octicons.ts';

const KINDS: Readonly<Record<string, { title: string; icon: OcticonName }>> = {
    note: { title: 'Note', icon: 'info' },
    tip: { title: 'Tip', icon: 'light-bulb' },
    important: { title: 'Important', icon: 'report' },
    warning: { title: 'Warning', icon: 'alert' },
    caution: { title: 'Caution', icon: 'stop' },
};

const MARKER = /^\[!(note|tip|important|warning|caution)\][ \t]*(?:\r?\n|$)/i;

export function remarkAlerts() {
    return (tree: MdastRoot) => {
        // GitHub renders alerts only at the top level of a document, not inside lists or other blockquotes.
        for (const node of tree.children) {
            if (node.type === 'blockquote') toAlert(node);
        }
    };
}

function toAlert(quote: Blockquote): void {
    const first = quote.children[0];
    if (first?.type !== 'paragraph') return;
    const text = first.children[0];
    if (text?.type !== 'text') return;
    const match = MARKER.exec(text.value);
    const kind = match?.[1] && KINDS[match[1].toLowerCase()];
    if (!match?.[1] || !kind) return;
    const rest = text.value.slice(match[0].length);
    // The marker must be alone on its line: what follows it in the paragraph comes after a line break, in this text
    // or after it (`**Bold**` starting the next line), or after a hard line break, or there's nothing. Formatting on
    // the marker's own line (`[!NOTE] *text*`) isn't.
    const next = first.children[1];
    const lineEnds = /\n$/.test(match[0]);
    if (!lineEnds && next !== undefined && next.type !== 'break') return;
    const consumed = rest === '' ? (next?.type === 'break' ? 2 : 1) : 0;
    // A marker with nothing after it is a plain blockquote, as on GitHub.
    if (first.children.length === consumed && quote.children.length === 1) return;

    text.value = rest;
    first.children.splice(0, consumed);
    if (first.children.length === 0) quote.children.shift();

    const name = match[1].toLowerCase();
    const title: Paragraph = {
        type: 'paragraph',
        children: [{ type: 'text', value: kind.title }],
        data: { hProperties: { className: ['markdown-alert-title'] } },
    };
    quote.children.unshift(title);
    quote.data = { hName: 'div', hProperties: { className: ['markdown-alert', `markdown-alert-${name}`] } };
}

export function rehypeAlertIcons() {
    return (tree: HastRoot) => {
        visit(tree, 'element', (node: Element) => {
            if (!hasClass(node, 'markdown-alert')) return;
            const title = node.children.find(
                (child): child is Element => child.type === 'element' && hasClass(child, 'markdown-alert-title'),
            );
            const kind = classes(node)
                .map((name) => KINDS[name.replace(/^markdown-alert-/, '')])
                .find((found) => found !== undefined);
            if (title && kind) title.children.unshift(octicon(kind.icon));
        });
    };
}

export function classes(node: Element): string[] {
    const value = node.properties.className;
    return Array.isArray(value) ? value.map(String) : [];
}

export function hasClass(node: Element, name: string): boolean {
    return classes(node).includes(name);
}
