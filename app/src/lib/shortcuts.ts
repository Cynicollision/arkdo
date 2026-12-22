/**
 * The app's keyboard shortcuts, in one table (02-architecture.md, Platforms). The menus show the same keys, but on
 * Windows the webview takes key presses while it has focus, and the menus aren't the window's own, so they never see
 * them: the front end handles every shortcut itself. Ctrl on Windows is ⌘ on the Mac (APP-3.4).
 */
import type { MenuItem } from './core.ts';

/** What a shortcut does: the same ids as the menu items it stands for, and what only the keyboard does. */
export type Action = MenuItem | 'move-tab-left' | 'move-tab-right' | 'next-part' | 'previous-part';

interface Shortcut {
    /** `KeyboardEvent.key`, lower case. */
    key: string;
    /** Whether Shift is held, or either for a key that some keyboards need Shift to type (`+`). */
    shift?: boolean | 'either';
    /**
     * The key held with it: the command key (Ctrl, or ⌘ on the Mac) unless it's Alt, Control alone on the Mac, or none.
     */
    with?: 'command' | 'alt' | 'control' | 'none';
    /** Only on the Mac, or only elsewhere, for a shortcut the Mac has its own of (APP-3.4). */
    mac?: boolean;
    action: Action;
}

const SHORTCUTS: readonly Shortcut[] = [
    { key: 'o', action: 'open-file' },
    { key: 'o', shift: true, action: 'open-folder' },
    // Preferences…, the Mac's Settings… (PREF-1.1).
    { key: ',', action: 'preferences' },
    // Zoom In is Ctrl+=, and Ctrl++ too, on the keyboard's row and the number pad (VIEW-6.3).
    { key: '=', shift: 'either', action: 'zoom-in' },
    { key: '+', shift: 'either', action: 'zoom-in' },
    { key: '-', shift: 'either', action: 'zoom-out' },
    { key: '0', action: 'actual-size' },
    // Shows or hides the sidebar (TREE-2.6).
    { key: 'b', action: 'show-sidebar' },
    // Shows or hides the outline, beside it (VIEW-8.4).
    { key: 'b', shift: true, action: 'show-outline' },
    // Selects the document only, not the window around it (VIEW-6.2).
    { key: 'a', action: 'select-all' },
    // The tabs (TAB-4).
    { key: 'w', action: 'close-tab' },
    { key: 'w', shift: true, mac: true, action: 'close-window' },
    // On the Mac, ⌘Tab is the system's: Next Tab and Previous Tab are ⌃Tab and ⌃⇧Tab, and ⌘⇧] and ⌘⇧[ (APP-3.4).
    { key: 'tab', mac: false, action: 'next-tab' },
    { key: 'tab', shift: true, mac: false, action: 'previous-tab' },
    { key: 'tab', with: 'control', mac: true, action: 'next-tab' },
    { key: 'tab', shift: true, with: 'control', mac: true, action: 'previous-tab' },
    { key: ']', shift: true, mac: true, action: 'next-tab' },
    { key: '[', shift: true, mac: true, action: 'previous-tab' },
    { key: '}', shift: true, mac: true, action: 'next-tab' },
    { key: '{', shift: true, mac: true, action: 'previous-tab' },
    { key: 'pagedown', action: 'next-tab' },
    { key: 'pageup', action: 'previous-tab' },
    // Moves the active tab along its row (TAB-4.5).
    { key: 'pagedown', shift: true, action: 'move-tab-right' },
    { key: 'pageup', shift: true, action: 'move-tab-left' },
    { key: 't', shift: true, action: 'reopen-tab' },
    // Goes between the window's parts (APP-3.7).
    { key: 'f6', with: 'none', action: 'next-part' },
    { key: 'f6', shift: true, with: 'none', action: 'previous-part' },
    // Back and Forward are Alt+← and Alt+→, and ⌘[ and ⌘] on the Mac (TAB-5.3, APP-3.4).
    { key: 'arrowleft', with: 'alt', mac: false, action: 'back' },
    { key: 'arrowright', with: 'alt', mac: false, action: 'forward' },
    { key: '[', mac: true, action: 'back' },
    { key: ']', mac: true, action: 'forward' },
    // Find (SRCH-1). F3 is everywhere, and the Mac has its own ⌘G too (APP-3.4).
    { key: 'f', action: 'find' },
    // Search Folder… (SRCH-2.1).
    { key: 'f', shift: true, action: 'search-folder' },
    // Quick Open… (SRCH-3.1).
    { key: 'p', action: 'quick-open' },
    { key: 'f3', with: 'none', action: 'find-next' },
    { key: 'f3', shift: true, with: 'none', action: 'find-previous' },
    { key: 'g', mac: true, action: 'find-next' },
    { key: 'g', shift: true, mac: true, action: 'find-previous' },
];

