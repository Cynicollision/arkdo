/**
 * The repository's own checks look only at its own files. Agents make throwaway checkouts of it under `.claude/`
 * (`.claude/worktrees/…`), whose copies of the code would otherwise be formatted, linted and reported as this one's.
 */
import { ESLint } from 'eslint';
import * as prettier from 'prettier';
import { expect, test } from 'vitest';

const inCheckout = ['.claude/worktrees/some-task/app/src/App.svelte', '.claude/worktrees/some-task/README.md'];
const own = 'app/src/main.ts';

test('Prettier leaves .claude alone', async () => {
    // The CLI reads both files; the API reads only what it's given.
    const ignorePath = ['.gitignore', '.prettierignore'];
    for (const file of inCheckout) expect((await prettier.getFileInfo(file, { ignorePath })).ignored, file).toBe(true);
    expect((await prettier.getFileInfo(own, { ignorePath })).ignored).toBe(false);
});

test('ESLint leaves .claude alone', async () => {
    const eslint = new ESLint();
    for (const file of inCheckout) expect(await eslint.isPathIgnored(file), file).toBe(true);
    expect(await eslint.isPathIgnored(own)).toBe(false);
    // Loading ESLint's configuration, with its TypeScript and Svelte plugins, takes a few seconds, and far longer on a
    // busy machine.
}, 120_000);
