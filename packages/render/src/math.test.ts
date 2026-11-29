import { describe, expect, test } from 'vitest';
import { render } from './index.ts';

/** The TeX that each rendered expression came from, from the annotation KaTeX keeps in its MathML. */
async function sources(markdown: string): Promise<string[]> {
    const { html } = await render(markdown);
    return [...html.matchAll(/<annotation encoding="application\/x-tex">([^<]*)<\/annotation>/g)].map(
        ([, tex]) => tex ?? '',
    );
}

describe('VIEW-1.5 math', () => {
    test("renders GitHub's four ways of writing math", async () => {
        const markdown =
            String.raw`Inline $a^2$ and $` +
            '`' +
            String.raw`\sqrt{b}` +
            '`' +
            String.raw`$.

$$
c + d
$$

` +
            '```math\ne = f\n```';
        expect(await sources(markdown)).toEqual(['a^2', String.raw`\sqrt{b}`, 'c + d', 'e = f']);
        const { html } = await render(markdown);
        expect(html.match(/<div class="arkdo-math" data-line="\d+"><span class="katex-display">/g)).toHaveLength(2);
    });

    test('a $ with a space just inside it is not math, so prices stay text', async () => {
        const { html } = await render('It costs $5 and $10, or $ 3 $.');
        expect(html).toBe('<p data-line="1">It costs $5 and $10, or $ 3 $.</p>');
    });

    test('an expression that fails shows its source, marked as an error with the reason', async () => {
        const { html } = await render('Bad $\\frac{1}{$ here.\n\n$$\n\\left( x\n$$');
        expect(html).toMatch(/<code class="arkdo-math-error" title="KaTeX parse error: [^"]+">\\frac\{1\}\{<\/code>/);
        expect(html).toMatch(/<pre class="arkdo-math-error" title="KaTeX parse error: [^"]+">\\left\( x<\/pre>/);
    });

    test('APP-5.3 math cannot add links or HTML, and colors come from the design tokens', async () => {
        const { html } = await render(
            String.raw`$\href{https://example.com}{x}$ $\htmlId{a}{y}$ $\url{https://e.com}$`,
        );
        expect(html).not.toMatch(/<a\s|\shref=|\sid="a"/);
        expect(html).not.toContain('#cc0000');
        expect(html.match(/color:[^;"]+/g) ?? []).toEqual(
            expect.arrayContaining(['color:var(--alert-caution)']) as unknown,
        );
    });
});
