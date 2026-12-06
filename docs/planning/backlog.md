# Backlog

Work outside the milestone being built. The milestones in order are in the [roadmap](roadmap.md). The one being built has its own file in [milestones/](milestones/), and work for it goes there, not here.

Each section says what happens to its items next:

- **Inbox**: found but not sorted yet. Follow-up work noticed during other work, and anything a review turns up, lands here. Only the owner moves an item out.
- **A milestone not planned yet** (M03 ...): what's known so far about it, until a planning session writes its file.
- **Anytime**: self-contained work with a clear end that needs no decision first, small enough for a PR of its own between milestone tasks.
- **Parked**: waiting on something. Each item says what, as **Revisit when**.
- **Ideas**: not committed to.
- **Reviews**: each area of the code reviewed with fresh eyes, its paths, when, and how many of the findings were kept.

An item is one bullet: a bold title, what's wrong or wanted, and where (file and symbol, or requirement IDs), ending with where it came from, such as `(PR 12)` or `(noticed in T4)`. Delete an item once it's done. Git history is the changelog.

---

## Inbox

- **On Windows, an open document or folder stops the folders above it being moved or renamed.** Windows refuses to move a folder while a folder inside it is watched, and says it's in use, so renaming a project's parent folder in File Explorer fails while one of its documents is open in Arkdo. Every watcher holds its folder open: a document's (`watch_chain` in `watch.rs`) and the open folder's (`watch_with` in `folder.rs`). Watching from higher up, or letting go of the folders a rename needs, are the ways round it; FILE's known gaps say so meanwhile. (noticed in T10b2)
- **Tests time out while the machine is busy.** In T10d's checks, during a slow spell, three runs of every test failed: twice `VIEW-5.3 the same document renders the same, whatever was rendered before it` (`packages/render/src/code-loading.test.ts`, which loads Shiki's grammars, past its 5 s and 15 s limits), and once `TAB-5.2` in `App-tabs.test.ts`, a click timing out. Ten runs after it passed, as did three of `main`. Not yet known whether it's only the machine's load. (noticed in T10d)
- **Home shows a recent on an offline share as gone.** `get_recents` in `lib.rs` reports `exists` from `is_dir` and `is_file`, so a recent whose share is offline shows **Not found**, though a session's tabs and folder there now come back (HOME-3.2). `paths::is_missing` could tell the two apart, with a way to show a recent that can't be reached now (HOME-1.3). (noticed in T10d)

---

## M03 Version one

- **The installer and default viewer.** APP-1.1, APP-7.1 to APP-7.3, APP-7.5, APP-8.1 and FILE-1.1: the Windows installer with file associations, bundling turned on and the release workflow on a version tag, `06-releasing.md`, and a README section on installing. Done when a pre-release tag puts an installer on GitHub Releases, it installs without admin rights, the owner sets Arkdo as the default for `.md`, and double-clicking a document shows it within a second. (M01 replanning, 2026-12-05)
- **The keyboard and screen-reader pass.** APP-3.2, APP-9.2 and APP-9.3, at 100%, 150% and with Windows' text size raised. M01's tasks left checks for it: the diagrams' expanded view, the tabs (moving one without a mouse), Back and Forward, the tree and the sidebar's edge, and Home; M02 adds the find bar, the search panel, Quick Open and the Preferences window. (M01 replanning, 2026-12-05)
- **About and credits.** APP-6, generated from `CREDITS.md` and the npm and Rust dependencies at build time, and the **Help** menu (APP-3.1). (planning, 2026-11-29)
- **Updates.** APP-7.4 and its setting in Preferences (PREF-2.6): the updater plugin, its signing key kept as a repository secret, and the release workflow publishing its manifest. (planning, 2026-11-29)
- **A hardening pass** before the public release. What it covers is decided when M03 is planned; candidates are fresh-eyes reviews of the areas changed since M01's, tests that drive the built app, and the native menus and dialogs checked throughout (APP-1.5). (owner, 2026-12-05)
- **The public release.** A README written for strangers, with screenshots and install steps (including SmartScreen), release notes, and a project page linking to GitHub Releases. (planning, 2026-11-29)

