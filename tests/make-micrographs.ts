/** Builds small files with made-up pictures, laid out as microscopes write them. */
import { deflateSync } from "node:zlib";
import { blur, type Micrograph } from "../src/core/micrograph.ts";
import { join, noise } from "./make.ts";

const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
type Write = (v: DataView, at: number, little: boolean) => void;
const bytes = (size: number, write: Write, little: boolean): number[] => {
  const b = new Uint8Array(size);
  write(new DataView(b.buffer), 0, little);
  return [...b];
};
const i16 = (n: number, little = true) => bytes(2, (v, p, l) => v.setInt16(p, n, l), little);
const u16 = (n: number, little = true) => bytes(2, (v, p, l) => v.setUint16(p, n, l), little);
const u32 = (n: number, little = true) => bytes(4, (v, p, l) => v.setUint32(p, n, l), little);
const u64 = (n: number, little = true) => bytes(8, (v, p, l) => v.setBigUint64(p, BigInt(n), l), little);
const f32 = (n: number, little = true) => bytes(4, (v, p, l) => v.setFloat32(p, n, l), little);
const f64 = (n: number, little = true) => bytes(8, (v, p, l) => v.setFloat64(p, n, l), little);

/* ---------- Gatan DigitalMicrograph ---------- */

export interface Tags {
  [name: string]: number | string | number[] | Tags;
}

/** Numbers become 32-bit decimals, except under `Dimensions` and for `DataType`; `Data` becomes 16-bit whole numbers. */
export function dm(tags: Tags, { version = 3, little = true } = {}): Uint8Array {
  const wide = version === 4;
  const long = (n: number) => (wide ? u64(n, false) : u32(n, false));
  const data = (name: string, value: number | string | number[], whole: boolean): number[] => {
    if (Array.isArray(value)) return [...long(3), ...long(20), ...long(4), ...long(value.length), ...value.flatMap((n) => u16(n, little))];
    if (typeof value === "string") return [...long(3), ...long(20), ...long(4), ...long(value.length), ...ascii(value).flatMap((n) => u16(n, little))];
    return whole || name === "DataType" ? [...long(1), ...long(5), ...u32(value, little)] : [...long(1), ...long(6), ...f32(value, little)];
  };
  const group = (t: Tags, whole = false): number[] => {
    let out = [1, 0, ...long(Object.keys(t).length)];
    for (const [key, value] of Object.entries(t)) {
      const name = /^\d+$/.test(key) ? "" : key; // lists have no names
      const inner = typeof value === "object" && !Array.isArray(value) ? group(value, key === "Dimensions") : [...ascii("%%%%"), ...data(name, value, whole)];
      out = [...out, typeof value === "object" && !Array.isArray(value) ? 20 : 21, ...u16(name.length, false), ...ascii(name), ...(wide ? u64(inner.length, false) : []), ...inner];
    }
    return out;
  };
  const root = group(tags);
  return Uint8Array.from([...u32(version, false), ...long(root.length), ...u32(little ? 1 : 0, false), ...root, ...new Array<number>(8).fill(0)]);
}

/** A DigitalMicrograph file as a camera saves it, with the small copy that comes first. */
export function dmPicture(width: number, height: number, data: number[], pixel: number, unit: string, info: Tags = {}): Tags {
  const image = (w: number, h: number, values: number[]): Tags => ({
    ImageData: { Calibrations: { Dimension: { 0: { Origin: 0, Scale: pixel, Units: unit }, 1: { Origin: 0, Scale: pixel, Units: unit } } }, Data: values, DataType: 10, Dimensions: { 0: w, 1: h } },
    ImageTags: { "Microscope Info": info },
  });
  return { ImageList: { 0: image(2, 2, [1, 2, 3, 4]), 1: image(width, height, data) } };
}

/* ---------- TIFF ---------- */

/** Text, 16-bit whole numbers, or fractions, by their tag. */
export type Extra = { [tag: number]: string | number[] | { fraction: number } | { decimal: number } };

