# Tabs (`TAB`)

The row of open documents across the top, the separate row of pinned tabs above it, the tab menu, the keyboard, and going back and forward through what the window showed.

## TAB-1 Each open document has a tab

| ID | Requirement | Status |
|---|---|---|
| TAB-1.1 | Each open document shall have a tab across the top showing its file name. Hovering shows its full path. | Implemented |
| TAB-1.2 | When two tabs have the same file name, each shall also show the nearest parent folder that tells them apart (`README.md · docs`). | Implemented |
| TAB-1.3 | Clicking a tab shall switch to its document at the scroll place it was left at. | Partial |
| TAB-1.4 | A new tab shall open to the right of the active tab and become active. | Implemented |
| TAB-1.5 | Tabs can be reordered by dragging them within their row. | Implemented |
| TAB-1.6 | An unpinned tab shall have a × button, shown on the active tab and on hover. Middle-clicking a tab shall close it. | Implemented |
| TAB-1.7 | Closing the active tab shall activate the tab to its right, or else the one to its left. Closing the last tab shows the folder with no tab (TREE-1.1), or Home if no folder is open. | Implemented |
| TAB-1.8 | When the tabs don't fit, the unpinned row shall scroll sideways (with the mouse wheel too), always keeping the active tab in view, with ‹ and › at its ends that scroll it while its tabs don't fit. The row ends with a ▾ button listing all of its tabs, as the design shows it, whether or not they fit. | Partial |
| TAB-1.9 | The tab of a document that was deleted or moved shall be marked as such (FILE-6.3). | Implemented |
| TAB-1.10 | While a folder is open, the tab of a document outside it shall show the document's parent folder, or the folder TAB-1.2 picks when another tab has the same name, after an arrow pointing up and out (`ideas.md ↗ drafts`) where another tab has a dot (owner, 2026-12-20). | Implemented |

## TAB-2 Tabs can be pinned

| ID | Requirement | Status |
|---|---|---|
| TAB-2.1 | **Pin** and **Unpin** in the tab menu (TAB-3) shall move a tab between the unpinned row and a row of pinned tabs above it. | Implemented |
| TAB-2.2 | The pinned row shall only show while at least one tab is pinned, and the unpinned row only while at least one isn't (owner, 2026-12-19). | Implemented |
| TAB-2.3 | Pinned tabs shall have no × button. They close from the tab menu's **Close**, or Ctrl+W when active. | Implemented |
| TAB-2.4 | When pinned tabs don't fit, the pinned row shall wrap onto more lines rather than scroll, so every pinned tab is always visible. | Implemented |
| TAB-2.5 | Dragging a tab from one row to the other shall pin or unpin it, dropping it where it's released. | Implemented |
| TAB-2.6 | Pinned tabs shall be saved with the session (HOME-3) and come back with it. | Implemented |
| TAB-2.7 | Following a link in a pinned tab shall open the target in a new tab, so the pinned tab keeps its document. | Implemented |

## TAB-3 Each tab has a menu

| ID | Requirement | Status |
|---|---|---|
| TAB-3.1 | Right-clicking an unpinned tab shall offer **Close**, **Close Others**, **Close to the Right**, **Close All**, **Pin**, **Move Left**, **Move Right**, **Copy Path**, **Copy Relative Path** (when inside the folder) and **Reveal in File Explorer**. | Implemented |
| TAB-3.2 | **Close Others**, **Close to the Right**, **Close All** and **Close Unpinned Tabs** shall close only unpinned tabs. The first three shall only be offered on unpinned tabs, and **Close Unpinned Tabs** only on pinned tabs, where it isn't clear whether **Close Others** or **Close All** would close the other pinned tabs too (owner, 2026-12-21). Each is greyed out when there's nothing for it to close. If the active tab closes, the tab right-clicked takes over, or for **Close All** the last pinned tab. | Implemented |
| TAB-3.3 | Right-clicking a pinned tab shall offer **Close**, **Unpin**, **Close Unpinned Tabs**, **Move Left**, **Move Right**, **Copy Path**, **Copy Relative Path** (when inside the folder) and **Reveal in File Explorer**. | Implemented |

## TAB-4 Tabs work from the keyboard

| ID | Requirement | Status |
|---|---|---|
| TAB-4.1 | Ctrl+W shall close the active tab, pinned or not. On the Mac, with no tab open, ⌘W closes the window (APP-8.4; owner, 2026-12-18). | Implemented |
| TAB-4.2 | Ctrl+Tab and Ctrl+Shift+Tab (and Ctrl+PageDown and Ctrl+PageUp) shall move to the next and previous tab, through the pinned row first and then the unpinned row, wrapping around. | Implemented |
| TAB-4.3 | Ctrl+Shift+T shall reopen the most recently closed tab at its scroll place, as many times as there are closed tabs, up to the last 20. | Implemented |
| TAB-4.4 | A folder's tabs shall leave with it when it's closed or replaced (FILE-2.3, FILE-4.2): they go back with its session (HOME-3.4) rather than onto **Reopen Closed Tab**, and the closed tabs and the history's steps (TAB-5) inside the folder are dropped, so only opening the folder again brings them back (owner, 2026-12-06). | Implemented |
| TAB-4.5 | Ctrl+Shift+PageUp and Ctrl+Shift+PageDown (⌘⇧ on the Mac) shall move the active tab a place left or right along its row, and **Move Left** and **Move Right** in a tab's menu that tab. They stop at the row's ends, where the menu's are greyed out (owner, 2026-12-21). | Implemented |

## TAB-5 The window keeps a history

Arkdo isn't a web browser: a tab keeps its document for as long as it's open, and the history is of what the window showed, across its tabs (owner, 2026-11-30).

| ID | Requirement | Status |
|---|---|---|
| TAB-5.1 | A tab shall keep its document for as long as it's open. Clicking a link to another document, in a pinned tab or not, shall open it in a new tab (TAB-1.4), or switch to the tab that has it open (FILE-1.4). Ctrl+click and a middle click do what a click does (owner, 2026-11-30). | Implemented |
| TAB-5.2 | Showing another tab, by any means, shall add it to the window's history, and so shall following a `#heading` link within the document. | Implemented |
| TAB-5.3 | **Back** and **Forward** (Alt+← and Alt+→, the mouse's back and forward buttons, swiping the Mac's trackpad (APP-3.3), and the Go menu) shall step through the window's history, each step showing its tab at the scroll place it was left at. A step to a document whose tab has closed opens it again, pinned and where it was if **Reopen Closed Tab** still has it (TAB-4.3). | Partial |
| TAB-5.4 | The history shall last while the window is open, up to its last 100 steps. It isn't saved with the session. | Implemented |

## Known gaps

- **The place isn't kept** (TAB-1.3, TAB-5.3) in a document shown as plain text (VIEW-7.4), or in a `<details>` the reader opened, which closes when its tab is left (VIEW-5.2). M04's T11 fixes both, and the next.
- **The active tab can go out of view** (TAB-1.8) when its row narrows, as when the sidebar is shown.
