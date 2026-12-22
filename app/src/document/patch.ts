/**
 * Puts a document's new HTML into the page, changing only what changed (VIEW-5.3), so a reload doesn't flash,
 * reload images or lose the selection outside what was edited. A drawn diagram keeps its drawing, and takes the new
 * source to be drawn from (`diagrams.ts`, DIAG-3.1). A `<details>` stays as the reader left it, open or closed.
 *
 * Blocks are matched first by what they hold, their source lines aside, so a block that didn't change keeps its
 * element wherever it moved, a block added above it included. A block that changed, and the text between blocks, is
 * matched with what's in its place, if it's of the same kind, and changed to match. Blocks that are gone are taken
 * out first, then only blocks that are new, or that moved past others, are put in, and the rest are left where they
 * are. The blocks inside a block that changed, such as a list's items, are matched the same way.
 */
import morphdom from 'morphdom';
import { keepDrawn, sourceOf } from './diagrams.ts';

/** Whether each `<details>` in the page is open in the document itself, whatever the reader made of it since. */
const written = new WeakMap<Element, boolean>();

export function patchDocument(article: HTMLElement, html: string): void {
    const next = document.createElement('article');
    next.innerHTML = html;
    for (const details of next.querySelectorAll('details')) written.set(details, details.open);
    patchBlocks(article, next);
}

/** Changes the blocks in one element to match another's, which gives up those that are new. */
function patchBlocks(parent: Element, next: Element): void {
    const from = [...parent.childNodes];
    const to = [...next.childNodes];
    const paired = pair(from, to);
    const kept = new Set(paired.filter((node) => node !== undefined));
    // What's gone goes first, so the blocks after it are found in place rather than put in again.
    for (const node of from) if (!kept.has(node)) node.remove();
    let cursor = parent.firstChild;
    to.forEach((node, index) => {
        const match = paired[index];
        if (match) morph(match, node);
        const placed = match ?? node;
        if (placed === cursor) cursor = cursor.nextSibling;
        else parent.insertBefore(placed, cursor);
    });
}

/** Changes a block to match another, leaving what's the same as it is. */
function morph(from: ChildNode, to: ChildNode): void {
    if (!(from instanceof Element) || !(to instanceof Element)) {
        if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
        return;
    }
    if (from instanceof HTMLDetailsElement && to instanceof HTMLDetailsElement) keepOpen(from, to);
    morphdom(from, to, {
        // A part that hasn't changed is left exactly as it is, children and all.
        onBeforeElUpdated: (element, other) => !element.isEqualNode(other) && !keepDrawn(element, other),
        onBeforeElChildrenUpdated: (element, other) => {
            if (!holdsBlocks(element) && !holdsBlocks(other)) return true;
            patchBlocks(element, other);
            return false;
        },
    });
}

/** Has `to` open or closed as the reader left `from`, unless the document itself now says otherwise. */
function keepOpen(from: HTMLDetailsElement, to: HTMLDetailsElement): void {
    const now = to.open;
    if (written.get(from) === now) to.open = from.open;
    written.set(from, now);
}

function holdsBlocks(element: Element): boolean {
    return element.querySelector('[data-line], details, .arkdo-mermaid') !== null;
}

function isDiagram(node: ChildNode): boolean {
    return node instanceof Element && node.classList.contains('arkdo-mermaid');
}

/**
 * What a block holds, its source lines aside, and whether each `<details>` is open. A diagram is taken by its source,
 * drawn or not, and so is one inside a block, such as in a `<details>` or a list.
 */
function contentOf(node: Element): string {
    if (isDiagram(node)) return `diagram\n${sourceOf(node)}`;
    let block = node;
    const inside = node.querySelectorAll('.arkdo-mermaid');
    if (inside.length > 0) {
        block = node.cloneNode(true) as Element;
        block.querySelectorAll('.arkdo-mermaid').forEach((copy, index) => {
            const diagram = inside[index];
            copy.replaceWith(document.createComment(`diagram ${diagram ? sourceOf(diagram) : ''}`));
        });
    }
    // Text that reads like either is left out too, which only makes two blocks more alike: they're still changed to match.
    return block.outerHTML.replace(/ data-line="\d+"| open=""/g, '');
}

