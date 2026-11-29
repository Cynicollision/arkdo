<script lang="ts">
    import { icons, type IconName } from './icons.ts';

    let { name }: { name: IconName } = $props();
</script>

<svg class="octicon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="currentColor">
    <path d={icons[name]} />
</svg>

<style>
    svg {
        flex: none;
        vertical-align: text-bottom;
    }
</style>
