# Arkdo

A desktop viewer for Markdown, and only a viewer. Double-click a `.md` file and see it rendered the way GitHub would show it, Mermaid diagrams included, updating the moment the file is saved.

> **Status:** early work. Version 1 is built in five milestones, and the first four are built: the foundation ([M01](docs/planning/milestones/M01-foundation.md)), the Mac ([M02](docs/planning/milestones/M02-mac-native.md)), the daily viewer ([M03](docs/planning/milestones/M03-daily-viewer.md)), and the rest of its features with hardening ([M04](docs/planning/milestones/M04-feature-complete.md)). Arkdo shows documents live in tabs, with a folder's tree, search, an outline, sessions and Home. Its Mac app, for Apple silicon and macOS 15 or later, is on [GitHub Releases](https://github.com/Cynicollision/arkdo/releases), unsigned ([how to install it](docs/06-releasing.md)). Pre-releases of version 1 have a Windows installer too, unsigned. Word of new versions and the public release come next (M05). [The roadmap](docs/planning/roadmap.md) has the rest. What the app will do is in [docs/requirements/](docs/requirements/README.md).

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

Built with Tauri, Svelte, unified and Mermaid. Released under the [MIT license](LICENSE). What it uses, and their licenses, is in [CREDITS.md](CREDITS.md).
