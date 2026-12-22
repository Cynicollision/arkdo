/**
 * The reader's place in a document, kept across a reload (VIEW-5.2) and while its tab isn't shown (TAB-1.3).
 *
 * The place is the deepest block (an element with `data-line`) at the top of the scrolling area, and how far its top
 * is from the area's top. What's out of sight in a closed `<details>` is never the place. To go back to it, the same
 * block is found again by its tag and text, nearest its old line, so text added or removed above it doesn't move it. If
 * it's gone (its text was edited, say), the block nearest its old line takes its place.
 *
 * Across a reload, which keeps the elements of the blocks that didn't change (`patch.ts`), the block itself is known
 * too ({@link holdPlace}), so it's never taken for another that reads the same.
 *
 * A document shown as plain text has no blocks, so its place is the line at the top, found again the same way.
 *
 * A place is kept in the session (HOME-3.1), rewritten about every second while it changes, so it holds only the start
 * of its block's text: enough to tell blocks apart, with the line settling the rest.
 */
import { closedAround, isClosedIn, openAround } from './details.ts';

/** How much of a block's text a place keeps. */
export const PLACE_TEXT = 200;

export interface Place {
    line: number;
    tag: string;
    text: string;
    /** From the area's top to the block's top, in pixels: negative when the block starts above the area. */
    offset: number;
    /** The block's height, so a block partway read keeps the same share of it read when a zoom or width changes it. */
    height: number;
    /** It's in the footnotes, which show at the document's end, wherever their lines are. */
    footnote?: true;
}

/** Marks the article of a document shown as plain text, which holds the text and nothing else. */
const PLAIN = 'data-plain';

function blocks(article: HTMLElement): HTMLElement[] {
    return [...article.querySelectorAll<HTMLElement>('[data-line]')];
}

/**
 * The start of a block's text, up to {@link PLACE_TEXT} characters, read only as far as that. A drawn diagram's
 * `<style>` is left out, since its id changes each time it's drawn.
 */
export function placeText(block: HTMLElement): string {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) =>
            node.parentElement?.closest('style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    let text = '';
    while (text.length < PLACE_TEXT && walker.nextNode()) text += walker.currentNode.nodeValue ?? '';
    return clip(text);
}

/**
 * The first {@link PLACE_TEXT} UTF-16 units of `text`, one fewer if that would split a character in two: half of one
 * can't be sent to the core, whose JSON refuses it, so the session couldn't be saved.
 */
function clip(text: string): string {
    if (text.length <= PLACE_TEXT) return text;
    const last = text.charCodeAt(PLACE_TEXT - 1);
    return text.slice(0, last >= 0xd800 && last <= 0xdbff ? PLACE_TEXT - 1 : PLACE_TEXT);
}

function lineOf(block: HTMLElement): number {
    return Number(block.dataset.line);
}

function isFootnote(block: HTMLElement): boolean {
    return block.closest('section[data-footnotes]') !== null;
}

/** A place, with what in the page tells it exactly while the document stays there. */
export interface HeldPlace {
    place: Place;
    /** The block it's in, and the article that's in. */
    block?: { element: HTMLElement; article: HTMLElement };
    /** The plain text it's in. */
    text?: PlainText;
}

/** The place at the top of `scroller`, or nothing when it's scrolled to the very top, where it stays. */
export function capturePlace(scroller: HTMLElement, article: HTMLElement): Place | undefined {
    return holdPlace(scroller, article)?.place;
}

/** {@link capturePlace}, for going back to it once the document has changed on screen. */
export function holdPlace(scroller: HTMLElement, article: HTMLElement): HeldPlace | undefined {
    if (scroller.scrollTop <= 0) return undefined;
    if (article.hasAttribute(PLAIN)) {
        const text = PlainText.of(article);
        const place = text.placeAt(scroller.getBoundingClientRect().top);
        return place && { place, text };
    }
    const block = blockAtTop(scroller, article);
    return block && { place: placeOf(scroller, block), block: { element: block, article } };
}

function blockAtTop(scroller: HTMLElement, article: HTMLElement): HTMLElement | undefined {
    const top = scroller.getBoundingClientRect().top;
    const hides = article.querySelector('details:not([open])') !== null;
    let anchor: HTMLElement | undefined;
    // In document order an outer block comes before the blocks inside it, so the last one holding the top is the
    // deepest. When the top is in a gap, the first block below it is the place, even inside a block holding the top
    // (a gap between a list's items), since the outer block's text changes whenever any item does.
    for (const block of blocks(article)) {
        const rect = block.getBoundingClientRect();
        if (rect.bottom <= top || (hides && isClosedIn(block))) continue;
        if (rect.top <= top) {
            anchor = block;
            continue;
        }
        if (!anchor || anchor.contains(block)) anchor = block;
        break;
    }
    return anchor;
}

