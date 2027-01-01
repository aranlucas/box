// The main journey in a real browser: the web export, the Worker, and a fake sign-in service.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test as base, expect } from '@playwright/test';

const photo = fileURLToPath(new URL('../../app/assets/images/icon.png', import.meta.url));

const test = base.extend({
  server: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads a fixture's dependencies from this pattern
    async ({}, provide) => {
      const server = await import('./local-server.mjs');
      try {
        await server.waitUp();
        // The first owner is added by hand in production too (see README.md).
        server.sql(`INSERT INTO users (id, auth_sub, email, name, created_at)
          VALUES ('U1', '${server.BROWSER_USER}', NULL, NULL, 1)`);
        server.sql(`INSERT INTO members (house_id, user_id, role, created_at)
          VALUES ('HOME0000', 'U1', 'owner', 1)`);
        await provide(server);
      } finally {
        await server.stop();
      }
    },
    { scope: 'worker', timeout: 60_000 },
  ],
  baseURL: async ({ server }, provide) => {
    await provide(server.B);
  },
});

test.use({ screenshot: process.env.BX_SCREENSHOTS ? 'on' : 'off' });

test('sign in, create a box from a photo, edit it, and find the edits after a reload', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByText('You’ll be asked to sign in')).toBeVisible();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('No boxes yet')).toBeVisible();

  await page.getByRole('button', { name: 'New box' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose from photos' }).click();
  await (await chooser).setFiles(photo);

  // The OpenAI key is a dummy, so the photo is kept and the contents are typed in by hand.
  await expect(page.getByText('the AI couldn’t read it')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('Box title')).toHaveValue('Box 1');
  await page.getByLabel('Box title').fill('Baking supplies');
  await page.getByLabel('New item').fill('<b>Rolling pin</b>');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByLabel('Room').fill('Kitchen');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeHidden();

  await page.reload();
  await expect(page.getByLabel('Box title')).toHaveValue('Baking supplies');
  await expect(page.getByLabel('Item', { exact: true })).toHaveValue('<b>Rolling pin</b>');
  await expect(page.getByLabel('Room')).toHaveValue('Kitchen');

  const box = new URL(page.url()).pathname.split('/')[2];
  const endpoint = `/api/boxes/${box}`;
  const invalid = await page.request.patch(endpoint, { data: { status: 'lost' } });
  expect(invalid.status()).toBe(400);
  const upload = await page.request.post('/api/boxes', {
    headers: { 'x-house-id': 'HOME0000' },
    multipart: { photo: { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('<script>') } },
  });
  expect(upload.status()).toBe(415);
  await page.goto('/');
  const search = page.getByLabel('Search boxes');
  await search.fill('rolling');
  await expect(page.getByRole('button', { name: 'Box 1, Baking supplies' })).toBeVisible();
  await search.fill('zzz');
  await expect(page.getByText('Nothing matches “zzz”')).toBeVisible();
});

test('an owner renames the house in settings', async ({ page }) => {
  await page.goto('/auth/login?return=/settings');
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  const rename = page.getByRole('button', { name: 'Rename house' });
  await expect(rename).toBeDisabled();
  await page.getByLabel('Name of this house').fill('Lake house');
  await rename.click();
  await expect(page.getByRole('heading', { name: 'Lake house' })).toBeVisible();
  await expect(rename).toBeDisabled();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Lake house' })).toBeVisible();
});

