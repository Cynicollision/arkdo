# M04 — Feature complete

Status: in progress

# Plan

## Question

Is everything in Arkdo but installing, updating and publishing it built, usable by anyone, and solid on both systems?

"Yes" means:

- A tab says when its document is outside the open folder, and a long document has an outline to move around by.
- **About Arkdo** and **Credits and Licenses** open from the menus, the app carries the licenses of everything that ships in it, and its build fails when one is missing.
- Everything can be done without a mouse, and VoiceOver can read it.
- On Windows, a folder above an open document or the open folder can be renamed in File Explorer.
- CI opens the built Windows app and reads a document in it, on every PR.
- Every area changed since M01's reviews has been reviewed again, and each finding is fixed, or deferred or turned down by the owner.

## Scope

In:

- Requirements: TAB-1.10; TAB-3.2 and TAB-3.3 (T6a); TAB-4.5, TREE-2.8 and APP-3.7 (T7); FILE-6.7; VIEW-8; APP-6; the rest of APP-3.1 and APP-3.4 except **Check for Updates…**; APP-3.2, APP-9.2 and APP-9.3.
- Tests that drive the built app, on Windows.
- Fresh-eyes reviews and their fixes.

Out (and where it goes instead):

- The Windows installer and file association, updates with **Check for Updates…** and their setting, the decision on signing the Mac's app, and the public release: M05 (the backlog).
- The backlog's other Ideas, and everything in its Parked section.
- Ctrl+W on a pinned tab. It closes it (TAB-4.1), and Ctrl+Shift+T brings it back pinned (owner, 2026-12-20).

## Decisions taken in this plan

From the planning session of 2026-12-20 (owner). Each is cheap to change before its task starts.

1. **Features first, hardening last.** About, Credits and the keyboard pass come here from M05, so the reviews see the interface as it will ship.
2. **An outside tab shows its parent folder after a mark of its own.** The folder alone wouldn't say it, since tabs with the same name show one inside the open folder too (TAB-1.2).
3. **The Windows fix comes second.** It's the one known bug (bugs before features, `CLAUDE.md`), and the least certain task.
4. **The Windows fix uses an opportunistic lock** rather than watching from the top of the drive, which would hear every change on the disk for every open document. Microsoft documents that renaming a folder above waits for the lock's holder to let go, but doesn't say so plainly for a lock on a folder, so T2 proves it before building on it.
5. **The outline is the one idea pulled in.** It's a panel beside the document, not a box over it (owner, T3).
6. **The licenses' file comes from the dependency lists,** npm's and Cargo's for that system, with what neither lists, such as the icons and Rust's own library, added by hand. It may credit a few packages whose code the build leaves out, which does no harm. Until T3 the plan was to go by the modules Vite bundles, for a window that listed them (owner, 2026-12-20).
7. **The Mac gets a Help menu**, after **Window**, with **Credits and Licenses** and **Arkdo on GitHub**. **About Arkdo** is in the app menu. On Windows' ☰ menu they're in a **Help ▸** submenu above **Preferences…**. T4 words APP-3.4 and APP-3.5 to say so.
8. **The built app is tested on Windows only,** in CI, with Playwright attached to its webview, which the Mac's doesn't allow. It stands in for some of the trying by hand that Windows no longer gets. Until T9 the plan was `tauri-driver`, which needs a driver matching the machine's WebView2 and starts the app itself, where Playwright is already used here and leaves starting it, and starting it again, to the test (owner, 2026-12-22).
9. **The Mac comes first, and Windows isn't to break.** The owner tries each task on the Mac and doesn't try Windows regularly. A task that changes something only a person can check there adds it to **To try on Windows**, below. The list doesn't hold up v0.4.0: what hasn't been tried when the milestone closes goes to the backlog's M05 section, where the installer is tried on Windows anyway.
10. **A grammar ships only if its license can be carried with it.** Shiki's include six under the GPL or LGPL (Ada, AutoHotkey v2, gnuplot, nginx, Org and Racket) and four with no license to be found (DAX, Dream Maker, GLSL and Tcl). The build leaves all ten out, and code in those languages is shown plain (owner, 2026-12-20).
11. **It's spelled "license"** everywhere, in the app and in the living docs (owner, 2026-12-20).
12. **A pinned tab's menu gets Close Unpinned Tabs.** The owner kept reaching for a way to close everything but the pinned tabs from a pinned tab, where TAB-3.2 offers none. **Close Others** and **Close All** stay off a pinned tab's menu, since there it isn't clear whether they'd close the other pinned tabs too. It's T6a, after the outline, since it changes `menu.rs` as T6 does (owner, 2026-12-21).
13. **A tab moves along its row with Ctrl+Shift+PageUp and Ctrl+Shift+PageDown** (⌘⇧ on the Mac), from anywhere in the window, as in Firefox, and with **Move Left** and **Move Right** on its menu, greyed out at the row's ends (owner, 2026-12-21).
14. **Tab reaches all of Arkdo's own controls on the Mac**, whatever **Keyboard Navigation** in System Settings says. With it off, WebKit skips a button that has no `tabindex` of its own. What's inside a document, its links, **Copy** buttons and diagrams, follows the system's setting, as in Safari, and ⌥Tab reaches it either way (owner, 2026-12-21).
15. **F6 and Shift+F6 go between the window's parts:** the tree or the search panel, the tabs, the document and the outline. **Show Sidebar** puts the keyboard on the tree when it shows it, as **Show Outline** does for the outline (owner, 2026-12-21).

