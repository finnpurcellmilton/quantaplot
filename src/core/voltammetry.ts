import { lineFit, noise, parabola } from "./fit";
import type { Points } from "./process";

/*
 * The peaks of a voltammogram. Each sweep is looked at in the direction in which it was recorded, with the current that
 * belongs to it pointing up: oxidation while the potential rises, and reduction while it falls.
 */

/** One way of a curve as the traces hold it: positions rise, whichever way it was recorded. */
export interface Way extends Points {
  down?: boolean;
  cycle?: number;
}

/** A sweep between two turns, in the order of recording. `u` is how far the potential has gone, and `z` the current. */
interface Run {
  u: Float64Array;
  z: Float64Array;
  /** The potential at its beginning, and +1 where it rises. */
  start: number;
  way: 1 | -1;
  /** Times this, `z` is the current as recorded, and the other way round. */
  flip: 1 | -1;
  /** How far the curve had gone before, so that time can be told across a turn. */
  before: number;
}

/** What the current is measured from. */
export type Under =
  /** The straight line through the current from `from` to `to`, in V, carried on under the peak. */
  | "line"
  /** The current of the peaks before it, which goes on falling under it as diffusion makes it. */
  | "decay";

/** What stands for the level where none is seen before a peak: what flows first in its sweep, less what of that is already the peak's, the level under the peak before it, or the lowest current on the way to it. */
export type Stands = "first" | "before" | "lowest";

export interface RedoxPeak {
  ox: boolean;
  cycle: number;
  /** The place of its way in the list that was given. */
  way: number;
  /** Where it is, in V. */
  e: number;
  /** The current from its baseline to the top, and from zero to the top as recorded. */
  height: number;
  top: number;
  under: Under;
  /** Where the current was taken for the baseline, in V. */
  range: [number, number];
  /** The baseline up to the peak, as recorded. */
  base: [number, number][];
  /** Where the current is half of the peak's, on the way up to it, in V. */
  half?: number;
  /** Where the steepest rise meets the baseline, in V, and the points of that tangent. */
  onset?: number;
  tangent?: [number, number][];
  /** There is little or no level current before it, so its height is uncertain. */
  short?: true;
  stands?: Stands;
  /** The user chose where the baseline is taken. */
  typed?: true;
  /** So many more peaks of its sweep were left out. Only the first one of a sweep says it. */
  others?: number;
}

export interface Couple {
  ox: RedoxPeak;
  red: RedoxPeak;
  /** Which of them came first. */
  first: "ox" | "red";
  half: number;
  apart: number;
  /** The peak current on the way back over that on the way there, after Nicholson, and the numbers behind it. Only where the second peak has no level current before it, and the formula holds. */
  ratio?: { value: number; there: number; back: number; turn: number };
}

const EACH = 0.01;
/** A peak rises above both sides by this share of all that the curve spans, and by this many times the noise. */
const LEAST = 0.015;
const NOISES = 8;
/** So many peaks in one sweep that all stand out much less than the next one are noise. */
const NOISY = 8;
/** More than this in one sweep can't all be real, and then no more than the eight that stand out most are measured. */
const MOST = 12;
/** A current of this share of a peak is little beside it. */
const LITTLE = 0.03;
/** Less room than this before a peak, in V, shows no level current. */
const LEVEL = 0.02;
/** At the beginning of a sweep the electrode is charged, which takes a few hundredths of a second. */
const CHARGING = 0.015;

/** Goes through the potentials that a way up and a way down share, with the current of each. A way alone is compared with itself. */
function facing(ways: Way[], see: (x: number, up: number, down: number) => void): void {
  const known = ways.filter((w) => w.down !== undefined);
  const [ups, downs] = [known.filter((w) => !w.down), known.filter((w) => w.down)];
  const pairs = ups.length && downs.length ? ups.flatMap((a) => downs.map((b) => [a, b])) : known.map((a) => [a, a]);
  for (const [a, b] of pairs) {
    const [lo, hi] = [Math.max(a.x[0], b.x[0]), Math.min(a.x[a.x.length - 1], b.x[b.x.length - 1])];
    if (!(hi > lo)) continue;
    for (let k = 1; k < 40; k++) {
      const x = lo + ((hi - lo) * k) / 40;
      see(x, at(a, x), at(b, x));
    }
  }
}

