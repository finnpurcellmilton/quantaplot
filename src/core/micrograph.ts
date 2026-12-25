import { colourAt, type ScaleName } from "./scales.ts";

/** A picture from a microscope, with the size of its pixels. */

export type Pixels = Uint8Array | Uint8ClampedArray | Int16Array | Uint16Array | Float32Array;

/** "nm" for a picture, "1/nm" for a diffraction pattern. */
export type ScaleUnit = "nm" | "1/nm";

export interface Micrograph {
  name: string;
  /** The file it came from. */
  source: string;
  width: number;
  height: number;
  /** Brightness, row by row from the top left. */
  data: Pixels;
  /** The colours of a coloured picture, four bytes a pixel. */
  color?: Uint8ClampedArray;
  /** Side of a pixel. Left out when nobody knows it. */
  pixel?: number;
  unit: ScaleUnit;
  /** Where the scale comes from. */
  scaleFrom?: "file" | "typed" | "drawn";
  recorded: Shot;
  warnings: string[];
  /** The unit of the values, when they are measured and not just brightness: "nm" for the heights of an AFM. */
  zUnit?: string;
  /** What was recorded, such as "Height" or "Phase". */
  channel?: string;
  /** What else was recorded in the same scan. */
  others?: Layer[];
}

/** One of the things that a scanning probe microscope records at once. */
export interface Layer extends Pick<Micrograph, "width" | "height" | "pixel"> {
  channel: string;
  zUnit: string;
  data: Float32Array;
}

/** Heights, and not a phase or how far the tip swings. Readers turn every length into nm. */
export const isHeight = (m: Pick<Micrograph, "zUnit" | "channel">): boolean => m.zUnit === "nm" && !/ampl|defl|error|deform|indent/i.test(m.channel ?? "");

/** How a picture was taken, as far as its file says. */
export interface Shot {
  method?: "TEM" | "STEM" | "SEM" | "AFM" | "STM";
  /** Maker and model. */
  instrument?: string;
  /** Accelerating voltage in kV. */
  voltage?: number;
  magnification?: number;
  detector?: string;
  /** In seconds. */
  exposure?: number;
  /** How the tip was led, such as "tapping mode", for an AFM. */
  mode?: string;
  /** Lines a second, for an AFM. */
  rate?: number;
  /** Made up by this program, for trying it out. */
  simulated?: boolean;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Keep whole numbers in half the space when they fit, and drop what isn't a number. */
export function compact(data: ArrayLike<number>): Pixels {
  if (data instanceof Uint8Array || data instanceof Uint8ClampedArray || data instanceof Int16Array || data instanceof Uint16Array) return data;
  let [lo, hi, whole, holes] = [Infinity, -Infinity, true, false];
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (!Number.isFinite(v)) holes = true;
    else {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
      if (whole && v !== Math.round(v)) whole = false;
    }
  }
  if (whole && !holes && lo >= 0 && hi <= 65535) return Uint16Array.from(data);
  if (whole && !holes && lo >= -32768 && hi <= 32767) return Int16Array.from(data);
  const out = data instanceof Float32Array ? data : Float32Array.from(data);
  if (holes) for (let i = 0; i < out.length; i++) if (!Number.isFinite(out[i])) out[i] = Number.isFinite(lo) ? lo : 0;
  return out;
}

/** The brightness of a coloured picture, or null when it has no colour in it. */
export function greyOf(rgba: Uint8ClampedArray): { grey: Uint8Array; colored: boolean } {
  const grey = new Uint8Array(rgba.length / 4);
  let colored = false;
  for (let i = 0, k = 0; k < grey.length; i += 4, k++) {
    const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]];
    if (!colored && (Math.abs(r - g) > 6 || Math.abs(g - b) > 6)) colored = true;
    grey[k] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }
  return { grey, colored };
}

/** Values that so many percent of the pixels lie under. Looks at 200,000 pixels at most. */
export function percentiles(data: Pixels, shares: number[], within?: { width: number; rect: Rect }): number[] {
  const seen: number[] = [];
  if (within) {
    const { width, rect } = within;
    const [x0, y0, x1, y1] = [Math.max(0, Math.floor(rect.x)), Math.max(0, Math.floor(rect.y)), Math.min(width, Math.ceil(rect.x + rect.width)), Math.min(data.length / width, Math.ceil(rect.y + rect.height))];
    const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 200_000)));
    for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) seen.push(data[y * width + x]);
  } else {
    const step = Math.max(1, Math.floor(data.length / 200_000));
    // an uneven step doesn't fall on the same columns in every row
    for (let i = 0; i < data.length; i += step % 2 ? step : step + 1) seen.push(data[i]);
  }
  const sorted = Float64Array.from(seen).sort();
  return shares.map((s) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((s / 100) * (sorted.length - 1))))] ?? 0);
}

