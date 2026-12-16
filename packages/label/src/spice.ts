// Spice-jar labels: just the spice's name, as big as it fits, in a typeface matched to the jars.
import { createBitmap, LABEL_H, LABEL_W, type Bitmap } from './bitmap';
import condensed from './fonts/condensed';
import handwritten from './fonts/handwritten';
import sans from './fonts/sans';
import script from './fonts/script';
import serif from './fonts/serif';
import typewriter from './fonts/typewriter';
import {
  drawOutlineText,
  fitToFont,
  loadOutlineFont,
  measureLine,
  type OutlineFont,
  type OutlineFontData,
} from './outline';
import type { LetterCase, SpiceFontId } from './spiceFonts';

export type SpiceLabel = { kind: 'spice'; name: string; font: SpiceFontId; letterCase: LetterCase };

const DATA: Record<SpiceFontId, OutlineFontData> = {
  sans,
  serif,
  script,
  condensed,
  typewriter,
  handwritten,
};
const loaded = new Map<SpiceFontId, OutlineFont>();
/** Fonts are parsed the first time a label uses them. */
function outlineFont(id: SpiceFontId): OutlineFont {
  const cached = loaded.get(id);
  if (cached) {
    return cached;
  }
  const font = loadOutlineFont(DATA[id]);
  loaded.set(id, font);
  return font;
}

/** Space kept clear around the text, in dots: the printer smears ink right at the edge. */
const MARGIN_X = 8;
const MARGIN_Y = 4;
const LINE_GAP = 4;
/** Below this many dots per em the name stops being readable from across a cupboard. */
const MIN_READABLE_SIZE = 22;

/** Left lowercase inside a title-cased name: "Herbes de Provence", "Salt and Pepper". */
const SMALL_WORDS = new Set([
  'a',
  'and',
  'de',
  'des',
  'du',
  'el',
  'en',
  'et',
  'la',
  'le',
  'of',
  'the',
  'with',
]);

const CASES: Record<LetterCase, (text: string) => string> = {
  upper: (text) => text.toUpperCase(),
  lower: (text) => text.toLowerCase(),
  title: (text) =>
    text
      .toLowerCase()
      .split(' ')
      .map((word, i) =>
        i > 0 && SMALL_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1),
      )
      .join(' '),
};

export const applyCase = (text: string, letterCase: LetterCase) => CASES[letterCase](text);

export type SpiceLayout = {
  font: OutlineFont;
  lines: { text: string; x: number; baseline: number }[];
  /** Dots per em. */
  size: number;
  /** False when the name only fits too small to read. */
  fits: boolean;
};

/**
 * The biggest size the name fits at: on one line, or split over two at a space, whichever is
 * larger. Each line is centred; the block is centred on its ink, not on the font's line height.
 */
export function spiceLayout(label: SpiceLabel): SpiceLayout {
  const font = outlineFont(label.font);
  const text = fitToFont(font, applyCase(label.name, label.letterCase));
  const maxW = LABEL_W - 2 * MARGIN_X;
  const maxH = LABEL_H - 2 * MARGIN_Y;
  const units = font.unitsPerEm;

  type Candidate = { lines: string[]; size: number };
  const candidates: Candidate[] = [];
  const words = text.split(' ');
  for (let split = 0; split < words.length; split++) {
    const lines =
      split === 0 ? [text] : [words.slice(0, split).join(' '), words.slice(split).join(' ')];
    const metrics = lines.map((line) => measureLine(font, line));
    const inkH = Math.max(...metrics.map((m) => m.yMax)) - Math.min(...metrics.map((m) => m.yMin));
    const widest = Math.max(...metrics.map((m) => m.xMax - m.xMin));
    if (widest === 0 || inkH === 0) {
      continue;
    }
    const gaps = (lines.length - 1) * LINE_GAP;
    const size = Math.min((maxW * units) / widest, ((maxH - gaps) * units) / (inkH * lines.length));
    candidates.push({ lines, size });
  }
  // A single line wins ties: it reads faster.
  const best = candidates.reduce<Candidate | undefined>(
    (winner, c) => (!winner || c.size > winner.size * 1.1 ? c : winner),
    undefined,
  );
  if (!best) {
    return { font, lines: [], size: 0, fits: true };
  }

  const size = Math.floor(best.size * 10) / 10;
  const scale = size / units;
  const metrics = best.lines.map((line) => measureLine(font, line));
  const ascent = Math.max(...metrics.map((m) => m.yMax)) * scale;
  const lineH = ascent - Math.min(...metrics.map((m) => m.yMin)) * scale;
  const blockH = best.lines.length * lineH + (best.lines.length - 1) * LINE_GAP;
  const top = (LABEL_H - blockH) / 2;
  return {
    font,
    size,
    fits: size >= MIN_READABLE_SIZE,
    lines: best.lines.map((line, i) => ({
      text: line,
      x: lineX(metrics[i], scale),
      baseline: top + i * (lineH + LINE_GAP) + ascent,
    })),
  };
}

/** Pen start that centres a line's ink across the label. */
function lineX(ink: ReturnType<typeof measureLine> | undefined, scale: number) {
  return ink ? (LABEL_W - (ink.xMax - ink.xMin) * scale) / 2 - ink.xMin * scale : 0;
}

export function renderSpiceLabel(label: SpiceLabel): Bitmap {
  const b = createBitmap(LABEL_W, LABEL_H);
  const { font, lines, size } = spiceLayout(label);
  for (const line of lines) {
    drawOutlineText(b, font, line.text, line.x, line.baseline, size);
  }
  return b;
}