/**
 * For each new block, the old one it keeps, if any: first an old block holding the same; then, for a block that
 * changed, the old block in its place among those left, if it's of the same kind. Text between blocks, mostly the same
 * space, is matched only by its place.
 */
function pair(from: ChildNode[], to: ChildNode[]): (ChildNode | undefined)[] {
    const same = pairSame(from.filter(isElement), to.filter(isElement));
    const paired: (ChildNode | undefined)[] = to.map((node) => (isElement(node) ? same.get(node) : undefined));
    const used = new Set(paired.filter((node) => node !== undefined));
    const position = new Map(from.map((node, index) => [node, index]));
    // A block that changed takes the old block after the one the block before it kept, if no other block kept it.
    let after = -1;
    to.forEach((node, index) => {
        const match = paired[index];
        if (match) {
            after = position.get(match) ?? after;
            return;
        }
        const candidate = from[after + 1];
        if (candidate && !used.has(candidate) && sameKind(candidate, node)) {
            paired[index] = candidate;
            used.add(candidate);
            after++;
        }
    });
    return paired;
}

function isElement(node: ChildNode): node is Element & ChildNode {
    return node instanceof Element;
}

/**
 * The new blocks that hold the same as an old one, each with it. Of several that read the same, such as an
 * **Example:** in each section, each keeps its own: those that are there once on both sides are matched first, then
 * those beside a matched one, then those at either end and beside them, and only then what's left, in order.
 */
function pairSame(from: Element[], to: Element[]): Map<Element, Element> {
    const [was, now] = [from.map(contentOf), to.map(contentOf)];
    const places = new Map<string, { was: number[]; now: number[] }>();
    const placesOf = (content: string) => {
        const known = places.get(content) ?? { was: [], now: [] };
        places.set(content, known);
        return known;
    };
    was.forEach((content, at) => placesOf(content).was.push(at));
    now.forEach((content, at) => placesOf(content).now.push(at));

    /** The old block's place for each new one's, and the old ones taken. */
    const kept = new Map<number, number>();
    const taken = new Set<number>();
    const keep = (at: number, old: number): void => {
        kept.set(at, old);
        taken.add(old);
    };
    for (const { was: olds, now: news } of places.values()) {
        const [old, at] = [olds[0], news[0]];
        if (olds.length === 1 && news.length === 1 && old !== undefined && at !== undefined) keep(at, old);
    }
    const follow = (at: number, old: number | undefined, by: 1 | -1): void => {
        if (old === undefined || kept.has(at) || taken.has(old + by)) return;
        if (now[at] !== undefined && now[at] === was[old + by]) keep(at, old + by);
    };
    const spread = (): void => {
        for (let at = 1; at < to.length; at++) follow(at, kept.get(at - 1), 1);
        for (let at = to.length - 2; at >= 0; at--) follow(at, kept.get(at + 1), -1);
    };
    spread();
    follow(0, -1, 1);
    follow(to.length - 1, from.length, -1);
    spread();
    for (const { was: olds, now: news } of places.values()) {
        const left = olds.filter((old) => !taken.has(old));
        for (const at of news) {
            const old = kept.has(at) ? undefined : left.shift();
            if (old !== undefined) keep(at, old);
        }
    }

    const pairs = new Map<Element, Element>();
    for (const [at, old] of kept) {
        const [block, other] = [to[at], from[old]];
        if (block && other) pairs.set(block, other);
    }
    return pairs;
}

/** Whether a block can be changed into another: the same element, and both diagrams or both not. */
function sameKind(from: ChildNode, to: ChildNode): boolean {
    return from.nodeName === to.nodeName && isDiagram(from) === isDiagram(to);
}
