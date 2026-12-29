/** Writes a PNG again with as few bytes as show the same picture, and says whether two show the same. Nothing else in a PNG is kept, such as its size on paper. */
import { constants, crc32, deflateSync, inflateSync } from "node:zlib";

export interface Pixels {
  width: number;
  height: number;
  /** Each as 0xRRGGBB, line by line. */
  colors: Uint32Array;
}
type Color = readonly number[];

const apart = (c: number): Color => [c >> 16, (c >> 8) & 255, c & 255];
const one = ([r, g, b]: Color): number => (r << 16) | (g << 8) | b;

/** The five ways of a PNG to guess a number from those to the left of it, above it and in the corner. A row says how far off that is. */
const GUESSES: ((left: number, above: number, corner: number) => number)[] = [
  () => 0,
  (left) => left,
  (_, above) => above,
  (left, above) => (left + above) >> 1,
  (left, above, corner) => {
    const a = Math.abs(above - corner);
    const b = Math.abs(left - corner);
    const c = Math.abs(left + above - 2 * corner);
    return a <= b && a <= c ? left : b <= c ? above : corner;
  },
];

/** Take what a way guesses for the numbers of a row off them, or (`sign` 1) put it back on. */
function guessing(from: Uint8Array, to: Uint8Array, start: number, end: number, channels: number, wide: number, way: number, sign: 1 | -1): void {
  const guess = GUESSES[way];
  const above = start >= wide;
  for (let i = start; i < end; i++) {
    const inside = i >= start + channels;
    to[i] = from[i] + sign * guess(inside ? from[i - channels] : 0, above ? from[i - wide] : 0, inside && above ? from[i - wide - channels] : 0);
  }
}

/** Read a PNG as browsers write it, or as this file does. Where one is see-through, the white behind it shows. */
export function pixels(png: Uint8Array): Pixels {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const [width, height] = [view.getUint32(16), view.getUint32(20)];
  const channels = [1, 0, 3, 1, 0, 0, 4][png[25]];
  if (png[24] !== 8 || !channels || png[28]) throw new Error("This PNG isn't one that a browser wrote.");
  const parts: Record<string, Uint8Array[]> = {};
  for (let at = 8; at < png.length; at += 12 + view.getUint32(at)) (parts[Buffer.from(png.subarray(at + 4, at + 8)).toString()] ??= []).push(png.subarray(at + 8, at + 8 + view.getUint32(at)));
  const rows = inflateSync(Buffer.concat(parts.IDAT));
  const wide = width * channels + 1;
  for (let start = 0; start < rows.length; start += wide) guessing(rows, rows, start + 1, start + wide, channels, wide, rows[start], 1);
  const palette = parts.PLTE?.[0];
  const colors = new Uint32Array(width * height);
  for (let k = 0; k < colors.length; k++) {
    let at = Math.floor(k / width) * wide + 1 + (k % width) * channels;
    const seen = channels === 4 ? rows[at + 3] : 255;
    let from: Uint8Array = rows;
    if (palette) [from, at] = [palette, 3 * rows[at]];
    const color = channels === 1 && !palette ? rows[at] * 0x10101 : (from[at] << 16) | (from[at + 1] << 8) | from[at + 2];
    colors[k] = seen === 255 ? color : one(apart(color).map((v) => Math.round(255 - ((255 - v) * seen) / 255)));
  }
  return { width, height, colors };
}

/** The sides of a small square in pixels, and how far apart its pixels may be on average, of 255. */
const [SIDE, FAR] = [8, 3];

/**
 * Do two pictures look the same? Now and then a browser draws single pixels of a round edge a little differently, which nobody sees.
 * A thin line, a letter or another colour changes a small square by more.
 */
export function alike(a: Uint8Array, b: Uint8Array): boolean {
  const [p, q] = [a, b].map(pixels);
  if (p.width !== q.width || p.height !== q.height) return false;
  const wide = Math.ceil(p.width / SIDE);
  const off = new Float64Array(3 * wide * Math.ceil(p.height / SIDE));
  p.colors.forEach((c, k) => {
    if (c === q.colors[k]) return;
    const at = Math.floor((k % p.width) / SIDE) + wide * Math.floor(k / p.width / SIDE);
    const other = apart(q.colors[k]);
    apart(c).forEach((v, i) => (off[3 * at + i] += Math.abs(v - other[i])));
  });
  return off.every((sum) => sum <= FAR * SIDE ** 2);
}

