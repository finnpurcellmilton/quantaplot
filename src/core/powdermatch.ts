import type { Crystal } from "./lattice";
import { heights } from "./leastsq";
import { farthest, gridOf, pattern, powderLines, tubeOf, type PowderLine } from "./powder";
import { backgrounds } from "./powderfit";
import type { Points } from "./process";
import type { Radiation } from "./types";
import { uncertainty, type PeakFit } from "./xrdpeaks";

/*
 * Which crystals a pattern can come from: the pattern of each one is worked out and compared with the whole of what was
 * measured, without picking out peaks first. This works for the few wide humps of quantum dots as well as for sharp lines.
 */

export interface Match {
  crystal: Crystal;
  /** How alike the two patterns are, from 0 to 1. */
  alike: number;
  /** The same with something taken off for a cell that has to be made larger or smaller. Matches are sorted by it. */
  score: number;
  /** The cell over that of the database. */
  scale: number;
}

/** The most that a cell may differ, in either direction. Mixed crystals and strain do that. */
const REACH = 0.025;
/** Lines are compared at this width at least, in degrees, so that small differences in place don't matter. */
const LEAST = 0.3;

export interface MatchInput {
  range?: [number, number];
  /** These were found already, and the others have to explain what they leave. */
  known?: Crystal[];
  /** A twentieth of the work, for wide lines: which crystal comes nearest, and its cell to about 1%. */
  rough?: boolean;
}

type Row = Float64Array<ArrayBuffer>;
interface Found {
  scale: number;
  curve: Row;
  score: number;
}
const dot = (a: Row, b: Row): number => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
};

/** Takes the part that lies along each of `basis` out of `v`, in place. */
function without(v: Row, basis: Row[]): Row {
  for (const b of basis) {
    const by = dot(v, b);
    for (let i = 0; i < v.length; i++) v[i] -= by * b[i];
  }
  return v;
}

function joined(basis: Row[], v: Row): Row[] {
  const size = Math.sqrt(dot(v, v));
  const out = without(without(v.slice(), basis), basis);
  const left = Math.sqrt(dot(out, out));
  return left > 1e-6 * size ? [...basis, out.map((a) => a / left)] : basis;
}

