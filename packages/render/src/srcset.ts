/**
 * A `srcset`'s list of addresses, read as the HTML standard reads it. An address runs to the next space, so a comma
 * inside one (`w_100,h_50/a.png`) is part of it, and only a comma at its end, or after its size, ends it.
 *
 * It's apart from the rest of the renderer (`@arkdo/render/srcset`), since the document view reads them too.
 */
export interface Candidate {
    address: string;
    /** What follows the address: its size (`2x`, `100w`), or nothing. */
    size: string;
}

export function parseSrcset(srcset: string): Candidate[] {
    const candidates: Candidate[] = [];
    let at = 0;
    /** Takes what matches from here on. Each pattern is sticky, so nothing is looked through twice. */
    const take = (pattern: RegExp): string => {
        pattern.lastIndex = at;
        const taken = pattern.exec(srcset)?.[0] ?? '';
        at += taken.length;
        return taken;
    };
    for (;;) {
        take(/[\s,]*/y);
        const written = take(/\S+/y);
        if (written === '') return candidates;
        let end = written.length;
        while (written[end - 1] === ',') end--;
        const address = written.slice(0, end);
        // A comma inside brackets is part of the size, which no size has today.
        const size = end < written.length ? '' : take(/(?:\([^)]*(?:\)|$)|[^,(])*/y);
        candidates.push({ address, size: size.trim() });
    }
}

export function writeSrcset(candidates: readonly Candidate[]): string {
    return candidates.map(({ address, size }) => (size === '' ? address : `${address} ${size}`)).join(', ');
}
