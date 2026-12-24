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
  /** The current of the sweep before, which dies away as one over the square root of time, carried on after the turn. */
  | "decay";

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
  /** The user chose where the baseline is taken. */
  typed?: true;
}

export interface Couple {
  ox: RedoxPeak;
  red: RedoxPeak;
  /** Which of them came first. */
  first: "ox" | "red";
  half: number;
  apart: number;
  /** The peak current on the way back over that on the way there, after Nicholson, and the numbers behind it. */
  ratio?: { value: number; there: number; back: number; turn: number };
}

const EACH = 0.01;
/** A peak rises above both sides by this share of all that the curve spans, and by this many times the noise. */
const LEAST = 0.015;
const NOISES = 8;
const MOST = 8;
/** At the beginning of a sweep the electrode is charged, which takes a few hundredths of a second. */
const CHARGING = 0.015;

/** +1 where oxidation gives a positive current, and -1 for the other way of plotting it. The current is higher while the potential goes the way that makes it. */
export function conventionOf(ways: Way[]): 1 | -1 | 0 {
  const known = ways.filter((w) => w.down !== undefined);
  const [ups, downs] = [known.filter((w) => !w.down), known.filter((w) => w.down)];
  if (!ups.length || !downs.length) return 0;
  let [sum, all] = [0, 0];
  for (const a of ups) {
    for (const b of downs) {
      const [lo, hi] = [Math.max(a.x[0], b.x[0]), Math.min(a.x[a.x.length - 1], b.x[b.x.length - 1])];
      if (!(hi > lo)) continue;
      for (let k = 1; k < 40; k++) {
        const x = lo + ((hi - lo) * k) / 40;
        const d = at(a, x) - at(b, x);
        sum += d;
        all += Math.abs(d);
      }
    }
  }
  // the current of a solar cell is the same both ways
  return Math.abs(sum) <= 0.3 * all ? 0 : sum > 0 ? 1 : -1;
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
  under?: Under | "best";
  /** Baselines that the user chose, by the potential of the peak, whether it is an oxidation, and where from and to. */
  typed?: { e: number; ox: boolean; range: [number, number] }[];
}

/** All peaks of a curve, in the order in which they were recorded. */
export function redoxPeaks(ways: Way[], sign: 1 | -1, o: Search = {}): RedoxPeak[] {
  const runs = runsOf(ways, sign);
  const span = runs.reduce((m, { run }) => Math.max(m, highest(run.z) - lowest(run.z)), 0);
  const out: RedoxPeak[] = [];
  const found = runs.map(({ run, of }) => ({ run, of, reach: reachIn(run), soft: eased(run, reachIn(run)), at: [] as { i: number; u: number; w: number; left: number; peak: RedoxPeak }[] }));
  found.forEach((f, k) => {
    const { run, of, soft, reach } = f;
    const least = Math.max(LEAST * span, NOISES * noise(run.z) * 0.4);
    // more peaks than this are spikes, and only the highest of them count
    let tops = summits(soft.z, least);
    for (let more = least; tops.length > MOST; ) tops = summits(soft.z, (more *= 1.5));
    for (const { i, left } of tops) {
      const length = run.u[run.u.length - 1];
      if (run.u[i] < CHARGING * length || run.u[i] > length - 0.004) continue;
      const [u, top] = summit(run, i, reach);
      const prev = f.at.at(-1);
      // how wide it is, from where it is half as high as it stands over what lies before it. Current that still flows the
      // other way after a turn isn't part of that
      let h = i;
      const foot = top > 0 ? Math.max(0, soft.z[left]) : soft.z[left];
      while (h > left && soft.z[h] > (top + foot) / 2) h--;
      const w = Math.max(u - run.u[h], 0.02);
      const e = run.start + run.way * u;
      const typed = o.typed?.find((t) => t.ox === run.way > 0 && Math.abs(t.e - e) < 0.03);
      const base = baseline(run, soft, i, u, w, prev, k > 0 ? found[k - 1] : undefined, typed ? "line" : (o.under ?? "best"), typed?.range);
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
        ...(typed && { typed: true }),
        ...edge(run, soft, base.at, base.range[1], i, u, top, real),
      };
      f.at.push({ i, u, w, left, peak });
      out.push(peak);
    }
  });
  return out;
}

const highest = (v: ArrayLike<number>) => Array.from(v).reduce((a, b) => Math.max(a, b), -Infinity);
const lowest = (v: ArrayLike<number>) => Array.from(v).reduce((a, b) => Math.min(a, b), Infinity);
const inWay = (w: Way, e: number) => e >= w.x[0] && e <= w.x[w.x.length - 1];

/** Where a curve is highest between places at which it is lower by `least`, and the lowest place before each of these. */
function summits(z: Float64Array, least: number): { i: number; left: number }[] {
  const out: { i: number; left: number }[] = [];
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
}
type Found = { run: Run; soft: { z: Float64Array; slope: Float64Array }; at: { i: number; u: number; w: number; peak: RedoxPeak }[] };

