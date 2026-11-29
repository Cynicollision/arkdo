# M01 — Daily viewer

Status: in progress. Release: v0.1.0.

# Plan

## Question

Can Arkdo be the owner's default Markdown viewer on Windows?

"Yes" means that for at least a week of normal work, all of the following held:

- Double-clicking a `.md` file opened it in Arkdo, installed from a GitHub Release.
- The owner read the Markdown documents they work with in Arkdo, rather than opening an editor just to read them.
- Live reload kept up with edits made in an editor and by AI tools, and diagrams redrew when they changed.
- No document in the owner's folders rendered differently from GitHub without the difference being listed and either fixed or accepted.
- Arkdo never froze, crashed, showed a blank page or lost the owner's place.

Anything the owner still had to open an editor for, within this milestone's scope, is listed in the Outcome. "Not yet" is an answer too, if the Outcome says what was missing.

## Scope

In:

- The repository as in [02-architecture.md](../../02-architecture.md): the app, its Rust core and the `@arkdo/render` package, CI building Windows and the Mac, and the docs that describe them (`03-conventions.md`, `04-development.md`, `05-testing.md`, `06-releasing.md`).
- Requirements: FILE, TREE, TAB, VIEW, DIAG and HOME; PREF-3; and APP except the Mac (APP-3.4, APP-8.2), About and credits (APP-6) and updates (APP-7.4). The settings these use (width, theme, web images, reopening the last session) are changed where they're used (the View menu, the web images bar, Home) and stored. The Preferences window comes in M02.
- A release, v0.1.0, with a Windows installer on GitHub Releases, installed on the owner's computer as the default app for `.md` and `.markdown`.
- The trial (the Question), and the fixes it leads to.

Out (and where it goes instead):

- Find, folder search and Quick Open (SRCH); the Preferences window (PREF-1, PREF-2) and the serif font (PREF-2.4); About and credits (APP-6); updates (APP-7.4): M02, which releases v1.0.0. Until then the menus leave those items out (APP-3.1).
- The Mac (APP-3.4, APP-8.2): M03. Until then CI builds it on every PR (decision 8), and nothing is released for it.
- Everything in the vision's non-goals, and everything in the backlog's Parked and Ideas.

## Decisions taken in this plan

From the planning session of 2026-11-29. Each is cheap to change before its task starts.

1. **Documents.** The vision says why and what not, the requirements say what the app does, `02-architecture.md` says how it's built, and this file says what to build in what order and how it went.
2. **Milestones and releases.** Version 1 is built in two milestones, each answering its own question and ending in a release: M01 is v0.1.0 and M02 is v1.0.0, the public release. The Mac follows as M03 (v1.1.0). Only releases are tagged, and a tag builds the installer.
3. **Stack** as in `02-architecture.md`: Tauri 2 with a Rust core, Svelte 5 with strict TypeScript and Vite (not SvelteKit), unified (remark and rehype) with GitHub's sanitize schema, Shiki, KaTeX and Mermaid, `notify` and `ignore`, Vitest, Playwright and `cargo test`. Tauri over Electron for its start time, size and memory (vision principle 2). On Windows both render with Chromium.
4. **The renderer is a package of its own.** `@arkdo/render` has no DOM, Svelte or Tauri in it, so it's tested on its own and a later Android viewer can use it in a WebView.
5. **GitHub is the reference** for rendering (vision principle 3). The renderer's fixtures are checked against GitHub's rendering of the same files when they're written, but the tests don't depend on GitHub (VIEW-1.9, owner, 2026-11-29).
6. **A viewer only.** No command in the Rust core writes, moves or deletes the user's files (APP-5.4).
7. **Repository.** Public on GitHub, under the MIT licence. Every third-party library, font or image that ships is credited in `CREDITS.md` from the PR that brings it in, with any notice its licence asks for, ready for M02's **Credits and Licences** (APP-6.2).
8. **The Mac is built from the start and released in M03** (owner, 2026-11-29). CI builds the Mac app on every PR and runs the renderer's browser tests in WebKit, the engine behind the Mac's webview. Shortcuts, menus, paths and file-open events go through cross-platform code from the first task. The Mac build isn't released until it has been tested on a Mac (M03). This costs nothing on a public repository, and it catches Windows-only assumptions while they're cheap to fix.
9. **Unsigned installers** until someone besides the owner uses them. The README explains the SmartScreen warning (APP-7.5). Signing is parked in the backlog.
10. **One window, one folder** (FILE-4.1). Window state lives in a per-window store, so one window per folder (parked) stays a small step.
11. **Tooling.** npm workspaces (`app/`, `packages/render/`) and a Rust crate in `app/src-tauri/`. Node 24. Prettier (4 spaces, 120 columns, single quotes), ESLint with the Svelte plugin, `rustfmt` and `clippy`. GitHub Actions runs every check on each PR.
12. **Open questions have defaults.** A requirement's open question is built as its default unless the owner decides otherwise, at the latest when the task that needs it starts.
13. **Line numbers from the source are dropped** from v1 (owner, 2026-11-29), and **respecting `.gitignore`** is parked. Both are in the backlog.

