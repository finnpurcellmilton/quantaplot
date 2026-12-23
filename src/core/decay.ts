import { Fourier, powerOfTwo } from "./fft";
import { NARROWEST, spreadAverages, spreadCurve, WIDEST, type Shape } from "./spread";

/**
 * Fluorescence lifetimes from photon-counting decays: a background plus one to three exponentials, or a smooth
 * spread of rates, either fitted to the tail or convolved with the instrument response.
 *
 * Counts scatter as a Poisson distribution, so the default is the maximum-likelihood fit for one
 * (Laurence and Chromy, Nat. Methods 2010, 7, 338). Weighting squares by the counts themselves, as
 * older software does, pulls the fit down wherever counts are low.
 */

export type Background = "free" | number;

export interface DecayOptions {
  /** Width of a channel, in ns. */
  step: number;
  /** First and last channel to fit. */
  lo: number;
  hi: number;
  exponentials: number;
  /** Fit a smooth spread of rates instead. */
  shape?: Shape;
  background: Background;
  /** The instrument response on the same channels. Without it only the tail can be fitted. */
  prompt?: Float64Array;
  /** Channel that counts as time zero when there is no instrument response. */
  zero?: number;
  /** Move the instrument response, in channels. Left out, it is fitted. */
  shift?: number;
  /** `data` weights each square by the counts, as HORIBA DAS6 does. */
  weights?: "poisson" | "data";
}

export interface Component {
  /** Lifetime in ns. */
  tau: number;
  tauError: number;
  /** Height at time zero; with an instrument response, relative to it. */
  amplitude: number;
  amplitudeError: number;
}

export interface Spread extends Component {
  shape: Shape;
  /** As in `spreadCurve`: zero when every emitter is the same. */
  width: number;
  widthError: number;
  /** The width went to nothing, so one exponential does as well. */
  none: boolean;
}

export interface DecayFit {
  /** Shortest lifetime first. Empty for a smooth spread. */
  components: Component[];
  spread?: Spread;
  background: number;
  backgroundError?: number;
  /** In channels. */
  shift?: number;
  shiftError?: number;
  /** For each channel from `lo` to `hi`. */
  fit: Float64Array;
  residuals: Float64Array;
  /** Sum of squared residuals, and that divided by the degrees of freedom. */
  squares: number;
  freedom: number;
  chi: number;
  durbinWatson: number;
  /** What the fit made as small as possible; differences between models show whether one is better. */
  misfit: number;
  /** Where the fit ended, for starting another from. */
  end: number[];
}

/* ---------- small linear algebra ---------- */

/** Solve a·x = b for a symmetric positive matrix, or null when it can't be done. */
function solve(a: number[][], b: number[]): number[] | null {
  const inv = invert(a);
  return inv && inv.map((row) => row.reduce((s, v, i) => s + v * b[i], 0));
}

function invert(a: number[][]): number[][] | null {
  const n = a.length;
  // scale to a unit diagonal first: counts and lifetimes differ by many powers of ten
  const d = a.map((row, i) => Math.sqrt(row[i]));
  if (d.some((v) => !(v > 0) || !Number.isFinite(v))) return null;
  const m = a.map((row, i) => [...row.map((v, j) => v / (d[i] * d[j])), ...row.map((_, j) => Number(i === j))]);
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[best][c])) best = r;
    if (Math.abs(m[best][c]) < 1e-13) return null;
    [m[c], m[best]] = [m[best], m[c]];
    const p = m[c][c];
    for (let k = c; k < 2 * n; k++) m[c][k] /= p;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const by = m[r][c];
      if (by !== 0) for (let k = c; k < 2 * n; k++) m[r][k] -= by * m[c][k];
    }
  }
  return m.map((row, i) => row.slice(n).map((v, j) => v / (d[i] * d[j])));
}

/* ---------- the model ---------- */

