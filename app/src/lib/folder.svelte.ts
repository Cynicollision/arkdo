/**
 * The open folder (FILE-4): its documents as the core finds them, the tree they make (TREE-1, `tree.ts`), which of
 * its folders are expanded, and how its walk is going (FILE-5).
 */
import { SvelteSet } from 'svelte/reactivity';
import type { FolderChanged, FolderScan, Found, ScanEnd } from './core.ts';
import { currentSystem, namesOf, pathKey, type System } from './tabs.ts';
import { documentsOf, folderKeys, makeTree, noDocuments, partsKey, treeRows, withAdded, withRemoved } from './tree.ts';

/** How the walk is going: running, with how many documents found so far, or how it ended (FILE-5). */
export type ScanState = { state: 'scanning'; documents: number } | { state: ScanEnd; documents: number };

export class Folder {
    readonly path: string;
    readonly name: string;
    /** The opening the core's events about it carry. A new one each time it's walked from scratch. */
    id = 0;
    /** Its documents, by {@link partsKey}. */
    #documents = $state.raw<ReadonlyMap<string, Found>>(noDocuments);
    scan = $state<ScanState>({ state: 'scanning', documents: 0 });
    /** The folder itself was deleted or moved (FILE-6.5). */
    gone = $state(false);
    /** The system can't watch it, so it's checked every 2 seconds instead (FILE-6.6). */
    polling = $state(false);
    /** The core's watcher missed changes while the walk was going, so it's walked again once the walk is done. */
    missed = false;
    /**
     * What the watcher reported gone while the walk was going, by key. The walk hands over what it found in batches,
     * so a batch can hold a document deleted after it was found, which mustn't come back (FILE-6.2). One the watcher
     * reported added again since is in the tree already, as the watcher named it.
     */
    readonly #goneWhileWalking = new SvelteSet<string>();
    /** The folders expanded, by key. Every one starts collapsed (TREE-1.6). */
    readonly expanded = new SvelteSet<string>();
    readonly #system: System;

    tree = $derived.by(() => makeTree(this.#documents.values(), this.#system));
    rows = $derived(treeRows(this.tree, this.expanded));
    /** Whether the folder has no documents that the walk, so far, has found. */
    empty = $derived(this.#documents.size === 0);

    constructor(path: string, system = currentSystem()) {
        this.path = path;
        this.#system = system;
        this.name = namesOf(path, system).at(-1) ?? path;
    }

    /** Starts again from nothing, as a new opening numbered `id`, for a walk from scratch (TREE-2.7). */
    restart(id: number): void {
        this.id = id;
        this.#documents = noDocuments;
        this.scan = { state: 'scanning', documents: 0 };
        this.gone = false;
        this.missed = false;
        this.#goneWhileWalking.clear();
    }

    /** Takes in what the walk found, or how it ended. */
    scanned({ found, documents, end }: FolderScan): void {
        const fresh = found.filter((document) => !this.#goneSince(partsKey(document.parts, this.#system)));
        if (fresh.length > 0) this.#documents = withAdded(this.#documents, fresh, this.#system);
        this.scan = { state: end ?? 'scanning', documents };
        if (end !== null) this.#goneWhileWalking.clear();
    }

    /** Whether the watcher reported a document, or a folder above it, gone during the walk. */
    #goneSince(key: string): boolean {
        for (const gone of this.#goneWhileWalking) if (key === gone || key.startsWith(`${gone}/`)) return true;
        return false;
    }

    /** Takes in what changed in the folder: documents added, and paths removed with what was under them (FILE-6.2). */
    changed({ added, removed }: Pick<FolderChanged, 'added' | 'removed'>): void {
        if (added.length === 0 && removed.length === 0) return;
        if (this.scan.state === 'scanning')
            for (const parts of removed) this.#goneWhileWalking.add(partsKey(parts, this.#system));
        this.#documents = withAdded(withRemoved(this.#documents, removed, this.#system), added, this.#system);
    }

    /** The names from the folder down to a path inside it, or nothing for a path outside it. */
    partsOf(path: string): string[] | undefined {
        // Compared name by name, never by the length of a key: some names grow when their case is taken away (`İ`).
        // On Windows either separator may come between names, as the core and the tabs both take either.
        const system = this.#system;
        const root = namesOf(this.path, system);
        const names = namesOf(path, system);
        const leading = (text: string) =>
            text.length - text.replace(system === 'windows' ? /^[\\/]+/ : /^\/+/, '').length;
        if (names.length <= root.length || leading(path) !== leading(this.path)) return undefined;
        const inside = root.every((name, at) => pathKey(name, system) === pathKey(names[at] ?? '', system));
        return inside ? names.slice(root.length) : undefined;
    }

    /** Whether a path is inside the folder (APP-2.1, FILE-4.2). */
    contains(path: string): boolean {
        return this.partsOf(path) !== undefined;
    }

    /** Whether the tree has this document. */
    has(path: string): boolean {
        const parts = this.partsOf(path);
        return parts !== undefined && this.#documents.has(partsKey(parts, this.#system));
    }

    /** The key of a document's row, if the tree has it. */
    keyOf(path: string): string | undefined {
        const parts = this.partsOf(path);
        const key = parts && partsKey(parts, this.#system);
        return key !== undefined && this.#documents.has(key) ? key : undefined;
    }

    /** Its documents, in the tree's order, each as it was last found, which is anew each time it's saved (SRCH-2.7). */
    found(): Found[] {
        return documentsOf(this.tree).flatMap(({ key }) => this.#documents.get(key) ?? []);
    }

    /** Expands the folders above a document in the tree, so its row shows (TREE-3.1). */
    expandTo(path: string): void {
        const parts = this.partsOf(path);
        if (!parts) return;
        for (let depth = 1; depth < parts.length; depth++)
            this.expanded.add(partsKey(parts.slice(0, depth), this.#system));
    }

    /** A path inside the folder relative to it, in forward slashes (TREE-2.5, TAB-3.1, APP-2.3), if it's inside. */
    relativePath(path: string): string | undefined {
        return this.partsOf(path)?.join('/');
    }

    /**
     * Expands the folders a session saved, by key (HOME-3.4). A key is the folder's names joined with `/`, so it's
     * keyed again here: a session saved before the Mac's keys ignored case has them as the disk writes them.
     */
    expandSaved(keys: readonly string[]): void {
        for (const key of keys) this.expanded.add(partsKey(key.split('/'), this.#system));
    }

    /** **Expand All** (TREE-2.3). */
    expandAll(): void {
        for (const key of folderKeys(this.tree)) this.expanded.add(key);
    }

    /** **Collapse All** (TREE-2.3). */
    collapseAll(): void {
        this.expanded.clear();
    }

    /** Expands or collapses a folder (TREE-2.2). */
    toggle(key: string): void {
        if (this.expanded.has(key)) this.expanded.delete(key);
        else this.expanded.add(key);
    }
}
