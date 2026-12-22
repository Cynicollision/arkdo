/**
 * What a link or an image in a document points at (VIEW-3). The renderer leaves addresses as written, apart from
 * Windows paths, which it makes `file:` URLs. Here they're resolved against the document's own path, as a browser
 * resolves a page's links against its address, so `../a.md`, `/docs/a.md` and `file:///C:/a.md` all work.
 */
import { parseSrcset, writeSrcset } from '@arkdo/render/srcset';

export type Target =
    /** A heading in this document, by the id the renderer gave it (`user-content-…`), or its top. */
    | { kind: 'heading'; id: string | undefined }
    /** A web or mail link, opened outside the app (VIEW-3.3). */
    | { kind: 'web'; url: string }
    /** A file or folder on disk, with the heading a link names in it. */
    | { kind: 'local'; path: string; heading: string | undefined }
    /** Anything else, which goes nowhere. */
    | { kind: 'none' };

/** The prefix the renderer gives every id, as GitHub does, while links keep `#heading` (VIEW-1.3). */
export const ID_PREFIX = 'user-content-';

const WEB_SCHEMES = new Set(['http:', 'https:', 'mailto:']);

/** Where a link in the document at `documentPath` leads. */
export function linkTarget(href: string, documentPath: string): Target {
    if (href.startsWith('#')) return { kind: 'heading', id: headingId(href.slice(1)) };
    const url = resolve(href, documentPath);
    if (!url) return { kind: 'none' };
    if (WEB_SCHEMES.has(url.protocol)) return { kind: 'web', url: url.href };
    const path = localPath(url, documentPath);
    if (path === undefined) return { kind: 'none' };
    return { kind: 'local', path, heading: headingId(url.hash.slice(1)) };
}

/**
 * Where a link goes, as the status bar shows it and **Copy Link** copies it (APP-2.4, VIEW-6.4), as a browser shows
 * a link's address: a web or mail link as its URL, a file as its full path, and a heading with its `#name` after the
 * file it's in. A link that goes nowhere is shown as written.
 */
export function linkAddress(href: string, documentPath: string): string {
    const target = linkTarget(href, documentPath);
    const heading = (id: string | undefined) => (id === undefined ? '' : `#${id.slice(ID_PREFIX.length)}`);
    switch (target.kind) {
        case 'web':
            return target.url;
        case 'heading':
            return `${documentPath}${heading(target.id)}`;
        case 'local':
            return `${target.path}${heading(target.heading)}`;
        case 'none':
            return href;
    }
}

/** The file an image's address names, if it's one on disk, or nothing for any other kind of address. */
export function imagePath(src: string, documentPath: string): string | undefined {
    const url = resolve(src, documentPath);
    return url ? localPath(url, documentPath) : undefined;
}

/**
 * A held-back web image's address as it's loaded (VIEW-4): one without a scheme (`//host/a.png`) is read as
 * `https:`, as is a plain `http:` one, since the Content Security Policy lets only `https:` images in. It's read as
 * the renderer read it when holding it back (`WEB` in its `addresses.ts`): tabs, line breaks and what's in front are
 * ignored, and a scheme needs no slashes after it (`http:host/a.png`).
 */
export function webImageAddress(address: string): string {
    return (
        address
            .replace(/[\t\n\r]/g, '')
            // eslint-disable-next-line no-control-regex
            .replace(/^[\x00-\x20]+/, '')
            .trimEnd()
            .replace(/^(?:https?:[\\/]*|[\\/]{2,})/i, 'https://')
    );
}

/** The same for each address in a `srcset`, keeping their sizes. */
export function webImageSrcset(srcset: string): string {
    return writeSrcset(parseSrcset(srcset).map(({ address, size }) => ({ address: webImageAddress(address), size })));
}

function headingId(fragment: string): string | undefined {
    if (fragment === '') return undefined;
    try {
        return ID_PREFIX + decodeURIComponent(fragment);
    } catch {
        return ID_PREFIX + fragment;
    }
}

function resolve(address: string, documentPath: string): URL | undefined {
    try {
        return new URL(address, fileUrl(documentPath));
    } catch {
        return undefined;
    }
}

/** A path as a `file:` URL: `C:\docs\a.md` is `file:///C:/docs/a.md`, and `\\server\share\a.md` is `file://server/share/a.md`. */
export function fileUrl(path: string): string {
    const unc = /^[\\/]{2}([^\\/]+)(.*)$/.exec(path);
    const [host, rest] = unc ? [unc[1] ?? '', unc[2] ?? ''] : ['', path];
    const segments = rest.split(/[\\/]/).map((segment, index) =>
        // A drive (`C:`) stays as it is, since `C%3A` would be a folder of that name.
        index <= 1 && /^[a-z]:$/i.test(segment) ? segment : encodeURIComponent(segment),
    );
    const joined = segments.join('/');
    return `file://${host}${joined.startsWith('/') ? '' : '/'}${joined}`;
}

/**
 * The path a `file:` URL names, written as the document's own path is: with backslashes on Windows. Only a file on
 * the document's own computer, or on the same share as the document, counts, so a link can't reach another
 * computer on the network (APP-5.2).
 */
function localPath(url: URL, documentPath: string): string | undefined {
    if (url.protocol !== 'file:' || url.host !== new URL(fileUrl(documentPath)).host) return undefined;
    let path: string;
    try {
        path = decodeURIComponent(url.pathname);
    } catch {
        return undefined;
    }
    const windows = /^[a-z]:[\\/]/i.test(documentPath) || /^[\\/]{2}/.test(documentPath);
    if (!windows) return path;
    if (url.host !== '') return `\\\\${url.host}${path.replace(/\//g, '\\')}`;
    // `/C:/docs/a.md`, without its first slash. A path from the root (`/abs/a.md`) is on the document's drive. The
    // URL standard keeps the drive itself, but not every engine does: Chromium outside Windows drops it.
    const local = path.replace(/^\/(?=[a-z]:)/i, '').replace(/\//g, '\\');
    if (/^[a-z]:/i.test(local)) return local;
    const drive = /^[a-z]:/i.exec(documentPath)?.[0];
    return drive === undefined ? undefined : `${drive}${local}`;
}
