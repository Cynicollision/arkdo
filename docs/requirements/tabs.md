# Tabs (`TAB`)

The row of open documents across the top, the separate row of pinned tabs above it, the tab menu, the keyboard, and going back and forward within a tab.

## TAB-1 Each open document has a tab

| ID | Requirement | Status |
|---|---|---|
| TAB-1.1 | Each open document shall have a tab across the top showing its file name. Hovering shows its full path. | Implemented |
| TAB-1.2 | When two tabs have the same file name, each shall also show the nearest parent folder that tells them apart (`README.md · docs`). | Implemented |
| TAB-1.3 | Clicking a tab shall switch to its document at the scroll place it was left at. | Implemented |
| TAB-1.4 | A new tab shall open to the right of the active tab and become active. | Implemented |
| TAB-1.5 | Tabs can be reordered by dragging them within their row. | Implemented |
| TAB-1.6 | An unpinned tab shall have a × button, shown on the active tab and on hover. Middle-clicking a tab shall close it. | Implemented |
| TAB-1.7 | Closing the active tab shall activate the tab to its right, or else the one to its left. Closing the last tab shows the folder with no tab (TREE-1.1), or Home if no folder is open. | Partial |
| TAB-1.8 | When the tabs don't fit, the unpinned row shall scroll sideways (with the mouse wheel too), always keeping the active tab in view. The row ends with a ▾ button listing all of its tabs, as the design shows it, whether or not they fit. | Implemented |
| TAB-1.9 | The tab of a document that was deleted or moved shall be marked as such (FILE-6.3). | Implemented |

## TAB-2 Tabs can be pinned

| ID | Requirement | Status |
|---|---|---|
| TAB-2.1 | **Pin** and **Unpin** in the tab menu (TAB-3) shall move a tab between the unpinned row and a row of pinned tabs above it. | Implemented |
| TAB-2.2 | The pinned row shall only show while at least one tab is pinned. | Implemented |
| TAB-2.3 | Pinned tabs shall have no × button. They close from the tab menu's **Close**, or Ctrl+W when active. | Implemented |
| TAB-2.4 | When pinned tabs don't fit, the pinned row shall wrap onto more lines rather than scroll, so every pinned tab is always visible. | Implemented |
| TAB-2.5 | Dragging a tab from one row to the other shall pin or unpin it, dropping it where it's released. | Implemented |
| TAB-2.6 | Pinned tabs shall be saved with the session (HOME-3) and come back with it. | Planned |
| TAB-2.7 | Following a link in a pinned tab shall open the target in a new tab, so the pinned tab keeps its document. | Implemented |

## TAB-3 Each tab has a menu

| ID | Requirement | Status |
|---|---|---|
| TAB-3.1 | Right-clicking an unpinned tab shall offer **Close**, **Close Others**, **Close to the Right**, **Close All**, **Pin**, **Copy Path**, **Copy Relative Path** (when inside the folder) and **Reveal in File Explorer**. | Partial |
| TAB-3.2 | **Close Others**, **Close to the Right** and **Close All** shall close only unpinned tabs, and shall only be offered on unpinned tabs. | Implemented |
| TAB-3.3 | Right-clicking a pinned tab shall offer **Close**, **Unpin**, **Copy Path**, **Copy Relative Path** (when inside the folder) and **Reveal in File Explorer**. | Partial |

## TAB-4 Tabs work from the keyboard

| ID | Requirement | Status |
|---|---|---|
| TAB-4.1 | Ctrl+W shall close the active tab, pinned or not. | Implemented |
| TAB-4.2 | Ctrl+Tab and Ctrl+Shift+Tab (and Ctrl+PageDown and Ctrl+PageUp) shall move to the next and previous tab, through the pinned row first and then the unpinned row, wrapping around. | Implemented |
| TAB-4.3 | Ctrl+Shift+T shall reopen the most recently closed tab at its scroll place, as many times as there are closed tabs, up to the last 20. | Implemented |

## TAB-5 A tab keeps its own history

| ID | Requirement | Status |
|---|---|---|
| TAB-5.1 | Clicking a link to another document shall open it in the same tab, adding to that tab's history. Ctrl+click or middle-click opens it in a new tab. In a pinned tab a click always opens a new tab (TAB-2.7). | Planned |
| TAB-5.2 | Following a `#heading` link within the document shall add to the tab's history too. | Planned |
| TAB-5.3 | **Back** and **Forward** (Alt+← and Alt+→, the mouse's back and forward buttons, and buttons the design pass places) shall step through the tab's history, each step returning to the scroll place it was left at. | Planned |
| TAB-5.4 | A tab's history lasts while the tab is open. It isn't saved with the session. | Planned |

## Known gaps

- **Each tab's history comes with M01 T6b** (TAB-5). Until then a link to another document shows it in place of the tab's own, or switches to the tab that has it open (FILE-1.4), and a pinned tab opens it in a new tab (TAB-2.7). Ctrl+click and a middle click on a link do what a click does.
- **Copy Relative Path** waits for folders (M01 T7), so the tab menus don't have it yet (TAB-3.1, TAB-3.3).
- **Closing the last tab shows Open File…** until Home (M01 T8) and the folder with no tab (M01 T7) (TAB-1.7). Pinned tabs come back with the session from M01 T8 (TAB-2.6).
- **A tab is dragged with the pointer only.** From the keyboard, a tab is pinned or unpinned from its menu (Shift+F10), but not moved along its row.
- **On the Mac, Next Tab and Previous Tab are ⌘Tab's keys** as the shortcut table maps Ctrl to ⌘, which the system takes for switching apps. The Mac's own keys for them are decided in M03.
