import type { Value } from "./bandfit";
import { noise } from "./fit";
import { errors, likeness, minimise, type Problem, type Solution } from "./leastsq";
import type { Pair } from "./photo";
import type { Points } from "./process";
import { groundOf, type Ground, type Under } from "./shirley";

/*
 * The states of one element in a photoelectron spectrum, fitted by least squares. The background is worked out from the
 * readings and taken off first. Every state gives one line, or two whose distance and areas are tied to one another. How
 * tall the lines are follows from the rest by solving linear equations, so only places, widths and shapes are searched for.
 */

/** A Gaussian and a Lorentzian curve of one width, added up or multiplied. */
export type LineShape = "sum" | "product";

export interface StateStart {
  name: string;
  /** Where to start from, in eV. Left out, the program looks for a place. */
  at?: number;
  /** It stays there. */
  held?: boolean;
  /** Its lines have a tail to higher binding energies, as those of metals do. */
  tail?: boolean;
}

export interface StatesInput {
  ground: Ground;
  shape: LineShape;
  /** The share of Lorentzian, or null to fit it. */
  mix: number | null;
  /** The two lines of each state, or null for one line. */
  pair: Pair | null;
  /** Fit their distance, or the ratio of their areas, instead of holding it. */
  freeSplit?: boolean;
  freeRatio?: boolean;
  /** The second line can be broader than the first. */
  wider?: boolean;
  /** Each state has a width of its own. */
  freeWidths?: boolean;
  states: StateStart[];
}

export interface FittedState {
  name: string;
  tail: boolean;
  held: boolean;
  /** Of its stronger line. */
  x: Value;
  /** Full width at half maximum of its stronger line. */
  width: Value;
  height: Value;
  /** Of both lines together. */
  area: Value;
  /** Its part of the area of all states. */
  share: Value;
  /** It ran to the end of the stretch that it may be in. */
  stopped?: boolean;
  /** How far it stands out: all of its readings together, over what the noise adds to them. Noise alone can make about 4. */
  clear: number;
}

export interface StatesFit {
  states: FittedState[];
  pair: { split: Value; ratio: Value; /** How many times as broad the second line is. */ wider: Value } | null;
  mix: Value;
  /** How steeply the width grows across a line with a tail, and how far from its top. */
  tail?: { steep: Value; off: Value };
  x: Float64Array;
  total: Float64Array;
  under: Under;
  /** Each state without the background. */
  parts: Float64Array[];
  /** Data less fit, in units of what chance allows. */
  residuals: Float64Array;
  /** The reduced \u03c7\u00b2, where the size of one count is known. */
  chi: number;
  /** The scatter was taken to be the same everywhere, because the readings aren't counts. */
  even: boolean;
  alike: number;
  readings: number;
  values: number;
  /** What ended at the limit of what it may be. */
  ended: ("widths" | "mix" | "tail" | "split" | "ratio" | "wider")[];
  /** What was searched for, to start another fit from. */
  at: number[];
}

/** Readings to fit, and what one count adds to them. */
export interface Stretch extends Points {
  count?: number;
}

export const MOST = 10;
const FOUR_LN2 = 4 * Math.LN2;

/** The shape of a line, 1 at its top. `z` is the distance from there in units of its width. */
export function lineAt(z: number, shape: LineShape, mix: number, steep = 0, off = 0): number {
  // M. Schmid, H.-P. Steinr\u00fcck and J. M. Gottfried, Surf. Interface Anal. 2014, 46, 505: the width itself grows across the line
  const v = steep ? (z * (1 + Math.exp(-steep * (z - off)))) / 2 : z;
  const vv = v * v;
  if (!(vv < 1e8)) return 0;
  return shape === "sum" ? mix / (1 + 4 * vv) + (1 - mix) * Math.exp(-FOUR_LN2 * vv) : Math.exp(-FOUR_LN2 * (1 - mix) * vv) / (1 + 4 * mix * vv);
}

