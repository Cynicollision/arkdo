<!--
    The sidebar: the folder's name with one button for Collapse All or Expand All
    and a ⋯ menu (TREE-2.3, TREE-2.7), its tree of documents (TREE-1), and a foot while its walk runs or after it
    stopped short (FILE-5). Clicking a document opens it, and clicking a folder expands or collapses it (TREE-2.1, TREE-2.2). The
    tree is one stop for Tab, and the arrow keys move in it (TREE-2.4). The active tab's document is highlighted, its
    folders expanded and its row scrolled into view (TREE-3). `SidebarFrame` has its edge and what it shares with the
    search panel, which takes its place (SRCH-2.1).
-->
<script lang="ts">
    import { untrack } from 'svelte';
    import { announce } from './announce.svelte.ts';
    import Icon from './Icon.svelte';
    import MenuButton from './MenuButton.svelte';
    import type { Folder } from './folder.svelte.ts';
    import SidebarFrame from './SidebarFrame.svelte';
    import { isMac } from './shortcuts.ts';
    import type { TreeRow } from './tree.ts';

    let {
        folder,
        active,
        width,
        onopen,
        onstop,
        onrescan,
        onclose,
        onrowmenu,
        onfoldermenu,
        onappmenu,
        onresize,
        onsearch,
        hidden,
    }: {
        folder: Folder;
        /** The active tab's document, if one is open. */
        active: string | undefined;
        /** Its width, in pixels, as stored (TREE-2.6). */
        width: number;
        onopen: (path: string) => void;
        onstop: () => void;
        onrescan: () => void;
        onclose: () => void;
        /** A row was right-clicked (TREE-2.5). */
        onrowmenu: (row: TreeRow, event: MouseEvent) => void;
        /** The ⋯ button was clicked, with where its menu goes, in the window (TREE-2.7). */
        onfoldermenu: (x: number, y: number) => void;
        /** Opens the app's menus, from the ☰ button the header starts with, where the window has no menu bar. */
        onappmenu?: (x: number, y: number) => void;
        /** Its edge was dragged, or moved with the keyboard, to this width (TREE-2.6). */
        onresize: (width: number) => void;
        /** The magnifier was clicked, for **Search Folder…** (SRCH-2.1). */
        onsearch: () => void;
        /** The search panel is in its place. It's kept as it was left, to go back to. */
        hidden: boolean;
    } = $props();

    /** The active document's row, if the tree has it (TREE-3.2). */
    const activeKey = $derived(active === undefined ? undefined : folder.keyOf(active));

    const count = (documents: number) => documents.toLocaleString('en-US');
    /** What the foot says of a walk that stopped short (FILE-5). */
    const stopped = $derived(
        folder.scan.state === 'limit'
            ? 'Stopped after 20,000 folders. The tree is incomplete.'
            : `Scan stopped at ${count(folder.scan.documents)} files. The tree is incomplete.`,
    );

    /** A walk that takes longer than this says when it's done, in milliseconds. */
    const LONG_SCAN = 1000;
    let scanningSince: number | undefined;
    /** The folder that's being walked since then: another can be opened meanwhile. */
    let scanned: Folder | undefined;
    // A screen reader hears how the walk ended, not each count on the way.
    $effect(() => {
        const state = folder.gone ? undefined : folder.scan.state;
        const walked = folder;
        untrack(() => {
            if (scanned !== walked) scanningSince = undefined;
            scanned = walked;
            if (state === 'scanning') {
                scanningSince ??= performance.now();
                return;
            }
            const took = scanningSince === undefined ? 0 : performance.now() - scanningSince;
            scanningSince = undefined;
            if (state === 'complete' && took > LONG_SCAN)
                announce(`Scan finished, ${count(folder.scan.documents)} files`, 'scan');
            else if (state === 'limit' || state === 'stopped') announce(stopped, 'scan');
            else if (state === undefined) announce('This folder no longer exists', 'scan');
        });
    });

    let tree = $state<HTMLElement>();
    /**
     * The document last brought into view, in its folder, so the tree isn't expanded again every time the folder
     * changes. It's forgotten while the active document isn't in the tree, so coming back to it brings it into view.
     */
    let shown: { folder: typeof folder; key: string } | undefined;

    // When the active document changes, or the walk first finds it, or the folder is replaced, its folders expand
    // and its row scrolls into view, nearest edge first (TREE-3.1). After that the reader can collapse them.
    // Hidden behind the search panel, it waits until it shows again, and stays as it was left if the document is the same.
    $effect(() => {
        if (hidden) return;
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

    /** Whether a folder shown in the tree is expanded, so the header's button collapses them all, or else expands them all. */
    const anyExpanded = $derived(folder.rows.some((row) => row.kind === 'folder' && row.expanded));

    /**
     * The row Tab stops at, and the arrow keys move from (TREE-2.4): the one last moved to while it's still shown,
     * or else the active document's, or else the first.
     */
    let focusKey = $state<string>();
    const tabStop = $derived.by(() => {
        const rows = folder.rows;
        if (focusKey !== undefined && rows.some((row) => row.key === focusKey)) return focusKey;
        if (activeKey !== undefined && rows.some((row) => row.key === activeKey)) return activeKey;
        return rows[0]?.key;
    });

    /** Moves the focus to a row. Every row moved to is drawn already, so it's focused at once, before the next key. */
    function focusRow(key: string): void {
        focusKey = key;
        const row = tree?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
        row?.focus();
        row?.scrollIntoView({ block: 'nearest' });
    }

    /** What's been typed to jump to a row by its name's first letters, and when it's forgotten. */
    let typed = '';
    let typedTimer: ReturnType<typeof setTimeout> | undefined;
    const TYPED_FOR = 500;

    /** Goes to the next row, from the focused one on, whose name starts with what's been typed. */
    function jump(key: string, rows: readonly TreeRow[], at: number): void {
        clearTimeout(typedTimer);
        typedTimer = setTimeout(() => (typed = ''), TYPED_FOR);
        typed += key.toLowerCase();
        // A new search starts after the focused row, so typing the same letter again goes on to the next.
        const from = typed.length === 1 ? at + 1 : at;
        for (let step = 0; step < rows.length; step++) {
            const row = rows[(from + step) % rows.length];
            if (row?.name.normalize().toLowerCase().startsWith(typed)) {
                focusRow(row.key);
                return;
            }
        }
    }

    /** The tree's keys (TREE-2.4). Enter and Space are the rows' own, as buttons. */
    function keydown(event: KeyboardEvent): void {
        const rows = folder.rows;
        const at = rows.findIndex((row) => row.key === tabStop);
        const row = rows[at];
        if (!row || event.ctrlKey || event.metaKey || event.altKey) return;
        let to: TreeRow | undefined;
        switch (event.key) {
            case 'ArrowDown':
                to = rows[at + 1];
                break;
            case 'ArrowUp':
                to = rows[at - 1];
                break;
            case 'Home':
                to = rows[0];
                break;
            case 'End':
                to = rows.at(-1);
                break;
            case 'ArrowRight':
                if (row.kind !== 'folder') break;
                if (!row.expanded) folder.toggle(row.key);
                else if (rows[at + 1]?.depth === row.depth + 1) to = rows[at + 1];
                break;
            case 'ArrowLeft':
                if (row.kind === 'folder' && row.expanded) folder.toggle(row.key);
                else to = rows.slice(0, at).findLast((above) => above.depth === row.depth - 1);
                break;
            default:
                if (event.key.length === 1 && (event.key !== ' ' || typed !== '')) {
                    event.preventDefault();
                    jump(event.key, rows, at);
                }
                return;
        }
        event.preventDefault();
        if (to) focusRow(to.key);
    }

    function rowMenu(event: MouseEvent, row: TreeRow): void {
        event.preventDefault();
        focusKey = row.key;
        onrowmenu(row, event);
    }

    function folderMenu(event: MouseEvent): void {
        const { left, bottom } = (event.currentTarget as HTMLElement).getBoundingClientRect();
        onfoldermenu(left, bottom);
    }
</script>

<SidebarFrame part="tree" label="Folder" {width} {hidden} {onresize}>
    <header class="header" class:with-menu={onappmenu !== undefined}>
        {#if onappmenu}
            <MenuButton onopen={onappmenu} />
        {/if}
        <span class="name" title={folder.path}>{folder.name}</span>
        <button
            tabindex="0"
            type="button"
            class="tool"
            aria-label="Search Folder"
            title={`Search Folder (${isMac() ? '⇧⌘F' : 'Ctrl+Shift+F'})`}
            onclick={onsearch}
        >
            <Icon name="search" />
        </button>
        <button
            tabindex="0"
            type="button"
            class="tool"
            aria-label={anyExpanded ? 'Collapse All' : 'Expand All'}
            title={anyExpanded ? 'Collapse All' : 'Expand All'}
            onclick={() => (anyExpanded ? folder.collapseAll() : folder.expandAll())}
        >
            <Icon name={anyExpanded ? 'fold' : 'unfold'} />
        </button>
        <button
            tabindex="0"
            type="button"
            class="tool"
            aria-label="More"
            title="More"
            aria-haspopup="menu"
            onclick={folderMenu}
        >
            <Icon name="kebab-horizontal" />
        </button>
    </header>
    {#if folder.gone}
        <div class="message">
            <p>This folder no longer exists</p>
            <button tabindex="0" type="button" class="button" onclick={onclose}>Close Folder</button>
        </div>
    {:else if folder.empty && folder.scan.state === 'complete'}
        <p class="message">No Markdown files in this folder.</p>
    {:else}
        <div class="tree" role="tree" aria-label={folder.name} tabindex="-1" bind:this={tree} onkeydown={keydown}>
            {#each folder.rows as row (row.key)}
                {#if row.kind === 'folder'}
                    <button
                        type="button"
                        class="row"
                        role="treeitem"
                        aria-expanded={row.expanded}
                        aria-level={row.depth + 1}
                        aria-selected="false"
                        tabindex={row.key === tabStop ? 0 : -1}
                        data-key={row.key}
                        title={row.path}
                        style:padding-left="{6 + row.depth * 14}px"
                        onclick={() => {
                            focusKey = row.key;
                            folder.toggle(row.key);
                        }}
                        oncontextmenu={(event) => rowMenu(event, row)}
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
                        tabindex={row.key === tabStop ? 0 : -1}
                        data-key={row.key}
                        title={row.path}
                        style:padding-left="{6 + row.depth * 14}px"
                        onclick={() => {
                            focusKey = row.key;
                            onopen(row.path);
                        }}
                        oncontextmenu={(event) => rowMenu(event, row)}
                    >
                        <span class="icon"><Icon name="file" /></span>
                        <span class="label">{row.name}</span>
                    </button>
                {/if}
            {/each}
        </div>
    {/if}
    {#if !folder.gone && folder.scan.state !== 'complete'}
        <footer class="foot">
            {#if folder.scan.state === 'scanning'}
                <span class="spinner" aria-hidden="true"></span>
                <span class="what">Scanning… {count(folder.scan.documents)} files</span>
                <button tabindex="0" type="button" class="button" onclick={onstop}>Stop</button>
            {:else}
                <span class="what">
                    {stopped}
                </span>
                <button tabindex="0" type="button" class="button" onclick={onrescan}>Rescan</button>
            {/if}
        </footer>
    {/if}
</SidebarFrame>

<style>
    .name {
        flex: 1;
        min-width: 0;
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

    .tree:focus-visible,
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
</style>
