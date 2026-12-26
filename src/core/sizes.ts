/* What a list of particle sizes says: mean, spread and histogram. */

export interface Summary {
  n: number;
  mean: number;
  /** Standard deviation of the sizes. */
  sd: number;
  /** Standard error of the mean. */
  se: number;
  median: number;
  min: number;
  max: number;
  /** Mean weighted by volume, Σd⁴/Σd³, which is closer to what X-ray diffraction and scattering see. */
  byVolume: number;
  /** Geometric mean and geometric standard deviation. */
  gm: number;
  gsd: number;
}

export function summary(sizes: number[]): Summary | null {
  const v = sizes.filter((d) => d > 0).sort((a, b) => a - b);
  const n = v.length;
  if (!n) return null;
  const sum = (f: (d: number) => number) => v.reduce((s, d) => s + f(d), 0);
  const mean = sum((d) => d) / n;
  const sd = n > 1 ? Math.sqrt(sum((d) => (d - mean) ** 2) / (n - 1)) : 0;
  const lm = sum(Math.log) / n;
  return {
    n,
    mean,
    sd,
    se: sd / Math.sqrt(n),
    median: n % 2 ? v[n >> 1] : (v[n / 2 - 1] + v[n / 2]) / 2,
    min: v[0],
    max: v[n - 1],
    byVolume: sum((d) => d ** 4) / sum((d) => d ** 3),
    gm: Math.exp(lm),
    gsd: n > 1 ? Math.exp(Math.sqrt(sum((d) => (Math.log(d) - lm) ** 2) / (n - 1))) : 1,
  };
}

export interface Histogram {
  width: number;
  bins: { from: number; count: number }[];
}

/** A width for the columns: 3.49 s/n^(1/3) (Scott's rule), rounded to 1, 2, 2.5 or 5. */
export function columnWidth(s: Summary): number {
  const want = s.sd > 0 ? (3.49 * s.sd) / Math.cbrt(s.n) : s.mean / 10;
  const e = 10 ** Math.floor(Math.log10(want));
  return [1, 2, 2.5, 5, 10].reduce((best, m) => (Math.abs(Math.log((m * e) / want)) < Math.abs(Math.log((best * e) / want)) ? m : best), 1) * e;
}

/** More columns than this can't be told apart. */
const MOST_COLUMNS = 400;

/** How many sizes lie in each column. Columns so narrow that there would be too many of them get wider, so that no size is left out. */
export function histogram(sizes: number[], width: number): Histogram {
  const v = sizes.filter((d) => d > 0);
  if (!v.length || !(width > 0)) return { width, bins: [] };
  // a size on the border belongs to the column above it, even when it is off by a rounding error
  const at = (d: number) => Math.floor(d / width + 1e-9);
  const first = at(v.reduce((a, b) => Math.min(a, b)));
  const last = at(v.reduce((a, b) => Math.max(a, b)));
  if (last - first >= MOST_COLUMNS) return histogram(sizes, width * Math.ceil((last - first + 2) / MOST_COLUMNS));
  const bins = Array.from({ length: last - first + 1 }, (_, i) => ({ from: (first + i) * width, count: 0 }));
  for (const d of v) bins[at(d) - first].count++;
  return { width, bins };
}

export type Bell = "none" | "normal" | "lognormal";

/** How many particles a column at `d` would hold if the sizes followed the curve. */
export function bell(kind: Bell, s: Summary, width: number, d: number): number {
  if (kind === "none" || s.n < 2 || !(s.sd > 0)) return 0;
  if (kind === "normal") return ((s.n * width) / (s.sd * Math.sqrt(2 * Math.PI))) * Math.exp(-((d - s.mean) ** 2) / (2 * s.sd ** 2));
  if (!(d > 0) || !(s.gsd > 1)) return 0;
  const l = Math.log(s.gsd);
  return ((s.n * width) / (d * l * Math.sqrt(2 * Math.PI))) * Math.exp(-(Math.log(d / s.gm) ** 2) / (2 * l * l));
}

/** "8.2 ± 1.3": the mean to the digit that the spread allows. */
export function plusMinus(mean: number, sd: number): string {
  if (!(sd > 0)) return String(Number(mean.toPrecision(3)));
  const digits = Math.min(6, Math.max(0, (sd / 10 ** Math.floor(Math.log10(sd)) < 1.95 ? 1 : 0) - Math.floor(Math.log10(sd))));
  return `${mean.toFixed(digits)} \u00b1 ${sd.toFixed(digits)}`;
}
