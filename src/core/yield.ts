import { quietPart, scatterAt, scatterIn, TOO_STEEP } from "./baseline";
import { noise, throughOrigin } from "./fit";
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
 * first three, Table 2 for the others. 0.1 M base is given the index of water. That of 0.5 M sulfuric acid, 4.8% by
 * weight, is between two measured by Oca and others, J. Chem. Eng. Data 2018, 63, 3572, Table 11.
 */
export const STANDARDS: Standard[] = [
  { name: "Rhodamine 6G", solvent: "ethanol", n: 1.3614, phi: 0.95, error: 0.015, excitation: [470, 510] },
  { name: "Fluorescein", solvent: "0.1 M NaOH", n: 1.333, phi: 0.925, error: 0.015, excitation: [470, 490] },
  { name: "Quinine sulfate", solvent: "0.5 M H\u2082SO\u2084", n: 1.339, phi: 0.546, excitation: [280, 380] },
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

/** Light that a solution didn't let through and didn't absorb either. */
export interface Lost {
  /** Where the spectrum was looked at, in nm, at its long-wavelength end. */
  range: [number, number];
  /** The absorbance that is left at the end, and what it comes to at the wavelength of excitation. Below zero for a baseline that is too low. */
  left: number;
  here: number;
  /** The power of the wavelength that it falls with: 0 for an offset, up to 4 for scattering. */
  power: number;
  /** The least that it can be at the wavelength of excitation, as far as noise lets one say. */
  least: number;
}

/** So far beyond the excitation, in nm, an absorption spectrum has to go on to say anything about its baseline. */
const BEYOND = 60;
/** Further out, bands of the solvent and the change of the detector leave marks that say nothing about shorter wavelengths. */
const REDDEST = 900;

/**
 * Scattered light, or an offset of the baseline, under an absorption spectrum: what is left at its long-wavelength end,
 * carried on to the wavelength of excitation as "Prepare the data" does it. Null where there is none, and where the
 * spectrum falls so fast that something must still absorb.
 */
export function lostIn(t: Pick<Spectrum, "x" | "y" | "xUnit" | "kind">, nm: number): Lost | null {
  const p = toUnit(t, "nm");
  const range = quietPart(p.x[0], Math.min(p.x[p.x.length - 1], REDDEST));
  if (!(range[0] > nm + BEYOND)) return null;
  const y = p.y.filter((_, i) => p.x[i] >= range[0] && p.x[i] <= range[1]);
  if (y.length < 5) return null;
  const [level, loose] = [y.reduce((s, v) => s + v, 0) / y.length, noise(y) / Math.sqrt(y.length)];
  if (level < -3 * loose) return { range, left: level, here: level, power: 0, least: level + 2 * loose };
  const s = scatterIn(p.x, p.y, range);
  if (typeof s === "string") return null;
  // the error of the power, for readings spread evenly over the range
  const mid = (range[0] + range[1]) / 2;
  const unsure = (loose / level) * ((Math.sqrt(12) * mid) / (range[1] - range[0]));
  if (s.best - 2 * unsure > TOO_STEEP) return null;
  const here = scatterAt(s, nm);
  // at the least it is an offset, the same everywhere
  return { range, left: scatterAt(s, range[1]), here, power: s.power, least: Math.max(level - 2 * loose, here * (1 - 2 * Math.log(mid / nm) * unsure)) };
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
