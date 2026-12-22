/**
 * Mermaid diagrams in the document view (DIAG). The renderer leaves each diagram as a placeholder holding its source
 * (`div.arkdo-mermaid`), and this module draws them.
 *
 * - Mermaid runs in a hidden window of its own, `diagram.html` (`diagram-frame.ts`), which the core opens the first
 *   time a document has a diagram (`diagrams.rs`). Mermaid lays a diagram out by measuring it in a page, and in a
 *   process of its own a heavy diagram never freezes the window (DIAG-1.8). Its policy lets nothing load from outside
 *   the app, since Mermaid may load images while it measures (DIAG-1.7).
 * - It draws one diagram at a time, each within a time limit. A drawing past its limit, or a page that doesn't get
 *   ready in time, ends the window, and the diagram shows why in its place (DIAG-2.1); the next drawing opens a new
 *   one. Once the page fails to load, the rest of that pass's drawings fail with it rather than each waiting out
 *   the limit, and the next pass tries again.
 * - Drawings are cached by theme and source, so a reload draws again only the diagrams whose source changed, and the
 *   rest are put back as they were (DIAG-3.1). Only Mermaid's own answers are kept: a drawing that ran out of time,
 *   or that the page couldn't give, is tried again the next time it's asked for. One that no pass still wants when
 *   its turn comes isn't drawn.
 * - A drawing brought into the document has every address in its CSS and every image it links to removed, other
 *   than those within the drawing itself, so it can't load anything from the document's page either (DIAG-1.7).
 * - Each drawing put in the page is given ids of its own (`giveOwnIds`), so none takes another's styles or arrowheads.
 * - A placeholder once drawn keeps its drawing through every patch (`keepDrawn`), its source changing underneath it,
 *   until the new source is drawn in its place. So a changed diagram never flashes back to its source.
 */
import {
    closeDiagrams,
    drawInDiagrams,
    onDiagramDrawn,
    onDiagramsReady,
    openDiagrams,
    type DiagramTheme,
    type Drawing,
} from '../lib/core.ts';
import { icons } from '../lib/icons.ts';

export type { DiagramTheme, Drawing };

/** How long, in milliseconds, the diagrams' page may take to be ready, and a diagram to be drawn (DIAG-1.8). */
export const DIAGRAM_TIME_LIMITS = { load: 10_000, draw: 10_000 };

/** A drawing the page didn't give, which isn't cached, so it's tried again. */
class Unfinished extends Error {}

/** The page didn't get ready, so the drawings waiting for it fail too. */
class PageFailed extends Unfinished {}

/**
 * The diagrams window while it's open: the drawings it owes, by id, and its listeners. Once it's closed or forgotten,
 * `gone` fails, so nothing waits on it any more.
 */
interface Page {
    owed: Map<number, (drawing: Drawing) => void>;
    stop: (() => void)[];
    gone: Promise<never>;
    leave: (error: Error) => void;
}

function newPage(): Page {
    let leave: (error: Error) => void = () => undefined;
    const gone = new Promise<never>((_, reject) => (leave = reject));
    // Nothing may be waiting on it when it goes.
    gone.catch(() => undefined);
    return { owed: new Map(), stop: [], gone, leave };
}

let page: Promise<Page> | undefined;
let livePage: Page | undefined;
/**
 * Drawings are numbered from when the page started, so a page the dev server reloaded never takes an answer the
 * diagrams window owed the page before it.
 */
let nextId = Date.now();
/** Closing the diagrams window, which a new one waits for, so the core never closes the one just opened. */
let closing: Promise<void> = Promise.resolve();

function openPage(): Promise<Page> {
    page ??= startPage();
    return page;
}

