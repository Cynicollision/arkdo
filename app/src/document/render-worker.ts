// The worker the document view renders in, so rendering never holds up the window (02-architecture.md, How a
// document is shown). Each request carries an id, which its answer repeats.
import { render } from '@arkdo/render';
import type { RenderRequest, RenderResponse } from './render-client.ts';

self.onmessage = async (event: MessageEvent<RenderRequest>) => {
    const { id, source } = event.data;
    let response: RenderResponse;
    try {
        response = { id, result: await render(source) };
    } catch (error) {
        response = { id, error: error instanceof Error ? error.message : String(error) };
    }
    self.postMessage(response);
};
