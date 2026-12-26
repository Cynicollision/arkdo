<!--
    The Preferences window (PREF-1), Settings on the Mac: every setting in one page, each taking effect as it's changed,
    here and in the main window. Esc, and Ctrl+W or ⌘W, close it.
-->
<script lang="ts">
    import { onMount } from 'svelte';
    import Announcer from './Announcer.svelte';
    import Bar from './Bar.svelte';
    import {
        closeWindow,
        onSettingsChanged,
        restoreDefaults,
        type Font,
        type Theme,
        type WebImages,
        type Width,
    } from './core.ts';
    import { Settings, showTheme } from './settings.svelte.ts';
    import { closesSmallWindow, isMac } from './shortcuts.ts';

    const THEMES: readonly [Theme, string][] = [
        ['system', 'System'],
        ['light', 'Light'],
        ['dark', 'Dark'],
    ];
    const FONTS: readonly [Font, string][] = [
        ['sans', 'Sans-serif'],
        ['serif', 'Serif'],
    ];
    const WIDTHS: readonly [Width, string][] = [
        ['full', 'Full'],
        ['90', 'Document, 90%'],
        ['80', 'Document, 80%'],
        ['70', 'Document, 70%'],
        ['60', 'Document, 60%'],
        ['50', 'Document, 50%'],
    ];
    const WEB_IMAGES: readonly [WebImages, string][] = [
        ['ask', 'Ask'],
        ['always', 'Always load'],
        ['never', 'Never load'],
    ];

    const settings = new Settings();
    /** The settings are read, so the controls never show a value that isn't the one set. */
    let loaded = $state(false);
    /** Why something couldn't be done, until it's dismissed. */
    let problem = $state<string>();
    /** The question before restoring the defaults shows, so asking again opens no second one. */
    let asking = $state(false);

    function saving(stored: Promise<void>): void {
        stored.then(
            () => (problem = undefined),
            (error: unknown) =>
                (problem = `The setting couldn't be saved, so it lasts until Arkdo closes: ${String(error)}`),
        );
    }

    function restore(): void {
        if (asking) return;
        asking = true;
        saving(restoreDefaults().finally(() => (asking = false)));
    }

    function keydown(event: KeyboardEvent): void {
        if (!closesSmallWindow(event)) return;
        event.preventDefault();
        void closeWindow().catch(() => undefined);
    }

    onMount(() => {
        let unmounted = false;
        let stop: (() => void) | undefined;
        // It listens before it reads them, so no change is missed between.
        onSettingsChanged((change) => settings.follow(change))
            .then(async (unlisten) => {
                stop = unlisten;
                if (unmounted) stop();
                else await settings.load();
            })
            .catch((error: unknown) => (problem = `Your settings couldn't be read: ${String(error)}`))
            .finally(() => (loaded = true));
        return () => {
            unmounted = true;
            stop?.();
        };
    });

    $effect(() => showTheme(settings.theme));
</script>

<svelte:window onkeydown={keydown} oncontextmenu={(event) => event.preventDefault()} />

