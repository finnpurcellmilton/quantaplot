import { ofWater } from "./dosy";
import type { Points } from "./process";
import type { Spectrum } from "./types";

/*
 * Particles in a liquid: their sizes from dynamic light scattering, and their zeta potential from how fast they move in
 * an electric field. Sizes are diameters in nm, delays are in \u03bcs, and potentials in mV.
 */

/** What an instrument says about a measurement, and what its program worked out. Everything is as far as the file says. */
export interface Sizing {
  /** Of the light scattering: the mean size by intensity (Z-average) in nm, and the polydispersity index. */
  mean?: number;
  pdi?: number;
  /** In \u00b0C. */
  temperature?: number;
  /** Of the liquid, in mPa\u00b7s, and its refractive index. */
  viscosity?: number;
  index?: number;
  liquid?: string;
  /** What the particles are made of, as far as the user told the program. */
  material?: string;
  /** Between the laser and the detector, in degrees, and the wavelength of the laser in nm. */
  angle?: number;
  wavelength?: number;
  /** The last delay, in \u03bcs, that the program used for the mean size. */
  until?: number;
  /** In mV, and the standard deviation of the distribution. */
  zeta?: number;
  spread?: number;
  /** In \u03bcm\u00b7cm/(V\u00b7s), which is 10\u207b\u2078 m\u00b2/(V\u00b7s). */
  mobility?: number;
  /** In mS/cm. */
  conductivity?: number;
  /** The equation that turned the mobility into the zeta potential, "Smoluchowski". */
  model?: string;
}

export const SIZING_NUMBERS = ["mean", "pdi", "temperature", "viscosity", "index", "angle", "wavelength", "until", "zeta", "spread", "mobility", "conductivity"] as const;
export const SIZING_TEXTS = ["liquid", "material", "model"] as const;

export const isSizing = (kind: Spectrum["kind"]): boolean => kind === "psd" || kind === "acf" || kind === "zeta";

/** By what the shares of a size distribution are counted. */
export const WEIGHTS = ["intensity", "volume", "number"] as const;
export type Weight = (typeof WEIGHTS)[number];
export const isWeight = (s: string): s is Weight => (WEIGHTS as readonly string[]).includes(s);

const BOLTZMANN = 1.380649e-23;
const PERMITTIVITY = 8.8541878128e-12;
const CHARGE = 1.602176634e-19;
const AVOGADRO = 6.02214076e23;
const KELVIN = 273.15;

/* ---------- distributions ---------- */

export interface SizePeak {
  /** Mean of the sizes in it, each counted by its share. */
  mean: number;
  /** Their standard deviation. */
  sd: number;
  /** Where it is highest. */
  mode: number;
  /** Its share of the whole distribution, in %. */
  area: number;
  from: number;
  to: number;
}

/** Peaks with less than this share of a distribution, in %, are left out. */
const LEAST = 0.1;

/**
 * The peaks of a distribution, largest first. They end at zero or in the valley between two of them. The size in the valley
 * counts for both, as it does in the program of the Zetasizer.
 */
export function sizePeaks({ x, y }: Points): SizePeak[] {
  const out: (SizePeak & { sum: number })[] = [];
  const n = x.length;
  const add = (a: number, b: number) => {
    let [sum, first, top] = [0, 0, a];
    for (let i = a; i <= b; i++) {
      const v = Math.max(0, y[i] || 0);
      sum += v;
      first += v * x[i];
      if (y[i] > y[top]) top = i;
    }
    if (!(sum > 0)) return;
    const mean = first / sum;
    let second = 0;
    for (let i = a; i <= b; i++) second += Math.max(0, y[i] || 0) * (x[i] - mean) ** 2;
    out.push({ mean, sd: Math.sqrt(second / sum), mode: x[top], area: 0, from: x[a], to: x[b], sum });
  };
  for (let i = 0; i < n; ) {
    if (!(y[i] > 0)) {
      i++;
      continue;
    }
    let end = i;
    while (end + 1 < n && y[end + 1] > 0) end++;
    let start = i;
    for (let k = i + 1; k < end; k++) {
      if (y[k] < y[k - 1] && y[k] <= y[k + 1]) {
        // the lowest of a flat valley comes first, and the rise after it has to be there
        let up = k + 1;
        while (up <= end && y[up] === y[k]) up++;
        if (up > end || y[up] < y[k]) continue;
        add(start, k);
        start = k;
      }
    }
    add(start, end);
    i = end + 1;
  }
  const all = out.reduce((s, p) => s + p.sum, 0);
  return out.map(({ sum, ...p }) => ({ ...p, area: (100 * sum) / all })).filter((p) => p.area >= LEAST).sort((a, b) => b.area - a.area);
}

