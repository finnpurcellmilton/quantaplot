import { throughOrigin } from "./fit";
import { area, toUnit, valueAt, type Points } from "./process";
import type { Spectrum } from "./types";

export interface Standard {
  name: string;
  solvent: string;
  n: number;
  phi: number;
  /** Uncertainty in phi. */
  error?: number;
  /** Excitation wavelengths, in nm, for which the value holds. */
  excitation: [number, number];
}

/**
 * Values from A. M. Brouwer, IUPAC Technical Report, Pure Appl. Chem. 2011, 83, 2213: Table 1 for the
 * first three, Table 2 for the others. Dilute aqueous acid and base are given the index of water.
 */
export const STANDARDS: Standard[] = [
  { name: "Rhodamine 6G", solvent: "ethanol", n: 1.3614, phi: 0.95, error: 0.015, excitation: [470, 510] },
  { name: "Fluorescein", solvent: "0.1 M NaOH", n: 1.333, phi: 0.925, error: 0.015, excitation: [470, 490] },
  { name: "Quinine sulfate", solvent: "0.5 M H\u2082SO\u2084", n: 1.333, phi: 0.546, excitation: [280, 380] },
  { name: "9,10-Diphenylanthracene", solvent: "cyclohexane", n: 1.4262, phi: 0.97, error: 0.03, excitation: [275, 380] },
  { name: "Cresyl violet", solvent: "methanol", n: 1.3284, phi: 0.54, error: 0.03, excitation: [540, 590] },
];

/** Refractive index for the sodium D line at 20 °C (Burdick & Jackson solvent tables). */
export const SOLVENTS: [name: string, n: number][] = [
  ["Water", 1.333],
  ["Methanol", 1.3284],
  ["Acetonitrile", 1.3441],
  ["Ethanol", 1.3614],
  ["Hexane", 1.3749],
  ["Heptane", 1.3876],
  ["Tetrahydrofuran", 1.4072],
  ["Dichloromethane", 1.4241],
  ["Cyclohexane", 1.4262],
  ["Dimethylformamide", 1.4305],
  ["Chloroform", 1.4458],
  ["Dimethyl sulfoxide", 1.4793],
  ["Toluene", 1.4969],
];

/** The fraction of the light that is absorbed. */
export const absorbed = (a: number): number => 1 - 10 ** -a;

/** How much light the emission of a solution stands for: what is absorbed in all of it, or what would be without an inner filter effect. */
export const lightFor = (s: Pick<Solution, "absorbance" | "straight">): number => (s.straight ? Math.LN10 * s.absorbance : absorbed(s.absorbance));

export interface Emitted {
  area: number;
  range: [number, number];
  /** The height at the lower and at the upper end of the range, as a share of the highest reading. */
  ends: [number, number];
  /** The higher of the two. */
  cut: number;
  /** The share of the area that a straight line between the ends took off. */
  line: number;
}

/** Photons emitted, in the units of the instrument, with an optional sloping background taken off. */
export function emitted(s: Pick<Spectrum, "x" | "y" | "xUnit" | "kind">, range: [number, number] | undefined, background: boolean): Emitted {
  const p = toUnit(s, "nm");
  const n = p.x.length;
  const lo = Math.max(p.x[0], range?.[0] ?? -Infinity);
  const hi = Math.min(p.x[n - 1], range?.[1] ?? Infinity);
  if (!(hi > lo)) return { area: NaN, range: [lo, hi], ends: [0, 0], cut: 0, line: 0 };
  const [a, b] = [end(p, lo, hi, 1), end(p, lo, hi, -1)];
  const under = background ? ((a + b) / 2) * (hi - lo) : 0;
  let top = 0;
  for (let i = 0; i < n; i++) if (p.x[i] >= lo && p.x[i] <= hi) top = Math.max(top, p.y[i]);
  const all = area(p, [lo, hi]);
  // the heights are those of the readings, line or not: only they can tell a background from emission that goes on
  return { area: all - under, range: [lo, hi], ends: [a / top, b / top], cut: Math.max(a, b) / top, line: under / all };
}

/** The mean of the few points at one end of the range. */
function end(p: Points, lo: number, hi: number, side: 1 | -1): number {
  const inside: number[] = [];
  for (let i = 0; i < p.x.length; i++) if (p.x[i] >= lo && p.x[i] <= hi) inside.push(p.y[i]);
  if (!inside.length) return valueAt(p, side > 0 ? lo : hi);
  const k = Math.max(1, Math.min(5, Math.floor(inside.length * 0.03)));
  return (side > 0 ? inside.slice(0, k) : inside.slice(-k)).reduce((s, v) => s + v, 0) / k;
}

/** One cuvette: its absorbance at the excitation wavelength and its integrated emission. */
export interface Solution {
  name: string;
  absorbance: number;
  area: number;
  /** The emission was corrected for the inner filter effect, so that it rises with the absorbance itself. */
  straight?: boolean;
}

export interface Yield {
  phi: number;
  /** Emission per unit of absorbed light. */
  sample: { slope: number; error?: number };
  reference: { slope: number; error?: number };
  /** Standard error from the scatter between dilutions, where there are several. */
  error?: number;
  /** The answer if absorbance itself were used in place of the absorbed fraction. */
  withAbsorbance: number;
}

/** Φ = Φr · (I / f) / (Ir / fr) · n² / nr², with f = 1 − 10^−A (equation 1 of the IUPAC report). */
export function relativeYield(sample: Solution[], reference: Solution[], n: number, nRef: number, phiRef: number): Yield {
  const slope = (list: Solution[], f: (s: Solution) => number) => throughOrigin(list.map(f), list.map((s) => s.area));
  const [s, r] = [slope(sample, lightFor), slope(reference, lightFor)];
  const factor = phiRef * (n / nRef) ** 2;
  const phi = (factor * s.slope) / r.slope;
  const parts = [s, r].flatMap((v) => (v.error === undefined ? [] : [v.error / v.slope]));
  return {
    phi,
    sample: s,
    reference: r,
    error: parts.length ? phi * Math.hypot(...parts) : undefined,
    withAbsorbance: (factor * slope(sample, (q) => q.absorbance).slope) / slope(reference, (q) => q.absorbance).slope,
  };
}
