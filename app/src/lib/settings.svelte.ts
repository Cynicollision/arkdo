/**
 * The app's settings, as the core stores them (PREF). A change takes effect at once and is stored (PREF-1.2). If it
 * can't be stored, it still holds until the app quits.
 */
import {
    getSettings,
    updateSettings,
    type Font,
    type Settings as Stored,
    type Theme,
    type WebImages,
    type Width,
} from './core.ts';

/** The zoom's limits and step, in percent (VIEW-6.3). */
export const ZOOM_MIN = 50;
export const ZOOM_MAX = 300;
export const ZOOM_STEP = 10;

/** The sidebar's limits and default width, in pixels (TREE-2.6). */
export const SIDEBAR_MIN = 160;
export const SIDEBAR_MAX = 600;
export const SIDEBAR_DEFAULT = 260;

/** A sidebar width in whole pixels, within its limits. */
export function sidebarWidth(width: number): number {
    return Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(width)));
}

/** The outline's limits and default width, in pixels (VIEW-8.5). */
export const OUTLINE_MIN = 160;
export const OUTLINE_MAX = 600;
export const OUTLINE_DEFAULT = 240;

/** An outline width in whole pixels, within its limits. */
export function outlineWidth(width: number): number {
    return Math.min(OUTLINE_MAX, Math.max(OUTLINE_MIN, Math.round(width)));
}