/** The instrument response moved by a fraction of a channel. */
function moved(p: Float64Array, shift: number): Float64Array {
  if (shift === 0) return p;
  const whole = Math.floor(shift);
  const part = shift - whole;
  return p.map((_, i) => (1 - part) * (p[i - whole] ?? 0) + part * (p[i - whole - 1] ?? 0));
}

/** One exponential on the fitted channels, and how it changes with ln τ. */
function curve(o: DecayOptions, prompt: Float64Array | undefined, tau: number): { y: Float64Array; slope: Float64Array } {
  const n = o.hi - o.lo + 1;
  const y = new Float64Array(n);
  const slope = new Float64Array(n);
  const k = o.step / tau;
  if (!prompt) {
    for (let i = 0; i < n; i++) {
      const u = (o.lo + i - (o.zero ?? o.lo)) * k;
      y[i] = Math.exp(-u);
      slope[i] = u * y[i];
    }
    return { y, slope };
  }
  // trapezium rule, built up one channel at a time
  const e = Math.exp(-k);
  let [c, g] = [0, 0];
  for (let i = 0; i <= o.hi; i++) {
    const before = i ? prompt[i - 1] / 2 : 0;
    g = e * g + e * k * (c + before);
    c = e * (c + before) + prompt[i] / 2;
    if (i >= o.lo) {
      y[i - o.lo] = c;
      slope[i - o.lo] = g;
    }
  }
  return { y, slope };
}

/** Convolutions of the instrument response with any two curves. */
function convolver(prompt: Float64Array, length: number, lo: number) {
  const last = prompt.findLastIndex((v) => v !== 0);
  const lit = [...prompt.keys()].filter((i) => prompt[i] !== 0);
  // what wraps round the end lands before `lo`, where nothing is fitted
  const n = powerOfTwo(Math.max(length, length + last + 1 - Math.max(lo, 0)));
  // a short response is quicker to add up directly
  if (lit.length * length < 5 * n * Math.log2(n)) {
    const one = (v: Float64Array) => {
      const out = new Float64Array(length);
      for (const j of lit) {
        const p = prompt[j];
        out[j] += (p * v[0]) / 2; // the trapezium rule halves the first reading
        for (let i = j + 1, k = 1; i < length; i++, k++) out[i] += p * v[k];
      }
      return out;
    };
    return (a: Float64Array, b?: Float64Array): [Float64Array, Float64Array] => [one(a), b ? one(b) : a];
  }
  const fourier = new Fourier(n);
  const [pr, pi] = [new Float64Array(n), new Float64Array(n)];
  pr.set(prompt.subarray(0, Math.min(last + 1, n)));
  fourier.run(pr, pi);
  // two real curves go through at once, as the real and imaginary parts of one
  return (a: Float64Array, b?: Float64Array): [Float64Array, Float64Array] => {
    const [re, im] = [new Float64Array(n), new Float64Array(n)];
    re.set(a);
    if (b) im.set(b);
    re[0] /= 2;
    im[0] /= 2;
    fourier.run(re, im);
    for (let i = 0; i < n; i++) {
      // the conjugate, so that a second forward transform goes back
      const [x, y] = [re[i] * pr[i] - im[i] * pi[i], re[i] * pi[i] + im[i] * pr[i]];
      re[i] = x / n;
      im[i] = -y / n;
    }
    fourier.run(re, im);
    return [re.subarray(0, length), im.subarray(0, length).map((v) => -v)];
  };
}

/** Counts expected in a channel can't be none. Below this the misfit goes on as a parabola, so that a search finds its way back. */
const FLOOR = 0.01;

interface State {
  /** ln τ of each component (or ln τ and the logarithm of the width), then amplitudes, then the background and shift where they are free. */
  p: number[];
  misfit: number;
}

/** One part of the model at height one, and how it changes with the numbers that give its shape. */
interface Term {
  y: Float64Array;
  slopes: () => Float64Array[];
}

