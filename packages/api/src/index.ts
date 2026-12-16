// The JSON the Worker sends and the app reads. Types only: both sides import from here, so a
// change to a response shape fails the typecheck on whichever side was not updated.
import type { LabelInput, LetterCase, SpiceFontId } from '@box/label';

export type BoxStatus = 'packed' | 'unpacked';
export type Item = { id: string; name: string; quantity: number | null; source: 'ai' | 'manual' };
export type Photo = { id: string; created_at: number };

/** A row of the `boxes` table. */
export type BoxRow = {
  id: string;
  house_id: string;
  number: number;
  title: string;
  room: string | null;
  notes: string | null;
  status: BoxStatus;
  created_at: number;
  updated_at: number;
};
/** A bag packed inside a box. `code` is one letter, unique within the box: bag "A" of box 14 prints as "#14A". */
export type Bag = { id: string; code: string; name: string; items: Item[] };
/** A box as the members of its house see it. `items` are the ones loose in the box; each bag lists its own. */
export type Box = BoxRow & { items: Item[]; bags: Bag[]; photos: Photo[]; can_edit: true };
/** A box as anyone else with its link sees it: what is inside, but not its house or notes. */
export type PublicBox = Pick<BoxRow, 'id' | 'number' | 'title' | 'room' | 'status'> & {
  items: Item[];
  bags: Bag[];
  photos: Photo[];
  can_edit: false;
};
/** GET /boxes/:id answers a member of the box's house with the box, and anyone else with the public view. */
export type BoxView = Box | PublicBox;
export type BoxSummary = BoxRow & { item_count: number; preview: string | null };
export type BoxPatch = Partial<Pick<BoxRow, 'title' | 'room' | 'notes' | 'status'>>;
/** What an editor sends for one row of the item list; the server assigns ids. */
export type ItemInput = Pick<Item, 'name' | 'quantity' | 'source'>;
/** What an editor sends for one bag. The code is kept from the server, or the next free letter for a new bag. */
export type BagInput = { code: string; name: string; items: ItemInput[] };

export type Role = 'owner' | 'member';
export type House = { id: string; name: string; role: Role };
export type User = { id: string; name: string | null; email: string | null };
export type Me = { user: User | null; houses: House[] };
export type Member = { user_id: string; name: string | null; email: string | null; role: Role };
export type PendingInvite = { id: string; created_at: number; expires_at: number };
export type InviteStatus = 'valid' | 'used' | 'expired' | 'revoked';
export type InviteInfo = { house_name: string; inviter_name: string | null; status: InviteStatus };

/** The typeface and letter case of a spice label in a photo, and the spice's name as it reads (or ""). */
export type SpiceMatch = { font: SpiceFontId; letterCase: LetterCase; name: string };

/** A device in the house that has a printer connected right now (a row of the connection status table). */
export type HouseholdPrinter = {
  device_id: string;
  device_name: string;
  printer_name: string | null;
};
export type QueuedJob = { id: string; label: LabelInput; requestedBy: string; createdAt: number };
export type PrintJobStatus = 'queued' | 'printing' | 'done' | 'failed';
export type PrintJob = {
  id: string;
  status: PrintJobStatus;
  /** Whether a host took the job, even if it has since disconnected. */
  claimed: boolean;
  error: string | null;
  via: string | null;
};
