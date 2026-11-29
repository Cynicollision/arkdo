<!--
    The document area: its bars, then the document itself. A reload is patched into the page in place, keeping the
    reader's place (VIEW-5.2, VIEW-5.3).
-->
<script lang="ts">
    import '@arkdo/render/document.css';
    import { untrack } from 'svelte';
    import Bar from '../lib/Bar.svelte';
    import type { OpenDocument } from '../lib/window-state.svelte.ts';
    import { patchDocument } from './patch.ts';
    import { capturePlace, restorePlace } from './place.ts';

    let { document: open, onclose }: { document: OpenDocument; onclose: () => void } = $props();

    let scroller = $state<HTMLElement>();
    let article = $state<HTMLElement>();

    $effect(() => {
        const shown = open.shown;
        if (shown?.kind !== 'rendered' || !article || !scroller) return;
        const [area, target] = [scroller, article];
        untrack(() => {
            const place = capturePlace(area, target);
            patchDocument(target, shown.html);
            if (place) restorePlace(area, target, place);
        });
    });

    /**
     * A click in the document. A code block's **Copy** button copies its code (VIEW-1.4). A link never navigates the
     * window, which would leave the app (APP-5.5): until links are handled (M01 T4b), clicking one does nothing.
     */
    function click(event: MouseEvent): void {
        const target = event.target as Element | null;
        if (target?.closest('a[href]')) {
            event.preventDefault();
            return;
        }
        const code = target?.closest('.arkdo-copy')?.closest('.arkdo-code')?.querySelector('code');
        if (code) void navigator.clipboard.writeText(code.textContent);
    }

    /** A middle click on a link would open it in a new window. */
    function auxclick(event: MouseEvent): void {
        if ((event.target as Element | null)?.closest('a[href]')) event.preventDefault();
    }
</script>

<div class="area">
    {#if open.deleted}
        <Bar kind="warn" message="This file was deleted or moved." actions={[{ label: 'Close Tab', run: onclose }]} />
    {/if}
    {#if open.readError !== undefined}
        <Bar
            kind="danger"
            message={`This file can't be read: ${open.readError}`}
            actions={[{ label: 'Retry', run: () => void open.load(false) }]}
        />
    {/if}
    {#if open.notUtf8}
        <Bar kind="warn" message="This file isn't UTF-8, so some characters may be wrong." />
    {/if}
    {#if open.shown?.kind === 'plain' && open.shown.reason === 'tooLarge'}
        <Bar
            kind="info"
            message="This file is too large to render quickly, so it's shown as plain text."
            actions={[{ label: 'Render Anyway', run: () => void open.showAnyway() }]}
        />
    {:else if open.shown?.kind === 'plain' && open.shown.reason === 'failed'}
        <Bar kind="danger" message={`This document couldn't be rendered: ${open.shown.error}`} />
    {/if}

    <div class="scroller" bind:this={scroller}>
        {#if open.shown?.kind === 'rendered'}
            <!-- The renderer's HTML is sanitized (APP-5.3), and patched in by patchDocument. -->
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
            <article class="arkdo-document" bind:this={article} onclick={click} onauxclick={auxclick}></article>
        {:else if open.shown?.kind === 'plain'}
            <article class="arkdo-document"><pre class="plain">{open.shown.text}</pre></article>
        {:else if open.shown?.kind === 'empty'}
            <article class="arkdo-document"><p class="empty">This file is empty.</p></article>
        {/if}
    </div>
</div>

<style>
    .area {
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: 0;
    }

    .scroller {
        flex: 1;
        min-height: 0;
        overflow: auto;
        background: var(--doc-bg);
    }

    /* The column as M01-design.md sets it: 80% of the area, its text never wider than 980 px (VIEW-2.2). */
    article {
        box-sizing: content-box;
        width: min(calc(80% - 2 * var(--doc-padding)), var(--doc-max-text));
        margin: 0 auto;
        padding: var(--doc-padding);
    }

    .plain {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
    }

    .empty {
        color: var(--doc-muted);
    }
</style>
