<!--
    A diagram expanded to fill the window (DIAG-4.1): dragged to pan, zoomed with the wheel, + and −, and Fit. Esc
    closes it. The arrow keys pan it too. It shows the diagram's drawing as it is now, so a save while it's open shows
    here too (DIAG-4.2). A link in it is followed as the document's links are, never by the window (APP-5.5).
-->
<script lang="ts">
    import { untrack } from 'svelte';
    import Icon from '../lib/Icon.svelte';
    import { commandHeld, isMac, mainPress, pinched } from '../lib/shortcuts.ts';
    import { giveOwnIds, type Drawing } from './diagrams.ts';

    let {
        drawing,
        source,
        onclose,
        onfollow,
        oncontextmenu,
    }: {
        drawing: Drawing;
        source: string;
        onclose: () => void;
        /** A link in the diagram was clicked, with its address as written (VIEW-3). */
        onfollow: (href: string) => void;
        /** Right-clicking the diagram, for **Copy Source** (DIAG-4.3). */
        oncontextmenu: (event: MouseEvent) => void;
    } = $props();

    const MIN = 0.1;
    const MAX = 10;
    const STEP = 1.25;
    /** How far an arrow key pans, in pixels. */
    const PAN = 40;
    /** Space kept around the diagram when it's fitted, in pixels. */
    const MARGIN = 32;

    let dialog = $state<HTMLElement>();
    let stage = $state<HTMLElement>();
    let canvas = $state<HTMLElement>();
    let scale = $state(1);
    let x = $state(0);
    let y = $state(0);
    /** The drawing's own size, from its view box. */
    let natural = { width: 0, height: 0 };
    let fitted = false;

    // Each new drawing is sized to its view box, so the canvas's scale is the only zoom. The first one is fitted. An
    // error is sized as it lays out, its icon being no drawing.
    $effect(() => {
        const svg = drawing.kind === 'svg' ? canvas?.querySelector<SVGSVGElement>(':scope > svg') : undefined;
        const area = canvas;
        // The document shows the same drawing.
        if (svg) giveOwnIds(svg);
        untrack(() => resize(area, svg));
    });

    function resize(area: HTMLElement | undefined, svg: SVGSVGElement | null | undefined): void {
        if (!svg) {
            natural = { width: area?.offsetWidth ?? 0, height: area?.offsetHeight ?? 0 };
        } else {
            const box = svg.viewBox.baseVal;
            const rect = svg.getBoundingClientRect();
            natural = {
                width: box.width > 0 ? box.width : rect.width / scale,
                height: box.height > 0 ? box.height : rect.height / scale,
            };
            svg.style.maxWidth = 'none';
            svg.setAttribute('width', String(natural.width));
            svg.setAttribute('height', String(natural.height));
        }
        if (!fitted) {
            fitted = true;
            fit();
        }
    }

    $effect(() => {
        dialog?.focus();
    });

    function fit(): void {
        if (!stage || natural.width === 0 || natural.height === 0) return;
        const { width, height } = stage.getBoundingClientRect();
        scale = clamp(Math.min((width - 2 * MARGIN) / natural.width, (height - 2 * MARGIN) / natural.height));
        x = (width - natural.width * scale) / 2;
        y = (height - natural.height * scale) / 2;
    }

    function clamp(value: number): number {
        return Math.min(MAX, Math.max(MIN, value));
    }

    /** Zooms by `factor` around a point of the stage, its middle by default, which stays where it is. */
    function zoomBy(factor: number, around?: { x: number; y: number }): void {
        if (!stage) return;
        const rect = stage.getBoundingClientRect();
        const point = around ?? { x: rect.width / 2, y: rect.height / 2 };
        const next = clamp(scale * factor);
        x = point.x - ((point.x - x) * next) / scale;
        y = point.y - ((point.y - y) * next) / scale;
        scale = next;
    }

    /** The most a pinch zooms in one event, so turning a mouse's wheel with Control held doesn't jump. */
    const PINCH_MOST = 25;

    // The wheel zooms, and so does pinching. On the Mac, where most scroll with two fingers, scrolling pans, and ⌘ +
    // wheel zooms.
    // It never reaches the window, where Ctrl + wheel zooms the document.
    $effect(() => {
        const [area, whole] = [stage, dialog];
        if (!area || !whole) return;
        const wheel = (event: WheelEvent) => {
            event.preventDefault();
            event.stopPropagation();
            const rect = area.getBoundingClientRect();
            const unit = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : 100;
            const delta = event.deltaY * unit;
            const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
            if (pinched(event)) {
                zoomBy(Math.exp(-Math.max(-PINCH_MOST, Math.min(PINCH_MOST, delta)) / 100), point);
            } else if (isMac() && !commandHeld(event)) {
                x -= event.deltaX * unit;
                y -= delta;
            } else {
                zoomBy(Math.pow(STEP, -delta / 100), point);
            }
        };
        // The whole view's, its buttons included, so none is left for the window behind it.
        whole.addEventListener('wheel', wheel, { passive: false });
        return () => whole.removeEventListener('wheel', wheel);
    });

    let dragging = $state<{ pointer: number; x: number; y: number }>();
    /** The last press moved the diagram, so the click that ends it isn't a click on a link. */
    let dragged = false;
    /** How far the pointer moves before a press is a drag, in pixels. */
    const SLOP = 4;

    function pointerdown(event: PointerEvent): void {
        if (!mainPress(event)) return;
        dragging = { pointer: event.pointerId, x: event.clientX - x, y: event.clientY - y };
        dragged = false;
    }

    function pointermove(event: PointerEvent): void {
        if (dragging?.pointer !== event.pointerId) return;
        // A press let go outside the stage before it was a drag.
        if (event.buttons === 0) {
            dragging = undefined;
            return;
        }
        const [nextX, nextY] = [event.clientX - dragging.x, event.clientY - dragging.y];
        if (!dragged && Math.hypot(nextX - x, nextY - y) < SLOP) return;
        if (!dragged) capture(event.pointerId);
        dragged = true;
        x = event.clientX - dragging.x;
        y = event.clientY - dragging.y;
    }

    /**
     * Has a drag go on outside the stage. A press isn't captured until it's a drag, since the click that ends it would
     * go to the stage, not to the link pressed.
     */
    function capture(pointer: number): void {
        // A pointer that's already gone can't be captured, and still drags.
        try {
            stage?.setPointerCapture(pointer);
        } catch {
            // Nothing to capture.
        }
    }

    function pointerup(event: PointerEvent): void {
        if (dragging?.pointer === event.pointerId) dragging = undefined;
    }

    function keydown(event: KeyboardEvent): void {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key === 'Escape') onclose();
        else if (event.key === '+' || event.key === '=') zoomBy(STEP);
        else if (event.key === '-' || event.key === '−') zoomBy(1 / STEP);
        else if (event.key === 'ArrowLeft') x += PAN;
        else if (event.key === 'ArrowRight') x -= PAN;
        else if (event.key === 'ArrowUp') y += PAN;
        else if (event.key === 'ArrowDown') y -= PAN;
        else return;
        event.preventDefault();
        event.stopPropagation();
    }

    /**
     * Tab going past either end of the view comes back in at the other, so it never reaches the window behind it
     * (APP-3.2).
     */
    function wrap(to: 'first' | 'last'): void {
        const stops = [...(dialog?.querySelectorAll<HTMLElement>('button, a[href]') ?? [])];
        const stop = to === 'first' ? stops[0] : stops.at(-1);
        stop?.focus();
        if (document.activeElement !== stop) dialog?.focus();
    }

    /**
     * A link is followed by the app, and never navigates the window (APP-5.5), unless the click ended a drag. One from
     * the keyboard, which counts no presses, never did.
     */
    function click(event: MouseEvent): void {
        const link = (event.target as Element | null)?.closest('a[href]');
        if (!link) return;
        event.preventDefault();
        if (!dragged || event.detail === 0) onfollow(link.getAttribute('href') ?? '');
    }

    /** A middle click on a link follows it as a click does, and never opens a window. */
    function auxclick(event: MouseEvent): void {
        const link = (event.target as Element | null)?.closest('a[href]');
        if (!link) return;
        event.preventDefault();
        if (event.button === 1) onfollow(link.getAttribute('href') ?? '');
    }

    function contextmenu(event: MouseEvent): void {
        event.preventDefault();
        oncontextmenu(event);
    }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="end" tabindex="0" aria-hidden="true" onfocus={() => wrap('last')}></div>
