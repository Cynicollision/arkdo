# Search (`SRCH`)

Finding text in the document being read, searching every document in the folder, and opening a file by typing part of its name.

## SRCH-1 The user can find text in the document

| ID | Requirement | Status |
|---|---|---|
| SRCH-1.1 | **Find…** (Ctrl+F) shall open a find bar, a small box floating at the document's top right, filled with the selected text if there is any, and select what's in the box. It never hides the current match: the document scrolls it clear, or the bar moves down where it can't, at the very top (owner, 2026-12-19). | Implemented |
| SRCH-1.2 | As the user types, every match shall be highlighted, the current one differently from the rest, with a count (**3 of 12**, or **No results**). | Implemented |
| SRCH-1.3 | Enter and F3 shall go to the next match, and Shift+Enter and Shift+F3 to the previous one, wrapping around the document. On the Mac, ⌘G and ⌘⇧G do too. With the bar closed, the keys open it again with the last text (owner, 2026-12-19). | Implemented |
| SRCH-1.4 | **Match Case** and **Whole Word** toggles shall be on the bar, and on Alt+C and Alt+W while it's focused, or ⌥⌘C and ⌥⌘W on the Mac, where ⌥ with a letter types another (owner, 2026-12-19). | Implemented |
| SRCH-1.5 | Find shall search the document's rendered text, tables, code and alerts included, and open a collapsed `<details>` when the current match is inside it. It doesn't search the text inside diagrams. | Implemented |
| SRCH-1.6 | Esc shall close the bar and clear the highlights. While it's open, the highlights follow live reloads. | Implemented |
| SRCH-1.7 | The text being searched for shall carry over when switching tabs, so Ctrl+F then F3 works in each document in turn. | Implemented |

## SRCH-2 The user can search the whole folder

| ID | Requirement | Status |
|---|---|---|
| SRCH-2.1 | **Search Folder…** (Ctrl+Shift+F) shall show a search panel in the sidebar in place of the tree, with a way back to the tree. With no folder open, the sidebar shows for the search alone. | Planned |
| SRCH-2.2 | The panel's scope shall be **Folder** (every document in the tree, open or not), which is the default when a folder is open, or **Open documents**. With no folder open, only **Open documents** is offered. | Planned |
| SRCH-2.3 | Search shall match each line's text with Markdown's inline syntax ignored, so `**very** important` matches "very important" (SRCH-Q1). **Match Case** and **Whole Word** work as in find. | Planned |
| SRCH-2.4 | Results shall be grouped by document, shown by its path relative to the folder, with a count for each document and a total. Each result is its line's text around the match, on up to two lines, with the match highlighted (owner, 2026-12-19). Documents can be collapsed in the list. | Planned |
| SRCH-2.5 | Clicking a result shall open its document, or switch to its tab, and take the find bar (SRCH-1) to that match. | Planned |
| SRCH-2.6 | Results shall appear as they're found, and a search can be stopped. A folder of 2,000 documents shall be searched in under a second. | Planned |
| SRCH-2.7 | When a document in the results changes or is deleted, its results shall update by themselves. | Planned |

## SRCH-3 The user can open a file by name

| ID | Requirement | Status |
|---|---|---|
| SRCH-3.1 | **Quick Open…** (Ctrl+P) shall open a box over the document listing the folder's documents and the open tabs, filtered as the user types by a loose match on the name and path, with the best match first. | Planned |
| SRCH-3.2 | Before anything is typed, the box shall list the recently opened documents, newest first, without the one being read (owner, 2026-12-19). | Planned |
| SRCH-3.3 | The first document in the list is chosen to begin with. ↑ and ↓ choose, Enter opens, and Esc closes. | Planned |
| SRCH-3.4 | With no folder open, Quick Open shall list the open tabs and the recent files (HOME-2). | Planned |

## Known gaps

- **Only the nearest 50,000 matches are highlighted** (SRCH-1.2), though all are counted and can be gone to. Only a letter or two in a very long document is found more often.
- **Math is found only in pieces** (SRCH-1.5), since what's searched is how it's laid out, not its source.

## Open questions

- **SRCH-Q1 Searching text or source.** Should folder search match the text with inline Markdown syntax ignored, or the raw source? **Default:** the text with inline syntax ignored (SRCH-2.3), so what you find is what you read. A link's address and an image's alt text are still searched.
- **SRCH-Q2 Regular expressions.** **Default:** not in v1, an idea in the backlog.
