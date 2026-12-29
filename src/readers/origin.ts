import { ReadError } from "../core/types";
import { baseName, isQuantity, spectrumOf, unitOf, kindOf } from "./columns";
import { impedanceSets } from "./impedance";
import { unpackFpc, unpackLz4, unpackRuns, varint } from "./packing";
import { distinct, firstName, pointsIn, type Collection, type Offer } from "./sets";
import { decode } from "./text";

/**
 * Origin projects. The layout was worked out from 167 real ones, and 296 were read with it, from Origin 7.5 to
 * 2019. There is no Origin code here, nor code from other readers.
 *
 * Both formats hold the same records in the same order: every column of numbers, then every window. A window is
 * a workbook or a graph and has layers, which are sheets in a workbook. A layer has objects, such as axis titles,
 * and a list that holds columns in a workbook and curves in a graph. An empty record ends each list.
 *
 * | record | offset | content                                                    |
 * | ------ | ------ | ---------------------------------------------------------- |
 * | data   | 0x16   | u16: the type. Without the bit 0x100, wide cells hold only text. |
 * |        |        | Its low byte is 3 for numbers of single precision          |
 * |        | 0x21   | i32: rows in use. Cells after them are zeros, or left from longer data |
 * |        | 0x25   | f64: where X starts in a column without one, and at 0x2D its step |
 * |        | 0x3D   | u8: bytes per cell. Over 8, a u16 comes first: 1 for text  |
 * |        | 0x58   | text: book and column, `Book1_A`, or `Book1_A@2` on sheet 2 |
 * | window | 0x02   | text: short name                                           |
 * | list   | 0x04   | u16: which column of numbers it is, counted from 1         |
 * |        | 0x11   | u8, in a sheet: 0 is Y, 3 is X, 2 and 6 are errors          |
 * |        | 0x12   | text, in a sheet: the short name of the column             |
 * |        | 0x23   | u16: which column of numbers goes with it as X, 0 for none |
 *
 * A record in `.opj` is its length as an i32, a line feed, its bytes and a line feed. In `.opju` the length is a
 * varint, and most records are packed; see `packing.ts`.
 */

interface Cells {
  numbers: Float64Array;
  /** Text in the first rows, which is often the heading of an imported file. */
  text: Map<number, string>;
}

interface Data {
  name: string;
  /** Rows in use, whether or not they can be read. */
  rows: number;
  /** Start and step of X where no column holds it, as after importing a scan. Null for 1 and 1, which only counts rows. */
  even: [number, number] | null;
  cells(): Cells | null;
}

interface Entry {
  head: Uint8Array;
  label: string;
}

interface Layer {
  name: string;
  objects: { name: string; text: string }[];
  entries: Entry[];
}

interface Window {
  name: string;
  title: string;
  layers: Layer[];
}

interface Project {
  data: Data[];
  windows: Window[];
}

/** An empty cell holds −1.23456789e−300. No measurement comes near it, or near the largest numbers there are. */
const number = (v: number) => (v !== 0 && !(Math.abs(v) > 1e-250 && Math.abs(v) < 1e300) ? NaN : v);
const u16 = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8);
const TOP_ROWS = 6;

function textAt(b: Uint8Array, at: number, most = Infinity): string {
  let end = at;
  while (end < b.length && end - at < most && b[end]) end++;
  return decode(b.subarray(at, end)).replace(/[\0-\x08\x0b-\x0c\x0e-\x1f\x7f]/g, "");
}

export const isOrigin = (b: Uint8Array): boolean => /^CPYU?A /.test(String.fromCharCode(...b.subarray(0, 6)));

function headOf(head: Uint8Array): Pick<Data, "name" | "rows" | "even"> {
  const v = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const [start, step] = [number(v.getFloat64(0x25, true)), number(v.getFloat64(0x2d, true))];
  const even = Number.isFinite(start) && Number.isFinite(step) && step !== 0 && !(start === 1 && step === 1);
  return { name: textAt(head, 0x58, 40), rows: Math.max(0, v.getInt32(0x21, true)), even: even ? [start, step] : null };
}

