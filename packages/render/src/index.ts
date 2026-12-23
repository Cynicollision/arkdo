/**
 * `@arkdo/render` turns a document's Markdown into HTML for the document view, as GitHub renders it (VIEW-1).
 *
 * It has no DOM, Svelte or Tauri in it, so it runs the same in Node, in a browser and in a worker.
 * The pipeline is unified's: Markdown is parsed with GitHub's extensions, turned into HTML with the document's own
 * HTML parsed in (rehype-raw), and then sanitized with GitHub's rules, so nothing in a document can run (APP-5.3).
 * Only Arkdo's own output is added after sanitizing: alert icons, source lines, Mermaid placeholders, math,
 * highlighted code with its Copy button, images' paragraphs and
 * sizes, and held-back web images. Each step is in a file of its own, which says
 * what it does and why.
 */
import rehypeRaw from 'rehype-raw';
import rehypeSanitize from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGemoji from 'remark-gemoji';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { rehypeLocalPaths, rehypeWebImages } from './addresses.ts';
import { rehypeAlertIcons, remarkAlerts } from './alerts.ts';
import { rehypeMermaidPlaceholders, rehypeSourceLines } from './blocks.ts';
import { rehypeCode } from './code.ts';
import { remarkFrontMatterTable } from './front-matter.ts';
import { rehypeHeadingIds, remarkHeadingIds } from './headings.ts';
import { rehypeCrowdedPictures, rehypeImageParagraphs, rehypeImageSizes } from './images.ts';
import { rehypeMath, remarkGithubInlineMath } from './math.ts';
import { rehypeDropForeignClasses, rehypeMarkOwn } from './own-marks.ts';
import { rehypeDropInputs, remarkTagFilter } from './raw-html.ts';
import { schema } from './schema.ts';

/** What `render` returns. */
export interface RenderResult {
    /** HTML that's safe to put in the page as it is. */
    html: string;
    /** Whether the document has images from the web, held back in `data-src` (VIEW-4.2). */
    hasWebImages: boolean;
}

const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMath)
    .use(remarkGithubInlineMath)
    .use(remarkFrontmatter, ['yaml'])
    .use(remarkFrontMatterTable)
    .use(remarkHeadingIds)
    .use(remarkGemoji)
    .use(remarkAlerts)
    .use(remarkTagFilter)
    // Footnotes' ids get no prefix here, since sanitizing adds GitHub's `user-content-` to every id. Their links
    // stay `#fn-1`, as GitHub's do, and the document view finds the prefixed id, as for headings.
    .use(remarkRehype, { allowDangerousHtml: true, clobberPrefix: '' })
    .use(rehypeMarkOwn)
    .use(rehypeRaw)
    .use(rehypeDropForeignClasses)
    .use(rehypeHeadingIds)
    .use(rehypeDropInputs)
    .use(rehypeLocalPaths)
    .use(rehypeSanitize, schema)
    .use(rehypeAlertIcons)
    .use(rehypeCrowdedPictures)
    .use(rehypeImageParagraphs)
    .use(rehypeSourceLines)
    .use(rehypeMermaidPlaceholders)
    .use(rehypeMath)
    .use(rehypeCode)
    .use(rehypeImageSizes)
    .use(rehypeWebImages)
    .use(rehypeStringify)
    .freeze();

/**
 * Renders a document's Markdown as HTML. It's asynchronous because a code block's language is loaded the first time a
 * document uses it.
 */
export async function render(source: string): Promise<RenderResult> {
    const file = await processor.process(source);
    return { html: String(file), hasWebImages: file.data.hasWebImages ?? false };
}

const ESCAPES: Readonly<Record<string, string>> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
};

/** Escapes text so it can go in HTML, as an element's content or an attribute's value, and is never read as markup. */
export function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}
