import { describe, expect, test } from 'vitest';
import {
  contentsInput,
  groupContents,
  replaceContents,
  type BagRow,
  type ItemRow,
} from '../src/contents.ts';

let n = 0;
const newId = () => `R${++n}`;

/** Play the writes against in-memory tables, the way D1 would, and read the box back. */
function saveAndLoad(body: unknown, before: { items: ItemRow[]; bags: BagRow[] }) {
  let items = [...before.items];
  let bags = [...before.bags];
  for (const { sql, params } of replaceContents(newId, 'BOX', contentsInput.parse(body))) {
    if (sql.startsWith('DELETE FROM items') && sql.includes('bag_id IS NULL')) {
      items = items.filter((item) => item.bag_id !== null);
    } else if (sql.startsWith('DELETE FROM items')) {
      items = [];
    } else if (sql.startsWith('DELETE FROM bags')) {
      bags = [];
    } else if (sql.startsWith('INSERT INTO bags')) {
      const [id, , code, name] = params.map(String);
      bags.push({ id: String(id), code: String(code), name: String(name) });
    } else if (sql.startsWith('INSERT INTO items')) {
      const [id, , name, quantity, source, , bagId] = params;
      items.push({
        id: String(id),
        name: String(name),
        quantity: quantity === null ? null : Number(quantity),
        source: source === 'ai' ? 'ai' : 'manual',
        bag_id: bagId === null ? null : String(bagId),
      });
    } else {
      throw new Error(`unexpected statement ${sql}`);
    }
  }
  return { rows: { items, bags }, box: groupContents(items, bags) };
}

const strip = ({ items, bags }: ReturnType<typeof groupContents>) => ({
  items: items.map(({ name, quantity }) => [name, quantity]),
  bags: bags.map((bag) => ({
    code: bag.code,
    name: bag.name,
    items: bag.items.map(({ name, quantity }) => [name, quantity]),
  })),
});

describe('box contents', () => {
  const body = {
    items: [{ name: 'pan', quantity: 1 }, { name: '  ' }],
    bags: [
      { code: 'a', name: 'Bed screws', items: [{ name: 'M4 bolt', quantity: 8 }, { name: '' }] },
      { code: 'B', name: 'Cables', items: [] },
    ],
  };

  test('bags and their items survive a save and reload', () => {
    const { box } = saveAndLoad(body, { items: [], bags: [] });
    expect(strip(box)).toEqual({
      items: [['pan', 1]],
      bags: [
        { code: 'A', name: 'Bed screws', items: [['M4 bolt', 8]] },
        { code: 'B', name: 'Cables', items: [] },
      ],
    });
  });

  test('an editor that predates bags replaces only the loose items', () => {
    const { rows } = saveAndLoad(body, { items: [], bags: [] });
    const { box } = saveAndLoad({ items: [{ name: 'lid' }] }, rows);
    expect(strip(box)).toEqual({
      items: [['lid', null]],
      bags: [
        { code: 'A', name: 'Bed screws', items: [['M4 bolt', 8]] },
        { code: 'B', name: 'Cables', items: [] },
      ],
    });
  });

  test('an empty bag list removes every bag', () => {
    const { rows } = saveAndLoad(body, { items: [], bags: [] });
    expect(saveAndLoad({ items: [], bags: [] }, rows).box).toEqual({ items: [], bags: [] });
  });

  test.each([
    [
      [
        { code: 'A', name: 'x', items: [] },
        { code: 'a', name: 'y', items: [] },
      ],
    ],
    [[{ code: 'AB', name: 'x', items: [] }]],
    [[{ code: '1', name: 'x', items: [] }]],
  ])('rejects bag letters that are not one unique letter: %j', (bags) => {
    expect(contentsInput.safeParse({ items: [], bags }).success).toBe(false);
  });
});
