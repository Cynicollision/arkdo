/**
 * Runs around every test of the app. The fake core has paths treated as Windows' while it's installed
 * (`assumeSystem`), which mustn't carry over to a later test of the same file that doesn't install it.
 */
import { afterEach } from 'vitest';
import { assumeSystem } from './lib/tabs.ts';

afterEach(() => {
    assumeSystem(undefined);
});
