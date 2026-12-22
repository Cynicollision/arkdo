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
