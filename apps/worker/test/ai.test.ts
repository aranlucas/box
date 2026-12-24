import type { Context, Next } from 'hono';
import { afterEach, expect, test, vi } from 'vitest';
import { extractContents } from '../src/ai.ts';
import app from '../src/index.ts';
import { embedSearchTexts } from '../src/search.ts';
import { matchSpiceFont } from '../src/spice.ts';

vi.mock('cloudflare:workers', () => ({
  env: {
    ZEROROUTER_API_KEY: 'dummy',
    ZEROROUTER_MODEL: 'test-model',
    PHOTOS: { put: vi.fn() },
    DB: {
      batch: vi.fn(),
      prepare: () => ({
        bind: () => ({ first: () => ({ id: 'box' }), all: () => ({ results: [] }) }),
      }),
    },
  },
}));
vi.mock(import('../src/houses.ts'), async (original) => ({
  ...(await original()),
  requireHouse: (_: Context, next: Next) => next(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const photo = {
  apiKey: 'dummy',
  model: 'test-model',
  image: new Uint8Array([255, 216, 255, 42]),
  mediaType: 'image/jpeg',
};

function response(value: unknown) {
  return Response.json({
    id: 'resp_test',
    created_at: 1,
    model: photo.model,
    output: [
      {
        type: 'message',
        id: 'msg_test',
        role: 'assistant',
        content: [{ type: 'output_text', text: JSON.stringify(value), annotations: [] }],
      },
    ],
    usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
  });
}

test('sends image data and parses structured box and spice results', async () => {
  const box = { title: 'cups', room: null, items: [{ name: ' mug ', quantity: 2 }] };
  const spice = { font: 'serif', letterCase: 'upper', name: ' CUMIN ' };
  const send = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(response(box))
    .mockResolvedValueOnce(response(spice));
  vi.stubGlobal('fetch', send);
  expect(await extractContents({ ...photo, existingItems: ['plates'] })).toEqual({
    title: 'Cups',
    room: null,
    items: [{ name: 'mug', quantity: 2 }],
  });
  expect(await matchSpiceFont(photo)).toEqual({ ...spice, name: 'CUMIN' });
  expect(send).toHaveBeenCalledTimes(2);
  for (const [url, init] of send.mock.calls) {
    expect(url).toBe('https://zerorouter.fly.dev/v1/responses');
    expect(new Headers(init?.headers).has('x-zerorouter-omit-trace')).toBe(false);
    expect(init?.body).toContain('data:image/jpeg;base64,/9j/Kg==');
    expect(init?.body).toContain('"type":"input_image"');
  }
  expect(send.mock.calls[0]?.[1]?.body).toContain('plates');
});

test('reads search embeddings from the provider', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json({
      data: [{ embedding: [0, 1], index: 0 }],
      usage: { prompt_tokens: 1, total_tokens: 1 },
    }),
  );
  expect(await embedSearchTexts('dummy', ['cup'])).toEqual([[0, 1]]);
});

const upload = (path: string) => {
  const body = new FormData();
  body.set('photo', new File([photo.image], 'photo.jpg'));
  return app.request(`/api/${path}`, { method: 'POST', body });
};

test.each(['malformed output', 'provider rejection'])(
  '%s preserves both fallbacks without logging provider payloads',
  async (failure) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const send = vi.fn(async () =>
      failure === 'malformed output'
        ? response({ unexpected: 'private content' })
        : Response.json({ error: { message: 'private content' } }, { status: 401 }),
    );
    vi.stubGlobal('fetch', send);
    const box = await upload('boxes');
    expect(box.status).toBe(201);
    expect(await box.json()).toMatchObject({ aiFailed: true });
    const spice = await upload('spice-labels/match');
    expect(spice.status).toBe(502);
    expect(await spice.json()).toEqual({
      error: 'Couldn’t read that label. Try a closer photo, or pick a font yourself.',
    });
    expect(send).toHaveBeenCalledTimes(2);
    expect(log.mock.calls).toEqual([['AI extraction failed'], ['Spice font match failed']]);
  },
);
