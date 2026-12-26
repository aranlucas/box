// The Worker and a fake sign-in service on this machine, for api-check.mjs and browser.spec.mjs.
// Importing this starts `cf dev` on free ports with a throwaway D1/R2; call stop() when done.
// BX_VERBOSE=1 shows the Worker's logs, which say why a request failed.
import { spawn, execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { writeFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { checkWorker } from './readiness.ts';

const DB_ID = '52c32efc-6ee3-48d8-8b4e-f41ad071a511';
/** Who the fake sign-in service signs a browser in as. */
export const BROWSER_USER = 'alice';
const worker = join(import.meta.dirname, '..');
const testVars = join(import.meta.dirname, 'dev.vars');
const vars = readFileSync(testVars, 'utf8');
const CLIENT_ID = randomBytes(16).toString('hex');
const CLIENT_SECRET = /AUTH_CLIENT_SECRET=(.*)/.exec(vars)[1].trim();
const persist = mkdtempSync(join(tmpdir(), 'bx-local-server-'));
// vite.config.ts makes this directory the Worker's envDir, so the test values are the only ones
// loaded: a developer's own apps/worker/.dev.vars is neither read nor written.
writeFileSync(
  join(persist, '.dev.vars'),
  vars.replace(/^AUTH_CLIENT_ID=.*$/m, `AUTH_CLIENT_ID=${CLIENT_ID}`),
);

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}
const PORT = await freePort();
/** The Worker's origin. */
export const B = `http://127.0.0.1:${PORT}`;

// ---- Fake OIDC provider (stands in for auth.aranlucas.workers.dev) -------------------------
const oidc = createServer();
oidc.listen(0, '127.0.0.1');
await once(oidc, 'listening');
export const ISSUER = `http://127.0.0.1:${oidc.address().port}/api/auth`;
const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256', use: 'sig' };
export const b64url = (buf) => buf.toString('base64url');
export const s256 = (v) => b64url(createHash('sha256').update(v).digest());
export const issued = new Map(); // code -> { nonce, challenge, sub, name }
const profiles = new Map();
export const stats = { userInfoCalls: 0 };
const wrongKey = (await generateKeyPair('RS256')).privateKey;
const alternate = await generateKeyPair('RS384');
export const discovery = {
  userinfo_endpoint: `${ISSUER}/oauth2/userinfo`,
  issuer: ISSUER,
  authorization_endpoint: `${ISSUER}/oauth2/authorize`,
  token_endpoint: `${ISSUER}/oauth2/token`,
  jwks_uri: `${ISSUER}/jwks`,
  id_token_signing_alg_values_supported: ['RS256'],
};
const sendJson = (res, body, status = 200) => {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
};
oidc.on('request', async (req, res) => {
  if (req.url === '/api/auth/.well-known/openid-configuration') {
    sendJson(res, discovery);
  } else if (req.url === '/api/auth/jwks') {
    sendJson(res, {
      keys:
        discovery.id_token_signing_alg_values_supported[0] === 'RS384'
          ? [{ ...(await exportJWK(alternate.publicKey)), kid: 'test', alg: 'RS384' }]
          : [jwk],
    });
  } else if (req.url.startsWith('/api/auth/oauth2/authorize?')) {
    // A browser arrives here from the Worker's sign-in. There is no form: it is BROWSER_USER. The
    // Worker always asks to return to the production origin, so send the browser to the local one.
    const { searchParams } = new URL(req.url, ISSUER);
    const code = b64url(randomBytes(16));
    issued.set(code, {
      nonce: searchParams.get('nonce'),
      challenge: searchParams.get('code_challenge'),
      sub: BROWSER_USER,
      name: BROWSER_USER,
    });
    const { pathname } = new URL(searchParams.get('redirect_uri'));
    const state = encodeURIComponent(searchParams.get('state'));
    res.writeHead(302, { location: `${B}${pathname}?code=${code}&state=${state}` }).end();
  } else if (req.url === '/api/auth/oauth2/token' && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
    }
    const form = new URLSearchParams(body);
    // HTTP Basic client auth form-encodes the id and secret before base64 (RFC 6749 §2.3.1).
    const [id, secret] = Buffer.from(
      (req.headers.authorization ?? '').replace('Basic ', ''),
      'base64',
    )
      .toString()
      .split(':')
      .map((part) => decodeURIComponent(part.replaceAll('+', ' ')));
    const grant = issued.get(form.get('code'));
    issued.delete(form.get('code'));
    if (
      !req.headers.authorization?.startsWith('Basic ') ||
      form.has('client_secret') ||
      id !== CLIENT_ID ||
      secret !== CLIENT_SECRET ||
      !grant ||
      s256(form.get('code_verifier')) !== grant.challenge
    ) {
      sendJson(res, { error: 'invalid_grant' }, 400);
      return;
    }
    const signingKey = grant.sub === 'algorithm' ? alternate.privateKey : privateKey;
    const scope = grant.sub === 'reduced' ? 'openid email' : 'openid profile email';
    const id_token = await new SignJWT({
      nonce: grant.sub === 'nonce' ? 'wrong' : grant.nonce,
    })
      .setProtectedHeader({ alg: grant.sub === 'algorithm' ? 'RS384' : 'RS256', kid: 'test' })
      .setIssuer(grant.sub === 'issuer' ? `${ISSUER}/` : ISSUER)
      .setAudience(grant.sub === 'audience' ? 'other' : CLIENT_ID)
      .setSubject(grant.sub)
      .setIssuedAt()
      .setExpirationTime(grant.sub === 'expired' ? 1 : '5m')
      .sign(grant.sub === 'signature' ? wrongKey : signingKey);
    const access_token = b64url(randomBytes(16));
    profiles.set(`Bearer ${access_token}`, {
      sub: grant.sub === 'mismatch' ? 'alice' : grant.sub,
      name: grant.name,
      email:
        grant.sub === 'fallback'
          ? undefined
          : `${grant.sub === 'collision' ? 'alice' : grant.sub}@example.test`,
    });
    sendJson(res, {
      id_token: grant.sub === 'missing' ? undefined : id_token,
      access_token,
      token_type: 'Bearer',
      scope: grant.sub === 'no-scope' ? undefined : scope,
    });
  } else if (req.url === '/api/auth/oauth2/userinfo') {
    stats.userInfoCalls++;
    const profile = profiles.get(req.headers.authorization);
    sendJson(res, profile ?? { error: 'invalid_token' }, profile ? 200 : 401);
  } else {
    sendJson(res, { error: 'not_found' }, 404);
  }
});