## How to work on a task

1. Read `CLAUDE.md`, this file, `02-architecture.md`, `M04-design.md` once T3 writes it, and the task's requirements.
2. Branch `claude/<short-kebab-summary>` from a freshly fetched `origin/main`. One PR per task. Split a task (T5a, T5b) before its first PR if it's more than one session.
3. Name tests after their requirement IDs.
4. Try what the task changed in the running app on the Mac (`04-development.md`, Try it). Add what only a person can check on Windows to the list below.
5. In the PR: tick the task, add a *Changed while doing it* note under it, update requirement statuses, credit anything third-party in `CREDITS.md`, and correct `02-architecture.md` where the code proved it wrong.
6. Let the owner review and merge before starting the next task.

## Tasks

- [x] **T1 — Tabs outside the folder.** TAB-1.10, decision 2. `tabLabels` (`tabs.ts`) and `TabRows.svelte`, and the ▾ list, which names tabs as they're named. The mark is an Octicon, with words for a screen reader. *Done when:* with a folder open, a document from elsewhere shows the mark and its parent folder on its tab, pinned or not, and one inside doesn't; closing the folder takes the mark away; and an outside tab that shares its name with another can still be told from it.
  - *Changed while doing it:* The mark is `arrow-up-right`, in the place of the dot before the folder rather than an icon before the name, which the owner chose from three mockups. The ▾ list is a system menu, which can't hold the icon, so it has the character ↗ there. Not in the plan: the tooltip says "outside the open folder" after the path too, and the folder of a file at the top of a drive is written `C:\`, not `C:`, TAB-1.2's as well.
- [x] **T2 — Windows' folder renames.** FILE-6.7, decision 4: `watch_chain` (`watch.rs`), `watch_with` (`folder.rs`).
  - **First, tests that fail.** On CI's Windows, with a document open, then a folder, then both, through the commands as the window calls them: rename a folder two levels above, as File Explorer does as well as with Rust's `fs::rename`, put it back, then save. They're pushed before the fix, to see them fail there.
  - **Then the lock.** On each folder watched, a handle with a read and handle lock (`FSCTL_REQUEST_OPLOCK`). When Windows says the lock is breaking, stop watching, close the handle so the rename goes on, and watch again after. Any change to the folder's contents also ends the lock, so it's taken again each time.
  - **And the working folder.** Windows also holds the folder a program was started in, which can be the document's own. Arkdo takes its paths from it (`command_line_paths`) and never leaves it, so it has to move to a folder of its own once they're read, before the webview starts its processes.
  - If the tests show the lock doesn't work for this, stop and decide with the owner. The other way to hold nothing open is to check every 2 seconds, as FILE-6.6 does.

  *Done when:* those tests pass on CI's Windows: the rename succeeds, the document's tab is marked gone, and after the folder is put back a save shows. FILE's known gap goes.
  - *Changed while doing it:* The lock works on folders, beside `notify`'s own watching. The six tests failed on CI's Windows before it, and passed there 15 times over with it. Two things Microsoft's pages don't say: a change to a folder's contents ends the lock in a way that must be answered, or the next rename waits for ever, and a lock must be given up by closing its handle, not by cancelling it, or a rename can fail in between. Arkdo leaves its working folder a little later than planned, once the single-instance plugin has sent it to an Arkdo already running, which needs it for relative paths, and again after a file or folder dialog, which can change it. Windows gives no such locks on network shares, so a smaller known gap is left in FILE for those.
