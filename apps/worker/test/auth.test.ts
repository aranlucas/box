import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { AuthorizationResponseError } from 'oauth4webapi';
import { beforeAll, describe, expect, test } from 'vitest';
import {
  authorizeUrl,
  authServer,
  completeSignIn,
  ISSUER,
  newSignIn,
  REDIRECT_URI,
} from '../src/auth/oidc.ts';
import { s256, safeReturnPath } from '../src/util.ts';

describe('safeReturnPath', () => {
  test('keeps same-origin paths', () => expect(safeReturnPath('/b/X')).toBe('/b/X'));
  test('rejects protocol-relative URLs', () => expect(safeReturnPath('//evil.com')).toBe('/'));
  test('rejects a protocol-relative return even on this host', () =>
    expect(safeReturnPath('//bx.aranlucas.workers.dev/b/X')).toBe('/'));
  test('rejects absolute URLs', () => expect(safeReturnPath('https://evil.com')).toBe('/'));
  test('rejects backslash tricks', () => expect(safeReturnPath('/\\evil.com')).toBe('/'));
  test('defaults when missing', () => expect(safeReturnPath(undefined)).toBe('/'));
  test('rejects tab-smuggled protocol-relative URLs', () =>
    expect(safeReturnPath('/\t/evil.com')).toBe('/'));
  test('rejects newline-smuggled protocol-relative URLs', () =>
    expect(safeReturnPath('/\n/evil.com')).toBe('/'));
  test('rejects paths that normalize to protocol-relative', () =>
    expect(safeReturnPath('/a/..//evil.com')).toBe('/'));
  test('rejects dot-segment tricks that normalize to //', () =>
    expect(safeReturnPath('/./%2e/..//evil.com')).toBe('/'));
  test('keeps query and hash', () =>
    expect(safeReturnPath('/invite/abc?x=1#y')).toBe('/invite/abc?x=1#y'));
});

