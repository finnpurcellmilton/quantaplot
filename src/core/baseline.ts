import { noise } from "./fit";
import { valueAt, type Points } from "./process";

/*
 * What lies under the bands of a spectrum: fluorescence under Raman bands, light that was scattered and not absorbed,
 * and single readings that a cosmic ray threw up.
 */

/* ---------- a smooth curve ---------- */

/** The spectrum is brought onto at most this many even steps, which is plenty for a curve that bends slowly. */
const MOST = 1500;
/** How far to each side a reading is compared, in widths of the widest band. This and the next were found by trying them on made-up spectra. */
const REACH = 2;
/** How many times wider than the widest band the bends are that the curve can follow across a band. */
const WIDER = 6;
/** Readings this many times the noise above their surroundings belong to a band. */
const ABOVE = 3;
/** What the comparison itself may be out, as a share of how much the background changes. */
const MISSED = 0.003;
/** Under a strong background the comparison misses a little of each bend, which shows in what is left, so that is gone over again. */
const PASSES = 2;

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

/** Means over a reading and up to `h` beside it on both sides, fewer near the ends. */
function running(y: Float64Array, h: number): Float64Array {
  const n = y.length;
  const sum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + y[i];
  return y.map((_, i) => {
    const r = Math.min(h, i, n - 1 - i);
    return (sum[i + r + 1] - sum[i - r]) / (2 * r + 1);
  });
}

/**
 * Cut down whatever stands above the line, or the curve, through its neighbours: far ones first and then nearer ones.
 * Bands go and the bends of the background stay, after C. G. Ryan and others, and M. Morháč and others for the curve.
 */
function clipped(y: Float64Array, reach: number): Float64Array {
  const n = y.length;
  let v = y;
  for (let p = Math.min(reach, (n - 1) >> 1); p > 0; p--) {
    const q = p >> 1;
    const now = v.slice();
    for (let i = p; i < n - p; i++) {
      const line = (v[i - p] + v[i + p]) / 2;
      const bend = q ? (4 * (v[i - q] + v[i + q]) - v[i - p] - v[i + p]) / 6 : line;
      now[i] = Math.min(v[i], Math.max(line, bend));
    }
    v = now;
  }
  return v;
}

/**
 * A smooth curve under bands that point upwards. Each reading is compared with its surroundings to tell whether it
 * belongs to a band, and a curve is then drawn through the others. Judging that from the curve itself, as is often done,
 * goes wrong where the background bends more than the curve can. `width` is that of the widest band, in the unit of `x`.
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
  // means over a tenth of the width, so that noise doesn't pull the comparison down
  const h = Math.max(1, Math.round(width / step / 10));
  const far = Math.max(1, Math.round((REACH * width) / step));
  const z = new Float64Array(steps);
  for (let pass = 0; pass < PASSES; pass++) {
    const left = even.map((v, k) => v - z[k]);
    const mean = running(left, h);
    const ground = clipped(mean, far);
    const [low, high] = ground.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, -Infinity]);
    const loose = Math.max((ABOVE * noise(even)) / Math.sqrt(2 * h + 1), MISSED * (high - low), 1e-12 * Math.max(Math.abs(low), Math.abs(high)));
    // a trace of weight across the bands keeps the sums sound where there is nothing else for a long way
    const more = whittaker(left, count.map((c, k) => (c ? (mean[k] - ground[k] <= loose ? 1 : 1e-6) : 0)), lambda);
    for (let k = 0; k < steps; k++) z[k] += more[k];
  }
  return x.map((v) => {
    const s = (v - x[0]) / step;
    const k = Math.min(steps - 2, Math.floor(s));
    return z[k] + (s - k) * (z[k + 1] - z[k]);
  });
}

/** The filter's edge reaches at most this far beside the start, and slopes are taken over this much, in cm⁻¹. */
const EDGE = 60;
const SLOPE = 5;
/** Less than this share of what follows is as good as no light. */
const DARK = 0.3;

