import { expect, test } from 'vitest';
import {
    asksForMenu,
    closesSmallWindow,
    followControl,
    pinched,
    shortcutFor,
    toggleFor,
    zoomsWebview,
} from './shortcuts.ts';

function press(key: string, modifiers: KeyboardEventInit = {}): KeyboardEvent {
    return new KeyboardEvent('keydown', { key, ...modifiers });
}

test('APP-3.1 Ctrl+O is Open File… on Windows', () => {
    expect(shortcutFor(press('o', { ctrlKey: true }), false)).toBe('open-file');
    expect(shortcutFor(press('O', { ctrlKey: true }), false)).toBe('open-file');
});

test('APP-3.1 Ctrl+Shift+O is Open Folder…', () => {
    expect(shortcutFor(press('O', { ctrlKey: true, shiftKey: true }), false)).toBe('open-folder');
    expect(shortcutFor(press('O', { metaKey: true, shiftKey: true }), true)).toBe('open-folder');
});

test('TREE-2.6 Ctrl+B is Show Sidebar, ⌘B on the Mac', () => {
    expect(shortcutFor(press('b', { ctrlKey: true }), false)).toBe('show-sidebar');
    expect(shortcutFor(press('b', { metaKey: true }), true)).toBe('show-sidebar');
});

test('VIEW-8.4 Ctrl+Shift+B is Show Outline, ⇧⌘B on the Mac', () => {
    expect(shortcutFor(press('B', { ctrlKey: true, shiftKey: true }), false)).toBe('show-outline');
    expect(shortcutFor(press('B', { metaKey: true, shiftKey: true }), true)).toBe('show-outline');
});

test('APP-3.4 ⌘O is Open File… on the Mac, and Ctrl+O isn’t', () => {
    expect(shortcutFor(press('o', { metaKey: true }), true)).toBe('open-file');
    expect(shortcutFor(press('o', { ctrlKey: true }), true)).toBeUndefined();
});

test('other keys and modifiers are no shortcut', () => {
    expect(shortcutFor(press('o'), false)).toBeUndefined();
    expect(shortcutFor(press('o', { shiftKey: true }), false)).toBeUndefined();
    expect(shortcutFor(press('o', { ctrlKey: true, altKey: true }), false)).toBeUndefined();
    expect(shortcutFor(press('j', { ctrlKey: true }), false)).toBeUndefined();
});

test('VIEW-6.3 Ctrl+= and Ctrl++ zoom in, Ctrl+− zooms out and Ctrl+0 is Actual Size', () => {
    expect(shortcutFor(press('=', { ctrlKey: true }), false)).toBe('zoom-in');
    expect(shortcutFor(press('+', { ctrlKey: true, shiftKey: true }), false)).toBe('zoom-in');
    expect(shortcutFor(press('+', { ctrlKey: true }), false)).toBe('zoom-in');
    expect(shortcutFor(press('-', { ctrlKey: true }), false)).toBe('zoom-out');
    expect(shortcutFor(press('0', { ctrlKey: true }), false)).toBe('actual-size');
    expect(shortcutFor(press('=', { metaKey: true }), true)).toBe('zoom-in');
});

test('VIEW-6.2 Ctrl+A is Select All', () => {
    expect(shortcutFor(press('a', { ctrlKey: true }), false)).toBe('select-all');
    expect(shortcutFor(press('a', { ctrlKey: true, shiftKey: true }), false)).toBeUndefined();
});

test('TAB-4 Ctrl+W closes the tab, Ctrl+Tab and Ctrl+PageDown go to the next, Ctrl+Shift+T reopens one', () => {
    expect(shortcutFor(press('w', { ctrlKey: true }), false)).toBe('close-tab');
    expect(shortcutFor(press('Tab', { ctrlKey: true }), false)).toBe('next-tab');
    expect(shortcutFor(press('Tab', { ctrlKey: true, shiftKey: true }), false)).toBe('previous-tab');
    expect(shortcutFor(press('PageDown', { ctrlKey: true }), false)).toBe('next-tab');
    expect(shortcutFor(press('PageUp', { ctrlKey: true }), false)).toBe('previous-tab');
    expect(shortcutFor(press('T', { ctrlKey: true, shiftKey: true }), false)).toBe('reopen-tab');
    expect(shortcutFor(press('t', { ctrlKey: true }), false)).toBeUndefined();
});

test('TAB-4.5 Ctrl+Shift+PageDown and Ctrl+Shift+PageUp move the tab, with ⌘ on the Mac', () => {
    expect(shortcutFor(press('PageDown', { ctrlKey: true, shiftKey: true }), false)).toBe('move-tab-right');
    expect(shortcutFor(press('PageUp', { ctrlKey: true, shiftKey: true }), false)).toBe('move-tab-left');
    expect(shortcutFor(press('PageDown', { metaKey: true, shiftKey: true }), true)).toBe('move-tab-right');
    expect(shortcutFor(press('PageUp', { metaKey: true, shiftKey: true }), true)).toBe('move-tab-left');
});

