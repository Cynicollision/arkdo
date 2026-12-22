<!--
    The outline: the shown document's headings, indented by how they're nested, beside the document at its right
    (VIEW-8.1). The heading the reader is under is marked, and kept in view (VIEW-8.3). Choosing one goes to it
    (VIEW-8.2), leaving the keyboard here. The list is one stop for Tab, with the tree's keys, and Esc gives the keyboard
    to the document (VIEW-8.4). `SidebarFrame` has its edge, which resizes it (VIEW-8.5), and its looks.
-->
<script lang="ts">
    import type { Heading } from '../document/headings.ts';
    import type { Outline } from '../document/outline.svelte.ts';
    import Icon from './Icon.svelte';
    import { OUTLINE_DEFAULT, OUTLINE_MAX, OUTLINE_MIN } from './settings.svelte.ts';
    import SidebarFrame from './SidebarFrame.svelte';
    import { isMac } from './shortcuts.ts';

    let {
        outline,
        width = OUTLINE_DEFAULT,
        onchoose,
        onclose,
        onresize,
    }: {
        outline: Outline;
        /** Its width, in pixels, as stored (VIEW-8.5). */
        width?: number;
        /** A heading was chosen, by its id in the page (VIEW-8.2). */
        onchoose: (id: string) => void;
        /** The × was clicked, which hides it. */
        onclose: () => void;
        /** Its edge was dragged, or moved with the keyboard, to this width (VIEW-8.5). */
        onresize: (width: number) => void;
    } = $props();

    let list = $state<HTMLElement>();
    /** What says there are no headings, which takes the keyboard in their place. */
    let none = $state<HTMLElement>();

    /**
     * The row Tab stops at, and the arrow keys move from: the one last moved to while it's still listed, or else the
     * heading the reader is under, or else the first.
     */
    let focusKey = $state<string>();
    const tabStop = $derived.by(() => {
        const headings = outline.headings;
        if (focusKey !== undefined && headings.some(({ key }) => key === focusKey)) return focusKey;
        if (outline.current !== undefined) return outline.current;
        return headings[0]?.key;
    });

    // The keyboard's place goes with the document, so another document's starts at the heading the reader is under.
    $effect(() => {
        void outline.shownCount;
        focusKey = undefined;
    });

    /** A heading's row, found by comparing keys, since a selector can't hold the NUL a repeated id's key has. */
    function rowOf(key: string): HTMLElement | undefined {
        return [...(list?.querySelectorAll<HTMLElement>('[data-key]') ?? [])].find((row) => row.dataset.key === key);
    }

    // The marked heading is kept in view as it moves.
    $effect(() => {
        const key = outline.current;
        if (key !== undefined) rowOf(key)?.scrollIntoView({ block: 'nearest' });
    });

    function focusRow(key: string): void {
        focusKey = key;
        const row = rowOf(key);
        row?.focus();
        row?.scrollIntoView({ block: 'nearest' });
    }

    /** Gives it the keyboard, on the heading the reader is under, or the first (VIEW-8.4). */
    export function focus(): void {
        // A scroll just before may not be followed yet.
        outline.settle();
        focusKey = undefined;
        const key = outline.current ?? outline.headings[0]?.key;
        if (key !== undefined) focusRow(key);
        else none?.focus();
    }

    /** What's been typed to jump to a heading by its name's first letters, and when it's forgotten. */
    let typed = '';
    let typedTimer: ReturnType<typeof setTimeout> | undefined;
    const TYPED_FOR = 500;

    function jump(key: string, headings: readonly Heading[], at: number): void {
        clearTimeout(typedTimer);
        typedTimer = setTimeout(() => (typed = ''), TYPED_FOR);
        typed += key.toLowerCase();
        // A new search starts after the focused row, so typing the same letter again goes on to the next.
        const from = typed.length === 1 ? at + 1 : at;
        for (let step = 0; step < headings.length; step++) {
            const heading = headings[(from + step) % headings.length];
            if (heading?.name.normalize().toLowerCase().startsWith(typed)) {
                focusRow(heading.key);
                return;
            }
        }
    }

    /** The tree's keys (TREE-2.4), and Esc. Enter and Space are the rows' own, as buttons. */
    function keydown(event: KeyboardEvent): void {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            outline.focusDocument();
            return;
        }
        const headings = outline.headings;
        const at = headings.findIndex(({ key }) => key === tabStop);
        if (at < 0) return;
        let to: Heading | undefined;
        switch (event.key) {
            case 'ArrowDown':
                to = headings[at + 1];
                break;
            case 'ArrowUp':
                to = headings[at - 1];
                break;
            case 'Home':
                to = headings[0];
                break;
            case 'End':
                to = headings.at(-1);
                break;
            default:
                if (event.key.length === 1 && (event.key !== ' ' || typed !== '')) {
                    event.preventDefault();
                    jump(event.key, headings, at);
                }
                return;
        }
        event.preventDefault();
        if (to) focusRow(to.key);
    }

    function choose(heading: Heading): void {
        focusKey = heading.key;
        onchoose(heading.id);
    }
</script>

<SidebarFrame
    part="outline"
    label="Outline"
    side="right"
    min={OUTLINE_MIN}
    max={OUTLINE_MAX}
    edgeLabel="Resize the outline"
    {width}
    {onresize}
>
    <header class="header">
        <span class="title">Outline</span>
        <button
            tabindex="0"
            type="button"
            class="tool"
            aria-label="Hide Outline"
            title={`Hide Outline (${isMac() ? '⇧⌘B' : 'Ctrl+Shift+B'})`}
            onclick={onclose}
        >
            <Icon name="x" />
        </button>
    </header>
    {#if outline.headings.length === 0}
        <!-- It takes the keyboard when the outline is shown, so Esc returns to the document from it too. -->
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <p class="message" tabindex="-1" bind:this={none} onkeydown={keydown}>No headings in this document</p>
    {:else}
        <div class="list" role="tree" aria-label="Outline" tabindex="-1" bind:this={list} onkeydown={keydown}>
            {#each outline.headings as heading (heading.key)}
                <button
                    type="button"
                    class="row"
                    class:current={heading.key === outline.current}
                    role="treeitem"
                    aria-level={heading.depth + 1}
                    aria-selected={heading.key === outline.current}
                    tabindex={heading.key === tabStop ? 0 : -1}
                    data-key={heading.key}
                    title={heading.name}
                    style:padding-left="{8 + heading.depth * 14}px"
                    onclick={() => choose(heading)}
                >
                    <span class="label">{heading.name}</span>
                </button>
            {/each}
        </div>
    {/if}
</SidebarFrame>

<style>
    .title {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        font-weight: 600;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .list {
        flex: 1;
        min-height: 0;
        padding-bottom: 6px;
        overflow: auto;
    }

    .list:focus {
        outline: none;
    }

    .row {
        position: relative;
        display: flex;
        align-items: center;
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

    .row.current {
        background: var(--ui-selected);
    }

    .row.current::before {
        position: absolute;
        top: 4px;
        bottom: 4px;
        left: 0;
        width: 3px;
        content: '';
        background: var(--accent);
        border-radius: 2px;
    }

    .label {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .message:focus {
        outline: none;
    }

    .message {
        margin: 0;
        padding: 8px 12px;
        color: var(--ui-muted);
    }
</style>
