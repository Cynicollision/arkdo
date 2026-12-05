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

- **Report micromark's slowdown on long documents.** Parsing does more work for each list item or quote the longer the document is (in `micromark/lib/initialize/document.js`, `EditMap.consume`), and the GFM footnote extension more for each footnote, so a 1 MB document of lists takes about 4 s. Worth an issue upstream with the measurements from T3b. A fix there would let VIEW-7.4's 1 MB limit rise. (noticed in T3b)
- **Check copying from the native menus on the Mac.** The context menus' **Copy**, **Copy Link** and **Copy Path** write the clipboard from the webview when the menu's choice arrives as an event (`copySelection` in `app/src/document/selection.ts`, `copyText` in `app/src/App.svelte`). WebView2 allows that, but WKWebView may refuse a clipboard write without a user gesture. If it does on the Mac, a core command that writes plain text and HTML to the clipboard would make both platforms the same. (PR 8 review, gemini)
- **Move to TypeScript 7.** TypeScript is held at `~6.0` in the root `package.json`, because typescript-eslint and svelte-check don't support 7 yet. Move up once both do. (noticed in T1)
- **A run of backticks in inline math hangs the renderer.** `$`, a few thousand backticks and `x$` take a second at 4,000 backticks and about eight times as long for each doubling, because the `` $`…`$ `` regular expression in `remarkGithubInlineMath` (`packages/render/src/math.ts`) backtracks. The render never fails, so APP-4.2 never shows the source, and every later document waits behind it in the one worker, which has no time limit (`app/src/document/render-client.ts`). (review 2026-12-05, render)
- **An alert whose text starts with formatting is a plain blockquote.** `> [!WARNING]` followed by `> **Do not** do this.` renders as a blockquote with `[!WARNING]` in it, and so does an alert whose text starts with code, a link or an image. GitHub makes all of them alerts. `toAlert` in `alerts.ts` can't tell formatting on the marker's line from formatting on the line after it. VIEW-1.2 is Partial until this is fixed. (review 2026-12-05, render)
- **Code inside Markdown, Vue, Svelte and the like is highlighted only once its language has been used.** Shiki's grammars for languages that embed others (`markdown`, `vue`, `svelte`, `astro`, `mdx`, `latex` and a few more) highlight the embedded code only if its language is already loaded, and `rehypeCode` in `code.ts` loads only the languages a document's fences name. So a ```` ```markdown ```` block containing Python is plain until some document has used Python. The same document then renders differently depending on what the worker rendered before, which reloading only what changed (VIEW-5.3) and the tests assume can't happen. (review 2026-12-05, render)
- **One failed Shiki start fails every later render that has code.** `getHighlighter` in `code.ts` keeps the rejected promise, and the worker is replaced only when it dies, not when a render rejects (`render-client.ts`), so this lasts until the window reloads. (review 2026-12-05, render)
- **Math can be given negative sizes without limit.** KaTeX's `maxSize` caps only positive sizes, so `$\rule[-100000em]{1em}{1em}$` gives `height:100000em`, and `\raisebox` and `\hspace` take any negative size too, making the page millions of pixels tall. `MAX_SIZE` in `math.ts` claims to be the largest size math may give anything, and its test (`APP-5.3 math cannot make anything larger than the size limit`) checks only positive sizes. (review 2026-12-05, render)
- **A Windows path in a `<source srcset>` doesn't show.** `rehypeLocalPaths` in `addresses.ts` turns Windows paths into `file:` URLs only in `href` and `src`. So `<source srcset="C:\pics\dark.png">` keeps its path, which the document view reads as a URL with the scheme `c:` and drops. view.md's Known gaps says Windows paths in images work. (review 2026-12-05, render)
- **Some front matter values differ from GitHub's.** `.inf` and `.nan` show as `null` and `1.0` as `1`, because `scalar` in `front-matter.ts` uses `JSON.stringify`. Keys that look like whole numbers come first, in numeric order, because `mappingRows` takes a JavaScript object's key order: `10: a` above `2: b` shows `2` first. VIEW-1.6 is Partial until these are fixed or kept on purpose. (review 2026-12-05, render)
- **The document's own HTML can make alerts, math and diagrams.** The sanitizing schema (`schema.ts`) lets any `div` and `p` keep the alert classes, and `code` keep any `language-` class. So a raw `<div class="markdown-alert markdown-alert-note">` with its title paragraph becomes an alert, even inside a list, where `remarkAlerts` deliberately makes none; `<code class="language-math">` is drawn by KaTeX; and `<pre><code class="language-mermaid">` becomes a diagram. Nothing can run this way, since what's added is Arkdo's own output, but it's a difference from Markdown's alerts, math and diagrams that GitHub's rendering should be checked against. (review 2026-12-05, render)
- **Renderer tests missing.** No test renders a document with Windows line endings (VIEW-7.1), front matter nested deeper than `MAX_DEPTH`, a `srcset` whose later address is from the web or another computer, or the same document twice with another rendered in between (`render.test.ts`, `fixtures.test.ts`). (review 2026-12-05, render)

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

---

## Anytime

Nothing yet.

---

## Parked

- **Respect `.gitignore` in the tree**, as a setting, for folders slowed or cluttered by generated output. The `ignore` crate already supports it (TREE-1.3, FILE-5). **Revisit when** a folder the owner opens is slowed or cluttered by ignored files. (owner, 2026-11-29)
- **One window per folder**, for reading several folders at once: a new window from **File → New Window**, and a document opened from outside going to the window whose folder holds it (FILE-4.1, M01 decision 10). **Revisit when** the owner misses it in daily reading (M02), or when planning after version 1. (planning, 2026-11-29)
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

| Area | Paths | When | Findings kept of found |
|---|---|---|---|
| The renderer | `packages/render/` | 2026-12-05 (M01 T9) | 9 of 9 |
