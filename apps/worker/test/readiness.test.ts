import { afterEach, expect, it, vi } from 'vitest';
import { checkWorker } from './readiness.ts';

const origin = 'http://127.0.0.1:31000';
const authorize = 'http://127.0.0.1:32000/api/auth/oauth2/authorize';
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });
const ours = () => redirect(`${authorize}?client_id=current&state=abc`);

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  ['unrelated listener', new Response(null, { status: 404 })],
  ['generic success', new Response(null)],
  ['another run', redirect(`${authorize}?client_id=old`)],
  ['another issuer', redirect(`${origin}/other?client_id=current`)],
])('rejects %s', async (_, response) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
  await expect(checkWorker(origin, authorize, 'current', () => true)).rejects.toThrow();
});

it('accepts only the local login redirect without following it', async () => {
  const request = vi.fn().mockResolvedValue(ours());
  vi.stubGlobal('fetch', request);
  await checkWorker(origin, authorize, 'current', () => true);
  expect(request).toHaveBeenCalledWith(
    `${origin}/auth/login`,
    expect.objectContaining({ redirect: 'manual' }),
  );
});

it('rejects a response if the child died during the request', async () => {
  let alive = true;
  vi.stubGlobal('fetch', () => {
    alive = false;
    return ours();
  });
  await expect(checkWorker(origin, authorize, 'current', () => alive)).rejects.toThrow();
});