function problem(counts: Float64Array, o: DecayOptions) {
  const n = o.shape ? 1 : o.exponentials;
  /** How many numbers give the shape of the curve. */
  const h = o.shape ? 2 : n;
  const m = o.hi - o.lo + 1;
  const data = counts.subarray(o.lo, o.hi + 1);
  const poisson = o.weights !== "data";
  const freeBase = o.background === "free";
  const freeShift = o.prompt !== undefined && o.shift === undefined;
  const base = h + n;
  const reach = o.prompt ? furthest(o.prompt) : 0;
  const size = base + Number(freeBase) + Number(freeShift);
  const shiftOf = (p: number[]) => (freeShift ? p[size - 1] : (o.shift ?? 0));
  const baseOf = (p: number[]) => (freeBase ? p[base] : (o.background as number));

  // moving the response moves the convolved curve, so that is worked out once, with some to spare at the end
  const length = o.hi + 2 + Math.ceil(reach);
  const convolve = o.shape && o.prompt ? convolver(o.prompt, length, o.lo - Math.ceil(reach) - 1) : undefined;
  let kept: { tau: number; width: number; y: Float64Array; slopes: () => Float64Array[] } | undefined;
  const smooth = (tau: number, width: number, shift: number): Term => {
    if (!convolve) {
      const c = spreadCurve(o.shape!, tau, width, (o.lo - (o.zero ?? o.lo)) * o.step, o.step, m);
      return { y: c.y, slopes: () => c.slopes };
    }
    if (kept?.tau !== tau || kept.width !== width) {
      const c = spreadCurve(o.shape!, tau, width, 0, o.step, length);
      let s: Float64Array[] | undefined;
      kept = { tau, width, y: convolve(c.y)[0], slopes: () => (s ??= convolve(...c.slopes)) };
    }
    const { y, slopes } = kept;
    const at = (v: Float64Array) => moved(v, shift).subarray(o.lo, o.hi + 1);
    return { y: at(y), slopes: () => slopes().map(at) };
  };
  const terms = (p: number[], shift: number): Term[] => {
    if (o.shape) return [smooth(Math.exp(p[0]), Math.exp(p[1]), shift)];
    const prompt = o.prompt && moved(o.prompt, shift);
    return Array.from({ length: n }, (_, k) => {
      const { y, slope } = curve(o, prompt, Math.exp(p[k]));
      return { y, slopes: () => [slope] };
    });
  };
  const model = (p: number[], shift = shiftOf(p)) => {
    const parts = terms(p, shift);
    const f = new Float64Array(m).fill(baseOf(p));
    parts.forEach((q, k) => {
      for (let i = 0; i < m; i++) f[i] += p[h + k] * q.y[i];
    });
    return { f, parts };
  };
  const misfit = (f: Float64Array): number => {
    let s = 0;
    for (let i = 0; i < m; i++) {
      const y = data[i];
      if (poisson) {
        const v = Math.max(f[i], FLOOR);
        s += 2 * (v - y + (y > 0 ? y * Math.log(y / v) : 0));
        const under = f[i] - v;
        if (under < 0) s += under * (2 - (2 * y) / v + (under * Math.max(y, v)) / (v * v));
      } else s += (y - f[i]) ** 2 / Math.max(y, 1);
    }
    return s;
  };
  /**
   * A fit that starts after the pulse hardly shows how far the response should move, and would settle anywhere. It is
   * expected near zero, give or take what it could be anywhere within its reach (reach/√3). That adds this much to the
   * misfit, 3 at the very most, so it decides nothing that the counts themselves can.
   */
  const pull = (shift: number) => (freeShift ? 3 * (shift / reach) ** 2 : 0);
  /** The curvature matrix and downhill direction at a point. */
  const local = (p: number[]) => {
    const { f, parts } = model(p);
    const d: Float64Array[] = [];
    parts.forEach((q, k) => q.slopes().forEach((s) => d.push(s.map((v) => v * p[h + k]))));
    parts.forEach((q) => d.push(q.y));
    if (freeBase) d.push(new Float64Array(m).fill(1));
    if (freeShift) {
      const h = 0.05;
      const [a, b] = [model(p, shiftOf(p) - h).f, model(p, shiftOf(p) + h).f];
      d.push(a.map((v, i) => (b[i] - v) / (2 * h)));
    }
    const w = f.map((v, i) => 1 / (poisson ? Math.max(v, FLOOR) : Math.max(data[i], 1)));
    const a = Array.from({ length: size }, () => new Array<number>(size).fill(0));
    const g = new Array<number>(size).fill(0);
    for (let r = 0; r < size; r++) {
      const dr = d[r];
      for (let i = 0; i < m; i++) g[r] += w[i] * (data[i] - f[i]) * dr[i];
      for (let c = r; c < size; c++) {
        let s = 0;
        const dc = d[c];
        for (let i = 0; i < m; i++) s += w[i] * dr[i] * dc[i];
        a[r][c] = a[c][r] = s;
      }
    }
    if (freeShift) {
      a[size - 1][size - 1] += 3 / reach ** 2;
      g[size - 1] -= (3 * p[size - 1]) / reach ** 2;
    }
    return { a, g };
  };
  /** Parameters that may not pass some value. There they are held, so that the rest can still improve. */
  const limits: { at: number; lo: number; hi: number }[] = [];
  if (o.shape) limits.push({ at: 1, lo: Math.log(NARROWEST[o.shape]), hi: Math.log(WIDEST) });
  if (freeShift) limits.push({ at: size - 1, lo: -reach, hi: reach });
  const [short, long] = [Math.log(o.step / 20), Math.log(m * o.step * 50)];
  const sensible = (p: number[]) => p.slice(0, o.shape ? 1 : n).every((v) => v > short && v < long);
  /** The background is unlikely to be under half of the quietest stretch, and a fit that begins near none can stick there. */
  const stretch = Math.max(10, Math.floor(m / 50));
  let least = Infinity;
  for (let i = 0; i + stretch <= m; i += stretch) least = Math.min(least, mean(data.subarray(i, i + stretch)) / 2);
  least = Math.max(0.1, Number.isFinite(least) ? least : 0);
  const cost = (p: number[]) => misfit(model(p).f) + pull(shiftOf(p));
  return { n, h, m, reach, data, poisson, freeBase, freeShift, base, size, limits, sensible, shiftOf, baseOf, terms, model, misfit, pull, cost, local, least };
}

