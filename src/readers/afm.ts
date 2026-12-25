import { isHeight, type Layer, type Micrograph, type Shot } from "../core/micrograph";
import { ReadError } from "../core/types";
import { decode } from "./text";
import { fields, samplesOf, type Page } from "./tiff";

/*
 * Files of atomic force microscopes and other scanning probe microscopes: Bruker (Veeco, Digital Instruments) NanoScope,
 * Asylum Research, JPK, Nanosurf, Park Systems, NT-MDT, Nanonis, WSxM and Gwyddion. How they are laid out was learned from
 * public sample files, the documentation of Igor Pro and Gwyddion, and the readers of Gwyddion (https://gwyddion.net).
 * Every reader hands over heights in nm, with the top left of the picture first.
 */

/** One recorded channel as a file has it. */
interface Channel {
  name: string;
  /** Recorded on the way back. */
  back?: boolean;
  width: number;
  height: number;
  /** Row by row from the top left. */
  values: Float32Array;
  unit: string;
  /** Size of the whole scan in nm. */
  across?: number;
  down?: number;
}

const damaged = (what: string) => new ReadError(`This ${what} file is cut short or damaged.`);
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const latin = (b: Uint8Array): string => new TextDecoder("windows-1252").decode(b);
/** Text up to the first zero. */
const upToZero = (b: Uint8Array): string => latin(b.subarray(0, (b.indexOf(0) + b.length + 1) % (b.length + 1)));

const PREFIX: Record<string, number> = { f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, "\u00b5": 1e-6, "\u03bc": 1e-6, "~": 1e-6, m: 1e-3, c: 1e-2, k: 1e3, M: 1e6, G: 1e9 };
/** Units that can have a prefix. A lone "m" is metres. */
const PLAIN = ["log(Pa)", "N/m", "Hz", "Pa", "m", "V", "A", "N", "F", "W", "s", "\u00b0", "%", "K"];

/** What so much of a unit is in the plain unit: "nm" is 1e-9 of "m". */
export function plainUnit(text: string): { unit: string; by: number } {
  const t = text.trim().replace(/\\u00b5|\u00c2\u00b5/g, "\u00b5");
  if (/^(deg|degrees?|\u00b0|\u00c2\u00b0|\u00ba)$/i.test(t)) return { unit: "\u00b0", by: 1 };
  if (/^(\u00c5|\u00c3\u2026|A\u00b0|Ang(strom)?)$/i.test(t)) return { unit: "m", by: 1e-10 };
  if (/^(um|micron|microns)$/i.test(t)) return { unit: "m", by: 1e-6 };
  if (/^(arb|a\.?u\.?|arb\.? ?units?|none|LSB)?$/i.test(t)) return { unit: "", by: 1 };
  if (PLAIN.includes(t)) return { unit: t, by: 1 };
  const plain = PLAIN.find((p) => t.endsWith(p) && t.length === p.length + 1);
  const by = plain && PREFIX[t[0]];
  return by ? { unit: plain, by } : { unit: t, by: 1 };
}

/** Numbers of a size that people like, with the prefix that this takes. Lengths are always in nm. */
function inUnit(values: Float32Array, unit: string): { values: Float32Array; unit: string } {
  const { unit: plain, by } = plainUnit(unit);
  const scaled = (k: number) => (k === 1 ? values : values.map((v) => v * k));
  if (plain === "m") return { values: scaled(by * 1e9), unit: "nm" };
  if (plain === "") return { values, unit: "" };
  if (!["V", "A", "N", "Pa", "Hz", "N/m", "F", "W"].includes(plain)) return { values: scaled(by), unit: plain };
  let [low, high] = [Infinity, -Infinity];
  for (const v of values) [low, high] = [Math.min(low, v), Math.max(high, v)];
  const large = Math.max(Math.abs(low), Math.abs(high)) * by;
  const [prefix, size] = large > 0 ? ([["G", 1e9], ["M", 1e6], ["k", 1e3], ["", 1], ["m", 1e-3], ["\u03bc", 1e-6], ["n", 1e-9], ["p", 1e-12]] as const).find(([, s]) => large >= 0.9 * s) ?? (["f", 1e-15] as const) : (["", 1] as const);
  return { values: scaled(by / size), unit: prefix + plain };
}

/** Turn upside down, left to right, or both. */
export function turned(v: Float32Array, width: number, height: number, up: boolean, across = false): Float32Array {
  if (!up && !across) return v;
  const out = new Float32Array(v.length);
  for (let y = 0; y < height; y++) for (let x = 0, o = y * width, p = (up ? height - 1 - y : y) * width; x < width; x++) out[o + x] = v[p + (across ? width - 1 - x : x)];
  return out;
}

/** Values beyond this are no readings, but marks for missing ones or damage. */
const FAR = 1e28;

/** Leave out lines that were never recorded: all of one value, or none at all, at the top or the bottom. */
function recordedPart(c: Channel): Channel & { left: number } {
  const empty = (y: number) => {
    const o = y * c.width;
    const first = c.values[o];
    for (let x = 0; x < c.width; x++) if (Number.isFinite(c.values[o + x]) && c.values[o + x] !== first) return false;
    return true;
  };
  let [from, to] = [0, c.height];
  while (from < to && empty(from)) from++;
  while (to > from && empty(to - 1)) to--;
  // a channel that is the same everywhere is what it is
  if (to <= from) [from, to] = [0, c.height];
  const values = to - from < c.height ? c.values.slice(from * c.width, to * c.width) : c.values;
  // single readings that are missing take the value beside them
  let last = values.find((v) => Math.abs(v) < FAR) ?? 0;
  for (let i = 0; i < values.length; i++) if (Math.abs(values[i]) < FAR) last = values[i];
  else values[i] = last;
  return { ...c, values, height: to - from, down: c.down && (c.down * (to - from)) / c.height, left: c.height - (to - from) };
}

