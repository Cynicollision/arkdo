/**
 * Searching the folder's documents, or the open ones (SRCH-2): what's searched for, which the window keeps while it's
 * open, the documents it's searched for in, and what the core has found in each. The search panel
 * (`SearchPanel.svelte`) shows it.
 *
 * The documents to search are given with a token each, which is another one once the document has changed. So saving a
 * document, adding one or deleting one searches just that one again (SRCH-2.7), and changes made while the panel was
 * closed are searched when it opens.
 */
/* eslint svelte/prefer-svelte-reactivity: off -- its maps are made anew when they change, or aren't shown. */
import { SvelteSet } from 'svelte/reactivity';
import type { SearchTarget } from '../document/find.svelte.ts';
import { searchDocuments, stopSearch, type SearchEnd, type SearchFound, type SearchMatch } from './core.ts';

/** What's searched: every document in the folder, or the ones open in tabs (SRCH-2.2). */
export type SearchScope = 'folder' | 'open';

/** The documents to search, in the order their results are listed. */
export interface SearchTargets {
    /** What they come from, such as the folder: another one is searched from scratch. */
    source: unknown;
    /** Each one's path, and its token. */
    documents: ReadonlyMap<string, unknown>;
    /** Whether they're all here: while the folder is walked, one not found yet may still be there. */
    settled: boolean;
}

/** The documents to search from `source`, by path with their tokens. One given twice keeps its first place. */
export function targetsOf(source: unknown, documents: [string, unknown][], settled = true): SearchTargets {
    return { source, documents: new Map(documents), settled };
}

/** How long typing pauses before what's typed is searched for. */
const TYPING = 150;

/** The most results kept, as `MATCH_LIMIT` in the core, where each search counts only its own. */
const RESULT_LIMIT = 10_000;

/** What's searched for, and how. */
type Query = Pick<SearchTarget, 'query' | 'matchCase' | 'wholeWord'>;

/** What was found in a document, and what it was found by: the text in the box may be another by now. */
interface Results {
    matches: readonly SearchMatch[];
    by: Query;
}

/** A search the core is running, of all the documents or of those that changed. */
interface Running {
    /** The documents whose results it replaces. */
    paths: string[];
    /** How many it searches, and how many it has. */
    total: number;
    searched: number;
    query: Query;
    /** It has found something, or ended, so what its documents had before has been taken away. */
    started: boolean;
}

/**
 * Numbers the searches. It goes on from the time, so a search from before the window was reloaded is never taken for
 * one of this window's.
 */
let next = Date.now();

const nothing: ReadonlyMap<string, Results> = new Map();
const nowhere: SearchTargets = { source: undefined, documents: new Map(), settled: false };

export class Search {
    open = $state(false);
    /** What's searched for, kept when the panel closes. */
    query = $state('');
    matchCase = $state(false);
    wholeWord = $state(false);
    /** The scope chosen. With no folder open, only the open documents are searched (SRCH-2.2). */
    scope = $state<SearchScope>('folder');
    /** Counts the times the panel was asked for, so its box takes the focus each time. */
    asked = $state(0);
    /** The documents whose results are collapsed, by path (SRCH-2.4). */
    readonly collapsed = new SvelteSet<string>();
    /** The result last opened, by its document and its place among `matches`, the document's when it was last there. */
    #opened = $state.raw<{ path: string; index: number; matches: readonly SearchMatch[] }>();
    /** The result last opened, by its document and its place among the document's now, if it's still there (SRCH-2.7). */
    opened = $derived.by(() => {
        const opened = this.#opened;
        const now = opened && this.#found.get(opened.path)?.matches;
        if (!now) return undefined;
        const index = placeNow(opened.matches, opened.index, now);
        return index === undefined ? undefined : { path: opened.path, index };
    });

    #targets = $state.raw(nowhere);
    /** The matches in each document that has any. */
    #found = $state.raw(nothing);
    /** How far the searches running are, in documents, or nothing when none is. */
    progress = $state.raw<{ searched: number; total: number }>();
    /** How the last search ended, or nothing before the first. */
    ended = $state<SearchEnd>();

