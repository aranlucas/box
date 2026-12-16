import type { Bag, Box, BoxRow, Item, Photo, PublicBox } from '@box/api';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { canAccessHouse } from '../src/houses.ts';
import { userFromRequest } from '../src/auth/session.ts';
import type { BagRow, ItemRow } from '../src/contents.ts';
import app from '../src/index.ts';

// One stored box: an item loose in it, a bag with an item, and a photo. D1 and R2 answer only the
// queries these routes make.
const { stored, env } = vi.hoisted(() => {
  const box = {
    id: 'BOX00001',
    house_id: 'PRIVATEHOUSE',
    number: 7,
    title: 'Kitchen glassware',
    room: 'Kitchen',
    notes: 'Spare house key taped inside',
    status: 'packed',
    created_at: 1,
    updated_at: 2,
  } satisfies BoxRow;
  const itemRows: ItemRow[] = [
    { id: 'ITEM1', name: 'Wine glasses', quantity: 6, source: 'ai', bag_id: null },
    { id: 'ITEM2', name: 'Corkscrew', quantity: null, source: 'manual', bag_id: 'BAG1' },
  ];
  const bagRows: BagRow[] = [{ id: 'BAG1', code: 'A', name: 'Bar tools' }];
  const photos: Photo[] = [{ id: 'PHOTO1', created_at: 1 }];
  const query = (sql: string, id: unknown) => ({
    first: async () => {
      if (sql.startsWith('SELECT * FROM boxes')) {
        return id === box.id ? box : null;
      }
      if (sql.startsWith('SELECT r2_key FROM photos')) {
        return id === 'PHOTO1' ? 'photos/BOX00001/PHOTO1' : null;
      }
      throw new Error(`unexpected query: ${sql}`);
    },
    all: async () => {
      const matches = id === box.id;
      if (sql.includes('FROM items')) {
        return { results: matches ? itemRows : [] };
      }
      if (sql.includes('FROM bags')) {
        return { results: matches ? bagRows : [] };
      }
      if (sql.includes('FROM photos')) {
        return { results: matches ? photos : [] };
      }
      throw new Error(`unexpected query: ${sql}`);
    },
  });
  return {
    stored: { box, photos },
    env: {
      DB: { prepare: (sql: string) => ({ bind: (id: unknown) => query(sql, id) }) },
      PHOTOS: {
        get: async (key: string) =>
          key === 'photos/BOX00001/PHOTO1'
            ? { body: 'jpeg bytes', httpMetadata: { contentType: 'image/jpeg' } }
            : null,
      },
      BOX_LIMIT: { limit: vi.fn<(options: RateLimitOptions) => Promise<RateLimitOutcome>>() },
    },
  };
});
vi.mock('cloudflare:workers', () => ({ env }));
// Who is asking, and whether they belong to the box's house, is decided by these two.
vi.mock(import('../src/auth/session.ts'), async (original) => ({
  ...(await original()),
  userFromRequest: vi.fn(),
}));
vi.mock(import('../src/houses.ts'), async (original) => ({
  ...(await original()),
  canAccessHouse: vi.fn(),
}));

const visitor = { id: 'U2', name: 'Visitor', email: null };
const getBox = (id: string) =>
  app.request(`/api/boxes/${id}`, { headers: { 'cf-connecting-ip': '203.0.113.7' } });

const { limit } = env.BOX_LIMIT;

beforeEach(() => {
  vi.mocked(userFromRequest).mockResolvedValue(null);
  vi.mocked(canAccessHouse).mockResolvedValue(false);
  limit.mockReset();
  limit.mockResolvedValue({ success: true });
});

describe('GET /api/boxes/:id', () => {
  const items: Item[] = [{ id: 'ITEM1', name: 'Wine glasses', quantity: 6, source: 'ai' }];
  const bags: Bag[] = [
    {
      id: 'BAG1',
      code: 'A',
      name: 'Bar tools',
      items: [{ id: 'ITEM2', name: 'Corkscrew', quantity: null, source: 'manual' }],
    },
  ];
  const publicBox: PublicBox = {
    id: 'BOX00001',
    number: 7,
    title: 'Kitchen glassware',
    room: 'Kitchen',
    status: 'packed',
    items,
    bags,
    photos: stored.photos,
    can_edit: false,
  };

  test('shows a signed-out visitor what is inside, without the house or the notes', async () => {
    const response = await getBox('box00001');

    expect(response.status).toBe(200);
    const body = await response.text();
    expect(JSON.parse(body)).toStrictEqual({ box: publicBox });
    expect(body).not.toContain('PRIVATEHOUSE');
    expect(body).not.toContain('Spare house key');
  });

  test('shows a signed-in user outside the house the same public view', async () => {
    vi.mocked(userFromRequest).mockResolvedValue(visitor);

    const response = await getBox('BOX00001');

    expect(canAccessHouse).toHaveBeenCalledWith(visitor, 'PRIVATEHOUSE');
    expect(await response.json()).toStrictEqual({ box: publicBox });
  });

  test("gives members of the box's house the whole box, outside the lookup limit", async () => {
    vi.mocked(userFromRequest).mockResolvedValue(visitor);
    vi.mocked(canAccessHouse).mockResolvedValue(true);

    const response = await getBox('BOX00001');

    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({
      box: { ...stored.box, items, bags, photos: stored.photos, can_edit: true } satisfies Box,
    });
    expect(limit).not.toHaveBeenCalled();
  });

  test('counts each lookup from outside the house against the caller IP', async () => {
    await getBox('BOX00001');
    await getBox('MISSING1');

    expect(limit.mock.calls).toEqual([[{ key: 'box:203.0.113.7' }], [{ key: 'box:203.0.113.7' }]]);
  });

  test('answers 404 for a box that does not exist', async () => {
    const response = await getBox('MISSING1');

    expect(response.status).toBe(404);
  });

  test.each(['BOX00001', 'MISSING1'])(
    'answers 429 over the limit, whether or not %s exists',
    async (id) => {
      limit.mockResolvedValue({ success: false });

      const response = await getBox(id);

      expect(response.status).toBe(429);
      expect(await response.json()).toStrictEqual({
        error: 'Too many boxes opened. Try again in a minute.',
      });
    },
  );
});

describe('GET /api/photos/:id', () => {
  test('lets the viewer keep a photo, but not a shared cache', async () => {
    const response = await app.request('/api/photos/photo1');

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(response.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    expect(await response.text()).toBe('jpeg bytes');
  });

  test('answers 404 for a photo that does not exist', async () => {
    const response = await app.request('/api/photos/NOPE');

    expect(response.status).toBe(404);
  });
});
