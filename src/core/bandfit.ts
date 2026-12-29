import type { Points } from "./process";

/*
 * Overlapping bands taken apart: a sum of simple shapes on a baseline, fitted by least squares. Positions and
 * widths have no direct solution, so the fit starts from several guesses and keeps the best.
 */

export type Shape = "gauss" | "lorentz" | "voigt";
export type Baseline = "none" | "level" | "line";

export interface Value {
  v: number;
  /** One standard error, or Infinity when the data don't fix the value. */
  error: number;
}

export interface FittedBand {
  x: Value;
  /** Full width at half maximum. */
  width: Value;
  height: Value;
  area: number;
  /** Part of the area of all bands together. */
  share: number;
}

export interface BandFit {
  shape: Shape;
  baseline: Baseline;
  /** From low x to high x. */
  bands: FittedBand[];
  /** The Lorentzian part of a pseudo-Voigt shape. */
  mix?: Value;
  x: Float64Array;
  total: Float64Array;
  /** The bands one by one, without the baseline. */
  parts: Float64Array[];
  under: Float64Array;
  /** Data less fit, in units of `scatter`. */
  residuals: Float64Array;
  /** Typical distance of the data from the fit. */
  scatter: number;
  /** Sum of the squared distances from the fit, and from the mean of the data. */
  squares: number;
  spread: number;
  r2: number;
  /** How alike neighbouring residuals are: 0 for noise, near 1 when the fit misses in waves. */
  alike: number;
  readings: number;
}

export interface BandFitInput {
  shape: Shape;
  baseline: Baseline;
  /** Bands may point down, as in CD. */
  signed: boolean;
  /** Where bands can be seen, the clearest first. */
  seen: number[];
  /** What a level and a slope have become where the readings were rescaled. Left out, they are 1 and x. */
  under?: Float64Array[];
}

export const MOST = 8;
/** The area of a band of height 1 and width 1. */
export const AREA = { gauss: Math.sqrt(Math.PI / (4 * Math.LN2)), lorentz: Math.PI / 2 };
export const areaFactor = (shape: Shape, mix = 0): number => (shape === "voigt" ? mix * AREA.lorentz + (1 - mix) * AREA.gauss : AREA[shape]);

/** Data moved to run from −1 to 1 and to about 1 in height, where one set of limits suits all. */
interface Scaled extends Points {
  shape: Shape;
  signed: boolean;
  /** The curves that the baseline is made of. */
  under: Float64Array[];
  /** The narrowest band worth fitting, as the logarithm of its width. */
  least: number;
}

/** Position, logarithm of the width, and height of each band; then the mix; then the level and slope of the baseline. */
type Parameters = number[];

const CURVES = { none: 0, level: 1, line: 2 };
const count = (s: Scaled, p: Parameters) => (p.length - s.under.length - (s.shape === "voigt" ? 1 : 0)) / 3;
const FOUR_LN2 = 4 * Math.LN2;
/** Twice the range. Anything broader is a baseline. */
const WIDEST = Math.log(4);

function limits(s: Scaled, p: Parameters): [number, number][] {
  const n = count(s, p);
  return p.map((_, i) => (i < 3 * n ? ([[-1, 1], [s.least, WIDEST], [s.signed ? -20 : 0, 20]] as [number, number][])[i % 3] : s.shape === "voigt" && i === 3 * n ? [0, 1] : [-20, 20]));
}

