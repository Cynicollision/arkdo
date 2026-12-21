/**
 * A document's images, settled before its HTML reaches the page, so nothing loads that shouldn't and a reload of
 * the same document gives the same HTML, which the patch then leaves alone (VIEW-5.3).
 *
 * - An image on disk (VIEW-3.6) is let through the asset protocol by the core, one file at a time, and loads from
 *   there. One that's missing, or isn't an image, becomes a placeholder with its alt text, marked as missing.
 * - A web image (VIEW-4), which the renderer held back in `data-src` (a `<source>`'s in `data-srcset`), loads only
 *   when web images are allowed, and is a placeholder otherwise.
 *
 * The HTML is parsed into a `<template>`, whose images never load, and changed there.
 */
import type { ImageAccess } from '../lib/core.ts';
import { icons } from '../lib/icons.ts';
import { imagePath, webImageAddress, webImageSrcset } from './addresses.ts';

export interface ImageOptions {
    /** The document's own path, which relative images are resolved against. */
    documentPath: string;
    /** Whether web images load (VIEW-4). */
    loadWebImages: boolean;
    /** Lets the asset protocol serve these files, and says what each one is. */
    allowImages: (paths: string[]) => Promise<ImageAccess[]>;
    /** The address the asset protocol serves a file at. */
    assetUrl: (path: string) => string;
}

/** The class of a placeholder that takes an image's place, with `data-image` saying why. */
export const PLACEHOLDER = 'arkdo-image-placeholder';

export async function prepareImages(html: string, options: ImageOptions): Promise<string> {
    const template = document.createElement('template');
    template.innerHTML = html;
    const root = template.content;
    const images = [...root.querySelectorAll('img')];
    const sources = [...root.querySelectorAll('source')];

    // Every image on disk the document names, asked about at once.
    const paths = new Map<string, ImageAccess>();
    const local = (address: string): string | undefined => {
        const path = imagePath(address, options.documentPath);
        if (path !== undefined) paths.set(path, 'missing');
        return path;
    };
    const imagePaths = images.map((image) => {
        const src = image.getAttribute('src');
        return src === null ? undefined : local(src);
    });
    const sourceSets = sources.map((source) =>
        candidates(source.getAttribute('srcset') ?? '').map(([address, size]) => ({ path: local(address), size })),
    );
    if (paths.size > 0) {
        const asked = [...paths.keys()];
        const answers = await options.allowImages(asked);
        asked.forEach((path, index) => paths.set(path, answers[index] ?? 'missing'));
    }
    const allowed = (path: string | undefined): path is string => path !== undefined && paths.get(path) === 'allowed';

    sources.forEach((source, index) => {
        const held = source.getAttribute('data-srcset');
        if (held !== null) {
            source.removeAttribute('data-srcset');
            if (options.loadWebImages) source.setAttribute('srcset', webImageSrcset(held));
            else source.remove();
            return;
        }
        const kept = (sourceSets[index] ?? []).filter(({ path }) => allowed(path));
        if (kept.length === 0) source.remove();
        else
            source.setAttribute(
                'srcset',
                kept.map(({ path, size }) => `${options.assetUrl(path ?? '')}${size}`).join(', '),
            );
    });

    images.forEach((image, index) => {
        const held = image.getAttribute('data-src');
        if (held !== null) {
            image.removeAttribute('data-src');
            if (options.loadWebImages) image.setAttribute('src', webImageAddress(held));
            else replace(image, 'held', held);
            return;
        }
        const src = image.getAttribute('src');
        const path = imagePaths[index];
        if (allowed(path)) image.setAttribute('src', options.assetUrl(path));
        // A picture with a source left shows that source, so its image stays, without an address of its own.
        else if (image.closest('picture')?.querySelector('source')) image.removeAttribute('src');
        else replace(image, 'missing', path ?? src ?? '');
    });

    return template.innerHTML;
}

/** The addresses in a `srcset`, each with what follows it (its size, with the space before it). */
function candidates(srcset: string): [string, string][] {
    return srcset
        .split(',')
        .map((candidate) => candidate.trim())
        .filter((candidate) => candidate !== '')
        .map((candidate) => {
            const [address = '', ...size] = candidate.split(/\s+/);
            return [address, size.map((part) => ` ${part}`).join('')];
        });
}

/**
 * Puts a placeholder in an image's place: its alt text after an icon, and where the
 * image is from when hovered. An image alone in its paragraph (or in a link alone in one) gets a block placeholder.
 */
function replace(image: HTMLImageElement, why: 'held' | 'missing', address: string): void {
    const placeholder = document.createElement('span');
    placeholder.className = PLACEHOLDER;
    placeholder.dataset.image = why;
    if (isAlone(image)) placeholder.dataset.block = '';
    const alt = image.getAttribute('alt') ?? '';
    // Kept for the outline, which names a heading by its images' alt text (VIEW-8.1).
    placeholder.dataset.alt = alt;
    const label = why === 'held' ? alt || 'Image from the web' : `${alt || 'Image'} (not found)`;
    placeholder.setAttribute('role', 'img');
    placeholder.setAttribute('aria-label', label);
    if (address !== '') placeholder.title = address;
    placeholder.innerHTML = icon(why === 'held' ? icons.image : icons.alert);
    const text = document.createElement('span');
    text.textContent = label;
    placeholder.append(text);
    image.replaceWith(placeholder);
}

function isAlone(element: Element): boolean {
    let child = element;
    let parent = element.parentElement;
    while (parent && (parent.tagName === 'A' || parent.tagName === 'PICTURE') && onlyChild(parent, child)) {
        child = parent;
        parent = parent.parentElement;
    }
    return parent?.tagName === 'P' && onlyChild(parent, child);
}

function onlyChild(parent: Element, child: Element): boolean {
    return [...parent.childNodes].every(
        (node) =>
            node === child ||
            (node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() === '') ||
            (node instanceof Element && node.tagName === 'SOURCE'),
    );
}

function icon(path: string): string {
    return `<svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><path d="${path}"/></svg>`;
}
