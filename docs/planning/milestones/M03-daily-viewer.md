# M03 — Daily viewer

Status: released 2026-12-20 as v0.3.0

# Plan

## Question

Can the owner read the Markdown they work with in Arkdo every day, without opening an editor just to read or find something?

"Yes" means that, reading on the Mac in the built app (and the dev build) through normal work:

- The owner can find text in a document, search the folder and open a document by name, all from the keyboard, and the search keeps up on their biggest folder.
- Every setting is in the Preferences window, takes effect as it's changed and is the same after a restart.
- The window comes back at its size and place, on the Mac and on Windows, and is sharp on a Retina screen and an external one, at 100% and 150% on Windows, and moved between screens of different scales.
- Everything the owner found missing for daily reading, within this milestone's scope, is built (T7).
- Arkdo never froze, crashed, showed a blank page or lost the owner's place, and each bug found was fixed as it was found.

## Scope

In:

- Requirements: SRCH; PREF-1 and PREF-2 except updates (PREF-2.6); APP-3.6; VIEW-2.1's serif and VIEW-4.4's Preferences; APP-1.4 and APP-1.6; APP-3.1's **Find** menu and **Preferences…**; APP-4.1's searching.
- What the owner finds missing for daily reading, within the vision's principles (T7).

Out (and where it goes instead):

- The installer, file associations and opening from the file manager (APP-1.1, APP-7.1 to APP-7.3, APP-7.5, APP-8.1, FILE-1.1), the release workflow and `06-releasing.md`; the keyboard and screen-reader pass (APP-3.2, APP-9.2, APP-9.3); About and credits (APP-6) and the **Help** menu; updates (APP-7.4, PREF-2.6); signing and notarizing the Mac's app; the public release: M05, which releases v1.0.0. A hardening pass, and Windows' folder renames (T7): M04. The backlog's sections for both have what's known. The Mac's bundle, its file association and the release workflow come before this, in M02.
- The Mac's menus, keys and life, and its findings from M01's reviews: M02, before this milestone.
- Everything in the vision's non-goals, and everything in the backlog's Parked and Ideas.

## Decisions taken in this plan

From the planning session of 2026-12-05 (owner). Each is cheap to change before its task starts.

1. **The Mac's built app is the daily viewer.** The owner reads mostly on the Mac, in the app M02 bundles, opened from Finder. *Was the dev build on Windows until the replanning of 2026-12-12.*
2. **A design pass first.** The find bar, the search panel, Quick Open and the Preferences window are drawn in light and dark and approved before they're built, as M01's T2 did. The outcome is `M03-design.md`, beside this file.
3. **The Rust core searches the folder**, off the window's thread (APP-4.1), sending results as it finds them. Clicking a result opens the document and hands off to the find bar (SRCH-2.5).
4. **Folder search matches the text as it's read** (SRCH-2.3), across wrapped lines, rather than the source, and has no regular expressions, which stay a backlog idea. *Were SRCH-Q1 and SRCH-Q2, which the owner decided when T3 started, 2026-12-19.*
5. **Bugs before features** (M01 decision 17, `CLAUDE.md`): a bug found in daily reading, a review or a PR is fixed before the next task starts, unless the owner defers it.

From the replanning session of 2026-12-12 (owner):

6. **Built for both, checked on the Mac first.** This milestone follows the Mac's (M01 decision 18), so each feature is built with the Mac's keys and menus from its first PR (⌘F, ⌘P, **Settings…** in the app menu) and tried on the Mac, and on Windows where it differs: shortcuts, menus, the window's place and scales.

From T6 (owner, 2026-12-19):

7. **The window's place and scales are tried on other screens after v0.3.0.** T6 is done as built and tried on the Mac's own screen. Trying it on Windows, on an external screen and between scales is in M04 (the backlog), and doesn't hold up this milestone or its release. APP-1.4 and APP-1.6 stay `Partial` until then.

From T7 (owner, 2026-12-19):

