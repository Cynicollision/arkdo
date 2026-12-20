# M04 design

How M04's new parts look and behave, from the design pass (T3), which the owner approved on 2026-12-20 from mockups in light and dark. [M04-feature-complete.md](M04-feature-complete.md) has the plan, and the requirements say what each part does. When a part ships, what stays true here is folded into [02-architecture.md](../../02-architecture.md), How the window looks, and this file is deleted when the milestone closes.

Everything uses the tokens in `app/src/theme.css` and the controls the app already has, unless this says otherwise.

## The outline (T6)

A panel at the document's right that stays open and follows the reading. The owner chose it over a box like Quick Open's, which would have kept the document's whole width.

- **Where it sits.** Under the tab rows, beside the document and its bars. The bars and the find bar stay over the document, at the panel's left. Home has no outline.
- **How it looks.** As the sidebar: on `--ui-sidebar` with a border at its left, and a 36 px header with **Outline** and a × that hides it. A row is 24 px high, its text cut short with an ellipsis and whole in its tooltip. The heading the reader is under is marked as the tree marks the active document, `--ui-selected` with the `--accent` bar.
- **Indenting.** 14 px for each heading a heading is nested in, not for its level's number, so a document that goes from h2 to h6 leaves no gap.
- **A heading's name** is its text as it reads, without its styling. One that's only an image has the image's alt text. One with neither, and the footnotes' hidden heading, are left out.
- **The heading the reader is under** is the last one at or above the top of the document area, and none above the first. One just chosen stays marked until the document is scrolled, since one near the document's end can't reach the top. When the mark moves, the outline scrolls to keep it in view.
- **Opening it.** **Show Outline**, checked while it shows and greyed out with no document, or ⇧⌘B (Ctrl+Shift+B), beside the sidebar's ⌘B. Showing it puts the keyboard on the heading the reader is under, or the first one. Hiding it gives the keyboard back to the document, if the outline had it.
- **The keys** are the tree's: ↑, ↓, Home and End move, Enter goes to the heading, and typing its first letters jumps to it. Tab reaches one row. Choosing a heading, with Enter or a click, leaves the keyboard in the outline. Esc gives it to the document, and the outline stays open.
- **What's remembered.** Whether it shows, hidden at first, and its width, 240 px at first and 160 to 600 px, for every document, as the sidebar's are. Its left edge drags, and moves with ← and →. Neither is in Preferences, and **Restore Defaults** leaves both alone.
- **In a narrow window** the document keeps at least 240 px. The outline narrows first, and is left out, though still on, while there's less than 120 px for it.
- **Nothing to list.** **No headings in this document**, which is also what a document shown as plain text says.
- **A reload** updates the list, and keeps the keyboard on the same heading if it's still there.

Showing, hiding or resizing it rewraps the document, which keeps the reader's place as the sidebar does.

## About Arkdo (T4)

A window of its own, 380 px wide, not resizable, titled **About Arkdo**, on `--doc-bg`. Esc, and ⌘W or Ctrl+W, close it. Everything is centered, from the top:

1. The icon, at 96 px
2. **Arkdo**, 24 px in `--font-display`
3. **Version 0.4.0**, in `--ui-muted`, which can be selected and copied
4. **A viewer for Markdown files.** It doesn't mention GitHub's rendering (owner)
5. **Open source, under the MIT licence.**
6. Two links, side by side: **Arkdo on GitHub**, and **Credits and Licences**, which opens `CREDITS.md` there

## Credits and Licences (T5)

No window. The mockup of one, with 500 entries to look through, was far more than the owner wanted: the aim is to do what the licences ask. Most ask for their notices to travel with the app, which a link alone doesn't do, so the texts go inside the app as a plain text file that nothing in the app shows, and **Credits and Licences** opens `CREDITS.md` on GitHub in the browser.

## The menus (T4 and T6)

- **The Mac:**
  - The app menu starts with **About Arkdo**, in a group of its own before **Settings…**.
  - **View** ends with **Show Outline** (⇧⌘B), in a group of its own.
  - **Help** comes after **Window**, with **Credits and Licences** and **Arkdo on GitHub**.
- **Windows' ☰:**
  - **Show Outline** (Ctrl+Shift+B) is a group of its own after **Collapse All**.
  - **Help ▸** starts the last group, above **Preferences…**, with **About Arkdo**, **Credits and Licences** and **Arkdo on GitHub**.
  - **Help** takes H as its access key from **Show Sidebar**. Neither that nor **Show Outline** has one then, as **Collapse All** has none, since no letter in their names is free. Both have a shortcut.
  - That makes 26 items, which should still fit a 1080p laptop's screen at 150%. It's on the milestone's list to try on Windows.
