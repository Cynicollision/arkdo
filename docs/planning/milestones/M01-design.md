# M01 — Design

How Arkdo's window looks, from the design pass (T2), for the tasks that build it (T3 to T9). The owner approved it from mockups of every part below, in light and dark, on 2026-11-29. The colors, fonts and sizes are tokens in `app/src/theme.css`. This file says where each is used. When M01 ships, what stays true is folded into [02-architecture.md](../../02-architecture.md) and this file is deleted.

## Decided in the design pass

Each was an open question, decided by the owner on 2026-11-29:

- **Menus** (was APP-Q1): the system's own menu bar under the system's title bar. A custom title bar with the menus in it was rejected because it gives up Windows 11's Snap layouts (APP-1.4). **Changed by the owner on 2026-12-04:** the menu bar's row took space for three menus and looked cramped, so the window has no menu bar, and a ☰ button opens one native menu with all their items in groups, now APP-3.5. A menu of File ▸, View ▸ and Go ▸ was tried first, and the owner chose the flat one, a click shorter. The system's title bar, Snap layouts, the menus' dark mode and screen readers all stay. The button isn't in the tab row: it starts the sidebar's header, or the status bar when there's no sidebar.
- **Document width** (was VIEW-Q1): Document at 80% by default, with the text never wider than 980 px at 100% zoom, whatever the share (VIEW-2.2). Without the cap, 80% of a maximized 1920 px window runs to about 170 characters a line.
- **After trying T7b** (owner, 2026-12-04): what's clicked shows the hand cursor; the tab row lost **Back** and **Forward**, which read as moving along the row, for ‹ and › that scroll it, while history stays on the keys, the mouse and the Go menu; and **Expand All** and **Collapse All** became one button in the sidebar's header, which collapses while a folder is open and expands when none is.
- **The icon** (was APP-Q2): the ark, a page carried in a blue hull. Its source is `app/src-tauri/icons/icon.svg`, and the app's icon files are made from it ([04-development.md](../../04-development.md), Where things are).

## The window

```
┌───────────────────────────────────────────────────────────────┐
│ ◆ file.md — folder — Arkdo                        ─   □   ✕  │ system title bar
├──────────────┬────────────────────────────────────────────────┤
│☰ folder   ⇳ ⋯│ 📌 roadmap.md  📌 M01-daily-viewer.md           │ pinned row (only with pins)
│ ▾ docs       │ 02-architecture.md ×  README.md · docs        ▾│ tab row
│   ▸ planning ├────────────────────────────────────────────────┤
│   ▌02-arch…  │ bar (web images, deleted file …), when needed   │
│   01-vision  │                                                 │
│              │        the document, centered                   │
│ sidebar      │                                                 │
├──────────────┴────────────────────────────────────────────────┤
│ C:\…\docs\02-architecture.md                            110%  │ status bar
└───────────────────────────────────────────────────────────────┘
```

- The title bar and every menu (the ☰ button's, the context menus of APP-1.5) are the system's. The app doesn't style them. On the Mac the menus are the system's menu bar, and there's no ☰ button.
- **The ☰ button** (APP-3.5) is a 26 px icon button, Octicons' three bars in `--ui-muted`, at the start of the sidebar's header. With no sidebar it starts the status bar, 24 by 20 px, and the status bar shows even with no document, and its menu opens from the button's top, so the system puts it above the bar when there's no room below. On Home it's at the top left, 6 px in.
- The tabs sit over the document only, not over the sidebar, since they belong to the document and the sidebar to the folder.
- The interface's text is `--font-ui` at `--ui-text` (13 px), and the status bar's is `--ui-small` (12 px).
- Icons are GitHub's [Octicons](https://primer.style/octicons/) at 16 px, as inline SVG in `currentColor`, which matches the alert icons in documents. They are credited in `CREDITS.md`, since the alerts in documents use them (T3a).
- Every control shows a 2 px `--focus` outline, 2 px out, when focused from the keyboard (APP-9.2). Hover is a `--ui-hover` background, and what's clicked (buttons, tabs, the tree's rows) shows the hand cursor. Nothing animates except the status bar's **Copied**, and nothing does under reduced motion (APP-9.3).
- Buttons are 24 px high in bars and 32 px on Home, `--radius` corners, `--button` with a `--button-border`. The one button that does the expected thing is primary: `--accent-emphasis` with `--on-accent` text.

## Tabs

