// The main journey in a real browser: the web export, the Worker, and a fake sign-in service.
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
  await page.getByLabel('New item').fill('Rolling pin');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByLabel('Room').fill('Kitchen');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeHidden();

  await page.reload();
  await expect(page.getByLabel('Box title')).toHaveValue('Baking supplies');
  await expect(page.getByLabel('Item', { exact: true })).toHaveValue('Rolling pin');
  await expect(page.getByLabel('Room')).toHaveValue('Kitchen');

  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Box 1, Baking supplies' })).toBeVisible();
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
      value: { requestDevice: () => ({ name: 'D30', gatt }), getDevices: () => [] },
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
});
