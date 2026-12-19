# Arkdo

A desktop viewer for Markdown, and only a viewer. Double-click a `.md` file and see it rendered the way GitHub would show it, Mermaid diagrams included, updating the moment the file is saved.

> **Status:** early work. Version 1 is built in four milestones. The first, [M01](docs/planning/milestones/M01-foundation.md), is closing, and the second, [M02](docs/planning/milestones/M02-the-mac.md), makes Arkdo right on the Mac and puts its app on [GitHub Releases](https://github.com/Cynicollision/arkdo/releases), unsigned ([how to install it](docs/06-releasing.md)). So far the window shows documents live in tabs, with a folder's tree, sessions and Home. [The roadmap](docs/planning/roadmap.md) has what comes next. What the app will do is in [docs/requirements/](docs/requirements/README.md).

## What it will do

- **Open what you double-click**, as the default app for `.md` and `.markdown` files, in one window that starts fast.
- **Render like GitHub**: tables, task lists, alerts, footnotes, math, highlighted code and Mermaid diagrams.
- **Stay current**: a saved file re-renders without losing your place, and a watched folder shows new documents as they appear.
- **Keep a folder at hand**: a tree of its Markdown files, tabs for the documents you're reading, pinned tabs in a row of their own, and search across the whole folder.
- **Pick up where you left off**, or start at Home with your recent folders and files.
- **Stay private**: no telemetry, nothing in a document can run code, and web images load only if you allow them.

For Windows and the Mac.

## Docs

1. [Vision](docs/01-vision.md): goals, non-goals and design principles
2. [Architecture](docs/02-architecture.md): how it's built
3. [Conventions](docs/03-conventions.md): how the code is written
4. [Development](docs/04-development.md): setting up, running it and the checks
5. [Testing](docs/05-testing.md): what's tested where
6. [Releasing](docs/06-releasing.md): cutting a release, and installing one

Then, as needed:

- [Requirements](docs/requirements/README.md): what the app does, by domain, with stable IDs
- [Roadmap](docs/planning/roadmap.md): the milestones, one line each
- [Backlog](docs/planning/backlog.md): everything outside the current milestone

Built with Tauri, Svelte, unified and Mermaid. Released under the [MIT licence](LICENSE). What it uses, and their licences, is in [CREDITS.md](CREDITS.md).
