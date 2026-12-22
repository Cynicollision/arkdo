<!--
    The search panel, in the sidebar's place (SRCH-2): what to search for and where, the total, and the results under
    their documents. Results come as they're found, and the foot shows while a search runs or after it stopped short.
    The results are one stop for Tab, and the arrow keys move in them, as in the tree (TREE-2.4).
-->
<script lang="ts">
    import { untrack } from 'svelte';
    import type { Folder } from './folder.svelte.ts';
    import { announce } from './announce.svelte.ts';
    import Icon from './Icon.svelte';
    import MenuButton from './MenuButton.svelte';
    import type { Search, SearchScope } from './search.svelte.ts';
    import SearchBox from './SearchBox.svelte';
    import SidebarFrame from './SidebarFrame.svelte';
    import { splitPath } from './tabs.ts';

    let {
        search,
        folder,
        width,
        onopen,
        onclose,
        onresize,
        onappmenu,
    }: {
        search: Search;
        folder: Folder | undefined;
        width: number;
        /** A result was chosen, by its document and its place among the document's. */
        onopen: (path: string, index: number) => void;
        /** The back arrow, or **Close** with no folder open. */
        onclose: () => void;
        onresize: (width: number) => void;
        /** Opens the app's menus, from the ☰ button the header starts with, where the window has no menu bar. */
        onappmenu?: (x: number, y: number) => void;
    } = $props();

    let input = $state<HTMLInputElement>();
    let list = $state<HTMLElement>();

    // Asked for, the box takes the focus with what's in it selected, as the find bar's does.
    $effect(() => {
        if (search.asked === 0) return;
        untrack(() => {
            input?.focus();
            input?.select();
        });
    });

    const scopes: { scope: SearchScope; label: string }[] = [
        { scope: 'folder', label: 'Folder' },
        { scope: 'open', label: 'Open documents' },
    ];

    /** What the panel's foot says of a search that stopped short. */
    const foot = $derived(
        search.ended === 'limit'
            ? 'Stopped at 10,000 results. There may be more.'
            : 'Search stopped. There may be more results.',
    );
    const number = (count: number) => count.toLocaleString('en-US');
    const some = (count: number, what: string) => `${number(count)} ${what}${count === 1 ? '' : 's'}`;
    const none = $derived(search.done && search.count === 0 && search.query.trim() !== '');
    const total = $derived(
        search.count > 0
            ? `${some(search.count, 'result')} in ${some(search.results.length, 'document')}`
            : none
              ? 'No results'
              : '',
    );

    /** What the search came to, once it's over, and what it was for: the same for another text is said again. */
    const outcome = $derived.by(() => {
        if (search.waiting || search.progress || search.query.trim() === '') return undefined;
        const short = search.ended === 'limit' || search.ended === 'stopped' ? ` ${foot}` : '';
        const text = total + (total !== '' && short !== '' ? '.' : '') + short;
        return text === ''
            ? undefined
            : { text, of: `${search.query} ${search.scope} ${search.matchCase} ${search.wholeWord}` };
    });
    let told = '';
    $effect(() => {
        // Cleared and typed again, the same is said again.
        if (search.query.trim() === '') told = '';
        if (!outcome || told === `${outcome.of} ${outcome.text}`) return;
        told = `${outcome.of} ${outcome.text}`;
        const { text } = outcome;
        untrack(() => announce(text.trim(), 'search'));
    });

    /** Each document with results: its name, and the folder it's in, from the open folder down or in full. */
    const groups = $derived(
        search.results.map(({ path, matches }) => {
            const relative = folder?.relativePath(path);
            const { name, folder: above } = splitPath(path);
            return {
                path,
                matches,
                name,
                above: relative === undefined ? above : relative.split('/').slice(0, -1).join('/'),
                expanded: !search.collapsed.has(path),
            };
        }),
    );

    /** A search this quick never shows the foot, so it doesn't come and go at every letter. */
    const QUICK = 300;
    let slow = $state(false);
    const searching = $derived(search.progress !== undefined);
    $effect(() => {
        if (!searching) return;
        const timer = setTimeout(() => (slow = true), QUICK);
        return () => {
            clearTimeout(timer);
            slow = false;
        };
    });

    /** The row Tab stops at, and the arrow keys move from: a document's, or one of its results. */
    interface Row {
        path: string;
        index?: number;
    }
    let focused = $state.raw<Row>();
    const same = (a: Row | undefined, b: Row) => a?.path === b.path && a.index === b.index;
    const tabStop = $derived.by((): Row | undefined => {
        const group = groups.find(({ path }) => path === focused?.path);
        if (!group || !focused) return groups[0] && { path: groups[0].path };
        if (focused.index === undefined) return focused;
        return group.expanded && focused.index < group.matches.length ? focused : { path: group.path };
    });

    function focusRow(row: Row): void {
        focused = row;
        const group = [...(list?.querySelectorAll<HTMLElement>('.group') ?? [])][
            groups.findIndex(({ path }) => path === row.path)
        ];
        const element = group?.querySelectorAll<HTMLElement>('.row')[row.index === undefined ? 0 : row.index + 1];
        element?.focus();
        element?.scrollIntoView({ block: 'nearest' });
    }

    function toggle(path: string): void {
        if (!search.collapsed.delete(path)) search.collapsed.add(path);
    }

    /** The row before or after one, or the same row at either end. */
    function beside(row: Row, by: 1 | -1): Row {
        const at = groups.findIndex(({ path }) => path === row.path);
        const last = (group: (typeof groups)[number] | undefined): Row | undefined =>
            group && (group.expanded ? { path: group.path, index: group.matches.length - 1 } : { path: group.path });
        const group = groups[at];
        const index = row.index ?? -1;
        if (by < 0) {
            if (index > 0) return { path: row.path, index: index - 1 };
            return (index === 0 ? { path: row.path } : last(groups[at - 1])) ?? row;
        }
        if (group?.expanded && index + 1 < group.matches.length) return { path: row.path, index: index + 1 };
        const after = groups[at + 1];
        return after ? { path: after.path } : row;
    }

    /** The results' keys, as the tree's. Enter and Space are the rows' own, as buttons. */
    function keydown(event: KeyboardEvent): void {
        const row = tabStop;
        if (!row || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        const collapsed = search.collapsed.has(row.path);
        const lastPath = groups.at(-1)?.path;
        switch (event.key) {
            case 'ArrowDown':
                focusRow(beside(row, 1));
                break;
            case 'ArrowUp':
                if (same(row, beside(row, -1))) input?.focus();
                else focusRow(beside(row, -1));
                break;
            case 'Home':
                if (groups[0]) focusRow({ path: groups[0].path });
                break;
            case 'End':
                if (lastPath !== undefined) {
                    const last = groups.at(-1);
                    focusRow(last?.expanded ? { path: lastPath, index: last.matches.length - 1 } : { path: lastPath });
                }
                break;
            case 'ArrowRight':
                if (row.index !== undefined) break;
                if (collapsed) toggle(row.path);
                else focusRow({ path: row.path, index: 0 });
                break;
            case 'ArrowLeft':
                if (row.index !== undefined) focusRow({ path: row.path });
                else if (!collapsed) toggle(row.path);
                break;
            default:
                return;
        }
        event.preventDefault();
    }

    /** The box's keys: ↓ goes to the results, and Enter searches without waiting for the typing to pause. */
    function boxKeydown(event: KeyboardEvent): void {
        if (event.isComposing || event.target !== input) return;
        if (event.key === 'Enter') search.again();
        else if (event.key === 'ArrowDown' && tabStop) focusRow(tabStop);
        else return;
        event.preventDefault();
    }
</script>

<SidebarFrame part="search" label="Search" {width} {onresize}>
    <header class="header" class:with-menu={onappmenu !== undefined}>
        {#if onappmenu}
            <MenuButton onopen={onappmenu} />
        {/if}
        {#if folder}
            <button
                tabindex="0"
                type="button"
                class="tool"
                aria-label="Back to the folder"
                title="Back to the folder (Esc)"
                onclick={onclose}
            >
                <Icon name="arrow-left" />
            </button>
        {/if}
        <span class="title">Search</span>
        {#if !folder}
            <button
                tabindex="0"
                type="button"
                class="tool"
                aria-label="Close Search"
                title="Close (Esc)"
                onclick={onclose}
            >
                <Icon name="x" />
            </button>
        {/if}
    </header>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="form" onkeydown={boxKeydown}>
        <SearchBox label="Search" searched={search} {none} onchange={(change) => search.change(change)} bind:input />
        {#if folder}
            <div class="scopes" role="radiogroup" aria-label="Search in">
                {#each scopes as { scope, label } (scope)}
                    <label class="scope" class:chosen={search.scope === scope}>
                        <input tabindex="0" type="radio" name="search-scope" value={scope} bind:group={search.scope} />
                        {label}
                    </label>
                {/each}
            </div>
        {/if}
        <p class="total">{total}</p>
    </div>
    <div class="results" role="tree" aria-label="Results" tabindex="-1" bind:this={list} onkeydown={keydown}>
        {#each groups as group (group.path)}
            <div class="group" role="none" style:--rows={group.expanded ? group.matches.length : 0}>
                <button
                    type="button"
                    class="row document"
                    role="treeitem"
                    aria-level="1"
                    aria-expanded={group.expanded}
                    aria-selected="false"
                    tabindex={tabStop && same(tabStop, { path: group.path }) ? 0 : -1}
                    aria-label={[group.name, group.above, some(group.matches.length, 'result')]
                        .filter((part) => part !== '')
                        .join(', ')}
                    title={group.path}
                    onclick={() => {
                        focusRow({ path: group.path });
                        toggle(group.path);
                    }}
                >
                    <span class="icon"><Icon name={group.expanded ? 'chevron-down' : 'chevron-right'} /></span>
                    <span class="name">{group.name}</span>
                    <span class="above">{group.above}</span>
                    <span class="count">{number(group.matches.length)}</span>
                </button>
                {#if group.expanded}
                    {#each group.matches as match, index (index)}
                        {@const opened =
                            search.opened !== undefined && same(search.opened, { path: group.path, index })}
                        <button
                            type="button"
                            class="row result"
                            class:active={opened}
                            role="treeitem"
                            aria-level="2"
                            aria-selected={opened}
                            tabindex={tabStop && same(tabStop, { path: group.path, index }) ? 0 : -1}
                            onclick={() => {
                                focusRow({ path: group.path, index });
                                onopen(group.path, index);
                            }}
                        >
                            <span class="text">{match.before}<mark>{match.text}</mark>{match.after}</span>
                        </button>
                    {/each}
                {/if}
            </div>
        {/each}
    </div>
    {#if search.progress && slow}
        <footer class="foot">
            <span class="spinner" aria-hidden="true"></span>
            <span class="what">
                Searching… {number(search.progress.searched)} of {number(search.progress.total)} files
            </span>
            <button tabindex="0" type="button" class="button" onclick={() => search.stop()}>Stop</button>
        </footer>
    {:else if !search.progress && (search.ended === 'stopped' || search.ended === 'limit')}
        <footer class="foot">
            <span class="what">
                {foot}
            </span>
            {#if search.ended === 'stopped'}
                <button tabindex="0" type="button" class="button" onclick={() => search.again()}>Search Again</button>
            {/if}
        </footer>
    {/if}
</SidebarFrame>

<style>
    .title {
        flex: 1;
        font-weight: 600;
    }

    .form {
        display: flex;
        flex: none;
        flex-direction: column;
        gap: 8px;
        padding: 2px 12px 8px;
    }

    .scopes {
        display: flex;
        padding: 2px;
        background: var(--ui-hover);
        border-radius: var(--radius);
    }

    .scope {
        flex: 1;
        padding: 2px 6px;
        overflow: hidden;
        font-size: var(--ui-small);
        line-height: 18px;
        text-align: center;
        text-overflow: ellipsis;
        white-space: nowrap;
        cursor: pointer;
        border-radius: 3px;
    }

    .scope.chosen {
        font-weight: 600;
        background: var(--ui-raised);
    }

    .scope:focus-within:has(:focus-visible) {
        outline: 2px solid var(--focus);
    }

    /* The system's own button isn't drawn, and still takes the focus and the arrow keys. */
    .scope input {
        position: absolute;
        opacity: 0;
        pointer-events: none;
    }

    .total {
        min-height: 16px;
        margin: 0;
        font-size: var(--ui-small);
        color: var(--ui-muted);
    }

    .results {
        flex: 1;
        min-height: 0;
        padding-bottom: 6px;
        overflow: auto;
    }

    /* A document out of view isn't laid out, so thousands of results stay quick. */
    .group {
        content-visibility: auto;
        contain-intrinsic-size: auto calc(var(--row-height) + var(--rows) * 40px);
    }

    .row {
        position: relative;
        display: flex;
        width: calc(100% - 12px);
        margin: 0 6px;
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

    .document {
        gap: 6px;
        align-items: center;
        height: var(--row-height);
        padding: 0 6px;
    }

    .icon {
        display: flex;
        color: var(--ui-muted);
    }

    .name {
        flex: 0 1 auto;
        overflow: hidden;
        font-weight: 600;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .above {
        flex: 1 1000 0;
        min-width: 0;
        overflow: hidden;
        font-size: var(--ui-small);
        color: var(--ui-muted);
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .count {
        flex: none;
        min-width: 10px;
        padding: 0 5px;
        font-size: 11px;
        font-variant-numeric: tabular-nums;
        line-height: 16px;
        color: var(--ui-fg);
        text-align: center;
        background: var(--ui-selected);
        border-radius: 8px;
    }

    .result {
        padding: 3px 6px 3px 28px;
    }

    .result.active {
        background: var(--ui-selected);
    }

    .result.active::before {
        position: absolute;
        top: 4px;
        bottom: 4px;
        left: 0;
        width: 3px;
        content: '';
        background: var(--accent);
        border-radius: 2px;
    }

    .text {
        display: -webkit-box;
        overflow: hidden;
        line-height: 17px;
        overflow-wrap: anywhere;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        line-clamp: 2;
    }

    mark {
        color: var(--match-fg);
        background: var(--match);
        border-radius: 2px;
    }
</style>
