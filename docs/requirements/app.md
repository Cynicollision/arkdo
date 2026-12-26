# The App (`APP`)

Behavior that applies to the whole app: how it fits in on the system, what the window shows around the document, menus and keys, staying responsive, privacy and safety, About and credits, installing and updating, platforms and accessibility.

## APP-1 It feels like part of the system

| ID | Requirement | Status |
|---|---|---|
| APP-1.1 | Double-clicking a document while Arkdo isn't running shall show it rendered within 1 second on a typical laptop. Opening one while Arkdo is running shall take under 300 ms. | Partial |
| APP-1.2 | The app's own interface (menus, tabs, tree, status bar, dialogs) shall use the system's UI font: Segoe UI Variable on Windows, SF Pro on the Mac. | Implemented |
| APP-1.3 | The app shall follow the system's light or dark mode, switching live when the system does, unless **View → Theme** (or Preferences, PREF-2.3) sets Light or Dark. | Implemented |
| APP-1.4 | The window shall have the system's own title bar and window controls, including Snap layouts on Windows. It shall reopen at its last size, position and maximized state, and on a visible screen if that monitor is gone. Closed in full screen, it reopens at the size and position it had before. | Implemented |
| APP-1.5 | Dialogs (open file, open folder) shall be the system's own, and context menus shall be native menus. | Implemented |
| APP-1.6 | Text and icons shall be sharp at every display scale, and the window shall adjust when moved between monitors with different scales. | Implemented |

## APP-2 The window says where you are

| ID | Requirement | Status |
|---|---|---|
| APP-2.1 | The window title shall be `file.md — folder — Arkdo` when the active document is inside the open folder, `file.md — Arkdo` when it's outside or no folder is open, `folder — Arkdo` when a folder is open with no tab, and `Arkdo` on Home. | Implemented |
| APP-2.2 | A status bar at the bottom shall show the active document's full path. Clicking the path shall copy it and briefly show **Copied**. | Implemented |
| APP-2.3 | Right-clicking the path shall offer **Copy Path**, **Copy Relative Path** (when the file is inside the folder) and **Reveal in File Explorer** (FILE-7). | Implemented |
| APP-2.4 | While a link in the document is hovered, or has the keyboard, the status bar shall show where it goes, as a browser does. | Implemented |
| APP-2.5 | When the zoom isn't 100%, the status bar shall show it (`110%`). Clicking it shall reset to 100%. | Implemented |

## APP-3 Everything is in the menus and on the keyboard