const memory = new Map<string, { area: number; width: number }>();
/** The area of a line of height 1 and width 1, tails included, and its full width at half maximum. */
export function sizeOf(shape: LineShape, mix: number, steep = 0, off = 0): { area: number; width: number } {
  const key = [shape, mix, steep, off].join(" ");
  const had = memory.get(key);
  if (had) return had;
  // with z = tan(t)/2, a Lorentzian is a constant, so its tails need no end
  const n = 600;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n - 0.5) * Math.PI;
    area += (lineAt(Math.tan(t) / 2, shape, mix, steep, off) / (2 * Math.cos(t) ** 2)) * (Math.PI / n);
  }
  const half = (to: number) => {
    let [a, b] = [0, to];
    for (let i = 0; i < 50; i++) {
      const c = (a + b) / 2;
      if (lineAt(c, shape, mix, steep, off) > 0.5) a = c;
      else b = c;
    }
    return a;
  };
  const out = { area, width: half(5) - half(-5) };
  if (memory.size > 2000) memory.clear();
  memory.set(key, out);
  return out;
}

/** All that decides the shapes, whether it is searched for or held. */
interface Model {
  at: number[];
  /** Logarithms. */
  widths: number[];
  mix: number;
  steep: number;
  off: number;
  split: number;
  ratio: number;
  /** A logarithm. */
  wider: number;
}

/** One value to search for: where it stands in the model, its limits and a small change of it. */
interface Knob {
  key: keyof Model;
  i?: number;
  low: number;
  high: number;
  step: number;
}

const read = (m: Model, k: Knob): number => (k.i === undefined ? (m[k.key] as number) : (m[k.key] as number[])[k.i]);
function put(m: Model, knobs: Knob[], p: number[]): Model {
  const out: Model = { ...m, at: [...m.at], widths: [...m.widths] };
  knobs.forEach((k, j) => {
    if (k.i === undefined) (out[k.key] as number) = p[j];
    else (out[k.key] as number[])[k.i] = p[j];
  });
  return out;
}

/** The narrowest and the broadest line worth fitting, in eV. */
const [NARROW, BROAD] = [0.2, 7];
/** A place that somebody typed can be this far off, in eV. */
const REACH = 1.5;

interface Setup {
  p: Points;
  net: Float64Array;
  weight: Float64Array;
  o: StatesInput;
}

/** The curves of some of the states. */
function curvesOf({ p, o }: Setup, m: Model, which: number[]): Float64Array[] {
  return which.map((s, i) => {
    const w = Math.exp(m.widths[o.freeWidths ? i : 0]);
    const [steep, off] = o.states[s].tail ? [m.steep, m.off] : [0, 0];
    const out = new Float64Array(p.x.length);
    const wide = w * Math.exp(m.wider);
    // the same area over a broader line makes a lower one
    const second = o.pair ? (m.ratio * w) / wide : 0;
    for (let k = 0; k < out.length; k++) {
      const u = p.x[k] - m.at[i];
      out[k] = lineAt(u / w, o.shape, m.mix, steep, off);
      if (second) out[k] += second * lineAt((u - m.split) / wide, o.shape, m.mix, steep, off);
    }
    return out;
  });
}

function knobsOf({ p, o }: Setup, which: number[], start: number[], free: boolean): Knob[] {
  const n = p.x.length;
  const [lo, hi] = [p.x[0], p.x[n - 1]];
  const step = (hi - lo) / (n - 1);
  const out: Knob[] = [];
  which.forEach((s, i) => {
    const { at, held } = o.states[s];
    if (held && at !== undefined) return;
    const reach = at !== undefined && !free ? REACH : Infinity;
    out.push({ key: "at", i, low: Math.max(lo, start[i] - reach), high: Math.min(hi, start[i] + reach), step: 1e-4 });
  });
  for (let i = 0; i < (o.freeWidths ? which.length : 1); i++) out.push({ key: "widths", i, low: Math.log(Math.max(NARROW, 1.5 * step)), high: Math.log(BROAD), step: 1e-4 });
  if (o.mix === null) out.push({ key: "mix", low: 0, high: 1, step: 1e-4 });
  if (which.some((s) => o.states[s].tail)) out.push({ key: "steep", low: 0, high: 6, step: 1e-4 }, { key: "off", low: -1, high: 3, step: 1e-4 });
  if (o.pair && o.freeSplit) out.push({ key: "split", low: 0.6 * o.pair.split, high: 1.4 * o.pair.split, step: 1e-4 });
  if (o.pair && o.freeRatio) out.push({ key: "ratio", low: 0.2 * o.pair.ratio, high: 2.5 * o.pair.ratio, step: 1e-4 });
  if (o.pair && o.wider) out.push({ key: "wider", low: 0, high: Math.log(2.5), step: 1e-4 });
  return out;
}