- [x] **T3 — Design pass.** Mockups in light and dark, as a private page for review: the outline and how it's opened (VIEW-Q3), with its menu item and key; the About window; and Credits and Licenses, with a few hundred entries to look through. *Done when:* the owner has approved them, `M04-design.md` holds what they decided, VIEW-Q3 is a requirement, and APP-3.1 has the outline's item.
  - *Changed while doing it:* As in M01 and M03, the mockups were a private page for review, not files in the repository, and their outcome is in [M04-design.md](M04-design.md). The owner chose the outline as a panel over the box that was VIEW-Q3's default, and it took on the sidebar's ways: remembered, resizable (VIEW-8.5) and with the tree's keys. The Credits window was drawn and turned down as far more than the licenses ask for, so APP-6.2 is now a file inside the app and a link, and T5 and decision 6 are smaller. About gained a link to the credits. **T4 makes ☰'s Help item and takes Show Sidebar's access key for it, as the design says. T6 stores the outline's two settings beside the sidebar's.**
- [x] **T4 — About, and the Help menu.** APP-6.1, APP-3.1, APP-3.4 and APP-3.5, decision 7, `M04-design.md`. A window of its own, made as Preferences' is (`preferences.rs`), with its own capability. *Done when:* **About Arkdo** opens from the Mac's app menu and from ☰, shows everything APP-6.1 lists with the running version, and its link and **Arkdo on GitHub** open the repository in the browser. **Credits and Licenses** comes with T5, in both places.
  - *Changed while doing it:* Preferences and About share their window's code, so `preferences.rs` is now `small_window.rs`. About opens the repository with a command that takes no address (`open_repository`), rather than `open_link`, which would have let its page open any. With About in front the Mac's menus act as with Settings (APP-3.4), and its Help menu has the system's search field. **T5 adds Credits and Licenses to both menus (`menu.rs`) and to About, beside the link there, makes APP-6.1 `Implemented`, and opens `CREDITS.md` the same way, with no address from the page.**
- [x] **T5 — Credits and Licenses.** APP-6.2, decision 6, `M04-design.md`. A build step that writes the licenses' file, for the system the app is built for, and bundles it as a resource; and **Credits and Licenses**, in the Help menu and on About, which opens `CREDITS.md` on GitHub. No window.
  - Each item has its name, version, source, license and the license's text. Where there's a choice of licenses, the file says which Arkdo uses and has that one's text.
  - **What the dependencies don't settle** is settled by hand in one file that the step reads. From T3's trial run, of about 500 items for the Mac: some 18 carry no license file (the objc2 crates, `remark-math`, `selectors`), and `format` and `khroma`, which Mermaid brings, don't name their license. The Octicons are copied into `icons.ts`, so no list has them, nor Rust's own library. Check that the grammars Shiki brings are covered too.
  - Some licenses ask for more than a notice: `elkjs`, which Mermaid brings, is EPL-2.0, and a few crates are MPL-2.0. Both ask for a pointer to the source.
  - `CREDITS.md` stays, as the list of what Arkdo uses directly, and the step compares it with the dependencies.

  *Done when:* the built app holds the file, with everything that ships and its license's text; **Credits and Licenses** opens `CREDITS.md`; a test shows that a package or crate with no license text, or one used directly and missing from `CREDITS.md`, fails the build and is named; and CI builds it on both systems.
  - *Changed while doing it:* The grammars weren't covered: Shiki's package doesn't have their licenses, which are in `tm-grammars`, now a development dependency for them. Ten couldn't be carried, so they're left out (decision 10). The file has about 750 items for each system, 1 MB, with each text once. The step also fails for a version in `CREDITS.md` that's behind, so **an update of something used directly changes its row**, and it's one of the checks (`npm run licenses`). On Windows the file is beside the exe, and **M05's installer must take it**.
- [x] **T6 — The outline.** VIEW-8, `M04-design.md`. *Done when:* in a long document the owner opens the outline from the keyboard, sees where they are, goes to a heading and comes back with **Back**, and a heading added on disk appears in it without reopening it.
  - *Changed while doing it:* The front end reads the headings from the page once it's patched (`outline.svelte.ts`), so the renderer is unchanged, and the outline shares the sidebar's frame, with its edge at the left. Three things the design left open, taken as defaults: a heading with text and an image reads as the text with the alt text in the image's place, so a missing image's placeholder now keeps the alt text; math reads as its TeX source, since KaTeX's text would say it twice; and a heading in a closed `<details>` is listed but passed over when marking where the reader is. Choosing it, or following a link to it, opens the `<details>`, as a browser does for a link. A link to a heading marks it as choosing it does. **The document area can now take the keyboard (Esc in the outline gives it there), which T7 can use as where the focus goes when what had it closes.**