function placeOf(scroller: HTMLElement, block: HTMLElement): Place {
    const rect = block.getBoundingClientRect();
    return {
        line: lineOf(block),
        tag: block.tagName,
        text: placeText(block),
        offset: rect.top - scroller.getBoundingClientRect().top,
        height: rect.height,
        ...(isFootnote(block) && { footnote: true }),
    };
}

/**
 * Scrolls `scroller` so the place's block is back where it was. In a document shown anew, every `<details>` around it
 * is opened again. In one that changed on screen they're as the reader left them, or as the document now says.
 */
export function restorePlace(scroller: HTMLElement, article: HTMLElement, held: Place | HeldPlace): void {
    const { place, block, text }: HeldPlace = 'place' in held ? held : { place: held };
    if (article.hasAttribute(PLAIN)) {
        const plain = PlainText.of(article);
        const line = plain.find(place, text);
        const box = line === undefined ? undefined : plain.box(line);
        if (box) scrollBack(scroller, place, box);
        return;
    }
    const found = block?.article === article ? findChanged(article, place, block.element) : findShown(article, place);
    if (found) scrollBack(scroller, place, found.getBoundingClientRect());
}

function scrollBack(scroller: HTMLElement, place: Place, box: { top: number; height: number }): void {
    // Above the area, the part already read grows or shrinks with the block. A reload leaves it the same height.
    const offset = place.offset < 0 && place.height > 0 ? (place.offset * box.height) / place.height : place.offset;
    scroller.scrollTop += box.top - scroller.getBoundingClientRect().top - offset;
}

/** The block of a place in a document shown anew, brought into sight if it's in a closed `<details>`. */
function findShown(article: HTMLElement, place: Place): HTMLElement | undefined {
    const all = blocks(article);
    const same = nearest(readingAs(all, place), place.line, place.footnote === true);
    if (same) openAround(same);
    return same ?? nearestAny(inSight(all), place);
}

/**
 * The block of a place in a document that changed on screen. The patch keeps its element, also when it was edited or
 * is a diagram drawn again, so another that reads as it did is looked for only once it's gone. If a `<details>` around
 * it was closed by the document, that takes its place.
 */
function findChanged(article: HTMLElement, place: Place, element: HTMLElement): HTMLElement | undefined {
    if (article.contains(element)) return closedAround(element)[0] ?? element;
    const seen = inSight(blocks(article));
    return nearest(readingAs(seen, place), place.line, place.footnote === true) ?? nearestAny(seen, place);
}

function readingAs(candidates: HTMLElement[], place: Place): HTMLElement[] {
    // A place saved before its text was cut short still matches by its start.
    const text = clip(place.text);
    return candidates.filter((block) => block.tagName === place.tag && placeText(block) === text);
}

function inSight(candidates: HTMLElement[]): HTMLElement[] {
    return candidates.filter((block) => !isClosedIn(block));
}

/** The block nearest a place's line, whatever it reads: a footnote only for a place in one, if there's any other. */
function nearestAny(candidates: HTMLElement[], { line, footnote = false }: { line: number; footnote?: boolean }) {
    return nearest(candidates, line, footnote) ?? nearest(candidates, line, !footnote);
}

/** The block whose line is nearest, the later (deeper) one on a tie, among the footnotes or outside them. */
function nearest(candidates: HTMLElement[], line: number, footnote: boolean): HTMLElement | undefined {
    let best: HTMLElement | undefined;
    for (const block of candidates) {
        if (isFootnote(block) !== footnote) continue;
        if (!best || Math.abs(lineOf(block) - line) <= Math.abs(lineOf(best) - line)) best = block;
    }
    return best;
}

/** The text of a document shown as plain text, by its lines. Blank ones are never a place. */
class PlainText {
    readonly #node: Text | undefined;
    readonly #text: string;
    /** Where each line that isn't blank starts and ends, without the space around it, and its number, from 1. */
    readonly #lines: { start: number; end: number; line: number }[] = [];
    /** The line the last place was at. */
    #last = 0;
    static readonly #read = new WeakMap<HTMLElement, PlainText>();