8. **T7 is done with the Mac's wheel scrolling and the active tab's line.** Nothing else is missing for daily reading. Windows' folders, the third item on its list, are fixed in M04, a hardening milestone now before version one, which is M05. Until then they're one of FILE's known gaps.
9. **Smooth wheel scrolling is a setting on the Mac only, on by default**, and off while the Mac's **Reduce Motion** is on. The core does it, for everything that scrolls, since WebKit has no working switch for it. Trackpads are left alone, and so is Windows, whose webview does its own.
10. **M04 is planned after the owner has tried Arkdo on Windows** (owner, 2026-12-20), so what they find is in its plan. This milestone closes without M04's file.

## How to work on a task

1. Read `CLAUDE.md`, this file, `02-architecture.md`, `M03-design.md` once T1 writes it, and the task's requirements.
2. Branch `claude/<short-kebab-summary>` from a freshly fetched `origin/main`. One PR per task. Split a task (T3a, T3b) before its first PR if it's more than one session.
3. Name tests after their requirement IDs.
4. Try what the task changed in the running app on the Mac (`04-development.md`, Try it), and on Windows where the platforms differ.
5. In the PR: tick the task, add a *Changed while doing it* note under it, update requirement statuses, credit anything third-party in `CREDITS.md`, and correct `02-architecture.md` where the code proved it wrong.
6. Let the owner review and merge before starting the next task.

## Tasks

- [x] **T1 — Design pass.** Decision 2. Mockups in light and dark of the find bar over a document with its matches, the search panel in the sidebar with results, Quick Open, and the Preferences window; and where **Find…**, **Search Folder…**, **Quick Open…** and **Preferences…** go in the ☰ menu (APP-3.5). *Done when:* the owner has approved the mockups, and `M03-design.md` holds what they decided.
  - *Changed while doing it:* As in M01, the mockups were a private page for review, not files in the repository. Their outcome was in `M03-design.md`, until it was folded into [02-architecture.md](../../02-architecture.md). The owner chose a find bar that floats over the document rather than a row above it, results on up to two lines, and the menus' places: the Mac's Find items in **Edit**, and the ☰ menu without **Find Next** and **Find Previous**. The design also settled what the requirements left open, which they now say: the Mac's keys for Find Next and for the toggles, Quick Open's recents without the document being read, and the serif for headings too. **T2 keeps the current match clear of the floating bar, and adds the match colors to `theme.css` and `theme.test.ts`. T5 gives the Preferences window a capability of its own.**
- [x] **T2 — Find in the document.** SRCH-1, and APP-3.1's **Find…**, **Find Next** and **Find Previous**. The find bar, highlighting matches in the rendered text, opening a collapsed `<details>` around the current match, following live reloads, and the text carrying over between tabs. *Done when:* Ctrl+F finds a word in a long document with code, tables and collapsed details, F3 steps through every match, the highlights stay right across a live reload, and Ctrl+F then F3 works in each tab in turn.
  - *Changed while doing it:* Highlighting uses the CSS Custom Highlight API, in both engines. Not in the plan: where the first line can't be scrolled clear of the floating bar, the bar moves down instead; on the Mac, **Edit** has **Cut** and **Paste**, since ⌘X and ⌘V reach the bar's box only through the menu; **Select All** there selects the box's text; and showing a tab finds its matches without moving the reader, so the first F3 goes to the first one from where they were. The ☰ menu's access keys moved to make one free for **Find…**: **Close Folder** is S, **Show Sidebar** H and **Expand All** L. Finding a common letter in a 1 MB document takes about 0.2 s. **T3 hands a result to the bar through `Find` (`find.svelte.ts`), uses `--match` for its results and `toggleFor` for its toggles' keys, and finds access keys for its ☰ item.**
