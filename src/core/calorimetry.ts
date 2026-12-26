import { noise, smooth } from "./fit";
import { valueAt, type Points } from "./process";
import { rateOfRamp, timesAt } from "./thermal";
import type { Trace } from "./trace";
import { KELVIN } from "./units";

/*
 * What a curve of a calorimeter shows: peaks, whose area over time is a heat, and glass transitions, which are steps in the
 * heat capacity. Heat that is set free points up in all curves here.
 */

/** A DSC curve in the units of the calculations. */
export interface Scan extends Points {
  /** In °C, always rising. */
  x: Float64Array;
  /** When each reading was taken, in s. Falls where the sample was cooled. */
  t: Float64Array;
  /** In °C/min, without a sign. */
  rate: number;
  down: boolean;
  /** What a height divided by the rate in K/s gives: J/(g K) for W/g, or nothing that has a name. */
  perGram: boolean;
}

type Heat = Pick<Trace, "x" | "y" | "xUnit" | "yUnit" | "down" | "clock" | "raw" | "recorded" | "prep">;

/** Null where nothing says how fast the sample was heated. */
export function scanOf(t: Heat, unit = t.yUnit, typed?: number): Scan | null {
  const rate = rateOfRamp(t) ?? typed;
  if (!rate || !(rate > 0) || t.x.length < 10) return null;
  const x = t.xUnit === "K" ? t.x.map((v) => v - KELVIN) : t.x;
  const own = timesAt(t, t.x);
  const down = !!t.down;
  return { x, y: t.y, t: own ?? x.map((v) => ((down ? -60 : 60) * (v - x[0])) / rate), rate, down, perGram: unit === "W/g" };
}

/** What was found, or set by hand, and where it begins and ends. */
export interface Span {
  kind: "peak" | "glass";
  from: number;
  to: number;
}

/* ---------- finding ---------- */

/** Points of the even grid that peaks are looked for on. */
const GRID = 3000;
/** The slope of a curve without events changes by less than this, in J/(g K²). */
const STILL = 0.006;
/** It is compared with that of the curve around it, over this many °C. */
const LOCAL = 80;
/** For curves without a unit, the whole height counts as this many J/(g K). */
const HIGH = 3;
/** A calorimeter needs this long, in s, until a ramp is steady. */
const SETTLES = 45;
/** A step that comes sooner than this after the start, in s, is seldom that of a glass. */
export const EARLY = 100;
/** Glasses soften over several °C. Where more than this share of the way up, to the top of an aged one, lies within 2 °C, it is a jump of the instrument or of the sample. */
const SUDDEN = 0.7;
/** Steps of glass transitions, in J/(g K). */
const STEPS = [0.03, 2];
/** The lowest peak, in J/(g K). */
const LOWEST = 0.04;
/** The widest glass transition, in °C. */
const WIDEST = 70;
/** A peak that goes along with a glass transition, from the heat that an aged sample takes up, is at most this many times the step. */
const AGED = 5;
/** The least heat that is worth a line of the table, in J/g. */
const FAINT = 0.25;

/** Means on an even grid, which have less noise than readings that lie close together. */
function gridded({ x, y }: Points): { x: Float64Array; y: Float64Array; h: number } {
  const n = Math.min(GRID, x.length);
  const h = (x[x.length - 1] - x[0]) / (n - 1);
  const [sum, count] = [new Float64Array(n), new Float64Array(n)];
  for (let i = 0; i < x.length; i++) {
    const k = Math.round((x[i] - x[0]) / h);
    sum[k] += y[i];
    count[k]++;
  }
  const at = Float64Array.from({ length: n }, (_, k) => x[0] + k * h);
  return { x: at, y: sum.map((s, k) => (count[k] ? s / count[k] : valueAt({ x, y }, Math.min(at[k], x[x.length - 1])))), h };
}

const sorted = (v: Iterable<number>): number[] => [...v].sort((a, b) => a - b);
/** The middle of the half of these numbers that lie closest together. */
function crowd(v: Iterable<number>): number {
  const s = sorted(v);
  const half = Math.ceil(s.length / 2);
  let best = 0;
  for (let i = 0; i + half <= s.length; i++) if (s[i + half - 1] - s[i] < s[best + half - 1] - s[best]) best = i;
  return s[best + (half >> 1)];
}

