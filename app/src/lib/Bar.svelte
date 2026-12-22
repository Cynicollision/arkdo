<!--
    A bar between the tabs and the document, across the document area: an icon, the message,
    and its buttons, the first one primary.
-->
<script lang="ts" module>
    export interface BarAction {
        label: string;
        run: () => void;
    }
</script>

<script lang="ts">
    import { untrack } from 'svelte';
    import { announce } from './announce.svelte.ts';
    import Icon from './Icon.svelte';

    let {
        kind,
        message,
        actions = [],
        dismiss,
    }: { kind: 'info' | 'warn' | 'danger'; message: string; actions?: BarAction[]; dismiss?: () => void } = $props();

    const icon = $derived(kind === 'info' ? 'info' : kind === 'warn' ? 'alert' : 'stop');

    // An alert is heard as it comes. The rest are said for it (APP-9.2).
    $effect(() => {
        const text = message;
        if (kind !== 'danger') untrack(() => announce(text));
    });
</script>

<div data-part="bar" class="bar {kind}" role={kind === 'danger' ? 'alert' : undefined}>
    <span class="icon"><Icon name={icon} /></span>
    <span class="message">{message}</span>
    {#each actions as action, index (action.label)}
        <button tabindex="0" type="button" class:primary={index === 0} onclick={action.run}>{action.label}</button>
    {/each}
    {#if dismiss}
        <button tabindex="0" type="button" class="dismiss" aria-label="Dismiss" title="Dismiss" onclick={dismiss}>
            <Icon name="x" />
        </button>
    {/if}
</div>

<style>
    .bar {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 6px 12px;
        font-size: var(--ui-text);
        color: var(--ui-fg);
        border-bottom: 1px solid;
    }

    .info {
        background: var(--bar-info);
        border-color: var(--bar-info-border);
    }

    .info .icon {
        color: var(--alert-note);
    }

    .warn {
        background: var(--bar-warn);
        border-color: var(--bar-warn-border);
    }

    .warn .icon {
        color: var(--alert-warning);
    }

    .danger {
        background: var(--bar-danger);
        border-color: var(--bar-danger-border);
    }

    .danger .icon {
        color: var(--alert-caution);
    }

    .icon {
        display: flex;
    }

    .message {
        overflow-wrap: anywhere;
        -webkit-user-select: text;
        user-select: text;
    }

    button {
        height: 24px;
        padding: 0 10px;
        font: inherit;
        color: var(--ui-fg);
        background: var(--button);
        border: 1px solid var(--button-border);
        border-radius: var(--radius);
        white-space: nowrap;
    }

    button:hover {
        background: var(--ui-hover);
    }

    button.primary {
        color: var(--on-accent);
        background: var(--accent-emphasis);
        border-color: var(--accent-emphasis);
    }

    button:focus-visible {
        outline: 2px solid var(--focus);
        outline-offset: 2px;
    }

    .dismiss {
        display: flex;
        align-items: center;
        margin-left: auto;
        padding: 0 4px;
        color: var(--ui-muted);
        background: none;
        border-color: transparent;
    }
</style>
