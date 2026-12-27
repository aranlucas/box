import { env } from 'cloudflare:workers';
import { Hono, type Context } from 'hono';
import { symmetricEncrypt, symmetricDecrypt } from 'better-auth/crypto';
import { z } from 'zod';
import {
  allow,
  body,
  randomToken,
  s256,
  safeReturnPath,
  sha256Hex,
  PUBLIC_ORIGIN,
} from '../util.ts';
import { auth, configured, resolveUser } from './session.ts';
import { PROVIDER } from './upstream-auth.ts';

export const authRoutes = new Hono();
const nativeError = `${PUBLIC_ORIGIN}/auth/native/error`;
const nativePrefix = `${PUBLIC_ORIGIN}/auth/native/complete?challenge=`;
function cookies(c: Context, response: Response) {
  for (const cookie of response.headers.getSetCookie()) {
    c.header('Set-Cookie', cookie, { append: true });
  }
}

authRoutes.get('/auth/login', async (c) => {
  if (!(await allow(env.LOGIN_LIMIT, 'login', c))) {
    return c.text('Too many sign-in attempts.', 429);
  }
  if (!configured()) {
    return c.text('Missing Box authentication configuration', 503);
  }
  const challenge = c.req.query('native_challenge');
  if (challenge && !/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
    return c.text('Invalid challenge', 400);
  }
  // Better Auth stores callbackURL with the browser-bound state. Only native
  // requests get an absolute callback, so a web return path cannot select it.
  const callbackURL = challenge ? nativePrefix + challenge : safeReturnPath(c.req.query('return'));
  const res = await auth(true, c.req.raw).api.signInSocial({
    body: {
      provider: PROVIDER,
      callbackURL,
      errorCallbackURL: challenge ? nativeError : undefined,
      disableRedirect: true,
    },
    asResponse: true,
  });
  const result = await res.json<{ url?: string }>();
  if (!res.ok || !result.url) {
    return c.text('Sign-in unavailable', 503);
  }
  cookies(c, res);
  return c.redirect(result.url);
});

// Expose only the configured callback, never the general account or sign-in API.
authRoutes.get('/api/auth/callback/sidequest', async (c) => {
  const fail = () => c.redirect('/?auth_error=sign_in_failed');
  if (!configured()) {
    return fail();
  }
  const res = await auth(true, c.req.raw).handler(c.req.raw);
  const token = res.headers.get('set-auth-token');
  const location = res.headers.get('location');
  if (!token && location?.startsWith(`${nativeError}?`)) {
    return c.redirect('boxes://auth?error=sign_in_failed');
  }
  if (
    !token ||
    !location ||
    !(await resolveUser(new Headers({ Authorization: `Bearer ${token}` }), true))
  ) {
    return fail();
  }
  if (location.startsWith(nativePrefix)) {
    const challenge = location.slice(nativePrefix.length);
    const code = randomToken();
    const encrypted = await symmetricEncrypt({ key: env.BETTER_AUTH_SECRET, data: token });
    await env.DB.batch([
      env.DB.prepare('DELETE FROM native_codes WHERE expires_at<=?').bind(Date.now()),
      env.DB.prepare(
        'INSERT INTO native_codes(code_hash,encrypted_token,challenge,expires_at) VALUES (?,?,?,?)',
      ).bind(await sha256Hex(code), encrypted, challenge, Date.now() + 60000),
    ]);
    return c.redirect(`boxes://auth?code=${code}`);
  }
  cookies(c, res);
  return c.redirect(safeReturnPath(location));
});

const proof = z.string().min(1);
authRoutes.post('/auth/native/exchange', async (c) => {
  const { code, verifier } = await body(c, z.object({ code: proof, verifier: proof }));
  const row = await env.DB.prepare('DELETE FROM native_codes WHERE code_hash=? RETURNING *')
    .bind(await sha256Hex(code))
    .first<{ challenge: string; encrypted_token: string; expires_at: number }>();
  if (row && row.expires_at > Date.now() && row.challenge === (await s256(verifier))) {
    const token = await symmetricDecrypt({
      key: env.BETTER_AUTH_SECRET,
      data: row.encrypted_token,
    });
    if (await resolveUser(new Headers({ Authorization: `Bearer ${token}` }))) {
      return c.json({ token });
    }
  }
  return c.json({ error: 'Invalid or expired code' }, 400);
});
authRoutes.post('/auth/logout', async (c) => {
  const failed = () => c.json({ error: 'Could not confirm sign-out. Please try again.' }, 503);
  try {
    const { api } = auth();
    const headers = c.req.raw.headers;
    const current = await api.getSession({ headers, query: { disableCookieCache: true } });
    const res = await api.signOut({ headers, asResponse: true });
    if (!res.ok) {
      return failed();
    }
    // Better Auth can report success and clear the cookie even if deletion failed.
    // Keep the credential available for retry until D1 confirms revocation.
    if (current) {
      const active = await env.DB.prepare('SELECT 1 FROM session WHERE token=? AND expires_at>?')
        .bind(current.session.token, Date.now())
        .first();
      if (active) {
        return failed();
      }
    }
    cookies(c, res);
    return c.json({ ok: true });
  } catch {
    return failed();
  }
});