/** The slope that a curve has near each place where nothing happens, which changes slowly along it. */
function usually(x: Float64Array, slope: Float64Array): Float64Array {
  const n = x.length;
  const range = x[n - 1] - x[0];
  const wide = Math.max(0.35 * range, Math.min(range, LOCAL));
  const places = Array.from({ length: 17 }, (_, k) => x[0] + (k * range) / 16);
  const found = places.map((at) => {
    const from = Math.min(Math.max(at - wide / 2, x[0]), x[n - 1] - wide);
    return crowd([...x.keys()].filter((i) => x[i] >= from && x[i] <= from + wide && Number.isFinite(slope[i])).map((i) => slope[i]));
  });
  const p = { x: Float64Array.from(places), y: Float64Array.from(found) };
  p.x[16] = x[n - 1];
  return x.map((v) => valueAt(p, v));
}

/** Something large that was still going on where the run ended, so that it has no other side to measure it from. */
export interface Unfinished {
  /** Where it began, in \u00b0C. */
  from: number;
  /** Where the curve is furthest from its level before, or the end of the run if it was still on its way. */
  top: number;
  exo: boolean;
  /** How far the curve still is from that level at the end, as a share of the furthest it was. */
  left: number;
}

/** Peaks and glass transitions. `least` is the smallest that counts, in % of the height of the tallest peak. */
export const eventsIn = (c: Scan, least = 2): Span[] => lookThrough(c, least).spans;

export interface Look {
  spans: Span[];
  /** What the run ended in the middle of. */
  unfinished: Unfinished | null;
  /** Steps like those of glass transitions that come so soon after the start that the calorimeter can have made them. */
  early: Span[];
}

