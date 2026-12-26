import { findSpots, LARGEST, patternOf, spotAt, spotNear, usual, type Pattern, type Spot } from "./fft";
import { blur, percentiles, type Look, type Micrograph, type Rect } from "./micrograph";
import { centreOf, radialMean, ringPeaks, settledOn, type Curve } from "./profile";
import type { Picture } from "./microscopy";

/*
 * A pattern of spots or rings, whether the microscope recorded it by diffraction or it was made from a picture with a
 * Fourier transform. Distances from its middle are in 1/nm.
 */

export interface Field {
  data: Micrograph["data"];
  width: number;
  height: number;
  /** Side of a pixel in 1/nm. */
  pixel: number;
  /** As a place, so that the middle of the first pixel is at ½, ½. */
  centre: [number, number];
  /** The finest step of a transform in 1/nm. A recorded pattern has none. */
  step?: number;
  /** What to put on screen: a transform covers so many powers of ten that its logarithm is shown. */
  shown: Pick<Micrograph, "data" | "width" | "height">;
  pattern?: Pattern;
}

/** The square to transform: the one that was chosen, or the largest in the part that is in view, in its middle. */
export function squareOf(p: Pick<Picture, "square" | "width" | "height">, inView: Rect): Rect {
  const view = p.square ?? inView;
  // what is drawn on the picture has to be what is transformed
  const side = Math.max(16, Math.min(Math.floor(Math.min(view.width, view.height)), p.width, p.height, LARGEST));
  if (p.square && side === p.square.width) return p.square;
  const at = (from: number, length: number, limit: number) => Math.min(Math.max(Math.round(from + (length - side) / 2), 0), limit - side);
  return { x: at(view.x, view.width, p.width), y: at(view.y, view.height, p.height), width: side, height: side };
}

// the last few are kept, because everything on screen asks for them again
const made = new Map<string, Field>();
const numbers = new WeakMap<object, number>();
let next = 0;
const tag = (o: object): number => {
  if (!numbers.has(o)) numbers.set(o, next++);
  return numbers.get(o)!;
};

export function transformed(p: Pick<Picture, "data" | "width" | "height" | "pixel">, square: Rect): Field {
  const key = `${tag(p.data)} ${p.pixel} ${square.x} ${square.y} ${square.width}`;
  const had = made.get(key);
  if (had) return had;
  const pattern = patternOf(p, square);
  const { n, data } = pattern;
  const low = percentiles(data, [50])[0] || 1;
  const field: Field = { data, width: n, height: n, pixel: pattern.pixel, centre: [n / 2 + 0.5, n / 2 + 0.5], step: pattern.step, shown: { data: Float32Array.from(data, (v) => Math.log10(v / low + 0.05)), width: n, height: n }, pattern };
  made.set(key, field);
  if (made.size > 4) made.delete(made.keys().next().value!);
  return field;
}

/** A recorded pattern with its middle, which is looked for when nobody has set it. */
export function recorded(p: Picture): Field {
  if (!p.centre) {
    const { at, by } = centreOf(p);
    p.centre = at;
    p.centreBy = by === "glow" ? "glow" : "found";
  }
  return { data: p.data, width: p.width, height: p.height, pixel: p.pixel ?? 1, centre: p.centre, shown: p };
}

/** Greys for a transform in which its spots show and its grain doesn't take over. */
export function patternLook(f: Field): Look {
  const [black, white] = percentiles(f.shown.data, [45, 99.9]);
  return { black, white: Math.max(white, black + 0.8), gamma: 1, invert: false };
}

/** The part of a transform to show at first, in 1/nm from its middle: as far as planes of atoms lie. */
export const reachOf = (f: Field): number => Math.min(8.5, (f.width / 2) * f.pixel);

export const placeOf = (f: Field, k: { kx: number; ky: number }): [number, number] => [f.centre[0] + k.kx / f.pixel, f.centre[1] - k.ky / f.pixel];

