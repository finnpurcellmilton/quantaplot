/*
 * Reads a TrueType font as far as a drawing needs it, and cuts it down to the letters that are used, so that a PDF can
 * carry them. The tables are described at https://learn.microsoft.com/typography/opentype/spec/
 */

export interface Face {
  /** The name for programs, such as "LiberationSans-Bold". */
  name: string;
  /** Units in the size of a letter. All other lengths are in these units. */
  em: number;
  box: [number, number, number, number];
  ascent: number;
  descent: number;
  capHeight: number;
  /** In degrees, negative for letters that lean to the right. */
  slant: number;
  /** The number of the glyph for a character, or 0 if the font hasn't got it. */
  glyph(code: number): number;
  advance(glyph: number): number;
  /** How much further apart two glyphs stand than their widths say. It is mostly negative. */
  kern(left: number, right: number): number;
  /** A font with only these glyphs, numbered from 1 in this order. The same one can be there twice, and with a width of its own. */
  subset(glyphs: { glyph: number; advance?: number }[]): Uint8Array<ArrayBuffer>;
}

/** What a composite glyph says about its parts. */
const PART = { words: 1, scale: 8, more: 32, scales: 64, matrix: 128 };

export function readFace(b: Uint8Array): Face {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tables = new Map<string, { at: number; size: number }>();
  if (b.length < 12 || v.getUint32(0) !== 0x00010000) throw new Error("the font for the PDF is damaged");
  for (let i = 0; i < v.getUint16(4); i++) {
    const at = 12 + 16 * i;
    tables.set(String.fromCharCode(...b.subarray(at, at + 4)), { at: v.getUint32(at + 8), size: v.getUint32(at + 12) });
  }
  const start = (name: string): number => {
    const t = tables.get(name);
    if (!t) throw new Error("the font for the PDF is damaged");
    return t.at;
  };
  const [head, hhea, hmtx, loca, glyf] = ["head", "hhea", "hmtx", "loca", "glyf"].map(start);
  const count = v.getUint16(start("maxp") + 4);
  const wide = v.getUint16(hhea + 34);
  const long = v.getInt16(head + 50) === 1;
  const place = (g: number) => glyf + (long ? v.getUint32(loca + 4 * g) : 2 * v.getUint16(loca + 2 * g));
  const outline = (g: number) => b.subarray(place(g), place(g + 1));
  const advance = (g: number) => v.getUint16(hmtx + 4 * Math.min(g, wide - 1));
  const bearing = (g: number) => v.getInt16(g < wide ? hmtx + 4 * g + 2 : hmtx + 4 * wide + 2 * (g - wide));

  const glyph = characters(v, start("cmap"));
  const pairs = kerning(v, tables.get("kern")?.at);

  function subset(wanted: { glyph: number; advance?: number }[]): Uint8Array<ArrayBuffer> {
    const list = [0, ...wanted.map((g) => g.glyph)];
    const parts: Uint8Array[] = [];
    const places = [0];
    // the parts of composite glyphs, such as the accent of an é, are added at the end while going along
    const added = new Map<number, number>();
    for (let i = 0; i < list.length; i++) {
      const own = outline(list[i]).slice();
      if (own.length > 10 && new DataView(own.buffer).getInt16(0) < 0) {
        const d = new DataView(own.buffer);
        for (let at = 10, more = true; more; ) {
          const flags = d.getUint16(at);
          const part = d.getUint16(at + 2);
          if (!added.has(part)) {
            added.set(part, list.length);
            list.push(part);
          }
          d.setUint16(at + 2, added.get(part)!);
          at += 4 + (flags & PART.words ? 4 : 2) + (flags & PART.scale ? 2 : flags & PART.scales ? 4 : flags & PART.matrix ? 8 : 0);
          more = (flags & PART.more) !== 0;
        }
      }
      parts.push(own);
      const end = places[i] + own.length;
      places.push(end + (-end & 3));
    }
    const n = list.length;
    const table = (size: number, fill: (d: DataView) => void) => {
      const d = new DataView(new ArrayBuffer(size));
      fill(d);
      return new Uint8Array(d.buffer);
    };
    const copy = (name: string, change?: (d: DataView) => void) => {
      const t = tables.get(name)!;
      const own = b.slice(t.at, t.at + t.size);
      change?.(new DataView(own.buffer));
      return own;
    };
    const out: [string, Uint8Array][] = [
      ...["cvt ", "fpgm"].filter((t) => tables.has(t)).map((t): [string, Uint8Array] => [t, copy(t)]),
      ["glyf", table(places[n], (d) => parts.forEach((p, i) => new Uint8Array(d.buffer).set(p, places[i])))],
      ["head", copy("head", (d) => (d.setUint32(8, 0), d.setInt16(50, 1)))],
      ["hhea", copy("hhea", (d) => d.setUint16(34, n))],
      ["hmtx", table(4 * n, (d) => list.forEach((g, i) => (d.setUint16(4 * i, Math.min(65535, Math.round(wanted[i - 1]?.advance ?? advance(g)))), d.setInt16(4 * i + 2, bearing(g)))))],
      ["loca", table(4 * (n + 1), (d) => places.forEach((p, i) => d.setUint32(4 * i, p)))],
      ["maxp", copy("maxp", (d) => d.setUint16(4, n))],
      ...["prep"].filter((t) => tables.has(t)).map((t): [string, Uint8Array] => [t, copy(t)]),
    ];
    return joined(out);
  }

  const os2 = tables.get("OS/2")?.at;
  const box = [36, 38, 40, 42].map((i) => v.getInt16(head + i)) as Face["box"];
  return {
    name: named(v, tables.get("name")?.at) ?? "Font",
    em: v.getUint16(head + 18),
    box,
    ascent: v.getInt16(hhea + 4),
    descent: v.getInt16(hhea + 6),
    capHeight: os2 !== undefined && v.getUint16(os2) >= 2 ? v.getInt16(os2 + 88) : v.getInt16(hhea + 4),
    slant: tables.has("post") ? v.getInt32(start("post") + 4) / 65536 : 0,
    glyph: (code) => {
      const g = glyph(code);
      return g < count ? g : 0;
    },
    advance,
    kern: (left, right) => pairs.get(left * 65536 + right) ?? 0,
    subset,
  };
}

