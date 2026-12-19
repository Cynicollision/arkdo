import { afterEach, expect, test } from 'vitest';
import './theme.css';

// Every pairing of text and background the design uses (02-architecture.md, How the window looks).
// A background with transparency is laid over the document's background first.
const pairs: [text: string, background: string][] = [
    ['--ui-fg', '--ui-surface'],
    ['--ui-fg', '--ui-sidebar'],
    ['--ui-fg', '--ui-hover'],
    ['--ui-fg', '--ui-selected'],
    ['--ui-fg', '--button'],
    ['--ui-muted', '--ui-surface'],
    ['--ui-muted', '--ui-sidebar'],
    ['--ui-muted', '--ui-hover'],
    ['--ui-muted', '--ui-selected'],
    // Home's recents, a gone one's name included, on Home and on a row's hover.
    ['--ui-muted', '--doc-bg'],
    // The active tab's name, which joins the document below it.
    ['--ui-fg', '--doc-bg'],
    ['--accent', '--ui-surface'],
    ['--accent', '--doc-bg'],
    ['--on-accent', '--accent-emphasis'],
    ['--alert-tip', '--ui-surface'],
    ['--doc-fg', '--doc-bg'],
    ['--doc-fg', '--doc-subtle'],
    ['--doc-fg', '--doc-code-inline'],
    ['--doc-fg', '--doc-mark'],
    ['--doc-muted', '--doc-bg'],
    ['--doc-muted', '--doc-subtle'],
    ['--doc-link', '--doc-bg'],
    ['--alert-note', '--doc-bg'],
    ['--alert-tip', '--doc-bg'],
    ['--alert-important', '--doc-bg'],
    ['--alert-warning', '--doc-bg'],
    ['--alert-caution', '--doc-bg'],
    ['--code-comment', '--doc-subtle'],
    ['--code-keyword', '--doc-subtle'],
    ['--code-constant', '--doc-subtle'],
    ['--code-variable', '--doc-subtle'],
    ['--code-function', '--doc-subtle'],
    ['--code-tag', '--doc-subtle'],
    ['--code-string', '--doc-subtle'],
    ['--code-invalid', '--doc-subtle'],
    ['--alert-caution', '--doc-subtle'],
    ['--alert-caution', '--doc-code-inline'],
    ['--match-fg', '--match'],
    ['--match-current-fg', '--match-current'],
    // The find bar's box: its text, its count, and No results.
    ['--ui-fg', '--ui-raised'],
    ['--ui-muted', '--ui-raised'],
    ['--alert-caution', '--ui-raised'],
    ['--ui-fg', '--bar-info'],
    ['--ui-fg', '--bar-warn'],
    ['--ui-fg', '--bar-danger'],
];

type Rgba = { r: number; g: number; b: number; a: number };

/** Reads a token's color as the browser computes it, with light-dark() resolved for the current theme. */
function tokenColor(token: string): Rgba {
    const probe = document.createElement('div');
    probe.style.color = `var(${token})`;
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    const parts = value.match(/[\d.]+/g)?.map(Number);
    if (!parts || parts.length < 3) throw new Error(`${token} computed to ${value}, not a color`);
    const [r = 0, g = 0, b = 0, a = 1] = parts;
    return { r, g, b, a };
}

function over(top: Rgba, under: Rgba): Rgba {
    const mix = (t: number, u: number) => t * top.a + u * (1 - top.a);
    return { r: mix(top.r, under.r), g: mix(top.g, under.g), b: mix(top.b, under.b), a: 1 };
}

function luminance({ r, g, b }: Rgba): number {
    const channel = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(text: string, background: string): number {
    const bg = over(tokenColor(background), tokenColor('--doc-bg'));
    const fg = over(tokenColor(text), bg);
    const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
}

afterEach(() => {
    document.documentElement.removeAttribute('data-theme');
});

for (const theme of ['light', 'dark']) {
    test(`APP-9.1 text meets WCAG AA contrast in ${theme}`, () => {
        document.documentElement.dataset.theme = theme;
        const failing = pairs
            .map(([text, background]) => ({ text, background, ratio: contrast(text, background) }))
            .filter(({ ratio }) => ratio < 4.5)
            .map(({ text, background, ratio }) => `${text} on ${background}: ${ratio.toFixed(2)}:1`);
        expect(failing).toEqual([]);
    });
}

test('the theme follows data-theme', () => {
    document.documentElement.dataset.theme = 'light';
    const light = tokenColor('--doc-bg');
    document.documentElement.dataset.theme = 'dark';
    const dark = tokenColor('--doc-bg');
    expect(light).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(dark).toEqual({ r: 13, g: 17, b: 23, a: 1 });
});
