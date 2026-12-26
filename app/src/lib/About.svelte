<!--
    The About window (APP-6.1): what Arkdo is, its version and license, who made it, and where its project is. Its light or dark is
    its window's own, which the core sets. Esc, and Ctrl+W or ⌘W, close it.
-->
<script lang="ts">
    import { onMount } from 'svelte';
    import arkIcon from '../../src-tauri/icons/icon.svg';
    import Announcer from './Announcer.svelte';
    import Bar from './Bar.svelte';
    import { appInfo, closeWindow, openCredits, openRepository, type AppInfo } from './core.ts';
    import { closesSmallWindow } from './shortcuts.ts';

    let info = $state<AppInfo>();
    /** Why something couldn't be done, until it's dismissed. */
    let problem = $state<string>();

    function keydown(event: KeyboardEvent): void {
        if (!closesSmallWindow(event)) return;
        event.preventDefault();
        void closeWindow().catch(() => undefined);
    }

    function show(open: () => Promise<void>): void {
        open().then(
            () => (problem = undefined),
            (error: unknown) => (problem = `The page couldn't be opened: ${String(error)}`),
        );
    }

    onMount(() => {
        appInfo().then(
            (read) => (info = read),
            (error: unknown) => (problem = `The version couldn't be read: ${String(error)}`),
        );
    });
</script>

<svelte:window onkeydown={keydown} oncontextmenu={(event) => event.preventDefault()} />

<Announcer />
<main class="about">
    {#if problem !== undefined}
        <Bar kind="warn" message={problem} dismiss={() => (problem = undefined)} />
    {/if}
    <div class="page">
        <img src={arkIcon} alt="" width="96" height="96" draggable="false" />
        <h1>Arkdo</h1>
        <p class="version">{info ? `Version ${info.version}` : '\u00a0'}</p>
        <p class="what">A viewer for Markdown files.</p>
        <p>Open source, under the MIT license.</p>
        <p>Made by Sean Normoyle.</p>
        <div class="links">
            <button tabindex="0" type="button" role="link" onclick={() => show(openRepository)}>Arkdo on GitHub</button>
            <button tabindex="0" type="button" role="link" onclick={() => show(openCredits)}>
                Credits and Licenses
            </button>
        </div>
    </div>
</main>

<style>
    .about {
        display: flex;
        flex-direction: column;
        height: 100%;
        overflow-y: auto;
        /* Fixed, as each line's height is, so the page is as high as its window (`small_window.rs`) whatever the font. */
        line-height: 20px;
        color: var(--ui-fg);
        background: var(--doc-bg);
        cursor: default;
        -webkit-user-select: none;
        user-select: none;
    }

    .page {
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: 24px;
        text-align: center;
    }

    h1 {
        margin: 12px 0 0;
        font-family: var(--font-display);
        font-size: 24px;
        font-weight: 600;
        line-height: 32px;
    }

    p {
        margin: 0;
    }

    .version {
        color: var(--ui-muted);
        cursor: text;
        -webkit-user-select: text;
        user-select: text;
    }

    .what {
        margin-top: 12px;
    }

    .links {
        display: flex;
        gap: 20px;
        margin-top: 16px;
    }

    button {
        padding: 0;
        font: inherit;
        color: var(--accent);
        background: none;
        border: 0;
        border-radius: var(--radius);
    }

    button:hover {
        text-decoration: underline;
    }

    button:focus-visible {
        outline: 2px solid var(--focus);
        outline-offset: 2px;
    }
</style>
