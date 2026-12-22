/**
 * Starts the built Windows app for a test and attaches Playwright to its page. WebView2 opens a debugging port when a
 * policy in the registry asks for one, so the app under test is the release build, unchanged.
 *
 * The app keeps its settings and session where an installed Arkdo does, which Windows lets no variable move. Each test
 * starts by deleting them, and changes the machine's policy, so the tests run only on GitHub's machines, never on one
 * whose Arkdo is someone's own.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium, type Browser, type Page } from 'playwright';
import { test as base } from 'vitest';

const REPO = path.resolve(import.meta.dirname, '../..');
const PROGRAM = path.join(REPO, 'target/release/arkdo.exe');
/** The app's identifier (`tauri.conf.json`), which its settings' folder is named after. */
const IDENTIFIER = 'net.seannormoyle.arkdo';
/**
 * The policy that gives a program's webview more arguments. The machine's, since WebView2 ignores the user's, and the
 * environment variable for the same, in a program run as administrator, as everything on GitHub's machines is.
 */
const POLICY = 'HKLM\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments';
/** What a failed test leaves to look at, which CI keeps. */
const RESULTS = path.join(REPO, 'test-results/app');

/** How long the app has to start, and to quit. A first start on a busy machine takes several seconds. */
const START_LIMIT = 30_000;
const QUIT_LIMIT = 15_000;

/** One Arkdo running, and its main window's page. */
interface Running {
    process: ChildProcess;
    browser: Browser;
    page: Page;
}

export class Arkdo {
    /** A folder of the test's own, for its documents. */
    readonly folder: string;
    readonly #webviewData: string;
    readonly #log: string[] = [];
    #running: Running | undefined;
    /** The process, from before its page is found, so one that never shows a page is still ended. */
    #process: ChildProcess | undefined;

    private constructor(folder: string, webviewData: string) {
        this.folder = folder;
        this.#webviewData = webviewData;
    }

    /** Arkdo as if just installed: no settings and no session. It isn't started yet. */
    static async fresh(): Promise<Arkdo> {
        if (process.platform !== 'win32' || !process.env['GITHUB_ACTIONS']) {
            throw new Error("These tests delete Arkdo's settings and session, so they run only in CI, on Windows.");
        }
        if (!existsSync(PROGRAM)) throw new Error(`Build the app first (npm run build): ${PROGRAM} isn't there.`);
        const roaming = process.env['APPDATA'];
        if (!roaming) throw new Error('APPDATA is not set.');
        await rm(path.join(roaming, IDENTIFIER), { recursive: true, force: true });
        // The temporary folder can be named by a short path (RUNNER~1), which isn't how Arkdo's tooltips show it.
        const temporary = await realpath(tmpdir());
        return new Arkdo(
            await mkdtemp(path.join(temporary, 'arkdo-documents-')),
            await mkdtemp(path.join(temporary, 'arkdo-webview-')),
        );
    }