function inUse(head: Uint8Array, cells: Cells | null): Cells | null {
  const { rows } = headOf(head);
  return cells && { numbers: cells.numbers.subarray(0, rows), text: new Map([...cells.text].filter(([row]) => row < rows)) };
}

/* ---------- .opj ---------- */

function walkOld(b: Uint8Array): Project {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = b.indexOf(10) + 1;
  const next = (): Uint8Array => {
    const n = p + 5 <= b.length ? v.getInt32(p, true) : -1;
    if (n < 0 || b[p + 4] !== 10 || p + 5 + n > b.length) throw new RangeError("a record is broken");
    const out = b.subarray(p + 5, p + 5 + n);
    p += 5 + n + (n ? 1 : 0);
    return out;
  };
  const skipList = () => {
    while (next().length);
  };
  next();
  next();

  const data: Data[] = [];
  for (let head = next(); head.length; head = next()) {
    const values = next();
    next();
    const [width, mixed] = [head[0x3d], (head[0x17] & 1) === 1];
    data.push({ ...headOf(head), cells: () => inUse(head, width === 4 && head[0x16] === SINGLE ? singles(values) : oldCells(values, width, mixed)) });
  }
  const windows: Window[] = [];
  for (let head = next(); head.length; head = next()) {
    const layers: Layer[] = [];
    for (let l = next(); l.length; l = next()) {
      const layer: Layer = { name: textAt(l, 0xd2, 40), objects: [], entries: [] };
      for (let o = next(); o.length; o = next()) {
        const [, text] = [next(), next(), next()];
        layer.objects.push({ name: textAt(o, 0x46, 40), text: textAt(text, 0) });
      }
      for (let e = next(); e.length; e = next()) layer.entries.push({ head: e, label: textAt(next(), 0).split("@${")[0] });
      for (let k = 0; k < 4; k++) skipList(); // breaks in the axes, then the axes themselves
      layers.push(layer);
    }
    windows.push({ name: textAt(head, 2, 40), title: textAt(head, 0xc3).split("@${")[0], layers });
  }
  return { data, windows };
}

/** The low byte of the type of a column that holds numbers of single precision. */
const SINGLE = 3;

/** The shortest number that is the same in single precision: 0.1 and not 0.10000000149011612. */
function shortest(v: number): number {
  for (let digits = 6; digits < 9; digits++) {
    const short = Number(v.toPrecision(digits));
    if (Math.fround(short) === v) return short;
  }
  return v;
}

/** An empty cell can't be told from these alone, as the number that marks one is too small for single precision. */
function singles(b: Uint8Array): Cells {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { numbers: Float64Array.from({ length: b.length >> 2 }, (_, i) => number(shortest(v.getFloat32(4 * i, true)))), text: new Map() };
}

function oldCells(b: Uint8Array, width: number, mixed: boolean): Cells | null {
  if (width < 8) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = Math.floor(b.length / width);
  const numbers = new Float64Array(n);
  const text = new Map<number, string>();
  const flag = width > 8 && mixed ? 2 : 0;
  for (let i = 0; i < n; i++) {
    const at = i * width;
    if (width > 8 && (!mixed || b[at] === 1)) {
      numbers[i] = NaN;
      if (i < TOP_ROWS) text.set(i, textAt(b.subarray(0, at + width), at + flag).trim());
    } else numbers[i] = number(v.getFloat64(at + flag, true));
  }
  return { numbers, text };
}

/* ---------- .opju ---------- */

