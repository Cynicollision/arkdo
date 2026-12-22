# Conventions

How code in Arkdo is written. Formatting and most of the rest is checked by the tools in [04-development.md](04-development.md), so this file covers what they don't.

## Everywhere

- **Formatting** is Prettier's and `rustfmt`'s, never by hand: 4 spaces, 120 columns, single quotes in TypeScript, and LF line endings (`.gitattributes`, `.editorconfig`). Markdown isn't run through Prettier, so the docs keep the wrapping they're written with.
- **Names say what a thing is in the app's own words**, the ones in the requirements' Terms: document, folder, tab, pinned tab, sidebar, Home, session, recents, web image.
- **Comments say how the code works now**, and why when it isn't obvious. What it used to do belongs in the PR description.
- **Nothing Windows-only** (vision principle 5). Paths go through the platform's path handling, never string joins with `\`. Shortcuts are `CmdOrCtrl` in the core and in the front end's one shortcut table. A Windows-only or Mac-only branch is behind `cfg(target_os)` in the core or a platform check in one place, with both sides written.
- **Third-party code that ships** (a library, font or image) gets a row in [CREDITS.md](../CREDITS.md) in the PR that brings it in, and a new version changes the row's. `npm run licenses` fails without it, and when something has no license text, which `tools/licenses/settled.ts` then settles by hand. Tools that only build or test the app don't.

## TypeScript and Svelte

- Strict TypeScript (`tsconfig.base.json`), including `noUncheckedIndexedAccess`. No `any`, and no `!` where a check would do.
- Svelte 5 with runes (`$state`, `$derived`, `$props`, `$effect`). No legacy `export let` or `$:`.
- A button, checkbox, radio or list outside the document says its `tabindex`, `0` if Tab reaches it, since WebKit otherwise skips it (APP-3.2). A test fails for one without.
- Imports name the file with its extension (`./lib/core.ts`), as Vite and TypeScript's bundler resolution expect.
- **The front end reaches the core only through `app/src/lib/core.ts`**, one typed function per Tauri command. Every command added there gets an answer in the fake core, `app/src/fake/fake-core.ts`, in the same PR.
- **Markdown is rendered only by `@arkdo/render`.** The package imports nothing from the DOM, Svelte or Tauri, so it runs in Node, a browser and a worker alike. Its type check includes no DOM types, so a stray `document` is a compile error.

## Rust

- `clippy` with warnings as errors. `unwrap` and `expect` only where a failure is a bug, with `expect`'s message saying what was expected.
- **Commands only read** (APP-5.4). Nothing in the core writes, moves, renames or deletes the user's files. The app writes only its own settings, recents, session and window's place, in its config folder ([02-architecture.md](02-architecture.md), State and storage).
- Commands are thin: a `#[tauri::command]` function unpacks its arguments and calls a plain function that tests can call without Tauri.
- Commands are generic over Tauri's `Runtime`, so `command_tests.rs` can run them on the mock runtime. A command that takes a lock, or touches the disk, runs on `spawn_blocking`, never on the main thread, where a held lock would freeze the window.
- A lock's guard is never held while calling anything that may take a lock again: bind the result first (`let noted = session_lock(&app).note_folder(&path);`), since a guard in an `if let` or `match` lives to the end of its block.
- Every command is listed in `app/src-tauri/build.rs` and granted to the window that calls it in `app/src-tauri/capabilities/` (`main.json` for the main window). A command that isn't granted can't be called.

## Tests

Tests are named after the requirement they check, starting with its ID: `VIEW-5.2 keeps the top block in place on reload`. A test with no requirement behind it says what it checks in plain words. See [05-testing.md](05-testing.md).
