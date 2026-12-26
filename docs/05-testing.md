# Testing

What's tested where, and how to add a test. The commands are in [04-development.md](04-development.md), Checks.

## Names

A test is named after the requirement it checks, starting with the ID: `VIEW-5.2 keeps the top block in place on reload`. A requirement's tests are found by searching for its ID. A test with no requirement behind it says what it checks in plain words.

## The kinds of test

| What | Tool | Where | Runs in |
|---|---|---|---|
| The renderer | Vitest | `packages/render/src/**/*.test.ts` | Node, Chromium and WebKit |
| The front end | Vitest browser mode, `vitest-browser-svelte` | `app/src/**/*.test.ts` | Chromium and WebKit |
| The Rust core | `cargo test` | `#[cfg(test)]` modules beside the code in `app/src-tauri/src/` | Windows and the Mac in CI |
| The built app, end to end | Vitest, with Playwright attached to the app's webview | `tests/app/` | Windows in CI |
| What only a person can judge | By hand, on each system | `tests/by-hand/` has the documents, the milestone file what to try | The Mac and Windows |

Each project's time limits are wider than Vitest's defaults (30 seconds a test, 5 for `expect.poll` and `expect.element`), set in `vitest.config.ts`, since every project runs at once and a busy machine slows a first render or a click by several seconds. A test that waits on something heavy, such as rendering 1 MB, sets a wider limit of its own. A test that fails now and then is fixed, not retried: find what it waits on before widening a limit.

Chromium is the engine behind WebView2 on Windows and WebKit is the one behind WKWebView on the Mac, so whatever the window does is tested in both. Playwright supplies both browsers, through Vitest's Playwright provider. `vitest.config.ts` defines the projects. Run one with `npx vitest run --project render-node`, or `--project "app (webkit)"`.

## The renderer

The renderer's tests run the same file in Node and in both browsers, since `@arkdo/render` runs in each (in Node for tests, in the page or a worker in the app). Its output is checked through fixtures (VIEW-1.9): each `packages/render/fixtures/*.md` beside the HTML Arkdo renders for it, in a `.html` of the same name, run by `fixtures.test.ts`.

- **Adding one.** Write the `.md`, then `npx vitest run --project render-node -u` writes its `.html`. Compare it with GitHub's rendering of the same file, in a repository or a gist, and in the app (`npm run dev:web` links to every fixture, [04-development.md](04-development.md), Try it). Fix each difference, or list it under Known gaps in `docs/requirements/view.md` if it's kept on purpose.
- **After changing the renderer,** the same command rewrites the expected files. Read their diff before committing: each change is a change to how documents render.
- **GitHub is the reference, not a dependency.** The tests never fetch from GitHub or keep its HTML.

`render.test.ts`, `code.test.ts` and `math.test.ts` check the rules that matter most one at a time, such as what sanitizing removes, that GitHub's dark theme agrees with every class code highlighting uses, and which `$` is math. How the rendered HTML lays out with the document's styles, such as tables scrolling within themselves (VIEW-2.4), is tested in the app's browser tests (`app/src/document/document-styles.test.ts`), and so is the renderer running in a Web Worker (`app/src/document/render-worker.test.ts`). Diagrams are drawn for real in the app's browser tests, through the hidden diagrams' page, so the document view's tests wait for them (`drawn` in `DocumentView.test.ts`).

## The front end and the fake core

Front-end tests mount a component in a real browser page against the fake core, `app/src/fake/fake-core.ts`. It answers the core's commands through `@tauri-apps/api/mocks`, so the front end calls it exactly as it calls the real core. The same fake runs the front end in a browser for `npm run dev:web`. Its disk is a Windows disk (`C:\fake\…`), so installing it has the front end split and compare paths as on Windows (`assumeSystem` in `tabs.ts`), whatever the browser runs on, until the test ends (`app/src/test-setup.ts`); tests of the Mac's and Linux's paths pass the system to the helpers themselves.