test('saving keeps what someone else added, and can be retried after half of it failed', async ({
  page,
}) => {
  await page.goto('/auth/login?return=/');
  await expect(page.getByRole('heading', { name: 'Boxes' })).toBeVisible();
  const created = await page.request.post('/api/boxes', {
    headers: { 'x-house-id': 'HOME0000' },
    multipart: { photo: { name: 'x.png', mimeType: 'image/png', buffer: readFileSync(photo) } },
  });
  const endpoint = `/api/boxes/${(await created.json()).box.id}`;
  const stored = async () => (await (await page.request.get(endpoint)).json()).box;
  const title = page.getByLabel('Box title');
  const save = page.getByRole('button', { name: 'Save changes' });

  await page.goto(endpoint.replace('/api/boxes', '/b'));
  await title.fill('Garage');
  await page.request.put(`${endpoint}/items`, { data: { items: [{ name: 'Drill' }] } });
  await page.getByRole('button', { name: 'Mark unpacked' }).click();
  await expect(page.getByRole('button', { name: 'Mark packed' })).toBeVisible();
  await expect(title).toHaveValue('Garage');
  await save.click();
  await expect(save).toBeHidden();
  const merged = await stored();
  expect(merged.title).toBe('Garage');
  expect(merged.items).toMatchObject([{ name: 'Drill' }]);

  // The list is saved, then the connection drops before the title is.
  await page.route(
    `**${endpoint}`,
    (route) => (route.request().method() === 'PATCH' ? route.abort() : route.fallback()),
    { times: 1 },
  );
  await title.fill('Garage tools');
  await page.getByLabel('New item').fill('Saw');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await save.click();
  await expect(page.getByText(/Failed to fetch/)).toBeVisible();
  await save.click();
  await expect(save).toBeHidden();
  const retried = await stored();
  expect(retried.title).toBe('Garage tools');
  expect(retried.items).toMatchObject([{ name: 'Drill' }, { name: 'Saw' }]);
});

