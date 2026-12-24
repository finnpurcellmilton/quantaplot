import type { Look, Pixels, Rect, Shot } from "./micrograph";
import type { Picture, Stretch } from "./microscopy";
import { asNmr, develop, startWith, type Fid, type Made, type Nmr, type NmrHow } from "./nmr";
import { SEARCH, type Particle } from "./particles";
import type { Trace } from "./trace";
import { ReadError } from "./types";

/* Micrographs and NMR signals in saved work. Their numbers are packed (deflate) and written in base64, as JSON holds only text. */

const TYPES = { u8: Uint8Array, i16: Int16Array, u16: Uint16Array, f32: Float32Array } as const;
type TypeName = keyof typeof TYPES;

export interface PackedPicture extends Omit<Picture, "data" | "color"> {
  /** Little-endian numbers, row by row, packed with zlib. */
  pixels: { type: TypeName; zlib: string };
  /** Red, green, blue and opacity. */
  colors?: string;
}

async function through(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

function toBase64(b: Uint8Array): string {
  const parts: string[] = [];
  // a multiple of three bytes, so that the pieces can be joined
  for (let i = 0; i < b.length; i += 24573) parts.push(btoa(String.fromCharCode(...b.subarray(i, i + 24573))));
  return parts.join("");
}

function fromBase64(s: string): Uint8Array<ArrayBuffer> {
  const text = atob(s);
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out;
}

const bytesOf = (a: Pixels | Uint8ClampedArray): Uint8Array<ArrayBuffer> => new Uint8Array(a.buffer as ArrayBuffer, a.byteOffset, a.byteLength);

/** The pixels never change, so they are packed only the first time that the work is saved. */
const done = new WeakMap<object, string>();

export async function packPicture({ data, color, ...rest }: Picture): Promise<PackedPicture> {
  const type: TypeName = data instanceof Float32Array ? "f32" : data instanceof Uint16Array ? "u16" : data instanceof Int16Array ? "i16" : "u8";
  const pack = async (a: Pixels | Uint8ClampedArray) => {
    const text = done.get(a) ?? toBase64(await through(bytesOf(a), new CompressionStream("deflate")));
    done.set(a, text);
    return text;
  };
  return { ...rest, pixels: { type, zlib: await pack(data) }, ...(color && { colors: await pack(color) }) };
}

const damaged = (name: string) => new ReadError(`The picture ${name || "in this saved work"} is damaged.`);

export async function unpackPicture({ pixels, colors, ...rest }: PackedPicture): Promise<Picture> {
  const n = rest.width * rest.height;
  const unpack = async (s: string) => {
    try {
      return await through(fromBase64(s), new DecompressionStream("deflate"));
    } catch {
      throw damaged(rest.name);
    }
  };
  const bytes = await unpack(pixels.zlib);
  const Type = TYPES[pixels.type];
  if (bytes.length !== n * Type.BYTES_PER_ELEMENT) throw damaged(rest.name);
  const data: Pixels = new Type(bytes.buffer);
  if (!colors) return { ...rest, data };
  const c = await unpack(colors);
  if (c.length !== 4 * n) throw damaged(rest.name);
  return { ...rest, data, color: new Uint8ClampedArray(c.buffer) };
}

/* ---------- NMR ---------- */

/** The recorded signal, and the spectrum that was in the file, as numbers of four bytes packed with zlib. */
export interface PackedNmr extends Omit<Nmr, "fid" | "made"> {
  fid?: { points: number; width: number; centre: number; delay: number; /** The real parts, and then the imaginary ones. */ zlib: string };
  made?: { points: number; first: number; last: number; /** Whether the imaginary parts follow the real ones. */ both: boolean; zlib: string };
}
export type PackedTrace = Omit<Trace, "nmr"> & { nmr?: PackedNmr };

async function packNumbers(...lists: Float64Array[]): Promise<string> {
  const key = lists[0];
  const had = done.get(key);
  if (had) return had;
  const all = new Float32Array(lists.reduce((n, l) => n + l.length, 0));
  lists.reduce((at, l) => (all.set(l, at), at + l.length), 0);
  const text = toBase64(await through(new Uint8Array(all.buffer), new CompressionStream("deflate")));
  done.set(key, text);
  return text;
}

export async function packSpectrum(t: Trace): Promise<PackedTrace> {
  if (!t.nmr) return t as PackedTrace;
  const { fid, made, ...rest } = t.nmr;
  return {
    ...t,
    nmr: {
      ...rest,
      ...(fid && { fid: { points: fid.re.length, width: fid.width, centre: fid.centre, delay: fid.delay, zlib: await packNumbers(fid.re, fid.im) } }),
      ...(made && { made: { points: made.x.length, first: made.x[0], last: made.x[made.x.length - 1], both: made.im !== undefined, zlib: await packNumbers(made.y, ...(made.im ? [made.im] : [])) } }),
    },
  };
}

/** The spectrum is worked out again from the signal. Where that is damaged, the numbers beside it are what there is. */
export async function unpackSpectrum(t: PackedTrace): Promise<Trace> {
  const { nmr, ...rest } = t;
  if (!nmr) return rest as Trace;
  const numbers = async (zlib: string, points: number, times: number): Promise<Float64Array[]> => {
    const bytes = await through(fromBase64(zlib), new DecompressionStream("deflate"));
    if (bytes.length !== 4 * points * times) throw new Error("too short");
    const all = new Float32Array(bytes.buffer);
    return Array.from({ length: times }, (_, k) => Float64Array.from(all.subarray(k * points, (k + 1) * points)));
  };
  try {
    const { fid: f, made: m, ...about } = nmr;
    let [fid, made]: [Fid | undefined, Made | undefined] = [undefined, undefined];
    if (f) {
      const [re, im] = await numbers(f.zlib, f.points, 2);
      fid = { re, im, width: f.width, centre: f.centre, delay: f.delay };
    }
    if (m) {
      const [y, im] = await numbers(m.zlib, m.points, m.both ? 2 : 1);
      made = { x: Float64Array.from({ length: m.points }, (_, i) => m.first + ((m.last - m.first) * i) / (m.points - 1)), y, ...(im && { im }) };
    }
    if (!fid && !made) throw new Error("nothing there");
    const full: Nmr = { ...about, ...(fid && { fid }), ...(made && { made }) };
    const { x, y } = develop(full);
    return { ...rest, x, y, nmr: full };
  } catch {
    const plain = asNmr(t.x, t.y, { nucleus: nmr.nucleus, mhz: nmr.mhz, solvent: nmr.solvent });
    return { ...rest, x: plain.made!.x, y: plain.made!.y, nmr: plain, warnings: [...t.warnings, "The recorded signal in this saved work is damaged, so only the spectrum is left."] };
  }
}

const between = (v: unknown, lo: number, hi: number, other: number): number => (num(v) === undefined ? other : Math.min(hi, Math.max(lo, v as number)));

/** Check an NMR spectrum from a saved file, which somebody may have edited. */
export function nmrOf(n: unknown): PackedNmr | undefined {
  if (!isObject(n) || !/^\d{1,3}[A-Z][a-z]?$/.test(text(n.nucleus))) return undefined;
  const nucleus = text(n.nucleus);
  const [f, m] = [n.fid, n.made].map((q) => (isObject(q) && Number.isInteger(q.points) && (q.points as number) > 15 && (q.points as number) <= 2 ** 24 && text(q.zlib) ? q : undefined));
  const fid = f && positive(f.width) ? { points: f.points as number, width: f.width as number, centre: num(f.centre) ?? 0, delay: between(f.delay, 0, 1000, 0), zlib: text(f.zlib) } : undefined;
  const made = m && num(m.first) !== undefined && num(m.last)! > num(m.first)! ? { points: m.points as number, first: m.first as number, last: m.last as number, both: m.both === true, zlib: text(m.zlib) } : undefined;
  if (!fid && !made) return undefined;
  const h = isObject(n.how) ? n.how : {};
  const p = isObject(h.phase) ? h.phase : undefined;
  const usual = startWith({ nucleus });
  const how: NmrHow = {
    from: h.from === "signal" && fid ? "signal" : made ? "file" : "signal",
    broaden: between(h.broaden, 0, 1000, usual.broaden),
    fill: Math.round(between(h.fill, 0, 3, 1)),
    ...(p && num(p.pivot) !== undefined && { phase: { zero: between(p.zero, -3600, 3600, 0), first: between(p.first, -36000, 36000, 0), pivot: p.pivot as number } }),
    flat: h.flat === true,
    moved: num(h.moved) ?? 0,
    ...(text(h.by) && { by: text(h.by) }),
    ...(h.mirror === true && { mirror: true }),
  };
  return { nucleus, mhz: between(n.mhz, 0, 5000, 0), ...(n.guessed === true && { guessed: true }), ...(text(n.solvent) && { solvent: text(n.solvent) }), ...(n.both === true && { both: true }), ...(fid && { fid }), ...(made && { made }), how };
}

/* ---------- micrographs ---------- */

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const positive = (v: unknown): number | undefined => (num(v)! > 0 ? num(v) : undefined);
const point = (v: unknown): [number, number] | undefined => (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) ? [v[0], v[1]] : undefined);
const objects = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter(isObject) : []);
const stretch = (v: Raw): Stretch[] => {
  const [a, b] = [point(v.a), point(v.b)];
  return a && b ? [{ a, b }] : [];
};
export const rectFrom = (v: unknown): Rect | undefined => {
  if (!isObject(v)) return undefined;
  const [x, y, width, height] = [num(v.x), num(v.y), positive(v.width), positive(v.height)];
  return x === undefined || y === undefined || !width || !height ? undefined : { x, y, width, height };
};