async function startPage(): Promise<Page> {
    const opened = newPage();
    livePage = opened;
    let ready = (): void => undefined;
    const isReady = new Promise<void>((resolve) => (ready = resolve));
    try {
        opened.stop = await Promise.all([
            onDiagramsReady(() => ready()),
            onDiagramDrawn(({ id, drawing }) => {
                opened.owed.get(id)?.(drawing);
                opened.owed.delete(id);
            }),
        ]);
        await within(
            Promise.race([closing.then(openDiagrams).then(() => isReady), opened.gone]),
            DIAGRAM_TIME_LIMITS.load,
            () => new PageFailed("The diagrams' page didn't load."),
        );
    } catch (error) {
        closePage(opened);
        throw error instanceof PageFailed ? error : new PageFailed(`The diagrams' page didn't load: ${message(error)}`);
    }
    return opened;
}

/** Ends the page, if it's still the one open, so the next drawing opens a new one. */
function closePage(opened: Page): void {
    if (livePage !== opened) return;
    livePage = undefined;
    page = undefined;
    for (const stop of opened.stop) stop();
    opened.leave(new Unfinished('The diagrams window was closed.'));
    closing = closeDiagrams().catch(() => undefined);
}

/**
 * Forgets the page without closing it, for the fake core, which forgets the window's listeners each time it's
 * installed.
 */
export function forgetDiagramsPage(): void {
    livePage?.leave(new Unfinished('The diagrams window was forgotten.'));
    livePage = undefined;
    page = undefined;
}

/** `promise`, or what `failure` makes once `limit` milliseconds have passed. */
async function within<T>(promise: Promise<T>, limit: number, failure: () => Error): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(failure()), limit)));
    try {
        return await Promise.race([promise, late]);
    } finally {
        clearTimeout(timer);
    }
}

function message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** Has the page draw a diagram. A drawing past its limit, or that can't be asked for, ends the page. */
async function drawInPage(source: string, theme: DiagramTheme): Promise<Drawing> {
    const opened = await openPage();
    const id = nextId++;
    const answer = new Promise<Drawing>((resolve) => opened.owed.set(id, resolve));
    const seconds = DIAGRAM_TIME_LIMITS.draw / 1000;
    try {
        await drawInDiagrams(id, source, theme);
        return await within(
            Promise.race([answer, opened.gone]),
            DIAGRAM_TIME_LIMITS.draw,
            () => new Unfinished(`Drawing this diagram took longer than ${seconds} seconds, so it was stopped.`),
        );
    } catch (error) {
        opened.owed.delete(id);
        closePage(opened);
        throw error instanceof Unfinished ? error : new Unfinished(message(error));
    }
}

/** The page draws one diagram at a time, since Mermaid holds its settings globally. */
let queue: Promise<unknown> = Promise.resolve();

/**
 * A drawing asked for, kept in the cache while it's Mermaid's own answer. Until its turn comes, `wanted` holds
 * whether each that asked for it still wants it, so a drawing only passes a newer one replaced want isn't drawn.
 */
interface Entry {
    drawing: Promise<Drawing | undefined>;
    wanted: (() => boolean)[] | undefined;
}

/** Drawings by theme and source, the most recently used last. */
const cache = new Map<string, Entry>();
const CACHE_SIZE = 200;

/**
 * The page that last failed to load: why, and the passes that wanted the drawing it failed. Their other drawings fail
 * with it.
 */
let failedLoad: { passes: (() => boolean)[]; message: string } | undefined;

/**
 * Draws a diagram, or gives its drawing from the cache. `wanted` is the pass over a document that asks for it, which
 * says whether it's still the newest: a drawing that no pass still wants when its turn comes isn't drawn, and gives
 * nothing. Once the page fails to load for a pass, the rest of its drawings fail at once.
 */
export function drawDiagram(
    source: string,
    theme: DiagramTheme,
    wanted: () => boolean = () => true,
): Promise<Drawing | undefined> {
    const key = keyOf(source, theme);
    let entry = cache.get(key);
    if (entry) {
        cache.delete(key);
        entry.wanted?.push(wanted);
    } else {
        const made: Entry = { drawing: Promise.resolve(undefined), wanted: [wanted] };
        made.drawing = queue.then(() => turn(key, made, source, theme));
        queue = made.drawing;
        entry = made;
        if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value ?? '');
    }
    cache.set(key, entry);
    return entry.drawing;
}

