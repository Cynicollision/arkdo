/**
 * Pure helpers for the tree (TREE-1): its order, and making it from the folder's documents. The documents are kept
 * flat, by their names from the folder down, and the tree is made from them, so a folder shows only when a document
 * is somewhere inside it (TREE-1.2), and goes with its last one (FILE-6.2).
 */
import type { Found } from './core.ts';
import { currentSystem, nameKey } from './tabs.ts';

/** A document in the tree, with its path relative to the open folder, in forward slashes (TREE-2.5). */
export interface TreeDocument {
    kind: 'document';
    name: string;
    path: string;
    relative: string;
    key: string;
}

/** A folder in the tree, with its folders and documents in the tree's order (TREE-1.4). */
export interface TreeFolder {
    kind: 'folder';
    name: string;
    path: string;
    relative: string;
    key: string;
    folders: TreeFolder[];
    documents: TreeDocument[];
}

/** A row of the tree as shown: a document, or a folder and whether it's expanded, at its depth. */
export type TreeRow = (TreeDocument | (Omit<TreeFolder, 'folders' | 'documents'> & { expanded: boolean })) & {
    depth: number;
};

/** Names in the tree's order: ignoring case, with numbers in numeric order, so `step-2` is before `step-10` (TREE-1.4). */
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function byName(a: { name: string }, b: { name: string }): number {
    return collator.compare(a.name, b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
}

/** A key for names from the folder down, compared as the tabs compare paths (FILE-1.4). Names never hold `/`. */
export function partsKey(parts: readonly string[], system = currentSystem()): string {
    return parts.map((part) => nameKey(part, system)).join('/');
}

/**
 * The path of the folder `depth` names down from the open folder, above a document there: the document's path with
 * its last names taken off, each with the separator before it, whichever one that is.
 */
function pathAbove(path: string, parts: readonly string[], depth: number): string {
    let above = path;
    for (const name of parts.slice(depth).reverse()) above = above.slice(0, above.length - name.length - 1);
    return above;
}

/** Every folder in the tree, by key, for **Expand All** (TREE-2.3). */
export function folderKeys(root: TreeFolder): string[] {
    const keys: string[] = [];
    const add = (folder: TreeFolder) => {
        for (const inner of folder.folders) {
            keys.push(inner.key);
            add(inner);
        }
    };
    add(root);
    return keys;
}

/** Every document in the tree, in the tree's order, for the folder's search (SRCH-2.4). */
export function documentsOf(root: TreeFolder): TreeDocument[] {
    return [...root.folders.flatMap(documentsOf), ...root.documents];
}

/** Makes the tree from the folder's documents. */
export function makeTree(documents: Iterable<Found>, system = currentSystem()): TreeFolder {
    const root: TreeFolder = { kind: 'folder', name: '', path: '', relative: '', key: '', folders: [], documents: [] };
    const folders = new Map<string, TreeFolder>([['', root]]);
    for (const { path, parts } of documents) {
        let parent = root;
        for (let depth = 1; depth < parts.length; depth++) {
            const key = partsKey(parts.slice(0, depth), system);
            let folder = folders.get(key);
            if (!folder) {
                folder = {
                    kind: 'folder',
                    name: parts[depth - 1] ?? '',
                    path: pathAbove(path, parts, depth),
                    relative: parts.slice(0, depth).join('/'),
                    key,
                    folders: [],
                    documents: [],
                };
                folders.set(key, folder);
                parent.folders.push(folder);
            }
            parent = folder;
        }
        parent.documents.push({
            kind: 'document',
            name: parts.at(-1) ?? '',
            path,
            relative: parts.join('/'),
            key: partsKey(parts, system),
        });
    }
    for (const folder of folders.values()) {
        folder.folders.sort(byName);
        folder.documents.sort(byName);
    }
    return root;
}

/** The tree's rows as shown: folders first, then documents, and inside each expanded folder its own (TREE-1.4). */
export function treeRows(root: TreeFolder, expanded: ReadonlySet<string>): TreeRow[] {
    const rows: TreeRow[] = [];
    const add = (folder: TreeFolder, depth: number) => {
        for (const inner of folder.folders) {
            const open = expanded.has(inner.key);
            const { name, path, relative, key } = inner;
            rows.push({ kind: 'folder', name, path, relative, key, expanded: open, depth });
            if (open) add(inner, depth + 1);
        }
        for (const document of folder.documents) rows.push({ ...document, depth });
    };
    add(root, 0);
    return rows;
}

/** A folder with no documents found yet. */
export const noDocuments: ReadonlyMap<string, Found> = new Map();

/** The folder's documents with these added, by {@link partsKey}. */
export function withAdded(
    documents: ReadonlyMap<string, Found>,
    added: readonly Found[],
    system = currentSystem(),
): ReadonlyMap<string, Found> {
    const next = new Map(documents);
    for (const document of added) next.set(partsKey(document.parts, system), document);
    return next;
}

/** The folder's documents without these paths, by their names from the folder down, and anything under them. */
export function withRemoved(
    documents: ReadonlyMap<string, Found>,
    removed: readonly string[][],
    system = currentSystem(),
): ReadonlyMap<string, Found> {
    const keys = removed.map((parts) => partsKey(parts, system));
    const next = new Map(documents);
    for (const key of documents.keys()) {
        if (keys.some((gone) => key === gone || key.startsWith(`${gone}/`))) next.delete(key);
    }
    return next;
}
