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
