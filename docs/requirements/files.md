# Opening and Watching (`FILE`)

How documents and folders get into Arkdo: double-clicking, the command line, the app's own dialogs, drag and drop. Also the rule of one folder at a time, keeping big folders from locking the app up, watching for changes, and revealing a file in the system's file manager.

## FILE-1 It opens what you double-click

| ID | Requirement | Status |
|---|---|---|
| FILE-1.1 | Opening a document from the file manager (double-click, **Open with**) shall open it in a tab, starting Arkdo if it isn't running. | Partial |
| FILE-1.2 | Arkdo shall run once. Opening a document while it's running shall open a tab in the existing window and bring the window to the front, or open alone if the window was closed (HOME-3.3). What's opened while the window is starting, dropped on it or chosen in a dialog included, opens once it has, after the last session comes back if it does, so the session never takes its place. Whatever was opened or shown last stays in front: what a slow drive or share answers about later opens behind it. | Implemented |
| FILE-1.3 | `arkdo <path> …` on the command line shall open each file as a tab and a folder as the open folder, by the same rules as dropping them (FILE-3). | Implemented |
| FILE-1.4 | Opening a document that's already in a tab, from outside the app or by a link (TAB-5.1), shall switch to that tab rather than open a second one. Paths are compared without case on Windows and the Mac, as their file systems compare names, and on the Mac an accented letter is the same however it's written (one character, or a letter and its accent). | Implemented |
| FILE-1.5 | Arkdo opens files ending in `.md` or `.markdown`, in any case. Asked to open anything else, it shall say **Arkdo opens Markdown files (.md, .markdown)** and open nothing for that file. Something on a drive or share that can't be reached now, from outside the app or by a link, shall say **Can't be reached right now:** and the path. | Implemented |

## FILE-2 It opens files and folders from the app

| ID | Requirement | Status |
|---|---|---|
| FILE-2.1 | **File → Open File…** shall open the system's file dialog, filtered to Markdown files, and open each file chosen as a tab. | Implemented |
| FILE-2.2 | **File → Open Folder…** shall open the system's folder dialog and open the folder chosen (FILE-4). | Implemented |
| FILE-2.3 | **File → Close Folder** shall close the folder and the tabs of the files inside it, after saving its session (HOME-3.4). Tabs of files outside it stay open. With no tabs left, Home shows. | Implemented |

## FILE-3 Dragging and dropping opens things

| ID | Requirement | Status |
|---|---|---|
| FILE-3.1 | Dropping documents anywhere on the window shall open each one as a tab. A document from outside the open folder gets a tab but doesn't appear in the tree. | Implemented |
| FILE-3.2 | Dropping a folder when none is open shall open it. | Implemented |
| FILE-3.3 | Dropping a folder on the window while another is open shall first ask **Open "new" instead of "current"?** with **Open Folder** and **Cancel**. **Open Folder** replaces it (FILE-4.2). A folder chosen in **Open Folder…**, **Open Recent** or Home, or given on the command line, replaces the open one without asking, since choosing it there means to (owner, 2026-12-05). | Implemented |
| FILE-3.4 | Dropping more than one folder at once shall say only one folder can be open at a time and open none of them. Any documents in the same drop still open. | Implemented |
| FILE-3.5 | While something is dragged over the window, an overlay shall say what dropping it will do (**Open folder**, **Open 3 files**, or **Arkdo opens Markdown files** for anything else). | Implemented |

## FILE-4 One folder at a time

| ID | Requirement | Status |
|---|---|---|
| FILE-4.1 | The window shall have at most one folder open (M01, decision 10). | Implemented |
| FILE-4.2 | Replacing the open folder shall save its session (HOME-3.4) and close the tabs of the files inside it, pinned ones included. Tabs of files outside it stay open. Then the new folder opens, with its own saved session if it has one. | Implemented |
| FILE-4.3 | Opening the folder that's already open shall do nothing but bring the window to the front. | Implemented |

## FILE-5 A big folder can't lock it up

