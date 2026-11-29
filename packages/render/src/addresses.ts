/**
 * Where links and images point. Before sanitizing, `rehypeLocalPaths` turns Windows paths (`C:\docs\a.md`) into
 * `file:` URLs, which the sanitizer would otherwise drop as an unknown protocol. After it, `rehypeWebImages` holds
 * back images from the web (VIEW-4): their address moves to `data-src` (and a `<source>`'s to `data-srcset`), so
 * nothing loads until the document view allows it.
 * Relative paths and `file:` URLs are left for the document view to resolve against the document (VIEW-3).
 */
import type { Element, Properties, Root } from 'hast';
import type { VFile } from 'vfile';
import { visit } from 'unist-util-visit';

// micromark encodes a backslash in a link's destination as %5C.
const DRIVE_PATH = /^[a-z]:(?:[\\/]|%5c)/i;
const WEB = /^(?:https?:)?\/\//i;

export function rehypeLocalPaths() {
    return (tree: Root) => {
        visit(tree, 'element', (node: Element) => {
            for (const key of ['href', 'src'] as const) {
                const value = node.properties[key];
                if (typeof value === 'string') node.properties[key] = fileUrl(value) ?? value;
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
            if (node.tagName === 'img' && typeof properties.src === 'string' && WEB.test(properties.src)) {
                hold(properties, 'src', 'dataSrc');
                found = true;
            }
            if (node.tagName === 'source' && candidates(properties.srcSet).some((url) => WEB.test(url))) {
                hold(properties, 'srcSet', 'dataSrcset');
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

function candidates(srcSet: unknown): string[] {
    const list = Array.isArray(srcSet) ? srcSet.map(String) : typeof srcSet === 'string' ? srcSet.split(',') : [];
    return list.map((candidate) => candidate.trim().split(/\s+/)[0] ?? '');
}

declare module 'vfile' {
    interface DataMap {
        hasWebImages: boolean;
    }
}