/** Shows the page in a theme: the system's light or dark, or the one set (APP-1.3). The core sets the windows' own. */
export function showTheme(theme: Theme): void {
    if (theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
}

export class Settings {
    /** Whether a document's images from the web load (VIEW-4.1). */
    webImages = $state<WebImages>('ask');
    /** The document column's width (VIEW-2.2). */
    width = $state<Width>('80');
    /** Light or dark, or as the system is (APP-1.3). */
    theme = $state<Theme>('system');
    /** The document's font (VIEW-2.1). */
    font = $state<Font>('sans');
    /** The document's zoom, in percent (VIEW-6.3). */
    zoom = $state(100);
    /** Whether the sidebar shows while a folder is open (TREE-2.6). */
    sidebar = $state(true);
    /** The sidebar's width, in pixels (TREE-2.6). */
    sidebarWidth = $state(SIDEBAR_DEFAULT);
    /** Whether the outline shows beside a document (VIEW-8.5). */
    outline = $state(false);
    /** The outline's width, in pixels (VIEW-8.5). */
    outlineWidth = $state(OUTLINE_DEFAULT);
    /** **Reopen last session at startup** (PREF-2.1, HOME-3.2). */
    reopenSession = $state(true);
    /** **Smooth scrolling with a mouse wheel**, on the Mac, which the core does (PREF-2.7). */
    smoothScrolling = $state(true);

    /** **Check for updates automatically** (PREF-2.6). */
    checkForUpdates = $state(true);
    /** When Arkdo last looked for a newer version by itself, in milliseconds since 1970 (APP-7.4). */
    updatesCheckedAt = $state<number | null>(null);
    /** The newer version whose notice was dismissed (APP-7.4). */
    updateDismissed = $state<string | null>(null);

    /** What the other window changed while the settings are being read, which can be older than it. */
    #changedMeanwhile: Partial<Stored> | undefined;

    /** Reads the stored settings. Resolves to a note if the file couldn't be read and the defaults are used (PREF-3.1). */
    async load(): Promise<string | undefined> {
        this.#changedMeanwhile = {};
        try {
            const { settings, note } = await getSettings();
            this.#take({ ...settings, ...this.#changedMeanwhile });
            return note ?? undefined;
        } finally {
            this.#changedMeanwhile = undefined;
        }
    }

    /** Follows a change made in the other window (PREF-1.2). */
    follow(change: Partial<Stored>): void {
        if (this.#changedMeanwhile) Object.assign(this.#changedMeanwhile, change);
        this.#take(change);
    }

    #take(change: Partial<Stored>): void {
        if (change.webImages !== undefined) this.webImages = change.webImages;
        if (change.width !== undefined) this.width = change.width;
        if (change.theme !== undefined) this.theme = change.theme;
        if (change.font !== undefined) this.font = change.font;
        if (change.zoom !== undefined) this.zoom = change.zoom;
        if (change.sidebar !== undefined) this.sidebar = change.sidebar;
        if (change.sidebarWidth !== undefined) this.sidebarWidth = change.sidebarWidth;
        if (change.outline !== undefined) this.outline = change.outline;
        if (change.outlineWidth !== undefined) this.outlineWidth = change.outlineWidth;
        if (change.reopenSession !== undefined) this.reopenSession = change.reopenSession;
        if (change.smoothScrolling !== undefined) this.smoothScrolling = change.smoothScrolling;
        if (change.checkForUpdates !== undefined) this.checkForUpdates = change.checkForUpdates;
        if (change.updatesCheckedAt !== undefined) this.updatesCheckedAt = change.updatesCheckedAt;
        if (change.updateDismissed !== undefined) this.updateDismissed = change.updateDismissed;
    }

    /** Changes **Web images** (VIEW-4.4). Rejects if it couldn't be stored, though it holds anyway. */
    async setWebImages(value: WebImages): Promise<void> {
        this.webImages = value;
        await this.#store({ webImages: value });
    }

    /** **View → Width** (VIEW-2.2). */
    async setWidth(value: Width): Promise<void> {
        this.width = value;
        await this.#store({ width: value });
    }

    /** **View → Theme** (APP-1.3). */
    async setTheme(value: Theme): Promise<void> {
        this.theme = value;
        await this.#store({ theme: value });
    }

    /** **Document font** (PREF-2.4). */
    async setFont(value: Font): Promise<void> {
        this.font = value;
        await this.#store({ font: value });
    }

    /** **Reopen last session at startup** (HOME-1.5, PREF-2.1). */
    async setReopenSession(value: boolean): Promise<void> {
        this.reopenSession = value;
        await this.#store({ reopenSession: value });
    }

    /** **Smooth scrolling with a mouse wheel** (PREF-2.7). */
    async setSmoothScrolling(value: boolean): Promise<void> {
        this.smoothScrolling = value;
        await this.#store({ smoothScrolling: value });
    }

    /** **Check for updates automatically** (PREF-2.6). */
    async setCheckForUpdates(value: boolean): Promise<void> {
        this.checkForUpdates = value;
        await this.#store({ checkForUpdates: value });
    }

    /** Notes when Arkdo looked for a newer version by itself (APP-7.4). */
    async setUpdatesCheckedAt(time: number): Promise<void> {
        this.updatesCheckedAt = time;
        await this.#store({ updatesCheckedAt: time });
    }

    /** Notes the newer version whose notice was dismissed (APP-7.4). */
    async setUpdateDismissed(version: string): Promise<void> {
        this.updateDismissed = version;
        await this.#store({ updateDismissed: version });
    }

    /** **View → Show Sidebar** (TREE-2.6). */
    async setSidebar(shown: boolean): Promise<void> {
        this.sidebar = shown;
        await this.#store({ sidebar: shown });
    }

    /** The sidebar's width, once its edge is dragged (TREE-2.6), kept within its limits. */
    async setSidebarWidth(width: number): Promise<void> {
        this.sidebarWidth = sidebarWidth(width);
        await this.#store({ sidebarWidth: this.sidebarWidth });
    }

    /** **View → Show Outline** (VIEW-8.4). */
    async setOutline(shown: boolean): Promise<void> {
        this.outline = shown;
        await this.#store({ outline: shown });
    }

    /** The outline's width, once its edge is dragged (VIEW-8.5), kept within its limits. */
    async setOutlineWidth(width: number): Promise<void> {
        this.outlineWidth = outlineWidth(width);
        await this.#store({ outlineWidth: this.outlineWidth });
    }

    /**
     * Zooms by `steps` of 10%, in (positive) or out, within 50% to 300%, or back to 100% for none (VIEW-6.3).
     * Resolves to whether the zoom changed.
     */
    async zoomBy(steps: number | undefined): Promise<boolean> {
        const zoom = steps === undefined ? 100 : Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, this.zoom + steps * ZOOM_STEP));
        if (zoom === this.zoom) return false;
        this.zoom = zoom;
        await this.#store({ zoom });
        return true;
    }

    /** The last change being stored. */
    #storing: Promise<unknown> = Promise.resolve();

    /**
     * Stores a change once the one before it is stored, so quick changes (the wheel's zoom steps, say) reach the
     * file, the menu bar and the window's theme in the order they were made.
     */
    #store(change: Partial<Stored>): Promise<void> {
        const stored = this.#storing.catch(() => undefined).then(() => updateSettings(change));
        this.#storing = stored;
        return stored.then(() => undefined);
    }
}
