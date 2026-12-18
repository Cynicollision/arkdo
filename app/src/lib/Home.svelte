<!--
    Home, shown when no folder and no tab is open (HOME-1, M01-design.md, Home): the open buttons, the last session,
    the recent folders and files, and the setting for reopening the last session at startup. ↑ and ↓ move through its
    items and Enter opens one (HOME-1.6).
-->
<script lang="ts">
    import arkIcon from '../../src-tauri/icons/icon.svg';
    import type { Recent, RecentList, Recents, Session } from './core.ts';
    import Icon from './Icon.svelte';
    import MenuButton from './MenuButton.svelte';
    import { currentSystem } from './tabs.ts';

    let {
        last,
        recents,
        reopenSession,
        onopenfile,
        onopenfolder,
        onreopen,
        onopenrecent,
        onrecentmenu,
        onreopensession,
        onappmenu,
    }: {
        /** The last session, or none. */
        last: Session | null;
        recents: Recents;
        reopenSession: boolean;
        onopenfile: () => void;
        onopenfolder: () => void;
        onreopen: (session: Session) => void;
        onopenrecent: (list: RecentList, recent: Recent) => void;
        onrecentmenu: (list: RecentList, recent: Recent) => void;
        onreopensession: (value: boolean) => void;
        /** Opens the app's menu at `x` and `y`, where there's a ☰ button (APP-3.5). */
        onappmenu?: (x: number, y: number) => void;
    } = $props();

    /** A path's last name, and the folder it's in. A drive's root is its own name, in no folder. */
    function split(path: string): { name: string; folder: string } {
        // Only Windows separates names with `\` too: elsewhere it can be part of a name.
        const windows = currentSystem() === 'windows';
        const trimmed = windows ? path.replace(/(?<=[^\\/:])[\\/]+$/, '') : path.replace(/(?<=[^/])\/+$/, '');
        const at = windows ? Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/')) : trimmed.lastIndexOf('/');
        if (at < 0 || at === trimmed.length - 1) return { name: trimmed, folder: '' };
        // The folder keeps its separator when it's a drive's root (`C:\`) or the root (`/`).
        const folder = trimmed.slice(0, at);
        return {
            name: trimmed.slice(at + 1),
            folder: folder === '' || folder.endsWith(':') ? trimmed.slice(0, at + 1) : folder,
        };
    }

    /** How many tabs the last session had, the pinned ones counted apart (HOME-1.4). */
    function tabCount(session: Session): string {
        const tabs = session.tabs.length;
        const pinned = session.tabs.filter((tab) => tab.pinned).length;
        if (tabs === 0) return 'No tabs';
        const count = tabs === 1 ? '1 tab' : `${tabs} tabs`;
        if (pinned === 0) return count;
        if (tabs === 1) return '1 tab, pinned';
        return pinned === tabs ? `${count}, all pinned` : `${count}, ${pinned} of them pinned`;
    }

    let home: HTMLElement | undefined = $state();

    /**
     * ↑ and ↓ move through Home's items, in the order they show (HOME-1.6), heard from the whole window so the first
     * press works before anything on Home has focus.
     */
    function keydown(event: KeyboardEvent): void {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !home) return;
        const items = [...home.querySelectorAll<HTMLElement>('[data-home-item]')];
        const at = items.indexOf(document.activeElement as HTMLElement);
        const next =
            event.key === 'ArrowDown' ? (at < 0 ? 0 : Math.min(at + 1, items.length - 1)) : Math.max(at - 1, 0);
        items[next]?.focus();
        event.preventDefault();
    }

    /** A recent that can't be reached now is tried: opening it says so if it still can't (FILE-1.5). */
    function open(list: RecentList, recent: Recent): void {
        if (!gone(recent)) onopenrecent(list, recent);
    }

    function gone(recent: Recent): boolean {
        return !recent.exists && !recent.unavailable;
    }
</script>

