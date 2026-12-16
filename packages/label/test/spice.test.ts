import { describe, expect, it } from 'vitest';
import {
  applyCase,
  bitmapToAscii,
  inkCoverage,
  LABEL_H,
  LABEL_W,
  labelName,
  renderLabel,
  SPICE_FONT_IDS,
  spiceLayout,
  type SpiceLabel,
} from '../src/index';

const spice = (name: string, over: Partial<SpiceLabel> = {}): SpiceLabel => ({
  kind: 'spice',
  name,
  font: 'sans',
  letterCase: 'title',
  ...over,
});

describe('applyCase', () => {
  it.each([
    ['upper', 'smoked paprika', 'SMOKED PAPRIKA'],
    ['lower', 'Garam Masala', 'garam masala'],
    ['title', 'herbes DE provence', 'Herbes de Provence'],
    ['title', 'the spice of life', 'The Spice of Life'],
  ] as const)('%s: %s → %s', (letterCase, text, expected) => {
    expect(applyCase(text, letterCase)).toBe(expected);
  });
});

describe('spice labels', () => {
  it.each(SPICE_FONT_IDS)('prints in %s with clear edges and safe ink coverage', (font) => {
    for (const name of ['Cumin', 'Herbes de Provence', 'Ras el hanout']) {
      const bmp = renderLabel(spice(name, { font, letterCase: 'upper' }));
      const ink = inkCoverage(bmp);
      expect(ink).toBeGreaterThan(0.05);
      // Thermal limit: keep well under 60% black.
      expect(ink).toBeLessThan(0.5);
      for (let x = 0; x < LABEL_W; x++) {
        for (const y of [0, 1, LABEL_H - 2, LABEL_H - 1]) {
          expect(bmp.data[y * LABEL_W + x]).toBe(0);
        }
      }
      for (let y = 0; y < LABEL_H; y++) {
        for (const x of [0, 1, LABEL_W - 2, LABEL_W - 1]) {
          expect(bmp.data[y * LABEL_W + x]).toBe(0);
        }
      }
    }
  });

  it('puts a short name on one big line and wraps a long one at a space', () => {
    expect(spiceLayout(spice('Cumin')).lines.map((l) => l.text)).toEqual(['Cumin']);
    expect(spiceLayout(spice('Herbes de Provence')).lines.map((l) => l.text)).toEqual([
      'Herbes de',
      'Provence',
    ]);
    expect(spiceLayout(spice('Cumin')).size).toBeGreaterThan(
      spiceLayout(spice('Herbes de Provence')).size,
    );
  });

  it('flags a name that only fits too small to read', () => {
    expect(spiceLayout(spice('Cumin')).fits).toBe(true);
    expect(spiceLayout(spice('Supercalifragilisticexpialidociousseasoningblend')).fits).toBe(false);
  });

  it('strips accents and draws unknown characters as "?"', () => {
    const accented = bitmapToAscii(renderLabel(spice('Piment d’Espelette')));
    const plain = bitmapToAscii(renderLabel(spice('Piment d?Espelette')));
    expect(accented).toBe(plain);
    expect(bitmapToAscii(renderLabel(spice('Café')))).toBe(
      bitmapToAscii(renderLabel(spice('Cafe'))),
    );
  });

  it('is deterministic', () => {
    const label = spice('Smoked paprika', { font: 'script' });
    expect(bitmapToAscii(renderLabel(label))).toBe(bitmapToAscii(renderLabel(label)));
  });

  it('an empty name prints a blank label', () => {
    expect(inkCoverage(renderLabel(spice('  ')))).toBe(0);
  });

  it('names the label by its spice', () => {
    expect(labelName(spice('Cumin'))).toBe('“Cumin”');
  });
});
