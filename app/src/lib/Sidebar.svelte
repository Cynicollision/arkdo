<!--
    The sidebar (M01-design.md, Sidebar and tree): the folder's name, its tree of documents (TREE-1), and a foot
    while its walk runs or after it stopped short (FILE-5). Clicking a document opens it, and clicking a folder
    expands or collapses it (TREE-2.1, TREE-2.2). The active tab's document is highlighted, its folders expanded and
    its row scrolled into view (TREE-3).
-->
<script lang="ts">
    import Icon from './Icon.svelte';
    import type { Folder } from './folder.svelte.ts';

    let {
        folder,
        active,
        onopen,
        onstop,
        onrescan,
        onclose,
    }: {
        folder: Folder;
        /** The active tab's document, if one is open. */
        active: string | undefined;
        onopen: (path: string) => void;
        onstop: () => void;
        onrescan: () => void;
        onclose: () => void;
    } = $props();

    /** The active document's row, if the tree has it (TREE-3.2). */
    const activeKey = $derived(active === undefined ? undefined : folder.keyOf(active));

    let tree = $state<HTMLElement>();
    /**
     * The document last brought into view, in its folder, so the tree isn't expanded again every time the folder
     * changes. It's forgotten while the active document isn't in the tree, so coming back to it brings it into view.
     */
    let shown: { folder: typeof folder; key: string } | undefined;

    // When the active document changes, or the walk first finds it, or the folder is replaced, its folders expand
    // and its row scrolls into view, nearest edge first (TREE-3.1). After that the reader can collapse them.
    $effect(() => {
        const key = activeKey;
        if (key === undefined || active === undefined) {
            shown = undefined;
            return;
        }
        if (shown?.folder === folder && shown.key === key) return;
        shown = { folder, key };
        folder.expandTo(active);
        requestAnimationFrame(() => {
            tree?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
        });
    });

    const count = (documents: number) => documents.toLocaleString('en-US');
</script>

<aside class="sidebar" aria-label="Folder">
    <header class="header">
        <span class="name" title={folder.path}>{folder.name}</span>
    </header>
    {#if folder.gone}
        <div class="message">
            <p>This folder no longer exists</p>
            <button type="button" onclick={onclose}>Close Folder</button>
        </div>
    {:else if folder.empty && folder.scan.state === 'complete'}
        <p class="message">No Markdown files in this folder.</p>
    {:else}
        <div class="tree" role="tree" aria-label={folder.name} bind:this={tree}>
            {#each folder.rows as row (row.key)}
                {#if row.kind === 'folder'}
                    <button
                        type="button"
                        class="row"
                        role="treeitem"
                        aria-expanded={row.expanded}
                        aria-level={row.depth + 1}
                        aria-selected="false"
                        style:padding-left="{6 + row.depth * 14}px"
                        onclick={() => folder.toggle(row.key)}
                    >
                        <span class="icon"><Icon name={row.expanded ? 'chevron-down' : 'chevron-right'} /></span>
                        <span class="label">{row.name}</span>
                    </button>
                {:else}
                    <button
                        type="button"
                        class="row"
                        class:active={row.key === activeKey}
                        role="treeitem"
                        aria-level={row.depth + 1}
                        aria-selected={row.key === activeKey}
                        title={row.path}
                        style:padding-left="{6 + row.depth * 14}px"
                        onclick={() => onopen(row.path)}
                    >
                        <span class="icon"><Icon name="file" /></span>
                        <span class="label">{row.name}</span>
                    </button>
                {/if}
            {/each}
        </div>
    {/if}
    {#if !folder.gone && folder.scan.state !== 'complete'}
        <footer class="foot" role="status">
            {#if folder.scan.state === 'scanning'}
                <span class="spinner" aria-hidden="true"></span>
                <span class="what">Scanning… {count(folder.scan.documents)} files</span>
                <button type="button" onclick={onstop}>Stop</button>
            {:else}
                <span class="what">
                    {folder.scan.state === 'limit'
                        ? 'Stopped after 20,000 folders. The tree is incomplete.'
                        : `Scan stopped at ${count(folder.scan.documents)} files. The tree is incomplete.`}
                </span>
                <button type="button" onclick={onrescan}>Rescan</button>
            {/if}
        </footer>
    {/if}
</aside>

<style>
    .sidebar {
        display: flex;
        flex: none;
        flex-direction: column;
        width: var(--sidebar-width);
        min-height: 0;
        font-size: var(--ui-text);
        color: var(--ui-fg);
        background: var(--ui-sidebar);
        border-right: 1px solid var(--ui-border);
    }

    .header {
        display: flex;
        flex: none;
        align-items: center;
        height: 36px;
        padding: 0 12px;
    }

    .name {
        overflow: hidden;
        font-weight: 600;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .tree {
        flex: 1;
        min-height: 0;
        padding-bottom: 6px;
        overflow: auto;
    }

    .row {
        position: relative;
        display: flex;
        align-items: center;
        gap: 6px;
        width: calc(100% - 12px);
        height: var(--row-height);
        margin: 0 6px;
        padding-right: 6px;
        font: inherit;
        color: inherit;
        text-align: left;
        background: none;
        border: none;
        border-radius: var(--radius);
    }

    .row:hover {
        background: var(--ui-hover);
    }

    .row:focus-visible {
        outline: 2px solid var(--focus);
        outline-offset: -2px;
    }

    .row.active {
        background: var(--ui-selected);
    }

    .row.active::before {
        position: absolute;
        top: 4px;
        bottom: 4px;
        left: 0;
        width: 3px;
        content: '';
        background: var(--accent);
        border-radius: 2px;
    }

    .icon {
        display: flex;
        color: var(--ui-muted);
    }

    .label {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .message {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 8px;
        margin: 0;
        padding: 8px 12px;
        color: var(--ui-muted);
    }

    .message p {
        margin: 0;
    }

    .foot {
        display: flex;
        flex: none;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        padding: 6px 12px;
        font-size: var(--ui-small);
        color: var(--ui-muted);
        border-top: 1px solid var(--ui-border);
    }

    .what {
        flex: 1;
        min-width: 0;
    }

    button:not(.row) {
        height: 24px;
        padding: 0 10px;
        font: inherit;
        color: var(--ui-fg);
        background: var(--button);
        border: 1px solid var(--button-border);
        border-radius: var(--radius);
        white-space: nowrap;
    }

    button:not(.row):hover {
        background: var(--ui-hover);
    }

    button:not(.row):focus-visible {
        outline: 2px solid var(--focus);
        outline-offset: 2px;
    }

    .spinner {
        flex: none;
        width: 12px;
        height: 12px;
        border: 2px solid var(--ui-border);
        border-top-color: var(--accent);
        border-radius: 50%;
        animation: spin 0.8s linear infinite;
    }

    @media (prefers-reduced-motion: reduce) {
        .spinner {
            animation: none;
        }
    }

    @keyframes spin {
        to {
            transform: rotate(360deg);
        }
    }
</style>
