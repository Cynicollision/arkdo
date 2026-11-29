<script lang="ts">
    import { render } from '@arkdo/render';
    import '@arkdo/render/document.css';

    const fixtures = import.meta.glob<string>('../../../packages/render/fixtures/*.md', {
        query: '?raw',
        import: 'default',
        eager: true,
    });
    const fixtureNames = Object.keys(fixtures).map((path) => path.replace(/^.*\//, ''));

    let name = $state(fixtureNames[0] ?? '');
    let source = $state(Object.values(fixtures)[0] ?? '');
    let theme = $state<'system' | 'light' | 'dark'>('system');
    let width = $state<'document' | 'full'>('document');
    let webImages = $state(false);
    let dragging = $state(false);

    let rendered = $state({ html: '', hasWebImages: false });
    $effect(() => {
        // A newer source wins over a render still running for an older one.
        let current = true;
        void render(source).then((result) => {
            if (current) rendered = result;
        });
        return () => {
            current = false;
        };
    });
    // The document view (T4) decides whether web images load (VIEW-4). Here it's a checkbox, to compare with GitHub.
    const html = $derived(
        webImages
            ? rendered.html.replace(/\sdata-src(set)?=/g, (_, set: string | undefined) => ` src${set ?? ''}=`)
            : rendered.html,
    );

    $effect(() => {
        if (theme === 'system') delete document.documentElement.dataset.theme;
        else document.documentElement.dataset.theme = theme;
    });

    function pickFixture(event: Event & { currentTarget: HTMLSelectElement }): void {
        name = event.currentTarget.value;
        source = Object.entries(fixtures).find(([path]) => path.endsWith(`/${name}`))?.[1] ?? '';
    }

    async function open(file: File | undefined): Promise<void> {
        if (!file) return;
        name = file.name;
        source = await file.text();
    }

    function drop(event: DragEvent): void {
        event.preventDefault();
        dragging = false;
        void open(event.dataTransfer?.files[0]);
    }
</script>

<svelte:window
    ondragover={(event) => {
        event.preventDefault();
        dragging = true;
    }}
    ondragleave={() => (dragging = false)}
    ondrop={drop}
/>

<div class="preview">
    <header>
        <strong>Renderer preview</strong>
        <label>
            Fixture
            <select value={fixtureNames.includes(name) ? name : ''} onchange={pickFixture}>
                {#if !fixtureNames.includes(name)}<option value="">{name}</option>{/if}
                {#each fixtureNames as fixture (fixture)}<option>{fixture}</option>{/each}
            </select>
        </label>
        <label>
            Open
            <input
                type="file"
                accept=".md,.markdown,text/markdown"
                onchange={(event) => open(event.currentTarget.files?.[0])}
            />
        </label>
        <label>
            Theme
            <select bind:value={theme}>
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
            </select>
        </label>
        <label>
            Width
            <select bind:value={width}>
                <option value="document">Document, 80%</option>
                <option value="full">Full</option>
            </select>
        </label>
        <label><input type="checkbox" bind:checked={webImages} /> Load web images</label>
        <span class="muted">or drop a file anywhere</span>
    </header>
    <main class:dragging>
        <!-- The renderer's HTML is sanitized (APP-5.3), so it goes in the page as it is. -->
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        <article class="arkdo-document" class:full={width === 'full'}>{@html html}</article>
    </main>
</div>

<style>
    .preview {
        display: grid;
        grid-template-rows: auto 1fr;
        height: 100%;
    }

    header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 16px;
        padding: 6px 12px;
        background: var(--ui-surface);
        border-bottom: 1px solid var(--ui-border);
    }

    label {
        display: flex;
        align-items: center;
        gap: 6px;
    }

    .muted {
        color: var(--ui-muted);
    }

    main {
        overflow: auto;
        background: var(--doc-bg);
    }

    main.dragging {
        outline: 2px dashed var(--accent);
        outline-offset: -8px;
    }

    /* The column as M01-design.md sets it: 80% of the area, its text never wider than 980 px. */
    article {
        box-sizing: content-box;
        width: min(calc(80% - 2 * var(--doc-padding)), var(--doc-max-text));
        margin: 0 auto;
        padding: var(--doc-padding);
    }

    article.full {
        width: auto;
        max-width: none;
    }
</style>
