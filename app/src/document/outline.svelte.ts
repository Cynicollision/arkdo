/**
 * The outline of the document shown (VIEW-8): its headings, read from the page after each patch, and the one the
 * reader is under, followed as the document scrolls. The window keeps one as its tabs change, as it does the find bar.
 */
import { isClosedIn } from './details.ts';
import { landOn } from './landed.ts';
import { readHeadings, type Heading } from './headings.ts';

/** How far below the document area's top a heading can be and still count as at it, for rounding. */
const AT_TOP = 2;

export class Outline {
    /** The shown document's headings, or none for a document that isn't rendered. */
    headings = $state.raw<Heading[]>([]);
    /** The key of the heading the reader is under, or none above the first (VIEW-8.3). */
    current = $state<string>();
    /** Counts the documents shown, so the panel can tell another document from a reload of the same one. */
    shownCount = $state(0);

    /** The document shown, with its headings' elements, in the order of {@link headings}. */
    #shown: { scroller: HTMLElement; elements: HTMLElement[] } | undefined;
    /**
     * Where the document was scrolled to when a heading was gone to. Until it's scrolled from there, that heading
     * stays marked, since one near the document's end can't reach the top.
     */
    #heldAt: number | undefined;
    #frame: number | undefined;

    /** Reads the headings of the document shown, after it's patched, or none for one that isn't rendered. */
    show(scroller: HTMLElement, article: HTMLElement | undefined): void {
        const read = article ? readHeadings(article) : [];
        const held = this.#held(scroller) ? this.current : undefined;
        if (this.#shown?.scroller !== scroller) this.shownCount++;
        this.#shown = { scroller, elements: read.map(({ element }) => element) };
        this.headings = read.map(({ heading }) => heading);
        if (held !== undefined && this.headings.some(({ key }) => key === held)) this.current = held;
        else {
            this.#heldAt = undefined;
            this.#mark();
        }
    }

    /** The document's view went away. Another shown since keeps its own. */
    gone(scroller: HTMLElement): void {
        if (this.#shown?.scroller !== scroller) return;
        this.#shown = undefined;
        this.#heldAt = undefined;
        this.headings = [];
        this.current = undefined;
    }

    /** The document scrolled: marks the heading now at the top, once a frame. */
    follow(): void {
        if (this.#frame !== undefined) return;
        this.#frame = requestAnimationFrame(() => {
            this.#frame = undefined;
            this.settle();
        });
    }

    /** Marks the heading now at the top at once, unless the one gone to is still held. */
    settle(): void {
        if (!this.#shown || this.#held(this.#shown.scroller)) return;
        this.#heldAt = undefined;
        this.#mark();
    }

    /**
     * The document was scrolled to this element, a heading chosen or a link's (VIEW-8.3), which is marked if listed.
     * Gone anywhere else, Back to a place or a link to the top say, it marks the heading at the top, which no scroll
     * may announce if the document didn't move.
     */
    wentTo(element: Element | undefined): void {
        if (!this.#shown) return;
        const at = element ? this.#shown.elements.indexOf(element as HTMLElement) : -1;
        if (at < 0) {
            this.#heldAt = undefined;
            this.#mark();
            return;
        }
        this.current = this.headings[at]?.key;
        this.#heldAt = this.#shown.scroller.scrollTop;
    }

    /**
     * For before the document is moved by anything but the reader, such as a reload that keeps their place. Returns what
     * to call after, which keeps the heading gone to marked if it still was.
     */
    keep(): () => void {
        const scroller = this.#shown?.scroller;
        if (!scroller || !this.#held(scroller)) return () => undefined;
        return () => {
            if (this.#shown?.scroller === scroller) this.#heldAt = scroller.scrollTop;
        };
    }

    /** Gives the keyboard to the document (VIEW-8.4), at the heading gone to if it hasn't been scrolled since. */
    focusDocument(): void {
        if (!this.#shown) return;
        const { scroller, elements } = this.#shown;
        const heading = this.#held(scroller) ? this.headings.findIndex(({ key }) => key === this.current) : -1;
        const element = elements[heading];
        if (element) landOn(element);
        else scroller.focus({ preventScroll: true });
    }

    #held(scroller: HTMLElement): boolean {
        return this.#heldAt !== undefined && Math.abs(scroller.scrollTop - this.#heldAt) < 1;
    }

    /**
     * Marks the last heading at or above the document area's top. One out of sight in a closed `<details>` has no place
     * to judge by, though it has a box, so it's passed over.
     */
    #mark(): void {
        if (!this.#shown) {
            this.current = undefined;
            return;
        }
        const { scroller, elements } = this.#shown;
        const top = scroller.getBoundingClientRect().top + AT_TOP;
        let under: number | undefined;
        for (const [at, element] of elements.entries()) {
            if (element.getClientRects().length === 0 || isClosedIn(element)) continue;
            if (element.getBoundingClientRect().top > top) break;
            under = at;
        }
        this.current = under === undefined ? undefined : this.headings[under]?.key;
    }
}