function particleFrom(p: Raw): Particle[] {
  const [x, y, area, size, long, short] = [num(p.x), num(p.y), positive(p.area), positive(p.size), positive(p.long), positive(p.short)];
  if (x === undefined || y === undefined || !area || !size || !long || !short || !Array.isArray(p.outline) || p.outline.length % 2 || !p.outline.every(Number.isFinite)) return [];
  return [{ x, y, area, size, long, short, round: num(p.round) ?? 1, full: num(p.full) ?? 1, outline: p.outline as number[], ...(p.byHand === true && { byHand: true }) }];
}

function shotFrom(v: unknown): Shot {
  if (!isObject(v)) return {};
  return {
    method: (["TEM", "STEM", "SEM"] as const).find((m) => m === v.method),
    instrument: text(v.instrument) || undefined,
    voltage: positive(v.voltage),
    magnification: positive(v.magnification),
    detector: text(v.detector) || undefined,
    exposure: positive(v.exposure),
    simulated: v.simulated === true || undefined,
  };
}

function lookFrom(v: Raw): Look {
  const [black, white] = [num(v.black) ?? 0, num(v.white) ?? 255];
  return { black, white: white === black ? black + 1 : white, gamma: Math.min(Math.max(positive(v.gamma) ?? 1, 0.1), 10), invert: v.invert === true };
}

