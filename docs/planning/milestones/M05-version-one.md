# M05 — Version one

Status: released 2026-12-26 as v1.0.0

# Plan

## Question

Can someone who has never heard of Arkdo find it, understand it, install it on Windows or the Mac and read a document, and can the owner then leave it alone?

"Yes" means:

- The README says what Arkdo is, shows it, and gets a stranger from the download to a document on either system.
- A version tag puts a Windows installer and the Mac's app on GitHub Releases.
- Arkdo says when there's a newer version, and where to get it.
- Nothing is half done: what isn't built is in the backlog, with when to look at it again.

## Scope

In:

- Requirements: APP-1.1 on Windows; APP-6.1's name; APP-7; the rest of APP-3.1 (**Check for Updates…**); APP-8.1; FILE-1.1 on Windows; PREF-2.6.
- The repository's public face: the README, the vision, the descriptions, and GitHub's page.
- Bugs the owner finds in daily reading with v0.4.0.

Out (and where it goes instead):

- Signing, on either system, and updates that install themselves: the backlog's Parked.
- New features. The owner is happy with what Arkdo does (2026-12-24).
- A project page. The README is the page.

## Decisions taken in this plan

From the planning session of 2026-12-24 (owner). Each is cheap to change before its task starts.

1. **The Windows installer is in only because it's simple.** Tauri makes it from a few lines of settings. If T1 turns out to need more than that and its job in the release, stop and ask the owner whether to drop it. v1.0.0 can be released with the Mac's app alone.
2. **Neither app is signed.** The README says what each system warns about and how to go on.
3. **Arkdo says there's a new version, and doesn't install it.** Installing it itself needs a signing key kept for good, since losing it strands every copy installed, a manifest with each release, and trying the restart on both systems.
4. **The installer registers Arkdo for Markdown as Tauri does it.** Where the user has chosen an app for `.md`, that stays. Where nobody has, Windows may take Arkdo, as a Mac may (APP-7.2).
5. **GitHub is the reference for rendering, not what Arkdo is.** Its public pages say so once. The requirements, the renderer and its tests go on naming it wherever it decides something.
6. **The owner's name is in About.** APP-6.1 said it names no one, which was never meant.
7. **After v1.0.0 the project rests.** Work starts again when the owner finds something, or wants something from the backlog.

## How to work on a task

1. Read `CLAUDE.md`, this file, and the task's requirements.
2. Branch `claude/<short-kebab-summary>` from a freshly fetched `origin/main`. One PR per task.
3. Name tests after their requirement IDs.
4. Try what the task changed in the running app on the Mac (`04-development.md`, Try it). Add what only a person can check on Windows to **To try by hand**, below.
5. In the PR: tick the task, add a *Changed while doing it* note under it, update requirement statuses, and correct the docs the change makes wrong.
6. A bug from daily reading comes before the next task.

## Tasks

- [x] **T1 — The Windows installer.** APP-7.1 to APP-7.3, APP-7.5, APP-8.1, FILE-1.1, decisions 1, 2 and 4. A `tauri.windows.conf.json` with the NSIS installer, for the current user, with the file association and the licenses' file (APP-6.2). A Windows job in `release.yml` beside the Mac's, and `06-releasing.md`. CI installs what it built, silently, checks the program, the association and the licenses' file are there, and uninstalls it. *Done when:* a pre-release tag puts the installer and the `.dmg` on GitHub Releases, and the owner installs it on Windows without admin rights, chooses Arkdo for `.md`, and double-clicking a document shows it within a second.
  - *Changed while doing it:*
    - It took one thing beyond settings, which the owner agreed to (2026-12-26): `installer.nsh`, two short hooks that tell File Explorer the app for `.md` changed. Tauri's template doesn't, so Explorer might not offer Arkdo until the next sign-in.
    - The publisher the installer shows was T3's, and is set here, since the installer keeps the folder it installed to under that name. **T3 only adds the author in the package files and About's line.**
    - The installer is compressed with zlib, since NSIS's LZMA is under a license Arkdo doesn't ship (APP-6.2). NSIS, Tauri's plugin for it and that plugin's library are credited, since the uninstaller has them. **Updating Tauri's CLI means looking their versions up again**, which a test asks for.
    - The install test also uninstalls, with and without the settings, and the release runs it on the installer it publishes.
    - `06-releasing.md` has the steps for installing on Windows, SmartScreen's included. **T4 takes the README's from there**, which finishes APP-7.5.
    - The version is 1.0.0-beta.1, the pre-release the owner tried on Windows (2026-12-26): it all worked, uninstalling included.
- [x] **T2 — Saying there's a new version.** APP-7.4, APP-3.1, APP-3.4, APP-3.5, PREF-2.6, decision 3. The main window asks GitHub's API for the latest release, and the Content Security Policy lets it reach that one address and no other. Defaults: the notice is a bar like the others, on Home too; when it last asked and the version dismissed are kept with the settings; and the check on its own says nothing when it fails. **Check for Updates…** is in **Help** on Windows, and in the app menu on the Mac, after **About Arkdo**. *Done when:* tests show an older Arkdo saying there's a newer one, once a day at most, not again once dismissed, and never with the setting off; **Check for Updates…** answers in each case, offline too; and a dev build set to an old version finds the real release.
  - *Changed while doing it:*
    - It also looks while Arkdo runs, once a day has passed (owner, 2026-12-26), since on the Mac Arkdo can go weeks without a launch.
    - A failed check counts as the day's, and a pre-release installed is told of the release it led to, so 1.0.0-beta.1 will say when 1.0.0 is out.
    - What **Check for Updates…** finds, and why it couldn't look, is said in the same bar, which brings a closed window back on the Mac.
