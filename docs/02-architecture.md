# Architecture

Arkdo is a Tauri 2 desktop app. A small Rust core reads, scans, watches and searches files, and a Svelte 5 front end, running in the system's webview, draws the window and shows documents. Turning Markdown into HTML is the job of a framework-free package, `@arkdo/render`, so it can be tested on its own and reused by a later Android app.

The repository, its checks and CI are built (M01 T1), and so are the renderer (T3), the window showing documents, live, in tabs (T4 to T6), and the open folder with its tree (T7a). The rest of this file is the intended design, which M01's tasks build. When code proves part of it wrong, fix this file in the same PR. Items marked **To confirm** are checked at the start of the task that needs them.

## Layers

```
 Rust core (app/src-tauri)        files: read, scan folder, watch, search folder
   │ commands ▲ │ events            platform: single instance, file-open events,
   │          │ ▼                    reveal in Explorer/Finder, menus, dialogs,
   │                                 settings and session store, updater
   ▼
 Front end (app/src, Svelte 5)    the window: menus' handlers, tabs, tree, Home,
   │ Markdown text                  status bar, find bar, search panel, quick open
   ▼
 Renderer (@arkdo/render)         Markdown → sanitized HTML with source positions,
   │ HTML                           code highlighting, math, front matter, alerts
   ▼
 Document view (front end)        puts the HTML in the page, keeps the scroll place,
                                    runs Mermaid on the diagram blocks, gates web images
```

The Rust core owns everything that touches the file system or the operating system. The front end never reads files except through Tauri commands, and it never renders Markdown except through `@arkdo/render`. A wrong render is always a renderer bug with a fixture to write. A missed change is always a core bug with a Rust test to write.

## Repository layout

npm workspaces, plus one Rust crate inside the app (M01, decision 3). A Cargo workspace at the root holds the crate, so `cargo` runs from the root and builds go to `target/`:

| Folder | Package | What | Depends on |
|---|---|---|---|
| `app/` | `arkdo` | The Svelte 5 front end, built with Vite: the window's UI, state, and the document view | `@arkdo/render`, Mermaid, `@tauri-apps/api` and plugins |
| `app/src/lib/core.ts` | | The front end's typed calls to the core's commands and its events, the only place it calls them | |
| `app/src/lib/window-state.svelte.ts` | | The window's state: its tabs, in order with the pinned ones first, the active one, the closed ones to reopen, what each shows, and the history of what the window showed, each step with its place, for **Back** and **Forward** (TAB-5) | |
| `app/src/lib/TabRows.svelte`, `tabs.ts` | | The pinned row and the tab row, with dragging by pointer events, since the window's file drop takes the webview's own drag and drop on Windows; and naming tabs whose files share a name | |
| `app/src/document/` | | The document view: the render worker, resolving links and images against the document (`addresses.ts`, `images.ts`), patching a reload in place, keeping the reader's place, and drawing diagrams (`diagrams.ts`, in the hidden page `app/diagram.html`) with their expanded view (`DiagramView.svelte`) | morphdom, Mermaid |
| `app/src/lib/folder.svelte.ts`, `tree.ts`, `Sidebar.svelte` | | The open folder: its documents as the core finds them, the tree made from them, which folders are expanded and how its walk is going; and the sidebar that shows it, with its keys, header and draggable edge | |
| `app/src/lib/drop.ts`, `DropOverlay.svelte` | | What dropping what's dragged over the window will do, and the overlay that says so (FILE-3.5) | |
| `app/src/lib/settings.svelte.ts` | | The settings, as the core stores them | |
| `app/src/fake/` | | The fake core, which answers those commands when the front end runs in a browser or a test. The real app's bundle leaves it out | `@tauri-apps/api/mocks` |
| `app/src-tauri/` | `arkdo` (crate) | The Rust core (`document.rs` reads, `watch.rs` watches a document, `folder.rs` walks and watches the open folder, `paths.rs` takes the paths to open, `menu.rs` builds the menus and context menus, `links.rs` opens links and lets images through, `settings.rs` stores the settings) and the Tauri configuration (`tauri.conf.json`: window, file associations, bundling, CSP; `capabilities/`: which commands the window may call) | Tauri 2, `notify`, `ignore`, the dialog and opener plugins |
| `packages/render/` | `@arkdo/render` | Markdown → HTML, and the document's styles (`document.css`). No DOM, no Svelte, no Tauri. Its fixtures are in `fixtures/` | unified (remark, rehype), Shiki, KaTeX |