export function lookThrough(c: Scan, least = 2): Look {
  let unfinished: Unfinished | null = null;
  const early: Span[] = [];
  const g = gridded(c);
  const n = g.x.length;
  const range = g.x[n - 1] - g.x[0];
  if (n < 30 || !(range > 0)) return { spans: [], unfinished, early };
  // as a heat capacity that rises where heat is taken up, whichever way the temperature went
  const all = sorted(g.y);
  const by = c.perGram ? 60 / c.rate : HIGH / (all[Math.floor(0.99 * (n - 1))] - all[Math.floor(0.01 * (n - 1))] || 1);
  const cp = g.y.map((v) => (c.down ? 1 : -1) * v * by);
  const loud = noise(cp);
  // the slope is taken over as little as the noise allows
  let half = Math.max(3 * g.h, range / 800);
  // what noise makes of a slope that is taken over so many points, where neighbours can be alike
  const roughness = () => (2 * noise(cp, 3) * Math.sqrt(12 / ((2 * half) / g.h) ** 3)) / g.h;
  while (roughness() > STILL / 5 && half * 1.2 < range / 40) half *= 1.2;
  const rough = roughness();
  const s = smooth({ x: g.x, y: cp }, half);
  const usual = usually(g.x, s.slope);
  const off = s.slope.map((v, i) => v - usual[i]);
  // a baseline can be bent all along, above all in a thermobalance
  const bent = sorted(off.map(Math.abs))[n >> 1];
  const still = Math.max(STILL, 4 * rough, 2.5 * bent);
  // a part begins where the slope is hardly different any more, but somewhere in it, it has to be clearly so
  const edge = Math.max(still / 3, 1.5 * rough);
  const gap = Math.max(2 * half, 0.004 * range);
  let zones: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    if (!(Math.abs(off[i]) > edge)) continue;
    let k = i;
    while (k + 1 < n && Math.abs(off[k + 1]) > edge) k++;
    const last = zones.at(-1);
    if (last && (g.x[i] - g.x[last[1]] <= gap || !levelled(last, i))) last[1] = k;
    else zones.push([i, k]);
    i = k;
  }
  /** Is the curve back where it was expected to be between two busy parts, or only at the top of a peak? */
  function levelled([before, a]: [number, number], b: number): boolean {
    const over = (p: number, q: number) => off.subarray(p, q + 1).reduce((sum, v) => sum + v * g.h, 0);
    const rise = over(before, a);
    // the way back is still to come when what follows undoes most of it
    let k = b;
    while (k + 1 < n && Math.abs(off[k + 1]) > edge) k++;
    const back = over(b, k);
    return !(rise * back < 0 && Math.abs(back) > 0.4 * Math.abs(rise) && g.x[b] - g.x[a] < 0.5 * (g.x[a] - g.x[before] + g.x[k] - g.x[b]));
  }
  /** Where a curve that goes to one side at the start or end of a ramp stops doing so, and something else may begin. */
  const calm = (from: number, to: number): number => {
    const way = from < to ? 1 : -1;
    // the ramp starts at the cold end, or at the warm one of a cooling run
    const starts = way > 0 !== c.down;
    const settled = starts ? Math.max(SETTLES * (c.rate / 60), 2 * half) : 2 * half;
    let i = from;
    while (i !== to && Math.abs(g.x[i] - g.x[from]) < settled) i += way;
    let side = Math.sign(off[i]);
    let low = i;
    let turned = !starts;
    for (; i !== to; i += way) {
      if (Math.sign(off[i]) !== side) {
        // it can go a little too far at first, and come back
        if (turned) return i;
        [turned, side, low] = [true, Math.sign(off[i]), i];
        while (i !== to && Math.sign(off[i]) === side && Math.abs(off[i]) >= Math.abs(off[low])) {
          low = i;
          i += way;
        }
        if (i === to) return to;
      }
      if (Math.abs(off[i]) < Math.abs(off[low])) low = i;
      else if (Math.abs(off[i]) > 1.3 * Math.abs(off[low]) + edge) return low;
    }
    return to;
  };
  zones = zones.map(([a, b]): [number, number] => {
    const near = (starts: boolean) => (starts ? 2.5 * SETTLES * (c.rate / 60) : 0) + 2 * half;
    const [first, last] = [g.x[a] - g.x[0] <= near(!c.down), g.x[n - 1] - g.x[b] <= near(c.down)];
    if (c.down ? first : last) {
      const cut = ending(c.down ? (last ? Math.min(b, calm(n - 1, a)) : b) : first ? Math.max(a, calm(0, b)) : a);
      if (cut) return c.down ? [cut[0], cut[1]] : [cut[1], cut[0]];
    }
    const from = first ? Math.max(a, calm(0, b)) : a;
    return [from, last ? Math.min(b, calm(n - 1, from)) : b];
  }).filter(([a, b]) => b - a > 4 && off.subarray(a, b + 1).some((v) => Math.abs(v) > still));
  const found = zones.flatMap(([a, b]) => sortedOut(a, b));
  const tallest = Math.max(0, ...found.map((f) => (f.kind === "peak" ? f.height : 0)));
  const spans = found.filter((f) => f.kind === "glass" || f.height > (least / 100) * tallest).map(({ kind, from, to }) => ({ kind, from, to })).filter(real);
  return { spans, unfinished, early };

  /**
   * A large peak at the end of the run. If the curve is back at its level when the run ends, the peak reaches up to there.
   * If not, only what came before it can be measured. Gives the ends of what is left to look at, the later one first, or
   * null where nothing large is going on. `start` is where this part of the curve begins, in the order of time.
   */
  function ending(start: number): [number, number] | null {
    const end = c.down ? 0 : n - 1;
    const way = c.down ? 1 : -1;
    const from = (i: number) => Math.abs(s.y[i] - s.y[start] - usual[start] * (g.x[i] - g.x[start]));
    let highest = 0;
    for (let i = start; i !== end; i -= way) highest = Math.max(highest, from(i));
    // smaller ones can be steps of glass transitions, which don't come back
    if (highest < Math.max(STEPS[1], 4 * loud)) return null;
    let [top, k] = [end, end];
    while (k !== start && (from(top) < 0.1 * highest || from(k) >= Math.max(0.01 * from(top), loud))) {
      k += way;
      if (from(k) > from(top)) top = k;
    }
    const left = from(end) / from(top);
    // the curve can also be quiet after the peak, and begin to drift
    if (left < 0.1) return from(calm(end, start)) > 0.02 * from(top) ? [end, start] : null;
    // a curve without a unit can be small all over, and a step that stays the largest thing in it
    if (!c.perGram && left > 0.6) return null;
    unfinished = { from: g.x[k], top: g.x[top], exo: c.down === s.y[top] > s.y[start], left };
    let before = 0;
    for (let i = start; i !== k; i -= way) before = Math.max(before, from(i));
    return before > 0.05 * from(top) ? [k, start] : [start, start];
  }

  /** Is this more than the curve finding its level after the start? */
  function real(f: Span): boolean {
    const since = (T: number) => (60 / c.rate) * (c.down ? g.x[n - 1] - T : T - g.x[0]);
    if (f.kind === "glass") {
      const own = glassOf(c, f.from, f.to);
      if (!own || !(own.aged < 1.5 * AGED) || !(Math.abs(level(c, own.middle + 1, 0.5) - level(c, own.middle - 1, 0.5)) < SUDDEN * (1 + own.aged) * own.step)) return false;
      if (since(own.middle) > EARLY) return true;
      early.push(f);
      return false;
    }
    const own = meltOf(c, f.from, f.to);
    if (!own || !(own.heat > (c.perGram ? FAINT : 0))) return false;
    return since(c.down ? f.to : f.from) > 2.5 * SETTLES || Math.abs(own.base[1] - own.base[0]) < own.height;
  }

  /** An aged sample goes past the level that it has when it is soft. This is where it is back there, before something else begins. */
  function comesBack(top: number, b: number, soft: number): number | null {
    let [steep, low] = [top, -1];
    for (let i = top; i < b; i++) {
      if (low < 0) {
        if (off[i] < off[steep]) steep = i;
        else if (off[steep] < -edge && off[i] > 0.5 * off[steep]) low = i;
      } else if (Math.abs(off[i]) < Math.abs(off[low])) low = i;
      else if (Math.abs(off[i]) > 1.3 * Math.abs(off[low]) + edge) break;
    }
    // at the top of a crystallisation the curve is level too, but far from there
    return low > 0 && Math.abs(s.y[low] - soft) < 0.5 * (s.y[top] - soft) + LOWEST ? low : null;
  }

  /** What a part of the curve is that isn't level: one peak or several, or a step. */
  function sortedOut(a: number, b: number): (Span & { height: number })[] {
    const wide = g.x[b] - g.x[a];
    const slope = (usual[a] + usual[b]) / 2;
    const step = s.y[b] - s.y[a] - slope * wide;
    const before = (i: number) => s.y[a] + slope * (g.x[i] - g.x[a]);
    const after = (i: number) => s.y[b] - slope * (g.x[b] - g.x[i]);
    let [over, under] = [0, 0];
    for (let i = a; i <= b; i++) {
      over = Math.max(over, s.y[i] - Math.max(before(i), after(i)));
      under = Math.max(under, Math.min(before(i), after(i)) - s.y[i]);
    }
    const floor = Math.max(4 * loud * Math.min(1, Math.sqrt(g.h / half)), LOWEST);
    if (step > STEPS[0] && step < STEPS[1] && wide < WIDEST && under < 0.4 * step && over < AGED * step) {
      const more = Math.max(3, 0.25 * wide, 2 * half);
      return [{ kind: "glass", from: Math.max(g.x[0], g.x[a] - more), to: Math.min(g.x[n - 1], g.x[b] + more), height: step }];
    }
    // a sample that crystallises as soon as it is soft: the curve stays on the level of the step only for a moment
    if (!c.down && step > STEPS[0] && step < STEPS[1]) {
      let top = a;
      while (top < b && off[top + 1] > -edge) top++;
      const risen = s.y[top] - before(top);
      const wide = g.x[top] - g.x[a];
      if (top < b - 4 && risen > 0.6 * step && risen < AGED * step && wide < WIDEST / 2 && s.y.subarray(top, b).some((v, i) => v < before(top + i) + step - LOWEST)) {
        const start = Math.max(g.x[0], g.x[a] - Math.max(3, 0.25 * wide));
        const back = comesBack(top, b, before(top) + step);
        if (back !== null) return [{ kind: "glass", from: start, to: g.x[back], height: step }, ...sortedOut(back, b)];
        while (top > a && off[top] < edge) top--;
        return [{ kind: "glass", from: start, to: Math.min(g.x[b], g.x[top] + 0.1 * wide), height: step }, ...sortedOut(top, b)];
      }
    }
    // the largest distance from a line between its ends, and the largest to the other side of it
    const line = (i: number) => s.y[a] + ((s.y[b] - s.y[a]) * (i - a)) / (b - a || 1);
    let [up, down] = [a, a];
    for (let i = a; i <= b; i++) {
      if (s.y[i] - line(i) > s.y[up] - line(up)) up = i;
      if (s.y[i] - line(i) < s.y[down] - line(down)) down = i;
    }
    const [hi, lo] = [s.y[up] - line(up), line(down) - s.y[down]];
    const height = Math.max(hi, lo);
    if (height < floor) return [];
    if (Math.min(hi, lo) > Math.max(floor, 0.08 * height, Math.abs(step))) {
      // one peak each way, that meet where the curve crosses the line
      const [first, second] = up < down ? [up, down] : [down, up];
      let k = first;
      while (k < second && Math.sign(s.y[k] - line(k)) === Math.sign(s.y[first] - line(first))) k++;
      if (k - a > 2 && b - k > 2) return [...sortedOut(a, k), ...sortedOut(k, b)];
    }
    // its ends lie where the curve leaves the line
    const [low, high] = [Math.max(0.008 * height, loud), (i: number) => Math.abs(s.y[i] - line(i))];
    let [from, to] = [a, b];
    while (from < up && from < down && high(from + 1) < low) from++;
    while (to > up && to > down && high(to - 1) < low) to--;
    const beside = Math.round(0.08 * (to - from));
    return [{ kind: "peak", from: g.x[Math.max(a, from - beside)], to: g.x[Math.min(b, to + beside)], height }];
  }
}