/** How the brightness of a picture is shown. It changes nothing that is measured. */
export interface Look {
  /** Values shown as black and as white. */
  black: number;
  white: number;
  /** 1 leaves the greys in proportion. */
  gamma: number;
  invert: boolean;
  /** Colours in place of greys. */
  colors?: ScaleName;
}

/** Black and white points that leave out one pixel in 300 at either end. */
export function autoLook(m: Pick<Micrograph, "data" | "width">, rect?: Rect): Look {
  const [black, white] = percentiles(m.data, [0.3, 99.7], rect && { width: m.width, rect });
  return { black, white: white > black ? white : black + 1, gamma: 1, invert: false };
}

/** Round spans for a colour bar. */
const SPANS = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/** Colours for measured values: from about the lowest to about the highest, over a round number. */
export function heightLook(m: Pick<Micrograph, "data" | "width" | "zUnit" | "channel">, rect?: Rect): Look {
  const [low, high] = percentiles(m.data, [0.1, 99.8], rect && { width: m.width, rect });
  const need = Math.max(high - low, 1e-6);
  const e = 10 ** Math.floor(Math.log10(need));
  const span = SPANS.find((s) => s * e >= need * 0.995)! * e;
  // what is left over goes to the bright end, but the ground at zero keeps its colour in every picture of a kind
  const step = e / 10;
  return { black: Number((Math.floor(low / step + 0.02) * step).toPrecision(6)), white: Number((Math.floor(low / step + 0.02) * step + span).toPrecision(6)), gamma: 1, invert: false, colors: isHeight(m) ? "gold" : "grey" };
}

/**
 * The part `rect` of a picture as `width` × `height` pixels of RGBA. Where the picture has more pixels than that, each
 * new one is the mean of those it covers, because skipping pixels would turn lattice fringes into false patterns.
 */
export function develop(m: Pick<Micrograph, "data" | "width" | "height" | "color">, rect: Rect, width: number, height: number, look: Look): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(4 * width * height);
  if (m.color) {
    for (let c = 0; c < 3; c++) {
      const color = m.color;
      const flat = resample((i) => color[4 * i + c], m.width, m.height, rect, width, height);
      for (let k = 0; k < flat.length; k++) out[4 * k + c] = look.invert ? 255 - flat[k] : flat[k];
    }
    for (let k = 0; k < width * height; k++) out[4 * k + 3] = 255;
    return out;
  }
  return tone(resampled(m, rect, width, height), look, out);
}

export const resampled = (m: Pick<Micrograph, "data" | "width" | "height">, rect: Rect, width: number, height: number): Float32Array => resample((i) => m.data[i], m.width, m.height, rect, width, height, m.data);

