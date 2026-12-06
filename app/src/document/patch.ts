/**
 * Puts a document's new HTML into the page, changing only what changed (VIEW-5.3), so a reload doesn't flash,
 * reload images or lose the selection outside what was edited. A drawn diagram keeps its drawing, and takes the new
 * source to be drawn from (`diagrams.ts`, DIAG-3.1).
 *
 * The document's blocks are matched first by what they hold, their source lines aside, so a block that didn't change
 * keeps its element wherever it moved, a block added above it included. A block that changed is matched with the
 * block in its place, if it's of the same kind, and changed to match. Only blocks that are new, or that moved past
 * others, are put in, and the rest are left where they are.
 */
import morphdom from 'morphdom';
import { keepDrawn, sourceOf } from './diagrams.ts';

export function patchDocument(article: HTMLElement, html: string): void {
    const next = document.createElement('article');
    next.innerHTML = html;
    const from = [...article.children];
    const to = [...next.children];
    const paired = pair(from, to);
    let cursor = article.firstElementChild;
    const kept = new Set<Element>();
    to.forEach((block, index) => {
        const match = paired[index];
        let element: Element = block;
        if (match) {
            morph(match, block);
            element = match;
            kept.add(match);
        }
        if (element === cursor) cursor = cursor.nextElementSibling;
        else article.insertBefore(element, cursor);
    });
    for (const block of from) if (!kept.has(block)) block.remove();
    // What isn't an element, such as text between blocks, isn't kept.
    for (const node of [...article.childNodes]) if (node.nodeType !== Node.ELEMENT_NODE) node.remove();
}

/** Changes a block to match another, leaving what's the same as it is. */
function morph(from: Element, to: Element): void {
    morphdom(from, to, {
        // A part that hasn't changed is left exactly as it is, children and all.
        onBeforeElUpdated: (element, other) => !element.isEqualNode(other) && !keepDrawn(element, other),
    });
}

/** What a block holds, its source lines aside; a diagram by its source, drawn or not. */
function contentOf(block: Element): string {
    if (block.classList.contains('arkdo-mermaid')) return `diagram\n${sourceOf(block)}`;
    return block.outerHTML.replace(/ data-line="\d+"/g, '');
}

/**
 * For each new block, the old one it keeps, if any: first an old block holding the same, in order among those that
 * do; then, for a block that changed, the old block in its place among those left, if it's of the same kind.
 */
function pair(from: Element[], to: Element[]): (Element | undefined)[] {
    const unused = new Map<string, Element[]>();
    for (const block of from) {
        const content = contentOf(block);
        unused.set(content, [...(unused.get(content) ?? []), block]);
    }
    const paired = to.map((block) => unused.get(contentOf(block))?.shift());
    const used = new Set(paired.filter((block) => block !== undefined));
    // A block that changed takes the old block after the one the block before it kept, if no other block kept it.
    let after = -1;
    to.forEach((block, index) => {
        const match = paired[index];
        if (match) {
            after = from.indexOf(match);
            return;
        }
        const candidate = from[after + 1];
        if (
            candidate &&
            !used.has(candidate) &&
            candidate.localName === block.localName &&
            sameKind(candidate, block)
        ) {
            paired[index] = candidate;
            used.add(candidate);
            after++;
        }
    });
    return paired;
}

/** Whether two blocks are both diagrams or both not, so a diagram is only ever changed into another diagram. */
function sameKind(from: Element, to: Element): boolean {
    return from.classList.contains('arkdo-mermaid') === to.classList.contains('arkdo-mermaid');
}
