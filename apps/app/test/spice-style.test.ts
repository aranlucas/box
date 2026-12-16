import { describe, expect, test, vi } from 'vitest';

vi.mock('../src/lib/preferences', () => ({ preferenceKeys: {}, preferences: {} }));
const { DEFAULT_SPICE_STYLE, parseSpiceStyle } = await import('../src/lib/spice-style');

describe('parseSpiceStyle', () => {
  test('reads back a saved style', () => {
    expect(parseSpiceStyle('{"font":"script","letterCase":"upper"}')).toEqual({
      font: 'script',
      letterCase: 'upper',
    });
  });

  test.each([
    null,
    '',
    'not json',
    '{"font":"comic-sans","letterCase":"upper"}',
    '{"font":"serif"}',
  ])('falls back to the default for %j', (stored) => {
    expect(parseSpiceStyle(stored)).toEqual(DEFAULT_SPICE_STYLE);
  });
});
