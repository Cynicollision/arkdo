/**
 * Where links and images point. Before sanitizing, `rehypeLocalPaths` turns Windows paths (`C:\docs\a.md`), in a
 * link, an image or a `srcset`, into `file:` URLs, which the sanitizer would otherwise drop as an unknown protocol. After it, `rehypeWebImages` holds
 * back images from the web (VIEW-4): their address moves to `data-src` (and a `<source>`'s to `data-srcset`), so
 * nothing loads until the document view allows it. An image at a `file:` URL with a host (`file://server/a.png`)
 * loses its address, since loading it would reach out to that server.
 * Relative paths and `file:///` URLs are left for the document view to resolve against the document (VIEW-3).
 */
import type { Element, Properties, Root } from 'hast';
import type { VFile } from 'vfile';
import { visit } from 'unist-util-visit';

// micromark encodes a backslash in a link's destination as %5C.
const DRIVE_PATH = /^[a-z]:(?:[\\/]|%5c)/i;
// What a browser would load from another host, read as the URL standard reads it: tabs and line breaks anywhere are
// ignored, as are spaces and control characters in front; `http:` and `https:` need no slashes after them; and two
// slashes or backslashes in any mix start a host. Control characters are what these have to match.
/* eslint-disable no-control-regex */
const WEB = /^[\x00-\x20]*(?:https?:|[\\/]{2})/i;
const FILE_WITH_HOST = /^[\x00-\x20]*file:[\\/]{2}(?![\\/])/i;
/* eslint-enable no-control-regex */

export function rehypeLocalPaths() {
    return (tree: Root) => {
        visit(tree, 'element', (node: Element) => {
            for (const key of ['href', 'src'] as const) {
                const value = node.properties[key];
                if (typeof value === 'string') node.properties[key] = fileUrl(value) ?? value;
            }
            // A `srcset` is a list of addresses, each followed by its size.
            const srcset: unknown = node.properties.srcSet;
            if (typeof srcset === 'string' || Array.isArray(srcset)) {
                const list = Array.isArray(srcset) ? srcset.map(String) : srcset.split(',');
                node.properties.srcSet = list
                    .map((candidate) => {
                        const [address = '', ...size] = candidate.trim().split(/(\s+)/);
                        return (fileUrl(address) ?? address) + size.join('');
                    })
                    .join(', ');
            }
        });
    };
}

function fileUrl(address: string): string | undefined {
    if (!DRIVE_PATH.test(address)) return undefined;
    return `file:///${address.replace(/%5c/gi, '/').replace(/\\/g, '/')}`;
}

export function rehypeWebImages() {
    return (tree: Root, file: VFile) => {
        let found = false;
        visit(tree, 'element', (node: Element) => {
            const { properties } = node;
            if (node.tagName !== 'img' && node.tagName !== 'source') return;
            const [from, to] = node.tagName === 'img' ? ['src', 'dataSrc'] : ['srcSet', 'dataSrcset'];
            // An `src` is one address, and a `srcset` a list of them, each followed by its size.
            const value = properties[from];
            const addresses = node.tagName === 'img' ? [typeof value === 'string' ? value : ''] : candidates(value);
            const urls = addresses.map((url) => url.replace(/[\t\n\r]/g, ''));
            if (urls.some((url) => FILE_WITH_HOST.test(url))) {
                delete properties[from];
            } else if (urls.some((url) => WEB.test(url))) {
                hold(properties, from, to);
                found = true;
            }
        });
        file.data.hasWebImages = found;
    };
}

function hold(properties: Properties, from: string, to: string): void {
    const value = properties[from];
    properties[to] = Array.isArray(value) ? value.join(', ') : value;
    delete properties[from];
}

/** The addresses in an `src` or a `srcset`. */
function candidates(value: unknown): string[] {
    const list = Array.isArray(value) ? value.map(String) : typeof value === 'string' ? value.split(',') : [];
    return list.map((candidate) => candidate.trim().split(/\s+/)[0] ?? '');
}

declare module 'vfile' {
    interface DataMap {
        hasWebImages: boolean;
    }
}
