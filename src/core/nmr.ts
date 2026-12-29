import { Fourier, powerOfTwo } from "./fft";
import type { Points } from "./process";
import type { Spectrum } from "./types";

/*
 * NMR spectra: from the signal that a spectrometer recorded to a spectrum with a straight baseline. The steps are the
 * usual ones, and each of them can be changed later, because the recorded signal is kept.
 *
 * Shifts ascend with the points here, as everywhere in this program. The figure turns the axis round.
 */

/** The signal as it was recorded: complex numbers at even steps of time. */
export interface Fid {
  re: Float64Array;
  im: Float64Array;
  /** The width of the spectrum in Hz, which is also how many points were recorded in a second. */
  width: number;
  /** The shift in the middle of the spectrum, in ppm. */
  centre: number;
  /** How many points pass before the signal begins, because of the digital filter of the spectrometer. */
  delay: number;
}

/** A spectrum that the software of the spectrometer had made already. */
export interface Made extends Points {
  /** The other half of the complex spectrum, which is needed to turn the phase. */
  im?: Float64Array;
}

export interface NmrHow {
  /** Begin with the recorded signal, or with the spectrum that is in the file. */
  from: "signal" | "file";
  /** How much wider every line is made to quieten the noise, in Hz. */
  broaden: number;
  /** How many times the number of points is doubled with zeros. */
  fill: number;
  /** Degrees at the pivot, and how many more there are over the whole width. Left out, the program finds them. */
  phase?: { zero: number; first: number; /** In ppm of the spectrum before it was moved. */ pivot: number };
  /** Take a smooth baseline off. */
  flat: boolean;
  /** Added to every shift, in ppm, to put a known peak where it belongs. */
  moved: number;
  /** What that peak is, as in "CHCl3 at 7.26 ppm". */
  by?: string;
  /** The axis runs the other way round. */
  mirror?: boolean;
}

/** What is known about an NMR spectrum besides its points. */
export interface Nmr {
  /** The nucleus, as in "1H". */
  nucleus: string;
  /** How many Hz make one ppm: the frequency of the nucleus in MHz. 0 when the file doesn't say. */
  mhz: number;
  /** The nucleus or the frequency is a guess of this program. */
  guessed?: boolean;
  /** The solvent as this program names it, as in "CDCl3". */
  solvent?: string;
  /** Lines can point up and down, as in DEPT and APT. */
  both?: boolean;
  fid?: Fid;
  made?: Made;
  how: NmrHow;
}

/** Numbers with the seven figures that saved work keeps, so that it gives the same spectrum when it is opened again. */
export const steady = (v: Float64Array): Float64Array => v.map(Math.fround);

/** The usual broadening, in Hz: about the width of a line, which gives the least noise. */
export const usualBroadening = (nucleus: string): number => (nucleus === "1H" ? 0.3 : nucleus === "19F" ? 0.5 : 1);

/** The steps that a spectrum starts with: as the file has it, or the usual ones from the signal. */
export const startWith = (n: Pick<Nmr, "nucleus" | "fid" | "made">): NmrHow => ({ from: n.made ? "file" : "signal", broaden: usualBroadening(n.nucleus), fill: 1, flat: !n.made, moved: 0 });

const RADIAN = Math.PI / 180;

export interface Complex {
  re: Float64Array;
  im: Float64Array;
}

/**
 * The spectrum of a recorded signal before its phase is right, in ascending shifts. The points before the signal
 * begins are put at its end, where the transform takes them for times before zero. The part of a point that is left
 * over is a slope of the phase.
 */
export function transformed(f: Fid, broaden: number, fill: number): Complex {
  const n = f.re.length;
  const size = powerOfTwo(n) * 2 ** fill;
  const whole = Math.floor(f.delay + 1e-6);
  const rest = f.delay - whole;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const fall = (Math.PI * broaden) / f.width;
  // the mean of the last part of the signal is what the receiver adds, unless the signal hasn't died away by then
  for (let i = 0; i < n; i++) {
    const t = i - whole;
    const w = Math.exp(-fall * Math.abs(t));
    const at = t < 0 ? size + t : t;
    re[at] += f.re[i] * w;
    im[at] += f.im[i] * w;
  }
  // without a filter the signal begins at full height, and its first point stands for half a step
  if (whole === 0) {
    re[0] /= 2;
    im[0] /= 2;
  }
  new Fourier(size).run(re, im);
  const half = size / 2;
  const out = { re: new Float64Array(size), im: new Float64Array(size) };
  for (let k = 0; k < size; k++) {
    const from = (k + half) % size;
    const turn = (2 * Math.PI * rest * (k - half)) / size;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    out.re[k] = re[from] * c - im[from] * s;
    out.im[k] = re[from] * s + im[from] * c;
  }
  return out;
}

