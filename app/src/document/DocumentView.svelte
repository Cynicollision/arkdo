<!--
    The document area: its bars, then the document itself. A reload is patched into the page in place, keeping the
    reader's place (VIEW-5.2, VIEW-5.3).
-->
<script lang="ts">
    import '@arkdo/render/document.css';
    import { untrack } from 'svelte';
    import Bar from '../lib/Bar.svelte';
    import type { WebImages, Width } from '../lib/core.ts';
    import type { OpenDocument } from '../lib/window-state.svelte.ts';
    import { ID_PREFIX, linkAddress, linkTarget, type Target } from './addresses.ts';
    import { patchDocument } from './patch.ts';
    import { capturePlace, restorePlace, type Place } from './place.ts';
    import { hasSelection } from './selection.ts';

    let {
        document: open,
        onclose,
        onfollow,
        onwebimages,
        zoom,
        width,
        onhover,
        oncontextmenu,
    }: {
        document: OpenDocument;
        /** The zoom, in percent (VIEW-6.3). */
        zoom: number;
        /** The column's width (VIEW-2.2). */
        width: Width;
        /** The pointer moved onto a link, with where it goes, or off one (APP-2.4). */
        onhover: (address: string | undefined) => void;
        /** The document was right-clicked, on a link (where it goes) or not, with text selected or not (VIEW-6.4). */
        oncontextmenu: (menu: { link: string | undefined; selection: boolean }) => void;
        onclose: () => void;
        /** A link to outside the document was followed (VIEW-3). */
        onfollow: (target: Target) => void;
        /** **Always Load** or **Don't Ask Again** in the web images bar (VIEW-4.4). */
        onwebimages: (value: WebImages) => void;
    } = $props();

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

    // A new zoom or width moves the text, so the reader's place is kept across it, as across a reload.
    let place: Place | undefined;
    $effect.pre(() => {
        void [zoom, width];
        untrack(() => {
            if (scroller && article) place = capturePlace(scroller, article);
        });
    });
    $effect(() => {
        void [zoom, width];
        untrack(() => {
            if (scroller && article && place) restorePlace(scroller, article, place);
            place = undefined;
        });
    });

    // Scrolls to the heading asked for, once the document is shown (VIEW-3.1, VIEW-3.2).
    $effect(() => {
        const request = open.scrollTo;
        if (!request || open.shown?.kind !== 'rendered' || !article || !scroller) return;
        const [area, target] = [scroller, article];
        untrack(() => {
            scrollToHeading(area, target, request.id);
            open.scrollTo = undefined;
        });
    });

    /**
     * Scrolls to the element with this id, or a link named so (`<a name>`), or to the top for none. A link written
     * with the prefix already (`#user-content-x`, copied from GitHub's page) finds its heading too.
     */
    function scrollToHeading(area: HTMLElement, target: HTMLElement, id: string | undefined): void {
        if (id === undefined) {
            area.scrollTop = 0;
            return;
        }
        const named = (element: Element, name: string) => element.id === name || element.getAttribute('name') === name;
        const candidates = [...target.querySelectorAll('[id], a[name]')];
        const unprefixed = id.slice(ID_PREFIX.length);
        const heading =
            candidates.find((element) => named(element, id)) ??
            candidates.find((element) => unprefixed.startsWith(ID_PREFIX) && named(element, unprefixed));
        heading?.scrollIntoView({ block: 'start' });
    }

    /**
     * A click in the document. A link is followed by the app, and never navigates the window, which would leave the
     * app (APP-5.5). A code block's **Copy** button copies its code (VIEW-1.4).
     */
    function click(event: MouseEvent): void {
        const target = event.target as Element | null;
        const link = target?.closest('a[href]');
        if (link) {
            event.preventDefault();
            follow(link.getAttribute('href') ?? '');
            return;
        }
        const code = target?.closest('.arkdo-copy')?.closest('.arkdo-code')?.querySelector('code');
        if (code) void navigator.clipboard.writeText(code.textContent);
    }

    /**
     * A middle click on a link would open it in a new window. Until tabs (M01 T6), where it opens a new tab
     * (TAB-5.1), it follows the link as a click does.
     */
    function auxclick(event: MouseEvent): void {
        const link = (event.target as Element | null)?.closest('a[href]');
        if (!link) return;
        event.preventDefault();
        if (event.button === 1) follow(link.getAttribute('href') ?? '');
    }

    /** The pointer moved onto or off a link (APP-2.4). */
    function pointerover(event: PointerEvent): void {
        const link = (event.target as Element | null)?.closest('a[href]');
        onhover(link ? linkAddress(link.getAttribute('href') ?? '', open.path) : undefined);
    }

    /** A right-click anywhere in the document area, its margins included, opens the document's menu (VIEW-6.4). */
    function contextmenu(event: MouseEvent): void {
        event.preventDefault();
        const shown = scroller?.querySelector<HTMLElement>('article');
        if (!shown) return;
        const link = (event.target as Element | null)?.closest('a[href]');
        oncontextmenu({
            link: link ? linkAddress(link.getAttribute('href') ?? '', open.path) : undefined,
            selection: hasSelection(shown),
        });
    }

    function follow(href: string): void {
        const target = linkTarget(href, open.path);
        if (target.kind === 'heading') open.goToHeading(target.id);
        else onfollow(target);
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
    {#if open.asksAboutWebImages}
        <Bar
            kind="info"
            message="This document has images from the web."
            actions={[
                { label: 'Load Images', run: () => void open.showWebImages() },
                { label: 'Always Load', run: () => onwebimages('always') },
                { label: "Don't Ask Again", run: () => onwebimages('never') },
            ]}
        />
    {/if}

    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="scroller" bind:this={scroller} oncontextmenu={contextmenu}>
        <!-- The column takes its share of the area, and the document in it is zoomed (VIEW-2.2, VIEW-6.3). -->
        <div class="column" class:full={width === 'full'} style:--share="{width}%" style:--zoom={zoom / 100}>
            {#if open.shown?.kind === 'rendered'}
                <!-- The renderer's HTML is sanitized (APP-5.3), and patched in by patchDocument. -->
                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
                <article
                    class="arkdo-document"
                    bind:this={article}
                    onclick={click}
                    onauxclick={auxclick}
                    onpointerover={pointerover}
                    onpointerleave={() => onhover(undefined)}
                ></article>
            {:else if open.shown?.kind === 'plain'}
                <article class="arkdo-document" bind:this={article}>
                    <pre class="plain">{open.shown.text}</pre>
                </article>
            {:else if open.shown?.kind === 'empty'}
                <article class="arkdo-document"><p class="empty">This file is empty.</p></article>
            {/if}
        </div>
    </div>
</div>

<style>
    .area {
        display: flex;
        flex: 1;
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

    /*
     * The column as M01-design.md sets it: its share of the area, padded, with its text never wider than 980 px at
     * 100% zoom, or the whole area for Full (VIEW-2.2). The document in it is zoomed (VIEW-6.3), so the cap grows
     * with the zoom.
     */
    .column {
        box-sizing: content-box;
        width: min(calc(var(--share) - 2 * var(--doc-padding)), calc(var(--doc-max-text) * var(--zoom)));
        margin: 0 auto;
        padding: var(--doc-padding);
    }

    .column.full {
        width: calc(100% - 2 * var(--doc-padding));
    }

    article {
        zoom: var(--zoom);
    }

    .plain {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
    }

    .empty {
        color: var(--doc-muted);
    }

    /*
     * An image held back (VIEW-4.2) or missing (VIEW-3.6) is a placeholder (M01-design.md, Document): a dashed box
     * with an icon and the alt text, inline, or a block 140 px high when the image has a paragraph of its own.
     */
    article :global(.arkdo-image-placeholder) {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        max-width: 100%;
        box-sizing: border-box;
        padding: 2px 8px;
        vertical-align: middle;
        color: var(--doc-muted);
        background: var(--doc-subtle);
        border: 1px dashed var(--doc-border);
        border-radius: 6px;
        overflow-wrap: anywhere;
    }

    article :global(.arkdo-image-placeholder[data-block]) {
        display: flex;
        justify-content: center;
        height: 140px;
    }

    article :global(.arkdo-image-placeholder svg) {
        flex: none;
    }

    article :global(.arkdo-image-placeholder[data-image='missing'] svg) {
        color: var(--alert-caution);
    }
</style>