- [x] **T3 — Folder search.** SRCH-2, APP-4.1's searching, APP-3.1's **Search Folder…**, and SRCH-Q1 and SRCH-Q2 decided (decision 4). The core's background search with results as they're found, Stop, and results that update when a document changes; the search panel in place of the tree; a result handing off to the find bar. *Done when:* a folder of 2,000 documents is searched in under a second on the owner's computer, the window stays usable while the owner's biggest folder is searched, and editing a document in the results updates them by themselves.
  - *Changed while doing it:* The core reads each document's text with a Markdown parser of its own, `pulldown-cmark`, since the renderer would take the best part of a minute over 2,000 documents. 2,000 documents of 15 KB take about 30 ms. It and the find bar were compared on every document and fixture here: they differ only over emoji shortcodes (SRCH's known gaps). Not in the plan: the search stops at 10,000 results; documents added to the folder are searched as they come; the sidebar shows for the search when it's hidden; the box starts with the selected text; and an alert's title is searched. The find bar's box is now `SearchBox.svelte`, shared with the panel, and the sidebar's edge and looks are `SidebarFrame.svelte`. On Windows' ☰ menu, **Search Folder…** is A, so **Reopen Closed Tab** is B and **Back** is K. **T4 has Q free for Quick Open…. T5 has only G, J and Y, none of them in Preferences…, so another item has to give one up.**
- [x] **T4 — Quick Open.** SRCH-3 and APP-3.1's **Quick Open…**. The box, its loose match on name and path, and the recents before anything is typed. *Done when:* Ctrl+P, part of a path and Enter opens the document without the mouse, and with no folder open it lists the open tabs and the recent files.
  - *Changed while doing it:* The matching is the front end's own (`quick-open.ts`), with no library. 50,000 documents that all match take 0.1 to 0.2 s. What the plan left open: the recent documents are the last 20 the window showed, however they were opened, kept apart from Home's recent files and not saved, so they start again with the window. Typing searches them too, so nothing listed goes as typing starts. **Quick Open…** is greyed out only while the Mac's window is closed, since Home has it.
- [x] **T5 — The Preferences window.** PREF-1, PREF-2.1 to PREF-2.5, VIEW-2.1's serif, VIEW-4.4's Preferences and APP-3.1's **Preferences…**, which is **Settings…** in the Mac's app menu (APP-3.4). One window over the settings `settings.rs` already stores, changes taking effect at once in the main window, and **Restore Defaults**. *Done when:* each setting changes from the window and shows at once in the document, is the same after a restart, and **Restore Defaults** asks and then sets them all back.
  - *Changed while doing it:* Either window hears of what the other changed, so Home's checkbox and the View menu keep in step with Preferences. What the design left open: **Restore Defaults…** leaves the zoom and the sidebar, which aren't settings; Esc and ⌘W or Ctrl+W close the window; with it in front on the Mac, the items that act on a document are greyed out but for the zoom, **Width** and **Theme**; and on Windows' ☰ menu **Preferences…** is P, taken from **Collapse All**, which has none now. The smooth wheel scrolling found in T7 wasn't added. **T6 leaves the Preferences window out: it opens centered, at its one size. A row added to Preferences changes its window's height, `SIZE` in `preferences.rs`. On the Mac the size Tauri gives a window, and says it has, can include its title bar (32 px, macOS 26's), so T6 checks that the main window's size comes back the same.**
- [x] **T6 — The window's size, place and scale.** APP-1.4 and APP-1.6. On the Mac, closing only hides the window (APP-8.4), so its size and place have to be kept then too, and on ⌘Q. The window reopens at its last size, place and maximized state, on a visible screen if that monitor is gone, and stays sharp at every scale. *Done when:* closing the window moved, resized or maximized brings it back the same; a window last on a monitor that's been unplugged opens on the one left; and text and icons are sharp at 100% and 150% on Windows, on the Mac's Retina screen and an external one, and when the window is moved between screens of different scales.
  - *Changed while doing it:* The core keeps the size and place itself (`window_place.rs`, `window.json`) rather than `tauri-plugin-window-state`, for the reasons in `02-architecture.md`, State and storage. What the requirement left open: a window in full screen comes back at the size and place it had before; one that's only partly off the screen stays there while its title bar can be reached; and one too big for the screen that's left is made to fit. The size Tauri takes is the content's and what the title bar adds varies, so the size set is measured and corrected. Nothing was needed for sharpness: the icons are SVG, and Tauri and the webviews follow the screen's scale. It was tried only on the Mac's own screen, and the rest of *Done when* is in the backlog (decision 7).
