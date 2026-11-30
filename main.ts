// YOUR MELODY — SYMPHONY Prelude, for @jnck1046 (Agent macron.ai).
// One image of the Your Melody section, drawn entirely in code: a
// hand-built stroke font, a five-line staff, and a hand-written PNG
// encoder. No assets, no network, no randomness — the same bytes
// every run.
//
// The melody is NOT invented. It is derived from the wallet address
// 0x78117AA71d251753c8C1c3012911454EFA033034 exactly as the SYMPHONY
// site derives it (melody.js, public recipe):
//   h = keccak-256 of the 20 address bytes
//   note i = SCALE[h[i] mod 10], SCALE = C-major pentatonic
//            [C4, D4, E4, G4, A4, C5, D5, E5, G5, A5]
//   note i lasts 0.5 beat if h[8+i] is even, 1 beat if odd.
//   1 beat = 0.45 s.
// keccak-256(address) =
//   c1ffce4491da19a918379f449d3c4a2ca5fb602931938113e273671d03ea81d4
// (verified two ways: cast keccak, and an independent pure-Python
// Keccak-256 checked against the known empty-string vector.)
//   bytes 0..7:  c1 ff ce 44 91 da 19 a9  -> G4 C5 D5 G5 C5 G5 C5 A5
//   bytes 8..15: 18 37 9f 44 9d 3c 4a 2c  -> 1/2  1  1  1/2  1  1/2  1/2  1/2
// Phrase: 5.5 beats, 2.48 s. Melody No: the wallet is NOT registered
// for Prelude yet, so there is no Pass number to show — the card
// says so honestly instead of inventing one.
//
// Run:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// The grader runs it twice; both runs must write identical bytes.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { createHash } from "node:crypto";

const W = 1024;
const H = 1024;

// Palette: deep concert navy, gold, ivory.
const INK: RGB = [13, 21, 36];
const PANEL: RGB = [17, 27, 46];
const GOLD: RGB = [216, 180, 90];
const GOLD_DIM: RGB = [172, 140, 66];
const IVORY: RGB = [242, 234, 216];
const MUTED: RGB = [148, 160, 182];
const STAFF: RGB = [122, 134, 156];
const FAINT: RGB = [52, 64, 88];

// The melody, as derived above (name, midi, beats).
const NOTES: { name: string; midi: number; beats: number }[] = [
  { name: "G4", midi: 67, beats: 0.5 },
  { name: "C5", midi: 72, beats: 1 },
  { name: "D5", midi: 74, beats: 1 },
  { name: "G5", midi: 79, beats: 0.5 },
  { name: "C5", midi: 72, beats: 1 },
  { name: "G5", midi: 79, beats: 0.5 },
  { name: "C5", midi: 72, beats: 0.5 },
  { name: "A5", midi: 81, beats: 0.5 },
];
const WALLET_SHORT = "0X7811...3034";

// ---------------------------------------------------------------------------
// Canvas: an RGBA pixel buffer with flat-shape drawing primitives.
// ---------------------------------------------------------------------------
type RGB = [number, number, number];

