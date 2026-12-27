import { createOpenAI } from '@ai-sdk/openai';

declare const BX_OFFLINE_AI: boolean;

/** ZeroRouter picks the model for each request. */
export const MODEL = 'auto';

// Requests go to ZeroRouter, which is OpenAI-compatible. The local API and browser harness must
// never send it photos or search text.
export function provider(apiKey: string) {
  return createOpenAI({
    apiKey,
    baseURL: 'https://router.lucasarango.space/v1',
    fetch: BX_OFFLINE_AI
      ? () =>
          Promise.resolve(Response.json({ error: { message: 'Offline test' } }, { status: 401 }))
      : undefined,
  });
}