async function turn(key: string, entry: Entry, source: string, theme: DiagramTheme): Promise<Drawing | undefined> {
    const wanted = entry.wanted ?? [];
    entry.wanted = undefined;
    const forget = (): void => {
        if (cache.get(key) === entry) cache.delete(key);
    };
    if (!wanted.some((wants) => wants())) {
        forget();
        return undefined;
    }
    const failed = failedLoad;
    if (failed && wanted.every((wants) => failed.passes.includes(wants))) {
        forget();
        return { kind: 'error', message: failed.message };
    }
    try {
        const drawing = await drawInPage(source, theme);
        return drawing.kind === 'svg'
            ? { kind: 'svg', svg: withoutWebAddresses(drawing.svg) }
            : { kind: 'error', message: drawing.message };
    } catch (error) {
        forget();
        if (error instanceof PageFailed) failedLoad = { passes: wanted, message: error.message };
        return { kind: 'error', message: message(error) };
    }
}

/**
 * Attributes that load the address they hold. A link (`<a href>`, or Mermaid's `xlink:href`) loads nothing, and is the
 * document view's to follow.
 */
const LOADING = new Set(['href', 'src', 'poster', 'background', 'data']);

/** Attributes that hold a list of addresses, or tell one of a click or a load. A drawing has no use for any. */
const REACHING = new Set(['srcset', 'imagesrcset', 'ping', 'attributionsrc']);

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
 * The kinds of CSS rule a drawing keeps, by their class's name. Each holds only declarations and other rules, which are
 * cleaned. A kind not listed is dropped, since what it holds may not be told: `@function`'s `result`, say.
 */
const RULES = new Set([
    'CSSStyleRule',
    'CSSNestedDeclarations',
    'CSSKeyframesRule',
    'CSSKeyframeRule',
    'CSSMediaRule',
    'CSSSupportsRule',
    'CSSContainerRule',
    'CSSLayerBlockRule',
    'CSSScopeRule',
    'CSSStartingStyleRule',
]);

/** The app's own classes, but for those Mermaid makes from the drawing's id, `arkdo-diagram-1`. */
const OWN_CLASS = /^arkdo-(?!diagram-\d)/;

/**
 * Removes from a drawing everything that could load from outside it (DIAG-1.7): the elements in {@link REMOVED},
 * the attributes in {@link REACHING}, images and other loading attributes that aren't `#id` or `data:`, and CSS that
 * names an address or an image, in its `<style>` elements, `style` attributes and presentation attributes. The
 * drawing's own references (`url(#arrowhead)`) stay. The app's own classes go too, so a label can't pass for a part of
 * the app, such as a code block's **Copy** button (VIEW-1.8).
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
            if (REACHING.has(name)) {
                element.removeAttributeNode(attribute);
            } else if (LOADING.has(name)) {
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
        element.classList.remove(...[...element.classList].filter((name) => OWN_CLASS.test(name)));
        if (element.localName === 'style') element.textContent = cleanStylesheet(element.textContent);
        if (element.localName === 'a') plainLink(element);
    }
    return template.innerHTML;
}

/** How many drawings have been given ids of their own. */
let owned = 0;

/**
 * Gives a drawing in the page ids no other has, and has what in it points to them follow (DIAG-1.1). The same drawing
 * can be there twice, the diagrams' page counts its ids from 1 each time it's opened, and Mermaid numbers some without
 * the drawing's own id in them, such as a Sankey diagram's gradients. Drawings that shared ids would take each other's
 * styles, and lose the arrowheads defined in one that isn't shown.
 */
