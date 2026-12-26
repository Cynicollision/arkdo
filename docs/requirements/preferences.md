# Preferences (`PREF`)

The Preferences window and the settings it gathers. Each setting's behavior is specified in its own domain. This file lists them and says how settings behave as a whole. Some settings can also be changed where they're used (the View menu, Home, the web images bar).

## PREF-1 Settings are in one place

| ID | Requirement | Status |
|---|---|---|
| PREF-1.1 | **File → Preferences…** (Ctrl+,) shall open the Preferences window. On the Mac it's **Arkdo → Settings…** (APP-3.4). Opening it again shall bring it to the front. Esc, and Ctrl+W or ⌘W, close it, and on Windows it closes with the main window. | Implemented |
| PREF-1.2 | A change shall take effect as soon as it's made and be saved, with no OK or Cancel. | Implemented |
| PREF-1.3 | **Restore Defaults** shall set every setting back to its default, after asking. The zoom and the sidebar aren't settings (Notes), so they stay as they are. | Implemented |

## PREF-2 The settings

| ID | Requirement | Status |
|---|---|---|
| PREF-2.1 | **Reopen last session at startup**: on (the default) or off (HOME-3.2, HOME-1.5). | Implemented |
| PREF-2.2 | **Document width**: **Full**, or **Document** at 50% to 90% (VIEW-2.2). | Implemented |
| PREF-2.3 | **Theme**: **System** (the default), **Light** or **Dark** (APP-1.3). | Implemented |
| PREF-2.4 | **Document font**: **Sans-serif** (the default) or **Serif**, for body text and headings (VIEW-2.1). | Implemented |
| PREF-2.5 | **Web images**: **Ask** (the default), **Always load** or **Never load** (VIEW-4). | Implemented |
| PREF-2.6 | **Check for updates automatically**: on (the default) or off (APP-7.4). | Implemented |
| PREF-2.7 | On the Mac, **Smooth scrolling with a mouse wheel**: on (the default) or off (APP-3.6). Windows has no such setting. | Implemented |

## PREF-3 Settings are never the reason it won't start

| ID | Requirement | Status |
|---|---|---|
| PREF-3.1 | A settings file that can't be read shall be set aside and the defaults used, with a one-line note saying so. The app always starts. It's never written over: one that can't be set aside at startup (it's locked, say) is set aside before a setting is next stored, which waits until it can be, and a file set aside earlier is kept beside it. | Implemented |
| PREF-3.2 | Settings shall be stored with a version number, so a newer Arkdo can read an older version's settings without losing any. | Implemented |

## Notes

- Zoom isn't a setting, and nor are the sidebar and its width. They're remembered as they're used (VIEW-6.3, TREE-2.6). Nor is when Arkdo last looked for a newer version, or the one dismissed (APP-7.4), so **Restore Defaults** leaves them.