/** Which glyph stands for which character: the part for Windows, format 4. */
function characters(v: DataView, cmap: number): (code: number) => number {
  for (let i = 0; i < v.getUint16(cmap + 2); i++) {
    const [platform, coding, at] = [v.getUint16(cmap + 4 + 8 * i), v.getUint16(cmap + 6 + 8 * i), cmap + v.getUint32(cmap + 8 + 8 * i)];
    if (platform !== 3 || coding !== 1 || v.getUint16(at) !== 4) continue;
    const twice = v.getUint16(at + 6);
    const [ends, starts, shifts, offsets] = [at + 14, at + 16 + twice, at + 16 + 2 * twice, at + 16 + 3 * twice];
    return (code) => {
      if (code > 0xffff) return 0;
      for (let k = 0; k < twice; k += 2) {
        if (v.getUint16(ends + k) < code) continue;
        const from = v.getUint16(starts + k);
        if (from > code) return 0;
        const offset = v.getUint16(offsets + k);
        const g = offset ? v.getUint16(offsets + k + offset + 2 * (code - from)) : code;
        return g || !offset ? (g + v.getUint16(shifts + k)) & 0xffff : 0;
      }
      return 0;
    };
  }
  throw new Error("the font for the PDF is damaged");
}

/** Pairs of glyphs that stand closer or further apart, under left × 65536 + right. */
function kerning(v: DataView, kern?: number): Map<number, number> {
  const out = new Map<number, number>();
  if (kern === undefined || v.getUint16(kern) !== 0) return out;
  for (let i = 0, at = kern + 4; i < v.getUint16(kern + 2); i++) {
    // across the line, in format 0
    if ((v.getUint16(at + 4) & 0xff07) === 1) {
      for (let k = 0, p = at + 14; k < v.getUint16(at + 6); k++, p += 6) out.set(v.getUint32(p), v.getInt16(p + 4));
    }
    at += v.getUint16(at + 2);
  }
  return out;
}

function named(v: DataView, name?: number): string | undefined {
  if (name === undefined) return;
  const texts = name + v.getUint16(name + 4);
  for (let i = 0, at = name + 6; i < v.getUint16(name + 2); i++, at += 12) {
    if (v.getUint16(at) !== 3 || v.getUint16(at + 6) !== 6) continue;
    const from = texts + v.getUint16(at + 10);
    let s = "";
    for (let k = 0; k < v.getUint16(at + 8); k += 2) s += String.fromCharCode(v.getUint16(from + k));
    return s.replace(/[^\w-]/g, "");
  }
}

const sum = (b: Uint8Array): number => {
  let s = 0;
  for (let i = 0; i < b.length; i++) s = (s + b[i] * 2 ** (24 - 8 * (i % 4))) % 2 ** 32;
  return s;
};

/** The tables of a font as one file, each with its check sum. */
function joined(tables: [string, Uint8Array][]): Uint8Array<ArrayBuffer> {
  const n = tables.length;
  const start = 12 + 16 * n;
  const size = tables.reduce((t, [, b]) => t + b.length + (-b.length & 3), start);
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  const power = Math.floor(Math.log2(n));
  v.setUint32(0, 0x00010000);
  [n, 16 * 2 ** power, power, 16 * n - 16 * 2 ** power].forEach((x, i) => v.setUint16(4 + 2 * i, x));
  let at = start;
  let head = 0;
  tables.forEach(([name, b], i) => {
    const entry = 12 + 16 * i;
    for (let k = 0; k < 4; k++) out[entry + k] = name.charCodeAt(k);
    v.setUint32(entry + 4, sum(b));
    v.setUint32(entry + 8, at);
    v.setUint32(entry + 12, b.length);
    out.set(b, at);
    if (name === "head") head = at;
    at += b.length + (-b.length & 3);
  });
  v.setUint32(head + 8, (0xb1b0afba - sum(out) + 2 ** 32) % 2 ** 32);
  return out;
}