/** A colour, and how many pixels have it. */
interface Shade {
  rgb: Color;
  count: number;
}
const number = (list: Shade[]): number => list.reduce((s, c) => s + c.count, 0);
const mean = (list: Shade[]): Color => [0, 1, 2].map((k) => list.reduce((s, c) => s + c.count * c.rgb[k], 0) / number(list));

function nearest(palette: Color[], [r, g, b]: Color): number {
  let [best, least] = [0, Infinity];
  for (let k = 0; k < palette.length; k++) {
    const [p, q, s] = palette[k];
    const off = (p - r) ** 2 + (q - g) ** 2 + (s - b) ** 2;
    if (off < least) [best, least] = [k, off];
  }
  return best;
}

/** So many colours at most that stand for all of these, each as near as can be to the pixels that get it. */
function fewer(shades: Shade[], most: number): Color[] {
  // what is furthest from its own mean is cut in two there, until there are enough groups
  const group = (list: Shade[]) => {
    const middle = mean(list);
    const off = middle.map((m, k) => list.reduce((s, c) => s + c.count * (c.rgb[k] - m) ** 2, 0));
    const axis = off.indexOf(Math.max(...off));
    return { list, axis, at: middle[axis], off: off[axis] };
  };
  const groups = [group(shades)];
  while (groups.length < most) {
    const widest = groups.reduce((a, b) => (b.off > a.off ? b : a));
    const { list, axis, at } = widest;
    groups.splice(groups.indexOf(widest), 1, group(list.filter((c) => c.rgb[axis] <= at)), group(list.filter((c) => c.rgb[axis] > at)));
  }
  let palette = groups.map((g) => mean(g.list));
  for (let round = 0; round < 5; round++) {
    const taken = palette.map((): Shade[] => []);
    for (const c of shades) taken[nearest(palette, c.rgb)].push(c);
    // a colour that most of the pixels have, such as white paper, stays as it is
    palette = taken.filter((list) => list.length).map((list) => list.find((c) => 2 * c.count >= number(list))?.rgb ?? mean(list).map(Math.round));
  }
  return palette;
}

const chunk = (type: string, body: Uint8Array): Buffer => {
  const named = Buffer.concat([Buffer.from(type), body]);
  const [length, sum] = [body.length, crc32(named)].map((n) => Buffer.from([n >>> 24, n >>> 16, n >>> 8, n]));
  return Buffer.concat([length, named, sum]);
};

/** The same picture in fewer bytes. With up to 256 colours it stays the same to the last pixel. With more, 256 stand for them all. */
export function shrink(png: Uint8Array): Buffer {
  const { width, height, colors } = pixels(png);
  const counts = new Map<number, number>();
  for (const c of colors) counts.set(c, (counts.get(c) ?? 0) + 1);
  const shades = [...counts].map(([c, count]) => ({ rgb: apart(c), count }));
  const palette = shades.length > 256 ? fewer(shades, 256) : shades.map((c) => c.rgb);
  // from dark to light, so that neighbours in a photograph have numbers that are close
  palette.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2] || one(a) - one(b));
  const number = new Map(shades.map(({ rgb }) => [one(rgb), nearest(palette, rgb)]));
  const wide = width + 1;
  const plain = Buffer.alloc(wide * height);
  colors.forEach((c, k) => (plain[k + Math.floor(k / width) + 1] = number.get(c)!));
  const guessed = Buffer.alloc(plain.length, 4);
  for (let start = 0; start < plain.length; start += wide) guessing(plain, guessed, start + 1, start + wide, 1, wide, 4, -1);
  // drawings pack best as they are, and photographs by the last of the guesses
  const best = [deflateSync(plain, { level: 9, memLevel: 9 }), deflateSync(guessed, { level: 9, memLevel: 9, strategy: constants.Z_FILTERED })].reduce((a, b) => (b.length < a.length ? b : a));
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width);
  head.writeUInt32BE(height, 4);
  head.set([8, 3], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("PLTE", Uint8Array.from(palette.flat())), chunk("IDAT", best), chunk("IEND", new Uint8Array())]);
}
