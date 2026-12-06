/**
 * The reader's place in a document, kept across a reload (VIEW-5.2).
 *
 * The place is the deepest block (an element with `data-line`) at the top of the scrolling area, and how far its top
 * is from the area's top. After the reload, the same block is found again by its tag and text, nearest its old line,
 * so text added or removed above it doesn't move it. If it's gone (its text was edited, say), the block nearest its
 * old line takes its place.
 *
 * A place is kept in the session (HOME-3.1), rewritten about every second while it changes, so it holds only the start
 * of its block's text: enough to tell blocks apart, with the line settling the rest.
 */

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
}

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

/** The place at the top of `scroller`, or nothing when it's scrolled to the very top, where it stays. */
export function capturePlace(scroller: HTMLElement, article: HTMLElement): Place | undefined {
    if (scroller.scrollTop <= 0) return undefined;
    const top = scroller.getBoundingClientRect().top;
    let anchor: { block: HTMLElement; rect: DOMRect } | undefined;
    // In document order an outer block comes before the blocks inside it, so the last one holding the top is the
    // deepest. When the top is in a gap, the first block below it is the place, even inside a block holding the top
    // (a gap between a list's items), since the outer block's text changes whenever any item does.
    for (const block of blocks(article)) {
        const rect = block.getBoundingClientRect();
        if (rect.bottom <= top) continue;
        if (rect.top <= top) {
            anchor = { block, rect };
            continue;
        }
        if (!anchor || anchor.block.contains(block)) anchor = { block, rect };
        break;
    }
    if (!anchor) return undefined;
    return {
        line: lineOf(anchor.block),
        tag: anchor.block.tagName,
        text: placeText(anchor.block),
        offset: anchor.rect.top - top,
        height: anchor.rect.height,
    };
}

/** Scrolls `scroller` so the place's block is back where it was. */
export function restorePlace(scroller: HTMLElement, article: HTMLElement, place: Place): void {
    const all = blocks(article);
    // A place saved before its text was cut short still matches by its start.
    const text = clip(place.text);
    const same = all.filter((block) => block.tagName === place.tag && placeText(block) === text);
    const block = nearest(same, place.line) ?? nearest(all, place.line);
    if (!block) return;
    const top = scroller.getBoundingClientRect().top;
    const rect = block.getBoundingClientRect();
    // Above the area, the part already read grows or shrinks with the block. A reload leaves it the same height.
    const offset = place.offset < 0 && place.height > 0 ? (place.offset * rect.height) / place.height : place.offset;
    scroller.scrollTop += rect.top - top - offset;
}

/** The block whose line is nearest, the later (deeper) one on a tie. */
function nearest(candidates: HTMLElement[], line: number): HTMLElement | undefined {
    let best: HTMLElement | undefined;
    for (const block of candidates) {
        if (!best || Math.abs(lineOf(block) - line) <= Math.abs(lineOf(best) - line)) best = block;
    }
    return best;
}
