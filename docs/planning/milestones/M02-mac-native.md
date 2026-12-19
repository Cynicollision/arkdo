# M02 — Mac Native

Status: released 2026-12-19 as v0.2.0, a tag with a release note and the Mac's app, unsigned, for the owner (decision 2).

# Plan

## Question

Is Arkdo right on the Mac, enough for the owner to make it their Mac's Markdown viewer?

"Yes" means all of the following hold, on the owner's Mac (Apple silicon, the current macOS):

- Double-clicking a `.md` file in Finder opens it in Arkdo, whether Arkdo is running or not, and Arkdo can be the default for `.md`.
- The menus, shortcuts and window act as a Mac app's do: the app menu, ⌘ keys, staying open with no window, and Reveal in Finder.
- What M01 built works in the built app on the owner's own folders, without freezing, crashing, showing a blank page or losing the reader's place.
- Each Mac finding from M01's reviews is fixed, and everything the owner finds off on the Mac in this milestone is fixed or in the backlog with the owner's agreement.
- A version tag puts the Mac's app on GitHub Releases, and `06-releasing.md` says how.

## Scope

In:

- Requirements: APP-3.4 and APP-8.2; FILE-1.1 and APP-8.1 on the Mac; APP-1.1 and APP-7.1 to APP-7.3 as far as they're the Mac's bundle; and the Mac's side of every requirement M01 built, with FILE-1.4's one tab per file and the known gaps that name the Mac.
- The backlog's Mac findings from M01's reviews (T2), moved here from the backlog's M04 The Mac section, which this file replaced.
- Bundling on for the Mac, the release workflow for its app, and `06-releasing.md` (T4).
- What the owner finds off on the Mac (T5).

Out (and where it goes instead):

- Search, Quick Open, the Preferences window and the window's size, place and scales: M03 Daily viewer. **Settings…** in the app menu comes with the Preferences window, and **About Arkdo** with About in M04.
- The Windows installer and file association, updates, signing and notarizing the Mac's app, the keyboard and screen-reader pass, About and credits, a hardening pass and the public release: M04 Version one, which releases v1.0.0 on both platforms. The backlog's M04 section has what's known.
- Intel Macs and macOS older than the previous release (APP-8.2).
- Everything in the vision's non-goals, and everything in the backlog's Parked and Ideas.

## Decisions taken in this plan

From the replanning session of 2026-12-12 (owner). Each is cheap to change before its task starts.

1. **The Mac comes before the daily viewer.** The owner reads mostly on the Mac, so the Mac is made right first, and the daily viewer's features (M03) are built and checked on the Mac from their first PR, with Windows kept green by CI and checked for what's platform-specific. M01 decision 18 records the new order.
2. **Unsigned, for the owner.** v0.2.0's Mac app isn't signed or notarized, so it has to be allowed in System Settings the first time it opens. `06-releasing.md` says how. Whether to join the Apple Developer Program ($99 a year) and notarize is decided before the public release, in M04.
3. **The Mac's bundle and file association come here,** not with the Windows installer: they're `tauri.conf.json`'s bundle settings and `CFBundleDocumentTypes`, and they let the owner use Arkdo from Finder now. The release workflow starts here with the Mac's app; M04 adds the Windows installer and the updater's manifest to it.
4. **Apple silicon, the current and the previous macOS** (APP-8.2).
5. **Bugs before features** (M01 decision 17, `CLAUDE.md`).

## How to work on a task

1. Read `CLAUDE.md`, this file, `02-architecture.md` and the task's requirements.
2. Branch `claude/<short-kebab-summary>` from a freshly fetched `origin/main`. One PR per task. Split a task (T2a, T2b) before its first PR if it's more than one session.
3. Name tests after their requirement IDs.
4. Try what the task changed in the running app on the Mac (`04-development.md`, Try it), and on Windows where it touches code both share.
5. In the PR: tick the task, add a *Changed while doing it* note under it, update requirement statuses, credit anything third-party in `CREDITS.md`, and correct `02-architecture.md` where the code proved it wrong.
6. Let the owner review and merge before starting the next task.

## Tasks