/** +1 where the current is higher while the potential rises, and -1 where it is lower. It is 0 where now one is higher and now the other, as in noise. */
export function loopOf(ways: Way[]): 1 | -1 | 0 {
  let [sum, all] = [0, 0];
  facing(ways, (_, up, down) => {
    sum += up - down;
    all += Math.abs(up - down);
  });
  return Math.abs(sum) <= 0.3 * all ? 0 : sum > 0 ? 1 : -1;
}

/** Do the two ways lie far apart beside the current itself? In simulated voltammograms of a couple the gap was at least 0.8 of it, and in solar cells with a lot of hysteresis 0.3 to 0.7. */
export function farApart(ways: Way[]): boolean {
  let [apart, high] = [0, 0];
  facing(ways, (_, up, down) => {
    apart += Math.abs(up - down);
    high += Math.abs(up + down) / 2;
  });
  return loopOf(ways) !== 0 && apart > 0.7 * high;
}

/**
 * +1 where oxidation gives a positive current, -1 for the other way of plotting it, and 0 where the curve doesn't show it.
 * Oxidation belongs to the high potentials, so the mean of both ways tells, if it rises or falls well beside what lies
 * between them. If it doesn't, the current is higher while the potential goes the way that makes it. That alone would
 * be wrong for catalysts, which often give more current on the way back.
 */
export function conventionOf(ways: Way[]): 1 | -1 | 0 {
  let [n, x, y, xx, yy, xy, apart] = [0, 0, 0, 0, 0, 0, 0];
  facing(ways, (e, up, down) => {
    const mid = (up + down) / 2;
    n++;
    x += e;
    y += mid;
    xx += e * e;
    yy += mid * mid;
    xy += e * mid;
    apart += Math.abs(up - down);
  });
  const [wide, high, both] = [xx - (x * x) / n, yy - (y * y) / n, xy - (x * y) / n];
  if (wide > 0 && high > 0 && Math.abs(both) >= 0.4 * Math.sqrt(wide * high) && Math.sqrt(high / n) >= 0.1 * (apart / n)) return both > 0 ? 1 : -1;
  return loopOf(ways);
}

function at(p: Points, x: number): number {
  let [lo, hi] = [0, p.x.length - 1];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (p.x[mid] <= x) lo = mid;
    else hi = mid;
  }
  const d = p.x[hi] - p.x[lo];
  return d > 0 ? p.y[lo] + ((p.y[hi] - p.y[lo]) * (x - p.x[lo])) / d : p.y[lo];
}

/** The sweeps between turns. Ways that were cut where a cycle ends are put together again. */
function runsOf(ways: Way[], sign: 1 | -1): { run: Run; of: number[] }[] {
  const out: { run: Run; of: number[] }[] = [];
  let before = 0;
  for (let i = 0; i < ways.length; i++) {
    const of = [i];
    while (i + 1 < ways.length && ways[i + 1].down === ways[i].down && touches(ways[i], ways[i + 1])) of.push(++i);
    const down = ways[i].down === true;
    const x = of.flatMap((k) => (down ? Array.from(ways[k].x).reverse() : Array.from(ways[k].x)).slice(k === of[0] ? 0 : 1));
    const y = of.flatMap((k) => (down ? Array.from(ways[k].y).reverse() : Array.from(ways[k].y)).slice(k === of[0] ? 0 : 1));
    const way = down ? -1 : 1;
    const u = Float64Array.from(x, (v) => way * (v - x[0]));
    out.push({ run: { u, z: Float64Array.from(y, (v) => way * sign * v), start: x[0], way, flip: (way * sign) as 1 | -1, before }, of });
    before += u[u.length - 1];
  }
  return out;
}
/** Does the second way go on where the first one ends? */
const touches = (a: Way, b: Way): boolean => {
  const [end, begin] = a.down ? [a.x[0], b.x[b.x.length - 1]] : [a.x[a.x.length - 1], b.x[0]];
  return Math.abs(end - begin) <= 1.5 * ((a.x[a.x.length - 1] - a.x[0]) / Math.max(1, a.x.length - 1));
};

