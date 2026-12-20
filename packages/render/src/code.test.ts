import { createHighlighterCore } from 'shiki/core';
import { bundledLanguages } from 'shiki/langs';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { describe, expect, test } from 'vitest';
import { TOKEN_CLASSES, TOKENIZE_TIME_LIMIT } from './code.ts';
import { LEFT_OUT_GRAMMARS } from './grammars.ts';
import { render } from './index.ts';

// Each class's color in GitHub's dark theme. A token gets its class from its light color, so this checks that the
// dark theme agrees: every token of a class has the same dark color, which `--code-*` in theme.css then uses.
const DARK: Readonly<Record<string, string>> = {
    'pl-c': '#8b949e',
    'pl-k': '#ff7b72',
    'pl-c1': '#79c0ff',
    'pl-v': '#ffa657',
    'pl-en': '#d2a8ff',
    'pl-ent': '#7ee787',
    'pl-s': '#a5d6ff',
    'pl-ii': '#ffa198',
};

const SAMPLES: Readonly<Record<string, string>> = {
    javascript: 'import x from "y";\n// note\nexport async function f(a, b = 1) { return a?.b ?? `t ${b}` / 2; }',
    typescript: 'interface A<T> { b: T }\nconst c: A<number> = { b: 1 } as const;\nenum E { F }',
    python: '@decorator\ndef f(a: int = 1) -> str:\n    """doc"""\n    return f"{a!r}"  # note',
    rust: '#[derive(Debug)]\npub struct S<\'a> { x: &\'a str }\nfn main() { println!("{}", 1); }',
    html: '<!DOCTYPE html>\n<a href="x" class=\'y\'>text &amp; more</a><!-- note -->',
    css: '@media (min-width: 1px) { .a > #b::before { color: #fff !important; } }',
    json: '{ "a": [1, true, null, "s"] }',
    yaml: 'key: value\nlist:\n  - 1 # note\nanchor: &a { b: *a }',
    markdown: '# Heading\n\n*em* **strong** `code` [link](url)\n\n> quote\n\n- item',
    shellscript: 'for f in *.md; do echo "$f" | grep -q x && exit 1; done # note',
    diff: '--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new',
    go: 'package main\nfunc main() { var x int = 1; fmt.Println(x) }',
};

describe('VIEW-1.4 code highlighting', () => {
    // It loads every sample's grammar and both themes, which takes about 5 s when the whole suite runs at once.
    test("one class serves both themes: GitHub's dark theme colors each class's tokens alike", async () => {
        const shiki = await createHighlighterCore({
            themes: [import('@shikijs/themes/github-light-default'), import('@shikijs/themes/github-dark-default')],
            langs: Object.keys(SAMPLES).map((lang) => bundledLanguages[lang as keyof typeof bundledLanguages]()),
            engine: createJavaScriptRegexEngine({ forgiving: true, target: 'ES2018' }),
        });
        const mismatches = new Set<string>();
        for (const [lang, code] of Object.entries(SAMPLES)) {
            const lines = shiki.codeToTokensWithThemes(code, {
                lang,
                themes: { light: 'github-light-default', dark: 'github-dark-default' },
                tokenizeTimeLimit: TOKENIZE_TIME_LIMIT,
            });
            for (const token of lines.flat()) {
                const light = token.variants.light?.color?.toLowerCase() ?? '';
                const dark = token.variants.dark?.color?.toLowerCase() ?? '';
                const name = TOKEN_CLASSES[light];
                if (name && DARK[name] !== dark) mismatches.add(`${lang}: ${token.content} ${light} ${dark}`);
            }
        }
        expect([...mismatches]).toEqual([]);
    }, 30_000);

    test('a known language is highlighted with classes, never inline styles', async () => {
        const { html } = await render('```js\nconst a = "b"; // c\n```');
        expect(html).toContain('<span class="pl-k">const</span>');
        expect(html).toContain('<span class="pl-s">"b"</span>');
        expect(html).toContain('<span class="pl-c">// c</span>');
        expect(html).not.toContain('style=');
    });

    test('a language whose grammar is left out is plain, and one that brings such a grammar still highlights', async () => {
        for (const name of LEFT_OUT_GRAMMARS) {
            // Each is one of Shiki's, so a new name for one there doesn't go unseen.
            expect(Object.hasOwn(bundledLanguages, name), name).toBe(true);
            expect((await render(`\`\`\`${name}\nif (a) { b }\n\`\`\``)).html, name).not.toContain('class="pl-');
        }
        // C++ brings GLSL's.
        expect((await render('```cpp\nint a = 1;\n```')).html).toContain('<span class="pl-k">int</span>');
    });

    test('an unknown or missing language is plain, and every code block gets a Copy button', async () => {
        const { html } = await render('```nonsense\n<b>x</b>\n```\n\n```\ny\n```');
        expect(html).toContain('<code class="language-nonsense">&#x3C;b>x&#x3C;/b>\n</code>');
        expect(html).toContain('<code>y\n</code>');
        expect(html.match(/<button type="button" class="arkdo-copy" aria-label="Copy"/g)).toHaveLength(2);
    });

    test('a language named like a property every object has is just unknown', async () => {
        for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
            const { html } = await render(`\`\`\`${name}\nx\n\`\`\``);
            expect(html, name).toContain(`<code class="language-${name}">x\n</code>`);
        }
    });

    test("a mermaid block isn't highlighted and has no Copy button, since it becomes a diagram", async () => {
        const { html } = await render('```mermaid\ngraph TD\n```');
        expect(html).not.toContain('arkdo-copy');
        expect(html).not.toContain('<span');
    });
});
