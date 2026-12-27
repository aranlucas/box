import type { User } from '@box/api';
import { env } from 'cloudflare:workers';
import type { Context } from 'hono';
import { betterAuth } from 'better-auth';
import { bearer } from 'better-auth/plugins';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from './schema.ts';
import { PROVIDER, upstream } from './upstream-auth.ts';
import { PUBLIC_ORIGIN, loginOrigin, randomToken } from '../util.ts';
export type { User };

const validSecret = (value?: string) => (value?.length ?? 0) >= 32;
export function configured() {
  return !!(validSecret(env.BETTER_AUTH_SECRET) && env.AUTH_CLIENT_ID && env.AUTH_CLIENT_SECRET);
}
export function auth(signIn = false, request?: Request) {
  if (!configured()) {
    throw new Error('Missing Box authentication configuration');
  }
  // Session reads stay local even when discovery is unavailable.
  return betterAuth({
    baseURL: request ? loginOrigin(request.url) : PUBLIC_ORIGIN,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(drizzle(env.DB), { provider: 'sqlite', schema }),
    account: {
      encryptOAuthTokens: true,
      accountLinking: { enabled: false, disableImplicitLinking: true },
    },
    session: { expiresIn: 90 * 86400, disableSessionRefresh: true },
    emailAndPassword: { enabled: false },
    plugins: [
      bearer({ requireSignature: true }),
      ...(signIn ? [upstream(env.AUTH_CLIENT_ID, env.AUTH_CLIENT_SECRET)] : []),
    ],
  });
}

export async function resolveUser(headers: Headers, sync = false): Promise<User | null> {
  if (!configured() || (!headers.has('authorization') && !headers.has('cookie'))) {
    return null;
  }
  const session = await auth().api.getSession({ headers });
  if (!session) {
    return null;
  }
  const sub = await env.DB.prepare(
    'SELECT account_id FROM account WHERE user_id=? AND provider_id=?',
  )
    .bind(session.user.id, PROVIDER)
    .first<string>('account_id');
  if (!sub) {
    return null;
  }
  if (sync) {
    await env.DB.prepare(`INSERT INTO users (id,auth_sub,email,name,created_at) VALUES (?,?,?,?,?)
 ON CONFLICT(auth_sub) DO UPDATE SET email=excluded.email,name=excluded.name`)
      .bind(randomToken(12), sub, session.user.email, session.user.name, Date.now())
      .run();
  }
  return env.DB.prepare('SELECT id,email,name FROM users WHERE auth_sub=?').bind(sub).first<User>();
}
export function userFromRequest(c: Context) {
  return resolveUser(c.req.raw.headers);
}
