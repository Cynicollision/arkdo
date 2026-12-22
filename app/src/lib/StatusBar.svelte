<!--
    The status bar under the document: where the window has no menu bar and no sidebar, the
    ☰ button that opens the app's menus (APP-3.5); the document's full path, which a click copies
    (APP-2.2) and a right-click offers a menu for (APP-2.3); where a hovered link goes, in its place (APP-2.4); and
    the zoom when it isn't 100%, which a click resets (APP-2.5).
-->
<script lang="ts">
    import { onDestroy } from 'svelte';
    import MenuButton from './MenuButton.svelte';

    let {
        path,
        link,
        zoom,
        oncopy,
        onpathmenu,
        onresetzoom,
        onappmenu,
    }: {
        /** The active document's path, if a document is shown. */
        path: string | undefined;
        /** Where the hovered link goes, if one is. */
        link: string | undefined;
        zoom: number;
        /** Copies the path. Rejects if it couldn't. */
        oncopy: () => Promise<void>;
        onpathmenu: (event: MouseEvent) => void;
        onresetzoom: () => void;
        /** Opens the app's menus, from the ☰ button the bar starts with. */
        onappmenu?: (x: number, y: number) => void;
    } = $props();

    /** How long **Copied** shows: a little over a second. */
    const COPIED_FOR = 1200;

    let copied = $state(false);
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function copy(): Promise<void> {
        try {
            await oncopy();
        } catch {
            return;
        }
        copied = true;
        clearTimeout(timer);
        timer = setTimeout(() => (copied = false), COPIED_FOR);
    }

    function contextmenu(event: MouseEvent): void {
        event.preventDefault();
        onpathmenu(event);
    }

    onDestroy(() => clearTimeout(timer));
</script>

<footer data-part="status" class="status-bar" class:with-menu={onappmenu !== undefined}>
    {#if onappmenu}
        <MenuButton onopen={onappmenu} above compact />
    {/if}
    {#if link !== undefined}
        <span class="link">{link}</span>
    {/if}
    {#if path !== undefined}
        <!-- Under a link's address it's still there, so Tab goes from the document's last link to it. -->
        <button
            tabindex="0"
            type="button"
            class="path"
            class:covered={link !== undefined}
            title="Copy the path"
            onclick={() => void copy()}
            oncontextmenu={contextmenu}
        >
            {path}
        </button>
        {#if copied && link === undefined}
            <span class="copied">Copied</span>
        {/if}
    {/if}
    {#if zoom !== 100 && path !== undefined}
        <button
            tabindex="0"
            type="button"
            class="zoom"
            title="Reset the zoom to 100%"
            aria-label={`Zoom ${zoom}%`}
            onclick={onresetzoom}
        >
            {zoom}%
        </button>
    {/if}
</footer>

<style>
    .status-bar {
        display: flex;
        flex: none;
        align-items: center;
        gap: 8px;
        height: var(--status-bar-height);
        padding: 0 8px;
        font-size: var(--ui-small);
        color: var(--ui-muted);
        background: var(--ui-surface);
        border-top: 1px solid var(--ui-border);
    }

    .with-menu {
        gap: 4px;
        padding-left: 2px;
    }

    button {
        height: 20px;
        padding: 0 4px;
        font: inherit;
        color: inherit;
        background: none;
        border: none;
        border-radius: var(--radius);
    }

    button:hover {
        background: var(--ui-hover);
    }

    button:focus-visible {
        outline: 2px solid var(--focus);
        outline-offset: -2px;
    }

    .covered:not(:focus-visible) {
        position: absolute;
        opacity: 0;
        pointer-events: none;
    }

    .path,
    .link {
        min-width: 0;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
        text-align: left;
    }

    .link {
        flex: 1;
        padding: 0 4px;
        color: var(--ui-fg);
    }

    .copied {
        flex: none;
        color: var(--alert-tip);
        animation: appear 150ms ease-out;
    }

    .zoom {
        flex: none;
        margin-left: auto;
    }

    @keyframes appear {
        from {
            opacity: 0;
        }
    }

    @media (prefers-reduced-motion: reduce) {
        .copied {
            animation: none;
        }
    }
</style>
