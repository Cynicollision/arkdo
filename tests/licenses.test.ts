/** The licenses' file (`tools/licenses/`), which every build of the app writes and carries (APP-6.2). */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { LEFT_OUT_GRAMMARS } from '../packages/render/src/grammars.ts';
import { leaveOutGrammars } from '../packages/render/vite.ts';
import { buildHelpers, grammarNotices, grammars, npmPackages, webAddress } from '../tools/licenses/gather.ts';
import { allowedWays, licensesIn, waysToComply } from '../tools/licenses/kinds.ts';
import { licensesFile, settle, uncredited, type Found, type Item } from '../tools/licenses/licenses.ts';
import { GRAMMARS, WINDOWS } from '../tools/licenses/settled.ts';

const MIT = readFileSync('tools/licenses/texts/octicons.txt', 'utf8');
const APACHE = readFileSync('tools/licenses/texts/Apache-2.0.txt', 'utf8');
const MPL = readFileSync('tools/licenses/texts/MPL-2.0.txt', 'utf8');

const found = (given: Partial<Found> = {}): Found => ({
    name: 'thing',
    version: '1.2.3',
    source: 'https://example.com/thing',
    license: 'MIT',
    files: [{ name: 'LICENSE', text: MIT }],
    ...given,
});

function settled(...given: Parameters<typeof settle>): Item {
    const item = settle(...given);
    if ('problem' in item) throw new Error(item.problem);
    return item;
}

describe('APP-6.2 what fails the build, by name', () => {
    test.each([
        ['no license text', found({ files: [] }), 'thing 1.2.3 has no text for its license, MIT'],
        [
            'another license’s text',
            found({ files: [{ name: 'LICENSE', text: APACHE }] }),
            'thing 1.2.3 has no text for its license, MIT',
        ],
        ['no license named', found({ license: undefined }), "thing 1.2.3 doesn't say what its license is"],
        ['no source', found({ source: undefined }), "thing 1.2.3 doesn't say where it comes from"],
        ['the GPL', found({ license: 'GPL-3.0' }), "thing 1.2.3 is under GPL-3.0, which Arkdo doesn't ship"],
        [
            'no expression',
            found({ license: 'SEE LICENSE IN x' }),
            'thing 1.2.3: "SEE LICENSE IN x" isn\'t a license expression',
        ],
    ])('%s', (_, item, problem) => {
        expect(settle(item)).toEqual({ problem });
    });

    test('one used directly that CREDITS.md doesn’t list, or lists at another version', () => {
        const credits = [
            '| Name | Version |',
            '|---|---|',
            '| Svelte | 5.1.0 |',
            '| objc2, objc2-app-kit and block2 | 0.6.5, 0.3.2 and 0.6.2 |',
            '| Shiki (`shiki`, with `@shikijs/core`) | 4.6.0 |',
        ].join('\n');
        const direct = [
            { name: 'svelte', version: '5.1.0' },
            { name: 'block2', version: '0.6.2' },
            { name: '@shikijs/core', version: '4.6.0' },
        ];
        expect(uncredited(direct, credits)).toEqual([]);
        expect(
            uncredited(
                [
                    { name: 'svelte', version: '5.2.0' },
                    { name: 'shikijs', version: '4.6.0' },
                ],
                credits,
            ),
        ).toEqual([
            "svelte is at 5.2.0, which isn't the version in CREDITS.md",
            'shikijs 4.6.0 is used directly, and has no row in CREDITS.md',
        ]);
    });
});

