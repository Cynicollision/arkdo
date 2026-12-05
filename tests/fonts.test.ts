/**
 * The Content Security Policy lets fonts load only from the app itself, so the build must never inline one as a
 * `data:` URL, as Vite does with small files: KaTeX's smallest font is under its limit.
 */
import { readFileSync } from 'node:fs';
import type { UserConfig } from 'vite';
import { expect, test } from 'vitest';
import config from '../app/vite.config.ts';

test('VIEW-1.5 the build never inlines a font, which the Content Security Policy would block', () => {
    const limit = (config as UserConfig).build?.assetsInlineLimit;
    expect(typeof limit).toBe('function');
    const inline = limit as (file: string, content: Buffer) => boolean | undefined;
    const small = Buffer.alloc(1000);
    for (const font of ['KaTeX_Size3-Regular.woff2', 'a.woff', 'a.ttf', 'a.otf']) {
        expect(inline(`/node_modules/katex/dist/fonts/${font}`, small), font).toBe(false);
    }
    // Anything else is left to Vite's own rule.
    expect(inline('/src/icon.svg', small)).toBeUndefined();

    const tauri = JSON.parse(readFileSync('app/src-tauri/tauri.conf.json', 'utf8')) as {
        app: { security: { csp: Record<string, string> } };
    };
    expect(tauri.app.security.csp['font-src']).toBe("'self'");
});
