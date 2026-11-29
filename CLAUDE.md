# Arkdo

A desktop Markdown viewer, and only a viewer: double-click a `.md` file and see it rendered as GitHub would, with Mermaid, live reload, tabs with pinning, and a tree of the open folder. It's a Tauri 2 app with a Rust core, a Svelte 5 front end, and a framework-free renderer package (`@arkdo/render`). Windows first, the Mac in M03. Nothing is built yet. M01 is planned, and its first task sets up the repository.

Read the doc that fits the task before starting. The top-level docs are numbered in reading order:

- [docs/01-vision.md](docs/01-vision.md): what Arkdo is and isn't, and the design principles every decision is checked against
- [docs/02-architecture.md](docs/02-architecture.md): layers, repository layout, tech stack, how a document is shown and reloaded, watching, security, storage, platforms
- [docs/requirements/](docs/requirements/README.md): requirements by domain, with stable IDs and each domain's open questions
- [docs/planning/](docs/planning/roadmap.md): the roadmap (one line per milestone), the backlog, and one file per milestone in `milestones/`. The current one is [M01](docs/planning/milestones/M01-daily-viewer.md)

M01's T1 adds `03-conventions.md`, `04-development.md`, `05-testing.md`, `LICENSE` and `CREDITS.md`, and T9 adds `06-releasing.md`. Link each here when it's written.

## Workflow

Where the workflow's pieces live:

- **Backlog**: [docs/planning/backlog.md](docs/planning/backlog.md). Its introduction says what each section is for and how an item is written
- **Milestones**: [docs/planning/milestones/](docs/planning/milestones/). The current one is the earliest that [the roadmap](docs/planning/roadmap.md) marks in progress, or else planned. The roadmap says how a milestone file works
- **Specs**: [docs/requirements/](docs/requirements/README.md), with each domain's open questions, checked against [docs/01-vision.md](docs/01-vision.md)'s principles
- **Checks**: none until M01 T1, which writes them into `04-development.md`: format, lint, type check, renderer tests (Node, Chromium, WebKit), `cargo fmt`, `clippy` and `cargo test`, all from the root. CI runs the same and builds Windows and the Mac
- **Upkeep**: none yet
- **Try it**: none until M01 T1, which writes it into `04-development.md`: the app's dev build on Windows, and the front end in a browser against the fake back end
- **Second review**: anything that decides what a document may load or run (the renderer's sanitizing, the Content Security Policy, the asset protocol's scope, link handling, Mermaid's security level); the Rust core's file reading, folder walk and watcher; anything that stores or migrates settings, recents or sessions; the updater and its signing; and `.github/workflows/`

Rules for every change:

- When behavior changes, update the matching requirement in `docs/requirements/` (its status or wording) in the same PR.
- An open question has a default, which is built unless the owner decides otherwise. The owner decides it at the latest when the task that needs it starts. Once decided, it becomes a requirement (or a decision in the milestone file, for plan and code choices) and leaves the Open questions list.
- Bringing in a third-party library, font or image that ships adds a row to `CREDITS.md` in the same PR, with any notice its licence asks for.
- The Rust core never gets a command that writes, moves or deletes the user's files (APP-5.4).
- Nothing Windows-only: shortcuts, menus, paths and file-open events go through the cross-platform code (vision principle 5), and the Mac build must stay green.
