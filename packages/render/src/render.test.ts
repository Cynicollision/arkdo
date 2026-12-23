import { describe, expect, test } from 'vitest';
import { escapeHtml, render } from './index.ts';

describe('escapeHtml', () => {
    test('escapes the characters that HTML reads as markup', () => {
        expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
            '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
        );
    });

    test('leaves other text alone', () => {
        expect(escapeHtml('# Title — ünïcode 🙂\n')).toBe('# Title — ünïcode 🙂\n');
    });
});

// The fixtures (fixtures.test.ts) show whole documents. These check the rules that matter most one at a time.
describe('render', () => {
    test('APP-5.3 nothing in a document can run', async () => {
        const { html } = await render(
            [
                '<script>alert(1)</script>',
                '<img src=x onerror=alert(1)>',
                '<a href="javascript:alert(1)">a</a>',
                '<iframe src="https://example.com"></iframe>',
                '<p style="color: red" onclick="alert(1)">p</p>',
                '<svg onload="alert(1)"></svg>',
                '<form><input type="text"></form>',
            ].join('\n\n'),
        );
        expect(html).not.toMatch(/<(script|iframe|svg|form|style)\b/);
        expect(html).not.toMatch(/\son\w+=|style=|javascript:/i);
        expect(html).not.toContain('<input');
    });

    test('VIEW-1.8 keeps the HTML GitHub allows', async () => {
        const { html } = await render(
            '<details><summary>S</summary>D</details> <kbd>K</kbd><sup>1</sup><sub>2</sub><br>',
        );
        for (const tag of ['details', 'summary', 'kbd', 'sup', 'sub', 'br'])
            expect(html).toMatch(new RegExp(`<${tag}[ >]`));
    });

    test("VIEW-1.8 a document's own HTML can't make an alert, math, a diagram or highlighted code with a class", async () => {
        const { html } = await render(
            [
                '<div class="markdown-alert markdown-alert-note"><p class="markdown-alert-title">Note</p></div>',
                '<code class="language-math">x^2</code>',
                '<pre><code class="language-math">x^2</code></pre>',
                '<pre><code class="language-mermaid" data-own="x">graph TD</code></pre>',
                '<pre><code class="language-js">const a = 1;</code></pre>',
            ].join('\n\n'),
        );
        expect(html).not.toMatch(/markdown-alert|katex|arkdo-mermaid|language-|class="pl-|data-own/);
    });

    test("VIEW-1.8 Markdown's own alerts, tasks, footnotes and code keep their classes beside such HTML", async () => {
        const { html } = await render(
            '> [!NOTE]\n> A\n\n- [x] B[^1]\n\n$`x`$\n\n```js\nconst a = 1;\n```\n\n```mermaid\ngraph TD\n```\n\n<p class="x">C</p>\n\n[^1]: D',
        );
        for (const name of ['markdown-alert-note', 'contains-task-list', 'footnotes', 'arkdo-mermaid', 'katex', 'pl-k'])
            expect(html).toContain(name);
        expect(html).not.toMatch(/class="x"|data-own/);
    });

    test('VIEW-1.8 VIEW-1.4 a <pre> with a lang is highlighted, with a <code> in it or not', async () => {
        for (const inside of ['const a = 1;', '<code>const a = 1;</code>']) {
            const { html } = await render(`<pre lang="js">${inside}</pre>`);
            expect(html, inside).toContain('<code><span class="pl-k">const</span>');
        }
    });

    test('VIEW-1.8 an image with a height keeps its proportions, and the height is the most it takes', async () => {
        const style = async (height: string) =>
            /style="([^"]*)"/.exec((await render(`<img src="a.png" width="9" height="${height}">`)).html)?.[1];
        expect(await style('60')).toBe('height: auto; max-height: 60px;');
        expect(await style('60px')).toBe('height: auto; max-height: 60px;');
        for (const other of ['50%', '0', '1px; color: red']) expect(await style(other), other).toBeUndefined();
    });

    test('VIEW-1.8 an image on its own in HTML is a paragraph, and one inside other HTML is not', async () => {
        expect((await render('<img src="a.png">\n<img src="b.png">')).html).toBe(
            '<p data-line="1"><img src="a.png"></p>\n<p data-line="2"><img src="b.png"></p>',
        );
        expect((await render('<div><img src="a.png"></div>')).html).toBe('<div data-line="1"><img src="a.png"></div>');
    });

    test("VIEW-1.8 <mark> and a list's type are kept", async () => {
        expect((await render('<mark>a</mark>')).html).toContain('<mark>a</mark>');
        expect((await render('<ol type="A"><li>a</li></ol>')).html).toContain('<ol type="A"');
    });

    test('VIEW-1.8 an accesskey is removed, so a document cannot take over a shortcut', async () => {
        expect((await render('<a href="https://example.com" accesskey="f">a</a>')).html).not.toContain('accesskey');
    });

    test("VIEW-1.3 headings get GitHub's anchor ids, prefixed so they can't clobber the page's own", async () => {
        const { html } = await render('# Hello, World!\n\n## Hello, World!\n\n## Emoji :tada:\n\n<h2>Raw</h2>');
        expect(html).toContain('<h1 id="user-content-hello-world"');
        expect(html).toContain('<h2 id="user-content-hello-world-1"');
        expect(html).toContain('<h2 id="user-content-emoji-tada"');
        expect(html).toContain('<h2 id="user-content-raw"');
    });

    test("VIEW-1.3 a heading's inline HTML counts only for its text, and repeats are numbered in document order", async () => {
        const { html } = await render('## H<sub>2</sub>O\n\n<h2>Intro</h2>\n\n## Intro');
        expect(html).toContain('<h2 id="user-content-h2o"');
        expect(html).toMatch(/<h2 id="user-content-intro"[^>]*>Intro<\/h2>\n<h2 id="user-content-intro-1"/);
        expect(html).not.toContain('data-heading-text');
    });

    test('VIEW-1.2 an alert becomes a titled block with its icon', async () => {
        const { html } = await render('> [!WARNING]\n> Careful.');
        expect(html).toContain('<div class="markdown-alert markdown-alert-warning"');
        expect(html).toMatch(
            /<p class="markdown-alert-title"><svg class="octicon octicon-alert"[^]*<\/svg>Warning<\/p>/,
        );
        expect(html).toContain('Careful.');
    });

    test('VIEW-1.2 the marker must be alone on its line, and a hard break after it is not kept', async () => {
        expect((await render('> [!NOTE] *same line*')).html).toMatch(/^<blockquote/);
        expect((await render('> [!NOTE]  \n')).html).toMatch(/^<blockquote/);
        const { html } = await render('> [!NOTE]  \n> Body');
        expect(html).toMatch(/^<div class="markdown-alert markdown-alert-note"/);
        expect(html).toContain('<p data-line="1">Body</p>');
    });

    test('VIEW-1.2 an alert whose text starts with formatting, code, a link or an image is still an alert', async () => {
        for (const body of [
            '**Do not** do this.',
            '`code` first.',
            '[A link](a.md) first.',
            '![An image](a.png) first.',
        ]) {
            const { html } = await render(`> [!WARNING]\n> ${body}`);
            expect(html, body).toMatch(/^<div class="markdown-alert markdown-alert-warning"/);
            expect(html, body).not.toContain('[!WARNING]');
        }
    });

    test('VIEW-7.1 a document with Windows line endings renders as it does with Unix ones', async () => {
        const unix = [
            '---',
            'title: T',
            '---',
            '',
            '# Heading',
            '',
            '> [!NOTE]',
            '> **Body** text',
            '',
            '- one',
            '- two',
            '',
            '| a | b |',
            '|---|---|',
            '| 1 | 2 |',
            '',
            '```js',
            'const a = 1;',
            '```',
            '',
            '$$',
            'x^2',
            '$$',
            '',
        ].join('\n');
        expect((await render(unix.replace(/\n/g, '\r\n'))).html).toBe((await render(unix)).html);
    });

    test('VIEW-1.6 front matter shows as a table, or as code when it is not valid YAML', async () => {
        expect((await render('---\ntitle: T\n---\n\nText')).html).toMatch(
            /^<table data-line="1"><tbody><tr><th>title<\/th><td>T<\/td><\/tr><\/tbody><\/table>/,
        );
        expect((await render('---\ntitle: [x\n---\n\nText')).html).toMatch(
            /^<div class="arkdo-code" data-line="1"><pre data-line="1"><code class="language-yaml">(?:<[^>]*>)?---[^]*---(?:<[^>]*>)?\n<\/code>/,
        );
    });

    test('VIEW-1.6 front matter keeps its keys in order and its values as written, with addresses as links', async () => {
        const yaml = [
            '10: ten',
            '2: two',
            'version: 1.0',
            'most: .inf',
            'none: ~',
            'date: 2026-12-19 10:30:00 +0100',
            'site: https://example.com.',
            'same: &same [a, 0x1F]',
            'again: *same',
            'word: &word key',
            '*word : value',
        ].join('\n');
        const { html } = await render(`---\n${yaml}\n---\n`);
        const list = '<table><tbody><tr><td><div>a</div></td><td><div>0x1F</div></td></tr></tbody></table>';
        const rows = [
            ['10', 'ten'],
            ['2', 'two'],
            ['version', '1.0'],
            ['most', '.inf'],
            ['none', ''],
            ['date', '2026-12-19 10:30:00 +0100'],
            ['site', '<a href="https://example.com">https://example.com</a>.'],
            ['same', list],
            ['again', list],
            ['word', 'key'],
            ['key', 'value'],
        ].map(([key, value]) => `<tr><th>${key}</th><td>${value}</td></tr>`);
        expect(html).toBe(`<table data-line="1"><tbody>${rows.join('')}</tbody></table>`);
    });

    test('VIEW-1.6 APP-5.3 HTML and script addresses in front matter stay text', async () => {
        const { html } = await render('---\na: <b>x</b><img src=x onerror=alert(1)>\nb: javascript:alert(1)\n---\n');
        expect(html).not.toMatch(/<(b|img|a)\b/);
    });

    test('VIEW-1.6 front matter that refers to itself or expands too many aliases shows as code', async () => {
        const aliases = ['a: &a [x, x, x, x, x, x, x, x, x, x]'];
        for (const name of ['b', 'c', 'd']) {
            const previous = aliases.at(-1)?.[0] ?? 'a';
            aliases.push(`${name}: &${name} [${Array(10).fill(`*${previous}`).join(', ')}]`);
        }
        const deep = Array.from({ length: 25 }, (_, depth) => `${'  '.repeat(depth)}a:`).join('\n') + ' x';
        for (const yaml of ['a: &a\n  b: *a', aliases.join('\n'), deep]) {
            expect((await render(`---\n${yaml}\n---\n\nText`)).html).toMatch(
                /^<div class="arkdo-code" data-line="1"><pre data-line="1"><code class="language-yaml">/,
            );
        }
    });

    test('VIEW-1.7 emoji shortcodes become emoji', async () => {
        expect((await render(':tada: :not_an_emoji:')).html).toBe('<p data-line="1">🎉 :not_an_emoji:</p>');
    });

    test('VIEW-4.2 web images are held back in data-src, and the result says there are some', async () => {
        const web = await render('![a](https://example.com/a.png) ![b](//example.com/b.png)');
        expect(web.html).not.toMatch(/\ssrc=/);
        expect(web.html).toContain('data-src="https://example.com/a.png"');
        expect(web.html).toContain('data-src="//example.com/b.png"');
        expect(web.hasWebImages).toBe(true);

        const local = await render('![a](a.png)');
        expect(local.html).toContain('src="a.png"');
        expect(local.hasWebImages).toBe(false);
    });

    test('VIEW-4.2 an address a browser would read as another host is held back however it is written', async () => {
        const addresses = [
            'https:example.com/a.png',
            String.raw`https:\\example.com/a.png`,
            ' //example.com/a.png',
            String.raw`/\example.com/a.png`,
            String.raw`\/example.com/a.png`,
            String.raw`\\example.com\a.png`,
            '/\t/example.com/a.png',
            '\u0001//example.com/a.png',
        ];
        for (const address of addresses) {
            const { html, hasWebImages } = await render(`<img src="${address}">`);
            expect(html, address).not.toMatch(/\ssrc=/);
            expect(hasWebImages, address).toBe(true);
        }
    });

    test('VIEW-4.6 an image at a file URL with a host loses its address, so nothing reaches that server', async () => {
        const { html, hasWebImages } = await render(
            '<img src="file://server/share/a.png"><picture><source srcset="file://server/b.png"><img></picture>',
        );
        expect(html).not.toContain('server');
        expect(hasWebImages).toBe(false);
    });

    test('APP-4.1 a picture with many images in it is taken apart, and others are left', async () => {
        const picture = (images: number) =>
            `<picture><source srcset="dark.png">${'<img src="a.png">'.repeat(images)}</picture>`;
        expect((await render(picture(1))).html).toContain('<source srcset="dark.png">');
        const { html } = await render(picture(11));
        expect(html).not.toMatch(/<picture|<source/);
        expect(html.match(/<img /g)).toHaveLength(11);
    });

    test("VIEW-4.2 a picture's web sources are held back too", async () => {
        const { html } = await render(
            '<picture><source srcset="https://example.com/d.png"><img src="l.png"></picture>',
        );
        expect(html).toContain('data-srcset="https://example.com/d.png"');
        expect(html).not.toMatch(/\ssrcset=/);
    });

    test('VIEW-4.2 VIEW-4.6 a srcset is held back if any of its addresses is from the web, and loses them if any is on another computer', async () => {
        const { html } = await render(
            '<picture><source srcset="a.png 1x, https://example.com/b.png 2x"><source srcset="c.png 1x, file://server/d.png 2x"><img src="l.png"></picture>',
        );
        const [web, other] = html.match(/<source[^>]*>/g) ?? [];
        expect(web).toContain('data-srcset="a.png 1x, https://example.com/b.png 2x"');
        expect(web).not.toMatch(/\ssrcset=/);
        expect(other).not.toMatch(/srcset=/);
    });

    test('VIEW-4.2 VIEW-3.6 a comma inside an address in a srcset is part of it', async () => {
        const web = await render(
            '<picture><source srcset="https://example.com/w_100,h_50/a.png 1x, b.png 2x"><img src="l.png"></picture>',
        );
        expect(web.html).toContain('data-srcset="https://example.com/w_100,h_50/a.png 1x, b.png 2x"');
        const local = await render(
            String.raw`<picture><source srcset="C:\pics\a,b.png 1x,D:\c.png 2x"><img src="l.png"></picture>`,
        );
        expect(local.html).toContain('srcset="file:///C:/pics/a,b.png 1x, file:///D:/c.png 2x"');
        expect(local.hasWebImages).toBe(false);
    });

    test('VIEW-3.6 Windows paths to images and documents become file URLs, in a srcset too', async () => {
        const { html } = await render(
            String.raw`[d](C:\docs\a.md) ![i](D:/images/b.png) <picture><source srcset="C:\pics\dark.png 1x, D:/pics/big.png 2x"><img src="l.png"></picture>`,
        );
        expect(html).toContain('href="file:///C:/docs/a.md"');
        expect(html).toContain('src="file:///D:/images/b.png"');
        expect(html).toContain('srcset="file:///C:/pics/dark.png 1x, file:///D:/pics/big.png 2x"');
    });

    test('VIEW-5.2 every block carries its source line, which a document cannot forge', async () => {
        const { html } = await render('# Title\n\nText\n\n- item\n\n<div data-line="99">Raw</div>');
        expect(html).toContain('<h1 id="user-content-title" data-line="1">');
        expect(html).toContain('<p data-line="3">');
        expect(html).toContain('<ul data-line="5">');
        expect(html).toContain('<div data-line="7">');
    });

    test('DIAG-1.1 a mermaid block becomes a placeholder holding its source', async () => {
        expect((await render('```mermaid\ngraph TD\n```')).html).toBe(
            '<div class="arkdo-mermaid" data-line="1"><pre data-line="1"><code class="language-mermaid">graph TD\n</code></pre></div>',
        );
    });
});
