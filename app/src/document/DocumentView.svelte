<!--
    The document area: its bars, then the document itself. A reload is patched into the page in place, keeping the
    reader's place (VIEW-5.2, VIEW-5.3), and its diagrams are drawn once it's shown (DIAG).
-->
<script lang="ts">
    import '@arkdo/render/document.css';
    import { untrack } from 'svelte';
    import Bar from '../lib/Bar.svelte';
    import type { Font, WebImages, Width } from '../lib/core.ts';
    import { isMac } from '../lib/shortcuts.ts';
    import type { OpenDocument, Reader } from '../lib/window-state.svelte.ts';
    import { ID_PREFIX, linkAddress, linkTarget, type Target } from './addresses.ts';
    import DiagramView from './DiagramView.svelte';
    import { drawDiagrams, drawingOf, sourceOf, type DiagramTheme, type Drawing } from './diagrams.ts';
    import './diagrams.css';
    import { patchDocument } from './patch.ts';
    import { forgetLanded, landOn, unmarkLanded } from './landed.ts';
    import { openAround } from './details.ts';
    import type { Find } from './find.svelte.ts';
    import type { Outline } from './outline.svelte.ts';
    import { capturePlace, holdPlace, restorePlace, type HeldPlace, type Place } from './place.ts';
    import { copyWithMath, hasSelection } from './selection.ts';
    import { markWide, unmarkWide } from './wide.ts';

    let {
        document: open,
        place: left,
        oncapture,
        onclose,
        onfollow,
        onheading,
        onwebimages,
        onreveal,
        onretry,
        oncopycode,
        zoom,
        width,
        font = 'sans',
        theme,
        find,
        outline,
        onbars,
        onhover,
        oncontextmenu,
    }: {
        document: OpenDocument;
        /** Where the reader left this document, to return to when it's shown (TAB-1.3). */
        place?: Place | undefined;
        /** Gives the window a way to ask where the reader is while this view is shown, and takes it back after. */
        oncapture?: (reader: Reader | undefined, gone?: Reader) => void;
        /** The zoom, in percent (VIEW-6.3). */
        zoom: number;
        /** The column's width (VIEW-2.2). */
        width: Width;
        /** The font of its body text and headings (VIEW-2.1). */
        font?: Font;
        /** Light or dark, as the window shows it, for the diagrams (DIAG-1.3). */
        theme: DiagramTheme;
        /** What's being found in the document (SRCH-1). */
        find?: Find;
        /** The outline of its headings (VIEW-8). */
        outline?: Outline;
        /** The bars over the document take up this height, in pixels. */
        onbars?: (height: number) => void;
        /** The pointer moved onto a link, with where it goes, or off one (APP-2.4). */
        onhover: (address: string | undefined) => void;
        /**
         * The document was right-clicked, on a link (where it goes) or not, with text selected or not (VIEW-6.4), and
         * on a diagram (its source) or not (DIAG-4.3).
         */
        oncontextmenu: (
            menu: { link: string | undefined; selection: boolean; diagram: string | undefined },
            event: MouseEvent,
        ) => void;
        onclose: () => void;
        /** A link to outside the document was followed (VIEW-3). */
        onfollow: (target: Target) => void;
        /** A link to a heading in the document, or its top for none, was followed (VIEW-3.2, TAB-5.2). */
        onheading: (id: string | undefined) => void;
        /** **Always Load** or **Don't Ask Again** in the web images bar (VIEW-4.4). */
        onwebimages: (value: WebImages) => void;
        /** **Reveal in File Explorer** (**Reveal in Finder** on the Mac), for a file too large to show (VIEW-7.6). */
        onreveal: () => void;
        /** **Retry** after the file couldn't be read (VIEW-7.5). Without it, the document is read again here. */
        onretry?: () => void;
        /** A code block's **Copy** button was pressed, with its code (VIEW-1.4). */
        oncopycode: (code: string) => void;
    } = $props();

    let scroller = $state<HTMLElement>();
    let article = $state<HTMLElement>();

    /**
     * Where the document area's top was on screen when it was last noted. Whatever comes or goes above it after, a
     * bar over the document such as **This file was deleted or moved.**, one of the window's own, or the pinned tabs'
     * row, scrolls the document by as much, so the text being read stays where it is on screen.
     */
    let areaTop: number | undefined;
    function noteTop(): void {
        areaTop = scroller?.getBoundingClientRect().top;
    }
    /** Scrolls the document by however far its area's top moved since it was noted. */
    function followTop(): void {
        if (!scroller) return;
        const top = scroller.getBoundingClientRect().top;
        const change = areaTop === undefined ? 0 : top - areaTop;
        areaTop = top;
        // At the very top, what came goes above the text, which is still read from its start.
        if (change === 0 || scroller.scrollTop <= 0) return;
        const mark = outline?.keep();
        scroller.scrollTop += change;
        mark?.();
    }
    // What comes or goes above the area changes its height, as the window's height stays.
    $effect(() => {
        if (!scroller) return;
        const area = scroller;
        noteTop();
        const observer = new ResizeObserver(followTop);
        observer.observe(area);
        return () => observer.disconnect();
    });

    /**
     * The place to go back to once what's to be shown is: where the reader left the document, the first time, and after
     * that where they were before a reload. A document that's empty for a moment has no place, so it's kept meanwhile.
     */
    let returning: Place | HeldPlace | undefined = untrack(() => left);
    /** Whether the document has been shown, and gone back to where it was left. */
    let returned = false;
    /** Marks the heading gone to in the outline again, after a reload moved the document (VIEW-8.3). */
    let markAgain: (() => void) | undefined;

    /** Where the reader is: while the document isn't shown, the place it will return to. */
    const reader: Reader = {
        document: untrack(() => open),
        place: () => {
            if (returned && scroller && article) return capturePlace(scroller, article);
            return returning && 'place' in returning ? returning.place : returning;
        },
    };
    $effect(() => {
        oncapture?.(reader);
        return () => oncapture?.(undefined, reader);
    });

    // The place is taken before the page changes, since plain text is changed with it, and what was shown may go.
    $effect.pre(() => {
        void open.shown;
        untrack(() => {
            if (!returned || !scroller || !article) return;
            returning = holdPlace(scroller, article);
            markAgain = outline?.keep();
        });
    });

    $effect(() => {
        const shown = open.shown;
        if ((shown?.kind !== 'rendered' && shown?.kind !== 'plain') || !article || !scroller) return;
        const [area, target] = [scroller, article];
        untrack(() => {
            const first = !returned;
            const place = returning;
            returning = undefined;
            returned = true;
            if (shown.kind === 'rendered') {
                unmarkWide(target);
                const markLanded = unmarkLanded();
                patchDocument(target, shown.html);
                markLanded();
                followLink(target);
                markWide(target);
            }
            if (place) restorePlace(area, target, place);
            // A document first shown is placed with the bars it has. A reload keeps the text where it was on screen,
            // whatever bar came or went with it, such as the web images bar or the end of a deleted file's.
            if (first) noteTop();
            else followTop();
            markAgain?.();
            markAgain = undefined;
        });
    });

    $effect(() => {
        if (!article) return;
        const shown = article;
        return () => forgetLanded(shown);
    });

    // Which blocks are too wide for the document changes as it's zoomed or resized, or a `<details>` in it opens.
    $effect(() => {
        if (!article) return;
        const shown = article;
        const observer = new ResizeObserver(() => markWide(shown));
        observer.observe(shown);
        return () => observer.disconnect();
    });

    // What's found follows the document shown, once it's patched in (SRCH-1.6). A file too large or empty has nothing
    // to find in.
    $effect(() => {
        const kind = open.shown?.kind;
        if (!find || !article || !scroller || (kind !== 'rendered' && kind !== 'plain')) return;
        const [finder, shown] = [find, { scroller, article, path: open.path, reading: () => open.reading }];
        untrack(() => finder.show(shown));
    });
    // A result of the folder's search waits for a reload, which may end with nothing new shown (SRCH-2.5).
    $effect(() => {
        if (find && !open.reading) untrack(() => find.settled());
    });
    $effect(() => {
        if (!find || !article) return;
        const [finder, shown] = [find, article];
        return () => finder.gone(shown);
    });

    // The outline reads the headings once the document is patched in, and follows reloads (VIEW-8.1, VIEW-8.3).
    $effect(() => {
        const kind = open.shown?.kind;
        if (!outline || !scroller) return;
        const [outlined, area, shown] = [outline, scroller, kind === 'rendered' ? article : undefined];
        untrack(() => outlined.show(area, shown));
    });
    $effect(() => {
        if (!outline || !scroller) return;
        const [outlined, area] = [outline, scroller];
        return () => outlined.gone(area);
    });

    // The diagrams are drawn after each patch, and again in the other theme when it changes (DIAG-1.3, DIAG-3.1).
    // Each is put in its place keeping the reader's (DIAG-3.2). A newer pass stops an older one, and so does the view
    // going away.
    let passes = 0;
    /** Counts drawings put in place, so the expanded view shows the newest (DIAG-4.2). */
    let drawings = $state(0);
    $effect(() => {
        void open.shown;
        const shown = theme;
        if (!article || !scroller) return;
        const [area, target] = [scroller, article];
        const pass = ++passes;
        untrack(() => {
            void drawDiagrams(
                target,
                shown,
                () => pass === passes,
                (put) => {
                    const place = holdPlace(area, target);
                    const mark = outline?.keep();
                    put();
                    if (place) restorePlace(area, target, place);
                    mark?.();
                    drawings++;
                },
            );
        });
        return () => {
            passes++;
        };
    });

    /** The diagram expanded to fill the window (DIAG-4.1), until it's closed. */
    let expanded = $state<HTMLElement>();
    const expandedDrawing = $derived.by((): { drawing: Drawing; source: string } | undefined => {
        void drawings;
        const drawing = expanded && drawingOf(expanded);
        return expanded && drawing ? { drawing, source: sourceOf(expanded) } : undefined;
    });

    // The expanded diagram went with a reload (deleted, or the document no longer rendered), so its view closes too.
    $effect(() => {
        void open.shown;
        untrack(() => {
            if (expanded && !expanded.isConnected) expanded = undefined;
        });
    });

    /** Closes the expanded view, and gives the focus back to its diagram's expand button, if it's still there. */
    function closeExpanded(): void {
        const diagram = expanded;
        expanded = undefined;
        diagram?.querySelector<HTMLElement>('.arkdo-expand')?.focus();
    }

    // A new zoom, width or font moves the text, so the reader's place is kept across it, as across a reload.
    let place: HeldPlace | undefined;
    let mark: (() => void) | undefined;
    $effect.pre(() => {
        void [zoom, width, font];
        untrack(() => {
            if (!scroller || !article) return;
            place = holdPlace(scroller, article);
            mark = outline?.keep();
        });
    });
    $effect(() => {
        void [zoom, width, font];
        untrack(() => {
            if (scroller && article && place) restorePlace(scroller, article, place);
            mark?.();
            [place, mark] = [undefined, undefined];
        });
    });

    // Scrolls to the heading asked for, once the document is shown (VIEW-3.1, VIEW-3.2), or back to a place left
    // (TAB-5.3). A heading that isn't there while the document is read again may be about to be.
    $effect(() => {
        const request = open.scrollTo;
        const kind = open.shown?.kind;
        const reading = open.reading;
        if (!request || (kind !== 'rendered' && kind !== 'plain') || !article || !scroller) return;
        const [area, target] = [scroller, article];
        untrack(() => {
            let heading: Element | undefined;
            if ('id' in request) heading = scrollToHeading(area, target, request.id);
            else if (request.place) restorePlace(area, target, request.place);
            else area.scrollTop = 0;
            if ('id' in request && request.id !== undefined && !heading && reading) return;
            // The outline marks where this went, also when the document didn't move (VIEW-8.3).
            outline?.wentTo(heading);
            // The keyboard goes with it, unless something else has it, as the outline does.
            const focused = document.activeElement;
            if (heading && (!focused || focused === document.body || area.contains(focused)))
                landOn(heading as HTMLElement);
            open.scrollTo = undefined;
            noteTop();
        });
    });

    /**
     * Scrolls to the element with this id, or a link named so (`<a name>`), or to the top for none. A link written
     * with the prefix already (`#user-content-x`, copied from GitHub's page) finds its heading too. Returns what it
     * scrolled to, if anything.
     */
    function scrollToHeading(area: HTMLElement, target: HTMLElement, id: string | undefined): Element | undefined {
        if (id === undefined) {
            area.scrollTop = 0;
            return undefined;
        }
        const named = (element: Element, name: string) => element.id === name || element.getAttribute('name') === name;
        const candidates = [...target.querySelectorAll('[id], a[name]')];
        const unprefixed = id.slice(ID_PREFIX.length);
        const heading =
            candidates.find((element) => named(element, id)) ??
            candidates.find((element) => unprefixed.startsWith(ID_PREFIX) && named(element, unprefixed));
        // A heading in a closed `<details>` has no place to go to until it's opened, as the browser does for a link.
        if (heading) openAround(heading);
        heading?.scrollIntoView({ block: 'start' });
        return heading;
    }

    /**
     * A click in the document. A link is followed by the app, and never navigates the window, which would leave the
     * app (APP-5.5). A link to another document always opens it in a tab of its own (TAB-5.1), so a Ctrl+click
     * does what a click does. A code block's **Copy** button copies its code (VIEW-1.4), and a diagram's expand
     * button expands it (DIAG-4.1).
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
        if (code) oncopycode(code.textContent);
        const diagram = target?.closest('.arkdo-expand')?.closest<HTMLElement>('.arkdo-mermaid');
        if (diagram) expanded = diagram;
    }

    /**
     * A middle click on a link would open it in a new window. It follows the link as a click does, which opens a
     * document in a tab of its own (TAB-5.1).
     */
    function auxclick(event: MouseEvent): void {
        const link = (event.target as Element | null)?.closest('a[href]');
        if (!link) return;
        event.preventDefault();
        if (event.button === 1) follow(link.getAttribute('href') ?? '');
    }

    /** Where the link under the pointer goes, and the one the keyboard is on (APP-2.4). */
    let pointed: string | undefined;
    let focused: string | undefined;

    function addressAt(event: Event): string | undefined {
        const link = (event.target as Element | null)?.closest('a[href]');
        return link ? linkAddress(link.getAttribute('href') ?? '', open.path) : undefined;
    }

    /** The pointer moved onto or off a link. */
    function pointTo(address: string | undefined): void {
        pointed = address;
        onhover(pointed ?? focused);
    }

    /** A reload can take away the link the keyboard is on, which says nothing, or change where it goes. */
    function followLink(shown: HTMLElement): void {
        if (focused === undefined) return;
        const link = document.activeElement?.closest('a[href]');
        focusOn(link && shown.contains(link) ? linkAddress(link.getAttribute('href') ?? '', open.path) : undefined);
    }

    /** The keyboard went to a link, or off one. A click gives it to the link too, which says nothing new. */
    function focusOn(address: string | undefined): void {
        focused = address;
        onhover(focused ?? pointed);
    }

    /** A right-click anywhere in the document area, its margins included, opens the document's menu (VIEW-6.4). */
    function contextmenu(event: MouseEvent): void {
        event.preventDefault();
        const shown = scroller?.querySelector<HTMLElement>('article');
        if (!shown) return;
        const link = (event.target as Element | null)?.closest('a[href]');
        const diagram = (event.target as Element | null)?.closest('.arkdo-mermaid');
        oncontextmenu(
            {
                link: link ? linkAddress(link.getAttribute('href') ?? '', open.path) : undefined,
                selection: hasSelection(shown),
                diagram: diagram ? sourceOf(diagram) : undefined,
            },
            event,
        );
    }

    /** A size in bytes as megabytes, to one decimal place. */
    function megabytes(size: number): string {
        return `${(size / (1024 * 1024)).toFixed(1)} MB`;
    }

    function follow(href: string): void {
        const target = linkTarget(href, open.path);
        if (target.kind === 'heading') onheading(target.id);
        else onfollow(target);
    }