- [x] **T1 — Menus and keys.** APP-3.4 and the Mac's side of APP-3.1, APP-3.3 and FILE-7.1. The app menu (Arkdo's name, Hide, Hide Others, Show All and Quit, with **Settings…** and **About Arkdo** left for M03 and M04), **File**, **Edit** (Copy and Select All, already there), **View**, **Go** and the Window menu; ⌘ shortcuts throughout, with ⌘[ and ⌘] for Back and Forward; the Mac's own keys for **Next Tab** and **Previous Tab**, since ⌘Tab is the system's (TAB's known gaps); **Reveal in Finder**. *Done when:* every menu item and shortcut in APP-3.1 works on the Mac from the menu bar and the keyboard, none clashes with the system's, and no Windows-only label (Exit, File Explorer) shows.
  - *Changed while doing it:* The owner chose ⌃Tab and ⌃⇧Tab for **Next Tab** and **Previous Tab**, as Safari and Finder have them, with ⌘⇧] and ⌘⇧[ too (APP-3.4, 2026-12-18); they stay in **Go**, as APP-3.1 has them, rather than **Window**, as Safari's are. The app menu has the system's **Services** too, as Mac apps' do, and **Quit Arkdo** is **Exit**'s item, so it saves the session the same way. **Window** has **Minimize**, **Zoom** and **Bring All to Front** and is the system's Window menu, which lists the window. **Close Window** (⌘⇧W) waits for T3, since closing the window still quits. APP-3.4 is `Partial` until **Settings…** (M03) and **About Arkdo** (M04). **T3 must make ⌘Q quit and saving still work once closing the window no longer quits, and add Close Window if it's wanted.**
- [x] **T2 — The Mac's findings.** From M01's reviews and T10e2b. A folder renamed and reported only by its new name leaving its old documents in the tree (`Known::settle` in `folder.rs`); a volume's root under `/Volumes` opening without asking (`is_large` in `paths.rs`, FILE-5.3); a recent folder's case mattering (`same_folder` in `session.rs`); paths split on `\` and compared with case (`OpenDocument`'s name, `Folder.partsOf`, `tabLabels` and `pathKey`, FILE-1.4); and checking that the diagrams window has a process of its own (DIAG-1.8), as T10e2b did on Windows. *Done when:* each is fixed with a test where one can catch it, DIAG-1.8's known gap no longer names the Mac, and CI passes.
  - *Changed while doing it:* The renamed folder was already fixed in M01 T10b3 (PR 27), and its test passes on the Mac, where CI runs the core's tests. `is_large` is in `folder.rs`, not `paths.rs`: it now counts a volume's root as well (`paths::volume_root`) and the Mac's `/Volumes` itself, which holds every volume. `same_folder` is `folder::same_path`. The front end's path helpers take the system (`windows`, `mac`, `linux`) in place of a Windows flag: Windows and the Mac compare without case, and only Windows splits on `\`, in `pathKey`, `namesOf`, `partsKey`, `partsOf`, `tabLabels`, `OpenDocument`'s name and Home's recents. Expanded folders a session saved are keyed again as they come back (`Folder.expandSaved`), so a folder with capitals doesn't collapse once. The fake core's disk is a Windows disk, so installing it has the front end treat paths as Windows' (`assumeSystem`), and the tests run alike on the Mac and on CI's Linux. DIAG-1.8 on the Mac: with the diagrams window busy for 5 seconds, the main window drew 303 frames, its longest 18 ms, so WKWebView gives the diagrams window a process of its own. Different Unicode forms of a name are in the backlog's Inbox.
- [x] **T3 — The app's life.** APP-8.2's conventions. Arkdo stays running with no window open, as Mac apps do; clicking it in the Dock, or opening a file, brings a window back with the session; closing the window no longer quits a second later, and a window opened again saves its session when closed (`ask_to_close` and `finish_closing` in `lib.rs`, from M01's review). *Done when:* closing the window leaves Arkdo in the Dock, clicking it brings the window back as it was, ⌘Q saves the session and quits, and Windows still quits when its window closes.
  - *Changed while doing it:* The window is hidden rather than destroyed and opened again, so it comes back at once with its history, closed tabs, size and place, which a new window would lose; the cost is that it keeps its memory and its watching while it's closed (APP-8.4). The owner chose **Close Window** (⌘⇧W) in **File**, and ⌘W closing the window when no tab is open (TAB-4.1, 2026-12-18). Closing no longer goes through `ask_to_close` on the Mac, so nothing is left waiting to quit. Tauri says a window has left full screen as soon as it starts to, and one hidden then comes back, so `full_screen.rs` listens for the system's own notification, with `objc2` and `block2`, which Tauri brings already. Tried in a bundled app on the Mac: the Dock's reopening, a second launch, ⌘⇧W, ⌘W, ⌘O and ⌘Q, full screen, and a document changed while the window was closed. **T4 must call `show_main_window` for `RunEvent::Opened`, since a file opened from Finder may find the window closed.**
- [x] **T4 — Finder, the bundle and the release.** FILE-1.1 and APP-8.1 on the Mac, APP-1.1 and APP-7.1 to APP-7.3 as far as the Mac's bundle goes, and decisions 2 and 3. Bundling on for the Mac (the `.app` and a `.dmg`), `.md` and `.markdown` as document types, files from Finder through `RunEvent::Opened` at launch and while running, the release workflow building the unsigned app on a version tag and attaching it to a GitHub Release, and `06-releasing.md`, linked from `CLAUDE.md`. *Done when:* a pre-release tag puts the `.dmg` on GitHub Releases; the owner installs it, allows it once, sets Arkdo as the default for `.md` in Finder; and double-clicking a document opens it within a second, with Arkdo closed and with it running.
  - *Changed while doing it:* The Mac's bundle settings are in `tauri.macos.conf.json`, so Windows still builds without an installer, and CI builds the bundle on the Mac. "Unsigned" is an ad-hoc signature, which needs no account, so that macOS offers **Open Anyway** rather than calling the download damaged. `RunEvent::Opened` comes before the window is made when a document starts Arkdo, so it joins the startup paths. Arkdo ranks itself `Alternate` for Markdown, but macOS still makes it the default, where none was ever chosen, once it has opened a document. The dev build got an identifier of its own, since it would hand over to an installed Arkdo and quit, so its session and settings start afresh. Pre-releases can be tagged on a PR's branch, to be tried before merging. Measured in a bundled release build, from the request to the document painted: 0.5 s with Arkdo closed (0.8 s the first time), and 0.1 to 0.2 s with it running, its window open or closed. v0.2.0-beta.1 was tagged on the PR's branch, and the owner installed it, allowed it and opened documents from Finder with it (2026-12-19).
- [x] **T5 — What's still off on the Mac.** The Question. From the start of the milestone the owner reads on the Mac, in the dev build and then the built app, and notes here what's wrong or un-Mac-like, and the renderer's fixtures are looked over by eye in the app against GitHub's rendering. Bugs are fixed as they're found (decision 5); the rest goes to M03's plan or the backlog, with the owner's agreement. *Done when:* the owner says nothing in scope is off on the Mac, and this task's list is empty.
  - *Found so far:* ⌘C didn't copy, since the menu bar had no Edit menu (fixed in PR 36). On the Mac a right-click selects the word under it, as Safari does, which VIEW-6.4's test didn't expect (fixed in PR 35). From the owner's first use of the beta (2026-12-19), both fixed in one PR: with only pinned tabs open, an empty tab row showed under them (TAB-2.2). And a document double-clicked while Arkdo was closed brought the whole last session back around it; it now opens alone, on Windows too, and the last session stays for the next start (HOME-3.3, APP-8.4).
  - *The rendering check (2026-12-19):* all 12 fixtures were compared with github.com in WebKit, light and dark, by eye, by their HTML's structure and by their computed styles. The owner agreed what to fix and what to keep (view.md, Known gaps). Fixed in one PR: front matter has a row per key, its keys in order, its values as written and its addresses as links, and invalid front matter keeps its `---` lines (VIEW-1.6); a document's own HTML loses its classes, so it can't make alerts, math or diagrams, `<pre lang>` is highlighted, and `<mark>` and a list's `type` are kept (VIEW-1.8); an image wider than the document with a height set isn't squashed, and one on its own in HTML is spaced as a paragraph; and nested lists, table cells, footnotes, the error box of a diagram, rules, code in headings, footnote numbers, checkboxes and dark mode's text color are as GitHub has them (VIEW-2.1). All the kinds of diagram matched.
  - *A last check for what's un-Mac-like (2026-12-19):* the code was read against the Mac's conventions and the owner tried what it turned up. Fixed in one PR: a tab, the sidebar's edge or an expanded diagram stuck to the pointer after a ⌃-click; pinching did nothing to a document, and swiping the trackpad didn't go back or forward (APP-3.3); scrolling with two fingers zoomed an expanded diagram rather than moving it (DIAG-4.1); and the bundle said it ran on macOS 10.13, where its colors need 14.5, and now asks for 15 (APP-8.2). The same PR fixes T2's leftover, two Unicode forms of one accented name taken for two files (FILE-1.4). Trying it, the owner found that double-clicking or ⌃-clicking a tab selected its label, fixed there too (VIEW-6.1), and that swiping did nothing because the Mac's **Swipe between pages** was off, which Arkdo follows.

## Definition of done

- [x] Every sub-requirement in scope is `Implemented`, or `Retired` or moved to a later milestone or the backlog, with the reason in its row and in Changes to the plan.
- [x] T5's list is empty: each item fixed, or moved with the owner's agreement.
- [x] Every bug found during the milestone is fixed, or deferred by the owner with a backlog item.
- [x] CI passes on `main`, Windows included, and no test is known to fail now and then.
- [x] `02-architecture.md`, `03-conventions.md`, `04-development.md` and `05-testing.md` describe the app as built, on both platforms, and `06-releasing.md` describes the release.
- [x] v0.2.0 is tagged with its Mac app on GitHub Releases, the Outcome is filled in, the roadmap says released, and M03's file is up to date.

# Outcome

Written on 2026-12-19.

## Answer

Yes. The owner opens documents in it from Finder, and it acts as a Mac app does. A document is on screen about half a second after it's opened with Arkdo closed, and within 0.2 s with it running (T4). The owner found nothing else off in scope, having been a Mac user for about ten days, so T5 also checked the app against the Mac's conventions rather than by feel alone.

Only Apple silicon with macOS 26 has been tried by hand. macOS 15, the oldest the bundle allows, hasn't.

## What was built

- **Menus and keys:** the app, Edit and Window menus, ⌘ shortcuts, and ⌃Tab between tabs.
- **The app's life:** closing the window leaves Arkdo running, and the Dock brings it back as it was.
- **Finder:** Arkdo opens `.md` and `.markdown` files, whether it's running or not, and can be their default.
- **The trackpad:** pinching zooms, and swiping goes back and forward where **Swipe between pages** is on.
- **A release on a tag:** the workflow builds the app and its `.dmg`, unsigned, and puts them on GitHub Releases.
- **Closer to GitHub:** every fixture compared with github.com, and what differed fixed or listed.

## What we learned

- **A Windows-first app misses the Mac's input first.** The menus, keys and Dock were planned and went well. What was left for last was all in the hands: a ⌃-click is the main button pressed with Control held, a pinch is a wheel event with Control held, and a swipe needs the system's own events.
- **WebKit fails quietly.** It ignored `user-select` without its prefix, so tab names could be selected, and nothing said so. A test that does what the user does, in WebKit, catches this.
- **Follow the system's settings, and say so.** Swiping seemed broken to the owner because their Mac had it turned off.
- **A beta helped.** One pre-release, tagged on T4's branch, found two faults on the day the owner installed it.

## Changes to the plan

- **Renamed** from The Mac to Mac Native (owner, 2026-12-19).
- **Not in the plan:** the trackpad, macOS 15 as the oldest, and comparing every fixture with GitHub, all from T5.
- **In scope and not finished here:**
  - **Settings…** comes with the Preferences window in M03 and **About Arkdo** in M04, so APP-3.4 and APP-8.2 stay `Partial`.
  - FILE-1.1, APP-1.1, APP-7.2 and APP-7.5 are done for the Mac, and `Partial` until Windows' installer in M04. The rest of APP-7.1 to APP-7.3, and APP-8.1, are Windows' alone.

## Follow-ups

- **M03:** find, search, Quick Open, Preferences and the window's size and place, built on the Mac first.
- **M04:** VoiceOver and Full Keyboard Access, and whether to sign and notarize the Mac's app.
