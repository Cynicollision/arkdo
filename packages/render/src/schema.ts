/**
 * What a document's HTML may keep (VIEW-1.8, APP-5.3): GitHub's own sanitizing rules, as `hast-util-sanitize`
 * ships them, with four changes. Arkdo's alerts keep their classes (a document's own HTML has lost all of its classes
 * by then, in own-marks.ts). `<mark>` and a list's `type` are kept, as GitHub keeps them. Links and images may point at
 * `file:` URLs, which `rehypeLocalPaths` makes from Windows paths. And `accesskey` is removed, so a document can't take
 * over the app's keyboard shortcuts.
 */
import { defaultSchema, type Schema } from 'hast-util-sanitize';

const attributes = defaultSchema.attributes ?? {};
const protocols = defaultSchema.protocols ?? {};

export const schema: Schema = {
    ...defaultSchema,
    tagNames: [...(defaultSchema.tagNames ?? []), 'mark'],
    attributes: {
        ...attributes,
        div: [
            ...(attributes.div ?? []),
            ['className', 'markdown-alert', /^markdown-alert-(?:note|tip|important|warning|caution)$/],
        ],
        ol: [...(attributes.ol ?? []), 'type'],
        ul: [...(attributes.ul ?? []), 'type'],
        li: [...(attributes.li ?? []), 'type'],
        p: [...(attributes.p ?? []), ['className', 'markdown-alert-title']],
        '*': (attributes['*'] ?? []).filter((name) => name !== 'accessKey'),
    },
    protocols: {
        ...protocols,
        href: [...(protocols.href ?? []), 'file'],
        src: [...(protocols.src ?? []), 'file'],
    },
};