- Call `installFakeCore()` before rendering, with the files on its fake disk, the paths the app starts with and what the file dialog answers. After each test, `cleanup()` from `vitest-browser-svelte` unmounts the app before `clearMocks()` removes the fake, since the app stops listening to the core as it unmounts.
- `setFakeFile` and `deleteFakeFile` change a file as an editor would, and a watched document hears about it as it would from the real core. `deleteFakeFolder` deletes a folder, and the open folder's tree hears about changes inside it as it would from the core. `setFakeUnreadable` makes reading a file fail, `setFakeDelay` makes a command answer late, as a slow disk would, `silenceFake` keeps a drive or share from answering until the test says so (`silent` for good), `fakeTitle` is the window's title, `fakeDialogsOpened` counts the file and folder dialogs opened, and `fakeFolderQuestions` lists the questions asked before opening a folder, which `confirmFolder` answers. `holdScan` keeps a folder's walk going until it's stopped, and `holdSearch` a search. `fakeSearches` lists the searches asked for; the fake core's is simpler than the core's, whose rules are tested in `search.rs`. `fakeStarted` says the app has asked what it started with, which it does once it listens for drops and menu items.
- The fake core stands in for the diagrams window with `diagram.html` in a hidden frame of the page, kept from one install to the next since Mermaid takes a while to load. `setFakeDiagrams` makes its page fail to load or a diagram never finish drawing, `fakeDiagramsOpened` counts the times it was opened, and `fakeDiagramsAsked` lists what it was asked to draw. Drawings are cached for the whole file, so a test that counts drawings draws diagrams no other test does, and one that shortens `DIAGRAM_TIME_LIMITS` puts them back after.
- To test what happens when the core fails altogether, replace its answers with `mockIPC` in that test.
- `changeFakeSettings` changes settings as the app's other window would, `fakePreferencesOpened` counts the times the Preferences window was opened, `fakeRepositoryOpened` the times the project's page on GitHub was, and `fakeDefaultsQuestions` the times restoring the defaults was asked about, which `confirmDefaults` answers.
- The fake core answers for GitHub when the window looks for a newer version: `release` and `setFakeRelease` are the latest release's tag, an error or `'offline'`, and `fakeReleasesAsked` counts the times it was asked.
- What find highlighted isn't in the page's elements: read it from `CSS.highlights`, as `App-find.test.ts` does.
- Keys pressed with `userEvent.keyboard` are the browser's own, so Tab moves and Space scrolls. In Playwright's WebKit the arrow keys don't scroll, and a test's page is in a frame, so Tab past its last control doesn't do what the app's window does. Try those on the Mac. `fakeMenuPlaces` lists where context menus were asked to open.
- What a screen reader is told is in `[data-announcer]`, for five seconds, a tenth of a second after it happens. `commands.reduceMotion(true)` has the page see the system's reduced motion (`vitest.config.ts`). Neither shows how VoiceOver says it, which is tried on the Mac.
- Wait for what the user would see with `expect.element(...)`, which retries until it holds or times out. `toHaveTextContent` checks the whole text; `toMatchTextContent` checks part of it or a pattern.
- After a real click or key press (`.click()` on a locator, `userEvent`), wait for its effect too, with `expect.poll(...)` for what the page doesn't show, such as what the fake core was asked. The click can return before the page has handled it.

## Folder search and the find bar

The core and the page each read a document's text for themselves (`search.rs`, `find-text.ts`), and have to read it alike (SRCH-2.3). Each `app/fixtures/passages/*.md` has its passages as the page shows them in a `.txt` beside it, one a line, and tests on both sides read them all.

- **Adding one.** Write the `.md`, with its footnotes at the end, where the page shows them. Then `npx vitest run --project "app (chromium)" find-text -u` writes its `.txt`. Read it, then run `cargo test srch_2_3`.
- **What's known to read differently** is left out of them, and listed under Known gaps in `docs/requirements/search.md`.

## The Rust core

Tests sit in a `tests` module at the bottom of the file they test. The code under test is a plain function rather than a `#[tauri::command]`, so the tests don't need a running app (see [03-conventions.md](03-conventions.md), Rust). Tests that need files make them in a temporary folder with `tempfile`, never in the repository. The watcher's tests wait for real file system events, for up to five seconds each.

The commands themselves are tested in `command_tests.rs`, called as the window calls them, through Tauri's mock runtime (`tauri::test`, a dev-dependency feature): the same command layer, state and locks as the app, with real folders walked and watched. Every call has a 20-second limit, so a command that never answers, such as one whose lock is taken twice, fails its test rather than hanging it. The fake core can't catch that kind of fault, so a change to what a command locks, spawns or waits on gets a test here: opening one folder after another, saving while folders open, and the like. The mock window has no size, screens or closing of its own, and quitting panics, so `window_place.rs` keeps its rules in plain functions, and the closing's tests read its `ClosingState`.

## End to end

A few smoke tests of the built Windows app (`tests/app/app.test.ts`), for what only the real core, webview and front end together can show: a document with a diagram, a save, a folder's tree, a folder above renamed, F5 left alone, and a restart. CI runs them on every PR, after it builds the app. Everything else is tested closer to its code, where a test is faster and says more.

- **How they work.** `tests/app/arkdo.ts` starts the release build as the command line would. A policy in the registry has WebView2 open a debugging port, and Playwright attaches to the main window's page through it, so the app tested is the one that ships.
- **They run only in CI.** Each test changes that policy and starts by deleting Arkdo's settings and session, leaving only the check for a newer version off, which Windows gives no way to keep elsewhere, so `npm run test:app` refuses to run anywhere but on GitHub's Windows machines. They aren't part of `npm run check`.
- **Windows only.** Playwright can't attach to the Mac's webview.
- **The installer** has tests of its own (`tests/app/installer.test.ts`). They run it and its uninstaller without a window, and look at the files, the Start menu and the registry. The release runs them again on the installer it publishes. GitHub's machines are administrators', so installing without admin rights is tried by hand.
- **What they can't reach** is the system's own: menus, dialogs and the window's frame. A test pins a tab by dragging it, for one. Playwright's keys go to the page alone, so a test of the webview's own keys presses them through Windows (`Arkdo.press`).
- **When one fails,** the run keeps a screenshot of the window and what the app and its page logged, as its `built-app-tests` artifact.
