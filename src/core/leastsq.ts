/*
 * Least squares for a sum of curves: heights follow from the shapes by solving linear equations, so only what shapes
 * depend on (places, widths, a cell) has to be searched for. This finds the best fit from much worse guesses than a
 * search for everything at once (G. H. Golub & V. Pereyra, SIAM J. Numer. Anal. 1973, 10, 413).
 */

export interface Problem {
  /** The readings, and one over the uncertainty of each. */
  y: Float64Array;
  weight: Float64Array;
  start: number[];
  limits: [number, number][];
  /** A small change of each value, for finding slopes. */
  step: number[];
  /** The curves for these values, each to be scaled. The first `positive` of them can't be scaled below zero. */
  curves(p: number[]): Float64Array[];
  positive: number;
}

export interface Solution {
  p: number[];
  /** What each curve is multiplied by. */
  scale: number[];
  /** The sum of the squared differences in units of the uncertainties. */
  sum: number;
  curves: Float64Array[];
}

/** Cholesky factor, or null when a matrix hasn't got one. */
function factor(a: number[][], damping = 0): number[][] | null {
  const l: number[][] = [];
  for (let i = 0; i < a.length; i++) {
    l.push([]);
    for (let j = 0; j <= i; j++) {
      let v = a[i][j] + (i === j ? damping * a[i][i] : 0);
      for (let k = 0; k < j; k++) v -= l[i][k] * l[j][k];
      if (i !== j) l[i].push(v / l[j][j]);
      else if (v > 1e-12 * a[i][i] && v > 0) l[i].push(Math.sqrt(v));
      else return null;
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

/** The product of every curve with those up to itself, and with the readings. */
interface Products {
  curves: ArrayLike<number>[];
  all: number[][];
  right: number[];
}

/** Most of the time only one curve has changed since `had`, and the products of the others are taken from there. */
function products(curves: ArrayLike<number>[], w2: Float64Array, y: Float64Array, had?: Products): Products {
  const same = curves.map((c, i) => c === had?.curves[i]);
  const product = (a: ArrayLike<number>, b: ArrayLike<number>) => {
    let sum = 0;
    for (let k = 0; k < w2.length; k++) sum += a[k] * b[k] * w2[k];
    return sum;
  };
  return {
    curves,
    all: curves.map((a, i) => curves.slice(0, i + 1).map((b, j) => (same[i] && same[j] ? had!.all[i][j] : product(a, b)))),
    right: curves.map((c, i) => (same[i] ? had!.right[i] : product(c, y))),
  };
}

/** The best heights for given curves. A curve that would have to point down is left out. */
export function heights(curves: Float64Array[], y: Float64Array, weight: Float64Array, positive: number): number[] {
  return heightsFrom(products(curves, weight.map((v) => v * v), y), positive);
}

function heightsFrom({ curves, all, right }: Products, positive: number): number[] {
  let use = curves.map((_, i) => i).filter((i) => all[i][i] > 0);
  for (;;) {
    const a = use.map((i, r) => use.slice(0, r + 1).map((j) => all[Math.max(i, j)][Math.min(i, j)]));
    const l = factor(a) ?? factor(a, 1e-8);
    if (!l) return curves.map(() => 0);
    const x = solve(l, use.map((i) => right[i]));
    // take out the one that points down most, as the others can recover without it
    let worst = -1;
    use.forEach((i, r) => {
      if (i < positive && x[r] < 0 && (worst < 0 || x[r] * Math.sqrt(a[r][r]) < x[worst] * Math.sqrt(a[worst][worst]))) worst = r;
    });
    if (worst < 0) return curves.map((_, i) => (use.includes(i) ? x[use.indexOf(i)] : 0));
    use = use.filter((_, r) => r !== worst);
  }
}

function at(q: Problem, p: number[], w2: Float64Array, had?: Products): Solution & { off: Float64Array; made: Products } {
  const curves = q.curves(p);
  const made = products(curves, w2, q.y, had);
  const scale = heightsFrom(made, q.positive);
  const off = Float64Array.from(q.y);
  curves.forEach((c, i) => {
    if (scale[i]) for (let k = 0; k < off.length; k++) off[k] -= scale[i] * c[k];
  });
  let sum = 0;
  for (let k = 0; k < off.length; k++) {
    off[k] *= q.weight[k];
    sum += off[k] * off[k];
  }
  return { p, scale, sum, curves, off, made };
}

/** Levenberg and Marquardt's search inside limits, until a round takes off less than `least` of the sum. */
export function minimise(q: Problem, rounds = 40, least = 1e-7): Solution {
  const clamp = (p: number[]) => p.map((v, i) => Math.min(Math.max(v, q.limits[i][0]), q.limits[i][1]));
  const w2 = q.weight.map((v) => v * v);
  let now = at(q, clamp(q.start), w2);
  let damping = 1e-2;
  const ones = new Float64Array(q.y.length).fill(1);
  for (let round = 0; round < rounds; round++) {
    const slopes = now.p.map((v, i) => {
      const by = v + q.step[i] <= q.limits[i][1] ? q.step[i] : -q.step[i];
      const moved = [...now.p];
      moved[i] += by;
      const there = at(q, moved, w2, now.made).off;
      return there.map((o, k) => (now.off[k] - o) / by);
    });
    const a = products(slopes, ones, now.off).all;
    const g = slopes.map((s) => s.reduce((sum, v, k) => sum + v * now.off[k], 0));
    // a value at its limit that would go further stays where it is
    const free = now.p.flatMap((v, i) => (a[i][i] > 0 && !(v <= q.limits[i][0] && g[i] < 0) && !(v >= q.limits[i][1] && g[i] > 0) ? [i] : []));
    if (!free.length) break;
    const part = free.map((i, r) => free.slice(0, r + 1).map((j) => a[i][j]));
    let gained = 0;
    for (; damping < 1e8; damping *= 5) {
      const l = factor(part, damping);
      if (!l) continue;
      const by = solve(l, free.map((i) => g[i]));
      const next = [...now.p];
      free.forEach((i, k) => (next[i] += by[k]));
      const tried = at(q, clamp(next), w2, now.made);
      if (!(tried.sum < now.sum)) continue;
      gained = (now.sum - tried.sum) / now.sum;
      now = tried;
      break;
    }
    if (gained < least) break;
    damping = Math.max(damping / 8, 1e-9);
  }
  const { p, scale, sum, curves } = now;
  return { p, scale, sum, curves };
}

/**
 * One standard error of each value and of each height, from how sharply the misfit rises around the best fit, for
 * uncertainties that are right. A value that the readings don't fix gets Infinity.
 */
export function errors(q: Problem, s: Solution): { p: number[]; scale: number[]; both(i: number, j: number): number } {
  const total = (curves: Float64Array[]) => {
    const out = new Float64Array(q.y.length);
    curves.forEach((c, i) => {
      if (s.scale[i]) for (let k = 0; k < out.length; k++) out[k] += s.scale[i] * c[k];
    });
    return out;
  };
  const slopes = s.p.map((v, i) => {
    const [up, down] = [[...s.p], [...s.p]];
    up[i] = v + q.step[i];
    down[i] = v - q.step[i];
    const [a, b] = [total(q.curves(up)), total(q.curves(down))];
    return a.map((o, k) => (o - b[k]) / (2 * q.step[i]));
  });
  const all: Float64Array[] = [...slopes, ...s.curves];
  const fixed = (i: number) => (i < s.p.length ? s.p[i] <= q.limits[i][0] || s.p[i] >= q.limits[i][1] : i - s.p.length < q.positive && s.scale[i - s.p.length] === 0);
  const a = products(all, q.weight.map((v) => v * v), q.y).all;
  const use = all.map((_, i) => i).filter((i) => !fixed(i) && a[i][i] > 0);
  const l = factor(use.map((i, r) => use.slice(0, r + 1).map((j) => a[i][j])));
  const turned = l && use.map((_, r) => solve(l, use.map((_, k) => Number(k === r))));
  /** How two of the values, counted with the heights behind them, vary together. */
  const both = (i: number, j: number) => {
    const [r, c] = [use.indexOf(i), use.indexOf(j)];
    return turned && r >= 0 && c >= 0 ? turned[r][c] : i === j ? Infinity : 0;
  };
  const out = all.map((_, i) => Math.sqrt(both(i, i)));
  return { p: out.slice(0, s.p.length), scale: out.slice(s.p.length), both };
}

/** How alike neighbouring differences are, from 0 for noise to nearly 1 where a fit misses in waves. */
export function likeness(r: ArrayLike<number>): number {
  let [top, all] = [0, 0];
  for (let i = 0; i < r.length; i++) {
    all += r[i] * r[i];
    if (i) top += r[i] * r[i - 1];
  }
  return all > 0 ? Math.min(Math.max(top / all, 0), 0.99) : 0;
}