export function isMac(): boolean {
    return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

/** Whether the app's command key is held, alone of Ctrl and ⌘: Ctrl on Windows, ⌘ on the Mac (APP-3.4). */
export function commandHeld(event: KeyboardEvent | MouseEvent, mac = isMac()): boolean {
    return mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}

/**
 * Whether a press is the main button's own. On the Mac a ⌃-click is a right-click, which WebKit sends as a press of the
 * main button with Control held, and the menu it opens takes the release, so a drag started by it would never end.
 */
export function mainPress(event: MouseEvent, mac = isMac()): boolean {
    return event.button === 0 && !(mac && event.ctrlKey);
}

/** Whether the Control key itself is down, as the key presses tell ({@link followControl}). */
let controlDown = false;

/** Follows the Control key, so {@link pinched} can tell a pinch from the wheel turned with it held. Returns a stop. */
export function followControl(): () => void {
    const key = (event: KeyboardEvent) => (controlDown = event.ctrlKey);
    // Let go of while another window has the keyboard, its release isn't heard.
    const blur = () => (controlDown = false);
    // As they're captured, so nothing that stops a key press hides it.
    window.addEventListener('keydown', key, true);
    window.addEventListener('keyup', key, true);
    window.addEventListener('blur', blur);
    return () => {
        controlDown = false;
        window.removeEventListener('keydown', key, true);
        window.removeEventListener('keyup', key, true);
        window.removeEventListener('blur', blur);
    };
}

/**
 * Whether a wheel event is a trackpad being pinched (APP-3.3), which the webviews send as the wheel turning with
 * Control held. On the Mac, where ⌘ + wheel zooms, any such event is taken as one. On Windows it's one only while the
 * Control key is up, since Ctrl + wheel zooms there, in larger amounts.
 */
export function pinched(event: WheelEvent, mac = isMac()): boolean {
    return event.ctrlKey && (mac || !controlDown);
}

/**
 * The + and − keys, the keyboard's and its number pad's, by the Windows key codes WebView2's own zoom goes by, which
 * stay the same whatever the key types.
 */
const ZOOM_KEYS = [187, 189, 107, 109];

/** Whether WebView2 would zoom the whole window on a key press, which the app never lets it (VIEW-6.3). */
export function zoomsWebview(event: KeyboardEvent, mac = isMac()): boolean {
    return !mac && event.ctrlKey && ZOOM_KEYS.includes(event.keyCode);
}

/** Whether Alt is held alone, of Alt, Ctrl and ⌘. */
function altHeld(event: KeyboardEvent): boolean {
    return event.altKey && !event.ctrlKey && !event.metaKey;
}

/** Whether Control is held alone, of Control, Alt and ⌘. */
function controlHeld(event: KeyboardEvent): boolean {
    return event.ctrlKey && !event.altKey && !event.metaKey;
}

/**
 * What a key press types on Windows' own names for the keys, lower case, for those the shortcuts use. Windows gives a
 * layout without Latin letters, such as the Russian, the letters of a Latin one, and WebView2 gives them as the
 * `keyCode`, so Ctrl+W is there whatever W's key types. The key's place wouldn't do, since a Latin layout can have
 * another letter there. The digits' and signs' names are the same on every layout, so Ctrl+0 is there on a French
 * keyboard, where 0 needs Shift. The Mac's menu bar takes its shortcuts itself, on every layout.
 */
function windowsKey(event: KeyboardEvent): string | undefined {
    const { keyCode, shiftKey } = event;
    if (keyCode >= 65 && keyCode <= 90) return String.fromCharCode(keyCode).toLowerCase();
    // Ctrl+Shift+− is no shortcut.
    if (keyCode === 189) return shiftKey ? undefined : '-';
    return { 48: '0', 187: '=', 188: ',' }[keyCode];
}

/** The action a key press asks for, if it's one of the app's shortcuts. */
export function shortcutFor(event: KeyboardEvent, mac = isMac()): Action | undefined {
    const command = commandHeld(event, mac) && !event.altKey;
    const alt = altHeld(event);
    const control = mac && controlHeld(event);
    const held = { command, alt, control, none: !event.ctrlKey && !event.metaKey && !event.altKey };
    const find = (key: string | undefined) =>
        SHORTCUTS.find(
            (shortcut) =>
                shortcut.key === key &&
                held[shortcut.with ?? 'command'] &&
                (shortcut.mac ?? mac) === mac &&
                (shortcut.shift === 'either' || (shortcut.shift ?? false) === event.shiftKey),
        )?.action;
    // What the key types comes first, and is all there is on a Latin layout.
    return find(event.key.toLowerCase()) ?? (mac ? undefined : find(windowsKey(event)));
}

/** Whether a key press asks for the context menu of what has the keyboard: ⌃Return, the Mac's own key for it. */
export function asksForMenu(event: KeyboardEvent, mac = isMac()): boolean {
    return mac && event.key === 'Enter' && controlHeld(event) && !event.shiftKey;
}

/** Whether a key press closes one of the small windows, Preferences or About: Esc, and Ctrl+W or ⌘W (PREF-1.1). */
export function closesSmallWindow(event: KeyboardEvent, mac = isMac()): boolean {
    // Esc leaves the spelling being composed, or an open list, first.
    if (event.isComposing || event.defaultPrevented) return false;
    return event.key === 'Escape' || shortcutFor(event, mac) === 'close-tab';
}

/**
 * The toggle a key press asks for in a search box (SRCH-1.4): Alt+C for **Match Case** and Alt+W for **Whole Word**,
 * or ⌥⌘C and ⌥⌘W on the Mac, where ⌥ alone types another letter. ⌥ changes the letter there with ⌘ held too, so then
 * the key's place tells.
 */
export function toggleFor(event: KeyboardEvent, mac = isMac()): 'matchCase' | 'wholeWord' | undefined {
    const held = mac ? event.altKey && event.metaKey && !event.ctrlKey : altHeld(event);
    if (!held || event.shiftKey) return undefined;
    const typed = event.key.toLowerCase();
    const key = /^[a-z]$/.test(typed) ? typed : event.code.replace(/^Key/, '').toLowerCase();
    return key === 'c' ? 'matchCase' : key === 'w' ? 'wholeWord' : undefined;
}