/** Red, green and blue for a share of the way from the lowest colour to the highest. */
export function shadeAt(look: Pick<Look, "gamma" | "invert" | "colors">, share: number): [number, number, number] {
  const t = Math.min(Math.max(share, 0), 1) ** (1 / look.gamma);
  const v = look.invert ? 1 - t : t;
  if (!look.colors || look.colors === "grey") return [Math.round(255 * v), Math.round(255 * v), Math.round(255 * v)];
  const hex = colourAt(look.colors, v);
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

/** Turn values into greys or colours. */
export function tone(values: ArrayLike<number>, look: Look, out = new Uint8ClampedArray(4 * values.length)): Uint8ClampedArray<ArrayBuffer> {
  const span = look.white - look.black || 1;
  const steps = new Uint8Array(3 * 1025);
  for (let i = 0; i <= 1024; i++) {
    const c = shadeAt(look, i / 1024);
    for (let j = 0; j < 3; j++) steps[3 * i + j] = c[j];
  }
  for (let k = 0; k < values.length; k++) {
    const t = (values[k] - look.black) / span;
    const at = 3 * (t <= 0 ? 0 : t >= 1 ? 1024 : Math.round(t * 1024));
    out[4 * k] = steps[at];
    out[4 * k + 1] = steps[at + 1];
    out[4 * k + 2] = steps[at + 2];
    out[4 * k + 3] = 255;
  }
  return out as Uint8ClampedArray<ArrayBuffer>;
}

/** For each new pixel along one side: the first old pixel it covers, and how much of each. */
function covers(from: number, length: number, count: number, limit: number): { first: Int32Array; shares: Float32Array; per: number } {
  const step = length / count;
  const per = step <= 1 ? 2 : Math.ceil(step) + 1;
  const first = new Int32Array(count);
  const shares = new Float32Array(count * per);
  for (let k = 0; k < count; k++) {
    const inside = (i: number) => Math.min(Math.max(i, 0), limit - 1);
    if (step <= 1) {
      // enlarged: in between the two nearest
      const at = from + (k + 0.5) * step - 0.5;
      const i = Math.floor(at);
      const t = at - i;
      first[k] = inside(i);
      if (inside(i) === inside(i + 1)) shares[k * per] = 1;
      else [shares[k * per], shares[k * per + 1]] = [1 - t, t];
      continue;
    }
    const [a, b] = [Math.max(0, from + k * step), Math.min(limit, from + (k + 1) * step)];
    first[k] = inside(Math.floor(a));
    let sum = 0;
    for (let j = 0; j < per; j++) {
      const i = first[k] + j;
      const share = Math.max(0, Math.min(b, i + 1) - Math.max(a, i));
      shares[k * per + j] = share;
      sum += share;
    }
    if (sum > 0) for (let j = 0; j < per; j++) shares[k * per + j] /= sum;
    else shares[k * per] = 1;
  }
  return { first, shares, per };
}

function resample(at: (i: number) => number, W: number, H: number, rect: Rect, width: number, height: number, direct?: Pixels): Float32Array {
  const cx = covers(rect.x, rect.width, width, W);
  const cy = covers(rect.y, rect.height, height, H);
  const out = new Float32Array(width * height);
  const row = new Float32Array(width);
  // rows of the old picture that two new rows share are worked out once
  let [doneAt, before] = [-1, row];
  const line = (y: number): Float32Array => {
    if (y === doneAt) return before;
    const r = new Float32Array(width);
    const base = y * W;
    for (let k = 0; k < width; k++) {
      let v = 0;
      const [f, p] = [base + cx.first[k], k * cx.per];
      for (let j = 0; j < cx.per; j++) {
        const s = cx.shares[p + j];
        if (s) v += s * (direct ? direct[f + j] : at(f + j));
      }
      r[k] = v;
    }
    [doneAt, before] = [y, r];
    return r;
  };
  for (let q = 0; q < height; q++) {
    const o = q * width;
    for (let j = 0; j < cy.per; j++) {
      const s = cy.shares[q * cy.per + j];
      if (!s) continue;
      const r = line(cy.first[q] + j);
      for (let k = 0; k < width; k++) out[o + k] += s * r[k];
    }
  }
  return out;
}

/** Blur with a bell curve that is `sigma` pixels wide, one direction after the other. */
export function blur(data: ArrayLike<number>, width: number, height: number, sigma: number): Float32Array {
  if (!(sigma > 0)) return Float32Array.from(data);
  // three running means come close to a wide bell curve and take the same time for any width
  if (sigma >= 4) {
    let v = Float32Array.from(data);
    const n = Math.sqrt((12 * sigma * sigma) / 3 + 1);
    let low = Math.floor(n);
    if (low % 2 === 0) low--;
    const m = Math.round((12 * sigma * sigma - 3 * low * low - 12 * low - 9) / (-4 * low - 4));
    for (let k = 0; k < 3; k++) v = box(v, width, height, ((k < m ? low : low + 2) - 1) / 2);
    return v;
  }
  const reach = Math.ceil(3.5 * sigma);
  const w = Float32Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma)));
  const sum = w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) w[i] /= sum;
  const across = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const o = y * width;
    for (let x = 0; x < width; x++) {
      let v = 0;
      if (x >= reach && x < width - reach) for (let j = -reach; j <= reach; j++) v += w[j + reach] * data[o + x + j];
      else for (let j = -reach; j <= reach; j++) v += w[j + reach] * data[o + Math.min(Math.max(x + j, 0), width - 1)];
      across[o + x] = v;
    }
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const o = y * width;
    for (let j = -reach; j <= reach; j++) {
      const from = Math.min(Math.max(y + j, 0), height - 1) * width;
      const s = w[j + reach];
      for (let x = 0; x < width; x++) out[o + x] += s * across[from + x];
    }
  }
  return out;
}