The front end is plain Svelte with Vite, not SvelteKit. A single window has no routes to manage.

## Tech stack

| Part | Choice | Why |
|---|---|---|
| Shell | Tauri 2 | Small installer (about 10 MB), fast start and low memory, which suit a double-click viewer (vision principle 2). File associations, single instance, dialogs, updater and window state are official plugins or built in. |
| Webview | WebView2 (Chromium) on Windows, WKWebView (Safari's engine) on the Mac | Provided by the system, so nothing to ship. On the Mac the page renders in a different engine, so the renderer's tests also run in WebKit. |
| Front end | Svelte 5, strict TypeScript, Vite | Compiles to small, fast code with no framework runtime to load, which keeps start-up quick. TypeScript stays at 6.0 until the linter and Svelte's checker support 7. |
| Markdown | unified: `remark-parse`, `remark-gfm`, `remark-frontmatter` with `yaml`, `remark-gemoji`, `remark-math`, `remark-rehype`, `rehype-raw`, `rehype-sanitize`, and `github-slugger` for anchors. Alerts, the front matter's table, GFM's tag filter, math, code and the marks described under How a document is shown are the renderer's own small plugins | `rehype-sanitize`'s default schema is GitHub's sanitization, which matches principle 3. Every node keeps its source position, for scroll anchoring now and line numbers later. |
| Code highlighting | Shiki, on its JavaScript regex engine | VS Code's grammars, with GitHub's themes. No WebAssembly, so it runs in a worker. Its regular expressions are ES2018's, since WebKit runs some of the newer `v` ones wrongly. Tokens get classes named after GitHub's (`pl-k`), colored by the `--code-*` tokens in light and dark, so code needs no inline styles. Languages load when a document first uses one. |
| Math | KaTeX, through `hast-util-from-html` | Same syntax as GitHub (`$…$`, `` $`…`$ ``, `$$…$$`, ```` ```math ````). Its HTML looks closest to GitHub's (owner, 2026-11-29), with MathML beside it for screen readers. Parsed without a DOM, so it runs in a worker. |
| Diagrams | Mermaid | The library GitHub uses, with its defaults and `securityLevel: 'strict'`: its `default` theme in light and `dark` in dark, as on GitHub. It lays a diagram out by measuring it in a page, so it runs in a hidden page of the app's own, `app/diagram.html`, made the first time a document has a diagram (see Security). |
| Watching | `notify` with a debouncer | ReadDirectoryChangesW on Windows, FSEvents on the Mac. |
| Folder walk and search | `ignore` crate (ripgrep's walker) | Fast, skips what it's told to before reading it, and ready for `.gitignore` support later. The walk uses it on one thread, which keeps batches in the walk's order. |
| Settings | `settings.rs`, with serde_json | JSON in the app's config folder, versioned, with fields it doesn't know kept. The core's own, rather than `tauri-plugin-store`, since setting an unreadable file aside and keeping a newer version's fields (PREF-3) are written either way, and the plugin would give the window permissions of its own. Recents and the session (T8) are expected to work the same way. |
| Tests | Vitest (in Node, and in Playwright's Chromium and WebKit through its browser mode), `cargo test` | See Testing. |

## How a document is shown

1. The core reads the file off the main thread and decodes it: UTF-8 (a BOM is stripped), or UTF-16 if there's a BOM. Bytes that aren't valid are replaced, and the view says the file isn't UTF-8 (VIEW-7). A read that fails, or on a reload finds the file empty, is tried again for up to a second, since an editor may be mid-save (VIEW-5.5). A file over 1 MB is shown as plain text, not rendered, until the reader asks (VIEW-7.4), and one that fails to render shows its source with the error above it (APP-4.2).
2. The front end hands the text to `@arkdo/render`, which returns sanitized HTML. Every block element carries its source line in a `data-line` attribute. Mermaid blocks come back as placeholders (`div.arkdo-mermaid`) that hold their source. Web images come back with their address in `data-src` rather than `src` (a `<source>`'s in `data-srcset`), and the result says whether there are any. An address counts as the web however a browser would read it, including `https:host` without slashes and `/\host`. An image at a `file:` URL with a host (`file://server/a.png`) loses its address, since loading it would reach that server. Every `id` has GitHub's `user-content-` prefix, so a document's ids can't clobber the page's own names, while links keep GitHub's form (`#heading`, `#fn-1`) and the document view looks for the prefixed id. Windows paths in links and images come back as `file:` URLs and relative ones as written, for the document view to resolve.
3. The document view settles the document's images (`app/src/document/images.ts`) before the HTML reaches the page, so a reload of the same document gives the same HTML. An image on disk is resolved against the document and let through the asset protocol (Security), and one that's missing or isn't an image becomes a placeholder, marked as missing. A web image loads only when VIEW-4 allows it, and is a placeholder otherwise. The HTML is parsed into a `<template>`, whose images never load, and changed there.
4. The document view patches the new HTML into the page with morphdom, changing only what changed: a block equal to its new self is left alone. Then it draws, one at a time, each diagram it hasn't drawn from its source in the theme shown (`app/src/document/diagrams.ts`), so the text never waits for them. Drawings are cached by theme and source, so on a reload only the edited diagrams are drawn again and the rest don't flicker. A drawn diagram keeps its drawing through a patch, taking the new source, until that's drawn in its place, and each drawing is put in keeping the reader's place (step 5).
5. On a reload the view keeps your place (`app/src/document/place.ts`). Before patching, it notes the deepest block at the top of the document area, by its tag, text and `data-line`, and how far it is from the top. After patching, it finds the block with the same tag and text nearest that line, so text added or removed above it doesn't move it, and scrolls it back to the same spot. If the block is gone, it uses the block nearest its old `data-line`. A document read from the very top stays at the top.
6. Only the active tab's document is in the page. Switching tabs notes the place in the one left, the same way, and the tab switched to patches its last HTML in and returns to its place, with its diagrams from the cache. A document that changed while its tab wasn't shown is marked, and read again when it's shown (VIEW-5.4); one that's deleted is marked straight away, so its tab shows it (TAB-1.9).

Rendering runs off the main thread, in a Web Worker, so typing in the find bar or switching tabs never waits on it. `render` is asynchronous, since a code block's language loads the first time a document uses it. The renderer runs in a worker with code and math, and renders the same there as in the page: `app/src/document/render-worker.test.ts` checks both in Chromium and WebKit. A typical document of 5 to 20 KB renders in about 20 ms, but one of 200 to 350 KB takes about half a second, so the document view renders every document in the worker (`app/src/document/render-worker.ts`) rather than choosing by size. The app's Vite build makes it an ES module worker, so code highlighting's languages load in it as they're needed. Any Vite build that bundles the renderer uses `renderAliases` from `@arkdo/render/vite`, which picks the build of one of micromark's libraries that doesn't need `document`. Rendering grows faster than the file above a few hundred KB, which is why a file over 1 MB shows as plain text first (VIEW-7.4, and view.md's Notes).

## Watching and the tree

- **Open folder** (`folder.rs`). `open_folder` starts one recursive watcher on the folder, then walks it on a thread of its own, sending what it finds every 100 ms as `folder-scan` events, so the tree fills in as it goes and the window stays responsive (FILE-5.1). The walk skips `.git`, `.claude` and `node_modules`, folders it can't read, and links and junctions, and keeps only `.md` and `.markdown` files. A folder that's missing or can't be read is refused before anything starts. It stops when **Stop** sets its flag, or after visiting 20,000 folders (FILE-5.4), and its last event says how it ended. The front end numbers each opening, and every event carries the number, so a replaced folder's late events are dropped. It keeps the documents flat, by their names from the folder down, and makes the tree from them (`tree.ts`), so a folder shows only while a document is somewhere inside it (TREE-1.2). Where the system refuses to watch the folder, notify's polling watcher checks it every 2 seconds instead (FILE-6.6). A second watcher, on the folder above it and filtered to its name like a document's, sees the folder itself deleted or put back (FILE-6.5): on Windows a folder being watched can't be deleted until its own watching stops. One that's put back is walked again. Opening another folder, or closing it, stops the walk and both watchers.
- **Open documents.** Each has a watcher on its own folder, not recursive, filtered to the document's name (`watch.rs`). Watching the folder rather than the file catches every way an editor saves: in place, by renaming another file over it, or by deleting it and writing it again. It's dropped when the document closes. Documents inside the open folder keep their own watchers too, so a document's reload never depends on the folder's.
- **Events.** Changes are debounced (100 ms, with `notify-debouncer-full`) and grouped by path before they reach the front end. A change to an open document reports only whether the file is there now, as the `document-changed` event: if it's there, the document reloads; if it's gone, the view keeps what it showed under a banner (FILE-6.3). A delete followed by a create of the same path, which is how many editors save, counts as a change. A change inside the folder is reported by what's at each path now, as the `folder-changed` event: a document there is added, a folder that arrived (created, or moved or renamed in) is walked for its documents, once even if its contents changed too, and a path not there is removed with everything under it. So a rename is one gone and one new (FILE-6.4). The system may report paths through the folder's real path (a link resolved, or another case on Windows and the Mac), so they're matched against both it and the path as opened, and named under the path as opened.

## Security

A document is untrusted input, since the app opens whatever is double-clicked.

- **Sanitize.** `rehype-sanitize` with GitHub's schema strips scripts, event handlers, styles, iframes, forms and `javascript:` links before anything reaches the page. Arkdo's schema (`packages/render/src/schema.ts`) differs from GitHub's in three ways: it keeps the alerts' classes, allows `file:` links and images, and removes `accesskey`. Only the renderer's own marks are added after sanitizing. Mermaid runs with `securityLevel: 'strict'`, which cleans the HTML in labels and turns off click handlers.
- **Content Security Policy** in `tauri.conf.json`: no remote scripts, styles, fonts or frames. Images may come from the app, the asset protocol, `data:` and `https:`, and nothing else may: the core's IPC is the only connection. Web images are additionally held back by the document view until the user allows them (VIEW-4), and an `http:` one is loaded over `https:`. The policy also has `style-src-attr 'unsafe-inline'` for math, since KaTeX sizes and places its output with style attributes. Only the renderer's own output can carry them, because sanitizing removes the document's own styles first. For diagrams it has `style-src-elem 'unsafe-inline'`, since Mermaid puts a `<style>` in each diagram before laying it out (owner, 2026-11-29). Sanitizing removes the document's own `<style>`s, so Mermaid's are the only ones. And it has `frame-src 'self'`, for the diagrams' page. Each task widens the policy only as far as it needs. The dev build has its own policy (`devCsp`), which also allows Vite's inline styles, its hot-reload socket and requests to its own server.
- **Commands are granted, not open.** Each command is listed in `build.rs`, and `capabilities/main.json` grants it to the main window. Of Tauri's own permissions, the window has only listening to events and setting its title: the core builds the menus and pops up the context menus itself, so the window has no menu permissions. The core opens the file dialog itself (`pick_documents`), and opens links and reveals files itself (`open_link`, `reveal_path`), so the window has none of the dialog or opener plugins' permissions, and the opener plugin isn't registered at all. `read_document` reads only files ending in `.md` or `.markdown`.
- **Local files.** Images in a document are loaded through Tauri's asset protocol, whose scope starts empty and is widened at runtime one image file at a time (`allow_images`, with `asset_protocol_scope().allow_file`), only for files a document names as images, and only when the real file, links followed, has an image's extension (owner, 2026-11-29). So images up a folder or at an absolute path show (VIEW-3.6), and a document can't get any other file served. A file let through stays so while the app runs, since the scope can only be narrowed by forbidding a file for good. A document on a network share resolves its images on the same share. Any other `file:` address with a host goes nowhere.
- **Diagrams never reach the web** (DIAG-1.7, owner, 2026-11-29). Mermaid loads images while it lays a diagram out, an image node's to measure it and a label's `<img>` as it measures the label, before Arkdo sees the result. It even puts some of a label's HTML in its page before cleaning it, whose event handlers the policy's `script-src` stops. So it runs in `app/diagram.html`, a hidden page of the app's own whose policy, on top of the app's, allows images only from `data:`. The SVG it hands back is cleaned in the document view (`withoutWebAddresses`): every loading attribute that isn't `#id` or `data:`, every CSS declaration that names an address or an image function, read through the browser's own CSS parser, and every one with an escape in it, since a custom property or a `var()` keeps its escapes as written, are removed, as is every rule without declarations, such as `@property`, whose `initial-value` could name an address. Its own references (`url(#arrowhead)`) and its links stay.
- **Links.** The document view handles every click on a link (`DocumentView.svelte`, `addresses.ts`), the expanded diagram's included (`DiagramView.svelte`): `#heading` scrolls and adds a step to the window's history, a document opens in a new tab or switches to the one that has it (TAB-5.1), another file or a folder is revealed in the file manager, and web and `mailto:` links go to `open_link`, which parses the address again and opens only `http:`, `https:` and `mailto:` in the system's default handler (`tauri-plugin-opener`). Behind that, the core makes the main window itself (`open_main_window`), with a navigation guard that allows only the app's own pages and a new-window handler that refuses every new window, so nothing navigates the app's own webview away from the app.
- **No writing.** The core has no command that writes, moves or deletes the user's files. The app writes only its own settings, recents and session.

## State and storage

| What | Where | Notes |
|---|---|---|
| Settings | `settings.json` in the app config folder | PREF; applied live; versioned. One that can't be read is moved to `settings.unreadable.json`. Holds the zoom, and whether the sidebar shows and its width, too, which aren't in Preferences (VIEW-6.3, TREE-2.6) |
| Recents and session | `session.json` | Recent folders and files (HOME-2); the last session's folder, tabs, pinned tabs, active tab, scroll places and tree expansion (HOME-3) |
| Window size and place | `tauri-plugin-window-state` | |

The front end keeps the window's state (folder, tabs, tree) in one Svelte store per window. Nothing global assumes a single window, so one window per folder can be added later without a rewrite (M01, decision 10).

## Platforms

| | Windows | Mac (M03) |
|---|---|---|
| File opened from Explorer or Finder | Path arrives as a command-line argument. A second launch is caught by `tauri-plugin-single-instance` and its arguments are forwarded to the running app. | Path arrives as an Apple Event, Tauri's `RunEvent::Opened`, both at launch and while running. |
| File associations | `bundle.fileAssociations`. The installer registers Arkdo for Open With. Windows itself asks the user to choose a default. | The same config becomes `CFBundleDocumentTypes` in `Info.plist`. |
| Menus | No menu bar: the system's title bar, and a ☰ button (`MenuButton.svelte`) in the sidebar's header or the status bar that opens the items of **File**, **View** and **Go** as one native menu (APP-3.5). The core builds it (`menu.rs`) and pops it up when the front end asks (`show_context_menu`'s `appMenu`), and sends the chosen item to the front end as a `menu` event. The front end opens it for Alt and F10. The core keeps **Width**, **Theme** and **Show Sidebar**'s checks and the zoom's greyed items in step with the settings itself. Context menus are native too (APP-1.5): the front end asks for one of the core's menus by kind (`show_context_menu`), so a document can't add items to them, and the item chosen comes as a `menu` event too | The system menu bar, **File**, **View** and **Go** built from the same items, with an app menu (About, Settings, Quit), and no ☰ button |
| Shortcuts | Ctrl | ⌘. The front end handles every shortcut from one table (`app/src/lib/shortcuts.ts`), since on Windows the webview takes key presses while it has focus and the menu's accelerators never see them. The menus show the same keys as `CmdOrCtrl` accelerators |
| No windows open | The app quits | The app stays running, as Mac apps do |

## Testing

[05-testing.md](05-testing.md) has the details. The outline:

- **Renderer:** fixtures pair a Markdown file with its expected HTML, and are checked against what GitHub renders for the same file. They run under Vitest in Node, and the document view's behavior runs in Playwright's Chromium and WebKit.
- **Rust core:** `cargo test` for decoding, the walk's pruning and limits, the watcher's event merging, and folder search.
- **Front end:** component tests in a real browser, Chromium and WebKit, against the fake core that stands in for Tauri's commands and events (`@tauri-apps/api/mocks`). The same fake lets the front end run in a plain browser for quick previews.
- **End to end:** a few smoke tests of the built Windows app over WebDriver (`tauri-driver`), such as opening a file and seeing a save show up.

## Builds and releases

GitHub Actions (`.github/workflows/ci.yml`) runs the checks on each PR and builds the app on Windows and the Mac (M01, decision 8). Until the installer task turns bundling on, the build is the app alone, without an installer. Pushing a version tag builds the Windows installer and attaches it to a GitHub Release. The Mac's build is attached only from M03. From M02 the release also publishes the updater's manifest, signed with the updater's own key. That key is free and isn't code signing (APP-7). How to cut a release will be in `06-releasing.md`, written in M01's installer task.
