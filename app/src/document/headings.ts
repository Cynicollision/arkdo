/**
 * Reading the outline's headings from the page (VIEW-8.1): which are listed, their names, and how deeply each is
 * nested.
 */
import { PLACEHOLDER } from './images.ts';

/** A heading as the outline lists it (VIEW-8.1). */
export interface Heading {
    /** Its id in the page, which choosing it scrolls to (VIEW-8.2). */
    id: string;
    /** Unique in the list, though a document's own HTML can repeat an id. */
    key: string;
    /** Its text as it reads, without its styling. */
    name: string;
    /** How many headings it's nested in, whatever their levels. */
    depth: number;
}

const HEADINGS = 'h1, h2, h3, h4, h5, h6';

/**
 * A heading's name: its text, with an image's alt text in its place and math as its TeX source. KaTeX's drawing is
 * left out, which would read as the expression twice, and so are icons, what's only for screen readers and a footnote's
 * mark.
 */
export function headingName(heading: Element): string {
    let name = '';
    const read = (node: Node): void => {
        if (node.nodeType === Node.TEXT_NODE) {
            name += node.textContent ?? '';
            return;
        }
        if (!(node instanceof Element)) return;
        if (node.classList.contains('katex')) {
            name += node.querySelector('annotation[encoding="application/x-tex"]')?.textContent ?? '';
            return;
        }
        // An image held back or missing is a placeholder, which keeps the image's alt text.
        if (node.tagName === 'IMG' || node.classList.contains(PLACEHOLDER)) {
            name += ` ${(node instanceof HTMLElement ? node.dataset.alt : undefined) ?? node.getAttribute('alt') ?? ''} `;
            return;
        }
        if (node.tagName.toLowerCase() === 'svg' || node.matches('.sr-only, [data-footnote-ref]')) return;
        node.childNodes.forEach(read);
    };
    heading.childNodes.forEach(read);
    return name.replace(/\s+/g, ' ').trim();
}

/**
 * The headings of a page, in order, each with its element. One with no name, or no id to go to, is left out, as is
 * the footnotes' heading, which is only for screen readers.
 */
export function readHeadings(article: Element): { heading: Heading; element: HTMLElement }[] {
    const read: { heading: Heading; element: HTMLElement }[] = [];
    const levels: number[] = [];
    const keys = new Map<string, number>();
    for (const element of article.querySelectorAll<HTMLElement>(HEADINGS)) {
        if (element.classList.contains('sr-only') || !element.id) continue;
        const name = headingName(element);
        if (!name) continue;
        const level = Number(element.tagName.slice(1));
        while ((levels.at(-1) ?? 0) >= level) levels.pop();
        const depth = levels.length;
        levels.push(level);
        const seen = keys.get(element.id) ?? 0;
        keys.set(element.id, seen + 1);
        const key = seen === 0 ? element.id : `${element.id}\u0000${seen}`;
        read.push({ heading: { id: element.id, key, name, depth }, element });
    }
    return read;
}
