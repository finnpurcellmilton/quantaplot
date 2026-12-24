import { noise, polyfit, smooth } from "./fit";
import { toUnit, usable, valueAt, type Points } from "./process";
import type { Kind, Spectrum } from "./types";
import { convertX, isPhoton } from "./units";

/** Somewhere worth measuring: a maximum, a minimum (CD only) or a shoulder on an absorption edge. */
export interface Feature {
  /** Position in the trace's own unit. */
  at: number;
  type: "peak" | "trough" | "shoulder";
  /** How far it stands above the valley beside it, in the trace's own y unit. Zero for a shoulder. */
  prominence: number;
  /** Height above the lowest part of the trace, or from zero for CD. */
  height: number;
}

const SIGNED: ReadonlySet<Kind> = new Set(["cd", "g"]);

export interface Setting {
  /** Half-width of the smoothing window, in x. */
  half: number;
  /** Noise left at each point after smoothing. */
  left: Float64Array;
  /** The lowest and highest values, leaving out the odd spike or saturated end. */
  lo: number;
  hi: number;
}

/** Noise around each point. Photon noise grows with the signal, so one number for the whole trace won't do. */
function localNoise(y: Float64Array, lag: number): Float64Array {
  const all = noise(y, lag);
  const block = 20 * lag;
  const out = new Float64Array(y.length);
  for (let from = 0; from < y.length; from += block) {
    const near = noise(y.subarray(Math.max(0, from - block / 2), from + 1.5 * block), lag);
    out.fill(Math.max(all, near), from, from + block);
  }
  return out;
}

/** How to treat a trace whose readings aren't independent, or whose bands have a known least width. */
export interface Care {
  /** Smooth over no more than this to either side. */
  widest: number;
  /** Noise rises and falls over this many readings, because the instrument filled in between those it measured. */
  lag: number;
  /** The smoothed trace and the noise left in it, if they are there already. */
  ready?: { curve: Float64Array; left: Float64Array };
}

/** Choose a window just wide enough to bring the noise near the top under 0.3% of the full height. */
export function setting(p: Points, { widest: most, lag }: Care = { widest: Infinity, lag: 1 }): Setting {
  const n = p.x.length;
  const sorted = Float64Array.from(p.y).sort();
  const [lo, hi] = [sorted[Math.floor(n * 0.02)], sorted[Math.ceil(n * 0.98) - 1]];
  const sigma = localNoise(p.y, lag);
  let top = 0;
  for (let i = 0; i < n; i++) if (Math.abs(p.y[i] - lo) > 0.5 * (hi - lo) && Math.abs(p.y[i] - lo) < 1.5 * (hi - lo)) top = Math.max(top, sigma[i]);
  // a parabola through m points keeps about sqrt(2.25 / m) of the noise
  const wanted = 2.25 * lag * (Math.max(top, noise(p.y, lag)) / (0.003 * (hi - lo))) ** 2;
  const step = (p.x[n - 1] - p.x[0]) / (n - 1);
  const m = Math.min(Math.max(5, wanted), Math.max(5, Math.min(61, n / 12, (2 * most) / step)));
  return { half: step * (m / 2), left: sigma.map((v) => v * Math.min(1, Math.sqrt((2.25 * lag) / m))), lo, hi };
}

/** Half the width, in eV, over which the bend of an absorption edge is judged; exciton bands are about 0.1 to 0.3 eV wide. */
const BEND = 0.06;

/**
 * How far a trace strays from a smooth curve over the width of a band: noise, and also the slow
 * ripple that second differences miss. The median, so that the bands themselves don't count.
 */
function ripple(p: Points, y: Float64Array): number {
  const off: number[] = [];
  for (let i = 0; i < y.length; i++) if (Number.isFinite(y[i])) off.push(Math.abs(p.y[i] - y[i]));
  off.sort((a, b) => a - b);
  return off.length ? 1.4826 * off[off.length >> 1] : 0;
}

