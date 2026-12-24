import { valueAt, type Points } from "./process";

/*
 * What lies under the bands of a spectrum: fluorescence under Raman bands, light that was scattered and not absorbed,
 * and single readings that a cosmic ray threw up.
 */

/* ---------- a smooth curve ---------- */

/** The spectrum is brought onto at most this many even steps, which is plenty for a curve that bends slowly. */
const MOST = 1500;
/** How many times wider than the widest band the bends are that the curve can follow. Found by trying it on made-up spectra. */
const WIDER = 10;
/** What the curve may miss of a strong background, as a share of how much that changes. */
const MISSED = 0.01;
const PASSES = 3;

/**
 * Solve (W + λ D'D) z = W y for even steps, where D takes second differences. The matrix has five diagonals and is
 * positive, so elimination without pivots will do.
 */
function whittaker(y: Float64Array, w: Float64Array, lambda: number): Float64Array {
  const n = y.length;
  const [d, e, f, z] = [new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n)];
  // the diagonals of D'D: 1 5 6 6 … 6 5 1, then -2 -4 -4 … -4 -2, then ones
  const main = (i: number) => (i === 0 || i === n - 1 ? 1 : i === 1 || i === n - 2 ? 5 : 6);
  const next = (i: number) => (i === 0 || i === n - 2 ? -2 : -4);
  for (let i = 0; i < n; i++) {
    const [d1, d2] = [i > 0 ? d[i - 1] : 0, i > 1 ? d[i - 2] : 0];
    const [e1, f1, f2] = [i > 0 ? e[i - 1] : 0, i > 0 ? f[i - 1] : 0, i > 1 ? f[i - 2] : 0];
    d[i] = w[i] + lambda * main(i) - e1 * e1 * d1 - f2 * f2 * d2;
    if (i < n - 1) e[i] = (lambda * next(i) - e1 * f1 * d1) / d[i];
    if (i < n - 2) f[i] = lambda / d[i];
    z[i] = w[i] * y[i] - e1 * (i > 0 ? z[i - 1] : 0) - f2 * (i > 1 ? z[i - 2] : 0);
  }
  for (let i = n - 1; i >= 0; i--) z[i] = z[i] / d[i] - (i < n - 1 ? e[i] * z[i + 1] : 0) - (i < n - 2 ? f[i] * z[i + 2] : 0);
  return z;
}

/** The curve under the bands, where what lies above it counts less with each round. */
function below(y: Float64Array, count: Float64Array, lambda: number): Float64Array {
  const steps = y.length;
  let w = count.map((c) => (c ? 1 : 0));
  let z = whittaker(y, w, lambda);
  // where there is next to no noise, the little that the curve can't follow must not be taken for bands
  const [low, high] = z.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, -Infinity]);
  const least = MISSED * (high - low);
  for (let round = 0; round < 60; round++) {
    const under: number[] = [];
    for (let k = 0; k < steps; k++) if (count[k] && y[k] < z[k]) under.push(y[k] - z[k]);
    if (under.length < 3) break;
    const mean = under.reduce((s, v) => s + v, 0) / under.length;
    const spread = Math.max(least, Math.sqrt(under.reduce((s, v) => s + (v - mean) ** 2, 0) / under.length));
    if (!(spread > 0)) break;
    const now = w.map((_, k) => (count[k] ? 1 / (1 + Math.exp(Math.min(500, (2 * (y[k] - z[k] - (2 * spread - mean))) / spread))) : 0));
    let [moved, all] = [0, 0];
    for (let k = 0; k < steps; k++) [moved, all] = [moved + (now[k] - w[k]) ** 2, all + w[k] ** 2];
    w = now;
    z = whittaker(y, w, lambda);
    if (moved < 1e-6 * all) break;
  }
  return z;
}

/**
 * A smooth curve under bands that point upwards, after S.-J. Baek and others: what lies above the curve counts less and
 * less, until only the readings between the bands decide. `width` is that of the widest band, in the unit of `x`.
 */
export function smoothBaseline({ x, y }: Points, width: number): Float64Array | null {
  const n = x.length;
  const span = x[n - 1] - x[0];
  if (n < 20 || !(width > 0) || !(span > 0)) return null;
  // even steps, and nothing to go by where there are no readings
  const steps = Math.min(MOST, n);
  const step = span / (steps - 1);
  const [sum, at, count] = [new Float64Array(steps), new Float64Array(steps), new Float64Array(steps)];
  for (let i = 0; i < n; i++) {
    const k = Math.round((x[i] - x[0]) / step);
    [sum[k], at[k], count[k]] = [sum[k] + y[i], at[k] + (x[i] - x[0]) / step, count[k] + 1];
  }
  const full = [...count.keys()].filter((k) => count[k]);
  const means = { x: Float64Array.from(full, (k) => at[k] / count[k]), y: Float64Array.from(full, (k) => sum[k] / count[k]) };
  // the mean of the readings in a step seldom lies at its middle, which matters where the spectrum is steep
  const even = new Float64Array(steps);
  for (const k of full) even[k] = valueAt(means, Math.min(Math.max(k, means.x[0]), means.x[means.x.length - 1]));
  const lambda = Math.min(1e11, ((WIDER * width) / (2 * Math.PI * step)) ** 4);
  // a stiff curve misses the tops of a strong background by a little, and that is caught by going over what is left
  const z = new Float64Array(steps);
  for (let pass = 0; pass < PASSES; pass++) {
    const more = below(even.map((v, k) => v - z[k]), count, lambda);
    for (let k = 0; k < steps; k++) z[k] += more[k];
  }
  return x.map((v) => {
    const s = (v - x[0]) / step;
    const k = Math.min(steps - 2, Math.floor(s));
    return z[k] + (s - k) * (z[k + 1] - z[k]);
  });
}

