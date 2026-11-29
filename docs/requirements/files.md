# Opening and Watching (`FILE`)

How documents and folders get into Arkdo: double-clicking, the command line, the app's own dialogs, drag and drop. Also the rule of one folder at a time, keeping big folders from locking the app up, watching for changes, and revealing a file in the system's file manager.

## FILE-1 It opens what you double-click

| ID | Requirement | Status |
|---|---|---|
| FILE-1.1 | Opening a document from the file manager (double-click, **Open with**) shall open it in a tab, starting Arkdo if it isn't running. | Planned |
| FILE-1.2 | Arkdo shall run once. Opening a document while it's running shall open a tab in the existing window and bring the window to the front. | Planned |
| FILE-1.3 | `arkdo <path> …` on the command line shall open each file as a tab and a folder as the open folder, by the same rules as dropping them (FILE-3). | Partial |
| FILE-1.4 | Opening a document that's already in a tab shall switch to that tab rather than open a second one. Paths are compared case-insensitively on Windows. | Planned |
| FILE-1.5 | Arkdo opens files ending in `.md` or `.markdown`, in any case. Asked to open anything else, it shall say **Arkdo opens Markdown files (.md, .markdown)** and open nothing for that file. | Implemented |

## FILE-2 It opens files and folders from the app

| ID | Requirement | Status |
|---|---|---|
| FILE-2.1 | **File → Open File…** shall open the system's file dialog, filtered to Markdown files, and open each file chosen as a tab. | Partial |
| FILE-2.2 | **File → Open Folder…** shall open the system's folder dialog and open the folder chosen (FILE-4). | Planned |
| FILE-2.3 | **File → Close Folder** shall close the folder and the tabs of the files inside it, after saving its session (HOME-3.4). Tabs of files outside it stay open. With no tabs left, Home shows. | Planned |

## FILE-3 Dragging and dropping opens things

| ID | Requirement | Status |
|---|---|---|
| FILE-3.1 | Dropping documents anywhere on the window shall open each one as a tab. A document from outside the open folder gets a tab but doesn't appear in the tree. | Partial |
| FILE-3.2 | Dropping a folder when none is open shall open it. | Planned |
| FILE-3.3 | Opening a folder while another is open, whether by dropping it, the dialog, **Open Recent** or the command line, shall first ask **Open "new" instead of "current"?** with **Open Folder** and **Cancel**. **Open Folder** replaces it (FILE-4.2). | Planned |
| FILE-3.4 | Dropping more than one folder at once shall say only one folder can be open at a time and open none of them. Any documents in the same drop still open. | Planned |
| FILE-3.5 | While something is dragged over the window, an overlay shall say what dropping it will do (**Open folder**, **Open 3 files**, or **Arkdo opens Markdown files** for anything else). | Planned |

## FILE-4 One folder at a time

| ID | Requirement | Status |
|---|---|---|
| FILE-4.1 | The window shall have at most one folder open (M01, decision 10). | Planned |
| FILE-4.2 | Replacing the open folder shall save its session (HOME-3.4) and close the tabs of the files inside it, pinned ones included. Tabs of files outside it stay open. Then the new folder opens, with its own saved session if it has one. | Planned |
| FILE-4.3 | Opening the folder that's already open shall do nothing but bring the window to the front. | Planned |

## FILE-5 A big folder can't lock it up

| ID | Requirement | Status |
|---|---|---|
| FILE-5.1 | A folder shall be scanned in the background, with the tree filling in as files are found and a **Scanning… 1,240 files** line in the sidebar with a **Stop** button. | Planned |
| FILE-5.2 | **Stop** shall keep what's been found, mark the tree as incomplete, and offer **Rescan** in the sidebar's header menu. | Planned |
| FILE-5.3 | Opening a drive's root (`C:\`) or the user's home folder shall ask first: **This folder may contain a very large number of files.** with **Open Anyway** and **Cancel**. | Planned |
| FILE-5.4 | A scan shall stop by itself after visiting 20,000 folders (FILE-Q1), keeping what it found and saying it stopped. | Planned |
| FILE-5.5 | Folders the user can't read shall be skipped without an error dialog. Symbolic links and junctions shall not be followed. | Planned |

## FILE-6 It watches for changes

| ID | Requirement | Status |
|---|---|---|
| FILE-6.1 | Every open document shall be watched, and reloaded when it changes (VIEW-5). | Implemented |
| FILE-6.2 | The open folder shall be watched. A new document, or a folder that gains its first document, shall appear in the tree within a second. One that's deleted, or a folder left with no documents, shall disappear. | Planned |
| FILE-6.3 | When an open document is deleted or moved, its tab shall keep the last content shown, mark the tab, and show **This file was deleted or moved.** with **Close Tab**. If a file appears at that path again, the tab reloads it and the banner goes. | Partial |
| FILE-6.4 | A renamed document shall show in the tree as one file gone and one new, since renames can't be tracked reliably on every platform. An open tab of the old name acts as in FILE-6.3. | Planned |
| FILE-6.5 | If the open folder itself is deleted or moved, the sidebar shall say **This folder no longer exists** with **Close Folder**. | Planned |
| FILE-6.6 | Where the system can't report changes in a folder (some network shares), the app shall check for changes every 2 seconds instead (FILE-Q2). | Planned |

## FILE-7 It reveals a file in the file manager

| ID | Requirement | Status |
|---|---|---|
| FILE-7.1 | **Reveal in File Explorer** (**Reveal in Finder** on the Mac) shall open the system's file manager at the file's folder with the file selected. It's offered in the File menu for the active document, and in the menus of a tab (TAB-3), a file in the tree (TREE-2.5), the status bar's path (APP-2.3) and a recent file on Home (HOME-1.3). | Partial |

## Known gaps

- **One document at a time until tabs (M01 T6).** Opening a document replaces the one shown, and when several are given at once (FILE-1.3, FILE-2.1, FILE-3.1), only the first opens. FILE-6.3's mark on the tab comes with tabs too.
- **Folders open from M01 T7.** A folder on the command line or dropped on the window is passed over for now (FILE-1.3).
- **Reveal in File Explorer is in the File menu and the status bar's menu** (FILE-7.1). A tab's menu, the tree's and Home's come with M01 T6, T7 and T8.

## Open questions

- **FILE-Q1 How big a folder before a scan stops.** **Default:** 20,000 folders visited (FILE-5.4). To be tuned against the owner's biggest real folder in the trial.
- **FILE-Q2 Folders the system can't watch.** **Default:** check for changes every 2 seconds (FILE-6.6). If polling turns out to cost too much, show a **Changes aren't watched here** notice instead.

## Notes

- Filtering the tree with the folder's `.gitignore` is parked in the backlog (owner, 2026-11-29). Skipping `.git` and `node_modules` (TREE-1.3) covers the common case.
- Several folders at once, each in its own window, is parked too (M01, decision 10).
