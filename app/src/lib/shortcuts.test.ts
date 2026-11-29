import { expect, test } from 'vitest';
import { shortcutFor } from './shortcuts.ts';

function press(key: string, modifiers: KeyboardEventInit = {}): KeyboardEvent {
    return new KeyboardEvent('keydown', { key, ...modifiers });
}

test('APP-3.1 Ctrl+O is Open File… on Windows', () => {
    expect(shortcutFor(press('o', { ctrlKey: true }), false)).toBe('open-file');
    expect(shortcutFor(press('O', { ctrlKey: true }), false)).toBe('open-file');
});

test('APP-3.4 ⌘O is Open File… on the Mac, and Ctrl+O isn’t', () => {
    expect(shortcutFor(press('o', { metaKey: true }), true)).toBe('open-file');
    expect(shortcutFor(press('o', { ctrlKey: true }), true)).toBeUndefined();
});

test('other keys and modifiers are no shortcut', () => {
    expect(shortcutFor(press('o'), false)).toBeUndefined();
    expect(shortcutFor(press('o', { ctrlKey: true, shiftKey: true }), false)).toBeUndefined();
    expect(shortcutFor(press('o', { ctrlKey: true, altKey: true }), false)).toBeUndefined();
    expect(shortcutFor(press('p', { ctrlKey: true }), false)).toBeUndefined();
});