export function matches(all: Points, r: Radiation, crystals: Crystal[], { peaks, under }: PeakFit, o: MatchInput = {}): Match[] {
  const [from, wanted] = o.range ?? [-Infinity, Infinity];
  const to = Math.min(wanted, farthest(r));
  const use = [...all.x.keys()].filter((i) => all.x[i] >= Math.max(from, 3) && all.x[i] <= to);
  if (use.length < 60) return [];
  const [first, end] = [use[0], use[use.length - 1] + 1];
  const p = { x: all.x.subarray(first, end), y: all.y.subarray(first, end) };
  const sigma = uncertainty(all).subarray(first, end);
  const span = p.x[p.x.length - 1] - p.x[0];
  const n = Math.min(p.x.length, Math.max(300, Math.round(span / (o.rough ? 0.2 : 0.1))));
  const by = p.x.length / n;
  const [x, y, w]: Row[] = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
  for (let i = 0; i < n; i++) {
    const [a, b] = [Math.floor(i * by), Math.max(Math.floor(i * by) + 1, Math.floor((i + 1) * by))];
    let v = 0;
    for (let k = a; k < b; k++) {
      x[i] += p.x[k] / (b - a);
      y[i] += p.y[k] / (b - a);
      v += sigma[k] ** 2;
    }
    // chance isn't all that sets a calculated pattern apart from a measured one
    w[i] = 1 / Math.hypot(Math.sqrt(v) / (b - a), 0.02 * Math.abs(y[i]));
  }
  const grid = gridOf(x, r);
  const last = ((2 * Math.sin((x[n - 1] * Math.PI) / 360)) / r.first) * (1 + REACH + 0.01);
  let basis: Row[] = [];
  for (const b of backgrounds(x, 6)) basis = joined(basis, b.map((v, i) => v * w[i]));

  // widths of the strongest peaks in 1/Å, and one to either side
  const strong = [...peaks].sort((a, b) => b.area - a.area).slice(0, 5).map((q) => (((Math.max(q.width, LEAST) * Math.PI) / 180) * Math.cos((q.at * Math.PI) / 360)) / r.first);
  const usual = strong.sort((a, b) => a - b)[strong.length >> 1] ?? 0.01;
  const widths = (o.rough ? [1] : [0.65, 1, 1.5]).map((f) => Math.max(f * usual, 0.0025));

  const blurred = level(y, x, LEAST);
  const soft = blurred.map((v, i) => v * w[i]);

  const tryOne = (lines: PowderLine[], scale: number, width: number): Row =>
    pattern(lines.map((l) => ({ ...l, s: l.s / scale })), grid, { gauss: width, lorentz: 0 }, LEAST, 0.6);
  const search = (crystal: Crystal, target: Row, size: number): Found & { crystal: Crystal } => {
    const every = powderLines(crystal, last, tubeOf(r));
    // lines too weak to see only take time
    const top = every.reduce((m, l) => Math.max(m, l.power / (l.s * l.s)), 0);
    const lines = every.filter((l) => l.power / (l.s * l.s) > 2e-3 * top);
    let best: Found = { scale: 1, curve: new Float64Array(n), score: 0 };
    const test = (scale: number, width: number): number => {
      const curve = tryOne(lines, scale, width);
      const heavy = curve.map((v, i) => v * w[i]);
      const left = without(heavy.slice(), basis);
      const own = dot(left, left);
      const along = dot(left, target);
      if (!(own > 1e-9 * dot(heavy, heavy)) || along <= 0) return 0;
      const explains = (along * along) / own / size;
      const score = explains * suits(scale);
      if (score > best.score) best = { scale, curve, score };
      return score;
    };
    if (lines.length) {
      for (const width of widths) {
        // a line at 1/d of 0.4 moves by a third of its width from one step to the next
        const steps = Math.max(o.rough ? 2 : 1, Math.ceil((REACH * 0.4) / (0.33 * Math.max(width, 0.003))));
        const seen = Array.from({ length: 2 * steps + 1 }, (_, i) => ({ scale: 1 + (REACH * (i - steps)) / steps, score: 0 }));
        for (const q of seen) q.score = test(q.scale, width);
        let near = seen.reduce((m, q) => (q.score > m.score ? q : m));
        for (let by = REACH / steps / 2; by > (o.rough ? 0.005 : 0.0003); by /= 2) for (const turn of [-1, 1]) {
          const scale = near.scale + turn * by;
          const score = Math.abs(scale - 1) <= REACH ? test(scale, width) : 0;
          if (score > near.score) near = { scale, score };
        }
      }
    }
    return { crystal, ...best };
  };

  let target = without(soft.slice(), basis);
  const found: Row[] = [];
  for (const crystal of o.known ?? []) {
    const { curve } = search(crystal, target, dot(target, target));
    found.push(curve);
    basis = joined(basis, curve.map((v, i) => v * w[i]));
    target = without(soft.slice(), basis);
  }
  const size = dot(target, target);
  if (!(size > 0)) return [];

  /*
   * Crystals that lie in the same direction, or are few, change the strengths of lines a lot but not where they are.
   * So the best of each is compared again with all heights pressed together, which needs the background taken off.
   */
  const press = (v: Row): Row => v.map((a, i) => a / Math.sqrt(Math.abs(a) + 2 / w[i]));
  const amounts = heights([...found, ...backgrounds(x, 6)], blurred, w, found.length);
  const rest = press(blurred.map((v, i) => v - under[first + Math.min(p.x.length - 1, Math.floor((i + 0.5) * by))] - found.reduce((a, c, k) => a + amounts[k] * c[i], 0)));
  const whole = dot(rest, rest);
  return crystals
    .filter((c) => c.atoms?.length && !o.known?.includes(c))
    .map((c): Match => {
      const { crystal, scale, curve, score } = search(c, target, size);
      if (!(score > 0)) return { crystal, scale, alike: 0, score: 0 };
      const height = scaleOf(curve, blurred, w, basis);
      const own = press(curve.map((v) => v * height));
      const both = dot(own, rest);
      const alike = both > 0 ? (both * both) / dot(own, own) / whole : 0;
      return { crystal, scale, alike, score: alike * suits(scale) };
    })
    .sort((a, b) => b.score - a.score);
}

/** A cell that differs from that of the database counts against a crystal. */
const suits = (scale: number): number => Math.exp(-0.5 * ((scale - 1) / 0.05) ** 2);

/** What to multiply a calculated curve by, with any background. */
function scaleOf(curve: Row, y: Row, w: Row, basis: Row[]): number {
  const left = without(curve.map((v, i) => v * w[i]), basis);
  return Math.max(0, dot(left, y.map((v, i) => v * w[i])) / dot(left, left));
}

/** Readings blurred to the width that lines are compared at. */
function level(y: Row, x: Row, width: number): Row {
  const half = Math.round(width / 2 / ((x[x.length - 1] - x[0]) / (x.length - 1)));
  if (half < 1) return y;
  return Float64Array.from(y, (_, i) => {
    const part = y.subarray(Math.max(0, i - half), i + half + 1);
    return part.reduce((a, b) => a + b, 0) / part.length;
  });
}

/** The elements that somebody types, as "Cd, Se" or "CdSe ZnS". */
export function elementsIn(text: string): string[] {
  return [...new Set([...text.matchAll(/[A-Z][a-z]?/g)].map((m) => m[0]))];
}

/** Keeps crystals that hold nothing but these elements. Oxygen, carbon and hydrogen have to be named as well. */
export function madeOf(c: Crystal, elements: string[]): boolean {
  return !elements.length || !!c.atoms?.every((a) => elements.includes(a.element));
}
