import { defineConfig } from 'vitest/config';

// The tests of the built Windows app (docs/05-testing.md, End to end), apart from `npm test`'s, since they need its
// release build and run only in CI.
export default defineConfig({
    test: {
        name: 'built app',
        include: ['tests/app/**/*.test.ts'],
        environment: 'node',
        // Only one Arkdo runs at a time, and a second hands over to it (FILE-1.2).
        fileParallelism: false,
        testTimeout: 120_000,
        hookTimeout: 120_000,
    },
});