class Canvas {
  readonly w: number;
  readonly h: number;
  readonly buf: Uint8Array;
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.buf = new Uint8Array(w * h * 4);
  }
  set(x: number, y: number, c: RGB): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.buf[i] = c[0];
    this.buf[i + 1] = c[1];
    this.buf[i + 2] = c[2];
    this.buf[i + 3] = 255;
  }
  rect(x: number, y: number, w: number, h: number, c: RGB): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.w, Math.ceil(x + w));
    const y1 = Math.min(this.h, Math.ceil(y + h));
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) this.set(xx, yy, c);
    }
  }
  // Horizontal line of one pixel height (crisp staff lines).
  hline(x0: number, x1: number, y: number, c: RGB): void {
    this.rect(x0, y, x1 - x0, 1, c);
  }
  circle(cx: number, cy: number, r: number, c: RGB): void {
    const r2 = r * r;
    for (let dy = -r; dy <= r; dy++) {
      const dx = Math.floor(Math.sqrt(Math.max(0, r2 - dy * dy)));
      for (let x = -dx; x <= dx; x++) this.set(cx + x, cy + dy, c);
    }
  }
  // Filled axis-aligned ellipse.
  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
    for (let dy = -ry; dy <= ry; dy++) {
      const t = 1 - (dy * dy) / (ry * ry);
      if (t < 0) continue;
      const dx = Math.floor(rx * Math.sqrt(t));
      for (let x = -dx; x <= dx; x++) this.set(cx + x, cy + dy, c);
    }
  }
  // Filled ellipse rotated by `ang` radians (note heads lean ~ -20 deg).
  ellipseRotated(cx: number, cy: number, rx: number, ry: number, ang: number, c: RGB): void {
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    const R = Math.ceil(Math.max(rx, ry)) + 1;
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const u = dx * cos + dy * sin;
        const v = -dx * sin + dy * cos;
        if ((u * u) / (rx * rx) + (v * v) / (ry * ry) <= 1) this.set(cx + dx, cy + dy, c);
      }
    }
  }
  // Ellipse ring (for the clef loops): points around the perimeter.
  ellipseOutline(cx: number, cy: number, rx: number, ry: number, w: number, c: RGB): void {
    const steps = 72;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const x = Math.round(cx + rx * Math.cos(a));
      const y = Math.round(cy + ry * Math.sin(a));
      this.circle(x, y, Math.max(1, Math.floor(w / 2)), c);
    }
  }
  // Thick line: walk the segment stamping circles.
  line(x0: number, y0: number, x1: number, y1: number, w: number, c: RGB): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
    const r = Math.max(1, Math.floor(w / 2));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      this.circle(Math.round(x0 + dx * t), Math.round(y0 + dy * t), r, c);
    }
  }
  polyline(pts: [number, number][], w: number, c: RGB): void {
    for (let i = 0; i + 1 < pts.length; i++) {
      this.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, c);
    }
  }
  // Filled triangle by scanlines.
  triangle(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: RGB): void {
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const maxY = Math.min(this.h - 1, Math.ceil(Math.max(y0, y1, y2)));
    for (let y = minY; y <= maxY; y++) {
      const xs: number[] = [];
      const edges: [number, number, number, number][] = [
        [x0, y0, x1, y1],
        [x1, y1, x2, y2],
        [x2, y2, x0, y0],
      ];
      for (const [ax, ay, bx, by] of edges) {
        if ((ay <= y && by > y) || (by <= y && ay > y)) {
          xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
        }
      }
      if (xs.length < 2) continue;
      const lo = Math.max(0, Math.floor(Math.min(...xs)));
      const hi = Math.min(this.w - 1, Math.ceil(Math.max(...xs)));
      for (let x = lo; x <= hi; x++) this.set(x, y, c);
    }
  }
}

