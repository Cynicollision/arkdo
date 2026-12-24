# Backlog

Work outside the milestone being built. The milestones in order are in the [roadmap](roadmap.md). The one being built has its own file in [milestones/](milestones/), and work for it goes there, not here.

Each section says what happens to its items next:

- **Inbox**: found but not sorted yet. Follow-up work noticed during other work, and anything a review turns up, lands here. Only the owner moves an item out.
- **A milestone not planned yet**: what's known so far about it, until a planning session writes its file. There's none now.
- **Anytime**: self-contained work with a clear end that needs no decision first, small enough for a PR of its own between milestone tasks.
- **Parked**: waiting on something. Each item says what, as **Revisit when**.
- **Ideas**: not committed to.
- **Reviews**: each area of the code reviewed with fresh eyes, its paths, when, and how many of the findings were kept.

An item is one bullet: a bold title, what's wrong or wanted, and where (file and symbol, or requirement IDs), ending with where it came from, such as `(PR 12)` or `(noticed in T4)`. Delete an item once it's done. Git history is the changelog.

---

## Inbox

---

## Anytime

- **Report micromark's slowdown on long documents.** Parsing does more work for each list item or quote the longer the document is (in `micromark/lib/initialize/document.js`, `EditMap.consume`), and the GFM footnote extension more for each footnote, so a 1 MB document of lists takes about 4 s. Worth an issue upstream with the measurements from T3b. A fix there would let VIEW-7.4's 1 MB limit rise. (noticed in T3b)

---

## Parked

- **Respect `.gitignore` in the tree**, as a setting, for folders slowed or cluttered by generated output. The `ignore` crate already supports it (TREE-1.3, FILE-5). **Revisit when** a folder the owner opens is slowed or cluttered by ignored files. (owner, 2026-11-29)
- **One window per folder**, for reading several folders at once: a new window from **File → New Window**, and a document opened from outside going to the window whose folder holds it (FILE-4.1, M01 decision 10). **Revisit when** the owner misses it in daily reading (M03), or when planning after version 1. (planning, 2026-11-29)
- **Signing and notarizing the Mac's app**, so macOS opens it without **Open Anyway** (APP-7.5). It needs the Apple Developer Program, $99 a year. **Revisit when** people other than the owner start using Arkdo. (planning, 2026-11-29; owner, 2026-12-24)
- **Updates that install themselves**, from the notice of a new version (APP-7.4): Tauri's updater plugin, its signing key kept for good, a manifest with each release, and the restart tried on both systems. **Revisit when** downloading new versions by hand becomes a chore. (planning, 2026-11-29; owner, 2026-12-24)
- **Code signing for Windows**, to remove SmartScreen's warning (APP-7.5), through Microsoft's cloud signing service at about $10 a month. **Revisit when** people other than the owner start using Arkdo. (planning, 2026-11-29)
- **Recents in the taskbar's jump list and the Dock's menu.** Tauri has no built-in support, so this needs platform code in the Rust core. **Revisit when** planning after version 1. (planning, 2026-11-29)
- **An Android viewer**, native, using `@arkdo/render` and Mermaid in a WebView (M01 decision 4). **Revisit when** version 1 has shipped. (planning, 2026-11-29)
- **Move to TypeScript 7.** TypeScript is held at `~6.0` in the root `package.json`, because typescript-eslint and svelte-check don't support 7 yet. Move up once both do. **Revisit when** typescript-eslint and svelte-check support TypeScript 7. (noticed in T1)
- **Watching and unwatching the same document can cross.** `watch_document` returns early when the path is already watched, so an unwatch of it still in flight leaves the tab unwatched. Unlikely with today's callers. **Revisit when** a caller unwatches and watches the same path one after the other. (review 2026-12-05, core reading)
- **A newer version's fields are kept only at the top of `session.json`.** `recents()` in `session.rs` drops entries without a `path`, `note` cuts the list to this version's length, and `save()` replaces `last` and each folder's `session` whole. **Revisit when** a version of Arkdo changes the session's format. (review 2026-12-05, core storage)
- **One wrong value in `session.json` loses the whole last session, without a word.** `read_session` in `session.rs` takes all of it or none, and the next save writes over it, where `settings.rs` drops only what's wrong. It takes an edit by hand, or a bug (HOME-3.6). **Revisit when** a version of Arkdo changes the session's format, with the item above, or it happens. (review 2026-12-22, storage)
- **A document opened as Arkdo closes is lost.** The second Arkdo hands it to the first, which is already closing (`open_paths` and `finish_closing` in `lib.rs`), so on Windows a double-click right after closing does nothing. The moment is a second at most (FILE-1.2). **Revisit when** it happens to the owner. (review 2026-12-22, storage)
- **The window's place is written on the main thread.** `save` in `window_place.rs` flushes it to the disk there a second after each move or resize, so on a slow disk the window can stall just then. It's there to keep the writes in order (APP-4.1). **Revisit when** the window stalls after being moved or resized. (review 2026-12-22, storage)

---

## Ideas

- **Line numbers from the source** beside the rendered blocks, so a place in Arkdo can be matched to the same line in an editor. Dropped from v1 as hard to get right (owner, 2026-11-29). It's less hard than it looks, since the renderer already records each block's source line (VIEW-5.2). Lines inside a long paragraph or a table can't be shown individually, which is the hard part. (planning, 2026-11-29)
- **Regular expressions in search**, in the find bar and the folder's search alike (SRCH-2.3). (planning, 2026-11-29; owner, 2026-12-19)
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
| The core's reading and watching | `app/src-tauri/src/document.rs`, `folder.rs`, `folder_lock.rs`, `watch.rs`, `paths.rs`, and their commands in `lib.rs` | 2026-12-22 (M04 T10) | 11 of 11, 1 fixed in PR 66 |
| Folder search and Quick Open | `app/src-tauri/src/search.rs` with its commands, `app/src/lib/search.svelte.ts`, `SearchPanel.svelte`, `SearchBox.svelte`, `quick-open.ts`, `QuickOpen.svelte`, `app/src/document/find-text.ts` | 2026-12-22 (M04 T10) | 13 of 13 |
| Storage, and the window's place and life | `app/src-tauri/src/settings.rs`, `session.rs`, `storage.rs`, `window_place.rs`, `text_size.rs`, their commands and the window's closing in `lib.rs`, `app/src/lib/settings.svelte.ts` | 2026-12-22 (M04 T10) | 7 of 7 |
| What a document may load or run, and what ships | `packages/render/`, `app/src-tauri/src/links.rs`, `shares.rs`, `diagrams.rs`, `tauri*.conf.json`, `capabilities/`, `app/src/document/addresses.ts`, `images.ts`, `diagrams.ts`, `tools/licenses/`, `.github/workflows/` | 2026-12-22 (M04 T10) | 10 of 10, 4 fixed in PR 66, 1 of them shared with the core's reading |
| The window, and the input behind it | `app/src/App.svelte`, `app/src/lib/`, `app/src-tauri/src/menu.rs`, `small_window.rs`, `swipe.rs`, `smooth_scroll.rs`, `full_screen.rs` | 2026-12-22 (M04 T10) | 13 of 13, 1 shared with storage |
| The document view, with find and the outline | `app/src/document/`, `app/src/lib/Outline.svelte`, `FindBar.svelte`, `packages/render/src/document.css` | 2026-12-22 (M04 T10) | 13 of 13, 1 fixed in PR 66, shared with what a document may load |