/** Every maximum of a curve, with how far it stands above the higher of the valleys on either side. */
export function maxima(y: Float64Array): { i: number; prominence: number }[] {
  const n = y.length;
  const out: { i: number; prominence: number }[] = [];
  for (let i = 1; i < n - 1; i++) {
    const v = y[i];
    if (!(v > y[i - 1] && v >= y[i + 1])) continue;
    let left = v;
    let right = v;
    for (let k = i - 1; k >= 0 && y[k] <= v; k--) left = Math.min(left, y[k]);
    for (let k = i + 1; k < n && y[k] <= v; k++) right = Math.min(right, y[k]);
    out.push({ i, prominence: v - Math.max(left, right) });
  }
  return out;
}

export function findFeatures(whole: Pick<Spectrum, "x" | "y" | "xUnit" | "kind">): Feature[] {
  const s = usable(whole).trace;
  if (s.x.length < 7) return [];
  const p = { x: s.x, y: s.y };
  const { half, left: noiseAt, lo, hi } = setting(p);
  const y = smooth(p, half).y;
  const signed = SIGNED.has(s.kind);
  const edge = s.kind === "absorption" && isPhoton(s.xUnit);
  const wide = edge ? toUnit(s, "eV") : null;
  const curve = wide ? smooth(wide, BEND, 7) : null;
  const wave = wide && curve ? ripple(wide, curve.y) : 0;
  const span = hi - lo;
  const found: Feature[] = [];
  for (const sign of signed ? [1, -1] : [1]) {
    for (const { i, prominence } of maxima(sign > 0 ? y : y.map((v) => -v))) {
      const v = sign * y[i];
      if (signed && v <= 0) continue;
      const height = signed ? v : v - lo;
      // smoothed noise alone swings by up to about 7 of its standard deviations
      if (prominence < Math.max(8 * noiseAt[i], 6 * wave, 0.003 * span, 0.02 * height) || height < 0.02 * span) continue;
      found.push({ at: s.x[i], type: sign > 0 ? "peak" : "trough", prominence, height });
    }
  }
  found.sort((a, b) => b.prominence - a.prominence);
  found.length = Math.min(found.length, 10);
  if (wide && curve) found.push(...shoulders(s, wide, curve, wave, lo, span, found));
  return found.sort((a, b) => a.at - b.at);
}

/** Bands that don't rise to a maximum show as a minimum in the second derivative against energy. */
function shoulders(s: Pick<Spectrum, "xUnit">, p: Points, { y, bend }: { y: Float64Array; bend: Float64Array }, wave: number, lo: number, span: number, peaks: Feature[]): Feature[] {
  const n = p.x.length;
  const taken = peaks.map((f) => convertX(f.at, s.xUnit, "eV"));
  const found: { e: number; bulge: number; height: number }[] = [];
  for (let i = 1; i < n - 1; i++) {
    const e = p.x[i];
    if (e - p.x[0] < BEND || p.x[n - 1] - e < BEND) continue; // the window runs off the end
    if (!(bend[i] < 0 && bend[i] <= bend[i - 1] && bend[i] <= bend[i + 1])) continue;
    const height = y[i] - lo;
    // how far the curve bulges above a straight line across the window
    const bulge = (-bend[i] * BEND ** 2) / 2;
    if (height < 0.02 * span || bulge < Math.max(0.025 * height, 5 * wave)) continue;
    // a band has to be more bent than the edge on both sides of it
    const beside = (step: number) => {
      let top = bend[i];
      for (let k = i; k >= 0 && k < n && Math.abs(p.x[k] - e) < 3 * BEND; k += step) if (Number.isFinite(bend[k])) top = Math.max(top, bend[k]);
      return top;
    };
    if (Math.min(beside(-1), beside(1)) < 0.4 * bend[i]) continue;
    found.push({ e, bulge, height });
  }
  // ripple can split one band into several minima; keep the most bent
  found.sort((a, b) => b.bulge - a.bulge);
  const kept: typeof found = [];
  for (const f of found) if (![...taken, ...kept.map((k) => k.e)].some((t) => Math.abs(t - f.e) < 1.5 * BEND)) kept.push(f);
  return kept.map(({ e, height }) => ({ at: convertX(e, "eV", s.xUnit), type: "shoulder", prominence: 0, height }));
}

