/**
 * Mermaid diagrams in the document view (DIAG). The renderer leaves each diagram as a placeholder holding its source
 * (`div.arkdo-mermaid`), and this module draws them.
 *
 * - Mermaid runs in a hidden page of the app's own, `diagram.html` (`diagram-frame.ts`), made the first time a
 *   document has a diagram. Mermaid lays a diagram out by measuring it in a page, and may load images while it does,
 *   so it measures in one whose policy lets nothing load from outside the app (DIAG-1.7).
 * - It draws one diagram at a time. Drawings are cached by theme and source, so a reload draws again only the
 *   diagrams whose source changed, and the rest are put back as they were (DIAG-3.1).
 * - A drawing brought into the document has every address in its CSS and every image it links to removed, other
 *   than those within the drawing itself, so it can't load anything from the document's page either (DIAG-1.7).
 * - A placeholder once drawn keeps its drawing through every patch (`keepDrawn`), its source changing underneath it,
 *   until the new source is drawn in its place. So a changed diagram never flashes back to its source.
 */
import { icons } from '../lib/icons.ts';

export type DiagramTheme = 'light' | 'dark';

/** A diagram as drawn: its SVG, or why Mermaid couldn't draw it (DIAG-2.1). */
export type Drawing = { kind: 'svg'; svg: string } | { kind: 'error'; message: string };

type Draw = (source: string, theme: DiagramTheme) => Promise<Drawing>;

let frame: Promise<Draw> | undefined;

/**
 * The hidden page, once Mermaid is ready in it. It's laid out, so Mermaid can measure, but out of sight, and never
 * reached by the pointer, the keyboard or a screen reader.
 */
function diagramFrame(): Promise<Draw> {
    frame ??= new Promise<Draw>((resolve, reject) => {
        const element = document.createElement('iframe');
        element.src = '/diagram.html';
        element.title = 'Diagrams';
        element.tabIndex = -1;
        element.setAttribute('aria-hidden', 'true');
        element.style.cssText =
            'position:fixed;top:0;left:0;width:1280px;height:800px;border:0;visibility:hidden;pointer-events:none;';
        const ready = (event: MessageEvent) => {
            const draw = element.contentWindow?.arkdoDraw;
            if (event.source !== element.contentWindow || event.data !== 'arkdo-diagrams-ready' || !draw) return;
            window.removeEventListener('message', ready);
            resolve(draw);
        };
        window.addEventListener('message', ready);
        element.addEventListener('error', () => reject(new Error("The diagrams' page didn't load.")));
        document.body.append(element);
    });
    return frame;
}

/** The frame draws one diagram at a time, since Mermaid holds its settings globally. */
let queue: Promise<unknown> = Promise.resolve();

/** Drawings by theme and source, the most recently used last. */
const cache = new Map<string, Promise<Drawing>>();
const CACHE_SIZE = 200;

/** Draws a diagram, or gives its drawing from the cache. */
export function drawDiagram(source: string, theme: DiagramTheme): Promise<Drawing> {
    const key = keyOf(source, theme);
    let drawing = cache.get(key);
    if (drawing) cache.delete(key);
    else {
        drawing = queue.then(() => draw(source, theme));
        queue = drawing;
        if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value ?? '');
    }
    cache.set(key, drawing);
    return drawing;
}

async function draw(source: string, theme: DiagramTheme): Promise<Drawing> {
    try {
        const drawing = await (await diagramFrame())(source, theme);
        return drawing.kind === 'svg'
            ? { kind: 'svg', svg: withoutWebAddresses(drawing.svg) }
            : { kind: 'error', message: drawing.message };
    } catch (error) {
        return { kind: 'error', message: String(error) };
    }
}

/**
 * Attributes that load what they name. A link (`<a href>`, or Mermaid's `xlink:href`) loads nothing, and is the
 * document view's to follow.
 */
const LOADING = new Set(['href', 'src', 'srcset', 'poster', 'background', 'data']);

