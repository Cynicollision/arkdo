import { expect, test } from 'vitest';
import { dropMessage } from './drop.ts';

test('FILE-3.5 the drop overlay says what dropping will do', () => {
    const say = (...kinds: Parameters<typeof dropMessage>[0]) => dropMessage(kinds).message;
    expect(say('folder')).toBe('Open folder');
    expect(say('document')).toBe('Open file');
    expect(say('document', 'document', 'document')).toBe('Open 3 files');
    expect(say('document', 'other')).toBe('Open file');
    expect(say('folder', 'document', 'document')).toBe('Open folder and 2 files');
    expect(say('folder', 'folder', 'document')).toBe('Only one folder can be open at a time');
    expect(say('other')).toBe('Arkdo opens Markdown files');
    expect(say()).toBe('Arkdo opens Markdown files');
});