/** Check a picture from a saved file, which somebody may have edited. */
export function pictureOf(p: Raw, i: number): PackedPicture {
  const [width, height] = [positive(p.width), positive(p.height)];
  const pixels = isObject(p.pixels) ? p.pixels : {};
  const type = (Object.keys(TYPES) as TypeName[]).find((t) => t === pixels.type);
  if (!width || !height || !Number.isInteger(width) || !Number.isInteger(height) || width * height > 2 ** 28 || !type || !text(pixels.zlib)) throw damaged(text(p.name));
  const search = isObject(p.search) ? p.search : {};
  const found = isObject(p.found) ? p.found : null;
  const line = isObject(p.profile) ? stretch(p.profile)[0] : undefined;
  const { dark: _, ...usual } = SEARCH;
  return {
    id: Number.isInteger(p.id) ? (p.id as number) : i + 1,
    name: text(p.name),
    source: text(p.source),
    width,
    height,
    pixel: positive(p.pixel),
    unit: p.unit === "1/nm" ? "1/nm" : "nm",
    scaleFrom: (["file", "typed", "drawn"] as const).find((s) => s === p.scaleFrom),
    recorded: shotFrom(p.recorded),
    warnings: Array.isArray(p.warnings) ? p.warnings.filter((w) => typeof w === "string") : [],
    look: lookFrom(isObject(p.look) ? p.look : {}),
    patternLook: isObject(p.patternLook) ? lookFrom(p.patternLook) : undefined,
    search: {
      eager: Math.min(1, Math.max(-1, num(search.eager) ?? usual.eager)),
      split: search.split !== false,
      noClumps: search.noClumps !== false,
      least: positive(search.least),
      most: positive(search.most),
      dark: typeof search.dark === "boolean" ? search.dark : undefined,
      shape: search.shape === "round" || search.shape === "flat" ? search.shape : undefined,
    },
    particles: objects(p.particles).flatMap(particleFrom),
    found: found ? { cut: num(found.cut) ?? 0, clumps: num(found.clumps) ?? 0, outside: num(found.outside) ?? 0, typical: num(found.typical) ?? 0, grain: num(found.grain) ?? 0, edge: { ratio: 1, power: 0, blur: 0, off: 0, doubt: (isObject(found.edge) && num(found.edge.doubt)) || 0 } } : undefined,
    lines: objects(p.lines).flatMap(stretch),
    profile: line && { ...line, wide: Math.max(1, num((p.profile as Raw).wide) ?? 1) },
    square: rectFrom(p.square),
    centre: point(p.centre),
    centreBy: p.centreBy === "hand" ? "hand" : p.centreBy === "found" ? "found" : undefined,
    spots: objects(p.spots).flatMap((s) => (num(s.kx) !== undefined && num(s.ky) !== undefined ? [{ kx: s.kx as number, ky: s.ky as number }] : [])),
    rings: Array.isArray(p.rings) ? p.rings.filter((k) => positive(k) !== undefined) : undefined,
    pixels: { type, zlib: text(pixels.zlib) },
    colors: text(p.colors) || undefined,
  };
}