/** The shifts that belong to `size` points of the spectrum of this signal. */
export function axisOf(f: Fid, mhz: number, size: number): Float64Array {
  const step = f.width / mhz / size;
  return Float64Array.from({ length: size }, (_, k) => f.centre + (k - size / 2) * step);
}

/** Turn the phase by `zero` degrees at the pivot and by `first` more over the whole width. The pivot is a share of the width. */
export function phased(s: Complex, zero: number, first: number, pivot: number): Float64Array {
  const n = s.re.length;
  return s.re.map((v, k) => {
    const a = (zero + first * (k / n - pivot)) * RADIAN;
    return v * Math.cos(a) - s.im[k] * Math.sin(a);
  });
}

/**
 * The other half of a finished spectrum, the way up that goes with ascending shifts. Files keep spectra from high shifts to
 * low ones, and makers differ in the sign of this half. But no signal begins before its pulse, so the phase falls from one
 * point to the next. Where it rises, the half is upside down.
 */
export function otherHalf(y: Float64Array, im: Float64Array): Float64Array {
  let turn = 0;
  for (let k = 1; k < y.length; k++) turn += y[k - 1] * im[k] - im[k - 1] * y[k];
  return turn > 0 ? im.map((v) => -v) : im;
}

/** The scatter of the points where there is no signal: the smallest among those of many short stretches, whose slope is taken off. */
export function quiet(y: ArrayLike<number>): number {
  const n = y.length;
  const long = Math.max(16, Math.min(64, n >> 6));
  const all: number[] = [];
  for (let from = 0; from + long <= n; from += long) {
    let [s, st, stt, sy, sty] = [0, 0, 0, 0, 0];
    for (let i = 0; i < long; i++) [s, st, stt, sy, sty] = [s + 1, st + i, stt + i * i, sy + y[from + i], sty + i * y[from + i]];
    const slope = (s * sty - st * sy) / (s * stt - st * st);
    const start = (sy - slope * st) / s;
    let sum = 0;
    for (let i = 0; i < long; i++) sum += (y[from + i] - start - slope * i) ** 2;
    all.push(Math.sqrt(sum / (long - 2)));
  }
  if (!all.length) return 0;
  all.sort((a, b) => a - b);
  // the quietest stretches are quieter than the noise by chance, so take one a little above them
  return all[Math.floor(all.length * 0.2)] || all.find((v) => v > 0) || 0;
}

/**
 * The second derivative of a spectrum, smoothed to a resolution of `hz`. A line loses its skirts by that, so that the
 * phase at its middle is its own and not that of a strong neighbour. In the signal it is a factor that grows with the
 * square of time.
 */
function sharpened(s: Complex, width: number, hz: number): Complex {
  const n = s.re.length;
  const half = n / 2;
  const f = new Fourier(n);
  // back to the signal: a transform with the two parts exchanged runs the other way
  const [a, b] = [new Float64Array(n), new Float64Array(n)];
  for (let k = 0; k < n; k++) [a[k], b[k]] = [s.im[(k + half) % n], s.re[(k + half) % n]];
  f.run(a, b);
  const [re, im] = [new Float64Array(n), new Float64Array(n)];
  for (let i = 0; i < half; i++) {
    const t = i / width;
    const w = (t * t * Math.exp(-Math.PI * hz * t)) / n;
    [re[i], im[i]] = [b[i] * w, a[i] * w];
  }
  f.run(re, im);
  const out = { re: new Float64Array(n), im: new Float64Array(n) };
  for (let k = 0; k < n; k++) [out.re[k], out.im[k]] = [re[(k + half) % n], im[(k + half) % n]];
  return out;
}

