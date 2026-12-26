# Credits

Arkdo is built on the work of others. This file lists every third-party library, font and image that ships in the app, and it gains a row in the PR that brings one in. Tools that only build or test the app (Vite, TypeScript, Vitest and so on) don't ship, so they aren't listed. The few lines of its own that Vite leaves in what it builds are credited in the app's text file, below.

The libraries below are the ones Arkdo uses directly. Each brings in libraries of its own. The app carries a text file with all of them and their licenses, `THIRD-PARTY-LICENSES.txt`, written from the dependencies when it's built, and its **Credits and Licenses** opens this page. The file is in `Arkdo.app/Contents/Resources` on the Mac, and beside `arkdo.exe` on Windows.

## What ships

| Name | Version | License | Source | What it does in Arkdo |
|---|---|---|---|---|
| Tauri (`tauri` crate) | 2.13.0 | MIT or Apache-2.0, used under MIT | https://github.com/tauri-apps/tauri | The app's shell: the window, the webview, commands and events |
| wry | 0.58.2 | MIT or Apache-2.0, used under MIT | https://github.com/tauri-apps/wry | Tauri's webview layer, over WebView2 and WKWebView |
| tao | 0.38.0 | Apache-2.0 | https://github.com/tauri-apps/tao | Tauri's windowing layer |
| `@tauri-apps/api` | 2.13.0 | Apache-2.0 or MIT, used under MIT | https://github.com/tauri-apps/tauri | The front end's calls into the core |
| Svelte | 5.59.2 | MIT | https://github.com/sveltejs/svelte | The front end's components |
| serde | 1.0.229 | MIT or Apache-2.0, used under MIT | https://github.com/serde-rs/serde | Turning the core's answers into JSON |
| unified | 11.0.5 | MIT | https://github.com/unifiedjs/unified | Runs the renderer's pipeline, from Markdown to HTML |
| remark-parse | 11.0.0 | MIT | https://github.com/remarkjs/remark | Parses Markdown (CommonMark) |
| remark-gfm | 4.0.1 | MIT | https://github.com/remarkjs/remark-gfm | GitHub Flavored Markdown: tables, task lists, strikethrough, autolinks, footnotes |
| remark-frontmatter | 5.0.0 | MIT | https://github.com/remarkjs/remark-frontmatter | Finds a document's YAML front matter |
| remark-gemoji | 8.0.0 | MIT | https://github.com/remarkjs/remark-gemoji | Emoji shortcodes, with GitHub's list of them (gemoji) |
| remark-rehype | 11.1.2 | MIT | https://github.com/remarkjs/remark-rehype | Turns Markdown into HTML |
| rehype-raw | 7.0.0 | MIT | https://github.com/rehypejs/rehype-raw | Parses the HTML in a document |
| rehype-sanitize | 6.0.0 | MIT | https://github.com/rehypejs/rehype-sanitize | Removes what GitHub wouldn't allow from a document's HTML |
| hast-util-sanitize | 5.0.2 | MIT | https://github.com/syntax-tree/hast-util-sanitize | GitHub's sanitizing rules, which Arkdo's build on |
| rehype-stringify | 10.0.1 | MIT | https://github.com/rehypejs/rehype-stringify | Writes the rendered HTML |
| unist-util-visit | 5.2.0 | MIT | https://github.com/syntax-tree/unist-util-visit | Walks the document's tree in the renderer's own steps |
| mdast-util-to-string | 4.0.0 | MIT | https://github.com/syntax-tree/mdast-util-to-string | A heading's text, for its anchor |
| hast-util-to-string | 3.0.1 | MIT | https://github.com/syntax-tree/hast-util-to-string | An HTML heading's text, for its anchor |
| vfile | 6.0.3 | MIT | https://github.com/vfile/vfile | Carries a document through the pipeline |
| github-slugger | 2.0.0 | ISC | https://github.com/Flet/github-slugger | Headings' anchor ids, as GitHub makes them |
| yaml | 2.9.1 | ISC | https://github.com/eemeli/yaml | Reads front matter, to show it as a table |
| Shiki (`shiki`, with `@shikijs/core`, `@shikijs/themes`, `@shikijs/langs` and `@shikijs/engine-javascript`) | 4.6.0 | MIT | https://github.com/shikijs/shiki | Highlights code blocks, with VS Code's grammars and GitHub's themes. Each grammar keeps its own license, and those whose license can't be carried are left out |
| oniguruma-to-es | 4.3.6 | MIT | https://github.com/slevithan/oniguruma-to-es | Runs the grammars' regular expressions in JavaScript, for Shiki |
| KaTeX, with its fonts | 0.19.1 | MIT | https://github.com/KaTeX/KaTeX | Renders math |
| remark-math | 6.0.0 | MIT | https://github.com/remarkjs/remark-math | Finds math in Markdown |
| mdast-util-math | 3.0.0 | MIT | https://github.com/syntax-tree/mdast-util-math | Math's place in the document's tree |
| mdast-util-gfm-autolink-literal | 2.1.2 | MIT | https://github.com/syntax-tree/mdast-util-gfm-autolink-literal | Makes web and email addresses in front matter links |
| hast-util-from-html | 2.1.0 | MIT | https://github.com/syntax-tree/hast-util-from-html | Reads KaTeX's output without a DOM |
| decode-named-character-reference | 1.3.0 | MIT | https://github.com/wooorm/decode-named-character-reference | Decodes HTML entities in Markdown, without a DOM |
| Octicons | 19.43.0 | MIT | https://github.com/primer/octicons | Icons: the alerts' icons in documents, and the interface's, such as the bars' |
| Mermaid | 12.4.0 | MIT | https://github.com/mermaid-js/mermaid | Draws diagrams. It brings its own libraries for layout and drawing, such as d3, dagre, cytoscape and DOMPurify |
| morphdom | 2.7.8 | MIT | https://github.com/patrick-steele-idem/morphdom | Puts a reloaded document into the page, changing only what changed |
| notify | 9.0.0 | CC0-1.0 | https://github.com/notify-rs/notify | Watches open documents and the open folder for changes |
| ignore | 0.4.35 | Unlicense or MIT, used under MIT | https://github.com/BurntSushi/ripgrep | Walks the open folder for its documents |
| pulldown-cmark | 0.13.6 | MIT | https://github.com/pulldown-cmark/pulldown-cmark | Reads documents' text for the folder's search |
| regex | 1.13.2 | MIT or Apache-2.0, used under MIT | https://github.com/rust-lang/regex | Finds what's searched for in the folder |
| notify-debouncer-full | 0.8.0 | MIT or Apache-2.0, used under MIT | https://github.com/notify-rs/notify | Gathers a save's file system events into one change |
| `tauri-plugin-dialog` | 2.8.4 | Apache-2.0 or MIT, used under MIT | https://github.com/tauri-apps/plugins-workspace | The system's file and folder dialogs, for **Open File…** and **Open Folder…**, and the questions before opening a folder |
| rfd | 0.17.2 | MIT | https://github.com/PolyMeilex/rfd | The dialog plugin's file dialogs |
| `tauri-plugin-opener` | 2.7.3 | Apache-2.0 or MIT, used under MIT | https://github.com/tauri-apps/plugins-workspace | Opens web and mail links in the system's apps, and shows a linked file in the file manager |
| `tauri-plugin-single-instance` | 2.5.5 | Apache-2.0 or MIT, used under MIT | https://github.com/tauri-apps/plugins-workspace | Keeps Arkdo to one running copy, which opens what a second launch was given |
| open | 5.4.5 | MIT | https://github.com/Byron/open-rs | The opener plugin's way of handing a link to the system |
| objc2, objc2-app-kit, objc2-core-graphics, objc2-foundation and block2 | 0.6.5, 0.3.2, 0.3.2, 0.3.2 and 0.6.2 | MIT (objc2-app-kit and objc2-core-graphics are Zlib, Apache-2.0 or MIT, used under MIT) | https://github.com/madsmtm/objc2 | The Mac's app only: hearing when the window has left full screen, and of swipes on the trackpad, easing the mouse wheel, and comparing accented file names |
| windows-sys | 0.61.2 | MIT or Apache-2.0, used under MIT | https://github.com/microsoft/windows-rs | Calls Windows for the locks that let the folders above a watched one be renamed, and to read the text size set there |
| Microsoft's WebView2 loader | Not given | BSD-3-Clause | https://www.nuget.org/packages/Microsoft.Web.WebView2 | Windows' app only: finds the system's WebView2. It comes with `webview2-com-sys`, which wry uses |
| NSIS | 3.13 | Zlib | https://github.com/kichik/nsis | Windows only: the installer, and the uninstaller it leaves |
| `nsis_tauri_utils` | 0.6.1 | MIT or Apache-2.0, used under MIT | https://github.com/tauri-apps/nsis-tauri-utils | Windows only: Tauri's plugin for the installer, which compares versions and starts Arkdo |
| serde_json | 1.0.154 | MIT or Apache-2.0, used under MIT | https://github.com/serde-rs/json | Reads and writes the settings and session files |

