// Outline fonts drawn straight onto the 1-bit label, at any size. Pure TypeScript (no canvas), so
// web and native print the same dots. Data comes from scripts/build-spice-fonts.mjs.
import type { Bitmap } from './bitmap';

/** A font as generated: per character its advance width and path data, in font units, y up. */
export type OutlineFontData = {
  unitsPerEm: number;
  glyphs: Record<string, [advance: number, path: string]>;
  /** Extra advance between two characters, keyed by the pair ("AV"). */
  kerning: Record<string, number>;
};

type Point = [x: number, y: number];
type Contour = Point[];
type Glyph = {
  advance: number;
  contours: Contour[];
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
};
export type OutlineFont = {
  unitsPerEm: number;
  /** Undefined for a character the font cannot draw. */
  glyph: (ch: string) => Glyph | undefined;
  kerning: Map<string, number>;
};

/** Each curve is flattened into this many straight segments: smooth at label sizes (under 100 dots). */
const FLATTEN_STEPS = 12;

/** Parse the generator's relative m/l/q/z path data into closed polygons (quadratics flattened). */
function parsePath(path: string): Contour[] {
  const contours: Contour[] = [];
  let contour: Contour = [];
  let x = 0;
  let y = 0;
  for (const [, op = '', args = ''] of path.matchAll(/([mlqcz])([^mlqcz]*)/g)) {
    const n = args.match(/-?\d+/g)?.map(Number) ?? [];
    if (op === 'm') {
      if (contour.length > 0) {
        contours.push(contour);
      }
      x += n[0] ?? 0;
      y += n[1] ?? 0;
      contour = [[x, y]];
    } else if (op === 'l') {
      x += n[0] ?? 0;
      y += n[1] ?? 0;
      contour.push([x, y]);
    } else if (op === 'q' || op === 'c') {
      // Control points are relative to the segment's start; quadratic only uses the first pair.
      const controls: Point[] = [];
      for (let i = 0; i + 1 < n.length; i += 2) {
        controls.push([x + (n[i] ?? 0), y + (n[i + 1] ?? 0)]);
      }
      const end = controls.pop() ?? [x, y];
      const curve: Point[] = [[x, y], ...controls, end];
      for (let step = 1; step <= FLATTEN_STEPS; step++) {
        contour.push(bezier(curve, step / FLATTEN_STEPS));
      }
      [x, y] = end;
    } else if (contour.length > 0) {
      contours.push(contour);
      contour = [];
    }
  }
  if (contour.length > 0) {
    contours.push(contour);
  }
  return contours;
}

/** A point on the Bézier curve through `points` (any degree), by de Casteljau. */
function bezier(points: Point[], t: number): Point {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  for (let last = points.length - 1; last > 0; last--) {
    for (let i = 0; i < last; i++) {
      const x = xs[i] ?? 0;
      const y = ys[i] ?? 0;
      xs[i] = x + ((xs[i + 1] ?? x) - x) * t;
      ys[i] = y + ((ys[i + 1] ?? y) - y) * t;
    }
  }
  return [xs[0] ?? 0, ys[0] ?? 0];
}

function parseGlyph([advance, path]: [advance: number, path: string]): Glyph {
  const contours = parsePath(path);
  const points = contours.flat();
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return {
    advance,
    contours,
    xMin: Math.min(...xs),
    xMax: Math.max(...xs),
    yMin: Math.min(...ys),
    yMax: Math.max(...ys),
  };
}

/** Outlines are parsed the first time a character is used: a label needs a dozen, not the whole font. */
export function loadOutlineFont(data: OutlineFontData): OutlineFont {
  const parsed = new Map<string, Glyph>();
  return {
    unitsPerEm: data.unitsPerEm,
    kerning: new Map(Object.entries(data.kerning)),
    glyph(ch) {
      let glyph = parsed.get(ch);
      const source = glyph ? undefined : data.glyphs[ch];
      if (source) {
        glyph = parseGlyph(source);
        parsed.set(ch, glyph);
      }
      return glyph;
    },
  };
}

/** Characters the font can draw: diacritics stripped, anything else outside it becomes "?". */
export function fitToFont(font: OutlineFont, text: string): string {
  const plain = text
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036F]/g, '')
    .replaceAll(/\s+/g, ' ')
    .trim();
  return Array.from(plain, (ch) => (font.glyph(ch) ? ch : '?')).join('');
}

/**
 * The ink of a line of text drawn from pen position 0, in font units (y up). Glyphs can reach past
 * their advance (script swashes), so this is what has to fit the label, not the advance widths.
 * All zero for a line with no ink (spaces, or nothing). `text` must already fit the font.
 */
