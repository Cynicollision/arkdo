# Diagrams (`DIAG`)

Mermaid diagrams in documents: rendering them, showing their errors, redrawing them live, and looking at a large one up close.

## DIAG-1 Mermaid diagrams render

| ID | Requirement | Status |
|---|---|---|
| DIAG-1.1 | A fenced code block with the language `mermaid` shall render as a diagram, using Mermaid with its default configuration. The version is pinned and updated deliberately, with the credits (APP-6.2). | Planned |
| DIAG-1.2 | Every diagram type that Mermaid supports without extra plugins or layout engines shall render. | Planned |
| DIAG-1.3 | Diagrams shall follow the app's light or dark theme, and redraw when it changes. | Planned |
| DIAG-1.4 | Mermaid shall run in its strict security mode: no click handlers or scripts, and HTML in labels is cleaned. Markdown strings in labels (``A["`**bold** text`"]``) work as Mermaid supports them. | Planned |
| DIAG-1.5 | A diagram shall be centered, and shrunk to fit the document's width when it's wider. It's never enlarged beyond its natural size. | Planned |
| DIAG-1.6 | Diagrams shall never hold up the rest of the document. Its text shows first, and diagrams fill in as they're drawn. | Planned |

## DIAG-2 A diagram that doesn't parse says why

| ID | Requirement | Status |
|---|---|---|
| DIAG-2.1 | A diagram Mermaid can't parse shall show, in its place, Mermaid's error message above the diagram's source. | Planned |
| DIAG-2.2 | One diagram's error shall not affect the others in the document, or the document itself. | Planned |

## DIAG-3 Diagrams redraw when the file is saved

| ID | Requirement | Status |
|---|---|---|
| DIAG-3.1 | When a document is saved, each diagram whose source changed shall be redrawn. Diagrams whose source didn't change aren't redrawn and don't flicker. | Planned |
| DIAG-3.2 | A diagram that changes size above the reader's place shall not move the text being read (VIEW-5.2). | Planned |

## DIAG-4 A diagram can be looked at closely

| ID | Requirement | Status |
|---|---|---|
| DIAG-4.1 | Clicking a diagram's expand button shall open it filling the window, where it can be panned by dragging and zoomed with the wheel, **+** and **−**, and **Fit**. Esc closes it. | Planned |
| DIAG-4.2 | The expanded view shall update if the diagram changes on disk while it's open. | Planned |
| DIAG-4.3 | Right-clicking a diagram shall offer **Copy Source**, which copies its Mermaid text. | Planned |

## Notes

- **What "standard" Mermaid means here.** Diagrams in ```` ```mermaid ```` blocks, as GitHub renders them. GitHub runs a recent Mermaid with its defaults, so Arkdo does the same, and a diagram that works on github.com should work in Arkdo. Mermaid features that need configuration in the document (`%%{init: …}%%` directives) work as far as Mermaid's strict mode allows.