/** The mean of a whole distribution and its standard deviation. */
export function meanOf({ x, y }: Points): { mean: number; sd: number } {
  let [sum, first, second] = [0, 0, 0];
  for (let i = 0; i < x.length; i++) {
    const v = y[i] || 0;
    sum += v;
    first += v * x[i];
  }
  const mean = first / sum;
  for (let i = 0; i < x.length; i++) second += (y[i] || 0) * (x[i] - mean) ** 2;
  return { mean, sd: Math.sqrt(second / sum) };
}

/** The part of the axis where these curves stand out from zero, with some room to both sides, or nothing where that is most of it. */
export function partWith(list: Points[]): [number, number] | undefined {
  let [lo, hi, a, b] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const { x, y } of list) {
    let top = 0;
    for (const v of y) if (v > top) top = v;
    for (let i = 0; i < x.length; i++) {
      [a, b] = [Math.min(a, x[i]), Math.max(b, x[i])];
      if (top > 0 && y[i] > 0.01 * top) [lo, hi] = [Math.min(lo, x[i]), Math.max(hi, x[i])];
    }
  }
  if (!(hi > lo)) return undefined;
  const room = 0.35 * (hi - lo);
  const part: [number, number] = [Math.max(a, lo - room), Math.min(b, hi + room)];
  return part[1] - part[0] < 0.8 * (b - a) ? part : undefined;
}

/**
 * The size below which this share, in %, of a distribution lies. Shares belong to classes, and fall evenly over the logarithm
 * of the size. The size of a class is its middle, or its upper end.
 */
export function sizeBelow({ x, y }: Points, share: number, upper = false): number {
  const n = x.length;
  if (n < 2) return NaN;
  // the classes at both ends are as wide as those beside them
  const next = (i: number) => (i < 0 ? x[0] ** 2 / x[1] : i < n ? x[i] : x[n - 1] ** 2 / x[n - 2]);
  const end = (i: number) => (upper ? next(i) : Math.sqrt(next(i) * next(i + 1)));
  let all = 0;
  for (const v of y) all += Math.max(0, v || 0);
  const want = (share / 100) * all;
  let sum = 0;
  for (let i = 0; i < x.length; i++) {
    const v = Math.max(0, y[i] || 0);
    if (v > 0 && sum + v >= want) {
      return end(i - 1) * (end(i) / end(i - 1)) ** ((want - sum) / v);
    }
    sum += v;
  }
  return NaN;
}

/** How far apart the sizes of a distribution are, as the ratio of one to the one before. Shares of distributions with different steps can't be compared. */
export const stepOf = (x: ArrayLike<number>): number => (x.length > 1 ? (x[x.length - 1] / x[0]) ** (1 / (x.length - 1)) : NaN);

/* ---------- correlograms ---------- */

/** The length of the scattering vector in 1/m. */
export const scattering = (index: number, wavelength: number, angle: number): number => ((4 * Math.PI * index) / (wavelength * 1e-9)) * Math.sin((angle * Math.PI) / 360);

/** The diameter in nm of a ball that diffuses this fast, in m\u00b2/s, after Stokes and Einstein. The viscosity is in mPa\u00b7s. */
export const diameterOf = (diffusion: number, temperature: number, viscosity: number): number => ((BOLTZMANN * (temperature + KELVIN)) / (3 * Math.PI * viscosity * 1e-3 * diffusion)) * 1e9;

export interface Cumulants {
  /** Mean decay rate of the field in 1/s, and how far the rates spread: their variance over the square of their mean. */
  rate: number;
  pdi: number;
  /** g\u2082 \u2212 1 at no delay. */
  intercept: number;
  /** The delays in \u03bcs between which readings were used, and how many. */
  from: number;
  to: number;
  count: number;
  /** ln g\u2081 at a delay in \u03bcs. */
  at(lag: number): number;
}

/** Dust and the electronics show at the shortest delays, in \u03bcs, which are left out. */
const SHORTEST = 1.5;
/** Fit until the field has fallen to this share of its start. */
const ENOUGH = 0.1;
const FEWEST = 5;

/**
 * Mean decay rate and polydispersity from the start of a correlogram: a parabola through ln \u221a(g\u2082 \u2212 1), as in ISO 22412. Readings
 * count by (g\u2082 \u2212 1)\u00b2. The fit ends where the field has fallen to a tenth, or before, so that the parabola still falls at its
 * last reading. `until` is the last delay instead, such as that which the program of the instrument used.
 */