/** Square pixels: a scan with fewer lines than readings in a line gets lines in between, as long as that isn't more than `most` pixels. */
function squared(c: Channel, most: number): Channel & { pixel?: number } {
  const { across = 0, down = 0 } = c;
  const [px, py] = [across / c.width, down / c.height];
  // smaller than an atom by far, or wider than any scanner reaches: that is damage
  if (![px, py].every((v) => v > 1e-5 && v < 1e7)) return c;
  if (Math.abs(py / px - 1) < 0.005) return { ...c, pixel: px };
  const pixel = Math.min(px, py);
  let [width, height] = [Math.round(across / pixel), Math.round(down / pixel)];
  if (width * height > Math.max(most, c.width * c.height)) return { ...c, pixel: px };
  [width, height] = [Math.max(width, 1), Math.max(height, 1)];
  const values = new Float32Array(width * height);
  const from = (k: number, n: number, of: number): [number, number] => {
    const at = Math.min(Math.max(((k + 0.5) * of) / n - 0.5, 0), of - 1);
    const i = Math.min(Math.floor(at), Math.max(0, of - 2));
    return [i, at - i];
  };
  const columns = Array.from({ length: width }, (_, x) => from(x, width, c.width));
  for (let y = 0; y < height; y++) {
    const [j, t] = from(y, height, c.height);
    const [a, b] = [j * c.width, Math.min(j + 1, c.height - 1) * c.width];
    for (let x = 0; x < width; x++) {
      const [i, s] = columns[x];
      const k = Math.min(i + 1, c.width - 1);
      values[y * width + x] = (c.values[a + i] * (1 - s) + c.values[a + k] * s) * (1 - t) + (c.values[b + i] * (1 - s) + c.values[b + k] * s) * t;
    }
  }
  return { ...c, values, width, height, pixel };
}

const HEIGHT = /height|topo|z[ -]?sens|^z$|z-?axis|elevation/i;

/** One picture for the file, with the other channels beside it. Heights come first. */
function pictured(source: string, found: Channel[], shot: Shot, warnings: string[] = []): Micrograph {
  let left = 0;
  let lines = 0;
  const layers = found.map((c): Layer & { first: number } => {
    const part = recordedPart(c);
    if (part.left > left) [left, lines] = [part.left, c.height];
    const { values, unit } = inUnit(part.values, part.unit);
    const s = squared({ ...part, values }, 2 ** 25 / found.length);
    const twin = found.some((o) => o !== c && o.name === c.name && (o.back === true) !== (c.back === true));
    const same = found.filter((o) => o.name === c.name && (o.back === true) === (c.back === true));
    const channel = `${c.name || "Picture"}${same.length > 1 ? ` ${same.indexOf(c) + 1}` : ""}${c.back && twin ? ", backwards" : ""}`;
    const kind = unit === "nm" && HEIGHT.test(c.name) ? 0 : isHeight({ zUnit: unit, channel: c.name }) ? 1 : 2;
    return { channel, zUnit: unit, data: s.values, width: s.width, height: s.height, pixel: s.pixel, first: kind + (c.back && twin ? 0.5 : 0) };
  });
  if (!layers.length) throw new ReadError("There is no picture in this file.");
  const best = layers.reduce((a, b) => (b.first < a.first ? b : a));
  const others = layers.filter((l) => l !== best).map(({ first: _, ...l }) => l);
  if (left) warnings.push(`The scan was stopped early: ${lines - left} of ${lines} lines were recorded.`);
  return {
    name: source.replace(/\.[^.]+$/, ""),
    source,
    width: best.width,
    height: best.height,
    data: best.data,
    pixel: best.pixel,
    unit: "nm",
    scaleFrom: best.pixel ? "file" : undefined,
    recorded: { method: "AFM", ...shot },
    warnings,
    zUnit: best.zUnit,
    channel: best.channel,
    ...(others.length && { others }),
  };
}

const number = (s: string | undefined): number | undefined => {
  const v = s === undefined ? NaN : parseFloat(s);
  return Number.isFinite(v) ? v : undefined;
};
/** "15 nm" in nm. */
const lengthIn = (s: string | undefined, usual = "m"): number | undefined => {
  const m = /^\s*(-?[\d.]+(?:e[-+]?\d+)?)\s*(\S*)/i.exec(s ?? "");
  if (!m) return undefined;
  const { unit, by } = plainUnit(m[2] || usual);
  return unit === "m" ? Number(m[1]) * by * 1e9 : undefined;
};
const wayOf = (s: string | undefined): string | undefined => {
  if (!s) return undefined;
  if (/peak ?force|scanasyst/i.test(s)) return "PeakForce tapping mode";
  if (/tapping|^ac\b|\bac mode|dynamic|phase contrast|intermittent|semi-?contact|tmmode/i.test(s)) return "tapping mode";
  if (/non-?contact|^nc-?afm|^ncm/i.test(s)) return "non-contact mode";
  if (/contact|static force/i.test(s)) return "contact mode";
  return undefined;
};

/* ---------- Bruker NanoScope ---------- */

export const isNanoscope = (b: Uint8Array): boolean => /^\\\*(File|Force file) list/i.test(latin(b.subarray(0, 24)));

