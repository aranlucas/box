// A box's contents: items loose in the box, and bags that each hold their own items.
// One table each in D1 (items.bag_id is NULL for a loose item); one nested shape in the API.
import type { Bag, BagInput, Item, ItemInput } from '@box/api';
import { z } from 'zod';

/** A row of `items` as read for a box: bag_id is NULL for an item loose in the box. */
export type ItemRow = Item & { bag_id: string | null };
export type BagRow = { id: string; code: string; name: string };

/** A box's items, bagged or loose, in order; and its bags. Bind the box id. */
export const selectItems =
  'SELECT id, name, quantity, source, bag_id FROM items WHERE box_id = ? ORDER BY position';
export const selectBags = 'SELECT id, code, name FROM bags WHERE box_id = ? ORDER BY position';

/** Nest the box's item rows under their bags, keeping each list's own order. */
export function groupContents(
  itemRows: ItemRow[],
  bagRows: BagRow[],
): { items: Item[]; bags: Bag[] } {
  const bags = bagRows.map((bag): Bag => ({ ...bag, items: [] }));
  const byId = new Map(bags.map((bag) => [bag.id, bag]));
  const items: Item[] = [];
  for (const { bag_id: bagId, ...item } of itemRows) {
    (bagId === null ? items : (byId.get(bagId)?.items ?? items)).push(item);
  }
  return { items, bags };
}

const itemInput = z.object({
  name: z.string().trim(),
  quantity: z.int().nullable().default(null),
  source: z.enum(['ai', 'manual']).default('manual'),
}) satisfies z.ZodType<ItemInput>;

/** Drops rows left blank in the editor. */
const items = z.array(itemInput).transform((list) => list.filter((item) => item.name));

export const BAG_CODE = /^[A-Z]$/;
const bagInput = z.object({
  code: z.string().trim().toUpperCase().regex(BAG_CODE, 'A bag code is one letter, A to Z'),
  name: z.string().trim().max(80),
  items,
}) satisfies z.ZodType<BagInput>;

export const contentsInput = z.object({
  items,
  /**
   * Absent from editors that predate bags: they replace only the loose items and leave bags alone.
   * Present (even empty): the complete list of bags, replacing what the box had.
   */
  bags: z
    .array(bagInput)
    .refine(
      (bags) => new Set(bags.map((bag) => bag.code)).size === bags.length,
      'Two bags have the same letter',
    )
    .optional(),
  /** The box version the editor started from. */
  if_updated_at: z.number().optional(),
});
export type ContentsInput = z.infer<typeof contentsInput>;

type Statement = { sql: string; params: (string | number | null)[] };
type NewItem = { name: string; quantity: number | null; source?: Item['source'] };

const insertItem =
  'INSERT INTO items (id, box_id, name, quantity, source, position, bag_id) VALUES (?, ?, ?, ?, ?, ?, ?)';

export const itemInserts = (
  newId: () => string,
  boxId: string,
  list: NewItem[],
  startPos: number,
  bagId: string | null = null,
): Statement[] =>
  list.map((item, i) => ({
    sql: insertItem,
    params: [newId(), boxId, item.name, item.quantity, item.source ?? 'ai', startPos + i, bagId],
  }));

/** The writes that replace a box's contents with `input`, in order. */
export function replaceContents(
  newId: () => string,
  boxId: string,
  input: Pick<ContentsInput, 'items' | 'bags'>,
): Statement[] {
  if (!input.bags) {
    return [
      { sql: 'DELETE FROM items WHERE box_id = ? AND bag_id IS NULL', params: [boxId] },
      ...itemInserts(newId, boxId, input.items, 0),
    ];
  }
  return [
    { sql: 'DELETE FROM items WHERE box_id = ?', params: [boxId] },
    { sql: 'DELETE FROM bags WHERE box_id = ?', params: [boxId] },
    ...itemInserts(newId, boxId, input.items, 0),
    ...input.bags.flatMap((bag, position) => {
      const bagId = newId();
      return [
        {
          sql: 'INSERT INTO bags (id, box_id, code, name, position) VALUES (?, ?, ?, ?, ?)',
          params: [bagId, boxId, bag.code, bag.name, position],
        },
        ...itemInserts(newId, boxId, bag.items, 0, bagId),
      ];
    }),
  ];
}
