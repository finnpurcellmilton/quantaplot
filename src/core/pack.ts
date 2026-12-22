import type { Look, Pixels, Rect, Shot } from "./micrograph";
import type { Picture, Stretch } from "./microscopy";
import { SEARCH, type Particle } from "./particles";
import { ReadError } from "./types";

/* Micrographs in saved work. Their pixels are packed (deflate) and written in base64, as JSON holds only text. */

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