export interface Peak {
  x: number;
  /** Standard error of x from the scatter of the readings. */
  error: number;
  /** Height above the background; negative for a trough. */
  height: number;
  /** Where the trace crosses half of that height; missing where it doesn't. */
  low?: number;
  high?: number;
  fwhm?: number;
  /** How many points the curve through the top used. */
  fitted: number;
  /** Gap between points at the top. */
  step: number;
  /** Several equal readings at the top: the detector was probably saturated. */
  flat: boolean;
}

/** The mean of the lower end of a trace, taken as its flat background. */
export function flatBackground(p: Points): number {
  const n = p.y.length;
  const k = Math.max(1, Math.min(10, Math.floor(n * 0.03)));
  const mean = (from: number) => p.y.subarray(from, from + k).reduce((a, b) => a + b, 0) / k;
  return Math.min(mean(0), mean(n - k));
}

/** Measure the band nearest to `seed`, in whatever unit the points are in. */
export function measurePeak(p: Points, seed: number, sign: 1 | -1 = 1, background = 0, care?: Care): Peak | null {
  const n = p.x.length;
  if (n < 5) return null;
  const y = p.y.map((v) => sign * (v - background));
  const { half: around, left } = care?.ready ? { half: 0, left: care.ready.left } : setting(p, care);
  const s = care?.ready?.curve ?? smooth({ x: p.x, y }, around).y;
  let i = 0;
  for (let k = 1; k < n; k++) if (Math.abs(p.x[k] - seed) < Math.abs(p.x[i] - seed)) i = k;
  while (i > 0 && s[i - 1] > s[i]) i--;
  while (i < n - 1 && s[i + 1] > s[i]) i++;
  if (!(s[i] > 0) || i === 0 || i === n - 1) return null;

  // the top: down to 80% of the height, or halfway into the nearer valley if that comes first
  const valley = (step: number) => {
    let low = s[i];
    // a dip with a rise behind it that noise can't make is where the next band begins
    for (let k = i; k >= 0 && k < n && s[k] <= s[i] && s[k] - low <= 8 * left[k]; k += step) low = Math.min(low, s[k]);
    return low;
  };
  let level = Math.max(0.8 * s[i], s[i] - 0.5 * (s[i] - Math.max(valley(-1), valley(1))));
  let [a, b] = [i, i];
  // among crowded bands `left` is too high, because their curves look like noise to it
  const near = y.subarray(Math.max(0, i - 10), i + 11).map((v, k) => (v - s[Math.max(0, i - 10) + k]) ** 2);
  const shake = Math.min(left[i], Math.sqrt(near.reduce((q, v) => q + v, 0) / near.length));
  const reading = { x: p.x[i], y: y[i], error: NaN };
  let top = reading;
  for (let tries = 0; tries < 6; tries++) {
    [a, b] = [i, i];
    while (a > 0 && s[a - 1] >= level && s[a - 1] <= s[i]) a--;
    while (b < n - 1 && s[b + 1] >= level && s[b + 1] <= s[i]) b++;
    if (b - a < 2) [a, b] = [i - 1, i + 1];
    top = summit(p.x.subarray(a, b + 1), y.subarray(a, b + 1)) ?? reading;
    // the top can't be where the trace is clearly lower: the readings also cover a neighbour, so look closer. Noise makes less than 8
    if (b - a < 5 || s[i] - valueAt({ x: p.x, y: s }, top.x) < 8 * shake) break;
    level = (level + s[i]) / 2;
  }

  const half = top.y / 2;
  const cross = (step: 1 | -1): number | undefined => {
    let k = i;
    while (k >= 0 && k < n && s[k] > half) {
      if (s[k] > top.y * 1.02 + 1e-12) return undefined; // runs into a taller band first
      k += step;
    }
    if (k < 0 || k >= n || k === i) return undefined; // ends first, or a spike far above the smooth curve
    // with noisy data a line through the points between 40% and 60% is steadier than two points
    let [u, v] = [k, k];
    while (s[u - step] < 0.6 * top.y && u - step !== i) u -= step;
    while (s[v + step] > 0.4 * top.y && s[v + step] < s[v]) v += step;
    const [from, to] = [Math.min(u, v), Math.max(u, v)];
    if (to - from >= 3) {
      const [c, h] = [(p.x[from] + p.x[to]) / 2, (p.x[to] - p.x[from]) / 2];
      const line = polyfit(p.x.subarray(from, to + 1).map((q) => (q - c) / h), y.subarray(from, to + 1), 1);
      const x = line ? c + (h * (half - line[0])) / line[1] : NaN;
      if (x >= p.x[from] && x <= p.x[to]) return x;
    }
    const j = k - step;
    // the readings themselves, unless noise puts both on the same side; the smooth curve is always on either side
    const [u1, v1] = y[j] > half && y[k] <= half ? [y[j], y[k]] : [s[j], s[k]];
    return p.x[j] + ((p.x[k] - p.x[j]) * (u1 - half)) / (u1 - v1);
  };
  const [low, high] = [cross(-1), cross(1)];

  let most = -Infinity;
  for (let k = a; k <= b; k++) most = Math.max(most, y[k]);
  let run = 0;
  let longest = 0;
  for (let k = a; k <= b; k++) longest = Math.max(longest, (run = y[k] === most ? run + 1 : 0));
  return {
    x: top.x,
    error: top.error,
    height: sign * top.y,
    low,
    high,
    fwhm: low !== undefined && high !== undefined ? high - low : undefined,
    fitted: b - a + 1,
    step: (p.x[Math.min(n - 1, i + 1)] - p.x[Math.max(0, i - 1)]) / 2,
    flat: longest >= 4,
  };
}

