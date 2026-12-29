import { errors, heights, likeness, minimise, type Problem } from "./leastsq";
import { radiationOf, spacingAt } from "./powder";
import type { Points } from "./process";
import type { Radiation, Spectrum } from "./types";
import { toTwoTheta } from "./units";

/* The peaks of a powder pattern: finding them against the noise, at any width, and fitting each with its Kα₂ partner. */

const middle = (v: number[]): number => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0;

/** A pattern against 2θ, whichever way it was stored. */
export function asAngles(t: Pick<Spectrum, "x" | "y" | "xUnit" | "radiation">): Points & { radiation: Radiation } {
  let radiation = radiationOf(t);
  if (t.xUnit !== "q") return { x: t.x, y: t.y, radiation };
  // without the true wavelength, one that reaches this far has to do
  const last = t.x[t.x.length - 1];
  if (!((last * radiation.first) / (4 * Math.PI) < 0.95)) radiation = { first: (4 * Math.PI * 0.7) / last, guessed: true };
  return { x: t.x.map((q) => toTwoTheta(q, radiation.first)), y: t.y, radiation };
}

/** The mean of the readings within `half` places, for a rough level. */
function level(y: ArrayLike<number>, half: number): Float64Array {
  const sums = new Float64Array(y.length + 1);
  for (let i = 0; i < y.length; i++) sums[i + 1] = sums[i] + y[i];
  return Float64Array.from({ length: y.length }, (_, i) => {
    const [a, b] = [Math.max(0, i - half), Math.min(y.length, i + half + 1)];
    return (sums[b] - sums[a]) / (b - a);
  });
}

/**
 * The uncertainty of every reading. Counts scatter by the square root of their number, and other values in proportion to
 * it, unless a background was taken off: then the scatter that it left stays the same everywhere.
 */
export function uncertainty({ y }: Pick<Points, "y">): Float64Array {
  const n = y.length;
  const soft = level(y, 1);
  const blocks = Math.max(1, Math.min(40, Math.floor(n / 25)));
  const [scatter, height]: number[][] = [[], []];
  for (let b = 0; b < blocks; b++) {
    const [from, to] = [Math.floor((b * n) / blocks), Math.floor(((b + 1) * n) / blocks)];
    // smoothed readings are like their neighbours, so those further apart say more about the noise
    const spread = [1, 3].map((lag) => {
      const off: number[] = [];
      for (let i = from + lag; i < to - lag; i++) off.push(Math.abs(y[i] - (y[i - lag] + y[i + lag]) / 2));
      return off.length ? middle(off) / 0.6745 / Math.sqrt(1.5) : 0;
    });
    scatter.push(Math.max(...spread) ** 2);
    height.push(middle(Array.from(y.subarray(from, to))));
  }
  const whole = y.every((v) => v === Math.round(v));
  const lowest = y.reduce((a, v) => Math.min(a, v), Infinity);
  const top = y.reduce((a, v) => Math.max(a, v), 0);
  const quiet = middle(scatter);
  const ratios = scatter.flatMap((v, i) => (height[i] > 0 ? [v / height[i]] : []));
  if (lowest >= 0 && ratios.length > blocks / 2) {
    // counts can't scatter less than chance makes them, and a pattern without any noise still needs a scale
    const per = Math.max(middle(ratios), whole && top > 20 ? 0.5 : 1e-9 * top);
    const least = Math.max(middle(height), 1e-3 * top) * 0.05;
    return soft.map((v) => Math.sqrt(per * Math.max(v, least, whole ? 1 : 0)));
  }
  const floor = Math.max(quiet, (1e-4 * top) ** 2);
  return soft.map((v) => Math.sqrt(floor + (whole ? Math.max(v, 0) : (0.01 * v) ** 2)));
}

/** The values times those so many places further on, added up. */
const alike = (v: ArrayLike<number>, lag: number): number => {
  let sum = 0;
  for (let i = 0; i + lag < v.length; i++) sum += v[i] * v[i + lag];
  return sum;
};