export function tiff(width: number, height: number, data: number[], extra: Extra = {}, { bits = 8, little = true } = {}): Uint8Array {
  const later: number[] = [];
  const pixels = bits === 8 ? data : data.flatMap((n) => u16(n, little));
  const tags = new Map<number, [type: number, count: number, value: number[]]>();
  const short = (tag: number, n: number) => tags.set(tag, [3, 1, u16(n, little)]);
  short(256, width);
  short(257, height);
  short(258, bits);
  short(259, 1);
  short(262, 1);
  tags.set(273, [4, 1, u32(8, little)]);
  short(277, 1);
  tags.set(278, [4, 1, u32(height, little)]);
  tags.set(279, [4, 1, u32(pixels.length, little)]);
  for (const [tag, v] of Object.entries(extra)) {
    if (typeof v === "string") tags.set(Number(tag), [2, v.length + 1, [...ascii(v), 0]]);
    else if (Array.isArray(v)) tags.set(Number(tag), [3, v.length, v.flatMap((n) => u16(n, little))]);
    else if ("decimal" in v) tags.set(Number(tag), [12, 1, f64(v.decimal, little)]);
    else tags.set(Number(tag), [5, 1, [...u32(Math.round(v.fraction * 1000), little), ...u32(1000, little)]]);
  }
  const sorted = [...tags].sort(([a], [b]) => a - b);
  const directory = 8 + pixels.length + (pixels.length % 2);
  const after = directory + 2 + 12 * sorted.length + 4;
  const entries = sorted.flatMap(([tag, [type, count, value]]) => {
    const head = [...u16(tag, little), ...u16(type, little), ...u32(count, little)];
    if (value.length <= 4) return [...head, ...value, ...new Array<number>(4 - value.length).fill(0)];
    const at = after + later.length;
    later.push(...value, ...(value.length % 2 ? [0] : []));
    return [...head, ...u32(at, little)];
  });
  return Uint8Array.from([...ascii(little ? "II" : "MM"), ...u16(42, little), ...u32(directory, little), ...pixels, ...(pixels.length % 2 ? [0] : []), ...u16(sorted.length, little), ...entries, ...u32(0, little), ...later]);
}

/* ---------- TIA ---------- */

const ser = (kind: number, elements: number[][]): Uint8Array => {
  const head = 22 + 4 + 4; // no dimensions
  const starts: number[] = [];
  let at = head;
  for (const e of elements) {
    starts.push(at);
    at += e.length;
  }
  return Uint8Array.from([...ascii("II"), ...u16(0x0197), ...u16(0x0210), ...u32(kind), ...u32(0x4152), ...u32(elements.length), ...u32(elements.length), ...u32(at), ...u32(0), ...elements.flat(), ...starts.flatMap((s) => u32(s))]);
};

/** A picture, whose rows are given from the top down. The pixel is in metres, or in 1/m for a pattern. */
export function serPicture(width: number, height: number, data: number[], pixel: number): Uint8Array {
  const rows = Array.from({ length: height }, (_, y) => data.slice(y * width, (y + 1) * width)).reverse().flat();
  const axis = [...f64(0), ...f64(pixel), ...u32(0)];
  return ser(0x4122, [[...axis, ...axis, ...u16(2), ...u32(width), ...u32(height), ...rows.flatMap((n) => u16(n))]]);
}

/** X-ray spectra with a step in eV. */
export const serSpectra = (list: number[][], step: number): Uint8Array => ser(0x4120, list.map((y) => [...f64(0), ...f64(step), ...u32(0), ...u16(6), ...u32(y.length), ...y.flatMap((n) => u32(n))]));

/** The settings that TIA keeps beside a .ser file. */
export function emi(settings: Record<string, string>): Uint8Array {
  const xml = `<ExperimentalDescription><Root>${Object.entries(settings).map(([k, v]) => `<Data><Label>${k}</Label><Value>${v}</Value><Unit></Unit></Data>`).join("")}</Root></ExperimentalDescription>`;
  return Uint8Array.from([0x4a, 0x4b, 0, 2, ...new Array<number>(2100).fill(0), ...ascii(xml), 0, 0]);
}

/* ---------- MRC ---------- */

export function mrc(width: number, height: number, data: number[], pixel: number, mode: 1 | 2 | 6 = 2): Uint8Array {
  const b = new Uint8Array(1024);
  const v = new DataView(b.buffer);
  [width, height, 1, mode, 0, 0, 0, width, height, 1].forEach((n, i) => v.setInt32(4 * i, n, true));
  v.setFloat32(40, width * pixel * 10, true);
  v.setFloat32(44, height * pixel * 10, true);
  b.set(ascii("MAP "), 208);
  b.set([0x44, 0x44], 212);
  const rows = Array.from({ length: height }, (_, y) => data.slice(y * width, (y + 1) * width)).reverse().flat();
  return Uint8Array.from([...b, ...rows.flatMap((n) => (mode === 2 ? f32(n) : mode === 1 ? i16(n) : u16(n)))]);
}

/* ---------- pictures to measure ---------- */

export interface Ball {
  x: number;
  y: number;
  d: number;
}

/** Dark balls on a film with noise. */
export function balls(width: number, height: number, list: Ball[], { contrast = 0.3, noisy = 0.12, soft = 1.2, slope = 0.1, seed = 3, flat = false } = {}): Pick<Micrograph, "data" | "width" | "height"> {
  const next = noise(seed);
  const thick = new Float32Array(width * height);
  const largest = Math.max(1, ...list.map((b) => b.d));
  for (const b of list) {
    const r = b.d / 2;
    for (let y = Math.max(0, Math.floor(b.y - r)); y <= Math.min(height - 1, b.y + r); y++) {
      for (let x = Math.max(0, Math.floor(b.x - r)); x <= Math.min(width - 1, b.x + r); x++) {
        const rest = r * r - (x - b.x) ** 2 - (y - b.y) ** 2;
        if (rest > 0) thick[y * width + x] += flat ? 1 : (2 * Math.sqrt(rest)) / largest;
      }
    }
  }
  const smooth = blur(thick, width, height, soft);
  const data = Uint16Array.from(smooth, (t, i) => Math.max(0, 2000 * (1 + slope * ((i % width) / width - 0.5)) * Math.exp(-contrast * t) * (1 + noisy * next())));
  return { data, width, height };
}