execFileSync(
  'cf',
  ['d1', 'migrations', 'apply', DB_ID, '--dir', 'migrations', '--local', '--persist-to', persist],
  { cwd: worker, stdio: 'ignore' },
);
const server = spawn(
  'cf',
  ['dev', '--', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  {
    cwd: worker,
    stdio: process.env.BX_VERBOSE ? 'inherit' : 'ignore',
    detached: true,
    env: { ...process.env, BX_PERSIST: persist, BX_OIDC_ISSUER: ISSUER },
  },
);
const exited = once(server, 'exit');
const alive = () => server.exitCode === null && server.signalCode === null;
const kill = () => {
  try {
    if (server.pid && alive()) {
      process.kill(-server.pid);
    }
  } catch {}
};
process.on('exit', kill);

/** Stops both servers and deletes their data. */
export async function stop() {
  kill();
  await exited;
  oidc.close();
  rmSync(persist, { recursive: true, force: true, maxRetries: 5 });
}

/** Runs one statement on the throwaway D1 and returns its rows. */
export function sql(statement) {
  const dir = join(persist, 'v3', 'd1', 'miniflare-D1DatabaseObject');
  const file = readdirSync(dir).find((f) => f.endsWith('.sqlite'));
  const db = new DatabaseSync(join(dir, file), { timeout: 5000 });
  try {
    return db.prepare(statement).all();
  } finally {
    db.close();
  }
}

export async function waitUp() {
  const deadline = Date.now() + 30_000;
  while (alive() && Date.now() < deadline) {
    if (await checkWorker(B, discovery.authorization_endpoint, CLIENT_ID, alive)) {
      return;
    }
    await sleep(500);
  }
  throw new Error('dev server did not start (BX_VERBOSE=1 shows its logs)');
}
