import { smooth } from "./fit";
import type { Points } from "./process";
import { isPercent } from "./tauc";
import type { Kind, Spectrum } from "./types";
import { isInfrared } from "./units";

type Trace = Pick<Spectrum, "x" | "y" | "xUnit" | "yUnit" | "kind" | "errors">;

/** The smallest share of the light worth taking the logarithm of. */
const LEAST = 1e-4;
/** Above this absorbance too little light is left to measure, and readings jump about. */
export const OPAQUE = 3;

const isLight = (s: Pick<Trace, "kind">) => s.kind === "transmittance" || s.kind === "reflectance";

/** A = −log₁₀T, or −log₁₀R for reflectance as ATR accessories record it. NaN where no light came through. */
export function absorbance(s: Trace): Float64Array {
  if (!isLight(s)) return s.y;
  const full = isPercent(s) ? 100 : 1;
  return s.y.map((v) => (v / full > LEAST ? -Math.log10(v / full) : NaN));
}

/** Two places without light this close together, in cm⁻¹, have nothing to be trusted between them either. */
const BRIDGE = 40;
/** How far, in cm⁻¹, readings are upset beside such a place. */
const REACH = 6;

/** A change in absorbance from one reading to the next that is too large, and how far ahead to look for one. */
const JUMP = 0.1;
const SETTLE = 10;

/**
 * Readings that can't be trusted because no light was left. Noise there throws them far up and, once a
 * solvent has been subtracted, far down as well.
 */
export function opaque({ x, y }: Points): boolean[] {
  const out = new Array<boolean>(x.length).fill(false);
  let last = -Infinity;
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(y[i]) < OPAQUE) continue;
    for (let k = i; k >= 0 && x[k] >= Math.min(x[i] - REACH, x[i] - last < BRIDGE ? last : Infinity); k--) out[k] = true;
    for (let k = i; k < x.length && x[k] <= x[i] + REACH; k++) out[k] = true;
    last = x[i];
  }
  // beside it, readings still jump about; go on until they have settled
  for (const step of [1, -1]) {
    for (let i = step > 0 ? 0 : x.length - 1; i >= 0 && i < x.length; i += step) {
      if (!out[i] || out[i + step] !== false) continue;
      for (let k = i + step; k > 0 && k < x.length - 1 && Math.abs(x[k] - x[i]) <= SETTLE; k += step) {
        if (Math.abs(y[k] - y[k - step]) < JUMP) continue;
        for (; i !== k; i += step) out[i + step] = true;
      }
    }
  }
  return out;
}

/** How wide, in cm⁻¹, a stretch is averaged to find where the baseline touches, so that it runs through the noise and not under it. */
const TOUCH = 20;

/**
 * The rubber-band baseline: a line stretched under the whole absorbance spectrum, which touches it only at
 * its lowest points. Straight between them, and level beyond the first and the last.
 */
export function rubberBand(p: Points, bad = opaque(p)): Float64Array {
  const keep = [...p.x.keys()].filter((i) => !bad[i]);
  if (keep.length < 3) return new Float64Array(p.x.length);
  const x = Float64Array.from(keep, (i) => p.x[i]);
  const y = smooth({ x, y: Float64Array.from(keep, (i) => p.y[i]) }, TOUCH / 2).y;
  // the lower side of the convex hull
  const hull: number[] = [];
  for (let i = 0; i < x.length; i++) {
    while (hull.length > 1) {
      const [a, b] = [hull[hull.length - 2], hull[hull.length - 1]];
      if ((y[b] - y[a]) * (x[i] - x[a]) < (y[i] - y[a]) * (x[b] - x[a])) break;
      hull.pop();
    }
    hull.push(i);
  }
  const out = new Float64Array(p.x.length);
  let k = 0;
  for (let i = 0; i < out.length; i++) {
    while (k < hull.length - 2 && p.x[i] > x[hull[k + 1]]) k++;
    const [a, b] = [hull[k], hull[Math.min(k + 1, hull.length - 1)]];
    const t = a === b ? 0 : Math.min(1, Math.max(0, (p.x[i] - x[a]) / (x[b] - x[a])));
    out[i] = y[a] + t * (y[b] - y[a]);
  }
  return out;
}

/** The lowest and highest values of a trace between two wavenumbers, leaving out readings with no light. */
export function trusted(s: Trace, from = -Infinity, to = Infinity): [number, number] {
  const bad = s.kind === "absorption" ? opaque(s) : null;
  let [lo, hi] = [Infinity, -Infinity];
  for (let i = 0; i < s.x.length; i++) {
    if (s.x[i] < from || s.x[i] > to || bad?.[i] || !Number.isFinite(s.y[i])) continue;
    lo = Math.min(lo, s.y[i]);
    hi = Math.max(hi, s.y[i]);
  }
  // more light than there was to begin with is noise, unless the trace stays up there: ATR can read well over 100%
  return [lo, isLight(s) ? Math.min(hi, Math.max(isPercent(s) ? 115 : 1.15, steady(s, from, to))) : hi];
}

/** The highest mean of a trace over 20 cm⁻¹, which noise doesn't raise. */
function steady({ x, y }: Points, from: number, to: number): number {
  let [a, sum, n, top] = [0, 0, 0, -Infinity];
  for (let i = 0; i < x.length; i++) {
    if (Number.isFinite(y[i])) [sum, n] = [sum + y[i], n + 1];
    for (; x[i] - x[a] > 20; a++) if (Number.isFinite(y[a])) [sum, n] = [sum - y[a], n - 1];
    if (x[a] >= from && x[i] <= to && x[i] - x[a] > 10 && n) top = Math.max(top, sum / n);
  }
  return top;
}

export type ShowAs = "recorded" | "absorbance" | "transmittance";

/** An infrared trace as it is drawn: converted, with its baseline off if asked. Other traces come back as they are. */
export function treated<T extends Trace>(s: T, as: ShowAs, flat: boolean): T {
  if (!isInfrared(s)) return s;
  const known = s.kind !== "other";
  const wanted = !known || as === "recorded" ? s.kind : as === "absorbance" ? "absorption" : "transmittance";
  if (wanted === s.kind && !flat) return s;
  const last = done.get(s.y);
  if (last?.from !== s.kind || last.wanted !== wanted || last.flat !== flat) done.set(s.y, { from: s.kind, wanted, flat, ...convert(s, wanted, flat) });
  const { y, yUnit } = done.get(s.y)!;
  // an error of T is one of dT/(T ln 10) in the absorbance, and the other way round
  const errors = s.errors?.map((e, i) => (e * (isLight(s) ? 1 / (Math.abs(s.y[i]) * Math.LN10) : 1)) * (wanted === "transmittance" ? y[i] * Math.LN10 : 1));
  return { ...s, kind: wanted, y, yUnit, ...(errors && { errors }) };
}

/** The last answer for each trace, because the figure asks again each time it is drawn. */
const done = new WeakMap<Float64Array, { from: Kind; wanted: Kind; flat: boolean; y: Float64Array; yUnit: string }>();

function convert(s: Trace, wanted: Kind, flat: boolean): { y: Float64Array; yUnit: string } {
  let a = absorbance(s);
  if (flat) {
    const under = rubberBand({ x: s.x, y: a }, s.kind === "other" ? [...a].map(Number.isNaN) : undefined);
    a = a.map((v, i) => v - under[i]);
  }
  if (wanted === "absorption" || wanted === "other") return { y: a, yUnit: "" };
  return { y: a.map((v) => 100 * 10 ** -v), yUnit: "%" };
}
