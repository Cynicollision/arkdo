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
| The built app, end to end | `tauri-driver` over WebDriver | Not written yet | Windows |

Chromium is the engine behind WebView2 on Windows and WebKit is the one behind WKWebView on the Mac, so whatever the window does is tested in both. Playwright supplies both browsers, through Vitest's Playwright provider. `vitest.config.ts` defines the projects. Run one with `npx vitest run --project render-node`, or `--project "app (webkit)"`.

## The renderer

The renderer's tests run the same file in Node and in both browsers, since `@arkdo/render` runs in each (in Node for tests, in the page or a worker in the app). Its output is compared with what GitHub renders for the same Markdown (VIEW-1.9), through fixtures: a Markdown file and its expected HTML, side by side. The fixture set comes with M01 T3.

## The front end and the fake core

Front-end tests mount a component in a real browser page against the fake core, `app/src/fake/fake-core.ts`. It answers the core's commands through `@tauri-apps/api/mocks`, so the front end calls it exactly as it calls the real core. The same fake runs the front end in a browser for `npm run dev:web`.

- Call `installFakeCore()` before rendering, and `clearMocks()` after each test.
- To test what happens when the core fails or answers something unusual, replace the answer with `mockIPC` in that test.
- Wait for what the user would see with `expect.element(...)`, which retries until it holds or times out. `toHaveTextContent` checks the whole text; `toMatchTextContent` checks part of it or a pattern.

## The Rust core

Tests sit in a `tests` module at the bottom of the file they test. The code under test is a plain function rather than a `#[tauri::command]`, so the tests don't need a running app (see [03-conventions.md](03-conventions.md), Rust). Tests that need files make them in a temporary folder, never in the repository.

## End to end

A few smoke tests of the built Windows app, over WebDriver with `tauri-driver`: opening a document, and seeing a save show up. None is written yet, since there's no document to open until M01 T4.