| ID | Requirement | Status |
|---|---|---|
| FILE-5.1 | A folder shall be scanned in the background, with the tree filling in as files are found and a **Scanning… 1,240 files** line in the sidebar with a **Stop** button. | Implemented |
| FILE-5.2 | **Stop** shall keep what's been found, mark the tree as incomplete, and offer **Rescan** in the sidebar's header menu. | Implemented |
| FILE-5.3 | Opening the root of a drive, share or volume (`C:\`, `/`, `/Volumes/Backup`), the Mac's `/Volumes`, or the user's home folder shall ask first: **This folder may contain a very large number of files.** with **Open Anyway** and **Cancel**. | Implemented |
| FILE-5.4 | A scan shall stop by itself after visiting 20,000 folders (owner, 2026-12-03, kept untuned 2026-12-05), keeping what it found and saying it stopped. | Implemented |
| FILE-5.5 | Folders the user can't read shall be skipped without an error dialog. Symbolic links and junctions shall not be followed. | Implemented |

## FILE-6 It watches for changes

| ID | Requirement | Status |
|---|---|---|
| FILE-6.1 | Every open document shall be watched, and reloaded when it changes (VIEW-5). One opened through a symbolic link is reloaded when the file it leads to changes. | Implemented |
| FILE-6.2 | The open folder shall be watched. A new document, or a folder that gains its first document, shall appear in the tree within a second. One that's deleted, or a folder left with no documents, shall disappear. | Implemented |
| FILE-6.3 | When an open document is deleted or moved, its tab shall keep the last content shown, mark the tab, and show **This file was deleted or moved.** with **Close Tab**. If a file appears at that path again, the tab reloads it and the banner goes. | Implemented |
| FILE-6.4 | A renamed document shall show in the tree as one file gone and one new, since renames can't be tracked reliably on every platform. An open tab of the old name acts as in FILE-6.3. | Implemented |
| FILE-6.5 | If the open folder itself is deleted or moved, the sidebar shall say **This folder no longer exists** with **Close Folder**. So does one whose drive or share went away. It's walked again when it comes back. | Implemented |
| FILE-6.6 | Where the system can't report changes in a folder or to a document (some network shares), the app shall check for changes every 2 seconds instead (owner, 2026-12-03). | Implemented |
| FILE-6.7 | Having a document or a folder open in Arkdo shall never stop the user moving or renaming the folders above it in the file manager. | Implemented |

## FILE-7 It reveals a file in the file manager

| ID | Requirement | Status |
|---|---|---|
| FILE-7.1 | **Reveal in File Explorer** (**Reveal in Finder** on the Mac) shall open the system's file manager at the file's folder with the file selected. It's offered in the File menu for the active document, and in the menus of a tab (TAB-3), a file in the tree (TREE-2.5), the status bar's path (APP-2.3) and a recent file on Home (HOME-1.3). | Implemented |

## Known gaps

- **Opening from File Explorer** hasn't been tried by hand yet: CI checks that the Windows installer registers Arkdo for Markdown, not a double-click (FILE-1.1, M05 T1). Finder works.
- **A folder whose system takes the watch but never reports changes** (some network shares) isn't checked every 2 seconds, since only a watch the system refuses is noticed (FILE-6.6). **Rescan** brings its tree up to date (M01 T7b).
- **On a network share, Windows may still refuse to rename the folders above** an open document or the open folder, since it gives the lock that lets a rename through only on the computer's own drives (FILE-6.7, M04 T2).
- **A document or folder whose name isn't valid Unicode**, which Windows allows, isn't shown in the tree or opened from the command line or a dialog, since the window can't be sent its path.
- **A folder checked every 2 seconds** (FILE-6.6) is checked only once its walk has reached every folder: one whose walk was stopped (FILE-5.2), or that's past the 20,000-folder limit (FILE-5.4), shows no changes until a **Rescan**. If its share drops during a check, the tree can empty until the next one.
- **On the Mac, Reveal in Finder on a symbolic link** selects the file it leads to, not the link (FILE-7.1).

## Notes

- **Stop** pressed while a slow share hasn't answered yet takes effect once it does, before anything is walked (FILE-5.2).
- Something named `.md` that isn't a file, such as a named pipe, is never opened: it's refused as any other kind is (FILE-1.5), and an open document it takes the place of is gone (FILE-6.3).
- The drop overlay also says **Open file** for one document, **Open folder and 2 files** for a folder dropped with documents, and **Only one folder can be open at a time** for two folders or more (FILE-3.5, FILE-3.4).
- A symbolic link to a document isn't shown in the tree, since links aren't followed (FILE-5.5).
- Filtering the tree with the folder's `.gitignore` is parked in the backlog (owner, 2026-11-29). Skipping `.git`, `.claude` and `node_modules` (TREE-1.3) covers the common case.
- Several folders at once, each in its own window, is parked too (M01, decision 10).