| ID | Requirement | Status |
|---|---|---|
| APP-3.1 | The menus shall be:<br>**File**: **Open File…** (Ctrl+O), **Open Folder…** (Ctrl+Shift+O), **Open Recent ▸**, **Close Tab** (Ctrl+W), **Close Folder**, **Reveal in File Explorer**, **Preferences…** (Ctrl+,), **Exit**.<br>**View**: **Zoom In** (Ctrl+=), **Zoom Out** (Ctrl+−), **Actual Size** (Ctrl+0), **Width ▸**, **Theme ▸**, **Show Sidebar** (Ctrl+B), **Expand All**, **Collapse All**, **Show Outline** (Ctrl+Shift+B, VIEW-8.4).<br>**Go**: **Back** (Alt+←), **Forward** (Alt+→), **Quick Open…** (Ctrl+P), **Next Tab** (Ctrl+Tab), **Previous Tab** (Ctrl+Shift+Tab), **Reopen Closed Tab** (Ctrl+Shift+T).<br>**Find**: **Find…** (Ctrl+F), **Find Next** (F3), **Find Previous** (Shift+F3), **Search Folder…** (Ctrl+Shift+F).<br>**Help**: **About Arkdo**, **Credits and Licenses**, **Check for Updates…**, **Arkdo on GitHub**.<br>An item appears once the milestone that builds its feature does, and is greyed out when it can't apply. | Partial |
| APP-3.2 | Every action shall be reachable from the keyboard. The tabs, the tree, Home, the find bar, the search results and dialogs shall all be usable without a mouse. A document has the keyboard as it's shown, unless something else in the window is being used, so its keys scroll it. When what has the keyboard closes, it goes back to where it was before. On the Mac, Tab reaches all of the app's own controls whatever **Keyboard Navigation** in System Settings says, while the links and buttons in a document follow it, with ⌥Tab reaching them either way (owner, 2026-12-21). | Implemented |
| APP-3.3 | Ctrl + mouse wheel shall zoom the document, and the mouse's back and forward buttons shall go back and forward through the window's history (TAB-5.3). Pinching the trackpad shall zoom the document. On the Mac's, swiping right and left shall go back and forward, as System Settings has **Swipe between pages**, unless the swipe scrolls something sideways (owner, 2026-12-19). | Implemented |
| APP-3.4 | On the Mac, shortcuts shall use ⌘ in place of Ctrl, and the menu bar shall have the app menu, **File**, **Edit**, **View**, **Go**, **Window** and **Help**. The app menu has **About Arkdo**, **Settings…** (⌘,, in place of **Preferences…**), the system's **Services**, **Hide**, **Hide Others** and **Show All**, and **Quit Arkdo** (⌘Q, in place of **Exit**); **File** has **Close Window** (⌘⇧W, APP-8.4); **Edit** has **Cut**, **Copy**, **Paste** and **Select All**, and the **Find** menu's items, with **Find Next** and **Find Previous** on ⌘G and ⌘⇧G (owner, 2026-12-19); **Window** has the system's **Minimize**, **Zoom** and **Bring All to Front**, and lists the windows; **Help** has the system's search of the menus, **Credits and Licenses** and **Arkdo on GitHub**. While the Settings or the About window is in front, **Close Tab** and **Close Window** close it, and the other items that act on a document, a tab or the folder are greyed out, but not the zoom, **Width** and **Theme**. Back and Forward shall be ⌘[ and ⌘], and Next Tab and Previous Tab ⌃Tab and ⌃⇧Tab, since ⌘Tab is the system's, with ⌘⇧] and ⌘⇧[ too (owner, 2026-12-18). | Implemented |
| APP-3.5 | On Windows, the window shall have the system's own title bar and no menu bar. A ☰ button opens one native menu with every item of **File**, **View** and **Go** (APP-3.1), and **Find…**, **Search Folder…** and **Quick Open…** after the items that open something (**Find Next** and **Find Previous** are on the find bar and F3, owner, 2026-12-19), in groups split by lines, File's first and **Help ▸**, with that menu's items, **Preferences…** and **Exit** last, each item with an access key of its own but **Show Sidebar**, **Collapse All** and **Show Outline**, since the letters run out: two have a shortcut, and the sidebar has a button for the other (owner, 2026-12-20). It starts the sidebar's header while the sidebar shows, and otherwise the status bar, which then always shows; Home has it at its top left. Alt or F10 opens it (owner, 2026-12-04, was the menu bar from APP-Q1). | Implemented |
| APP-3.6 | On the Mac, a mouse wheel with notches shall scroll smoothly, as Windows does by itself: each notch glides over about 0.2 seconds to where it would have jumped, in everything that scrolls, and the next adds to it. A setting turns it off (PREF-2.7), and so does the system's **Reduce Motion**. The trackpad's scrolling is the system's own (owner, 2026-12-19). | Implemented |
| APP-3.7 | F6 shall go to the window's next part, and Shift+F6 to the one before: the tree or the search panel, the tabs, the document and the outline, those that show (owner, 2026-12-21). | Implemented |

## APP-4 It never freezes or goes blank

