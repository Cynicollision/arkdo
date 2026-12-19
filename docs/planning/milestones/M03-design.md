# M03 design

How M03's new parts look and behave, from the design pass (T1), which the owner approved in light and dark on 2026-12-19. [M03-daily-viewer.md](M03-daily-viewer.md) has the plan, and the requirements say what each part does. When a part ships, what stays true here is folded into [02-architecture.md](../../02-architecture.md), How the window looks, and this file is deleted when the milestone closes.

Everything uses the tokens in `app/src/theme.css` and the controls the app already has, unless this says otherwise.

## Match colors

The same in the document and in the search results. Two new pairs of tokens, which `theme.test.ts` checks for AA:

| | Background, light | Background, dark | Text, light | Text, dark |
|---|---|---|---|---|
| A match | `#ffe08a` | `#6a5310` | `#1f2328` | `#ffffff` |
| The current match | `#ff9d4d` | `#ffb366` | `#1f2328` | `#1f2328` |

A match sets its text's color too, so one inside highlighted code or a link still reads. A match is only a background and a color, with no outline or rounded corners, so T2 can try the CSS Custom Highlight API, which leaves the document's HTML alone for the live reload's patching.

## The find bar (T2)

- **A box floating at the top right of the document**, under the tabs and any bars, 8 px from the top and 20 px from the right: `--ui-surface`, a `--ui-border` border, `--radius-panel` and a shadow. The document doesn't move when it opens or closes. A row under the tabs was drawn too, and the owner chose the floating box.
- **It never hides the current match.** A match that would be under the box is scrolled clear of it.
- **In it, in order:** the text box, about 270 px wide, holding the count and the **Match Case** (`Aa`) and **Whole Word** (`ab`, underlined) toggles; **Previous Match** and **Next Match**; and **Close**. In a narrow window the text box shrinks and the rest stay.
- **With nothing found,** the count says **No results** in `--alert-caution`, and the box's border is that color.
- It stays open when the tab changes, and searches the document now shown.

## The search panel (T3)

- **It takes the sidebar's place**, at the sidebar's width. A magnifier in the tree's header opens it, before **Collapse All**. Its own header has a back arrow and **Search**, and on Windows the ☰ first. The arrow, or Esc in the text box, goes back to the tree as it was left.
- **Under the header:** the text box with the two toggles; **Folder** and **Open documents** as a two-part switch; and the total (**191 results in 20 documents**).
- **A document's row** has a chevron, its name in bold, its folder in `--ui-muted`, and its count in a pill. Clicking it collapses its results.
- **A result** shows its line's text around the match, starting a few words before it, on up to two lines, so there's enough of the sentence to tell results apart (owner). The one last opened is marked as the tree marks the active document.
- **The foot** shows only while a search runs (**Searching… 1,240 of 2,013 files**, with **Stop**) or after one was stopped, as the tree's does for its walk.
- **With no folder open,** the sidebar shows for the search alone, with **Close** in place of the back arrow and no switch.

## Quick Open (T4)

- **A box over the window**, centered near its top, at most 580 px wide, on `--ui-raised` with a shadow. Nothing behind it is dimmed. Esc or a click outside closes it. It opens the same way on Home.
- **A row** has the file icon, the name, and the folder in `--ui-muted`. The matched letters are bold and underlined, rather than `--accent`, which is under AA on `--ui-selected` in light. A document that has a tab says **Open** at the right.
- **The first row is chosen already.** Before anything is typed, the list is headed **Recent** and leaves out the document being read, so Ctrl+P then Enter goes back to the one before.
- With nothing to show it says **No documents match**.

## The Preferences window (T5)

- **A small window of its own** with the system's title bar, about 520 px wide and not resizable, titled **Settings** on the Mac and **Preferences** on Windows. One page, no tabs and no OK. Opening it again brings it forward.
- **Three groups**, each a card of rows with the label at the left and the control at the right:
  - **Appearance:** Theme (a three-part switch).
  - **Documents:** Width (a drop-down: **Full**, **Document, 90%** down to **Document, 50%**); Font (a two-part switch, **Serif** set in the serif); Web images (a drop-down, with the line "Images a document loads from the internet").
  - **Startup:** Reopen last session at startup (a checkbox).
- **Restore Defaults…** is at the bottom right.
- **The serif** is each system's own: New York on the Mac (`ui-serif`) and Georgia on Windows. Headings use it too. Code stays in `--font-mono`.
- It's the app's third window, so T5 gives it a capability of its own with only the settings' commands, and a page that `links::is_app_page` and its navigation guard allow.

## The menus

- **The Mac:** **Settings…** (⌘,) starts the app menu, until **About Arkdo** comes before it in M04. **Edit** gets **Find…** (⌘F), **Find Next** (⌘G), **Find Previous** (⇧⌘G) and, after a line, **Search Folder…** (⇧⌘F), since Edit is where Mac apps keep Find. **Go** gets **Quick Open…** (⌘P), in a group of its own after **Forward**.
- **Windows' ☰:** **Find…**, **Search Folder…** and **Quick Open…** are a group after **Open Recent**, and **Preferences…** is just before **Exit**. **Find Next** and **Find Previous** are left out: they're on the find bar and on F3, and the menu is already 24 items, close to the height of a 1080p laptop's screen at 150%.
- **On the Mac, Match Case and Whole Word** are ⌥⌘C and ⌥⌘W, since ⌥C and ⌥W type ç and ∑.
