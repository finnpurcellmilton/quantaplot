import type { Kind, Spectrum, XUnit } from "./types";
import { convertX, isPhoton, jacobian } from "./units";

export interface Points {
  x: Float64Array;
  y: Float64Array;
}

/**
 * A trace in the units of the plot. Emission is a density (counts per nm), so its height
 * changes with the unit; absorbance at a wavelength is the same number whatever the axis.
 */
export function toUnit(s: Pick<Spectrum, "x" | "y" | "xUnit" | "kind">, unit: XUnit, scaleEmission = true): Points {
  if (s.xUnit === unit || !isPhoton(s.xUnit) || !isPhoton(unit)) return { x: s.x, y: s.y };
  const flip = (s.xUnit === "nm") !== (unit === "nm");
  const xs: number[] = [];
  const ys: number[] = [];
  const density = scaleEmission && s.kind === "emission";
  for (let k = 0; k < s.x.length; k++) {
    const i = flip ? s.x.length - 1 - k : k;
    if (s.x[i] <= 0) continue;
    xs.push(convertX(s.x[i], s.xUnit, unit));
    ys.push(density ? s.y[i] * jacobian(s.x[i], s.xUnit, unit) : s.y[i]);
  }
  return { x: Float64Array.from(xs), y: Float64Array.from(ys) };
}

/** Linear interpolation; NaN outside the data. */
export function valueAt(p: Points, x: number): number {
  const n = p.x.length;
  if (n === 0 || x < p.x[0] || x > p.x[n - 1]) return NaN;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (p.x[mid] <= x) lo = mid;
    else hi = mid;
  }
  if (hi === lo || p.x[hi] === p.x[lo]) return p.y[lo];
  return p.y[lo] + ((p.y[hi] - p.y[lo]) * (x - p.x[lo])) / (p.x[hi] - p.x[lo]);
}

/** Trapezium-rule area between two x values. */
export function area(p: Points, range?: [number, number]): number {
  const [lo, hi] = range ?? [-Infinity, Infinity];
  let sum = 0;
  for (let i = 1; i < p.x.length; i++) {
    const a = Math.max(p.x[i - 1], lo);
    const b = Math.min(p.x[i], hi);
    if (b > a) sum += ((valueAt(p, a) + valueAt(p, b)) / 2) * (b - a);
  }
  return sum;
}

export type Normalise = "none" | "max" | "area" | "at";

/** Kinds whose signal can be negative are scaled by their largest absolute value. */
const SIGNED: ReadonlySet<Kind> = new Set(["cd", "g"]);

/**
 * The number to divide by, or null when the trace cannot be normalised that way (nothing in
 * range, or a zero or negative reference that would flip the trace upside down).
 */
export function normaliser(p: Points, kind: Kind, mode: Normalise, range?: [number, number], at?: number): number | null {
  if (mode === "none") return 1;
  if (mode === "at") {
    const v = at === undefined ? NaN : valueAt(p, at);
    return Number.isFinite(v) && v > 0 ? v : null;
  }
  if (mode === "area") {
    const a = area(p, range);
    return a > 0 ? a : null;
  }
  const [lo, hi] = range ?? [-Infinity, Infinity];
  let best = 0;
  for (let i = 0; i < p.x.length; i++) {
    if (p.x[i] < lo || p.x[i] > hi || !Number.isFinite(p.y[i])) continue;
    best = Math.max(best, SIGNED.has(kind) ? Math.abs(p.y[i]) : p.y[i]);
  }
  return best > 0 ? best : null;
}

export function divide(p: Points, by: number): Points {
  return by === 1 ? p : { x: p.x, y: p.y.map((v) => v / by) };
}
