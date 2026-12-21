/**
 * Find in the document (SRCH-1): what's searched for, which the window keeps as its tabs change, and the matches in
 * the document shown, highlighted through the CSS Custom Highlight API. That leaves the document's elements as they
 * are, so reloads patch them as ever (`patch.ts`). The find bar (`FindBar.svelte`) shows it.
 */
import { flushSync, tick } from 'svelte';
import { pathKey } from '../lib/tabs.ts';
import { DocumentText, type Match } from './find-text.ts';
import { capturePlace, restorePlace } from './place.ts';
import { hasSelection } from './selection.ts';

/** The highlights' names in `app.css`'s `::highlight()` rules. */
const ALL = 'arkdo-find';
const CURRENT = 'arkdo-find-current';

/** A document on screen: what scrolls, and the document in it. */
export interface Shown {
    scroller: HTMLElement;
    article: HTMLElement;
    path: string;
    /** Whether the file is being read again, so this is about to change. */
    reading: () => boolean;
}

/** A result of the folder's search to go to (SRCH-2.5): what it was found by, and where it is in the file. */
export interface SearchTarget {
    path: string;
    query: string;
    matchCase: boolean;
    wholeWord: boolean;
    /** The line of the file it starts on, from 1. */
    line: number;
    /** The lines of all the document's results that are in the text it shows, in order. */
    shownLines: readonly number[];
    /** Which of those it is, or nothing for one that isn't in the text, such as a link's address. */
    nth: number | undefined;
}

/** The longest selection that fills the bar. Anything longer is text being copied, not something to find. */
const LONGEST_SELECTION = 200;

/**
 * The most matches highlighted at once, those nearest the current one. They're given to the highlight in one call, since
 * WebKit takes ever longer to add each one to a highlight that has many, and a call takes about 65,000 at most. Only a
 * letter or two in a very long document is found more often.
 */
const MOST_HIGHLIGHTED = 50_000;
/** How many highlighted matches there are on each side of the current one, at least, before they're made again. */
const EDGE = 5_000;

/** How far a match stays from the edges of what's in view, and from the bar over it, in pixels. */
const MARGIN = 8;

export class Find {
    open = $state(false);
    /** What's searched for, kept when the bar closes, for **Find Next** to bring back. */
    query = $state('');
    matchCase = $state(false);
    wholeWord = $state(false);
    /** How many matches there are. */
    count = $state(0);
    /** The current match's number, from 1, or 0 for none. */
    current = $state(0);
    /** Counts the times the bar was asked for, so its box takes the focus each time (SRCH-1.1). */
    asked = $state(0);
    /** How many of those the bar has answered. */
    answered = 0;
    /** How far the bar is moved down, to uncover a match that can't be scrolled from under it. */
    lowered = $state(0);
    /** The bar, while it shows. */
    bar: HTMLElement | undefined;

    #shown: Shown | undefined;
    #text: DocumentText | undefined;
    #matches: Match[] = [];
    /** Where the current match is, as a range the page's changes move, so a reload finds it again (SRCH-1.6). */
    #anchor: Range | undefined;
    /** The anchor's offset as it was set: text that's replaced, as a reload does, moves the range to its start. */
    #offset = 0;
    /** The first match that's highlighted, or nothing when they've yet to be. */
    #highlighted: number | undefined;
    /** The current match was chosen without the reader being taken to it, so the next step goes to it first. */
    #unseen = false;
    /** A search's result to go to once its document is on screen. */
    #going: SearchTarget | undefined;