describe('APP-6.2 the license used', () => {
    test('of a choice, MIT, with its text alone and what it was offered under', () => {
        const files = [
            { name: 'LICENSE-APACHE', text: APACHE },
            { name: 'LICENSE-MIT', text: MIT },
        ];
        const item = settled(found({ license: 'Apache-2.0 OR MIT', files }));
        expect(item.uses).toEqual(['MIT']);
        expect(item.offered).toBe('Apache-2.0 OR MIT');
        expect(item.texts).toEqual([MIT.trim()]);
    });

    test('of a choice, another, when MIT’s text isn’t there', () => {
        const item = settled(found({ license: 'MIT/Apache-2.0', files: [{ name: 'LICENSE', text: APACHE }] }));
        expect(item.uses).toEqual(['Apache-2.0']);
    });

    test('a notice comes with it', () => {
        const files = [
            { name: 'LICENSE', text: MIT },
            { name: 'NOTICE', text: 'By someone\r\n' },
        ];
        expect(settled(found({ files })).texts).toEqual([MIT.trim(), 'By someone']);
    });

    test('one that asks for its source code has where to find it', () => {
        const mpl = found({
            license: 'MPL-2.0',
            files: [{ name: 'LICENSE', text: MPL }],
            code: 'https://example.com/code',
        });
        expect(settled(mpl).code).toBe('https://example.com/code');
        expect(settled(found({ code: 'https://example.com/code' })).code).toBeUndefined();
    });

    test('what’s settled by hand wins over what the package says', () => {
        const item = settled(found({ license: undefined, files: [] }), { license: 'MIT', texts: ['By me', MIT] });
        expect(item.texts).toEqual(['By me', MIT.trim()]);
    });

    test('what’s settled by hand fails the build once the package says otherwise', () => {
        const byHand = { license: 'MIT', texts: [MIT] };
        expect(settle(found({ license: 'GPL-3.0', files: [] }), byHand)).toEqual({
            problem: "thing 1.2.3 says it's under GPL-3.0, and settled.ts says MIT",
        });
        expect(settle(found({ license: undefined, files: [{ name: 'LICENSE', text: APACHE }] }), byHand)).toEqual({
            problem: "thing 1.2.3 now carries its license's text, which settled.ts would replace",
        });
        expect(settled(found({ files: [] }), byHand).uses).toEqual(['MIT']);
    });

    test('a BSD license with a third condition isn’t taken for the one with two', () => {
        const three = readFileSync('tools/licenses/texts/rust-alloc-no-stdlib.txt', 'utf8');
        const two = readFileSync('tools/licenses/texts/matlab-language-grammar.txt', 'utf8');
        expect(licensesIn(three)).toEqual(['BSD-3-Clause']);
        expect(licensesIn(two)).toEqual(['BSD-2-Clause']);
        expect(licensesIn(`${two}\nAll advertising materials mentioning features must say so.`)).toEqual([]);
    });

    test('expressions with AND, OR, WITH and brackets', () => {
        expect(waysToComply('(MIT OR Apache-2.0) AND Unicode-3.0')).toEqual([
            ['MIT', 'Unicode-3.0'],
            ['Apache-2.0', 'Unicode-3.0'],
        ]);
        expect(allowedWays('Apache-2.0 WITH LLVM-exception OR GPL-3.0 OR MIT')).toEqual([['MIT']]);
        expect(() => waysToComply('(MIT')).toThrow('"(MIT" isn\'t a license expression');
    });
});

test('APP-6.2 the file has each item, and a text that several share once', () => {
    const file = licensesFile([
        { title: 'One', items: [settled(found()), settled(found({ name: 'other' }))] },
        { title: 'Two', items: [settled(found({ name: 'third', version: undefined }))] },
    ]);
    for (const name of ['thing 1.2.3', 'other 1.2.3', 'third']) {
        expect(file).toContain(`\n${name}\n    Source: https://example.com/thing\n    License: MIT\n    Text: [1]\n`);
    }
    expect(file.split('Permission is hereby granted')).toHaveLength(2);
});

