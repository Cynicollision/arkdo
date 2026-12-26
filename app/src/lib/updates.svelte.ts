/**
 * Whether there's a newer Arkdo (APP-7.4). The window asks GitHub for the project's latest release, the one address on
 * the web that the Content Security Policy lets it reach, and says so in a bar. It installs nothing.
 */
import { appInfo } from './core.ts';
import type { Settings } from './settings.svelte.ts';

const REPOSITORY = 'Cynicollision/arkdo';

/** What answers with the latest release, which is never a pre-release. The policy in `tauri.conf.json` names it too. */
export const LATEST_RELEASE = `https://api.github.com/repos/${REPOSITORY}/releases/latest`;

/** How long Arkdo waits before it looks again by itself, and how often it sees whether that's over while it runs. */
export const DAY = 24 * 60 * 60 * 1000;
export const CHECK_EVERY = 60 * 60 * 1000;

/** How long GitHub has to answer. */
const ANSWER_LIMIT = 10_000;

/** What a bar says about newer versions. */
export interface UpdateNotice {
    kind: 'info' | 'warn';
    message: string;
    /** The newer version's page, which **Download** opens. */
    download?: string;
    /** The newer version it's about. */
    version?: string;
    /** Arkdo is still looking. */
    checking?: true;
}

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/;

/**
 * Whether `latest` is a release that comes after `installed`. A pre-release comes before the release it leads to, and is
 * never offered itself.
 */
export function isNewer(latest: string, installed: string): boolean {
    const [ours, theirs] = [VERSION.exec(installed), VERSION.exec(latest)];
    if (!ours || !theirs || theirs[4] !== undefined) return false;
    for (const part of [1, 2, 3]) {
        const by = Number(theirs[part]) - Number(ours[part]);
        if (by !== 0) return by > 0;
    }
    return ours[4] !== undefined;
}

/** The latest release's version, without its tag's `v`. Rejects with a sentence that says why there's none. */
async function latestVersion(): Promise<string> {
    let answer: Response;
    let release: { tag_name?: unknown } | null;
    try {
        answer = await fetch(LATEST_RELEASE, {
            cache: 'no-store',
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            signal: AbortSignal.timeout(ANSWER_LIMIT),
        });
        release = answer.ok ? ((await answer.json()) as typeof release) : null;
    } catch (error) {
        if (error instanceof SyntaxError) throw new Error("GitHub's answer couldn't be read.", { cause: error });
        const late = error instanceof DOMException && error.name === 'TimeoutError';
        throw new Error(late ? "GitHub didn't answer in time." : "GitHub couldn't be reached.", { cause: error });
    }
    if (!answer.ok) throw new Error(`GitHub answered with an error (${answer.status}).`);
    const tag = release?.tag_name;
    // It becomes part of the address Download opens, so nothing but a version will do, tagged as Arkdo's are.
    if (typeof tag !== 'string' || !tag.startsWith('v') || !VERSION.test(tag))
        throw new Error("GitHub's answer couldn't be read.");
    return tag.slice(1);
}

export class Updates {
    /** What the window says about newer versions, until it's dismissed. */
    notice = $state.raw<UpdateNotice>();

    readonly #settings: Settings;
    /** Counts checks, so an older one finishing late never replaces what a newer one said. */
    #checks = 0;

    constructor(settings: Settings) {
        this.#settings = settings;
    }

    /**
     * Looks by itself, if that's on and a day has passed since it last did. It says only that there's a newer version
     * that wasn't dismissed, never that there's none or that it couldn't look.
     */
    async checkIfDue(): Promise<void> {
        // **Check for Updates…** is looking, and says what it finds.
        if (this.notice?.checking) return;
        const settings = this.#settings;
        const now = Date.now();
        const last = settings.updatesCheckedAt;
        // A time still to come is from a clock since put right, which would otherwise put the next check off.
        if (!settings.checkForUpdates || (last !== null && last <= now && now - last < DAY)) return;
        const check = ++this.#checks;
        // Noted before asking, so it's once a day whatever comes of it. It holds until Arkdo quits even if it can't be
        // stored.
        void settings.setUpdatesCheckedAt(now).catch(() => undefined);
        const newer = await this.#newer().catch(() => undefined);
        if (check !== this.#checks || !settings.checkForUpdates) return;
        if (newer?.version !== undefined && newer.version !== settings.updateDismissed) this.notice = newer;
    }

    /** **Check for Updates…**, which says what it finds, whatever was dismissed. */
    async checkNow(): Promise<void> {
        const check = ++this.#checks;
        this.notice = { kind: 'info', message: 'Checking for updates…', checking: true };
        const notice = await this.#newer().catch((error: unknown): UpdateNotice => {
            const why = error instanceof Error ? error.message : String(error);
            return { kind: 'warn', message: `Arkdo couldn't check for updates. ${why}` };
        });
        if (check === this.#checks) this.notice = notice;
    }

    /** Takes the notice away. A newer version it was about isn't mentioned again by itself. */
    dismiss(): void {
        const { version, checking } = this.notice ?? {};
        // Dismissed while it's still looking, it says nothing more.
        if (checking) this.#checks++;
        this.notice = undefined;
        if (version !== undefined) void this.#settings.setUpdateDismissed(version).catch(() => undefined);
    }

    /** Looks for a newer version, and gives what to say of it, or that there's none. */
    async #newer(): Promise<UpdateNotice> {
        const [latest, { version: installed }] = await Promise.all([latestVersion(), appInfo()]);
        if (!isNewer(latest, installed)) return { kind: 'info', message: `Arkdo is up to date (${installed}).` };
        return {
            kind: 'info',
            message: `Arkdo ${latest} is available. You have ${installed}.`,
            download: `https://github.com/${REPOSITORY}/releases/tag/v${latest}`,
            version: latest,
        };
    }
}