/**
 * Where a Raman spectrum begins in earnest, or null. A filter keeps the light of the laser out, and the readings at its
 * edge fall away, which has nothing to do with the sample. They rise steeply at first and then level off, while the
 * side of a band gets steeper. And what follows stays up, or the start would lie in a band.
 */
export function filterEdge({ x, y }: Points): number | null {
  const n = x.length;
  const m = Math.max(4, x.findIndex((v) => v >= x[0] + SLOPE));
  if (n < 10 * m || !(x[0] < 400)) return null;
  const rise = (i: number) => {
    let [sx, sy, sxx, sxy] = [0, 0, 0, 0];
    for (let k = i; k < i + m; k++) [sx, sy, sxx, sxy] = [sx + x[k], sy + y[k], sxx + x[k] * x[k], sxy + x[k] * y[k]];
    return (m * sxy - sx * sy) / (m * sxx - sx * sx);
  };
  const level = (i: number) => y.slice(i, i + m).reduce((a, b) => a + b, 0) / m;
  /** Where the slope from here on has all but gone, if what follows stays up. */
  const levels = (from: number): number | null => {
    const steep = rise(from);
    if (!(steep > 0)) return null;
    for (let i = from + 1; i + 2 * m < n && x[i] < x[0] + EDGE; i++) {
      const now = rise(i);
      if (now > 1.5 * steep) return null;
      if (now > steep / 4) continue;
      const [low, high] = [(y[0] + y[1]) / 2, level(i)];
      if (high - low < Math.max(5 * noise(y), 0.08 * Math.abs(high))) return null;
      for (let k = i; k + m < n && x[k] < x[i] + EDGE; k++) if (level(k) < (low + high) / 2) return null;
      return i;
    }
    return null;
  };
  const near = levels(0);
  if (near !== null) return x[near];
  // recorded from further inside the filter it is dark at first, so the steepest part comes later
  let steepest = 0;
  for (let i = 1; i + m < n && x[i] < x[0] + EDGE; i++) if (rise(i) > rise(steepest)) steepest = i;
  const far = levels(steepest);
  return far !== null && (y[0] + y[1]) / 2 < DARK * level(far) ? x[far] : null;
}

/** How much of what lies apart from the curve, noise aside, lies below it, where nothing should be. A few stray readings don't count. */
export function sunk(y: ArrayLike<number>, z: ArrayLike<number>): number {
  const loose = 3 * noise(y);
  let [above, under, many] = [0, 0, 0];
  for (let i = 0; i < y.length; i++) {
    const d = y[i] - z[i];
    if (d > loose) above += d - loose;
    else if (d < -loose) [under, many] = [under - d - loose, many + 1];
  }
  return many > 0.01 * y.length ? under / (above + under) : 0;
}

/* ---------- scattered light ---------- */

export interface Scatter {
  /** Absorbance at 1 nm, and the power of the wavelength that it falls with. */
  size: number;
  power: number;
  /** How much of the absorbance at shorter wavelengths this is, from 0 to 1. */
  share: number;
  /** The power that fits best, whether scattering can have it or not, and the standard error that noise gives it. */
  best: number;
  unsure: number;
  /** Where the scattering would be more than the whole absorbance with that power (or with 4), so that it had to be lower. */
  over?: number;
  /** From here down it is more than the readings, which are too noisy or too strong there to hold it back. */
  past?: number;
}

