/**
 * Code blocks (VIEW-1.4): highlighted by their language with Shiki, plain when the language is unknown, missing or
 * one Arkdo leaves out (`grammars.ts`), and each given a **Copy** button for the document view to wire up.
 *
 * Shiki's grammars are VS Code's, run on its JavaScript regex engine, so nothing needs WebAssembly and it runs in a
 * worker too. Languages load when a document first uses them, with every language they may embed
 * (`loadLanguages`). The colors aren't Shiki's inline styles: each token
 * gets a class named after GitHub's own (`pl-k` for a keyword), from its color in GitHub's light theme, and
 * `document.css` colors the classes with the design tokens (`--code-*`) in light and dark. So the page needs no
 * inline styles for code, and the colors are checked against WCAG AA with the rest of the theme.
 */
import { bundledLanguages } from 'shiki/langs';
import { createHighlighterCore, type HighlighterCore, type ThemedToken } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import type { Element, ElementContent, Root } from 'hast';
import { toString as hastText } from 'hast-util-to-string';
import { visit } from 'unist-util-visit';
import { classes } from './alerts.ts';
import { emptyGrammar, LEFT_OUT_GRAMMARS } from './grammars.ts';
import { octicon } from './octicons.ts';

export const THEME = 'github-light-default';

/**
 * How long Shiki may take over one line, in milliseconds. Past it, Shiki stops and colors the rest of the line wrongly.
 * The first line in a language also compiles the grammar's regular expressions, which on a busy or slow computer can
 * take longer than Shiki's default of half a second. Rendering runs in a worker, so a slow line never holds up the
 * window.
 */
export const TOKENIZE_TIME_LIMIT = 5000;

/**
 * The token colors of GitHub's light theme, by the class each becomes. `code.test.ts` checks that the dark theme
 * gives every token of a class the same color, so one class serves both.
 */
export const TOKEN_CLASSES: Readonly<Record<string, string>> = {
    '#6e7781': 'pl-c', // comments
    '#57606a': 'pl-c', // bracket and tag punctuation, which GitHub colors as comments in dark
    '#cf222e': 'pl-k', // keywords and storage
    '#0550ae': 'pl-c1', // constants, properties, headings in Markdown
    '#953800': 'pl-v', // variables and entity names
    '#8250df': 'pl-en', // function names
    '#116329': 'pl-ent', // tags, and keys in JSON
    '#0a3069': 'pl-s', // strings and regular expressions
    '#82071e': 'pl-ii', // invalid and deleted
};

const FONT_STYLES: readonly [flag: number, className: string][] = [
    [1, 'pl-i'],
    [2, 'pl-b'],
    [4, 'pl-u'],
    [8, 'pl-del'],
];

/** Whether Arkdo highlights a language: one Shiki has, and not one of those left out. */
function isHighlighted(name: string): boolean {
    // Own keys only: a fence named `constructor` or `__proto__` is just an unknown language.
    return Object.hasOwn(bundledLanguages, name) && !LEFT_OUT_GRAMMARS.has(name);
}

let highlighter: Promise<HighlighterCore> | undefined;

/** The highlighter, made the first time it's needed. One that fails to start is forgotten, so the next tries again. */
function getHighlighter(): Promise<HighlighterCore> {
    highlighter ??= createHighlighterCore({
        themes: [import('@shikijs/themes/github-light-default')],
        langs: [],
        // Forgiving: a grammar whose regular expressions the engine can't run highlights what it can. ES2018's
        // regular expressions, without the `v` flag, since WebKit runs some of Shiki's `v` ones wrongly without an
        // error, and the same target everywhere gives the same output in every engine.
        engine: createJavaScriptRegexEngine({ forgiving: true, target: 'ES2018' }),
    }).catch((error: unknown) => {
        highlighter = undefined;
        throw error;
    });
    return highlighter;
}

/**
 * Each language's load, by name, shared by renders running at once: it gives the languages the language may embed
 * (Shiki's `embeddedLangsLazy`), or none if it failed, in which case it's forgotten so a later render tries again.
 */
const loads = new Map<string, Promise<string[]>>();

function loadLanguage(shiki: HighlighterCore, name: string): Promise<string[]> {
    let load = loads.get(name);
    if (!load) {
        load = (async () => {
            const brought = (await bundledLanguages[name as keyof typeof bundledLanguages]()).default;
            // A build already has the empty ones (`leaveOutGrammars`). Here it's for where nothing is built, as in tests.
            const grammars = brought.map((grammar) =>
                LEFT_OUT_GRAMMARS.has(grammar.name) ? emptyGrammar(grammar.name) : grammar,
            );
            if (!shiki.getLoadedLanguages().includes(name)) await shiki.loadLanguage(grammars);
            return grammars.flatMap((grammar) => ('embeddedLangsLazy' in grammar && grammar.embeddedLangsLazy) || []);
        })().catch(() => {
            loads.delete(name);
            return [];
        });
        loads.set(name, load);
    }
    return load;
}

