# Preferences (`PREF`)

The Preferences window and the settings it gathers. Each setting's behavior is specified in its own domain. This file lists them and says how settings behave as a whole. Some settings can also be changed where they're used (the View menu, Home, the web images bar) before the Preferences window exists.

## PREF-1 Settings are in one place

| ID | Requirement | Status |
|---|---|---|
| PREF-1.1 | **File → Preferences…** (Ctrl+,) shall open the Preferences window. On the Mac it's **Arkdo → Settings…** (APP-3.4). | Planned |
| PREF-1.2 | A change shall take effect as soon as it's made and be saved, with no OK or Cancel. | Planned |
| PREF-1.3 | **Restore Defaults** shall set every setting back to its default, after asking. | Planned |

## PREF-2 The settings

| ID | Requirement | Status |
|---|---|---|
| PREF-2.1 | **Reopen last session at startup**: on (the default) or off (HOME-3.2, HOME-1.5). | Partial |
| PREF-2.2 | **Document width**: **Full**, or **Document** at 50% to 90% (VIEW-2.2). | Planned |
| PREF-2.3 | **Theme**: **System** (the default), **Light** or **Dark** (APP-1.3). | Planned |
| PREF-2.4 | **Document font**: **Sans-serif** (the default) or **Serif** (VIEW-2.1). | Planned |
| PREF-2.5 | **Web images**: **Ask** (the default), **Always load** or **Never load** (VIEW-4). | Planned |
| PREF-2.6 | **Check for updates automatically**: on (the default) or off (APP-7.4). | Planned |

## PREF-3 Settings are never the reason it won't start

| ID | Requirement | Status |
|---|---|---|
| PREF-3.1 | A settings file that can't be read shall be set aside and the defaults used, with a one-line note saying so. The app always starts. | Implemented |
| PREF-3.2 | Settings shall be stored with a version number, so a newer Arkdo can read an older version's settings without losing any. | Implemented |

## Known gaps

- **Reopen last session at startup can't be changed yet** (PREF-2.1). It's stored and followed, and Home's checkbox (HOME-1.5) changes it from M01 T8b.

## Notes

- Zoom isn't a setting. It's remembered as it's used (VIEW-6.3).