/** Small particles scatter with the fourth power of the wavelength (Rayleigh), larger ones with a lower one. */
export const STEEPEST = 4;
/** Something still absorbs where the spectrum falls faster. The last of a band makes it seem a little steeper too, and so does noise. */
export const tooSteep = (s: Scatter): boolean => s.best - 2 * s.unsure > STEEPEST + 0.3;
/** Where a spectrum is taken to absorb nothing, until the user says otherwise: the fifth of it at the longest wavelengths. */
export const quietPart = (from: number, to: number): [number, number] => [Number((to - (to - from) / 5).toPrecision(4)), Number(to.toPrecision(4))];
/** This share of the highest absorbance the scattering may be above the spectrum, for a baseline that isn't quite right. */
const LOOSE = 0.01;
/** Where a spectrum has this much noise, in absorbance, and `NOISIER` times that of the rest, too little light came through. */
const NOISY = 0.02;
/** Above this absorbance less than a thousandth of the light comes through. */
const OPAQUE = 3;
const NOISIER = 6;
/** Readings that are averaged before the scattering is held against them, on either side, and that tell how much noise there is. */
const BESIDE = 7;

const NOTHING = "The absorbance in the range for scattered light isn\u2019t above zero, so there is nothing to subtract and that step was left out.";

/**
 * Light scattered by particles, as a power of the wavelength, fitted where nothing is absorbed. No particles scatter with
 * more than the fourth power, and nobody can take off more than there is: the power is lowered until the scattering stays
 * within the spectrum, down to `least` nm. Without any scattering to be found, what the user should know instead.
 */