/** Differences of the third order between neighbours. They hold the noise, and next to nothing of the shape of peaks. */
const thirds = (v: ArrayLike<number>): number[] => Array.from({ length: Math.max(0, v.length - 3) }, (_, i) => v[i] - 3 * v[i + 1] + 3 * v[i + 2] - v[i + 3]);

/** What a smoothing filter makes of a single reading: the middle of a polynomial of this order, fitted to so many readings. Order 0 is their mean. */
function filter(window: number, order: number): number[] {
  const u = Array.from({ length: window }, (_, i) => ((2 * i - window + 1) / window) ** 2);
  // the powers one after the other, each less what those before it say already
  const parts: number[][] = [];
  for (let power = 0; power <= order / 2; power++) {
    let v = u.map((q) => q ** power);
    for (const p of parts) {
      const share = v.reduce((s, q, i) => s + q * p[i], 0);
      v = v.map((q, i) => q - share * p[i]);
    }
    const size = Math.hypot(...v);
    parts.push(v.map((q) => q / size));
  }
  return u.map((_, i) => parts.reduce((s, p) => s + p[i] * p[window >> 1], 0));
}

const WIDEST = 101;

/**
 * How many times greater the noise of a pattern is than its scatter says, if it was smoothed before it came here, and 1 for one as recorded.
 * Smoothing makes neighbours alike. They tell the same thing several times, and what is left of the noise looks like peaks.
 * A filter takes in one reading as it drops another, so differences that lie one window apart are opposite to each other. That echo
 * shows the usual filters (a mean, or a polynomial after Savitzky and Golay), but none that has no sharp ends, such as a Gaussian.
 */
export function hidden(y: Float64Array, sigma: Float64Array): number {
  if (y.length < 200) return 1;
  const unlike = thirds(y).map((v, i) => v / sigma[i + 1]);
  const usual = middle(unlike.map(Math.abs)) / 0.6745;
  const echo = (v: number[]) => Array.from({ length: WIDEST + 2 }, (_, i) => alike(v, i + 1) / alike(v, 0));
  // very sharp lines stand out even here
  const seen = echo(unlike.map((v) => Math.min(Math.max(v, -3 * usual), 3 * usual)));
  let [least, more] = [Infinity, 1];
  for (let window = 1; window <= WIDEST; window++) for (const order of [0, 2, 4]) {
    if (order && (window % 2 === 0 || window < order + 3)) continue;
    const left = thirds([0, 0, 0, ...filter(window, order), 0, 0, 0]);
    const off = echo(left).reduce((s, v, i) => s + (v - seen[i]) ** 2, 0);
    // `uncertainty` takes the larger of two estimates, which is a tenth more in the middle
    if (off < least) [least, more] = [off, window > 1 ? (1.1 * usual) / Math.sqrt(alike(left, 0)) : 1];
  }
  return least < 0.3 * alike(seen, 0) ? Math.max(1, more) : 1;
}

interface Seen {
  /** Place in the readings, and width in places. */
  at: number;
  width: number;
  sure: number;
}

const FWHM = 2.3548;

/**
 * Places where the pattern bulges upwards by more than chance allows. Each width is looked for by itself, so sharp
 * peaks and the wide ones of quantum dots are both found, and a sloping background is not.
 */
