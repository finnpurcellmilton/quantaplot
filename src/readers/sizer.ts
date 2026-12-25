import type { Cell } from "../core/bars";
import { pointsOf } from "../core/bars";
import { bySample, SIZING_NUMBERS, WEIGHTS, type Sizing, type Weight } from "../core/sizing";
import { ReadError, tidy, type Recorded, type Spectrum } from "../core/types";
import { baseName } from "./columns";
import { openCompound } from "./compound";
import type { Info, OpenFile } from "./openreadout";
import { distinct, type Collection, type Offer, type OfferSet } from "./sets";
import { openSqlite, type Row } from "./sqlite";
import type { Grid } from "./table";

/*
 * Particle sizes from dynamic light scattering and zeta potentials: measurement files of the Zetasizer (.dts and .zmes), its
 * exported tables, and workbooks of Anton Paar's Litesizer. All are first brought into one form, and `curvesOf` does the rest.
 */

type Numbers = ArrayLike<number>;

/** One measurement: what its sample is called, and the curves that belong to it. */
export interface Measurement {
  name: string;
  /** What tells it from others with the same name, "record 12". */
  detail: string;
  sizing: Sizing;
  recorded: Recorded;
  /** Shares in % for sizes in nm. */
  sizes?: { x: Numbers; by: Partial<Record<Weight, Numbers>> };
  /** g\u2082 \u2212 1 for delays in \u03bcs. */
  correlogram?: { x: Numbers; y: Numbers };
  /** For potentials in mV. */
  zetas?: { x: Numbers; y: Numbers; unit: "counts" | "%" };
}

/** Up to this many curves are plotted without asking. */
const FEW = 8;

/** Without the units and rows that were never filled. */
const known = (s: Sizing): Sizing => Object.fromEntries(Object.entries(s).filter(([, v]) => (typeof v === "number" ? Number.isFinite(v) : v)));

/** The curves of a measurement, those that people look at first at the front. The others start hidden. */
function curvesOf(m: Measurement, source: string): Spectrum[] {
  const out: Spectrum[] = [];
  const base = { source, sizing: known(m.sizing), recorded: m.recorded };
  const add = (name: string, kind: Spectrum["kind"], xUnit: Spectrum["xUnit"], yUnit: string, x: Numbers, y: Numbers, hidden = false) => {
    const p = tidy(x, y);
    if (p.x.length > 2 && p.y.some((v) => v !== 0)) out.push({ ...base, name, kind, xUnit, yUnit, ...p, warnings: [], ...(hidden && { hidden }) });
  };
  if (m.sizes) for (const w of WEIGHTS) if (m.sizes.by[w]) add(w === "intensity" ? m.name : `${m.name} (by ${w})`, "psd", "size", w, m.sizes.x, m.sizes.by[w]!, w !== "intensity" && m.sizes.by.intensity !== undefined);
  if (m.zetas) add(m.name, "zeta", "mV", m.zetas.unit, m.zetas.x, m.zetas.y);
  if (m.correlogram) add(m.name, "acf", "lag", "", m.correlogram.x, m.correlogram.y);
  return out;
}

const SETS: { title: string; is: (t: Spectrum) => boolean }[] = [
  ...WEIGHTS.map((w) => ({ title: `Sizes by ${w}`, is: (t: Spectrum) => t.kind === "psd" && t.yUnit === w })),
  { title: "Zeta potentials", is: (t) => t.kind === "zeta" },
  { title: "Correlograms", is: (t) => t.kind === "acf" },
];

/** Numbers that can be compared from sample to sample, as bars. */
const BARS: { key: "mean" | "pdi" | "zeta"; title: string; yTitle: string }[] = [
  { key: "mean", title: "Mean size of each sample, as bars", yTitle: "Z-average diameter (nm)" },
  { key: "pdi", title: "Polydispersity of each sample, as bars", yTitle: "Polydispersity index" },
  { key: "zeta", title: "Zeta potential of each sample, as bars", yTitle: "Zeta potential (mV)" },
];

