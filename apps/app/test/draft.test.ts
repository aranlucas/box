import { describe, expect, test } from 'vitest';

import type { Box } from '../src/lib/api';
import {
  afterContentsSave,
  afterSave,
  changes,
  newBag,
  newItem,
  nextBagCode,
  rebase,
  toDraft,
} from '../src/lib/draft';

const box = (over: Partial<Box> = {}): Box => ({
  id: 'B1',
  house_id: 'H1',
  number: 3,
  title: 'Kitchen',
  room: 'Kitchen',
  notes: null,
  status: 'packed',
  created_at: 1,
  updated_at: 100,
  items: [
    { id: 'i1', name: 'pan', quantity: 1, source: 'ai' },
    { id: 'i2', name: 'pot', quantity: null, source: 'ai' },
  ],
  bags: [],
  photos: [],
  can_edit: true,
  ...over,
});

describe('changes', () => {
  test('a title-only edit sends only the title, never the item list', () => {
    const base = box();
    const draft = { ...toDraft(base), title: 'Pots & pans' };
    expect(changes({ base, draft })).toEqual({ meta: { title: 'Pots & pans' } });
  });

  test('untouched items stay untouched even if the server copy moved on (diff is vs the base)', () => {
    const base = box();
    const draft = { ...toDraft(base), room: 'Pantry' };
    // someone else added an item on the server; our base is still the old version
    expect(changes({ base, draft }).contents).toBeUndefined();
  });

  test('editing an item sends the full list', () => {
    const base = box();
    const items = base.items.map((item) => (item.name === 'pan' ? { ...item, quantity: 2 } : item));
    expect(changes({ base, draft: { ...toDraft(base), items } }).contents).toEqual({
      items,
      bags: [],
    });
  });

  test('an emptied title falls back to "Box N"', () => {
    const base = box();
    expect(changes({ base, draft: { ...toDraft(base), title: '  ' } }).meta).toEqual({
      title: 'Box 3',
    });
  });

  test('no edits → nothing to send', () => {
    const base = box();
    expect(changes({ base, draft: toDraft(base) })).toEqual({ meta: {} });
  });
});

describe('afterSave', () => {
  test('clears the edit when nothing was typed during the save', () => {
    const base = box();
    const draft = { ...toDraft(base), title: 'X' };
    expect(afterSave({ base, draft }, draft, box({ title: 'X', updated_at: 200 }))).toBeUndefined();
  });

  test('keeps edits typed while the save was in flight, rebased on the saved box', () => {
    const base = box();
    const saved = { ...toDraft(base), title: 'X' };
    const typedSince = { ...saved, notes: 'fragile' };
    const next = box({ title: 'X', updated_at: 200 });
    expect(afterSave({ base, draft: typedSince }, saved, next)).toEqual({
      base: next,
      draft: typedSince,
    });
  });

  test('keeps items typed while the list was being saved, and can save them', () => {
    const base = box();
    const saved = { ...toDraft(base), items: [...base.items, newItem('tape '), newItem(' ')] };
    const typedSince = { ...saved, items: [...saved.items, newItem('string')] };
    // The Worker gives every row a new id, trims names and drops blank rows.
    const items: Box['items'] = [
      { id: 'n1', name: 'pan', quantity: 1, source: 'ai' },
      { id: 'n2', name: 'pot', quantity: null, source: 'ai' },
      { id: 'n3', name: 'tape', quantity: null, source: 'manual' },
    ];
    const next = box({ updated_at: 200, items });
    expect(afterSave({ base, draft: typedSince }, saved, next)).toEqual({
      base: next,
      draft: typedSince,
    });
  });
});

test('after only the contents were stored, just the other fields are left to save', () => {
  const base = box();
  const saved = { ...toDraft(base), title: 'Mine', items: [...base.items, newItem('tape')] };
  const next = box({ updated_at: 200, items: saved.items });
  const left = afterContentsSave({ base, draft: saved }, { base, draft: saved }, next);
  expect(left.base.updated_at).toBe(200);
  expect(changes(left)).toEqual({ meta: { title: 'Mine' } });
});

describe('rebase', () => {
  const lid = { id: 'i3', name: 'lid', quantity: null, source: 'ai' } as const;

  test('keeps local edits and appends the items a photo found', () => {
    const base = box();
    const draft = { ...toDraft(base), title: 'Mine' };
    const withNew = box({ updated_at: 300, items: [...base.items, lid] });
    expect(rebase({ base, draft }, withNew)).toEqual({
      base: withNew,
      draft: { ...draft, items: withNew.items },
    });
    const typed = newItem('tape');
    const edited = { base, draft: { ...draft, items: [...base.items, typed] } };
    expect(rebase(edited, withNew).draft.items).toEqual([...base.items, typed, lid]);
  });

  test('fields the user did not touch take what someone else saved', () => {
    const base = box();
    const next = box({ updated_at: 300, room: 'Attic', items: [{ ...lid, id: 'n1' }] });
    const edit = rebase({ base, draft: { ...toDraft(base), title: 'Mine' } }, next);
    expect(changes(edit)).toEqual({ meta: { title: 'Mine' } });
  });

  test('a list both people edited keeps its old version, so the save is refused', () => {
    const base = box();
    const next = box({ updated_at: 300, items: [{ ...lid, id: 'n1' }] });
    const draft = { ...toDraft(base), items: [...base.items, newItem('tape')] };
    expect(rebase({ base, draft }, next).base.updated_at).toBe(100);
  });
});

describe('newItem', () => {
  test('gives every added row its own id, so list rows keep their identity', () => {
    expect(newItem('tape').id).not.toBe(newItem('tape').id);
  });

  test('a typed-in row counts as a change to the item list', () => {
    const base = box();
    const items = [...base.items, newItem('tape')];
    expect(changes({ base, draft: { ...toDraft(base), items } }).contents).toEqual({
      items,
      bags: [],
    });
  });
});

describe('bags', () => {
  const screws = { id: 'g1', code: 'A', name: 'Screws', items: [] };

  test('adding, renaming or filling a bag is a change to the contents', () => {
    const base = box({ bags: [screws] });
    const start = toDraft(base);
    const added = { ...start, bags: [...start.bags, newBag('B')] };
    const renamed = { ...start, bags: [{ ...screws, name: 'Bolts' }] };
    const filled = { ...start, bags: [{ ...screws, items: [newItem('M4 bolt')] }] };
    for (const draft of [added, renamed, filled]) {
      expect(changes({ base, draft }).contents).toEqual({ items: base.items, bags: draft.bags });
    }
  });

  test('a new bag takes the letter after the highest one, even one removed in this edit', () => {
    const base = box({ bags: [screws, { ...screws, id: 'g2', code: 'B' }] });
    const draft = { ...toDraft(base), bags: [screws] };
    expect(nextBagCode(draft, base)).toBe('C');
    expect(nextBagCode(toDraft(box()), box())).toBe('A');
  });

  test('there is no letter after Z', () => {
    const bags = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', (code) => ({ ...screws, code }));
    expect(nextBagCode(toDraft(box({ bags })), box({ bags }))).toBeUndefined();
  });
});