/* ---------- measuring ---------- */

export interface Melt {
  kind: "peak";
  from: number;
  to: number;
  /** The heights at both ends of the line under it. */
  base: [number, number];
  /** Heat is set free. */
  exo: boolean;
  /** In J/g for W/g, and in mJ for mW. Never negative. */
  heat: number;
  /** Where the curve is furthest from the line. */
  top: number;
  height: number;
  /** All tops of peaks that run together, in the order in which they were passed. */
  tops: number[];
  /** Where the tangent at the steepest point of the side that came first meets the line, and that of the other side. */
  onset?: number;
  end?: number;
  /** Width at half of the height. */
  half?: number;
}

export interface Glass {
  kind: "glass";
  from: number;
  to: number;
  /** Where the lines from before and after it, and the tangent between them, meet. Onset is where it began. */
  onset: number;
  end: number;
  /** Where the curve is half-way between both lines. */
  middle: number;
  /** Where it is steepest. */
  steepest: number;
  /** The step in the height, and in the heat capacity in J/(g K) for W/g. */
  step: number;
  /** The lines as [value, slope] at `middle`, first the one at lower temperatures. */
  lines: [[number, number], [number, number]];
  tangent: [number, number];
  /** How far the curve goes past the line after it, as a share of the step. */
  aged: number;
}