| ID | Requirement | Status |
|---|---|---|
| APP-4.1 | No file work (reading, scanning a folder, watching, searching) shall block the window, nor shall drawing diagrams (DIAG-1.8). While it runs, the user can still scroll, switch tabs, use the menus and close the window. | Implemented |
| APP-4.2 | A document that fails to render, or takes longer than 10 seconds to (2 minutes for **Render Anyway**, VIEW-7.4), shall show its source as plain text, with the error above it, never an empty page (owner, 2026-12-06). Images on a drive that's slow to answer never hold up its text: they're placeholders until it does. | Implemented |
| APP-4.3 | A 1 MB document shall be on screen and scrollable within 1 second of opening it. | Implemented |
| APP-4.4 | If the window's interface hits an unexpected error, it shall say so and offer **Reload Window**, which brings back the session as it was (HOME-3). | Implemented |
| APP-4.5 | The session shall be saved as it changes, so a crash or forced quit loses at most the last couple of seconds of it. | Implemented |

## APP-5 It's private and safe

| ID | Requirement | Status |
|---|---|---|
| APP-5.1 | The app shall have no telemetry, analytics, crash reporting or accounts. | Implemented |
| APP-5.2 | The app shall make no network request except the update check (APP-7.4, which can be turned off) and web images the user has allowed (VIEW-4). It reaches another computer's files only where the user opened something on that computer: from the command line, the file dialogs, a drop, or the recents and sessions (owner, 2026-12-06). | Implemented |
| APP-5.3 | Nothing in a document shall run code: scripts, event handlers, embedded styles, iframes, objects and forms are removed before it's shown, and Mermaid runs in its strict mode (DIAG-1.4). | Implemented |
| APP-5.4 | The app shall never write, move, rename or delete the user's files. It writes only its own settings, recents, session and window's place. | Implemented |
| APP-5.5 | Nothing in a document shall navigate the app's window away from the app, nor to another of its pages. Web links open in the default browser (VIEW-3.3). | Implemented |

## APP-6 It says what it is and credits what it uses

| ID | Requirement | Status |
|---|---|---|
| APP-6.1 | **About Arkdo** shall show the icon, the name, the version, one line on what Arkdo is, that it's open source under the MIT license, and links to its repository on GitHub and to **Credits and Licenses** (APP-6.2). It names no one. Opening it again shall bring it to the front. Esc, and Ctrl+W or ⌘W, close it, and on Windows it closes with the main window. | Implemented |
| APP-6.2 | The app shall carry a text file with the name, version, source and license of every third-party library, font, image and code-highlighting grammar that ships in it, and the text of each one's license. It's written from the project's dependencies when the app is built, and the build fails, naming it, if one has no license text or is under a license Arkdo can't ship, such as the GPL. What has no license that can be carried is left out (VIEW-1.4; owner, 2026-12-20). **Credits and Licenses** shall open the project's `CREDITS.md` on GitHub, in the browser (owner, 2026-12-20, was a window listing them all). | Implemented |

## APP-7 It installs and keeps itself up to date

| ID | Requirement | Status |
|---|---|---|
| APP-7.1 | A Windows installer shall install Arkdo for the current user, without needing admin rights, and add it to the Start menu. Uninstalling shall remove the app, and offer to remove its settings too. | Partial |
| APP-7.2 | The Windows installer and the Mac's app shall register `.md` and `.markdown` so Arkdo appears in **Open with** and can be chosen as their default app. The system asks the user to choose. Arkdo never replaces a default the user has chosen. Where none was, the system may take Arkdo (owner, 2026-12-24). | Partial |
| APP-7.3 | On a Windows without the WebView2 runtime (some Windows 10 installs), the installer shall install it. | Implemented |
| APP-7.4 | At launch, at most once a day, the app shall ask GitHub Releases for the latest version, unless that's off (PREF-2.6). If it's newer, a notice shall say so without interrupting, with **Download**, which opens its page in the browser, and a way to dismiss it, after which that version isn't mentioned again by itself. **Check for Updates…** shall work whether or not the automatic check is on, and say so when Arkdo is up to date or the check failed. The app doesn't install the new version (owner, 2026-12-24). | Planned |
| APP-7.5 | Installers are built and attached to a GitHub Release for every version tag. Until they're code-signed (see the backlog), the README explains the SmartScreen warning and how to get past it. | Partial |

## APP-8 It runs where the owner works

