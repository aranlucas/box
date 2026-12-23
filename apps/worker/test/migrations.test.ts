// Applies the real migrations to a database that already holds boxes, items and photos, with foreign
// keys enforced as D1 does. Migrations reach production by hand, so one that loses data through a
// cascade, or breaks the Worker still running between migrate and deploy, has to fail here.
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, expect, test } from 'vitest';

const migrations = new URL('../migrations/', import.meta.url);
let db: DatabaseSync;
let before: unknown;

const apply = (file: string) => {
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(readFileSync(new URL(file, migrations), 'utf8'));
};
const contents = () => ({
  boxes: db.prepare('SELECT id, number, title, room, notes, status FROM boxes ORDER BY id').all(),
  items: db
    .prepare('SELECT id, box_id, name, quantity, source, position FROM items ORDER BY id')
    .all(),
  photos: db.prepare('SELECT id, box_id, r2_key, created_at FROM photos ORDER BY id').all(),
});

const addBag = (id: string, code: string) => {
  db.exec(`INSERT INTO bags (id, box_id, code, name, position)
    VALUES ('${id}', 'AAAA0001', '${code}', 'Screws', 0)`);
};

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  const [first = '', ...later] = readdirSync(migrations).toSorted();
  apply(first);
  db.exec(`INSERT INTO boxes VALUES
      ('AAAA0001', 1, 'Kitchen', NULL, NULL, 'packed', 1, 1),
      ('AAAA0002', 2, 'Books', 'Office', NULL, 'packed', 1, 1);
    INSERT INTO items VALUES
      ('I1', 'AAAA0001', 'pan', 1, 'ai', 0),
      ('I2', 'AAAA0001', 'pot', NULL, 'ai', 1),
      ('I3', 'AAAA0002', 'novel', 3, 'manual', 0);
    INSERT INTO photos VALUES
      ('P1', 'AAAA0001', 'photos/AAAA0001/P1', 1),
      ('P2', 'AAAA0002', 'photos/AAAA0002/P2', 1);`);
  before = contents();
  for (const file of later) {
    apply(file);
  }
});

test('existing boxes, items and photos survive, and the boxes move to the Home house', () => {
  expect(contents()).toEqual(before);
  expect(db.prepare('SELECT DISTINCT house_id FROM boxes').all()).toEqual([
    { house_id: 'HOME0000' },
  ]);
  expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
});

test('the Worker from before houses can still add a box, which lands in Home', () => {
  db.exec(`INSERT INTO boxes (id, number, title, room, status, created_at, updated_at) VALUES
    ('OLD00001', (SELECT COALESCE(MAX(number), 0) + 1 FROM boxes), 'old worker', NULL, 'packed', 1, 1)`);
  expect(db.prepare("SELECT house_id, number FROM boxes WHERE id = 'OLD00001'").get()).toEqual({
    house_id: 'HOME0000',
    number: 3,
  });
});

test('the Worker from before bags can still add an item, which is loose in its box', () => {
  db.exec(`INSERT INTO items (id, box_id, name, quantity, source, position)
    VALUES ('I9', 'AAAA0001', 'lid', NULL, 'ai', 2)`);
  expect(db.prepare("SELECT bag_id FROM items WHERE id = 'I9'").get()).toEqual({ bag_id: null });
});

test('box numbers are unique within a house, not across houses', () => {
  const addToGarage = (id: string) => {
    db.exec(`INSERT INTO boxes (id, number, title, status, created_at, updated_at, house_id)
      VALUES ('${id}', 1, 'x', 'packed', 1, 1, 'H2')`);
  };
  db.exec("INSERT INTO houses (id, name, created_at) VALUES ('H2', 'Garage', 1)");
  addToGarage('BBBB0001');
  expect(() => {
    addToGarage('BBBB0002');
  }).toThrow('UNIQUE constraint failed: boxes.house_id, boxes.number');
});

test('a bag has one uppercase letter, used once in its box', () => {
  addBag('G1', 'A');
  expect(() => {
    addBag('G2', 'A');
  }).toThrow('UNIQUE constraint failed: bags.box_id, bags.code');
  expect(() => {
    addBag('G3', 'a');
  }).toThrow('CHECK constraint failed');
});

test('deleting a box takes its items, bags and photos with it, and nothing else', () => {
  db.exec(`INSERT INTO bags (id, box_id, code, name, position)
      VALUES ('G1', 'AAAA0001', 'A', 'Screws', 0);
    INSERT INTO items (id, box_id, name, quantity, source, position, bag_id)
      VALUES ('I10', 'AAAA0001', 'M4 bolt', 8, 'manual', 0, 'G1');
    DELETE FROM boxes WHERE id = 'AAAA0001'`);
  expect(db.prepare('SELECT id FROM items').all()).toEqual([{ id: 'I3' }]);
  expect(db.prepare('SELECT id FROM bags').all()).toEqual([]);
  expect(db.prepare('SELECT id FROM photos').all()).toEqual([{ id: 'P2' }]);
});
