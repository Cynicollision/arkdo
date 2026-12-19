import { expect, test } from 'vitest';
import { candidate, matching, MOST, pieces } from './quick-open.ts';

/** The documents that match, best first, by their path in the folder. */
function found(paths: string[], typed: string): string[] {
    const candidates = paths.map((path) => candidate(`/repo/${path}`, path, 'mac'));
    return matching(candidates, typed, 'mac').map(({ candidate }) => candidate.text);
}

/** A match's text with the letters that matched in brackets. */
function marked(path: string, typed: string): string | undefined {
    const [match] = matching([candidate(`/repo/${path}`, path, 'mac')], typed, 'mac');
    return (
        match &&
        pieces(match, 0, path.length)
            .map(({ text, hit }) => (hit ? `[${text}]` : text))
            .join('')
    );
}

test('SRCH-3.1 a document matches when the letters typed are in its path in order, in any case', () => {
    expect(found(['docs/guide.md', 'README.md'], 'gde')).toEqual(['docs/guide.md']);
    expect(found(['docs/guide.md', 'README.md'], 'READ')).toEqual(['README.md']);
    expect(found(['docs/guide.md', 'README.md'], 'readme.mdx')).toEqual([]);
    expect(found(['docs/guide.md'], 'edi')).toEqual([]);
    expect(found(['docs/guide.md'], '  ')).toEqual([]);
});

test('SRCH-3.1 words match in any order, and a path can be typed', () => {
    const paths = ['docs/guide.md', 'other/guide.md'];
    expect(found(paths, 'guide docs')).toEqual(['docs/guide.md']);
    expect(found(paths, 'docs/gui')).toEqual(['docs/guide.md']);
});

test('SRCH-3.1 a name comes before a folder, a run before letters apart, and a word’s start before its middle', () => {
    expect(found(['guide/intro.md', 'docs/guide.md'], 'guide')).toEqual(['docs/guide.md', 'guide/intro.md']);
    expect(found(['a/general-index.md', 'a/gin.md'], 'gin')).toEqual(['a/gin.md', 'a/general-index.md']);
    expect(found(['a/replan.md', 'a/the-plan.md'], 'plan')).toEqual(['a/the-plan.md', 'a/replan.md']);
    expect(found(['a/quarto.md', 'a/quick-open.md'], 'qo')).toEqual(['a/quick-open.md', 'a/quarto.md']);
});

test('SRCH-3.1 of two that match as well, the shorter name comes first, then the shorter path', () => {
    expect(found(['a/b/README.md', 'a/readme-first.md', 'README.md'], 'readme')).toEqual([
        'README.md',
        'a/b/README.md',
        'a/readme-first.md',
    ]);
});

test('SRCH-3.1 the letters marked are the best way the text matches', () => {
    expect(marked('grid/ui/guide.md', 'guide')).toBe('grid/ui/[guide].md');
    expect(marked('docs/quickOpen.md', 'qo')).toBe('docs/[q]uick[O]pen.md');
    expect(marked('docs/guide.md', 'guide docs')).toBe('[docs]/[guide].md');
    expect(marked('docs/İstanbul.md', 'tan')).toBe('docs/İs[tan]bul.md');
});

test('SRCH-3.1 either separator matches on Windows, and an accent matches however the disk writes it', () => {
    const windows = candidate('C:\\loose\\notes.md', undefined, 'windows');
    expect(matching([windows], 'loose/no', 'windows')).toHaveLength(1);
    expect(matching([windows], 'loose\\no', 'windows')).toHaveLength(1);
    expect(windows.text.slice(windows.nameAt)).toBe('notes.md');
    expect(found(['cafe\u0301.md'], 'caf\u00e9')).toEqual(['caf\u00e9.md']);
});

test('SRCH-3.1 the best matches are listed, up to a limit, quickly in a very large folder', () => {
    const paths = Array.from({ length: 50_000 }, (_, at) => `packages/part-${at % 300}/docs/notes/chapter-${at}.md`);
    const candidates = [...paths, 'docs/target.md'].map((path) => candidate(`/repo/${path}`, path, 'mac'));
    const start = performance.now();
    const matches = matching(candidates, 'chapter', 'mac');
    const took = performance.now() - start;
    expect(matches).toHaveLength(MOST);
    expect(matching(candidates, 'target', 'mac')[0]?.candidate.text).toBe('docs/target.md');
    expect(took).toBeLessThan(5000);
});