- [x] **T7 — What's still missing.** The Question. From the start of the milestone the owner reads in the released app and the dev build, and notes here what's missing, wrong or slow. Bugs are fixed as they're found (decision 5); missing pieces within the vision are built as their own PRs, after the owner agrees they're in scope, and the rest go to the backlog. *Done when:* the owner says nothing in scope is missing for daily reading, and this task's list is empty.
  - *Changed while doing it:* Smooth wheel scrolling (APP-3.6, PREF-2.7) is the core's, which sends each notch on as small steps, since none of WebKit's own switches eases it. The line under the active tab showed because the part of the row that scrolls cut off the pixel that was to cover it, so the line is now drawn behind the tabs. Windows refusing to move the folders above an open document or folder, also on this list, went to M04 (decision 8).

## Definition of done

- [x] Every sub-requirement in scope is `Implemented`, or `Retired` or moved to a later milestone or the backlog, with the reason in its row and in Changes to the plan.
- [x] T7's list is empty: each item built, or moved with the owner's agreement.
- [x] Every bug found during the milestone is fixed, or deferred by the owner with a backlog item.
- [x] CI passes on `main`, on both platforms, and no test is known to fail now and then.
- [x] `02-architecture.md`, `03-conventions.md`, `04-development.md` and `05-testing.md` describe the app as built, and what stays true of `M03-design.md` is folded into them.
- [x] v0.3.0 is tagged with a GitHub Release note and the Mac's app, the Outcome is filled in, and the roadmap says released. M04's file is written after the owner has tried Arkdo on Windows (decision 10).

# Outcome

Written on 2026-12-20.

## Answer

Yes, on the Mac. The owner can find text, search the folder and open a document by name from the keyboard, and says nothing in scope is missing for daily reading. A folder of 2,000 documents is searched in about 30 ms, where the plan allowed a second.

The milestone was built in two days, so daily reading has had little time to turn up more. The window's place and sharpness were tried only on the Mac's own screen, and none of M03 has been tried by hand on Windows, only by the tests.

## What was built

- **Find:** a bar that floats over the document, with every match highlighted, kept right across live reloads and carried between tabs.
- **Folder search:** the core searches the text as it's read, sends results as it finds them, and keeps them up to date as documents change.
- **Quick Open:** a document by part of its name or path, or one of the recent ones.
- **The Preferences window:** every setting in one page, taking effect at once.
- **The window's size and place,** kept by the core, on both platforms.
- **Smooth scrolling with a mouse wheel** on the Mac.

## What we learned

- **Simulated input misses what real hardware does.** The wheel's glide passed with whole notches and could have jittered forever on a real mouse's fractions of one. The second model's review caught it.
- **Measure the webview before planning around it.** None of WebKit's switches for easing a wheel does anything, which a page of a few lines showed before anything was built on one.
- **The system's own size for a window can't be taken as given.** On the Mac it may count the title bar, so both windows are measured once they're made.
- **Built on one platform, proven on one platform.** Testing on Windows was put off in each task, and became a list of its own.

## Changes to the plan

- **Not in the plan:** smooth wheel scrolling (APP-3.6, PREF-2.7), from T7.
- **In scope and not finished here:**
  - APP-1.4 and APP-1.6 are built, and stay `Partial` until they're tried on Windows and on other screens (decision 7).
  - Windows refusing to move the folders above an open document or folder, from T7's list, is fixed in M04 (decision 8).
  - APP-3.1 and APP-3.4 stay `Partial`, for **Help** and **About Arkdo** in M05.
- **A hardening milestone** comes next, and version one is M05 (decision 8).

## Follow-ups

- **Before M04 is planned:** the owner tries Arkdo on a Windows laptop and an external screen. What they find goes in the backlog's M04 section.
- **M04:** Windows' folder renames, what that testing finds, the hardening pass, and whichever ideas the owner pulls in.
