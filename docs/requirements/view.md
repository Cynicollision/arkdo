# The Document (`VIEW`)

How a document is rendered and read: Markdown as GitHub renders it, typography and width, links and local images, web images, live reload, selecting and copying, zoom, an outline of the headings, and files that aren't quite what they should be. Mermaid diagrams have their own domain, [DIAG](diagrams.md).

## VIEW-1 It renders Markdown as GitHub does

| ID | Requirement | Status |
|---|---|---|
| VIEW-1.1 | The app shall render CommonMark with GitHub Flavored Markdown: tables (with column alignment), task lists (as checkboxes that can't be ticked), strikethrough, autolinks and footnotes. | Implemented |
| VIEW-1.2 | The app shall render GitHub's alerts (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`) with their icons and colors. | Implemented |
| VIEW-1.3 | Headings shall get the same anchor IDs GitHub gives them, so `#heading` links written for GitHub work. | Implemented |
| VIEW-1.4 | Fenced code blocks shall be highlighted by their language in the current theme, plain when the language is unknown, missing or left out for its grammar's license (Known gaps), with a **Copy** button that copies the code. | Implemented |
| VIEW-1.5 | Math shall render as GitHub renders it: inline `$…$` and `` $`…`$ ``, display `$$…$$`, and ```` ```math ```` blocks. An expression that fails to render shows its source, marked as an error. | Implemented |
| VIEW-1.6 | YAML front matter shall show as a table at the top of the document, with a row per key, as GitHub shows it. Front matter that isn't valid YAML shows as a code block. | Implemented |
| VIEW-1.7 | Emoji shortcodes (`:tada:`) shall render as emoji, as on GitHub. | Implemented |
| VIEW-1.8 | HTML in a document shall render as GitHub allows it: `<details>` and `<summary>`, `<kbd>`, `<sup>`, `<sub>`, `<br>`, `<img>` with `width`, `height` and `align`, and the rest of GitHub's allowed set. Its classes are removed, so it can't make an alert, math or a diagram. Everything else is removed, and nothing can run (APP-5.3). | Implemented |
| VIEW-1.9 | A set of test documents covering VIEW-1 and DIAG shall have their expected rendering checked in, each checked by eye against GitHub's rendering when it's written. A difference from GitHub is fixed, or listed under Known gaps when it's kept on purpose. GitHub is the reference for what's standard, not something the tests depend on: they never fetch from GitHub or store its HTML (owner, 2026-11-29). | Implemented |

## VIEW-2 It's comfortable to read

| ID | Requirement | Status |
|---|---|---|
| VIEW-2.1 | Documents shall be set in GitHub's style of typography using the system's fonts: Segoe UI Variable and Cascadia Mono on Windows, SF Pro and SF Mono on the Mac. Preferences can switch the body text and headings to the system's serif, New York on the Mac and Georgia on Windows (PREF-2.4, owner, 2026-12-19). | Implemented |
| VIEW-2.2 | **View → Width** (and Preferences, PREF-2.2) shall offer **Full**, which uses the whole width of the document area, or **Document** at 50%, 60%, 70%, 80% or 90% of it, centered, with its text never wider than 980 px at 100% zoom, so lines stay readable on a wide screen. The default is Document at 80% (owner, 2026-11-29, was VIEW-Q1). | Implemented |
| VIEW-2.3 | Light and dark (APP-1.3) shall apply to the document, its code highlighting, math and diagrams. | Implemented |
| VIEW-2.4 | A table or code block wider than the document shall scroll sideways within itself, with ← and → too once Tab reaches it. The document itself never scrolls sideways. A diagram shrinks to fit instead (DIAG-1.5, owner, 2026-11-29). | Partial |

## VIEW-3 Links and local images work

| ID | Requirement | Status |
|---|---|---|
| VIEW-3.1 | A link to another document, relative to this one or absolute, shall open it as TAB-5.1 says, scrolled to its `#heading` if the link names one. | Partial |
| VIEW-3.2 | A `#heading` link shall scroll to that heading in the document. The heading gone to shall have the keyboard, so Tab and a screen reader go on from it. | Implemented |
| VIEW-3.3 | Web links (`http:`, `https:`) and `mailto:` links shall open in the system's default browser or mail app. | Implemented |
| VIEW-3.4 | A link to any other local file or folder shall reveal it in the file manager (FILE-7) rather than open it, so a link can never launch a program. | Implemented |
| VIEW-3.5 | A link to a file that doesn't exist shall say **File not found:** and the path, and go nowhere. | Implemented |
| VIEW-3.6 | Images on disk, relative to the document or absolute, shall show. One that's missing shows its alt text, marked as missing. | Implemented |

## VIEW-4 Web images load only when allowed

| ID | Requirement | Status |
|---|---|---|
| VIEW-4.1 | The **Web images** setting shall be **Ask** (the default), **Always load** or **Never load** (PREF-2.5). | Implemented |
| VIEW-4.2 | With **Ask**, a document's web images shall be held back and shown as placeholders with their alt text. A bar above the document says **This document has images from the web.** with **Load Images**, **Always Load** and **Don't Ask Again**. | Implemented |
| VIEW-4.3 | **Load Images** shall load that document's web images for as long as its tab is open, reloads included. | Partial |
| VIEW-4.4 | **Always Load** shall set the setting to **Always load**, and **Don't Ask Again** shall set it to **Never load**. Both can be changed back in Preferences. | Implemented |
| VIEW-4.5 | With **Never load**, web images shall show as placeholders and no bar shall appear. | Implemented |
| VIEW-4.6 | No other content shall come from the web, whatever the setting: no fonts, styles, scripts or frames. | Implemented |

## VIEW-5 It's always current

| ID | Requirement | Status |
|---|---|---|
| VIEW-5.1 | A change saved to an open document shall be on screen within 500 ms. | Implemented |
| VIEW-5.2 | A reload shall keep the reader's place. The text at the top of the window stays there, even when content above it grew or shrank. If that text was removed, the nearest remaining part of the document takes its place. | Partial |
| VIEW-5.3 | A reload shall redraw only what changed, with no flash of a blank or unstyled page. | Implemented |
| VIEW-5.4 | A document whose tab isn't active shall be brought up to date when its tab is shown, at its place. | Implemented |
| VIEW-5.5 | A file caught mid-save (briefly empty, locked, or changing while it's read) shall not replace what's on screen: the read is retried for up to a second before the result is shown. | Implemented |

## VIEW-6 Text can be selected, copied and zoomed

| ID | Requirement | Status |
|---|---|---|
| VIEW-6.1 | The user can select any text in the document and copy it (Ctrl+C), as plain text and as formatted text for pasting into rich editors. The interface around it, and a diagram in its expanded view (DIAG-4.1), aren't selected by clicking. Math is copied as its TeX source, with its dollar signs (owner, 2026-12-22). | Partial |
| VIEW-6.2 | Ctrl+A shall select the whole document and nothing outside it. | Implemented |
| VIEW-6.3 | **Zoom In**, **Zoom Out** and **Actual Size** (APP-3.1, Ctrl + mouse wheel, and pinching the trackpad) shall zoom the document from 50% to 300% in 10% steps. The zoom shall apply to the document only, not the tabs, tree or status bar, be the same for every document, and be remembered between sessions. | Implemented |
| VIEW-6.4 | Right-clicking the document shall offer **Copy** (with a selection), **Select All**, **Copy Link** on a link, and **Copy Source** on a diagram (DIAG-4.3). | Implemented |

## VIEW-7 Odd files are handled gracefully

| ID | Requirement | Status |
|---|---|---|
| VIEW-7.1 | The app shall read UTF-8 with or without a byte-order mark, and UTF-16 with one, with either kind of line ending. | Implemented |
| VIEW-7.2 | A file in any other encoding shall still be shown, with bytes that aren't valid replaced, and a bar saying **This file isn't UTF-8, so some characters may be wrong.** | Implemented |
| VIEW-7.3 | An empty file shall show **This file is empty.** | Implemented |
| VIEW-7.4 | A file over 1 MB (owner, 2026-11-29, was VIEW-Q2) shall be shown as plain text, with a bar saying it's too large to render quickly and a **Render Anyway** button. | Implemented |
| VIEW-7.5 | A file that can't be read (no permission, locked) shall say why and offer **Retry**, keeping any content already shown. | Implemented |
| VIEW-7.6 | A file over 10 MB shall not be read, so it can't hold up or run out the window's memory: it shows **This file is too large to show** with its size, and **Reveal in File Explorer** (owner, 2026-12-05). | Implemented |

## VIEW-8 A long document has an outline

| ID | Requirement | Status |
|---|---|---|
| VIEW-8.1 | The user can show an outline of the active document's headings, in a panel at the document's right, in order and indented by how they're nested, named as they read in the document. A document with no headings shall say so. | Implemented |
| VIEW-8.2 | Choosing a heading shall scroll the document to it and add a step to the window's history, as following a `#heading` link does (TAB-5.2). | Implemented |
| VIEW-8.3 | The outline shall mark the heading the reader is under, and follow live reloads (VIEW-5). | Partial |
| VIEW-8.4 | **View → Show Outline** (Ctrl+Shift+B) shall show and hide it, and showing it shall put the keyboard on the heading the reader is under. Its keys shall be the tree's (TREE-2.4): ↑ and ↓ move, Enter goes to the heading, and typing its first letters jumps to it. Esc shall return to the document, at the heading last gone to if it hasn't been scrolled since, leaving the outline open. | Implemented |
| VIEW-8.5 | The outline is hidden until it's first shown, and can be resized by dragging its edge. Whether it shows and its width shall be remembered, for every document (owner, 2026-12-20, was VIEW-Q3). | Implemented |

## Known gaps

- **A web image at an `http:` address loads over `https:`**, since the Content Security Policy lets only `https:` images in (VIEW-4.6). An image from a server without `https:` stays broken. GitHub shows it, through its own image proxy.
- **A link or image on another computer** (`//server/a.md`, `file://server/a.png`) goes nowhere, unless the document is on that same share, so a document can't make the app reach the network (APP-5.2). One to a symbolic link on this computer that leads to another goes nowhere either, unless something was opened from there.
- **A drive letter mapped to a share** counts as this computer, so a document's link or image there is followed like any other. The share is already connected, so no other computer is reached for it (APP-5.2).
- **A save that pauses partway**, with nothing written for as long as the file takes to read, is shown half-written until the next change. A file that changes while it's read is read again (VIEW-5.5), but a pause can't be told from a finished save.
- **Other encodings are guessed only so far** (VIEW-7.2). UTF-32 with a byte-order mark, and UTF-16 without one whose text is mostly ASCII, are decoded as such; anything else not UTF-8, such as Windows-1252, is decoded as UTF-8 with what isn't valid replaced. Each shows the bar.
- **The reader's place is lost** (VIEW-5.2) on a reload when it's in a `<details>` they opened, which closes, or in a document shown as plain text; and it can move to another block when several read the same, when the paragraph read is deleted beside a footnote's definition, or below a closed `<details>`. M04's T11 fixes these and the next five.
- **The outline marks the wrong heading** (VIEW-8.3) below a closed `<details>` with headings in it, and loses the mark of one chosen near the document's end on a reload.
- **A link doesn't always get there** (VIEW-3.1): one in a diagram's expanded view does nothing when clicked, and one to a heading just added to a document open in another tab goes to its top.
- **Wide math can make the document scroll sideways** (VIEW-2.4): a `$$…$$` written on one line, or inline math wider than the document.
- **Math copies as its parts, twice** (VIEW-6.1).
- **A web image in a `<source>` whose address has a comma in it** doesn't load once allowed (VIEW-4.3).
- **Differences from GitHub, kept on purpose** (VIEW-1.9):
  - A heading has no link icon beside it on hover. GitHub's is for copying a link to the heading, which a viewer of local files has less use for.
  - An image isn't a link to itself. On GitHub, clicking one opens it in a new tab.
  - A link to a heading that starts `#user-content-`, as GitHub's own page writes them, finds its heading too.
  - Blocks don't get `dir="auto"`, so a right-to-left paragraph in a left-to-right document is aligned left.
  - `accesskey` is removed from the document's HTML, so a document can't take over the app's shortcuts. GitHub keeps it.
  - Windows paths in links and images (`C:\docs\a.md`) work, for VIEW-3.1 and VIEW-3.6. GitHub drops them.
  - An image at a protocol-relative address (`//example.com/a.png`) is a web image (VIEW-4). GitHub drops it.
  - GitHub's own emoji that aren't Unicode (`:octocat:`, `:shipit:`) stay as their shortcodes.
  - Front matter that isn't valid YAML shows as code, without GitHub's error message above it.
  - Front matter's values show as they're written. GitHub does that for most, such as `1.0` and dates, but shows `.inf` as `Infinity`, `.nan` as `NaN`, `0x1F` as `31` and `yes` as `true`.
  - Math is drawn by KaTeX, where GitHub uses MathJax. The few commands only MathJax knows show as errors, it's slightly larger, and the spacing differs slightly.
  - Math that fails shows its source in red, with the reason when it's hovered. GitHub puts the reason in a box above the source.
  - Math is read before Markdown's escapes and links. GitHub shows `\,` in `$$…$$` as a comma, and makes a web address in `$…$` a link rather than math.
  - Code is highlighted with VS Code's grammars, where GitHub uses its own. A language either one doesn't know is plain, and the colors of some tokens differ.
  - Ten languages are plain since their grammars' licenses can't be carried in the app (APP-6.2): Ada, AutoHotkey v2, gnuplot, nginx, Org and Racket, under the GPL or LGPL, and DAX, Dream Maker, GLSL and Tcl, with no license to be found. AutoHotkey v1 is highlighted.
  - Comments in code are the darker grey of github.com's own pages, `#59636e`, rather than the editor theme's `#6e7781`, which is under WCAG AA on a code block (APP-9.1).
  - A code block's **Copy** button shows while the block is hovered or the button is focused. GitHub's always shows.
  - A diagram has one button, to expand it (DIAG-4.1), shown on hover, where GitHub's has buttons to pan and zoom it in place. A diagram's error shows without GitHub's heading and its link to help.
  - A missing image, or a web image held back, is a labelled placeholder (VIEW-3.6, VIEW-4.2), rather than the browser's broken image.
  - A web address inside HTML that's shown as text, such as an `<iframe>`'s, isn't a link.

## Notes

- **Why 1 MB** (VIEW-7.4). Measured on real files in M01 T3b, rendering takes about 2 ms per KB up to a few hundred KB. Above that it grows faster than the file, for documents made mostly of lists or quotes: about 4 s at 1 MB, 10 s at 2 MB and 40 s at 5 MB. The cause is in the Markdown parser, micromark, which does more work for each list item or quote the longer the document is, and in its footnote extension. Documents this large are rare, mostly generated changelogs and license bundles, and **Render Anyway** is one click.

- **What "as GitHub does" means.** GitHub's rendering on github.com, for `.md` files viewed in a repository, is the reference. Where GitHub and the CommonMark spec differ, GitHub wins. What GitHub doesn't render (wiki links, MDX, Obsidian callouts) isn't supported.
- **Line numbers from the source**, shown beside the rendered blocks to match an editor, were dropped from v1 (owner, 2026-11-29). They're in the backlog's Ideas. The renderer keeps each block's source line anyway, for VIEW-5.2.