/** What a file with these measurements offers: all curves of a few, or sets to choose from. */
export function measured(list: Measurement[], source: string): Spectrum[] | Collection {
  const all = list.map((m) => ({ m, curves: curvesOf(m, source) }));
  const curves = all.flatMap((q) => q.curves);
  const bars = BARS.flatMap(({ key, title, yTitle }): OfferSet[] => {
    const some = list.filter((m) => Number.isFinite(m.sizing[key] ?? NaN));
    const groups = bySample(some, (m) => m.name);
    if (groups.length < 2) return [];
    const cells: Cell[] = groups.map((g) => ({ name: g.sample, values: g.members.map((m) => m.sizing[key]!) }));
    const name = yTitle.replace(/ \(.*/, "");
    const trace: Spectrum = { name, source, kind: "other", ...pointsOf(cells), xUnit: "name", yUnit: "", xTitle: "Sample", yTitle, cells, recorded: some[0].recorded, warnings: [] };
    return [{ kind: "part", title, about: "", ask: true, bars: true, offers: [{ name, detail: "", points: cells.length, first: !curves.length && key === (list.some((m) => m.sizing.mean !== undefined) ? "mean" : "zeta"), read: () => trace }] }];
  });
  if (!curves.length && !bars.length) throw new ReadError("This file holds no sizes or zeta potentials that can be plotted. It has results of a single sample, or measurements of another kind.");
  if (curves.length && (curves.length <= FEW || all.length === 1)) return curves;
  const sets = SETS.flatMap(({ title, is }): OfferSet[] => {
    const offers = all.flatMap(({ m, curves: own }): Offer[] => own.filter(is).map((t) => ({ name: t.name, detail: m.detail, points: t.x.length, read: () => ({ ...t, hidden: false }) })));
    return offers.length ? [{ kind: "part", title, about: "", offers: distinct(offers) }] : [];
  });
  // a few of the first kind are most likely what is wanted
  if (sets.length && sets[0].offers.length <= FEW) for (const o of sets[0].offers) o.first = true;
  return { sets: [...sets, ...bars] };
}

/* ---------- .dts, the files of the Zetasizer Nano ---------- */

/** Is this a file of measurements of the Zetasizer Nano? */
export const isDts = (streams: Map<string, unknown>): boolean => streams.has("Header") && [...streams.keys()].some((n) => /^REC\d+$/.test(n));

/** Arrays in a record are 32-bit numbers behind their count, one after another. */
function arraysAt(b: Uint8Array, at: number): { arrays: Float32Array[]; end: number } {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const arrays: Float32Array[] = [];
  while (at + 4 <= b.length) {
    const n = v.getUint32(at, true);
    if (n < 1 || n > 5000 || at + 4 + 4 * n > b.length) break;
    const a = Float32Array.from({ length: n }, (_, i) => v.getFloat32(at + 4 + 4 * i, true));
    if (!a.every((x) => Math.abs(x) < 1e13)) break;
    arrays.push(a);
    at += 4 + 4 * n;
  }
  return { arrays, end: at };
}

/** Where these bytes come next, or -1. */
function find(b: Uint8Array, what: Uint8Array, from = 0): number {
  for (let i = b.indexOf(what[0], from); i >= 0 && i + what.length <= b.length; i = b.indexOf(what[0], i + 1)) if (what.every((c, k) => b[i + k] === c)) return i;
  return -1;
}
const bytesOf = (n: number, put: (v: DataView) => void): Uint8Array => {
  const b = new Uint8Array(n);
  put(new DataView(b.buffer));
  return b;
};

/** Channels of the correlator, and classes of sizes, in every record. */
const [CHANNELS, CLASSES] = [192, 70];
/** Before a liquid's refractive index stands the wavelength it holds for, 632.8 nm, and a number for "no limit". */
const LIQUID = bytesOf(8, (v) => (v.setFloat32(0, 632.8, true), v.setUint32(4, 0x7f7fffff, true)));
const LASER = bytesOf(8, (v) => v.setFloat64(0, Math.fround(632.8), true));

/** A string is its length in bytes, a 1 and UTF-16 with a zero at the end. */
function stringAt(b: Uint8Array, at: number): { text: string; end: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (at + 5 > b.length) return null;
  const n = v.getUint32(at, true);
  if (b[at + 4] !== 1 || n < 2 || n % 2 || n > 4000 || at + 5 + n > b.length) return null;
  return { text: new TextDecoder("utf-16le").decode(b.subarray(at + 5, at + 3 + n)), end: at + 5 + n };
}

/** What a record says about the liquid and the optics. */
function settingsIn(b: Uint8Array): Sizing {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Sizing = { wavelength: 632.8 };
  // the version of the program, a time, the serial number, a 1, and then the viscosity and the temperature
  const version = stringAt(b, 16);
  const serial = version && stringAt(b, version.end + 8);
  if (serial && serial.end + 12 <= b.length) {
    const [viscosity, temperature] = [v.getFloat32(serial.end + 4, true), v.getFloat32(serial.end + 8, true)];
    if (viscosity > 0.05 && viscosity < 1e4 && temperature > -50 && temperature < 300) Object.assign(out, { viscosity, temperature });
  }
  const at = find(b, LIQUID);
  if (at > 0 && at + 22 <= b.length) {
    const index = v.getFloat32(at + 18, true);
    if (index > 1 && index < 3) out.index = index;
    for (let i = Math.max(0, at - 400); i < at; i++) {
      const s = stringAt(b, i);
      if (s?.end === at && s.text.trim()) out.liquid = s.text.trim();
    }
  }
  const laser = find(b, LASER, 8);
  if (laser > 0) {
    const angle = v.getFloat64(laser - 8, true);
    if (angle > 0 && angle < 180) out.angle = angle;
  }
  return out;
}

/** The curves of a record. Without results it holds only the correlogram. */
export function readRecord(b: Uint8Array, kind: "size" | "zeta"): Pick<Measurement, "sizes" | "correlogram" | "zetas"> & { sizing: Sizing } {
  const sizing = settingsIn(b);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (kind === "size") {
    const first = bytesOf(4, (w) => w.setUint32(0, CHANNELS, true));
    for (let at = find(b, first); at >= 0; at = find(b, first, at + 1)) {
      if (at + 8 + 4 * CHANNELS > b.length || v.getUint32(at + 4 + 4 * CHANNELS, true) !== CHANNELS) continue;
      const { arrays, end } = arraysAt(b, at);
      const [y, x, , , number, intensity, sizes, volume] = arrays;
      if (!x || x.length !== CHANNELS || !(x[0] > 0) || !(x[1] > x[0])) continue;
      // channels past the last one that was used are zero in both
      const last = x.findLastIndex((t, i) => t > 0 && y[i] !== 0);
      const correlogram = { x: x.subarray(0, last + 1), y: y.subarray(0, last + 1) };
      if (!volume || [number, intensity, sizes, volume].some((a) => a.length !== CLASSES) || !(sizes[1] > sizes[0])) return { sizing, correlogram };
      const until = fittedUntil(b, end, arrays[3]);
      return { sizing: { ...sizing, ...(until && { until }) }, correlogram, sizes: { x: sizes, by: { intensity, volume, number } } };
    }
    return { sizing };
  }
  // 151 steps of frequency, of which a part is the distribution
  for (let at = 0; at + 4 < b.length; at++) {
    if (b[at] !== 151 || v.getUint32(at, true) !== 151) continue;
    const { arrays } = arraysAt(b, at);
    const [frequencies, y] = arrays;
    if (arrays.length < 2 || frequencies.length !== 151 || frequencies[0] !== 0 || !(frequencies[1] > 0)) continue;
    // before the frequencies stand the potentials and the mobilities, as many as there are counts behind them
    const n = y.length;
    const before = arraysAt(b, at - 2 * (4 + 4 * n));
    const x = before.arrays[0];
    if (n < 151 && x?.length === n && x[1] > x[0]) return { sizing, zetas: { x, y, unit: "counts" } };
  }
  return { sizing };
}

/** The last delay of the fit behind the mean size. The fit, its data and its delays are three arrays of one length, behind each other. */
function fittedUntil(b: Uint8Array, from: number, delays: Float32Array | undefined): number | undefined {
  if (!delays || delays.length < 3) return undefined;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const start = bytesOf(12, (w) => [0, 1, 2].forEach((i) => w.setFloat32(4 * i, delays[i], true)));
  let best: number | undefined;
  for (let at = find(b, start, from); at >= 4; at = find(b, start, at + 1)) {
    const n = v.getUint32(at - 4, true);
    if (n >= 3 && n < CHANNELS && at + 4 * n <= b.length) best = v.getFloat32(at + 4 * (n - 1), true);
  }
  return best;
}

const NANO = "Malvern Zetasizer Nano";

export async function readDts(bytes: Uint8Array, file: OpenFile, info: Info, source: string): Promise<Spectrum[] | Collection> {
  const streams = openCompound(bytes);
  const { rows, columns, texts } = await file.table(0, { maxRows: info.tables?.[0]?.row_count ?? 100000 });
  const version = (info.experiment?.instrument as { software_version?: string } | undefined)?.software_version;
  const recorded: Recorded = { instrument: NANO, ...(version && { software: `Zetasizer Software ${version}` }) };
  const list: Measurement[] = [];
  rows.forEach((row, r) => {
    const text = (c: string) => texts?.[c]?.[r] ?? (typeof row[columns.indexOf(c)] === "string" ? String(row[columns.indexOf(c)]) : undefined);
    const number = (c: string) => (typeof row[columns.indexOf(c)] === "number" ? (row[columns.indexOf(c)] as number) : undefined);
    const kind = text("kind");
    const n = number("record");
    const stream = streams.get(`REC${n}`);
    if ((kind !== "size" && kind !== "zeta") || !stream) return;
    const { sizing, ...curves } = readRecord(stream(), kind);
    const said: Sizing = { temperature: number("temperature"), ...(kind === "size" ? { mean: number("z_average"), pdi: number("pdi") } : { zeta: number("zeta_potential"), spread: number("zeta_deviation"), mobility: number("mobility"), conductivity: number("conductivity") }) };
    list.push({ name: text("sample_name")?.trim() || `Record ${n}`, detail: `record ${n}`, recorded, sizing: { ...sizing, ...known(said), ...(kind === "zeta" && { wavelength: undefined, angle: undefined }) }, ...curves });
  });
  return measured(list, source);
}

/* ---------- .zmes, the files of ZS Xplorer ---------- */

/** Numbers in a list are each kept in an object of their own: six bytes that say so, and a 64-bit number. */
const BOX = [6, 1, 1, 1, 2, 1];
function boxed(b: Uint8Array): Float64Array {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const is = (at: number) => at + 14 <= b.length && BOX.every((c, k) => b[at + k] === c);
  let at = 0;
  while (at < b.length && !is(at)) at++;
  const out: number[] = [];
  for (; is(at); at += 14) out.push(v.getFloat64(at + 6, true));
  return Float64Array.from(out);
}

export function readZmes(bytes: Uint8Array, source: string): Spectrum[] | Collection {
  const tables = openSqlite(bytes);
  const need = (name: string): Row[] => {
    const t = tables.get(name);
    if (!t) throw new ReadError("This database isn\u2019t a file of measurements of the Zetasizer (.zmes).");
    return t();
  };
  const types = new Map(need("RecordParameterTypes").map((r) => [r.Id, r]));
  const parents = new Map(need("RecordParameterTreeNodes").map((r) => [r.Id, { parent: r.ParentNodeId, name: String(types.get(r.ParameterTypeId)?.FriendlyName ?? "") }]));
  const wholePath = (id: unknown): string => {
    const out: string[] = [];
    for (let n = parents.get(id as number), i = 0; n && i < 20; n = parents.get(n.parent as number), i++) out.unshift(n.name);
    return out.join("/");
  };
  /** By record: where each value stands, and the value. */
  const records = new Map<unknown, Map<string, unknown>>();
  for (const r of need("RecordParameterData")) {
    const value = r.Data_Blob ?? r.Data_Double ?? r.Data_Single ?? r.Data_Text ?? r.Data_Int32 ?? r.Data_Int64 ?? r.Data_Boolean;
    if (value === null || value === undefined) continue;
    const mine = records.get(r.RecordId) ?? new Map<string, unknown>();
    const path = wholePath(r.ParameterTreeNodeId);
    if (!mine.has(path)) mine.set(path, value);
    records.set(r.RecordId, mine);
  }
  const list = [...records].map(([id, values]): Measurement => {
    // what the program could not classify is kept twice
    const paths = [...values.keys()].filter((p) => !/Unclassified/.test(p));
    const get = (end: RegExp) => values.get(paths.find((p) => end.test(p)) ?? "");
    const number = (end: RegExp) => {
      const v = get(end);
      return typeof v === "number" ? v : undefined;
    };
    const text = (end: RegExp) => {
      const v = get(end);
      return typeof v === "string" && v.trim() ? v.trim() : undefined;
    };
    const numbers = (end: RegExp) => {
      const v = get(end);
      return v instanceof Uint8Array ? boxed(v) : undefined;
    };
    const x = numbers(/Size Analysis Result\/Sizes$/);
    const [lag, g] = [numbers(/Size Analysis Result\/Times$/) ?? numbers(/Correlation Lag Times$/), numbers(/g2-1 correlation coefficients$/) ?? numbers(/Average Normalised Correlation Function$/)];
    const fitted = numbers(/Cumulants Result\/Fitted Times$/);
    const [repeat, of] = [number(/^[^/]*\/Repeat$/), number(/Number Of Repeats$/)];
    const serial = text(/^[^/]*\/Software Version$/);
    const name = text(/Sample Name$/) ?? `Record ${id}`;
    const by: Partial<Record<Weight, Numbers>> = {};
    const [intensity, volume, count] = [numbers(/Particle Size Intensity Distribution$/), numbers(/Particle Size Volume Distribution \(%\)$/), numbers(/Particle Size Number Distribution$/)];
    if (intensity) by.intensity = intensity;
    if (volume) by.volume = volume;
    if (count) by.number = count;
    return {
      name: of && of > 1 && repeat ? `${name} ${repeat}` : name,
      detail: `record ${id}`,
      recorded: { instrument: "Malvern Zetasizer [model]", ...(serial && { software: `ZS Xplorer ${serial}` }) },
      sizing: {
        mean: number(/Z-Average \(nm\)$/),
        pdi: number(/Polydispersity Index \(PI\)$/),
        temperature: number(/Actual Instrument Settings\/Temperature \(\u00b0C\)$/),
        viscosity: number(/Dispersant Viscosity \(cP\)$/),
        index: number(/Dispersant RI$/),
        liquid: text(/Dispersant Settings\/Name$/),
        material: text(/Material Settings\/Name$/),
        angle: number(/Detector Angle \(\u00b0\)$/),
        wavelength: number(/Laser Wavelength \(nm\)$/),
        until: fitted?.length ? fitted[fitted.length - 1] : undefined,
        zeta: number(/Zeta Potential \(mV\)$/),
      },
      ...(x && Object.keys(by).length && { sizes: { x, by } }),
      ...(lag && g && lag.length === g.length && { correlogram: { x: lag, y: g } }),
    };
  });
  return measured(list, source);
}

/* ---------- tables with a measurement in each row ---------- */

type Value = number | string | undefined;
const text = (v: Value): string => (v === undefined ? "" : String(v).trim());
const amount = (v: Value): number => (typeof v === "number" ? v : /^\s*[+-]?[\d.,]+(e[+-]?\d+)?\s*$/i.test(v ?? "") ? Number(v!.replace(",", ".")) : NaN);

/** Titles that the Zetasizer gives to single numbers, and what they are here. */
const TITLES: [RegExp, (typeof SIZING_NUMBERS)[number]][] = [
  [/^z-?ave(rage)?\b/i, "mean"],
  [/^(pdi|polydispersity index)\b(?!.*width)/i, "pdi"],
  [/^(t|temperature)\s*(\(|$)(?!.*(requested|set))/i, "temperature"],
  [/^(dispersant )?viscosity\b/i, "viscosity"],
  [/^dispersant ri\b/i, "index"],
  [/^scattering angle\b/i, "angle"],
  [/^(zp|zeta potential)\s*(\(|$)/i, "zeta"],
  [/^zeta deviation\b/i, "spread"],
  [/^mob(ility)?\s*(\(|$)/i, "mobility"],
  [/^cond(uctivity)?\s*(\(|$)/i, "conductivity"],
];
/** Curves are exported with a column for each point: "Sizes[1] (d.nm)", "Sizes[2] (d.nm)". */
const POINT = /^(.+?)\s*\[(\d+)\]/;

/** The measurements in a table exported from the program of the Zetasizer, or null where it is something else. */
export function exportedRows(grid: Grid): Measurement[] | null {
  // tables copied one after another into one file each begin with a row of titles
  const starts = titleRows(grid);
  if (starts.length < 2) return rowsOf(grid);
  const out: Measurement[] = [];
  starts.forEach((from, i) => {
    const later = rowsOf({ ...grid, columns: grid.columns.map((c) => c.slice(i ? from : 0, starts[i + 1])) }) ?? [];
    const open = [...out];
    for (const m of later) {
      // the curves of a measurement can be in another table than its mean size
      const at = open.findIndex((o) => o.name === m.name && !(o.sizes && m.sizes) && !(o.zetas && m.zetas) && !(o.correlogram && m.correlogram));
      const [had] = at < 0 ? [] : open.splice(at, 1);
      if (!had) out.push(m);
      else out[out.indexOf(had)] = { ...had, ...m, detail: had.detail, sizing: { ...had.sizing, ...Object.fromEntries(Object.entries(m.sizing).filter(([, v]) => (typeof v === "number" ? Number.isFinite(v) && v !== 0 : v))) } };
    }
  });
  return out.length ? out : null;
}

/** The rows in which the titles of a table stand. */
function titleRows(grid: Grid): number[] {
  const out = new Set<number>();
  for (const c of grid.columns) c.forEach((v, r) => typeof v === "string" && /^\s*sample name\s*$/i.test(v) && out.add(r));
  return [...out].sort((a, b) => a - b);
}

function rowsOf(grid: Grid): Measurement[] | null {
  const cols = grid.columns;
  const width = cols.length;
  let row = -1;
  for (let r = 0; r < 12 && row < 0; r++) {
    const heads = cols.map((c) => text(c[r]));
    if (heads.some((h) => /^sample name$/i.test(h)) && heads.some((h) => POINT.test(h) || /^(z-?ave(rage)?|zp|zeta potential|mob(ility)?)\s*(\(|$)/i.test(h))) row = r;
  }
  if (row < 0) return null;
  // in a workbook the units have a row of their own
  const below = cols.map((c) => text(c[row + 1]));
  const units = below.some((u) => /^(d\.nm|r\.nm|mV|\u00b0C|kcps|Percent)$/.test(u)) && !below.some((u) => /^(size|zeta)$/i.test(u));
  const heads = cols.map((c, i) => `${text(c[row])}${units && below[i] ? ` (${below[i]})` : ""}`);
  const at = (r: RegExp) => heads.findIndex((h) => r.test(h));
  const [name, record, liquid, material, version] = [at(/^sample name\b/i), at(/^record( number)?\s*$/i), at(/^dispersant name\b/i), at(/^material name\b/i), at(/^s\/w version\b/i)];
  const single = TITLES.flatMap(([r, key]) => {
    const c = at(r);
    return c < 0 ? [] : [{ c, key, by: /\br\.\s?nm/.test(heads[c]) ? 2 : 1 }];
  });
  const points = new Map<string, number[]>();
  heads.forEach((h, c) => {
    const m = POINT.exec(h);
    if (!m) return;
    const list = points.get(m[1].toLowerCase()) ?? [];
    list[Number(m[2]) - 1] = c;
    points.set(m[1].toLowerCase(), list);
  });
  const twice = [...points.get("sizes") ?? []].some((c) => /\br\.\s?nm/.test(heads[c] ?? "")) ? 2 : 1;
  const rows = Math.max(...cols.map((c) => c.length));
  const out: Measurement[] = [];
  for (let r = row + (units ? 2 : 1); r < rows; r++) {
    const cell = (c: number) => (c >= 0 && c < width ? cols[c][r] : undefined);
    const own = text(cell(name));
    if (!own) continue;
    const numbers = (what: string): number[] | undefined => {
      const v = points.get(what)?.map((c) => amount(cell(c)));
      return v?.some(Number.isFinite) ? v : undefined;
    };
    const sizing: Sizing = Object.fromEntries(single.map(({ c, key, by }) => [key, amount(cell(c)) * by]));
    // the Zetasizer writes 0 where a sample has no such value
    if (liquid >= 0) sizing.liquid = text(cell(liquid));
    if (material >= 0) sizing.material = text(cell(material));
    const x = numbers("sizes")?.map((v) => v * twice);
    const by: Partial<Record<Weight, Numbers>> = {};
    for (const [w, title] of [["intensity", "intensities"], ["volume", "volumes"], ["number", "numbers"]] as const) {
      const y = x && numbers(title);
      if (y) by[w] = y;
    }
    const [zx, zy] = [numbers("zeta potentials"), numbers("intensities") ?? numbers("zeta intensities") ?? numbers("total counts")];
    const [lag, g] = [numbers("correlation delay times"), numbers("correlation data")];
    const n = text(cell(record)) || String(out.length + 1);
    out.push({
      name: own,
      detail: `record ${n}`,
      recorded: { instrument: NANO, ...(version >= 0 && text(cell(version)) && { software: `Zetasizer Software ${text(cell(version))}` }) },
      sizing,
      ...(x && Object.keys(by).length && { sizes: { x, by } }),
      ...(zx && zy && !x && { zetas: { x: zx, y: zy, unit: "counts" as const } }),
      ...(lag && g && { correlogram: { x: lag, y: g } }),
    });
  }
  return out.some((m) => m.sizes || m.zetas || m.correlogram || Number.isFinite(m.sizing.mean ?? NaN) || Number.isFinite(m.sizing.zeta ?? NaN)) ? out : null;
}

/** A line of a text file as cells, where some can stand in quotes. */
export function cellsOf(line: string, by: string): string[] {
  if (!line.includes('"')) return line.split(by);
  const out: string[] = [];
  let [cell, quoted] = ["", false];
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') cell += line[++i];
      else quoted = !quoted;
    } else if (c === by && !quoted) {
      out.push(cell);
      cell = "";
    } else cell += c;
  }
  return [...out, cell];
}

/** A table that the Zetasizer exported as text, or null. */
export function readSizerText(all: string, source: string): Spectrum[] | Collection | null {
  const end = all.indexOf("\n");
  const top = all.slice(0, Math.min(end < 0 ? all.length : end, 200000));
  if (!/(^|[\t,;"])sample name/i.test(top)) return null;
  const by = ["\t", ";", ","].find((s) => top.split(s).length > 3);
  if (!by) return null;
  const lines = all.split(/\r\n|\n|\r/).filter((l) => l.trim()).map((l) => cellsOf(l, by));
  const width = Math.max(...lines.map((l) => l.length));
  const grid: Grid = { title: baseName(source), columns: Array.from({ length: width }, (_, c) => lines.map((l) => (l[c]?.trim() ? l[c] : undefined))) };
  const rows = exportedRows(grid);
  return rows && measured(rows, source);
}

/* ---------- workbooks of the Litesizer ---------- */

/** Where the detector of the Litesizer 500 stands, in degrees, and the wavelength of its laser in nm (Anton Paar). */
const ANGLES: Record<string, number> = { backscatter: 175, sidescatter: 90, forwardscatter: 15 };
const LITESIZER_LASER = 658;

/** A sheet on which Kalliope, the program of the Litesizer, wrote one measurement, or null. */
export function litesizerSheet(grid: Grid): Measurement | null {
  const [a, b, c, d] = grid.columns;
  if (!a || !b || !c) return null;
  const mode = a.slice(0, 12).findIndex((v) => /^measurement mode$/i.test(text(v)));
  if (mode < 0 || !a.slice(0, 40).some((v) => /^input parameters$/i.test(text(v)) || /^results$/i.test(text(v)))) return null;
  const named = a.slice(0, 12).findIndex((v) => /^measurement name$/i.test(text(v)));
  /** The value beside a title, in the unit that is wanted here. Titles come again in other parts, so the part can be given. */
  const row = (title: RegExp, part?: RegExp): number => {
    const from = part ? b.findIndex((v, i) => part.test(text(v)) && !text(c[i])) : 0;
    return from < 0 ? -1 : b.findIndex((v, i) => i >= from && title.test(text(v)));
  };
  const value = (title: RegExp, part?: RegExp): number | undefined => {
    const r = row(title, part);
    const v = r < 0 ? NaN : amount(c[r]);
    if (!Number.isFinite(v)) return undefined;
    const unit = text(d?.[r]);
    return /\bF$/.test(unit) ? ((v - 32) * 5) / 9 : unit === "K" ? v - 273.15 : unit === "Pa.s" ? v * 1000 : unit === "V" ? v * 1000 : unit === "\u00b5m" || unit === "\u03bcm" ? v * 1000 : v;
  };
  const words = (title: RegExp, part?: RegExp) => {
    const r = row(title, part);
    return r < 0 ? undefined : text(c[r]) || undefined;
  };
  // the curves stand beside each other, each under a few rows of titles
  const head = grid.columns.map((col) => col.slice(0, 12).map(text));
  const start = Math.max(...head.map((h) => h.findIndex((v) => /^\[?(nm|\u00b5m|\u03bcm|%|s|V|mV)\]?$/.test(v)))) + 1;
  const over = head.map((h, i) => (i < 5 ? "" : h.slice(0, start).filter(Boolean).join(" ")));
  const column = (title: RegExp) => {
    const at = over.findIndex((h) => title.test(h));
    return at < 0 ? undefined : { at, unit: over[at], v: Float64Array.from({ length: Math.max(0, grid.columns[at].length - start) }, (_, i) => amount(grid.columns[at][start + i])) };
  };
  const scaled = (q: { v: Float64Array; unit: string } | undefined, big: RegExp, by: number) => q && (big.test(q.unit) ? q.v.map((v) => v * by) : q.v);
  const particles = column(/particle (diameter|radius)/i);
  const twice = particles && /radius/i.test(particles.unit) ? 2 : 1;
  const x = scaled(particles, /\[[\u00b5\u03bc]m\]/, 1000)?.map((v) => v * twice);
  const by: Partial<Record<Weight, Numbers>> = {};
  for (const w of WEIGHTS) {
    const y = column(new RegExp(`^(?!.*undersize).*${w} weighted`, "i"));
    if (y) by[w] = y.v;
  }
  const [lag, g2] = [column(/delay time/i), column(/(^|\s)g2\b/i)];
  const [zx, zy] = [column(/^zeta potential distribution|^zeta potential\b/i), column(/relative frequency/i)];
  const where = (words(/^angle used$/i) ?? "").toLowerCase().replace(/\s/g, "");
  const diameter = value(/^hydrodynamic diameter$/i) ?? (value(/^hydrodynamic radius$/i) ?? NaN) * 2;
  const instrument = words(/^type$/i, /^instrument$/i);
  const version = words(/^software version$/i);
  return {
    name: text(b[named]) || grid.title,
    detail: grid.title,
    recorded: { instrument: instrument ? (/anton/i.test(instrument) ? instrument : `Anton Paar ${instrument}`) : "Anton Paar Litesizer", ...(version && { software: `Kalliope ${version}` }) },
    sizing: {
      mean: diameter,
      pdi: (value(/^polydispersity$/i) ?? NaN) / 100,
      temperature: value(/^target temperature$/i),
      viscosity: value(/^viscosity$/i, /^solvent$/i),
      index: value(/^refractive index$/i, /^solvent$/i),
      liquid: words(/^name$/i, /^solvent$/i),
      material: words(/^name$/i, /^material$/i),
      ...(x && { angle: ANGLES[where], wavelength: LITESIZER_LASER }),
      zeta: value(/^mean zeta potential$/i),
      mobility: value(/^electrophoretic mobility$/i),
      conductivity: value(/^conductivity$/i),
      model: words(/^approximation$/i),
    },
    ...(x && Object.keys(by).length && { sizes: { x, by } }),
    ...(lag && g2 && { correlogram: { x: lag.v.map((v) => v * 1e6), y: g2.v.map((v) => v - 1) } }),
    ...(zx && zy && { zetas: { x: scaled(zx, /(^|\s)\[?V\]?$/, 1000)!, y: zy.v, unit: "%" as const } }),
  };
}

/** Sheets of a workbook that came from one of these instruments, and what they offer. The others are left to the usual reader. */
export function sizerSets(grids: Grid[], source: string): { sets: OfferSet[]; taken: Set<Grid> } {
  const taken = new Set<Grid>();
  const list: Measurement[] = [];
  for (const g of grids) {
    const lite = litesizerSheet(g);
    const some = lite ? [lite] : exportedRows(g);
    if (!some) continue;
    list.push(...some);
    taken.add(g);
  }
  if (!list.length) return { sets: [], taken };
  const found = measured(list, source);
  if (!Array.isArray(found)) return { sets: found.sets, taken };
  return { sets: [{ kind: "part", title: "Measurements", about: "", offers: found.map((t) => ({ name: t.name, detail: t.kind === "acf" ? "correlogram" : t.kind === "zeta" ? "zeta potential" : `sizes by ${t.yUnit}`, points: t.x.length, ...(!t.hidden && { first: true }), read: () => ({ ...t, hidden: false }) })) }], taken };
}