export function cumulants({ x, y }: Points, until?: number): Cumulants | null {
  const [t, g]: [number[], number[]] = [[], []];
  for (let i = 0; i < x.length; i++) {
    if (x[i] < SHORTEST * 0.999 && x[x.length - 1] > 100) continue;
    if (!(y[i] > 0)) break;
    t.push(x[i]);
    g.push(Math.sqrt(y[i]));
  }
  if (t.length < FEWEST) return null;
  const start = (g[0] + g[1] + g[2]) / 3;
  let n = t.findIndex((v, i) => (until !== undefined ? v > until * 1.0001 : g[i] < ENOUGH * start));
  if (n < 0) n = t.length;
  for (; n >= FEWEST; n--) {
    const c = parabola(t.slice(0, n), g.slice(0, n));
    if (!c) return null;
    const [ln, slope, bend] = c;
    const rate = -slope;
    const falls = rate > 0 && (2 * bend * t[n - 1]) / rate <= 1;
    if (!falls && until === undefined) continue;
    if (!(rate > 0)) return null;
    return { rate: rate * 1e6, pdi: (2 * bend) / rate ** 2, intercept: Math.exp(2 * ln), from: t[0], to: t[n - 1], count: n, at: (lag) => ln + slope * lag + bend * lag * lag };
  }
  return null;
}

/** Least squares of ln g = a + b t + c t\u00b2, where each reading counts by g\u2074. */
function parabola(t: number[], g: number[]): [number, number, number] | null {
  const scale = t[t.length - 1];
  const m = Array.from({ length: 3 }, () => [0, 0, 0, 0]);
  t.forEach((v, i) => {
    const u = v / scale;
    const w = g[i] ** 4;
    const row = [1, u, u * u, Math.log(g[i])];
    for (let a = 0; a < 3; a++) for (let b = 0; b < 4; b++) m[a][b] += w * row[a] * row[b];
  });
  for (let a = 0; a < 3; a++) {
    const p = [a, a + 1, a + 2].filter((r) => r < 3).reduce((best, r) => (Math.abs(m[r][a]) > Math.abs(m[best][a]) ? r : best), a);
    [m[a], m[p]] = [m[p], m[a]];
    if (!(Math.abs(m[a][a]) > 1e-300)) return null;
    for (let r = 0; r < 3; r++) if (r !== a) for (let f = m[r][a] / m[a][a], b = a; b < 4; b++) m[r][b] -= f * m[a][b];
  }
  const [a, b, c] = m.map((row, i) => row[3] / row[i]);
  return [a, b / scale, c / scale ** 2];
}

/* ---------- water ---------- */

/** Viscosity of water in mPa\u00b7s at a temperature in \u00b0C. */
export const waterViscosity = (celsius: number): number => 1e3 * ofWater(celsius + KELVIN);
/** Its refractive index for red light (633 nm). */
export const WATER_INDEX = 1.33;

/** How much weaker water makes the force between charges, at a temperature in \u00b0C (Malmberg and Maryott 1956). */
export const waterPermittivity = (t: number): number => 87.74 - 0.40008 * t + 9.398e-4 * t * t - 1.41e-6 * t ** 3;

/* ---------- zeta potential ---------- */

/** How far charges in a solution of a salt with single charges reach, in nm. The concentration is in mM. */
export const debyeLength = (salt: number, celsius: number, permittivity = waterPermittivity(celsius)): number =>
  Math.sqrt((permittivity * PERMITTIVITY * BOLTZMANN * (celsius + KELVIN)) / (2 * AVOGADRO * CHARGE ** 2 * salt)) * 1e9;

/** Henry\u2019s function in the form of Ohshima (1994), for the radius of a ball over the Debye length. It runs from 1 to 1.5. */
export const henry = (ka: number): number => 1 + 0.5 * (1 + 2.5 / (ka * (1 + 2 * Math.exp(-ka)))) ** -3;

/** The zeta potential in mV from a mobility in \u03bcm\u00b7cm/(V\u00b7s): 1.5 is Smoluchowski\u2019s factor and 1 is H\u00fcckel\u2019s. */
export const zetaFrom = (mobility: number, viscosity: number, permittivity: number, factor = 1.5): number => ((3 * viscosity * 1e-3 * mobility * 1e-8) / (2 * permittivity * PERMITTIVITY * factor)) * 1e3;

/* ---------- repeats ---------- */

/** A name without the number of the repeat at its end: "Latex 1", "Latex n2" and "Latex (3)" are all "Latex". */
export function sampleOf(name: string): string {
  const m = /^(.*?\S)[\s_-]+(?:n|run|rep(?:eat)?|meas(?:urement)?)?[\s_-]*\(?#?(\d{1,2})\)?$/i.exec(name.trim());
  return m && !/\bph[\s_=]*$/i.test(m[1]) ? m[1].replace(/[\s,;_-]+$/, "") : name.trim();
}

/** Those of the same sample next to each other, in the order in which the samples come first. */
export function bySample<T>(list: T[], nameOf: (t: T) => string): { sample: string; members: T[] }[] {
  const out = new Map<string, T[]>();
  for (const t of list) {
    const s = sampleOf(nameOf(t));
    out.set(s, [...(out.get(s) ?? []), t]);
  }
  return [...out].map(([sample, members]) => ({ sample, members }));
}
