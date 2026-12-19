/**
 * Pure helpers for Quick Open (SRCH-3): the documents it lists, and the loose match on a document's name and path.
 *
 * What's typed is split into words, which can match in any order, and each word's letters have to appear in the path
 * in order, though not side by side. Letters in the document's name, at the start of a word and in a run count for
 * more, so the likeliest document comes first.
 */
import { currentSystem, splitPath, type System } from './tabs.ts';

/** A document Quick Open can list. */
export interface Candidate {
    path: string;
    /** What's shown and matched: its path from the open folder down, or its full path outside it. */
    text: string;
    /** Where its name starts in the text, and where the folder it's in ends. */
    nameAt: number;
    folderEnd: number;
    /** The text as it's compared, letter for letter the same length. */
    folded: string;
}

/** A document that matches, with the places in its text that did. */
export interface Match {
    candidate: Candidate;
    hits: ReadonlySet<number>;
}

/** How many matches are listed, the best ones. */
export const MOST = 100;

/**
 * Text as it's compared: without case, and with either of Windows' separators the same. A letter whose lower case is
 * longer stays as it is, so every place in it is the same place in the text.
 */
function fold(text: string, system: System): string {
    const lower = text.toLowerCase();
    const same = lower.length === text.length ? lower : Array.from(text, lowerLetter).join('');
    return system === 'windows' ? same.replaceAll('\\', '/') : same;
}

function lowerLetter(letter: string): string {
    const lower = letter.toLowerCase();
    return lower.length === letter.length ? lower : letter;
}

/** A document to list, by its path, and by its path from the open folder down if it's inside it. */
export function candidate(path: string, relative?: string, system = currentSystem()): Candidate {
    // The Mac can keep an accented letter as two characters, which the keyboard types as one.
    const text = (relative ?? path).normalize('NFC');
    const { name, folder } = splitPath(text, system);
    return { path, text, nameAt: text.length - name.length, folderEnd: folder.length, folded: fold(text, system) };
}

/** What a matched letter counts for, and what more it does where it's found. */
const LETTER = 1;
const IN_NAME = 3;
const WORD_START = 6;
const NAME_START = 2;
const IN_A_RUN = 8;
const AFTER_A_GAP = -3;

const NOT_LETTER = /[^\p{L}\p{M}\p{N}]/u;

/** What a letter at `at` counts for, before the letters beside it are looked at. */
function worth({ text, nameAt }: Candidate, at: number): number {
    const before = text[at - 1] ?? '';
    const letter = text[at] ?? '';
    const starts =
        at === 0 ||
        NOT_LETTER.test(before) ||
        // The `O` of `quickOpen.md`.
        (before === before.toLowerCase() && letter !== letter.toLowerCase());
    return LETTER + (at >= nameAt ? IN_NAME : 0) + (starts ? WORD_START : 0) + (at === nameAt ? NAME_START : 0);
}

/** Whether a word's letters all appear in the text in order, which rules out most documents quickly. */
function appears(word: string, folded: string): boolean {
    let at = -1;
    for (const letter of word) {
        at = folded.indexOf(letter, at + 1);
        if (at < 0) return false;
    }
    return true;
}

/**
 * How well a word matches, by the best of all the ways its letters can be found, or nothing if they can't. With
 * `hits`, adds the places of that best way to it.
 */
function scoreWord(word: string, candidate: Candidate, hits?: Set<number>): number | undefined {
    const { folded } = candidate;
    if (!appears(word, folded)) return undefined;
    const size = folded.length;
    /** The best score with the word's letters so far matched, the last of them at each place. */
    let scores: number[] = [];
    /** For each letter of the word, the place of the letter before it in the best way to each place. */
    const froms: number[][] = [];
    for (let index = 0; index < word.length; index++) {
        const next: number[] = new Array<number>(size).fill(-Infinity);
        const from: number[] = hits ? new Array<number>(size).fill(-1) : [];
        // The best place for the letter before, with a gap between.
        let best = -Infinity;
        let bestAt = -1;
        for (let at = index; at < size; at++) {
            const gapped = scores[at - 2];
            if (gapped !== undefined && gapped > best) {
                best = gapped;
                bestAt = at - 2;
            }
            if (folded[at] !== word[index]) continue;
            const run = index === 0 ? 0 : (scores[at - 1] ?? -Infinity) + IN_A_RUN;
            const gap = index === 0 ? 0 : best + AFTER_A_GAP;
            next[at] = worth(candidate, at) + Math.max(run, gap);
            if (hits) from[at] = run >= gap ? at - 1 : bestAt;
        }
        scores = next;
        froms.push(from);
    }
    let end = 0;
    scores.forEach((score, at) => {
        if (score > (scores[end] ?? -Infinity)) end = at;
    });
    if (hits) {
        for (let index = word.length - 1, at = end; index >= 0; index--) {
            hits.add(at);
            at = froms[index]?.[at] ?? -1;
        }
    }
    return scores[end];
}

/**
 * The documents that match what's typed, the best first, at most {@link MOST}. Between two that match as well, the one
 * with the shorter name comes first, then the one with the shorter path, then the one listed first.
 */
export function matching(candidates: readonly Candidate[], typed: string, system = currentSystem()): Match[] {
    const words = fold(typed.normalize('NFC'), system)
        .split(/\s+/)
        .filter((word) => word !== '');
    if (words.length === 0) return [];
    const scored: { candidate: Candidate; score: number }[] = [];
    for (const candidate of candidates) {
        let score: number | undefined = 0;
        for (const word of words) {
            const more = scoreWord(word, candidate);
            score = more === undefined ? undefined : score + more;
            if (score === undefined) break;
        }
        if (score !== undefined) scored.push({ candidate, score });
    }
    const nameLength = ({ text, nameAt }: Candidate) => text.length - nameAt;
    scored.sort(
        (a, b) =>
            b.score - a.score ||
            nameLength(a.candidate) - nameLength(b.candidate) ||
            a.candidate.text.length - b.candidate.text.length,
    );
    return scored.slice(0, MOST).map(({ candidate }) => {
        const hits = new Set<number>();
        for (const word of words) scoreWord(word, candidate, hits);
        return { candidate, hits };
    });
}

/** A part of a document's text, from one place to another, in pieces that matched and pieces that didn't. */
export function pieces({ candidate, hits }: Match, from: number, to: number): { text: string; hit: boolean }[] {
    const parts: { text: string; hit: boolean }[] = [];
    for (let at = from; at < to; at++) {
        const hit = hits.has(at);
        const last = parts.at(-1);
        const letter = candidate.text[at] ?? '';
        if (last?.hit === hit) last.text += letter;
        else parts.push({ text: letter, hit });
    }
    return parts;
}