/** The sum of squares and, if asked, the matrix and vector of the normal equations. */
function misfit(s: Scaled, p: Parameters, a?: Float64Array, g?: Float64Array): number {
  const m = p.length;
  const n = count(s, p);
  const mix = s.shape === "voigt" ? p[3 * n] : s.shape === "lorentz" ? 1 : 0;
  const base = m - s.under.length;
  const d = new Float64Array(m);
  const widths = Array.from({ length: n }, (_, k) => Math.exp(p[3 * k + 1]));
  a?.fill(0);
  g?.fill(0);
  let sum = 0;
  for (let i = 0; i < s.x.length; i++) {
    const u = s.x[i];
    let f = 0;
    let byMix = 0;
    for (let k = 0; k < n; k++) {
      const [w, h] = [widths[k], p[3 * k + 2]];
      const z = (u - p[3 * k]) / w;
      const gauss = mix < 1 || s.shape === "voigt" ? Math.exp(-FOUR_LN2 * z * z) : 0;
      const lorentz = mix > 0 || s.shape === "voigt" ? 1 / (1 + 4 * z * z) : 0;
      const v = mix * lorentz + (1 - mix) * gauss;
      f += h * v;
      if (!a) continue;
      /** −z times the slope against z. */
      const steep = mix * 8 * z * lorentz * lorentz + (1 - mix) * 2 * FOUR_LN2 * z * gauss;
      d[3 * k] = (h * steep) / w;
      d[3 * k + 1] = h * steep * z;
      d[3 * k + 2] = v;
      byMix += h * (lorentz - gauss);
    }
    if (s.shape === "voigt") d[3 * n] = byMix;
    for (let q = base; q < m; q++) {
      d[q] = s.under[q - base][i];
      f += p[q] * d[q];
    }
    const r = s.y[i] - f;
    sum += r * r;
    if (!a || !g) continue;
    for (let q = 0; q < m; q++) {
      g[q] += d[q] * r;
      for (let c = 0; c <= q; c++) a[q * m + c] += d[q] * d[c];
    }
  }
  return sum;
}

/** Cholesky factor of the lower half of a matrix, for the parameters in `free`. Null when it has none. */
function factor(a: Float64Array, m: number, free: number[], damping: number): number[][] | null {
  const l: number[][] = [];
  for (let i = 0; i < free.length; i++) {
    l.push([]);
    for (let j = 0; j <= i; j++) {
      const [p, q] = [free[i], free[j]];
      let v = a[Math.max(p, q) * m + Math.min(p, q)] + (i === j ? damping * (a[p * m + p] + 1e-9) : 0);
      for (let k = 0; k < j; k++) v -= l[i][k] * l[j][k];
      if (i === j) {
        if (!(v > 1e-13 * (a[p * m + p] + 1e-9))) return null;
        l[i].push(Math.sqrt(v));
      } else l[i].push(v / l[j][j]);
    }
  }
  return l;
}

function solve(l: number[][], b: number[]): number[] {
  const x = [...b];
  for (let i = 0; i < x.length; i++) {
    for (let k = 0; k < i; k++) x[i] -= l[i][k] * x[k];
    x[i] /= l[i][i];
  }
  for (let i = x.length - 1; i >= 0; i--) {
    for (let k = i + 1; k < x.length; k++) x[i] -= l[k][i] * x[k];
    x[i] /= l[i][i];
  }
  return x;
}

/** Levenberg–Marquardt inside limits. A value that presses against its limit is held there. */
function descend(s: Scaled, start: Parameters, steps: number): End {
  const m = start.length;
  const within = limits(s, start);
  const clamp = (p: Parameters) => p.map((v, i) => Math.min(Math.max(v, within[i][0]), within[i][1]));
  let p = clamp(start);
  const [a, g] = [new Float64Array(m * m), new Float64Array(m)];
  let sum = misfit(s, p, a, g);
  let damping = 1e-3;
  for (let round = 0; round < steps; round++) {
    const free = p.flatMap((v, i) => ((v <= within[i][0] && g[i] <= 0) || (v >= within[i][1] && g[i] >= 0) ? [] : [i]));
    if (!free.length) break;
    let gained = 0;
    for (; damping < 1e9; damping *= 6) {
      const l = factor(a, m, free, damping);
      if (!l) continue;
      const by = solve(l, free.map((i) => g[i]));
      const next = [...p];
      free.forEach((i, k) => (next[i] += by[k]));
      const tried = clamp(next);
      const now = misfit(s, tried);
      if (!(now < sum)) continue;
      gained = (sum - now) / (sum || 1);
      p = tried;
      break;
    }
    if (!gained) break;
    sum = misfit(s, p, a, g);
    damping = Math.max(damping / 10, 1e-12);
    if (gained < 1e-10) break;
  }
  return { p, sum };
}