function bulges(y: Float64Array, sigma: Float64Array, widest: number, least = 5): Seen[] {
  const n = y.length;
  const maps: { width: number; sure: Float64Array }[] = [];
  for (let width = 3; width <= widest; width *= 1.4) {
    // for wide peaks a few averaged readings do
    const by = Math.max(1, Math.floor(width / 12));
    const s = width / FWHM / by;
    const half = Math.ceil(4 * s);
    const kernel = Array.from({ length: 2 * half + 1 }, (_, k) => {
      const u = (k - half) / s;
      return (1 - u * u) * Math.exp((-u * u) / 2);
    });
    const mean = kernel.reduce((a, b) => a + b, 0) / kernel.length;
    kernel.forEach((v, k) => (kernel[k] = v - mean));
    const m = Math.floor(n / by);
    if (m < 5) break;
    const [value, variance] = [new Float64Array(m), new Float64Array(m)];
    for (let i = 0; i < m; i++) for (let k = 0; k < by; k++) {
      value[i] += y[i * by + k] / by;
      variance[i] += sigma[i * by + k] ** 2 / (by * by);
    }
    // past the ends the pattern is taken to go on in a straight line, on average
    const beyond = (i: number) => (i < 0 ? 2 * value[0] - value[Math.min(m - 1, -i)] : i >= m ? 2 * value[m - 1] - value[Math.max(0, 2 * m - 2 - i)] : value[i]);
    const small = Float64Array.from({ length: m }, (_, i) => {
      let [sum, noise] = [0, 0];
      for (let k = -half; k <= half; k++) {
        sum += kernel[k + half] * beyond(i + k);
        noise += kernel[k + half] ** 2 * variance[Math.min(m - 1, Math.max(0, i + k))];
      }
      return sum / Math.sqrt(noise);
    });
    maps.push({ width, sure: Float64Array.from({ length: n }, (_, i) => small[Math.min(m - 1, Math.floor(i / by))]) });
  }
  /*
   * Every bulge is followed from narrow widths to wide ones, and counts where it stands out most. Where two become one,
   * both have ended and a new one begins, so that peaks that overlap are kept as well as the hump that they make together.
   */
  const done: Seen[] = [];
  let open: { best: Seen; at: number }[] = [];
  for (const { width, sure } of maps) {
    const near = Math.max(1, Math.round(width / 3));
    const tops: number[] = [];
    for (let i = 1; i < n - 1; i++) {
      if (sure[i] < least || sure[i] < sure[i - 1] || sure[i] < sure[i + 1]) continue;
      let best = true;
      for (let k = Math.max(0, i - near); k <= Math.min(n - 1, i + near) && best; k++) if (sure[k] > sure[i] || (sure[k] === sure[i] && k < i)) best = false;
      if (best) tops.push(i);
    }
    const into = new Map<number, typeof open>(tops.map((i) => [i, []]));
    for (const o of open) {
      const to = tops.reduce((a, i) => (Math.abs(i - o.at) < Math.abs(a - o.at) ? i : a), -Infinity);
      if (Math.abs(to - o.at) <= Math.max(2, 0.75 * width)) into.get(to)!.push(o);
      else done.push(o.best);
    }
    open = tops.map((i) => {
      const from = into.get(i)!.sort((a, b) => b.best.sure - a.best.sure);
      const here = { at: i, width, sure: sure[i] };
      // a ripple that comes along with a real peak doesn't end it
      const joined = from.length > 1 && from[1].best.sure > Math.max(6, 0.12 * from[0].best.sure);
      if (joined) done.push(...from.map((o) => o.best));
      else done.push(...from.slice(1).map((o) => o.best));
      const best = !joined && from.length && from[0].best.sure >= here.sure ? from[0].best : here;
      return { best, at: i };
    });
  }
  done.push(...open.map((o) => o.best));
  return done.sort((a, b) => b.sure - a.sure);
}

export interface XrdPeak {
  /** 2θ of the Kα₁ part, in degrees. */
  at: number;
  error: number;
  /** In Å. */
  d: number;
  /** Full width at half maximum in degrees of 2θ, of Kα₁ alone. */
  width: number;
  widthError: number;
  /** The Lorentzian part of its shape. */
  mix: number;
  /** Above the background. */
  height: number;
  area: number;
  /** Of the strongest peak, from 0 to 1, by area. */
  share: number;
  /** Height over its uncertainty. */
  sure: number;
}

export interface PeakFit {
  peaks: XrdPeak[];
  /** The fitted peaks on their background. */
  total: Float64Array;
  under: Float64Array;
}

const GAUSS = Math.sqrt(Math.PI / (4 * Math.LN2));
const FOUR_LN2 = 4 * Math.LN2;