/** The mean over a square that reaches `r` pixels to each side. */
export function box(data: Float32Array, width: number, height: number, r: number): Float32Array<ArrayBuffer> {
  const across = new Float32Array(width * height);
  const n = 2 * r + 1;
  for (let y = 0; y < height; y++) {
    const o = y * width;
    const at = (x: number) => data[o + Math.min(Math.max(x, 0), width - 1)];
    let sum = 0;
    for (let j = -r; j <= r; j++) sum += at(j);
    for (let x = 0; x < width; x++) {
      across[o + x] = sum / n;
      sum += at(x + r + 1) - at(x - r);
    }
  }
  const out = new Float32Array(width * height);
  const sums = new Float64Array(width);
  const row = (y: number) => Math.min(Math.max(y, 0), height - 1) * width;
  for (let j = -r; j <= r; j++) for (let x = 0, o = row(j); x < width; x++) sums[x] += across[o + x];
  for (let y = 0; y < height; y++) {
    const [o, a, b] = [y * width, row(y + r + 1), row(y - r)];
    for (let x = 0; x < width; x++) {
      out[o + x] = sums[x] / n;
      sums[x] += across[a + x] - across[b + x];
    }
  }
  return out;
}

/** The part of a picture to show for a wish: it has the shape of the frame, holds the wish, and stays on the picture. */
export function cropFor(wish: Rect, aspect: number, W: number, H: number): Rect {
  let [w, h] = wish.width / wish.height > aspect ? [wish.width, wish.width / aspect] : [wish.height * aspect, wish.height];
  const over = Math.max(w / W, h / H, 1);
  [w, h] = [w / over, h / over];
  const at = (middle: number, size: number, limit: number) => Math.min(Math.max(middle - size / 2, 0), limit - size);
  return { x: at(wish.x + wish.width / 2, w, W), y: at(wish.y + wish.height / 2, h, H), width: w, height: h };
}

/** How bright a part of a picture looks, from 0 for black to 1 for white. */
export function brightness(m: Pick<Micrograph, "data" | "width" | "height" | "color">, rect: Rect, look: Look): number {
  const rgba = develop(m, rect, 8, 4, look);
  let sum = 0;
  for (let i = 0; i < rgba.length; i += 4) sum += 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  return sum / (255 * (rgba.length / 4));
}

/** A round length for a scale bar that takes about a quarter of the frame. */
export function barLength(across: number): number {
  const want = across * 0.28;
  const e = 10 ** Math.floor(Math.log10(want));
  return ([5, 2, 1].find((m) => m * e <= want) ?? 1) * e;
}

/** A length for people to read: "50 nm", "2 μm", "5 nm⁻¹". */
export function lengthText(v: number, unit: ScaleUnit): string {
  const n = (x: number) => String(Number(x.toPrecision(3)));
  if (unit === "1/nm") return `${n(v)} nm^{-1}`;
  return v >= 1e6 ? `${n(v / 1e6)} mm` : v >= 1000 ? `${n(v / 1000)} \u03bcm` : v < 1 ? `${n(v * 10)} \u00c5` : `${n(v)} nm`;
}

/** What so much of a unit is in nm, or in 1/nm; null when it is no unit of length. */
export function toNm(value: number, unit: string): { value: number; unit: ScaleUnit } | null {
  const u = unit.trim().replace(/\u00b5|\u03bc|\ufffd/g, "u").replace(/\u00c5/g, "A").toLowerCase();
  const inverse = /^(?:1\/|\/)(.+)$|^(.+?)(?:\^?-1|\u207b\u00b9)$/.exec(u);
  const NM: Record<string, number> = { m: 1e9, mm: 1e6, um: 1e3, micron: 1e3, microns: 1e3, nm: 1, a: 0.1, ang: 0.1, angstrom: 0.1, pm: 1e-3, fm: 1e-6, cm: 1e7 };
  const per = NM[inverse ? (inverse[1] ?? inverse[2]) : u];
  if (per === undefined || !(value > 0) || !Number.isFinite(value)) return null;
  return inverse ? { value: value / per, unit: "1/nm" } : { value: value * per, unit: "nm" };
}
