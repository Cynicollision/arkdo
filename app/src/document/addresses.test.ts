import { expect, test } from 'vitest';
import { fileUrl, imagePath, linkAddress, linkTarget, webImageAddress, webImageSrcset } from './addresses.ts';

const doc = 'C:\\docs\\guide\\a.md';

test('VIEW-3.2 a #heading link is the heading with the renderer’s prefix', () => {
    expect(linkTarget('#a-heading', doc)).toEqual({ kind: 'heading', id: 'user-content-a-heading' });
    expect(linkTarget('#%C3%BCber', doc)).toEqual({ kind: 'heading', id: 'user-content-über' });
    expect(linkTarget('#', doc)).toEqual({ kind: 'heading', id: undefined });
});

test('VIEW-3.1 a document link resolves against the document, relative or absolute', () => {
    const local = (path: string, heading?: string) => ({ kind: 'local', path, heading });
    expect(linkTarget('other.md', doc)).toEqual(local('C:\\docs\\guide\\other.md'));
    expect(linkTarget('other.md#a-heading', doc)).toEqual(local('C:\\docs\\guide\\other.md', 'user-content-a-heading'));
    expect(linkTarget('../up.md', doc)).toEqual(local('C:\\docs\\up.md'));
    expect(linkTarget('/abs/b.md', doc)).toEqual(local('C:\\abs\\b.md'));
    expect(linkTarget('file:///D:/notes/c.md', doc)).toEqual(local('D:\\notes\\c.md'));
    expect(linkTarget('my%20notes.md', doc)).toEqual(local('C:\\docs\\guide\\my notes.md'));
    expect(linkTarget('sub/', doc)).toEqual(local('C:\\docs\\guide\\sub\\'));
});

test('VIEW-3.1 a document in a folder with unusual characters still resolves', () => {
    expect(linkTarget('b.md', 'C:\\a #1 %\\x.md')).toEqual({
        kind: 'local',
        path: 'C:\\a #1 %\\b.md',
        heading: undefined,
    });
});

test('VIEW-3.1 the Mac’s paths resolve as its own', () => {
    expect(linkTarget('../b.md', '/Users/me/docs/a.md')).toEqual({
        kind: 'local',
        path: '/Users/me/b.md',
        heading: undefined,
    });
});

test('VIEW-3.3 web and mail links open outside the app', () => {
    expect(linkTarget('https://example.com/a', doc)).toEqual({ kind: 'web', url: 'https://example.com/a' });
    expect(linkTarget('http://example.com', doc)).toEqual({ kind: 'web', url: 'http://example.com/' });
    expect(linkTarget('mailto:a@example.com', doc)).toEqual({ kind: 'web', url: 'mailto:a@example.com' });
});

test('APP-5.2 a link to another computer on the network goes nowhere', () => {
    expect(linkTarget('//server/share/a.md', doc)).toEqual({ kind: 'none' });
    expect(linkTarget('file://server/share/a.md', doc)).toEqual({ kind: 'none' });
    expect(linkTarget('ftp://example.com/a', doc)).toEqual({ kind: 'none' });
    expect(imagePath('//server/a.png', doc)).toBeUndefined();
});

test('VIEW-3.1 a document on a share links to its neighbours on the same share', () => {
    expect(linkTarget('b.md', '\\\\server\\share\\a.md')).toEqual({
        kind: 'local',
        path: '\\\\server\\share\\b.md',
        heading: undefined,
    });
    expect(linkTarget('//other/share/b.md', '\\\\server\\share\\a.md')).toEqual({ kind: 'none' });
});

test('VIEW-3.6 an image resolves against the document', () => {
    expect(imagePath('images/a.png', doc)).toBe('C:\\docs\\guide\\images\\a.png');
    expect(imagePath('file:///C:/images/a.png', doc)).toBe('C:\\images\\a.png');
    expect(imagePath('https://example.com/a.png', doc)).toBeUndefined();
});

test('VIEW-4 a web image loads over https', () => {
    expect(webImageAddress('//example.com/a.png')).toBe('https://example.com/a.png');
    expect(webImageAddress('http://example.com/a.png')).toBe('https://example.com/a.png');
    expect(webImageAddress('https://example.com/a.png')).toBe('https://example.com/a.png');
    expect(webImageSrcset('//a.com/1.png 1x, http://a.com/2.png 2x')).toBe(
        'https://a.com/1.png 1x, https://a.com/2.png 2x',
    );
});

test('VIEW-4.3 a web image’s address without slashes, or with what a browser ignores, loads over https', () => {
    for (const address of [
        'http:example.com/a.png',
        'HTTPS:/example.com/a.png',
        '\u0001//example.com/a.png',
        'ht\ttp:///example.com/a.png',
    ]) {
        expect(webImageAddress(address), address).toBe('https://example.com/a.png');
    }
});

test('VIEW-4.3 a comma inside an address in a srcset is part of it', () => {
    expect(webImageSrcset('http://example.com/w_100,h_50/a.png 1x,//example.com/w_200,h_100/a.png 2x')).toBe(
        'https://example.com/w_100,h_50/a.png 1x, https://example.com/w_200,h_100/a.png 2x',
    );
});

test('fileUrl writes a path as a file URL', () => {
    expect(fileUrl('C:\\docs\\a b.md')).toBe('file:///C:/docs/a%20b.md');
    expect(fileUrl('\\\\server\\share\\a.md')).toBe('file://server/share/a.md');
    expect(fileUrl('/Users/me/a.md')).toBe('file:///Users/me/a.md');
});

test('APP-2.4 a link’s address is shown as a browser shows it', () => {
    const doc = 'C:\\docs\\guide\\intro.md';
    expect(linkAddress('https://example.com/a?b#c', doc)).toBe('https://example.com/a?b#c');
    expect(linkAddress('mailto:a@example.com', doc)).toBe('mailto:a@example.com');
    expect(linkAddress('../setup.md#install-it', doc)).toBe('C:\\docs\\setup.md#install-it');
    expect(linkAddress('#usage', doc)).toBe('C:\\docs\\guide\\intro.md#usage');
    expect(linkAddress('#', doc)).toBe('C:\\docs\\guide\\intro.md');
    expect(linkAddress('pics/', doc)).toBe('C:\\docs\\guide\\pics\\');
    expect(linkAddress('file://server/share/a.md', doc)).toBe('file://server/share/a.md');
});
