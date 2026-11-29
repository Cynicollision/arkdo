<script lang="ts">
    import { onMount } from 'svelte';
    import DocumentView from './document/DocumentView.svelte';
    import Bar from './lib/Bar.svelte';
    import { onDocumentChanged, onDrop, onMenu, pickDocuments, setWindowTitle, startupPaths } from './lib/core.ts';
    import { shortcutFor, type Action } from './lib/shortcuts.ts';
    import { Settings } from './lib/settings.svelte.ts';
    import { WindowState } from './lib/window-state.svelte.ts';

    const windowState = new WindowState(new Settings());
    /** Why the window couldn't start, if it couldn't. */
    let failed = $state<string>();

    /** The file dialog is open, so asking again (the menu and its shortcut both, say) opens no second one. */
    let picking = false;

    async function openFile(): Promise<void> {
        if (picking) return;
        picking = true;
        try {
            await windowState.open(await pickDocuments());
        } finally {
            picking = false;
        }
    }

    function run(action: Action): void {
        if (action === 'open-file') void openFile();
    }

    function keydown(event: KeyboardEvent): void {
        const action = shortcutFor(event);
        if (!action) return;
        event.preventDefault();
        run(action);
    }

    /** Why the settings couldn't be read, until it's dismissed (PREF-3.1). */
    let settingsNote = $state<string>();

    /** The settings come first, so a document never shows with the wrong ones. Settings that can't be read never stop it. */
    async function loadSettings(): Promise<void> {
        settingsNote = await windowState.settings
            .load()
            .catch((error: unknown) => `Your settings couldn't be read (${String(error)}), so the defaults are used.`);
    }

    onMount(() => {
        let unmounted = false;
        let stops: (() => void)[] = [];
        Promise.all([
            onDocumentChanged((change) => void windowState.changed(change)),
            onMenu(run),
            onDrop((paths) => void windowState.open(paths)),
        ])
            .then((unlisten) => {
                stops = unlisten;
                if (unmounted) stops.forEach((stop) => stop());
                else return loadSettings().then(() => startupPaths().then((paths) => windowState.open(paths)));
            })
            .catch((error: unknown) => (failed = String(error)));
        return () => {
            unmounted = true;
            stops.forEach((stop) => stop());
        };
    });

    $effect(() => {
        void setWindowTitle(windowState.title).catch(() => undefined);
    });
</script>

<svelte:window onkeydown={keydown} />

<div class="window">
    {#if failed !== undefined}
        <Bar kind="danger" message={`The app's core didn't answer: ${failed}`} />
    {/if}
    {#if settingsNote !== undefined}
        <Bar kind="warn" message={settingsNote} dismiss={() => (settingsNote = undefined)} />
    {/if}
    {#if windowState.notice !== undefined}
        <Bar kind="info" message={windowState.notice} dismiss={() => (windowState.notice = undefined)} />
    {/if}
    {#if windowState.document}
        {#key windowState.document}
            <DocumentView
                document={windowState.document}
                onclose={() => windowState.close()}
                onfollow={(target) => void windowState.follow(target)}
                onwebimages={(value) => void windowState.setWebImages(value)}
            />
        {/key}
    {:else}
        <!-- Home takes this place in M01 T8. -->
        <main class="nothing-open">
            <button type="button" class="primary" onclick={() => void openFile()}>Open File…</button>
            <p class="hint">Or drop a document anywhere in the window.</p>
        </main>
    {/if}
</div>

<style>
    .window {
        display: flex;
        flex-direction: column;
        height: 100%;
    }

    .nothing-open {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 8px;
        background: var(--doc-bg);
    }

    .primary {
        height: 32px;
        padding: 0 14px;
        font: inherit;
        color: var(--on-accent);
        background: var(--accent-emphasis);
        border: 1px solid var(--accent-emphasis);
        border-radius: var(--radius);
    }

    .primary:focus-visible {
        outline: 2px solid var(--focus);
        outline-offset: 2px;
    }

    .hint {
        margin: 0;
        font-size: var(--ui-small);
        color: var(--ui-muted);
    }
</style>
