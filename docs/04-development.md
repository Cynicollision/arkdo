# Development

How to set up, run and check Arkdo. Every command runs from the repository's root.

## Setup

You need:

- **Node 24** (the version is in `.nvmrc`), with npm.
- **Rust**, through [rustup](https://rustup.rs). `rust-toolchain.toml` picks stable with `rustfmt` and `clippy`. `rustup toolchain install`, run in the repository, installs them.
- **Windows:** the Microsoft C++ Build Tools with the **Desktop development with C++** workload, and the WebView2 runtime (part of Windows 11). For example:

  ```powershell
  winget install Rustlang.Rustup
  winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
  ```

- **Mac:** the Xcode Command Line Tools (`xcode-select --install`); the full Xcode isn't needed. For example:

  ```sh
  xcode-select --install
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
  ```

  A Node version manager such as fnm or nvm picks Node 24 from `.nvmrc`.

Then:

```sh
npm install
npx playwright install chromium webkit
```

The second line downloads the browsers the tests run in.

## Running it

| Command | What it does |
|---|---|
| `npm run dev` | The app's dev build: Vite serves the front end with hot reload, and Tauri builds the core and opens the window. Changes to the core rebuild and restart it. |
| `npm run dev:web` | The front end alone at http://localhost:5173, in any browser, with the fake core (`app/src/fake/fake-core.ts`) answering the core's commands. The quickest way to look at the interface. |
| `npm run build` | The release build of the app: `target/release/arkdo.exe` and its installer in `target/release/bundle/nsis/` on Windows, and `Arkdo.app` and its `.dmg` in `target/release/bundle/` on the Mac ([06-releasing.md](06-releasing.md)). `npm run build -w app -- --no-bundle` leaves out the bundle. |

Both dev commands use port 5173, so only one runs at a time.

The app's dev build has an identifier of its own (`net.seannormoyle.arkdo.dev`, in `app/src-tauri/tauri.dev.conf.json`), so it runs beside an installed Arkdo, with its own settings, recents and session. With the same one, it would hand over to the installed app and quit (FILE-1.2).

### Try it

To see a change working:

- **In the app:** `npm run dev`, on Windows or the Mac. This is the real thing, with the real core and webview. To open a document as if from the command line, put its absolute path after three `--`: `npm run dev -- -- -- C:\docs\notes.md`. The built app takes one plainly: `target\release\arkdo.exe notes.md`. Finder's opening needs a bundle ([06-releasing.md](06-releasing.md), Building the bundle locally).
- **In a browser:** `npm run dev:web`, for the interface against the fake core. The fake core has to answer any command the change uses. Its files live in memory (`app/src/fake/web-files.ts`): a welcome document and the renderer's fixtures, which it links to, in `C:\fake`, which starts open as the folder with the welcome document in a tab (the fake core keeps no session, so each page load starts the same), and whose fixtures folder is what **Open Folder…** answers, to compare the document view's rendering with GitHub's. `.md` files dropped on the page open too, each in a tab. In the browser's console `fakeCore.setFile(path, text)` and `fakeCore.deleteFile(path)` change its files as an editor would, to see a live reload or the tree change, `fakeCore.deleteFolder(path)` deletes a folder, and `fakeCore.open([path, …])` opens files already on the fake disk as a drop would (`fakeCore.open(['C:\\fake\\fixtures\\alerts.md'])`), and `fakeCore.drag([path, …])` drags them over the window, showing the drop overlay, until `fakeCore.drag()`. Images on disk don't load here, since the fake core has no asset protocol, and links to the web, to other files and to folders are only recorded. The fake core shows no menus: pressing ☰, ▾ or the sidebar's ⋯, or right-clicking the document, a tab, a row of the tree or the status bar's path, does nothing there. `fakeCore.menu(id)` in the console chooses an item instead, by its id in `menu.rs` (`fakeCore.menu('theme-dark')`, `fakeCore.menu('open-folder')`, or `fakeCore.menu('tab-pin')` after right-clicking a tab). `fakeCore.release('v9.0.0')` makes that the latest release, which `fakeCore.menu('check-for-updates')` then finds.

## Checks

Run before opening a PR. CI runs the same on every PR.

| Command | Checks |
|---|---|
| `npm run format:check` | Prettier (`npm run format` fixes it) |
| `npm run lint` | ESLint, with TypeScript and Svelte rules |
| `npm run typecheck` | `tsc` for the renderer and `svelte-check` for the app |
| `npm run licenses` | That everything that ships has its license's text, and that `CREDITS.md` lists what's used directly, at its version ([03-conventions.md](03-conventions.md), Everywhere). It writes the licenses' file to `app/src-tauri/gen/` |
| `npm test` | Vitest: the renderer in Node, Chromium and WebKit, the app in Chromium and WebKit ([05-testing.md](05-testing.md)), and the repository's own tooling in Node (`tests/`) |
| `npm run rust:fmt` | `cargo fmt --check` |
| `npm run rust:lint` | `clippy`, warnings as errors |
| `npm run rust:test` | `cargo test` |

`npm run check` runs them all in that order and stops at the first failure.

`cargo test --release -- --ignored --nocapture srch_2_6` times a search of 2,000 documents (SRCH-2.6). It isn't one of the checks.

CI (`.github/workflows/ci.yml`) runs the format, lint, type and test checks on Linux, and the Rust checks and the app's release build, which checks the licenses, on Windows and the Mac, with the installer and the Mac's bundle. On Windows it then tests the built app and the installer (`npm run test:app`), which runs nowhere else ([05-testing.md](05-testing.md), End to end).

## Where things are

The folders are in [02-architecture.md](02-architecture.md), Repository layout. Besides those:

| Path | What |
|---|---|
| `Cargo.toml` | The Rust workspace, so `cargo` runs from the root. Builds go to `target/`. |
| `tsconfig.base.json` | The TypeScript settings both packages extend |
| `vitest.config.ts` | The test projects: which files run in Node and which in which browser |
| `vitest.app.config.ts` | The tests of the built Windows app and its installer, apart from the rest |
| `eslint.config.js`, `.prettierrc.json` | Lint and format rules |
| `app/src-tauri/tauri.conf.json` | The window, the Content Security Policy, the asset protocol, and bundling. The main window is made by the core (`open_main_window` in `lib.rs`), from this file's settings, so `create` is off |
| `app/src-tauri/tauri.macos.conf.json`, `Info.plist` | What the Mac adds to it: bundling, the document types and signing, and what a Markdown file is for a Mac where no other app says |
| `app/src-tauri/tauri.windows.conf.json`, `installer.nsh` | What Windows adds to it: the installer, the document types and the publisher, and the installer's step besides Tauri's own |
| `app/src-tauri/tauri.build.conf.json` | What `npm run build` adds to it: writing the licenses' file and bundling it. It's apart, since Tauri fails even a `cargo test` when a file it's to bundle isn't there |
| `app/src-tauri/capabilities/` | Which commands each window may call |
| `app/src-tauri/icons/` | The app's icons, made from `icon.svg` with `npx tauri icon src-tauri/icons/icon.svg` (run in `app/`). It also writes Android, iOS and Windows Store icons, which aren't kept: keep only the files `bundle.icon` in `tauri.conf.json` lists |
| `app/src/theme.css` | The design tokens: colors for light and dark, fonts and sizes ([02-architecture.md](02-architecture.md), How the window looks) |
| `app/diagram.html` | The page Mermaid draws diagrams in, in a hidden window of its own (`diagrams.rs`), which `app/vite.config.ts` builds beside `index.html` |
| `app/preferences.html` | The Preferences window's page (`small_window.rs`), built the same way. `npm run dev:web` serves it at http://localhost:5173/preferences.html, with a fake core of its own, so a change there doesn't reach the main page |
| `app/about.html` | The About window's page (`small_window.rs`), built and served the same way, at http://localhost:5173/about.html |
| `packages/render/src/document.css` | How a rendered document looks, using the design tokens, with KaTeX's styles |
| `packages/render/vite.ts` | `renderAliases`, which every Vite build that bundles the renderer uses, so it runs in a worker |
| `packages/render/fixtures/` | The renderer's fixtures ([05-testing.md](05-testing.md)) |

## Gotchas

- **Build the app with `npm run build`**, never `tauri build` alone, which leaves out the licenses' file.
- **`tm-grammars` is held at the version Shiki's grammars come from** (its `devDependencies` say), for their licenses. Move it with Shiki.
- **TypeScript is held at 6.0.** typescript-eslint and svelte-check don't support TypeScript 7 yet.
- **Vitest's `toHaveTextContent` checks the whole text.** Use `toMatchTextContent` for part of it or a pattern.
- **A dev server left running holds port 5173**, and the next `npm run dev` fails with "Port 5173 is already in use". Stop the old one.
- **A Vite build that bundles `@arkdo/render` needs `renderAliases`** from `@arkdo/render/vite` (`app/vite.config.ts` and `vitest.config.ts` have it). Without it, the renderer fails in a Web Worker with "document is not defined".
- **The root `package.json` overrides KaTeX** to the version the renderer ships, since remark-math's tokenizer asks for an older one it never uses in Arkdo. Move both together.
- **Editing `diagrams.ts` while `npm run dev:web` is open** hot-reloads it beside the old copy, with a second diagrams' page, and diagrams stop redrawing. Reload the page.
- **Vitest's browser mode rewrites dynamic imports** to go through a runner only the test's page has. Under test the fake core draws diagrams in the diagrams' page as a frame of the test's page, which borrows the runner from its parent (`diagram-frame.ts`), or Mermaid can't load its kinds of diagram.
- **On the Mac, WebKit tests that click fail while the display is off**, dozens at once, though the same ones pass with it on. Keep it on through a long run with `caffeinate -d npm run check`.
- **Prettier leaves the renderer's fixtures alone** (`.prettierignore`), since their expected HTML is the renderer's exact output.
- **Git, Prettier and ESLint leave `.claude/` alone** (`.gitignore`, `.prettierignore`, `eslint.config.js`), since agents make throwaway checkouts of the repository in `.claude/worktrees/`. `tests/ignores.test.ts` checks it.
- **The dialog plugin is built without GTK** (`default-features = false` in `app/src-tauri/Cargo.toml`), since the GTK version its dialogs use clashes with Tauri's. Only Linux used it, and Linux isn't a target.
- **The version is in four places:** `app/package.json` (Tauri reads it from there), `app/src-tauri/Cargo.toml`, and the lock files `Cargo.lock` and `package-lock.json`. A Rust test fails if the first two differ.
