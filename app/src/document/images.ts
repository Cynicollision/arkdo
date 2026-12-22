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
 *
 * A drive or share that doesn't answer never keeps the document off the screen (APP-4.2): its images on disk are
 * placeholders until the core has said what they are.
 */
import { parseSrcset, writeSrcset } from '@arkdo/render/srcset';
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
    /**
     * What the core said of the document's images before, kept here for the next time, so a reload whose answer is slow
     * keeps showing the images it showed.
     */
    known?: Map<string, ImageAccess>;
}

/** The HTML with its images settled. */
export interface PreparedImages {
    html: string;
    /** When the core was slow to answer, the HTML once it has. */
    later?: Promise<string>;
}

/** How long, in milliseconds, a document waits to be shown for what the core says of its images on disk. */
const IMAGE_WAIT = 250;

/** The class of a placeholder that takes an image's place, with `data-image` saying why. */
export const PLACEHOLDER = 'arkdo-image-placeholder';

export async function prepareImages(html: string, options: ImageOptions): Promise<PreparedImages> {
    const known = options.known ?? new Map<string, ImageAccess>();
    const asked = [...settle(html, options, known).asked];
    if (asked.length === 0) return { html: settle(html, options, known).html };
    const answer = options.allowImages(asked).then((answers) => {
        asked.forEach((path, index) => known.set(path, answers[index] ?? 'missing'));
        return settle(html, options, known).html;
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<undefined>((resolve) => (timer = setTimeout(() => resolve(undefined), IMAGE_WAIT)));
    const settled = await Promise.race([answer, late]);
    clearTimeout(timer);
    return settled === undefined ? { html: settle(html, options, known).html, later: answer } : { html: settled };
}

/**
 * Settles the images by what's `known` of those on disk, and says which there are to ask about. One that isn't known
 * yet is a placeholder.
 */
function settle(
    html: string,
    options: ImageOptions,
    known: ReadonlyMap<string, ImageAccess>,
): { html: string; asked: Set<string> } {
    const template = document.createElement('template');
    template.innerHTML = html;
    const root = template.content;
    const images = [...root.querySelectorAll('img')];
    const sources = [...root.querySelectorAll('source')];

    // Every image on disk the document names, asked about at once.
    const asked = new Set<string>();
    const local = (address: string): string | undefined => {
        const path = imagePath(address, options.documentPath);
        if (path !== undefined) asked.add(path);
        return path;
    };
    const imagePaths = images.map((image) => {
        const src = image.getAttribute('src');
        return src === null ? undefined : local(src);
    });
    const sourceSets = sources.map((source) =>
        parseSrcset(source.getAttribute('srcset') ?? '').map(({ address, size }) => ({ path: local(address), size })),
    );
    const allowed = (path: string | undefined): path is string => path !== undefined && known.get(path) === 'allowed';
    const waits = (path: string | undefined): boolean => path !== undefined && !known.has(path);
    /** The pictures with a source that isn't known yet. */
    const waiting = new Set<Element | null>();

    sources.forEach((source, index) => {
        const held = source.getAttribute('data-srcset');
        if (held !== null) {
            source.removeAttribute('data-srcset');
            if (options.loadWebImages) source.setAttribute('srcset', webImageSrcset(held));
            else source.remove();
            return;
        }
        const set = sourceSets[index] ?? [];
        if (set.some(({ path }) => waits(path))) waiting.add(source.closest('picture'));
        const kept = set.filter(({ path }) => allowed(path));
        if (kept.length === 0) source.remove();
        else
            source.setAttribute(
                'srcset',
                writeSrcset(kept.map(({ path, size }) => ({ address: options.assetUrl(path ?? ''), size }))),
            );
    });

    const isAlone = aloneness();
    const hasSource = once((picture) => picture.querySelector('source') !== null);
    images.forEach((image, index) => {
        const held = image.getAttribute('data-src');
        if (held !== null) {
            image.removeAttribute('data-src');
            if (options.loadWebImages) image.setAttribute('src', webImageAddress(held));
            else replace(image, 'held', held, isAlone(image));
            return;
        }
        const src = image.getAttribute('src');
        const path = imagePaths[index];
        const picture = image.closest('picture');
        if (allowed(path)) image.setAttribute('src', options.assetUrl(path));
        // A picture with a source left shows that source, so its image stays, without an address of its own.
        else if (picture && hasSource(picture)) image.removeAttribute('src');
        else {
            const wait = waits(path) || (picture !== null && waiting.has(picture));
            replace(image, wait ? 'waiting' : 'missing', path ?? src ?? '', isAlone(image));
        }
    });

    return { html: template.innerHTML, asked };
}

/**
 * Puts a placeholder in an image's place: its alt text after an icon, and where the
 * image is from when hovered. An image alone in its paragraph (or in a link alone in one) gets a block placeholder.
 */
function replace(image: HTMLImageElement, why: 'held' | 'missing' | 'waiting', address: string, alone: boolean): void {
    const placeholder = document.createElement('span');
    placeholder.className = PLACEHOLDER;
    placeholder.dataset.image = why;
    if (alone) placeholder.dataset.block = '';
    const alt = image.getAttribute('alt') ?? '';
    // Kept for the outline, which names a heading by its images' alt text (VIEW-8.1).
    placeholder.dataset.alt = alt;
    const label = {
        held: alt || 'Image from the web',
        missing: `${alt || 'Image'} (not found)`,
        waiting: alt || 'Image',
    }[why];
    placeholder.setAttribute('role', 'img');
    placeholder.setAttribute('aria-label', label);
    if (address !== '') placeholder.title = address;
    placeholder.innerHTML = icon(why === 'missing' ? icons.alert : icons.image);
    const text = document.createElement('span');
    text.textContent = label;
    placeholder.append(text);
    image.replaceWith(placeholder);
}

/** Works something out once for each element, for what thousands of images in one paragraph would all ask of it. */
function once<T>(work: (element: Element) => T): (element: Element) => T {
    const known = new Map<Element, T>();
    return (element) => {
        const before = known.get(element);
        if (before !== undefined) return before;
        const result = work(element);
        known.set(element, result);
        return result;
    };
}

/**
 * Tells whether an image is alone in its paragraph. What an element holds is looked at once, which stays right while
 * its images are replaced, since a placeholder counts as its image did.
 */
function aloneness(): (image: Element) => boolean {
    const holdsOne = once((parent) => {
        let held = 0;
        for (let node = parent.firstChild; node && held < 2; node = node.nextSibling) {
            const counts =
                node.nodeType === Node.TEXT_NODE
                    ? (node.textContent ?? '').trim() !== ''
                    : !(node instanceof Element && node.tagName === 'SOURCE');
            if (counts) held++;
        }
        return held === 1;
    });
    return (image) => {
        let parent = image.parentElement;
        while (parent && (parent.tagName === 'A' || parent.tagName === 'PICTURE') && holdsOne(parent)) {
            parent = parent.parentElement;
        }
        return parent?.tagName === 'P' && holdsOne(parent);
    };
}

function icon(path: string): string {
    return `<svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><path d="${path}"/></svg>`;
}