export function readNanoscope(b: Uint8Array, source: string): Micrograph {
  // the header is text, one setting a line, in parts that begin with a star
  const end = latin(b.subarray(0, Math.min(b.length, 600_000)));
  const head = end.slice(0, Math.max(0, end.search(/\\\*File list end/i)) || end.length);
  const parts: { title: string; get: Map<string, string> }[] = [];
  for (const line of head.split(/\r?\n/)) {
    if (line.startsWith("\\*")) parts.push({ title: line.slice(2).trim().toLowerCase(), get: new Map() });
    else if (line.startsWith("\\") && parts.length) {
      // names such as "@2:Z scale" have a colon of their own
      const m = /^\\(@(?:\d+:)?[^:]*|[^:]*):\s?(.*)$/.exec(line);
      const get = parts[parts.length - 1].get;
      if (m && !get.has(m[1].toLowerCase())) get.set(m[1].toLowerCase(), m[2].trim());
    }
  }
  const one = (title: RegExp, key: string) => parts.filter((p) => title.test(p.title)).map((p) => p.get.get(key)).find((v) => v !== undefined);
  const version = parseInt(one(/^(force )?file list/, "version") ?? "0", 16);
  const images = parts.filter((p) => p.title === "ciao image list" || p.title === "image list");
  if (!images.length) throw new ReadError(parts.some((p) => /force image list/.test(p.title)) ? "This file holds force curves and no picture. They can\u2019t be opened yet." : "There is no picture in this file.");
  const v = view(b);
  const soft = (name: string) => one(/scanner list|ciao scan list|equipment list|controller list/, `@${name.toLowerCase()}`);
  const channels = images.flatMap((p): Channel[] => {
    const get = (k: string) => p.get.get(k);
    const [offset, length] = [number(get("data offset")), number(get("data length"))];
    const [width, height] = [number(get("samps/line")), number(get("number of lines")) ?? number(one(/scan list/, "lines"))];
    const size = /^([\d.e+-]+)(?:\s+([\d.e+-]+))?\s*(\S+)/i.exec(get("scan size") ?? one(/scan list/, "scan size") ?? "");
    const label = /"([^"]*)"/.exec(get("@2:image data") ?? "")?.[1] ?? get("image data") ?? "";
    const scale = /^V\s*(?:\[([^\]]*)\])?\s*(?:\(.*\/LSB\))?\s*([-\d.e+]+)?\s*(.*)$/i.exec(get("@2:z scale") ?? "");
    if (offset === undefined || !length || !width || !height) return [];
    if (!scale) throw new ReadError("This file is from an old version of NanoScope whose heights can\u2019t be worked out here. Open it in Gwyddion (free) and save it as .gwy.");
    // since version 9.2 every value takes four bytes, also those of 16 bits
    const said = number(get("bytes/pixel")) ?? 2;
    const bytes = version >= 0x09200000 || length >= 4 * width * height ? 4 : said;
    if (offset + bytes * width * height > b.length) throw damaged("NanoScope");
    // the whole range of the converter, over all the steps that it has
    const range = number(scale[2]) ?? 0;
    const sens = scale[1] ? soft(scale[1]) : undefined;
    const worth = /^V\s+([-\d.e+]+)\s*(.*)$/i.exec(sens ?? "");
    const step = (range / 256 ** said) * (worth ? Number(worth[1]) : 1);
    const values = new Float32Array(width * height);
    for (let i = 0; i < values.length; i++) values[i] = step * (bytes === 4 ? v.getInt32(offset + 4 * i, true) : v.getInt16(offset + 2 * i, true));
    // "nm/V" times volts leaves nm
    const over = worth?.[2].trim().replace(/\/(log\()?[A-Za-z]+\)?$|\*Arb$/, "") ?? "";
    const unit = over || (/phase/i.test(label) || /phase/i.test(scale[1] ?? "") ? "\u00b0" : /^(log\()?arb/i.test(scale[3]) ? "" : scale[3].trim());
    const x = size && lengthIn(`${size[1]} ${size[3]}`);
    const aspect = /^([\d.]+):([\d.]+)/.exec(get("aspect ratio") ?? "");
    const y = size?.[2] && size[2] !== size[1] ? lengthIn(`${size[2]} ${size[3]}`) : x && aspect ? (x * Number(aspect[2])) / Number(aspect[1]) : x;
    // stored from the bottom up
    return [{ name: label, back: /retrace/i.test(get("line direction") ?? ""), width, height, values: turned(values, width, height, true), unit, across: x || undefined, down: y || undefined }];
  });
  const model = one(/equipment list/, "description")?.replace(/\s*NS\w+$/i, "") ?? one(/equipment list/, "microscope");
  const list = one(/ciao scan list/, "@microscopelist") ?? "";
  return pictured(source, channels, { instrument: model ? `Bruker ${model}` : undefined, mode: wayOf(/"([^"]*)"/.exec(list)?.[1] ?? list), rate: number(one(/ciao scan list/, "scan rate")) });
}

/* ---------- Igor Pro, for Asylum Research ---------- */

/** Version 5 of Igor's binary wave, in either order of bytes. */
export const isIbw = (b: Uint8Array): boolean => b.length > 384 && ((b[0] === 5 && b[1] === 0) || (b[0] === 0 && b[1] === 5)) && sumIsZero(b);

/** The first 384 bytes, taken as whole numbers of two bytes, add up to nothing. */
function sumIsZero(b: Uint8Array): boolean {
  const [v, little] = [view(b), b[0] === 5];
  let sum = 0;
  for (let i = 0; i < 384; i += 2) sum = (sum + v.getInt16(i, little)) & 0xffff;
  return sum === 0;
}