    /** The documents with results, in the targets' order, and each one's matches. */
    results = $derived(
        [...this.#targets.documents.keys()].flatMap((path) => {
            const found = this.#found.get(path);
            return found ? [{ path, matches: found.matches }] : [];
        }),
    );
    /** How many results there are. */
    count = $derived(this.results.reduce((count, { matches }) => count + matches.length, 0));
    /** Every document has been searched, so finding nothing means there's nothing. */
    done = $derived(this.progress === undefined && this.ended === 'complete' && this.#targets.settled);

    /** What's typed waits for the typing to pause, so what's found is still for the text before. */
    waiting = $state(false);

    readonly #running = new Map<number, Running>();
    /** The search each document was last in, so what an older one found in it is never taken. */
    #latest = new Map<string, number>();
    #typing: ReturnType<typeof setTimeout> | undefined;

    /** **Search Folder…**: shows the panel, searching for `text` if there is any. */
    ask(text: string | undefined): void {
        this.open = true;
        this.asked++;
        if (text !== undefined && text !== this.query) {
            this.query = text;
            this.#start();
        }
    }

    /** The text or a toggle changed. What's typed is searched for once the typing pauses. */
    change(change: { query?: string; matchCase?: boolean; wholeWord?: boolean }): void {
        this.query = change.query ?? this.query;
        this.matchCase = change.matchCase ?? this.matchCase;
        this.wholeWord = change.wholeWord ?? this.wholeWord;
        clearTimeout(this.#typing);
        if (change.query === undefined || this.query.trim() === '') this.#start();
        else {
            this.waiting = true;
            this.#typing = setTimeout(() => this.#start(), TYPING);
        }
    }

    /** Searches all the documents again from scratch, at once. */
    again(): void {
        this.#start();
    }

    /** Closes the panel and stops, when there's nothing left to search in. What's next searched is from scratch. */
    leave(): void {
        this.open = false;
        clearTimeout(this.#typing);
        this.waiting = false;
        this.stop();
        this.#running.clear();
        this.#targets = nowhere;
        this.#found = nothing;
        this.#opened = undefined;
        this.ended = undefined;
        this.#measure();
    }

    /** Takes the documents to search as they are now, searching those that changed since they were last given. */
    setTargets(targets: SearchTargets): void {
        const before = this.#targets;
        if (targets.source !== before.source) {
            this.#targets = targets;
            this.#start();
            return;
        }
        const changed = [...targets.documents]
            .filter(([path, token]) => before.documents.get(path) !== token)
            .map(([path]) => path);
        // A walk from scratch finds the documents again one by one, so those not found again go only once it's done.
        const documents = targets.settled ? targets.documents : new Map([...before.documents, ...targets.documents]);
        this.#targets = { ...targets, documents };
        if (this.query.trim() === '') return;
        const gone = [...this.#found.keys()].filter((path) => !documents.has(path));
        if (gone.length > 0) this.#put(gone, [], this.#query);
        // After a search that stopped short, only the documents it has results for are kept up to date.
        const again = this.ended === 'complete' ? changed : changed.filter((path) => this.#found.has(path));
        // A walk finds documents that didn't just change, so none of them is caught mid-save.
        if (again.length > 0) void this.#search(again, before.settled && targets.settled);
    }

    /** **Stop**: the searches end, keeping what they found (SRCH-2.6). */
    stop(): void {
        for (const id of this.#running.keys()) void stopSearch(id).catch(() => undefined);
    }

    /** Takes in what a search found, or how it ended. One that another has taken the place of is left out. */
    take({ id, found, searched, end }: SearchFound): void {
        const search = this.#running.get(id);
        if (!search) return;
        const latest = (path: string) => this.#latest.get(path) === id;
        const fresh = found.filter(({ path }) => latest(path) && this.#targets.documents.has(path));
        search.searched = searched;
        // It says how far it is even with nothing found yet, and what was there before stays for that.
        const starts = !search.started && (fresh.length > 0 || end !== null);
        const replaced = starts ? search.paths.filter(latest) : [];
        search.started ||= starts;
        if ((replaced.length > 0 || fresh.length > 0) && this.#put(replaced, fresh, search.query)) {
            this.ended = 'limit';
            this.stop();
        }
        if (end !== null) {
            this.#running.delete(id);
            if (end !== 'complete' && this.ended !== 'limit') this.ended = end;
        }
        this.#measure();
    }

    /** What opening a result hands to the find bar (SRCH-2.5), or nothing if it's gone. */
    target(path: string, index: number): SearchTarget | undefined {
        const found = this.#found.get(path);
        const match = found?.matches[index];
        if (!found || !match) return undefined;
        const { matches, by } = found;
        const shown = (some: readonly SearchMatch[]) => some.filter((one) => one.shown).map((one) => one.line);
        return {
            path,
            ...by,
            line: match.line,
            shownLines: shown(matches),
            nth: match.shown ? shown(matches.slice(0, index)).length : undefined,
        };
    }

    /** Marks a result as the one last opened. */
    mark(path: string, index: number): void {
        const found = this.#found.get(path);
        if (found) this.#opened = { path, index, matches: found.matches };
    }

    /**
     * Takes away what was found in some documents, then puts in what was found in others by `by`, up to the limit.
     * Says whether that left any out.
     */
    #put(gone: readonly string[], fresh: SearchFound['found'], by: Query): boolean {
        const found = new Map(this.#found);
        for (const path of gone) found.delete(path);
        let room = RESULT_LIMIT - [...found.values()].reduce((count, { matches }) => count + matches.length, 0);
        let over = false;
        for (const { path, matches } of fresh) {
            if (matches.length > room) over = true;
            if (room > 0) found.set(path, { matches: matches.slice(0, room), by });
            room = Math.max(0, room - matches.length);
        }
        this.#found = found;
        // Each save is compared with the one before it.
        const opened = this.opened;
        const matches = opened && found.get(opened.path)?.matches;
        if (matches) this.#opened = { ...opened, matches };
        return over;
    }

    #start(): void {
        clearTimeout(this.#typing);
        this.waiting = false;
        this.stop();
        this.#running.clear();
        this.#latest = new Map();
        this.#opened = undefined;
        this.ended = undefined;
        if (this.query.trim() === '') {
            this.#found = nothing;
            this.#measure();
            return;
        }
        this.ended = 'complete';
        // What was found before stays until this finds something or ends, so results don't blink while typing.
        const paths = [...this.#targets.documents.keys()];
        void this.#search(paths, false, [...new Set([...paths, ...this.#found.keys()])]);
    }

    /** Searches `paths`, taking away what `replaced` had: from scratch, documents no longer searched as well. */
    async #search(paths: string[], changed: boolean, replaced = paths): Promise<void> {
        const id = next++;
        const query = this.#query;
        for (const path of replaced) this.#latest.set(path, id);
        this.#running.set(id, { paths: replaced, total: paths.length, searched: 0, query, started: false });
        this.#measure();
        const { query: text, matchCase, wholeWord } = query;
        try {
            await searchDocuments(id, paths, { text, matchCase, wholeWord }, changed);
        } catch {
            // Text too long to search for is found nowhere.
            this.take({ id, found: [], searched: paths.length, end: 'complete' });
        }
    }

    get #query(): Query {
        return { query: this.query, matchCase: this.matchCase, wholeWord: this.wholeWord };
    }

    #measure(): void {
        let [searched, total] = [0, 0];
        for (const search of this.#running.values()) {
            searched += search.searched;
            total += search.total;
        }
        this.progress = this.#running.size === 0 ? undefined : { searched, total };
    }
}

/**
 * Where one of a document's matches is among those found there since: as far from the start if nothing up to it
 * changed, or as far from the end if nothing after it did but its line. Nothing if it's gone.
 */
function placeNow(before: readonly SearchMatch[], index: number, now: readonly SearchMatch[]): number | undefined {
    if (before === now) return index;
    const same = (a: SearchMatch | undefined, b: SearchMatch | undefined) =>
        a !== undefined &&
        b !== undefined &&
        a.text === b.text &&
        a.before === b.before &&
        a.after === b.after &&
        a.shown === b.shown;
    const upTo = before.slice(0, index + 1);
    if (upTo.every((match, at) => same(match, now[at]) && match.line === now[at]?.line)) return index;
    const moved = now.length - before.length;
    if (before.slice(index).every((match, at) => same(match, now[index + moved + at]))) return index + moved;
    if (upTo.every((match, at) => same(match, now[at]))) return index;
    // Something changed on both sides of it, so it's the nearest that reads the same.
    let nearest: number | undefined;
    now.forEach((match, at) => {
        if (!same(before[index], match)) return;
        if (nearest === undefined || Math.abs(at - index) < Math.abs(nearest - index)) nearest = at;
    });
    return nearest;
}
