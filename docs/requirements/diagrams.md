# Diagrams (`DIAG`)

Mermaid diagrams in documents: rendering them, showing their errors, redrawing them live, and looking at a large one up close.

## DIAG-1 Mermaid diagrams render

| ID | Requirement | Status |
|---|---|---|
| DIAG-1.1 | A fenced code block with the language `mermaid` shall render as a diagram, using Mermaid with its default configuration. The version is pinned and updated deliberately, with the credits (APP-6.2). | Partial |
| DIAG-1.2 | Every diagram type that Mermaid supports without extra plugins or layout engines shall render. | Implemented |
| DIAG-1.3 | Diagrams shall follow the app's light or dark theme, and redraw when it changes. | Implemented |
| DIAG-1.4 | Mermaid shall run in its strict security mode: no click handlers or scripts, and HTML in labels is cleaned. Markdown strings in labels (``A["`**bold** text`"]``) work as Mermaid supports them. | Implemented |
| DIAG-1.5 | A diagram shall be centered, and shrunk to fit the document's width when it's wider. It's never enlarged beyond its natural size, and never scrolls sideways: the expanded view (DIAG-4.1) is for reading a large one up close (owner, 2026-11-29). | Implemented |
| DIAG-1.6 | Diagrams shall never hold up the rest of the document. Its text shows first, and diagrams fill in as they're drawn. | Implemented |
| DIAG-1.7 | Nothing in a diagram shall load from the web, while it's drawn or once it's shown: not an image in a label, an image node, nor an address in CSS a directive gives, whatever the web images setting (VIEW-4) (owner, 2026-11-29). | Implemented |
| DIAG-1.8 | Drawing a diagram shall never freeze the window, however heavy the diagram. A diagram that takes longer than 10 seconds to draw, or whose drawing can't start within 10 seconds, shall show why in its place, above its source (DIAG-2.1), while the rest are drawn, and be tried again on the next reload (owner, 2026-12-06). | Implemented |

## DIAG-2 A diagram that doesn't parse says why

| ID | Requirement | Status |
|---|---|---|
| DIAG-2.1 | A diagram Mermaid can't parse shall show, in its place, Mermaid's error message above the diagram's source. | Implemented |
| DIAG-2.2 | One diagram's error shall not affect the others in the document, or the document itself. | Implemented |

## DIAG-3 Diagrams redraw when the file is saved

| ID | Requirement | Status |
|---|---|---|
| DIAG-3.1 | When a document is saved, each diagram whose source changed shall be redrawn. Diagrams whose source didn't change aren't redrawn and don't flicker. | Partial |
| DIAG-3.2 | A diagram that changes size above the reader's place shall not move the text being read (VIEW-5.2). | Implemented |

## DIAG-4 A diagram can be looked at closely

| ID | Requirement | Status |
|---|---|---|
| DIAG-4.1 | Clicking a diagram's expand button shall open it filling the window, where it can be panned by dragging and zoomed with the wheel, by pinching the trackpad, and with **+**, **−** and **Fit**. On the Mac, scrolling pans it, and ⌘ + wheel zooms it. The arrow keys pan it, and Tab stays in it. Esc closes it. | Implemented |
| DIAG-4.2 | The expanded view shall update if the diagram changes on disk while it's open. | Implemented |
| DIAG-4.3 | Right-clicking a diagram shall offer **Copy Source**, which copies its Mermaid text. | Implemented |

## Known gaps

- **An image node from the web can't be drawn** (`A@{ img: "https://…" }`). Mermaid loads the image to measure it, which DIAG-1.7 forbids, so the diagram shows Mermaid's error, **The source image cannot be decoded.**, above its source. An image in a label is left out, and the rest of the diagram draws.
- **Mermaid's line numbers in an error count from its own start,** which can be a few lines after the block's first line, as on GitHub.
- **Two drawings can share ids** (DIAG-1.1), after one ran out of time or when the same diagram is there twice, so one shows in the other's colors, or in Windows' webview without its arrowheads. M04's T11 fixes this and the next.
- **A diagram added inside a list or a `<details>`** has the ones after it there show each other's drawings until it's drawn (DIAG-3.1).

## Notes

- **Mermaid is 12.4.0,** pinned exactly in `app/package.json`.

- **What "standard" Mermaid means here.** Diagrams in ```` ```mermaid ```` blocks, as GitHub renders them. GitHub runs a recent Mermaid with its defaults, so Arkdo does the same, and a diagram that works on github.com should work in Arkdo. Mermaid features that need configuration in the document (`%%{init: …}%%` directives) work as far as Mermaid's strict mode allows.