type Problem = ReturnType<typeof problem>;

/** Take a parameter out of the step. */
function hold(a: number[][], g: number[], k: number): void {
  for (let i = 0; i < a.length; i++) if (i !== k) a[i][k] = a[k][i] = 0;
  if (!(a[k][k] > 0)) a[k][k] = 1;
  g[k] = 0;
}

/** Levenberg-Marquardt from one starting point. */
function descend(q: Problem, start: number[], rounds = 80): State {
  let p = start;
  let best = q.cost(p);
  let damping = 1e-3;
  for (let round = 0; round < rounds; round++) {
    const { a, g } = q.local(p);
    for (const l of q.limits) if ((p[l.at] >= l.hi && g[l.at] > 0) || (p[l.at] <= l.lo && g[l.at] < 0)) hold(a, g, l.at);
    let moves = false;
    for (let tries = 0; tries < 12; tries++) {
      const step = solve(a.map((row, i) => row.map((v, j) => (i === j ? v * (1 + damping) : v))), g);
      const next = step && p.map((v, i) => v + (i < q.h ? Math.min(Math.max(step[i], -1), 1) : step[i]));
      if (next) for (const l of q.limits) next[l.at] = Math.min(Math.max(next[l.at], l.lo), l.hi);
      if (next && q.sensible(next)) {
        const value = q.cost(next);
        if (value <= best) {
          moves = best - value > 1e-7 * Math.max(1, best);
          [p, best] = [next, value];
          damping = Math.max(damping / 10, 1e-9);
          break;
        }
      }
      damping *= 8;
    }
    if (!moves) break;
  }
  return { p, misfit: best };
}

