<!--
    A box for what to search for, with the Match Case and Whole Word toggles (SRCH-1.4): the find bar's and the search
    panel's.
-->
<script lang="ts">
    import { isMac, toggleFor } from './shortcuts.ts';

    interface Searched {
        query: string;
        matchCase: boolean;
        wholeWord: boolean;
    }

    let {
        label,
        searched,
        none,
        count,
        onchange,
        input = $bindable(),
    }: {
        /** What the box is for, also shown while it's empty. */
        label: string;
        searched: Searched;
        /** Nothing was found. */
        none: boolean;
        /** How many were found, said in the box. */
        count?: string;
        onchange: (change: Partial<Searched>) => void;
        input?: HTMLInputElement | undefined;
    } = $props();

    const mac = isMac();

    /**
     * A press on a toggle leaves the keyboard in the box, so typing and the keys go on working after it. WebKit would
     * otherwise give the focus to the page, and Chromium to the toggle.
     */
    function mousedown(event: MouseEvent): void {
        if (event.target === input) return;
        event.preventDefault();
        input?.focus();
    }

    function keydown(event: KeyboardEvent): void {
        const toggle = event.isComposing ? undefined : toggleFor(event);
        if (!toggle) return;
        event.preventDefault();
        onchange({ [toggle]: !searched[toggle] });
    }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="box" class:none onkeydown={keydown} onmousedown={mousedown}>
    <input
        tabindex="0"
        type="text"
        aria-label={label}
        placeholder={label}
        autocomplete="off"
        autocapitalize="off"
        autocorrect="off"
        spellcheck="false"
        bind:this={input}
        value={searched.query}
        oninput={(event) => onchange({ query: event.currentTarget.value })}
    />
    {#if count !== undefined}
        <span class="count" role="status">{count}</span>
    {/if}
    <button
        tabindex="0"
        type="button"
        class="toggle"
        aria-label="Match Case"
        aria-pressed={searched.matchCase}
        title={`Match Case (${mac ? '⌥⌘C' : 'Alt+C'})`}
        onclick={() => onchange({ matchCase: !searched.matchCase })}
    >
        Aa
    </button>
    <button
        tabindex="0"
        type="button"
        class="toggle"
        aria-label="Whole Word"
        aria-pressed={searched.wholeWord}
        title={`Whole Word (${mac ? '⌥⌘W' : 'Alt+W'})`}
        onclick={() => onchange({ wholeWord: !searched.wholeWord })}
    >
        <span class="word">ab</span>
    </button>
</div>

<style>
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

    .toggle {
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 22px;
        padding: 0;
        font: inherit;
        font-size: var(--ui-small);
        font-weight: 600;
        color: var(--ui-muted);
        background: none;
        border: none;
        border-radius: var(--radius);
    }

    .toggle:hover {
        color: var(--ui-fg);
        background: var(--ui-hover);
    }

    .toggle[aria-pressed='true'] {
        color: var(--ui-fg);
        background: var(--ui-selected);
        box-shadow: inset 0 0 0 1px var(--accent);
    }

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
