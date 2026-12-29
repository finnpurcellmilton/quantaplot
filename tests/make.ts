import { crc32, deflateRawSync } from "node:zlib";

/* Small files of the kinds that office and chemistry programs write, made up here for the tests. */

type Bytes = number[] | Uint8Array;
const letters = (s: string) => [...new TextEncoder().encode(s)];
export const join = (...parts: Bytes[]): Uint8Array => Uint8Array.from(parts.flatMap((p) => [...p]));
const u16 = (v: number) => [v & 255, (v >> 8) & 255];
const u32 = (v: number) => [...u16(v & 0xffff), ...u16(v >>> 16)];
const f64 = (v: number) => [...new Uint8Array(Float64Array.of(v).buffer)];

/** Bytes of a fixed length with values set at some places. */
function record(size: number, at: Record<number, Bytes>): Uint8Array {
  const out = new Uint8Array(size);
  for (const [o, b] of Object.entries(at)) out.set(b, Number(o));
  return out;
}

/* ---------- Origin ---------- */

export interface Sheet {
  book: string;
  title?: string;
  /** `single` stores numbers in four bytes, as after importing some scans, and `even` is the start and step of X where no column holds it. */
  columns: { name: string; label: string; role: "X" | "Y"; cells: (number | string | null)[]; single?: true; even?: [number, number]; type?: number }[];
}
export interface Graph {
  name: string;
  yTitle?: string;
  legend?: string;
  /** A text that `.opju` keeps in the form of `.opj`. */
  comment?: string;
  /** Places in the list of all columns, counted from 1. */
  curves: { y: number; x: number }[];
}
const MISSING = -1.23456789e-300;
/** Origin gives a column more cells than it uses, and leaves zeros and old numbers in the rest. */
const UNUSED = [0, 0, 0, 0, 0, 0, 0, 450, 460];

function parts(sheets: Sheet[], graphs: Graph[]) {
  const all = sheets.flatMap((s) => s.columns.map((c) => ({ ...c, book: s.book })));
  const data = all.map((c) => ({ single: c.single, head: record(0x80, { 0x16: u16(c.type ?? (c.single ? 0x6003 : 0x6121)), 0x21: u32(c.cells.length), 0x25: f64(c.even?.[0] ?? 1), 0x2d: f64(c.even?.[1] ?? 1), 0x3d: [c.single ? 4 : 10], 0x58: letters(`${c.book}_${c.name}`) }), cells: [...c.cells, ...UNUSED] }));
  const entry = (at: number, x: number, more: Record<number, Bytes> = {}) => record(0x60, { 0x04: u16(at), 0x23: u16(x), ...more });
  let n = 0;
  const windows = [
    ...sheets.map((s) => {
      const x = n + 1 + s.columns.findIndex((c) => c.role === "X");
      const entries = s.columns.map((c) => ({ head: entry(++n, c.role === "Y" && !c.even ? x : 0, { 0x11: [c.role === "X" ? 3 : 0], 0x12: letters(c.name) }), label: c.label }));
      return { name: s.book, title: s.title ?? "", layer: "Sheet1", objects: [] as { name: string; text: string; old?: true }[], entries };
    }),
    ...graphs.map((g) => ({
      name: g.name,
      title: "",
      layer: "",
      objects: [{ name: "YL", text: g.yTitle ?? "" }, { name: "Legend", text: g.legend ?? "" }, ...(g.comment ? [{ name: "__COMMENTS", text: g.comment, old: true as const }] : [])],
      entries: g.curves.map((c) => ({ head: entry(c.y, c.x), label: "" })),
    })),
  ];
  return { data, windows };
}

