import { render } from '@arkdo/render';
import '@arkdo/render/document.css';
import { afterEach, expect, test } from 'vitest';
import '../theme.css';

let host: HTMLElement | undefined;

afterEach(() => host?.remove());

async function show(markdown: string, width: number): Promise<HTMLElement> {
    host = document.createElement('article');
    host.className = 'arkdo-document';
    host.style.width = `${width}px`;
    host.innerHTML = (await render(markdown)).html;
    document.body.append(host);
    return host;
}

const wide = 'word '.repeat(80).trim();

test('VIEW-2.4 a wide table or code block scrolls within itself, and the document never scrolls sideways', async () => {
    const table = `| ${Array.from({ length: 12 }, (_, i) => `column ${i}`).join(' | ')} |\n|${'---|'.repeat(12)}\n| ${'x | '.repeat(12)}`;
    const article = await show(`${table}\n\n\`\`\`\n${wide.replaceAll(' ', '_')}\n\`\`\`\n\n${wide}`, 400);

    expect(article.scrollWidth).toBeLessThanOrEqual(article.clientWidth);
    for (const selector of ['table', 'pre']) {
        const block = article.querySelector<HTMLElement>(selector);
        expect(block?.clientWidth).toBeLessThanOrEqual(400);
        expect(block?.scrollWidth).toBeGreaterThan(400);
    }
});