/** Kα₁ and Kα₂ together, with Kα₁ at a height of 1. */
function twin(x: Float64Array, at: number, width: number, mix: number, r: Radiation): Float64Array {
  const sin = (Math.sin((at * Math.PI) / 360) * (r.second ?? 0)) / r.first;
  const second = r.second && sin < 1 ? (2 * Math.asin(sin) * 180) / Math.PI : NaN;
  const one = (v: number) => {
    const z = v / width;
    return mix / (1 + 4 * z * z) + (Math.abs(z) < 4 ? (1 - mix) * Math.exp(-FOUR_LN2 * z * z) : 0);
  };
  return x.map((v) => one(v - at) + (second === second ? 0.5 * one(v - second) : 0));
}

const cache = new WeakMap<Float64Array, { first: number; second?: number; fit: PeakFit }>();

/** Every peak that stands out, from low angle to high. */
export function xrdPeaks(t: Pick<Spectrum, "x" | "y" | "xUnit" | "radiation">): PeakFit {
  const p = asAngles(t);
  const { first, second } = p.radiation;
  const had = cache.get(t.y);
  if (had && had.first === first && had.second === second) return had.fit;
  const fit = work(p, p.radiation);
  cache.set(t.y, { first, second, fit });
  return fit;
}

function work(p: Points, r: Radiation): PeakFit {
  const n = p.x.length;
  const none: PeakFit = { peaks: [], total: p.y, under: p.y };
  if (n < 30) return none;
  const step = (p.x[n - 1] - p.x[0]) / (n - 1);
  const seenNoise = uncertainty(p);
  const more = hidden(p.y, seenNoise);
  const sigma = seenNoise.map((v) => v * more);
  const widest = Math.min(n / 3, 7 / step);
  const fitted = (q: Part): Seen[] => q.peaks.map((k) => ({ at: nearest(p.x, k.at), width: k.width / step, sure: k.sure }));
  let best = fitAll(p, sigma, thin(bulges(p.y, sigma, widest), r, p.x, step), r, step, more);
  let last = best;
  // what a round leaves standing shows the peaks that hid beside others. The second goes on from the first even where that spoilt something: it often takes both
  for (let round = 0; round < 2; round++) {
    const rest = p.y.map((v, i) => v - last.total[i]);
    const wide = last.peaks.map((q) => q.width / step);
    const others = bulges(rest, sigma.map((v, i) => Math.hypot(v, 0.03 * Math.max(0, last.total[i] - last.under[i]))), Math.min(widest, 2 * Math.max(6, ...wide)), 6).filter((q) => last.peaks.every((k) => {
      // one that is much narrower can be one of two that were taken for a single wide peak
      const apart = q.width * step < 0.5 * k.width ? 0.25 : 0.45;
      return Math.abs(k.at - p.x[q.at]) > apart * Math.max(k.width, q.width * step);
    }));
    if (!others.length) break;
    last = fitAll(p, sigma, [...fitted(last), ...others.slice(0, 12)], r, step, more);
    best = better(best, last, p, sigma);
  }
  // the widths so far come from a rough search, and they set the limits and the steps of the fit, so once more with the fitted ones
  if (best.peaks.length) best = better(best, fitAll(p, sigma, fitted(best), r, step, more), p, sigma, true);
  const top = Math.max(0, ...best.peaks.map((q) => q.area));
  return { ...best, peaks: best.peaks.map((q) => ({ ...q, share: q.area / top })) };
}

function nearest(x: Float64Array, v: number): number {
  let [lo, hi] = [0, x.length - 1];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (x[mid] <= v) lo = mid;
    else hi = mid;
  }
  return v - x[lo] < x[hi] - v ? lo : hi;
}