test('APP-3.7 F6 and Shift+F6 go between the parts, and ⌃Return asks for a menu on the Mac alone', () => {
    expect(shortcutFor(press('F6'), false)).toBe('next-part');
    expect(shortcutFor(press('F6', { shiftKey: true }), true)).toBe('previous-part');
    expect(asksForMenu(press('Enter', { ctrlKey: true }), true)).toBe(true);
    expect(asksForMenu(press('Enter'), true)).toBe(false);
    expect(asksForMenu(press('Enter', { ctrlKey: true }), false)).toBe(false);
});

test('APP-3.4 ⌘⇧W closes the window on the Mac, and nothing does elsewhere', () => {
    expect(shortcutFor(press('W', { metaKey: true, shiftKey: true }), true)).toBe('close-window');
    expect(shortcutFor(press('w', { metaKey: true }), true)).toBe('close-tab');
    expect(shortcutFor(press('W', { ctrlKey: true, shiftKey: true }), false)).toBeUndefined();
});

test('TAB-5.3 Alt+← and Alt+→ are Back and Forward on Windows', () => {
    expect(shortcutFor(press('ArrowLeft', { altKey: true }), false)).toBe('back');
    expect(shortcutFor(press('ArrowRight', { altKey: true }), false)).toBe('forward');
    expect(shortcutFor(press('ArrowLeft', { altKey: true, ctrlKey: true }), false)).toBeUndefined();
    expect(shortcutFor(press('ArrowLeft', { ctrlKey: true }), false)).toBeUndefined();
    expect(shortcutFor(press('[', { ctrlKey: true }), false)).toBeUndefined();
});

test('APP-3.4 ⌘[ and ⌘] are Back and Forward on the Mac', () => {
    expect(shortcutFor(press('[', { metaKey: true }), true)).toBe('back');
    expect(shortcutFor(press(']', { metaKey: true }), true)).toBe('forward');
    expect(shortcutFor(press('ArrowLeft', { altKey: true }), true)).toBeUndefined();
});

test('APP-3.5 Alt+F is no shortcut, since the ☰ button’s menu has no File submenu', () => {
    expect(shortcutFor(press('f', { altKey: true }), false)).toBeUndefined();
});

test('APP-3.4 ⌃Tab and ⌃⇧Tab are Next Tab and Previous Tab on the Mac, whose ⌘Tab is the system’s', () => {
    expect(shortcutFor(press('Tab', { ctrlKey: true }), true)).toBe('next-tab');
    expect(shortcutFor(press('Tab', { ctrlKey: true, shiftKey: true }), true)).toBe('previous-tab');
    expect(shortcutFor(press('Tab', { metaKey: true }), true)).toBeUndefined();
    expect(shortcutFor(press('Tab', { metaKey: true, shiftKey: true }), true)).toBeUndefined();
});

test('APP-3.4 ⌘⇧] and ⌘⇧[ are Next Tab and Previous Tab on the Mac too', () => {
    expect(shortcutFor(press(']', { metaKey: true, shiftKey: true }), true)).toBe('next-tab');
    expect(shortcutFor(press('[', { metaKey: true, shiftKey: true }), true)).toBe('previous-tab');
    expect(shortcutFor(press('}', { metaKey: true, shiftKey: true }), true)).toBe('next-tab');
    expect(shortcutFor(press('{', { metaKey: true, shiftKey: true }), true)).toBe('previous-tab');
    expect(shortcutFor(press(']', { ctrlKey: true, shiftKey: true }), false)).toBeUndefined();
});

test('APP-3.4 on the Mac, Control is held alone only for the tab keys', () => {
    expect(shortcutFor(press('o', { ctrlKey: true }), true)).toBeUndefined();
    expect(shortcutFor(press('Tab', { ctrlKey: true, altKey: true }), true)).toBeUndefined();
    expect(shortcutFor(press('Tab', { ctrlKey: true, metaKey: true }), true)).toBeUndefined();
});

test('SRCH-1.3 Ctrl+F finds and F3 goes on, and ⌘F, ⌘G and F3 do on the Mac', () => {
    expect(shortcutFor(press('f', { ctrlKey: true }), false)).toBe('find');
    expect(shortcutFor(press('f', { metaKey: true }), true)).toBe('find');
    for (const mac of [false, true]) {
        expect(shortcutFor(press('F3'), mac)).toBe('find-next');
        expect(shortcutFor(press('F3', { shiftKey: true }), mac)).toBe('find-previous');
        expect(shortcutFor(press('F3', { ctrlKey: true }), mac)).toBeUndefined();
    }
    expect(shortcutFor(press('g', { metaKey: true }), true)).toBe('find-next');
    expect(shortcutFor(press('G', { metaKey: true, shiftKey: true }), true)).toBe('find-previous');
    expect(shortcutFor(press('g', { ctrlKey: true }), false)).toBeUndefined();
});

