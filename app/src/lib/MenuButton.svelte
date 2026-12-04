<!--
    The ☰ button that opens the app's menu, the items of File, View and Go, where the window has no menu bar (APP-3.5,
    M01-design.md, The window). The window shows one at a time: in the sidebar's header, else in the status bar, or on
    the start screen. Alt and F10 open the menu from the keyboard, under the button shown (`appMenuAnchor`).
-->
<script lang="ts" module>
    /** Where the menu opens for a ☰ button: its left, and its bottom, or its top for one at the window's foot. */
    export function appMenuAnchor(button: Element): { x: number; y: number } {
        const { left, top, bottom } = button.getBoundingClientRect();
        return { x: left, y: button.getAttribute('data-app-menu') === 'above' ? top : bottom };
    }

    /** The ☰ button the window shows, if it shows one. */
    export function shownMenuButton(): Element | null {
        return document.querySelector('[data-app-menu]');
    }
</script>

<script lang="ts">
    import Icon from './Icon.svelte';

    let {
        onopen,
        above = false,
        compact = false,
    }: {
        /** Opens the menu at `x` and `y`, in the window. */
        onopen: (x: number, y: number) => void;
        /** The menu opens from the button's top rather than under it, for a button at the window's foot. */
        above?: boolean;
        /** 20 px high, for the status bar, rather than 26. */
        compact?: boolean;
    } = $props();
</script>

<button
    type="button"
    class="menu-button"
    class:compact
    aria-label="Menu"
    title="Menu (Alt)"
    aria-haspopup="menu"
    data-app-menu={above ? 'above' : 'below'}
    onclick={(event) => {
        const { x, y } = appMenuAnchor(event.currentTarget);
        onopen(x, y);
    }}
>
    <Icon name="three-bars" />
</button>

<style>
    .menu-button {
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: 26px;
        height: 26px;
        padding: 0;
        color: var(--ui-muted);
        background: none;
        border: none;
        border-radius: var(--radius);
    }

    .compact {
        width: 24px;
        height: 20px;
    }

    .menu-button:hover {
        color: var(--ui-fg);
        background: var(--ui-hover);
    }

    .menu-button:focus-visible {
        outline: 2px solid var(--focus);
        outline-offset: -2px;
    }
</style>
