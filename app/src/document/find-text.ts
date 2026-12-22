/**
 * Finding text in a rendered document (SRCH-1.5): the words the reader sees, whatever elements they're in, so "very
 * important" is found where only "very" is bold. A match never runs from one block into the next.
 */

export interface FindOptions {
    matchCase: boolean;
    wholeWord: boolean;
}

/** A match, as places in the document's {@link DocumentText}. */
export interface Match {
    start: number;
    end: number;
}

/**
 * What isn't the document's words: diagrams (SRCH-1.5), the app's own button, footnotes' marks and the arrows back to
 * them, and what only a screen reader reads.
 */
export const SKIPPED =
    '.arkdo-mermaid, .arkdo-copy, [data-footnote-ref], [data-footnote-backref], .katex-mathml, .sr-only, style, script';

/** The elements whose text is a block of its own. */
const BLOCKS =
    'address, article, aside, blockquote, center, dd, details, div, dl, dt, figcaption, figure, footer, h1, h2, h3, h4, h5, h6, header, hr, li, ol, p, pre, section, summary, table, tbody, td, tfoot, th, thead, tr, ul';

/** Stands between two blocks. HTML can't hold it, and it's neither a space nor part of a word. */
const BOUNDARY = '\0';

/** A document's text in one string, and the text nodes it came from. */
export class DocumentText {
    readonly text: string;
    readonly #nodes: Text[] = [];
    /** Where each node's text starts. */
    readonly #starts: number[] = [];
    /** Where its line breaks are, once they're asked for. */
    #lines: number[] | undefined;

    constructor(article: HTMLElement) {
        const parts: string[] = [];
        let length = 0;
        const add = (text: string) => {
            parts.push(text);
            length += text.length;
        };
        const walker = document.createTreeWalker(article, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
            acceptNode: (node) =>
                node instanceof Element && node.matches(SKIPPED) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
        });
        let block: Element | null = null;
        while (walker.nextNode()) {
            const node = walker.currentNode;
            const inside = node.parentElement?.closest(BLOCKS) ?? null;
            if (node instanceof Text) {
                if (isBetweenBlocks(node)) continue;
                if (inside !== block) add(BOUNDARY);
                block = inside;
                this.#nodes.push(node);
                this.#starts.push(length);
                add(node.data);
                // A line break is a space after its block's text, and nothing before it, where there's no text to be in.
            } else if (node.nodeName === 'BR' && inside !== null && inside === block) add('\n');
        }
        this.text = parts.join('');
    }

    /** Every match, in order. None for an empty query. */
    matches(query: string, options: FindOptions): Match[] {
        if (query === '') return [];
        const found: Match[] = [];
        for (const match of this.text.matchAll(pattern(query, options))) {
            found.push({ start: match.index, end: match.index + match[0].length });
        }
        return found;
    }

    /** The line a place is on, from 1, in a document shown as its source. */
    lineAt(place: number): number {
        this.#lines ??= [...this.text.matchAll(/\n/g)].map(({ index }) => index);
        let [low, high] = [0, this.#lines.length];
        while (low < high) {
            const middle = (low + high) >> 1;
            if ((this.#lines[middle] ?? 0) < place) low = middle + 1;
            else high = middle;
        }
        return low + 1;
    }

    /** Where a match is in the page. It doesn't follow changes to the page. */
    range({ start, end }: Match): StaticRange | undefined {
        const from = this.#at(start);
        const to = this.#at(end - 1);
        const [startContainer, endContainer] = [this.#nodes[from], this.#nodes[to]];
        if (!startContainer || !endContainer) return undefined;
        return new StaticRange({
            startContainer,
            startOffset: this.#offset(from, start),
            endContainer,
            endOffset: this.#offset(to, end),
        });
    }

    /** The place of `offset` in one of the document's text nodes, or of its end if it's shorter, if the node is there. */
    placeOf(node: Node, offset: number): number | undefined {
        const index = this.#nodes.indexOf(node as Text);
        const start = this.#starts[index];
        return start === undefined ? undefined : start + Math.min(offset, (node as Text).length);
    }

    /** The place of the first text at or after a point in the page, or the text's end if none is. */
    placeFrom(point: Range): number {
        let [low, high] = [0, this.#nodes.length];
        while (low < high) {
            const middle = (low + high) >> 1;
            const node = this.#nodes[middle];
            if (node && point.comparePoint(node, node.length) < 0) low = middle + 1;
            else high = middle;
        }
        return this.#starts[low] ?? this.text.length;
    }

    /** The node that holds a place, by its index: the last one starting at or before it. */
    #at(place: number): number {
        let [low, high] = [0, this.#starts.length - 1];
        while (low < high) {
            const middle = (low + high + 1) >> 1;
            if ((this.#starts[middle] ?? 0) <= place) low = middle;
            else high = middle - 1;
        }
        return low;
    }

    /** A place's offset in a node, at the node's end for a line break after it, which is in no text node. */
    #offset(index: number, place: number): number {
        return Math.min(place - (this.#starts[index] ?? 0), this.#nodes[index]?.length ?? 0);
    }
}

/** Whether a text is only the space the renderer puts beside a block, such as between two paragraphs, which doesn't show. */
function isBetweenBlocks(node: Text): boolean {
    if (/\S/.test(node.data)) return false;
    return [node.previousSibling, node.nextSibling].some(
        (beside) => beside instanceof Element && beside.matches(BLOCKS),
    );
}

const WORD = '[\\p{L}\\p{M}\\p{N}_]';

/**
 * What finds `query`. A space in it matches any run of spaces and line breaks, since the page shows them all as one
 * space. A whole word has no letter or digit beside it, where the query itself starts or ends with one.
 */
function pattern(query: string, { matchCase, wholeWord }: FindOptions): RegExp {
    const word = new RegExp(WORD, 'u');
    const characters = [...query];
    const before = wholeWord && word.test(characters[0] ?? '') ? `(?<!${WORD})` : '';
    const after = wholeWord && word.test(characters.at(-1) ?? '') ? `(?!${WORD})` : '';
    const text = query.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&').replace(/\s+/g, '\\s+');
    return new RegExp(before + text + after, matchCase ? 'gu' : 'giu');
}
