# Arkdo Requirements

This folder is Arkdo's requirements: what it does and what it's planned to do, as numbered requirements grouped by domain. It's also the feature backlog, since every `Planned` or `Partial` sub-requirement is work still to do. The [roadmap](../planning/roadmap.md) lists the milestones. The current milestone's file in [milestones/](../planning/milestones/) orders the work into tasks by requirement ID and says which milestone builds what.

A domain may end with **Open questions**, each with a **default**: what gets built unless the owner decides otherwise, so work never waits on a question. The owner decides each one at the latest when the milestone task that needs it starts. A decided question becomes a sub-requirement (or a decision in the milestone file, for plan and code choices) and leaves the list.

## Domains

| Prefix | Domain | File |
|---|---|---|
| `APP` | The app as a whole: feeling native, the title and status bar, menus and keys, never freezing, privacy and safety, About and credits, installing and updating, platforms, accessibility | [app.md](app.md) |
| `FILE` | Opening files and folders: double-click, single instance, dialogs, drag and drop, one folder at a time, big folders, watching, reveal | [files.md](files.md) |
| `TREE` | The file tree in the sidebar | [tree.md](tree.md) |
| `TAB` | Tabs, pinned tabs, the tab menu, the window's history | [tabs.md](tabs.md) |
| `VIEW` | The rendered document: Markdown as GitHub renders it, links and images, web images, live reload, select and copy, zoom and width, odd files, the outline | [view.md](view.md) |
| `DIAG` | Mermaid diagrams | [diagrams.md](diagrams.md) |
| `SRCH` | Find in the document, search the folder, Quick Open | [search.md](search.md) |
| `HOME` | Home, recents and sessions | [home.md](home.md) |
| `PREF` | The Preferences window and the settings | [preferences.md](preferences.md) |

## Numbering

| Level | ID format | Example | What it is |
|---|---|---|---|
| Requirement | `DOMAIN-n` | `TAB-2` | An outcome the user needs, in plain language. Says *what and why*, not how. It's the heading of a table. |
| Sub-requirement | `DOMAIN-n.m` | `TAB-2.3` | A specific, testable behavior that supports its requirement. It's a row in that table, with a status. |
| Open question | `DOMAIN-Qn` | `FILE-Q1` | Not decided yet, with a default. Leaves the list once decided, and its number isn't reused. |

- IDs are **stable**. Never renumber. New requirements take the next free number in their domain.
- A removed sub-requirement keeps its ID with status `Retired` and a one-line reason.
- Reference requirements by ID from test names (`VIEW-5.2 keeps the top block in place on reload`), commits, PRs and backlog items.
- Cross-cutting quality requirements (speed, privacy, accessibility) go under `APP`.

## Status

| Status | Meaning |
|---|---|
| `Implemented` | Works as written today. |
| `Partial` | Some of it works. The domain's **Known gaps** says what doesn't. |
| `Planned` | Decided, not built. |
| `Retired` | No longer applies. Kept for reference. |

## Domain files

Each domain file has an introduction, then one table per requirement, then up to four sections: **Known gaps** (once there's code), **Housekeeping**, **Open questions** and **Notes**.

## Writing style

- A sub-requirement is one behavior, phrased "The app shall …" or "The user can …", and specific enough that a test could pass or fail against it.
- Describe behavior, not implementation. Code names belong in Known gaps at most.
- Name menu items and buttons as the app shows them, in bold: **Open Folder…**, **Close Others**.
- Shortcuts are written for Windows (Ctrl). On the Mac each one is ⌘ unless a row says otherwise (APP-3.4).

## Terms

| Term | Meaning |
|---|---|
| Document | A Markdown file (`.md` or `.markdown`) as Arkdo shows it, rendered. |
| Folder | The one folder open in the window (FILE-4), whose Markdown files the tree shows and the app watches. |
| Tab | One open document. A tab's file may be inside the folder or outside it. |
| Pinned tab | A tab kept in its own row above the others, ignored by **Close Others**, **Close All** and **Close Unpinned Tabs** (TAB-2, TAB-3.2). |
| Sidebar | The panel on the left, which holds the tree or, while searching, the search results. |
| Home | The screen shown when nothing is open: recents and the last session (HOME-1). |
| Session | What the window has open: the folder, the tabs and their order, pins, scroll places and the tree's expansion (HOME-3). |
| Recents | The folders and files opened lately, on Home and in **Open Recent** (HOME-2). |
| Web image | An image whose address is on the internet (`http:` or `https:`), as opposed to a file on disk (VIEW-4). |
| Reveal | Opening the system's file manager (File Explorer, Finder) at a file's folder, with the file selected (FILE-7). |
| Live reload | Re-rendering a document when its file changes on disk (VIEW-5). |
