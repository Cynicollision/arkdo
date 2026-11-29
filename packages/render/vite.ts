/**
 * What a Vite build needs to bundle `@arkdo/render`, for the app's config and the tests'.
 *
 * micromark decodes HTML entities with `decode-named-character-reference`, whose build for browsers uses `document`,
 * which a Web Worker doesn't have. Its plain build works everywhere, so every bundle of the renderer uses that one,
 * and the renderer behaves the same in the page and in a worker.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const renderAliases: Record<string, string> = {
    // Resolved here, in Node, it's the plain build.
    'decode-named-character-reference': require.resolve('decode-named-character-reference'),
};