/** How far around a reading the others count. Where there is much noise, more of them do. */
function reachIn(run: Run): number {
  const height = highest(run.z) - lowest(run.z);
  return height > 0 && noise(run.z) > 0.006 * height ? 2 * EACH : EACH;
}

/** Each reading as the value there of a parabola through those around it. */
function eased({ u, z }: Pick<Run, "u" | "z">, reach: number): { z: Float64Array; slope: Float64Array } {
  const n = u.length;
  const [out, slope] = [new Float64Array(n), new Float64Array(n)];
  let [a, b] = [0, 0];
  for (let i = 0; i < n; i++) {
    while (u[a] < u[i] - reach) a++;
    while (b < n && u[b] <= u[i] + reach) b++;
    let [from, to] = [a, b];
    if (to - from < 5) [from, to] = [Math.max(0, Math.min(i - 2, n - 5)), Math.min(n, Math.max(i + 3, 5))];
    const h = Math.max(u[i] - u[from], u[to - 1] - u[i]) || 1;
    const p = parabola({ x: u, y: z }, from, to, u[i], h);
    [out[i], slope[i]] = p ? [p[0], p[1] / h] : [z[i], 0];
  }
  return { z: out, slope };
}

export interface Search {
  /** "line" takes no account of the peaks before a peak. */
  under?: "best" | "line";
  /** Whether oxidation gives a positive or a negative current, where that was settled. Otherwise the curve tells. */
  sign?: 1 | -1;
  /** Baselines that the user chose, by the potential of the peak, whether it is an oxidation, and where from and to. */
  typed?: { e: number; ox: boolean; range: [number, number] }[];
}

/** A peak whose current still flows: when its top was, how wide it is and how high, positive for an oxidation. Time counts as V that the potential has gone. */
interface Fading {
  at: number;
  w: number;
  h: number;
  /** The place of its sweep. */
  sweep: number;
  /** What flowed at its top besides the peaks. */
  rest: number;
}

/**
 * The shape of a peak: its current as a share of its height, for how many of its widths the potential is behind its top.
 * The width is from half of the height to the top. Worked out from Fick's law: electrons that are exchanged fast and
 * those that are exchanged slowly give the same within 2% behind the top.
 */
const SHAPE = [[-3.5, 0.004], [-3, 0.013], [-2.6, 0.028], [-2.2, 0.061], [-1.8, 0.131], [-1.4, 0.269], [-1, 0.5], [-0.5, 0.847], [0, 1], [0.25, 0.97], [0.5, 0.903], [0.75, 0.824], [1, 0.752], [1.5, 0.637], [2, 0.558], [3, 0.46], [4, 0.402], [6, 0.332], [8, 0.29]];
export function shapeAt(x: number): number {
  const [far, last] = SHAPE[SHAPE.length - 1];
  if (x <= SHAPE[0][0]) return 0;
  if (x >= far) return last * Math.sqrt((far + 0.5) / (x + 0.5));
  const k = SHAPE.findIndex(([v]) => v > x);
  const [[a, p], [b, q]] = [SHAPE[k - 1], SHAPE[k]];
  return p + ((q - p) * (x - a)) / (b - a);
}
const flowing = (list: Fading[], t: number): number => list.reduce((s, p) => s + p.h * shapeAt((t - p.at) / p.w), 0);

