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
  glyphs: Map<string, Glyph>;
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
      const start: Point = [x, y];
      for (let step = 1; step <= FLATTEN_STEPS; step++) {
        contour.push(bezier([start, ...controls, end], step / FLATTEN_STEPS));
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

const lerp = ([ax, ay]: Point, [bx, by]: Point, t: number): Point => [
  ax + (bx - ax) * t,
  ay + (by - ay) * t,
];

/** A point on the Bézier curve through `points` (any degree), by de Casteljau. */
function bezier(points: Point[], t: number): Point {
  const [first, ...rest] = points;
  if (!first) {
    return [0, 0];
  }
  if (rest.length === 0) {
    return first;
  }
  return bezier(
    rest.map((point, i) => lerp(points[i] ?? point, point, t)),
    t,
  );
}

export function loadOutlineFont(data: OutlineFontData): OutlineFont {
  const glyphs = new Map<string, Glyph>();
  for (const [ch, [advance, path]] of Object.entries(data.glyphs)) {
    const contours = parsePath(path);
    const points = contours.flat();
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    glyphs.set(ch, {
      advance,
      contours,
      xMin: Math.min(...xs),
      xMax: Math.max(...xs),
      yMin: Math.min(...ys),
      yMax: Math.max(...ys),
    });
  }
  return { unitsPerEm: data.unitsPerEm, glyphs, kerning: new Map(Object.entries(data.kerning)) };
}

/** Characters the font can draw: diacritics stripped, anything else outside it becomes "?". */
export function fitToFont(font: OutlineFont, text: string): string {
  const plain = text
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036F]/g, '')
    .replaceAll(/\s+/g, ' ')
    .trim();
  return Array.from(plain, (ch) => (font.glyphs.has(ch) ? ch : '?')).join('');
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
    const glyph = font.glyphs.get(ch);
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

type Edge = { x0: number; y0: number; x1: number; y1: number; dir: 1 | -1 };

/**
 * Add one sub-scanline's samples to `coverage` (one counter per dot): every sub-sample column whose
 * centre lies inside the outline at height `sy`, by the nonzero winding rule.
 */
function coverScanline(coverage: Uint8Array, edges: Edge[], sy: number) {
  // Crossings in x order; insertion keeps it simple, and a line has only a few dozen.
  const crossings: { x: number; dir: 1 | -1 }[] = [];
  for (const e of edges) {
    if (e.y0 <= sy && sy < e.y1) {
      const x = e.x0 + ((sy - e.y0) / (e.y1 - e.y0)) * (e.x1 - e.x0);
      const at = crossings.findIndex((c) => c.x > x);
      crossings.splice(at === -1 ? crossings.length : at, 0, { x, dir: e.dir });
    }
  }
  const limit = coverage.length * SS;
  let winding = 0;
  for (const [k, crossing] of crossings.entries()) {
    winding += crossing.dir;
    const next = crossings[k + 1];
    if (winding === 0 || !next) {
      continue;
    }
    const from = Math.max(0, Math.ceil(crossing.x * SS - 0.5));
    const to = Math.min(limit, Math.ceil(next.x * SS - 0.5));
    for (let col = from; col < to; col++) {
      const dot = Math.floor(col / SS);
      coverage[dot] = (coverage[dot] ?? 0) + 1;
    }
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
  // Every edge of every glyph in device coordinates (y down), with its winding direction.
  const edges: Edge[] = [];
  let pen = 0;
  const chars = Array.from(text);
  for (const [i, ch] of chars.entries()) {
    const glyph = font.glyphs.get(ch);
    if (!glyph) {
      continue;
    }
    for (const contour of glyph.contours) {
      for (const [j, [ax, ay]] of contour.entries()) {
        const [bx, by] = contour[(j + 1) % contour.length] ?? [ax, ay];
        const p0 = { x: x + (pen + ax) * scale, y: baseline - ay * scale };
        const p1 = { x: x + (pen + bx) * scale, y: baseline - by * scale };
        if (p0.y === p1.y) {
          continue;
        }
        edges.push(
          p0.y < p1.y
            ? { x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y, dir: 1 }
            : { x0: p1.x, y0: p1.y, x1: p0.x, y1: p0.y, dir: -1 },
        );
      }
    }
    pen += glyph.advance + (font.kerning.get(ch + (chars[i + 1] ?? '')) ?? 0);
  }
  if (edges.length === 0) {
    return;
  }

  const top = Math.max(0, Math.floor(Math.min(...edges.map((e) => e.y0))));
  const bottom = Math.min(b.height, Math.ceil(Math.max(...edges.map((e) => e.y1))));
  const coverage = new Uint8Array(b.width);
  for (let row = top; row < bottom; row++) {
    coverage.fill(0);
    for (let sub = 0; sub < SS; sub++) {
      coverScanline(coverage, edges, row + (sub + 0.5) / SS);
    }
    for (let col = 0; col < b.width; col++) {
      if ((coverage[col] ?? 0) * 2 >= SS * SS) {
        b.data[row * b.width + col] = 1;
      }
    }
  }
}
