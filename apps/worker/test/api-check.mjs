#!/usr/bin/env node
// Integration check for houses, invites, house-scoped box access and shared printing.
// Runs the scenario against local-server.mjs, then stops it.
// Usage: node test/api-check.mjs        (from apps/worker; BX_VERBOSE=1 to see the Worker's logs)
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import {
  B,
  ISSUER,
  b64url,
  discovery,
  issued,
  s256,
  sql,
  stats,
  stop,
  waitUp,
} from './local-server.mjs';

let clientNumber = 0;
async function call(method, path, { token, house, json, form, cookie } = {}) {
  const headers = {};
  if (path.startsWith('/auth/login')) {
    clientNumber++;
    headers['cf-connecting-ip'] = `192.0.2.${clientNumber}`;
  }
  if (cookie) {
    headers.cookie = cookie;
  }
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  if (house) {
    headers['x-house-id'] = house;
  }
  if (json) {
    headers['content-type'] = 'application/json';
  }
  const body = json ? JSON.stringify(json) : form;
  const res = await fetch(`${B}${path}`, { method, headers, body, redirect: 'manual' });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data, headers: res.headers };
}

const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  ),
  (ch) => ch.charCodeAt(0),
);
const photoForm = () => {
  const f = new FormData();
  f.append('photo', new Blob([PNG], { type: 'image/png' }), 'p.png');
  return f;
};
const login = async (sub) => {
  const verifier = b64url(randomBytes(32));
  const cb = await oidcFlow({ sub, name: sub, nativeChallenge: s256(verifier) });
  const code = new URL(cb.headers.get('location')).searchParams.get('code');
  const ex = await call('POST', '/auth/native/exchange', { json: { code, verifier } });
  assert.equal(ex.status, 200);
  return ex.data.token;
};
const cookieFrom = (res, name) => {
  const all = res.headers.getSetCookie?.() ?? [];
  const hit = all.find((c) => c.startsWith(`${name}=`));
  return hit ? hit.split(';')[0] : null;
};
/** Runs /auth/login → (fake provider) → /api/auth/callback/sidequest. Returns the callback response. */
async function oidcFlow({ sub, name, nativeChallenge, sendStateCookie = true, returnTo = '/b/X' }) {
  const qs = nativeChallenge
    ? `?native_challenge=${nativeChallenge}`
    : `?return=${encodeURIComponent(returnTo)}`;
  const start = await call('GET', `/auth/login${qs}`);
  assert.equal(start.status, 302);
  const auth = new URL(start.headers.get('location'));
  assert.equal(auth.origin + auth.pathname, `${ISSUER}/oauth2/authorize`);
  const code = b64url(randomBytes(16));
  issued.set(code, {
    nonce: auth.searchParams.get('nonce'),
    challenge: auth.searchParams.get('code_challenge'),
    sub,
    name,
  });
  assert.ok(auth.searchParams.get('nonce'));
  assert.ok(auth.searchParams.get('state'));
  assert.equal(auth.searchParams.get('scope'), 'openid profile email');
  const stateCookie = start.headers
    .getSetCookie()
    .map((x) => x.split(';')[0])
    .join('; ');
  return call(
    'GET',
    `/api/auth/callback/sidequest?code=${code}&state=${auth.searchParams.get('state')}`,
    {
      cookie: sendStateCookie ? stateCookie : undefined,
    },
  );
}

const renameHome = (token, name) =>
  call('PATCH', '/api/houses/HOME0000', { token, json: { name } });

const counts = () =>
  JSON.stringify(
    sql(
      'SELECT (SELECT count(*) FROM user) AS a,(SELECT count(*) FROM users) AS b,(SELECT count(*) FROM account) AS c,(SELECT count(*) FROM session) AS d',
    ),
  );

