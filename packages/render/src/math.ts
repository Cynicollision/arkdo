/**
 * Math (VIEW-1.5), with GitHub's four ways of writing it: inline `$…$` and `` $`…`$ ``, display `$$…$$`, and
 * ```` ```math ```` blocks. remark-math finds the first and third, `remarkGithubInlineMath` the second, and all of
 * them reach the HTML as `code.language-math`, in a `pre` when it's display math. After sanitizing, `rehypeMath`
 * renders each with KaTeX into its HTML (and the MathML beside it, for screen readers).
 *
 * KaTeX's string output is parsed with `hast-util-from-html`, which needs no DOM, so this runs in a worker too.
 * KaTeX runs without `trust`, so `\href`, `\url` and the like can't add links or HTML, and with its own limits on
 * size and macro expansion. An expression that fails shows its source in a `.arkdo-math-error`, with KaTeX's message
 * as its title.
 */
import type { Element, ElementContent, Root as HastRoot } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { toString as hastText } from 'hast-util-to-string';
import katex from 'katex';
import type { InlineCode, Root as MdastRoot } from 'mdast';
import type { InlineMath } from 'mdast-util-math';
import { SKIP, visit } from 'unist-util-visit';
import type { VFile } from 'vfile';
import { classes } from './alerts.ts';

/**
 * Inline math as GitHub reads it. `$…$` with a space just inside either `$` isn't math, so a price such as
 * `$5 and $10` stays text; remark-math doesn't make that check, so this turns such math back into its text. And
 * `` $`…`$ `` is math whose source is the code between the backticks. remark-math usually takes it as `$…$` with
 * the backticks inside, which are removed here; when the code span is parsed first, it's inline code with a `$`
 * right before and after it.
 */
export function remarkGithubInlineMath() {
    return (tree: MdastRoot, file: VFile) => {
        const document = String(file.value);
        visit(tree, 'inlineMath', (node: InlineMath, index, parent) => {
            if (index === undefined || !parent) return;
            const quoted = /^(`+) ?([^]*?) ?\1$/.exec(node.value);
            // The source as written, since remark-math drops a space on each side of the value, as for code.
            const written = document.slice(node.position?.start.offset, node.position?.end.offset);
            if (quoted?.[2] !== undefined) {
                node.value = quoted[2];
                node.data = { ...node.data, hChildren: [{ type: 'text', value: quoted[2] }] };
            } else if (/^\$+\s|\s\$+$/.test(written)) {
                parent.children[index] = { type: 'text', value: written, position: node.position };
            }
        });
        visit(tree, 'inlineCode', (node: InlineCode, index, parent) => {
            if (index === undefined || !parent) return;
            const before = parent.children[index - 1];
            const after = parent.children[index + 1];
            if (before?.type !== 'text' || !before.value.endsWith('$')) return;
            if (after?.type !== 'text' || !after.value.startsWith('$')) return;
            before.value = before.value.slice(0, -1);
            after.value = after.value.slice(1);
            node.data = {
                ...node.data,
                hName: 'code',
                hProperties: { className: ['language-math', 'math-inline'] },
            };
        });
    };
}

export function rehypeMath() {
    return (tree: HastRoot) => {
        visit(tree, 'element', (node: Element, index, parent) => {
            if (index === undefined || !parent) return;
            const code = node.tagName === 'pre' ? node.children[0] : node;
            if (code?.type !== 'element' || code.tagName !== 'code' || !classes(code).includes('language-math')) return;
            const display = node.tagName === 'pre';
            const rendered = math(hastText(code).replace(/\n$/, ''), display);
            parent.children[index] = display
                ? {
                      type: 'element',
                      tagName: 'div',
                      properties: { className: ['arkdo-math'], dataLine: node.properties.dataLine },
                      children: [rendered],
                      position: node.position,
                  }
                : rendered;
            return [SKIP, index + 1];
        });
    };
}

function math(source: string, display: boolean): ElementContent {
    try {
        const html = katex.renderToString(source, {
            displayMode: display,
            throwOnError: true,
            strict: 'ignore',
            // The color KaTeX gives a command it won't run without trust, such as \href, as a design token.
            errorColor: 'var(--alert-caution)',
        });
        const [first] = fromHtml(html, { fragment: true }).children;
        if (first?.type === 'element') return first;
        throw new Error('KaTeX rendered nothing');
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
            type: 'element',
            tagName: display ? 'pre' : 'code',
            properties: { className: ['arkdo-math-error'], title: message },
            children: [{ type: 'text', value: source }],
        };
    }
}
