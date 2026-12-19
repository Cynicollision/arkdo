<!--
    The find bar (SRCH-1): a box floating at the document's top right, with what to find, the count, the Match Case and
    Whole Word toggles, and buttons for the matches before and after. It stays as the tabs change, with its focus.
-->
<script lang="ts">
    import { untrack } from 'svelte';
    import type { Find } from '../document/find.svelte.ts';
    import Icon from './Icon.svelte';
    import { isMac, toggleFor } from './shortcuts.ts';

    let { find, top }: { find: Find; /** How far down its place is, under any bars. */ top: number } = $props();

    let input = $state<HTMLInputElement>();
    const none = $derived(find.query !== '' && find.count === 0);
    const count = $derived(find.query === '' ? '' : none ? 'No results' : `${find.current} of ${find.count}`);
    const mac = isMac();

    // Asked for, the box takes the focus with what's in it selected, so typing replaces it (SRCH-1.1).
    $effect(() => {
        if (find.asked === 0) return;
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
            return;
        }
        const toggle = toggleFor(event);
        if (!toggle) return;
        event.preventDefault();
        find.change({ [toggle]: !find[toggle] });
    }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
    class="find"
    role="search"
    aria-label="Find in the document"
    style:--lowered="{find.lowered}px"
    style:--top="{top}px"
    bind:this={() => find.bar, (bar) => (find.bar = bar ?? undefined)}
    onkeydown={keydown}
    onmousedown={mousedown}
>
    <div class="box" class:none>
        <input
            type="text"
            aria-label="Find"
            placeholder="Find"
            autocomplete="off"
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            bind:this={input}
            value={find.query}
            oninput={(event) => find.change({ query: event.currentTarget.value })}
        />
        <span class="count" role="status">{count}</span>
        <button
            type="button"
            class="toggle"
            aria-label="Match Case"
            aria-pressed={find.matchCase}
            title={`Match Case (${mac ? '⌥⌘C' : 'Alt+C'})`}
            onclick={() => find.change({ matchCase: !find.matchCase })}
        >
            Aa
        </button>
        <button
            type="button"
            class="toggle"
            aria-label="Whole Word"
            aria-pressed={find.wholeWord}
            title={`Whole Word (${mac ? '⌥⌘W' : 'Alt+W'})`}
            onclick={() => find.change({ wholeWord: !find.wholeWord })}
        >
            <span class="word">ab</span>
        </button>
    </div>
    <button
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
        type="button"
        class="tool"
        aria-label="Next Match"
        title={`Next Match (${mac ? '⌘G' : 'F3'})`}
        disabled={find.count === 0}
        onclick={() => find.step(1)}
    >
        <Icon name="chevron-down" />
    </button>
    <button type="button" class="tool" aria-label="Close" title="Close (Esc)" onclick={() => find.close()}>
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

    .box {
        display: flex;
        flex: 1;
        align-items: center;
        gap: 2px;
        box-sizing: border-box;
        height: 28px;
        padding: 0 2px 0 8px;
        background: var(--ui-raised);
        border: 1px solid var(--button-border);
        border-radius: var(--radius);
    }

    .box:focus-within {
        border-color: var(--focus);
        box-shadow: 0 0 0 1px var(--focus);
    }

    .box.none {
        border-color: var(--alert-caution);
    }

    .box.none:focus-within {
        box-shadow: 0 0 0 1px var(--alert-caution);
    }

    /* The window's words can't be selected, which in WebKit would stop typing too. */
    input {
        flex: 1;
        width: 0;
        min-width: 32px;
        padding: 0;
        font: inherit;
        color: inherit;
        background: none;
        border: none;
        outline: none;
        -webkit-user-select: text;
        user-select: text;
    }

    input::placeholder {
        color: var(--ui-muted);
    }

    .count {
        flex: none;
        padding: 0 6px;
        font-size: var(--ui-small);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        color: var(--ui-muted);
    }

    .none .count {
        color: var(--alert-caution);
    }

    .tool,
    .toggle {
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

    .toggle {
        width: 24px;
        height: 22px;
        font-size: var(--ui-small);
        font-weight: 600;
    }

    .tool:hover:not(:disabled),
    .toggle:hover {
        color: var(--ui-fg);
        background: var(--ui-hover);
    }

    .tool:disabled {
        color: var(--ui-faint);
    }

    .toggle[aria-pressed='true'] {
        color: var(--ui-fg);
        background: var(--ui-selected);
        box-shadow: inset 0 0 0 1px var(--accent);
    }

    .tool:focus-visible,
    .toggle:focus-visible {
        outline: 2px solid var(--focus);
        outline-offset: -2px;
    }

    /* A word with its ends marked. */
    .word {
        padding: 0 1px 1px;
        line-height: 10px;
        border: solid currentColor;
        border-width: 0 1px 1px;
    }
</style>