const sizes = (s: Complex): Float64Array => s.re.map((v, k) => Math.hypot(v, s.im[k]));
/** Into the range from \u2212\u03c0 to \u03c0. */
const wrapped = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

interface Beam {
  /** Where the line is, as a share of the width. */
  at: number;
  /** What turns it upright. */
  angle: number;
  /** Its strength over that of the strongest. */
  weight: number;
}

/** The phases of the lines that stand clear at this resolution. */
function beams(s: Complex, width: number, hz: number): Beam[] {
  const d = sharpened(s, width, hz);
  const size = sizes(d);
  const n = size.length;
  const least = 10 * Math.hypot(quiet(d.re), quiet(d.im));
  const reach = Math.ceil((hz * 6 * n) / width);
  // the largest within reach on either side, in one pass each
  const most = highest(size, reach);
  const out: Beam[] = [];
  for (let k = reach; k < n - reach; k++) {
    if (!(size[k] > least && size[k] >= size[k - 1] && size[k] > size[k + 1]) || size[k] < 0.4 * most[k]) continue;
    // the phase changes fast across a line, so it is read where its middle is and not at the nearest point
    const [p, q, r] = [size[k - 1], size[k], size[k + 1]].map((v) => Math.log(Math.max(v, 1e-300)));
    const off = Math.min(0.5, Math.max(-0.5, (p - r) / 2 / (p - 2 * q + r) || 0));
    const mid = Math.atan2(d.im[k], d.re[k]);
    const side = off > 0 ? k + 1 : k - 1;
    const angle = mid + Math.abs(off) * wrapped(Math.atan2(d.im[side], d.re[side]) - mid);
    out.push({ at: (k + off) / n, angle: -angle, weight: size[k] });
  }
  out.sort((a, b) => b.weight - a.weight);
  return out.slice(0, 80).map((b) => ({ ...b, weight: b.weight / out[0].weight }));
}

/** The highest value within `reach` points of each. */
function highest(y: Float64Array, reach: number): Float64Array {
  const n = y.length;
  const out = new Float64Array(n);
  const queue = new Int32Array(n);
  let [head, tail] = [0, 0];
  for (let k = 0, next = 0; k < n; k++) {
    for (; next <= Math.min(n - 1, k + reach); next++) {
      while (tail > head && y[queue[tail - 1]] <= y[next]) tail--;
      queue[tail++] = next;
    }
    while (queue[head] < k - reach) head++;
    out[k] = y[queue[head]];
  }
  return out;
}

/** Where there is no signal: the points well away from anything that is sharp at this resolution. */
export function clear(s: Complex, width: number, hz: number): Uint8Array {
  const size = sizes(sharpened(s, width, hz));
  const n = size.length;
  const least = 8 * quiet(size);
  const free = new Uint8Array(n).fill(1);
  const more = (4 * n) / width;
  for (let k = 0; k < n; k++) {
    if (size[k] <= least) continue;
    let end = k;
    while (end + 1 < n && size[end + 1] > least) end++;
    const by = Math.round((end - k + 1) / 2 + more);
    free.fill(0, Math.max(0, k - by), Math.min(n, end + 1 + by));
    k = end;
  }
  // the filter of the spectrometer bends the ends
  const edge = Math.round(n * 0.02);
  free.fill(0, 0, edge).fill(0, n - edge);
  return free;
}

/** Polynomials up to this order that don't overlap on the given points, each of length 1 with these weights. */
function basis(x: number[], w: number[], order: number): Float64Array[] {
  const out: Float64Array[] = [];
  for (let o = 0; o <= order; o++) {
    const v = Float64Array.from(x, (q, i) => (o ? out[o - 1][i] * (2 * q - 1) : w[i]));
    for (let round = 0; round < 2; round++) {
      for (const u of out) {
        const by = dot(u, v);
        for (let i = 0; i < v.length; i++) v[i] -= by * u[i];
      }
    }
    const long = Math.sqrt(dot(v, v));
    if (!(long > 1e-12)) break;
    for (let i = 0; i < v.length; i++) v[i] /= long;
    out.push(v);
  }
  return out;
}
function dot(a: Float64Array, b: Float64Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}
function without(v: Float64Array, from: Float64Array[]): Float64Array {
  const out = v.slice();
  for (const u of from) {
    const by = dot(u, v);
    for (let i = 0; i < v.length; i++) out[i] -= by * u[i];
  }
  return out;
}

