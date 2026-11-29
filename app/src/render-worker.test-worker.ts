// A worker that renders whatever Markdown it's sent, for render-worker.test.ts. It shows `@arkdo/render` runs
// without a DOM, code highlighting and math included (02-architecture.md, How a document is shown).
import { render } from '@arkdo/render';

self.onmessage = async (event: MessageEvent<string>) => {
    self.postMessage(await render(event.data));
};