export function opj(sheets: Sheet[], graphs: Graph[] = []): Uint8Array {
  const { data, windows } = parts(sheets, graphs);
  const block = (b: Bytes) => [...u32(b.length), 10, ...b, ...(b.length ? [10] : [])];
  const none = block([]);
  const cell = (c: number | string | null) => (typeof c === "string" ? [1, 0, ...letters(c.padEnd(8, "\0").slice(0, 8))] : [0, 0, ...f64(c ?? MISSING)]);
  return join(
    letters("CPYA 4.3380 200\n"),
    block([1, 2, 3]),
    none,
    ...data.map((d) => [...block(d.head), ...block(d.cells.flatMap(d.single ? (c) => [...new Uint8Array(Float32Array.of(Number(c)).buffer)] : cell)), ...none]),
    none,
    ...windows.map((w) => [
      ...block(record(0x100, { 0x02: letters(w.name), 0xc3: letters(w.title) })),
      ...block(record(0x100, { 0xd2: letters(w.layer) })),
      ...w.objects.flatMap((o) => [...block(record(0x60, { 0x46: letters(o.name) })), ...none, ...block(letters(o.text)), ...none]),
      ...none,
      ...w.entries.flatMap((e) => [...block(e.head), ...block(letters(`${e.label}@${"$"}{storage}`))]),
      ...none,
      ...none, ...none, ...none, ...none, // breaks and axes
      ...none,
    ]),
    none,
  );
}

const varint = (v: number): number[] => (v < 128 ? [v] : [(v & 127) | 128, ...varint(v >>> 7)]);

/** Plain bytes and runs of zeros, as Origin packs its headers. */
export function runs(b: Bytes): number[] {
  const out: number[] = [];
  for (let i = 0; i < b.length; ) {
    let zeros = 0;
    while (zeros < 66 && i + zeros < b.length && b[i + zeros] === 0) zeros++;
    if (zeros >= 3) {
      out.push(0x80 + zeros - 3);
      i += zeros;
      continue;
    }
    let n = 1;
    while (n < 127 && i + n < b.length && !(b[i + n] === 0 && b[i + n + 1] === 0 && b[i + n + 2] === 0)) n++;
    out.push(n, ...b.slice(i, i + n));
    i += n;
  }
  return out;
}

/** FPC as its authors describe it, with 64-bit integers, so that it shares nothing with the reader. */
export function packFpc(values: number[]): number[] {
  const KEPT = [0, 1, 2, 3, 5, 6, 7, 8];
  const all = (1n << 64n) - 1n;
  const [fcm, dfcm] = [new Map<bigint, bigint>(), new Map<bigint, bigint>()];
  let [f, d, last] = [0n, 0n, 0n];
  const packed = values.map((v) => {
    const bits = new DataView(new Uint8Array(f64(v)).buffer).getBigUint64(0, true);
    const tries = [bits ^ (fcm.get(f) ?? 0n), bits ^ (((dfcm.get(d) ?? 0n) + last) & all)];
    fcm.set(f, bits);
    f = ((f << 6n) ^ (bits >> 48n)) & 4095n;
    const step = (bits - last) & all;
    dfcm.set(d, step);
    d = ((d << 2n) ^ (step >> 40n)) & 4095n;
    last = bits;
    const which = tries[1] < tries[0] ? 1 : 0;
    const least = Math.ceil(tries[which].toString(2).length / 8) * (tries[which] === 0n ? 0 : 1);
    const code = KEPT.findIndex((k) => k >= least);
    return { code: code | (which << 3), bytes: Array.from({ length: KEPT[code] }, (_, k) => Number((tries[which] >> BigInt(8 * k)) & 255n)) };
  });
  const out: number[] = [];
  for (let i = 0; i < packed.length; i += 2) out.push(packed[i].code | ((packed[i + 1]?.code ?? 0) << 4), ...packed[i].bytes, ...(packed[i + 1]?.bytes ?? []));
  return out;
}