/** The mean of the points without a signal in each of many short stretches. */
function binned(y: Float64Array, free: Uint8Array): { at: number[]; mean: number[]; count: number[] } {
  const n = y.length;
  const by = Math.max(1, n / 4096);
  const out: { at: number[]; mean: number[]; count: number[] } = { at: [], mean: [], count: [] };
  for (let from = 0; from < n; from += by) {
    let [sum, count] = [0, 0];
    for (let k = from; k < from + by; k++) if (free[k]) [sum, count] = [sum + y[k], count + 1];
    if (!count) continue;
    out.at.push((from + by / 2) / n);
    out.mean.push(sum / count);
    out.count.push(count);
  }
  return out;
}

export interface Phase {
  /** Degrees at the left end of the points, which is the lowest shift, and how many more there are at the other end. */
  zero: number;
  first: number;
}

/**
 * Find the phase in two steps. The phases of single lines, read at several resolutions, lie on a straight line against
 * their shifts. Then the skirts of the strong lines are made equal on both sides, for which even a very small error
 * of the phase is enough to be seen. `both` is for spectra whose lines point up and down, such as DEPT.
 *
 * Lines that overlap turn each other, the left one of a pair the one way and the right one the other way. The first
 * step can take one side for the truth. So it is done twice, once with all lines and once with those that agree, and
 * the spectrum that goes less below zero is the right one.
 */
export function findPhase(s: Complex, width: number, nucleus: string, both = false): Phase {
  const wide = nucleus === "1H" ? [2, 6, 18] : [4, 12];
  const all = wide.filter((hz) => hz > (0.5 * width) / s.re.length).flatMap((hz) => beams(s, width, hz));
  if (!all.length) return { zero: 0, first: 0 };
  const fold = both ? 2 : 1;
  const weight = all.map((b) => Math.sqrt(b.weight));
  const total = weight.reduce((a, v) => a + v, 0);
  const from = (rounds: number): Phase[] => {
    let start = straight(all, weight, total, fold, rounds);
    // where the lines disagree with any usual slope, the recording may have begun some points late, which makes it steep
    if (all.length >= 12 && start.agree < 0.75) {
      const steep = straight(all, weight, total, fold, rounds, 1500);
      if (steep.agree > start.agree + 0.15) start = steep;
    }
    return [level(s, width, start), start];
  };
  const found = from(9);
  if (both || negative(s, found[0]) < 0.004) return found[0];
  found.push(...from(1));
  const below = found.map((p) => negative(s, p));
  // the first of them is the usual one, and only a clear difference speaks against it
  return found[below.reduce((a, v, i) => (v < 0.7 * below[a] - 0.002 ? i : a), 0)];
}

/** How much of the area of a spectrum with this phase lies below its baseline. */
function negative(s: Complex, p: Phase): number {
  const y = phased(s, p.zero, p.first, 0);
  const noise = quiet(y);
  const some = Float64Array.from({ length: Math.ceil(y.length / 16) }, (_, i) => y[16 * i]).sort();
  const middle = some[some.length >> 1];
  let [under, over] = [0, 0];
  for (const v of y) {
    const h = v - middle;
    if (h > 4 * noise) over += h;
    else if (h < -4 * noise) under -= h;
  }
  return under / (under + over || 1);
}

/** The straight line on which the phases of the lines lie. With every round, those far from it count less. */
function straight(all: Beam[], weight: number[], total: number, fold: number, rounds: number, most = 400): Phase & { agree: number } {
  let best = { score: -Infinity, zero: 0, first: 0, agree: 0 };
  for (let first = -most; first <= most; first += 2) {
    let [c, d] = [0, 0];
    const angles = all.map((b) => fold * (b.angle - first * RADIAN * b.at));
    for (let round = 0; round < rounds; round++) {
      const near = Math.atan2(d, c);
      [c, d] = [0, 0];
      for (let i = 0; i < all.length; i++) {
        // side lobes and lines that overlap are far off, and stop counting after the first round
        const w = round ? weight[i] * Math.exp(-0.5 * (wrapped(angles[i] - near) / 0.35) ** 2) : weight[i];
        c += w * Math.cos(angles[i]);
        d += w * Math.sin(angles[i]);
      }
    }
    // with few lines many slopes do as well, and then the small ones are the likely ones
    const agree = Math.hypot(c, d) / total;
    const score = agree - (0.2 * Math.abs(first)) / most;
    if (score > best.score) best = { score, zero: Math.atan2(d, c) / fold / RADIAN, first, agree };
  }
  return best;
}

