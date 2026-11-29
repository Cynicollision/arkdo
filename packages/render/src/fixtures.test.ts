/**
 * The fixture set (VIEW-1.9): each `fixtures/*.md` beside the HTML Arkdo renders for it, in `fixtures/*.html`.
 * Each expected file was checked by eye against GitHub's rendering of the same Markdown when it was written, and a
 * difference kept on purpose is listed under Known gaps in docs/requirements/view.md.
 *
 * After a change to the renderer, `npx vitest run --project render-node -u` rewrites the expected files. Read the
 * diff before committing it: every change there is a change to how documents render.
 */
import { describe, expect, test } from 'vitest';
import { render } from './index.ts';

const fixtures = import.meta.glob<string>('../fixtures/*.md', { query: '?raw', import: 'default', eager: true });

describe('VIEW-1.9 fixtures', () => {
    test('there are fixtures', () => {
        expect(Object.keys(fixtures).length).toBeGreaterThan(0);
    });

    for (const [path, source] of Object.entries(fixtures)) {
        const name = path.replace(/^.*\//, '');
        test(`${name} renders as expected`, async () => {
            // Fixtures are checked out with LF endings (.gitattributes), so the output is the same everywhere.
            await expect((await render(source)).html + '\n').toMatchFileSnapshot(path.replace(/\.md$/, '.html'));
        });
    }
});