test('SRCH-3.1 Ctrl+P is Quick Open…, and ⌘P on the Mac', () => {
    expect(shortcutFor(press('p', { ctrlKey: true }), false)).toBe('quick-open');
    expect(shortcutFor(press('p', { metaKey: true }), true)).toBe('quick-open');
    expect(shortcutFor(press('p', { ctrlKey: true }), true)).toBeUndefined();
});

test('SRCH-1.4 the toggles are Alt+C and Alt+W, and ⌥⌘C and ⌥⌘W on the Mac, where ⌥ changes the letter', () => {
    expect(toggleFor(press('c', { altKey: true }), false)).toBe('matchCase');
    expect(toggleFor(press('W', { altKey: true }), false)).toBe('wholeWord');
    expect(toggleFor(press('ç', { code: 'KeyC', altKey: true, metaKey: true }), true)).toBe('matchCase');
    expect(toggleFor(press('∑', { code: 'KeyW', altKey: true, metaKey: true }), true)).toBe('wholeWord');
    // ⌥C types a letter on the Mac, and AltGr does elsewhere.
    expect(toggleFor(press('ç', { code: 'KeyC', altKey: true }), true)).toBeUndefined();
    expect(toggleFor(press('c', { altKey: true, ctrlKey: true }), false)).toBeUndefined();
});

test('PREF-1.1 Ctrl+, is Preferences…, and ⌘, is Settings… on the Mac', () => {
    expect(shortcutFor(press(',', { ctrlKey: true }), false)).toBe('preferences');
    expect(shortcutFor(press(',', { metaKey: true }), true)).toBe('preferences');
});

test('VIEW-6.3 on Windows, the webview’s own zoom keys are the app’s, whatever they type', () => {
    const minus = press('_', { ctrlKey: true, shiftKey: true, keyCode: 189 });
    expect(shortcutFor(minus, false)).toBeUndefined();
    expect(zoomsWebview(minus, false)).toBe(true);
    expect(zoomsWebview(minus, true)).toBe(false);
    expect(zoomsWebview(press('_', { shiftKey: true, keyCode: 189 }), false)).toBe(false);
    expect(zoomsWebview(press('o', { ctrlKey: true, keyCode: 79 }), false)).toBe(false);
});

test('APP-3.2 on Windows, shortcuts work on a layout without Latin letters, by Windows’ name for the key', () => {
    // Russian: W's key types ц, and the comma's б. Hebrew: W's types an apostrophe.
    for (const typed of ['ц', "'"]) {
        const close = press(typed, { ctrlKey: true, keyCode: 87 });
        expect(shortcutFor(close, false)).toBe('close-tab');
        expect(closesSmallWindow(close, false)).toBe(true);
    }
    expect(shortcutFor(press('Щ', { ctrlKey: true, shiftKey: true, keyCode: 79 }), false)).toBe('open-folder');
    expect(shortcutFor(press('б', { ctrlKey: true, keyCode: 188 }), false)).toBe('preferences');
    // French: 0's key types à without Shift. Thai: the signs' keys type letters.
    expect(shortcutFor(press('à', { ctrlKey: true, keyCode: 48 }), false)).toBe('actual-size');
    expect(shortcutFor(press('ช', { ctrlKey: true, keyCode: 187 }), false)).toBe('zoom-in');
    expect(shortcutFor(press('ข', { ctrlKey: true, keyCode: 189 }), false)).toBe('zoom-out');
    // Typing, and keys with no shortcut, are still none.
    expect(shortcutFor(press('ц', { keyCode: 87 }), false)).toBeUndefined();
    expect(shortcutFor(press('о', { ctrlKey: true, keyCode: 74 }), false)).toBeUndefined();
    // By its name, not its place: on a Turkish F keyboard, ğ is where W is on others.
    expect(shortcutFor(press('ğ', { ctrlKey: true, code: 'KeyW', keyCode: 219 }), false)).toBeUndefined();
});

test('APP-3.3 on Windows, a wheel with Control is a pinch only while the key is up', () => {
    const turned = new WheelEvent('wheel', { deltaY: -6, ctrlKey: true });
    const stop = followControl();
    try {
        expect(pinched(turned, false)).toBe(true);
        expect(pinched(new WheelEvent('wheel', { deltaY: -6 }), false)).toBe(false);
        window.dispatchEvent(press('Control', { ctrlKey: true }));
        expect(pinched(turned, false)).toBe(false);
        expect(pinched(turned, true)).toBe(true);
        // Let go of in another window, so its release is never heard.
        window.dispatchEvent(new FocusEvent('blur'));
        expect(pinched(turned, false)).toBe(true);
    } finally {
        stop();
    }
});
