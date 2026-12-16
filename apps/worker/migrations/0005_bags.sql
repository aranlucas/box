-- Bags packed inside a box (a bag of screws, cables, cutlery), each with its own label.
-- Additive only: the previous Worker keeps working between migrate and deploy.
CREATE TABLE bags (
  id TEXT PRIMARY KEY,
  box_id TEXT NOT NULL REFERENCES boxes(id) ON DELETE CASCADE,
  -- One letter, unique within the box. Printed as "#14A" and part of the bag's QR link
  -- (/b/<box id>/A). A bag keeps its letter; a new bag takes the next one after the highest in
  -- the box, so a letter only comes back if the highest-lettered bag was removed.
  code TEXT NOT NULL CHECK (length(code) = 1 AND code BETWEEN 'A' AND 'Z'),
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  UNIQUE (box_id, code)
);

-- An item is either loose in its box (NULL) or in one of the box's bags.
ALTER TABLE items ADD COLUMN bag_id TEXT REFERENCES bags(id) ON DELETE CASCADE;
CREATE INDEX items_bag ON items(bag_id);