/**
 * Crowded crystals on carbon, as a high-resolution picture shows them: some overlap, the film has a grain of its own, each
 * crystal has lattice fringes and is darker or lighter depending on how it lies, and the light is uneven.
 */
export function crowd(size: number, d: number, { count = Infinity, grain = 0.07, dark = 0.2, seed = 1 } = {}): Pick<Micrograph, "data" | "width" | "height"> & { list: Ball[] } {
  const next = noise(seed);
  const flat = () => Math.min(0.999, Math.abs(next()) % 1);
  const list: Ball[] = [];
  for (let k = 0; k < 40 * (size / d) ** 2 && list.length < Math.min(count, 0.8 * (size / d) ** 2); k++) {
    const b = { x: flat() * size, y: flat() * size, d: d * (1 + 0.1 * next()) };
    if (list.every((q) => Math.hypot(q.x - b.x, q.y - b.y) > (0.95 - 0.12 * flat()) * (q.d + b.d) * 0.5)) list.push(b);
  }
  const [thick, fringes] = [new Float32Array(size * size), new Float32Array(size * size)];
  for (const b of list) {
    const r = b.d / 2;
    const [turn, period, strong, fringe] = [3.14 * flat(), (0.05 + 0.03 * flat()) * d, 0.75 + 0.5 * flat(), 0.12 * flat()];
    for (let y = Math.max(0, Math.floor(b.y - r)); y <= Math.min(size - 1, b.y + r); y++) for (let x = Math.max(0, Math.floor(b.x - r)); x <= Math.min(size - 1, b.x + r); x++) {
      const rest = r * r - (x + 0.5 - b.x) ** 2 - (y + 0.5 - b.y) ** 2;
      if (rest <= 0) continue;
      const t = (2 * Math.sqrt(rest)) / d;
      thick[y * size + x] += t * strong;
      fringes[y * size + x] += fringe * t * Math.cos(((x * Math.cos(turn) + y * Math.sin(turn)) * 2 * Math.PI) / period);
    }
  }
  const film = Float32Array.from(thick, () => next());
  const [fine, coarse] = [blur(film, size, size, 0.018 * d), blur(film, size, size, 0.036 * d)];
  const carbon = fine.map((v, i) => v - coarse[i]);
  const usual = Math.sqrt(carbon.reduce((n, v) => n + v * v, 0) / carbon.length);
  const light = (i: number) => 1 + 0.15 * Math.cos((3 * (i % size)) / size) * Math.sin((2.5 * Math.floor(i / size)) / size + 1);
  const seen = thick.map((t, i) => 2500 * light(i) * (Math.exp(-dark * t) + fringes[i] + (grain * carbon[i]) / usual));
  return { data: Float32Array.from(blur(seen, size, size, 0.9), (v) => v * (1 + 0.03 * next())), width: size, height: size, list };
}

/** Balls of these sizes on a grid, moved a little from their places. */
export function rows(columns: number, down: number, gap: number, size: (i: number) => number): Ball[] {
  const next = noise(11);
  return Array.from({ length: columns * down }, (_, i) => ({ x: gap * ((i % columns) + 0.5) + 2 * next(), y: gap * (Math.floor(i / columns) + 0.5) + 2 * next(), d: size(i) }));
}

/* ---------- PNG ---------- */

/** A grey picture as a PNG, the kind that a slide or a paper holds. */
export function png(width: number, height: number, grey: ArrayLike<number>): Uint8Array {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const chunk = (type: string, body: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + body.length);
    const v = new DataView(out.buffer);
    v.setUint32(0, body.length);
    out.set(ascii(type), 4);
    out.set(body, 8);
    let c = 0xffffffff;
    for (const b of out.subarray(4, 8 + body.length)) c = table[(c ^ b) & 255] ^ (c >>> 8);
    v.setUint32(8 + body.length, (c ^ 0xffffffff) >>> 0);
    return out;
  };
  const head = new Uint8Array(13);
  const v = new DataView(head.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  head.set([8, 0, 0, 0, 0], 8);
  const lines = new Uint8Array(height * (width + 1));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) lines[y * (width + 1) + 1 + x] = grey[y * width + x];
  return join([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], chunk("IHDR", head), chunk("IDAT", new Uint8Array(deflateSync(lines))), chunk("IEND", new Uint8Array()));
}