- [x] **T3 — The owner's name in About.** APP-6.1, decision 6. A line such as **Made by Sean Normoyle**, and the name as author in `app/package.json` and `Cargo.toml`. The installer already shows it as the publisher (T1). *Done when:* About shows it, and APP-6.1 says so.
  - *Changed while doing it:* Nothing of note. The line is a sentence, **Made by Sean Normoyle.**, as the two above it are.
- [x] **T4 — The repository's public face.** Decisions 2 and 5.
  - **The README**, for someone who has never seen Arkdo: what it is and why, screenshots in light and dark, installing on each system with its warning, what it does and doesn't do, that it renders GitHub-flavored Markdown with GitHub as the reference, building it, and where to report a problem. Not "early work", and no list of milestones.
  - **GitHub said less** in `CLAUDE.md`, `docs/01-vision.md` and `packages/render/package.json`, by decision 5.
  - **GitHub's page:** the description without "renders like GitHub", topics, and the picture shown when it's linked to. The owner approves these before they're changed.
  - **The docs read as a finished project's**, with the roadmap saying that it rests after v1.0.0.

  *Done when:* the owner has read the README as a stranger would and approves it, and its install steps have been followed on both systems.
  - *Changed while doing it:*
    - The owner took the screenshots (2026-12-26), of a made-up project kept in `docs/images/trail-map/`, so they can be taken again.
    - The README has the install steps, and `06-releasing.md` only what goes beyond them.
    - The README says Mac, not the Mac (owner, 2026-12-26). The other docs keep their wording.
    - Following the README's steps on each system is left to **To try by hand**. **Its download link is to the latest release, which has no Windows installer until v1.0.0 is out.**

## To try by hand

- [x] **On Windows:** T1's *Done when*, and uninstalling (2026-12-26, with v1.0.0-beta.1).
- [x] **On Windows:** **Check for Updates…** in ☰'s **Help**, and the notice of a newer version (T2). (2026-12-27, with v1.0.0: the check works. The notice needs a release after it, so it was seen on the Mac only, by a build set to 0.3.0.)
- [x] **On Windows:** the SmartScreen steps as the README has them (T4). (2026-12-27)
- [x] **On the Mac:** the release's `.dmg`, installed by the README's steps. (2026-12-27)

## Definition of done

- [x] Every requirement is `Implemented` or `Retired`, or its Known gap says why it stays `Partial`.
- [x] Every bug found in daily reading is fixed, or deferred by the owner with a backlog item.
- [x] The backlog holds only what could be picked up later, each item with when.
- [x] CI passes on `main`, on both platforms.
- [x] The owner has gone through **To try by hand**.
- [x] v1.0.0 is tagged, with the installer and the Mac's app on its release and a note written for people, not the list of PRs. The Outcome is filled in, and the roadmap says released.

# Outcome

Written on 2026-12-27.

## Answer

Yes, as far as the owner can tell alone. They installed v1.0.0 from the README's steps on Windows and the Mac, and it all worked. Arkdo can be left alone: every requirement is `Implemented` or `Retired`, and what isn't built is in the backlog.

What stands behind it less firmly:

- **No stranger has tried it.** The owner read the README as one would, which isn't the same.
- **The notice of a newer version hasn't been seen on Windows.** The first release after v1.0.0 will show it. Tests cover it, and the Mac found a real release.
- **Nobody has tried** Windows on ARM, or a Windows without WebView2.

## What was built

- **The Windows installer:** for the current user, without admin rights, offering Arkdo for Markdown. CI installs and uninstalls it on every PR.
- **Word of a newer version:** once a day, and from **Check for Updates…**, with a link to download it.
- **The owner's name** in About.
- **The public face:** a README for people new to Arkdo, with screenshots in light and dark, and GitHub's description, topics and link picture.

## What we learned

- **"A few lines of settings" was nearly right.** The installer took one thing more, telling File Explorer that the app for `.md` changed.
- **A second model's review earns its place on small changes too.** T2's found four real faults, one of them that Arkdo could have offered a pre-release.
- **A feature that looks for the next release can't be fully tried on the newest one.** A build set to an old version is the way to see it.
- **What a stranger does can only be tried after publishing,** since the README leads to the latest release. So v1.0.0 was tagged before this outcome was written.

## Changes to the plan

- **Not in the plan:** Arkdo also looks for a new version while it runs (T2), since on the Mac it can go weeks without a launch.
- **Moved:** the installer's publisher was set in T1, not T3.
- **No bugs were reported** from daily reading with v0.4.0, so there was none to fix.

## Follow-ups

- **None planned.** The project rests (decision 7). Work starts again when the owner finds something, or wants something from the backlog.
- **Signing**, on either system, is to be looked at again when people other than the owner start using Arkdo.
