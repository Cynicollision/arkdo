# The Tree (`TREE`)

The sidebar's tree of the open folder's Markdown files, how the user moves around it, and how it follows the active tab.

## TREE-1 It shows the folder's documents and nothing else

| ID | Requirement | Status |
|---|---|---|
| TREE-1.1 | With a folder open, the sidebar shall show the folder's name as its header and the tree below it. | Implemented |
| TREE-1.2 | The tree shall show only documents (`.md`, `.markdown`), and only the folders that contain one at some depth. | Implemented |
| TREE-1.3 | The tree shall skip `.git`, `.claude` and `node_modules` folders (`.claude` owner, 2026-12-04). Other folders whose names start with a dot (`.github`) are shown like any other. | Implemented |
| TREE-1.4 | Each folder's contents shall be sorted folders first, then files, by name, ignoring case and with numbers in numeric order (`step-2` before `step-10`). | Implemented |
| TREE-1.5 | Names shall be shown as they are on disk, extension included. | Implemented |
| TREE-1.6 | When a folder is opened for the first time, its subfolders shall be collapsed. After that, which are expanded is remembered with the folder's session (HOME-3). | Implemented |
| TREE-1.7 | A folder with no documents shall show **No Markdown files in this folder.**, and keep watching for one. | Implemented |

## TREE-2 The user can move around it

| ID | Requirement | Status |
|---|---|---|
| TREE-2.1 | Clicking a document shall open it in a tab, or switch to its tab if it's already open. | Implemented |
| TREE-2.2 | Clicking a folder shall expand or collapse it. | Implemented |
| TREE-2.3 | **Collapse All** and **Expand All** shall be one button in the sidebar's header, which collapses every folder while one shown is expanded and otherwise expands them all, and two items in the View menu. | Implemented |
| TREE-2.4 | With the tree focused: ↑ and ↓ move, → expands or moves into a folder, ← collapses or moves to the parent, Enter opens a document, and typing a name's first letters jumps to it. | Implemented |
| TREE-2.5 | Right-clicking a document shall offer **Open**, **Reveal in File Explorer**, **Copy Path** and **Copy Relative Path**. Right-clicking a folder shall offer **Reveal in File Explorer**, **Copy Path** and **Copy Relative Path**. | Implemented |
| TREE-2.6 | The sidebar can be hidden and shown (**View → Show Sidebar**, Ctrl+B) and resized by dragging its edge. Both are remembered. | Implemented |
| TREE-2.7 | The sidebar's header menu shall offer **Rescan**, which reads the folder again from scratch, and **Reveal in File Explorer** for the folder. | Implemented |
| TREE-2.8 | Showing the sidebar shall put the keyboard on the tree, as showing the outline does there (VIEW-8.4), and hiding it shall give the keyboard back (owner, 2026-12-21). | Implemented |

## TREE-3 It follows the active tab

| ID | Requirement | Status |
|---|---|---|
| TREE-3.1 | When the active tab's document is in the folder, the tree shall highlight it, expanding its parent folders and scrolling it into view if needed. | Implemented |
| TREE-3.2 | When the active tab's document is outside the folder, nothing in the tree shall be highlighted. | Implemented |

## Notes

- **The tree's keys** follow WAI-ARIA's tree pattern: Tab reaches one row, the active document's or the one last moved to, and Home and End go to the first and last rows. What's typed to jump is forgotten after half a second (TREE-2.4).
- **The sidebar is 160 to 600 pixels wide.** Its edge is also moved with ← and → once Tab reaches it (TREE-2.6).
- **Copy Relative Path** uses forward slashes on every system (`docs/guide.md`), ready for a Markdown link (owner, 2026-12-03). **Copy Path** keeps the system's own form.
