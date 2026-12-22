# Search (`SRCH`)

Finding text in the document being read, searching every document in the folder, and opening a file by typing part of its name.

## SRCH-1 The user can find text in the document

| ID | Requirement | Status |
|---|---|---|
| SRCH-1.1 | **Find…** (Ctrl+F) shall open a find bar, a small box floating at the document's top right, filled with the selected text if there is any, and select what's in the box. It never hides the current match: the document scrolls it clear, or the bar moves down where it can't, at the very top (owner, 2026-12-19). | Implemented |
| SRCH-1.2 | As the user types, every match shall be highlighted, the current one differently from the rest, with a count (**3 of 12**, or **No results**). | Implemented |
| SRCH-1.3 | Enter and F3 shall go to the next match, and Shift+Enter and Shift+F3 to the previous one, wrapping around the document. On the Mac, ⌘G and ⌘⇧G do too. With the bar closed, the keys open it again with the last text (owner, 2026-12-19). | Implemented |
| SRCH-1.4 | **Match Case** and **Whole Word** toggles shall be on the bar, and on Alt+C and Alt+W while it's focused, or ⌥⌘C and ⌥⌘W on the Mac, where ⌥ with a letter types another (owner, 2026-12-19). | Implemented |
| SRCH-1.5 | Find shall search the document's rendered text, tables, code and alerts included, and open a collapsed `<details>` when the current match is inside it. It doesn't search the text inside diagrams, nor footnotes' marks, so "word[^1] next" is found as "word next". | Implemented |
| SRCH-1.6 | Esc shall close the bar and clear the highlights. While it's open, the highlights follow live reloads. | Implemented |
| SRCH-1.7 | The text being searched for shall carry over when switching tabs, so Ctrl+F then F3 works in each document in turn. | Implemented |

## SRCH-2 The user can search the whole folder

| ID | Requirement | Status |
|---|---|---|
| SRCH-2.1 | **Search Folder…** (Ctrl+Shift+F) shall show a search panel in the sidebar in place of the tree, with a way back to the tree as it was left. Its box is filled with the selected text if there is any. With no folder open, or the sidebar hidden, the sidebar shows for the search alone. | Implemented |
| SRCH-2.2 | The panel's scope shall be **Folder** (every document in the tree, open or not), which is the default when a folder is open, or **Open documents**. With no folder open, only **Open documents** is offered. | Implemented |
| SRCH-2.3 | Search shall match a document's text as it's read, not its source, so what's found is what the find bar finds: inline Markdown syntax is ignored (`**very** important` matches "very important"), and a phrase is found across a wrapped line, but never from one block into the next. Links' addresses, images' alt text and diagrams' source, which aren't in the text, are searched too. **Match Case** and **Whole Word** work as in find, and there are no regular expressions in version 1 (owner, 2026-12-19). | Implemented |
| SRCH-2.4 | Results shall be grouped by document, shown by its path relative to the folder, with a count for each document and a total. Each result is its line's text around the match, on up to two lines, with the match highlighted (owner, 2026-12-19). Documents can be collapsed in the list. | Implemented |
| SRCH-2.5 | Clicking a result shall open its document, or switch to its tab, and take the find bar (SRCH-1) to that match. One in what isn't text, such as a link's address or a diagram, goes to the block it's in. | Implemented |
| SRCH-2.6 | Results shall appear as they're found, and a search can be stopped. It stops by itself at 10,000 results, and says so. A folder of 2,000 documents shall be searched in under a second. | Implemented |
| SRCH-2.7 | When a document changes, is deleted or is added, the results shall update by themselves. After a search that stopped short, only the documents already in them do. | Implemented |

## SRCH-3 The user can open a file by name

| ID | Requirement | Status |
|---|---|---|
| SRCH-3.1 | **Quick Open…** (Ctrl+P) shall open a box over the window, Home included, that searches the folder's documents, the open tabs and what SRCH-3.2 lists as the user types, by a loose match on the name and path, with the best match first. | Implemented |
| SRCH-3.2 | Before anything is typed, the box shall list the recently opened documents, newest first, without the one being read: the last 20 the window showed, however they were opened, then the other open tabs (owner, 2026-12-19). | Implemented |
| SRCH-3.3 | The first document in the list is chosen to begin with. ↑ and ↓ choose, Enter opens, and Esc closes. | Implemented |
| SRCH-3.4 | With no folder open, Quick Open shall list the open tabs and the recent files (HOME-2). | Implemented |

## Known gaps

- **Only the nearest 50,000 matches are highlighted** (SRCH-1.2), though all are counted and can be gone to. Only a letter or two in a very long document is found more often.
- **Math is found only in pieces** (SRCH-1.5), since what's searched is how it's laid out, not its source.
- **Emoji are searched by their shortcodes** (SRCH-2.3): `:tada:` is found, not 🎉, unless the document has the emoji itself. In a block with one, opening a result can land on a match beside the one chosen (SRCH-2.5).
- **In a folder the system can't watch** (FILE-6.6), the results follow the documents open in tabs and those added or deleted, but not one saved without a tab (SRCH-2.7). **Search Folder…** then Enter searches it again.
- **Some rare text reads differently to the search and to the find bar** (SRCH-2.3, SRCH-2.5), so a result there can be missing, or open another match or none: words beside math, `H~2~O`, an alert whose marker is escaped (`\[!NOTE]`), entities in HTML without their semicolon, and front matter with a mapping inside another or YAML that's seldom used in it, such as anchors. Of 982 READMEs and other documents, seven have any (2026-12-22).
- **A result in text after a nested block**, such as a list item's after its code, can open a match in that block (SRCH-2.5). It's rare: 2 of 11,695 results in about 400 READMEs.
- **A link's address found in a document shown as plain text** (VIEW-7.4) opens the document, but isn't gone to (SRCH-2.5).

## Notes

- **The results' keys** are the tree's (TREE-2.4): ↓ goes from the box to the results, and ← and → collapse and expand a document's, but typing doesn't jump. Opening one leaves the focus in the results. Esc, anywhere in the panel, closes it. Enter in the box searches at once.
- **Quick Open's match** (SRCH-3.1) ignores case. Letters have to come in order, though not side by side, and words can match in any order (`guide docs` finds `docs/guide.md`). Letters in the name, at the start of a word and in a run count for more. The best 100 are listed.
- **Quick Open's recent documents** (SRCH-3.2) start again with the window, as its history does (TAB-5.4), so after a restart the tabs brought back come first. A folder's documents leave them with the folder (TAB-4.4). A document that's gone says **File not found** when it's chosen.
- **What isn't searched:** a file over 10 MB, which Arkdo doesn't open either (VIEW-7.6), comments in a document's HTML, and footnotes nothing refers to, neither of which is shown.