- [x] **T6a — Close Unpinned Tabs.** Decision 12, TAB-3.2 and TAB-3.3. **Close Unpinned Tabs** on a pinned tab's menu (`ContextMenu::Tab` in `menu.rs`), after **Unpin**, closing every unpinned tab as **Close All** does from an unpinned one, and greyed out when there are none. TAB-3.2 and TAB-3.3 are reworded to say so. *Done when:* right-clicking a pinned tab and choosing it leaves only the pinned tabs open, the active one stays active if it's pinned, and **Reopen Closed Tab** brings the closed ones back one at a time.
  - *Changed while doing it:* Its access key is N (**Close U&npinned Tabs**), since **Unpin** has U. If the active tab is unpinned, the pinned tab right-clicked takes over, as with **Close Others**, where **Close All** goes to the last pinned tab; TAB-3.2 says so.
- [x] **T7 — The keyboard.** APP-3.2. Go through everything the app does without a mouse, on the Mac with Full Keyboard Access and without it: the tabs, Back and Forward, the tree and the sidebar's edge, Home, the bars, the find bar, the search panel, Quick Open, Preferences, About, the outline and its edge and the diagrams' expanded view. Known already: a tab can't be moved along its row (TAB's known gaps). Also where the focus goes when what had it closes. *Done when:* each of those is used from start to end with the keyboard alone, with a test for each fix, and TAB's known gap is gone.
  - *Changed while doing it:* The largest find wasn't on the list: nothing had the keyboard when a document was shown, so the arrow keys didn't scroll it until it was clicked. One place now follows the keyboard and puts it back whenever it's lost (`focus.ts`), rather than each thing that closes doing so. Added on the way, with the owner: F6 (APP-3.7) and the tree taking the keyboard (TREE-2.8), decisions 13 to 15. A block too wide for the document is a stop for Tab whatever the Mac's setting, the one thing in a document that is, since WebKit can't scroll it otherwise. **T8 names the parts and the wide blocks for a screen reader, and checks that the expanded diagram's two hidden stops, which keep Tab in it, say nothing.**
- [x] **T8 — Screen readers, motion and text size.** APP-9.2 and APP-9.3. The same places with VoiceOver, and every animation under **Reduce Motion**. For Windows' text size, find out first whether WebView2 follows it by itself. *Done when:* VoiceOver says what each control is and its state, and what changes by itself, such as a reload, a count or an error; nothing glides or fades under Reduce Motion; the interface is whole with its text at 150%, checked by a test; and how Windows' setting reaches it is built and on the list below.
  - *Changed while doing it:* WebView2 follows Windows' text size by itself, and makes the whole page larger rather than its text, so nothing in the interface had to change for it. What it needed was room: Preferences, About and the main window's smallest size grow with it as they open (`text_size.rs`). The interface's few animations already stopped under Reduce Motion, but Mermaid can draw an edge as moving, and that didn't. Not in the plan: a heading gone to takes the keyboard (VIEW-3.2, VIEW-8.4), since a screen reader otherwise stayed at the link. A reload says nothing after all: it said **Document updated**, which the owner never heard with VoiceOver, busy with what has the keyboard on coming back from the editor, so it was taken out (owner, 2026-12-21). The running counts of a scan or a search, and a link's address, are no longer said.
- [x] **T9 — Tests of the built app.** Decision 8, `05-testing.md`, End to end. Playwright against the Windows release build, in `ci.yml`. A few smoke tests, each with settings and a session of its own: a document given on the command line is shown, with a diagram; a save shows up; a folder's tree opens a document; a folder above is renamed (T2); and a restart brings the session back. *Done when:* they pass on every PR, breaking one of those on purpose fails CI, and ten runs in a row pass.
  - *Changed while doing it:* Playwright drives them, not `tauri-driver` (decision 8). WebView2 ignores the environment variable that opens its debugging port on GitHub's machines, where everything runs as administrator, so the tests ask for it by a policy in the registry. They also delete Arkdo's settings and session, so they refuse to run anywhere else. The ten runs passed, and breaking the diagrams, the watching, the tree, T2's lock and the session each failed its test. They add about 15 seconds to CI, and a failed one leaves a screenshot and a log.