/** A CSS value that may load something: an address, or an image function, other than one within the drawing. */
const LOADS = /url\(\s*(?!["']?\s*#)|image\(|image-set\(|cross-fade\(|element\(/i;

/**
 * Elements that load, run or navigate whatever their attributes: scripts, frames and embeds, `<meta http-equiv>`,
 * `<link>` and `<base>`, forms, media, and SMIL's animations, which can set an `href` once the drawing is shown.
 * Mermaid's own sanitizing removes them today; this doesn't rely on it. `<foreignObject>` stays, since Mermaid draws
 * labels in it, and what's inside it is cleaned like the rest.
 */
const REMOVED = new Set([
    'script',
    'noscript',
    'iframe',
    'frame',
    'frameset',
    'object',
    'embed',
    'applet',
    'portal',
    'meta',
    'link',
    'base',
    'form',
    'input',
    'button',
    'textarea',
    'select',
    'audio',
    'video',
    'source',
    'track',
    'set',
    'animate',
    'animatemotion',
    'animatetransform',
    'discard',
    'handler',
    'listener',
]);

/**
 * Removes from a drawing everything that could load from outside it (DIAG-1.7): the elements in {@link REMOVED},
 * images and other loading attributes that aren't `#id` or `data:`, and CSS that names an address or an image, in its
 * `<style>` elements, `style` attributes and presentation attributes. The drawing's own references
 * (`url(#arrowhead)`) stay.
 */
export function withoutWebAddresses(svg: string): string {
    const template = document.createElement('template');
    template.innerHTML = svg;
    for (const element of template.content.querySelectorAll('*')) {
        if (REMOVED.has(element.localName.toLowerCase())) element.remove();
    }
    for (const element of template.content.querySelectorAll('*')) {
        for (const attribute of [...element.attributes]) {
            const name = attribute.localName.toLowerCase();
            if (LOADING.has(name)) {
                if (element.localName !== 'a' && !/^\s*(#|data:)/i.test(attribute.value)) {
                    element.removeAttributeNode(attribute);
                }
            } else if (name === 'style') {
                const style = (element as HTMLElement | SVGElement).style;
                cleanDeclarations(style);
                if (style.length === 0) element.removeAttribute('style');
            } else if (name.startsWith('on')) {
                element.removeAttributeNode(attribute);
            } else if (attribute.value.includes('\\') || LOADS.test(attribute.value)) {
                // A presentation attribute (`fill="url(…)"`). CSS escapes could hide an address, so any is removed.
                element.removeAttributeNode(attribute);
            }
        }
        if (element.localName === 'style') element.textContent = cleanStylesheet(element.textContent);
        if (element.localName === 'a') plainLink(element);
    }
    return template.innerHTML;
}

const XLINK = 'http://www.w3.org/1999/xlink';

/**
 * Mermaid writes a node's link (`click A "other.md"`) as `xlink:href`, which the document view's `a[href]` doesn't
 * find, so the link would navigate the window itself (APP-5.5). It becomes a plain `href`, and loses its `target`,
 * since the document view follows every link itself.
 */
function plainLink(link: Element): void {
    const address = link.getAttributeNS(XLINK, 'href');
    if (address !== null) {
        if (!link.hasAttribute('href')) link.setAttribute('href', address);
        link.removeAttributeNS(XLINK, 'href');
    }
    link.removeAttribute('target');
}

/**
 * The stylesheet as the browser reads it, without any declaration that could load something, and with only the rules
 * that hold declarations or other rules: so no `@import`, and no `@property`, whose `initial-value` could name one.
 */
function cleanStylesheet(css: string): string {
    const sheet = new CSSStyleSheet();
    // Parsing loads nothing until the sheet is used, and a constructed sheet ignores `@import`.
    sheet.replaceSync(css);
    cleanRules(sheet);
    // The browser writes a string's escapes out resolved, so `\3c /style\3e ` would come back as `</style>`, which
    // would end the `<style>` when the drawing is put in the page and let what follows in unclean. No `<` is left
    // as one: in CSS it only ever stands in a string or an escape, where `\3c ` reads the same.
    return [...sheet.cssRules]
        .map((rule) => rule.cssText)
        .join('\n')
        .replace(/</g, '\\3c ');
}

interface RuleOwner {
    cssRules: CSSRuleList;
    deleteRule?: (index: number) => void;
}

function cleanRules(owner: RuleOwner): void {
    for (let index = owner.cssRules.length - 1; index >= 0; index--) {
        const rule = owner.cssRules[index];
        if (!rule) continue;
        const style = 'style' in rule && rule.style instanceof CSSStyleDeclaration ? rule.style : undefined;
        const nested = 'cssRules' in rule && rule.cssRules instanceof CSSRuleList ? (rule as RuleOwner) : undefined;
        if (style) cleanDeclarations(style);
        if (nested) cleanRules(nested);
        // A keyframes rule's own rules are all keyframes, which have declarations, so it never deletes by index.
        if (!style && !nested) owner.deleteRule?.(index);
    }
}

/**
 * Most values are as the browser read them, escapes resolved. A custom property's, or one with `var()` in it, is kept
 * as written, where an escape (`\75rl(`) could hide an address, so any value with an escape is removed too.
 * A shorthand with `var()` in it (`background: var(--c) url(…)`) isn't listed: only its parts are, and they read as
 * empty until the variable is known. So the declarations are checked again as written, and if anything that could
 * load is left, all of them go.
 */
function cleanDeclarations(style: CSSStyleDeclaration): void {
    for (const property of [...style]) {
        const value = style.getPropertyValue(property);
        if (value.includes('\\') || LOADS.test(value)) style.removeProperty(property);
    }
    if (style.cssText.includes('\\') || LOADS.test(style.cssText)) style.cssText = '';
}

/** What a placeholder in the page holds: its source, and once drawn, the drawing it shows and what it was drawn from. */
interface Placed {
    source: string;
    shown?: { key: string; drawing: Drawing };
}

const placed = new WeakMap<Element, Placed>();

function keyOf(source: string, theme: DiagramTheme): string {
    return `${theme}\n${source}`;
}

/** A diagram's Mermaid source, as the document has it now, drawn or not. */
export function sourceOf(diagram: Element): string {
    return placed.get(diagram)?.source ?? diagram.querySelector('code')?.textContent ?? '';
}

/** What a diagram in the page shows, once drawn. */
export function drawingOf(diagram: Element): Drawing | undefined {
    return placed.get(diagram)?.shown?.drawing;
}

/**
 * For the patch: when `from` is a drawn diagram, it takes `to`'s source and line and keeps its drawing until the new
 * source is drawn ({@link drawDiagrams}). Says whether it did, so the patch leaves `from` as it is.
 */
export function keepDrawn(from: Element, to: Element): boolean {
    const held = placed.get(from);
    if (!held?.shown) return false;
    if (!to.classList.contains('arkdo-mermaid')) {
        // The patch makes it into something else, so it's no longer a diagram.
        placed.delete(from);
        return false;
    }
    held.source = to.querySelector('code')?.textContent ?? '';
    const line = to.getAttribute('data-line');
    if (line === null) from.removeAttribute('data-line');
    else from.setAttribute('data-line', line);
    return true;
}

/**
 * Draws every diagram in `article` that doesn't show its source in `theme` yet, in document order, one at a time,
 * so the text is never held up (DIAG-1.6). `show` puts each drawing in its place, and is where the reader's place is
 * kept (DIAG-3.2). A pass stops once `current` says a newer one has started.
 */
export async function drawDiagrams(
    article: HTMLElement,
    theme: DiagramTheme,
    current: () => boolean,
    show: (put: () => void) => void,
): Promise<void> {
    for (const diagram of article.querySelectorAll<HTMLElement>('.arkdo-mermaid')) {
        const source = sourceOf(diagram);
        const key = keyOf(source, theme);
        if (placed.get(diagram)?.shown?.key === key) continue;
        const drawing = await drawDiagram(source, theme);
        if (!current()) return;
        if (!diagram.isConnected || sourceOf(diagram) !== source) continue;
        show(() => {
            diagram.replaceChildren(drawingElement(drawing, source));
            diagram.dataset.drawn = '';
            placed.set(diagram, { source, shown: { key, drawing } });
        });
    }
}

function icon(name: keyof typeof icons): string {
    return `<svg class="octicon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="currentColor"><path d="${icons[name]}"/></svg>`;
}

/**
 * A drawing as the document shows it: the diagram with its expand button (DIAG-4.1), or Mermaid's error above the
 * source (DIAG-2.1).
 */
function drawingElement(drawing: Drawing, source: string): HTMLElement {
    const box = document.createElement('div');
    if (drawing.kind === 'svg') {
        box.className = 'arkdo-diagram';
        box.innerHTML = drawing.svg;
        const expand = document.createElement('button');
        expand.type = 'button';
        expand.className = 'arkdo-expand';
        expand.title = 'Expand';
        expand.setAttribute('aria-label', 'Expand diagram');
        expand.innerHTML = icon('screen-full');
        box.append(expand);
        return box;
    }
    box.className = 'arkdo-diagram-error';
    const message = document.createElement('div');
    message.className = 'arkdo-diagram-message';
    message.innerHTML = icon('stop');
    const text = document.createElement('span');
    text.textContent = drawing.message;
    message.append(text);
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = source.replace(/\n$/, '');
    pre.append(code);
    box.append(message, pre);
    return box;
}
