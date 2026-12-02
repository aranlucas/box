import { expect, test, vi } from 'vitest';

import { inOrder } from '../src/lib/util';

test('waits for each printer write and skips the footer if a data write fails', async () => {
  const header = Promise.withResolvers<void>();
  const write = vi.fn(async (part: string) => {
    if (part === 'header') {
      await header.promise;
    } else if (part === 'data') {
      throw new Error('Printer disconnected');
    }
  });

  const printing = inOrder(['header', 'data', 'footer'], write);
  await vi.waitFor(() => expect(write.mock.calls).toEqual([['header']]));
  header.resolve();
  await expect(printing).rejects.toThrow('Printer disconnected');
  expect(write.mock.calls).toEqual([['header'], ['data']]);
});