---

## M04 The Mac

- **Make it right on a Mac.** APP-3.4 and APP-8.2: the app menu, ⌘ shortcuts, Back and Forward on ⌘[ and ⌘], files from Finder through `RunEvent::Opened`, staying open with no window, and Reveal in Finder. Check rendering in WKWebView against the fixtures by eye. (planning, 2026-11-29)
- **Decide on signing for the Mac.** An unsigned Mac app has to be allowed in System Settings before it opens the first time. Notarizing it needs the Apple Developer Program ($99 a year). Decide before releasing the Mac build. (planning, 2026-11-29)
- **Check copying from the native menus on the Mac.** The context menus' **Copy**, **Copy Link** and **Copy Path** write the clipboard from the webview when the menu's choice arrives as an event (`copySelection` in `app/src/document/selection.ts`, `copyText` in `app/src/App.svelte`). WebView2 allows that, but WKWebView may refuse a clipboard write without a user gesture. If it does on the Mac, a core command that writes plain text and HTML to the clipboard would make both platforms the same. (PR 8 review, gemini)
- **On the Mac, a folder renamed and reported only by its new name leaves its old documents in the tree.** `Known::settle` in `folder.rs` checks only the documents directly inside a folder that changed. (review 2026-12-05, core reading)
- **Check that the diagrams window has a process of its own on the Mac.** On Windows, a heavy diagram drawing in the hidden diagrams window leaves the main window drawing every frame (DIAG-1.8, `diagrams.rs`). WKWebView is expected to give it a process of its own too; check it as T10e2b did, with a busy loop in the diagrams window while the main window counts its frames, and that hidden, it isn't slowed after 5 minutes. (T10e2b)
- **On the Mac, a volume's root opens without asking.** `is_large` in `paths.rs` counts drive roots, network shares' roots and the home folder, but not `/Volumes/X` (FILE-5.3). (review 2026-12-05, core reading)
- **On the Mac, closing the window would quit the app a second later.** `ask_to_close` in `lib.rs` always starts its timer, whose `finish_closing` then finds no window and calls `app.exit(0)`. `Closing` is never reset either, so a window opened again wouldn't save its session when closed. Harmless on Windows, which quits anyway. (review 2026-12-05, core storage)
- **On the Mac, a recent folder's case matters.** `same_folder` in `session.rs` ignores case only on Windows, so `~/Docs` and `~/docs` are two recents with a session each. (review 2026-12-05, core storage)
- **Paths are split on backslashes on the Mac, and compared with case.** `OpenDocument`'s name, `Folder.partsOf` and `tabLabels` split on `\` as well as `/`, and a Mac file name may contain `\`. `pathKey` minds case off Windows, where the Mac's disks usually don't, so one file reached two ways opens two tabs (FILE-1.4 promises this only for Windows). (review 2026-12-05, window state)

---

## Anytime

- **Report micromark's slowdown on long documents.** Parsing does more work for each list item or quote the longer the document is (in `micromark/lib/initialize/document.js`, `EditMap.consume`), and the GFM footnote extension more for each footnote, so a 1 MB document of lists takes about 4 s. Worth an issue upstream with the measurements from T3b. A fix there would let VIEW-7.4's 1 MB limit rise. (noticed in T3b)
- **Some front matter values differ from GitHub's.** `.inf` and `.nan` show as `null` and `1.0` as `1`, because `scalar` in `front-matter.ts` uses `JSON.stringify`. Keys that look like whole numbers come first, in numeric order, because `mappingRows` takes a JavaScript object's key order: `10: a` above `2: b` shows `2` first. VIEW-1.6 is Partial until these are fixed or kept on purpose. (review 2026-12-05, render)
- **The document's own HTML can make alerts, math and diagrams.** The sanitizing schema (`schema.ts`) lets any `div` and `p` keep the alert classes, and `code` keep any `language-` class. So a raw `<div class="markdown-alert markdown-alert-note">` with its title paragraph becomes an alert, even inside a list, where `remarkAlerts` deliberately makes none; `<code class="language-math">` is drawn by KaTeX; and `<pre><code class="language-mermaid">` becomes a diagram. Nothing can run this way, since what's added is Arkdo's own output, but it's a difference from Markdown's alerts, math and diagrams that GitHub's rendering should be checked against. (review 2026-12-05, render)