/** The value of the curve at a place, from the readings beside it. */
function level({ x, y }: Points, at: number, within: number): number {
  let [n, sum] = [0, 0];
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i] - at) <= within) [n, sum] = [n + 1, sum + y[i]];
  return n > 2 ? sum / n : valueAt({ x, y }, Math.min(Math.max(at, x[0]), x[x.length - 1]));
}

/** Readings from one temperature to another. */
function part(c: Scan, from: number, to: number): Points & { t: Float64Array } {
  let [a, b] = [0, c.x.length];
  while (a < b && c.x[a] < from) a++;
  while (b > a && c.x[b - 1] > to) b--;
  return { x: c.x.subarray(a, b), y: c.y.subarray(a, b), t: c.t.subarray(a, b) };
}

/** Tops that a dip of this share of the height parts are two. */
const DIP = 0.08;

export function meltOf(c: Scan, from: number, to: number): Melt | null {
  const p = part(c, from, to);
  const n = p.x.length;
  if (n < 6) return null;
  const near = Math.min((to - from) / 100, 0.5);
  const base: [number, number] = [level(c, from, near), level(c, to, near)];
  const line = (x: number) => base[0] + ((base[1] - base[0]) * (x - from)) / (to - from);
  const r = p.y.map((v, i) => v - line(p.x[i]));
  let heat = 0;
  for (let i = 1; i < n; i++) heat += ((r[i] + r[i - 1]) / 2) * Math.abs(p.t[i] - p.t[i - 1]);
  const exo = heat > 0;
  const own = r.map((v) => (exo ? v : -v));
  // smoothed as little as the noise allows
  const loud = noise(own);
  const highest = own.reduce((a, b) => Math.max(a, b), 0);
  if (!(highest > 3 * loud)) return null;
  const gap = (to - from) / (n - 1);
  const half = Math.max(2.5 * gap, Math.min((to - from) / 30, gap * 2.5 * (1 + (60 * loud) / highest) ** 2));
  const s = smooth({ x: p.x, y: own }, half);
  const tops: { i: number; h: number }[] = [];
  let [low, last] = [0, -1];
  let climbing = true;
  // a top counts when the curve falls by enough after it, and rose by enough before
  for (let i = 0; i < n; i++) {
    if (climbing) {
      if (last < 0 || s.y[i] > s.y[last]) last = i;
      else if (s.y[last] - s.y[i] > Math.max(DIP * highest, 4 * loud * Math.sqrt(gap / half)) && s.y[last] > DIP * highest) {
        tops.push({ i: last, h: s.y[last] });
        [climbing, low] = [false, i];
      }
    } else if (s.y[i] < s.y[low]) low = i;
    else if (s.y[i] - s.y[low] > Math.max(DIP * highest, 4 * loud * Math.sqrt(gap / half))) [climbing, last] = [true, i];
  }
  if (!tops.length) {
    const i = s.y.reduce((m, v, k) => (v > s.y[m] ? k : m), 0);
    tops.push({ i, h: s.y[i] });
  }
  const main = tops.reduce((a, b) => (b.h > a.h ? b : a));
  /** Where the tangent at the steepest point between two readings meets the line, which is zero here. */
  const foot = (a: number, b: number, rising: boolean): number | undefined => {
    let best = -1;
    for (let i = a; i <= b; i++) if ((best < 0 || (rising ? s.slope[i] > s.slope[best] : s.slope[i] < s.slope[best])) && Number.isFinite(s.slope[i])) best = i;
    if (best < 0 || (rising ? s.slope[best] <= 0 : s.slope[best] >= 0)) return undefined;
    const x = p.x[best] - s.y[best] / s.slope[best];
    return x >= from - (to - from) / 4 && x <= to + (to - from) / 4 ? x : undefined;
  };
  const [first, final] = [foot(0, tops[0].i, true), foot(tops[tops.length - 1].i, n - 1, false)];
  const cross = (step: 1 | -1): number | undefined => {
    for (let i = main.i; i >= 0 && i < n; i += step) if (s.y[i] < main.h / 2) return p.x[i] - ((s.y[i] - main.h / 2) * (p.x[i] - p.x[i - step])) / (s.y[i] - s.y[i - step]);
    return undefined;
  };
  const [l, h] = [cross(-1), cross(1)];
  const places = tops.map((q) => p.x[q.i]);
  return {
    kind: "peak", from, to, base, exo, heat: Math.abs(heat), top: p.x[main.i], height: main.h,
    tops: c.down ? places.reverse() : places,
    onset: c.down ? final : first, end: c.down ? first : final,
    ...(l !== undefined && h !== undefined && { half: h - l }),
  };
}

