/**
 * Puts a document's new HTML into the page, changing only what changed (VIEW-5.3), so a reload doesn't flash,
 * reload images or lose the selection outside what was edited. A drawn diagram keeps its drawing, and takes the new
 * source to be drawn from (`diagrams.ts`, DIAG-3.1).
 *
 * The document's blocks are matched first by what they hold, their source lines aside, so a block that didn't change
 * keeps its element wherever it moved, a block added above it included. A block that changed, and the text between
 * blocks, is matched with what's in its place, if it's of the same kind, and changed to match. Blocks that are
 * gone are taken out first, then only blocks that are new, or that moved past others, are put in, and the rest are
 * left where they are.
 */
import morphdom from 'morphdom';
import { keepDrawn, sourceOf } from './diagrams.ts';

export function patchDocument(article: HTMLElement, html: string): void {
    const next = document.createElement('article');
    next.innerHTML = html;
    const from = [...article.childNodes];
    const to = [...next.childNodes];
    const paired = pair(from, to);
    const kept = new Set(paired.filter((node) => node !== undefined));
    // What's gone goes first, so the blocks after it are found in place rather than put in again.
    for (const node of from) if (!kept.has(node)) node.remove();
    let cursor = article.firstChild;
    to.forEach((node, index) => {
        const match = paired[index];
        if (match) morph(match, node);
        const placed = match ?? node;
        if (placed === cursor) cursor = cursor.nextSibling;
        else article.insertBefore(placed, cursor);
    });
}

/** Changes a block to match another, leaving what's the same as it is. */
function morph(from: ChildNode, to: ChildNode): void {
    if (!(from instanceof Element)) {
        if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
        return;
    }
    morphdom(from, to, {
        // A part that hasn't changed is left exactly as it is, children and all.
        onBeforeElUpdated: (element, other) => !element.isEqualNode(other) && !keepDrawn(element, other),
    });
}

function isDiagram(node: ChildNode): boolean {
    return node instanceof Element && node.classList.contains('arkdo-mermaid');
}

/**
 * What a block holds, its source lines aside. A diagram is taken by its source, drawn or not, and so is one inside a
 * block, such as in a `<details>` or a list.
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
    return block.outerHTML.replace(/ data-line="\d+"/g, '');
}

/**
 * For each new block, the old one it keeps, if any: first an old block holding the same, in order among those that
 * do; then, for a block that changed, the old block in its place among those left, if it's of the same kind.
 */
function pair(from: ChildNode[], to: ChildNode[]): (ChildNode | undefined)[] {
    const unused = new Map<string, ChildNode[]>();
    // In reverse, so each list gives its first block last, by `pop`. Text between blocks, mostly the same space, is
    // matched only by its place.
    for (const node of [...from].reverse()) {
        if (!(node instanceof Element)) continue;
        const content = contentOf(node);
        const same = unused.get(content);
        if (same) same.push(node);
        else unused.set(content, [node]);
    }
    const paired = to.map((node) => (node instanceof Element ? unused.get(contentOf(node))?.pop() : undefined));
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

/** Whether a block can be changed into another: the same element, and both diagrams or both not. */
function sameKind(from: ChildNode, to: ChildNode): boolean {
    return from.nodeName === to.nodeName && isDiagram(from) === isDiagram(to);
}
