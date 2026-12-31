import { expectTypeOf, test } from 'vitest';

import type { BoxPatch, BoxRow, ItemInput, Item } from '../src/index';

test('updates only accept fields editable by a household member', () => {
  expectTypeOf<BoxPatch>().toEqualTypeOf<
    Partial<Pick<BoxRow, 'title' | 'room' | 'notes' | 'status'>>
  >();
  expectTypeOf<BoxPatch['status']>().toEqualTypeOf<'packed' | 'unpacked' | undefined>();
  expectTypeOf<BoxPatch['notes']>().toEqualTypeOf<string | null | undefined>();
});

test('the worker assigns item IDs and accepts unknown quantities', () => {
  expectTypeOf<ItemInput>().toEqualTypeOf<Omit<Item, 'id'>>();
  expectTypeOf<ItemInput['quantity']>().toEqualTypeOf<number | null>();
  expectTypeOf<ItemInput['source']>().toEqualTypeOf<'ai' | 'manual'>();
});
