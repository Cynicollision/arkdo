import { describe, expect, test } from 'vitest';
import { escapeHtml, render } from './index.ts';

describe('escapeHtml', () => {
    test('escapes the characters that HTML reads as markup', () => {
        expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
            '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
        );
    });

    test('leaves other text alone', () => {
        expect(escapeHtml('# Title — ünïcode 🙂\n')).toBe('# Title — ünïcode 🙂\n');
    });
});

describe('render', () => {
    test('shows the source as preformatted text', () => {
        expect(render('# Title\n\nSome *text*.').html).toBe('<pre class="arkdo-source"># Title\n\nSome *text*.</pre>');
    });

    test('never passes markup in the source through', () => {
        const { html } = render('<script>alert(1)</script><img src=x onerror=alert(1)>');
        expect(html).not.toContain('<script');
        expect(html).not.toContain('<img');
    });
});