| ID | Requirement | Status |
|---|---|---|
| APP-8.1 | Arkdo shall be supported on Windows 11, and work on Windows 10 as a convenience: fixed when found broken, not tested for each release. | Partial |
| APP-8.2 | From M02, Arkdo shall be supported on the current and previous macOS release on Apple silicon (the bundle asks for macOS 15 or later), with the Mac's conventions (APP-3.4) and its file-open events (FILE-1.1). | Implemented |
| APP-8.3 | Linux isn't a target, but nothing in the design shall rule it out. | Implemented |
| APP-8.4 | On the Mac, closing the window shall leave Arkdo running, with its session saved. Clicking Arkdo in the Dock, opening a folder, or choosing **Open File…**, **Open Folder…** or one of **Open Recent**'s items shall bring the window back as it was, whatever **Reopen last session at startup** says. A document opened from outside shall open alone in it instead, and a window opened for a document and closed shall come back with the last session, as if Arkdo were starting (HOME-3.3, owner, 2026-12-19). While it's closed, the menu items that act on a document, a tab or the folder are greyed out. Elsewhere, closing the window quits (owner, 2026-12-18). | Implemented |

## APP-9 It's accessible

| ID | Requirement | Status |
|---|---|---|
| APP-9.1 | Text shall meet WCAG AA contrast in both light and dark, in the interface and in documents, code highlighting included. | Implemented |
| APP-9.2 | Every control shall have a visible focus ring and a name a screen reader can read. The tree and the tabs shall expose their roles (tree, tab list), and a tab shall say its marks in words. What changes by itself shall be said: a bar over the document, **Copied**, the zoom, and what a search or a stopped or long scan came to, but not its counts on the way. A reload isn't said: it comes from saving in another app, and coming back to Arkdo has the screen reader say what has the keyboard (owner, 2026-12-21). | Implemented |
| APP-9.3 | The app shall respect the system's reduced-motion setting, in the interface and in diagrams, whose edges can be drawn as moving, and Windows' text size setting, with the whole interface usable at 150%. An animated image in a document plays as the system's webview plays it. | Implemented |

## Known gaps

- **The menus aren't complete** (APP-3.1). They have **Open File…**, **Open Folder…**, **Open Recent**, **Close Tab**, **Close Folder**, **Reveal in File Explorer** and **Exit**; the zoom, **Width**, **Theme**, **Show Sidebar**, **Expand All** and **Collapse All** and **Show Outline**; **Back**, **Forward**, **Next Tab**, **Previous Tab** and **Reopen Closed Tab**; and **Find…**, **Find Next**, **Find Previous**, **Search Folder…** and **Quick Open…**; and **Preferences…** (the Mac's **Settings…**), **About Arkdo**, **Credits and Licenses** and **Arkdo on GitHub**. **Check for Updates…** arrives with M05.
- **Installing on Windows hasn't been tried by hand yet.** CI installs and uninstalls Arkdo on every PR, as an administrator. Installing it without admin rights, choosing it for `.md` and how long a double-click takes wait for the owner to try them on Windows 11 (APP-1.1, APP-7.1, APP-7.2, APP-8.1). On an Apple silicon laptop, a document opens in about half a second with Arkdo closed and 150 ms with it running (APP-1.1).
- **The README doesn't explain SmartScreen's warning yet** (APP-7.5). [06-releasing.md](../06-releasing.md) does, until M05 T4.

## Notes

- **Reload Window** (APP-4.4) is offered in a bar when the window hits an error it didn't expect, and in place of the window when the interface itself can't be drawn. It isn't in the menus.
- **A closed window on the Mac** (APP-8.4) is hidden, so its history, closed tabs, size and place come back with it (only the size and place, once a document has opened alone in it), and its documents and folder go on being watched meanwhile. One closed in full screen leaves full screen first, and comes back out of it.
- **The installer downloads WebView2** (APP-7.3) from Microsoft where it's missing, so installing needs the internet there. It's Tauri's own step, and hasn't been tried on a Windows without WebView2.
- **The Windows app is x64.** Windows on ARM is meant to run it by emulation, and hasn't been tried.