test('s256 matches the RFC 7636 test vector', async () => {
  expect(await s256('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
    'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  );
});

const CLIENT = { clientId: 'cid', clientSecret: 'sec' };
const PENDING = {
  state: 'st',
  nonce: 'n1',
  verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
};
const callback = (params: Record<string, string>) =>
  new URL(
    `${REDIRECT_URI}?${new URLSearchParams({ code: 'c1', state: 'st', iss: ISSUER, ...params }).toString()}`,
  );
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** A fake auth service: discovery, token and userinfo endpoints, recording every call. */
let signingKey: CryptoKey;
function fakeAuthService(opts: {
  scope?: string | null;
  issuer?: string;
  alg?: string;
  key?: CryptoKey;
  idToken: () => Promise<string>;
  userinfo?: () => Response;
  token?: () => Response;
}) {
  const calls: { url: string; headers: Headers; form: Record<string, string> }[] = [];
  const fetchImpl: typeof fetch = async (input, init = {}) => {
    const url = input instanceof Request ? input.url : String(input);
    calls.push({
      url,
      headers: new Headers(init.headers),
      form: init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : {},
    });
    if (url === `${ISSUER}/.well-known/openid-configuration`) {
      return json({
        issuer: opts.issuer ?? ISSUER,
        authorization_endpoint: `${ISSUER}/oauth2/authorize`,
        token_endpoint: `${ISSUER}/oauth2/token`,
        userinfo_endpoint: `${ISSUER}/oauth2/userinfo`,
        jwks_uri: `${ISSUER}/jwks`,
        id_token_signing_alg_values_supported: [opts.alg ?? 'RS256'],
        authorization_response_iss_parameter_supported: true,
      });
    }
    if (url === `${ISSUER}/jwks`) {
      return json({
        keys: [
          { ...(await exportJWK(opts.key ?? signingKey)), kid: 'k1', alg: opts.alg ?? 'RS256' },
        ],
      });
    }
    if (url === `${ISSUER}/oauth2/token`) {
      const auth = new Headers(init.headers).get('authorization');
      if (
        auth !== `Basic ${btoa('cid:sec')}` ||
        (init.body instanceof URLSearchParams && init.body.has('client_secret'))
      ) {
        return json({ error: 'invalid_client' }, 401);
      }
      return (
        opts.token?.() ??
        json({
          access_token: 'at',
          token_type: 'Bearer',
          scope: opts.scope === null ? undefined : (opts.scope ?? 'openid profile email'),
          expires_in: 3600,
          id_token: await opts.idToken(),
        })
      );
    }
    if (url === `${ISSUER}/oauth2/userinfo`) {
      return opts.userinfo?.() ?? json({ sub: 'user-123' });
    }
    return new Response('not found', { status: 404 });
  };
  /** The one call made to an endpoint; fails the test if there was none. */
  const callTo = (path: string) => {
    const call = calls.find((c) => c.url === `${ISSUER}${path}`);
    if (!call) {
      throw new Error(`no request was made to ${path}`);
    }
    return call;
  };
  return { calls, callTo, fetchImpl };
}

describe('sign-in with the auth service', () => {
  let sign: (
    claims: Record<string, unknown>,
    o?: { aud?: string; iss?: string; exp?: string },
  ) => Promise<string>;

  beforeAll(async () => {
    const { privateKey, publicKey } = await generateKeyPair('RS256');
    signingKey = publicKey;
    sign = (claims, o = {}) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
        .setIssuer(o.iss ?? ISSUER)
        .setAudience(o.aud ?? 'cid')
        .setSubject('user-123')
        .setIssuedAt()
        .setExpirationTime(o.exp ?? '5m')
        .sign(privateKey);
  });

  test('authorizeUrl targets the discovered endpoint with PKCE and the exact redirect URI', async () => {
    const { fetchImpl } = fakeAuthService({ idToken: () => sign({}) });
    const u = new URL(await authorizeUrl(await authServer(fetchImpl), CLIENT, PENDING));
    expect(u.origin + u.pathname).toBe(`${ISSUER}/oauth2/authorize`);
    expect(Object.fromEntries(u.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'cid',
      redirect_uri: 'https://bx.aranlucas.workers.dev/auth/callback',
      scope: 'openid profile email',
      state: 'st',
      nonce: 'n1',
      // RFC 7636 Appendix B test vector for this verifier.
      code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
      code_challenge_method: 'S256',
    });
  });

  test('newSignIn returns distinct random values', () => {
    const a = newSignIn();
    const b = newSignIn();
    expect(new Set([a.state, a.nonce, a.verifier, b.state, b.nonce, b.verifier]).size).toBe(6);
  });

  test('exchanges the code with HTTP Basic auth and PKCE, then reads name/email from userinfo', async () => {
    const { callTo, fetchImpl } = fakeAuthService({
      idToken: () => sign({ nonce: 'n1' }),
      userinfo: () => json({ sub: 'user-123', name: 'Ada', email: 'ada@example.com' }),
    });
    const as = await authServer(fetchImpl);
    const identity = await completeSignIn(as, CLIENT, callback({}), PENDING, fetchImpl);
    expect(identity).toEqual({ sub: 'user-123', name: 'Ada', email: 'ada@example.com' });

    const token = callTo('/oauth2/token');
    expect(token.headers.get('authorization')).toBe(`Basic ${btoa('cid:sec')}`);
    expect(token.form).toEqual({
      grant_type: 'authorization_code',
      code: 'c1',
      code_verifier: PENDING.verifier,
      redirect_uri: 'https://bx.aranlucas.workers.dev/auth/callback',
    });
    expect(callTo('/oauth2/userinfo').headers.get('authorization')).toBe('Bearer at');
  });

  test.each([null, 'openid', 'profile email', 'openid email', 'openid profile'])(
    'rejects incomplete scope %s before UserInfo',
    async (scope) => {
      const { calls, fetchImpl } = fakeAuthService({ scope, idToken: () => sign({ nonce: 'n1' }) });
      await expect(
        completeSignIn(await authServer(fetchImpl), CLIENT, callback({}), PENDING, fetchImpl),
      ).rejects.toThrow(/scope/);
      expect(calls.some((c) => c.url.endsWith('/userinfo'))).toBe(false);
    },
  );

  test.each([
    ['another subject', () => json({ sub: 'someone-else' })],
    ['a missing subject', () => json({ name: 'Unknown' })],
    ['an upstream failure', () => json({ error: 'invalid_token' }, 401)],
  ])('rejects UserInfo with %s', async (_reason, userinfo) => {
    const { fetchImpl } = fakeAuthService({ idToken: () => sign({ nonce: 'n1' }), userinfo });
    await expect(
      completeSignIn(await authServer(fetchImpl), CLIENT, callback({}), PENDING, fetchImpl),
    ).rejects.toThrow();
  });

  test('surfaces an error the auth service redirected back with', async () => {
    const { fetchImpl } = fakeAuthService({ idToken: () => sign({ nonce: 'n1' }) });
    const signIn = completeSignIn(
      await authServer(fetchImpl),
      CLIENT,
      callback({ error: 'access_denied' }),
      PENDING,
      fetchImpl,
    );
    await expect(signIn).rejects.toBeInstanceOf(AuthorizationResponseError);
    await expect(signIn).rejects.toMatchObject({ error: 'access_denied' });
  });

  test.each([
    ['a different state', { state: 'other' }],
    ['a different issuer on the redirect', { iss: 'https://evil.example' }],
  ])('rejects a redirect with %s before calling the token endpoint', async (_name, params) => {
    const { calls, fetchImpl } = fakeAuthService({ idToken: () => sign({ nonce: 'n1' }) });
    await expect(
      completeSignIn(await authServer(fetchImpl), CLIENT, callback(params), PENDING, fetchImpl),
    ).rejects.toThrow();
    expect(calls.some((c) => c.url.endsWith('/oauth2/token'))).toBe(false);
  });

  test.each([
    ['the wrong audience', () => sign({ nonce: 'n1' }, { aud: 'other' })],
    ['the wrong issuer', () => sign({ nonce: 'n1' }, { iss: 'https://evil.example' })],
    ['a nonce mismatch', () => sign({ nonce: 'other' })],
    ['an expired token', () => sign({ nonce: 'n1' }, { exp: '-10m' })],
  ])('rejects an ID token with %s', async (_name, idToken) => {
    const { fetchImpl } = fakeAuthService({ idToken });
    await expect(
      completeSignIn(await authServer(fetchImpl), CLIENT, callback({}), PENDING, fetchImpl),
    ).rejects.toThrow();
  });

  test.each([`${ISSUER}/`, 'https://auth.aranlucas.workers.dev:443/api/auth'])(
    'rejects discovery with a non-exact issuer %s',
    async (issuer) => {
      expect(ISSUER).toBe('https://auth.aranlucas.workers.dev/api/auth');
      const { fetchImpl } = fakeAuthService({ issuer, idToken: () => sign({}) });
      await expect(authServer(fetchImpl)).rejects.toThrow();
    },
  );

  test.each(['RS384', 'ES256'])('rejects %s even when advertised by discovery', async (alg) => {
    const { privateKey, publicKey } = await generateKeyPair(alg);
    const { fetchImpl } = fakeAuthService({
      alg,
      key: publicKey,
      idToken: () =>
        new SignJWT({ nonce: 'n1' })
          .setProtectedHeader({ alg, kid: 'k1' })
          .setIssuer(ISSUER)
          .setAudience('cid')
          .setSubject('user-123')
          .setIssuedAt()
          .setExpirationTime('5m')
          .sign(privateKey),
    });
    await expect(
      completeSignIn(await authServer(fetchImpl), CLIENT, callback({}), PENDING, fetchImpl),
    ).rejects.toThrow();
  });

  test('rejects an RS256 signature from an untrusted key', async () => {
    const { publicKey } = await generateKeyPair('RS256');
    const { fetchImpl } = fakeAuthService({ key: publicKey, idToken: () => sign({ nonce: 'n1' }) });
    await expect(
      completeSignIn(await authServer(fetchImpl), CLIENT, callback({}), PENDING, fetchImpl),
    ).rejects.toThrow();
  });

  test('rejects a missing ID token before userinfo', async () => {
    const { fetchImpl, calls } = fakeAuthService({
      idToken: () => sign({}),
      token: () =>
        json({ access_token: 'at', token_type: 'Bearer', scope: 'openid profile email' }),
    });
    await expect(
      completeSignIn(await authServer(fetchImpl), CLIENT, callback({}), PENDING, fetchImpl),
    ).rejects.toThrow();
    expect(calls.some((c) => c.url.endsWith('/userinfo'))).toBe(false);
  });

  test('surfaces token endpoint errors', async () => {
    const { fetchImpl } = fakeAuthService({
      idToken: () => sign({}),
      token: () => json({ error: 'invalid_grant' }, 400),
    });
    await expect(
      completeSignIn(await authServer(fetchImpl), CLIENT, callback({}), PENDING, fetchImpl),
    ).rejects.toThrow(/invalid_grant|server responded/);
  });
});
