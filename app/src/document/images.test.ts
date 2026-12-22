import { render } from '@arkdo/render';
import { expect, test } from 'vitest';
import type { ImageAccess } from '../lib/core.ts';
import { prepareImages, type ImageOptions } from './images.ts';

const documentPath = 'C:\\docs\\a.md';

function options(answers: Record<string, ImageAccess>, loadWebImages = false): ImageOptions & { asked: string[][] } {
    const asked: string[][] = [];
    return {
        asked,
        documentPath,
        loadWebImages,
        allowImages: (paths) => {
            asked.push(paths);
            return Promise.resolve(paths.map((path) => answers[path] ?? 'missing'));
        },
        assetUrl: (path) => `asset://${path}`,
    };
}

async function settle(markdown: string, settings: ImageOptions): Promise<HTMLElement> {
    const article = document.createElement('article');
    article.innerHTML = (await prepareImages((await render(markdown)).html, settings)).html;
    return article;
}

test('VIEW-3.6 an image on disk is let through and loads from the asset protocol', async () => {
    const settings = options({ 'C:\\docs\\images\\a.png': 'allowed', 'C:\\images\\b.png': 'allowed' });
    const article = await settle('![A](images/a.png) ![B](C:\\images\\b.png) ![A again](images/a.png)', settings);
    expect([...article.querySelectorAll('img')].map((image) => image.getAttribute('src'))).toEqual([
        'asset://C:\\docs\\images\\a.png',
        'asset://C:\\images\\b.png',
        'asset://C:\\docs\\images\\a.png',
    ]);
    expect(settings.asked).toEqual([['C:\\docs\\images\\a.png', 'C:\\images\\b.png']]);
});

test('VIEW-3.6 a missing image shows its alt text, marked as missing', async () => {
    const article = await settle(
        '![A diagram](gone.png)\n\nText ![inline](notes.txt) here.',
        options({ 'C:\\docs\\notes.txt': 'notImage' }),
    );
    expect(article.querySelector('img')).toBeNull();
    const [block, inline] = article.querySelectorAll<HTMLElement>('.arkdo-image-placeholder');
    expect(block?.dataset.image).toBe('missing');
    expect(block?.textContent).toBe('A diagram (not found)');
    expect(block?.title).toBe('C:\\docs\\gone.png');
    expect(block?.hasAttribute('data-block')).toBe(true);
    expect(inline?.hasAttribute('data-block')).toBe(false);
    expect(inline?.getAttribute('aria-label')).toBe('inline (not found)');
});

test('VIEW-4.2 a web image is held back as a placeholder with its alt text, and nothing is asked of the core', async () => {
    const settings = options({});
    const article = await settle('![Chart](https://example.com/chart.png)', settings);
    expect(article.querySelector('img')).toBeNull();
    const placeholder = article.querySelector<HTMLElement>('.arkdo-image-placeholder');
    expect(placeholder?.dataset.image).toBe('held');
    expect(placeholder?.textContent).toBe('Chart');
    expect(article.innerHTML).not.toMatch(/\ssrc=/);
    expect(settings.asked).toEqual([]);
});

test('VIEW-4.3 allowed web images load, protocol-relative ones over https', async () => {
    const article = await settle('![A](https://example.com/a.png) ![B](//example.com/b.png)', options({}, true));
    expect([...article.querySelectorAll('img')].map((image) => image.getAttribute('src'))).toEqual([
        'https://example.com/a.png',
        'https://example.com/b.png',
    ]);
    expect(article.querySelector('[data-src]')).toBeNull();
});

test('VIEW-4.2 a picture’s web sources are held back with its image', async () => {
    const html =
        '<picture><source media="(prefers-color-scheme: dark)" srcset="https://example.com/dark.png"><img src="https://example.com/light.png" alt="Logo"></picture>';
    const held = await settle(html, options({}));
    expect(held.querySelector('source')).toBeNull();
    expect(held.querySelector('.arkdo-image-placeholder')?.textContent).toBe('Logo');
    const loaded = await settle(html, options({}, true));
    expect(loaded.querySelector('source')?.getAttribute('srcset')).toBe('https://example.com/dark.png');
    expect(loaded.querySelector('img')?.getAttribute('src')).toBe('https://example.com/light.png');
});