/** Neighbouring readings averaged until there are few, for trying many starting points quickly. */
function thinned(s: Scaled, most: number): Scaled {
  const by = Math.ceil(s.x.length / most);
  if (by < 2) return s;
  const n = Math.floor(s.x.length / by);
  const mean = (v: Float64Array) => Float64Array.from({ length: n }, (_, i) => v.subarray(i * by, (i + 1) * by).reduce((a, b) => a + b, 0) / by);
  return { ...s, x: mean(s.x), y: mean(s.y), under: s.under.map(mean) };
}

/** How far the data stay above half of their height at `at`, as a first guess at a width. */
function guessWidth({ x, y }: Points, at: number): number {
  let i = x.findIndex((v) => v >= at);
  if (i < 0) i = x.length - 1;
  const half = Math.abs(y[i]) / 2;
  let [a, b] = [i, i];
  while (a > 0 && Math.abs(y[a]) > half) a--;
  while (b < x.length - 1 && Math.abs(y[b]) > half) b++;
  return Math.min(Math.max(2 * Math.min(at - x[a] || Infinity, x[b] - at || Infinity), 0.05), 1);
}

const middle = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];

function guess(s: Scaled, at: number[], narrower: number): Parameters {
  const flat = s.under[0] as Float64Array | undefined;
  const low = flat ? Math.min(...[0, 1, 2].flatMap((i) => [i, s.y.length - 1 - i]).map((i) => s.y[i] / flat[i])) : 0;
  const above = { x: s.x, y: flat ? s.y.map((v, i) => v - low * flat[i]) : s.y };
  const near = (u: number) => above.y[Math.max(0, s.x.findIndex((v) => v >= u))];
  const p = at.flatMap((u) => {
    const apart = Math.min(...at.filter((v) => v !== u).map((v) => Math.abs(v - u)), 2);
    return [u, Math.log(Math.max(Math.min(guessWidth(above, u), 1.2 * apart) / narrower, Math.exp(s.least))), near(u)];
  });
  return [...p, ...(s.shape === "voigt" ? [0.3] : []), ...s.under.map((_, q) => (q ? 0 : low))];
}

/** Put a band into a fit that has one fewer. */
const insert = (s: Scaled, p: Parameters, bands: number[][]): Parameters => [...bands.flat(), ...p.slice(3 * count(s, p))];

/** Places to start from with one more band than `p`: where the data stand furthest above it, and each band split in two. */
function onwards(s: Scaled, p: Parameters): Parameters[] {
  const n = count(s, p);
  const bands = Array.from({ length: n }, (_, k) => p.slice(3 * k, 3 * k + 3));
  const usual = middle(bands.map((b) => b[1]));
  const rest = residualsOf(s, p);
  const reach = Math.max(2, Math.round(rest.length / 60));
  let [best, at] = [0, 0];
  let sum = 0;
  for (let i = 0; i < rest.length; i++) {
    sum += rest[i] - (rest[i - 2 * reach - 1] ?? 0);
    const mean = sum / (2 * reach + 1);
    if (i >= 2 * reach && (s.signed ? Math.abs(mean) : mean) > Math.abs(best)) [best, at] = [mean, i - reach];
  }
  const out = best ? [Math.log(0.5), 0].map((by) => insert(s, p, [...bands, [s.x[at], Math.max(usual + by, s.least), best]])) : [];
  for (let k = 0; k < n; k++) {
    const [c, w, h] = bands[k];
    const off = 0.3 * Math.exp(w);
    out.push(insert(s, p, [...bands.filter((_, q) => q !== k), [c - off, w - 0.35, 0.7 * h], [c + off, w - 0.35, 0.7 * h]]));
  }
  return out;
}

function valuesOf(s: Scaled, p: Parameters, k: number): Float64Array {
  const n = count(s, p);
  const mix = s.shape === "voigt" ? p[3 * n] : s.shape === "lorentz" ? 1 : 0;
  const [c, w, h] = [p[3 * k], Math.exp(p[3 * k + 1]), p[3 * k + 2]];
  return s.x.map((u) => {
    const z = (u - c) / w;
    return h * (mix / (1 + 4 * z * z) + (1 - mix) * Math.exp(-FOUR_LN2 * z * z));
  });
}

const baseOf = (s: Scaled, p: Parameters): Float64Array => s.x.map((_, i) => s.under.reduce((sum, c, q) => sum + p[p.length - s.under.length + q] * c[i], 0));

