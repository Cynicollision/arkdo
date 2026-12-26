<script lang="ts">
    import { onMount, tick, untrack } from 'svelte';
    import { MediaQuery } from 'svelte/reactivity';
    import DocumentView from './document/DocumentView.svelte';
    import { Find } from './document/find.svelte.ts';
    import { Outline } from './document/outline.svelte.ts';
    import { copySelection, selectAll, selectDocument } from './document/selection.ts';
    import { announce } from './lib/announce.svelte.ts';
    import Announcer from './lib/Announcer.svelte';
    import Bar from './lib/Bar.svelte';
    import { dropMessage, type DropMessage } from './lib/drop.ts';
    import DropOverlay from './lib/DropOverlay.svelte';
    import FindBar from './lib/FindBar.svelte';
    import { askForMenu, focusPart, keepFocus, partOf, preferDocument, stepPart } from './lib/focus.ts';
    import Home from './lib/Home.svelte';
    import OutlinePanel from './lib/Outline.svelte';
    import {
        closeWindow,
        finishClosing,
        getRecents,
        getSession,
        inspectPaths,
        menuPlace,
        onDocumentChanged,
        onDrag,
        onFolderChanged,
        onFolderScan,
        onClosing,
        onMenu,
        onOpenPaths,
        type OpenPaths,
        onRecentsChanged,
        onSettingsChanged,
        onSearch,
        onSwipe,
        onWindowClosed,
        pickDocuments,
        openLink,
        openPreferences,
        pickFolder,
        removeRecent,
        setMenuState,
        setWindowTitle,
        showContextMenu,
        startup,
        type Recent,
        type RecentList,
        type Recents,
        type Session,
        type Theme,
        type Width,
    } from './lib/core.ts';
    import { appMenuAnchor, shownMenuButton } from './lib/MenuButton.svelte';
    import {
        asksForMenu,
        commandHeld,
        followControl,
        isMac,
        pinched,
        shortcutFor,
        zoomsWebview,
        type Action,
    } from './lib/shortcuts.ts';
    import { scrolledDuring, watchSideways } from './lib/sideways.ts';
    import { Search } from './lib/search.svelte.ts';
    import SearchPanel from './lib/SearchPanel.svelte';
    import QuickOpen from './lib/QuickOpen.svelte';
    import StatusBar from './lib/StatusBar.svelte';
    import { Settings, showTheme } from './lib/settings.svelte.ts';
    import Sidebar from './lib/Sidebar.svelte';
    import TabRows from './lib/TabRows.svelte';
    import { labelText, tabLabels } from './lib/tabs.ts';
    import type { TreeRow } from './lib/tree.ts';
    import { CHECK_EVERY, Updates } from './lib/updates.svelte.ts';
    import { ANSWER_WAIT, inTime, WindowState, type Tab } from './lib/window-state.svelte.ts';

    const windowState = new WindowState(new Settings());
    /** Find in the document, which the window keeps as its tabs change (SRCH-1.7). */
    const find = new Find();
    /** The search of the folder's documents or the open ones, kept while its panel is closed (SRCH-2). */
    const search = new Search();
    /** The shown document's outline, which the window keeps as its tabs change (VIEW-8). */
    const outline = new Outline();
    /** What's known of a newer version of Arkdo, and what looking for one came to (APP-7.4). */
    const updates = new Updates(windowState.settings);
    let outlinePanel = $state<OutlinePanel>();
    /** The height of the bars over the document, which the find bar is under. */
    let barsHeight = $state(0);
    /** Why the window couldn't start, if it couldn't. */
    let coreFailed = $state<string>();

    /** The file dialog is open, so asking again (the menu and its shortcut both, say) opens no second one. */
    let picking = false;

    async function openFile(): Promise<void> {
        if (picking) return;
        picking = true;
        try {
            const paths = await pickDocuments();
            onceStarted(() => windowState.open(paths));
        } finally {
            picking = false;
        }
    }

    /** **Open Folder…** (FILE-2.2). Choosing a folder there replaces the open one without asking (FILE-3.3). */
    async function openFolder(): Promise<void> {
        if (picking) return;
        picking = true;
        try {
            const path = await pickFolder();
            if (path !== null) onceStarted(() => windowState.openFolder(path, { how: 'replace' }));
        } finally {
            picking = false;
        }
    }

    /** Opens a newer version's page in the browser (APP-7.4). */
    function openDownload(address: string): void {
        void openLink(address).catch((error: unknown) => {
            windowState.notice = `The page couldn't be opened: ${String(error)}`;
        });
    }

    /** Copies text, saying so if it couldn't. */
    async function copyText(text: string): Promise<void> {
        await navigator.clipboard.writeText(text).catch((error: unknown) => {
            windowState.notice = `That couldn't be copied: ${String(error)}`;
            throw error;
        });
        announce('Copied');
    }

    /** Zooms by steps, or back to 100%, saying the zoom, which only the status bar shows (APP-9.2). */
    function zoom(steps: number | undefined): void {
        void windowState.zoom(steps);
        announce(`Zoom ${windowState.settings.zoom}%`, 'zoom');
    }

    /**
     * Whether the window has a ☰ button for the app's menus rather than a menu bar: everywhere but the Mac, whose menu
     * bar is the system's (APP-3.5).
     */
    const menuButton = !isMac();

    /** Opens the app's menu at `x` and `y` in the window. */
    function appMenu(x: number, y: number): void {
        void showContextMenu({ kind: 'appMenu', x, y }).catch(() => undefined);
    }

    /** Opens the app's menu from the keyboard, under the ☰ button the window shows. */
    function openAppMenu(): void {
        const button = shownMenuButton();
        if (!button) return;
        const { x, y } = appMenuAnchor(button);
        appMenu(x, y);
    }

    /** Quick Open shows, over whatever the window has (SRCH-3). */
    let quickOpen = $state(false);
    /** The recent files it lists with no folder open (SRCH-3.4), as last read, without those that are gone. */
    let recentFiles = $state.raw<string[]>([]);
    /** Counts those reads, so an older one finishing late never replaces a newer one. */
    let recentReads = 0;
    const quickLists = $derived(quickOpen ? windowState.quickOpenLists(recentFiles) : undefined);

    function showQuickOpen(): void {
        if (quickOpen || !started || startingAgain || covered()) return;
        quickOpen = true;
        if (windowState.folder) return;
        // Looking at them can take a while on a slow share, so they join the list once they're read.
        const read = ++recentReads;
        void getRecents()
            .then(({ files }) => {
                if (read !== recentReads) return;
                recentFiles = files.filter(({ exists, unavailable }) => exists || unavailable).map(({ path }) => path);
            })
            .catch(() => undefined);
    }

    /** What leaves Quick Open showing: its own text's keys, and the zoom. Anything else the app does closes it. */
    const KEEPS_QUICK_OPEN: readonly Action[] = ['quick-open', 'select-all', 'zoom-in', 'zoom-out', 'actual-size'];

    function run(action: Action): void {
        if (!KEEPS_QUICK_OPEN.includes(action)) quickOpen = false;
        if (action.startsWith('width-')) void windowState.setWidth(action.slice('width-'.length) as Width);
        else if (action.startsWith('theme-')) void windowState.setTheme(action.slice('theme-'.length) as Theme);
        else if (action.startsWith('tab-list-')) {
            const tab = windowState.unpinnedTabs[Number(action.slice('tab-list-'.length))];
            if (tab) windowState.activate(tab);
        } else if (action.startsWith('tab-')) runOnTab(action, windowState.menuTab);
        else if (action.startsWith('tree-')) runOnRow(action, windowState.menuRow);
        switch (action) {
            case 'open-file':
                void openFile();
                return;
            case 'open-folder':
                void openFolder();
                return;
            case 'preferences':
                void openPreferences().catch((error: unknown) => {
                    windowState.notice = `The settings couldn't be opened: ${String(error)}`;
                });
                return;
            case 'check-for-updates':
                void updates.checkNow();
                return;
            case 'close-folder':
                void windowState.closeFolder();
                return;
            case 'reveal':
            case 'reveal-path':
                void windowState.reveal();
                return;
            case 'close-tab':
                // On the Mac, ⌘W with no tab open closes the window, as it does in Mac apps (TAB-4.1).
                if (isMac() && !windowState.active) void closeWindow().catch(() => undefined);
                else windowState.closeTab();
                return;
            case 'close-window':
                void closeWindow().catch(() => undefined);
                return;
            case 'next-tab':
                windowState.cycle(1);
                return;
            case 'previous-tab':
                windowState.cycle(-1);
                return;
            case 'move-tab-left':
                windowState.moveBy(-1);
                return;
            case 'move-tab-right':
                windowState.moveBy(1);
                return;
            case 'next-part':
            case 'previous-part': {
                const by = action === 'next-part' ? 1 : -1;
                // Quick Open goes first, if it shows.
                void tick().then(() => stepPart(by));
                return;
            }
            case 'reopen-tab':
                void windowState.reopenClosed();
                return;
            case 'back':
                void windowState.goBy(-1);
                return;
            case 'forward':
                void windowState.goBy(1);
                return;
            case 'find':
                if (findable()) find.ask();
                return;
            case 'find-next':
                if (findable()) find.step(1);
                return;
            case 'find-previous':
                if (findable()) find.step(-1);
                return;
            case 'search-folder':
                if (searchable && !covered()) search.ask(find.selected);
                return;
            case 'quick-open':
                showQuickOpen();
                return;
            case 'zoom-in':
                zoom(1);
                return;
            case 'zoom-out':
                zoom(-1);
                return;
            case 'actual-size':
                zoom(undefined);
                return;
            case 'select-all':
                selectAll();
                return;
            case 'select-document':
                selectDocument();
                return;
            case 'copy':
                void copySelection().catch((error: unknown) => {
                    windowState.notice = `That couldn't be copied: ${String(error)}`;
                });
                return;
            case 'copy-link':
                if (windowState.menuLink !== undefined) void copyText(windowState.menuLink).catch(() => undefined);
                return;
            case 'copy-path':
                if (windowState.document) void copyText(windowState.document.path).catch(() => undefined);
                return;
            case 'copy-relative-path': {
                const relative = windowState.document && windowState.relativePath(windowState.document.path);
                if (relative !== undefined) void copyText(relative).catch(() => undefined);
                return;
            }
            case 'show-sidebar':
                void toggleSidebar();
                return;
            case 'show-outline':
                void toggleOutline();
                return;
            case 'expand-all':
                windowState.folder?.expandAll();
                return;
            case 'collapse-all':
                windowState.folder?.collapseAll();
                return;
            case 'rescan':
                void windowState.rescan();
                return;
            case 'folder-reveal':
                if (windowState.folder) void windowState.reveal(windowState.folder.path);
                return;
            case 'recent-remove':
                if (menuRecent) void removeRecent(menuRecent.list, menuRecent.recent.path).catch(() => undefined);
                return;
            case 'recent-copy-path':
                if (menuRecent) void copyText(menuRecent.recent.path).catch(() => undefined);
                return;
            case 'recent-reveal':
                if (menuRecent) void windowState.reveal(menuRecent.recent.path);
                return;
            case 'copy-source':
                if (windowState.menuDiagram !== undefined) {
                    void copyText(windowState.menuDiagram).catch(() => undefined);
                }
                return;
        }
    }

    /** Whether an expanded diagram, or anything else that takes over the window, covers it. Quick Open doesn't. */
    function covered(): boolean {
        return document.querySelector('[aria-modal="true"]:not(.quick-open)') !== null;
    }

    /** Whether there's a document on screen to find in. */
    function findable(): boolean {
        return windowState.document !== undefined && !covered();
    }

    /** Whether there's something to search in: a folder, or a document (SRCH-2.2). */
    const searchable = $derived(windowState.folder !== undefined || windowState.active !== undefined);
    // The search goes with the last thing to search in, so Home has none.
    $effect(() => {
        if (!searchable) untrack(() => search.leave());
    });

    // While the panel shows, what's searched follows the folder and the tabs (SRCH-2.7).
    $effect(() => {
        if (!search.open) return;
        const targets = windowState.searchTargets(search.scope);
        untrack(() => search.setTargets(targets));
    });

    /** Opens a result's document, or switches to its tab, and takes the find bar to the match (SRCH-2.5). */
    function openResult(path: string, index: number): void {
        const target = search.target(path, index);
        if (!target) return;
        search.mark(path, index);
        find.goTo(target);
        void windowState.openDocument(path);
    }

    /**
     * **Show Sidebar**. The search panel goes with the sidebar, also when it only showed for the search (SRCH-2.1).
     * Showing it gives the tree the keyboard (TREE-2.8).
     */
    async function toggleSidebar(): Promise<void> {
        const searching = search.open;
        search.open = false;
        if (searching && !windowState.settings.sidebar) return;
        const toggled = windowState.toggleSidebar();
        await tick();
        if (treeShown && !covered()) focusPart('tree');
        await toggled;
    }

    /**
     * **Show Outline** (VIEW-8.4). Showing it gives it the keyboard, and hiding it gives the keyboard back to the
     * document, if the outline had it.
     */
    async function toggleOutline(): Promise<void> {
        // An expanded diagram over the window keeps the keyboard.
        if (!windowState.document || covered()) return;
        const showing = !windowState.settings.outline;
        const focused = document.activeElement?.closest('.outline') != null;
        const toggled = windowState.toggleOutline();
        await tick();
        if (showing) outlinePanel?.focus();
        else if (focused) outline.focusDocument();
        await toggled;
    }

    /** A tab menu's item, for the tab it was opened on (TAB-3). */
    function runOnTab(action: Action, tab: Tab | undefined): void {
        if (!tab || !windowState.tabs.includes(tab)) return;
        switch (action) {
            case 'tab-close':
                windowState.closeTab(tab);
                return;
            case 'tab-close-others':
                windowState.closeOthers(tab);
                return;
            case 'tab-close-right':
                windowState.closeToRight(tab);
                return;
            case 'tab-close-all':
                windowState.closeAll();
                return;
            case 'tab-close-unpinned':
                windowState.closeAll(tab);
                return;
            case 'tab-pin':
                windowState.pin(tab);
                return;
            case 'tab-unpin':
                windowState.unpin(tab);
                return;
            case 'tab-move-left':
                windowState.moveBy(-1, tab);
                return;
            case 'tab-move-right':
                windowState.moveBy(1, tab);
                return;
            case 'tab-copy-path':
                void copyText(tab.document.path).catch(() => undefined);
                return;
            case 'tab-reveal':
                void windowState.reveal(tab.document.path);
                return;
            case 'tab-copy-relative-path': {
                const relative = windowState.relativePath(tab.document.path);
                if (relative !== undefined) void copyText(relative).catch(() => undefined);
                return;
            }
        }
    }

    /**
     * A tree row's menu item, for the row it was opened on (TREE-2.5), while the tree still has it. The rows are made
     * anew whenever the tree changes, so it's found again by its key and path.
     */
    function runOnRow(action: Action, menuRow: TreeRow | undefined): void {
        const row = windowState.folder?.rows.find((other) => other.key === menuRow?.key && other.path === menuRow.path);
        if (!row) return;
        switch (action) {
            case 'tree-open':
                void windowState.openDocument(row.path);
                return;
            case 'tree-reveal':
                void windowState.reveal(row.path);
                return;
            case 'tree-copy-path':
                void copyText(row.path).catch(() => undefined);
                return;
            case 'tree-copy-relative-path':
                void copyText(row.relative).catch(() => undefined);
                return;
        }
    }

    /** What dropping what's dragged over the window will do, while it's there (FILE-3.5). */
    let dragged = $state<DropMessage>();
    /** Counts drags, so a slow look at one that's gone shows nothing. */
    let drags = 0;

    function dragEnter(paths: string[]): void {
        const drag = ++drags;
        void inspectPaths(paths)
            .then((inspected) => {
                if (drag === drags) dragged = dropMessage(inspected.map(({ kind }) => kind));
            })
            .catch(() => undefined);
    }

    function dragEnd(): void {
        drags++;
        dragged = undefined;
    }

    /** A tab's menu (TAB-3), with what Close Others, Close to the Right and Close Unpinned Tabs would close. */
    function tabMenu(tab: Tab, event: MouseEvent): void {
        windowState.menuTab = tab;
        const unpinned = windowState.unpinnedTabs;
        const row = windowState.rowOf(tab);
        void showContextMenu(
            {
                kind: 'tab',
                pinned: tab.pinned,
                others: !tab.pinned && unpinned.some((other) => other !== tab),
                right: !tab.pinned && unpinned.indexOf(tab) < unpinned.length - 1,
                unpinned: tab.pinned && unpinned.length > 0,
                moveLeft: row.indexOf(tab) > 0,
                moveRight: row.indexOf(tab) < row.length - 1,
                relative: windowState.relativePath(tab.document.path) !== undefined,
            },
            menuPlace(event),
        ).catch(() => undefined);
    }

    /** The ▾ list of the unpinned row's tabs, named as their tabs are (TAB-1.8, TAB-1.2, TAB-1.10). */
    function tabList(x: number, y: number): void {
        const labels = tabLabels(
            windowState.tabs.map((tab) => tab.document.path),
            windowState.folder,
        );
        const names = windowState.unpinnedTabs.map((tab) => {
            const label = labels[windowState.tabs.indexOf(tab)];
            return label ? labelText(label) : tab.document.name;
        });
        if (names.length === 0) return;
        const active = windowState.active ? windowState.unpinnedTabs.indexOf(windowState.active) : -1;
        void showContextMenu({ kind: 'tabList', names, active: active < 0 ? null : active, x, y }).catch(
            () => undefined,
        );
    }

    /** Whether a key press is typing in a field, where Ctrl+A selects the field's text. */
    function inField(event: KeyboardEvent): boolean {
        const target = event.target as HTMLElement | null;
        return target?.closest('input, textarea, [contenteditable="true"]') != null;
    }

    /** Alt is down, and nothing else has been pressed since, so letting it go opens the menus (APP-3.5). */
    let altAlone = false;

    function keydown(event: KeyboardEvent): void {
        // Held down, Alt repeats, which mustn't undo another key or a click cancelling it.
        if (event.key !== 'Alt') altAlone = false;
        else if (!event.repeat) altAlone = menuButton && !event.ctrlKey && !event.metaKey && !event.shiftKey;
        if (menuButton && event.key === 'F10' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            event.preventDefault();
            openAppMenu();
            return;
        }
        if (asksForMenu(event)) {
            event.preventDefault();
            askForMenu();
            return;
        }
        // Esc in the search panel closes it (SRCH-2.1).
        if (
            event.key === 'Escape' &&
            !event.defaultPrevented &&
            !event.isComposing &&
            partOf(event.target as Element | null) === 'search'
        ) {
            event.preventDefault();
            search.open = false;
            return;
        }
        // Esc closes the find bar wherever the focus is (SRCH-1.6), unless something over it or in it takes it first.
        if (event.key === 'Escape' && find.open && !event.defaultPrevented && !event.isComposing && !covered()) {
            event.preventDefault();
            find.close();
            return;
        }
        // Ctrl+Shift+− among them, which isn't one of the app's shortcuts.
        if (zoomsWebview(event)) event.preventDefault();
        const action = shortcutFor(event);
        if (!action || (action === 'select-all' && inField(event))) return;
        event.preventDefault();
        run(action);
    }

    function keyup(event: KeyboardEvent): void {
        if (event.key !== 'Alt' || !altAlone) return;
        altAlone = false;
        event.preventDefault();
        openAppMenu();
    }

    /**
     * Ctrl + mouse wheel zooms the document (APP-3.3), a step for each notch, and never the whole window. A touchpad
     * scrolls in smaller amounts, which add up to a step. Pinching the trackpad zooms too, its amounts being about
     * the percentage pinched, so a step takes {@link PINCH}.
     */
    const NOTCH = 100;
    const PINCH = 10;
    let wheeled = 0;
    function wheel(event: WheelEvent): void {
        const pinch = pinched(event);
        if (!pinch && !commandHeld(event)) {
            watchSideways(event);
            return;
        }
        event.preventDefault();
        if (!windowState.document) return;
        const delta = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY : event.deltaY * NOTCH;
        // Held to a step an event, so turning a mouse's wheel with Control held doesn't jump.
        wheeled += pinch ? Math.max(-NOTCH, Math.min(NOTCH, (delta * NOTCH) / PINCH)) : delta;
        const steps = Math.trunc(wheeled / NOTCH);
        if (steps === 0) return;
        wheeled -= steps * NOTCH;
        // Down is out, as in a browser.
        zoom(-steps);
    }

    /**
     * The mouse's back and forward buttons go back and forward (APP-3.3, TAB-5.3). Their press is stopped too, so the
     * webview never goes back itself.
     */
    function mousedown(event: MouseEvent): void {
        altAlone = false;
        if (event.button === 3 || event.button === 4) event.preventDefault();
    }

    function mouseup(event: MouseEvent): void {
        if (event.button !== 3 && event.button !== 4) return;
        event.preventDefault();
        run(event.button === 3 ? 'back' : 'forward');
    }

    /** The webview's own context menu never shows (APP-1.5). What has a menu, such as a tab, opens the app's itself. */
    function contextmenu(event: MouseEvent): void {
        event.preventDefault();
    }

    /** Why the settings couldn't be read, until it's dismissed (PREF-3.1). */
    let settingsNote = $state<string>();

    /** The settings come first, so a document never shows with the wrong ones. Settings that can't be read never stop it. */
    async function loadSettings(): Promise<void> {
        settingsNote = await windowState.settings
            .load()
            .catch((error: unknown) => `Your settings couldn't be read (${String(error)}), so the defaults are used.`);
    }

    /** The window has started: the last session is back, or isn't coming back, so Home can show (HOME-1.1). */
    let started = $state(false);
    /**
     * What the window was started with hasn't answered yet, as on a slow share, so Home doesn't show in its place, unless
     * the window has shown something else.
     */
    let answerDue = $state(false);
    $effect(() => {
        if (windowState.folder || windowState.active) answerDue = false;
    });
    /** The window has what it was started with, so it can be saved: before, it would count as emptied (HOME-3.2). */
    let restored = false;
    /** What Home shows: the last session and the recents (HOME-1). */
    let home = $state<{ last: Session | null; recents: Recents }>();
    /** The recent a menu was opened on, on Home (HOME-1.3). */
    let menuRecent: { list: RecentList; recent: Recent } | undefined;
    /** Counts loads of Home, so an older one finishing late never replaces a newer one. */
    let homeLoads = 0;

    /** Home shows when no folder and no tab is open (HOME-1.1), once the window has started. */
    const homeShown = $derived(started && !answerDue && !windowState.folder && !windowState.active);

    /**
     * Reads what Home shows, again whenever the recents change. The session is saved first, so the last session is
     * what the window had just before it was emptied (HOME-3.2). Home shows once the last session is read, keeping the
     * recents it had until they're read too, since a recent on a slow share can take a while to look at.
     */
    async function loadHome(): Promise<void> {
        const load = ++homeLoads;
        await windowState.saveSession();
        const recents = getRecents().catch((): Recents => ({ folders: [], files: [] }));
        const last = (await getSession().catch(() => ({ session: null }))).session;
        if (load !== homeLoads) return;
        home = { last, recents: home?.recents ?? { folders: [], files: [] } };
        const read = await recents;
        if (load === homeLoads) home = { last, recents: read };
    }

    $effect(() => {
        if (homeShown) void loadHome();
    });

    /** Why the last session couldn't be read, until it's dismissed (HOME-3.6). */
    let sessionNote = $state<string>();

    /** How often the session is saved while it changes, which is as much of it as a crash can lose (APP-4.5). */
    const SAVE_EVERY = 1000;

    /**
     * Starts the window: the settings first, then what the app was started with: a document alone, or else the last
     * session and what's given opened in it ({@link openAfresh}). After it opens what a second Arkdo or **Open Recent**
     * sent meanwhile, so nothing sent can lose to the session. From then on the session is saved as it changes.
     */
    async function begin(): Promise<void> {
        await loadSettings();
        const { paths, reload } = await startup();
        try {
            await openAfresh(paths, reload);
            restored = true;
        } finally {
            try {
                await openHeld();
            } finally {
                // Only now can Home show, so it doesn't flash before what the app was started with opens.
                started = true;
            }
        }
    }

    /**
     * Opens what Arkdo was opened with, in an empty window. A document opens alone, and the last session stays saved as
     * it was (HOME-3.3). Otherwise the last session comes back first, if **Reopen last session at startup** is on, or
     * always after **Reload Window** (HOME-3.2, APP-4.4), unless it was emptied before Arkdo quit, and a folder given
     * replaces the session's without asking. `alone` is whether a document opens alone, if that's been found out.
     */
    async function openAfresh(paths: string[], reload = false, alone?: boolean): Promise<void> {
        const last = await getSession().catch((error: unknown) => ({
            session: null,
            endedEmpty: false,
            note: `Your last session couldn't be read (${String(error)}).`,
        }));
        if (last.note) sessionNote = last.note;
        if (reload && (await windowState.restoreAlone())) return;
        windowState.alone = alone ?? (await windowState.opensAlone(paths));
        if (!windowState.alone && last.session && !last.endedEmpty && (reload || windowState.settings.reopenSession)) {
            // What came back is saved again, so what's gone is forgotten.
            await windowState.restore(last.session);
        } else {
            // A window left as it started saves nothing, so starting empty never counts as emptying it (HOME-3.2).
            windowState.markSessionSaved();
        }
        await openGiven(windowState.open(paths, 'replace'));
        // Kept for Reload Window at once, since the last session isn't what it would bring back.
        if (windowState.alone) await windowState.saveSession();
    }

    /** The newest of what's being opened as the window starts. */
    let given: Promise<void> | undefined;

    /** Waits for what's opened as the window starts, but not for a share that's slow to answer (HOME-3.5). */
    async function openGiven(opened: Promise<void>): Promise<void> {
        given = opened;
        answerDue = !windowState.folder && !windowState.active;
        const answered = () => {
            if (given === opened) answerDue = false;
        };
        opened.then(answered, answered);
        await inTime(opened);
    }

    /**
     * What's to open once the window has started, or has started again, in the order it came: what a second Arkdo,
     * Finder or **Open Recent** sent, and what was dropped or chosen in a dialog. Nothing once it has (FILE-1.2).
     */
    let held: (() => Promise<void>)[] | undefined = [];

    /** Opens something now, or once the window has started, so the session coming back never takes its place. */
    function onceStarted(open: () => Promise<void>): void {
        if (held) held.push(() => openGiven(open()));
        else void open();
    }

    /**
     * What the window had is hidden while it starts again, so it doesn't flash before what's opened shows, but not for
     * long: what's opened can be on a slow share. It's longer than looking at what's opened takes (`ANSWER_WAIT`), after
     * which what the window had is closed.
     */
    let startingAgain = $state(false);
    const HIDE_FOR = 2 * ANSWER_WAIT;

    /** Opens what's sent from outside the window, or brings it back from being closed (FILE-1.2, APP-8.4). */
    function openSent(sent: OpenPaths): void {
        if (held && sent.closed) held.push(() => comeBack(sent.paths));
        else if (sent.closed && (sent.paths.length > 0 || windowState.alone)) {
            held = [];
            startingAgain = true;
            // Nor does Home show while nothing is open, as at the start.
            started = false;
            const show = () => (startingAgain = false);
            const shown = setTimeout(show, HIDE_FOR);
            void comeBack(sent.paths)
                .finally(openHeld)
                .finally(() => {
                    clearTimeout(shown);
                    show();
                    started = true;
                });
        } else onceStarted(() => windowState.open(sent.paths, 'replace'));
    }

    /**
     * Opens what's sent in a window that was closed, as if Arkdo were starting (HOME-3.3): a document opens alone, and
     * a window opened for a document gives way to the last session. Otherwise the window goes on as it was.
     */
    async function comeBack(paths: string[]): Promise<void> {
        const alone = await windowState.opensAlone(paths);
        if (windowState.alone || alone) {
            await windowState.startAgain();
            await openAfresh(paths, false, alone);
        } else await openGiven(windowState.open(paths, 'replace'));
    }

    /** Opens what was sent while the window started, including what's sent while it does. */
    async function openHeld(): Promise<void> {
        try {
            for (let open = held?.shift(); open; open = held?.shift()) await open();
        } finally {
            // Whatever happened, what's sent from now on opens as it comes.
            held = undefined;
        }
    }

    /** Saves the session as the window closes, unless it hasn't started yet, when the last session stays as it was. */
    async function saveNow(): Promise<void> {
        if (restored) await windowState.saveSession();
    }

    /** An unexpected error outside the interface's own drawing, until it's dismissed (APP-4.4). */
    let unexpected = $state<string>();

    function windowError(event: ErrorEvent): void {
        unexpected = String(event.error ?? event.message);
    }

    function unhandledRejection(event: PromiseRejectionEvent): void {
        unexpected = String(event.reason);
    }

    /** **Reload Window**: starts the window again, which brings back the session as last saved (APP-4.4). */
    function reloadWindow(): void {
        window.location.reload();
    }

    onMount(() => {
        // Passive by default, which would let the webview zoom the whole window too.
        window.addEventListener('wheel', wheel, { passive: false });
        const unfollowControl = followControl();
        const letFocusGo = keepFocus();
        window.addEventListener('error', windowError);
        window.addEventListener('unhandledrejection', unhandledRejection);
        let unmounted = false;
        let stops: (() => void)[] = [];
        let saving: ReturnType<typeof setInterval> | undefined;
        let checking: ReturnType<typeof setInterval> | undefined;
        Promise.all([
            onDocumentChanged((change) => void windowState.changed(change)),
            onMenu(run),
            onDrag({
                enter: dragEnter,
                drop: (paths) => {
                    dragEnd();
                    // Only a drop asks before replacing the open folder, since it may not mean to (FILE-3.3).
                    onceStarted(() => windowState.open(paths));
                },
                leave: dragEnd,
            }),
            onFolderScan((scan) => windowState.scanned(scan)),
            onFolderChanged((change) => windowState.folderChanged(change)),
            // Open Recent's items and a second Arkdo's paths.
            onOpenPaths(openSent),
            onSearch((found) => search.take(found)),
            onSettingsChanged((change) => void windowState.settingsChanged(change)),
            onRecentsChanged(() => {
                if (homeShown) void loadHome();
            }),
            // The window closing, or Exit: the session is saved first, so nothing changed just before is lost.
            onClosing(() => {
                clearInterval(saving);
                void saveNow()
                    .finally(() => finishClosing())
                    .catch(() => undefined);
            }),
            // Closed on the Mac, the window is only hidden (APP-8.4), so it goes on as it was.
            onWindowClosed(() => {
                quickOpen = false;
                void saveNow();
            }),
            // Swiping the Mac's trackpad is Back and Forward (APP-3.3), unless it scrolled something sideways, or an
            // expanded diagram covers the window.
            onSwipe(({ by, duration }) => {
                if (!covered() && !quickOpen && !scrolledDuring(duration)) void windowState.goBy(by);
            }),
        ])
            .then(async (unlisten) => {
                stops = unlisten;
                if (unmounted) {
                    stops.forEach((stop) => stop());
                    return;
                }
                await begin();
                if (unmounted) return;
                saving = setInterval(() => void windowState.saveSession(), SAVE_EVERY);
                // Again while it runs, since on the Mac it can go on for weeks (APP-8.4).
                void updates.checkIfDue();
                checking = setInterval(() => void updates.checkIfDue(), CHECK_EVERY);
            })
            .catch((error: unknown) => (coreFailed = String(error)));
        return () => {
            window.removeEventListener('wheel', wheel);
            unfollowControl();
            letFocusGo();
            window.removeEventListener('error', windowError);
            window.removeEventListener('unhandledrejection', unhandledRejection);
            unmounted = true;
            clearInterval(saving);
            clearInterval(checking);
            stops.forEach((stop) => stop());
        };
    });

    /** The sidebar, or the search panel in its place, shows, so the ☰ button is in its header; otherwise it's in the status bar. */
    const treeShown = $derived(windowState.folder !== undefined && windowState.settings.sidebar);
    const sidebarShown = $derived(treeShown || search.open);

    $effect(() => {
        void setWindowTitle(windowState.title).catch(() => undefined);
    });

    const menuState = $derived({
        documentOpen: windowState.document !== undefined,
        folderOpen: windowState.folder !== undefined,
        severalTabs: windowState.tabs.length > 1,
        closedTabs: windowState.closed.length > 0,
        canGoBack: windowState.canGoBack,
        canGoForward: windowState.canGoForward,
        textBox: quickOpen || search.open,
    });
    $effect(() => {
        void setMenuState(menuState).catch(() => undefined);
    });

    // Light or dark as the window shows it: the one set, or the system's (APP-1.3), for the diagrams (DIAG-1.3).
    const systemDark = new MediaQuery('(prefers-color-scheme: dark)');
    const shownTheme = $derived(
        windowState.settings.theme === 'system' ? (systemDark.current ? 'dark' : 'light') : windowState.settings.theme,
    );

    $effect(() => showTheme(windowState.settings.theme));
