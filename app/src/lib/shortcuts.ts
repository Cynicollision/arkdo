/**
 * The app's keyboard shortcuts, in one table (02-architecture.md, Platforms). The menu bar shows the same keys, but on
 * Windows the webview takes key presses while it has focus, so the menu never sees them: the front end handles every
 * shortcut itself. Ctrl on Windows is ⌘ on the Mac (APP-3.4).
 */
import type { MenuItem } from './core.ts';

/** What a shortcut does: the same ids as the menu items it stands for. */
export type Action = MenuItem;

interface Shortcut {
    /** `KeyboardEvent.key`, lower case. */
    key: string;
    /** Whether Shift is held, or either for a key that some keyboards need Shift to type (`+`). */
    shift?: boolean | 'either';
    action: Action;
}

const SHORTCUTS: readonly Shortcut[] = [
    { key: 'o', action: 'open-file' },
    // Zoom In is Ctrl+=, and Ctrl++ too, on the keyboard's row and the number pad (VIEW-6.3).
    { key: '=', shift: 'either', action: 'zoom-in' },
    { key: '+', shift: 'either', action: 'zoom-in' },
    { key: '-', shift: 'either', action: 'zoom-out' },
    { key: '0', action: 'actual-size' },
    // Selects the document only, not the window around it (VIEW-6.2).
    { key: 'a', action: 'select-all' },
    // The tabs (TAB-4).
    { key: 'w', action: 'close-tab' },
    { key: 'tab', action: 'next-tab' },
    { key: 'tab', shift: true, action: 'previous-tab' },
    { key: 'pagedown', action: 'next-tab' },
    { key: 'pageup', action: 'previous-tab' },
    { key: 't', shift: true, action: 'reopen-tab' },
];

export function isMac(): boolean {
    return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

/** Whether the app's command key is held, alone of Ctrl and ⌘: Ctrl on Windows, ⌘ on the Mac (APP-3.4). */
export function commandHeld(event: KeyboardEvent | MouseEvent, mac = isMac()): boolean {
    return mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}

/** The action a key press asks for, if it's one of the app's shortcuts. */
export function shortcutFor(event: KeyboardEvent, mac = isMac()): Action | undefined {
    if (!commandHeld(event, mac) || event.altKey) return undefined;
    const key = event.key.toLowerCase();
    return SHORTCUTS.find(
        (shortcut) =>
            shortcut.key === key && (shortcut.shift === 'either' || (shortcut.shift ?? false) === event.shiftKey),
    )?.action;
}
