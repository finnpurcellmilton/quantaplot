import { noise, polyfit, smooth } from "./fit";
import { doneOf, type Asked } from "./prepare";
import { BESIDE, stepsIn, toUnit, usable, valueAt, withoutSteps, type Points } from "./process";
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
  /** The lowest places between it and the peaks beside it, or else the ends of the trace. Missing for a shoulder. */
  between?: [number, number];
}

/** The same stretch on another axis. */
export const stretchOf = (f: Feature, as: (x: number) => number): [number, number] | undefined => f.between && (f.between.map(as).sort((a, b) => a - b) as [number, number]);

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
  /** Smooth over no more than this to either side. Without it, the narrowest band that is clear sets the limit. */
  widest?: number;
  /** Noise rises and falls over this many readings, because the instrument filled in between those it measured. */
  lag: number;
  /** Over so many readings the trace was smoothed. */
  smoothed?: number;
  /** So many times more noise there is than neighbours show, because the instrument averages while it scans. */
  waves?: number;
  /** The smoothed trace and the noise left in it, if they are there already. */
  ready?: { curve: Float64Array; left: Float64Array };
}

/** For CD, whose bands are broad and whose noise comes in waves that could pass for narrow ones. */
export const BROAD: Care = { widest: Infinity, lag: 1 };

/** Instruments average while they scan, mostly over less than this, in nm. */
export const APART = 3;

/**
 * Neighbouring readings that share light differ too little, and so tell too little of the scatter. Readings further apart
 * tell all of it, but also differ by the bend of the bands. Fourth differences take off what broad bands do. What narrow ones
 * do is 16 times less at half the distance, and that of noise hardly less, so a shorter distance is taken for those.
 */
export function scatterOf({ x, y }: Points): { scatter: number; alike: number } {
  const v = y.filter(Number.isFinite);
  const near = noise(v);
  const at = (lag: number) => noise(v.slice(lag, -lag).map((q, i) => v[i] - 2 * q + v[i + 2 * lag]), lag) * Math.sqrt(6 / 70);
  for (let lag = Math.round((APART * (x.length - 1)) / (x[x.length - 1] - x[0])); lag > 1; lag >>= 1) {
    const far = at(lag);
    if (far <= 3 * at(lag >> 1)) return far > near ? { scatter: far, alike: far / near } : { scatter: near, alike: 1 };
  }
  return { scatter: near, alike: 1 };
}

/** How to treat a trace of this kind, which may have been smoothed on the page. */
export const careFor = (s: Asked & Points): Care => ({ ...(SIGNED.has(s.kind) && { widest: Infinity, ...(s.xUnit === "nm" && { waves: scatterOf(s).alike }) }), lag: 1, smoothed: doneOf(s).smooth });

/**
 * Once a parabola was laid through every n readings, those that are `lag` apart differ by far less than the noise that is left.
 * This is how many times less, from the weights that the parabola gives to the readings.
 */
function hiddenBy(n: number, lag: number): number {
  const half = n >> 1;
  const weight = (j: number) => (Math.abs(j) > half ? 0 : 3 * half * (half + 1) - 1 - 5 * j * j);
  let [left, seen] = [0, 0];
  for (let j = -half - lag; j <= half + lag; j++) {
    left += weight(j) ** 2;
    seen += (weight(j - lag) - 2 * weight(j) + weight(j + lag)) ** 2 / 6;
  }
  return Math.sqrt(left / seen);
}

/** Once a parabola was laid through every n readings, only one in so many has noise of its own. */
const alike = (n = 1): number => Math.max(1, n / 2.25);
/** The same where an instrument took each reading as the mean of the last few, from how much more noise there is than neighbours show. */
const shared = (waves = 1): number => waves ** 2 / 1.5;
/** How many times more noise there was before a trace was smoothed over n readings than neighbours show now. */
export const noiseBefore = (n: number): number => hiddenBy(n, 1) * Math.sqrt(alike(n));

/** Smooth over no more than this part of the narrowest band, which leaves its height and place alone. */
const PART = 0.6;
/** A band is clear without smoothing if it is this part of the full height, and this many times the noise. */
const CLEAR = { height: 0.2, noise: 25 };

