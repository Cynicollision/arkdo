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
    shift?: boolean;
    action: Action;
}

const SHORTCUTS: readonly Shortcut[] = [{ key: 'o', action: 'open-file' }];

export function isMac(): boolean {
    return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

/** The action a key press asks for, if it's one of the app's shortcuts. */
export function shortcutFor(event: KeyboardEvent, mac = isMac()): Action | undefined {
    const command = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (!command || event.altKey) return undefined;
    const key = event.key.toLowerCase();
    return SHORTCUTS.find((shortcut) => shortcut.key === key && (shortcut.shift ?? false) === event.shiftKey)?.action;
}