export function opju(sheets: Sheet[], graphs: Graph[] = []): Uint8Array {
  const { data, windows } = parts(sheets, graphs);
  const plain = (b: Bytes) => [...varint(b.length), ...(b.length ? [...b, 10] : [])];
  const pack = (b: Bytes) => {
    const r = runs(b);
    return [0x80, ...varint(r.length), ...r];
  };
  const old = [0, 0, 0, 0, 10];
  const end = [0, ...old];
  const empty = plain([]);
  const body = (cells: (number | string | null)[]) => {
    const strings: number[] = [];
    const groups: number[] = [];
    for (let i = 0; i < cells.length; ) {
      const c = cells[i];
      if (typeof c === "string") {
        const place = (s: string) => {
          const at = s ? strings.length + 1 : 0;
          if (s) strings.push(...letters(s), 0);
          return varint(at);
        };
        const texts = cells.slice(i, cells.findIndex((v, k) => k > i && typeof v !== "string")) as string[];
        const repeat = texts.length > 2 && texts.slice(1).every((s) => s === texts[1]);
        if (texts.length === 1) groups.push(1, 0, ...place(c));
        else if (repeat) groups.push(0xff, 0xff, ...varint(texts.length), 1, 1, ...place(c), ...varint(2 * (texts.length - 1)), ...place(texts[1]));
        else groups.push(0xff, 0xff, ...varint(texts.length), 1, ...varint(2 * texts.length - 1), ...texts.flatMap(place));
        i += texts.length;
        continue;
      }
      let n = i;
      while (n < cells.length && typeof cells[n] !== "string") n++;
      const numbers = cells.slice(i, n) as (number | null)[];
      groups.push(0xff, 0xff, ...varint(numbers.length), 0, ...varint(2 * numbers.length), 0x0c, ...packFpc(numbers.map((v) => v ?? MISSING)));
      i = n;
    }
    return { body: [strings.length ? 4 : 5, ...varint(cells.length), ...groups, 0xce, 0xfa], table: strings.length ? [0x77, 0x11, 0x11, 0x11, ...new Array(20).fill(0), ...strings] : [] };
  };
  return join(
    letters("CPYUA 4.3811 189\n"),
    plain([1, 2, 3]),
    [...u32(3), 10, 1, 2, 3, 10],
    old,
    ...data.map((d) => {
      const c = body(d.cells);
      return [...pack(d.head), ...plain(record(24, { 8: u32(c.body.length) })), ...c.body, ...plain(c.table), ...empty, ...empty, ...empty];
    }),
    end,
    empty,
    ...windows.map((w) => [
      ...pack(record(0x100, { 0x02: letters(w.name) })), ...plain(letters(w.title)), ...empty, ...empty,
      ...pack(record(0x100, {})), ...plain(letters(w.layer)), ...empty, ...empty,
      ...w.objects.flatMap((o) => [...pack(record(0x60, { 0x46: letters(o.name) })), ...empty, ...pack([1]), ...(o.old ? [...u32(letters(o.text).length), 10, ...letters(o.text), 10, ...old] : pack(letters(o.text || " "))), ...pack([1]), ...empty, ...empty]),
      ...end,
      ...w.entries.flatMap((e) => [...pack(e.head), ...empty, ...plain(runs(letters(e.label || " "))), ...empty]),
      ...end,
      ...end, ...end, ...end, ...end,
      ...empty,
      ...end,
      ...empty,
    ]),
    end,
  );
}

/* ---------- Excel ---------- */

export function zipped(files: Record<string, string>): Uint8Array {
  const local: number[] = [];
  const directory: number[] = [];
  const names = Object.keys(files);
  names.forEach((name, i) => {
    const raw = letters(files[name]);
    // every other file is stored as it is
    const data = i % 2 ? raw : [...deflateRawSync(Uint8Array.from(raw))];
    const same = [...u16(20), ...u16(0), ...u16(i % 2 ? 0 : 8), ...u32(0), ...u32(crc32(Uint8Array.from(raw))), ...u32(data.length), ...u32(raw.length), ...u16(name.length), ...u16(0)];
    directory.push(...u32(0x02014b50), ...u16(20), ...same, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(local.length), ...letters(name));
    local.push(...u32(0x04034b50), ...same, ...letters(name), ...data);
  });
  return join(local, directory, u32(0x06054b50), u32(0), u16(names.length), u16(names.length), u32(directory.length), u32(local.length), u16(0));
}

