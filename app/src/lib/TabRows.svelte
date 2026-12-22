<!--
    The tabs over the document: the pinned row, shown while a tab is pinned, and the row of the
    rest, shown while one isn't, which scrolls sideways, with ‹ and › at its ends while its tabs don't fit, and ends with ▾ (TAB-1, TAB-2). A
    tab is dragged within its row or to the other one with the pointer, since the window's file drop takes the
    webview's own drag and drop on Windows. A press on a tab leaves the keyboard where it was, so the arrow keys go on
    scrolling the document it shows.
-->
<script lang="ts">
    import { MediaQuery } from 'svelte/reactivity';
    import type { Folder } from './folder.svelte.ts';
    import Icon from './Icon.svelte';
    import { mainPress } from './shortcuts.ts';
    import { tabLabels, type TabLabel } from './tabs.ts';
    import type { Tab } from './window-state.svelte.ts';

    let {
        tabs,
        folder,
        active,
        onactivate,
        onclose,
        onmove,
        onmenu,
        onlist,
    }: {
        /** Every tab, the pinned ones first. */
        tabs: Tab[];
        /** The open folder, if one is: a tab outside it is marked (TAB-1.10). */
        folder: Folder | undefined;
        active: Tab | undefined;
        onactivate: (tab: Tab) => void;
        onclose: (tab: Tab) => void;
        /** A tab was dropped at `index` in the pinned row or the other (TAB-1.5, TAB-2.5). */
        onmove: (tab: Tab, pinned: boolean, index: number) => void;
        /** A tab was right-clicked, or its menu asked for from the keyboard (TAB-3). */
        onmenu: (tab: Tab, event: MouseEvent) => void;
        /** ▾ was pressed, to list the unpinned row's tabs under it at `x` and `y` in the window (TAB-1.8). */
        onlist: (x: number, y: number) => void;
    } = $props();

    const pinned = $derived(tabs.filter((tab) => tab.pinned));
    const unpinned = $derived(tabs.filter((tab) => !tab.pinned));
    const labels = $derived.by(() => {
        const all = tabLabels(
            tabs.map((tab) => tab.document.path),
            folder,
        );
        return new Map<Tab, TabLabel>(tabs.map((tab, index) => [tab, all[index] ?? { name: tab.document.name }]));
    });

    let pinnedRow = $state<HTMLElement>();
    let unpinnedRow = $state<HTMLElement>();
    /** The unpinned row's tabs with ‹ and › around them: the width the tabs have when ‹ and › aren't shown. */
    let strip = $state<HTMLElement>();

    /** A drag under way: the tab, where it started, and where it would drop once it has moved far enough. */
    let drag = $state<{ tab: Tab; x: number; y: number; moving: boolean; pinned?: boolean; index?: number }>();
    /** How far the pointer moves before a press becomes a drag, in pixels. */
    const DRAG_AFTER = 5;

    function pointerdown(event: PointerEvent, tab: Tab): void {
        // A middle click closes the tab (auxclick), and never starts the webview's scrolling.
        if (event.button === 1) event.preventDefault();
        if (!mainPress(event) || (event.target as Element).closest('.close')) return;
        onactivate(tab);
        drag = { tab, x: event.clientX, y: event.clientY, moving: false };
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    }

    function pointermove(event: PointerEvent): void {
        if (!drag) return;
        if (!drag.moving && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_AFTER) return;
        drag.moving = true;
        const target = dropTarget(event.clientX, event.clientY);
        drag.pinned = target?.pinned;
        drag.index = target?.index;
    }

    function pointerup(): void {
        const done = drag;
        drag = undefined;
        if (done?.moving && done.pinned !== undefined && done.index !== undefined) {
            onmove(done.tab, done.pinned, done.index);
        }
    }

    function inside(element: HTMLElement | undefined, x: number, y: number): boolean {
        const rect = element?.getBoundingClientRect();
        return !!rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    }

    /**
     * Where a tab dropped at `x` and `y` goes: which row, and its place among that row's other tabs, before the
     * first that it's left of on the same line, or above.
     */
    function dropTarget(x: number, y: number): { pinned: boolean; index: number } | undefined {
        const row = inside(pinnedRow, x, y) ? pinnedRow : inside(unpinnedRow, x, y) ? unpinnedRow : undefined;
        if (!row) return undefined;
        const others = [...row.querySelectorAll<HTMLElement>('[role="tab"]')].filter(
            (element) => !element.classList.contains('dragged'),
        );
        let index = 0;
        for (const element of others) {
            const rect = element.getBoundingClientRect();
            if (y < rect.top || (y <= rect.bottom && x < rect.left + rect.width / 2)) break;
            index++;
        }
        return { pinned: row === pinnedRow, index };
    }

    /** The tab a dragged tab would drop before in this row, or `end` for after the last. */
    function dropBefore(row: Tab[], isPinned: boolean): Tab | 'end' | undefined {
        if (!drag?.moving || drag.pinned !== isPinned || drag.index === undefined) return undefined;
        const others = row.filter((tab) => tab !== drag?.tab);
        return others[drag.index] ?? 'end';
    }

    const pinnedDrop = $derived(dropBefore(pinned, true));
    const unpinnedDrop = $derived(dropBefore(unpinned, false));

    function auxclick(event: MouseEvent, tab: Tab): void {
        if (event.button !== 1) return;
        event.preventDefault();
        // Pinned tabs close only from their menu or Ctrl+W (TAB-2.3).
        if (!tab.pinned) onclose(tab);
    }

    function contextmenu(event: MouseEvent, tab: Tab): void {
        event.preventDefault();
        onmenu(tab, event);
    }

    /**
     * ← and → move along the row, and Home and End to its ends, as in any tab list. Enter and Space show the tab
     * focused, which isn't the active one when the active one is in the other row. A key with a modifier is the
     * window's (Alt+← is Back, TAB-5.3).
     */
    function keydown(event: KeyboardEvent, row: Tab[], tab: Tab): void {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onactivate(tab);
            return;
        }
        const index = row.indexOf(tab);
        const to =
            event.key === 'ArrowRight'
                ? row[(index + 1) % row.length]
                : event.key === 'ArrowLeft'
                  ? row[(index - 1 + row.length) % row.length]
                  : event.key === 'Home'
                    ? row[0]
                    : event.key === 'End'
                      ? row.at(-1)
                      : undefined;
        if (!to) return;
        event.preventDefault();
        onactivate(to);
        const list = (event.currentTarget as HTMLElement).closest('[role="tablist"]');
        requestAnimationFrame(() => list?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
    }

    /** The wheel scrolls the row sideways (TAB-1.8). Ctrl + wheel is the window's, to zoom. */
    function wheel(event: WheelEvent): void {
        if (event.ctrlKey || event.metaKey || !unpinnedRow || event.deltaX !== 0) return;
        unpinnedRow.scrollLeft += event.deltaY;
    }

    /**
     * Whether the row's tabs don't fit, so ‹ and › show (TAB-1.8), and whether some are out of view to the left or the
     * right, so the last one in view fades out on that side and its button is on.
     */
    let overflowing = $state(false);
    let moreLeft = $state(false);
    let moreRight = $state(false);
    function measure(): void {
        if (!unpinnedRow || !strip) {
            overflowing = moreLeft = moreRight = false;
            return;
        }
        const { scrollLeft, clientWidth, scrollWidth } = unpinnedRow;
        const was = overflowing;
        // Measured against the width without ‹ and ›, so they go as soon as the tabs would fit without them.
        overflowing = scrollWidth > strip.clientWidth + 1;
        moreLeft = scrollLeft > 1;
        moreRight = scrollLeft + clientWidth < scrollWidth - 1;
        // ‹ and › coming or going changes the row's width, so the active tab is brought into view again once they have.
        if (overflowing !== was) requestAnimationFrame(showActive);
    }

    function showActive(): void {
        const row = active?.pinned ? pinnedRow : unpinnedRow;
        row?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    const reducedMotion = new MediaQuery('(prefers-reduced-motion: reduce)');

    /**
     * ‹ and › scroll the row by most of its width, so a tab cut off at the edge comes into view whole. It glides,
     * except under reduced motion (APP-9.3).
     */
    function scrollRow(direction: -1 | 1): void {
        unpinnedRow?.scrollBy({
            left: direction * unpinnedRow.clientWidth * 0.75,
            behavior: reducedMotion.current ? 'instant' : 'smooth',
        });
    }

    $effect(() => {
        if (!unpinnedRow || !strip) return;
        // A row that narrows, as when the sidebar shows, can leave the active tab out of view.
        const observer = new ResizeObserver(() => {
            measure();
            showActive();
        });
        observer.observe(unpinnedRow);
        observer.observe(strip);
        return () => observer.disconnect();
    });

    // A tab closed while it's dragged, by Ctrl+W say, ends the drag, so it's neither moved back nor left floating.
    $effect(() => {
        if (drag && !tabs.includes(drag.tab)) drag = undefined;
    });

    // The active tab is always in view (TAB-1.8), and the fade follows the row's tabs as they change.
    $effect(() => {
        void [active, unpinned, labels];
        showActive();
        measure();
    });

    function list(event: MouseEvent): void {
        const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
        onlist(rect.left, rect.bottom);
    }

    /** A tab's tooltip: its document's path (TAB-1.1), and what its marks say (TAB-1.9, TAB-1.10). */
    function tooltip(tab: Tab): string {
        const marks = [
            ...(tab.document.deleted ? ['deleted or moved'] : []),
            ...(labels.get(tab)?.outside ? ['outside the open folder'] : []),
        ];
        return marks.length > 0 ? `${tab.document.path} (${marks.join(', ')})` : tab.document.path;
    }

    /** A tab as a screen reader says it: its label, and its marks in words, without its Close button's (APP-9.2). */
    function spoken(tab: Tab): string {
        const { name, folder: above, outside } = labels.get(tab) ?? { name: tab.document.name };
        return [
            name,
            ...(above === undefined ? [] : [above]),
            ...(outside ? ['outside the open folder'] : []),
            ...(tab.document.deleted ? ['deleted or moved'] : []),
            ...(tab.pinned ? ['pinned'] : []),
        ].join(', ');
    }

    /** Which tab in a row takes the focus from the keyboard: the active one, or else the first. */
    function focusable(row: Tab[], tab: Tab): boolean {
        return row.includes(active as Tab) ? tab === active : tab === row[0];
    }
</script>

{#snippet label(tab: Tab)}
    {@const named = labels.get(tab)}
    {#if tab.document.deleted}
        <span class="deleted-icon"><Icon name="stop" /></span>
    {/if}
    <span class="name" class:deleted={tab.document.deleted}>{named?.name ?? tab.document.name}</span>
    {#if named?.folder !== undefined}
        {#if named.outside}
            <span class="outside"><Icon name="arrow-up-right" /></span>
            <span class="folder">{named.folder}</span>
        {:else}
            <span class="folder">· {named.folder}</span>
        {/if}
    {/if}
{/snippet}

{#snippet tabItem(tab: Tab, row: Tab[], drop: Tab | 'end' | undefined)}
    <div
        role="tab"
        class:pinned={tab.pinned}
        class:active={tab === active}
        class:dragged={drag?.moving && drag.tab === tab}
        class:drop-before={drop === tab}
        class:drop-after={drop === 'end' && tab === row.at(-1)}
        aria-selected={tab === active}
        aria-label={spoken(tab)}
        aria-controls={tab === active ? 'document-panel' : undefined}
        tabindex={focusable(row, tab) ? 0 : -1}
        title={tooltip(tab)}
        onmousedown={(event) => event.preventDefault()}
        onpointerdown={(event) => pointerdown(event, tab)}
        onpointermove={pointermove}
        onpointerup={pointerup}
        onpointercancel={() => (drag = undefined)}
        onauxclick={(event) => auxclick(event, tab)}
        oncontextmenu={(event) => contextmenu(event, tab)}
        onkeydown={(event) => keydown(event, row, tab)}
    >
        {#if tab.pinned}
            <span class="pin"><Icon name="pin" /></span>
        {/if}
        {@render label(tab)}
        {#if !tab.pinned}
            <button
                type="button"
                class="close"
                tabindex="-1"
                aria-label={`Close ${tab.document.name}`}
                title="Close"
                onclick={() => onclose(tab)}
            >
                <Icon name="x" />
            </button>
        {/if}
    </div>
{/snippet}

<div class="tabs" data-part="tabs">
    <!--
        While a tab is dragged with none pinned, an empty pinned row floats under the tab row to drop it in. It floats,
        rather than taking its place above, so the tab row never moves under the pointer.
    -->
    {#if pinned.length > 0 || drag?.moving}
        <div
            class="pinned-row"
            class:floating={pinned.length === 0}
            class:drop-here={pinned.length === 0 && pinnedDrop !== undefined}
            role="tablist"
            aria-label="Pinned tabs"
            bind:this={pinnedRow}
        >
            {#each pinned as tab (tab)}
                {@render tabItem(tab, pinned, pinnedDrop)}
            {:else}
                <span class="drop-hint">Drop here to pin</span>
            {/each}
        </div>
    {/if}
    <!-- With every tab pinned there's no tab row, but while one is dragged it floats there too, to unpin it. -->
    {#if unpinned.length > 0 || drag?.moving}
        <div
            class="tab-row"
            class:floating={unpinned.length === 0}
            class:drop-here={unpinned.length === 0 && unpinnedDrop !== undefined}
        >
            <div class="strip" bind:this={strip}>
                {#if overflowing}
                    <button
                        type="button"
                        class="icon-button scroll"
                        tabindex="-1"
                        aria-label="Scroll Tabs Left"
                        title="Scroll tabs left"
                        disabled={!moreLeft}
                        onclick={() => scrollRow(-1)}
                    >
                        <Icon name="chevron-left" />
                    </button>
                {/if}
                <div
                    class="scroller"
                    class:more-left={moreLeft}
                    class:more-right={moreRight}
                    role="tablist"
                    aria-label="Tabs"
                    tabindex="-1"
                    bind:this={unpinnedRow}
                    onwheel={wheel}
                    onscroll={measure}
                >
                    {#each unpinned as tab (tab)}
                        {@render tabItem(tab, unpinned, unpinnedDrop)}
                    {:else}
                        <span class="drop-hint">Drop here to unpin</span>
                    {/each}
                </div>
                {#if overflowing}
                    <button
                        type="button"
                        class="icon-button scroll"
                        tabindex="-1"
                        aria-label="Scroll Tabs Right"
                        title="Scroll tabs right"
                        disabled={!moreRight}
                        onclick={() => scrollRow(1)}
                    >
                        <Icon name="chevron-right" />
                    </button>
                {/if}
            </div>
            <button
                tabindex="0"
                type="button"
                class="icon-button list"
                aria-label="All tabs"
                title="All tabs"
                aria-haspopup="menu"
                disabled={unpinned.length === 0}
                onclick={list}
            >
                <Icon name="triangle-down" />
            </button>
        </div>
    {/if}
</div>

<style>
    .tabs {
        position: relative;
        flex: none;
        font-size: var(--ui-text);
        background: var(--ui-surface);
    }

    /* The pinned row wraps rather than scrolls, so every pinned tab is in view (TAB-2.4). */
    .pinned-row {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        min-height: 24px;
        padding: 5px 8px;
        border-bottom: 1px solid var(--ui-border);
    }

    .pinned-row.floating,
    .tab-row.floating {
        position: absolute;
        top: 100%;
        right: 0;
        left: 0;
        z-index: 1;
        background: var(--ui-surface);
    }

    .pinned-row.drop-here,
    .tab-row.drop-here {
        outline: 2px dashed var(--accent);
        outline-offset: -3px;
    }

    .drop-hint {
        align-self: center;
        color: var(--ui-muted);
    }

    /* As far in as the pinned row's. */
    .tab-row .drop-hint {
        padding-left: 4px;
    }

    .tab-row {
        display: flex;
        align-items: flex-end;
        height: calc(var(--tab-row-height) + 1px);
        /* The line below the row is drawn behind the tabs, so the active one covers it. A border would be outside the
           part that scrolls, which cuts off what reaches past it. */
        box-shadow: inset 0 -1px var(--ui-border);
    }

    .strip {
        display: flex;
        flex: 1;
        align-items: flex-end;
        min-width: 0;
        height: 100%;
    }

    .scroller {
        display: flex;
        flex: 1;
        align-items: flex-end;
        gap: 2px;
        min-width: 0;
        height: 100%;
        padding: 0 4px;
        overflow-x: auto;
        scrollbar-width: none;
        /* A tab brought into view keeps the row's padding beside it, so at either end the row is scrolled all the way. */
        scroll-padding-inline: 4px;
    }

    /* The last tab in view fades out at the row's edge when there are more that way. */
    .scroller.more-right {
        mask-image: linear-gradient(to right, black calc(100% - 32px), transparent);
    }

    .scroller.more-left {
        mask-image: linear-gradient(to left, black calc(100% - 32px), transparent);
    }

    .scroller.more-left.more-right {
        mask-image: linear-gradient(to right, transparent, black 32px, black calc(100% - 32px), transparent);
    }

    [role='tab'] {
        position: relative;
        display: flex;
        flex: none;
        align-items: center;
        gap: 6px;
        max-width: 220px;
        box-sizing: border-box;
        overflow: hidden;
        color: var(--ui-muted);
        white-space: nowrap;
    }

    [role='tab']:not(.pinned) {
        height: 30px;
        padding: 0 6px 0 12px;
        margin-bottom: 1px;
        border: 1px solid transparent;
        border-bottom: none;
        border-radius: var(--radius-tab) var(--radius-tab) 0 0;
    }

    /* The active tab joins the document below it. */
    [role='tab']:not(.pinned).active {
        color: var(--ui-fg);
        background: var(--doc-bg);
        border-color: var(--ui-border);
        height: 31px;
        margin-bottom: 0;
    }

    [role='tab'].pinned {
        height: 24px;
        padding: 0 8px;
        border: 1px solid transparent;
        border-radius: var(--radius);
    }

    [role='tab'].pinned.active {
        color: var(--ui-fg);
        background: var(--ui-raised);
        border-color: var(--ui-border);
    }

    .pin {
        display: flex;
        color: var(--ui-muted);
    }

    .active .pin {
        color: var(--accent);
    }

    [role='tab']:hover:not(.active) {
        background: var(--ui-hover);
    }

    [role='tab']:focus-visible {
        outline: 2px solid var(--focus);
        outline-offset: -2px;
    }

    [role='tab'].dragged {
        opacity: 0.5;
    }

    .drop-before {
        box-shadow: -3px 0 0 -1px var(--accent);
    }

    .drop-after {
        box-shadow: 3px 0 0 -1px var(--accent);
    }

    .name {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    /* A deleted or moved file's tab (TAB-1.9). */
    .name.deleted {
        font-style: italic;
        text-decoration: line-through;
    }

    .deleted-icon {
        display: flex;
        color: var(--alert-caution);
    }

    /* A document outside the open folder has an arrow where the folder's dot would be (TAB-1.10). */
    .outside {
        display: flex;
        flex: none;
        color: var(--ui-muted);
    }

    /* The name and the folder both cut short to fit the tab, the folder first. */
    .folder {
        flex: 0 1000 auto;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        color: var(--ui-muted);
    }

    /* The × shows on the active tab and on hover (TAB-1.6). */
    .close {
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: 20px;
        height: 20px;
        padding: 0;
        color: inherit;
        background: none;
        border: none;
        border-radius: var(--radius);
        visibility: hidden;
    }

    [role='tab']:hover .close,
    .active .close {
        visibility: visible;
    }

    .close:hover {
        background: var(--ui-hover);
    }

    /* ‹ and › stand at the scrolling part's ends while the tabs don't fit, and ▾ ends the row (TAB-1.8). */
    .icon-button {
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        align-self: center;
        width: 26px;
        height: 26px;
        padding: 0;
        color: var(--ui-muted);
        background: none;
        border: none;
        border-radius: var(--radius);
    }

    .scroll {
        width: 20px;
    }

    .scroll:first-child {
        margin-left: 4px;
    }

    .list {
        margin: 0 4px;
    }

    .icon-button:hover:not(:disabled) {
        background: var(--ui-hover);
    }

    .icon-button:disabled {
        color: var(--ui-faint);
    }

    .icon-button:focus-visible {
        outline: 2px solid var(--focus);
        outline-offset: 2px;
    }
</style>