describe('APP-6.2 what ships', () => {
    let made: string | undefined;
    afterEach(() => {
        if (made !== undefined) rmSync(made, { recursive: true, force: true });
        made = undefined;
    });
    /** Writes files in a folder of their own, and gives it. */
    function write(files: Record<string, unknown>): string {
        const root = mkdtempSync(join(tmpdir(), 'arkdo-licenses-'));
        made = root;
        for (const [path, content] of Object.entries(files)) {
            mkdirSync(dirname(join(root, path)), { recursive: true });
            writeFileSync(join(root, path), typeof content === 'string' ? content : JSON.stringify(content));
        }
        return root;
    }

    test('the app’s packages and all they bring, each at the version its user gets, without the tools', () => {
        const about = (name: string, version: string) => ({ name, version, license: 'MIT', repository: `me/${name}` });
        const root = write({
            'package-lock.json': {
                packages: {
                    app: { dependencies: { '@own/render': '*', a: '1' }, devDependencies: { tool: '1' } },
                    'packages/render': { dependencies: { b: '2' } },
                    'node_modules/@own/render': { resolved: 'packages/render', link: true },
                    'node_modules/a': { dependencies: { b: '1' }, optionalDependencies: { elsewhere: '1' } },
                    'node_modules/a/node_modules/b': {},
                    'node_modules/b': {},
                    'node_modules/tool': {},
                },
            },
            'packages/render/package.json': {},
            'node_modules/a/package.json': about('a', '1.0.0'),
            'node_modules/a/LICENSE.md': MIT,
            'node_modules/a/node_modules/b/package.json': about('b', '1.0.0'),
            'node_modules/b/package.json': about('b', '2.0.0'),
        });
        const { found, direct } = npmPackages(root);
        expect(found.map(({ name, version }) => `${name} ${version}`).sort()).toEqual([
            'a 1.0.0',
            'b 1.0.0',
            'b 2.0.0',
        ]);
        expect(direct.map(({ name, version }) => `${name} ${version}`).sort()).toEqual(['a 1.0.0', 'b 2.0.0']);
        const a = found.find(({ name }) => name === 'a');
        expect(a).toMatchObject({ source: 'https://github.com/me/a', files: [{ name: 'LICENSE.md', text: MIT }] });
    });

    test('what a build adds that no list has: Microsoft’s loader and the installer on Windows, and the build tools’ helpers', () => {
        expect(WINDOWS.map((one) => settled(one).uses)).toEqual([['BSD-3-Clause'], ['Zlib'], ['MIT'], ['MIT']]);
        const helpers = buildHelpers('.').map((one) => settled(one));
        expect(helpers.map(({ uses }) => uses)).toEqual([['MIT'], ['MIT']]);
        expect(helpers[0]?.texts.join()).toContain('Vite contributors');
        expect(helpers[0]?.texts.join()).not.toContain('jridgewell');
    });

    test('the installer’s parts are those of the Tauri CLI in use', () => {
        const cli = JSON.parse(readFileSync('node_modules/@tauri-apps/cli/package.json', 'utf8')) as {
            version: string;
        };
        // A new CLI may download others: look them up, as settled.ts says, then change this.
        expect(cli.version).toBe('2.13.0');
        // NSIS's other compressions are under licenses Arkdo doesn't ship.
        expect(readFileSync('app/src-tauri/tauri.windows.conf.json', 'utf8')).toContain('"compression": "zlib"');
    });

    test('repositories are written as web addresses', () => {
        expect(webAddress('github:me/it')).toBe('https://github.com/me/it');
        expect(webAddress({ url: 'git+ssh://git@github.com/me/it.git' })).toBe('https://github.com/me/it');
        expect(webAddress({ url: 'git@github.com:me/it.git' })).toBe('https://github.com/me/it');
        expect(webAddress(undefined)).toBeUndefined();
    });

    test('a grammar’s license is read whole, though its text has rules of its own', () => {
        const rule = '='.repeat(60);
        const notices = grammarNotices(
            `About\n\n${rule}\nFiles:   a.json, b.json\nLicense: https://x\nSPDX:    MIT\n${'-'.repeat(60)}\n` +
                `The License\n${rule}\nthe rest\n\n${rule}\nFiles:   c.json\nLicense: https://y\nSPDX:    NOASSERTION\n` +
                `${'-'.repeat(60)}\nmore\n`,
        );
        expect([...notices.keys()]).toEqual(['a', 'b', 'c']);
        expect(notices.get('b')?.files[0]?.text).toContain('the rest');
        expect(notices.get('c')?.license).toBeUndefined();
    });

    test('every grammar that ships has its license, and those left out couldn’t', async () => {
        const all = await grammars('.', new Set());
        const problems = all.filter((one) => 'problem' in settle(one, GRAMMARS[one.name]));
        expect(new Set(problems.map(({ name }) => name))).toEqual(LEFT_OUT_GRAMMARS);
    });
});

test('APP-6.2 a build leaves out the grammars without a license, in the page and the render worker', async () => {
    const { load } = leaveOutGrammars();
    expect(load('/a/node_modules/@shikijs/langs/dist/glsl.mjs')).toMatch(/^export default \[.*"patterns":\[\]/);
    expect(load('C:\\a\\node_modules\\@shikijs\\langs\\dist\\nginx.mjs')).toMatch(/"patterns":\[\]/);
    expect(load('/a/node_modules/@shikijs/langs/dist/cpp.mjs')).toBeUndefined();

    const { default: config } = await import('../app/vite.config.ts');
    const names = (plugins: unknown) =>
        (plugins as unknown[]).flat().map((plugin) => (plugin as { name?: string }).name);
    expect(names(config.plugins)).toContain('arkdo:leave-out-grammars');
    expect(names(config.worker?.plugins?.())).toContain('arkdo:leave-out-grammars');
});

test('APP-6.2 every build of the app writes the file and carries it', () => {
    const read = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as unknown;
    const { scripts } = read('app/package.json') as { scripts: { build: string } };
    expect(scripts.build).toBe('tauri build --config src-tauri/tauri.build.conf.json');
    const { build, bundle } = read('app/src-tauri/tauri.build.conf.json') as {
        build: { beforeBuildCommand: string };
        bundle: { resources: Record<string, string> };
    };
    expect(build.beforeBuildCommand).toMatch(/^npm run licenses .*&& npm run vite:build$/);
    expect(bundle.resources).toEqual({ 'gen/THIRD-PARTY-LICENSES.txt': 'THIRD-PARTY-LICENSES.txt' });
});