    /** **Find…**: opens the bar, filled with the selected text if there is any. */
    ask(): void {
        this.#going = undefined;
        const selected = this.#selection();
        if (selected) {
            this.query = selected.text;
            this.#anchor = selected.at;
            this.#offset = selected.at.startOffset;
        } else if (!this.open) this.#anchor = undefined;
        this.#showBar();
        this.#search();
        // The reader was looking at what they selected, so the bar never opens over it.
        const match = this.#currentRange();
        if (this.#shown && match && inView(this.#shown, match)) this.#reveal();
    }

    /** The document's selected text, if it's short and on one line, for the folder's search to start with. */
    get selected(): string | undefined {
        return this.#selection()?.text;
    }

    /**
     * Goes to a result of the folder's search (SRCH-2.5), now or once its document is on screen. The bar opens with
     * what was searched for, and leaves the focus in the results.
     */
    goTo(target: SearchTarget): void {
        this.#going = target;
        if (this.#shown) this.#arrive(this.#shown);
    }

    /** The document's reading ended, changed or not, so a result waiting for it is gone to. */
    settled(): void {
        if (this.#shown) this.#arrive(this.#shown);
    }

    /** Whether a result is waiting for this document. */
    #waitsFor(shown: Shown): boolean {
        return this.#going !== undefined && pathKey(this.#going.path) === pathKey(shown.path);
    }

    /** Goes to the result waiting for this document, if one is. One being read again may not have it yet, so it waits. */
    #arrive(shown: Shown): boolean {
        const target = this.#going;
        if (!target || !this.#waitsFor(shown) || shown.reading()) return false;
        this.#going = undefined;
        [this.query, this.matchCase, this.wholeWord] = [target.query, target.matchCase, target.wholeWord];
        this.open = true;
        this.lowered = 0;
        this.#anchor = undefined;
        this.#search();
        const match = this.#matchOf(shown, target);
        if (match === undefined) {
            // It's in what the document doesn't show as text, so its block is gone to.
            scrollToLine(shown, target.line);
            this.#search();
            return true;
        }
        this.#choose(match);
        this.#reveal();
        // The bar may only be on the page after this, and over the match.
        void tick().then(() => {
            if (this.#shown === shown && this.current === match + 1) this.#reveal();
        });
        return true;
    }

    /**
     * Which of the matches a result is. The page's blocks say which line each starts on, so it's as far among the
     * matches in its block as it is among the results there.
     */
    #matchOf(shown: Shown, { line, shownLines, nth }: SearchTarget): number | undefined {
        if (nth === undefined || this.count === 0) return undefined;
        const blocks = blockLines(shown.article);
        const blockOf = (at: number) => blocks?.[firstWhere(blocks, (start) => start > at) - 1] ?? at;
        const block = blockOf(line);
        const before = shownLines.slice(0, nth).filter((other) => blockOf(other) === block).length;
        const inBlock: number[] = [];
        let nearest: number | undefined;
        this.#matches.forEach((match, index) => {
            const at = this.#text?.range(match)?.startContainer;
            const start = at && lineOf(shown.article, at, match.start, this.#text);
            if (start === undefined) return;
            if (start === block) inBlock.push(index);
            if (start <= line) nearest = index;
        });
        if (inBlock.length > 0) return inBlock[Math.min(before, inBlock.length - 1)];
        // The same number on both sides are the same ones, such as in HTML whose blocks say no line.
        return shownLines.length === this.count ? nth : nearest;
    }

    /** Shows the bar with the focus. It's there at once, so what it covers can be told. */
    #showBar(): void {
        this.open = true;
        this.asked++;
        flushSync();
    }

    /** Closes the bar and clears the highlights. */
    close(): void {
        this.#going = undefined;
        this.open = false;
        this.lowered = 0;
        this.#anchor = undefined;
        this.#search();
    }

    /** The text or a toggle changed: goes to the first match from the current one on. */
    change(change: { query?: string; matchCase?: boolean; wholeWord?: boolean }): void {
        this.#going = undefined;
        this.query = change.query ?? this.query;
        this.matchCase = change.matchCase ?? this.matchCase;
        this.wholeWord = change.wholeWord ?? this.wholeWord;
        this.#search();
        this.#reveal();
    }

