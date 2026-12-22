import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, expect, test } from 'vitest';
import { fakeSearches, installFakeCore } from '../fake/fake-core.ts';
import type { SearchMatch } from './core.ts';
import { Search, targetsOf } from './search.svelte.ts';

// What the panel's state does with what the core sends, given by hand here: no one listens to the fake core's.

afterEach(() => clearMocks());

const path = 'C:\\docs\\a.md';
const match = (line: number, before = '', text = 'ark'): SearchMatch => ({
    line,
    before,
    text,
    after: '',
    shown: true,
});

/** A search for "ark" that has ended with these matches in one document. */
function searched(matches: SearchMatch[]): Search {
    installFakeCore({ files: { [path]: '' } });
    const search = new Search();
    search.setTargets(targetsOf('folder', [[path, 1]]));
    search.ask('ark');
    take(search, matches);
    return search;
}

/** Gives the last search what it found, and its end. */
function take(search: Search, matches: SearchMatch[]): void {
    const { id } = fakeSearches().at(-1)!;
    search.take({ id, found: matches.length > 0 ? [{ path, matches }] : [], searched: 1, end: 'complete' });
}

/** The document changes, and is searched again. */
function change(search: Search, token: number, matches: SearchMatch[]): void {
    search.setTargets(targetsOf('folder', [[path, token]]));
    take(search, matches);
}

test('SRCH-2.6 what was found before stays until something new is found or the search ends', () => {
    const search = searched([match(1), match(2)]);
    search.ask('arks');
    const { id } = fakeSearches().at(-1)!;
    search.take({ id, found: [], searched: 0, end: null });
    expect(search.count).toBe(2);
    search.take({ id, found: [{ path, matches: [match(3)] }], searched: 1, end: null });
    expect(search.count).toBe(1);
    search.ask('none');
    take(search, []);
    expect(search.count).toBe(0);
});

test('SRCH-2.5 a result opened while typing goes by what it was found by', () => {
    const search = searched([match(1)]);
    search.change({ query: 'arks' });
    expect(search.target(path, 0)).toMatchObject({ query: 'ark', matchCase: false, line: 1 });
    search.change({ matchCase: true });
    expect(search.target(path, 0)).toMatchObject({ query: 'ark', matchCase: false });
    take(search, [match(1, '', 'arks')]);
    expect(search.target(path, 0)).toMatchObject({ query: 'arks', matchCase: true });
});

test('SRCH-2.7 the result last opened keeps its mark as others come and go', () => {
    const search = searched([match(1, 'one '), match(5), match(9)]);
    search.mark(path, 1);
    expect(search.opened).toEqual({ path, index: 1 });
    // One that reads the same is added above it, then one below.
    change(search, 2, [match(1, 'one '), match(3), match(6), match(10)]);
    expect(search.opened?.index).toBe(2);
    change(search, 3, [match(1, 'one '), match(3), match(6), match(10), match(12)]);
    expect(search.opened?.index).toBe(2);
    // Others changed on both sides of it.
    change(search, 4, [match(1, 'two '), match(5), match(9, 'new ')]);
    expect(search.opened?.index).toBe(1);
    change(search, 5, [match(1, 'one ')]);
    expect(search.opened).toBeUndefined();
});

test('SRCH-2.7 the result last opened keeps its mark through one save after another', () => {
    const search = searched([match(1, 'alpha '), match(2), match(3, 'gamma ')]);
    search.mark(path, 1);
    const above = [match(1), match(2, 'alpha '), match(3), match(4, 'gamma ')];
    change(search, 2, above);
    expect(search.opened?.index).toBe(2);
    change(search, 3, [...above, match(5, 'zeta ')]);
    expect(search.opened?.index).toBe(2);
    change(search, 4, []);
    expect(search.opened).toBeUndefined();
});
