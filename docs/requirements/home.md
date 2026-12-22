# Home, Recents and Sessions (`HOME`)

The Home screen, the lists of recent folders and files, and how the window's session is saved and brought back, both at startup and when a folder is reopened.

## HOME-1 Home shows what to open

| ID | Requirement | Status |
|---|---|---|
| HOME-1.1 | Home shall show when no folder and no tab is open. At startup it shows when **Reopen last session at startup** is off, or when there's no last session to reopen. | Implemented |
| HOME-1.2 | Home shall show, from the top: **Open File…** and **Open Folder…** buttons with a note that files and folders can be dropped anywhere; the **Last session** with **Reopen** (HOME-1.4); **Recent folders**; and **Recent files**. | Implemented |
| HOME-1.3 | Each recent shall show its name and the folder it's in, and open when clicked. One that no longer exists shall be greyed out and marked **Not found**. One on a drive or share that can't be reached just then is marked **Can't be reached**, and clicking it tries again: it opens if it can now, and otherwise says it can't be reached (owner, 2026-12-06). Right-clicking a recent shall offer **Remove from List**, **Copy Path** and, if it exists, **Reveal in File Explorer**. | Implemented |
| HOME-1.4 | The **Last session** shall show the folder's name (or **Files**, with no folder) and how many tabs it had, pinned ones counted separately. **Reopen** brings it back as HOME-3.2 says. | Implemented |
| HOME-1.5 | Home shall have a **Reopen last session at startup** checkbox, the same setting as in Preferences (PREF-2.1). | Implemented |
| HOME-1.6 | Home shall be usable from the keyboard, with ↑ and ↓ moving through the items and Enter opening one. | Implemented |

## HOME-2 Recents are remembered

| ID | Requirement | Status |
|---|---|---|
| HOME-2.1 | Opening a folder shall put it at the top of the recent folders. Opening a document from outside the app (double-click, command line), from **Open File…** or by dropping it shall put it at the top of the recent files. Documents opened from the tree, a link or Quick Open aren't added. | Implemented |
| HOME-2.2 | Up to 10 recent folders and 10 recent files shall be kept, oldest dropped first. | Implemented |
| HOME-2.3 | **File → Open Recent** shall list the same folders and files, and end with **Clear Recently Opened**. | Implemented |

## HOME-3 Sessions come back

| ID | Requirement | Status |
|---|---|---|
| HOME-3.1 | The session shall be saved as it changes: the open folder, the tabs in order with which are pinned, the active tab, each tab's scroll place, and the tree's expanded folders. The sidebar's width and visibility are remembered with the settings instead (TREE-2.6). | Implemented |
| HOME-3.2 | With **Reopen last session at startup** on (the default), starting Arkdo with nothing to open shall bring back the last session. Tabs whose files no longer exist are left out and forgotten, without a message (owner, 2026-12-20, was a note saying how many). A folder that no longer exists, or a session with nothing left to bring back, says so. Tabs and a folder on a drive or share that can't be reached just then come back anyway: a tab says its file can't be read, and tries again each time it's shown or on **Retry**; the folder stays open with its walk stopped, for **Rescan** to try again. A file counts as gone only when its drive or share is there (owner, 2026-12-06). An empty window (no folder, no tab) is never saved as the last session: one quit empty starts at Home, whose **Last session** still offers what was open before it was emptied (owner, 2026-12-04). | Implemented |
| HOME-3.3 | A document opened from outside (double-click, command line) while Arkdo is closed shall open alone, with no folder and no other tabs. On the Mac, Arkdo is closed whenever its window is (APP-8.4). Until a folder is opened in that window, it isn't saved as the last session, which the next start with nothing to open brings back as HOME-3.2 says. Starting Arkdo to open a folder shall first bring back the last session if the setting is on, and the folder then replaces the session's without asking (owner, 2026-12-19, was the session first for a document too). | Implemented |
| HOME-3.4 | Each recent folder shall remember its own session: its tabs in order, which are pinned, the active tab, their scroll places and the tree's expansion. Reopening the folder later, from Home, **Open Recent** or anywhere else, brings them back. | Implemented |
| HOME-3.5 | Bringing back a session shall never hold up the window. The folder is scanned as any other (FILE-5), with **Stop** available. What a drive or share hasn't answered about within half a second comes back as if it couldn't be reached (HOME-3.2), and shows once it answers, while everything else goes on: the other tabs, what's opened meanwhile, and saving. | Implemented |
| HOME-3.6 | A session file that can't be read shall be set aside, and the app starts at Home as if there were no last session. It's never written over: one that can't be set aside at startup (it's locked, say) is set aside before the session is first saved, which waits until it can be (owner, 2026-12-04). A file set aside earlier is kept beside it. | Implemented |

## Notes

- **A window opened for a document** (HOME-3.3) takes more documents as tabs while it's open, and they count as recent files as ever. Emptied, it shows Home, whose **Last session** is the one from before it, and **Reload Window** leaves it empty. Started with a document that isn't there, or a file that isn't Markdown, Arkdo brings back the last session and says so.
- **On a drive or share that's slow to answer** (HOME-3.5), a document Arkdo is started with is told by its name, so it opens alone, and the window stays empty until it answers, unless something else is opened. A tab whose file is gone comes back too, and says it was deleted once it's shown, since that isn't known in time.
- **Closed before it has started**, the window saves nothing, so the last session stays as it was. One still coming back when a document opens alone (HOME-3.3) is let go, and stays the last session.
- **Starting again.** **Reload Window** (APP-4.4) brings back what the window had, whatever **Reopen last session at startup** says: the last session, or what was open in a window opened for a document (HOME-3.3). It doesn't open again what the app was started with, since that's among it. A second Arkdo's paths open in the running window, and a folder among them replaces the open one without asking (FILE-1.2, FILE-3.3). A folder brought back with a session asks nothing, even a drive's root (FILE-5.3).
- **A folder's own session** has only the tabs inside the folder. It's kept as the session is saved, and before the folder closes or is replaced. Opening the folder again reopens those of its tabs that aren't open already, after the tabs open, with its active tab shown.
- **Home** shows nothing until the window has started, so it doesn't flash before the last session comes back. Its groups show only when they have something in them. Its **Last session** is the last one saved before the window was emptied, which is saved as the last tab or the folder closes. A recent that's gone can't be opened, but its menu still removes it and copies its path.
- **Open Recent** lists each recent by its full path, the folders first, then the files. One that's gone is still listed, and opening it says it isn't found. **Clear Recently Opened** clears both lists and the recent folders' own sessions with them (HOME-3.4), and keeps the last session.
- **Why Home can always come first.** If reopening the last session were the only way to start, a far-too-big folder opened by accident could lock the app up at every start. Here the scan can't lock the window (FILE-5), and **Reopen last session at startup** can be turned off for anyone who'd rather always see Home.