## How to work on a task

1. Read `CLAUDE.md`, this file, `02-architecture.md` and the task's requirements.
2. Branch `claude/<short-kebab-summary>` from a freshly fetched `origin/main`. One PR per task. Split a task (T4a, T4b) before its first PR if it's more than one session.
3. Name tests after their requirement IDs.
4. Try what the task changed in the running app on Windows (`04-development.md`, once T1 writes it).
5. In the PR: tick the task, add a *Changed while doing it* note under it, update requirement statuses, credit anything third-party in `CREDITS.md`, and correct `02-architecture.md` where the code proved it wrong.
6. Let the owner review and merge before starting the next task.

## Tasks

- [x] **T1 — Repository and CI.** Decisions 3, 4, 7, 8 and 11. The npm workspaces, the Tauri 2 app with a Svelte 5 front end, the `@arkdo/render` package, the fake back end for running the front end in a browser, Prettier, ESLint, `rustfmt`, `clippy`, Vitest, Playwright and `cargo test`, and a GitHub Actions workflow that runs every check and builds the app on Windows and the Mac. Add `LICENSE` and `CREDITS.md`. Write `03-conventions.md`, `04-development.md` and `05-testing.md`, and link them from `CLAUDE.md`. *Done when:* a PR's CI runs lint, type check, format, a unit test in the renderer (in Node, and in Chromium and WebKit), a Rust test and both builds, and passes; and the dev build opens an empty window on the owner's computer.
  - *Changed while doing it:* TypeScript is held at 6.0, since typescript-eslint and svelte-check don't support 7 yet. The browser tests are Vitest's browser mode with Playwright's Chromium and WebKit, rather than Playwright's own test runner. A root Cargo workspace lets every check run from the root. The core has one command, `app_info`, which the empty window calls to show the name and version, so the plumbing from window to core and the fake core are both tested. Each command is granted to the window through `capabilities/main.json`, and the window has no other permissions. The bundle identifier is `net.seannormoyle.arkdo` (owner, 2026-11-29). Prettier leaves Markdown alone. CI builds the app without an installer (`bundle.active` is off). **T2 replaces the placeholder icon (`app/src-tauri/icons/placeholder.svg`, then `npx tauri icon`). T3 replaces the placeholder `render` in `@arkdo/render`, which shows the source as escaped text. T3b, T4 and T5 widen the Content Security Policy in `tauri.conf.json` only as far as they need: inline styles for Shiki and KaTeX, the asset protocol and `https:` images. T9 turns bundling on and builds the installer in CI.**
- [x] **T2 — Design pass.** APP-1.2, APP-1.4, APP-9.1, VIEW-2.1 to VIEW-2.3, and APP-Q1, APP-Q2 and VIEW-Q1 decided. Static mockups of the window in light and dark: the menus, the pinned and unpinned tab rows, the sidebar and tree, the status bar, Home, the bars and banners (web images, deleted file), and real documents set in the chosen typography at each width. Also the icon. *Done when:* the owner has approved the mockups and decided the three questions.
  - *Changed while doing it:* The mockups were a private page for review, not files in the repository. Their outcome is in [M01-design.md](M01-design.md), and in `app/src/theme.css`, whose colors, fonts and sizes the app now uses. The documents in them were this repository's own, rendered by GitHub's Markdown API. The owner chose the menu bar (now APP-3.5) and the ark icon. For the width, the owner chose Document at 80% with the text never wider than 980 px at 100% zoom (VIEW-2.2), since a share alone makes very long lines on a wide screen. A test checks every pairing of text and background against WCAG AA in both themes (APP-9.1). Not in the plan, and part of the approved design: **Back** and **Forward** at the start of the tab row, pinned tabs as chips in a row of their own, GitHub's Octicons for the interface's icons, and no sidebar or status bar on Home. **T3 checks Shiki's colors against AA on the code block background. T4 builds the window from M01-design.md and credits Octicons with the first one it ships. View → Theme sets the root element's `data-theme`.**