/** Turn a phase that is nearly right to where the skirts of the lines leave the least step in the baseline. */
function level(s: Complex, width: number, start: Phase): Phase {
  const free = clear(s, width, Math.max(3, (0.5 * width) / s.re.length));
  const [re, im] = [binned(s.re, free), binned(s.im, free)];
  if (re.at.length < 400) return start;
  const noise = quiet(s.re) || 1;
  const count = re.count.map(Math.sqrt);
  let best = { cost: Infinity, zero: start.zero, first: start.first };
  let trust = count.map(() => 1);
  for (let round = 0; round < 4; round++) {
    const w = count.map((v, i) => v * trust[i]);
    const smooth = basis(re.at, w, 5);
    /** What is left of the two halves of the spectrum with this slope, and the best turn for them. */
    const turned = (first: number) => {
      const [a, b] = [new Float64Array(w.length), new Float64Array(w.length)];
      for (let i = 0; i < w.length; i++) {
        const t = first * RADIAN * re.at[i];
        a[i] = w[i] * (re.mean[i] * Math.cos(t) - im.mean[i] * Math.sin(t));
        b[i] = w[i] * (re.mean[i] * Math.sin(t) + im.mean[i] * Math.cos(t));
      }
      const [p, q] = [without(a, smooth), without(b, smooth)];
      const [pp, pq, qq] = [dot(p, p), -dot(p, q), dot(q, q)];
      const zero = 0.5 * Math.atan2(2 * pq, pp - qq) + Math.PI / 2;
      const [c, d] = [Math.cos(zero), Math.sin(zero)];
      // where nothing in the spectrum speaks for another slope, the first one stays
      return { p, q, zero, cost: (pp * c * c + 2 * pq * c * d + qq * d * d) / (noise * noise) + 10 * ((first - start.first) / 40) ** 2 };
    };
    best = { ...best, cost: Infinity };
    const [from, to, step] = round ? [best.first - 24, best.first + 24, 1] : [start.first - 80, start.first + 80, 2];
    for (let first = from; first <= to; first += step) {
      const { cost, zero } = turned(first);
      if (cost < best.cost) best = { cost, zero: zero / RADIAN, first };
    }
    // broad signals aren't part of the baseline either, so what lies far from it counts less the next time
    const { p, q, zero } = turned(best.first);
    trust = trust.map((v, i) => 1 / Math.sqrt(1 + ((p[i] * Math.cos(zero) - q[i] * Math.sin(zero)) / (v || 1) / (3 * noise)) ** 2));
  }
  // the skirts look the same upside down
  const apart = Math.cos((best.zero + best.first * 0.4 - start.zero - start.first * 0.4) * RADIAN);
  // and where they disagree with the lines themselves, there were none to speak of
  if (Math.abs(apart) < 0.8) return start;
  const zero = best.zero + (apart < 0 ? 180 : 0);
  return { zero: wrapped(zero * RADIAN) / RADIAN, first: best.first };
}

/**
 * A smooth baseline: a polynomial through the points without a signal. It is too stiff to follow a broad signal,
 * such as that of molecules on the surface of a particle, and what stands above it is left out step by step.
 */
export function baseline(y: Float64Array, free: Uint8Array, order = 5): Float64Array {
  const n = y.length;
  let { at, mean, count } = binned(y, free);
  if (at.length < 50) return new Float64Array(n);
  let under: (x: number) => number = () => 0;
  for (let round = 0; round < 12; round++) {
    const w = count.map(Math.sqrt);
    const o = Math.min(order, Math.floor(at.length / 20));
    // fitted in Legendre polynomials, as powers of x would lose digits
    const fit = legendre(at, mean, w, o);
    under = fit;
    const off = mean.map((v, i) => (v - fit(at[i])) * w[i]);
    const spread = middle(off.map(Math.abs)) * 1.4826 || 0;
    const keep = off.map((v) => v < 2.5 * spread && v > -4 * spread);
    if (!spread || keep.every(Boolean) || keep.filter(Boolean).length < 50) break;
    [at, mean, count] = [at, mean, count].map((list) => list.filter((_, i) => keep[i]));
  }
  return Float64Array.from({ length: n }, (_, k) => under((k + 0.5) / n));
}