function walkNew(b: Uint8Array): Project {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = b.indexOf(10) + 1;
  const broken = () => new RangeError("a record is broken");

  /** Bytes as they are, with their length before them. */
  const plain = (): Uint8Array => {
    const [n, at] = varint(b, p);
    if (!n) return b.subarray(at, (p = at));
    if (b[at + n] !== 10) throw broken();
    p = at + n + 1;
    return b.subarray(at, at + n);
  };
  /** A record that can be packed. The first byte of its length is then 0x80 for runs, or 0x81 for LZ4. */
  const next = (): Uint8Array => {
    if (b[p] === 0x80) {
      const [n, at] = varint(b, p + 1);
      const out = at + n <= b.length ? unpackRuns(b.subarray(at, at + n)) : null;
      if (out) {
        p = at + n;
        return out;
      }
    } else if (b[p] === 0x81) {
      const [size, middle] = varint(b, p + 1);
      const [n, at] = varint(b, middle);
      const [whole, start] = varint(b, p);
      const bytes = b.subarray(at, at + n);
      const out = size === n ? (b[start + whole] === 10 ? null : bytes) : at + n <= b.length ? unpackLz4(bytes, size) : null;
      if (out) {
        p = at + n;
        return out;
      }
    }
    return plain();
  };
  /** Some records keep the form they had in `.opj`. */
  const old = (): Uint8Array | null => {
    const n = v.getUint32(p, true);
    if (b[p + 4] !== 10 || (n && b[p + 5 + n] !== 10)) return null;
    const out = b.subarray(p + 5, p + 5 + n);
    p += 5 + n + (n ? 1 : 0);
    return out;
  };
  const oldEmpty = () => {
    if (old()?.length !== 0) throw broken();
  };
  /** The text of an object can have that form too. Then an empty record ends it, which is all there is where it has no text. */
  const oldText = (): Uint8Array | null => {
    const text = old();
    if (text?.length) oldEmpty();
    return text;
  };
  const words = (): Uint8Array => {
    if (b[p] === 0 && b[p + 1] === 10) return b.subarray(p, (p += 2) - 2);
    return plain();
  };
  /** Runs through a list, and past the mark at its end. */
  const list = (each: (head: Uint8Array) => void) => {
    for (let head = next(); head.length; head = next()) each(head);
    oldEmpty();
  };

  plain();
  if (textAt(b, p, 8) === "PrvwOPJU") p += 16;
  const n = v.getUint32(p, true);
  if (b[p + 4] !== 10 || b[p + 5 + n] !== 10) throw broken();
  p += 6 + n;
  oldEmpty();

  const data: Data[] = [];
  list((head) => {
    const about = plain();
    let body = about.subarray(0, 0);
    if (about.length === 24) {
      const size = new DataView(about.buffer, about.byteOffset, 24).getUint32(8, true);
      body = b.subarray(p, (p += size));
    }
    const extra = plain();
    plain(), plain(), plain();
    const width = head[0x3d];
    data.push({ ...headOf(head), cells: () => inUse(head, body.length ? newCells(body, width, extra) : null) });
  });
  plain();

  const windows: Window[] = [];
  list((head) => {
    const window: Window = { name: textAt(head, 2, 40), title: textAt(words(), 0).split("@${")[0], layers: [] };
    plain(), plain();
    list(() => {
      const layer: Layer = { name: textAt(words(), 0), objects: [], entries: [] };
      plain(), plain();
      list((o) => {
        plain(), next();
        const text = oldText() ?? next();
        next(), plain(), plain();
        layer.objects.push({ name: textAt(o, 0x46, 40), text: textAt(text, 0) });
      });
      list((e) => {
        plain();
        const label = plain();
        plain();
        layer.entries.push({ head: e, label: textAt(unpackRuns(label) ?? new Uint8Array(), 0) });
      });
      for (let k = 0; k < 4; k++) list(() => {});
      plain();
      window.layers.push(layer);
    });
    plain(); // a small picture of the window
    windows.push(window);
  });
  return { data, windows };
}

/**
 * Cells come in groups. 0xFFFF starts a group of numbers or of texts, 0 one number and 1 one text. Numbers come
 * in stretches: a length, a tag, and what the tag needs. A text is a place in a table of strings kept beside the
 * column, or in wide columns the text itself. An odd length means that many different ones, an even one a repeat.
 */
