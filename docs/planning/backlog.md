# Backlog

Work outside the milestone being built. The milestones in order are in the [roadmap](roadmap.md). The one being built has its own file in [milestones/](milestones/), and work for it goes there, not here.

Each section says what happens to its items next:

- **Inbox**: found but not sorted yet. Follow-up work noticed during other work, and anything a review turns up, lands here. Only the owner moves an item out.
- **A milestone not planned yet** (M04 ...): what's known so far about it, until a planning session writes its file.
- **Anytime**: self-contained work with a clear end that needs no decision first, small enough for a PR of its own between milestone tasks.
- **Parked**: waiting on something. Each item says what, as **Revisit when**.
- **Ideas**: not committed to.
- **Reviews**: each area of the code reviewed with fresh eyes, its paths, when, and how many of the findings were kept.

An item is one bullet: a bold title, what's wrong or wanted, and where (file and symbol, or requirement IDs), ending with where it came from, such as `(PR 12)` or `(noticed in T4)`. Delete an item once it's done. Git history is the changelog.

---

## Inbox

- **Nothing on a tab says its document is outside the open folder.** Only the tooltip, the title and the status bar tell. One way: show its parent folder on the tab, as tabs with the same name do (TAB-1.2, `tabLabels` in `tabs.ts`). (owner, trying Windows, 2026-12-20)

---

## M04 Hardening

Fixes, trying things by hand, and whichever of the Ideas the owner pulls in when it's planned. (owner, 2026-12-19)

- **On Windows, an open document or folder stops the folders above it being moved or renamed.** Windows refuses to move a folder while a folder inside it is watched, and says it's in use, so renaming a project's parent folder in File Explorer fails while one of its documents is open in Arkdo. Every watcher holds its folder open: a document's (`watch_chain` in `watch.rs`) and the open folder's (`watch_with` in `folder.rs`). Two ways round it: keep watching as now, but have Windows say when something wants to move a folder above (an opportunistic lock on the folder), let go and watch again after; or watch from the top of the drive, which blocks no renames but hears every change on the disk. CI's Windows can test either, with folders renamed above an open document and an open folder and a save after. FILE's known gaps say so meanwhile. (noticed in M01 T10b2; moved from M03 T7, owner, 2026-12-19)
- **Try the window's place and scales on other screens** (APP-1.4, APP-1.6, `window_place.rs`), then mark both `Implemented` and drop their known gap. On Windows at 100% and 150%: the window comes back the same moved, resized and maximized, and text and icons are sharp, also when it's moved between screens of different scales. On the Mac with an external screen: it's sharp there, comes back there, and opens on the built-in screen once the external one is unplugged, also when it was closed maximized there. (M03 T6; owner, 2026-12-19)
- **A hardening pass.** What it covers is decided when M04 is planned; candidates are fresh-eyes reviews of the areas changed since M01's, tests that drive the built app, and the native menus and dialogs checked throughout (APP-1.5). (owner, 2026-12-05)

---

## M05 Version one

- **The installer and default viewer.** APP-1.1, APP-7.1 to APP-7.3, APP-7.5, APP-8.1 and FILE-1.1: the Windows installer with file associations (the Mac's are in `tauri.macos.conf.json`), added to `release.yml` and `06-releasing.md`, and a README section on installing. Done when a pre-release tag puts an installer on GitHub Releases, it installs without admin rights, the owner sets Arkdo as the default for `.md`, and double-clicking a document shows it within a second. (M01 replanning, 2026-12-05)
- **The keyboard and screen-reader pass.** APP-3.2, APP-9.2 and APP-9.3, at 100%, 150% and with Windows' text size raised, and on the Mac with VoiceOver and Full Keyboard Access. M01's tasks left checks for it: the diagrams' expanded view, the tabs (moving one without a mouse), Back and Forward, the tree and the sidebar's edge, and Home; M03 adds the find bar, the search panel, Quick Open and the Preferences window. (M01 replanning, 2026-12-05)
- **About and credits.** APP-6, generated from `CREDITS.md` and the npm and Rust dependencies at build time, and the **Help** menu (APP-3.1). (planning, 2026-11-29)
- **Updates.** APP-7.4 and its setting in Preferences (PREF-2.6): the updater plugin, its signing key kept as a repository secret, and the release workflow publishing its manifest. (planning, 2026-11-29)
- **The public release.** A README written for strangers, with screenshots and install steps on both platforms (including SmartScreen, and Gatekeeper unless the Mac's app is notarized), release notes, and a project page linking to GitHub Releases. (planning, 2026-11-29)
- **Decide on signing for the Mac.** An unsigned Mac app has to be allowed in System Settings before it opens the first time. Notarizing it needs the Apple Developer Program ($99 a year). M02 releases it unsigned for the owner; decide before the public release. (planning, 2026-11-29; replanning, 2026-12-12)

---

## Anytime

- **Report micromark's slowdown on long documents.** Parsing does more work for each list item or quote the longer the document is (in `micromark/lib/initialize/document.js`, `EditMap.consume`), and the GFM footnote extension more for each footnote, so a 1 MB document of lists takes about 4 s. Worth an issue upstream with the measurements from T3b. A fix there would let VIEW-7.4's 1 MB limit rise. (noticed in T3b)

---

## Parked

- **Respect `.gitignore` in the tree**, as a setting, for folders slowed or cluttered by generated output. The `ignore` crate already supports it (TREE-1.3, FILE-5). **Revisit when** a folder the owner opens is slowed or cluttered by ignored files. (owner, 2026-11-29)
- **One window per folder**, for reading several folders at once: a new window from **File → New Window**, and a document opened from outside going to the window whose folder holds it (FILE-4.1, M01 decision 10). **Revisit when** the owner misses it in daily reading (M03), or when planning after version 1. (planning, 2026-11-29)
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
