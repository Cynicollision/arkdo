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
        { kind: 'folder', name: 'Docs', key: 'docs', expanded: false, depth: 0 },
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