</script>

<svelte:document oncopy={copyWithMath} />

<div class="area">
    <div class="bars" bind:clientHeight={() => undefined, (height) => onbars?.(height ?? 0)}>
        {#if open.deleted}
            <Bar
                kind="warn"
                message="This file was deleted or moved."
                actions={[{ label: 'Close Tab', run: onclose }]}
            />
        {/if}
        {#if open.readError !== undefined}
            <Bar
                kind="danger"
                message={`This file can't be read: ${open.readError}`}
                actions={[{ label: 'Retry', run: () => (onretry ? onretry() : void open.load(false)) }]}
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
        {:else if open.shown?.kind === 'tooLarge'}
            <Bar
                kind="info"
                message={`This file is too large to show (${megabytes(open.shown.size)}).`}
                actions={[{ label: isMac() ? 'Reveal in Finder' : 'Reveal in File Explorer', run: onreveal }]}
            />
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
    </div>

    <!-- It has the keyboard while a document is read, so the arrow keys scroll it (APP-3.2). -->
    <div
        class="scroller"
        data-part="document"
        id="document-panel"
        role="tabpanel"
        aria-label={open.name}
        tabindex="-1"
        bind:this={scroller}
        oncontextmenu={contextmenu}
        onscroll={() => outline?.follow()}
    >
        <!-- The column takes its share of the area, and the document in it is zoomed (VIEW-2.2, VIEW-6.3). -->
        <div
            class="column"
            class:full={width === 'full'}
            class:serif={font === 'serif'}
            style:--share="{width}%"
            style:--zoom={zoom / 100}
        >
            {#if open.shown?.kind === 'rendered'}
                <!-- The renderer's HTML is sanitized (APP-5.3), and patched in by patchDocument. -->
                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
                <article
                    class="arkdo-document"
                    bind:this={article}
                    onclick={click}
                    onauxclick={auxclick}
                    onpointerover={(event) => pointTo(addressAt(event))}
                    onpointerleave={() => pointTo(undefined)}
                    onfocusin={(event) =>
                        focusOn((event.target as Element).matches(':focus-visible') ? addressAt(event) : undefined)}
                    onfocusout={() => focusOn(undefined)}
                ></article>
            {:else if open.shown?.kind === 'plain'}
                <article class="arkdo-document" data-plain bind:this={article}>
                    <pre class="plain">{open.shown.text}</pre>
                </article>
            {:else if open.shown?.kind === 'empty'}
                <article class="arkdo-document"><p class="empty">This file is empty.</p></article>
            {/if}
        </div>
    </div>
</div>

{#if expandedDrawing}
    <DiagramView
        drawing={expandedDrawing.drawing}
        source={expandedDrawing.source}
        onclose={closeExpanded}
        onfollow={(href) => {
            closeExpanded();
            follow(href);
        }}
        oncontextmenu={(event) =>
            oncontextmenu({ link: undefined, selection: false, diagram: expandedDrawing?.source }, event)}
    />
{/if}

<style>
    .area {
        display: flex;
        flex: 1;
        flex-direction: column;
        height: 100%;
        min-height: 0;
    }

    .bars {
        flex: none;
    }

    /*
     * The browser's scroll anchoring keeps the text being read still as an image above it loads and takes its size,
     * in Chromium and WebKit alike, so it stays on.
     */
    .scroller {
        flex: 1;
        min-height: 0;
        overflow: auto;
        overscroll-behavior-x: none;
        -webkit-user-select: text;
        user-select: text;
        overflow-anchor: auto;
        background: var(--doc-bg);
    }

    /* Given the keyboard, it shows no ring, as a page in a browser doesn't, nor does a heading gone to. */
    .scroller:focus,
    article :global([tabindex='-1']:focus) {
        outline: none;
    }

    /*
     * The column as 02-architecture.md sets it: its share of the area, padded, with its text never wider than 980 px at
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

    /* The document's two fonts, which `document.css` sets its text and headings in. Code keeps its own. */
    .column.serif {
        --font-doc: var(--font-serif);
        --font-display: var(--font-serif);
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
     * An image held back (VIEW-4.2) or missing (VIEW-3.6) is a placeholder: a dashed box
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
