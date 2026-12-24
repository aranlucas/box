import createQrCode from 'qrcode-generator';
import {
  createBitmap,
  drawText,
  fillRect,
  LABEL_H,
  LABEL_W,
  textHeight,
  textWidth,
  type Bitmap,
} from './bitmap';
import { normalizeText } from './font';
import { renderSpiceLabel, type SpiceLabel } from './spice';

export { LABEL_H, LABEL_W };

/** A box's label: its number, title and a QR code that opens the box. */
export type BoxLabel = { kind: 'box'; number: number; title: string; url: string };
/** A bag packed inside a box: "#14A" (box 14, bag A), its name, and a QR code that opens the bag. */
export type BagLabel = { kind: 'bag'; number: number; bag: string; title: string; url: string };
/** Everything the printer can print: box and bag labels with a QR code, and spice-jar labels. */
export type LabelInput = BoxLabel | BagLabel | SpiceLabel;

const QR_AREA = LABEL_H; // square region on the left
const QR_QUIET_MODULES = 4;
const TEXT_X = QR_AREA;
const TEXT_MAX_W = LABEL_W - TEXT_X - 4;
const NUMBER_SCALE = 5;
const BIG_TITLE_SCALE = 4; // one line, short titles
const TITLE_SCALE = 3; // up to two lines
const LINE_GAP = 4;
const BLOCK_GAP = 7;
const MARGIN_Y = 2;

const maxChars = (scale: number) => {
  let n = 0;
  while (textWidth(n + 1, scale) <= TEXT_MAX_W) {
    n++;
  }
  return n;
};

export type TitleLayout = {
  lines: string[];
  fits: boolean;
  scale: number;
};

/** How the title will be laid out on the label. `fits` is false when it had to be truncated. */
export function titleLayout(title: string): TitleLayout {
  const t = normalizeText(title);
  if (!t) {
    return { lines: [], fits: true, scale: TITLE_SCALE };
  }
  if (t.length <= maxChars(BIG_TITLE_SCALE)) {
    return { lines: [t], fits: true, scale: BIG_TITLE_SCALE };
  }

  const max = maxChars(TITLE_SCALE);
  const lines: string[] = [];
  let cur = '';
  for (let word of t.split(' ')) {
    while (word.length > max) {
      // hard-break very long words
      if (cur) {
        lines.push(cur);
        cur = '';
      }
      lines.push(word.slice(0, max));
      word = word.slice(max);
    }
    if (!word) {
      continue;
    }
    if (!cur) {
      cur = word;
    } else if (cur.length + 1 + word.length <= max) {
      cur += ` ${word}`;
    } else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur) {
    lines.push(cur);
  }

  const [first, second, ...overflow] = lines;
  if (first === undefined || second === undefined || overflow.length === 0) {
    return { lines, fits: true, scale: TITLE_SCALE };
  }
  // Leave room for the ellipsis that says there was more.
  return { lines: [first, `${second.slice(0, max - 1)}…`], fits: false, scale: TITLE_SCALE };
}

const ALNUM = /^[0-9A-Z $%*+\-./:]*$/;

type Qr = { q: ReturnType<typeof createQrCode>; cell: number };

/** Enough for a box and all 26 of its bags. */
const MAX_QRS = 32;
const qrs = new Map<string, Qr>();

/** A label's QR code is most of its drawing time and stays the same while its title is edited. */
function qrFor(url: string): Qr {
  let qr = qrs.get(url);
  if (!qr) {
    qr = makeQr(url);
    qrs.set(url, qr);
    if (qrs.size > MAX_QRS) {
      qrs.delete(qrs.keys().next().value ?? url);
    }
  }
  return qr;
}

function makeQr(url: string): Qr {
  const data = url.toUpperCase();
  const mode = ALNUM.test(data) ? 'Alphanumeric' : 'Byte';
  let best: Qr | undefined;

  // Keep modules as large as possible. Increase correction while the same dot size still fits.
  for (const ec of ['L', 'M', 'Q', 'H'] as const) {
    const q = createQrCode(0, ec);
    q.addData(data, mode);
    q.make();
    const modulesWithQuietZone = q.getModuleCount() + 2 * QR_QUIET_MODULES;
    const cell = Math.floor(QR_AREA / modulesWithQuietZone);
    if (cell < 1 || (best && cell < best.cell)) {
      break;
    }
    best = { q, cell };
  }

  if (!best) {
    throw new Error('The URL is too long to fit a QR code on the label.');
  }
  return best;
}

export function drawQr(b: Bitmap, url: string): void {
  const { q, cell } = qrFor(url);
  const n = q.getModuleCount();
  const size = n * cell;
  const x0 = Math.floor((QR_AREA - size) / 2);
  const y0 = Math.floor((LABEL_H - size) / 2);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (q.isDark(r, c)) {
        fillRect(b, x0 + c * cell, y0 + r * cell, cell, cell);
      }
    }
  }
}

/** The big code on the label: "#14" for a box, "#14A" for bag A in box 14. */
export const labelCode = (input: BoxLabel | BagLabel) =>
  input.kind === 'bag' ? `#${input.number}${input.bag}` : `#${input.number}`;

/** How people refer to the label's container: "box #14", "bag #14A". */
export const labelName = (input: LabelInput) =>
  input.kind === 'spice' ? `“${input.name}”` : `${input.kind} ${labelCode(input)}`;

export function renderLabel(input: LabelInput): Bitmap {
  return input.kind === 'spice' ? renderSpiceLabel(input) : renderCodeLabel(input);
}

function renderCodeLabel(input: BoxLabel | BagLabel): Bitmap {
  const b = createBitmap(LABEL_W, LABEL_H);
  if (input.url) {
    drawQr(b, input.url);
  }

  const num = labelCode(input);
  let numScale = NUMBER_SCALE;
  while (numScale > 2 && textWidth(num.length, numScale) > TEXT_MAX_W) {
    numScale--;
  }

  const layout = titleLayout(input.title);
  const lineCount = layout.lines.length;
  const titleH =
    lineCount > 0
      ? BLOCK_GAP + lineCount * textHeight(layout.scale) + (lineCount - 1) * LINE_GAP
      : 0;
  const blockH = textHeight(numScale) + titleH;
  let y = Math.max(MARGIN_Y, Math.round((LABEL_H - blockH) / 2));

  drawText(b, num, TEXT_X, y, numScale);
  y += textHeight(numScale) + BLOCK_GAP;
  for (const line of layout.lines) {
    drawText(b, line, TEXT_X, y, layout.scale);
    y += textHeight(layout.scale) + LINE_GAP;
  }
  return b;
}