    /** **Find Next** and **Find Previous**, wrapping around the document. With the bar closed, they open it again. */
    step(by: 1 | -1): void {
        this.#going = undefined;
        if (this.query === '') {
            this.ask();
            return;
        }
        if (!this.open) {
            this.#anchor = undefined;
            this.#showBar();
            this.#search();
            this.#unseen = true;
        }
        if (this.count === 0) return;
        if (!this.#unseen || by < 0) this.#choose((this.current - 1 + by + this.count) % this.count);
        this.#reveal();
    }

    /** A document is on screen, or what's on screen changed. The reader stays where they are. */
    show(shown: Shown): void {
        const same = this.#shown?.article === shown.article;
        if (!same) {
            this.#shown?.article.removeEventListener('toggle', this.#toggled, true);
            shown.article.addEventListener('toggle', this.#toggled, true);
        }
        this.#shown = shown;
        this.#text = undefined;
        if (this.#arrive(shown)) return;
        if (!same) {
            // Another document took its place.
            if (!this.#waitsFor(shown)) this.#going = undefined;
            this.#anchor = undefined;
            this.lowered = 0;
        }
        if (!this.open) return;
        this.#search();
        const match = same ? this.#currentRange() : undefined;
        if (!match || !closedAround(match.startContainer).length) return;
        // A reload closes a `<details>` the document doesn't open, the current match's included.
        const place = capturePlace(shown.scroller, shown.article);
        this.#openAround(match);
        if (place) restorePlace(shown.scroller, shown.article, place);
    }

    /** The document isn't on screen any more. Another one shown meanwhile stays. */
    gone(article: HTMLElement): void {
        if (this.#shown?.article !== article) return;
        article.removeEventListener('toggle', this.#toggled, true);
        this.#shown = undefined;
        this.#text = undefined;
        this.#anchor = undefined;
        this.#search();
    }

    /** The document's selected text, if it's short and on one line. */
    #selection(): { text: string; at: Range } | undefined {
        const article = this.#shown?.article;
        const selection = window.getSelection();
        if (!article || !selection || !hasSelection(article)) return undefined;
        const text = selection.toString().trim();
        if (text === '' || text.length > LONGEST_SELECTION || text.includes('\n')) return undefined;
        const at = selection.getRangeAt(0).cloneRange();
        return article.contains(at.startContainer) ? { text, at } : undefined;
    }

    /** Finds every match and highlights them, with the first from where the reader was as the current one. */
    #search(): void {
        this.#matches = [];
        const shown = this.#shown;
        if (shown && this.open) {
            this.#text ??= new DocumentText(shown.article);
            this.#matches = this.#text.matches(this.query, this);
        }
        this.count = this.#matches.length;
        this.#highlighted = undefined;
        this.#choose(this.count === 0 ? undefined : this.#first());
        const match = this.#currentRange();
        this.#unseen =
            shown !== undefined && match !== undefined && (!inView(shown, match) || this.#covers(boxOf(match)));
    }

    /** The first match from the anchor on, or from the top of what's in view with none, or else the document's first. */
    #first(): number {
        const shown = this.#shown;
        const text = this.#text;
        if (!shown || !text) return 0;
        let first: number;
        if (this.#anchor) {
            const { startContainer, startOffset } = this.#anchor;
            const offset = startOffset === 0 ? this.#offset : startOffset;
            const place = text.placeOf(startContainer, offset) ?? text.placeFrom(this.#anchor);
            first = firstWhere(this.#matches, (match) => match.start >= place);
        } else {
            const top = shown.scroller.getBoundingClientRect().top;
            first = firstWhere(this.#matches, (match) => {
                const range = text.range(match);
                return range === undefined || boxOf(range).bottom > top;
            });
        }
        return first < this.#matches.length ? first : 0;
    }

    #choose(index: number | undefined): void {
        this.current = index === undefined ? 0 : index + 1;
        const match = this.#currentRange();
        this.#highlightCurrent();
        this.#highlightAround(index ?? 0);
        // With no match, the anchor stays, so taking back a letter goes back to the match there was.
        if (!match) return;
        this.#anchor = liveRange(match);
        this.#offset = match.startOffset;
    }

    /** Highlights the current match, unless a closed `<details>` hides it ({@link #highlightAround}). */
    #highlightCurrent(): void {
        const match = this.#currentRange();
        highlight(CURRENT, match && closedAround(match.startContainer).length === 0 ? [match] : [], 1);
    }

    /** Highlights the matches, or the nearest to one of them when there are too many for them all. */
    #highlightAround(index: number): void {
        const article = this.#shown?.article;
        const last = Math.max(0, this.count - MOST_HIGHLIGHTED);
        const from = Math.min(last, Math.max(0, index - MOST_HIGHLIGHTED / 2));
        // Too many to make again at every step: those there are do until the one gone to is near their edge.
        const start = this.#highlighted;
        if (start === from) return;
        if (start !== undefined && index >= start + EDGE && index < start + MOST_HIGHLIGHTED - EDGE) return;
        this.#highlighted = from;
        const ranges = this.#matches.slice(from, from + MOST_HIGHLIGHTED).map((match) => this.#text?.range(match));
        // WebKit paints a match hidden in a closed `<details>` over its summary.
        const hides = article?.querySelector('details:not([open])') != null;
        highlight(ALL, hides ? ranges.filter((range) => range && !closedAround(range.startContainer).length) : ranges);
    }

    /** A `<details>` opened or closed, showing or hiding the matches in it. */
    readonly #toggled = (): void => {
        this.#highlighted = undefined;
        this.#highlightCurrent();
        this.#highlightAround(Math.max(0, this.current - 1));
    };

    #openAround(match: StaticRange): void {
        const closed = closedAround(match.startContainer);
        for (const details of closed) details.open = true;
        if (closed.length > 0) this.#toggled();
    }

