<!--
    Where a screen reader hears what changes by itself (`announce`). Each window has one, always in the page and never
    seen.
-->
<script lang="ts">
    import { onDestroy } from 'svelte';
    import { announcer } from './announce.svelte.ts';

    onDestroy(() => announcer.clear());
</script>

<div class="spoken" data-announcer role="log" aria-live="polite" aria-relevant="additions">
    {#each announcer.said as { id, text } (id)}
        <p>{text}</p>
    {/each}
</div>

<style>
    /*
     * Only for a screen reader, here and in Quick Open. It's with the announcer rather than in `app.css`, so what's said
     * never takes up space, which would move a button from under a click, whatever page it's in.
     */
    :global(.spoken) {
        position: absolute;
        width: 1px;
        height: 1px;
        margin: 0;
        overflow: hidden;
        clip-path: inset(50%);
    }
</style>
