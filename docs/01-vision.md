# Vision

Arkdo is a desktop viewer for Markdown, and only a viewer. You double-click a `.md` file and see it rendered, Mermaid diagrams included. It updates the moment the file changes on disk. Open a folder to get a tree of its Markdown files and a tab for each document you're reading.

Windows can't render Markdown on its own, and neither can the Mac: Quick Look and TextEdit show the raw text. The usual fallback is a code editor's preview, which is an editor first and a viewer second, and slow to reach for when all you want is to read a document that was just written. Arkdo fills that gap. It's built for one person first, the owner, and published as open source (MIT) on GitHub for anyone who wants it.

## Who it's for

Someone who works with folders full of Markdown documents (specs, plans, READMEs, notes), often written or edited by an AI or in an editor in another window, and who wants to read them rendered right now, beside the editor, without opening the editor's preview.

## Goals

1. **The default app for `.md` files.** Double-click a file and it opens rendered, quickly, in a window that feels like it belongs on the system.
2. **Always current.** A document on screen re-renders when its file is saved, diagrams included, without losing your place. A watched folder's tree shows new Markdown files as they appear.
3. **A folder at a glance.** A tree of the folder's Markdown files, tabs for the documents being read, pinned tabs for the ones you keep coming back to, and search across the whole folder.
4. **Faithful rendering.** A document looks as its writer meant it to, with its tables, alerts, math, highlighted code and Mermaid diagrams (principle 3 says what decides).
5. **Cross-platform.** Windows and the Mac, from one codebase.
6. **Open source and properly credited.** An About window, the MIT license, credits, and the license text of everything that ships, inside the app.

## Non-goals

- Editing of any kind. Arkdo never writes to the user's files.
- Converting, exporting or printing.
- Highlighting, comments or other markup on documents.
- File types other than Markdown, and other dialects of Markdown (MDX, wiki links, Obsidian syntax).
- Accounts, sync, telemetry, or any server of its own.
- A phone app. If one comes later it will be a native Android app, which could reuse the renderer package (see "Later, not never").

## Design principles

Every requirement and design decision is checked against these. When two pull against each other, the earlier one usually wins.

1. **A viewer, rock solid.** It never freezes, never shows a blank page, never loses your place and never touches your files. When something can't be rendered, it says so where the content would be and shows the source. A folder that's far too big is scanned in the background and can be stopped, so it can't lock up the app.
2. **Feels native.** It starts fast and uses the system's fonts, title bar, menus, light and dark mode and keyboard conventions (Ctrl on Windows, ⌘ on the Mac). It acts like the platform's own apps: dialogs, Open With, Reveal in Explorer or Finder.
3. **GitHub is the reference.** When it's unclear how something should render, the answer is "as GitHub renders it". What GitHub can't render, Arkdo doesn't promise to either.
4. **Private.** No telemetry, no analytics. The only network requests are the update check (which can be turned off) and web images the user allows. Nothing in a document can run code.
5. **Built for both from the start.** Windows came first and the owner now reads mostly on the Mac, but nothing in the design is Windows-only or Mac-only. Shortcuts, menus, paths and file-open events go through a cross-platform layer, and every PR's CI builds the Mac app.
6. **Small and focused.** A feature belongs only if it helps with reading Markdown. Settings are few, and each one earns its place.

## What "version 1" means

What's in [requirements/](requirements/README.md): opening, watching, the tree, tabs and pinning, rendering with Mermaid, Home and recents, search across the folder, an outline of a long document, preferences, About and credits, and a Windows installer and a Mac app that say when there's a newer version. It's installed as the owner's default Markdown viewer on Windows and the Mac and published on GitHub Releases.

It was built in five milestones, each one ending in a release: the foundation ([M01](planning/milestones/M01-foundation.md), v0.1.0), then the Mac ([M02](planning/milestones/M02-mac-native.md), v0.2.0), then search and preferences, used as the owner's daily viewer ([M03](planning/milestones/M03-daily-viewer.md), v0.3.0), then the rest of its features and hardening ([M04](planning/milestones/M04-feature-complete.md), v0.4.0), then the Windows installer, word of new versions and the public release on both platforms ([M05](planning/milestones/M05-version-one.md), v1.0.0). After that the project rests: work starts again when the owner finds something wrong, or wants something from the [backlog](planning/backlog.md).

## Later, not never

The design leaves room for these without building them in v1:

- One window per folder, for reading several folders at once.
- Respecting `.gitignore` in the tree.
- Signed installers, and updates that install themselves.
- Line numbers from the source beside the rendered blocks.
- A native Android viewer that reuses the renderer package in a WebView.
