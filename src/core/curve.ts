import { fChance, t95 } from "./stats";

/*
 * Fitting a curve to a handful of points, such as a titration. Every curve here is a sum of shapes, each to be scaled.
 * The scales follow from straight-line algebra, which leaves one or two values to look for. Those are looked for
 * everywhere they could be, not only near a guess, so there is nothing to start from and no wrong valley to end in.
 */

/** One value that a curve depends on, and where to look for it. */
export interface Sought {
  from: number;
  to: number;
  /** Look at even ratios, not at even steps. */
  log?: boolean;
}

export interface Curve {
  sought: Sought[];
  /** The shapes at these places, each to be scaled. */
  shapes(x: number[], v: number[]): number[][];
  /** Added to them as it is. */
  fixed?(x: number[], v: number[]): number[];
}

/** A fitted value: one standard error, and the range that holds the truth 95 times in 100. */
export interface Fitted {
  value: number;
  error: number;
  /** An end is infinite, or zero for a value that can't be negative, where the points don't set one. */
  range: [number, number];
}

export interface CurveFit {
  /** The values that were looked for. */
  v: Fitted[];
  /** What each shape is multiplied by. */
  scale: Fitted[];
  /** The sum of the squared differences, and how many points there are beyond the values fitted. */
  sum: number;
  dof: number;
  /** The usual distance of a point from the curve. */
  sd: number;
  /** The share of the variation that the curve explains. */
  r2: number;
  fit: number[];
  at(x: number[]): number[];
}

/** The best scales, by turning the shapes at right angles to each other. Null where the points can't tell them apart. */
function scales(shapes: number[][], y: number[]): { scale: number[]; sum: number } | null {
  const q: number[][] = [];
  const r: number[][] = [];
  for (const s of shapes) {
    const v = [...s];
    const size = Math.sqrt(v.reduce((t, a) => t + a * a, 0));
    const row: number[] = [];
    // twice, because the first time leaves rounding behind
    for (let pass = 0; pass < 2; pass++) {
      q.forEach((u, i) => {
        const by = u.reduce((t, a, k) => t + a * v[k], 0);
        row[i] = (row[i] ?? 0) + by;
        for (let k = 0; k < v.length; k++) v[k] -= by * u[k];
      });
    }
    const left = Math.sqrt(v.reduce((t, a) => t + a * a, 0));
    if (!(left > 1e-9 * size)) return null;
    q.push(v.map((a) => a / left));
    row.push(left);
    r.push(row);
  }
  const off = [...y];
  const along = q.map((u) => {
    const by = u.reduce((t, a, k) => t + a * off[k], 0);
    for (let k = 0; k < off.length; k++) off[k] -= by * u[k];
    return by;
  });
  const scale = new Array<number>(shapes.length).fill(0);
  for (let i = shapes.length - 1; i >= 0; i--) {
    let left = along[i];
    for (let j = i + 1; j < shapes.length; j++) left -= r[j][i] * scale[j];
    scale[i] = left / r[i][i];
  }
  return { scale, sum: off.reduce((t, a) => t + a * a, 0) };
}

/** Positions from 0 to 1 along the range of a value. */
const place = (s: Sought, u: number): number => (s.log ? s.from * (s.to / s.from) ** u : s.from + (s.to - s.from) * u);
const placed = (s: Sought, v: number): number => (s.log ? Math.log(v / s.from) / Math.log(s.to / s.from) : (v - s.from) / (s.to - s.from));

/** The lowest point of a function between 0 and 1: every place in turn, then closer and closer around the best. */
function lowest(f: (u: number) => number, steps: number, around?: number): { u: number; value: number } {
  let best = { u: 0, value: Infinity };
  for (let i = 0; i <= steps; i++) {
    const value = f(i / steps);
    if (value < best.value) best = { u: i / steps, value };
  }
  if (around !== undefined) {
    const value = f(around);
    if (value < best.value) best = { u: around, value };
  }
  let [lo, hi] = [Math.max(0, best.u - 1 / steps), Math.min(1, best.u + 1 / steps)];
  const golden = (Math.sqrt(5) - 1) / 2;
  let [a, b] = [hi - golden * (hi - lo), lo + golden * (hi - lo)];
  let [fa, fb] = [f(a), f(b)];
  while (hi - lo > 1e-9) {
    if (fa <= fb) {
      [hi, b, fb] = [b, a, fa];
      a = hi - golden * (hi - lo);
      fa = f(a);
    } else {
      [lo, a, fa] = [a, b, fb];
      b = lo + golden * (hi - lo);
      fb = f(b);
    }
  }
  const [u, value] = fa <= fb ? [a, fa] : [b, fb];
  return value < best.value ? { u, value } : best;
}

