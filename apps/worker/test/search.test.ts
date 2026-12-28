import { DatabaseSync } from 'node:sqlite';
import { expect, test, vi } from 'vitest';
import app from '../src/index.ts';
import { provider } from '../src/provider.ts';

// Exercise the list route and its actual SQL with a small, read-only inventory.
const db = new DatabaseSync(':memory:');
db.exec(`
  CREATE TABLE members (user_id, house_id, role);
  INSERT INTO members VALUES ('U1', 'H1', 'owner');
  CREATE TABLE boxes (id, house_id, number INTEGER, title, room, notes);
  INSERT INTO boxes VALUES
    ('home', 'H1', 14, 'Workshop', NULL, NULL),
    ('other', 'H2', 14, 'Bedroom', NULL, NULL),
    ('tape', 'H1', 15, '3M tape', NULL, 'See #14A');
  CREATE TABLE bags (box_id, code, name, position);
  INSERT INTO bags VALUES
    ('home', 'A', '', 0), ('other', 'A', '', 0), ('other', 'B', '', 1), ('tape', 'A', '', 0);
  CREATE TABLE items (box_id, bag_id, name, position);
  CREATE TABLE box_search_embeddings (box_id, cache_key, embedding);
`);

vi.mock('cloudflare:workers', () => ({
  env: {
    DB: {
      prepare: (sql: string) => ({
        bind: (...params: string[]) => ({
          first: async () => db.prepare(sql).get(...params),
          all: async () => ({ results: db.prepare(sql).all(...params) }),
        }),
      }),
    },
  },
}));
vi.mock(import('../src/auth/session.ts'), async (original) => ({
  ...(await original()),
  userFromRequest: async () => ({ id: 'U1', name: null, email: null }),
}));
vi.mock('../src/provider.ts', () => ({ MODEL: 'test', provider: vi.fn() }));

async function search(query: string) {
  vi.mocked(provider).mockClear();
  const response = await app.request(`/api/boxes?q=${encodeURIComponent(query)}`, {
    headers: { 'x-house-id': 'H1' },
  });
  expect(response.status).toBe(200);
  return response.json();
}

test.each(['#14A', ' Bag #0014a ', 'bag 14A', 'box #14'])(
  'finds only the labeled box for %s without semantic search',
  async (query) => {
    expect(await search(query)).toMatchObject({ boxes: [{ id: 'home' }] });
    expect(provider).not.toHaveBeenCalled();
  },
);

test('a bag in another house cannot match the same box number here', async () => {
  expect(await search('#14B')).toEqual({ boxes: [] });
  expect(provider).not.toHaveBeenCalled();
});

test('an unprefixed product name still matches ordinary text', async () => {
  expect(await search('3M')).toMatchObject({ boxes: [{ id: 'tape' }] });
});
