import { expect, test } from 'vitest';
import { parseSrcset, writeSrcset } from './srcset.ts';

test('VIEW-3.6 VIEW-4.3 a srcset is split only after an address and its size', () => {
    const parsed = (srcset: string) => parseSrcset(srcset).map(({ address, size }) => [address, size]);
    expect(parsed('a.png')).toEqual([['a.png', '']]);
    expect(parsed(' a.png 1x ,\n b.png  2x, ')).toEqual([
        ['a.png', '1x'],
        ['b.png', '2x'],
    ]);
    expect(parsed('w_100,h_50/a.png 100w,w_200,h_100/a.png 200w')).toEqual([
        ['w_100,h_50/a.png', '100w'],
        ['w_200,h_100/a.png', '200w'],
    ]);
    // A comma at an address's end ends it, and one with nothing after it but a letter doesn't.
    expect(parsed('a.png, b.png')).toEqual([
        ['a.png', ''],
        ['b.png', ''],
    ]);
    expect(parsed('a.png,b.png')).toEqual([['a.png,b.png', '']]);
    expect(parsed('a.png foo(1,2) 1x, b.png')).toEqual([
        ['a.png', 'foo(1,2) 1x'],
        ['b.png', ''],
    ]);
    expect(parsed('photo\u202f1.png 2x, a\u00a0b.png')).toEqual([
        ['photo\u202f1.png', '2x'],
        ['a\u00a0b.png', ''],
    ]);
    expect(parsed(',, ,')).toEqual([]);
    expect(writeSrcset(parseSrcset('a,b.png   1x,c.png'))).toBe('a,b.png 1x, c.png');
});

test('APP-4.2 a long srcset is read quickly', () => {
    const start = Date.now();
    expect(parseSrcset('a.png 1x,'.repeat(100_000))).toHaveLength(100_000);
    expect(parseSrcset(`a.png ${'('.repeat(100_000)}`)).toHaveLength(1);
    expect(parseSrcset(`a.png x${' '.repeat(100_000)}y`)).toHaveLength(1);
    expect(parseSrcset(','.repeat(100_000))).toEqual([]);
    expect(Date.now() - start).toBeLessThan(2_000);
});