/** How many readings lie in the upper half of the narrowest band that is clear without smoothing. Spikes of one or two don't count. */
function narrowest(p: Points, sigma: Float64Array, span: number): number {
  const step = (p.x[p.x.length - 1] - p.x[0]) / (p.x.length - 1);
  const y = smooth(p, 2.2 * step).y;
  let least = Infinity;
  for (const sign of [1, -1]) {
    for (const { i, prominence } of maxima(sign > 0 ? y : y.map((v) => -v))) {
      if (prominence < Math.max(CLEAR.height * span, CLEAR.noise * sigma[i])) continue;
      const half = sign * y[i] - prominence / 2;
      let [a, b] = [i, i];
      while (a > 0 && sign * p.y[a - 1] > half) a--;
      while (b < y.length - 1 && sign * p.y[b + 1] > half) b++;
      if (b - a > 1) least = Math.min(least, b - a + 1);
    }
  }
  return least;
}

/** Choose a window just wide enough to bring the noise near the top under 0.3% of the full height, but not to flatten a band. */
export function setting(p: Points, care?: Care): Setting {
  const { widest: most = Infinity, lag, smoothed = 1, waves = 1 } = care ?? BROAD;
  const n = p.x.length;
  const more = Math.max(hiddenBy(smoothed, lag), waves);
  const sorted = Float64Array.from(p.y).sort();
  const [lo, hi] = [sorted[Math.floor(n * 0.02)], sorted[Math.ceil(n * 0.98) - 1]];
  const sigma = localNoise(p.y, lag).map((v) => v * more);
  let top = 0;
  for (let i = 0; i < n; i++) if (Math.abs(p.y[i] - lo) > 0.5 * (hi - lo) && Math.abs(p.y[i] - lo) < 1.5 * (hi - lo)) top = Math.max(top, sigma[i]);
  // a parabola through m points keeps about sqrt(2.25 / m) of the noise, and takes nothing more away where more were smoothed before
  const few = Math.max(2.25 * lag, smoothed, 2.25 * shared(waves));
  const wanted = few * (Math.max(top, more * noise(p.y, lag)) / (0.003 * (hi - lo))) ** 2;
  const step = (p.x[n - 1] - p.x[0]) / (n - 1);
  const bands = care?.widest !== undefined || wanted <= 5 ? Infinity : PART * narrowest(p, sigma, hi - lo);
  const m = Math.min(Math.max(5, wanted), Math.max(5, Math.min(61, n / 12, (2 * most) / step, bands)));
  return { half: step * (m / 2), left: sigma.map((v) => v * Math.min(1, Math.sqrt(few / m))), lo, hi };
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

/** More than anyone would want to read. */
const MOST = 60;
/** No peak is looked for so close, in nm, to a patch without light. */
export const NEXT = 30;

type Searched = Points & Asked;
interface Found {
  list: readonly Feature[];
  /** How many less clear ones are left out of the list. */
  more: number;
  /** Where an absorption trace turns down because its light ends, which isn't listed unless `every` top is asked for. */
  turn?: number;
}

/** The last answer for each trace, by its readings. One drawing asks for it several times, and a long trace takes seconds. */
const answers = new WeakMap<Float64Array, { of: unknown[]; found: Found }>();

export const findFeatures = (whole: Searched, every = false): readonly Feature[] => clearest(whole, every).list;

/** The clearest features. */
export function clearest(whole: Searched, every = false): Found {
  const of = [every, whole.x, whole.xUnit, whole.kind, whole.prep?.times, doneOf(whole).smooth, whole.raw?.x, whole.raw?.y];
  const last = answers.get(whole.y);
  if (last && of.every((v, i) => v === last.of[i])) return last.found;
  const found = search(whole, every);
  answers.set(whole.y, { of, found });
  return found;
}

/**
 * Where the solvent, the cuvette or the sample takes all the light, the absorbance that an instrument shows turns and falls, to
 * where the readings jump or the trace ends. Is this top such a turn? A band falls about as slowly as it rose, and its readings
 * scatter alike on both sides. `short` is the direction of short wavelengths, `cut` says that readings beyond were left out.
 */
function lightEnds({ x, y }: Points, curve: Float64Array, f: Feature, nm: (x: number) => number, short: 1 | -1, cut: boolean): boolean {
  const i = x.indexOf(f.at);
  const inside = (k: number) => k >= 0 && k < x.length;
  let [low, climb, valley] = [i, 0, i];
  for (let k = i; inside(k); k += short) {
    if (curve[k] < curve[low]) [low, climb] = [k, 0];
    climb = Math.max(climb, curve[k] - curve[low]);
  }
  const fall = curve[i] - curve[low];
  const far = Math.min(15, Math.max(6, Math.abs(i - low)));
  const scatter = (step: number) => noise(step > 0 ? y.subarray(i, i + far + 1) : y.subarray(Math.max(0, i - far), i + 1));
  const [dark, lit] = [scatter(short), scatter(-short)];
  // beyond a band the absorbance climbs again
  if (climb > Math.max(fall / 4, 5 * dark)) return false;
  /** How many nm away the curve comes down by this much. */
  const way = (step: number, by: number): number => {
    let k = i;
    while (inside(k + step) && curve[k + step] > curve[i] - by) k += step;
    const part = inside(k + step) ? (curve[k] - curve[i] + by) / (curve[k] - curve[k + step]) : 0;
    return Math.abs(nm(x[k]) - nm(x[i])) + (part && part * Math.abs(nm(x[k + step]) - nm(x[k])));
  };
  if (way(short, fall / 2) > 40) return false;
  if (dark > Math.max(5 * lit, 0.005 * Math.abs(curve[i]))) return true;
  for (let k = i; inside(k) && x[k] >= f.between![0] && x[k] <= f.between![1]; k -= short) if (curve[k] < curve[valley]) valley = k;
  // both flanks over the same heights. Over a few nm the smoothing makes them more alike
  const by = Math.min(fall / 2, curve[i] - curve[valley]);
  const [down, up] = [short, -short].map((step) => way(step, by) - way(step, by / 5));
  return up > down * Math.min(4, Math.max(cut ? 0 : 2.5, down));
}

function search(whole: Searched, every: boolean): Found {
  const { trace, from, holes } = usable(whole);
  const steps = stepsIn(trace);
  const s = withoutSteps(trace, undefined, steps);
  if (s.x.length < 7) return { list: [], more: 0 };
  const p = { x: s.x, y: s.y };
  const signed = SIGNED.has(s.kind);
  const care = careFor(whole);
  const { half, left: noiseAt, lo, hi } = setting(p, care);
  const y = smooth(p, half).y;
  const edge = s.kind === "absorption" && isPhoton(s.xUnit);
  const wide = edge ? toUnit(s, "eV") : null;
  const curve = wide ? smooth(wide, BEND, 7) : null;
  const wave = wide && curve ? ripple(wide, curve.y) : 0;
  const span = hi - lo;
  let found: Feature[] = [];
  for (const sign of signed ? [1, -1] : [1]) {
    const up = sign > 0 ? y : y.map((v) => -v);
    let last: { i: number; f: Feature } | undefined;
    for (const { i, prominence } of maxima(up)) {
      const v = up[i];
      if (signed && v <= 0) continue;
      const height = signed ? v : v - lo;
      // smoothed noise alone swings by up to about 7 of its standard deviations
      if (prominence < Math.max(8 * noiseAt[i], 6 * wave, 0.003 * span, 0.02 * height) || height < 0.02 * span) continue;
      const f: Feature = { at: s.x[i], type: sign > 0 ? "peak" : "trough", prominence, height, between: [s.x[0], s.x[s.x.length - 1]] };
      if (last) {
        let low = i;
        for (let k = last.i; k < i; k++) if (up[k] < up[low]) low = k;
        last.f.between![1] = f.between![0] = s.x[low];
      }
      last = { i, f };
      found.push(f);
    }
  }
  const nm = (x: number) => convertX(x, s.xUnit, "nm");
  // beside a patch without light one side of a band is missing, and a small top right beside a step can come from it
  found = found.filter((f) => !holes.some(([a, b]) => nm(f.at) > a - NEXT && nm(f.at) < b + NEXT) && !steps.some(({ i, by }) => f.at > s.x[i - BESIDE] && f.at < s.x[i + BESIDE - 1] && f.prominence < 2 * Math.abs(by)));
  const turned: Feature[] = [];
  while (edge && !every && found.length) {
    const last = found.reduce((a, b) => (nm(b.at) < nm(a.at) ? b : a));
    // where the detector could go no higher, the top is somewhere in the flat part
    if (!lightEnds(p, y, last, nm, s.xUnit === "nm" ? -1 : 1, from !== undefined) || flatTop(whole, last.at)) break;
    turned.push(...found.splice(found.indexOf(last), 1));
  }
  const turn = turned.length ? turned[turned.length - 1].at : undefined;
  found.sort((a, b) => b.prominence - a.prominence);
  const more = Math.max(0, found.length - MOST);
  found.length -= more;
  if (wide && curve) {
    // the corner of a top that was cut off flat bends as a shoulder does
    const corners = found.flatMap((f) => flatTop(whole, f.at) ?? []);
    const taken = [...found, ...turned].map((f) => f.at).concat(corners).map((x) => convertX(x, s.xUnit, "eV"));
    const ends = holes.flat().map((x) => convertX(x, "nm", "eV"));
    const clear = (x: number) => (turn === undefined || nm(x) > nm(turn)) && !ends.some((e) => Math.abs(e - convertX(x, s.xUnit, "eV")) < BEND);
    // shoulders are looked for over many readings at once, where smoothing takes little of the noise away
    found.push(...shoulders(s, wide, curve, wave * Math.sqrt(alike(care.smoothed)), lo, span, taken).filter((f) => clear(f.at)));
  }
  return { list: found.sort((a, b) => a.at - b.at), more, turn };
}

/** This many of the readings in a flat top have the highest value. The others lie below it only because of noise. */
const FLAT = 0.6;

/**
 * The scale of a CD instrument ends at a value that still scatters: at least so many readings are so close to the highest,
 * and right beside them the trace is so much lower, as shares of its height. In 249 real CD curves the trace fell by 38%
 * or more beside the 15 that were cut off, and by 1% at most beside the others.
 */
const SCALE = { readings: 5, close: 0.005, lower: 0.1 };

/** The readings as recorded, as far as a trace that was prepared still reaches. */
export function asRecorded(t: Points & { raw?: Points }): Points {
  const { raw } = t;
  if (!raw) return t;
  const kept = (_: number, i: number) => raw.x[i] >= t.x[0] && raw.x[i] <= t.x[t.x.length - 1];
  return { x: raw.x.filter(kept), y: raw.y.filter(kept) };
}

/**
 * Where the top of the band at `at`, or else of the whole trace, is missing because the detector or the file could go no
 * higher: from the first to the last reading with the highest value. Looked for in the readings as recorded too, because
 * those of a flat top are no longer alike once a blank was taken off, the detector was corrected for, or they were smoothed.
 */
export function flatTop(t: Points & { raw?: Points; kind?: Kind }, at?: number, sign: 1 | -1 = 1): [number, number] | undefined {
  const scatters = t.kind === "cd";
  return flatIn(asRecorded(t), at, sign, scatters) ?? (t.raw && flatIn(t, at, sign, scatters));
}

/** The end of the scale, if the readings from `from` to `to` reach it and `top` is the highest. */
function endOfScale(y: ArrayLike<number>, sign: 1 | -1, top: number, from: number, to: number): [number, number] | undefined {
  const high = sign * y[top];
  let [a, b] = [top, top];
  while (a > from && sign * y[a - 1] >= (1 - SCALE.close) * high) a--;
  while (b < to && sign * y[b + 1] >= (1 - SCALE.close) * high) b++;
  const long = b - a + 1;
  const beside = [a - Math.ceil(long / 2), b + Math.ceil(long / 2)].filter((k) => k >= 0 && k < y.length);
  return long >= SCALE.readings && beside.length && beside.every((k) => sign * y[k] < (1 - SCALE.lower) * high) ? [a, b] : undefined;
}

/** Readings with few decimals also repeat at the top of a broad band, but there the trace falls slowly beside them. */
function flatIn({ x, y }: Points, at: number | undefined, sign: 1 | -1, scatters = false): [number, number] | undefined {
  const n = x.length;
  let [from, to] = [0, n - 1];
  if (at !== undefined) {
    let i = 0;
    for (let k = 1; k < n; k++) if (Math.abs(x[k] - at) < Math.abs(x[i] - at)) i = k;
    const half = (sign * y[i]) / 2;
    if (!(half > 0)) return undefined;
    [from, to] = [i, i];
    while (from > 0 && sign * y[from - 1] > half) from--;
    while (to < n - 1 && sign * y[to + 1] > half) to++;
  }
  let [top, most] = [from, -Infinity];
  for (let k = from; k <= to; k++) if (sign * y[k] > most) [top, most] = [k, sign * y[k]];
  if (!(most > 0)) return undefined;
  const near = ([a, b]: [number, number]): [number, number] | undefined => (at !== undefined && (at < x[a] - (x[b] - x[a]) || at > x[b] + (x[b] - x[a])) ? undefined : [x[a], x[b]]);
  const end = scatters ? endOfScale(y, sign, top, from, to) : undefined;
  if (end) return near(end);
  let best: [number, number, number] = [0, 0, 0];
  for (let k = from, a = -1, count = 0, last = -9; k <= to; k++) {
    if (sign * y[k] !== most) continue;
    if (k - last > 3) [a, count] = [k, 0];
    [count, last] = [count + 1, k];
    if (count > best[2]) best = [a, k, count];
  }
  const [a, b, count] = best;
  const long = b - a + 1;
  if (count < 3 || count < FLAT * long) return undefined;
  // the smallest step between readings here, and how far the trace has fallen at one length from the middle
  const beside = Math.ceil(long / 2);
  let [least, fall] = [Infinity, 0];
  for (let k = Math.max(1, a - 2 * long); k < Math.min(n, b + 2 * long); k++) if (y[k] !== y[k - 1]) least = Math.min(least, Math.abs(y[k] - y[k - 1]));
  for (const k of [a - beside, b + beside]) if (k >= 0 && k < n) fall = Math.max(fall, most - sign * y[k]);
  if (!(fall > 2 * ((2 * long) / (long - 1)) ** 2 * least)) return undefined;
  return near([a, b]);
}

/** Bands that don't rise to a maximum show as a minimum in the second derivative against energy. There is none beside the places that are `taken`, in eV. */
function shoulders(s: Pick<Spectrum, "xUnit">, p: Points, { y, bend }: { y: Float64Array; bend: Float64Array }, wave: number, lo: number, span: number, taken: number[]): Feature[] {
  const n = p.x.length;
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
  /** The top is missing, because the detector or the file could go no higher: from where to where. */
  flat?: [number, number];
}

/** The mean of the lower end of a trace, taken as its flat background. */
export function flatBackground(p: Points): number {
  const n = p.y.length;
  const k = Math.max(1, Math.min(10, Math.floor(n * 0.03)));
  const mean = (from: number) => p.y.subarray(from, from + k).reduce((a, b) => a + b, 0) / k;
  return Math.min(mean(0), mean(n - k));
}

/** Measure the band nearest to `seed`, in whatever unit the points are in. Its top lies `between` two places, if they are given. */
export function measurePeak(p: Points, seed: number, sign: 1 | -1 = 1, background = 0, care?: Care, between: [number, number] = [-Infinity, Infinity]): Peak | null {
  const n = p.x.length;
  if (n < 5) return null;
  const y = p.y.map((v) => sign * (v - background));
  const { half: around, left } = care?.ready ? { half: 0, left: care.ready.left } : setting(p, care);
  const s = care?.ready?.curve ?? smooth({ x: p.x, y }, around).y;
  let i = 0;
  for (let k = 1; k < n; k++) if (Math.abs(p.x[k] - seed) < Math.abs(p.x[i] - seed)) i = k;
  // Rescaled for another axis, the top isn't at the seed. The way to it leads over dips that noise can make, but not into the next band
  const inside = (k: number) => k >= 0 && k < n && p.x[k] >= between[0] && p.x[k] <= between[1];
  for (let from = -1; from !== i; ) {
    from = i;
    for (const step of [-1, 1]) for (let k = i; inside(k) && s[k] > s[i] - 8 * Math.min(left[i], left[k]); k += step) if (s[k] > s[i]) i = k;
  }
  if (!(s[i] > 0) || !inside(i - 1) || !inside(i + 1)) return null;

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
    top = summit(p.x.subarray(a, b + 1), y.subarray(a, b + 1), Math.max(alike(care?.smoothed), shared(care?.waves))) ?? reading;
    // the top can't be where the trace is clearly lower: the readings also cover a neighbour, so look closer. Noise makes less than 8
    if (b - a < 5 || s[i] - valueAt({ x: p.x, y: s }, top.x) < 8 * shake) break;
    level = (level + s[i]) / 2;
  }

  const half = top.y / 2;
  const cross = (step: 1 | -1): number | undefined => {
    let k = i;
    while (k >= 0 && k < n && s[k] > half) {
      if (s[k] > Math.max(s[i], top.y * 1.02) + 1e-12) return undefined; // runs into a taller band first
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

  return {
    x: top.x,
    error: top.error,
    height: sign * top.y,
    low,
    high,
    fwhm: low !== undefined && high !== undefined ? high - low : undefined,
    fitted: b - a + 1,
    step: (p.x[Math.min(n - 1, i + 1)] - p.x[Math.max(0, i - 1)]) / 2,
  };
}

/**
 * The highest point of a curve through the readings around the top. A cubic keeps a lopsided band from
 * being pulled to one side, but follows noise more, so it is used only where the readings call for it.
 * Where they don't, the band can still be a little lopsided, so the distance between the two tops counts as error,
 * less what noise alone makes of it. `share` is how many readings there are for each that is independent.
 */
export function summit(x: Float64Array, y: Float64Array, share = 1): { x: number; y: number; error: number } | null {
  const m = x.length;
  const c = (x[0] + x[m - 1]) / 2;
  const h = (x[m - 1] - x[0]) / 2;
  const u = x.map((v) => (v - c) / h);
  let other = { t: NaN, sure: 0 };
  for (const degree of m >= 8 ? [3, 2] : [2]) {
    const k = polyfit(u, y, degree);
    if (!k) continue;
    const [k0, k1, k2, k3 = 0] = k;
    let rss = 0;
    for (let i = 0; i < m; i++) rss += (y[i] - k0 - u[i] * (k1 + u[i] * (k2 + u[i] * k3))) ** 2;
    const scatter = Math.sqrt((share * rss) / Math.max(1, m - degree - 1));
    const roots = Math.abs(k3) < 1e-12 * Math.abs(k2) ? [-k1 / (2 * k2)] : [1, -1].map((q) => (-k2 + q * Math.sqrt(k2 * k2 - 3 * k1 * k3)) / (3 * k3));
    const t = roots.find((r) => Math.abs(r) <= 1 && 2 * k2 + 6 * k3 * r < 0);
    if (t === undefined) continue;
    // standard errors for evenly spaced readings: 175/4 for the cubic term, 75/4 or 3 for the slope
    const sure = Math.abs(k3) / (scatter * Math.sqrt(175 / (4 * m)));
    if (degree === 3 && sure < 3) {
      other = { t, sure };
      continue;
    }
    const lopsided = other.sure > 1 ? (t - other.t) * Math.sqrt(1 - 1 / other.sure ** 2) : 0;
    const slope = scatter * Math.sqrt((degree === 3 ? 75 / 4 : 3) / m);
    return { x: c + h * t, y: k0 + t * (k1 + t * (k2 + t * k3)), error: h * Math.hypot(slope / (2 * k2 + 6 * k3 * t), lopsided) };
  }
  return null;
}
