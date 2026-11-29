# Home, Recents and Sessions (`HOME`)

The Home screen, the lists of recent folders and files, and how the window's session is saved and brought back, both at startup and when a folder is reopened.

## HOME-1 Home shows what to open

| ID | Requirement | Status |
|---|---|---|
| HOME-1.1 | Home shall show when no folder and no tab is open. At startup it shows when **Reopen last session at startup** is off, or when there's no last session to reopen. | Planned |
| HOME-1.2 | Home shall show, from the top: **Open File…** and **Open Folder…** buttons with a note that files and folders can be dropped anywhere; the **Last session** with **Reopen** (HOME-1.4); **Recent folders**; and **Recent files**. | Planned |
| HOME-1.3 | Each recent shall show its name and the folder it's in, and open when clicked. One that no longer exists shall be greyed out and marked **Not found**. Right-clicking a recent shall offer **Remove from List**, **Copy Path** and, if it exists, **Reveal in File Explorer**. | Planned |
| HOME-1.4 | The **Last session** shall show the folder's name (or **Files**, with no folder) and how many tabs it had, pinned ones counted separately. **Reopen** brings it back as HOME-3.2 says. | Planned |
| HOME-1.5 | Home shall have a **Reopen last session at startup** checkbox, the same setting as in Preferences (PREF-2.1). | Planned |
| HOME-1.6 | Home shall be usable from the keyboard, with ↑ and ↓ moving through the items and Enter opening one. | Planned |

## HOME-2 Recents are remembered

| ID | Requirement | Status |
|---|---|---|
| HOME-2.1 | Opening a folder shall put it at the top of the recent folders. Opening a document from outside the app (double-click, command line), from **Open File…** or by dropping it shall put it at the top of the recent files. Documents opened from the tree, a link or Quick Open aren't added. | Planned |
| HOME-2.2 | Up to 10 recent folders and 10 recent files shall be kept, oldest dropped first. | Planned |
| HOME-2.3 | **File → Open Recent** shall list the same folders and files, and end with **Clear Recently Opened**. | Planned |

## HOME-3 Sessions come back

| ID | Requirement | Status |
|---|---|---|
| HOME-3.1 | The session shall be saved as it changes: the open folder, the tabs in order with which are pinned, the active tab, each tab's scroll place, the tree's expanded folders, and the sidebar's width and visibility. | Planned |
| HOME-3.2 | With **Reopen last session at startup** on (the default), starting Arkdo with nothing to open shall bring back the last session. Tabs whose files no longer exist are left out, with a note saying how many. | Planned |
| HOME-3.3 | Starting Arkdo to open a file or folder shall first bring back the last session if the setting is on, then open it. A folder opened this way replaces the session's folder without asking. | Planned |
| HOME-3.4 | Each recent folder shall remember its own session: its tabs in order, which are pinned, the active tab, their scroll places and the tree's expansion. Reopening the folder later, from Home, **Open Recent** or anywhere else, brings them back. | Planned |
| HOME-3.5 | Bringing back a session shall never hold up the window. The folder is scanned as any other (FILE-5), with **Stop** available. | Planned |
| HOME-3.6 | A session file that can't be read shall be set aside, and the app starts at Home as if there were no last session. | Planned |

## Notes

- **Why Home can always come first.** If reopening the last session were the only way to start, a far-too-big folder opened by accident could lock the app up at every start. Here the scan can't lock the window (FILE-5), and **Reopen last session at startup** can be turned off for anyone who'd rather always see Home.