const middle = (v: number[]): number => [...v].sort((a, b) => a - b)[v.length >> 1];

function legendre(x: number[], y: number[], w: number[], order: number): (x: number) => number {
  const terms = (q: number): number[] => {
    const t = 2 * q - 1;
    const p = [1, t];
    for (let k = 1; k < order; k++) p.push(((2 * k + 1) * t * p[k] - k * p[k - 1]) / (k + 1));
    return p.slice(0, order + 1);
  };
  const m = order + 1;
  const a = Array.from({ length: m }, () => new Float64Array(m + 1));
  x.forEach((q, i) => {
    const p = terms(q);
    for (let r = 0; r < m; r++) {
      for (let c = 0; c < m; c++) a[r][c] += w[i] * w[i] * p[r] * p[c];
      a[r][m] += w[i] * w[i] * p[r] * y[i];
    }
  });
  for (let r = 0; r < m; r++) {
    let top = r;
    for (let k = r + 1; k < m; k++) if (Math.abs(a[k][r]) > Math.abs(a[top][r])) top = k;
    [a[r], a[top]] = [a[top], a[r]];
    if (!(Math.abs(a[r][r]) > 1e-12)) return () => 0;
    for (let k = 0; k < m; k++) {
      if (k === r) continue;
      const by = a[k][r] / a[r][r];
      for (let c = r; c <= m; c++) a[k][c] -= by * a[r][c];
    }
  }
  const c = a.map((row, r) => row[m] / row[r]);
  return (q) => terms(q).reduce((s, p, k) => s + p * c[k], 0);
}

export interface Developed extends Points {
  /** The phase that was used: degrees at the pivot, and how many more there are over the whole width. */
  phase?: { zero: number; first: number; pivot: number };
}

/** What takes long to work out, kept while the settings behind it stay as they are. */
const kept = new WeakMap<object, { key: string; s: Complex; auto?: Phase; free?: Uint8Array }>();

function spectrumOf(n: Nmr): { key: string; s: Complex; auto?: Phase; free?: Uint8Array } | null {
  const { fid, made, how } = n;
  const source = how.from === "signal" && fid ? fid : made;
  if (!source) return null;
  const key = source === fid ? `${how.broaden} ${how.fill}` : "file";
  // the settings around the numbers are copied now and then, but never the numbers
  const numbers = source === fid ? fid.re : made!.y;
  let had = kept.get(numbers);
  if (had?.key !== key) {
    had = { key, s: source === fid ? transformed(fid, how.broaden, how.fill) : { re: made!.y, im: made!.im ?? new Float64Array(made!.y.length) } };
    kept.set(numbers, had);
  }
  return had;
}

/** Can the phase of this spectrum be turned? */
export const canTurn = (n: Nmr): boolean => (n.how.from === "signal" && n.fid !== undefined) || n.made?.im !== undefined;

/** The width in Hz that the points of the spectrum span. */
const widthOf = (n: Nmr, x: Float64Array): number => (x.length > 1 ? ((x[x.length - 1] - x[0]) * x.length) / (x.length - 1) : 1) * (n.mhz || 1);