/**
 * Starting points. For a grid of lifetimes, and of shifts where that is free, the best heights are a
 * linear problem, so every combination can be tried quickly. The best few are kept.
 */
function starts(q: Problem, o: DecayOptions): number[][] {
  if (o.shape) return smoothStarts(q, o);
  const span = (o.hi - o.lo + 1) * o.step;
  const grid = Array.from({ length: 12 }, (_, i) => Math.log(1.5 * o.step) + (i / 11) * Math.log((0.8 * span) / (1.5 * o.step)));
  const shifts = q.freeShift ? Array.from({ length: 13 }, (_, i) => ((i - 6) / 6.5) * q.reach) : [o.shift ?? 0];
  const w = q.data.map((v) => 1 / Math.max(v, 1));
  const y = q.data.map((v) => v - (q.freeBase ? 0 : (o.background as number)));
  const found: State[] = [];
  for (const shift of shifts) {
    const prompt = o.prompt && moved(o.prompt, shift);
    const basis = grid.map((v) => curve(o, prompt, Math.exp(v)).y);
    if (q.freeBase) basis.push(new Float64Array(q.m).fill(1));
    const dot = (a: Float64Array, b: Float64Array) => {
      let s = 0;
      for (let i = 0; i < q.m; i++) s += a[i] * b[i] * w[i];
      return s;
    };
    const gram = basis.map(() => new Array<number>(basis.length));
    basis.forEach((a, r) => basis.forEach((b, c) => c >= r && (gram[r][c] = gram[c][r] = dot(a, b))));
    const side = basis.map((a) => dot(a, y));
    const yy = dot(y, y);
    const pick = (chosen: number[], from: number): void => {
      if (chosen.length === q.n) {
        const use = q.freeBase ? [...chosen, basis.length - 1] : chosen;
        const h = solve(use.map((r) => use.map((c) => gram[r][c])), use.map((r) => side[r]));
        if (!h) return;
        const p = [...chosen.map((c) => grid[c]), ...h.slice(0, q.n)];
        if (q.freeBase) p.push(Math.max(h[q.n], q.least));
        if (q.freeShift) p.push(shift);
        found.push({ p, misfit: yy - h.reduce((s, v, i) => s + v * side[use[i]], 0) });
        return;
      }
      for (let i = from; i < grid.length; i++) pick([...chosen, i], i + 1);
    };
    pick([], 0);
  }
  // begin with light that decays where possible; the fit itself may still find a rise
  const rises = (s: State) => Number(s.p.slice(q.n, 2 * q.n).some((v) => v <= 0));
  found.sort((a, b) => rises(a) - rises(b) || a.misfit - b.misfit);
  // neighbours on the grid lead to the same answer, so keep ones that differ
  const kept: State[] = [];
  for (const s of found) {
    if (kept.every((k) => k.p.slice(0, q.n).some((v, i) => Math.abs(v - s.p[i]) > 0.9) || (q.freeShift && Math.abs(k.p[q.size - 1] - s.p[q.size - 1]) > 0.25 * q.reach))) kept.push(s);
    if (kept.length === 6) break;
  }
  return kept.map((s) => s.p);
}