/** What the current would be there without the peak. */
function baseline(run: Run, soft: Found["soft"], i: number, u: number, w: number, prev: { u: number; w: number } | undefined, last: Found | undefined, wanted: Under | "best", typed?: [number, number]): Base | null {
  const length = run.u[run.u.length - 1];
  if (typed) {
    const [a, b] = typed.map((e) => run.way * (e - run.start)).sort((p, q) => p - q);
    const l = lineFit({ x: run.u, y: run.z }, a, b);
    return l && { at: (v) => l.intercept + l.slope * v, range: [a, b], path: [a, u], way: "line" };
  }
  const from = prev ? prev.u + 2 * prev.w : Math.min(Math.max(CHARGING * length, 0.012), 0.5 * u);
  const to = u - 3.6 * w;
  if (wanted !== "line" && last && !prev) {
    const d = decay(run, last, from, u - 2.6 * w);
    if (d) return { ...d, path: Array.from({ length: 25 }, (_, k) => d.range[0] + ((u - d.range[0]) * k) / 24) };
  }
  const start = Math.max(from, to - 4 * w);
  if (to - start >= 0.8 * w) {
    const l = lineFit({ x: run.u, y: run.z }, start, to);
    if (l) return { at: (v) => l.intercept + l.slope * v, range: [start, to], path: [start, u], way: "line" };
  }
  // little room before it: the tangent where the current changes least
  let best = -1;
  for (let k = 0; k <= i; k++) if (run.u[k] >= Math.min(from, u - 1.8 * w) && run.u[k] <= u - 1.2 * w && (best < 0 || soft.slope[k] < soft.slope[best])) best = k;
  if (best < 0) return null;
  const [m, c] = [Math.max(0, soft.slope[best]), run.u[best]];
  return { at: (v) => soft.z[best] + m * (v - c), range: [Math.max(0, c - EACH), c + EACH], path: [c, u], way: "line", short: true };
}

/**
 * After a peak the current falls as one over the square root of the time since the potential passed the couple, and goes
 * on falling so after the turn. That is what the current on the way back is measured from.
 */
function decay(run: Run, last: Found, from: number, to: number): Omit<Base, "path"> | null {
  const p = last.at.at(-1);
  if (!p || p.peak.under !== "line" || last.run.way === run.way) return null;
  const l = last.run;
  const end = l.u[l.u.length - 1];
  const line = p.peak.base;
  // the baseline of the sweep before, in its own direction
  const under = (u: number) => at0(line, l.start + l.way * u) * l.flip;
  const zero = p.u - 0.5 * p.w;
  let [xx, xy, n] = [0, 0, 0];
  for (let k = 0; k < l.u.length; k++) {
    if (l.u[k] < Math.max(p.u + 1.6 * p.w, end - 0.4) || l.u[k] > end - 0.004) continue;
    const s = 1 / Math.sqrt(l.u[k] - zero);
    xx += s * s;
    xy += s * (l.z[k] - under(l.u[k]));
    n++;
  }
  if (n < 5) return null;
  const a = xy / xx;
  // on the way back what is oxidised still is, and now counts as negative
  const falls = (u: number) => -a / Math.sqrt(end + u - zero);
  let [sum, m, first, final] = [0, 0, NaN, NaN];
  for (let k = 0; k < run.u.length; k++) {
    if (run.u[k] < from || run.u[k] > to) continue;
    sum += run.z[k] - falls(run.u[k]);
    m++;
    if (Number.isNaN(first)) first = run.u[k];
    final = run.u[k];
  }
  if (m < 3 || final - first < 0.02) return null;
  return { at: (u) => sum / m + falls(u), range: [first, final], way: "decay" };
}
const at0 = (line: [number, number][], e: number): number => {
  const [[a, b], [c, d]] = [line[0], line[line.length - 1]];
  return b + ((d - b) * (e - a)) / (c - a);
};

/** Where the peak is half as high, and where its steepest rise would begin. */
function edge(run: Run, soft: Found["soft"], base: (u: number) => number, from: number, i: number, u: number, top: number, real: (v: number) => number): Pick<RedoxPeak, "half" | "onset" | "tangent"> {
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

/** Nicholson's ratio, from currents that are measured from zero, or rather from the baseline of the first peak. */
function ratio(there: RedoxPeak, back: RedoxPeak, ways: Way[], sign: 1 | -1, peaks: RedoxPeak[]): Pick<Couple, "ratio"> {
  const between = ways.slice(there.way, back.way + 1).findIndex((w) => w.down !== ways[there.way].down) + there.way;
  if (between <= there.way || there.under !== "line") return {};
  // another peak between them, and the current at the turn isn't that of this couple
  if (peaks.some((p) => p !== there && p !== back && ((p.way >= there.way && p.way < between && (p.ox ? p.e > there.e : p.e < there.e)) || (p.way >= between && p.way <= back.way && (p.ox ? p.e < back.e : p.e > back.e))))) return {};
  const w = ways[between];
  const e = w.down ? w.x[w.x.length - 1] : w.x[0];
  const y = w.down ? w.y[w.y.length - 1] : w.y[0];
  const zero = (v: number) => at0(there.base, v);
  const up = there.ox ? sign : -sign;
  const turn = up * (y - zero(e));
  // the electrode is charged the other way on the way back, so its current lies on the other side of zero there
  const down = -up * (back.top + zero(back.e));
  if (!(turn > 0) || !(there.height > 0)) return {};
  const value = down / there.height + (0.485 * turn) / there.height + 0.086;
  return value > 0 && value < 3 ? { ratio: { value, there: there.height, back: down, turn } } : {};
}