let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  await waitUp();
  const A = await login('alice');
  for (const sub of [
    'issuer',
    'audience',
    'signature',
    'expired',
    'nonce',
    'missing',
    'no-scope',
    'reduced',
    'mismatch',
    'collision',
    'algorithm',
    'discovery',
  ]) {
    await check(`reject ${sub} before persistence`, async () => {
      const before = counts();
      const calls = stats.userInfoCalls;
      if (sub === 'algorithm') {
        discovery.id_token_signing_alg_values_supported = ['RS384'];
      }
      if (sub === 'discovery') {
        discovery.issuer = `${ISSUER}/`;
      }
      const cb = await oidcFlow({ sub, name: sub });
      discovery.issuer = ISSUER;
      discovery.id_token_signing_alg_values_supported = ['RS256'];
      assert.match(cb.headers.get('location'), /^\/\?auth_error=/);
      assert.equal(cookieFrom(cb, '__Secure-better-auth.session_token'), null);
      assert.equal(counts(), before);
      if (!['mismatch', 'collision'].includes(sub)) {
        assert.equal(stats.userInfoCalls, calls);
      }
    });
  }
  await check('missing or reduced scopes block native exchange before UserInfo', async () => {
    const before = counts();
    for (const sub of ['no-scope', 'reduced']) {
      const calls = stats.userInfoCalls;
      const response = await oidcFlow({
        sub,
        name: 'Limited',
        nativeChallenge: s256(b64url(randomBytes(32))),
      });
      assert.equal(response.headers.get('location'), 'boxes://auth?error=sign_in_failed');
      assert.equal(cookieFrom(response, '__Secure-better-auth.session_token'), null);
      assert.equal(stats.userInfoCalls, calls);
      assert.equal(counts(), before);
    }
  });
  const fallback = await login('fallback');
  assert.equal(
    (await call('GET', '/api/me', { token: fallback })).data.user.email,
    'fallback@users.sidequest.invalid',
  );
  const Bob = await login('bob');
  const C = await login('carol');
  const D = await login('dave');

  await check('signed-in users without a membership start with no houses', async () => {
    const r = await call('GET', '/api/me', { token: A });
    assert.equal(r.status, 200);
    assert.equal(r.data.user.name, 'alice');
    assert.deepEqual(r.data.houses, []);
  });

  await check('signed-out /api/me returns user null', async () => {
    const r = await call('GET', '/api/me');
    assert.equal(r.data.user, null);
  });

  await check('a user without a house cannot create one', async () => {
    const r = await call('POST', '/api/houses', { token: Bob, json: { name: 'Nope' } });
    assert.equal(r.status, 403);
  });

  await check('old household-key endpoints are retired and a key grants no access', async () => {
    const response = await fetch(`${B}/api/boxes`, {
      headers: { 'x-household-key': 'retired-test-key', 'x-house-id': 'HOME0000' },
    });
    assert.equal(response.status, 401);
    assert.equal((await call('GET', '/api/auth/check')).status, 404);
    assert.equal((await call('POST', '/api/houses/HOME0000/claim', { token: A })).status, 404);
  });

  // Set up the initial owner as a deployment administrator would, on the throwaway test database.
  sql(`INSERT INTO members (house_id, user_id, role, created_at)
     SELECT 'HOME0000', id, 'owner', 1 FROM users WHERE auth_sub = 'alice'`);
  const ownerSession = await call('GET', '/api/me', { token: A });
  assert.deepEqual(ownerSession.data.houses, [{ id: 'HOME0000', name: 'Home', role: 'owner' }]);

  let homeBox;
  await check('owner can create a box in Home', async () => {
    const r = await call('POST', '/api/boxes', { token: A, house: 'HOME0000', form: photoForm() });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.equal(r.data.box.number, 1);
    homeBox = r.data.box.id;
  });

  let invite;
  await check('owner creates an invite link', async () => {
    const r = await call('POST', '/api/houses/HOME0000/invites', { token: A });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.match(r.data.url, /^https:\/\/bx\.aranlucas\.workers\.dev\/invite\/[A-Za-z0-9_-]{20,}$/);
    invite = r.data.url.split('/invite/')[1];
  });

  await check('non-owner cannot create invites', async () => {
    assert.equal((await call('POST', '/api/houses/HOME0000/invites', { token: Bob })).status, 403);
  });

  await check('invite preview requires sign-in', async () => {
    assert.equal((await call('GET', `/api/invites/${invite}`)).status, 401);
    const r = await call('GET', `/api/invites/${invite}`, { token: Bob });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, { house_name: 'Home', inviter_name: 'alice', status: 'valid' });
  });

  await check('bob accepts; accepting again is idempotent; carol gets 410 used', async () => {
    assert.equal((await call('POST', `/api/invites/${invite}/accept`, { token: Bob })).status, 200);
    assert.equal((await call('POST', `/api/invites/${invite}/accept`, { token: Bob })).status, 200);
    const r = await call('POST', `/api/invites/${invite}/accept`, { token: C });
    assert.equal(r.status, 410);
    assert.equal(r.data.status, 'used');
  });

  await check('accepting requires sign-in', async () => {
    const inv2 = (await call('POST', '/api/houses/HOME0000/invites', { token: A })).data.url.split(
      '/invite/',
    )[1];
    assert.equal((await call('POST', `/api/invites/${inv2}/accept`)).status, 401);
  });

  await check("member bob lists Home boxes; still can't create a house", async () => {
    const r = await call('GET', '/api/boxes', { token: Bob, house: 'HOME0000' });
    assert.equal(r.status, 200);
    assert.equal(r.data.boxes.length, 1);
    assert.equal(
      (await call('POST', '/api/houses', { token: Bob, json: { name: 'Mine' } })).status,
      403,
    );
  });

  await check('only an owner can rename a house', async () => {
    const homeName = async () =>
      (await call('GET', '/api/me', { token: A })).data.houses.find((h) => h.id === 'HOME0000')
        .name;
    // Bob is a member, Carol belongs to no house, and the last caller is signed out.
    assert.equal((await renameHome(Bob, 'Taken over')).status, 403);
    assert.equal((await renameHome(C, 'Taken over')).status, 403);
    assert.equal((await renameHome(undefined, 'Taken over')).status, 401);
    assert.equal((await renameHome(A, '   ')).status, 400);
    assert.equal((await renameHome(A, 'x'.repeat(61))).status, 400);
    assert.equal(await homeName(), 'Home');
    const renamed = await renameHome(A, '  Lake house  ');
    assert.equal(renamed.status, 200, JSON.stringify(renamed.data));
    assert.deepEqual(renamed.data.house, { id: 'HOME0000', name: 'Lake house', role: 'owner' });
    assert.equal(await homeName(), 'Lake house');
    assert.equal((await renameHome(A, 'Home')).status, 200);
  });

  await check('listing without membership is forbidden', async () => {
    assert.equal((await call('GET', '/api/boxes', { token: C, house: 'HOME0000' })).status, 403);
    assert.equal((await call('GET', '/api/boxes', { token: C })).status, 400);
  });

  await check('any shared Auth user can sign in but sees no house until invited', async () => {
    const newcomer = await login('newcomer');
    const me = await call('GET', '/api/me', { token: newcomer });
    assert.equal(me.status, 200);
    assert.deepEqual(me.data.houses, []);
    assert.equal(
      (await call('GET', '/api/boxes', { token: newcomer, house: 'HOME0000' })).status,
      403,
    );
  });

  let garage, garageBox;
  await check('owner alice creates Garage; numbering restarts at 1', async () => {
    const h = await call('POST', '/api/houses', { token: A, json: { name: 'Garage' } });
    assert.equal(h.status, 200, JSON.stringify(h.data));
    garage = h.data.house.id;
    const b = await call('POST', '/api/boxes', { token: A, house: garage, form: photoForm() });
    assert.equal(b.status, 201, JSON.stringify(b.data));
    assert.equal(b.data.box.number, 1);
    garageBox = b.data.box.id;
  });

  await check('edit responses keep can_edit true for members', async () => {
    const p = await call('PATCH', `/api/boxes/${garageBox}`, {
      token: A,
      json: { title: 'Tools' },
    });
    assert.equal(p.status, 200);
    assert.equal(p.data.box.can_edit, true);
    const i = await call('PUT', `/api/boxes/${garageBox}/items`, {
      token: A,
      json: { items: [{ name: 'hammer' }] },
    });
    assert.equal(i.data.box.can_edit, true);
  });

  await check('outsiders cannot modify a Garage box by id', async () => {
    for (const tok of [Bob, D]) {
      assert.equal(
        (await call('PATCH', `/api/boxes/${garageBox}`, { token: tok, json: { title: 'x' } }))
          .status,
        403,
      );
      assert.equal(
        (await call('PUT', `/api/boxes/${garageBox}/items`, { token: tok, json: { items: [] } }))
          .status,
        403,
      );
      assert.equal(
        (await call('POST', `/api/boxes/${garageBox}/photos`, { token: tok, form: photoForm() }))
          .status,
        403,
      );
      assert.equal((await call('DELETE', `/api/boxes/${garageBox}`, { token: tok })).status, 403);
    }
  });

  await check('box and bag labels require membership and resume sign-in at the label', async () => {
    for (const path of [`/b/${garageBox}`, `/b/${garageBox}/A`]) {
      const start = await call('GET', path);
      assert.equal(start.status, 302);
      assert.equal(start.headers.get('location'), `/auth/login?return=${encodeURIComponent(path)}`);
      assert.equal((await call('GET', path, { token: Bob })).status, 403);
      assert.equal((await call('GET', path, { token: A })).status, 200);
    }
    assert.equal((await call('GET', `/api/boxes/${garageBox}`)).status, 401);
    assert.equal((await call('GET', `/api/boxes/${garageBox}`, { token: Bob })).status, 403);
  });

  await check('only members of the house see its id and the notes', async () => {
    const patch = { token: A, json: { notes: 'Fragile' } };
    assert.equal((await call('PATCH', `/api/boxes/${garageBox}`, patch)).status, 200);
    const { box } = (await call('GET', `/api/boxes/${garageBox}`, { token: A })).data;
    assert.equal(box.house_id, garage);
    assert.equal(box.notes, 'Fragile');
  });

  // ---- Shared printing: a member's iPhone prints through another member's connected printer ----
  const HOME = 'HOME0000';
  const label = { number: 7, title: 'Kitchen', url: 'https://bx.example/b/AAAA0001' };
  await check('printing without a connected printer in the house is refused', async () => {
    const r = await call('POST', '/api/print-jobs', {
      token: Bob,
      house: HOME,
      json: { deviceId: 'iphone', label },
    });
    assert.equal(r.status, 409, JSON.stringify(r.data));
  });

  await check('printer routes need membership of the house', async () => {
    assert.equal((await call('GET', '/api/printers', { house: HOME })).status, 401);
    assert.equal((await call('GET', '/api/printers', { token: Bob, house: garage })).status, 403);
    const hb = await call('POST', '/api/printers/heartbeat', {
      token: C,
      house: HOME,
      json: { deviceId: 'x', deviceName: 'x' },
    });
    assert.equal(hb.status, 403);
  });

  await check("a host's heartbeat lists it in its house only", async () => {
    const hb = await call('POST', '/api/printers/heartbeat', {
      token: A,
      house: HOME,
      json: { deviceId: 'pixel', deviceName: 'Pixel 8', printerName: 'D30-1234' },
    });
    assert.equal(hb.status, 200, JSON.stringify(hb.data));
    assert.deepEqual(hb.data.jobs, []);
    const home = (await call('GET', '/api/printers', { token: Bob, house: HOME })).data.printers;
    assert.deepEqual(
      home.map((p) => [p.device_id, p.device_name, p.printer_name]),
      [['pixel', 'Pixel 8', 'D30-1234']],
    );
    assert.deepEqual(
      (await call('GET', '/api/printers', { token: A, house: garage })).data.printers,
      [],
    );
  });

  let jobId;
  await check(
    'a member queues a label; the host gets it on its next heartbeat, not other houses',
    async () => {
      const r = await call('POST', '/api/print-jobs', {
        token: Bob,
        house: HOME,
        json: { deviceId: 'iphone', label },
      });
      assert.equal(r.status, 201, JSON.stringify(r.data));
      assert.equal(r.data.job.via, 'Pixel 8');
      jobId = r.data.job.id;
      const other = await call('POST', '/api/printers/heartbeat', {
        token: A,
        house: garage,
        json: { deviceId: 'pixel', deviceName: 'Pixel 8' },
      });
      assert.deepEqual(other.data.jobs, []);
      const hb = await call('POST', '/api/printers/heartbeat', {
        token: A,
        house: HOME,
        json: { deviceId: 'pixel', deviceName: 'Pixel 8' },
      });
      assert.deepEqual(
        hb.data.jobs.map((j) => [j.id, j.label]),
        [[jobId, { ...label, kind: 'box' }]],
      );
    },
  );

  await check('a job is claimed once, scoped to its house, and completes', async () => {
    assert.equal(
      (
        await call('POST', `/api/print-jobs/${jobId}/claim`, {
          token: A,
          house: garage,
          json: { deviceId: 'pixel' },
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await call('POST', `/api/print-jobs/${jobId}/claim`, {
          token: A,
          house: HOME,
          json: { deviceId: 'pixel' },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await call('POST', `/api/print-jobs/${jobId}/claim`, {
          token: A,
          house: HOME,
          json: { deviceId: 'other' },
        })
      ).status,
      409,
    );
    assert.equal(
      (await call('GET', `/api/print-jobs/${jobId}`, { token: A, house: garage })).status,
      404,
    );
    const mid = await call('GET', `/api/print-jobs/${jobId}`, { token: Bob, house: HOME });
    assert.equal(mid.data.job.status, 'printing');
    assert.equal(mid.data.job.via, 'Pixel 8');
    await call('POST', `/api/print-jobs/${jobId}/complete`, {
      token: A,
      house: HOME,
      json: { deviceId: 'pixel', ok: true },
    });
    assert.equal(
      (await call('GET', `/api/print-jobs/${jobId}`, { token: Bob, house: HOME })).data.job.status,
      'done',
    );
  });

  await check('a host going offline leaves the table', async () => {
    await call('DELETE', '/api/printers/pixel', { token: A, house: HOME });
    await call('DELETE', '/api/printers/pixel', { token: A, house: garage });
    assert.deepEqual(
      (await call('GET', '/api/printers', { token: Bob, house: HOME })).data.printers,
      [],
    );
  });

  await check('owner removes bob; bob loses edit access to Home', async () => {
    const m = await call('GET', '/api/houses/HOME0000/members', { token: A });
    assert.equal(m.status, 200);
    assert.equal(m.data.members.length, 2);
    const bobId = m.data.members.find((x) => x.name === 'bob').user_id;
    assert.equal(
      (await call('DELETE', `/api/houses/HOME0000/members/${bobId}`, { token: A })).status,
      200,
    );
    assert.equal(
      (await call('PATCH', `/api/boxes/${homeBox}`, { token: Bob, json: { title: 'x' } })).status,
      403,
    );
  });

  await check('the last owner cannot be removed', async () => {
    const m = await call('GET', '/api/houses/HOME0000/members', { token: A });
    const aliceId = m.data.members.find((x) => x.name === 'alice').user_id;
    assert.equal(
      (await call('DELETE', `/api/houses/HOME0000/members/${aliceId}`, { token: A })).status,
      400,
    );
  });

  await check('revoked invite returns 410 revoked', async () => {
    const r = await call('POST', '/api/houses/HOME0000/invites', { token: A });
    const tok = r.data.url.split('/invite/')[1];
    const list = await call('GET', '/api/houses/HOME0000/members', { token: A });
    const pending = list.data.invites;
    assert.ok(pending.length > 0);
    for (const inv of pending) {
      assert.equal(
        (await call('DELETE', `/api/houses/HOME0000/invites/${inv.id}`, { token: A })).status,
        200,
      );
    }
    assert.equal((await call('GET', `/api/invites/${tok}`)).status, 401);
    const acc = await call('POST', `/api/invites/${tok}/accept`, { token: D });
    assert.equal(acc.status, 410);
    assert.equal(acc.data.status, 'revoked');
  });

  await check('unknown invite is 404', async () => {
    assert.equal((await call('GET', '/api/invites/doesnotexist', { token: D })).status, 404);
  });

  for (const client of ['native', 'web']) {
    await check(
      `${client} logout fails when D1 rejects deletion and revokes on retry`,
      async () => {
        const cookieName = '__Secure-better-auth.session_token';
        const credentials =
          client === 'native'
            ? { token: await login('erin') }
            : { cookie: cookieFrom(await oidcFlow({ sub: 'erin', name: 'Erin' }), cookieName) };
        const me = async () => (await call('GET', '/api/me', credentials)).data.user;
        assert.ok(await me());
        sql(
          "CREATE TRIGGER block_logout BEFORE DELETE ON session BEGIN SELECT RAISE(ABORT, 'delete failed'); END",
        );
        try {
          const failed = await call('POST', '/auth/logout', credentials);
          assert.equal(failed.status, 503);
          assert.match(failed.data.error, /try again/i);
          assert.equal(cookieFrom(failed, cookieName), null);
          assert.ok(await me());
        } finally {
          sql('DROP TRIGGER block_logout');
        }
        const retry = await call('POST', '/auth/logout', credentials);
        assert.equal(retry.status, 200);
        if (client === 'web') {
          assert.equal(cookieFrom(retry, cookieName), `${cookieName}=`);
        }
        assert.equal(await me(), null);
      },
    );
  }

  await check('label sign-in resumes bag paths and rejects open redirects', async () => {
    const path = `/b/${garageBox}/A`;
    for (const returnTo of [
      path,
      '//evil.example',
      '/a/..//evil.example',
      'https://evil.example',
    ]) {
      const response = await oidcFlow({ sub: 'alice', name: 'Alice', returnTo });
      assert.equal(response.headers.get('location'), returnTo === path ? path : '/');
    }
  });

  await check('no alternate sign-in or linking endpoints', async () => {
    for (const path of [
      '/api/auth/sign-in/email',
      '/api/auth/sign-in/social',
      '/api/auth/link-social',
    ]) {
      assert.equal((await call('POST', path, { json: {} })).status, 404);
    }
    assert.equal((await call('GET', '/auth/dev-login')).status, 404);
  });

  await check('web sign-in: callback verifies the ID token and sets a session cookie', async () => {
    const cb = await oidcFlow({ sub: 'oidc-web', name: 'Web Person' });
    assert.equal(cb.status, 302);
    assert.equal(cb.headers.get('location'), '/b/X');
    const session = cookieFrom(cb, '__Secure-better-auth.session_token');
    assert.ok(session, '__Secure-better-auth.session_token cookie set');
    const me = await call('GET', '/api/me', { cookie: session });
    assert.equal(me.data.user.name, 'Web Person');
    assert.equal(me.data.user.email, 'oidc-web@example.test');
  });

  await check('signing in again keeps the same user (upsert by subject)', async () => {
    const first = await call('GET', '/api/me', {
      cookie: cookieFrom(
        await oidcFlow({ sub: 'oidc-web', name: 'Web Person' }),
        '__Secure-better-auth.session_token',
      ),
    });
    const again = await call('GET', '/api/me', {
      cookie: cookieFrom(
        await oidcFlow({ sub: 'oidc-web', name: 'Renamed' }),
        '__Secure-better-auth.session_token',
      ),
    });
    assert.equal(first.data.user.id, again.data.user.id);
    assert.equal(again.data.user.name, 'Renamed');
  });

  await check("callback without the browser's state cookie is rejected (login CSRF)", async () => {
    const cb = await oidcFlow({ sub: 'attacker', name: 'Attacker', sendStateCookie: false });
    assert.equal(cb.status, 302);
    assert.match(cb.headers.get('location'), /^\/\?auth_error=/);
    assert.equal(cookieFrom(cb, '__Secure-better-auth.session_token'), null);
  });

  await check(
    'native sign-in: one-time code + verifier → bearer session; code is single-use',
    async () => {
      const verifier = b64url(randomBytes(32));
      const cb = await oidcFlow({
        sub: 'oidc-native',
        name: 'Phone Person',
        nativeChallenge: s256(verifier),
      });
      assert.equal(cb.status, 302);
      const loc = cb.headers.get('location');
      assert.match(loc, /^boxes:\/\/auth\?code=/);
      assert.equal(
        cookieFrom(cb, '__Secure-better-auth.session_token'),
        null,
        'native flow must not set a web cookie',
      );
      const code = decodeURIComponent(loc.split('code=')[1]);
      const ex = await call('POST', '/auth/native/exchange', { json: { code, verifier } });
      assert.equal(ex.status, 200, JSON.stringify(ex.data));
      const me = await call('GET', '/api/me', { token: ex.data.token });
      assert.equal(me.data.user.name, 'Phone Person');
      assert.equal(
        (await call('POST', '/auth/native/exchange', { json: { code, verifier } })).status,
        400,
      );
    },
  );

  await check('native exchange with the wrong verifier fails and burns the code', async () => {
    const verifier = b64url(randomBytes(32));
    const cb = await oidcFlow({
      sub: 'oidc-native',
      name: 'Phone Person',
      nativeChallenge: s256(verifier),
    });
    const code = decodeURIComponent(cb.headers.get('location').split('code=')[1]);
    assert.equal(
      (await call('POST', '/auth/native/exchange', { json: { code, verifier: 'wrong' } })).status,
      400,
    );
    assert.equal(
      (await call('POST', '/auth/native/exchange', { json: { code, verifier } })).status,
      400,
    );
  });

  await check(
    '/auth/login points at the configured issuer with the exact redirect URI',
    async () => {
      const r = await call('GET', '/auth/login?return=/b/X');
      const loc = new URL(r.headers.get('location'));
      assert.equal(
        loc.searchParams.get('redirect_uri'),
        'https://bx.aranlucas.workers.dev/api/auth/callback/sidequest',
      );
      assert.equal(loc.searchParams.get('code_challenge_method'), 'S256');
    },
  );

  await check('expired invite returns 410 expired', async () => {
    const r = await call('POST', '/api/houses/HOME0000/invites', { token: A });
    const tok = r.data.url.split('/invite/')[1];
    sql(
      'UPDATE invites SET expires_at = 1 WHERE created_at = (SELECT MAX(created_at) FROM invites)',
    );
    assert.equal((await call('GET', `/api/invites/${tok}`, { token: D })).data.status, 'expired');
    assert.equal((await call('GET', `/api/invites/${tok}`)).status, 401);
    const acc = await call('POST', `/api/invites/${tok}/accept`, { token: D });
    assert.equal(acc.status, 410);
    assert.equal(acc.data.status, 'expired');
  });

  await check(
    'uploads must really be images (HTML/SVG disguised as image/jpeg rejected)',
    async () => {
      for (const [body, type] of [
        ['<html><script>alert(1)</script></html>', 'image/jpeg'],
        ["<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>", 'image/svg+xml'],
      ]) {
        const f = new FormData();
        f.append('photo', new Blob([body], { type }), 'x.jpg');
        const r = await call('POST', `/api/boxes/${garageBox}/photos`, { token: A, form: f });
        assert.equal(r.status, 415, `${type}: ${r.status}`);
      }
    },
  );

  await check('photos are served with a safe type, nosniff and a sandboxing CSP', async () => {
    const box = (await call('GET', `/api/boxes/${garageBox}`, { token: A })).data.box;
    const url = `${B}/api/photos/${box.photos[0].id}`;
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await fetch(url, { headers: { Authorization: `Bearer ${Bob}` } })).status, 403);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${A}` } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^image\/(png|jpeg|webp|heic|heif|gif)$/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(res.headers.get('content-security-policy') ?? '', /sandbox/);
    assert.match(res.headers.get('cache-control') ?? '', /^private,/);
  });

  await check(
    'item list replacement is rejected if the box changed since the editor loaded it',
    async () => {
      const before = (await call('GET', `/api/boxes/${garageBox}`, { token: A })).data.box;
      await call('PATCH', `/api/boxes/${garageBox}`, { token: A, json: { room: 'Garage' } }); // someone else edits
      const stale = await call('PUT', `/api/boxes/${garageBox}/items`, {
        token: A,
        json: { items: [], if_updated_at: before.updated_at },
      });
      assert.equal(stale.status, 409);
      const fresh = (await call('GET', `/api/boxes/${garageBox}`, { token: A })).data.box;
      const ok = await call('PUT', `/api/boxes/${garageBox}/items`, {
        token: A,
        json: { items: [{ name: 'saw' }], if_updated_at: fresh.updated_at },
      });
      assert.equal(ok.status, 200);
    },
  );

  await check('two people racing for one invite: exactly one joins', async () => {
    const r = await call('POST', `/api/houses/${garage}/invites`, { token: A });
    const tok = r.data.url.split('/invite/')[1];
    const [p, q] = [await login('racer1'), await login('racer2')];
    const results = await Promise.all(
      [p, q].map((t) => call('POST', `/api/invites/${tok}/accept`, { token: t })),
    );
    assert.deepEqual(
      results.map((x) => x.status).toSorted((a, b) => a - b),
      [200, 410],
    );
    const members = (await call('GET', `/api/houses/${garage}/members`, { token: A })).data.members;
    assert.equal(members.filter((m) => m.name === 'racer1' || m.name === 'racer2').length, 1);
  });

  await check('native exchange rejects a bad code', async () => {
    const r = await call('POST', '/auth/native/exchange', {
      json: { code: 'nope', verifier: 'x' },
    });
    assert.equal(r.status, 400);
  });

  console.log(`PASS (${passed} checks)`);
  await stop();
  process.exit(0);
} catch (error) {
  console.error(`FAIL after ${passed} checks:`, error.message);
  await stop();
  process.exit(1);
}