function residualsOf(s: Scaled, p: Parameters): Float64Array {
  const out = Float64Array.from(s.y);
  for (const part of [baseOf(s, p), ...Array.from({ length: count(s, p) }, (_, k) => valuesOf(s, p, k))]) for (let i = 0; i < out.length; i++) out[i] -= part[i];
  return out;
}

/** How alike neighbours are, from 0 to nearly 1. */
function likeness(r: Float64Array): number {
  let [top, all] = [0, 0];
  for (let i = 0; i < r.length; i++) {
    all += r[i] * r[i];
    if (i) top += r[i] * r[i - 1];
  }
  return all > 0 ? Math.min(Math.max(top / all, 0), 0.99) : 0;
}

/** Places to start from with one band fewer than `p`: each band left out in turn. */
const backwards = (s: Scaled, p: Parameters): Parameters[] =>
  Array.from({ length: count(s, p) }, (_, k) => insert(s, p, Array.from({ length: count(s, p) }, (_, q) => p.slice(3 * q, 3 * q + 3)).filter((_, q) => q !== k)));

/** Bands spread evenly over the range, all of them wide. */
const evenly = (s: Scaled, n: number): Parameters => guess(s, Array.from({ length: n }, (_, k) => (2 * k + 1) / n - 1), 1);

/**
 * Fits with one band, two bands and so on up to `most`. Each starts from the one before it, with a band added, and
 * from the one after it, with a band taken away. An entry is missing when there are too few readings for it.
 */
export function fitBands(p: Points, o: BandFitInput, most: number): BandFit[] {
  const set = scaled(p, o);
  if (!set) return [];
  const { s, seen } = set;
  const quick = thinned(s, 240);
  const top = Math.min(most, MOST, Math.floor((s.x.length - 6) / 3));
  /** The best ends so far for one band, two bands and so on. */
  const ends: End[][] = [];
  const add = (n: number, starts: Parameters[]) => {
    const was = ends[n - 1]?.[0].sum ?? Infinity;
    ends[n - 1] = best(quick, starts, ends[n - 1]);
    return ends[n - 1][0].sum < 0.999 * was;
  };
  for (let n = 1; n <= top; n++) {
    const highest = quick.x[quick.y.reduce((b, v, i) => (Math.abs(v) > Math.abs(quick.y[b]) ? i : b), 0)];
    add(n, [evenly(quick, n), ...(n > 1 ? onwards(quick, ends[n - 2][0].p) : [guess(quick, [highest], 1)]), ...(seen.length >= n ? [1, 2].map((by) => guess(quick, seen.slice(0, n), by)) : [])]);
  }
  const better = Array.from({ length: top }, () => false);
  for (let n = top - 1; n >= 1; n--) better[n - 1] = add(n, backwards(quick, ends[n][0].p));
  for (let n = 2; n <= top; n++) if (better[n - 2]) better[n - 1] = add(n, onwards(quick, ends[n - 2][0].p)) || better[n - 1];
  return ends.map((e) => describe(p, o, s, finish(s, e)));
}

/** One fit that starts from these positions and no others. */
export function fitFrom(p: Points, o: BandFitInput, at: number[]): BandFit | null {
  const set = scaled(p, o);
  if (!set || !at.length || at.length > MOST || set.s.x.length < 3 * at.length + 6) return null;
  const quick = thinned(set.s, 300);
  const from = at.map((v) => (v - set.mid) / set.half);
  return describe(p, o, set.s, finish(set.s, best(quick, [1, 2, 4].map((by) => guess(quick, from, by)))));
}

function scaled({ x, y }: Points, o: BandFitInput): { s: Scaled; seen: number[]; mid: number; half: number } | null {
  const n = x.length;
  const scale = y.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
  if (n < 9 || !(x[n - 1] > x[0]) || !(scale > 0) || !y.every(Number.isFinite)) return null;
  const [mid, half] = [(x[0] + x[n - 1]) / 2, (x[n - 1] - x[0]) / 2];
  // two and a half readings across half of its height is the least that can be told from a spike
  const u = x.map((v) => (v - mid) / half);
  const under = (o.under ?? [x.map(() => 1), u]).slice(0, CURVES[o.baseline]).map((c) => {
    const top = c.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
    return c.map((v) => v / top);
  });
  const s: Scaled = { shape: o.shape, signed: o.signed, under, x: u, y: y.map((v) => v / scale), least: Math.log(5 / (n - 1)) };
  return { s, seen: o.seen.filter((v) => v >= x[0] && v <= x[n - 1]).map((v) => (v - mid) / half), mid, half };
}