    /** Read once for each text, since a long one takes a while and the session asks for the place every second. */
    static of(article: HTMLElement): PlainText {
        const node = article.querySelector('pre')?.firstChild;
        const text = node instanceof Text ? node : undefined;
        const read = PlainText.#read.get(article);
        if (read && read.#node === text && read.#text === (text?.data ?? '')) return read;
        const made = new PlainText(text);
        PlainText.#read.set(article, made);
        return made;
    }

    private constructor(node: Text | undefined) {
        this.#node = node;
        this.#text = node?.data ?? '';
        let line = 1;
        for (let start = 0; start <= this.#text.length; line++) {
            const newline = this.#text.indexOf('\n', start);
            const next = newline < 0 ? this.#text.length : newline;
            const written = this.#text.slice(start, next);
            const trimmed = written.trimStart();
            if (trimmed !== '') {
                const from = next - trimmed.length;
                this.#lines.push({ start: from, end: from + trimmed.trimEnd().length, line });
            }
            start = next + 1;
        }
    }

    /** The place of the first line that ends below `top`. */
    placeAt(top: number): Place | undefined {
        this.#last = this.#lineAt(top);
        const [at, box] = [this.#lines[this.#last], this.box(this.#last)];
        if (!at || !box) return undefined;
        return { line: at.line, tag: 'PRE', text: this.#startOf(at), offset: box.top - top, height: box.height };
    }

    /**
     * The first line that ends below `top`, or how many there are if none does. It's looked for from the one last found
     * outwards, since the reader is mostly near it, and each line measured takes WebKit 10 ms in a text of 10 MB.
     */
    #lineAt(top: number): number {
        const count = this.#lines.length;
        const isAbove = (index: number): boolean => {
            const end = this.#lines[index]?.end;
            return end !== undefined && (this.#measure(end - 1)?.bottom ?? Infinity) <= top;
        };
        let low: number;
        let high: number;
        let step = 1;
        if (isAbove(this.#last)) {
            low = this.#last + 1;
            for (; low + step < count && isAbove(low + step); step *= 2) low += step + 1;
            high = Math.min(count, low + step);
        } else {
            high = Math.min(count, this.#last);
            for (; high - step >= 0 && !isAbove(high - step); step *= 2) high -= step;
            low = Math.max(0, high - step + 1);
        }
        while (low < high) {
            const middle = (low + high) >> 1;
            if (isAbove(middle)) low = middle + 1;
            else high = middle;
        }
        return low;
    }

    /** Which line a place is at: the one it was, if that's known, or the nearest that reads the same, or the nearest. */
    find(place: Place, was: PlainText | undefined): number | undefined {
        const line = was ? this.#lineSince(was, place.line) : place.line;
        const text = clip(place.text);
        let nearest: number | undefined;
        let same: number | undefined;
        const away = (index: number) => Math.abs((this.#lines[index]?.line ?? Infinity) - line);
        this.#lines.forEach((at, index) => {
            if (nearest === undefined || away(index) < away(nearest)) nearest = index;
            if ((same === undefined || away(index) < away(same)) && this.#startOf(at) === text) same = index;
        });
        return same ?? nearest;
    }

    /** Where a line is on screen, by its first and last characters, since measuring all of a long one takes a while. */
    box(index: number): { top: number; height: number } | undefined {
        const at = this.#lines[index];
        if (!at) return undefined;
        const [first, last] = [this.#measure(at.start), this.#measure(at.end - 1)];
        return first && last && { top: first.top, height: last.bottom - first.top };
    }

    /** Where a character is on screen. */
    #measure(offset: number): DOMRect | undefined {
        if (!this.#node) return undefined;
        const range = document.createRange();
        range.setStart(this.#node, offset);
        range.setEnd(this.#node, offset + 1);
        return range.getBoundingClientRect();
    }

    #startOf({ start, end }: { start: number; end: number }): string {
        return clip(this.#text.slice(start, Math.min(end, start + PLACE_TEXT + 1)));
    }

    /** The number that a line of `was` has now, when what changed is all above it, or else the one it had. */
    #lineSince(was: PlainText, line: number): number {
        const at = was.#lines.find((other) => other.line === line);
        if (!at) return line;
        const after = was.#text.slice(at.start);
        if (!this.#text.endsWith(after)) return line;
        const start = this.#text.length - after.length;
        return this.#lines.find((other) => other.start === start)?.line ?? line;
    }
}
