<!--
    The find bar (SRCH-1): a box floating at the document's top right, with what to find, the count, the Match Case and
    Whole Word toggles, and buttons for the matches before and after. It stays as the tabs change, with its focus.
-->
<script lang="ts">
    import { untrack } from 'svelte';
    import type { Find } from '../document/find.svelte.ts';
    import Icon from './Icon.svelte';
    import SearchBox from './SearchBox.svelte';
    import { isMac } from './shortcuts.ts';

    let { find, top }: { find: Find; /** How far down its place is, under any bars. */ top: number } = $props();

    let input = $state<HTMLInputElement>();
    const none = $derived(find.query !== '' && find.count === 0);
    const count = $derived(find.query === '' ? '' : none ? 'No results' : `${find.current} of ${find.count}`);
    const mac = isMac();

    // Asked for, the box takes the focus with what's in it selected, so typing replaces it (SRCH-1.1). Opened by a
    // search's result, it leaves the focus there.
    $effect(() => {
        if (find.asked === find.answered) return;
        find.answered = find.asked;
        untrack(() => {
            input?.focus();
            input?.select();
        });
    });

    /**
     * A press on the bar's buttons, or between them, leaves the keyboard in the box, so typing and the keys go on
     * working after a click. WebKit would otherwise give the focus to the page, and Chromium to the button.
     */
    function mousedown(event: MouseEvent): void {
        if (event.target === input) return;
        event.preventDefault();
        input?.focus();
    }

    function keydown(event: KeyboardEvent): void {
        // Enter that ends a word being composed is the keyboard's, not the bar's.
        if (event.isComposing) return;
        if (event.key === 'Enter' && event.target === input) {
            event.preventDefault();
            find.step(event.shiftKey ? -1 : 1);
        }
    }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
    class="find"
    data-part="find"
    role="search"
    aria-label="Find in the document"
    style:--lowered="{find.lowered}px"
    style:--top="{top}px"
    bind:this={() => find.bar, (bar) => (find.bar = bar ?? undefined)}
    onkeydown={keydown}
    onmousedown={mousedown}
>
    <SearchBox label="Find" searched={find} {none} {count} onchange={(change) => find.change(change)} bind:input />
    <button
        tabindex="0"
        type="button"
        class="tool"
        aria-label="Previous Match"
        title={`Previous Match (${mac ? '⇧⌘G' : 'Shift+F3'})`}
        disabled={find.count === 0}
        onclick={() => find.step(-1)}
    >
        <Icon name="chevron-up" />
    </button>
    <button
        tabindex="0"
        type="button"
        class="tool"
        aria-label="Next Match"
        title={`Next Match (${mac ? '⌘G' : 'F3'})`}
        disabled={find.count === 0}
        onclick={() => find.step(1)}
    >
        <Icon name="chevron-down" />
    </button>
    <button tabindex="0" type="button" class="tool" aria-label="Close" title="Close (Esc)" onclick={() => find.close()}>
        <Icon name="x" />
    </button>
</div>

<style>
    .find {
        position: absolute;
        top: calc(var(--top) + 8px + var(--lowered));
        /* Nearer the edge in a narrow window, which has little room for it. */
        right: clamp(8px, calc(100% - 388px), 20px);
        z-index: 2;
        display: flex;
        align-items: center;
        gap: 4px;
        box-sizing: border-box;
        width: min(380px, calc(100% - 16px));
        padding: 4px 8px;
        font-size: var(--ui-text);
        color: var(--ui-fg);
        background: var(--ui-surface);
        border: 1px solid var(--ui-border);
        border-radius: var(--radius-panel);
        box-shadow: var(--shadow);
    }

    .tool {
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: 26px;
        height: 26px;
        padding: 0;
        font: inherit;
        color: var(--ui-muted);
        background: none;
        border: none;
        border-radius: var(--radius);
    }

    .tool:hover:not(:disabled) {
        color: var(--ui-fg);
        background: var(--ui-hover);
    }

    .tool:disabled {
        color: var(--ui-faint);
    }

    .tool:focus-visible {
        outline: 2px solid var(--focus);
        outline-offset: -2px;
    }
</style>