</script>

<svelte:window
    onkeydown={keydown}
    onkeyup={keyup}
    onblur={() => (altAlone = false)}
    oncontextmenu={contextmenu}
    onmousedown={mousedown}
    onmouseup={mouseup}
/>

<svelte:boundary>
    <Announcer />
    <div class="window" class:starting-again={startingAgain}>
        {#if coreFailed !== undefined}
            <Bar kind="danger" message={`The app's core didn't answer: ${coreFailed}`} />
        {/if}
        {#if unexpected !== undefined}
            <Bar
                kind="danger"
                message={`Something went wrong: ${unexpected}`}
                actions={[{ label: 'Reload Window', run: reloadWindow }]}
                dismiss={() => (unexpected = undefined)}
            />
        {/if}
        {#if settingsNote !== undefined}
            <Bar kind="warn" message={settingsNote} dismiss={() => (settingsNote = undefined)} />
        {/if}
        {#if sessionNote !== undefined}
            <Bar kind="warn" message={sessionNote} dismiss={() => (sessionNote = undefined)} />
        {/if}
        {#if windowState.notice !== undefined}
            <Bar kind="info" message={windowState.notice} dismiss={() => (windowState.notice = undefined)} />
        {/if}
        {#if updates.notice}
            {@const { kind, message, download } = updates.notice}
            <Bar
                {kind}
                {message}
                actions={download === undefined ? [] : [{ label: 'Download', run: () => openDownload(download) }]}
                dismiss={() => updates.dismiss()}
            />
        {/if}
        {#if windowState.folder || windowState.active}
            <div class="main">
                {#if windowState.folder && treeShown}
                    <Sidebar
                        folder={windowState.folder}
                        active={windowState.document?.path}
                        width={windowState.settings.sidebarWidth}
                        onopen={(path) => void windowState.openDocument(path)}
                        onstop={() => void windowState.stopScan()}
                        onrescan={() => void windowState.rescan()}
                        onclose={() => void windowState.closeFolder()}
                        onrowmenu={(row, event) => {
                            windowState.menuRow = row;
                            void showContextMenu(
                                { kind: 'treeRow', document: row.kind === 'document' },
                                menuPlace(event),
                            ).catch(() => undefined);
                        }}
                        onfoldermenu={(x, y) =>
                            void showContextMenu({ kind: 'folderMenu', x, y }).catch(() => undefined)}
                        onresize={(width) => void windowState.setSidebarWidth(width)}
                        onappmenu={menuButton && !search.open ? appMenu : undefined}
                        onsearch={() => run('search-folder')}
                        hidden={search.open}
                    />
                {/if}
                {#if search.open}
                    <SearchPanel
                        {search}
                        folder={windowState.folder}
                        width={windowState.settings.sidebarWidth}
                        onopen={openResult}
                        onclose={() => (search.open = false)}
                        onresize={(width) => void windowState.setSidebarWidth(width)}
                        onappmenu={menuButton ? appMenu : undefined}
                    />
                {/if}
                <main class="document-area">
                    {#if dragged}
                        <DropOverlay drop={dragged} />
                    {/if}
                    {#if windowState.active}
                        <TabRows
                            tabs={windowState.tabs}
                            folder={windowState.folder}
                            active={windowState.active}
                            onactivate={(tab) => windowState.activate(tab)}
                            onclose={(tab) => windowState.closeTab(tab)}
                            onmove={(tab, pinned, index) => windowState.move(tab, pinned, index)}
                            onmenu={tabMenu}
                            onlist={tabList}
                        />
                    {/if}
                    {#if windowState.active && windowState.document}
                        <div class="document-row">
                            <div class="document-pane">
                                {#key windowState.document}
                                    <DocumentView
                                        {find}
                                        {outline}
                                        onbars={(height) => (barsHeight = height)}
                                        document={windowState.document}
                                        place={windowState.active.place}
                                        oncapture={(reader, gone) => {
                                            if (reader) windowState.reader = reader;
                                            else if (windowState.reader === gone) windowState.reader = undefined;
                                        }}
                                        onclose={() => windowState.closeTab()}
                                        onfollow={(target) => void windowState.follow(target)}
                                        onheading={(id) => windowState.goToHeading(id)}
                                        onwebimages={(value) => void windowState.setWebImages(value)}
                                        onreveal={() => void windowState.reveal()}
                                        onretry={() => void windowState.retry()}
                                        oncopycode={(code) => void copyText(code).catch(() => undefined)}
                                        zoom={windowState.settings.zoom}
                                        width={windowState.settings.width}
                                        font={windowState.settings.font}
                                        theme={shownTheme}
                                        onhover={(address) => (windowState.hoveredLink = address)}
                                        oncontextmenu={({ link, selection, diagram }, event) => {
                                            windowState.menuLink = link;
                                            windowState.menuDiagram = diagram;
                                            void showContextMenu(
                                                {
                                                    kind: 'document',
                                                    selection,
                                                    link: link !== undefined,
                                                    diagram: diagram !== undefined,
                                                },
                                                menuPlace(event),
                                            ).catch(() => undefined);
                                        }}
                                    />
                                {/key}
                                {#if find.open}
                                    <FindBar {find} top={barsHeight} />
                                {/if}
                            </div>
                            {#if windowState.settings.outline}
                                <OutlinePanel
                                    bind:this={outlinePanel}
                                    {outline}
                                    width={windowState.settings.outlineWidth}
                                    onchoose={(id) => windowState.goToHeading(id)}
                                    onclose={() => void toggleOutline()}
                                    onresize={(width) => void windowState.setOutlineWidth(width)}
                                />
                            {/if}
                        </div>
                    {/if}
                </main>
            </div>
            {#if windowState.document || (menuButton && !sidebarShown)}
                <StatusBar
                    path={windowState.document?.path}
                    link={windowState.hoveredLink}
                    zoom={windowState.settings.zoom}
                    oncopy={() => copyText(windowState.document?.path ?? '')}
                    onpathmenu={(event) =>
                        void showContextMenu(
                            {
                                kind: 'path',
                                relative: windowState.relativePath(windowState.document?.path ?? '') !== undefined,
                            },
                            menuPlace(event),
                        ).catch(() => undefined)}
                    onresetzoom={() => zoom(undefined)}
                    onappmenu={menuButton && !sidebarShown ? appMenu : undefined}
                />
            {/if}
        {:else}
            <div class="home-area">
                {#if dragged}
                    <DropOverlay drop={dragged} />
                {/if}
                {#if homeShown && home}
                    <Home
                        last={home.last}
                        recents={home.recents}
                        reopenSession={windowState.settings.reopenSession}
                        onopenfile={() => void openFile()}
                        onopenfolder={() => void openFolder()}
                        onreopen={(session) => void windowState.restore(session)}
                        onopenrecent={(list, recent) =>
                            void windowState.open([recent.path], list === 'folders' ? 'replace' : 'ask')}
                        onrecentmenu={(list, recent, event) => {
                            menuRecent = { list, recent };
                            void showContextMenu({ kind: 'recent', exists: recent.exists }, menuPlace(event)).catch(
                                () => undefined,
                            );
                        }}
                        onreopensession={(value) => void windowState.setReopenSession(value)}
                        onappmenu={menuButton ? appMenu : undefined}
                    />
                {/if}
            </div>
        {/if}
        {#if quickLists}
            <QuickOpen
                recent={quickLists.recent}
                all={quickLists.all}
                isOpen={(path) => windowState.tabOf(path) !== undefined}
                onopen={(path) => {
                    quickOpen = false;
                    preferDocument(windowState.openListed(path));
                }}
                onclose={() => (quickOpen = false)}
            />
        {/if}
    </div>
    {#snippet failed(error)}
        <!-- The interface couldn't be drawn, so it's replaced by this until the window starts again (APP-4.4). -->
        <main class="nothing-open" role="alert">
            <p>Something went wrong in Arkdo's window: {String(error)}</p>
            <button tabindex="0" type="button" class="primary" onclick={reloadWindow}>Reload Window</button>
        </main>
    {/snippet}
</svelte:boundary>

<style>
    .starting-again {
        visibility: hidden;
    }

    /*
     * Clicking the interface never selects its words, as in any app. The document (DocumentView) and the bars'
     * messages (Bar) can be selected. WebKit knows only the prefixed name.
     */
    .window {
        -webkit-user-select: none;
        user-select: none;
        display: flex;
        flex-direction: column;
        height: 100%;
    }

    .main {
        display: flex;
        flex: 1;
        min-height: 0;
    }

    .document-area {
        position: relative;
        display: flex;
        flex: 1;
        flex-direction: column;
        min-width: 0;
        background: var(--doc-bg);
    }

    /*
     * The document beside its outline. The document keeps at least 240 px, the outline narrowing first
     * (`SidebarFrame`), and the outline is left out while there's less than 120 px for it (VIEW-8.5).
     */
    .document-row {
        display: flex;
        flex: 1;
        min-height: 0;
        container-type: inline-size;
    }

    @container (width < 360px) {
        .document-row :global(.outline) {
            display: none;
        }
    }

    /* What the find bar floats over. */
    .document-pane {
        position: relative;
        flex: 1;
        min-width: 0;
        min-height: 0;
    }

    .home-area {
        position: relative;
        display: flex;
        flex: 1;
        flex-direction: column;
        min-height: 0;
        background: var(--doc-bg);
    }

    .nothing-open {
        position: relative;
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
</style>