/** All peaks of a curve, in the order in which they were recorded. */
export function redoxPeaks(ways: Way[], sign: 1 | -1, o: Search = {}): RedoxPeak[] {
  const runs = runsOf(ways, sign);
  const span = runs.reduce((m, { run }) => Math.max(m, highest(run.z) - lowest(run.z)), 0);
  const out: RedoxPeak[] = [];
  let fading: Fading[] = [];
  /** The sweep of the first peak. */
  let started = 0;
  runs.forEach(({ run, of }, sweep) => {
    const reach = reachIn(run);
    const soft = eased(run, reach);
    const least = Math.max(LEAST * span, NOISES * noise(run.z) * 0.4);
    const found = summits(soft.z, least);
    const tops = found.length > NOISY ? foremost(soft.z, found) : found;
    let others = found.length - tops.length;
    // an oxidation and its reduction cancel after a while, so older ones are left out in pairs
    const oldest = fading.length ? started + 2 * ((sweep - started) >> 1) - 2 : 0;
    fading = fading.filter((p) => p.sweep >= oldest);
    let prev: Before | undefined;
    for (const { i, left } of tops) {
      const length = run.u[run.u.length - 1];
      if (run.u[i] < CHARGING * length || run.u[i] > length - 0.004) continue;
      const [u, top] = summit(run, i, reach);
      const e = run.start + run.way * u;
      const typed = o.typed?.find((t) => t.ox === run.way > 0 && Math.abs(t.e - e) < 0.03);
      /** How wide it is, from where it is half as high as it stands over this. */
      const width = (over: (k: number) => number, to = 0) => {
        let h = i;
        while (h > to && soft.z[h] - over(h) > (top - over(i)) / 2) h--;
        return Math.max(u - run.u[h], 0.02);
      };
      // at first over what lies before it. Current that still flows the other way after a turn isn't part of that
      const foot = top > 0 ? Math.max(0, soft.z[left]) : soft.z[left];
      const under = (w: number) => (typed ? drawn(run, u, typed.range) : baseline(run, soft.z, u, top, w, fading, prev));
      let base = under(width(() => foot, left));
      if (base && !typed && (base.short || base.way === "decay")) base = under(width((k) => base!.at(run.u[k])));
      if (!base) continue;
      const height = top - base.at(u);
      if (!(height > 0.5 * least)) continue;
      const own = of.find((n) => inWay(ways[n], e)) ?? of[0];
      const real = (v: number) => run.flip * v;
      const peak: RedoxPeak = {
        ox: run.way > 0,
        cycle: ways[own].cycle ?? 1,
        way: own,
        e,
        height,
        top: real(top),
        under: base.way,
        range: base.range.map((v) => run.start + run.way * v) as [number, number],
        base: base.path.map((v) => [run.start + run.way * v, real(base.at(v))]),
        ...(base.short && { short: true }),
        ...(base.stands && { stands: base.stands }),
        ...(typed && { typed: true }),
        ...(others && { others }),
        ...edge(run, soft, base.at, base.range[1], i, u, top, real),
      };
      others = 0;
      prev = { u, w: width((k) => base.at(run.u[k])), rest: base.rest };
      if (!out.length) started = sweep;
      if (o.under !== "line") fading = [...(base.fading ?? fading), { at: run.before + u, w: prev.w, h: run.way * height, sweep, rest: base.rest(u) }];
      out.push(peak);
    }
    if (prev && fading.length) fading = settled(run, soft.z, prev, fading, run.u[run.u.length - 1] - 0.004);
  });
  return out;
}

const highest = (v: ArrayLike<number>) => Array.from(v).reduce((a, b) => Math.max(a, b), -Infinity);
const lowest = (v: ArrayLike<number>) => Array.from(v).reduce((a, b) => Math.min(a, b), Infinity);
const inWay = (w: Way, e: number) => e >= w.x[0] && e <= w.x[w.x.length - 1];

interface Summit {
  i: number;
  left: number;
}
/**
 * Those that stand out most. The one that stands out least goes first, and the valleys beside it become one. Once the
 * next stands out much more than many that went, these were noise. Real ones are only left out if there are far too
 * many, as the current of one that isn't measured would count as the next one's.
 */
function foremost(z: Float64Array, tops: Summit[]): Summit[] {
  let end = tops[tops.length - 1].i;
  for (let k = end; k < z.length; k++) if (z[k] < z[end]) end = k;
  const [on, lows] = [tops.map((t) => t.i), [...tops.map((t) => t.left), end]];
  let [most, last]: [Summit[], number] = [tops, Infinity];
  while (on.length) {
    const out = on.map((i, k) => z[i] - Math.max(z[lows[k]], z[lows[k + 1]]));
    const least = Math.min(...out);
    const now = on.map((i, k) => ({ i, left: lows[k] }));
    if (tops.length > MOST && on.length === NOISY) most = now;
    if (on.length <= MOST && tops.length - on.length >= NOISY && least > 1.5 * last) return now;
    const k = out.indexOf(least);
    on.splice(k, 1);
    lows.splice(k, 2, z[lows[k]] < z[lows[k + 1]] ? lows[k] : lows[k + 1]);
    last = least;
  }
  return most;
}