- **The tab row** is `--tab-row-height` (36 px) on `--ui-surface`, with a `--ui-border` line under it. It ends with ▾, which lists the row's tabs (TAB-1.8). **Back** and **Forward** have no buttons (TAB-5.3). It doesn't show while every tab is pinned, except that it floats under the pinned row, saying **Drop here to unpin**, while one is dragged (TAB-2.2).
- **A tab** is 30 px high, with `--radius-tab` top corners, at most 220 px wide, its name cut short with an ellipsis. It's in `--ui-muted`, and the × is shown on hover. **The active tab** has the document's background and a `--ui-border` outline that's open at the bottom, so it joins the document below, with its name in `--ui-fg` and its × always shown.
- **Two tabs with the same name** add the nearest folder that tells them apart, as `README.md · docs`, with the folder in `--ui-muted` (TAB-1.2).
- **A deleted or moved file's tab** shows its name struck through, in italics, after a `--alert-caution` error icon (TAB-1.9).
- **Too many tabs:** the row scrolls sideways, between ‹ and ›, 20 by 26 px icon buttons that scroll it by three quarters of its width, in `--ui-faint` when it's at that end (TAB-1.8). The last tab in view fades out at each edge with more beyond it.
- **The pinned row** shows above the tab row only while a tab is pinned, with 5 px by 8 px padding and a `--ui-border` line under it. It wraps onto more lines rather than scrolling (TAB-2.4). Pinned tabs are 24 px chips with `--radius` corners: a pin icon and the name, with no ×. The active one is `--ui-raised` with a `--ui-border` outline and a pin in `--accent`.

## Sidebar and tree

