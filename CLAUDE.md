# Arkdo

A desktop Markdown viewer, and only a viewer: double-click a `.md` file and see it rendered, with Mermaid, live reload, tabs with pinning, and a tree of the open folder. It's a Tauri 2 app with a Rust core, a Svelte 5 front end, and a framework-free renderer package (`@arkdo/render`). Built on Windows first; the owner now reads mostly on the Mac, where each feature is built and tried first, with Windows kept working. M01, the foundation, M02, which made it right on the Mac, and M03, which made it the owner's daily viewer, are released. The window shows documents live in tabs, with a folder's tree, find, folder search and Quick Open, brings its session back, and has Home, the recents and Preferences. M04, which finished its features and hardened it, is released too. M05, version 1, which installs it on Windows and says when there's a newer version, is released, and the project rests: work starts again when the owner finds something or wants something from the backlog.

Read the doc that fits the task before starting. The top-level docs are numbered in reading order:

- [docs/01-vision.md](docs/01-vision.md): what Arkdo is and isn't, and the design principles every decision is checked against
- [docs/02-architecture.md](docs/02-architecture.md): layers, repository layout, tech stack, how the window looks, how a document is shown and reloaded, watching, security, storage, platforms
- [docs/03-conventions.md](docs/03-conventions.md): how code is written, beyond what the formatter and linters check
- [docs/04-development.md](docs/04-development.md): setup, running the app and the front end, the checks, and gotchas
- [docs/05-testing.md](docs/05-testing.md): what's tested where, the fake core, and how tests are named
- [docs/06-releasing.md](docs/06-releasing.md): cutting a release, what to know when installing one, and trying a bundle
- [docs/requirements/](docs/requirements/README.md): requirements by domain, with stable IDs and each domain's open questions
- [docs/planning/](docs/planning/roadmap.md): the roadmap (one line per milestone), the backlog, and one file per milestone in `milestones/`. None is being built. [M01](docs/planning/milestones/M01-foundation.md), [M02](docs/planning/milestones/M02-mac-native.md), [M03](docs/planning/milestones/M03-daily-viewer.md), [M04](docs/planning/milestones/M04-feature-complete.md) and [M05](docs/planning/milestones/M05-version-one.md) are closed
- [CREDITS.md](CREDITS.md): everything third-party that ships, with its license notices

## Workflow

Where the workflow's pieces live:

- **Backlog**: [docs/planning/backlog.md](docs/planning/backlog.md). Its introduction says what each section is for and how an item is written
- **Milestones**: [docs/planning/milestones/](docs/planning/milestones/). The current one is the earliest that [the roadmap](docs/planning/roadmap.md) marks in progress, or else planned, and there's none while the project rests. The roadmap says how a milestone file works
- **Specs**: [docs/requirements/](docs/requirements/README.md), with each domain's open questions, checked against [docs/01-vision.md](docs/01-vision.md)'s principles
- **Checks**: `npm run check` from the root, which runs every check in [04-development.md](docs/04-development.md), Checks: format, lint, type check, tests in Node, Chromium and WebKit, `cargo fmt`, `clippy` and `cargo test`. CI runs the same and builds the app on Windows and the Mac, with its bundle there, and tests the built app on Windows
- **Upkeep**: none yet
- **Try it**: [04-development.md](docs/04-development.md), Try it: `npm run dev` for the app's dev build on Windows or the Mac, and `npm run dev:web` for the front end in a browser against the fake core
- **Second review**: anything that decides what a document may load or run (the renderer's sanitizing, the Content Security Policy, the asset protocol's scope, link handling, Mermaid's security level, the diagrams' page and the cleaning of its drawings); the Rust core's file reading, folder walk and watcher; anything that stores or migrates settings, recents or sessions; the check for a newer version; and `.github/workflows/`

Rules for every change:

- Bugs before features: a bug found in what's built, in use, in a review or in a PR's second review, is fixed before the next task starts, unless the owner defers it to the backlog. A test that fails now and then is fixed, not retried.
- When behavior changes, update the matching requirement in `docs/requirements/` (its status or wording) in the same PR.
- An open question has a default, which is built unless the owner decides otherwise. The owner decides it at the latest when the task that needs it starts. Once decided, it becomes a requirement (or a decision in the milestone file, for plan and code choices) and leaves the Open questions list.
- Bringing in a third-party library, font or image that ships adds a row to `CREDITS.md` in the same PR, with any notice its license asks for.
- The Rust core never gets a command that writes, moves or deletes the user's files (APP-5.4).
- Nothing Windows-only: shortcuts, menus, paths and file-open events go through the cross-platform code (vision principle 5), and the Mac build must stay green.
