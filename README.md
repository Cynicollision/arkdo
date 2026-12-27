# Arkdo

Arkdo is a desktop viewer for Markdown on Windows and Mac. Double-click a `.md` file and read it, properly rendered, in a window that opens fast and feels like part of the system.

It's the Markdown viewer that Windows and macOS don't come with, and only a viewer. Keep it beside your editor, or beside the AI that's writing your documents, and each page updates the moment its file is saved.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/arkdo-dark.png">
  <img alt="Arkdo showing a document with a diagram, beside the tree of its folder" src="docs/images/arkdo-light.png">
</picture>

## What it does

- **Renders GitHub-flavored Markdown**, with GitHub as the reference: tables, task lists, alerts, footnotes, math, highlighted code and Mermaid diagrams.
- **Stays current.** A saved file updates on screen without losing your place, and new files appear in the folder's tree.
- **Keeps a folder at hand**, with a tree of its Markdown files, tabs, and pinned tabs for the documents you keep coming back to.
- **Finds things**: in the document, across the folder, or a file by its name. A long document has an outline.
- **Picks up where you left off**, with the same folder and tabs.
- **Follows your system**, in light and dark, with its own menus and shortcuts.

## What it doesn't do

- **Edit, convert or export.** Arkdo never changes your files.
- **Watch you.** There's no telemetry and no account. It goes online only to look for a new version once a day, which you can turn off, and to load a document's web images, if you allow them.
- **Run what's in a document.** Scripts in a document are removed.

## Installing it

Download Arkdo from [the latest release](https://github.com/Cynicollision/arkdo/releases/latest). It's free, and it isn't signed with a paid developer certificate, so each system warns you the first time. The steps below get you past that.

### Windows

For Windows 11, on x64. It should work on Windows 10 too, but isn't tested there.

1. Download the file ending in `-setup.exe` and open it.
2. Windows says it protected your PC. Choose **More info**, then **Run anyway**.
3. Go through the installer. It doesn't need admin rights.

To open Markdown files with Arkdo from now on, right-click a `.md` file in File Explorer, choose **Open with → Choose another app**, pick **Arkdo**, then **Always**.

### Mac

For Macs with Apple silicon, on macOS 15 or later.

1. Download the file ending in `.dmg`, open it, and drag Arkdo to **Applications**.
2. Open Arkdo. macOS says it can't check it. Choose **Done**.
3. In **System Settings → Privacy & Security**, scroll down to the message about Arkdo, choose **Open Anyway**, and confirm.

To open Markdown files with Arkdo from now on, select a `.md` file in Finder, choose **File → Get Info**, pick **Arkdo** under **Open with**, then **Change All…**.

### Updating and uninstalling

Arkdo tells you when there's a new version. Close it (on Mac, quit it with ⌘Q), then download and install the new one the same way. Your settings and tabs are kept, and macOS may ask for step 3 again.

To uninstall it, use **Settings → Apps → Installed apps** on Windows, or drag it from **Applications** to the Trash on Mac.

## Reporting a problem

[Open an issue](https://github.com/Cynicollision/arkdo/issues) with what you did, what you saw, your system, and the version from **About Arkdo**. If a document looks wrong, the piece of Markdown that does it helps most.

## Building it

With Node 24 and Rust installed:

```sh
npm install
npm run dev
```

[Development](docs/04-development.md) has the rest of the setup, the release build and the checks. Arkdo is built with Tauri, Svelte, unified and Mermaid, and [the docs](docs/) say how:

- [Vision](docs/01-vision.md): what Arkdo is for, and what it leaves out
- [Architecture](docs/02-architecture.md): how it's built
- [Conventions](docs/03-conventions.md), [Testing](docs/05-testing.md) and [Releasing](docs/06-releasing.md)
- [Requirements](docs/requirements/README.md): everything it does, in detail
- [Roadmap](docs/planning/roadmap.md) and [backlog](docs/planning/backlog.md): how it got here, and what might come later

## License

[MIT](LICENSE). What Arkdo uses, with its licenses, is in [CREDITS.md](CREDITS.md).