const link = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
const links = (...l: string[]) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${l.join("")}</Relationships>`;
const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
/** A number that a workbook shows in another way, as a share in % or as a time or a date. */
export interface Styled {
  v: number;
  as: "percent" | "clock" | "date";
}
export type Cell = number | string | null | Styled;
/** The places of these formats among the styles of a workbook. The first two are plain. */
const STYLES = ["", "", "percent", "clock", "date"];
const letter = (c: number) => String.fromCharCode(65 + c);

/** A workbook with one sheet, given by rows, and perhaps a chart. */
export function xlsx(rows: Cell[][], chart?: string, more: Record<string, Cell[][]> = {}, first = "My data"): Uint8Array {
  const shared: string[] = [];
  const cell = (v: Cell, r: number, c: number) => {
    if (v === null) return "";
    if (typeof v === "number") return `<c r="${letter(c)}${r + 1}" s="1"><v>${v}</v></c>`;
    if (typeof v === "object") return `<c r="${letter(c)}${r + 1}" s="${STYLES.indexOf(v.as)}"><v>${v.v}</v></c>`;
    if (c % 2) return `<c r="${letter(c)}${r + 1}" t="inlineStr"><is><t>${xml(v)}</t></is></c>`;
    shared.push(v);
    return `<c r="${letter(c)}${r + 1}" t="s"><v>${shared.length - 1}</v></c>`;
  };
  const sheet = (of: Cell[][]) => `<worksheet><sheetData>${of.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, r, c)).join("")}</row>`).join("")}</sheetData></worksheet>`;
  const others = Object.entries(more).map(([name, of], i) => ({ name, n: i + 2, xml: sheet(of) }));
  const main = sheet(rows);
  return zipped({
    "[Content_Types].xml": "<Types/>",
    "_rels/.rels": links(link("rId1", "officeDocument", "xl/workbook.xml")),
    "xl/workbook.xml": `<workbook xmlns:r="r"><sheets><sheet name="${xml(first)}" sheetId="1" r:id="rId1"/>${others.map((o) => `<sheet name="${xml(o.name)}" sheetId="${o.n}" r:id="rId${o.n + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": links(link("rId1", "worksheet", "worksheets/sheet1.xml"), link("rId2", "sharedStrings", "/xl/sharedStrings.xml"), link("rId99", "styles", "styles.xml"), ...others.map((o) => link(`rId${o.n + 1}`, "worksheet", `worksheets/sheet${o.n}.xml`))),
    "xl/worksheets/sheet1.xml": main,
    ...Object.fromEntries(others.map((o) => [`xl/worksheets/sheet${o.n}.xml`, o.xml])),
    "xl/sharedStrings.xml": `<sst>${shared.map((s) => `<si><r><t>${xml(s.slice(0, 2))}</t></r><r><t xml:space="preserve">${xml(s.slice(2))}</t></r></si>`).join("")}</sst>`,
    ...(chart && {
      "xl/worksheets/_rels/sheet1.xml.rels": links(link("rId1", "drawing", "../drawings/drawing1.xml")),
      "xl/drawings/drawing1.xml": "<wsDr/>",
      "xl/drawings/_rels/drawing1.xml.rels": links(link("rId1", "chart", "../charts/chart1.xml")),
      "xl/charts/chart1.xml": chart,
    }),
    "xl/styles.xml": `<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="[h]:mm:ss;@"/></numFmts><cellStyleXfs count="1"><xf numFmtId="9"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0"/><xf numFmtId="0"/><xf numFmtId="10" applyNumberFormat="1"/><xf numFmtId="164"/><xf numFmtId="14"/></cellXfs></styleSheet>`,
  });
}

