# M03 design

How M03's new parts look and behave, from the design pass (T1), which the owner approved in light and dark on 2026-12-19. [M03-daily-viewer.md](M03-daily-viewer.md) has the plan, and the requirements say what each part does. When a part ships, what stays true here is folded into [02-architecture.md](../../02-architecture.md), How the window looks, and this file is deleted when the milestone closes.

Everything uses the tokens in `app/src/theme.css` and the controls the app already has, unless this says otherwise.

## Match colors and the find bar (T2)

Built, and described in [02-architecture.md](../../02-architecture.md), How the window looks and How a document is shown. The search results use the same match colors.

## The search panel (T3)

Built, and described in [02-architecture.md](../../02-architecture.md), How the window looks and Searching the folder.

## Quick Open (T4)

Built, and described in [02-architecture.md](../../02-architecture.md), How the window looks.

## The Preferences window (T5)

Built, and described in [02-architecture.md](../../02-architecture.md), How the window looks and Security.

## The menus

- **The Mac:** **Settings…** (⌘,) starts the app menu, until **About Arkdo** comes before it in M05. **Edit** gets **Find…** (⌘F), **Find Next** (⌘G), **Find Previous** (⇧⌘G) and, after a line, **Search Folder…** (⇧⌘F), since Edit is where Mac apps keep Find. **Go** gets **Quick Open…** (⌘P), in a group of its own after **Forward**.
- **Windows' ☰:** **Find…**, **Search Folder…** and **Quick Open…** are a group after **Open Recent**, and **Preferences…** is just before **Exit**. **Find Next** and **Find Previous** are left out: they're on the find bar and on F3, and the menu is already 24 items, close to the height of a 1080p laptop's screen at 150%.
- **On the Mac, Match Case and Whole Word** are ⌥⌘C and ⌥⌘W, since ⌥C and ⌥W type ç and ∑.