/** Where a curve is highest between places at which it is lower by `least`, and the lowest place before each of these. */
function summits(z: Float64Array, least: number): Summit[] {
  const out: Summit[] = [];
  let [low, top, up] = [0, 0, true];
  for (let i = 1; i < z.length; i++) {
    if (up) {
      if (z[i] < z[low] && z[top] - z[low] < least) low = top = i;
      else if (z[i] > z[top]) top = i;
      else if (z[top] - z[i] >= least) {
        if (z[top] - z[low] >= least) out.push({ i: top, left: low });
        [low, up] = [i, false];
      }
    } else if (z[i] < z[low]) low = i;
    else if (z[i] - z[low] >= least) [top, up] = [i, true];
  }
  return out;
}

/** The top of the parabola through the readings around the highest one: where it is, and how high. */
function summit({ u, z }: Run, i: number, reach: number): [number, number] {
  let [a, b] = [i, i];
  while (a > 0 && (u[i] - u[a] < reach || i - a < 2)) a--;
  while (b < u.length - 1 && (u[b] - u[i] < reach || b - i < 2)) b++;
  const h = Math.max(u[i] - u[a], u[b] - u[i]) || 1;
  const p = parabola({ x: u, y: z }, a, b + 1, u[i], h);
  if (!p || p[2] >= 0) return [u[i], z[i]];
  const s = Math.max(-1, Math.min(1, -p[1] / (2 * p[2])));
  return [u[i] + s * h, p[0] + p[1] * s + p[2] * s * s];
}

interface Base {
  at(u: number): number;
  range: [number, number];
  path: number[];
  way: Under;
  short?: boolean;
  stands?: Stands;
  /** What of it isn't from the peaks before it, and these with what they turned out to give. */
  rest(u: number): number;
  fading?: Fading[];
}
/** The peak before in the same sweep, and what flows there besides the peaks. */
interface Before {
  u: number;
  w: number;
  rest(u: number): number;
}

/** The straight line that the user put through the current. */
function drawn(run: Run, u: number, typed: [number, number]): Base | null {
  const [a, b] = typed.map((e) => run.way * (e - run.start)).sort((p, q) => p - q);
  const l = lineFit({ x: run.u, y: run.z }, a, b);
  const at = (v: number) => l!.intercept + l!.slope * v;
  return l && { at, rest: at, range: [a, b], path: [a, u], way: "line" };
}

/**
 * What the current would be there without the peak. The peaks before it go on falling, also after a turn, and with them
 * goes the level that the current is seen to have before the peak. Where nothing came before, that is a straight line.
 */
