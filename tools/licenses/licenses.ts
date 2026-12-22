/**
 * The licenses' file (APP-6.2): everything third-party that ships in the app, each with its version, source and
 * license, and every license's text. `write.ts` gathers the items and writes it.
 *
 * Whatever is wrong is gathered as a problem that names the item, so a build that fails says everything there is to
 * settle at once.
 */
import { allowedWays, asksForSource, licensesIn } from './kinds.ts';

/** Something that ships, as its package describes it. */
export interface Found {
    name: string;
    version?: string;
    source?: string;
    /** Its license as an SPDX expression, if it says. */
    license?: string;
    /** The license and notice files it carries. */
    files: readonly { name: string; text: string }[];
    /** Where this version's source code can be had, for a license that asks for that. */
    code?: string;
}

/** What's known by hand of an item whose package doesn't say it. Once its package says otherwise, the build fails. */
export interface Settled {
    license?: string;
    source?: string;
    /** Its license's text, with any copyright notice, in place of what it carries. */
    texts?: readonly string[];
}

/** Something that ships, with the license Arkdo uses it under. */
export interface Item {
    name: string;
    version?: string;
    source: string;
    /** The licenses that apply, all of them. */
    uses: readonly string[];
    /** The license it's offered under, when that's a choice. */
    offered?: string;
    texts: readonly string[];
    code?: string;
}

/** A package's files that can hold its license, or notices its license says to pass on. */
export const LICENSE_FILE = /^(?:un)?licen[cs]e|^copying|^copyright|^notice/i;
const NOTICE_FILE = /^copyright|^notice/i;

/** A text without what differs between copies of it: line endings, spaces at lines' ends, and empty lines around it. */
export const tidy = (text: string) =>
    text
        .replace(/^\uFEFF/, '')
        .replace(/\r\n?/g, '\n')
        .replace(/[^\S\n]+$/gm, '')
        .replace(/^\n+|\n+$/g, '');

/** Chooses the license an item is used under, with its text, or says what's missing. */
export function settle(found: Found, settled?: Settled): Item | { problem: string } {
    const name = found.version ? `${found.name} ${found.version}` : found.name;
    const license = settled?.license ?? found.license;
    const source = settled?.source ?? found.source;
    const files = settled?.texts?.map((text) => ({ name: 'NOTICE', text })) ?? found.files;
    // What's settled by hand was true of the version it was settled for, so a later one that differs is looked at again.
    if (settled?.license && found.license && settled.license !== found.license) {
        return { problem: `${name} says it's under ${found.license}, and settled.ts says ${settled.license}` };
    }
    if (settled?.texts && found.files.some(({ text }) => licensesIn(text).length > 0)) {
        return { problem: `${name} now carries its license's text, which settled.ts would replace` };
    }
    if (!license) return { problem: `${name} doesn't say what its license is` };
    if (!source) return { problem: `${name} doesn't say where it comes from` };

    let ways: string[][];
    try {
        ways = allowedWays(license);
    } catch (error) {
        return { problem: `${name}: ${error instanceof Error ? error.message : String(error)}` };
    }
    if (ways.length === 0) return { problem: `${name} is under ${license}, which Arkdo doesn't ship` };

    const held = files.map((file) => ({ ...file, licenses: licensesIn(file.text) }));
    const uses = ways.find((way) => way.every((id) => held.some((file) => file.licenses.includes(id))));
    if (!uses) return { problem: `${name} has no text for its license, ${license}` };
    const texts = held
        .filter((file) => NOTICE_FILE.test(file.name) || file.licenses.some((id) => uses.includes(id)))
        .map((file) => tidy(file.text))
        .filter((text) => text !== '');
    return {
        name: found.name,
        version: found.version,
        source,
        uses,
        offered: / OR |\//.test(license) ? license : undefined,
        texts: [...new Set(texts)],
        code: uses.some(asksForSource) ? (found.code ?? source) : undefined,
    };
}

/** A package that Arkdo uses directly, which `CREDITS.md` lists. */
export interface Direct {
    name: string;
    version: string;
}

/** What `CREDITS.md`'s table lacks: each package used directly has a row that names it, with its version. */
export function uncredited(direct: readonly Direct[], credits: string): string[] {
    const rows = credits
        .split(/\r?\n/)
        .filter((line) => line.startsWith('|'))
        .map((line) => line.split('|').map((cell) => cell.toLowerCase().split(/[\s,`()]+/)));
    return direct.flatMap(({ name, version }) => {
        const named = rows.filter((cells) => cells[1]?.includes(name.toLowerCase()));
        if (named.length === 0) return [`${name} ${version} is used directly, and has no row in CREDITS.md`];
        if (named.some((cells) => cells[2]?.includes(version))) return [];
        return [`${name} is at ${version}, which isn't the version in CREDITS.md`];
    });
}

const RULE = '='.repeat(80);

/** The file's text. A license's text that several items share is there once, and each says its number. */
export function licensesFile(groups: readonly { title: string; items: readonly Item[] }[]): string {
    const numbers = new Map<string, number>();
    const number = (text: string) => {
        const known = numbers.get(text) ?? numbers.size + 1;
        numbers.set(text, known);
        return known;
    };
    const sections = groups.map(({ title, items }) => {
        const entries = items.map((item) =>
            [
                item.version ? `${item.name} ${item.version}` : item.name,
                `    Source: ${item.source}`,
                `    License: ${item.uses.join(' and ')}${item.offered ? ` (offered under ${item.offered})` : ''}`,
                `    ${item.texts.length > 1 ? 'Texts' : 'Text'}: ${item.texts.map((text) => `[${number(text)}]`).join(' ')}`,
                ...(item.code ? [`    Its source code, under the same license: ${item.code}`] : []),
            ].join('\n'),
        );
        return [RULE, title, RULE, '', entries.join('\n\n')].join('\n');
    });
    const texts = [...numbers].map(([text, at]) => `${RULE}\n[${at}]\n${RULE}\n\n${text}`);
    const introduction = [
        'Arkdo is open source, under the MIT license. It contains the third-party software listed here, each used under',
        'the license named with it. The number after Text leads to the license itself, in the second half of this file.',
        'Some of what is listed only helped to build the app, or is left out of it where the app has no use for it.',
    ].join('\n');
    return `${['Credits and Licenses', introduction, ...sections, ...texts].join('\n\n')}\n`;
}
