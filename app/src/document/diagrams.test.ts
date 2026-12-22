import { expect, test } from 'vitest';
import { withoutWebAddresses } from './diagrams.ts';

function cleaned(svg: string): DocumentFragment {
    const template = document.createElement('template');
    template.innerHTML = withoutWebAddresses(svg);
    return template.content;
}

test('DIAG-1.7 a drawing’s stylesheet keeps its own references and loses every address and image', () => {
    const svg = cleaned(
        '<svg><style>' +
            '@import url(https://example.com/a.css);' +
            '#d .node { fill: #f96; stroke: url(#d-gradient); }' +
            '#d .a { background: red url(https://example.com/b.png); }' +
            '#d .b { background-image: u\\72l(https://example.com/c.png); }' +
            '#d .c { background-image: image-set("https://example.com/d.png" 1x); }' +
            '@media screen { #d .e { cursor: url(https://example.com/e.cur), auto; } }' +
            '@font-face { font-family: x; src: url(https://example.com/f.woff); }' +
            '</style></svg>',
    );
    const css = svg.querySelector('style')?.textContent ?? '';
    expect(css).not.toContain('example.com');
    expect(css).not.toContain('@import');
    expect(css).toMatch(/fill: (#f96|rgb\(255, 153, 102\))/);
    expect(css).toMatch(/stroke: url\("?#d-gradient"?\)/);
    expect(css).toMatch(/background-color: red|background: red/);
});

test('DIAG-1.7 a drawing’s attributes lose every address but its own, and its links stay', () => {
    const svg = cleaned(
        '<svg>' +
            '<image href="https://example.com/a.png"/>' +
            '<image href="data:image/png;base64,AAAA"/>' +
            '<use href="#d-marker"/>' +
            '<rect fill="url(https://example.com/b.svg#p)" stroke="url(#d-gradient)" style="fill: url(https://example.com/c.png); stroke: blue"/>' +
            '<rect fill="u\\72l(https://example.com/d.svg)"/>' +
            '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml"><img src="https://example.com/e.png" srcset="https://example.com/f.png 2x"></div></foreignObject>' +
            '<a href="https://example.com/page"><text>A link</text></a>' +
            '</svg>',
    );
    const [web, data] = [...svg.querySelectorAll('image')];
    expect(web?.hasAttribute('href')).toBe(false);
    expect(data?.getAttribute('href')).toBe('data:image/png;base64,AAAA');
    expect(svg.querySelector('use')?.getAttribute('href')).toBe('#d-marker');
    const [rect, escaped] = [...svg.querySelectorAll('rect')];
    expect(rect?.hasAttribute('fill')).toBe(false);
    expect(rect?.getAttribute('stroke')).toBe('url(#d-gradient)');
    expect(rect?.getAttribute('style')).toBe('stroke: blue;');
    expect(escaped?.hasAttribute('fill')).toBe(false);
    const img = svg.querySelector('img');
    expect(img?.hasAttribute('src')).toBe(false);
    expect(img?.hasAttribute('srcset')).toBe(false);
    expect(svg.querySelector('a')?.getAttribute('href')).toBe('https://example.com/page');
});

test('DIAG-1.7 an image in a label loses its srcset, whatever its first address is, and a link what it would tell', () => {
    for (const first of ['#a 0.1x', 'data:image/png;base64,AAAA 0.1x', ' #a 1w', '']) {
        const srcset = `${first}, https://example.com/a.png 1x`;
        const svg = cleaned(
            '<svg><foreignObject><div xmlns="http://www.w3.org/1999/xhtml">' +
                `<img src="#b" srcset="${srcset}" sizes="1px" attributionsrc="https://example.com/b">` +
                '<a href="other.md" ping="https://example.com/c">A link</a></div></foreignObject></svg>',
        );
        expect(svg.querySelector('img'), srcset).not.toBeNull();
        expect(svg.querySelector('svg')?.outerHTML, srcset).not.toContain('example.com');
    }
});

test('DIAG-1.7 a stylesheet keeps only the kinds of rule that are known to be clean', () => {
    const svg = cleaned(
        '<svg><style>' +
            '@function --f() { result: url(https://example.com/a.png); }' +
            '#d .a { background: --f(); color: red; }' +
            '@font-face { font-family: x; src: url(https://example.com/f.woff); }' +
            '@keyframes dash { to { stroke-dashoffset: 0; } }' +
            '@media screen { #d .b { color: blue; } }' +
            '</style></svg>',
    );
    const css = svg.querySelector('style')?.textContent ?? '';
    expect(css).not.toMatch(/example\.com|@function|@font-face/);
    expect(css).toMatch(/color: red/);
    expect(css).toMatch(/@keyframes dash/);
    expect(css).toMatch(/@media screen/);
});

test('VIEW-1.8 a label can’t pass for a part of the app, such as a Copy button, and keeps its other classes', () => {
    const svg = cleaned(
        '<svg><foreignObject><div xmlns="http://www.w3.org/1999/xhtml" class="nodeLabel arkdo-code">' +
            '<div class="arkdo-copy">Copy</div><div class="arkdo-mermaid mine"><code>x</code></div></div></foreignObject></svg>',
    );
    expect(svg.querySelector('[class*="arkdo-"]')).toBeNull();
    expect(svg.querySelector('.nodeLabel .mine')?.textContent).toBe('x');
});

test('DIAG-1.7 an address can’t hide in a custom property, a var() fallback or an @property rule', () => {
    const svg = cleaned(
        '<svg><style>' +
            '#d .a { --a: \\75rl("https://example.com/a.png"); background-image: var(--a); }' +
            '#d .b { background-image: var(--x, \\75rl("https://example.com/b.png")); }' +
            '#d .c { --c: url("https://example.com/c.png"); color: red; }' +
            '@property --p { syntax: "*"; inherits: false; initial-value: url("https://example.com/p.png"); }' +
            '#d .d { background-image: var(--p); }' +
            '</style>' +
            '<rect style="--s: \\75rl(https://example.com/s.png); fill: var(--s, red)"/>' +
            '</svg>',
    );
    const css = svg.querySelector('style')?.textContent ?? '';
    expect(css).not.toMatch(/example\.com|\\|@property/);
    expect(css).toMatch(/color: red/);
    expect(svg.querySelector('rect')?.getAttribute('style') ?? '').not.toMatch(/example\.com|\\/);
});

test('DIAG-1.7 an address can’t hide in a shorthand that uses var(), whose parts read as empty', () => {
    const svg = cleaned(
        '<svg><style>' +
            '#d .a { background: var(--c, transparent) url(https://example.com/a.png); }' +
            '#d .b { border-image: var(--w, 1) url(https://example.com/b.png); color: red; }' +
            '#d .c { font: var(--f, 12px sans-serif); color: blue; }' +
            '</style>' +
            '<rect style="background: var(--c, red) u\\72l(https://example.com/s.png); stroke: blue"/>' +
            '</svg>',
    );
    const css = svg.querySelector('style')?.textContent ?? '';
    expect(css).not.toMatch(/example\.com|\\/);
    // A shorthand with var() that names nothing to load stays, as do the rules' other declarations.
    expect(css).toMatch(/font: var\(--f, 12px sans-serif\)/);
    expect(css).toMatch(/color: blue/);
    expect(svg.querySelector('rect')?.getAttribute('style') ?? '').not.toMatch(/example\.com|\\/);
});

test('DIAG-1.7 APP-5.3 a drawing loses every element that loads, runs or navigates, and keeps its labels', () => {
    const svg = cleaned(
        '<svg>' +
            '<script>window.ran = true</script>' +
            '<a href="#x"><set attributeName="href" to="https://example.com/"/><text>Set</text></a>' +
            '<a href="#y"><animate attributeName="href" values="https://example.com/"/><text>Animated</text></a>' +
            '<rect><animateTransform attributeName="transform"/><animateMotion dur="1s"/><discard/></rect>' +
            '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml"><span>Label</span>' +
            '<meta http-equiv="refresh" content="0; url=https://example.com/">' +
            '<iframe srcdoc="&lt;script&gt;parent.ran = true&lt;/script&gt;"></iframe>' +
            '<object data="https://example.com/a.svg"></object><embed src="https://example.com/b.svg">' +
            '<link rel="stylesheet" href="https://example.com/c.css"><base href="https://example.com/">' +
            '<form action="https://example.com/"><input name="a"><button>Go</button></form>' +
            '<video poster="https://example.com/d.png"><source src="https://example.com/e.mp4"></video>' +
            '</div></foreignObject>' +
            '</svg>',
    );
    for (const name of [
        'meta',
        'script',
        'set',
        'animate',
        'animateTransform',
        'animateMotion',
        'discard',
        'iframe',
        'object',
        'embed',
        'link',
        'base',
        'form',
        'input',
        'button',
        'video',
        'source',
    ]) {
        expect(
            [...svg.querySelectorAll('*')].filter((element) => element.localName === name),
            name,
        ).toEqual([]);
    }
    expect(svg.querySelector('span')?.textContent).toBe('Label');
    expect([...svg.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual(['#x', '#y']);
    expect(svg.querySelector('svg')?.textContent).toContain('Animated');
});

test('DIAG-1.7 a stylesheet can’t write its own end and let elements in after it', () => {
    const escaped = '\\3c /style\\3e \\3c img src=https://example.com/a.png\\3e ';
    const svg =
        '<svg><style>.a { fill: red; } .b::after { content: "' +
        escaped +
        '"; }</style>' +
        '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml"><style>a::after { content: "' +
        escaped +
        '"; }</style><span>Label</span></div></foreignObject></svg>';
    const once = withoutWebAddresses(svg);
    // Put in the page as the document view puts it, the cleaned drawing is read again.
    const again = cleaned(once);
    expect(again.querySelector('img')).toBeNull();
    expect(again.querySelectorAll('style')).toHaveLength(2);
    expect(again.querySelector('span')?.textContent).toBe('Label');
    for (const style of again.querySelectorAll('style')) expect(style.textContent).not.toContain('<');
});

test('APP-5.5 a drawing’s xlink:href link becomes a plain href, which the document view follows', () => {
    const svg = cleaned(
        '<svg xmlns:xlink="http://www.w3.org/1999/xlink">' +
            '<a xlink:href="other.md" target="_blank"><text>A link</text></a>' +
            '<a href="kept.md" xlink:href="dropped.md"><text>Both</text></a>' +
            '</svg>',
    );
    const [link, both] = [...svg.querySelectorAll('a')];
    expect(link?.getAttribute('href')).toBe('other.md');
    expect(both?.getAttribute('href')).toBe('kept.md');
    for (const a of [link, both]) {
        expect(a?.hasAttributeNS('http://www.w3.org/1999/xlink', 'href')).toBe(false);
        expect(a?.hasAttribute('target')).toBe(false);
    }
});
