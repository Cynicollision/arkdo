# Trail Map

Plan a hike, download the map, and keep walking when the signal drops.

## How a route is planned

```mermaid
flowchart LR
    A[Pick a start] --> B{Signal?}
    B -- Yes --> C[Ask the route service]
    B -- No --> D[Use the saved map]
    C --> E[Draw the route]
    D --> E
```

> [!TIP]
> Download the map before you leave. A day's walk is about 40 MB.

## What's next

- [x] Save maps for offline use
- [x] Show the height of a climb
- [ ] Warn before the last bus leaves

| Trail | Length | Climb | Time |
|---|--:|--:|--:|
| Lighthouse loop | 6.2 km | 140 m | 1 h 50 |
| Pine ridge | 11.8 km | 620 m | 4 h 10 |
| River walk | 4.0 km | 25 m | 1 h |

## Estimating the time

A walker covers 5 km an hour on the flat, and each 600 m of climb adds an hour:

$$t = \frac{d}{5} + \frac{h}{600}$$

```ts
export function walkingHours(km: number, climb: number): number {
    return km / 5 + climb / 600;
}
```

See [the architecture](design/architecture.md) and [the offline maps guide](guides/offline-maps.md).