function baseline(run: Run, z: Float64Array, u: number, top: number, w: number, fading: Fading[], prev: Before | undefined): Base | null {
  const first = prev ? prev.u + prev.w : Math.min(Math.max(CHARGING * run.u[run.u.length - 1], 0.012), 0.5 * u);
  if (!fading.length) {
    const to = u - 3.6 * w;
    const start = Math.max(prev ? first + prev.w : first, to - 4 * w);
    const l = to - start >= 0.8 * w ? lineFit({ x: run.u, y: run.z }, start, to) : null;
    const at = (v: number) => l!.intercept + l!.slope * v;
    if (l) return above(run, z, u, top, first, { at, rest: at, range: [start, to], path: [start, u], way: "line" });
  }
  const to = u - 2.6 * w;
  const short = to - first < LEVEL;
  const now = prev && fading.length ? settled(run, z, prev, fading, to, u) : fading;
  const under = (v: number) => prev?.rest(v) ?? 0;
  const falls = (v: number) => under(v) + run.way * flowing(now, run.before + v);
  const on = (level: number, range: [number, number], more: Pick<Base, "short" | "stands">): Base => {
    const from = prev?.u ?? range[0];
    const path = fading.length ? Array.from({ length: 25 }, (_, k) => from + ((u - from) * k) / 24) : [from, u];
    return { at: (v) => level + falls(v), rest: (v) => level + under(v), fading: now, range, path, way: fading.length ? "decay" : "line", ...more };
  };
  if (prev && short) return above(run, z, u, top, prev.u, on(0, [prev.u, u], { short, stands: "before" }));

  const [from, end] = short ? [first, Math.min(first + Math.max(LEVEL, 0.4 * w), u - w)] : [Math.max(first, to - 4 * w), to];
  const at = within(run.u, from, end);
  if (!at.length) return null;
  const range: [number, number] = [run.u[at[0]], run.u[at[at.length - 1]]];
  const seen = mean(at, (k) => run.z[k] - falls(run.u[k]));
  // where there is little room, some of the current there is already that of this peak, which begins at nothing with the sweep
  const own = mean(at, (k) => shapeAt((run.u[k] - u) / w) - (prev ? 0 : shapeAt((-run.u[k] - u) / w)));
  const level = (seen - own * (top - falls(u))) / (1 - own);
  // one that rises or falls by a tenth of the peak is none, as with slow electrons, which stop to flow the one way long before they flow the other
  const steady = Math.abs(mean(at.slice(at.length >> 1), (k) => run.z[k] - falls(run.u[k])) - seen) < 0.05 * (top - level - falls(u));
  if (prev) return above(run, z, u, top, prev.u, on(level, range, steady ? {} : { short: true }));
  if (!short && steady) return on(level, range, {});
  // besides the peaks no more flows than before the turn. It turns with the scan as far as it charges the electrode, and stays as it is where it is an offset
  const most = fading.length ? Math.abs(fading[fading.length - 1].rest) : Infinity;
  if (Math.abs(level) > most) return on(level > 0 ? most : -most, range, { short: true, stands: "before" });
  return on(level, range, { short: true, ...(short && { stands: "first" as const }) });
}
const mean = (of: number[], v: (k: number) => number): number => of.reduce((s, k) => s + v(k), 0) / of.length;
/** The places of the readings from `a` to `b`. */
function within(u: Float64Array, a: number, b: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < u.length && u[k] <= b; k++) if (u[k] >= a) out.push(k);
  return out;
}

/** The curve can't run below what flows without the peak. Where it does, the lowest current since `from` is all that is known. */
function above(run: Run, z: Float64Array, u: number, top: number, from: number, b: Base): Base | null {
  const height = top - b.at(u);
  if (height > 0 && within(run.u, b.range[1], u).every((k) => z[k] - b.at(run.u[k]) > -0.03 * height)) return b;
  const low = within(run.u, from, u).reduce((m, k) => (m < 0 || z[k] < z[m] ? k : m), -1);
  const at = () => z[low];
  return low < 0 ? null : { at, rest: at, range: [Math.max(0, run.u[low] - EACH), run.u[low] + EACH], path: [run.u[low], u], way: "line", short: true, stands: "lowest" };
}

/**
 * The last of these peaks gives as much current as the readings behind it say, from one width behind its top up to `to`.
 * It can't give more than the curve has anywhere before `end`: what sticks to the electrode leaves nothing behind its peak.
 */
function settled(run: Run, z: Float64Array, prev: Before, fading: Fading[], to: number, end = to): Fading[] {
  const [before, last] = [fading.slice(0, -1), fading[fading.length - 1]];
  let [ss, sy, n, most] = [0, 0, 0, 1.05];
  for (let k = 0; k < run.u.length && run.u[k] <= end; k++) {
    if (run.u[k] < prev.u + 0.5 * prev.w) continue;
    const t = run.before + run.u[k];
    const s = run.way * last.h * shapeAt((t - last.at) / last.w);
    const other = prev.rest(run.u[k]) + run.way * flowing(before, t);
    most = Math.min(most, (z[k] - other) / s + 0.02);
    if (run.u[k] < prev.u + prev.w || run.u[k] > to) continue;
    ss += s * s;
    sy += s * (run.z[k] - other);
    n++;
  }
  return [...before, { ...last, h: Math.max(0, Math.min(n < 5 ? 1 : sy / ss, most)) * last.h }];
}