The app's icon was drawn for Arkdo, and is under Arkdo's MIT license.

## Notices

### MIT

Tauri, wry, `@tauri-apps/api`, `tauri-plugin-dialog`, `tauri-plugin-opener`, `tauri-plugin-single-instance`, `nsis_tauri_utils`, open, Svelte, serde, serde_json, Octicons, Mermaid, morphdom, notify-debouncer-full, windows-sys, ignore, rfd, objc2 and its crates, Shiki, oniguruma-to-es, KaTeX, and unified with the remark, rehype and syntax-tree libraries above, are used under the MIT license, with these copyright notices:

- Tauri, `@tauri-apps/api`, `tauri-plugin-dialog`, `tauri-plugin-opener` and `tauri-plugin-single-instance`: Copyright (c) 2017 - Present Tauri Apps Contributors
- wry: Copyright (c) 2020-2023 Ngo Iok Ui & Tauri Programme within The Commons Conservancy
- `nsis_tauri_utils`: Copyright (c) 2019 - 2022 Tauri Programme within The Commons Conservancy
- Svelte: Copyright (c) 2016-2026 Svelte Contributors
- serde and serde_json: the serde authors (their license files name no holder)
- open: Copyright (c) 2015 Sebastian Thiel
- Octicons: Copyright (c) 2026 GitHub Inc.
- Mermaid: Copyright (c) 2014 - 2022 Knut Sveidqvist
- morphdom: Copyright (c) Patrick Steele-Idem
- notify-debouncer-full: Copyright (c) 2023 Notify Contributors
- ignore: Copyright (c) 2015 Andrew Gallant
- pulldown-cmark: Copyright 2015 Google Inc. All rights reserved.
- regex: Copyright (c) 2014 The Rust Project Developers
- rfd: Copyright (c) 2022 Bartłomiej Maryńczak
- objc2, objc2-app-kit, objc2-core-graphics, objc2-foundation and block2: Mads Marquart and the objc2 contributors (Copyright 2026 Mads Marquart, in their repository, since the crates carry no license file)
- windows-sys: Copyright (c) Microsoft Corporation
- Shiki and its packages: Copyright (c) 2021 Pine Wu, Copyright (c) 2023 Anthony Fu
- oniguruma-to-es: Copyright (c) 2024-2026 Steven Levithan
- KaTeX and its fonts: Copyright (c) 2013-2020 Khan Academy and other contributors
- remark-math: Junyoung Choi (its package names no copyright line)
- unified, remark-parse, remark-gfm, remark-frontmatter, remark-gemoji (and gemoji), remark-rehype, rehype-raw, rehype-sanitize, hast-util-sanitize, rehype-stringify, unist-util-visit, mdast-util-to-string, hast-util-to-string, vfile, mdast-util-math, mdast-util-gfm-autolink-literal, hast-util-from-html and decode-named-character-reference: Copyright (c) Titus Wormer

The license's text, the same for each:

```
Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Apache-2.0

tao is used under the Apache License, Version 2.0, whose full text is at https://www.apache.org/licenses/LICENSE-2.0. It has no NOTICE file. The text file in the app has the license's full text.

### Zlib

NSIS is used under the zlib/libpng license, whose full text is in the text file in the app. Copyright (C) 1999-2026 Contributors.

### BSD-3-Clause

Microsoft's WebView2 loader is used under this license:

```
Copyright (C) Microsoft Corporation. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

   * Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.
   * Redistributions in binary form must reproduce the above
copyright notice, this list of conditions and the following disclaimer
in the documentation and/or other materials provided with the
distribution.
   * The name of Microsoft Corporation, or the names of its contributors
may not be used to endorse or promote products derived from this
software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### ISC

github-slugger and yaml are used under the ISC license, with these copyright notices:

- github-slugger: Copyright (c) 2015, Dan Flettre
- yaml: Copyright Eemeli Aro

The license's text, the same for each:

```
Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

### CC0-1.0

notify is dedicated to the public domain under Creative Commons CC0 1.0 Universal, which asks for no notice.