---

## Parked

- **Respect `.gitignore` in the tree**, as a setting, for folders slowed or cluttered by generated output. The `ignore` crate already supports it (TREE-1.3, FILE-5). **Revisit when** a folder the owner opens is slowed or cluttered by ignored files. (owner, 2026-11-29)
- **One window per folder**, for reading several folders at once: a new window from **File → New Window**, and a document opened from outside going to the window whose folder holds it (FILE-4.1, M01 decision 10). **Revisit when** the owner misses it in daily reading (M02), or when planning after version 1. (planning, 2026-11-29)
- **Code signing for Windows**, to remove SmartScreen's warning (APP-7.5), through Microsoft's cloud signing service at about $10 a month. **Revisit when** people other than the owner start using Arkdo. (planning, 2026-11-29)
- **Recents in the taskbar's jump list and the Dock's menu.** Tauri has no built-in support, so this needs platform code in the Rust core. **Revisit when** planning after version 1. (planning, 2026-11-29)
- **An Android viewer**, native, using `@arkdo/render` and Mermaid in a WebView (M01 decision 4). **Revisit when** version 1 has shipped. (planning, 2026-11-29)
- **Move to TypeScript 7.** TypeScript is held at `~6.0` in the root `package.json`, because typescript-eslint and svelte-check don't support 7 yet. Move up once both do. **Revisit when** typescript-eslint and svelte-check support TypeScript 7. (noticed in T1)
- **Watching and unwatching the same document can cross.** `watch_document` returns early when the path is already watched, so an unwatch of it still in flight leaves the tab unwatched. Unlikely with today's callers. **Revisit when** a caller unwatches and watches the same path one after the other. (review 2026-12-05, core reading)
- **A newer version's fields are kept only at the top of `session.json`.** `recents()` in `session.rs` drops entries without a `path`, `note` cuts the list to this version's length, and `save()` replaces `last` and each folder's `session` whole. **Revisit when** a version of Arkdo changes the session's format. (review 2026-12-05, core storage)

---

## Ideas

- **Line numbers from the source** beside the rendered blocks, so a place in Arkdo can be matched to the same line in an editor. Dropped from v1 as hard to get right (owner, 2026-11-29). It's less hard than it looks, since the renderer already records each block's source line (VIEW-5.2). Lines inside a long paragraph or a table can't be shown individually, which is the hard part. (planning, 2026-11-29)
- **An outline of the document's headings**, as a panel or a drop-down, for long documents. (planning, 2026-11-29)
- **Regular expressions in search** (SRCH-Q2). (planning, 2026-11-29)
- **Copy a diagram as an image** (SVG or PNG), beside **Copy Source** (DIAG-4.3). (planning, 2026-11-29)
- **winget and Homebrew packages**, for installing and updating from the command line. (planning, 2026-11-29)

---

## Reviews

| Area | Paths | When | Findings kept of found |
|---|---|---|---|
| The renderer | `packages/render/` | 2026-12-05 (M01 T9) | 9 of 9 |
| The Rust core: reading, the folder walk and watchers | `app/src-tauri/src/document.rs`, `folder.rs`, `watch.rs`, `paths.rs`, and their commands in `lib.rs` | 2026-12-05 (M01 T9) | 16 of 16 |
| The Rust core: settings and session storage, and what a document may load | `app/src-tauri/src/settings.rs`, `session.rs`, `links.rs`, `menu.rs`, their commands in `lib.rs`, `tauri.conf.json`, `capabilities/`, `app/diagram.html` | 2026-12-05 (M01 T9) | 10 of 10 |
| The front end's window state | `app/src/lib/`, `app/src/App.svelte`, `app/src/fake/` | 2026-12-05 (M01 T9) | 9 of 9, 3 shared with the core's reading |
| The document view | `app/src/document/`, `app/src/lib/Bar.svelte` | 2026-12-05 (M01 T9) | 9 of 9, 2 fixed in PR 22, 1 shared with the core's storage |