/** Leave out what is the Kα₂ partner of a stronger peak, and one of two that lie within each other. */
function thin(all: Seen[], r: Radiation, x: Float64Array, step: number): Seen[] {
  const out: Seen[] = [];
  // two peaks side by side also look like a single one that is wider than both
  const seen = all.filter((q) => {
    const inside = all.filter((o) => o.width < 0.75 * q.width && Math.abs(o.at - q.at) < 0.75 * q.width && o.sure > Math.max(6, 0.12 * q.sure));
    const [left, right] = [Math.min(...inside.map((o) => o.at)), Math.max(...inside.map((o) => o.at))];
    return !(inside.length > 1 && right - left > 0.4 * q.width && left < q.at && right > q.at);
  });
  for (const q of seen) {
    const at = x[q.at];
    const covered = out.some((o) => {
      const apart = Math.abs(o.at - q.at);
      if (apart < 0.45 * Math.max(o.width, q.width) && q.width < 4 * o.width && o.width < 4 * q.width) return true;
      if (!r.second) return false;
      const sin = (Math.sin((x[o.at] * Math.PI) / 360) * r.second) / r.first;
      const partner = sin < 1 ? (2 * Math.asin(sin) * 180) / Math.PI : NaN;
      return Math.abs(partner - at) < Math.max(0.4 * o.width * step, 2 * step) && q.sure < 0.9 * o.sure;
    });
    if (!covered) out.push(q);
    if (out.length >= 80) break;
  }
  return out;
}

interface Part extends PeakFit {
  sum: number;
  /** The first and the last reading of each group of peaks that was fitted together. */
  spans: [number, number][];
}

/**
 * Two fits put together: the second counts in each stretch of peaks where it takes off 3% of all that the first left over, and where it
 * only `refines` the first, also where it is as close. New peaks can mend one place and spoil another, so a fit is neither taken nor left as a whole.
 */
function better(a: Part, b: Part, p: Points, sigma: Float64Array, refines = false): Part {
  const [total, under] = [Float64Array.from(b.total), Float64Array.from(b.under)];
  const off = (v: Float64Array, from: number, to: number) => {
    let sum = 0;
    for (let i = from; i <= to; i++) sum += ((p.y[i] - v[i]) / sigma[i]) ** 2;
    return sum;
  };
  const stretches: [number, number][] = [];
  for (const [from, to] of [...a.spans, ...b.spans].sort((q, k) => q[0] - k[0])) {
    const last = stretches.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else stretches.push([from, to]);
  }
  const kept = stretches.map(([from, to]) => {
    const [was, is] = [a, b].map((q) => q.peaks.filter((k) => k.at >= p.x[from] && k.at <= p.x[to]));
    const [before, after] = [a, b].map((q) => off(q.total, from, to));
    const later = after < before - 0.03 * a.sum || (refines && after < 1.05 * before && is.length >= was.length);
    if (!later) {
      total.set(a.total.subarray(from, to + 1), from);
      under.set(a.under.subarray(from, to + 1), from);
    }
    return { peaks: later ? is : was, spans: (later ? b : a).spans.filter((s) => s[0] >= from && s[1] <= to) };
  });
  return { peaks: kept.flatMap((k) => k.peaks), total, under, sum: off(total, 0, total.length - 1), spans: kept.flatMap((k) => k.spans) };
}

/** Fit peaks that reach into each other together, and the others one by one, each group on its own background. */
function fitAll(p: Points, sigma: Float64Array, seen: Seen[], r: Radiation, step: number, more: number): Part {
  const n = p.x.length;
  const sorted = [...seen].sort((a, b) => a.at - b.at);
  const groups: { from: number; to: number; of: Seen[] }[] = [];
  for (const q of sorted) {
    const reach = Math.max(2.6 * q.width, 8);
    const [from, to] = [Math.max(0, Math.round(q.at - reach)), Math.min(n - 1, Math.round(q.at + reach + (r.second ? 0.004 * (p.x[q.at] / step) : 0)))];
    const last = groups.at(-1);
    if (last && from <= last.to - 0.4 * Math.min(reach, last.to - last.from)) {
      last.to = Math.max(last.to, to);
      last.from = Math.min(last.from, from);
      last.of.push(q);
    } else groups.push({ from, to, of: [q] });
  }
  const lowest = level(p.y, Math.max(2, Math.round(0.5 / step))).reduce((a, v) => Math.min(a, v), Infinity);
  const floor = lowest > 0 ? 0.6 * lowest : lowest;
  const [total, under] = [level(p.y, Math.max(2, Math.round(0.3 / step))), level(p.y, Math.max(2, Math.round(0.3 / step)))];
  const peaks: XrdPeak[] = [];
  let sum = 0;
  for (const g of groups) {
    const done = fitGroup(p, sigma, g, r, step, floor, more);
    if (!done) continue;
    peaks.push(...done.peaks);
    total.set(done.total, g.from);
    under.set(done.under, g.from);
  }
  for (let i = 0; i < n; i++) sum += ((p.y[i] - total[i]) / sigma[i]) ** 2;
  // the same peak can come out of two groups that touch
  const kept = peaks.sort((a, b) => b.sure - a.sure).filter((q, i, all) => !all.slice(0, i).some((o) => Math.abs(o.at - q.at) < 0.25 * Math.max(o.width, q.width)));
  return { peaks: kept.sort((a, b) => a.at - b.at).map((q) => ({ ...q, share: 1 })), total, under, sum, spans: groups.map((g) => [g.from, g.to]) };
}