const first = (o: StatesInput, at: number[], width: number): Model => ({
  at,
  widths: at.map(() => Math.log(width)),
  mix: o.mix ?? 0.3,
  steep: 0.8,
  off: 0.3,
  split: o.pair?.split ?? 0,
  ratio: o.pair?.ratio ?? 0,
  wider: 0,
});

interface Tried {
  model: Model;
  knobs: Knob[];
  problem: Problem;
  solution: Solution;
  /** Values that ended at a limit. */
  held?: (keyof Model)[];
}

function search(s: Setup, which: number[], from: Model, rounds: number, free = false): Tried {
  const knobs = knobsOf(s, which, from.at, free);
  const problem: Problem = { y: s.net, weight: s.weight, start: knobs.map((k) => read(from, k)), limits: knobs.map((k) => [k.low, k.high]), step: knobs.map((k) => k.step), curves: (q) => curvesOf(s, put(from, knobs, q), which), positive: which.length };
  const solution = minimise(problem, rounds, rounds > 30 ? 1e-8 : 1e-5);
  return { model: put(from, knobs, solution.p), knobs, problem, solution };
}

/** What is left of the readings, a little smoothed, in units of their uncertainty. */
function left(s: Setup, t: Tried): Float64Array {
  const off = Float64Array.from(s.net, (v, k) => (v - t.solution.curves.reduce((sum, c, i) => sum + t.solution.scale[i] * c[k], 0)) * s.weight[k]);
  const half = Math.max(1, Math.round(0.25 / ((s.p.x[s.p.x.length - 1] - s.p.x[0]) / (s.p.x.length - 1))));
  return off.map((_, k) => {
    let [sum, n] = [0, 0];
    for (let j = Math.max(0, k - half); j <= Math.min(off.length - 1, k + half); j++) [sum, n] = [sum + off[j], n + 1];
    return sum / n;
  });
}

/** Where the highest line stands, and about how broad it is. */
function tallest({ p, net }: Setup): { at: number; width: number } {
  const n = net.length;
  const half = Math.max(1, Math.round(n / 80));
  const soft = net.map((_, k) => {
    let [sum, m] = [0, 0];
    for (let j = Math.max(0, k - half); j <= Math.min(n - 1, k + half); j++) [sum, m] = [sum + net[j], m + 1];
    return sum / m;
  });
  const top = soft.reduce((m, v, i) => (v > soft[m] ? i : m), 0);
  let [a, b] = [top, top];
  while (a > 0 && soft[a] > soft[top] / 2) a--;
  while (b < n - 1 && soft[b] > soft[top] / 2) b++;
  return { at: p.x[top], width: Math.min(Math.max(p.x[b] - p.x[a], 0.4), 2.5) };
}

/** Finds places for the states that have none, one after the other, each where it takes off most of the misfit. */
function placed(s: Setup): { at: number[]; width: number } {
  const { o, p } = s;
  const [lo, hi] = [p.x[0], p.x[p.x.length - 1]];
  const top = tallest(s);
  const width = Math.min(top.width, 1.6);
  const at = o.states.map((q) => q.at);
  const missing = at.flatMap((v, i) => (v === undefined ? [i] : []));
  if (!missing.length) return { at: at as number[], width };
  let which = at.flatMap((v, i) => (v === undefined ? [] : [i]));
  let now: Tried | null = which.length ? search(s, which, first(o, which.map((i) => at[i]!), width), 15) : null;
  for (const m of missing) {
    let tries: number[];
    if (!now) tries = [top.at];
    else {
      const rest = left(s, now);
      const peaks = [...rest.keys()].filter((k) => k > 0 && k < rest.length - 1 && rest[k] >= rest[k - 1] && rest[k] > rest[k + 1]).sort((a, b) => rest[b] - rest[a]);
      tries = peaks.slice(0, 3).map((k) => p.x[k]);
      now.model.at.forEach((v, i) => {
        const w = Math.exp(now!.model.widths[o.freeWidths ? i : 0]);
        tries.push(v - 0.7 * w, v + 0.7 * w);
      });
    }
    const margin = 0.03 * (hi - lo);
    const next = [...which, m];
    const inside = tries.filter((v) => v > lo + margin && v < hi - margin);
    const all = (inside.length ? inside : [(lo + hi) / 2]).map((v) => {
      const from: Model = now ? { ...now.model, at: [...now.model.at, v], widths: [...now.model.widths, Math.log(width)] } : first(o, [v], width);
      return search(s, next, from, 12);
    });
    now = all.reduce((a, b) => (b.solution.sum < a.solution.sum ? b : a));
    which = next;
  }
  // those without a name go from low to high energies
  const found = missing.map((m) => now!.model.at[which.indexOf(m)]).sort((a, b) => a - b);
  missing.forEach((m, i) => (at[m] = found[i]));
  return { at: at as number[], width: Math.exp(now!.model.widths[0]) };
}

