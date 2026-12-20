/**
 * The licenses Arkdo can ship something under, and how a package's license is chosen and its text found. A license
 * that isn't here, such as the GPL, fails the build.
 */

/** Each license, the one Arkdo would rather use first, with words its text has, and any that only a stricter one adds. */
const KINDS: readonly { id: string; marks: readonly RegExp[]; not?: RegExp; source?: true }[] = [
    { id: 'MIT', marks: [/permission is hereby granted, ?free of charge, to any/, /above copyright notice/] },
    { id: 'ISC', marks: [/permission to use, copy, modify,? and(?:\/or)? distribute/, /permission notice appear/] },
    {
        id: 'BSD-2-Clause',
        marks: [/redistribution and use in source and binary forms/, /binary form must reproduce the above copyright/],
        not: /neither the name|may not be used to endorse|advertising materials/,
    },
    {
        id: 'BSD-3-Clause',
        marks: [
            /redistribution and use in source and binary forms/,
            /neither the name|the name .{1,60} may not be used to endorse/,
        ],
    },
    { id: 'Zlib', marks: [/altered source versions must be plainly marked/] },
    { id: 'Apache-2.0', marks: [/apache license,? version 2\.0/, /terms and conditions for use, reproduction/] },
    { id: 'BSL-1.0', marks: [/boost software license - version 1\.0/] },
    { id: 'Unicode-3.0', marks: [/unicode license v3/] },
    { id: 'Unlicense', marks: [/this is free and unencumbered software/] },
    { id: 'CC0-1.0', marks: [/cc0 1\.0 universal/] },
    // TextMate's own bundles, which give it no name.
    { id: 'TextMate', marks: [/permission to copy, use, modify, sell and distribute this software is granted/] },
    // These ask for a pointer to the source code, too.
    { id: 'MPL-2.0', marks: [/mozilla public license,? version 2\.0/, /covered software/], source: true },
    { id: 'EPL-2.0', marks: [/eclipse public license - v 2\.0/], source: true },
];

/** The licenses a text holds: a file can have more than one. */
export function licensesIn(text: string): string[] {
    const words = text.toLowerCase().replace(/\s+/g, ' ');
    return KINDS.filter(({ marks, not }) => marks.every((mark) => mark.test(words)) && !not?.test(words)).map(
        ({ id }) => id,
    );
}

/** Whether a license asks for a pointer to the source code. */
export function asksForSource(id: string): boolean {
    return KINDS.some((kind) => kind.id === id && kind.source);
}

/**
 * The ways to comply with an SPDX expression, each a list of licenses that all apply: `(MIT OR Apache-2.0) AND
 * Unicode-3.0` is MIT with Unicode-3.0, or Apache-2.0 with it. Cargo's older `MIT/Apache-2.0` is a choice too.
 */
export function waysToComply(expression: string): string[][] {
    const tokens = expression.replace(/\//g, ' OR ').match(/[()]|[^\s()]+/g) ?? [];
    const fail = () => new Error(`"${expression}" isn't a license expression`);
    let at = 0;

    function either(): string[][] {
        const ways = all();
        while (tokens[at] === 'OR') {
            at++;
            ways.push(...all());
        }
        return ways;
    }
    function all(): string[][] {
        let ways = one();
        while (tokens[at] === 'AND') {
            at++;
            const others = one();
            ways = ways.flatMap((way) => others.map((other) => [...new Set([...way, ...other])]));
        }
        return ways;
    }
    function one(): string[][] {
        const token = tokens[at++];
        if (token === '(') {
            const ways = either();
            if (tokens[at++] !== ')') throw fail();
            return ways;
        }
        if (token === undefined || /^(?:\)|AND|OR|WITH)$/.test(token)) throw fail();
        if (tokens[at] !== 'WITH') return [[token]];
        at += 2;
        return [[`${token} WITH ${tokens[at - 1]}`]];
    }

    const ways = either();
    if (at !== tokens.length) throw fail();
    return ways;
}

/** The ways to comply that use only the licenses above, the one Arkdo would rather use first. */
export function allowedWays(expression: string): string[][] {
    const rank = (id: string) => KINDS.findIndex((kind) => kind.id === id);
    const worst = (way: string[]) => Math.max(...way.map(rank));
    return waysToComply(expression)
        .filter((way) => way.every((id) => rank(id) >= 0))
        .sort((a, b) => worst(a) - worst(b));
}