/** The lines before and after a step are fitted to this share of the range at each end. */
const OUTER = 1 / 6;
/** And to no less than this share, where the step comes close to an end. */
const CLEAR = 0.025;

function lineIn(p: Points): [number, number, number] | null {
  const n = p.x.length;
  if (n < 3) return null;
  const mx = p.x.reduce((a, b) => a + b, 0) / n;
  const my = p.y.reduce((a, b) => a + b, 0) / n;
  let [xx, xy] = [0, 0];
  for (let i = 0; i < n; i++) [xx, xy] = [xx + (p.x[i] - mx) ** 2, xy + (p.x[i] - mx) * (p.y[i] - my)];
  return xx > 0 ? [mx, my, xy / xx] : null;
}

export function glassOf(c: Scan, from: number, to: number): Glass | null {
  const wide = to - from;
  const p = part(c, from, to);
  if (p.x.length < 12) return null;
  const loud = noise(p.y);
  const gap = wide / (p.x.length - 1);
  // heat capacity rises: towards the side of heat taken up when heated, and away from it when cooled
  const way = c.down ? 1 : -1;
  /** As little as the noise allows, for a step of this height. */
  const calmed = (high: number) => smooth(p, Math.max(2.5 * gap, Math.min(wide / 12, 2.5 * gap * (1 + (20 * loud) / Math.abs(high)) ** 2)));
  let s = calmed(p.y.reduce((m, v) => Math.max(m, v), -Infinity) - p.y.reduce((m, v) => Math.min(m, v), Infinity));
  const inside = [...p.x.keys()].filter((i) => p.x[i] > from + (OUTER * wide) / 2 && p.x[i] < to - (OUTER * wide) / 2);
  if (inside.length < 5) return null;
  const usual = [...s.slope].sort((u, v) => u - v)[s.slope.length >> 1];
  const steep = (i: number) => way * (s.slope[i] - usual);
  const top = inside.reduce((m, i) => (steep(i) > steep(m) ? i : m), inside[0]);
  if (!(steep(top) > 0)) return null;
  // the lines keep clear of the step itself, however closely its ends were set
  let [l, h] = [top, top];
  while (l > 0 && steep(l) > steep(top) / 2) l--;
  while (h < p.x.length - 1 && steep(h) > steep(top) / 2) h++;
  const [left, right] = [Math.min(OUTER * wide, p.x[top] - 1.5 * (p.x[h] - p.x[l]) - from), Math.min(OUTER * wide, to - p.x[top] - 1.5 * (p.x[h] - p.x[l]))];
  const clear = (v: number) => Math.min(OUTER * wide, Math.max(v, CLEAR * wide, 6 * gap));
  const [a, b] = [lineIn(part(c, from, from + clear(left))), lineIn(part(c, to - clear(right), to))];
  if (!a || !b) return null;
  // a short piece says where the line is, but not how it slopes, and both slope much alike
  const [short, shorter] = [clear(left) < 0.6 * OUTER * wide, clear(right) < 0.6 * OUTER * wide];
  if (short && !shorter) a[2] = b[2];
  if (shorter) b[2] = short ? 0 : a[2];
  if (short && shorter) a[2] = 0;
  const [low, high] = [a, b].map(([mx, my, m]) => (x: number) => my + m * (x - mx));
  const step = high(p.x[top]) - low(p.x[top]);
  if (Math.sign(step) !== way || Math.abs(step) < 2 * loud) return null;
  s = calmed(step);
  const share = (i: number) => (s.y[i] - low(p.x[i])) / (high(p.x[i]) - low(p.x[i]));
  // half-way nearest to the steepest place, and from the side that has no peak of an aged sample on it
  const at = inside.filter((i) => i > 0 && share(i) >= 0.5 && share(i - 1) < 0.5).sort((i, j) => Math.abs(i - top) - Math.abs(j - top))[0];
  if (at === undefined) return null;
  const middle = p.x[at - 1] + ((0.5 - share(at - 1)) * (p.x[at] - p.x[at - 1])) / (share(at) - share(at - 1) || 1);
  if (Math.abs(high(middle) - low(middle)) < 2 * loud) return null;
  // the steepest place of the step itself, and not of the peak that may follow it
  const lower = inside.findLast((i) => i < at && share(i) < 0.1) ?? inside[0];
  const upper = inside.find((i) => i > at && share(i) > 0.9) ?? inside[inside.length - 1];
  let best = at;
  for (let i = lower; i <= upper; i++) if (Math.abs(s.slope[i]) > Math.abs(s.slope[best]) && Math.sign(s.slope[i]) === Math.sign(step)) best = i;
  const slope = s.slope[best];
  if (Math.sign(slope) !== Math.sign(step)) return null;
  const meets = (l: typeof a) => (l[1] - l[2] * l[0] - s.y[best] + slope * p.x[best]) / (slope - l[2]);
  const [cold, warm] = [meets(a), meets(b)];
  const beyond = inside.filter((i) => i > at).reduce((m, i) => Math.max(m, share(i) - 1), 0);
  return {
    kind: "glass", from, to,
    onset: c.down ? warm : cold, end: c.down ? cold : warm, middle, steepest: p.x[best],
    step: Math.abs(high(middle) - low(middle)),
    lines: [[low(middle), a[2]], [high(middle), b[2]]],
    tangent: [s.y[best], slope],
    aged: beyond,
  };
}

/** A step in W/g as one in the heat capacity, in J/(g K). */
export const capacity = (step: number, rate: number): number => (step * 60) / rate;
