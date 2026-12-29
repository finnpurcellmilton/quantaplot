import type { Layer, Look, Pixels, Rect, Shot } from "./micrograph";
import { relevel, type Picture, type Stretch } from "./microscopy";
import { asNmr, develop, otherHalf, startWith, type Fid, type Made, type Nmr, type NmrHow } from "./nmr";
import { between, done, isObject, num, packed, positive, squeeze, text, unpacked, unsqueeze, type Raw } from "./packing";
import { packDosy, packPlane, unpackDosy, unpackPlane, type PackedDosy, type PackedPlane } from "./packplane";
import { SEARCH, type Finding, type Left, type Particle } from "./particles";
import { developDosy, firstRow } from "./dosy";
import { developPlane, skyline } from "./plane";
import { SCALE_NAMES } from "./scales";
import type { Levelling } from "./surface";
import type { Trace } from "./trace";
import { ReadError } from "./types";

/* Micrographs and NMR signals in saved work, with their numbers packed. */

const TYPES = { u8: Uint8Array, i16: Int16Array, u16: Uint16Array, f32: Float32Array } as const;
type TypeName = keyof typeof TYPES;

export interface PackedPicture extends Omit<Picture, "data" | "color" | "raw" | "ground" | "others"> {
  /** Little-endian numbers, row by row, packed with zlib. */
  pixels: { type: TypeName; zlib: string };
  /** Red, green, blue and opacity. */
  colors?: string;
  /** What a scanning probe recorded besides, such as the phase. */
  others?: PackedLayer[];
}

/** Its numbers have four bytes each. */
type PackedLayer = Omit<Layer, "data"> & { zlib: string };

const bytesOf = (a: Pixels | Uint8ClampedArray): Uint8Array<ArrayBuffer> => new Uint8Array(a.buffer as ArrayBuffer, a.byteOffset, a.byteLength);

export async function packPicture({ data: seen, color, raw, ground: _g, others, ...rest }: Picture): Promise<PackedPicture> {
  // heights are kept as they were recorded, and levelled again when the work is opened
  const data = raw ?? seen;
  const pack = async (a: Pixels | Uint8ClampedArray) => {
    const text = done.get(a) ?? (await squeeze(bytesOf(a)));
    done.set(a, text);
    return text;
  };
  const layers: PackedLayer[] = [];
  for (const { data: own, ...l } of others ?? []) layers.push({ ...l, zlib: await pack(own) });
  const type: TypeName = data instanceof Float32Array ? "f32" : data instanceof Uint16Array ? "u16" : data instanceof Int16Array ? "i16" : "u8";
  return { ...rest, pixels: { type, zlib: await pack(data) }, ...(color && { colors: await pack(color) }), ...(layers.length && { others: layers }) };
}

const damaged = (name: string) => new ReadError(`The picture ${name ? `${name} ` : ""}is damaged in this saved work and can't be shown.`);