/**
 * Loads each language, and every language it may highlight code in (a fence inside a Markdown block, a
 * `<style lang="scss">` in Vue), and theirs in turn, and waits for them all, even those another render started.
 * Shiki highlights such code only in a language that's loaded, so without them a document would render
 * differently depending on what was rendered before it. Markdown brings about 60 languages, so each round of
 * embedded languages loads at once rather than one after another. A language that fails to load is left out, and its
 * code is plain.
 */
async function loadLanguages(shiki: HighlighterCore, names: Iterable<string>): Promise<void> {
    const seen = new Set<string>();
    for (let round = [...names]; round.length > 0;) {
        const fresh = [...new Set(round)].filter((name) => !seen.has(name) && isHighlighted(name));
        for (const name of fresh) seen.add(name);
        round = (await Promise.all(fresh.map((name) => loadLanguage(shiki, name)))).flat();
    }
}

/**
 * The language a code block names, as Shiki knows it, or nothing if it isn't one Shiki has. A fence's is in its class,
 * and one in the document's own HTML in `<pre lang>`, as on GitHub.
 */
function language(pre: Element, code: Element): string | undefined {
    const fence = classes(code).find((name) => name.startsWith('language-'));
    const name = (fence?.slice('language-'.length) ?? String(pre.properties.lang ?? '')).toLowerCase();
    return isHighlighted(name) ? name : undefined;
}

export function rehypeCode() {
    return async (tree: Root) => {
        const blocks: { pre: Element; code: Element; index: number; parent: Element | Root }[] = [];
        visit(tree, 'element', (node: Element, index, parent) => {
            if (node.tagName !== 'pre' || index === undefined || !parent) return;
            // `<pre lang="js">` in the document's own HTML is code without a `<code>` in it too, as on GitHub.
            if (node.properties.lang !== undefined && node.children.every((child) => child.type === 'text')) {
                node.children = [{ type: 'element', tagName: 'code', properties: {}, children: node.children }];
            }
            const code = node.children[0];
            if (code?.type !== 'element' || code.tagName !== 'code') return;
            // A diagram's source is drawn by the document view, not shown as code (DIAG).
            if (classes(code).includes('language-mermaid')) return 'skip';
            blocks.push({ pre: node, code, index, parent });
            return 'skip';
        });
        if (blocks.length === 0) return;

        const wanted = new Set(blocks.map(({ pre, code }) => language(pre, code)).filter((name) => name !== undefined));
        // Highlighting that can't start leaves the code plain, rather than failing the document.
        const shiki = wanted.size > 0 ? await getHighlighter().catch(() => undefined) : undefined;
        if (shiki) await loadLanguages(shiki, wanted);

        for (const { pre, code, index, parent } of blocks) {
            const name = language(pre, code);
            if (shiki && name && shiki.getLoadedLanguages().includes(name)) {
                code.children = highlight(shiki, hastText(code), name);
            }
            parent.children[index] = {
                type: 'element',
                tagName: 'div',
                properties: { className: ['arkdo-code'], dataLine: pre.properties.dataLine },
                children: [pre, copyButton()],
                position: pre.position,
            };
        }
    };
}

function highlight(shiki: HighlighterCore, source: string, lang: string): ElementContent[] {
    let lines: ThemedToken[][];
    try {
        lines = shiki.codeToTokens(source.replace(/\n$/, ''), {
            lang,
            theme: THEME,
            tokenizeTimeLimit: TOKENIZE_TIME_LIMIT,
        }).tokens;
    } catch {
        return [{ type: 'text', value: source }];
    }
    const out: ElementContent[] = [];
    lines.forEach((tokens, number) => {
        if (number > 0) out.push({ type: 'text', value: '\n' });
        for (const token of tokens) out.push(span(token));
    });
    out.push({ type: 'text', value: '\n' });
    return out;
}

function span(token: ThemedToken): ElementContent {
    const names = [TOKEN_CLASSES[token.color?.toLowerCase() ?? '']]
        .concat(FONT_STYLES.filter(([flag]) => ((token.fontStyle ?? 0) & flag) !== 0).map(([, name]) => name))
        .filter((name) => name !== undefined);
    const text: ElementContent = { type: 'text', value: token.content };
    if (names.length === 0) return text;
    return { type: 'element', tagName: 'span', properties: { className: names }, children: [text] };
}

function copyButton(): Element {
    return {
        type: 'element',
        tagName: 'button',
        properties: { type: 'button', className: ['arkdo-copy'], ariaLabel: 'Copy', title: 'Copy' },
        children: [octicon('copy')],
    };
}