- [x] **T3a — Renderer: the pipeline.** VIEW-1.1 to VIEW-1.3, VIEW-1.6 to VIEW-1.8 and VIEW-2.4. `@arkdo/render` with GFM, alerts, anchors, front matter, emoji and GitHub's HTML sanitization, every block carrying its source line, Mermaid placeholders and held-back web images; the document's styles; the fixture set (VIEW-1.9); and a preview page for comparing with GitHub before the app shows documents. *Done when:* the fixtures pass in Node, Chromium and WebKit, and each matches GitHub or lists its differences under Known gaps.
  - *Changed while doing it:* T3 was split into T3a and T3b before its first PR, since it was more than one session. The fixtures are Arkdo's own expected HTML, checked by eye against GitHub when written, and the tests never fetch from GitHub (VIEW-1.9, owner, 2026-11-29). The preview is a page on the dev server only, `/preview.html` (owner, 2026-11-29). Not in the plan: GFM's tag filter, so `<script>` and the like show as text as on GitHub; anchors made from a heading's text as written, so `:tada:` in a heading gives GitHub's id; Windows paths in links and images as `file:` URLs; `accesskey` removed; and other `<input>`s than checkboxes removed. Every id has GitHub's `user-content-` prefix while links keep `#heading`. Octicons are credited, with the alerts' icons. **T4's link handling looks up `#x` as `user-content-x`, resolves relative paths and `file:` URLs against the document, and loads `data-src` and `data-srcset` only when web images are allowed. T4 imports `@arkdo/render/document.css` and replaces the preview page.**
- [x] **T3b — Renderer: code and math.** VIEW-1.4, VIEW-1.5 and VIEW-Q2 decided. Highlighted code with Copy, in light and dark, with its colors checked against AA on the code block's background; math; their fixtures. Check architecture's **To confirm** about running in a worker. *Done when:* the fixtures pass in Node, Chromium and WebKit, and the owner has compared three of their own documents with GitHub side by side.
  - *Changed while doing it:* Math is KaTeX's HTML rather than MathML, since it looks closest to GitHub (owner, 2026-11-29). VIEW-Q2 is decided at 1 MB (owner, 2026-11-29), measured on real files. rehype-katex was replaced by a small math step of the renderer's own, since it parses KaTeX's output through the DOM. Shiki's colors are classes named after GitHub's, not inline styles, and its regular expressions are ES2018's for WebKit. `render` is now asynchronous. The worker check found one of micromark's libraries using `document`, so `@arkdo/render/vite` has `renderAliases` for every Vite build that bundles the renderer. Not in the plan: GitHub's rule that `$` with a space inside it isn't math, so prices stay text; and an npm override that keeps a single, current KaTeX. **T4 renders every document in a worker, built with `renderAliases`; adds `style-src-attr 'unsafe-inline'` to the Content Security Policy for KaTeX; wires each `.arkdo-copy` button to copy its block's code; and shows a file over 1 MB as plain text (VIEW-7.4).**
- [x] **T4a — One document, live.** FILE-1.3, FILE-1.5, FILE-2.1, FILE-3.1, FILE-6.1 and FILE-6.3; VIEW-5 and VIEW-7; APP-2.1, APP-4.1 to APP-4.3 and APP-5.4. The Rust core's reading, decoding and per-file watching; the document view rendering in a worker, patching a reload in place and keeping the reader's place; the bars for odd files; the menu bar with **File**; the title. Until tabs (T6), the window shows one document, and opening another replaces it. *Done when:* `arkdo some.md` shows it; a save from an editor is on screen within 500 ms without moving the text being read; and deleting the file and putting it back shows the banner and then the document again.
  - *Changed while doing it:* T4 was split into T4a, T4b and T4c before its first PR, since it was more than one session (owner, 2026-11-29). The core opens the file dialog itself, so the window has none of the dialog plugin's permissions, and the plugin is built without GTK, whose version clashes with Tauri's. The menu bar is built by the core, which sends the chosen item to the front end. The document view patches a reload in with morphdom and finds the reader's place again by the block's tag and text, nearest its old line, so text added above doesn't move it. Not in the plan: until Home (T8), a window with nothing open shows **Open File…** and a hint; and the fake core keeps files in memory, which `npm run dev:web`'s console can change to see a live reload. A bar appearing over a document moves the text down by its height, listed in view.md's Known gaps. **T4b replaces the preview page and wires links in `DocumentView.svelte`. T4c adds the View menu to `menu.rs`. T6 turns `WindowState.document` into tabs, opens every document given at once (FILE-1.3, FILE-2.1, FILE-3.1) and marks a deleted document's tab. T7 opens a folder given on the command line or dropped, which `inspect_paths` already reports. T8 replaces the nothing-open placeholder with Home.**