    #currentRange(): StaticRange | undefined {
        const match = this.#matches[this.current - 1];
        return match && this.#text?.range(match);
    }

    /** Brings the current match into view, opening every `<details>` around it and clear of the bar. */
    #reveal(): void {
        const shown = this.#shown;
        const match = this.#currentRange();
        this.lowered = 0;
        if (!shown || !match) return;
        this.#unseen = false;
        this.#openAround(match);
        scrollSideways(shown, match);
        const { scroller } = shown;
        const area = scroller.getBoundingClientRect();
        const covered = this.#covered();
        let box = boxOf(match);
        if (box.top < area.top + MARGIN || box.bottom > area.bottom - MARGIN || this.#covers(box)) {
            const under = covered ? covered.bottom - area.top + MARGIN : MARGIN;
            scroller.scrollTop += box.top - area.top - Math.max(under, area.height / 3);
            box = boxOf(match);
        }
        // At the document's very top there's nowhere to scroll it to, so the bar moves instead.
        if (covered && this.#covers(box)) this.lowered = box.bottom + MARGIN - covered.top;
    }

    /** Whether the bar is over a part of the page, or against it. */
    #covers(box: DOMRect): boolean {
        const covered = this.#covered();
        return (
            covered !== undefined &&
            box.top < covered.bottom + MARGIN &&
            box.bottom > covered.top &&
            box.right > covered.left - MARGIN &&
            box.left < covered.right
        );
    }

    /** Where the bar is when it isn't lowered. */
    #covered(): { top: number; bottom: number; left: number; right: number } | undefined {
        const bar = this.bar;
        if (!bar) return undefined;
        const { top, bottom, left, right } = bar.getBoundingClientRect();
        // The page may not have moved it back yet, so it's asked how far down it is.
        const lowered = parseFloat(getComputedStyle(bar).getPropertyValue('--lowered')) || 0;
        return { top: top - lowered, bottom: bottom - lowered, left, right };
    }
}

/**
 * Highlights these ranges, or nothing for none. The old highlight is emptied first: the Mac's webview repaints where a
 * highlight's ranges were only when they're taken out of it, not when it's replaced or removed whole, which would leave
 * the old colors on the page.
 */
function highlight(name: string, ranges: (StaticRange | undefined)[], priority = 0): void {
    const highlighted = new Highlight(...ranges.filter((range) => range !== undefined));
    highlighted.priority = priority;
    CSS.highlights.get(name)?.clear();
    if (highlighted.size === 0) CSS.highlights.delete(name);
    else CSS.highlights.set(name, highlighted);
}

function liveRange({ startContainer, startOffset, endContainer, endOffset }: StaticRange): Range {
    const range = document.createRange();
    range.setStart(startContainer, startOffset);
    range.setEnd(endContainer, endOffset);
    return range;
}