/** The same for a smooth spread: a grid of lifetimes and widths, and of shifts. */
function smoothStarts(q: Problem, o: DecayOptions): number[][] {
  const span = q.m * o.step;
  const shifts = q.freeShift ? Array.from({ length: 7 }, (_, i) => ((i - 3) / 3.5) * q.reach) : [o.shift ?? 0];
  const w = q.data.map((v) => 1 / Math.max(v, 1));
  const under = q.freeBase ? 0 : (o.background as number);
  const found: State[] = [];
  for (let i = 0; i < 9; i++) {
    for (const width of [0.2, 0.6, 1.4]) {
      const shape = [Math.log(3 * o.step) + (i / 8) * Math.log(span / (3 * o.step)), Math.log(width)];
      for (const shift of shifts) {
        const { y } = q.terms(shape, shift)[0];
        const s = { yy: 0, y1: 0, one: 0, dy: 0, d1: 0, dd: 0 };
        for (let k = 0; k < q.m; k++) {
          const d = q.data[k] - under;
          s.yy += w[k] * y[k] * y[k];
          s.y1 += w[k] * y[k];
          s.one += w[k];
          s.dy += w[k] * d * y[k];
          s.d1 += w[k] * d;
          s.dd += w[k] * d * d;
        }
        const heights = q.freeBase ? solve([[s.yy, s.y1], [s.y1, s.one]], [s.dy, s.d1]) : [s.dy / s.yy];
        if (!heights || !(heights[0] > 0)) continue;
        const p = [...shape, heights[0]];
        if (q.freeBase) p.push(Math.max(heights[1], q.least));
        if (q.freeShift) p.push(shift);
        found.push({ p, misfit: s.dd - heights[0] * s.dy - (q.freeBase ? heights[1] * s.d1 : 0) });
      }
    }
  }
  found.sort((a, b) => a.misfit - b.misfit);
  const kept: State[] = [];
  for (const s of found) {
    if (kept.every((k) => k.p[1] !== s.p[1] || Math.abs(k.p[0] - s.p[0]) > 1.5)) kept.push(s);
    if (kept.length === 3) break;
  }
  return kept.map((s) => s.p);
}

/** How far the response may move, in channels. More than this and it belongs to another measurement. */
export const furthest = (prompt: Float64Array): number => Math.max(2, widthOf(prompt) / 2);

/** Full width at half maximum, in channels. */
export function widthOf(p: Float64Array): number {
  const top = p.reduce((a, b) => Math.max(a, b), 0);
  let n = 0;
  for (const v of p) if (v >= top / 2) n++;
  return n;
}

/** Fit a decay. With `from`, only the nearest answer to that one is looked for. */
export function fitDecay(counts: Float64Array, o: DecayOptions, from?: number[]): DecayFit | null {
  const q = problem(counts, o);
  if (q.m < q.size + 5 || !(o.step > 0)) return null;
  // quickly from each start, then to the end from the best two
  const near = (from ? [from] : starts(q, o)).map((p) => descend(q, p, 12)).sort((a, b) => a.misfit - b.misfit);
  if (!near.length) return null;
  let { p, misfit: found } = near.slice(0, 2).map((s) => descend(q, s.p)).reduce((a, b) => (b.misfit < a.misfit ? b : a));

  // between channels the response is joined by straight lines, so the best shift can sit in a corner at a whole
  // channel, which going downhill only circles
  const whole = q.freeShift ? Math.round(p[q.size - 1]) : NaN;
  if (Math.abs(whole) <= q.reach && Math.abs(p[q.size - 1] - whole) < 0.3) {
    const fixed = { ...o, shift: whole };
    const there = descend(problem(counts, fixed), p.slice(0, -1));
    if (there.misfit + q.pull(whole) < found) p = [...there.p, whole];
  }

  // one smooth curve can only fall
  if (o.shape && !(p[q.h] > 0)) return null;
  const { f } = q.model(p);
  const { a, g } = q.local(p);
  const none = o.shape !== undefined && p[1] <= Math.log(NARROWEST[o.shape]) + 1e-9;
  // a width at the end of its reach wasn't fitted, and would lend its own uncertainty to the rest
  if (none || (o.shape && p[1] >= Math.log(WIDEST) - 1e-9)) hold(a, g, 1);
  const inv = invert(a);
  const residuals = f.map((v, i) => (q.data[i] - v) / Math.sqrt(q.poisson ? Math.max(v, FLOOR) : Math.max(q.data[i], 1)));
  let [squares, along] = [0, 0];
  for (let i = 0; i < q.m; i++) {
    squares += residuals[i] ** 2;
    if (i) along += (residuals[i] - residuals[i - 1]) ** 2;
  }
  const freedom = q.m - q.size;
  const chi = squares / freedom;
  // a model that doesn't quite fit makes its own error bars too small
  const error = (i: number) => (inv && inv[i][i] > 0 ? Math.sqrt(inv[i][i] * Math.max(1, chi)) : NaN);
  const each = Array.from({ length: q.n }, (_, k): Component => {
    const tau = Math.exp(p[k]);
    return { tau, tauError: tau * error(k), amplitude: p[q.h + k], amplitudeError: error(q.h + k) };
  }).sort((x, y) => x.tau - y.tau);
  return {
    components: o.shape ? [] : each,
    spread: o.shape && { ...each[0], shape: o.shape, width: Math.exp(p[1]), widthError: none ? NaN : Math.exp(p[1]) * error(1), none },
    background: q.baseOf(p),
    backgroundError: q.freeBase ? error(q.base) : undefined,
    shift: o.prompt ? q.shiftOf(p) : undefined,
    shiftError: q.freeShift ? error(q.size - 1) : undefined,
    fit: f,
    residuals,
    squares,
    freedom,
    chi,
    durbinWatson: along / squares,
    misfit: q.misfit(f),
    end: p,
  };
}

