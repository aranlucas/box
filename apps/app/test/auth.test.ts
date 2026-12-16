import * as SecureStore from 'expo-secure-store';
import { afterEach, expect, test, vi } from 'vitest';

vi.mock('expo-crypto', () => ({}));
vi.mock('expo-web-browser', () => ({}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => 'test-token'),
  deleteItemAsync: vi.fn(async () => {}),
}));
vi.mock('../src/lib/config', () => ({ API_BASE: 'http://localhost' }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.resetModules();
});

test.each(['offline', 'server error'])('native logout can be retried after %s', async (failure) => {
  const { authHeader, signOut } = await import('../src/lib/auth');
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', request);
  if (failure === 'offline') {
    request.mockRejectedValueOnce(new Error('offline'));
  } else {
    request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  }
  await expect(signOut()).rejects.toThrow('try again');
  expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();

  request.mockResolvedValueOnce(new Response());
  await signOut();
  expect(request).toHaveBeenLastCalledWith('http://localhost/auth/logout', {
    method: 'POST',
    headers: { authorization: 'Bearer test-token' },
  });
  expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('session-token');
  expect(await authHeader()).toEqual({});
});