/* ---------- scattered light ---------- */

export interface Scatter {
  /** Absorbance at 1 nm, and the power of the wavelength that it falls with. */
  size: number;
  power: number;
}

/**
 * Light scattered by particles, as a power of the wavelength, fitted where nothing is absorbed. Taken on logarithms,
 * where each reading counts by the square of its absorbance, so that the noise of all is alike.
 */
export function scatterIn(nm: ArrayLike<number>, a: ArrayLike<number>, [from, to]: [number, number]): Scatter | null {
  let [n, s, sx, sy, sxx, sxy] = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < nm.length; i++) {
    if (nm[i] < from || nm[i] > to || !(a[i] > 0)) continue;
    const [u, v, w] = [Math.log(nm[i]), Math.log(a[i]), a[i] ** 2];
    [n, s, sx, sy, sxx, sxy] = [n + 1, s + w, sx + w * u, sy + w * v, sxx + w * u * u, sxy + w * u * v];
  }
  const d = s * sxx - sx * sx;
  if (n < 5 || !(d > 1e-12 * s * sxx)) return null;
  const slope = (s * sxy - sx * sy) / d;
  return { size: Math.exp((sy - slope * sx) / s), power: -slope };
}

export const scatterAt = ({ size, power }: Scatter, nm: number): number => size * nm ** -power;

/* ---------- spikes ---------- */

/** A cosmic ray strikes at most this many readings beside each other. */
export const STRUCK = 4;
/** Readings around a place that tell how much noise there is, on either side. */
const AROUND = 40;

const middle = (v: number[]): number => v.sort((a, b) => a - b)[v.length >> 1];

/**
 * Single readings, or up to four beside each other, that stand alone. A band has slopes on both sides, even a sharp one,
 * and a spike has none: the readings beside it lie where they would without it. `least` is how many times the noise it
 * has to stand above them.
 */
export function spikesIn({ y }: Points, least: number): { from: number; to: number }[] {
  const n = y.length;
  if (n < 20) return [];
  // the noise around each place, from how far each reading is off the middle of those beside it
  const off = Float64Array.from(y, (v, i) => (i > 0 && i < n - 1 ? Math.abs(v - (y[i - 1] + y[i + 1]) / 2) : 0));
  const noise = new Float64Array(n);
  for (let i = 0; i < n; i += 8) {
    const [a, b] = [Math.max(1, i - AROUND), Math.min(n - 1, i + AROUND)];
    // the scatter of v - (a + b) / 2 is the square root of 1.5 times that of a single reading
    noise.fill(middle(Array.from(off.subarray(a, b))) / 0.6745 / Math.sqrt(1.5), i, i + 8);
  }
  const all = middle(Array.from(off.subarray(1, n - 1))) / 0.6745 / Math.sqrt(1.5);
  const out: { from: number; to: number; over: number }[] = [];
  for (let from = 1; from < n - 1; from++) {
    let best: (typeof out)[number] | undefined;
    for (let to = from; to < Math.min(n - 1, from + STRUCK); to++) {
      const [left, right] = [from - 1, to + 1];
      const line = (i: number) => y[left] + ((y[right] - y[left]) * (i - left)) / (right - left);
      let [top, low] = [-Infinity, Infinity];
      for (let i = from; i <= to; i++) [top, low] = [Math.max(top, y[i] - line(i)), Math.min(low, y[i] - line(i))];
      const s = Math.max(noise[from], 0.3 * all);
      if (!(top > least * s) || low < 0) continue;
      // both sides have to be level, but for the noise, or it is the top of a band
      const slope = (a: number, b: number) => (a < 0 || b > n - 1 ? 0 : Math.abs(y[a] - y[b]));
      const most = Math.max(0.08 * top, 3.5 * Math.SQRT2 * s);
      if (slope(from - 2, left) > most || slope(right, to + 2) > most || Math.abs(y[right] - y[left]) > Math.max(0.25 * top, most)) continue;
      if (3.5 * Math.SQRT2 * s > 0.35 * top) continue;
      // a narrow band rises a little on both sides of its top, which the two together show better than each alone
      const rise = (y[left] - (left > 0 ? y[left - 1] : y[left]) + y[right] - (right < n - 1 ? y[right + 1] : y[right])) / 2;
      if (rise > Math.max(0.06 * top, 1.8 * s)) continue;
      if (!best || top > best.over * 1.02) best = { from, to, over: top };
    }
    if (best) {
      // readings at its ends that are where they would be without it can stay
      const over = (i: number, { from: a, to: b }: { from: number; to: number }) => y[i] - (y[a - 1] + ((y[b + 1] - y[a - 1]) * (i - a + 1)) / (b - a + 2));
      const least = 4 * Math.max(noise[from], 0.3 * all);
      while (best.from < best.to && over(best.from, best) < least) best.from++;
      while (best.from < best.to && over(best.to, best) < least) best.to--;
      out.push(best);
      from = best.to;
    }
  }
  return out.map(({ from, to }) => ({ from, to }));
}

/** The readings with straight lines in the place of spikes. */
export function without({ x, y }: Points, spikes: { from: number; to: number }[]): Float64Array {
  const out = y.slice();
  for (const { from, to } of spikes) {
    const [a, b] = [from - 1, to + 1];
    for (let i = from; i <= to; i++) out[i] = y[a] + ((y[b] - y[a]) * (x[i] - x[a])) / (x[b] - x[a] || 1);
  }
  return out;
}
