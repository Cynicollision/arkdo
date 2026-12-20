/**
 * The grammars of Shiki's that Arkdo leaves out, since it can't carry a license for them (VIEW-1.4, APP-6.2). Code in
 * these languages is plain, and `leaveOutGrammars` (`vite.ts`) keeps the grammars themselves out of a build.
 */
export const LEFT_OUT_GRAMMARS: ReadonlySet<string> = new Set([
    // Under the GPL, or the LGPL for AutoHotkey v2, which ask more of an app than a notice.
    'ada',
    'ahk2',
    'gnuplot',
    'nginx',
    'org',
    'racket',
    // With no license to be found, so with no permission to pass them on.
    'dax',
    'dream-maker',
    'glsl',
    'tcl',
]);

/**
 * An empty grammar in place of one left out. Shiki won't load a grammar without those it embeds, and C++'s embeds
 * GLSL's, for one.
 */
export function emptyGrammar(name: string) {
    return { name, scopeName: `source.${name}`, patterns: [], repository: {} };
}
