/**
 * What a Vite build needs to bundle `@arkdo/render`, for the app's config and the tests'.
 *
 * micromark decodes HTML entities with `decode-named-character-reference`, whose build for browsers uses `document`,
 * which a Web Worker doesn't have. Its plain build works everywhere, so every bundle of the renderer uses that one,
 * and the renderer behaves the same in the page and in a worker.
 */
import { createRequire } from 'node:module';
import { emptyGrammar, LEFT_OUT_GRAMMARS } from './src/grammars.ts';

const require = createRequire(import.meta.url);
export const renderAliases: Record<string, string> = {
    // Resolved here, in Node, it's the plain build.
    'decode-named-character-reference': require.resolve('decode-named-character-reference'),
};

/**
 * A Vite plugin that bundles an empty grammar in place of each grammar Arkdo leaves out, which Shiki and some of its
 * other grammars import. The render worker has plugins of its own, so a build gives it to both.
 */
export function leaveOutGrammars() {
    return {
        name: 'arkdo:leave-out-grammars',
        // Before any plugin that would read the file.
        enforce: 'pre' as const,
        load(id: string): string | undefined {
            const grammar = /@shikijs\/langs\/dist\/([^/?]+)\.mjs(?:\?.*)?$/.exec(id.replaceAll('\\', '/'))?.[1];
            if (grammar === undefined || !LEFT_OUT_GRAMMARS.has(grammar)) return undefined;
            return `export default ${JSON.stringify([emptyGrammar(grammar)])};`;
        },
    };
}