{#snippet recentRow(list: RecentList, recent: Recent)}
    {@const { name, folder } = split(recent.path)}
    <li>
        <button
            type="button"
            class="recent"
            class:gone={gone(recent)}
            data-home-item
            title={recent.path}
            aria-disabled={gone(recent)}
            onclick={() => open(list, recent)}
            oncontextmenu={(event) => {
                event.preventDefault();
                onrecentmenu(list, recent);
            }}
        >
            <span class="recent-icon"><Icon name={list === 'folders' ? 'file-directory-open' : 'file'} /></span>
            <span class="recent-name">{name}</span>
            <span class="recent-folder">{folder}</span>
            {#if recent.unavailable}
                <span class="not-found">Can't be reached</span>
            {:else if !recent.exists}
                <span class="not-found">Not found</span>
            {/if}
        </button>
    </li>
{/snippet}

<svelte:window onkeydown={keydown} />

<main class="home" bind:this={home}>
    {#if onappmenu}
        <div class="home-menu"><MenuButton onopen={onappmenu} /></div>
    {/if}
    <div class="column">
        <div class="title">
            <img src={arkIcon} alt="" width="40" height="40" />
            <h1>Arkdo</h1>
        </div>
        <div class="buttons">
            <button type="button" class="button primary" data-home-item onclick={onopenfile}>
                <Icon name="file" />Open File…
            </button>
            <button type="button" class="button" data-home-item onclick={onopenfolder}>
                <Icon name="file-directory-open" />Open Folder…
            </button>
        </div>
        <p class="hint">Or drop files and folders anywhere in the window.</p>

        {#if last}
            <section aria-labelledby="home-last">
                <h2 id="home-last">Last session</h2>
                <div class="card">
                    <div class="card-text">
                        <span class="card-name">{last.folder === null ? 'Files' : split(last.folder).name}</span>
                        <span class="card-count">{tabCount(last)}</span>
                    </div>
                    <button type="button" class="button" data-home-item onclick={() => onreopen(last)}>Reopen</button>
                </div>
            </section>
        {/if}

        {#if recents.folders.length > 0}
            <section aria-labelledby="home-folders">
                <h2 id="home-folders">Recent folders</h2>
                <ul>
                    {#each recents.folders as recent (recent.path)}
                        {@render recentRow('folders', recent)}
                    {/each}
                </ul>
            </section>
        {/if}

        {#if recents.files.length > 0}
            <section aria-labelledby="home-files">
                <h2 id="home-files">Recent files</h2>
                <ul>
                    {#each recents.files as recent (recent.path)}
                        {@render recentRow('files', recent)}
                    {/each}
                </ul>
            </section>
        {/if}

        <label class="reopen">
            <input
                type="checkbox"
                data-home-item
                checked={reopenSession}
                onchange={(event) => onreopensession(event.currentTarget.checked)}
            />
            Reopen last session at startup
        </label>
    </div>
</main>

<style>
    .home {
        position: relative;
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        background: var(--doc-bg);
        color: var(--ui-fg);
    }

    .home-menu {
        position: absolute;
        top: 6px;
        left: 6px;
    }

    .column {
        display: flex;
        flex-direction: column;
        gap: 28px;
        max-width: 600px;
        margin: 0 auto;
        padding: 56px 32px 32px;
    }

    .title {
        display: flex;
        align-items: center;
        gap: 12px;
    }

    h1 {
        margin: 0;
        font-family: var(--font-display);
        font-size: 26px;
        font-weight: 600;
    }

    .buttons {
        display: flex;
        gap: 8px;
        margin-bottom: -20px;
    }

    .button {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 32px;
        padding: 0 14px;
        font: inherit;
        color: var(--ui-fg);
        background: var(--button);
        border: 1px solid var(--button-border);
        border-radius: var(--radius);
    }

    .button:hover {
        background: var(--ui-hover);
    }

    .button.primary {
        color: var(--on-accent);
        background: var(--accent-emphasis);
        border-color: var(--accent-emphasis);
    }

    .hint {
        margin: 0;
        font-size: var(--ui-small);
        color: var(--ui-muted);
    }

    section {
        display: flex;
        flex-direction: column;
        gap: 6px;
    }

    h2 {
        margin: 0;
        font-size: 12px;
        font-weight: 600;
        color: var(--ui-muted);
    }

    .card {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 14px;
        background: var(--ui-sidebar);
        border: 1px solid var(--ui-border);
        border-radius: var(--radius-panel);
    }

    .card-text {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-width: 0;
    }

    .card-name {
        font-weight: 600;
    }

    .card-count {
        font-size: var(--ui-small);
        color: var(--ui-muted);
    }

    ul {
        margin: 0;
        padding: 0;
        list-style: none;
    }

    .recent {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        height: 32px;
        padding: 0 8px;
        font: inherit;
        color: var(--ui-fg);
        text-align: left;
        background: none;
        border: none;
        border-radius: var(--radius);
    }

    .recent:hover,
    .recent:focus-visible {
        background: var(--ui-hover);
    }

    .recent-icon {
        display: inline-flex;
        color: var(--ui-muted);
    }

    .recent-name {
        flex: none;
        font-weight: 500;
    }

    .recent-folder {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        font-size: var(--ui-small);
        color: var(--ui-muted);
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    /* Dimmed, but still read: --ui-muted meets AA on Home and on a row's hover (APP-9.1). */
    .gone .recent-name {
        font-weight: 400;
        color: var(--ui-muted);
    }

    .not-found {
        font-size: var(--ui-small);
        color: var(--ui-muted);
    }

    .reopen {
        display: flex;
        align-items: center;
        gap: 6px;
    }

    .button:focus-visible,
    .reopen input:focus-visible {
        outline: 2px solid var(--focus);
        outline-offset: 2px;
    }

    .recent:focus-visible {
        outline: 2px solid var(--focus);
        outline-offset: -2px;
    }
</style>
