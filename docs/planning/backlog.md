# Backlog

Work outside the milestone being built. The milestones in order are in the [roadmap](roadmap.md). The one being built has its own file in [milestones/](milestones/), and work for it goes there, not here.

Each section says what happens to its items next:

- **Inbox**: found but not sorted yet. Follow-up work noticed during other work, and anything a review turns up, lands here. Only the owner moves an item out.
- **A milestone not planned yet** (M02 ...): what's known so far about it, until a planning session writes its file.
- **Anytime**: self-contained work with a clear end that needs no decision first, small enough for a PR of its own between milestone tasks.
- **Parked**: waiting on something. Each item says what, as **Revisit when**.
- **Ideas**: not committed to.
- **Reviews**: each area of the code reviewed with fresh eyes, its paths, when, and how many of the findings were kept.

An item is one bullet: a bold title, what's wrong or wanted, and where (file and symbol, or requirement IDs), ending with where it came from, such as `(PR 12)` or `(noticed in T4)`. Delete an item once it's done. Git history is the changelog.

---

## Inbox

- **Find why the diagrams' web test sometimes sees an image load.** `DIAG-1.7 nothing in a diagram loads from the web` in `app/src/document/DocumentView.test.ts` has failed twice in CI's Chromium, once with an image node's `https://example.com/node.png` among the resources loaded (`loaded`), and passed on a rerun and locally. Either the test counts a request the diagrams' page refused (`app/diagram.html`'s policy), or something reaches the web for a moment while the diagram is drawn. Worth finding out which, since DIAG-1.7 is a promise about privacy. (PR 14, CI)
- **Give the theme classes' test more time.** `one class serves both themes` in `packages/render/src/code.test.ts` loads every sample's grammar and both themes, and takes about 5.2 s on the owner's computer, over Vitest's 5 s limit, so `npm run check` fails there now and then. A longer timeout on that test, or fewer grammars, would steady it. (noticed in PR 14)
- **Draw only the tree's rows in view.** The sidebar draws every row of the expanded folders, so **Expand All** on a big folder takes about a third of a second for 6,000 rows and grows with it. Virtual rows in `app/src/lib/Sidebar.svelte` would keep it quick; worth measuring on the owner's biggest folder in T10. (noticed in T7b)
- **Keep the text in place when a bar appears.** A bar shown over a document, such as **This file was deleted or moved.**, pushes the document down by its height, so the text being read moves (VIEW-5.2's spirit). Scrolling by the bar's height as it appears, or laying bars over the document, would fix it. `app/src/document/DocumentView.svelte`. (noticed in T4a)
- **Report micromark's slowdown on long documents.** Parsing does more work for each list item or quote the longer the document is (in `micromark/lib/initialize/document.js`, `EditMap.consume`), and the GFM footnote extension more for each footnote, so a 1 MB document of lists takes about 4 s. Worth an issue upstream with the measurements from T3b. A fix there would let VIEW-7.4's 1 MB limit rise. (noticed in T3b)
- **Check copying from the native menus on the Mac.** The context menus' **Copy**, **Copy Link** and **Copy Path** write the clipboard from the webview when the menu's choice arrives as an event (`copySelection` in `app/src/document/selection.ts`, `copyText` in `app/src/App.svelte`). WebView2 allows that, but WKWebView may refuse a clipboard write without a user gesture. If it does on the Mac, a core command that writes plain text and HTML to the clipboard would make both platforms the same. (PR 8 review, gemini)
- **Let KaTeX's smallest font load in the built app.** Vite inlines `KaTeX_Size3` as a `data:` URL, since it's under its 4 KB `assetsInlineLimit`, and the Content Security Policy's `font-src 'self'` blocks it, so math that uses it (the largest delimiters) falls back to another font in the built app. The dev build doesn't show it. Turning inlining off for fonts in `app/vite.config.ts` (`build.assetsInlineLimit`), or allowing `data:` fonts, would fix it. (noticed in T5)
- **Move to TypeScript 7.** TypeScript is held at `~6.0` in the root `package.json`, because typescript-eslint and svelte-check don't support 7 yet. Move up once both do. (noticed in T1)

---

## M02 Version one

- **Find, folder search and Quick Open.** SRCH. Folder search is the part the owner wants most. The Rust core searches the files, and clicking a result hands off to the find bar. (planning, 2026-11-29)
- **The Preferences window.** PREF-1 and PREF-2, gathering the settings M01 stores, plus the serif document font (PREF-2.4). (planning, 2026-11-29)
- **About and credits.** APP-6, generated from `CREDITS.md` and the npm and Rust dependencies at build time. (planning, 2026-11-29)
- **Updates.** APP-7.4: the updater plugin, its signing key kept as a repository secret, and the release workflow publishing its manifest. (planning, 2026-11-29)
- **The public release.** A README written for strangers, with screenshots and install steps (including SmartScreen), release notes, and a project page linking to GitHub Releases. (planning, 2026-11-29)

---

## M03 The Mac

- **Make it right on a Mac.** APP-3.4 and APP-8.2: the app menu, ⌘ shortcuts, Back and Forward on ⌘[ and ⌘], files from Finder through `RunEvent::Opened`, staying open with no window, and Reveal in Finder. Check rendering in WKWebView against the fixtures by eye. (planning, 2026-11-29)
- **Decide on signing for the Mac.** An unsigned Mac app has to be allowed in System Settings before it opens the first time. Notarizing it needs the Apple Developer Program ($99 a year). Decide before releasing the Mac build. (planning, 2026-11-29)

---

## Anytime

Nothing yet.

---

## Parked

- **Respect `.gitignore` in the tree**, as a setting, for folders slowed or cluttered by generated output. The `ignore` crate already supports it (TREE-1.3, FILE-5). **Revisit when** a folder the owner opens is slowed or cluttered by ignored files. (owner, 2026-11-29)
- **One window per folder**, for reading several folders at once: a new window from **File → New Window**, and a document opened from outside going to the window whose folder holds it (FILE-4.1, M01 decision 10). **Revisit when** the owner misses it in the trial, or when planning after version 1. (planning, 2026-11-29)
- **Code signing for Windows**, to remove SmartScreen's warning (APP-7.5), through Microsoft's cloud signing service at about $10 a month. **Revisit when** people other than the owner start using Arkdo. (planning, 2026-11-29)
- **Recents in the taskbar's jump list and the Dock's menu.** Tauri has no built-in support, so this needs platform code in the Rust core. **Revisit when** planning after version 1. (planning, 2026-11-29)
- **An Android viewer**, native, using `@arkdo/render` and Mermaid in a WebView (M01 decision 4). **Revisit when** version 1 has shipped. (planning, 2026-11-29)

---

## Ideas

- **Line numbers from the source** beside the rendered blocks, so a place in Arkdo can be matched to the same line in an editor. Dropped from v1 as hard to get right (owner, 2026-11-29). It's less hard than it looks, since the renderer already records each block's source line (VIEW-5.2). Lines inside a long paragraph or a table can't be shown individually, which is the hard part. (planning, 2026-11-29)
- **An outline of the document's headings**, as a panel or a drop-down, for long documents. (planning, 2026-11-29)
- **Regular expressions in search** (SRCH-Q2). (planning, 2026-11-29)
- **Copy a diagram as an image** (SVG or PNG), beside **Copy Source** (DIAG-4.3). (planning, 2026-11-29)
- **winget and Homebrew packages**, for installing and updating from the command line. (planning, 2026-11-29)

---

## Reviews

None yet.

| Area | Paths | When | Findings kept of found |
|---|---|---|---|
