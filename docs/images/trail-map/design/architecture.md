# Architecture

The app draws the map. The route service plans the walk.

```mermaid
sequenceDiagram
    App->>Route service: Start, end and pace
    Route service-->>App: Route
    App->>Map store: Tiles along the route
    Map store-->>App: Tiles
```

## Storage

Maps are kept on the phone until they're deleted.
