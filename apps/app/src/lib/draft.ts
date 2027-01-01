import type { Bag, Box, BoxPatch, Item } from './api';

/** Pure editing logic for the box screen (unit-tested in test/draft.test.ts). */

export type Draft = { title: string; room: string; notes: string; items: Item[]; bags: Bag[] };
/** Local edits plus the server version they started from. */
export type Edit = { base: Box; draft: Draft };
/** A box's contents as one unit: its loose items and its bags, saved together. */
type Contents = Pick<Draft, 'items' | 'bags'>;
/** What to send to the server; `contents` is absent when neither the items nor the bags were touched. */
export type Changes = { meta: BoxPatch; contents?: Contents };

export const toDraft = (b: Box): Draft => ({
  title: b.title,
  room: b.room ?? '',
  notes: b.notes ?? '',
  items: b.items,
  bags: b.bags,
});

let added = 0;
/** A row the user typed in. Its id only has to be unique on this screen; the server assigns the real one on save. */
export const newItem = (name: string): Item => ({
  id: `new-${++added}`,
  name,
  quantity: null,
  source: 'manual',
});

const BAG_CODES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * The letter for a new bag: the one after the highest letter in use, counting bags already removed
 * in this edit, so a label printed for a bag is never reused by the next bag. Undefined after Z.
 */
export function nextBagCode(draft: Draft, base: Box): string | undefined {
  const used = [...base.bags, ...draft.bags].map((bag) => BAG_CODES.indexOf(bag.code));
  return BAG_CODES[Math.max(-1, ...used) + 1];
}

export const newBag = (code: string): Bag => ({
  id: `new-bag-${++added}`,
  code,
  name: '',
  items: [],
});

const itemsKey = (items: Item[]) => items.map((i) => [i.name, i.quantity]);
const contentsKey = ({ items, bags }: Contents) =>
  JSON.stringify([itemsKey(items), bags.map((bag) => [bag.code, bag.name, itemsKey(bag.items)])]);

/**
 * What the user actually changed, compared with the version they started editing — not the latest
 * server copy — so a background refetch can't make untouched fields look edited.
 */
export function changes({ base, draft }: Edit): Changes {
  const start = toDraft(base);
  const meta: BoxPatch = {};
  if (draft.title !== start.title) {
    meta.title = draft.title.trim() || `Box ${base.number}`;
  }
  if (draft.room !== start.room) {
    meta.room = draft.room;
  }
  if (draft.notes !== start.notes) {
    meta.notes = draft.notes;
  }
  return contentsKey(draft) === contentsKey(start)
    ? { meta }
    : { meta, contents: { items: draft.items, bags: draft.bags } };
}

export const hasChanges = (c: Changes) =>
  Object.keys(c.meta).length > 0 || c.contents !== undefined;

const storedItems = (items: Item[]) =>
  items.flatMap(({ name, ...item }) => (name.trim() ? [{ ...item, name: name.trim() }] : []));
/** What the Worker stores for these contents: names trimmed, blank rows dropped. */
const asStored = ({ items, bags }: Contents): Contents => ({
  items: storedItems(items),
  bags: bags.map(({ id, code, name, items: inBag }) => ({
    id,
    code,
    name: name.trim(),
    items: storedItems(inBag),
  })),
});

/** Items the server appended to `start`, as a photo does. Undefined if the contents changed in any other way. */
function appendedItems(start: Contents, next: Contents): Item[] | undefined {
  const known = asStored(start);
  const count = known.items.length;
  return contentsKey(known) ===
    contentsKey(asStored({ ...next, items: next.items.slice(0, count) }))
    ? next.items.slice(count)
    : undefined;
}

/**
 * Move an edit onto a newer version of the box. Fields the user has not touched since `start` take
 * the new values. If someone else rewrote the contents the user is also editing, the edit stays on
 * its old version, so saving it is refused (409) instead of undoing their change.
 */
export function rebase(edit: Edit, next: Box, start = toDraft(edit.base)): Edit {
  const { draft } = edit;
  const latest = toDraft(next);
  const keep = (field: 'title' | 'room' | 'notes') =>
    draft[field] === start[field] ? latest[field] : draft[field];
  const meta = { title: keep('title'), room: keep('room'), notes: keep('notes') };
  if (contentsKey(draft) === contentsKey(start)) {
    return { base: next, draft: { ...latest, ...meta } };
  }
  const appended = appendedItems(start, next);
  return appended
    ? { base: next, draft: { ...draft, ...meta, items: [...draft.items, ...appended] } }
    : edit;
}

/** After a save: drop the edit, unless the user kept typing while it was in flight. */
export function afterSave(current: Edit | undefined, saved: Draft, next: Box): Edit | undefined {
  return current && current.draft !== saved ? rebase(current, next, saved) : undefined;
}

/** After a save stored the contents but not the other fields: only those are left to save. */
export const afterContentsSave = (current: Edit, saved: Edit, next: Box): Edit =>
  rebase(current, next, {
    ...toDraft(saved.base),
    items: saved.draft.items,
    bags: saved.draft.bags,
  });
