// Runs the real migrations and the real contents/search SQL in SQLite (D1 is SQLite), so a typo in a
// query fails here rather than in production. Complements contents.test.ts, which checks the logic.
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, test } from 'vitest';
import {
  contentsInput,
  groupContents,
  replaceContents,
  selectBags,
  selectItems,
  type BagRow,
  type ItemRow,
} from '../src/contents.ts';
import { keywordMatch, searchItems, summaries } from '../src/search.ts';

const migrations = new URL('../migrations/', import.meta.url);
let db: DatabaseSync;
let n = 0;
const newId = () => `R${++n}`;

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const file of readdirSync(migrations).toSorted()) {
    db.exec(readFileSync(new URL(file, migrations), 'utf8'));
  }
  db.exec(`INSERT INTO houses (id, name, created_at) VALUES ('H1', 'Home', 1);
    INSERT INTO boxes (id, house_id, number, title, status, created_at, updated_at)
      VALUES ('BOX', 'H1', 14, 'Bedroom', 'packed', 1, 1)`);
});

function save(body: unknown) {
  for (const { sql, params } of replaceContents(newId, 'BOX', contentsInput.parse(body))) {
    db.prepare(sql).run(...params);
  }
}
const load = () =>
  groupContents(
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- rows of the tables just migrated
    db.prepare(selectItems).all('BOX') as ItemRow[],
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as above
    db.prepare(selectBags).all('BOX') as BagRow[],
  );

describe('box contents in SQLite', () => {
  test('a bag with items saves and loads back', () => {
    save({
      items: [{ name: 'lamp' }],
      bags: [{ code: 'A', name: 'Bed frame screws', items: [{ name: 'M6 bolt', quantity: 8 }] }],
    });
    expect(load()).toMatchObject({
      items: [{ name: 'lamp' }],
      bags: [{ code: 'A', name: 'Bed frame screws', items: [{ name: 'M6 bolt', quantity: 8 }] }],
    });
    // Saving again replaces, rather than duplicates, the bags.
    save({ items: [], bags: [{ code: 'A', name: 'Screws', items: [] }] });
    expect(load()).toMatchObject({ items: [], bags: [{ code: 'A', name: 'Screws', items: [] }] });
  });

  test('search finds a box by a bag name or a bagged item, and lists them as contents', () => {
    save({
      items: [{ name: 'lamp' }],
      bags: [{ code: 'A', name: 'Bed frame screws', items: [{ name: 'allen key' }] }],
    });
    const search = db.prepare(
      `${summaries}, ${keywordMatch} AS keyword_match, ${searchItems} AS search_items
       FROM boxes b WHERE b.house_id = ?3`,
    );
    expect(search.get('frame screws', '', 'H1')).toMatchObject({
      keyword_match: 1,
      item_count: 2,
      preview: 'lamp, allen key',
      search_items: 'lamp, allen key, Bed frame screws',
    });
    expect(search.get('allen', '', 'H1')).toMatchObject({ keyword_match: 1 });
    // NULL, not 0, when the box has no room or notes; either way it is not a keyword match.
    expect(search.get('blender', '', 'H1')?.keyword_match).toBeFalsy();
  });

  test('deleting the box removes its bags and their items', () => {
    save({ items: [], bags: [{ code: 'A', name: 'Screws', items: [{ name: 'bolt' }] }] });
    db.exec("DELETE FROM boxes WHERE id = 'BOX'");
    expect(db.prepare('SELECT COUNT(*) AS n FROM bags').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM items').get()).toEqual({ n: 0 });
  });
});