interface End {
  p: Parameters;
  sum: number;
}

/** The two best ends. All starts get a few steps, and only those that look good after them go on. */
function best(s: Scaled, starts: Parameters[], had: End[] = []): End[] {
  const first = starts.map((p) => descend(s, p, 15)).sort((a, b) => a.sum - b.sum);
  return [...had, ...first.slice(0, 4).map((e) => descend(s, e.p, 80))].sort((a, b) => a.sum - b.sum).slice(0, 2);
}

/** Take the best end further with every reading, and the second too if it is close: averaging can swap the two. */
function finish(s: Scaled, ends: End[]): Parameters {
  return ends
    .filter((e) => e.sum <= 1.05 * ends[0].sum)
    .map((e) => descend(s, e.p, 200))
    .reduce((a, b) => (b.sum < a.sum ? b : a)).p;
}

function describe({ x, y }: Points, o: BandFitInput, s: Scaled, raw: Parameters): BandFit {
  const n = count(s, raw);
  const order = Array.from({ length: n }, (_, k) => k).sort((a, b) => raw[3 * a] - raw[3 * b]);
  const p = insert(s, raw, order.map((k) => raw.slice(3 * k, 3 * k + 3)));
  const m = p.length;
  const scale = y.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
  const [mid, half] = [(x[0] + x[x.length - 1]) / 2, (x[x.length - 1] - x[0]) / 2];

  const [a, g] = [new Float64Array(m * m), new Float64Array(m)];
  const sum = misfit(s, p, a, g);
  const rest = residualsOf(s, p);
  const alike = likeness(rest);
  const scatter = Math.sqrt(sum / Math.max(1, x.length - m));
  const within = limits(s, p);
  const free = p.flatMap((v, i) => (v > within[i][0] && v < within[i][1] ? [i] : []));
  const l = factor(a, m, free, 0);
  /** Alike neighbours tell the same thing twice, so there are fewer readings than it seems. */
  const wider = Math.sqrt((1 + alike) / (1 - alike));
  const error = (i: number): number => {
    const k = free.indexOf(i);
    if (!l || k < 0) return Infinity;
    return scatter * wider * Math.sqrt(solve(l, free.map((_, q) => Number(q === k)))[k]);
  };
  const mix = s.shape === "voigt" ? { v: p[3 * n], error: error(3 * n) } : undefined;
  const by = areaFactor(s.shape, mix?.v);
  const bands = order.map((_, k): Omit<FittedBand, "share"> => {
    const [c, w, h] = [p[3 * k] * half + mid, Math.exp(p[3 * k + 1]) * half, p[3 * k + 2] * scale];
    return { x: { v: c, error: error(3 * k) * half }, width: { v: w, error: error(3 * k + 1) * w }, height: { v: h, error: error(3 * k + 2) * scale }, area: by * w * h };
  });
  const all = bands.reduce((q, b) => q + Math.abs(b.area), 0);
  const mean = y.reduce((q, v) => q + v, 0) / y.length;
  const spread = y.reduce((q, v) => q + (v - mean) ** 2, 0);
  const squares = sum * scale * scale;
  const parts = order.map((_, k) => valuesOf(s, p, k).map((v) => v * scale));
  const under = baseOf(s, p).map((v) => v * scale);
  return {
    shape: o.shape,
    baseline: o.baseline,
    bands: bands.map((b) => ({ ...b, share: all > 0 ? Math.abs(b.area) / all : 0 })),
    mix,
    x,
    total: under.map((v, i) => parts.reduce((q, part) => q + part[i], v)),
    parts,
    under,
    residuals: rest.map((v) => (scatter > 0 ? v / scatter : 0)),
    scatter: scatter * scale,
    squares,
    spread,
    r2: spread > 0 ? 1 - squares / spread : 1,
    alike,
    readings: x.length,
  };
}