test('local D30 printing checks the cover and labels before sending a job', async ({ page }) => {
  await page.addInitScript(() => {
    globalThis.printer = { cover: 0x99, paper: 0x88, sent: [] };
    let notify;
    const port = {
      addEventListener(_, listener) {
        notify = listener;
      },
      removeEventListener() {
        notify = undefined;
      },
      startNotifications: () => Promise.resolve(),
      stopNotifications: () => Promise.resolve(),
      writeValue(bytes) {
        if (bytes.length === 3 && bytes[0] === 0x1f && bytes[1] === 0x11) {
          const reply =
            bytes[2] === 0x12 ? [5, globalThis.printer.cover] : [6, globalThis.printer.paper];
          notify({ target: { value: new DataView(Uint8Array.of(0x1a, ...reply).buffer) } });
        } else {
          globalThis.printer.sent.push(...bytes);
        }
      },
    };
    const gatt = {
      connected: false,
      connect() {
        this.connected = true;
        return this;
      },
      getPrimaryService() {
        return { getCharacteristic: () => port };
      },
    };
    Object.defineProperty(globalThis.navigator, 'bluetooth', {
      value: {
        requestDevice: () => ({ name: 'D30', gatt, addEventListener() {} }),
        getDevices: () => [],
      },
    });
  });
  await page.goto('/auth/login?return=/');
  await page.getByRole('button', { name: 'New box' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose from photos' }).click();
  await (await chooser).setFiles(photo);
  await expect(page.getByText('the AI couldn’t read it')).toBeVisible();

  const print = page.getByRole('button', { name: 'Print label', exact: true });
  const sent = () => page.evaluate(() => globalThis.printer.sent.length);
  await print.click();
  await expect.soft(page.getByText(/Close the printer cover/).first()).toBeVisible();
  expect.soft(await sent()).toBe(0);
  await page.evaluate(() => {
    globalThis.printer.cover = 0x98;
  });
  await print.click();
  await expect.soft(page.getByText(/out of labels/).first()).toBeVisible();
  expect.soft(await sent()).toBe(0);
  await page.evaluate(() => {
    globalThis.printer.paper = 0x89;
  });
  await print.click();
  await expect(page.getByText(/sent to the printer/)).toBeVisible();
  expect(await sent()).toBe(3853);

  const raster = await page.evaluate(() => {
    const canvas = globalThis.document.createElement('canvas');
    canvas.width = 136;
    canvas.height = 360;
    const ink = canvas.getContext('2d');
    ink.fillStyle = '#fff';
    ink.fillRect(0, 0, 136, 360);
    ink.fillStyle = '#000';
    for (const [i, byte] of globalThis.printer.sent.slice(10, -3).entries()) {
      for (let bit = 0; bit < 8; bit++) {
        if ((byte >> (7 - bit)) & 1) {
          ink.fillRect(20 + (i % 12) * 8 + bit, 20 + Math.floor(i / 12), 1, 1);
        }
      }
    }
    return canvas.toDataURL().split(',')[1];
  });
  writeFileSync(test.info().outputPath('raster.png'), Buffer.from(raster, 'base64'));
  const { origin, pathname } = new URL(page.url());
  writeFileSync(test.info().outputPath('url.txt'), (origin + pathname).toUpperCase());
  const upper = pathname.toUpperCase();
  const redirect = await page.request.get(upper, { maxRedirects: 0 });
  expect(redirect.status()).toBe(301);
  expect(redirect.headers().location).toBe(pathname);

  const headers = { 'x-house-id': 'HOME0000' };
  await expect
    .poll(async () => {
      const response = await page.request.get('/api/printers', { headers });
      return (await response.json()).printers.length;
    })
    .toBe(1);
  const relay = async (status) => {
    const response = await page.request.post('/api/print-jobs', {
      headers,
      data: {
        deviceId: 'other',
        label: { kind: 'box', number: 1, title: 'Relayed', url: page.url() },
      },
    });
    expect(response.status()).toBe(201);
    const { job } = await response.json();
    await expect
      .poll(async () => {
        const result = await page.request.get(`/api/print-jobs/${job.id}`, { headers });
        return (await result.json()).job;
      })
      .toMatchObject({
        status,
        claimed: true,
        error: status === 'done' ? null : expect.stringContaining('Close the printer cover'),
      });
    expect(await sent()).toBe(7706);
  };
  await relay('done');
  await page.evaluate(() => {
    globalThis.printer.cover = 0x99;
  });
  await relay('failed');
});

test('invite a stranger, reuse the invitation and revoke access', async ({
  page,
  server,
  browser,
  baseURL,
}) => {
  await page.goto('/auth/login?return=/');
  await page.getByRole('button', { name: 'New box' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose from photos' }).click();
  await (await chooser).setFiles(photo);
  await expect(page.getByText('the AI couldn’t read it')).toBeVisible();
  const label = new URL(page.url()).pathname;
  const endpoint = `/api/boxes/${label.split('/')[2]}`;
  const { box } = await (await page.request.get(endpoint)).json();
  const house = '/api/houses/HOME0000';
  const invitation = await page.request.post(`${house}/invites`);
  const invite = new URL((await invitation.json()).url).pathname;
  expect(invite).toMatch(/^\/invite\/[\w-]+$/);

  const guest = await browser.newPage({ baseURL });
  const original = server.issued.set;
  try {
    expect((await guest.request.get(endpoint)).status()).toBe(401);
    server.issued.set = (key, grant) =>
      original.call(server.issued, key, { ...grant, sub: 'bob', name: 'bob' });
    await guest.goto(`/auth/login?return=${label}`);
    await expect(guest.getByText(/Only members of this house/)).toBeVisible();
    expect((await guest.request.get(endpoint)).status()).toBe(403);
    expect((await guest.request.get(`/api/photos/${box.photos[0].id}`)).status()).toBe(403);
    expect((await guest.request.patch(endpoint, { data: { title: 'Mine' } })).status()).toBe(403);
    await guest.goto(invite);
    await guest.getByRole('button', { name: 'Join' }).click();
    await expect(guest.getByLabel('Search boxes')).toBeVisible();
    await guest.goto(invite);
    await expect(guest.getByText(/already been used/)).toBeVisible();
    await guest.getByRole('button', { name: 'Join' }).click();
    await expect(guest.getByLabel('Search boxes')).toBeVisible();
    expect((await guest.request.get(endpoint)).status()).toBe(200);
    expect((await guest.request.patch(house, { data: { name: 'Mine' } })).status()).toBe(403);
    await page.goto('/settings');
    await expect(page.getByLabel('Name of this house')).toBeVisible();
    const { members } = await (await page.request.get(`${house}/members`)).json();
    const member = members.find((m) => m.role !== 'owner');
    expect((await page.request.delete(`${house}/members/${member.user_id}`)).ok()).toBe(true);
    expect((await guest.request.get(endpoint)).status()).toBe(403);
  } finally {
    server.issued.set = original;
    await guest.close();
  }
});
