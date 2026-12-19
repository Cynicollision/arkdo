import { expect, test } from 'vitest';
import { shortcutFor } from './shortcuts.ts';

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

test('APP-3.4 ⌘O is Open File… on the Mac, and Ctrl+O isn’t', () => {
    expect(shortcutFor(press('o', { metaKey: true }), true)).toBe('open-file');
    expect(shortcutFor(press('o', { ctrlKey: true }), true)).toBeUndefined();
});

test('other keys and modifiers are no shortcut', () => {
    expect(shortcutFor(press('o'), false)).toBeUndefined();
    expect(shortcutFor(press('o', { shiftKey: true }), false)).toBeUndefined();
    expect(shortcutFor(press('o', { ctrlKey: true, altKey: true }), false)).toBeUndefined();
    expect(shortcutFor(press('p', { ctrlKey: true }), false)).toBeUndefined();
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