{#snippet choice<T extends string>(
    name: string,
    label: string,
    options: readonly [T, string][],
    value: T,
    set: (value: T) => Promise<void>,
)}
    <div class="row">
        <span class="label" id="{name}-label">{label}</span>
        <div class="switch" role="radiogroup" aria-labelledby="{name}-label">
            {#each options as [option, text] (option)}
                <label class={['part', option === 'serif' && 'serif']}>
                    <input
                        tabindex="0"
                        type="radio"
                        {name}
                        value={option}
                        checked={value === option}
                        onchange={() => saving(set(option))}
                    />
                    <span>{text}</span>
                </label>
            {/each}
        </div>
    </div>
{/snippet}

{#snippet list<T extends string>(
    name: string,
    label: string,
    options: readonly [T, string][],
    value: T,
    set: (value: T) => Promise<void>,
    hint?: string,
)}
    <div class="row">
        <div class="label">
            <label for={name}>{label}</label>
            {#if hint}<span class="hint" id="{name}-hint">{hint}</span>{/if}
        </div>
        <select
            tabindex="0"
            id={name}
            {value}
            aria-describedby={hint ? `${name}-hint` : undefined}
            onchange={(event) => {
                const chosen = options[event.currentTarget.selectedIndex];
                if (chosen) saving(set(chosen[0]));
            }}
        >
            {#each options as [option, text] (option)}
                <option value={option}>{text}</option>
            {/each}
        </select>
    </div>
{/snippet}

<Announcer />
<main class="preferences">
    {#if problem !== undefined}
        <Bar kind="warn" message={problem} dismiss={() => (problem = undefined)} />
    {/if}
    {#if loaded}
        <div class="page">
            <section aria-labelledby="appearance">
                <h2 id="appearance">Appearance</h2>
                <div class="card">
                    {@render choice('theme', 'Theme', THEMES, settings.theme, (value) => settings.setTheme(value))}
                    <!-- Windows' webview eases the wheel itself. -->
                    {#if isMac()}
                        <label class="row">
                            <span class="label">Smooth scrolling with a mouse wheel</span>
                            <input
                                tabindex="0"
                                type="checkbox"
                                checked={settings.smoothScrolling}
                                onchange={(event) => saving(settings.setSmoothScrolling(event.currentTarget.checked))}
                            />
                        </label>
                    {/if}
                </div>
            </section>
            <section aria-labelledby="documents">
                <h2 id="documents">Documents</h2>
                <div class="card">
                    {@render list('width', 'Width', WIDTHS, settings.width, (value) => settings.setWidth(value))}
                    {@render choice('font', 'Font', FONTS, settings.font, (value) => settings.setFont(value))}
                    {@render list(
                        'web-images',
                        'Web images',
                        WEB_IMAGES,
                        settings.webImages,
                        (value) => settings.setWebImages(value),
                        'Images a document loads from the internet',
                    )}
                </div>
            </section>
            <section aria-labelledby="startup">
                <h2 id="startup">Startup</h2>
                <div class="card">
                    <label class="row">
                        <span class="label">Reopen last session at startup</span>
                        <input
                            tabindex="0"
                            type="checkbox"
                            checked={settings.reopenSession}
                            onchange={(event) => saving(settings.setReopenSession(event.currentTarget.checked))}
                        />
                    </label>
                    <label class="row">
                        <span class="label">Check for updates automatically</span>
                        <input
                            tabindex="0"
                            type="checkbox"
                            checked={settings.checkForUpdates}
                            onchange={(event) => saving(settings.setCheckForUpdates(event.currentTarget.checked))}
                        />
                    </label>
                </div>
            </section>
            <button tabindex="0" type="button" class="restore" disabled={asking} onclick={restore}>
                Restore Defaults…
            </button>
        </div>
    {/if}
</main>

<style>
    .preferences {
        display: flex;
        flex-direction: column;
        height: 100%;
        overflow-y: auto;
        /* Fixed, so the page is as high as its window (`small_window.rs`) whatever the system's font. */
        line-height: 16px;
        color: var(--ui-fg);
        background: var(--doc-bg);
        -webkit-user-select: none;
        user-select: none;
    }

    .page {
        display: flex;
        flex-direction: column;
        gap: 20px;
        padding: 20px 24px;
    }

    section {
        display: flex;
        flex-direction: column;
        gap: 6px;
    }

    h2 {
        margin: 0;
        font-size: var(--ui-small);
        font-weight: 600;
        color: var(--ui-muted);
    }

    .card {
        background: var(--ui-sidebar);
        border: 1px solid var(--ui-border);
        border-radius: var(--radius-panel);
    }

    .row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        min-height: 30px;
        padding: 8px 14px;
    }

    .row + .row {
        border-top: 1px solid var(--ui-border);
    }

    .label {
        display: flex;
        flex-direction: column;
    }

    .hint {
        font-size: var(--ui-small);
        color: var(--ui-muted);
    }

    select,
    .restore {
        height: 28px;
        padding: 0 10px;
        font: inherit;
        color: var(--ui-fg);
        background: var(--button);
        border: 1px solid var(--button-border);
        border-radius: var(--radius);
    }

    .restore {
        align-self: flex-end;
    }

    .restore:hover:not(:disabled) {
        background: var(--ui-hover);
    }

    .switch {
        display: flex;
        padding: 2px;
        background: var(--ui-hover);
        border-radius: var(--radius-tab);
    }

    .part {
        position: relative;
        cursor: pointer;
    }

    input[type='checkbox'] {
        margin: 0;
    }

    /* The radio button itself is drawn as its part of the switch, and still has the focus and the keys. */
    .part input {
        position: absolute;
        inset: 0;
        margin: 0;
        opacity: 0;
        cursor: pointer;
    }

    .part span {
        display: block;
        padding: 3px 12px;
        border-radius: var(--radius);
    }

    .part input:checked + span {
        background: var(--ui-raised);
        box-shadow: 0 0 0 1px var(--button-border);
    }

    .serif {
        font-family: var(--font-serif);
    }

    .part input:focus-visible + span,
    select:focus-visible,
    .restore:focus-visible,
    input[type='checkbox']:focus-visible {
        outline: 2px solid var(--focus);
        outline-offset: 2px;
    }
</style>