function newCells(b: Uint8Array, width: number, extra: Uint8Array): Cells | null {
  const strings = stringTable(extra);
  let [rows, p] = varint(b, 1);
  if (rows > 1e8) throw new RangeError("too many rows");
  let numbers = new Float64Array(rows);
  const text = new Map<number, string>();
  let row = 0;
  const end = b.length - 2; // it ends with a mark, CE FA

  const stretch = (n: number): void => {
    if (row + n > numbers.length) {
      const longer = new Float64Array(Math.max(2 * numbers.length, row + n));
      longer.set(numbers);
      numbers = longer;
    }
    const tag = b[p++];
    if (tag === 0x0c) p = unpackFpc(b, p, numbers, row, n);
    else if (tag === 0x64) numbers.fill(0, row, row + n);
    else if (tag === 0x65 || tag === 0) numbers.fill(NaN, row, row + n);
    else if (tag >= 8 && tag <= 80 && (tag - 8) % 9 === 0) {
      const kept = (tag - 8) / 9;
      const v = new DataView(new ArrayBuffer(8));
      for (let k = 0; k < kept; k++) v.setUint8(8 - kept + k, b[p + k]);
      numbers.fill(v.getFloat64(0, true), row, row + n);
      p += kept;
    } else throw new RangeError("unknown packing");
    row += n;
  };
  const stretches = (n: number): void => {
    for (const to = row + n; row < to; ) {
      const [length, at] = varint(b, p);
      p = at;
      stretch((length + 1) >> 1);
    }
  };

  if (width === 8) while (p < end) stretches(1);
  while (p < end) {
    const what = u16(b, p);
    p += 2;
    if (what === 0xffff) {
      const [n, at] = varint(b, p);
      p = at + 1;
      if (width > 8 && b[at] === 1) {
        for (const to = row + n; row < to; ) {
          const [length, start] = varint(b, p);
          p = start;
          const [texts, each] = length & 1 ? [(length + 1) >> 1, 1] : [1, length >> 1];
          for (let k = 0; k < texts; k++, row += each) {
            const [value, from] = varint(b, p);
            p = width > 10 ? from + value : from;
            if (row < TOP_ROWS) text.set(row, (width > 10 ? decode(b.subarray(from, p)) : value ? strings(value) : "").trim());
            if (row < numbers.length) numbers.fill(NaN, row, row + each);
          }
          if (!length) throw new RangeError("an empty group");
        }
      } else stretches(n);
    } else if (what === 0) stretch(1);
    else if (what === 1) {
      const [at, after] = varint(b, p);
      p = after;
      if (at && row < TOP_ROWS) text.set(row, strings(at).trim());
      if (row < numbers.length) numbers[row] = NaN;
      row++;
    } else throw new RangeError("unknown cells");
  }
  if (p !== end) throw new RangeError("the numbers don't add up");
  return { numbers: numbers.subarray(0, row).map(number), text };
}

/** The table begins with a mark, five numbers (the fourth is its size) and then text. Places count from 1. */
function stringTable(b: Uint8Array): (at: number) => string {
  for (let i = 0; i + 24 < b.length; i++) {
    if (b[i] === 0x77 && b[i + 1] === 0x11 && b[i + 2] === 0x11 && b[i + 3] === 0x11) return (at) => textAt(b, i + 23 + at);
  }
  return () => "";
}

/* ---------- what it means ---------- */

const GREEK: Record<string, string> = { a: "α", b: "β", g: "γ", d: "δ", e: "ε", z: "ζ", h: "η", q: "θ", j: "φ", i: "ι", k: "κ", l: "λ", m: "μ", n: "ν", x: "ξ", o: "ο", p: "π", r: "ρ", s: "σ", t: "τ", u: "υ", f: "φ", c: "χ", y: "ψ", w: "ω", D: "Δ", G: "Γ", Q: "Θ", L: "Λ", X: "Ξ", P: "Π", S: "Σ", F: "Φ", Y: "Ψ", W: "Ω", "°": "°" };