export function readIbw(b: Uint8Array, source: string): Micrograph {
  const [v, little] = [view(b), b[0] === 5];
  const i32 = (p: number) => v.getInt32(p, little);
  const f64 = (p: number) => v.getFloat64(p, little);
  const [formula, noteSize, unitsSize] = [i32(8), i32(12), i32(16)];
  const dimUnits = [0, 1, 2, 3].map((k) => i32(20 + 4 * k));
  const labels = [0, 1, 2, 3].map((k) => i32(36 + 4 * k));
  const wave = 64;
  const type = v.getUint16(wave + 16, little);
  const dims = [0, 1, 2, 3].map((k) => i32(wave + 68 + 4 * k));
  const step = [0, 1].map((k) => f64(wave + 84 + 8 * k));
  const units = [0, 1].map((k) => upToZero(b.subarray(wave + 152 + 4 * k, wave + 156 + 4 * k)));
  const own = upToZero(b.subarray(wave + 148, wave + 152));
  const [width, height, count] = [dims[0], dims[1], Math.max(1, dims[2])];
  const kind = ({ 2: [4, (p: number) => v.getFloat32(p, little)], 4: [8, f64], 8: [1, (p: number) => v.getInt8(p)], 16: [2, (p: number) => v.getInt16(p, little)], 32: [4, i32], 72: [1, (p: number) => v.getUint8(p)], 80: [2, (p: number) => v.getUint16(p, little)], 96: [4, (p: number) => v.getUint32(p, little)] } as Record<number, [number, (p: number) => number]>)[type];
  if (!(width > 1) || !(height > 1)) throw new ReadError("This Igor file holds a curve and no picture. In Igor, save it as text and open that.");
  if (!kind) throw new ReadError("This kind of Igor file can\u2019t be opened yet. In Igor, save it as text and open that.");
  const [size, get] = kind;
  const data = 384;
  const behind = data + size * dims.filter((d) => d > 0).reduce((a, d) => a * d, 1);
  if (behind > b.length) throw damaged("Igor");
  const note = decode(b.subarray(behind + formula, behind + formula + noteSize));
  const noted = (key: string) => new RegExp(`(?:^|[\\r\\n])${key}:\\s*([^\\r\\n]*)`).exec(note)?.[1].trim();
  // names of the layers, 32 bytes each, after the units and the names of rows and columns; the first is that of all
  const at = behind + formula + noteSize + unitsSize + dimUnits.reduce((a, c) => a + c, 0) + labels[0] + labels[1];
  const names = Array.from({ length: count }, (_, k) => ((k + 2) * 32 <= labels[2] ? upToZero(b.subarray(at + 32 * (k + 1), at + 32 * (k + 2))) : ""));
  const channels = names.map((label, k): Channel => {
    const values = new Float32Array(width * height);
    for (let i = 0, p = data + size * width * height * k; i < values.length; i++) values[i] = get(p + size * i);
    // a sensor that nobody calibrated gives volts, and not metres
    const plausible = values.every((q) => !(Math.abs(q) > 1e-3));
    // the maker's names say which way the tip went, and what was done to the picture since
    const name = label.replace(/Mod\d*$/, "");
    const plain = name.replace(/(Re)?[Tt]race$/, "");
    const across = plainUnit(units[0] || "m");
    return {
      name: plain.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^ZSensor$/i, "Z sensor") || (own === "m" ? "Height" : "Picture"),
      back: /Retrace$/i.test(name),
      width,
      height,
      values: turned(values, width, height, true),
      unit: unitOf(plain, own) === "m" && !plausible ? "V" : unitOf(plain, own),
      ...(across.unit === "m" && { across: Math.abs(step[0]) * width * across.by * 1e9, down: Math.abs(step[1]) * height * across.by * 1e9 }),
    };
  });
  const model = noted("MicroscopeModel");
  // 0 is contact and 1 is AC mode, as the maker calls tapping
  const said = noted("ImagingMode") ?? "";
  const way = wayOf(said) ?? { 0: "contact mode", 1: "tapping mode" }[/^\d$/.test(said.trim()) ? Number(said) : -1];
  return pictured(source, channels, { instrument: model || noted("ScanSize") ? ["Asylum Research", model].filter(Boolean).join(" ") : undefined, mode: way, rate: number(noted("ScanRate")) });
}

/** Asylum files hold plain units, and the name of a channel says which. */
function unitOf(name: string, own: string): string {
  if (/^(Height|ZSensor|Deflection|Amplitude|Amp|Lateral.*Height|UserHeight)/i.test(name)) return "m";
  if (/^Phase|Phas/i.test(name)) return "\u00b0";
  if (/^Current/i.test(name)) return "A";
  if (/^Freq/i.test(name)) return "Hz";
  if (/^(Q|Count|Dissipation)/i.test(name)) return "";
  if (/^(Potential|Nap.*Pot|UserIn|DAC|Lateral|Bias)/i.test(name)) return "V";
  return name ? "" : own;
}

/* ---------- JPK and Park, which use TIFF ---------- */

const PARK = 0x0e031301;

/** Pictures of the two makers that keep heights in TIFF, or null for any other TIFF. */
export async function readProbeTiff(b: Uint8Array, source: string): Promise<Micrograph | null> {
  let head: ReturnType<typeof fields>;
  try {
    head = fields(b);
    if (head.page.get(50432)?.numbers()[0] === PARK) return readPark(b, source, head.page);
    if (!head.page.has(0x8000) || !head.page.has(0x8042)) return null;
    head = fields(b, true);
  } catch (e) {
    if (e instanceof ReadError) throw e;
    return null;
  }
  return readJpk(b, source, head.all, head.little);
}

async function readJpk(b: Uint8Array, source: string, pages: Page[], little: boolean): Promise<Micrograph> {
  const text = (p: Page, tag: number) => p.get(tag)?.text().replace(/\0+$/, "") ?? "";
  const one = (p: Page, tag: number) => p.get(tag)?.numbers()[0];
  const [first] = pages;
  const [across, down] = [one(first, 0x8042), one(first, 0x8043)];
  const reflect = (one(first, 0x8045) ?? 0) !== 0;
  const channels: Channel[] = [];
  for (const p of pages.slice(1)) {
    const name = text(p, 0x8052) || text(p, 0x8050);
    const [starts, lengths] = [273, 279].map((tag) => p.get(tag)?.numbers() ?? []);
    if (starts.some((at, k) => at + (lengths[k] ?? 0) > b.length)) throw damaged("JPK");
    const { width, height, values, samples } = await samplesOf(b, p, little);
    if (samples !== 1) continue;
    // each way of giving the values has a name, and the file says which is meant to be used
    const count = Math.min(one(p, 0x8080) ?? 0, 100);
    const wanted = text(p, 0x8081);
    let slot = Array.from({ length: count }, (_, k) => 0x8090 + 0x30 * k).find((t) => text(p, t) === wanted);
    slot ??= 0x8090;
    const linear = text(p, slot + 0x13) === "LinearScaling";
    const [by, plus] = linear ? [one(p, slot + 0x14) ?? 1, one(p, slot + 0x15) ?? 0] : [1, 0];
    const out = Float32Array.from(values, (v) => v * by + plus);
    channels.push({ name: name.replace(/^Lock-In /, "").replace(/^./, (c) => c.toUpperCase()), back: (one(p, 0x8051) ?? 0) !== 0, width, height, values: turned(out, width, height, !reflect), unit: linear ? text(p, slot + 0x12) : "", across: across && across * 1e9, down: down && down * 1e9 });
  }
  const mode = text(first, 0x8030);
  return pictured(source, channels, { instrument: "JPK", mode: wayOf(mode.replace(/-/g, " ")) ?? (/force|qi/i.test(mode) || /\.jpk-qi/i.test(source) ? "quantitative imaging mode" : undefined), rate: one(first, 0x8049) });
}