/** Fit a curve. Null when there are no more points than values to find, or when they can't be told apart. */
export function fitCurve(x: number[], y: number[], c: Curve): CurveFit | null {
  const n = x.length;
  const k = c.sought.length;
  const left = (v: number[]) => {
    const fixed = c.fixed?.(x, v);
    return fixed ? y.map((q, i) => q - fixed[i]) : y;
  };
  const misfit = (u: number[]): number => {
    const v = u.map((q, i) => place(c.sought[i], q));
    return scales(c.shapes(x, v), left(v))?.sum ?? Infinity;
  };
  /** The best misfit with one of the values held. */
  const held = (i: number, u: number, around?: number): { value: number; other: number } => {
    if (k === 1) return { value: misfit([u]), other: 0 };
    const r = lowest((w) => misfit(i ? [w, u] : [u, w]), 40, around);
    return { value: r.value, other: r.u };
  };

  let u: number[] = [];
  if (k) {
    const first = lowest((q) => held(0, q).value, k === 1 ? 240 : 60);
    u = k === 1 ? [first.u] : [first.u, held(0, first.u).other];
  }
  const v = u.map((q, i) => place(c.sought[i], q));
  const shapes = c.shapes(x, v);
  const best = scales(shapes, left(v));
  const dof = n - k - shapes.length;
  if (!best || dof < 1) return null;
  const at = (xs: number[]) => {
    const fixed = c.fixed?.(xs, v);
    return c.shapes(xs, v).reduce((sum, s, i) => sum.map((q, j) => q + best.scale[i] * s[j]), fixed ?? new Array<number>(xs.length).fill(0));
  };
  const fit = at(x);
  const { sum } = best;
  const sd = Math.sqrt(sum / dof);
  const mean = y.reduce((a, b) => a + b, 0) / n;
  const all = y.reduce((s, q) => s + (q - mean) ** 2, 0);

  // standard errors, from how the curve moves with each value
  const slopes = v.map((q, i) => {
    const s = c.sought[i];
    const by = (s.log ? q : s.to - s.from) * 1e-5;
    const moved = (d: number) => {
      const w = v.map((p, j) => (j === i ? p + d : p));
      const fixed = c.fixed?.(x, w);
      return c.shapes(x, w).reduce((t, a, j) => t.map((p, m) => p + best.scale[j] * a[m]), fixed ?? new Array<number>(n).fill(0));
    };
    const [up, down] = [moved(by), moved(-by)];
    return up.map((p, m) => (p - down[m]) / (2 * by));
  });
  const columns = [...slopes, ...shapes];
  /** How far one of them stands from what the others can make together gives how well it is known. */
  const error = (i: number): number => {
    const others = columns.filter((_, j) => j !== i);
    const alone = others.length ? scales(others, columns[i])?.sum : columns[i].reduce((t, a) => t + a * a, 0);
    return alone !== undefined && alone > 0 ? sd / Math.sqrt(alone) : Infinity;
  };

  // the values that were looked for don't scatter evenly, so their ranges are where the misfit becomes too large
  const limit = sum * (1 + t95(dof) ** 2 / dof);
  const end = (i: number, side: -1 | 1): number => {
    const s = c.sought[i];
    const open = side < 0 ? (s.log ? 0 : -Infinity) : Infinity;
    const far = side < 0 ? 0 : 1;
    let other = k > 1 ? u[1 - i] : undefined;
    const beyond = (q: number) => {
      const r = held(i, q, other);
      if (k > 1) other = r.other;
      return r.value > limit;
    };
    // outwards in growing steps to the first place that fits too badly
    let [inside, outside] = [u[i], u[i]];
    for (let step = 1e-4; ; step *= 1.6) {
      outside = side < 0 ? Math.max(far, u[i] - step) : Math.min(far, u[i] + step);
      if (beyond(outside)) break;
      if (outside === far) return open;
      inside = outside;
    }
    for (let round = 0; round < 40 && Math.abs(outside - inside) > 1e-10; round++) {
      const mid = (inside + outside) / 2;
      if (beyond(mid)) outside = mid;
      else inside = mid;
    }
    return place(s, (inside + outside) / 2);
  };
  const by = t95(dof);
  return {
    v: v.map((value, i) => ({ value, error: error(i), range: sum > 0 ? [end(i, -1), end(i, 1)] : [value, value] })),
    scale: best.scale.map((value, i) => {
      const e = error(k + i);
      return { value, error: e, range: [value - by * e, value + by * e] };
    }),
    sum,
    dof,
    sd,
    r2: all > 0 ? 1 - sum / all : 0,
    fit,
    at,
  };
}

/** How likely chance alone is to make `more` fit this much better than `less`, which is the same curve with fewer values. */
export function chance(less: CurveFit, more: CurveFit): number {
  const extra = less.dof - more.dof;
  if (extra < 1) return 1;
  if (!(more.sum > 0)) return less.sum > 0 ? 0 : 1;
  return fChance((less.sum - more.sum) / extra / (more.sum / more.dof), extra, more.dof);
}

/** Where a value was looked for ends here, so the points don't say how far beyond it lies. */
export const atEnd = (s: Sought, v: number): boolean => {
  const u = placed(s, v);
  return u < 1e-3 || u > 1 - 1e-3;
};