/** Where the peak is half as high, and where its steepest rise would begin. */
function edge(run: Run, soft: { z: Float64Array; slope: Float64Array }, base: (u: number) => number, from: number, i: number, u: number, top: number, real: (v: number) => number): Pick<RedoxPeak, "half" | "onset" | "tangent"> {
  const over = (k: number) => soft.z[k] - base(run.u[k]);
  const height = top - base(u);
  let k = i;
  while (k > 0 && over(k) > height / 2) k--;
  const e = (v: number) => run.start + run.way * v;
  const half = k < i && over(k + 1) > over(k) ? run.u[k] + ((run.u[k + 1] - run.u[k]) * (height / 2 - over(k))) / (over(k + 1) - over(k)) : undefined;
  let best = -1;
  for (let q = 0; q < i; q++) if (run.u[q] >= from && over(q) > 0.05 * height && (best < 0 || soft.slope[q] > soft.slope[best])) best = q;
  if (best < 0) return half === undefined ? {} : { half: e(half) };
  // the baseline as a straight line near by
  const m = (base(run.u[best]) - base(run.u[best] - 0.02)) / 0.02;
  const steep = soft.slope[best] - m;
  if (!(steep > 0)) return half === undefined ? {} : { half: e(half) };
  const onset = run.u[best] - over(best) / steep;
  const far = Math.min(u, run.u[best] + (0.35 * height) / soft.slope[best]);
  return { ...(half !== undefined && { half: e(half) }), onset: e(onset), tangent: [[e(onset), real(base(onset))], [e(far), real(soft.z[best] + soft.slope[best] * (far - run.u[best]))]] };
}

/** Peaks further apart than this don't belong to one couple. */
const FAR = 0.6;

/** Oxidations with the reductions that undo them. A peak goes with one of the sweep after its own, or before it. */
export function couplesOf(peaks: RedoxPeak[], ways: Way[], sign: 1 | -1): Couple[] {
  const out: Couple[] = [];
  const used = new Set<RedoxPeak>();
  const pairs = peaks.flatMap((a, i) => peaks.slice(i + 1).filter((b) => b.ox !== a.ox).map((b) => [a, b] as const))
    .filter(([a, b]) => {
      const [ox, red] = a.ox ? [a, b] : [b, a];
      return ox.cycle === red.cycle && ox.e - red.e > -0.02 && ox.e - red.e < FAR;
    })
    .sort(([a, b], [c, d]) => Math.abs(a.e - b.e) - Math.abs(c.e - d.e));
  for (const [a, b] of pairs) {
    if (used.has(a) || used.has(b)) continue;
    used.add(a).add(b);
    const [ox, red] = a.ox ? [a, b] : [b, a];
    out.push({ ox, red, first: a.ox ? "ox" : "red", half: (ox.e + red.e) / 2, apart: ox.e - red.e, ...ratio(a, b, ways, sign, peaks) });
  }
  return out.sort((p, q) => p.ox.cycle - q.ox.cycle || p.half - q.half);
}

/**
 * Nicholson's ratio, from currents that are measured from the baseline of the first peak. It is for where nothing level
 * is seen before the second peak. All the current at the turn has to be that of this couple, so no other peak may have
 * come before. And what flows under the first peak is taken to turn round with the scan, as the current does that
 * charges the electrode. An offset doesn't, so there may be only little of it.
 */
function ratio(there: RedoxPeak, back: RedoxPeak, ways: Way[], sign: 1 | -1, peaks: RedoxPeak[]): Pick<Couple, "ratio"> {
  if (!back.short || there.under !== "line" || peaks[0] !== there || peaks[1] !== back) return {};
  const turnsAt = ways.findIndex((w, k) => k > there.way && w.down !== ways[there.way].down);
  if (turnsAt < 0) return {};
  const w = ways[turnsAt];
  const [e, y] = w.down ? [w.x[w.x.length - 1], w.y[w.y.length - 1]] : [w.x[0], w.y[0]];
  const [[a, p], [b, q]] = [there.base[0], there.base[there.base.length - 1]];
  const zero = (v: number) => p + ((q - p) * (v - a)) / (b - a);
  if (Math.abs(zero(back.e)) > LITTLE * there.height) return {};
  const up = there.ox ? sign : -sign;
  const turn = up * (y - zero(e));
  const down = -up * (back.top + zero(back.e));
  const value = (down + 0.485 * turn) / there.height + 0.086;
  return turn > 0 && value > 0 && value < 3 ? { ratio: { value, there: there.height, back: down, turn } } : {};
}
