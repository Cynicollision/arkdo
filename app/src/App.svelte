<script lang="ts">
    import { appInfo } from './lib/core.ts';

    const info = appInfo();
</script>

<main>
    {#await info then { name, version }}
        <p class="muted">{name} {version}</p>
    {:catch error}
        <p role="alert">The app's core didn't answer: {String(error)}</p>
    {/await}
</main>

<style>
    main {
        display: grid;
        place-items: center;
        height: 100%;
    }

    .muted {
        color: light-dark(#59636e, #9198a1);
    }
</style>