    /** The main window's page. */
    get page(): Page {
        if (!this.#running) throw new Error("Arkdo isn't running.");
        return this.#running.page;
    }

    /** Starts Arkdo with these arguments, and waits for its window's page. */
    async start(...args: string[]): Promise<void> {
        if (this.#process) throw new Error('Arkdo is already running.');
        const port = await freePort();
        const argument = `--remote-debugging-port=${port}`;
        execFileSync('reg', ['add', POLICY, '/v', 'arkdo.exe', '/t', 'REG_SZ', '/d', argument, '/f']);
        const started = spawn(PROGRAM, args, {
            cwd: REPO,
            env: { ...process.env, WEBVIEW2_USER_DATA_FOLDER: this.#webviewData },
        });
        this.#process = started;
        this.#log.push(`Started with ${JSON.stringify(args)}`);
        for (const output of [started.stdout, started.stderr]) {
            output.on('data', (data: Buffer) => this.#log.push(data.toString().trimEnd()));
        }
        started.on('error', (error) => this.#log.push(String(error)));
        const browser = await this.#attach(started, port);
        const page = await mainPage(browser);
        page.on('console', (message) => this.#log.push(`${message.type()}: ${message.text()}`));
        page.on('pageerror', (error) => this.#log.push(`error: ${error.stack ?? error.message}`));
        this.#running = { process: started, browser, page };
    }

    /** Closes the window as its close button does, which quits on Windows, and waits until Arkdo has quit. */
    async close(): Promise<void> {
        const running = this.#running;
        if (!running) throw new Error("Arkdo isn't running.");
        // Without /F it asks the program's windows to close.
        spawn('taskkill', ['/PID', String(running.process.pid)]);
        await quit(running.process);
        await running.browser.close();
        this.#running = undefined;
        this.#process = undefined;
    }

    /** Keeps what a failed test had on screen, and what the app and its page logged. */
    async keep(name: string): Promise<void> {
        const file = path.join(RESULTS, name.replace(/[^\w.-]+/g, '-'));
        await mkdir(RESULTS, { recursive: true });
        await writeFile(`${file}.log`, this.#log.join('\n'));
        await this.#running?.page.screenshot({ path: `${file}.png`, timeout: 10_000 }).catch(() => undefined);
    }

    /** Ends Arkdo, if a test left it running, and deletes what the test made. */
    async clear(): Promise<void> {
        await this.#running?.browser.close().catch(() => undefined);
        if (this.#process && !ended(this.#process)) {
            // With the webview's processes, which would hold their folder open.
            spawn('taskkill', ['/PID', String(this.#process.pid), '/T', '/F']);
            await quit(this.#process);
        }
        this.#running = undefined;
        this.#process = undefined;
        // The webview's processes end a moment after Arkdo does, and hold their files until then.
        for (const folder of [this.folder, this.#webviewData]) {
            await rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
        }
    }

    /** Attaches to the webview, which opens its port only once it has started. */
    async #attach(started: ChildProcess, port: number): Promise<Browser> {
        const until = Date.now() + START_LIMIT;
        for (;;) {
            if (ended(started)) throw new Error(`Arkdo quit as it started (${started.exitCode ?? 'not started'}).`);
            try {
                return await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
            } catch (error) {
                if (Date.now() > until) throw new Error("Arkdo's webview couldn't be reached.", { cause: error });
                await wait(200);
            }
        }
    }
}

/** The main window's page, among those of the app's hidden windows. */
async function mainPage(browser: Browser): Promise<Page> {
    const until = Date.now() + START_LIMIT;
    for (;;) {
        const pages = browser.contexts().flatMap((context) => context.pages());
        const main = pages.find((page) => /^https?:\/\/tauri\.localhost\/(index\.html)?$/.test(page.url()));
        if (main) return main;
        if (Date.now() > until) {
            throw new Error(`Arkdo's window has no page, only ${JSON.stringify(pages.map((page) => page.url()))}.`);
        }
        await wait(100);
    }
}

function ended(started: ChildProcess): boolean {
    return started.pid === undefined || started.exitCode !== null || started.signalCode !== null;
}

async function quit(running: ChildProcess): Promise<void> {
    const until = Date.now() + QUIT_LIMIT;
    while (!ended(running)) {
        if (Date.now() > until) throw new Error("Arkdo didn't quit.");
        await wait(50);
    }
}

/** A port nothing is using. */
function freePort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const server = createServer();
        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            server.close(() => {
                if (address && typeof address === 'object') resolve(address.port);
                else reject(new Error('No port is free.'));
            });
        });
    });
}

/** A test given an Arkdo of its own, not started yet. What a failed one had on screen is kept. */
export const test = base.extend<{ arkdo: Arkdo }>({
    arkdo: async ({ task }, use) => {
        const arkdo = await Arkdo.fresh();
        try {
            await use(arkdo);
            if (task.result?.state === 'fail') await arkdo.keep(task.name);
        } finally {
            await arkdo.clear();
        }
    },
});
