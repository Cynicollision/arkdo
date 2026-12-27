# Roadmap

The milestones, one line each. Each milestone ends in a release (M01 is v0.1.0), and version 1 is the release that finishes M05. Releases before version 1 are a tag and a GitHub Release note; from M02 they carry the Mac's app, unsigned, and from version 1's pre-releases a Windows installer too.

**The project rests.** Version 1 is out, and no milestone follows M05. Work starts again when the owner finds something wrong, or wants something from the [backlog](backlog.md), and a new milestone is planned only if there's enough of it.

| Milestone | Release | What it adds | Status |
|---|---|---|---|
| [M01 Foundation](milestones/M01-foundation.md) | v0.1.0 | The repository and CI; the renderer and Mermaid; one document, live; tabs and pinning; the folder and its tree; Home, recents and sessions; fresh-eyes reviews of every area and their fixes | Released 2026-12-19 |
| [M02 Mac Native](milestones/M02-mac-native.md) | v0.2.0 | The Mac's menus, keys, trackpad and life; opening from Finder; the Mac's findings from M01's reviews; the Mac's app bundled and released, unsigned, for the owner | Released 2026-12-19 |
| [M03 Daily viewer](milestones/M03-daily-viewer.md) | v0.3.0 | Find, folder search and Quick Open; the Preferences window; the window's size, place and scales; whatever else the owner needs to read in Arkdo daily, mostly on the Mac | Released 2026-12-20 |
| [M04 Feature complete](milestones/M04-feature-complete.md) | v0.4.0 | Tabs that say they're outside the folder; Windows' folder renames; About, the licenses inside the app, and the Help menu; an outline of the document; the keyboard and screen-reader pass; tests of the built app; fresh-eyes reviews and their fixes | Released 2026-12-24 |
| [M05 Version one](milestones/M05-version-one.md) | v1.0.0 | The Windows installer and file association; saying when there's a newer version; the owner's name in About; the README and the repository made for strangers; the public release on both platforms, unsigned | Released 2026-12-26 |

Each milestone being built has a file in [milestones/](milestones/), numbered in order (`M02-mac-native.md`) and named by milestone, not version. It holds the plan, the tasks and what was learned building it. A milestone's file is written in a planning session, before its first task. Until then, anything known about it is a section in [backlog.md](backlog.md).

## How a milestone file works

- **The plan half is living** while the milestone is built. Tasks are ticked, and each PR adds a *Changed while doing it* note under its task. **The outcome half is written once**, when the milestone closes. After that the file is a dated record and isn't edited again.
- **It holds the plan, not the spec.** What the app does is in [requirements/](../requirements/README.md), with each sub-requirement's status. How a part is built is in [02-architecture.md](../02-architecture.md), or in a design doc beside the milestone file (`M03-design.md`) while that part is being worked out. When it ships, what stays true is folded into `02-architecture.md` and the design doc is deleted. The milestone file says what to build in what order, why, and how it went.
- **Only the current milestone has a full plan.** Later ones are a line in the table above (and a section in the backlog, once anything is known about them) until a planning session writes their file.

## Skeleton

```markdown
# MNN — Title

Status: planned | in progress | released YYYY-MM-DD as vX.Y.0

# Plan

## Question

The one question the milestone answers, and what "yes" means, in checks a person could run.

## Scope

In: ... Out (and where it goes instead): ...

## Decisions taken in this plan

Numbered, each cheap to change before its task starts.

## How to work on a task

## Tasks

- [ ] **T1 — Name.** Requirements, what to build. *Done when:* an observable check.

## Definition of done

- [ ] Checks that, together, answer the question.

# Outcome

## Answer
## What was built
## What we learned
## Changes to the plan
## Follow-ups
```