/** The index of the first item that passes, when every item after it does too, or the length for none. */
function firstWhere<T>(items: readonly T[], passes: (item: T) => boolean): number {
    let [low, high] = [0, items.length];
    while (low < high) {
        const middle = (low + high) >> 1;
        const item = items[middle];
        if (item !== undefined && passes(item)) high = middle;
        else low = middle + 1;
    }
    return low;
}

/** The closed `<details>` that hide a node, outermost first. One whose own summary holds it doesn't. */
export function closedAround(node: Node): HTMLDetailsElement[] {
    const closed: HTMLDetailsElement[] = [];
    for (let element = node.parentElement; element; element = element.parentElement) {
        if (!(element instanceof HTMLDetailsElement) || element.open) continue;
        if (!element.querySelector(':scope > summary')?.contains(node)) closed.unshift(element);
    }
    return closed;
}

/** Where a match is on screen, or where the closed `<details>` that hides it is. */
function boxOf(match: StaticRange): DOMRect {
    const hidden = closedAround(match.startContainer)[0];
    return hidden ? hidden.getBoundingClientRect() : liveRange(match).getBoundingClientRect();
}

/** The lines the document's blocks start on, in order, or nothing for one shown as plain text, where each is its own. */
function blockLines(article: HTMLElement): number[] | undefined {
    const lines = new Set(
        [...article.querySelectorAll<HTMLElement>('[data-line]')].map(({ dataset }) => +(dataset.line ?? 0)),
    );
    return lines.size === 0 ? undefined : [...lines].sort((a, b) => a - b);
}

/** The line the block a match is in starts on, or the match's own in a document shown as plain text. */
function lineOf(article: HTMLElement, node: Node, place: number, text: DocumentText | undefined): number | undefined {
    const block = node.parentElement?.closest<HTMLElement>('[data-line]');
    if (block && article.contains(block)) return Number(block.dataset.line);
    if (article.querySelector('[data-line]')) return undefined;
    return text?.lineAt(place);
}

/** Scrolls the block with a line in it into view, opening every `<details>` around it. */
function scrollToLine({ scroller, article }: Shown, line: number): void {
    let block: HTMLElement | undefined;
    for (const other of article.querySelectorAll<HTMLElement>('[data-line]')) {
        const start = Number(other.dataset.line);
        if (start <= line && start >= Number(block?.dataset.line ?? 0)) block = other;
    }
    if (!block) return;
    for (const details of closedAround(block)) details.open = true;
    const [area, box] = [scroller.getBoundingClientRect(), block.getBoundingClientRect()];
    if (box.top >= area.top && box.bottom <= area.bottom) return;
    scroller.scrollTop += box.top - area.top - area.height / 3;
}

function inView({ scroller }: Shown, match: StaticRange): boolean {
    if (closedAround(match.startContainer).length > 0) return false;
    const area = scroller.getBoundingClientRect();
    const box = boxOf(match);
    return box.top >= area.top && box.bottom <= area.bottom && box.left >= area.left && box.right <= area.right;
}

/** Scrolls the code block or table a match is in sideways, if the match is outside what it shows (VIEW-2.4). */
function scrollSideways({ article }: Shown, match: StaticRange): void {
    for (let part = match.startContainer.parentElement; part && part !== article; part = part.parentElement) {
        if (part.scrollWidth <= part.clientWidth || getComputedStyle(part).overflowX === 'visible') continue;
        const [area, box] = [part.getBoundingClientRect(), boxOf(match)];
        // What's measured is zoomed with the document (VIEW-6.3), and how far it's scrolled isn't.
        const zoom = part instanceof HTMLElement && part.offsetWidth > 0 ? area.width / part.offsetWidth : 1;
        if (box.left < area.left + MARGIN || box.right > area.right - MARGIN) {
            // A third of the way across, or at the start for one that's wider than the rest.
            const room = Math.max(MARGIN, Math.min(area.width / 3, area.width - box.width - MARGIN));
            part.scrollLeft += (box.left - area.left - room) / zoom;
        }
    }
}
