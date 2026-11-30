# Diagrams

```mermaid
graph TD
    A[Start] --> B{Is it?}
    B -->|Yes| C[OK]
    B -->|No| D[End]
```

Text between diagrams.

```mermaid
sequenceDiagram
    Alice->>Bob: Hello
```

## Every kind

A flowchart, with Markdown strings in its labels.

```mermaid
flowchart LR
    A["`**Bold** and _italic_`"] --> B("`A label
    on two lines`")
    B --> C[(Database)]
    C -.-> D((Circle))
    D ==> E>Flag]
    subgraph Group
        C
        D
    end
```

A sequence diagram.

```mermaid
sequenceDiagram
    autonumber
    participant W as Window
    participant C as Core
    W->>+C: read_document
    C-->>-W: text
    loop Every save
        C->>W: document-changed
    end
    Note over W,C: The core never writes.
```

A class diagram.

```mermaid
classDiagram
    class Document {
        +String path
        +String text
        +load() Promise
    }
    class Window {
        +open(paths)
    }
    Window "1" --> "*" Document : shows
```

A state diagram.

```mermaid
stateDiagram-v2
    [*] --> Reading
    Reading --> Reloading : saved
    Reloading --> Reading
    Reading --> Deleted : deleted
    Deleted --> Reading : back again
    Reading --> [*]
```

An entity relationship diagram.

```mermaid
erDiagram
    FOLDER ||--o{ DOCUMENT : contains
    DOCUMENT ||--o{ IMAGE : names
    DOCUMENT {
        string path
        int size
    }
```

A user journey.

```mermaid
journey
    title Reading a document
    section Open
      Double-click: 5: Reader
      See it rendered: 5: Reader
    section Edit
      Save in an editor: 3: Writer
      See it reload: 5: Reader
```

A Gantt chart.

```mermaid
gantt
    title M01
    dateFormat YYYY-MM-DD
    section Renderer
    Pipeline     :done, a1, 2026-11-01, 7d
    Code and math :done, a2, after a1, 5d
    section Window
    One document :active, b1, after a2, 6d
    Mermaid      :b2, after b1, 4d
```

A pie chart.

```mermaid
pie title Where the time goes
    "Reading" : 70
    "Writing" : 20
    "Waiting" : 10
```

A quadrant chart.

```mermaid
quadrantChart
    title Effort and value
    x-axis Low effort --> High effort
    y-axis Low value --> High value
    quadrant-1 Plan
    quadrant-2 Do now
    quadrant-3 Skip
    quadrant-4 Maybe
    Tabs: [0.6, 0.8]
    Search: [0.7, 0.6]
    Serif font: [0.2, 0.3]
```

A requirement diagram.

```mermaid
requirementDiagram
    requirement viewer {
        id: 1
        text: "The core never writes the user's files."
        risk: low
        verifymethod: inspection
    }
    element core {
        type: crate
    }
    core - satisfies -> viewer
```

A Git graph.

```mermaid
gitGraph
    commit
    branch feature
    checkout feature
    commit
    commit
    checkout main
    merge feature
    commit
```

A C4 diagram.

```mermaid
C4Context
    title Arkdo
    Person(reader, "Reader")
    System(arkdo, "Arkdo", "Shows Markdown")
    System_Ext(editor, "Editor", "Writes Markdown")
    Rel(reader, arkdo, "Reads in")
    Rel(editor, arkdo, "Saves files watched by")
```

A mind map.

```mermaid
mindmap
  root((Arkdo))
    Renderer
      GFM
      Code
      Math
    Window
      Tabs
      Tree
```

A timeline.

```mermaid
timeline
    title Releases
    M01 : v0.1.0 : Daily viewer
    M02 : v1.0.0 : Search and Preferences
    M03 : v1.1.0 : The Mac
```

A Sankey diagram.

```mermaid
sankey-beta
Files,Markdown,80
Files,Images,15
Files,Other,5
Markdown,Rendered,78
Markdown,Plain text,2
```

An XY chart.

```mermaid
xychart-beta
    title "Render time"
    x-axis [5KB, 20KB, 100KB, 350KB]
    y-axis "Milliseconds" 0 --> 600
    bar [10, 20, 150, 500]
    line [10, 20, 150, 500]
```

A block diagram.

```mermaid
block-beta
    columns 3
    Core space Window
    Core --> Window
```

A packet diagram.

```mermaid
packet-beta
    0-15: "Source port"
    16-31: "Destination port"
    32-63: "Sequence number"
```

A Kanban board.

```mermaid
kanban
    todo[To do]
        t6[Tabs]
    doing[Doing]
        t5[Mermaid]
    done[Done]
        t4[One document]
```

An architecture diagram.

```mermaid
architecture-beta
    group app(cloud)[App]
    service core(server)[Core] in app
    service disk(disk)[Disk] in app
    service web(internet)[Webview] in app
    core:R -- L:disk
    web:R -- L:core
```

A radar chart.

```mermaid
radar-beta
    axis Speed, Size, Memory
    curve tauri{90, 85, 80}
    curve electron{60, 30, 40}
```

A treemap.

```mermaid
treemap-beta
"Docs"
    "Requirements": 9
    "Planning": 4
"Code"
    "Renderer": 20
    "App": 30
```

## Errors

A diagram that doesn't parse shows Mermaid's error above its source, and the ones after it still draw.

```mermaid
graph TD
    A --> B -->
```

```mermaid
not a diagram
```

## Safety

Click handlers and scripts do nothing, and HTML in a label is cleaned.

```mermaid
flowchart LR
    A["<b>Bold</b> <img src=x onerror=alert(1)> <script>alert(1)</script>"] --> B[Link]
    click A callback "A tooltip"
    click B "javascript:alert(1)"
```

Nothing in a diagram loads from the web: not an image in a label, nor CSS given in a directive.

```mermaid
%%{init: {"themeCSS": ".node rect { fill: url(https://example.com/tracker.png) }"}}%%
flowchart LR
    A["An image: <img src='https://example.com/tracker.png'>"] --> B
```

An image node from the web can't be drawn, since its image can't be loaded to measure it.

```mermaid
flowchart LR
    A@{ img: "https://example.com/tracker.png", label: "An image", pos: "b", w: 60, h: 60 }
```