- [ ] **T4b — Links and images.** VIEW-3 and VIEW-4; APP-5.2, APP-5.3 and APP-5.5; and the settings store with PREF-3, for **Web images**. Links to documents, headings, the web and other files; local images through the asset protocol; the web images bar. Check architecture's **To confirm** about the asset protocol's scope. *Done when:* every kind of link in the fixtures does what VIEW-3 says, a document's relative images show, and web images load only as VIEW-4 allows.
- [ ] **T4c — Around the document.** FILE-7.1; VIEW-2.1 to VIEW-2.3 and VIEW-6; APP-1.3, APP-2.2 to APP-2.5 and APP-5.1. **View** with zoom, width and theme, stored; the status bar; **Reveal in File Explorer**; the document's context menu. *Done when:* zoom, width and theme change from the View menu and are the same after a restart, and the status bar copies the path and shows a hovered link.
- [ ] **T5 — Mermaid.** DIAG. Diagrams in the document view, with errors in place, the cache that redraws only changed diagrams, theme switching, the expanded view and **Copy Source**. *Done when:* the fixture set's diagrams match GitHub's, and editing one diagram in a document with five redraws only that one, without moving the text being read.
- [ ] **T6 — Tabs.** TAB and FILE-1.4. Both rows, pinning, dragging between rows, the tab menu, the keyboard, reopening closed tabs and each tab's history. *Done when:* every item in TAB-3 does what its row says with pinned and unpinned tabs mixed, and Back and Forward return to the place left.
- [ ] **T7 — The folder and its tree.** FILE-2.2, FILE-2.3, FILE-3.2 to FILE-3.5, FILE-4, FILE-5, FILE-6.2 and FILE-6.4 to FILE-6.6; TREE; and FILE-Q1 and FILE-Q2 decided. The background walk with Stop and the limit, the folder watcher, the tree and its keyboard, following the active tab, and replacing the folder. *Done when:* the owner's biggest real repository opens without the window freezing; `C:\` asks first; and a new document saved into a subfolder appears in the tree within a second.
- [ ] **T8 — Home, recents and sessions.** HOME, FILE-1.2, APP-4.4, APP-4.5, PREF-3 and **Open Recent**. Home, the recents, saving and restoring the session and each folder's own session, single instance with its forwarded paths, and **Reload Window**. *Done when:* quitting and starting again brings back the folder, tabs, pins and places; with the setting off, Home shows the last session; and double-clicking a document while Arkdo runs opens it in the same window.
- [ ] **T9 — Installer and default viewer.** APP-1.1, APP-1.4 to APP-1.6, APP-3.1 to APP-3.3 for M01's items, APP-7.1 to APP-7.3, APP-7.5, APP-8.1, APP-9.2, APP-9.3 and FILE-1.1. The Windows installer with file associations, the release workflow on a version tag, the window's remembered size and place, native context menus checked throughout, a pass at 100%, 150% and mixed-scale monitors, and a keyboard and screen-reader pass. Write `06-releasing.md`, and a README section on installing. *Done when:* a pre-release tag puts an installer on GitHub Releases; it installs on the owner's computer without admin rights; the owner sets Arkdo as the default for `.md`; and double-clicking a document shows it within a second.
- [ ] **T10 — Trial.** The Question. The owner uses Arkdo as their default viewer for a week of normal work and notes what's missing, wrong or slow. Fixes in scope are made as their own PRs, and the rest go to the backlog. *Done when:* the week is over and its findings are in the Outcome.

## Definition of done

- [ ] Every sub-requirement in scope is `Implemented`, or `Retired` or moved to a later milestone or the backlog, with the reason in its row and in Changes to the plan.
- [ ] The renderer's fixtures pass in Node, Chromium and WebKit, and every difference from GitHub they show is fixed or listed under Known gaps (VIEW-1.9).
- [ ] CI passes on `main`, including the Mac build.
- [ ] The trial (the Question) ran for at least a week of normal work, and its findings are in the Outcome.
- [ ] `02-architecture.md`, `03-conventions.md`, `04-development.md`, `05-testing.md` and `06-releasing.md` describe the app as built.
- [ ] v0.1.0 is tagged, its installer is on GitHub Releases and installed on the owner's computer, the Outcome is filled in, the roadmap says released, and M02's file is written.

# Outcome

Written when the milestone closes.