test('VIEW-3.6 a picture’s local sources load from the asset protocol', async () => {
    const html =
        '<picture><source media="(prefers-color-scheme: dark)" srcset="dark.png 2x"><img src="light.png" alt="Logo"></picture>';
    const article = await settle(html, options({ 'C:\\docs\\dark.png': 'allowed', 'C:\\docs\\light.png': 'allowed' }));
    expect(article.querySelector('source')?.getAttribute('srcset')).toBe('asset://C:\\docs\\dark.png 2x');
    expect(article.querySelector('img')?.getAttribute('src')).toBe('asset://C:\\docs\\light.png');
});

test('VIEW-3.6 a picture whose image has no address of its own still shows its source', async () => {
    const html = '<picture><source srcset="dark.png"><img alt="Logo"></picture>';
    const article = await settle(html, options({ 'C:\\docs\\dark.png': 'allowed' }));
    expect(article.querySelector('picture img')?.getAttribute('alt')).toBe('Logo');
    expect(article.querySelector('.arkdo-image-placeholder')).toBeNull();
});

test('VIEW-3.6 a picture’s source whose name has a comma loads', async () => {
    const html = '<picture><source srcset="a,b.png 1x, big,b.png 2x"><img src="light.png" alt="Logo"></picture>';
    const article = await settle(html, options({ 'C:\\docs\\a,b.png': 'allowed', 'C:\\docs\\big,b.png': 'allowed' }));
    expect(article.querySelector('source')?.getAttribute('srcset')).toBe(
        'asset://C:\\docs\\a,b.png 1x, asset://C:\\docs\\big,b.png 2x',
    );
});

test('APP-4.1 thousands of images in one paragraph are settled quickly', async () => {
    const many = 20_000;
    for (const [why, image] of [
        ['held', '<img data-src="https://example.com/a.png">'],
        ['missing', '<img src="gone.png">'],
    ] as const) {
        const start = performance.now();
        const { html } = await prepareImages(`<p>${image.repeat(many)}</p>`, options({}));
        // Going through the whole paragraph for each takes 9 s or more, and once takes a quarter of a second.
        expect(performance.now() - start, why).toBeLessThan(4_000);
        expect(html.split(`data-image="${why}"`)).toHaveLength(many + 1);
        expect(html).not.toContain('data-block');
    }
});

test('VIEW-5.3 settling the same HTML twice gives the same HTML', async () => {
    const markdown = '![A](a.png) ![B](gone.png) ![C](https://example.com/c.png)';
    const settings = options({ 'C:\\docs\\a.png': 'allowed' });
    const html = (await render(markdown)).html;
    expect(await prepareImages(html, settings)).toEqual(await prepareImages(html, settings));
});

test('APP-4.2 images on a drive that’s slow to answer are placeholders until it does', async () => {
    let answer: (answers: ImageAccess[]) => void = () => undefined;
    const settings = { ...options({}), allowImages: () => new Promise<ImageAccess[]>((resolve) => (answer = resolve)) };
    const markdown =
        '![A](a.png)\n\n![Gone](gone.png)\n\n<picture><source srcset="b.png"><img alt="B" src="b2.png"></picture>';
    const prepared = await prepareImages((await render(markdown)).html, settings);
    const article = document.createElement('article');
    const placeholders = () =>
        [...article.querySelectorAll<HTMLElement>('[data-image]')].map(({ dataset, textContent }) => [
            dataset.image,
            textContent,
        ]);
    article.innerHTML = prepared.html;
    expect(article.querySelector('img')).toBeNull();
    expect(placeholders()).toEqual([
        ['waiting', 'A'],
        ['waiting', 'Gone'],
        ['waiting', 'B'],
    ]);
    answer(['allowed', 'missing', 'missing', 'allowed']);
    article.innerHTML = (await prepared.later) ?? '';
    expect(article.querySelectorAll('img')).toHaveLength(2);
    expect(placeholders()).toEqual([['missing', 'Gone (not found)']]);
});
