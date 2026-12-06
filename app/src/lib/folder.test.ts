import { expect, test } from 'vitest';
import type { Found } from './core.ts';
import { Folder } from './folder.svelte.ts';
import { makeTree, treeRows, withAdded, withRemoved } from './tree.ts';

const root = 'C:\\repo';
const found = (...parts: string[]): Found => ({ path: `${root}\\${parts.join('\\')}`, parts });

test('TREE-1.2 the tree has only the folders that hold a document at some depth', () => {
    const tree = makeTree([found('docs', 'deep', 'a.md'), found('README.md')], true);
    expect(tree.folders.map((folder) => folder.name)).toEqual(['docs']);
    expect(tree.folders[0]?.folders.map((folder) => folder.name)).toEqual(['deep']);
    expect(tree.documents.map((document) => document.name)).toEqual(['README.md']);
});

test('TREE-1.4 folders come first, then files, by name ignoring case and with numbers in order', () => {
    const tree = makeTree(
        [found('step-10.md'), found('Zeta', 'a.md'), found('alpha', 'a.md'), found('step-2.md'), found('B.md')],
        true,
    );
    const rows = treeRows(tree, new Set()).map((row) => row.name);
    expect(rows).toEqual(['alpha', 'Zeta', 'B.md', 'step-2.md', 'step-10.md']);
});

test('TREE-1.5 and TREE-1.6 names show as on disk, and folders start collapsed', () => {
    const tree = makeTree([found('Docs', 'Notes.MD')], true);
    expect(treeRows(tree, new Set())).toEqual([
        {
            kind: 'folder',
            name: 'Docs',
            path: `${root}\\Docs`,
            relative: 'Docs',
            key: 'docs',
            expanded: false,
            depth: 0,
        },
    ]);
    expect(treeRows(tree, new Set(['docs'])).map((row) => `${row.depth} ${row.name}`)).toEqual([
        '0 Docs',
        '1 Notes.MD',
    ]);
});

test('FILE-6.2 removing a folder removes the documents under it, and a folder goes with its last document', () => {
    let documents = withAdded(new Map(), [found('docs', 'a.md'), found('docs', 'b', 'c.md'), found('docsy.md')], true);
    documents = withRemoved(documents, [['Docs', 'b']], true);
    expect([...documents.keys()]).toEqual(['docs/a.md', 'docsy.md']);
    documents = withRemoved(documents, [['docs', 'a.md']], true);
    expect(makeTree(documents.values(), true).folders).toEqual([]);
});

test('APP-2.1 a path is in the folder with either separator, and only under it', () => {
    const folder = new Folder('C:\\Repo\\', true);
    expect(folder.name).toBe('Repo');
    expect(folder.partsOf('c:\\repo\\docs\\a.md')).toEqual(['docs', 'a.md']);
    expect(folder.partsOf('C:/Repo/docs/a.md')).toEqual(['docs', 'a.md']);
    expect(folder.contains('C:\\Repository\\a.md')).toBe(false);
    expect(folder.contains('C:\\Repo')).toBe(false);
    expect(new Folder('/home/me/repo', false).contains('/home/me/Repo/a.md')).toBe(false);
});

test('TREE-3.1 the folders above a document expand, so its row shows', () => {
    const folder = new Folder(root, true);
    folder.scanned({ id: 0, found: [found('docs', 'deep', 'a.md')], documents: 1, end: 'complete' });
    folder.expandTo(`${root}\\docs\\deep\\a.md`);
    expect(folder.rows.map((row) => row.name)).toEqual(['docs', 'deep', 'a.md']);
    expect(folder.keyOf(`${root}\\DOCS\\deep\\A.md`)).toBe('docs/deep/a.md');
    expect(folder.keyOf(`${root}\\docs\\other.md`)).toBeUndefined();
});

test('TREE-2.3 Expand All expands every folder, and Collapse All collapses them', () => {
    const folder = new Folder(root, true);
    const documents = [found('docs', 'deep', 'a.md'), found('notes', 'b.md'), found('c.md')];
    folder.scanned({ id: 0, found: documents, documents: 3, end: 'complete' });
    folder.expandAll();
    expect(folder.rows.map((row) => row.name)).toEqual(['docs', 'deep', 'a.md', 'notes', 'b.md', 'c.md']);
    folder.collapseAll();
    expect(folder.rows.map((row) => row.name)).toEqual(['docs', 'notes', 'c.md']);
});

test('TREE-2.5 a row has its path, and its path relative to the folder in forward slashes', () => {
    const folder = new Folder(root, true);
    folder.scanned({ id: 0, found: [found('Docs', 'Deep', 'a.md')], documents: 1, end: 'complete' });
    folder.expandAll();
    expect(folder.rows.map(({ path, relative }) => [path, relative])).toEqual([
        [`${root}\\Docs`, 'Docs'],
        [`${root}\\Docs\\Deep`, 'Docs/Deep'],
        [`${root}\\Docs\\Deep\\a.md`, 'Docs/Deep/a.md'],
    ]);
    expect(folder.relativePath('c:\\REPO\\Docs\\Deep\\a.md')).toBe('Docs/Deep/a.md');
    expect(folder.relativePath('C:\\elsewhere\\a.md')).toBeUndefined();
    const unix = new Folder('/home/me/repo', false);
    unix.scanned({
        id: 0,
        found: [{ path: '/home/me/repo/docs/a.md', parts: ['docs', 'a.md'] }],
        documents: 1,
        end: 'complete',
    });
    expect(unix.rows[0]?.path).toBe('/home/me/repo/docs');
});

test('FILE-6.2 a document deleted during the walk doesn’t come back with a later batch', () => {
    const folder = new Folder(root, true);
    folder.scanned({ id: 0, found: [found('a.md')], documents: 1, end: null });
    // Deleted after the walk found them, and reported before the batch that holds them.
    folder.changed({ added: [], removed: [['b.md'], ['Docs'], ['back.md']] });
    // Renamed in case meanwhile, which the watcher's name wins over the walk's.
    folder.changed({ added: [found('Back.md')], removed: [] });
    folder.scanned({
        id: 0,
        found: [found('b.md'), found('docs', 'c.md'), found('back.md'), found('d.md')],
        documents: 5,
        end: null,
    });
    expect(folder.rows.map((row) => row.name)).toEqual(['a.md', 'Back.md', 'd.md']);
    // Once the walk is done, a document reported again is a new one.
    folder.scanned({ id: 0, found: [], documents: 5, end: 'complete' });
    folder.changed({ added: [found('b.md')], removed: [] });
    expect(folder.rows.map((row) => row.name)).toEqual(['a.md', 'b.md', 'Back.md', 'd.md']);
});