/** The heights lie in fields of their own, beside a coloured picture of them. */
function readPark(b: Uint8Array, source: string, page: Page): Micrograph {
  const [version, data, header] = [page.get(50433)?.numbers()[0], page.get(50434), page.get(50435)];
  if (!data || !header || header.length < 356) throw damaged("Park");
  const v = view(b);
  const at = header.at;
  const wide = (p: number, n: number) => {
    let s = "";
    for (let i = 0; i < n; i++) {
      const c = v.getUint16(at + p + 2 * i, true);
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s.trim();
  };
  const whole = (p: number) => v.getInt32(at + p, true);
  const real = (p: number) => v.getFloat64(at + p, true);
  const [width, height] = [whole(100), whole(104)];
  const type = version === 0x01000002 && header.length >= 352 ? whole(348) : 0;
  const size = type === 0 ? 2 : 4;
  if (!(width > 0 && height > 0) || width * height * size > data.length) throw damaged("Park");
  const [gain, scale, plus] = [real(220), real(228) || 1, real(236)];
  const get = type === 0 ? (p: number) => v.getInt16(p, true) : type === 1 ? (p: number) => v.getInt32(p, true) : (p: number) => v.getFloat32(p, true);
  const values = new Float32Array(width * height);
  for (let i = 0; i < values.length; i++) values[i] = gain * (scale * get(data.at + size * i) + plus);
  const name = wide(4, 32).replace(/^Z Height$/i, "Height");
  return pictured(source, [{ name: name || "Height", back: whole(128) === 0, width, height, values: turned(values, width, height, true), unit: wide(244, 8) || "\u00b5m", across: Math.abs(real(140)) * 1000 || undefined, down: Math.abs(real(148)) * 1000 || undefined }], { instrument: "Park Systems", mode: wayOf(wide(68, 8).replace(/^NCM$/i, "non-contact").replace(/^(C-AFM|AFM)$/i, "contact")), rate: real(172) || undefined });
}

/* ---------- Nanosurf ---------- */

export const isNid = (b: Uint8Array): boolean => /^(\ufeff|\u00ef\u00bb\u00bf)?\s*\[DataSet\]/.test(latin(b.subarray(0, 40)));

export function readNid(b: Uint8Array, source: string): Micrograph {
  const mark = [0x23, 0x21];
  const at = b.findIndex((c, i) => c === mark[0] && b[i + 1] === mark[1] && b[i - 1] === 10);
  if (at < 0) throw damaged("Nanosurf");
  const head = decode(b.subarray(0, at));
  const parts = new Map<string, Map<string, string>>();
  let now: Map<string, string> | undefined;
  for (const line of head.split(/\r?\n/)) {
    const title = /^\s*\[(.+)\]\s*$/.exec(line)?.[1];
    if (title) parts.set(title, (now = new Map()));
    else if (now && line.includes("=")) now.set(line.slice(0, line.indexOf("=")).trim(), line.slice(line.indexOf("=") + 1).trim());
  }
  const set = parts.get("DataSet") ?? new Map<string, string>();
  const v = view(b);
  const channels: Channel[] = [];
  let p = at + 2;
  const many = (k: string) => Math.min(number(set.get(k)) ?? 0, 1000);
  for (let g = 0; g < many("GroupCount"); g++) for (let c = 0; c < many(`Gr${g}-Count`); c++) {
    const about = parts.get(set.get(`Gr${g}-Ch${c}`) ?? "");
    if (!about) continue;
    const get = (k: string) => about.get(k);
    const [width, height, bits] = [number(get("Points")) ?? 0, number(get("Lines")) ?? 0, number(get("SaveBits")) ?? 16];
    const from = p;
    p += (width * height * bits) / 8;
    // force curves and spectra are kept the same way
    if (!/scan/i.test(get("Frame") ?? "") || !(width > 1 && height > 1) || ![8, 16, 32].includes(bits)) continue;
    if (p > b.length) throw damaged("Nanosurf");
    const signed = !/unsigned/i.test(get("SaveSign") ?? "");
    const [low, range] = [number(get("Dim2Min")) ?? 0, number(get("Dim2Range")) ?? 1];
    const values = new Float32Array(width * height);
    for (let i = 0; i < values.length; i++) {
      const raw = bits === 32 ? (signed ? v.getInt32(from + 4 * i, true) : v.getUint32(from + 4 * i, true)) : bits === 16 ? (signed ? v.getInt16(from + 2 * i, true) : v.getUint16(from + 2 * i, true)) : signed ? v.getInt8(from + i) : v.getUint8(from + i);
      values[i] = low + range * (raw / 2 ** bits + (signed ? 0.5 : 0));
    }
    const name = (get("Dim2Name") || parts.get(set.get(`Gr0-Ch${c}`) ?? "")?.get("Dim2Name") || `Channel ${c}`).replace(/^Z-Axis$/, "Height").replace(/^Z-Axis Sensor$/i, "Height sensor");
    channels.push({ name, back: /back/i.test(get("Frame") ?? ""), width, height, values: turned(values, width, height, true), unit: get("Dim2Unit") ?? "", across: lengthIn(`${get("Dim0Range")} ${get("Dim0Unit")}`), down: lengthIn(`${get("Dim1Range")} ${get("Dim1Unit")}`) });
  }
  if (!channels.length) throw new ReadError("This Nanosurf file holds curves and no picture. They can\u2019t be opened yet.");
  const info = parts.get("DataSet-Info");
  const time = /^([\d.]+)\s*(m?)s/.exec(info?.get("Time/Line") ?? "");
  return pictured(source, channels, { instrument: "Nanosurf", mode: wayOf(info?.get("Op. mode")), rate: time ? 1 / (Number(time[1]) * (time[2] ? 1e-3 : 1)) : undefined });
}

/* ---------- Nanonis ---------- */

export const isSxm = (b: Uint8Array): boolean => latin(b.subarray(0, 17)) === ":NANONIS_VERSION:";

export function readSxm(b: Uint8Array, source: string): Micrograph {
  const at = b.findIndex((c, i) => c === 0x1a && b[i + 1] === 0x04);
  if (at < 0) throw damaged("Nanonis");
  const get = new Map<string, string[]>();
  let now: string[] = [];
  for (const line of decode(b.subarray(0, at)).split(/\r?\n/)) {
    const title = /^:(.+):$/.exec(line)?.[1];
    if (title) get.set(title, (now = []));
    else now.push(line);
  }
  const words = (k: string) => (get.get(k) ?? []).join(" ").trim().split(/\s+/);
  const [width, height] = words("SCAN_PIXELS").map(Number);
  const [across, down] = words("SCAN_RANGE").map((s) => Number(s) * 1e9);
  const up = words("SCAN_DIR")[0] === "up";
  if (!(width > 0 && height > 0)) throw damaged("Nanonis");
  const v = view(b);
  const channels: Channel[] = [];
  let p = at + 2;
  let short = false;
  const rows = (get.get("DATA_INFO") ?? []).slice(1).map((l) => l.trim().split("\t")).filter((c) => c.length >= 4);
  for (const [, name, unit, way] of rows) for (const back of way === "both" ? [false, true] : [way === "backward"]) {
    if (p + 4 * width * height > b.length) {
      short = true;
      break;
    }
    const values = new Float32Array(width * height);
    for (let i = 0; i < values.length; i++) values[i] = v.getFloat32(p + 4 * i, false);
    p += values.length * 4;
    channels.push({ name: name.replace(/_/g, " ").replace(/^Z$/, "Height"), back, width, height, values: turned(values, width, height, up, back), unit, across, down });
  }
  if (!channels.length) throw damaged("Nanonis");
  // the feedback goes by the current in a tunnelling microscope, and by a frequency or an amplitude in an AFM
  const by = (get.get("Z-CONTROLLER") ?? []).join(" ");
  const time = Number(words("SCAN_TIME")[0]);
  return pictured(source, channels, { method: /current/i.test(by) && !/phase|freq|ampl/i.test(by) ? "STM" : "AFM", instrument: "Nanonis", rate: time > 0 ? 1 / (2 * time) : undefined }, short ? ["The file ends early, so some of its channels are missing."] : []);
}

/* ---------- WSxM ---------- */

export const isWsxm = (b: Uint8Array): boolean => /^WSxM file copyright/i.test(latin(b.subarray(0, 24)));

export function readWsxm(b: Uint8Array, source: string): Micrograph {
  const head = latin(b.subarray(0, 60_000));
  const start = number(/Image header size:\s*(\d+)/.exec(head)?.[1]);
  const text = head.slice(0, start);
  if (!/SxM Image file/i.test(text) || !start) throw new ReadError("This WSxM file holds curves and no picture. They can\u2019t be opened yet.");
  const get = (k: string) => new RegExp(`(?:^|\\n)\\s*${k}:[ \\t]*([^\\r\\n]*)`).exec(text)?.[1].trim();
  const [width, height] = [number(get("Number of columns")) ?? 0, number(get("Number of rows")) ?? 0];
  const type = get("Image Data Type") ?? "short";
  const v = view(b);
  const [size, one] = ({ double: [8, (p: number) => v.getFloat64(p, true)], float: [4, (p: number) => v.getFloat32(p, true)], integer: [4, (p: number) => v.getInt32(p, true)], short: [2, (p: number) => v.getInt16(p, true)] } as Record<string, [number, (p: number) => number]>)[type] ?? [2, (p: number) => v.getInt16(p, true)];
  if (!(width > 0 && height > 0) || start + size * width * height > b.length) throw damaged("WSxM");
  const raw = Float64Array.from({ length: width * height }, (_, i) => one(start + size * i));
  let [low, high] = [Infinity, -Infinity];
  for (const q of raw) [low, high] = [Math.min(low, q), Math.max(high, q)];
  // the header gives the height between the lowest and the highest point
  const span = /^([-\d.e+]+)\s*(.*)$/i.exec(get("Z Amplitude") ?? "");
  const by = span && high > low ? Number(span[1]) / (high - low) : 1;
  const values = Float32Array.from(raw, (q) => (q - low) * by);
  return pictured(source, [{ name: (get("Acquisition channel") ?? "Topography").replace(/^Topography$/, "Height"), width, height, values: turned(values, width, height, true, true), unit: span?.[2] || "nm", across: lengthIn(get("X Amplitude"), "nm"), down: lengthIn(get("Y Amplitude"), "nm") ?? lengthIn(get("X Amplitude"), "nm") }], { method: get("Head type") === "STM" ? "STM" : "AFM", mode: undefined, rate: number(get("X-Frequency")) });
}

/* ---------- NT-MDT ---------- */

export const isMdt = (b: Uint8Array): boolean => b[0] === 0x01 && b[1] === 0xb0 && b[2] === 0x93 && b[3] === 0xff;

const MDT_UNITS: Record<number, string> = { [-5]: "m", [-4]: "cm", [-3]: "mm", [-2]: "\u00b5m", [-1]: "nm", 0: "\u00c5", 1: "nA", 2: "V", 4: "kHz", 5: "\u00b0", 6: "%", 7: "\u00b0C", 8: "V", 9: "s", 10: "ms", 20: "A", 21: "mA", 22: "\u00b5A", 23: "nA", 24: "pA", 25: "V", 26: "mV", 27: "\u00b5V", 28: "nV", 30: "N", 31: "mN", 32: "\u00b5N", 33: "nN", 34: "pN" };
const cyrillic = (b: Uint8Array): string => new TextDecoder("windows-1251").decode(b).replace(/\0+$/, "").trim();

export function readMdt(b: Uint8Array, source: string): Micrograph {
  const v = view(b);
  const u16 = (p: number) => v.getUint16(p, true);
  const u32 = (p: number) => v.getUint32(p, true);
  const channels: Channel[] = [];
  let curves = 0;
  try {
    const last = u16(12);
    for (let k = 0, at = 33; k <= last && at + 22 <= b.length; k++, at += u32(at)) {
      const [size, type, vars] = [u32(at), u16(at + 4), u16(at + 20)];
      if (size < 22) break;
      const frame = b.subarray(at, at + size);
      if (type === 0) channels.push(...scanned(frame, vars));
      else if (type === 106) channels.push(...measured(frame));
      else if (type === 1 || type === 190 || type === 201) curves++;
    }
  } catch (e) {
    if (!channels.length) throw e instanceof ReadError ? e : damaged("NT-MDT");
  }
  if (!channels.length) throw new ReadError(curves ? "This NT-MDT file holds curves and no picture. They can\u2019t be opened yet." : "There is no picture in this file.");
  return pictured(source, channels, { instrument: "NT-MDT" });
}

const tidyTitle = (t: string): { name: string; back?: boolean } => ({ name: t.replace(/^\d+[FB]:\s*/, "").replace(/^\{(.*)\}$/, "$1"), ...(/^\d+B:/.test(t) && { back: true }) });

/** A frame with whole numbers of two bytes. */
function scanned(f: Uint8Array, vars: number): Channel[] {
  const v = view(f);
  const axis = (p: number) => ({ from: v.getFloat32(p, true), step: v.getFloat32(p + 4, true), unit: MDT_UNITS[v.getInt16(p + 8, true)] ?? "" });
  const [x, y, z] = [22, 32, 42].map(axis);
  let p = 22 + vars;
  const [width, height, dots] = [v.getUint16(p + 2, true), v.getUint16(p + 4, true), v.getUint16(p + 6, true)];
  p += 8 + (dots ? 14 + 16 * dots : 0);
  if (!(width > 1 && height > 1) || p + 2 * width * height > f.length) return [];
  const values = Float32Array.from({ length: width * height }, (_, i) => z.from + (z.step || 1) * v.getInt16(p + 2 * i, true));
  p += 2 * width * height;
  const named = p + 4 <= f.length ? v.getUint32(p, true) : 0;
  const title = named && p + 4 + named <= f.length ? cyrillic(f.subarray(p + 4, p + 4 + named)) : "";
  return [{ ...tidyTitle(title || (z.unit === "nm" || z.unit === "\u00c5" ? "Height" : "Signal")), width, height, values: turned(values, width, height, true), unit: z.unit, across: lengthIn(`${Math.abs(x.step) * width} ${x.unit}`), down: lengthIn(`${Math.abs(y.step) * height} ${y.unit}`) }];
}

/** The newer kind of frame, in which every axis describes itself. */
function measured(f: Uint8Array): Channel[] {
  const v = view(f);
  const u32 = (p: number) => v.getUint32(p, true);
  const top = 22;
  const [headSize, nameSize, noteSize, viewSize, specSize, sourceSize, varSize] = [u32(top), u32(top + 44), u32(top + 48), u32(top + 52), u32(top + 56), u32(top + 60), u32(top + 64)];
  void varSize;
  let p = top + headSize;
  const title = cyrillic(f.subarray(p, p + nameSize));
  p += nameSize + noteSize + specSize + viewSize + sourceSize + 4;
  const structure = u32(p);
  const s = p + 4;
  const [dims, kinds] = [u32(s + 12), u32(s + 16)];
  p = s + structure;
  if (dims !== 2 || kinds < 1) return [];
  const axes = Array.from({ length: dims + kinds }, () => {
    const [total, own] = [u32(p), u32(p + 4)];
    const q = p + 8;
    const [nameLen, noteLen, unitLen] = [u32(q), u32(q + 4), u32(q + 8)];
    const a = { from: v.getFloat64(q + 36, true), step: v.getFloat64(q + 44, true), low: Number(v.getBigUint64(q + 52, true)), high: Number(v.getBigUint64(q + 60, true)), type: v.getInt32(q + 68, true), name: cyrillic(f.subarray(q + own, q + own + nameLen)), unit: cyrillic(f.subarray(q + own + nameLen + noteLen, q + own + nameLen + noteLen + unitLen)) };
    p += total;
    return a;
  });
  const [x, y, z] = axes;
  const [width, height] = [x.high - x.low + 1, y.high - y.low + 1];
  const kind = ({ [-1]: [1, (q: number) => v.getInt8(q)], 1: [1, (q: number) => v.getUint8(q)], [-2]: [2, (q: number) => v.getInt16(q, true)], 2: [2, (q: number) => v.getUint16(q, true)], [-4]: [4, (q: number) => v.getInt32(q, true)], 4: [4, (q: number) => v.getUint32(q, true)], [-8]: [8, (q: number) => Number(v.getBigInt64(q, true))], 8: [8, (q: number) => Number(v.getBigUint64(q, true))], [-5892]: [4, (q: number) => v.getFloat32(q, true)], [-13320]: [8, (q: number) => v.getFloat64(q, true)] } as Record<number, [number, (q: number) => number]>)[z.type];
  if (!kind || kinds > 1 || !(width > 1 && height > 1) || width * height > 2 ** 26 || p + kind[0] * width * height > f.length) return [];
  const values = Float32Array.from({ length: width * height }, (_, i) => z.from + (z.step || 1) * kind[1](p + kind[0] * i));
  return [{ ...tidyTitle(title || z.name || "Signal"), width, height, values: turned(values, width, height, true), unit: z.unit, across: lengthIn(`${Math.abs(x.step) * width} ${x.unit}`), down: lengthIn(`${Math.abs(y.step) * height} ${y.unit}`) }];
}

/* ---------- Gwyddion ---------- */

export const isGwy = (b: Uint8Array): boolean => ["GWYP", "GWYO"].includes(latin(b.subarray(0, 4)));

type Thing = number | string | Uint8Array | Box | undefined;
interface Box {
  kind: string;
  has: Map<string, Thing>;
}

export function readGwy(b: Uint8Array, source: string): Micrograph {
  if (latin(b.subarray(0, 4)) === "GWYO") throw new ReadError("This is a Gwyddion file of the first version. Open it in Gwyddion and save it again.");
  const v = view(b);
  const text = (p: number): [string, number] => {
    const end = b.indexOf(0, p);
    if (end < 0) throw damaged("Gwyddion");
    return [new TextDecoder().decode(b.subarray(p, end)), end + 1];
  };
  /** An object: its name, how long it is, and then its parts, each with a name and a letter for its type. */
  const box = (p: number, deep = 0): [Box, number] => {
    const [kind, q] = text(p);
    const end = q + 4 + v.getUint32(q, true);
    if (end > b.length || deep > 12) throw damaged("Gwyddion");
    const has = new Map<string, Thing>();
    let at = q + 4;
    while (at < end) {
      const [name, next] = text(at);
      const type = String.fromCharCode(b[next]);
      at = next + 1;
      const width = { b: 1, c: 1, i: 4, q: 8, d: 8 }[type.toLowerCase()];
      if (type === "s") {
        const [s, after] = text(at);
        has.set(name, s);
        at = after;
      } else if (type === "o") {
        const [o, after] = box(at, deep + 1);
        has.set(name, o);
        at = after;
      } else if (type === "S" || type === "O") {
        const n = v.getUint32(at, true);
        at += 4;
        for (let i = 0; i < n; i++) at = type === "S" ? text(at)[1] : box(at, deep + 1)[1];
      } else if (!width) throw damaged("Gwyddion");
      else if (type === type.toLowerCase()) {
        has.set(name, type === "d" ? v.getFloat64(at, true) : type === "i" ? v.getInt32(at, true) : type === "q" ? Number(v.getBigInt64(at, true)) : b[at]);
        at += width;
      } else {
        const n = v.getUint32(at, true) * width;
        has.set(name, b.subarray(at + 4, at + 4 + n));
        at += 4 + n;
      }
    }
    return [{ kind, has }, end];
  };
  let all: Box;
  try {
    [all] = box(4);
  } catch (e) {
    throw e instanceof ReadError ? e : damaged("Gwyddion");
  }
  const channels: Channel[] = [];
  for (const [key, thing] of all.has) {
    const id = /^\/(\d+)\/data$/.exec(key)?.[1];
    if (id === undefined || typeof thing !== "object" || thing instanceof Uint8Array || thing.kind !== "GwyDataField") continue;
    const get = (k: string) => thing.has.get(k);
    const [width, height, data] = [Number(get("xres")), Number(get("yres")), get("data")];
    if (!(width > 0 && height > 0) || !(data instanceof Uint8Array) || data.length < 8 * width * height) continue;
    const d = view(data);
    const unit = (k: string) => {
      const u = get(k);
      const s = typeof u === "object" && !(u instanceof Uint8Array) ? u.has.get("unitstr") : undefined;
      return typeof s === "string" ? s : "";
    };
    const title = all.has.get(`/${id}/data/title`);
    const flat = plainUnit(unit("si_unit_xy") || "m").unit === "m";
    channels.push({ name: typeof title === "string" ? title.trim() : `Picture ${Number(id) + 1}`, width, height, values: Float32Array.from({ length: width * height }, (_, i) => d.getFloat64(8 * i, true)), unit: unit("si_unit_z"), ...(flat && { across: Number(get("xreal")) * 1e9, down: Number(get("yreal")) * 1e9 }) });
  }
  if (!channels.length) throw new ReadError("There is no picture in this Gwyddion file.");
  return pictured(source, channels, {});
}

/** Gwyddion's simple format: a few lines of text, and then the numbers. */
export const isGsf = (b: Uint8Array): boolean => latin(b.subarray(0, 26)) === "Gwyddion Simple Field 1.0\n";

export function readGsf(b: Uint8Array, source: string): Micrograph {
  const end = b.indexOf(0);
  if (end < 0) throw damaged("GSF");
  const text = new TextDecoder().decode(b.subarray(0, end));
  const get = (k: string) => new RegExp(`(?:^|\\n)\\s*${k}\\s*=\\s*([^\\n]*)`).exec(text)?.[1].trim();
  const [width, height] = [number(get("XRes")) ?? 0, number(get("YRes")) ?? 0];
  const start = end + (4 - (end % 4));
  if (!(width > 0 && height > 0) || start + 4 * width * height > b.length) throw damaged("GSF");
  const v = view(b);
  const flat = plainUnit(get("XYUnits") ?? "m").unit === "m";
  return pictured(source, [{ name: get("Title") || "Height", width, height, values: Float32Array.from({ length: width * height }, (_, i) => v.getFloat32(start + 4 * i, true)), unit: get("ZUnits") ?? "", ...(flat && { across: (number(get("XReal")) ?? 0) * 1e9 || undefined, down: (number(get("YReal")) ?? 0) * 1e9 || undefined }) }], {});
}

/* ---------- all of them ---------- */

const READERS: [is: (b: Uint8Array) => boolean, read: (b: Uint8Array, source: string) => Micrograph][] = [
  [isNanoscope, readNanoscope],
  [isIbw, readIbw],
  [isNid, readNid],
  [isSxm, readSxm],
  [isWsxm, readWsxm],
  [isMdt, readMdt],
  [isGwy, readGwy],
  [isGsf, readGsf],
];

/** A picture from a scanning probe microscope, or null when the file is something else. */
export function readProbe(b: Uint8Array, source: string): Micrograph | null {
  const reader = READERS.find(([is]) => is(b));
  if (reader) return reader[1](b, source);
  if (b[0] === 0x89 && latin(b.subarray(1, 4)) === "HDF" && /\.(nhf|h5-jpk|ardf|h5)$/i.test(source)) throw new ReadError("This is a file in HDF5, which can\u2019t be opened here. Save the picture as .gwy with Gwyddion (free), and open that.");
  return null;
}
