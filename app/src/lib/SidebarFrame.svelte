<!--
    What the sidebar is in, whether it shows the folder's tree or the search panel (SRCH-2.1): its width, its right edge,
    dragged to resize it (TREE-2.6), and the looks of the header, the foot and the buttons the two share.
-->
<script lang="ts">
    import type { Snippet } from 'svelte';
    import { SIDEBAR_MAX, SIDEBAR_MIN, sidebarWidth } from './settings.svelte.ts';
    import { mainPress } from './shortcuts.ts';

    let {
        label,
        width,
        hidden = false,
        onresize,
        children,
    }: {
        label: string;
        /** Its width, in pixels, as stored (TREE-2.6). */
        width: number;
        hidden?: boolean;
        /** Its edge was dragged, or moved with the keyboard, to this width (TREE-2.6). */
        onresize: (width: number) => void;
        children: Snippet;
    } = $props();

    /** The width while the edge is dragged, until it's let go. */
    let dragged = $state<number>();
    let dragFrom = { x: 0, width: 0 };
    const shownWidth = $derived(dragged ?? width);

    function edgeDown(event: PointerEvent): void {
        if (!mainPress(event)) return;
        event.preventDefault();
        // A narrow window may draw it narrower than its stored width, so the drag starts from the width drawn.
        const drawn = (event.currentTarget as HTMLElement).parentElement?.offsetWidth ?? width;
        dragFrom = { x: event.clientX, width: sidebarWidth(drawn) };
        dragged = dragFrom.width;
        // Capturing fails for a pointer that's already gone; the drag then ends at the next move's release.
        try {
            (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
        } catch {
            // The edge still follows the pointer while it's over it.
        }
    }

    function edgeMove(event: PointerEvent): void {
        if (dragged === undefined) return;
        dragged = sidebarWidth(dragFrom.width + event.clientX - dragFrom.x);
    }

    function edgeUp(): void {
        if (dragged === undefined) return;
        if (dragged !== width) onresize(dragged);
        dragged = undefined;
    }

    /** ← and → move the edge 10 pixels at a time. */
    const EDGE_STEP = 10;
    function edgeKey(event: KeyboardEvent): void {
        // Alt+← and Alt+→ are Back and Forward, so modified arrows are left to the app's shortcuts.
        if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        const step = event.key === 'ArrowLeft' ? -EDGE_STEP : event.key === 'ArrowRight' ? EDGE_STEP : 0;
        if (step === 0) return;
        event.preventDefault();
        const next = sidebarWidth(width + step);
        if (next !== width) onresize(next);
    }
</script>

<aside class="sidebar" aria-label={label} {hidden} style:width="{shownWidth}px">
    {@render children()}
    <!-- A focusable separator is a widget that ← and → move (WAI-ARIA's window splitter), which Svelte's check doesn't know. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
        class="edge"
        class:dragging={dragged !== undefined}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the sidebar"
        aria-valuemin={SIDEBAR_MIN}
        aria-valuemax={SIDEBAR_MAX}
        aria-valuenow={shownWidth}
        tabindex="0"
        onpointerdown={edgeDown}
        onpointermove={edgeMove}
        onpointerup={edgeUp}
        onpointercancel={edgeUp}
        onlostpointercapture={edgeUp}
        onkeydown={edgeKey}
    ></div>
</aside>

<style>
    .sidebar {
        position: relative;
        display: flex;
        flex: none;
        flex-direction: column;
        /* A window narrower than the stored width keeps room for the document area, and the edge in reach. */
        max-width: calc(100% - 240px);
        min-height: 0;
        font-size: var(--ui-text);
        color: var(--ui-fg);
        background: var(--ui-sidebar);
        border-right: 1px solid var(--ui-border);
    }

    .sidebar[hidden] {
        display: none;
    }

    .sidebar :global(.header) {
        display: flex;
        flex: none;
        align-items: center;
        gap: 2px;
        height: 36px;
        padding: 0 6px 0 12px;
    }

    .sidebar :global(.header.with-menu) {
        gap: 4px;
        padding-left: 6px;
    }

    .sidebar :global(.foot) {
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

    .sidebar :global(.what) {
        flex: 1;
        min-width: 0;
    }

    .sidebar :global(.tool) {
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: 26px;
        height: 26px;
        padding: 0;
        color: var(--ui-muted);
        background: none;
        border: none;
        border-radius: var(--radius);
    }

    .sidebar :global(.tool:hover) {
        color: var(--ui-fg);
        background: var(--ui-hover);
    }

    .sidebar :global(.tool:focus-visible) {
        outline: 2px solid var(--focus);
        outline-offset: -2px;
    }

    .sidebar :global(.button) {
        height: 24px;
        padding: 0 10px;
        font: inherit;
        color: var(--ui-fg);
        background: var(--button);
        border: 1px solid var(--button-border);
        border-radius: var(--radius);
        white-space: nowrap;
    }

    .sidebar :global(.button:hover) {
        background: var(--ui-hover);
    }

    .sidebar :global(.button:focus-visible) {
        outline: 2px solid var(--focus);
        outline-offset: 2px;
    }

    .sidebar :global(.spinner) {
        flex: none;
        width: 12px;
        height: 12px;
        border: 2px solid var(--ui-border);
        border-top-color: var(--accent);
        border-radius: 50%;
        animation: spin 0.8s linear infinite;
    }

    @media (prefers-reduced-motion: reduce) {
        .sidebar :global(.spinner) {
            animation: none;
        }
    }

    @keyframes spin {
        to {
            transform: rotate(360deg);
        }
    }

    /* The edge to drag: 6 px wide over the border, so it's easy to catch. */
    .edge {
        position: absolute;
        top: 0;
        right: -3px;
        bottom: 0;
        z-index: 1;
        box-sizing: border-box;
        width: 6px;
        padding: 0 2px;
        cursor: col-resize;
        touch-action: none;
        background-clip: content-box;
    }

    .edge:hover,
    .edge.dragging,
    .edge:focus-visible {
        background-color: var(--accent);
        outline: none;
    }
</style>