/* ---------- which channels to fit ---------- */

export interface Window {
  lo: number;
  hi: number;
  /** The highest channel, after smoothing. */
  peak: number;
  /** Mean counts before the pulse, or undefined when too little was recorded there. */
  before?: number;
}

const mean = (a: Float64Array) => a.reduce((s, v) => s + v, 0) / a.length;

/**
 * Channels to start from. With an instrument response the fit starts at the peak. Without one it starts
 * as long after the peak as the rise took, once the pulse is over. The last few channels are left out,
 * because the electronics lose counts there.
 */
export function suggestWindow(counts: Float64Array, response: boolean): Window | null {
  const n = counts.length;
  let [first, last] = [0, n - 1];
  while (first < n && !(counts[first] > 0)) first++;
  while (last > first && !(counts[last] > 0)) last--;
  if (last - first < 20) return null;
  const half = Math.floor(n / 1500);
  let peak = first;
  let top = -Infinity;
  for (let i = first; i <= last; i++) {
    const v = mean(counts.subarray(Math.max(0, i - half), i + half + 1));
    if (v > top) [peak, top] = [i, v];
  }
  let rise = peak;
  while (rise > first && counts[rise] > 0.1 * top) rise--;
  // well clear of the foot of the pulse, and of the first channels
  const clear = rise - Math.max(3, peak - rise);
  const start = first + Math.ceil((last - first) * 0.01);
  const before = clear - start >= 5 ? mean(counts.subarray(start, clear)) : undefined;
  const hi = last - Math.ceil((last - first) * 0.02);
  const lo = response ? peak : peak + Math.max(2, peak - rise);
  return hi - lo < 20 ? null : { lo, hi, peak, before };
}

/**
 * The instrument response less its own background, as many channels long as the decay. Stretches that
 * don't rise clear of the background are set to zero: they hold only noise, which the convolution would
 * carry into the fit. A second, weaker pulse further on is kept.
 */
export function cleanPrompt(p: Float64Array, length: number): Float64Array {
  const out = new Float64Array(length);
  const [first, last] = [p.findIndex((v) => v > 0), p.findLastIndex((v) => v > 0)];
  if (first < 0) return out;
  // where most channels hold nothing at all, what was recorded is the pulse itself, and its ends show any background
  const bare = last - first < p.length / 2;
  const edges = Math.min(mean(p.subarray(first, first + 3)), mean(p.subarray(last - 2, last + 1)));
  // an error in the background is multiplied by the length of the decay, so the end of the trace is used too when it agrees
  const before = suggestWindow(p, true)?.before;
  const end = p.subarray(last - Math.floor((last - first) / 3), last - Math.ceil((last - first) * 0.02) + 1);
  const after = end.length ? mean(end) : 0;
  const under = bare ? edges : before !== undefined && Math.abs(after - before) >= 0.3 * Math.sqrt(Math.max(before, 1)) ? before : after;
  const scatter = bare ? Math.sqrt(edges) : end.length ? Math.sqrt(mean(end.map((v) => (v - after) ** 2))) : 0;
  const size = Math.max(8, Math.round((last - first) / 100));
  for (let a = first; a <= last; a += size) {
    const part = p.subarray(a, Math.min(a + size, last + 1));
    if (mean(part) - under <= (5 * scatter) / Math.sqrt(part.length)) continue;
    for (let i = 0; i < part.length && a + i < length; i++) out[a + i] = part[i] - under;
  }
  return out;
}