/** Fits the states to a stretch of a spectrum, or says why that can't be done. */
export function fitStates(p: Stretch, o: StatesInput): StatesFit | string {
  const n = p.x.length;
  const count = o.states.length;
  if (!count) return "Add a state first.";
  if (count > MOST) return `There can be up to ${MOST} states.`;
  const values = count + knobsOf({ p, o } as Setup, o.states.map((_, i) => i), o.states.map((q) => q.at ?? 0), false).length;
  if (n < Math.max(12, values + 3)) return `There are only ${n} readings in this range, too few for ${values} values.`;
  const outside = o.states.filter((q) => q.at !== undefined && (q.at < p.x[0] || q.at > p.x[n - 1]));
  if (outside.length) return `${outside[0].at} eV lies outside the range to fit.`;
  const under = groundOf(p, o.ground);
  const net = p.y.map((v, i) => v - under.y[i]);
  const even = p.count === undefined;
  const flat = even ? noise(p.y) || 1e-3 * Math.max(...net.map(Math.abs)) || 1 : 0;
  // a reading of nothing is still uncertain by one count
  const weight = p.y.map((v) => 1 / (even ? flat : Math.sqrt(p.count! * Math.max(v, p.count!))));
  const s: Setup = { p, net, weight, o };
  if (!(Math.max(...net) > 0)) return "Nothing stands above the background in this range.";

  const all = o.states.map((_, i) => i);
  const start = placed(s);
  let best = search(s, all, first(o, start.at, start.width), 80);
  // from a width that was wrong by much, the search can end in a place that isn't the best
  for (const width of [0.8, 1.5]) {
    const other = search(s, all, first(o, start.at, width), 80);
    if (other.solution.sum < best.solution.sum * (1 - 1e-6)) best = other;
  }
  return told(s, settled(s, best, all), under, even);
}

/**
 * A share of Lorentzian that runs down to nothing, or another value that ends at its limit, isn't uncertain in the way
 * the others are. It is held there, and the errors of the rest are worked out without it.
 */
function settled(s: Setup, t: Tried, which: number[]): Tried {
  const free = t.knobs.filter((k, i) => k.key === "at" || (t.solution.p[i] > k.low && t.solution.p[i] < k.high));
  if (free.length === t.knobs.length) return t;
  const problem: Problem = { ...t.problem, start: free.map((k) => read(t.model, k)), limits: free.map((k) => [k.low, k.high]), step: free.map((k) => k.step), curves: (q) => curvesOf(s, put(t.model, free, q), which) };
  const solution = minimise(problem, 30, 1e-8);
  return { model: put(t.model, free, solution.p), knobs: free, problem, solution, held: t.knobs.filter((k) => !free.includes(k)).map((k) => k.key) };
}

