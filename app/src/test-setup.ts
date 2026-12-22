/**
 * Runs around every test of the app. The fake core has paths treated as Windows' while it's installed
 * (`assumeSystem`), which mustn't carry over to a later test of the same file that doesn't install it.
 *
 * The page counts as in front, which a browser running several at once doesn't always say, so what a screen reader is
 * told is said at once (`announce`).
 */
import { afterEach, beforeEach, vi } from 'vitest';
import { assumeSystem } from './lib/tabs.ts';

beforeEach(() => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
});

afterEach(() => {
    vi.restoreAllMocks();
    assumeSystem(undefined);
});