export function giveOwnIds(svg: Element): void {
    const own = `arkdo-diagram-${++owned}`;
    const was = /^arkdo-diagram-\d+$/.test(svg.id) ? new RegExp(`${svg.id}(?!\\d)`, 'g') : undefined;
    /** Names made from the drawing's id, which its styles use too. */
    const renamed = (text: string): string => (was ? text.replace(was, own) : text);
    const others = new Map<string, string>();
    for (const element of [svg, ...svg.querySelectorAll('[id]')]) {
        const id = renamed(element.id);
        if (!id.includes(own)) others.set(id, `${own}-${id}`);
    }
    const idOf = (id: string): string => others.get(id) ?? id;
    const pointed = (text: string): string =>
        renamed(text).replace(/(url\(\s*["']?#)([^"')]+)/gi, (_, start: string, id: string) => start + idOf(id));
    for (const element of [svg, ...svg.querySelectorAll('*')]) {
        for (const attribute of element.attributes) {
            const { localName: name, value } = attribute;
            let next: string;
            if (name === 'id') next = idOf(renamed(value));
            else if (name === 'href') {
                // A link's address is the document's.
                if (element.localName === 'a' || !value.startsWith('#')) continue;
                next = `#${idOf(renamed(value.slice(1)))}`;
            } else if (name === 'aria-labelledby' || name === 'aria-describedby') {
                next = renamed(value).split(/\s+/).map(idOf).join(' ');
            } else next = pointed(value);
            if (next !== value) attribute.value = next;
        }
        if (element.localName === 'style') {
            const css = pointed(element.textContent);
            if (css !== element.textContent) element.textContent = css;
        }
    }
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
 * The stylesheet as the browser reads it, without any declaration that could load something, and with only the kinds of
 * rule in {@link RULES}: so no `@import`, and no `@property`, whose `initial-value` could name one. If anything that
 * could load is left all the same, none of it is kept.
 */
function cleanStylesheet(css: string): string {
    const sheet = new CSSStyleSheet();
    // Parsing loads nothing until the sheet is used, and a constructed sheet ignores `@import`.
    sheet.replaceSync(css);
    cleanRules(sheet);
    const cleaned = [...sheet.cssRules].map((rule) => rule.cssText).join('\n');
    if (LOADS.test(cleaned)) return '';
    // The browser writes a string's escapes out resolved, so `\3c /style\3e ` would come back as `</style>`, which
    // would end the `<style>` when the drawing is put in the page and let what follows in unclean. No `<` is left
    // as one: in CSS it only ever stands in a string or an escape, where `\3c ` reads the same.
    return cleaned.replace(/</g, '\\3c ');
}

interface RuleOwner {
    cssRules: CSSRuleList;
    deleteRule?: (index: number) => void;
}

function cleanRules(owner: RuleOwner): void {
    for (let index = owner.cssRules.length - 1; index >= 0; index--) {
        const rule = owner.cssRules[index];
        if (!rule) continue;
        // A keyframes rule's own rules are all keyframes, which are kept, so it never deletes by index.
        if (!RULES.has(rule.constructor.name)) {
            owner.deleteRule?.(index);
            continue;
        }
        const style = 'style' in rule && rule.style instanceof CSSStyleDeclaration ? rule.style : undefined;
        const nested = 'cssRules' in rule && rule.cssRules instanceof CSSRuleList ? (rule as RuleOwner) : undefined;
        if (style) cleanDeclarations(style);
        if (nested) cleanRules(nested);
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
    /** `kept` says whether the drawing is Mermaid's own answer, kept in the cache, or one to try again. */
    shown?: { key: string; drawing: Drawing; kept: boolean };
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
 * kept (DIAG-3.2). The keyboard stays on a diagram's expand button when it's drawn again. A pass stops once
 * `current` says a newer one has started, and a drawing it asked for that no newer pass wants isn't drawn; one already
 * drawing ends within its time limit.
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
        const shown = placed.get(diagram)?.shown;
        if (shown?.key === key && shown.kept) continue;
        const drawing = await drawDiagram(source, theme, current);
        if (!current()) return;
        if (!drawing || !diagram.isConnected || sourceOf(diagram) !== source) continue;
        const kept = cache.has(key);
        show(() => {
            const focused = diagram.querySelector('.arkdo-expand:focus') !== null;
            diagram.replaceChildren(drawingElement(drawing, source));
            if (focused) diagram.querySelector<HTMLElement>('.arkdo-expand')?.focus({ preventScroll: true });
            diagram.dataset.drawn = '';
            placed.set(diagram, { source, shown: { key, drawing, kept } });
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
        const svg = box.querySelector(':scope > svg');
        if (svg) giveOwnIds(svg);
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