/** Take all steps from the signal, or from the spectrum in the file, to what is plotted. */
export function develop(n: Nmr): Developed {
  const got = spectrumOf(n);
  if (!got) return { x: new Float64Array(), y: new Float64Array() };
  const { how } = n;
  const { s } = got;
  const own = how.from === "signal" && n.fid;
  let x = own ? axisOf(n.fid!, n.mhz || 1, s.re.length) : n.made!.x;
  const long = x.length;
  const share = (ppm: number) => (ppm - x[0]) / ((x[long - 1] - x[0]) * (long / (long - 1)));
  let y = s.re;
  let phase: Developed["phase"];
  if (canTurn(n)) {
    if (how.phase) phase = how.phase;
    else if (own) {
      got.auto ??= findPhase(s, n.fid!.width, n.nucleus, n.both);
      // told for the strongest line, where it says most
      const at = strongest(s);
      phase = { zero: wrapped((got.auto.zero + (got.auto.first * at) / long) * RADIAN) / RADIAN, first: got.auto.first, pivot: x[at] };
    }
    if (phase && (phase.zero || phase.first)) y = phased(s, phase.zero, phase.first, share(phase.pivot));
  }
  if (how.flat) {
    got.free ??= clear(s, widthOf(n, x), Math.max(3, (0.5 * widthOf(n, x)) / long));
    const under = baseline(y, got.free);
    y = y.map((v, k) => v - under[k]);
  }
  if (how.mirror) {
    const ends = x[0] + x[long - 1];
    x = x.map((_, k) => ends - x[long - 1 - k]);
    y = y.slice().reverse();
  }
  if (how.moved) x = x.map((v) => v + how.moved);
  return { x, y, ...(phase && { phase }) };
}

function strongest(s: Complex): number {
  let [best, at] = [-1, 0];
  for (let k = 0; k < s.re.length; k++) {
    const v = s.re[k] ** 2 + s.im[k] ** 2;
    if (v > best) [best, at] = [v, k];
  }
  return at;
}

/** The nucleus with its number raised, "^{13}C". */
export const nucleusText = (nucleus: string): string => nucleus.replace(/^(\d+)/, "^{$1}");

/** The frequencies at which nuclei are recorded, for one MHz of hydrogen. */
const RATIO: Record<string, number> = { "1H": 1, "13C": 0.25145, "19F": 0.94094, "31P": 0.40481, "11B": 0.32084, "29Si": 0.19867, "77Se": 0.19072, "119Sn": 0.37291, "113Cd": 0.22193, "15N": 0.10137, "2H": 0.15351, "7Li": 0.38864, "23Na": 0.26452, "27Al": 0.26057, "195Pt": 0.21497, "207Pb": 0.20921, "17O": 0.13556, "111Cd": 0.21216, "129Xe": 0.2781 };
export const NUCLEI = Object.keys(RATIO);
/** The frequency of a nucleus in a spectrometer that is named after that of hydrogen. */
export const frequencyOf = (nucleus: string, hydrogen: number): number => hydrogen * (RATIO[nucleus] ?? 1);
/** What a spectrometer is called: the frequency of hydrogen in it, in MHz. */
export const hydrogenOf = (n: Pick<Nmr, "nucleus" | "mhz">): number => n.mhz / (RATIO[n.nucleus] ?? 1);

/** Make a plain list of shifts and heights an NMR spectrum. What the list doesn't say is guessed, and can be corrected. */
export function asNmr(x: Float64Array, y: Float64Array, known: Partial<Pick<Nmr, "nucleus" | "mhz" | "solvent">> = {}): Nmr {
  const n = x.length;
  const nucleus = known.nucleus ?? (x[n - 1] < 30 ? "1H" : "13C");
  const step = (x[n - 1] - x[0]) / Math.max(1, n - 1);
  const straight = Float64Array.from({ length: n }, (_, i) => x[0] + i * step);
  let made: Made = { x: straight, y };
  if (x.some((v, i) => Math.abs(v - straight[i]) > 0.6 * step)) {
    // everything here counts on even steps
    let k = 0;
    made = { x: straight, y: straight.map((v) => {
      while (k < n - 2 && x[k + 1] < v) k++;
      const d = x[k + 1] - x[k];
      return d > 0 ? y[k] + ((y[k + 1] - y[k]) * Math.min(1, Math.max(0, v - x[k]) / d)) : y[k];
    }) };
  }
  return { nucleus, mhz: known.mhz ?? frequencyOf(nucleus, 400), ...((!known.nucleus || !known.mhz) && { guessed: true }), ...(known.solvent && { solvent: known.solvent }), made, how: startWith({ nucleus, made }) };
}

/** The same as a trace. */
export function plainNmr(x: Float64Array, y: Float64Array, name: string, source: string): Spectrum {
  const nmr = asNmr(x, y);
  const d = develop(nmr);
  return { name, source, kind: "nmr", x: d.x, y: d.y, xUnit: "ppm", yUnit: "", nmr, warnings: [] };
}
