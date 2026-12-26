/**
 * What the dependencies don't settle, settled by hand (APP-6.2): the license of a package that doesn't name one, the
 * text of a license a package doesn't carry, and what no list has. A build that fails for one of these says which
 * item needs an entry here. Get the text from the item's own project, with its copyright notice, and keep it in
 * `texts/`.
 */
import { readFileSync } from 'node:fs';
import type { Found, Settled } from './licenses.ts';

const text = (name: string) => readFileSync(new URL(`texts/${name}.txt`, import.meta.url), 'utf8');

/** For a project that says it's under the MIT license without giving its text. */
const mit = (copyright: string): Settled => ({
    license: 'MIT',
    texts: [`MIT License\n\n${copyright}\n\n${text('MIT')}`],
});

// Their repository has the text, and their crates don't. Some offer others than MIT too.
const objc2: Settled = { texts: [text('objc2')] };
const webview2: Settled = { texts: [text('webview2-rs')] };

export const PACKAGES: Readonly<Record<string, Settled>> = {
    // Its readme names the license and the copyright.
    format: mit('Copyright 2010 - 2014 Sami Samhuri sami@samhuri.net'),
    'is-reference': mit('Copyright (c) Rich Harris'),
    // It carries the text, and doesn't name it.
    khroma: { license: 'MIT' },
    'locate-character': mit('Copyright (c) Rich Harris'),
    'remark-math': { texts: [text('remark-math')] },
};

export const CRATES: Readonly<Record<string, Settled>> = {
    'alloc-stdlib': { texts: [text('rust-alloc-no-stdlib')] },
    block2: objc2,
    dispatch2: objc2,
    objc2,
    'objc2-app-kit': objc2,
    'objc2-core-foundation': objc2,
    'objc2-core-graphics': objc2,
    'objc2-core-services': objc2,
    'objc2-encode': objc2,
    'objc2-exception-helper': objc2,
    'objc2-foundation': objc2,
    'objc2-quartz-core': objc2,
    'objc2-web-kit': objc2,
    selectors: { texts: [text('MPL-2.0')] },
    'webview2-com': webview2,
    'webview2-com-macros': webview2,
    'webview2-com-sys': webview2,
};

// TextMate's bundles, whose readmes give their license.
const textmate: Settled = { license: 'TextMate', texts: [text('textmate')] };
const stardog: Settled = { license: 'Apache-2.0', texts: [text('stardog-rdf-grammars')] };

export const GRAMMARS: Readonly<Record<string, Settled>> = {
    abap: textmate,
    // Its license file names MIT, and gives only an address for its text.
    ahk: {
        texts: [
            'Copyright 2020-2026 Mark Wiemer (https://markwiemer.com).\nPortions copyright:\n\n' +
                '- 2019-2022 Weijan Chen (https://github.com/cweijan/autohotkey-plus)\n' +
                '- 2020-2024 thqby (https://github.com/thqby/vscode-autohotkey2-lsp)\n' +
                '- 2022-2023 Lexikos (https://github.com/Lexikos/vscode-auto-select)\n' +
                '- 2023-2024 GroggyOtter (https://github.com/GroggyOtter/ahkv2_definition_rewrite)\n\n' +
                text('MIT'),
        ],
    },
    apache: { license: 'BSD-2-Clause' },
    apex: { license: 'BSD-3-Clause' },
    // Converted from language-apl, whose license this is.
    apl: { license: 'ISC', texts: [text('language-apl')] },
    applescript: textmate,
    asciidoc: { license: 'MIT' },
    cue: { license: 'MIT' },
    // Its license file gives only an address for the text.
    elixir: { license: 'Apache-2.0', texts: ['Copyright 2012 Plataformatec.', text('Apache-2.0')] },
    erb: textmate,
    hurl: mit('Copyright (c) Niklas Mollenhauer'),
    kusto: { license: 'Apache-2.0', texts: [text('kuskus')] },
    // With LLVM's exceptions, which only allow more.
    llvm: { license: 'Apache-2.0' },
    logo: textmate,
    luau: { license: 'MIT' },
    matlab: { license: 'BSD-2-Clause', texts: [text('matlab-language-grammar')] },
    mipsasm: textmate,
    nim: { license: 'MIT' },
    nsis: { license: 'Apache-2.0' },
    po: textmate,
    purescript: { license: 'MIT' },
    rel: mit('Copyright (c) RelationalAI: Mohammad Dashti and Amy Tabor'),
    sass: { license: 'MIT' },
    sparql: stardog,
    'ssh-config': textmate,
    toml: textmate,
    // Only names the grammars it gathers, and is tm-grammars' own.
    'ts-tags': {
        ...mit('Copyright (c) 2021 Pine Wu\nCopyright (c) 2023 Anthony Fu <https://github.com/antfu>'),
        source: 'https://github.com/shikijs/textmate-grammars-themes',
    },
    turtle: stardog,
    wolfram: { license: 'MIT' },
    yaml: textmate,
};

/**
 * What Windows' app has beside its crates. `webview2-com-sys` links Microsoft's own loader into the exe, and names only
 * its own license. The text is from Microsoft's package. Its version is left out, since the crate doesn't say it.
 *
 * The rest is what the installer and the uninstaller it leaves are made of: NSIS, and Tauri's plugin for it, with the
 * library that's written with. The versions are those Tauri's CLI downloads (`bundle/windows/nsis/mod.rs` in its
 * tauri-bundler), so a new CLI's are looked up again (`tests/licenses.test.ts`). NSIS is under Zlib only without its
 * LZMA compression, which `tauri.windows.conf.json` leaves out.
 */
export const WINDOWS: readonly Found[] = [
    {
        name: "Microsoft's WebView2 loader",
        source: 'https://www.nuget.org/packages/Microsoft.Web.WebView2',
        license: 'BSD-3-Clause',
        files: [{ name: 'LICENSE', text: text('webview2-loader') }],
    },
    {
        name: 'NSIS',
        version: '3.13',
        source: 'https://github.com/kichik/nsis',
        license: 'Zlib',
        files: [{ name: 'COPYING', text: text('nsis') }],
    },
    {
        name: 'nsis_tauri_utils',
        version: '0.6.1',
        source: 'https://github.com/tauri-apps/nsis-tauri-utils',
        license: 'MIT OR Apache-2.0',
        files: [{ name: 'LICENSE_MIT', text: text('nsis-tauri-utils') }],
    },
    {
        name: 'nsis-plugin',
        version: '0.1.2',
        source: 'https://github.com/idleberg/nsis-plugin',
        license: 'MIT OR Apache-2.0',
        files: [{ name: 'LICENSE-MIT', text: text('nsis-plugin') }],
    },
];

/** What's copied into Arkdo, or into a package, so that no list has it. */
export const OTHERS: readonly Found[] = [
    {
        name: 'Octicons',
        version: '19.43.0',
        source: 'https://github.com/primer/octicons',
        license: 'MIT',
        files: [{ name: 'LICENSE', text: text('octicons') }],
    },
    {
        // In @shikijs/themes.
        name: "GitHub's themes for Visual Studio Code",
        source: 'https://github.com/primer/github-vscode-theme',
        license: 'MIT',
        files: [{ name: 'LICENSE', text: text('github-vscode-theme') }],
    },
];