/** Where a pulse or a decay climbs through half its height. */
function riseOf(y: Float64Array): number {
  const w = suggestWindow(y, true);
  if (!w) return NaN;
  const half = (y[w.peak] + (w.before ?? 0)) / 2;
  let i = w.peak;
  while (i > 0 && y[i] > half) i--;
  return i;
}

/** How many channels the decay rises before its response, when that is more than a shift can put right. */
export function early(counts: Float64Array, prompt: Float64Array): number {
  const by = riseOf(prompt) - riseOf(counts);
  return by > furthest(prompt) + 1 ? by : 0;
}

/* ---------- how many exponentials ---------- */

/**
 * How much the misfit must fall before two more parameters are worth having: the Bayesian information
 * criterion, which asks for more when there are more channels.
 */
export const worthwhile = (channels: number): number => 2 * Math.log(channels);

/** Whether a fit with more exponentials improves on another by more than chance would. */
export const improves = (a: DecayFit, b: DecayFit): boolean => a.misfit - b.misfit > worthwhile(b.fit.length) * (b.components.length - a.components.length);

/**
 * The Bayesian information criterion, for models of different kinds: the misfit, plus a price for every number that was
 * fitted. The lower one is to be preferred. `noise` is the reduced χ² that even the best model leaves.
 */
export const criterion = (f: DecayFit, noise = 1): number => f.misfit / noise + (f.fit.length - f.freedom) * Math.log(f.fit.length);

/** Whether each lifetime is known well enough to be told from the others. */
export const resolved = (f: DecayFit): boolean => f.components.length === 1 || f.components.every((c, i, all) => c.tauError <= 0.3 * c.tau && (i === 0 || c.tau >= 1.4 * all[i - 1].tau));

/** The fewest exponentials that another one, with lifetimes that can be told apart, would not clearly improve on. */
export function enough(fits: (DecayFit | null)[]): number {
  let n = 1;
  for (let i = 1; i < fits.length; i++) {
    const [a, b] = [fits[n - 1], fits[i]];
    if (a && b && resolved(b) && improves(a, b)) n = i + 1;
  }
  return n;
}

/* ---------- averages ---------- */

export interface Averages {
  /** Share of the emitters, B/ΣB, and of the light, Bτ/ΣBτ. */
  amplitude: number[];
  light: number[];
  /** ΣBτ/ΣB: goes with quantum yields and rate constants. */
  byAmplitude: number;
  /** ΣBτ²/ΣBτ: the mean time at which a photon arrives. */
  byLight: number;
}

/** The two averages of any fit. */
export const averagesOf = (f: DecayFit): Pick<Averages, "byAmplitude" | "byLight"> => (f.spread ? spreadAverages(f.spread.shape, f.spread.tau, f.spread.width) : averages(f.components));

export function averages(c: Pick<Component, "tau" | "amplitude">[]): Averages {
  const sum = (f: (v: Pick<Component, "tau" | "amplitude">) => number) => c.reduce((s, v) => s + f(v), 0);
  const [b, bt, btt] = [sum((v) => v.amplitude), sum((v) => v.amplitude * v.tau), sum((v) => v.amplitude * v.tau * v.tau)];
  return { amplitude: c.map((v) => v.amplitude / b), light: c.map((v) => (v.amplitude * v.tau) / bt), byAmplitude: bt / b, byLight: btt / bt };
}