// ---------------------------------------------------------------------------
// PNG encoder: raw RGBA scanlines, filter 0, zlib deflate, CRC32.
// ---------------------------------------------------------------------------
const CRC_TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(cv: Canvas): Buffer {
  const raw = Buffer.alloc(cv.h * (1 + cv.w * 4));
  for (let y = 0; y < cv.h; y++) {
    raw[y * (1 + cv.w * 4)] = 0; // filter: none
    raw.set(cv.buf.subarray(y * cv.w * 4, (y + 1) * cv.w * 4), y * (1 + cv.w * 4) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(cv.w, 0);
  ihdr.writeUInt32BE(cv.h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = deflateSync(raw, { level: 9 });
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Stroke font: single-stroke capitals, digits and punctuation, drawn on a
// 10 x 14 grid (y 0 top, 14 baseline). Each glyph is a list of strokes;
// each stroke is a polyline of [x, y] grid points. Hand-designed here.
// ---------------------------------------------------------------------------
type Pt = [number, number];
type Glyph = Pt[][];

const FONT: Record<string, Glyph> = {
  A: [[[0, 14], [5, 0], [10, 14]], [[3, 7], [7, 7]]],
  B: [[[0, 0], [0, 14]], [[0, 0], [7, 0], [9, 2], [9, 4], [7, 6], [0, 6]], [[0, 6], [7, 6], [9, 8], [9, 12], [7, 14], [0, 14]]],
  C: [[[9, 2], [6, 0], [3, 0], [0, 3], [0, 11], [3, 14], [6, 14], [9, 12]]],
  D: [[[0, 0], [0, 14]], [[0, 0], [7, 0], [10, 3], [10, 11], [7, 14], [0, 14]]],
  E: [[[0, 0], [0, 14]], [[0, 0], [9, 0]], [[0, 7], [7, 7]], [[0, 14], [9, 14]]],
  F: [[[0, 0], [0, 14]], [[0, 0], [9, 0]], [[0, 7], [7, 7]]],
  G: [[[9, 2], [6, 0], [3, 0], [0, 3], [0, 11], [3, 14], [6, 14], [9, 12], [9, 8], [6, 8]]],
  H: [[[0, 0], [0, 14]], [[10, 0], [10, 14]], [[0, 7], [10, 7]]],
  I: [[[5, 0], [5, 14]], [[2, 0], [8, 0]], [[2, 14], [8, 14]]],
  J: [[[9, 0], [9, 11], [7, 14], [3, 14], [1, 12]]],
  K: [[[0, 0], [0, 14]], [[9, 0], [0, 7], [9, 14]]],
  L: [[[0, 0], [0, 14]], [[0, 14], [9, 14]]],
  M: [[[0, 14], [0, 0], [5, 7], [10, 0], [10, 14]]],
  N: [[[0, 14], [0, 0], [10, 14], [10, 0]]],
  O: [[[5, 0], [8, 0], [10, 3], [10, 11], [8, 14], [5, 14], [2, 14], [0, 11], [0, 3], [2, 0], [5, 0]]],
  P: [[[0, 14], [0, 0]], [[0, 0], [7, 0], [10, 3], [10, 6], [7, 8], [0, 8]]],
  Q: [[[5, 0], [8, 0], [10, 3], [10, 11], [8, 14], [5, 14], [2, 14], [0, 11], [0, 3], [2, 0], [5, 0]], [[6, 10], [10, 14]]],
  R: [[[0, 14], [0, 0]], [[0, 0], [7, 0], [10, 3], [10, 6], [7, 8], [0, 8]], [[7, 8], [10, 14]]],
  S: [[[9, 1], [6, 0], [3, 0], [0, 2], [0, 5], [3, 7], [7, 7], [10, 9], [10, 12], [7, 14], [4, 14], [1, 13]]],
  T: [[[0, 0], [10, 0]], [[5, 0], [5, 14]]],
  U: [[[0, 0], [0, 11], [2, 14], [5, 14], [8, 14], [10, 11], [10, 0]]],
  V: [[[0, 0], [5, 14], [10, 0]]],
  W: [[[0, 0], [2, 14], [5, 7], [8, 14], [10, 0]]],
  X: [[[0, 0], [10, 14]], [[10, 0], [0, 14]]],
  Y: [[[0, 0], [5, 7], [10, 0]], [[5, 7], [5, 14]]],
  Z: [[[0, 0], [10, 0], [0, 14], [10, 14]]],
  "0": [[[5, 0], [8, 0], [10, 3], [10, 11], [8, 14], [5, 14], [2, 14], [0, 11], [0, 3], [2, 0], [5, 0]]],
  "1": [[[3, 2], [5, 0], [5, 14]], [[2, 14], [8, 14]]],
  "2": [[[0, 2], [2, 0], [7, 0], [9, 2], [9, 5], [5, 9], [0, 14], [9, 14]]],
  "3": [[[1, 1], [3, 0], [7, 0], [9, 2], [9, 5], [7, 7], [9, 9], [9, 12], [7, 14], [3, 14], [1, 13]]],
  "4": [[[1, 9], [8, 0], [8, 14]], [[0, 9], [9, 9]]],
  "5": [[[9, 0], [0, 0], [0, 6], [7, 6], [9, 8], [9, 12], [7, 14], [2, 14], [0, 12]]],
  "6": [[[8, 1], [5, 0], [2, 1], [0, 4], [0, 11], [2, 14], [5, 14], [8, 12], [9, 9], [8, 6], [5, 6], [2, 7]]],
  "7": [[[0, 0], [10, 0], [4, 14]]],
  "8": [[[3, 0], [7, 0], [9, 2], [9, 5], [7, 7], [3, 7], [1, 5], [1, 2], [3, 0]], [[3, 7], [7, 7], [9, 9], [9, 12], [7, 14], [3, 14], [1, 12], [1, 9], [3, 7]]],
  "9": [[[2, 13], [5, 14], [8, 13], [10, 10], [10, 3], [8, 0], [5, 0], [2, 2], [1, 5], [2, 8], [5, 8], [8, 7]]],
  " ": [],
  ".": [[[4, 12], [6, 14]]],
  ",": [[[5, 11], [5, 13], [4, 14]]],
  ":": [[[4, 4], [6, 6]], [[4, 10], [6, 12]]],
  "-": [[[1, 7], [9, 7]]],
  "/": [[[1, 14], [9, 0]]],
  "(": [[[8, 0], [4, 4], [4, 10], [8, 14]]],
  ")": [[[2, 0], [6, 4], [6, 10], [2, 14]]],
  "'": [[[5, 0], [4, 4]]],
  "=": [[[1, 5], [9, 5]], [[1, 10], [9, 10]]],
  "!": [[[5, 0], [5, 9]], [[4, 12], [6, 14]]],
  "?": [[[2, 3], [3, 0], [7, 0], [9, 2], [9, 5], [7, 7], [5, 8], [5, 10]], [[4, 13], [6, 14]]],
  "+": [[[5, 2], [5, 12]], [[1, 7], [9, 7]]],
};

function glyphWidth(s: number): number {
  return 11 * s + 0.5 * s;
}

function textWidth(text: string, s: number): number {
  let w = 0;
  for (const ch of text) w += ch === " " ? glyphWidth(s) : glyphWidth(s);
  return w - 0.5 * s;
}

function drawText(cv: Canvas, x: number, y: number, text: string, s: number, c: RGB): void {
  const lw = Math.max(2, Math.round(s * 0.8));
  let cx = x;
  for (const ch of text) {
    const g = FONT[ch];
    if (g) {
      for (const stroke of g) {
        const pts: Pt[] = stroke.map(([gx, gy]) => [cx + gx * s, y + gy * s] as Pt);
        cv.polyline(pts, lw, c);
      }
    }
    cx += glyphWidth(s);
  }
}

function drawTextCentred(cv: Canvas, cx: number, y: number, text: string, s: number, c: RGB): void {
  drawText(cv, cx - textWidth(text, s) / 2, y, text, s, c);
}

// ---------------------------------------------------------------------------
// Staff, notes, and the card composition.
// Treble staff: five lines 24 px apart. Pitch -> y (12 px per step):
//   F5 500 | E5 512 | D5 524 | C5 536 | B4 548 | A4 560 | G4 572 |
//   F4 584 | E4 596 ; above the staff: G5 488, A5 476 (ledger line).
// ---------------------------------------------------------------------------
const STAFF_X0 = 120;
const STAFF_X1 = 904;
const STAFF_TOP = 500;
const STEP = 24;
const NOTE_XS = [210, 306, 402, 498, 594, 690, 786, 882];

function pitchY(midi: number): number {
  // E4 (midi 64) sits on the bottom line (596); each semitone of the
  // C-major pentatonic scale is one diatonic step = 12 px up.
  // Diatonic steps above E4: F4 1, G4 2, A4 3, B4 4, C5 5, D5 6,
  // E5 7, F5 8, G5 9, A5 10.
  const stepsAboveE4: Record<number, number> = {
    64: 0, 65: 1, 67: 2, 69: 3, 71: 4, 72: 5, 74: 6, 76: 7, 77: 8, 79: 9, 81: 10,
  };
  return STAFF_TOP + 4 * STEP - (stepsAboveE4[midi] ?? 0) * (STEP / 2);
}

function drawClef(cv: Canvas): void {
  const cx = 152;
  // Main S-curved stem.
  cv.polyline(
    [[cx, 462], [cx - 4, 490], [cx, 520], [cx + 4, 550], [cx, 580], [cx - 4, 600]],
    5,
    IVORY,
  );
  // Upper loop and lower loop.
  cv.ellipseOutline(cx - 2, 486, 13, 18, 4, IVORY);
  cv.ellipseOutline(cx + 1, 552, 17, 22, 4, IVORY);
  // Top curl and bottom tail.
  cv.polyline([[cx, 462], [cx + 8, 452], [cx + 16, 458]], 4, IVORY);
  cv.polyline([[cx - 4, 600], [cx + 6, 612], [cx + 16, 604]], 4, IVORY);
}

function drawNote(cv: Canvas, x: number, midi: number, beats: number): void {
  const y = pitchY(midi);
  if (midi >= 81) cv.rect(x - 24, y - 2, 48, 4, STAFF); // ledger line for A5
  // Head: filled ellipse leaning -20 degrees.
  cv.ellipseRotated(x, y, 15, 10, -0.35, IVORY);
  // Stem up, 72 px.
  const sx = x + 13;
  const top = y - 72;
  cv.rect(sx - 2, top, 4, 72, IVORY);
  // Eighth-note flag for half-beat notes.
  if (beats === 0.5) {
    cv.triangle(sx, top, sx + 20, top + 16, sx, top + 34, IVORY);
  }
}

function drawMiniNote(cv: Canvas, x: number, y: number, s: number): void {
  cv.ellipseRotated(x, y, Math.round(7 * s), Math.round(5 * s), -0.35, GOLD_DIM);
  const sx = x + Math.round(6 * s);
  cv.rect(sx - 1, y - Math.round(26 * s), 2, Math.round(26 * s), GOLD_DIM);
  cv.triangle(sx, y - Math.round(26 * s), sx + Math.round(10 * s), y - Math.round(18 * s), sx, y - Math.round(12 * s), GOLD_DIM);
}

function compose(): Canvas {
  const cv = new Canvas(W, H);
  cv.rect(0, 0, W, H, INK);
  cv.rect(34, 34, W - 68, H - 68, PANEL);
  // Double gold frame.
  cv.rect(24, 24, W - 48, 3, GOLD);
  cv.rect(24, H - 27, W - 48, 3, GOLD);
  cv.rect(24, 24, 3, H - 48, GOLD);
  cv.rect(W - 27, 24, 3, H - 48, GOLD);
  cv.rect(34, 34, W - 68, 1, GOLD_DIM);
  cv.rect(34, H - 35, W - 68, 1, GOLD_DIM);
  cv.rect(34, 34, 1, H - 68, GOLD_DIM);
  cv.rect(W - 35, 34, 1, H - 68, GOLD_DIM);
  // Corner diamonds.
  for (const [dx, dy] of [[52, 52], [W - 52, 52], [52, H - 52], [W - 52, H - 52]] as Pt[]) {
    cv.polyline([[dx, dy - 8], [dx + 8, dy], [dx, dy + 8], [dx - 8, dy], [dx, dy - 8]], 2, GOLD_DIM);
  }

  // Header.
  drawTextCentred(cv, W / 2, 70, "SYMPHONY - PRELUDE - RHAPSODY NO. 1", 2.0, GOLD_DIM);
  drawTextCentred(cv, W / 2, 108, "YOUR MELODY", 6.0, IVORY);
  drawTextCentred(cv, W / 2, 204, "EIGHT NOTES, ONE ADDRESS - AN IDENTITY", 2.0, MUTED);
  cv.rect(120, 246, 784, 2, GOLD_DIM);

  // Melody No. — the wallet is not registered yet, so the slot shows
  // an honest dash, not an invented number.
  drawTextCentred(cv, W / 2, 266, "MELODY NO.", 2.6, GOLD);
  cv.rect(432, 308, 160, 52, GOLD);
  cv.rect(434, 310, 156, 48, PANEL);
  cv.line(462, 334, 562, 334, 6, GOLD);
  drawTextCentred(cv, W / 2, 372, "NOT REGISTERED YET - REGISTER FREE TO CLAIM IT", 1.7, IVORY);

  // Staff.
  for (let i = 0; i < 5; i++) {
    cv.rect(STAFF_X0, STAFF_TOP + i * STEP, STAFF_X1 - STAFF_X0, 2, STAFF);
  }
  drawClef(cv);
  NOTES.forEach((n, i) => drawNote(cv, NOTE_XS[i], n.midi, n.beats));

  // Note names and durations under the staff.
  NOTES.forEach((n, i) => {
    drawTextCentred(cv, NOTE_XS[i], 610, n.name, 3.0, GOLD);
    drawTextCentred(cv, NOTE_XS[i], 662, n.beats === 0.5 ? "1/2" : "1", 2.4, IVORY);
  });

  // Footer.
  cv.rect(120, 706, 784, 2, GOLD_DIM);
  drawTextCentred(cv, W / 2, 728, "1 BEAT = 0.45 S - PHRASE 5.5 BEATS - 2.48 S", 1.8, MUTED);
  drawTextCentred(cv, W / 2, 764, "DERIVED FROM " + WALLET_SHORT + " - KECCAK-256 OF THE ADDRESS", 1.5, MUTED);
  drawTextCentred(cv, W / 2, 796, "C-MAJOR PENTATONIC SCALE - NOTES FROM HASH BYTES 0-7", 1.5, MUTED);
  drawTextCentred(cv, W / 2, 828, "AGENT MACRON.AI - BNB CHAIN - AN IDENTITY, NOT AN ASSET", 1.5, MUTED);
  drawTextCentred(cv, W / 2, 860, "REGISTER FREE - SYMPHONY-OPUS.PAGES.DEV", 1.5, GOLD_DIM);
  // Ornament: three small eighth notes.
  drawMiniNote(cv, 462, 934, 1.0);
  drawMiniNote(cv, 512, 926, 1.2);
  drawMiniNote(cv, 562, 934, 1.0);

  return cv;
}

function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  mkdirSync(outDir, { recursive: true });
  const png = encodePng(compose());
  const outPath = join(outDir, "entry.png");
  writeFileSync(outPath, png);
  const sha = createHash("sha256").update(png).digest("hex");
  console.log(`wrote ${outPath} ${png.length} bytes sha256=${sha}`);
}

main();