export function measureLine(font: OutlineFont, text: string) {
  let pen = 0;
  const ink = { xMin: Infinity, xMax: -Infinity, yMin: Infinity, yMax: -Infinity };
  const chars = Array.from(text);
  for (const [i, ch] of chars.entries()) {
    const glyph = font.glyph(ch);
    if (!glyph) {
      continue;
    }
    // A space has no contours, so no extent.
    if (glyph.contours.length > 0) {
      ink.xMin = Math.min(ink.xMin, pen + glyph.xMin);
      ink.xMax = Math.max(ink.xMax, pen + glyph.xMax);
      ink.yMin = Math.min(ink.yMin, glyph.yMin);
      ink.yMax = Math.max(ink.yMax, glyph.yMax);
    }
    pen += glyph.advance + (font.kerning.get(ch + (chars[i + 1] ?? '')) ?? 0);
  }
  return ink.xMax < ink.xMin ? { xMin: 0, xMax: 0, yMin: 0, yMax: 0 } : ink;
}

/** Sub-samples per dot along each axis; a dot is inked when at least half its samples are inside. */
const SS = 4;

type Crossing = { x: number; dir: 1 | -1 };

/**
 * Add one sub-scanline's samples to `coverage` (one counter per dot): every sub-sample column whose
 * centre lies inside the outline, by the nonzero winding rule.
 */
function coverScanline(coverage: Uint8Array, crossings: Crossing[]) {
  crossings.sort((a, b) => a.x - b.x);
  const limit = coverage.length * SS;
  let winding = 0;
  let start = 0;
  for (const { x, dir } of crossings) {
    if (winding !== 0) {
      const to = Math.min(limit, Math.ceil(x * SS - 0.5));
      for (let col = Math.max(0, Math.ceil(start * SS - 0.5)); col < to; col++) {
        const dot = Math.floor(col / SS);
        coverage[dot] = (coverage[dot] ?? 0) + 1;
      }
    }
    winding += dir;
    start = x;
  }
}

/**
 * Draw a line of text with its baseline at `baseline`, starting at `x`, `size` dots per em.
 * Glyphs are filled with the nonzero winding rule, as TrueType outlines expect.
 */
export function drawOutlineText(
  b: Bitmap,
  font: OutlineFont,
  text: string,
  x: number,
  baseline: number,
  size: number,
): void {
  const scale = size / font.unitsPerEm;
  // Where the outlines cross each sub-scanline of the bitmap, in device coordinates (y down). Each
  // edge visits only the few sub-scanlines it spans, so the cost follows the ink, not edges × height.
  const scanlines: (Crossing[] | undefined)[] = [];
  const addEdge = (x0: number, y0: number, x1: number, y1: number, dir: 1 | -1) => {
    const end = Math.min(b.height * SS, Math.ceil(y1 * SS - 0.5));
    for (let line = Math.max(0, Math.ceil(y0 * SS - 0.5)); line < end; line++) {
      const sy = (line + 0.5) / SS;
      (scanlines[line] ??= []).push({ x: x0 + ((sy - y0) / (y1 - y0)) * (x1 - x0), dir });
    }
  };
  let pen = 0;
  const chars = Array.from(text);
  for (const [i, ch] of chars.entries()) {
    const glyph = font.glyph(ch);
    if (!glyph) {
      continue;
    }
    for (const contour of glyph.contours) {
      for (const [j, [ax, ay]] of contour.entries()) {
        const [bx, by] = contour[(j + 1) % contour.length] ?? [ax, ay];
        const x0 = x + (pen + ax) * scale;
        const y0 = baseline - ay * scale;
        const x1 = x + (pen + bx) * scale;
        const y1 = baseline - by * scale;
        // A horizontal edge spans no sub-scanline either way.
        if (y0 < y1) {
          addEdge(x0, y0, x1, y1, 1);
        } else {
          addEdge(x1, y1, x0, y0, -1);
        }
      }
    }
    pen += glyph.advance + (font.kerning.get(ch + (chars[i + 1] ?? '')) ?? 0);
  }

  const coverage = new Uint8Array(b.width);
  for (let row = 0; row * SS < scanlines.length; row++) {
    coverage.fill(0);
    for (let sub = 0; sub < SS; sub++) {
      coverScanline(coverage, scanlines[row * SS + sub] ?? []);
    }
    for (let col = 0; col < b.width; col++) {
      if ((coverage[col] ?? 0) * 2 >= SS * SS) {
        b.data[row * b.width + col] = 1;
      }
    }
  }
}