/** The container of old Office files. Streams under 4096 bytes share one of their own. */
export function compounds(streams: Record<string, Uint8Array>): Uint8Array {
  const all = Object.entries(streams);
  const END = 0xfffffffe;
  const table: number[] = [0xfffffffd];
  const sectors: Uint8Array[] = [];
  /** Lay bytes into sectors one after the other, and return where they begin. */
  const lay = (b: Uint8Array): number => {
    if (!b.length) return END;
    const first = 1 + sectors.length;
    const n = Math.ceil(b.length / 512);
    for (let i = 0; i < n; i++) {
      sectors.push(record(512, { 0: b.subarray(512 * i, 512 * (i + 1)) }));
      table.push(i === n - 1 ? END : first + i + 1);
    }
    return first;
  };
  const small = all.filter(([, b]) => b.length < 4096);
  const [pool, links, begins]: [Uint8Array[], number[], Map<string, number>] = [[], [], new Map()];
  for (const [name, b] of small) {
    begins.set(name, links.length);
    const n = Math.max(1, Math.ceil(b.length / 64));
    for (let i = 0; i < n; i++) links.push(i === n - 1 ? END : links.length + 1);
    pool.push(record(64 * n, { 0: b }));
  }
  const shared = join(...pool);
  const [poolAt, linksAt] = [lay(shared), lay(join(...links.map(u32)))];
  for (const [name, b] of all) if (b.length >= 4096) begins.set(name, lay(b));
  const entry = (title: string, type: number, first: number, size: number) => record(128, { 0: [...title].flatMap((c) => u16(c.charCodeAt(0))), 64: u16(2 * title.length + 2), 66: [type], 116: u32(first), 120: u32(size) });
  const directory = lay(join(entry("Root Entry", 5, poolAt, shared.length), ...all.map(([name, b]) => entry(name, 2, begins.get(name)!, b.length))));
  return join(
    record(76, { 0: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 26: u16(3), 28: u16(0xfffe), 30: u16(9), 32: u16(6), 44: u32(1), 48: u32(directory), 56: u32(4096), 60: u32(linksAt), 68: u32(END) }),
    u32(0),
    ...Array.from({ length: 108 }, () => u32(0xffffffff)),
    ...Array.from({ length: 128 }, (_, i) => u32(table[i] ?? 0xffffffff)),
    ...sectors,
  );
}
export const compound = (name: string, stream: Uint8Array): Uint8Array => compounds({ [name]: record(Math.max(4096, stream.length), { 0: stream }) });

/** A workbook of Excel 97 to 2003 with one sheet. The table of strings is cut in the middle of a word. */
export function xls(rows: Cell[][]): Uint8Array {
  const rec = (id: number, ...b: Bytes[]) => {
    const body = join(...b);
    return join(u16(id), u16(body.length), body);
  };
  const strings = rows.flat().filter((v): v is string => typeof v === "string");
  // in half of them, and wherever one byte isn't enough, a letter takes two
  const wide = (s: string, i: number) => (i % 2 || /[^\x00-\xff]/.test(s) ? 1 : 0);
  const table = strings.map((s, i) => [...u16(s.length), wide(s, i), ...[...s].flatMap((c) => (wide(s, i) ? u16(c.charCodeAt(0)) : [c.charCodeAt(0)]))]);
  const cut = 5; // inside the first string, which goes on with a new mark for the size of its letters
  const flat = table.flat();
  const globals = (place: number) => [
    rec(0x809, u16(0x600), u16(5), new Uint8Array(12)),
    rec(0x85, u32(place), [0, 0], [5, 0], letters("Sheet")),
    rec(0x41e, u16(164), u16(5), [0], letters("h:mm;")),
    ...[0, 0, 10, 164, 14].map((id) => rec(0xe0, u16(0), u16(id), new Uint8Array(16))),
    rec(0xfc, u32(strings.length), u32(strings.length), flat.slice(0, cut)),
    rec(0x3c, [0], flat.slice(cut)),
    rec(0x0a),
  ];
  const place = join(...globals(0)).length;
  let s = 0;
  const cells = rows.flatMap((row, r) =>
    row.flatMap((v, c) => {
      const at = [...u16(r), ...u16(c), ...u16(v !== null && typeof v === "object" ? STYLES.indexOf(v.as) : 0)];
      if (v === null) return [];
      if (typeof v === "object") return [rec(0x203, at, f64(v.v))];
      if (typeof v === "string") return [rec(0xfd, at, u32(s++))];
      if (Number.isInteger(v) && Math.abs(v) < 2 ** 29) return [rec(0x27e, at, u32((v << 2) | 2))];
      return [r % 2 ? rec(0x203, at, f64(v)) : rec(0x06, at, f64(v), new Uint8Array(8))]; // half of them are results of formulas
    }),
  );
  return compound("Workbook", join(...globals(place), rec(0x809, u16(0x600), u16(0x10), new Uint8Array(12)), ...cells, rec(0x0a)));
}

