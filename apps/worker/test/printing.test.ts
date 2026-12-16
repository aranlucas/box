import type { Context, Next } from 'hono';
import { expect, test, vi } from 'vitest';
import { printingRoutes } from '../src/printing.ts';

const first = vi.hoisted(() => vi.fn());
vi.mock('cloudflare:workers', () => ({
  env: { DB: { prepare: () => ({ bind: () => ({ first }) }) } },
}));
vi.mock('../src/houses.ts', () => ({
  requireHouse: async (c: Context, next: Next) => {
    c.set('houseId', 'H1');
    await next();
  },
}));

test.each([
  ['queued', false],
  ['printing', true],
  ['failed', true],
] as const)(
  'reports whether a %s job was claimed after the host went offline',
  async (status, claimed) => {
    first.mockResolvedValueOnce({
      id: 'job',
      status,
      via: null,
      created_at: 0,
      updated_at: 0,
      error: null,
    });
    const response = await printingRoutes.request('/print-jobs/job');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ job: { status: 'failed', via: null, claimed } });
  },
);

test.each([
  [
    'a box label from a build before bags',
    { number: 3, title: 'Books', url: 'https://x/b/AAAA0001' },
    { kind: 'box', number: 3, title: 'Books', url: 'https://x/b/AAAA0001' },
  ],
  [
    'a bag label',
    { kind: 'bag', number: 3, bag: 'A', title: 'Screws', url: 'https://x/b/AAAA0001/A' },
    { kind: 'bag', number: 3, bag: 'A', title: 'Screws', url: 'https://x/b/AAAA0001/A' },
  ],
  [
    'a spice label',
    { kind: 'spice', name: 'Cumin', font: 'script', letterCase: 'upper' },
    { kind: 'spice', name: 'Cumin', font: 'script', letterCase: 'upper' },
  ],
])('relays %s without losing fields', async (_, sent, relayed) => {
  const { label } = await import('../src/printing.ts');
  expect(label.parse(JSON.parse(JSON.stringify(label.parse(sent))))).toEqual(relayed);
});