- `--sidebar-width` (260 px) wide by default on `--ui-sidebar`, with a `--ui-border` line on its right. Its edge can be dragged between 160 and 600 px, and shows a 2 px `--accent` line while it's hovered, dragged or focused (TREE-2.6).
- **The header** is 36 px: the ☰ button where there is one (APP-3.5), the folder's name in semibold, then one button that's **Collapse All** (Octicons' fold) while a folder shown is expanded and **Expand All** (unfold) when none is, and a ⋯ menu with **Rescan** and **Reveal in File Explorer** (TREE-2.3, TREE-2.7), both 26 px icon buttons.
- **Rows** are `--row-height` (24 px), indented 14 px a level, with a chevron for a folder and a file icon for a document, both in `--ui-muted`. Rows have `--radius` corners and 6 px of margin on each side. **The active document's row** (TREE-3.1) is `--ui-selected`, with a 3 px `--accent` bar at its left, as in Windows 11's own navigation.
- **The foot** shows only while something is going on, above a `--ui-border` line, in `--ui-small` and `--ui-muted`:
  - While scanning (FILE-5.1): a spinner, **Scanning… 1,240 files** and **Stop**.
  - Once stopped (FILE-5.2): **Scan stopped at 1,240 files. The tree is incomplete.** and **Rescan**.
  - At the limit (FILE-5.4): **Stopped after 20,000 folders. The tree is incomplete.** and **Rescan**.
- **No documents** (TREE-1.7) and **folder gone** (FILE-6.5) replace the tree with their line of text in `--ui-muted`, and for the second a **Close Folder** button.

## The document

- **The column** is centered in the document area with `--doc-padding` (32 px) on each side, at the share of the area that the width setting gives. Its text is never wider than `--doc-max-text` (980 px) at 100% zoom. **Full** fills the area, still padded.
- **Typography is GitHub's** (VIEW-2.1): `--font-doc` at `--doc-text` (16 px) with a line height of 1.5, and blocks 16 px apart. Headings are semibold at a line height of 1.25: h1 2 em and h2 1.5 em, both with a `--doc-border-muted` rule under them, then h3 1.25 em. Code is `--font-mono` at 85%, on `--doc-code-inline` inline and on `--doc-subtle` in blocks, with 16 px padding and 6 px corners. h1 and h2 use `--font-display`, the large optical size of Segoe UI Variable, which is the one place this differs from GitHub.
- **Colors are GitHub's,** for text, links, borders, tables and alerts. Links are underlined, as on GitHub.
- **A code block's Copy button** (VIEW-1.4) sits at its top right: 28 px, with `--doc-border` and `--doc-subtle`. It shows while the block is hovered or the button is focused. GitHub's always shows.
- **Code** is colored with the `--code-*` tokens, one for each kind of token (keyword, string and so on), in GitHub's colors.
- **Math that fails** (VIEW-1.5) shows its source in `--alert-caution`, with KaTeX's message as its tooltip.
- **A diagram** (DIAG-4.1) has an expand button at its top right, styled and shown as a code block's Copy button is. **A diagram that doesn't parse** (DIAG-2.1) is framed in `--bar-danger-border`: Mermaid's error comes first, in `--font-mono` on `--bar-danger` after a `--alert-caution` stop icon, with the source below it as a code block.
- **The expanded diagram** (DIAG-4.1) covers the whole window on `--doc-bg`, fitted with 32 px around it. Its tools float at the top right on `--ui-surface` with a `--ui-border` outline and `--radius-panel` corners: −, the zoom in `--ui-muted`, +, **Fit** and ×, as 28 px buttons. The diagram is dragged with a grab cursor.
- **Web images held back** (VIEW-4.2) are placeholders: a dashed `--doc-border` box on `--doc-subtle`, with an image icon and the alt text in `--doc-muted`. An inline image's placeholder is inline, and one in a paragraph of its own is a block 140 px high. **A missing image** (VIEW-3.6) is the same placeholder with an alert icon in `--alert-caution` and **(not found)** after its alt text.
- **An empty file** (VIEW-7.3) is one line, **This file is empty.**, in `--doc-muted`.

## Bars

A bar sits between the tabs and the document, across the whole document area, with an icon, its message and its buttons, the first one primary. It's `--ui-text`, with 6 px by 12 px padding and a line under it. There are three kinds:

| Kind | Colors | Icon | Used for |
|---|---|---|---|
| Inform | `--bar-info`, `--bar-info-border` | in `--alert-note` | Web images (VIEW-4.2), too large to render (VIEW-7.4) |
| Warn | `--bar-warn`, `--bar-warn-border` | in `--alert-warning` | Not UTF-8 (VIEW-7.2), deleted or moved (FILE-6.3) |
| Failed | `--bar-danger`, `--bar-danger-border` | in `--alert-caution` | Can't be read (VIEW-7.5) |

**The drop overlay** (FILE-3.5) covers the document area, 8 px in from its edges: a dashed 2 px `--accent` border with 8 px corners over a light accent tint, and an icon and the message centered in it, at 16 px semibold.

## Status bar

`--status-bar-height` (24 px) on `--ui-surface`, with a `--ui-border` line above it and text in `--ui-small` and `--ui-muted`.

- With no sidebar, the ☰ button starts the bar (APP-3.5).

- The path fills the bar, cut short with an ellipsis (APP-2.2).
- Clicking the path shows **Copied** after it, in `--alert-tip`, for a little over a second.
- While a link is hovered, the bar shows where it goes in place of the path, in `--ui-fg` (APP-2.4): a web link's URL, or a file's full path with any `#heading`.
- When the zoom isn't 100%, the bar shows it at the right, and clicking it resets the zoom (APP-2.5).

## Home

- One centered column, at most 600 px wide, with 56 px of padding above and 32 px at the sides, on `--doc-bg`. It has no sidebar and no status bar, since nothing is open. The groups below are 28 px apart.
- The ☰ button sits at the top left (APP-3.5).
- **At the top:** the icon at 40 px beside **Arkdo** in `--font-display` at 26 px semibold. Then **Open File…** (primary) and **Open Folder…**, both 32 px buttons with icons. Under them, a hint in `--ui-small` and `--ui-muted`: **Or drop files and folders anywhere in the window.**
- Each group has a heading in 12 px semibold `--ui-muted`.
- **The last session** is a card: `--ui-sidebar` with a `--ui-border` outline and `--radius-panel` corners. It shows the folder's name in semibold, the tab count below it in `--ui-muted` (**6 tabs, 2 of them pinned**), and **Reopen** at its right.
- **A recent** is a 32 px row: an icon, the name in medium weight, and the folder it's in, in `--ui-small` and `--ui-muted`. **A recent that's gone** (HOME-1.3) has its name in `--ui-muted` at normal weight, beside its folder and a **Not found** label, also in `--ui-muted`, so it's dimmed and still meets AA (APP-9.1).
- The keyboard's place (HOME-1.6) shows as `--ui-hover` with the focus ring inset.
- The **Reopen last session at startup** checkbox comes last.

## Colors

`app/src/theme.css` holds every color as `light-dark(light, dark)`. The theme follows the system (APP-1.3) unless the root element's `data-theme` is `light` or `dark`, which **View → Theme** sets. The groups:

- **`--ui-*`** for the window around the document: neutral greys with a slight cool tint.
- **`--accent`** and **`--accent-emphasis`**: GitHub's blue, for the active marks and primary buttons. Dark mode needs a deeper blue behind white text.
- **`--doc-*`** and **`--alert-*`**: GitHub's own document colors.
- **`--bar-*`** for the three kinds of bar.

`--ui-faint` is for icons and disabled controls only, never for text that has to be read.

`app/src/theme.test.ts` checks every pairing of text and background above against WCAG AA in both themes (APP-9.1). **Anything that pairs tokens in a new way adds the pair to that test.** The code highlighting's colors, `--code-*`, are GitHub's editor themes, checked against `--doc-subtle` there. The light theme's comment color was under AA, so it's github.com's own darker grey.
