import { createOpenAI } from '@ai-sdk/openai';

declare const BX_OFFLINE_AI: boolean;

// Requests go to ZeroRouter, which is OpenAI-compatible. The local API and browser harness must
// never send it photos or search text.
export function provider(apiKey: string) {
  return createOpenAI({
    apiKey,
    baseURL: 'https://zerorouter.fly.dev/v1',
    // ZeroRouter stores whole requests by default. Keep only request metadata, not photos.
    headers: { 'x-zerorouter-omit-trace': '1' },
    fetch: BX_OFFLINE_AI
      ? () =>
          Promise.resolve(Response.json({ error: { message: 'Offline test' } }, { status: 401 }))
      : undefined,
  });
}
