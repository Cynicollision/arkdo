<!--
    The drop overlay (FILE-3.5, M01-design.md, Bars): while something is dragged over the window, it covers the
    document area and says what dropping it will do.
-->
<script lang="ts">
    import type { DropMessage } from './drop.ts';
    import Icon from './Icon.svelte';

    let { drop }: { drop: DropMessage } = $props();
</script>

<div class="overlay" role="status">
    <div class="frame">
        <span class="icon"><Icon name={drop.icon} /></span>
        <span>{drop.message}</span>
    </div>
</div>

<style>
    .overlay {
        position: absolute;
        inset: 0;
        z-index: 2;
        padding: 8px;
        pointer-events: none;
    }

    .frame {
        box-sizing: border-box;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        height: 100%;
        font-size: 16px;
        font-weight: 600;
        color: var(--ui-fg);
        background: color-mix(in srgb, color-mix(in srgb, var(--accent) 8%, var(--doc-bg)) 94%, transparent);
        border: 2px dashed var(--accent);
        border-radius: 8px;
    }

    .icon {
        display: flex;
        color: var(--accent);
    }
</style>
