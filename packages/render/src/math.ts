/**
 * Math (VIEW-1.5), with GitHub's ways of writing it: inline `$…$` and `` $`…`$ ``, display `$$…$$` (on lines of
 * its own, or within a line), and ```` ```math ```` blocks. remark-math finds `$…$` and `$$…$$`, and
 * `remarkGithubInlineMath` applies GitHub's rules to what it found and adds `` $`…`$ ``. All of it reaches the HTML
 * as `code.language-math`, in a `pre` for a display block, or as `code.language-math-display` for display math
 * within a line. Those are classes the sanitizer keeps. After sanitizing, `rehypeMath` renders each with KaTeX into
 * its HTML (and the MathML beside it, for screen readers).
 *
 * KaTeX's string output is parsed with `hast-util-from-html`, which needs no DOM, so this runs in a worker too.
 * KaTeX runs without `trust`, so `\href`, `\url` and the like can't add links or HTML. Its macro expansion is
 * limited by its own default, and sizes (`\rule`, `\hspace` and the like) by `MAX_SIZE`. An expression that fails
 * shows its source in a `.arkdo-math-error`, with KaTeX's message as its title.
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

/** The largest size, in em, that a document's math may give anything. */
const MAX_SIZE = 50;

/**
 * Inline math as GitHub reads it:
 *
 * - `$…$` with a space just inside either `$` isn't math, so a price such as `$5 and $10` stays text. remark-math
 *   doesn't make that check, so such math is turned back into its text.
 * - `$$…$$` within a line is display math.
 * - `` $`…`$ `` is math whose source is the code between the backticks. remark-math usually takes it as `$…$` with
 *   the backticks inside, which are removed here. When the code span is parsed first, it's inline code with an
 *   unescaped `$` right before and after it.
 */
export function remarkGithubInlineMath() {
    return (tree: MdastRoot, file: VFile) => {
        const document = String(file.value);
        visit(tree, 'inlineMath', (node: InlineMath, index, parent) => {
            if (index === undefined || !parent) return;
            const written = document.slice(node.position?.start.offset, node.position?.end.offset);
            const display = written.startsWith('$$');
            const quoted = display ? null : /^(`+) ?([^]*?) ?\1$/.exec(node.value);
            if (quoted?.[2] !== undefined) {
                setMath(node, quoted[2], 'language-math');
            } else if (display) {
                setMath(node, node.value, 'language-math-display');
            } else if (/^\$\s|\s\$$/.test(written)) {
                // Rebuilt from the value, which micromark has cleaned of a quote's `>` and the like, with the space
                // it drops on each side when both sides have one, as it does for code.
                const space = (outside: boolean, inside: string | undefined) =>
                    outside && !/\s/.test(inside ?? '') ? ' ' : '';
                const value = `$${space(/^\$\s/.test(written), node.value[0])}${node.value}${space(/\s\$$/.test(written), node.value.at(-1))}$`;
                parent.children[index] = { type: 'text', value, position: node.position };
            }
        });
        visit(tree, 'inlineCode', (node: InlineCode, index, parent) => {
            if (index === undefined || !parent) return;
            const start = node.position?.start.offset;
            const end = node.position?.end.offset;
            if (start === undefined || end === undefined) return;
            if (!unescapedDollarBefore(document, start) || document[end] !== '$') return;
            const before = parent.children[index - 1];
            const after = parent.children[index + 1];
            if (before?.type !== 'text' || !before.value.endsWith('$')) return;
            if (after?.type !== 'text' || !after.value.startsWith('$')) return;
            before.value = before.value.slice(0, -1);
            after.value = after.value.slice(1);
            node.data = { ...node.data, hName: 'code', hProperties: { className: ['language-math'] } };
        });
    };
}

function setMath(node: InlineMath, value: string, className: string): void {
    node.value = value;
    node.data = { ...node.data, hProperties: { className: [className] }, hChildren: [{ type: 'text', value }] };
}

/** Whether the character before `offset` is a `$` that no backslash escapes. */
function unescapedDollarBefore(document: string, offset: number): boolean {
    if (document[offset - 1] !== '$') return false;
    let backslashes = 0;
    while (document[offset - 2 - backslashes] === '\\') backslashes++;
    return backslashes % 2 === 0;
}

export function rehypeMath() {
    return (tree: HastRoot) => {
        visit(tree, 'element', (node: Element, index, parent) => {
            if (index === undefined || !parent) return;
            const block = node.tagName === 'pre';
            const code = block ? node.children[0] : node;
            if (code?.type !== 'element' || code.tagName !== 'code') return;
            const names = classes(code);
            const within = names.includes('language-math-display');
            if (!within && !names.includes('language-math')) return;
            const rendered = math(hastText(code).replace(/\n$/, ''), block || within, block);
            parent.children[index] = block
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

function math(source: string, display: boolean, block: boolean): ElementContent {
    try {
        const html = katex.renderToString(source, {
            displayMode: display,
            throwOnError: true,
            strict: 'ignore',
            maxSize: MAX_SIZE,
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
            tagName: block ? 'pre' : 'code',
            properties: { className: ['arkdo-math-error'], title: message },
            children: [{ type: 'text', value: source }],
        };
    }
}