/** Origin's own marks in text, such as `\-(2)` for a subscript, turned into the ones used here. */
export function plainText(s: string, insert: (what: string) => string = () => ""): string {
  let i = 0;
  const run = (nested: boolean): string => {
    let out = "";
    while (i < s.length) {
      if (nested && s[i] === ")") break;
      const mark = /^\\(\(|[-+=]\(|[a-z]\(|ab\(|[cp]\d+\(|f:[^(]*\(|v\d+\()/i.exec(s.slice(i, i + 60))?.[0];
      const code = /^%\(([^()]*)\)/.exec(s.slice(i, i + 60));
      if (mark) {
        i += mark.length;
        const inside = run(true);
        i++;
        const what = mark[1].toLowerCase();
        if (what === "-" || what === "+") out += `${what === "-" ? "_" : "^"}{${inside.replace(/[_^]\{([^{}]*)\}/g, "$1")}}`;
        else if (what === "g") out += [...inside].map((c) => GREEK[c] ?? c).join("");
        else if (what === "(") out += String.fromCharCode(Number(inside) || 32);
        else if (what === "x") out += String.fromCharCode(parseInt(inside, 16) || 32);
        else out += inside;
      } else if (code) {
        out += insert(code[1]);
        i += code[0].length;
      } else if (nested && s[i] === "(") {
        i++;
        out += `(${run(true)})`;
        i++;
      } else out += s[i++];
    }
    return out;
  };
  return run(false).replace(/\s+/g, " ").trim();
}

/** The names of curves in a legend, by the number of the curve. */
function legend(text: string, insert: (what: string) => string): Map<number, string> {
  const out = new Map<number, string>();
  for (const m of text.matchAll(/\\l\((?:\d+\.)?(\d+)[^)]*\)([\s\S]*?)(?=\\l\(|[\r\n]|$)/gi)) {
    const name = plainText(m[2], insert);
    if (name) out.set(Number(m[1]), name);
  }
  return out;
}

/** Words in the name of a curve that say what was measured, and a title for each that `kindOf` knows. A wavelength in the name is more often that of the light on the sample. */
const MEASURED: [RegExp, string][] = [
  [/\babs(orption|orbance)?\b/i, "Absorbance"],
  [/\btransmittance\b/i, "Transmittance"],
  [/\breflectance\b/i, "Reflectance"],
  [/\b(PL|emission|fluorescence|(photo)?luminescence)\b(?!\s+excitation)/i, "Emission"],
  [/\bPLE\b|^(?!.*\d{3})(.*[,;:(/\u2013-]\s*|.*\b(PL|fluorescence|(photo)?luminescence)\s+)?excitation\b/i, "Excitation"],
];
/** With one of these beside it, such a word says how good a sample is or what it is called: "PL QY 85%", "Abs 0.05" and "PL 540 nm". */
const ASIDE = /\b(abs(orption|orbance)?|PLE?|emission|fluorescence|(photo)?luminescence)\b\.?\s*([:=@(~]?\s*(at\s*)?\d|QY|quantum|yield|lifetime|peak|max|edge|wavelength)/gi;

/** What the name of a curve says was measured. Empty where it says nothing, or two things. */
function measuredIn(name: string): string {
  const rest = name.replace(ASIDE, " ");
  const said = MEASURED.filter(([word]) => word.test(rest));
  return said.length === 1 ? said[0][1] : "";
}

interface Column {
  /** Long name, units and comments. */
  long: string;
  unit: string;
  note: string;
  short: string;
  role: number;
  x: number;
  book: string;
  /** The name of the sheet and the whole title of the book, which can say what was measured. */
  about: string;
}

const [Y, X] = [0, 3];
/** The title of a window. HORIBA's software puts the kind of measurement there, which is no name. */
function titleOf(w: Window): string {
  const title = plainText(w.title.split(/[\r\n]/)[0]).replace(/^[\s:,\u2013-]+/, "");
  return title && !/\bAcquisition\[/.test(title) ? words(title) : w.name;
}
/** Titles and comments are often the name of the file that was imported, or its whole path. */
const words = (s: string) => plainText(/^[A-Z]:\\|^[^\\/]+\.(sp|spc|[db]sw|jws|jdx|dx|txt|csv|dat|asc|prn|xlsx?|fs|ds|td|cd)$/i.test(s.trim()) ? baseName(s) : s);

export function readOrigin(b: Uint8Array, source: string): Collection & { left?: string[] } {
  let project: Project;
  try {
    project = b[4] === 0x41 ? walkNew(b) : walkOld(b);
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    throw new ReadError("This Origin project couldn't be read. It may be damaged, or from a version that isn't known here. In Origin, export the worksheet as CSV and open that.");
  }
  const { data, windows } = project;
  const columns = new Map<number, Column>();
  const sheets: { title: string; entries: number[] }[] = [];
  for (const w of windows) {
    const title = titleOf(w);
    w.layers.forEach((layer) => {
      const here: number[] = [];
      for (const { head, label } of layer.entries) {
        const index = u16(head, 4);
        const name = data[index - 1]?.name;
        if (!name?.startsWith(`${w.name}_`)) continue;
        const short = name.slice(w.name.length + 1).split("@")[0];
        if (!textAt(head, 0x12, 20).startsWith(short.slice(0, 10))) continue;
        const [long = "", unit = "", ...note] = label.split(/\r?\n/);
        columns.set(index, { long: words(long), unit: plainText(unit), note: words(note.find((s) => s.trim()) ?? ""), short, role: head[0x11], x: u16(head, 0x23), book: title, about: `${layer.name} ${w.title}` });
        here.push(index);
      }
      if (here.length) sheets.push({ title: [title, w.layers.length > 1 || !/^Sheet\d*$/i.test(layer.name) ? layer.name : ""].filter(Boolean).join(", "), entries: here });
    });
  }

  const cache = new Map<number, Cells | null>();
  const cells = (index: number): Cells | null => {
    if (!cache.has(index)) {
      let found: Cells | null = null;
      try {
        found = data[index - 1]?.cells() ?? null;
      } catch (e) {
        if (!(e instanceof RangeError)) throw e;
      }
      cache.set(index, found);
    }
    return cache.get(index)!;
  };
  /** Long name and units together: "Time" and "s" say more than either does. */
  const full = (c: Column | undefined) => (c?.long && c.unit ? `${c.long} (${c.unit})` : "");
  /** Everything written over a column, in the order in which it is worth reading. */
  const heads = (index: number): string[] => {
    const c = columns.get(index);
    return [c?.long ?? "", c?.unit ?? "", full(c), c?.note ?? "", ...(cells(index)?.text.values() ?? [])].filter(Boolean);
  };
  const nameOf = (index: number, x: number): string => firstName([...heads(index), ...heads(x)]) ?? "";

  /** The X column of a column, or 0 where its own start and step say what X is. Only then no other column will do. */
  const besides = (index: number, own: number, other: number): number => own || (data[index - 1]?.even ? 0 : other);
  const evenly = (index: number): Cells | null => {
    const { even, rows } = data[index - 1] ?? {};
    return even ? { numbers: Float64Array.from({ length: rows! }, (_, i) => even[0] + i * even[1]), text: new Map() } : null;
  };

  const unitIn = (list: string[]): string => list.find((s) => unitOf(s) !== null) ?? "";
  /** What stands over a column of positions, first with its unit: "Wavelength" alone would be in nm. */
  const along = (x: number): string[] => [full(columns.get(x)), ...heads(x)].filter(Boolean);

  /** `shared` is what the columns of other curves on the same axis say of it. */
  const offer = (index: number, x: number, given: string, axes: { x: string; y: string; shared: string }, among: string): Offer | null => {
    const [ys, xs] = [cells(index), x ? cells(x) : evenly(index)];
    if (!ys || !xs) return null;
    const points = pointsIn(xs.numbers, ys.numbers);
    if (points < 3) return null;
    const c = columns.get(index);
    const own = given || nameOf(index, x);
    const title = (list: string[], says: (s: string) => boolean) => list.find(says) ?? "";
    const xTitles = [...along(x), axes.x];
    const about = c ? [c.about] : [];
    return {
      name: own || among,
      detail: c ? `${c.book} ${c.short}` : (data[index - 1]?.name ?? ""),
      points,
      read: () =>
        spectrumOf({
          x: xs.numbers,
          y: ys.numbers,
          xHead: unitIn(xTitles) || (xTitles.some(isQuantity) ? "" : axes.shared),
          yHead: measuredIn(given) || title([...heads(index), axes.y, ...about], (s) => kindOf(s) !== "other"),
          xTitle: axes.x || full(columns.get(x)) || heads(x)[0],
          yTitle: axes.y || full(c) || heads(index)[0],
          name: own || among,
          source,
        }),
    };
  };

  const sets: Collection["sets"] = [];
  for (const w of windows) {
    const offers: Offer[] = [];
    const titles: string[] = [];
    for (const layer of w.layers) {
      const curves = layer.entries.map(({ head }) => ({ y: u16(head, 4), x: u16(head, 0x23) })).filter((c) => !columns.has(c.y) || !data[c.y - 1]?.name.startsWith(`${w.name}_`));
      if (!curves.length) continue;
      const insert = (what: string) => {
        const c = curves[Number(what.split(",")[0]) - 1];
        return c ? nameOf(c.y, c.x) || (columns.get(c.y)?.book ?? "") : "";
      };
      const title = (name: string) => plainText(layer.objects.find((o) => o.name === name)?.text ?? "");
      const xOf = (c: { x: number; y: number }) => c.x || (columns.get(c.y)?.x ?? 0);
      const said = curves.map((c) => unitIn(along(xOf(c)))).filter(Boolean);
      const axes = { x: title("XB") || title("XT"), y: title("YL") || title("YR"), shared: new Set(said.map(unitOf)).size === 1 ? said[0] : "" };
      titles.push(axes.y);
      const names = legend(layer.objects.find((o) => /^legend/i.test(o.name))?.text ?? "", insert);
      curves.forEach((c, i) => {
        const role = columns.get(c.y)?.role ?? Y;
        const o = role === Y || role === X ? offer(c.y, xOf(c), names.get(i + 1) ?? "", axes, columns.get(c.y)?.book ?? w.name) : null;
        if (o) offers.push(o);
      });
    }
    if (offers.length) sets.push({ kind: "graph", title: titleOf(w), about: titles.find(Boolean) ?? "", offers: distinct(offers) });
  }
  for (const s of sheets) {
    // an impedance needs three columns together, so it is looked for in the whole sheet
    const whole = s.entries.map((i): (string | number | undefined)[] => {
      const c = columns.get(i)!;
      return [c.note, c.unit ? `${c.long} (${c.unit})` : c.long, ...Array.from(cells(i)?.numbers ?? [], (v) => (Number.isFinite(v) ? v : undefined))];
    });
    const spectra = impedanceSets([{ title: s.title, columns: whole }], source).sets;
    if (spectra.length) {
      sets.push(...spectra);
      continue;
    }
    const first = s.entries.find((i) => columns.get(i)!.role === X) ?? 0;
    const offers = s.entries.flatMap((i) => {
      const c = columns.get(i)!;
      const o = c.role === Y ? offer(i, besides(i, c.x, first), "", { x: "", y: "", shared: "" }, s.title) : null;
      return o ? [o] : [];
    });
    if (offers.length) sets.push({ kind: "sheet", title: s.title, about: "", offers: distinct(offers) });
  }
  // a column that goes missing without a word could be the one that somebody is looking for
  const lost = [...columns].filter(([index]) => data[index - 1]?.rows > 2 && !cells(index)).map(([, c]) => `${c.book} ${c.short}`);
  const left = lost.length ? [`${lost.length === 1 ? "One column is" : `${lost.length} columns are`} stored in a way that isn't known here and couldn't be read (${lost.slice(0, 6).join(", ")}${lost.length > 6 ? " and more" : ""}). In Origin, export the worksheet as CSV and open that.`] : undefined;
  if (!sets.length) throw new ReadError(left?.[0] ?? "There is nothing to plot in this Origin project: no column of numbers with an X column beside it.");
  return { sets, ...(left && { left }) };
}
