/**
 * Fluorescence lifetimes from photon-counting decays: a background plus one to three exponentials,
 * either fitted to the tail or convolved with the instrument response.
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

export interface DecayFit {
  /** Shortest lifetime first. */
  components: Component[];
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

const FLOOR = 1e-6;

interface State {
  /** ln τ of each component, then amplitudes, then the background and shift where they are free. */
  p: number[];
  misfit: number;
}

function problem(counts: Float64Array, o: DecayOptions) {
  const n = o.exponentials;
  const m = o.hi - o.lo + 1;
  const data = counts.subarray(o.lo, o.hi + 1);
  const poisson = o.weights !== "data";
  const freeBase = o.background === "free";
  const freeShift = o.prompt !== undefined && o.shift === undefined;
  const base = 2 * n;
  const reach = o.prompt ? furthest(o.prompt) : 0;
  const size = base + Number(freeBase) + Number(freeShift);
  const shiftOf = (p: number[]) => (freeShift ? p[size - 1] : (o.shift ?? 0));
  const baseOf = (p: number[]) => (freeBase ? p[base] : (o.background as number));

  const model = (p: number[], shift = shiftOf(p)) => {
    const prompt = o.prompt && moved(o.prompt, shift);
    const parts = Array.from({ length: n }, (_, k) => curve(o, prompt, Math.exp(p[k])));
    const f = new Float64Array(m).fill(baseOf(p));
    parts.forEach((q, k) => {
      for (let i = 0; i < m; i++) f[i] += p[n + k] * q.y[i];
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
      } else s += (y - f[i]) ** 2 / Math.max(y, 1);
    }
    return s;
  };
  /** The curvature matrix and downhill direction at a point. */
  const local = (p: number[]) => {
    const { f, parts } = model(p);
    const d: Float64Array[] = [];
    parts.forEach((q, k) => d.push(q.slope.map((v) => v * p[n + k])));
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
    return { a, g };
  };
  return { n, m, reach, data, poisson, freeBase, freeShift, base, size, shiftOf, baseOf, model, misfit, local };
}

type Problem = ReturnType<typeof problem>;

/** Levenberg-Marquardt from one starting point. */
function descend(q: Problem, start: number[], o: DecayOptions, rounds = 80): State {
  let p = start;
  let best = q.misfit(q.model(p).f);
  let damping = 1e-3;
  const span = (o.hi - o.lo + 1) * o.step;
  for (let round = 0; round < rounds; round++) {
    const { a, g } = q.local(p);
    const s = q.size - 1;
    // at the end of its reach the shift is held, so that the rest can still improve
    if (q.freeShift && Math.abs(p[s]) >= q.reach && g[s] * p[s] > 0) {
      for (let i = 0; i < s; i++) a[i][s] = a[s][i] = 0;
      g[s] = 0;
    }
    let moves = false;
    for (let tries = 0; tries < 12; tries++) {
      const step = solve(a.map((row, i) => row.map((v, j) => (i === j ? v * (1 + damping) : v))), g);
      const next = step && p.map((v, i) => v + (i < q.n ? Math.min(Math.max(step[i], -1), 1) : step[i]));
      if (next && q.freeShift) next[s] = Math.min(Math.max(next[s], -q.reach), q.reach);
      if (next && next.slice(0, q.n).every((v) => v > Math.log(o.step / 20) && v < Math.log(span * 50))) {
        const value = q.misfit(q.model(next).f);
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
        if (q.freeBase) p.push(Math.max(h[q.n], 0.1));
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

/** How far the response may move, in channels. More than this and it belongs to another measurement. */
export const furthest = (prompt: Float64Array): number => Math.max(2, widthOf(prompt) / 2);

/** Full width at half maximum, in channels. */
export function widthOf(p: Float64Array): number {
  const top = p.reduce((a, b) => Math.max(a, b), 0);
  let n = 0;
  for (const v of p) if (v >= top / 2) n++;
  return n;
}

export function fitDecay(counts: Float64Array, o: DecayOptions): DecayFit | null {
  const q = problem(counts, o);
  if (q.m < q.size + 5 || !(o.step > 0)) return null;
  // quickly from each start, then to the end from the best two
  const near = starts(q, o).map((p) => descend(q, p, o, 12)).sort((a, b) => a.misfit - b.misfit);
  if (!near.length) return null;
  let { p, misfit } = near.slice(0, 2).map((s) => descend(q, s.p, o)).reduce((a, b) => (b.misfit < a.misfit ? b : a));

  // between channels the response is joined by straight lines, so the best shift can sit in a corner at a whole
  // channel, which going downhill only circles
  const whole = q.freeShift ? Math.round(p[q.size - 1]) : NaN;
  if (Math.abs(whole) <= q.reach && Math.abs(p[q.size - 1] - whole) < 0.3) {
    const fixed = { ...o, shift: whole };
    const there = descend(problem(counts, fixed), p.slice(0, -1), fixed);
    if (there.misfit < misfit) [p, misfit] = [[...there.p, whole], there.misfit];
  }

  const { f } = q.model(p);
  const { a } = q.local(p);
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
  const components = Array.from({ length: q.n }, (_, k): Component => {
    const tau = Math.exp(p[k]);
    return { tau, tauError: tau * error(k), amplitude: p[q.n + k], amplitudeError: error(q.n + k) };
  }).sort((x, y) => x.tau - y.tau);
  return {
    components,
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
    misfit,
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
  // an error in the background is multiplied by the length of the decay, so the end of the trace is used too when it agrees
  const before = suggestWindow(p, true)?.before;
  const end = p.subarray(last - Math.floor((last - first) / 3), last - Math.ceil((last - first) * 0.02) + 1);
  const after = end.length ? mean(end) : 0;
  const under = before !== undefined && Math.abs(after - before) >= 0.3 * Math.sqrt(Math.max(before, 1)) ? before : after;
  const scatter = end.length ? Math.sqrt(mean(end.map((v) => (v - after) ** 2))) : 0;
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

export function averages(c: Pick<Component, "tau" | "amplitude">[]): Averages {
  const sum = (f: (v: Pick<Component, "tau" | "amplitude">) => number) => c.reduce((s, v) => s + f(v), 0);
  const [b, bt, btt] = [sum((v) => v.amplitude), sum((v) => v.amplitude * v.tau), sum((v) => v.amplitude * v.tau * v.tau)];
  return { amplitude: c.map((v) => v.amplitude / b), light: c.map((v) => (v.amplitude * v.tau) / bt), byAmplitude: bt / b, byLight: btt / bt };
}
