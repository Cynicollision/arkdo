<!--
    What a panel beside the document is in: the sidebar at the window's left, whether it shows the folder's tree or the
    search panel (SRCH-2.1), and the outline at the document's right (VIEW-8). It has the panel's width, its inner
    edge, dragged to resize it (TREE-2.6, VIEW-8.5), and the looks of the header, the foot and the buttons they share.
-->
<script lang="ts">
    import type { Snippet } from 'svelte';
    import type { Part } from './focus.ts';
    import { SIDEBAR_MAX, SIDEBAR_MIN } from './settings.svelte.ts';
    import { mainPress } from './shortcuts.ts';

    let {
        part,
        label,
        width,
        hidden = false,
        side = 'left',
        min = SIDEBAR_MIN,
        max = SIDEBAR_MAX,
        edgeLabel = 'Resize the sidebar',
        onresize,
        children,
    }: {
        /** Which part of the window it is, for the keyboard (APP-3.7). */
        part: Part;
        label: string;
        /** Its width, in pixels, as stored (TREE-2.6). */
        width: number;
        hidden?: boolean;
        /** The side of the window it's on, its edge being on the other. */
        side?: 'left' | 'right';
        /** Its width's limits, in pixels. */
        min?: number;
        max?: number;
        edgeLabel?: string;
        /** Its edge was dragged, or moved with the keyboard, to this width (TREE-2.6). */
        onresize: (width: number) => void;
        children: Snippet;
    } = $props();

    /** A width in whole pixels, within its limits. */
    const limited = (to: number) => Math.min(max, Math.max(min, Math.round(to)));
    /** Which way the edge widens it: to the right for the sidebar, to the left for a panel at the right. */
    const outward = $derived(side === 'left' ? 1 : -1);

    /** The width while the edge is dragged, until it's let go. */
    let dragged = $state<number>();
    let dragFrom = { x: 0, width: 0 };
    const shownWidth = $derived(dragged ?? width);

    /** The width drawn, without the border, which a narrow window can make less than the stored one, and than `min`. */
    function drawnWidth(edge: EventTarget | null): number {
        return (edge as HTMLElement | null)?.parentElement?.clientWidth ?? width;
    }

    function edgeDown(event: PointerEvent): void {
        if (!mainPress(event)) return;
        event.preventDefault();
        dragFrom = { x: event.clientX, width: drawnWidth(event.currentTarget) };
        dragged = limited(dragFrom.width);
        // Capturing fails for a pointer that's already gone; the drag then ends at the next move's release.
        try {
            (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
        } catch {
            // The edge still follows the pointer while it's over it.
        }
    }

    function edgeMove(event: PointerEvent): void {
        if (dragged === undefined) return;
        dragged = limited(dragFrom.width + (event.clientX - dragFrom.x) * outward);
    }

    function edgeUp(): void {
        if (dragged === undefined) return;
        // Let go of where it was pressed, a panel held back by a narrow window keeps its stored width too.
        if (dragged !== limited(dragFrom.width)) onresize(dragged);
        dragged = undefined;
    }

    /** ← and → move the edge 10 pixels at a time, from where it's drawn. */
    const EDGE_STEP = 10;
    function edgeKey(event: KeyboardEvent): void {
        // Alt+← and Alt+→ are Back and Forward, so modified arrows are left to the app's shortcuts.
        if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        const step = event.key === 'ArrowLeft' ? -EDGE_STEP : event.key === 'ArrowRight' ? EDGE_STEP : 0;
        if (step === 0) return;
        event.preventDefault();
        const drawn = drawnWidth(event.currentTarget);
        const next = limited(drawn + step * outward);
        // Held back by a narrow window it can't be drawn wider, nor narrower than its least, and its stored width is
        // kept for a wider one.
        if (step * outward > 0 ? drawn < width : next >= drawn) return;
        if (next !== width) onresize(next);
    }
</script>

<aside
    class={['panel', side === 'left' ? 'sidebar' : 'outline']}
    data-part={part}
    aria-label={label}
    {hidden}
    style:width="{shownWidth}px"
>
    {@render children()}
    <!-- A focusable separator is a widget that ← and → move (WAI-ARIA's window splitter), which Svelte's check doesn't know. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
        class="edge"
        class:dragging={dragged !== undefined}
        role="separator"
        aria-orientation="vertical"
        aria-label={edgeLabel}
        aria-valuemin={min}
        aria-valuemax={max}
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
    .panel {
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
    }

    .sidebar {
        border-right: 1px solid var(--ui-border);
    }

    .outline {
        border-left: 1px solid var(--ui-border);
    }

    .panel[hidden] {
        display: none;
    }

    .panel :global(.header) {
        display: flex;
        flex: none;
        align-items: center;
        gap: 2px;
        height: 36px;
        padding: 0 6px 0 12px;
    }

    .panel :global(.header.with-menu) {
        gap: 4px;
        padding-left: 6px;
    }

    .panel :global(.foot) {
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

    .panel :global(.what) {
        flex: 1;
        min-width: 0;
    }

    .panel :global(.tool) {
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

    .panel :global(.tool:hover) {
        color: var(--ui-fg);
        background: var(--ui-hover);
    }

    .panel :global(.tool:focus-visible) {
        outline: 2px solid var(--focus);
        outline-offset: -2px;
    }

    .panel :global(.button) {
        height: 24px;
        padding: 0 10px;
        font: inherit;
        color: var(--ui-fg);
        background: var(--button);
        border: 1px solid var(--button-border);
        border-radius: var(--radius);
        white-space: nowrap;
    }

    .panel :global(.button:hover) {
        background: var(--ui-hover);
    }

    .panel :global(.button:focus-visible) {
        outline: 2px solid var(--focus);
        outline-offset: 2px;
    }

    .panel :global(.spinner) {
        flex: none;
        width: 12px;
        height: 12px;
        border: 2px solid var(--ui-border);
        border-top-color: var(--accent);
        border-radius: 50%;
        animation: spin 0.8s linear infinite;
    }

    @media (prefers-reduced-motion: reduce) {
        .panel :global(.spinner) {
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
        bottom: 0;
        z-index: 1;
        box-sizing: border-box;
        width: 6px;
        padding: 0 2px;
        cursor: col-resize;
        touch-action: none;
        background-clip: content-box;
    }

    .sidebar .edge {
        right: -3px;
    }

    .outline .edge {
        left: -3px;
    }

    .edge:hover,
    .edge.dragging,
    .edge:focus-visible {
        background-color: var(--accent);
        outline: none;
    }
</style>
