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

    test('$$…$$ within a line is display math, spaces inside it or not', async () => {
        for (const markdown of ['$$ a + b $$', 'Text $$a + b$$ more.']) {
            const { html } = await render(markdown);
            expect(html, markdown).toContain('<span class="katex-display">');
            expect(html, markdown).not.toContain('$$');
        }
    });

    test("a price that runs across a quote's lines stays text, without the quote's marker", async () => {
        const { html } = await render('> It costs $5\n> and $10.');
        expect(html).toContain('<p data-line="1">It costs $5\nand $10.</p>');
    });

    test('an escaped \\$ beside inline code is a dollar sign, not math', async () => {
        const { html } = await render('x \\$`y`\\$ z');
        expect(html).toBe('<p data-line="1">x $<code>y</code>$ z</p>');
    });

    test('APP-5.3 math cannot make anything larger than the size limit', async () => {
        const { html } = await render('$\\rule{100000em}{1em}$ $\\hspace{100000em}$');
        const sizes = [...html.matchAll(/(?:width|margin-right):(-?[\d.]+)em/g)].map(([, size]) => Number(size));
        expect(sizes.length).toBeGreaterThan(0);
        expect(Math.max(...sizes)).toBeLessThanOrEqual(50);
    });

    test('APP-5.3 math given a huge negative size shows as an error, so it cannot make the page huge', async () => {
        const sources = [
            String.raw`\rule[-100000em]{1em}{1em}`,
            String.raw`\raisebox{-100000em}{x}`,
            String.raw`\hspace{-100000em}`,
            String.raw`x \\[-100000em] y`,
            // KaTeX writes 10²¹ and up as 1e+21.
            String.raw`\rule[-1000000000000000000000em]{1em}{1em}`,
            String.raw`\hspace{-1000000000000000000000em}`,
            String.raw`\raisebox{-1000000000000000000000em}{x}`,
            `\\hspace{-${'9'.repeat(400)}em}`,
        ];
        for (const source of sources) {
            const { html } = await render(`$$\n${source}\n$$`);
            expect(html, source).toContain('arkdo-math-error');
            expect(html, source).not.toContain('class="katex');
        }
        // Math that's large of itself still renders: a matrix of 100 rows is about 120 em tall.
        const rows = Array.from({ length: 100 }, (_, row) => `${row} & x`).join(String.raw` \\ `);
        const { html } = await render(`$$\n\\begin{matrix} ${rows} \\end{matrix}\n$$`);
        expect(html).toContain('class="katex-display"');
    });

    test('APP-4.1 a long run of backticks in inline math renders at once', async () => {
        // Finding the quoted code takes time in proportion to the run. Most of what's left is KaTeX drawing it.
        const started = Date.now();
        const { html } = await render('$' + '`'.repeat(10_000) + 'x$');
        expect(Date.now() - started).toBeLessThan(5000);
        expect(html).toContain('<p data-line="1">');
        // KaTeX gives up at the unknown command at once, so this times only the finding.
        const quick = Date.now();
        const failed = await render('$\\nope' + '`'.repeat(200_000) + 'x$');
        expect(Date.now() - quick).toBeLessThan(2000);
        expect(failed.html).toContain('arkdo-math-error');
    });

    test('$`…`$ is math whichever run of backticks quotes it, as GitHub reads it', async () => {
        expect((await render('$``a`b``$')).html).toContain('<annotation encoding="application/x-tex">a`b</annotation>');
        expect((await render('$` a `$')).html).toContain('<annotation encoding="application/x-tex">a</annotation>');
        expect((await render('$```$')).html).toContain('<annotation encoding="application/x-tex">`</annotation>');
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