/**
 * The highest point of a curve through the readings around the top. A cubic keeps a lopsided band from
 * being pulled to one side, but follows noise more, so it is used only where the readings call for it.
 */
export function summit(x: Float64Array, y: Float64Array): { x: number; y: number; error: number } | null {
  const m = x.length;
  const c = (x[0] + x[m - 1]) / 2;
  const h = (x[m - 1] - x[0]) / 2;
  const u = x.map((v) => (v - c) / h);
  for (const degree of m >= 8 ? [3, 2] : [2]) {
    const k = polyfit(u, y, degree);
    if (!k) continue;
    const [k0, k1, k2, k3 = 0] = k;
    let rss = 0;
    for (let i = 0; i < m; i++) rss += (y[i] - k0 - u[i] * (k1 + u[i] * (k2 + u[i] * k3))) ** 2;
    const scatter = Math.sqrt(rss / Math.max(1, m - degree - 1));
    // standard errors for evenly spaced readings: 175/4 for the cubic term, 75/4 or 3 for the slope
    if (degree === 3 && Math.abs(k3) < 3 * scatter * Math.sqrt(175 / (4 * m))) continue;
    const roots = Math.abs(k3) < 1e-12 * Math.abs(k2) ? [-k1 / (2 * k2)] : [1, -1].map((q) => (-k2 + q * Math.sqrt(k2 * k2 - 3 * k1 * k3)) / (3 * k3));
    const t = roots.find((r) => Math.abs(r) <= 1 && 2 * k2 + 6 * k3 * r < 0);
    if (t === undefined) continue;
    const slope = scatter * Math.sqrt((degree === 3 ? 75 / 4 : 3) / m);
    return { x: c + h * t, y: k0 + t * (k1 + t * (k2 + t * k3)), error: (h * slope) / Math.abs(2 * k2 + 6 * k3 * t) };
  }
  return null;
}