<div
    class="expanded"
    role="dialog"
    aria-modal="true"
    aria-label="Diagram"
    tabindex="-1"
    bind:this={dialog}
    onkeydown={keydown}
    onclick={click}
    onauxclick={auxclick}
    oncontextmenu={contextmenu}
>
    <div class="tools">
        <button tabindex="0" type="button" aria-label="Zoom out" title="Zoom out" onclick={() => zoomBy(1 / STEP)}>
            <Icon name="dash" />
        </button>
        <span class="zoom" aria-live="polite">{Math.round(scale * 100)}%</span>
        <button tabindex="0" type="button" aria-label="Zoom in" title="Zoom in" onclick={() => zoomBy(STEP)}>
            <Icon name="plus" />
        </button>
        <button tabindex="0" type="button" class="text" onclick={fit}>Fit</button>
        <button tabindex="0" type="button" aria-label="Close" title="Close (Esc)" onclick={onclose}>
            <Icon name="x" />
        </button>
    </div>
    <!--
        Dragging pans, as the arrow keys do on the dialog, so the stage itself needs no role. A link in the diagram is
        never dragged out of it, which would end the pan.
    -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
        class="stage"
        class:dragging
        bind:this={stage}
        onpointerdown={pointerdown}
        onpointermove={pointermove}
        onpointerup={pointerup}
        onpointercancel={pointerup}
        ondragstart={(event) => event.preventDefault()}
    >
        <div class="canvas arkdo-document" bind:this={canvas} style:transform="translate({x}px, {y}px) scale({scale})">
            {#if drawing.kind === 'svg'}
                <!-- Mermaid's drawing, in strict mode and without web addresses (diagrams.ts). -->
                <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                {@html drawing.svg}
            {:else}
                <div class="arkdo-diagram-error">
                    <div class="arkdo-diagram-message"><Icon name="stop" /><span>{drawing.message}</span></div>
                    <pre><code>{source.replace(/\n$/, '')}</code></pre>
                </div>
            {/if}
        </div>
    </div>
</div>
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="end" tabindex="0" aria-hidden="true" onfocus={() => wrap('first')}></div>

<style>
    /* Drawn, if with no size, since what isn't can't take the focus. */
    .end {
        position: fixed;
        outline: none;
    }

    .expanded {
        position: fixed;
        inset: 0;
        z-index: 10;
        display: flex;
        flex-direction: column;
        background: var(--doc-bg);
        outline: none;
    }

    .tools {
        position: absolute;
        top: 12px;
        right: 12px;
        z-index: 1;
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 4px;
        font-size: var(--ui-text);
        color: var(--ui-fg);
        background: var(--ui-surface);
        border: 1px solid var(--ui-border);
        border-radius: var(--radius-panel);
    }

    button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 28px;
        height: 28px;
        padding: 0;
        font: inherit;
        color: inherit;
        background: var(--button);
        border: 1px solid var(--button-border);
        border-radius: var(--radius);
    }

    button.text {
        padding: 0 10px;
    }

    button:hover {
        background: var(--ui-hover);
    }

    button:focus-visible {
        outline: 2px solid var(--focus);
        outline-offset: 2px;
    }

    .zoom {
        min-width: 44px;
        text-align: center;
        color: var(--ui-muted);
        font-variant-numeric: tabular-nums;
    }

    .stage {
        position: relative;
        flex: 1;
        overflow: hidden;
        cursor: grab;
        touch-action: none;
    }

    .stage.dragging {
        cursor: grabbing;
    }

    .canvas {
        position: absolute;
        top: 0;
        left: 0;
        transform-origin: 0 0;
        background: transparent;
    }

    .canvas :global(svg) {
        display: block;
    }
</style>