/* ---------- ChemDraw ---------- */

export interface CdxNode {
  id: number;
  x: number;
  y: number;
  element?: number;
  charge?: number;
  h?: number;
  /** A label such as NO2, which ChemDraw keeps as a node that isn't an element. */
  label?: string;
}

export function cdx(fragments: { nodes: CdxNode[]; bonds: { a: number; b: number; order?: number; display?: number }[] }[], caption?: { text: string; x: number; y: number }): Uint8Array {
  let id = 5000;
  const property = (tag: number, b: Bytes) => [...u16(tag), ...u16(b.length), ...b];
  const object = (tag: number, own: number, ...inside: Bytes[]) => [...u16(tag), ...u32(own), ...inside.flatMap((b) => [...b]), 0, 0];
  const place = (x: number, y: number) => property(0x0200, [...u32(y * 65536), ...u32(x * 65536)]);
  const text = (s: string) => property(0x0700, [...u16(1), ...new Array(10).fill(0), ...letters(s)]);
  const body = object(
    0x8001,
    1,
    ...fragments.map((f) =>
      object(
        0x8003,
        ++id,
        ...f.nodes.map((n) =>
          object(
            0x8004,
            n.id,
            place(n.x, n.y),
            n.element === undefined ? [] : property(0x0402, u16(n.element)),
            n.charge ? property(0x0421, [n.charge & 255]) : [],
            n.h === undefined ? [] : property(0x042b, u16(n.h)),
            n.label ? [...property(0x0400, u16(5)), ...object(0x8006, ++id, text(n.label))] : [],
          ),
        ),
        ...f.bonds.map((b) => object(0x8005, ++id, property(0x0604, u32(b.a)), property(0x0605, u32(b.b)), b.order ? property(0x0600, u16(b.order)) : [], b.display ? property(0x0601, u16(b.display)) : [])),
      ),
    ),
    caption ? object(0x8006, ++id, place(caption.x, caption.y), text(caption.text)) : [],
  );
  return join(letters("VjCD0100"), [4, 3, 2, 1], new Uint8Array(10), object(0x8000, 0, property(0x0003, letters("made up")), body), [0, 0]);
}

/** A Gaussian band of height 1. `width` is its full width at half maximum. */
export const gauss = (x: number, at: number, width: number): number => Math.exp(-4 * Math.LN2 * ((x - at) / width) ** 2);

/** Noise with a standard deviation of 1 that is the same every time. */
export function noise(seed: number): () => number {
  let s = seed;
  return () => {
    let sum = -6;
    for (let i = 0; i < 12; i++) sum += (s = (s * 16807) % 2147483647) / 2147483647;
    return sum;
  };
}