export function scatterIn(nm: ArrayLike<number>, a: ArrayLike<number>, [from, to]: [number, number], least = 0): Scatter | string {
  const order = Array.from(nm, (_, i) => i).filter((i) => Number.isFinite(a[i]) && nm[i] > 0).sort((i, j) => nm[j] - nm[i]);
  const inside = order.filter((i) => nm[i] >= from && nm[i] <= to);
  if (inside.length < 5) return "There are too few readings in the range for scattered light, so that step was left out.";
  const mid = Math.sqrt(nm[inside[0]] * nm[inside[inside.length - 1]]);
  const logs = inside.map((i) => Math.log(nm[i] / mid));
  // for each power, the absorbance in the middle of the range that fits best, and what is left over
  const fit = (power: number): { size: number; left: number } => {
    let [top, under] = [0, 0];
    const f = logs.map((u) => Math.exp(-power * u));
    f.forEach((v, k) => ([top, under] = [top + v * a[inside[k]], under + v * v]));
    const size = top / under;
    return { size, left: f.reduce((sum, v, k) => sum + (a[inside[k]] - size * v) ** 2, 0) };
  };
  const flat = fit(0);
  const loose = noise(inside.map((i) => a[i]));
  if (flat.size > OPAQUE) return `The absorbance in the range for scattered light is ${flat.size.toFixed(1)}. Hardly any light comes through such a sample, so the step was left out. Measure it diluted.`;
  if (!(flat.size > (3 * loose) / Math.sqrt(inside.length)) || !(mid < nm[inside[0]])) return NOTHING;
  let best = 0;
  for (let step = 2, at = 5; step > 0.0001; step /= 4) {
    // from −11 to 21 at first, then ever closer around the best
    const tries = Array.from({ length: 17 }, (_, k) => at + (k - 8) * step);
    best = at = tries.reduce((m, v) => (fit(v).left < fit(m).left ? v : m));
  }
  // for readings that are spread evenly over the range
  const unsure = (loose / Math.sqrt(inside.length) / flat.size) * ((Math.sqrt(12) * mid) / (nm[inside[0]] - nm[inside[inside.length - 1]]));
  // fewer towards the ends, as many on one side as on the other, so that a slope doesn't shift them
  const beside = (list: number[], k: number) => Math.min(BESIDE, k, list.length - 1 - k);
  const means = (list: number[]) =>
    list.map((_, k) => {
      const near = list.slice(k - beside(list, k), k + beside(list, k) + 1);
      return near.reduce((sum, i) => sum + a[i], 0) / near.length;
    });
  // with another power than the best one the curve would leave the spectrum at one end of the range, so it is lowered to touch it
  const within = means(inside);
  const sizeOf = (power: number) => Math.min(fit(power).size, ...within.map((v, k) => (v + (3 * loose) / Math.sqrt(2 * beside(inside, k) + 1)) * Math.exp(power * logs[k])));
  const said = (power: number, over?: number): Scatter | string => {
    const size = sizeOf(power) * mid ** power;
    if (!(size > 0)) return NOTHING;
    let [taken, whole] = [0, 0];
    for (let k = 0; k < end; k++) if (!lost.has(k)) [taken, whole] = [taken + size * nm[shorter[k]] ** -power, whole + mean[k]];
    // most of the readings around it, since a few that ran off the scale would raise their mean
    const past = shorter.findIndex((i, k) => {
      if (k < end && !lost.has(k)) return false;
      const near = shorter.slice(Math.max(0, k - BESIDE), k + BESIDE + 1);
      return 2 * near.filter((j) => size * nm[i] ** -power - a[j] > spare + NOISY).length > near.length;
    });
    return { size, power, best, unsure, share: whole > 0 ? Math.min(1, taken / whole) : 1, ...(over !== undefined && { over }), ...(past >= 0 && { past: nm[shorter[past]] }) };
  };

  // what the scattering has to stay within: the spectrum at shorter wavelengths, as far as it can be trusted
  const shorter = order.filter((i) => nm[i] < from && nm[i] >= least);
  const mean = means(shorter);
  const usual = noise(order.map((i) => a[i]));
  // it ends where most of what follows is noise, while a band too strong to measure is only passed over
  let [end, calm] = [shorter.length, 0];
  const lost = new Set<number>();
  for (let k = Math.floor((shorter.length - 1) / BESIDE) * BESIDE; k >= 0; k -= BESIDE) {
    const here = noise(shorter.slice(Math.max(0, k - BESIDE), k + BESIDE + 1).map((i) => a[i]));
    const bad = here > NOISY && here > NOISIER * usual;
    calm += bad ? -1 : 1;
    if (bad) for (let j = k - BESIDE; j <= k + BESIDE; j++) lost.add(j);
    if (bad && calm < 0) [end, calm] = [Math.max(0, k - BESIDE), 0];
  }
  const highest = (upTo: number) => mean.slice(0, upTo).reduce((m, v, k) => (v > mean[m] ? k : m), 0);
  const slack = () => 3 * loose + LOOSE * Math.max(flat.size, mean[highest(end)] ?? 0);
  // where it turns down to below zero, the blank absorbed more than the sample. Worked out once, as it looks through all readings
  const deep = -slack();
  const sinks = mean.findIndex((v, k) => k < end && !lost.has(k) && v < deep);
  if (sinks >= 0) end = highest(sinks);
  const spare = slack();
  const above = (power: number): number => {
    const size = sizeOf(power);
    let [worst, most] = [-1, spare];
    for (let k = 0; k < end; k++) {
      const d = size * (nm[shorter[k]] / mid) ** -power - mean[k];
      if (d > most && !lost.has(k)) [worst, most] = [k, d];
    }
    return worst;
  };
  const wanted = Math.min(STEEPEST, Math.max(0, best));
  const over = above(wanted);
  if (over < 0) return said(wanted);
  const lower = above(0);
  if (lower >= 0) return `The absorbance in the range for scattered light is higher than near ${Math.round(nm[shorter[lower]])} nm. So something absorbs in that range, and the step was left out. Choose another one.`;
  let [low, high] = [0, wanted];
  while (high - low > 0.001) {
    const half = (low + high) / 2;
    if (above(half) < 0) low = half;
    else high = half;
  }
  return said(low, nm[shorter[over]]);
}

export const scatterAt = ({ size, power }: Pick<Scatter, "size" | "power">, nm: number): number => size * nm ** -power;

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
      // sharp bands are three readings wide too, and losing one of those is worse than leaving a small spike
      if (!(top > (to - from > 1 ? 2 : 1) * least * s) || low < 0) continue;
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
