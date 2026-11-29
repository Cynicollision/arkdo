/**
 * The fake disk for `npm run dev:web`: a welcome document, and the renderer's fixtures beside it, which the
 * welcome document links to, for comparing the app's rendering with GitHub's (05-testing.md). Only the web mode's
 * build loads this.
 */
import { welcomePath } from './fake-core.ts';

const fixtures = import.meta.glob<string>('../../../packages/render/fixtures/*.md', {
    query: '?raw',
    import: 'default',
    eager: true,
});

const folder = 'C:\\fake\\fixtures';

export function webFiles(): Record<string, string> {
    const names = Object.keys(fixtures)
        .map((path) => path.replace(/^.*\//, ''))
        .sort();
    const files: Record<string, string> = { [welcomePath]: welcome(names) };
    for (const [path, text] of Object.entries(fixtures)) files[`${folder}\\${path.replace(/^.*\//, '')}`] = text;
    return files;
}

function welcome(names: string[]): string {
    return `# Welcome

This is the fake core's document, for \`npm run dev:web\`. In the browser's console,
\`fakeCore.setFile(path, text)\` changes a file as an editor would, and \`fakeCore.deleteFile(path)\` deletes it.
A Markdown file dropped on the page opens.

## The renderer's fixtures

${names.map((name) => `- [${name}](fixtures/${name})`).join('\n')}

\`\`\`ts
const answer: number = 42;
\`\`\`

Math: $e^{i\\pi} + 1 = 0$
`;
}