function told(s: Setup, t: Tried, under: Under, even: boolean): StatesFit {
  const { p, o } = s;
  const { model, knobs, problem, solution } = t;
  const n = p.x.length;
  const parts = solution.curves.map((c, i) => c.map((v) => v * solution.scale[i]));
  const total = under.y.map((v, k) => v + parts.reduce((sum, c) => sum + c[k], 0));
  const residuals = p.y.map((v, k) => (v - total[k]) * s.weight[k]);
  const values = knobs.length + (t.held?.length ?? 0) + solution.scale.length;
  const chi = solution.sum / Math.max(1, n - values);
  const alike = likeness(residuals);
  // errors that hold where the fit misses a little, and where neighbours aren't independent
  const by = Math.sqrt((even ? chi : Math.max(1, chi)) * ((1 + alike) / (1 - alike)));
  const e = errors(problem, solution);
  const m = solution.p.length;
  const at = [...solution.p, ...solution.scale];
  const steps = [...problem.step, ...solution.scale.map((h) => 1e-5 * (Math.abs(h) || 1))];
  /** The error of something that follows from the fitted values. */
  const errorOf = (f: (model: Model, heights: number[]) => number): number => {
    const value = (q: number[]) => f(put(model, knobs, q.slice(0, m)), q.slice(m));
    const slope = at.map((_, i) => {
      const [up, down] = [[...at], [...at]];
      up[i] += steps[i];
      down[i] -= steps[i];
      return (value(up) - value(down)) / (2 * steps[i]);
    });
    let sum = 0;
    for (let i = 0; i < at.length; i++) for (let j = 0; j < at.length; j++) if (slope[i] && slope[j]) sum += slope[i] * slope[j] * e.both(i, j);
    return by * Math.sqrt(Math.max(sum, 0));
  };
  const of = (f: (model: Model, heights: number[]) => number): Value => ({ v: f(model, solution.scale), error: errorOf(f) });
  const tailed = (i: number): [number, number] => (o.states[i].tail ? [1, 1] : [0, 0]);
  const size = (q: Model, i: number) => sizeOf(o.shape, q.mix, tailed(i)[0] * q.steep, tailed(i)[1] * q.off);
  const w = (q: Model, i: number) => Math.exp(q.widths[o.freeWidths ? i : 0]);
  const area = (q: Model, h: number[], i: number) => h[i] * w(q, i) * size(q, i).area * (1 + (o.pair ? q.ratio : 0));
  const whole = (q: Model, h: number[]) => h.reduce((sum, _, i) => sum + area(q, h, i), 0);
  const states = o.states.map((q, i): FittedState => {
    const knob = knobs.findIndex((k) => k.key === "at" && k.i === i);
    const stopped = knob >= 0 && (model.at[i] <= knobs[knob].low + 1e-6 || model.at[i] >= knobs[knob].high - 1e-6);
    return {
      name: q.name,
      clear: Math.sqrt(parts[i].reduce((sum, v, k) => sum + (v * s.weight[k]) ** 2, 0) / (even ? Math.max(chi, 1e-12) : 1)),
      tail: q.tail === true,
      held: knob < 0,
      x: of((r) => r.at[i]),
      width: of((r) => w(r, i) * size(r, i).width),
      height: of((_, h) => h[i]),
      area: of((r, h) => area(r, h, i)),
      share: of((r, h) => area(r, h, i) / (whole(r, h) || 1)),
      ...(stopped && { stopped }),
    };
  });
  return {
    states,
    pair: o.pair && { split: of((q) => q.split), ratio: of((q) => q.ratio), wider: of((q) => Math.exp(q.wider)) },
    mix: of((q) => q.mix),
    ...(o.states.some((q) => q.tail) && { tail: { steep: of((q) => q.steep), off: of((q) => q.off) } }),
    x: p.x, total, under, parts, residuals, chi, even, alike, readings: n, values, at: model.at,
    ended: [...new Set((t.held ?? []).flatMap((k) => (k === "steep" || k === "off" ? ["tail" as const] : k === "at" ? [] : [k])))],
  };
}

/** The same states over other backgrounds, to see how much hangs on that choice. */
export function overOthers(p: Stretch, o: StatesInput, f: StatesFit): { ground: Ground; shares: number[]; area: number }[] {
  const others = (["shirley", "line", "tougaard"] as Ground[]).filter((g) => g !== o.ground);
  return others.flatMap((ground) => {
    const r = fitStates(p, { ...o, ground, states: o.states.map((q, i) => ({ ...q, at: f.at[i] })) });
    return typeof r === "string" || r.under.open ? [] : [{ ground, shares: r.states.map((q) => q.share.v), area: r.states.reduce((sum, q) => sum + q.area.v, 0) }];
  });
}