export async function unpackPicture({ pixels, colors, others, ...about }: PackedPicture): Promise<Picture> {
  const n = about.width * about.height;
  const layers: Layer[] = [];
  let lost = 0;
  for (const { zlib, ...l } of others ?? []) {
    try {
      const bytes = await unsqueeze(zlib);
      if (bytes.length !== l.width * l.height * 4) throw new Error("too short");
      layers.push({ ...l, data: new Float32Array(bytes.buffer) });
    } catch {
      lost++;
    }
  }
  const rest = { ...about, ...(layers.length && { others: layers }), ...(lost && { warnings: [...about.warnings, "Another channel of this picture is damaged in the saved work, and was left out."] }) };
  const unpack = async (s: string) => {
    try {
      return await unsqueeze(s);
    } catch {
      throw damaged(rest.name);
    }
  };
  const bytes = await unpack(pixels.zlib);
  const Type = TYPES[pixels.type];
  if (bytes.length !== n * Type.BYTES_PER_ELEMENT) throw damaged(rest.name);
  const data: Pixels = new Type(bytes.buffer);
  if (!colors) {
    const p: Picture = { ...rest, data };
    if (p.level) relevel(p, p.level);
    return p;
  }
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
export type PackedTrace = Omit<Trace, "nmr" | "plane" | "dosy"> & { nmr?: PackedNmr; plane?: PackedPlane; dosy?: PackedDosy };

export async function packSpectrum(t: Trace): Promise<PackedTrace> {
  const { nmr, plane, dosy, ...others } = t;
  if (plane) return { ...others, plane: await packPlane(plane) };
  if (dosy) return { ...others, dosy: await packDosy(dosy) };
  if (!nmr) return others;
  const { fid, made, ...rest } = nmr;
  return {
    ...others,
    nmr: {
      ...rest,
      ...(fid && { fid: { points: fid.re.length, width: fid.width, centre: fid.centre, delay: fid.delay, zlib: await packed(fid.re, fid.im) } }),
      ...(made && { made: { points: made.x.length, first: made.x[0], last: made.x[made.x.length - 1], both: made.im !== undefined, zlib: await packed(made.y, ...(made.im ? [made.im] : [])) } }),
    },
  };
}

/** The spectrum is worked out again from the signal. Where that is damaged, the numbers beside it are what there is. */
export async function unpackSpectrum(t: PackedTrace): Promise<Trace> {
  const { nmr, plane, dosy, ...rest } = t;
  if (plane || dosy) {
    try {
      if (plane) {
        const full = await unpackPlane(plane);
        return { ...rest, ...skyline(developPlane(full).sheet, "x"), plane: full };
      }
      const full = await unpackDosy(dosy!);
      const rows = developDosy(full);
      return { ...rest, x: rows.x, y: firstRow(full, rows), dosy: full };
    } catch {
      // what is left is the line along the lower axis
      const plain = asNmr(t.x, t.y, plane ? { nucleus: plane.nuclei[0], mhz: plane.mhz[0], solvent: plane.solvent } : { nucleus: dosy!.nucleus, mhz: dosy!.mhz, solvent: dosy!.solvent });
      return { ...rest, x: plain.made!.x, y: plain.made!.y, nmr: plain, warnings: [...t.warnings, "The recorded signals in this saved work are damaged, so only an outline of the spectrum is left."] };
    }
  }
  if (!nmr) return rest as Trace;
  const numbers = async (zlib: string, points: number, times: number): Promise<Float64Array[]> => (await unpacked(zlib, points, times)).map((l) => Float64Array.from(l));
  try {
    const { fid: f, made: m, ...about } = nmr;
    let [fid, made]: [Fid | undefined, Made | undefined] = [undefined, undefined];
    if (f) {
      const [re, im] = await numbers(f.zlib, f.points, 2);
      fid = { re, im, width: f.width, centre: f.centre, delay: f.delay };
    }
    if (m) {
      const [y, im] = await numbers(m.zlib, m.points, m.both ? 2 : 1);
      made = { x: Float64Array.from({ length: m.points }, (_, i) => m.first + ((m.last - m.first) * i) / (m.points - 1)), y, ...(im && { im: otherHalf(y, im) }) };
      // up to 0.34 that half was kept upside down, so a phase that was set with it turned the other way
      const { phase } = about.how;
      if (made.im !== im && phase && about.how.from === "file") about.how = { ...about.how, phase: { ...phase, zero: -phase.zero, first: -phase.first } };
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
    method: (["TEM", "STEM", "SEM", "AFM", "STM"] as const).find((m) => m === v.method),
    instrument: text(v.instrument) || undefined,
    voltage: positive(v.voltage),
    magnification: positive(v.magnification),
    detector: text(v.detector) || undefined,
    exposure: positive(v.exposure),
    ...(text(v.mode) && { mode: text(v.mode) }),
    ...(positive(v.rate) && { rate: positive(v.rate) }),
    simulated: v.simulated === true || undefined,
  };
}

function lookFrom(v: Raw): Look {
  const [black, white] = [num(v.black) ?? 0, num(v.white) ?? 255];
  return { black, white: white === black ? black + 1 : white, gamma: Math.min(Math.max(positive(v.gamma) ?? 1, 0.1), 10), invert: v.invert === true, ...(SCALE_NAMES.includes(v.colors as never) && { colors: v.colors as Look["colors"] }) };
}

function levelFrom(v: unknown): Levelling | undefined {
  if (!isObject(v)) return undefined;
  const flat = objects(v.flat).flatMap((r) => rectFrom(r) ?? []);
  return { surface: (["none", "plane", "bow", "wave"] as const).find((s) => s === v.surface) ?? "none", lines: (["none", "match", "level", "slope", "bow"] as const).find((s) => s === v.lines) ?? "none", ...(flat.length && { flat }) };
}

function layersFrom(v: unknown): PackedLayer[] | undefined {
  const all = objects(v).flatMap((l): PackedLayer[] => {
    const [width, height] = [positive(l.width), positive(l.height)];
    if (!width || !height || !Number.isInteger(width) || !Number.isInteger(height) || width * height > 2 ** 28 || !text(l.zlib)) return [];
    return [{ channel: text(l.channel), zUnit: text(l.zUnit), width, height, ...(positive(l.pixel) && { pixel: positive(l.pixel) }), zlib: text(l.zlib) }];
  });
  return all.length ? all : undefined;
}

/** What a search left out. Files from before 0.33 only have how many there were, so those have no place. */
function foundIn(f: Raw): Omit<Finding, "particles"> {
  const why = ["cut", "clump", "small", "large", "faint"] as const;
  const edge = isObject(f.edge) ? f.edge : {};
  const many = (n: unknown, w: Left["why"]): Left[] => Array.from({ length: Math.min(1e5, Math.max(0, Math.round(num(n) ?? 0))) }, () => ({ x: 0, y: 0, size: 0, why: w }));
  return {
    left: Array.isArray(f.left)
      ? objects(f.left).flatMap((q) => {
          const reason = why.find((w) => w === q.why);
          return reason && num(q.x) !== undefined && num(q.y) !== undefined && num(q.size) !== undefined ? [{ x: q.x as number, y: q.y as number, size: q.size as number, why: reason }] : [];
        })
      : [...many(f.cut, "cut"), ...many(f.clumps, "clump")],
    typical: num(f.typical) ?? 0,
    grain: num(f.grain) ?? 0,
    edge: { ratio: num(edge.ratio) ?? 1, power: num(edge.power) ?? 0, blur: num(edge.blur) ?? 0, off: num(edge.off) ?? 0, doubt: num(edge.doubt) ?? 0 },
    ...(f.singly === true && { singly: true }),
    ...(positive(f.mended) && { mended: positive(f.mended) }),
  };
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
    found: found ? foundIn(found) : undefined,
    lines: objects(p.lines).flatMap(stretch),
    profile: line && { ...line, wide: Math.max(1, num((p.profile as Raw).wide) ?? 1) },
    square: rectFrom(p.square),
    centre: point(p.centre),
    centreBy: p.centreBy === "hand" || p.centreBy === "found" || p.centreBy === "glow" ? p.centreBy : undefined,
    spots: objects(p.spots).flatMap((s) => (num(s.kx) !== undefined && num(s.ky) !== undefined ? [{ kx: s.kx as number, ky: s.ky as number }] : [])),
    rings: Array.isArray(p.rings) ? p.rings.filter((k) => positive(k) !== undefined) : undefined,
    ...(typeof p.zUnit === "string" && { zUnit: p.zUnit, channel: text(p.channel) || undefined, level: levelFrom(p.level) }),
    area: rectFrom(p.area),
    pixels: { type, zlib: text(pixels.zlib) },
    colors: text(p.colors) || undefined,
    others: layersFrom(p.others),
  };
}