/** Bernstein's polynomials, which make any smooth curve, and never one below zero while none of them is. */
function hills(x: Float64Array, first: number, span: number, order: number): Float64Array[] {
  let times = 1;
  return Array.from({ length: order + 1 }, (_, k) => {
    if (k) times = (times * (order - k + 1)) / k;
    return x.map((v) => {
      const u = Math.min(1, Math.max(0, (v - first) / span));
      return times * u ** k * (1 - u) ** (order - k);
    });
  });
}

function fitGroup(p: Points, sigma: Float64Array, g: { from: number; to: number; of: Seen[] }, r: Radiation, step: number, floor: number, more: number): (PeakFit & { sum: number }) | null {
  // twenty readings across the narrowest peak are enough
  const by = Math.max(1, Math.floor(Math.min(...g.of.map((q) => q.width)) / 20));
  const count = Math.floor((g.to - g.from + 1) / by);
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  const w = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    let v = 0;
    for (let k = 0; k < by; k++) {
      const j = g.from + i * by + k;
      x[i] += p.x[j] / by;
      y[i] += p.y[j] / by;
      v += sigma[j] ** 2;
    }
    w[i] = by / Math.sqrt(v);
  }
  const span = x[count - 1] - x[0];
  const order = span > 45 ? 5 : span > 20 ? 4 : g.of.length > 1 || span > 8 ? 2 : 1;
  if (count < 2 * g.of.length + order + 3) return null;
  const base = hills(x, x[0], span, order);
  // the background can't be far below the lowest reading, or it would trade against wide peaks without end
  for (let i = 0; i < count; i++) y[i] -= floor;
  let of = g.of.map((q) => ({ at: p.x[q.at], width: q.width * step }));
  // most of the time only one peak changes, so the others are kept
  const kept = new Map<string, Float64Array>();
  const drawn = (at: number, width: number, mix: number): Float64Array => {
    const key = `${at} ${width} ${mix}`;
    const curve = kept.get(key) ?? twin(x, at, width, mix, r);
    if (kept.size > 400) kept.clear();
    kept.set(key, curve);
    return curve;
  };
  // a round without weak peaks is the last
  while (of.length) {
    const problem: Problem = {
      y,
      weight: w,
      start: [...of.flatMap((q) => [q.at, Math.log(q.width)]), 0.5],
      limits: [...of.flatMap((q): [number, number][] => [[q.at - 0.8 * q.width, q.at + 0.8 * q.width], [Math.log(Math.max(1.2 * step, 0.2 * q.width)), Math.log(Math.min(2.5 * q.width, 12))]]), [0, 1]],
      step: [...of.flatMap((q) => [0.01 * q.width, 0.01]), 0.01],
      positive: of.length + base.length,
      curves: (v) => [...of.map((_, k) => drawn(v[2 * k], Math.exp(v[2 * k + 1]), v[2 * of.length])), ...base],
    };
    const s = minimise(problem, 25, 1e-5);
    const e = errors(problem, s);
    const free = Math.max(1, count - s.p.length - s.scale.length);
    const off = y.map((v, i) => (v - s.curves.reduce((a, c, k) => a + s.scale[k] * c[i], 0)) * w[i]);
    const alike = likeness(off);
    // neighbours that are off alike tell the same thing twice, which takes the place of what smoothing hid
    const worse = (Math.max(1, more * Math.sqrt(s.sum / free)) / more) * Math.sqrt((1 + alike) / (1 - alike));
    const sure = of.map((_, k) => s.scale[k] / (e.scale[k] * Math.max(1, Math.sqrt(s.sum / free))));
    const [first, last] = [x[0], x[count - 1]];
    // one that has grown as wide as it may can't be told from the background
    const weak = sure.map((v, k) => ({ v: Number.isFinite(v) && Number.isFinite(e.p[2 * k]) && s.p[2 * k + 1] < problem.limits[2 * k + 1][1] && s.p[2 * k] > first && s.p[2 * k] < last ? v : 0, k })).filter((q) => q.v < 4).sort((a, b) => a.v - b.v);
    if (weak.length) {
      // one at a time where they overlap, as the others change without it
      const drop = new Set(weak.slice(0, Math.max(1, weak.length >> 1)).map((q) => q.k));
      of = of.map((_, k) => ({ at: s.p[2 * k], width: Math.exp(s.p[2 * k + 1]) })).filter((_, k) => !drop.has(k));
      continue;
    }
    const mix = s.p[2 * of.length];
    const full = p.x.subarray(g.from, g.to + 1);
    const bases = hills(full, x[0], span, order);
    const under = full.map((_, i) => bases.reduce((a, c, k) => a + s.scale[of.length + k] * c[i], floor));
    const total = Float64Array.from(under);
    const peaks = of.map((_, k): XrdPeak => {
      const [at, width, height] = [s.p[2 * k], Math.exp(s.p[2 * k + 1]), s.scale[k]];
      twin(full, at, width, mix, r).forEach((v, i) => (total[i] += height * v));
      return { at, error: e.p[2 * k] * worse, d: spacingAt(at, r.first), width, widthError: e.p[2 * k + 1] * width * worse, mix, height, area: height * width * ((mix * Math.PI) / 2 + (1 - mix) * GAUSS), share: 1, sure: sure[k] };
    });
    return { peaks, total, under, sum: s.sum };
  }
  // nothing was left; a plain background then
  const flat = heights(base, y, w, base.length);
  const bases = hills(p.x.subarray(g.from, g.to + 1), x[0], span, order);
  const under = bases[0].map((_, i) => bases.reduce((a, c, k) => a + flat[k] * c[i], floor));
  return { peaks: [], total: Float64Array.from(under), under, sum: 0 };
}

