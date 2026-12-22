<!--
    Quick Open (SRCH-3): a box over the window that opens a document by part of its name or path. Before anything is
    typed it lists the recent ones. The keyboard stays in the box, whose ↑ and ↓ choose a row of the list under it.
-->
<script lang="ts">
    import Icon from './Icon.svelte';
    import { matching, MOST, pieces, type Candidate, type Match } from './quick-open.ts';

    let {
        recent,
        all,
        isOpen,
        onopen,
        onclose,
    }: {
        /** What's listed before anything is typed, the most recent first. */
        recent: readonly Candidate[];
        /** What's searched as the user types. */
        all: readonly Candidate[];
        /** Whether a document has a tab. */
        isOpen: (path: string) => boolean;
        onopen: (path: string) => void;
        onclose: () => void;
    } = $props();

    let box = $state<HTMLElement>();
    let input = $state<HTMLInputElement>();
    let list = $state<HTMLElement>();
    let typed = $state('');
    /** The document chosen with ↑ and ↓, by its path, since the list can change under it. The first until then. */
    let chosen = $state<string>();

    const nothingTyped = $derived(typed.trim() === '');
    const rows = $derived<Match[]>(
        nothingTyped
            ? recent.slice(0, MOST).map((candidate) => ({ candidate, hits: new Set<number>() }))
            : matching(all, typed),
    );
    const at = $derived(
        Math.max(
            0,
            rows.findIndex(({ candidate }) => candidate.path === chosen),
        ),
    );

    $effect(() => input?.focus());

    function choose(index: number): void {
        chosen = rows[index]?.candidate.path;
        list?.querySelectorAll('[role="option"]')[index]?.scrollIntoView({ block: 'nearest' });
    }

    function keydown(event: KeyboardEvent): void {
        if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
        switch (event.key) {
            case 'ArrowDown':
                choose((at + 1) % rows.length);
                break;
            case 'ArrowUp':
                choose((at + rows.length - 1) % rows.length);
                break;
            case 'Enter': {
                const row = rows[at];
                if (row) onopen(row.candidate.path);
                break;
            }
            case 'Escape':
                // What had the keyboard before gets it back (`keepFocus`).
                onclose();
                break;
            case 'Tab':
                // The box is the only stop.
                break;
            default:
                return;
        }
        event.preventDefault();
    }

    /** A press on the list leaves the keyboard in the box, and one outside closes it. */
    function mousedown(event: MouseEvent): void {
        if (!box?.contains(event.target as Node)) onclose();
        else if (event.target !== input) event.preventDefault();
    }
</script>

<svelte:window onmousedown={mousedown} />

{#snippet part(match: Match, from: number, to: number)}
    {#each pieces(match, from, to) as piece, index (index)}{#if piece.hit}<b>
                {piece.text}
            </b>{:else}{piece.text}{/if}{/each}
{/snippet}

<div class="quick-open" role="dialog" aria-modal="true" aria-label="Quick Open" bind:this={box}>
    <input
        tabindex="0"
        type="text"
        role="combobox"
        aria-label="Open a document by name"
        aria-autocomplete="list"
        aria-expanded={rows.length > 0}
        aria-controls="quick-open-list"
        aria-activedescendant={rows.length > 0 ? `quick-open-${at}` : undefined}
        placeholder="Open a document by name"
        autocomplete="off"
        autocapitalize="off"
        autocorrect="off"
        spellcheck="false"
        bind:this={input}
        value={typed}
        oninput={(event) => {
            typed = event.currentTarget.value;
            chosen = undefined;
            if (list) list.scrollTop = 0;
        }}
        onkeydown={keydown}
    />
    <!-- In the box, since a screen reader hears nothing from outside it while it's open. -->
    <p class="spoken" role="status">{rows.length === 0 ? 'No documents match' : ''}</p>
    {#if rows.length === 0}
        <p class="note" aria-hidden="true">No documents match</p>
    {:else if nothingTyped}
        <p class="note">Recent</p>
    {/if}
    <div class="list" id="quick-open-list" role="listbox" aria-label="Documents" bind:this={list}>
        {#each rows as row, index (row.candidate.path)}
            {@const { path, text, nameAt, folderEnd } = row.candidate}
            <!-- The keys are the box's, which keeps the focus. -->
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <div
                class="row"
                id={`quick-open-${index}`}
                role="option"
                tabindex="-1"
                aria-selected={index === at}
                aria-label={[text.slice(nameAt), text.slice(0, folderEnd), isOpen(path) ? 'open' : '']
                    .filter((part) => part !== '')
                    .join(', ')}
                title={path}
                onclick={() => onopen(path)}
            >
                <span class="icon"><Icon name="file" /></span>
                <span class="name">{@render part(row, nameAt, text.length)}</span>
                <span class="folder">{@render part(row, 0, folderEnd)}</span>
                {#if isOpen(path)}
                    <span class="open">Open</span>
                {/if}
            </div>
        {/each}
    </div>
</div>

<style>
    .quick-open {
        position: fixed;
        top: 56px;
        left: 50%;
        z-index: 10;
        display: flex;
        flex-direction: column;
        box-sizing: border-box;
        width: min(580px, calc(100% - 32px));
        max-height: min(460px, calc(100% - 72px));
        padding: 8px;
        font-size: var(--ui-text);
        color: var(--ui-fg);
        background: var(--ui-raised);
        border: 1px solid var(--ui-border);
        border-radius: var(--radius-panel);
        box-shadow: var(--shadow);
        transform: translateX(-50%);
    }

    /* The window's words can't be selected, which in WebKit would stop typing too. */
    input {
        flex: none;
        box-sizing: border-box;
        height: 32px;
        padding: 0 8px;
        font: inherit;
        color: inherit;
        background: var(--ui-raised);
        border: 1px solid var(--focus);
        border-radius: var(--radius);
        outline: none;
        box-shadow: 0 0 0 1px var(--focus);
        -webkit-user-select: text;
        user-select: text;
    }

    input::placeholder {
        color: var(--ui-muted);
    }

    .note {
        flex: none;
        margin: 0;
        padding: 10px 8px 4px;
        font-size: var(--ui-small);
        color: var(--ui-muted);
    }

    .list {
        min-height: 0;
        margin-top: 4px;
        overflow-y: auto;
    }

    .list:empty {
        display: none;
    }

    .row {
        display: flex;
        align-items: center;
        gap: 8px;
        height: 30px;
        padding: 0 8px;
        white-space: nowrap;
        cursor: pointer;
        border-radius: var(--radius);
    }

    .row:hover {
        background: var(--ui-hover);
    }

    .row[aria-selected='true'] {
        background: var(--ui-selected);
    }

    .icon {
        display: flex;
        flex: none;
        color: var(--ui-muted);
    }

    .name {
        flex: 0 1 auto;
        min-width: 40%;
        /* A long name leaves room for the folder, which can be all that tells two apart. */
        max-width: 70%;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .folder {
        flex: 1 1 0;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        color: var(--ui-muted);
    }

    .open {
        flex: none;
        font-size: var(--ui-small);
        color: var(--ui-muted);
    }

    /* Underlined as well as bold, since --accent is under AA on the chosen row in light. */
    b {
        font-weight: 600;
        text-decoration: underline;
        text-underline-offset: 2px;
    }
</style>