export function spotFrom(k: { kx: number; ky: number }): Spot {
  const angle = (Math.atan2(k.ky, k.kx) * 180) / Math.PI;
  return { ...k, d: 1 / Math.hypot(k.kx, k.ky), angle: ((angle % 180) + 180) % 180, ratio: 0 };
}

/** The strongest point near a place that somebody pointed at. */
export function pickSpot(f: Field, x: number, y: number, reach: number): Spot | null {
  if (f.pattern) return spotNear(f.pattern, x - 0.5, y - 0.5, Math.max(reach, 2));
  const at = settledOn(f, x, y, reach);
  return at && spotFrom({ kx: (at[0] - f.centre[0]) * f.pixel, ky: (f.centre[1] - at[1]) * f.pixel });
}

/** The spots that stand out, strongest first, one of each pair. */
export function searchSpots(f: Field, most = 8): Spot[] {
  if (f.pattern) return findSpots(f.pattern, most);
  // the same search on a recorded pattern, made square around its middle and without the glow around the beam
  const half = Math.floor(Math.min(f.centre[0], f.centre[1], f.width - f.centre[0], f.height - f.centre[1])) - 1;
  if (half < 24) return [];
  const n = 2 * half;
  const [x0, y0] = [Math.round(f.centre[0] - 0.5) - half, Math.round(f.centre[1] - 0.5) - half];
  const data = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) data[y * n + x] = f.data[Math.max(0, y0 + y) * f.width + Math.max(0, x0 + x)];
  const soft = blur(data, n, n, Math.max(1, n / 700));
  const p: Pattern = { n, data: soft, width: n, height: n, pixel: f.pixel, step: Math.max(2, n / 180) * f.pixel };
  const glow = usual(p);
  // counts without the glow, over what they vary by where there is no spot
  const net = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) net[y * n + x] = Math.max(0, soft[y * n + x] - glow[Math.min(half - 1, Math.round(Math.hypot(x - half, y - half)))]);
  const typical = percentiles(net.filter((v) => v > 0), [50])[0] || 1;
  for (let i = 0; i < net.length; i++) net[i] += typical;
  return findSpots({ ...p, data: net }, most, 12).map((s) => {
    const [cx, cy] = [f.centre[0] - 0.5 - x0 - half, f.centre[1] - 0.5 - y0 - half];
    const [x, y] = [half + s.kx / f.pixel - cx, half - s.ky / f.pixel - cy];
    return { ...spotAt(p, x, y), ratio: s.ratio };
  });
}

const curves = new WeakMap<object, { at: string; curve: Curve }>();

/** The mean around the middle, at each distance from it in 1/nm. */
export function radial(f: Field): Curve {
  const at = `${f.centre} ${f.pixel}`;
  const had = curves.get(f.data);
  if (had?.at === at) return had.curve;
  const c = radialMean(f, f.centre[0], f.centre[1], f.pattern ? f.width / 2 : Infinity, !f.pattern);
  const curve = { at: c.at.map((r) => r * f.pixel), value: c.value };
  curves.set(f.data, { at, curve });
  return curve;
}

/** Distances of the rings from the middle in 1/nm, from the inside out. */
export const searchRings = (f: Field): number[] => ringPeaks(radial(f), 8).map((r) => r.at).sort((a, b) => a - b);

/** The highest point of the mean near a distance that somebody pointed at. */
export function pickRing(f: Field, k: number, reach: number): number {
  const c = radial(f);
  let best = -1;
  for (let i = 1; i < c.at.length - 1; i++) if (Math.abs(c.at[i] - k) <= reach && c.value[i] >= c.value[i - 1] && c.value[i] >= c.value[i + 1] && (best < 0 || c.value[i] > c.value[best])) best = i;
  if (best < 0) return k;
  const [a, b, d] = [c.value[best - 1], c.value[best], c.value[best + 1]];
  const bend = a - 2 * b + d;
  return c.at[best] + (bend < 0 ? ((a - d) / (2 * bend)) * (c.at[best + 1] - c.at[best]) : 0);
}