/* ---------- sizes ---------- */

export interface Scherrer {
  /** In nm. */
  size: number;
  error: number;
  /** What small crystals add to the width, in degrees. For a limit, all of the width. */
  own: number;
  /** The instrument makes up most of the width, so the size is no more than a lower limit: that of crystals that made all of the width. */
  limit: boolean;
  /** By how much the size changes when the width of the instrument is wrong, as a ratio of the two shares. */
  leans: number;
}

/**
 * Scherrer's size, L = Kλ/(β cos θ). The width that the diffractometer gives by itself is taken off with β = B − b²/B, which
 * suits shapes between Gaussian and Lorentzian (N. C. Halder & C. N. J. Wagner, Acta Crystallogr. 1966, 20, 312).
 */
export function scherrer(q: Pick<XrdPeak, "at" | "width" | "widthError">, wavelength: number, instrument: number, K: number): Scherrer {
  const limit = q.width < 1.4 * instrument;
  // what is left of a width like the instrument's could be anything, but it can't be more than all
  const own = limit ? q.width : q.width - (instrument * instrument) / q.width;
  const size = (0.1 * K * wavelength) / (((own * Math.PI) / 180) * Math.cos((q.at * Math.PI) / 360));
  return { size, error: (size * q.widthError * (1 + (instrument / q.width) ** 2)) / own, own, limit, leans: (2 * instrument * instrument) / (q.width * own) };
}