- [ ] **T10 — Fresh-eyes reviews.** As M01's T9: each area goes to a fresh reviewer briefed only with its paths, its requirements and M01's checklist, and each finding is checked against the code before it's kept. The areas:
  1. **The core's reading and watching:** `document.rs`, `folder.rs`, `watch.rs`, `paths.rs`, with T2's lock, and their commands in `lib.rs`.
  2. **The core's search:** `search.rs` with its commands, the panel (`search.svelte.ts`, `SearchPanel.svelte`) and Quick Open. Never reviewed.
  3. **Storage and the window's place:** `settings.rs`, `session.rs`, `storage.rs`, `window_place.rs`.
  4. **What a document may load or run, and what ships:** the renderer's changes since M01's review, `links.rs`, `shares.rs`, `diagrams.rs`, the Content Security Policy, the capabilities with the About window's, the credits' build step, and `.github/workflows/`.
  5. **The front end, and the input behind it:** `App.svelte`, `app/src/lib/` and `app/src/document/` with find and the outline, `menu.rs`, `small_window.rs`, and the Mac's `swipe.rs`, `smooth_scroll.rs` and `full_screen.rs`.

  Area 5 went to two reviewers, the window with its input and the document view, as M01 split them, since it's about 10,000 lines. The security holes found, an image in a diagram's label that loads from the web and a symbolic link that leads to another computer, are fixed in PR 66 and PR 66.

  The reviews change only docs, in one PR: each area's row in the backlog's Reviews table, and its findings in the Inbox. They also check that dialogs and context menus are native throughout (APP-1.5), and each requirement's status. A security hole is fixed at once, in a PR of its own. *Done when:* every area has its row, and the owner has sorted each finding.
- [ ] **T11 — Fixes.** What T10 found, split by area into T11a and on once the owner has sorted it. *Done when:* each is fixed with a test where one can catch it, and CI passes on `main`.

## To try on Windows

By hand, in one sitting, once T11 is done or whenever the owner is next at a Windows computer (decision 9). Tasks add to it.

- [ ] Rename, in File Explorer, a folder above an open document, and one above the open folder. Both work, and the document comes back when the folder does (T2). Then the same with Arkdo started by **Open with** on that document, and with the folder opened from **Open Folder…**.
- [ ] What M03 built and only tests have tried there: find, folder search, Quick Open and Preferences, with their keys, and ☰'s access keys.
- [ ] Ctrl+Shift+− zooms out, and on a touchscreen a pinch leaves the window's own zoom alone (PR 54).
- [ ] About, Credits and Licenses and the outline, from ☰, About following **Theme** while it's open, and whether ☰'s 26 items fit a 1080p screen at 150% (T4 to T6).
- [ ] With the keyboard alone: F6 and Shift+F6, Ctrl+Shift+PageUp and PageDown, Tab all the way round the window, and Shift+F10 and the menu key on a tab, a tree row, a link and a recent, whose menus open beside it (T7).
- [ ] The main tasks with Narrator, and with Windows' text size at 150%: the main window at its smallest, and Preferences and About, opened after setting it, whole and without a scroll bar (T8).
- [ ] A window closed maximized comes back maximized, and at its size before when restored (T10).
- [ ] A folder that's a symbolic link to a share still opens, with its images (PR 66).

## Definition of done

- [ ] Every sub-requirement in scope is `Implemented`, or `Retired` or moved to a later milestone or the backlog, with the reason in its row and in Changes to the plan. APP-3.1 stays `Partial`, for **Check for Updates…** alone.
- [ ] Every area has been reviewed (T10), and each finding is fixed, or deferred or turned down by the owner.
- [ ] Every bug found during the milestone is fixed, or deferred by the owner with a backlog item.
- [ ] CI passes on `main`, on both platforms, with the tests of the built app, and no test is known to fail now and then.
- [ ] The owner has used the built app on the Mac for their normal reading since T11, and nothing they found is left open.
- [ ] What's left of **To try on Windows** is in the backlog's M05 section.
- [ ] `02-architecture.md`, `03-conventions.md`, `04-development.md` and `05-testing.md` describe the app as built, and what stays true of `M04-design.md` is folded into them.
- [ ] v0.4.0 is tagged with a GitHub Release note and the Mac's app, the Outcome is filled in, the roadmap says released, and M05's file is written.

# Outcome

Written when the milestone closes.

## Answer

## What was built

## What we learned

## Changes to the plan

## Follow-ups
