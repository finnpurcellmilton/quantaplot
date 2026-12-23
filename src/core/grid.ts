import type { Points } from "./process";
import { valueAt } from "./process";

/* Many spectra side by side as one table of heights: a value for every place along the spectra and every spectrum. */

/** `z` goes along x first: the value of column i in row j is `z[j * x.length + i]`. Both axes ascend. */
export interface Grid {
  x: Float64Array;
  y: Float64Array;
  /** NaN where nothing was recorded. */
  z: Float64Array;
}

/** The middle one, or the mean of the two in the middle. */
export function median(values: number[]): number {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  return v.length ? (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2 : NaN;
}

const same = (a: Float64Array, b: Float64Array) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-6 * Math.max(1, Math.abs(v)));

/**
 * The places at which any of these was read, where they are all from one row of steps and some only lack a few of them.
 * Scattered light, for one, is often cut out of a scan before it is saved.
 */
function steps(rows: Points[]): Float64Array | null {
  const all = [...new Set(rows.flatMap((r) => Array.from(r.x)))].sort((a, b) => a - b);
  if (all.length > 1.25 * Math.max(...rows.map((r) => r.x.length))) return null;
  const usual = median(all.slice(1).map((v, i) => v - all[i]));
  // one in steps twice as wide has gaps everywhere, which are none
  if (!rows.every((r) => Math.abs(median(Array.from(r.x.subarray(1), (v, i) => v - r.x[i])) - usual) < 0.1 * usual)) return null;
  return all.every((v, i) => i === 0 || v - all[i - 1] > 0.5 * usual) ? Float64Array.from(all) : null;
}

/** The reading at a place, or NaN where there is none. */
function readAt(r: Points, x: number): number {
  const i = Math.round(placeOn(r.x, x));
  return r.x[i] === x ? r.y[i] : NaN;
}

/**
 * Put spectra side by side. Where they were read at different places, they are brought to even steps, the usual one of
 * the spectra, by straight lines between their readings. Repeats of the same row are averaged.
 */
export function gridOf(rows: (Points & { at: number })[]): Grid {
  const sorted = [...rows].filter((r) => Number.isFinite(r.at) && r.x.length > 1).sort((a, b) => a.at - b.at);
  if (!sorted.length) return { x: new Float64Array(), y: new Float64Array(), z: new Float64Array() };
  let x = sorted[0].x;
  const shared = sorted.every((r) => same(r.x, x));
  const union = shared ? null : steps(sorted);
  if (union) x = union;
  else if (!shared) {
    const [lo, hi] = [Math.min(...sorted.map((r) => r.x[0])), Math.max(...sorted.map((r) => r.x[r.x.length - 1]))];
    const step = median(sorted.map((r) => (r.x[r.x.length - 1] - r.x[0]) / (r.x.length - 1)));
    const n = Math.min(4000, Math.max(2, Math.round((hi - lo) / step) + 1));
    x = Float64Array.from({ length: n }, (_, i) => lo + (i * (hi - lo)) / (n - 1));
  }
  const y: number[] = [];
  const z: Float64Array[] = [];
  for (let k = 0; k < sorted.length; ) {
    const alike = sorted.filter((r, i) => i >= k && Math.abs(r.at - sorted[k].at) < 1e-9);
    const read = alike.map((r) => (shared ? r.y : x.map((v) => (union ? readAt(r, v) : valueAt(r, v)))));
    y.push(sorted[k].at);
    z.push(
      Float64Array.from(x, (_, i) => {
        const v = read.map((r) => r[i]).filter(Number.isFinite);
        return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
      }),
    );
    k += alike.length;
  }
  const out = new Float64Array(x.length * y.length);
  z.forEach((row, j) => out.set(row, j * x.length));
  return { x: Float64Array.from(x), y: Float64Array.from(y), z: out };
}

export const rowOf = (g: Grid, j: number): Points => ({ x: g.x, y: g.z.subarray(j * g.x.length, (j + 1) * g.x.length) });
export const columnOf = (g: Grid, i: number): Points => ({ x: g.y, y: Float64Array.from(g.y, (_, j) => g.z[j * g.x.length + i]) });

/** The same with the axes the other way round. */
export function turned(g: Grid): Grid {
  const [nx, ny] = [g.x.length, g.y.length];
  const z = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) z[i * ny + j] = g.z[j * nx + i];
  return { x: g.y, y: g.x, z };
}

/** The same on other axes. An axis that then descends is turned round. `times` is what the heights at x are multiplied by. */
export function onAxes(g: Grid, toX: (v: number) => number, toY: (v: number) => number, times: (x: number) => number = () => 1): Grid {
  const [nx, ny] = [g.x.length, g.y.length];
  const [x, y] = [g.x.map(toX), g.y.map(toY)];
  const [flipX, flipY] = [x[nx - 1] < x[0], y[ny - 1] < y[0]];
  const by = g.x.map(times);
  const z = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) z[(flipY ? ny - 1 - j : j) * nx + (flipX ? nx - 1 - i : i)] = g.z[j * nx + i] * by[i];
  if (flipX) x.reverse();
  if (flipY) y.reverse();
  return { x, y, z };
}

/** Where a value lies between two of an ascending axis, as a column that needn't be whole. */
export function placeOn(axis: Float64Array, v: number): number {
  if (v <= axis[0]) return 0;
  const n = axis.length;
  if (v >= axis[n - 1]) return n - 1;
  let [lo, hi] = [0, n - 1];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (axis[mid] <= v) lo = mid;
    else hi = mid;
  }
  return lo + (v - axis[lo]) / (axis[hi] - axis[lo]);
}

/** The value on an axis at a column that needn't be whole. */
export function along(axis: Float64Array, at: number): number {
  const i = Math.min(Math.max(Math.floor(at), 0), axis.length - 1);
  const next = Math.min(i + 1, axis.length - 1);
  return axis[i] + (at - i) * (axis[next] - axis[i]);
}

/** The height at any place, between the four readings around it. NaN outside, and where one of them is missing. */
export function heightAt(g: Grid, x: number, y: number): number {
  const [nx, ny] = [g.x.length, g.y.length];
  if (!(x >= g.x[0] && x <= g.x[nx - 1] && y >= g.y[0] && y <= g.y[ny - 1])) return NaN;
  const [p, q] = [placeOn(g.x, x), placeOn(g.y, y)];
  const [i, j] = [Math.min(Math.floor(p), nx - 2), Math.min(Math.floor(q), ny - 2)];
  const [a, b] = [p - i, q - j];
  // a reading that counts for nothing may be missing
  const part = (v: number, share: number) => (share === 0 ? 0 : v * share);
  return part(g.z[j * nx + i], (1 - a) * (1 - b)) + part(g.z[j * nx + i + 1], a * (1 - b)) + part(g.z[(j + 1) * nx + i], (1 - a) * b) + part(g.z[(j + 1) * nx + i + 1], a * b);
}

/** A part of the grid, with edges exactly where they were asked for. */
export function crop(g: Grid, xs?: [number, number], ys?: [number, number]): Grid {
  const cut = (axis: Float64Array, range?: [number, number]): number[] => {
    if (!range) return Array.from(axis, (_, i) => i);
    const [lo, hi] = [Math.max(range[0], axis[0]), Math.min(range[1], axis[axis.length - 1])];
    if (!(hi > lo)) return [];
    const [a, b] = [placeOn(axis, lo), placeOn(axis, hi)];
    const out = [a];
    for (let i = Math.floor(a) + 1; i < b - 1e-6; i++) if (i > a + 1e-6) out.push(i);
    out.push(b);
    return out;
  };
  const [is, js] = [cut(g.x, xs), cut(g.y, ys)];
  if (is.length === g.x.length && js.length === g.y.length) return g;
  const [x, y] = [Float64Array.from(is, (i) => along(g.x, i)), Float64Array.from(js, (j) => along(g.y, j))];
  const z = new Float64Array(x.length * y.length);
  for (let j = 0; j < y.length; j++) for (let i = 0; i < x.length; i++) z[j * x.length + i] = heightAt(g, x[i], y[j]);
  return { x, y, z };
}

/**
 * No more columns and rows than this, for drawing. Each new one is the mean of the readings around it, which leaves out
 * noise too fine to be seen, and the first and last stay where they were.
 */
export function thinned(g: Grid, most: number, mostRows = most): Grid {
  const across = (h: Grid, n: number): Grid => {
    const [nx, ny] = [h.x.length, h.y.length];
    if (nx <= n) return h;
    const half = (nx - 1) / (n - 1) / 2;
    const x = Float64Array.from({ length: n }, (_, k) => along(h.x, k * 2 * half));
    const z = new Float64Array(n * ny);
    for (let k = 0; k < n; k++) {
      // the same distance to either side, or the mean would lean over at the ends
      const at = k * 2 * half;
      const reach = Math.min(half, at, nx - 1 - at);
      const [from, to] = [Math.max(0, Math.ceil(at - reach - 1e-9)), Math.min(nx - 1, Math.floor(at + reach + 1e-9))];
      for (let j = 0; j < ny; j++) {
        let [sum, count] = [0, 0];
        for (let i = from; i <= to; i++) if (Number.isFinite(h.z[j * nx + i])) [sum, count] = [sum + h.z[j * nx + i], count + 1];
        z[j * n + k] = count ? sum / count : from > to ? heightAt(h, x[k], h.y[j]) : NaN;
      }
    }
    return { x, y: h.y, z };
  };
  return turned(across(turned(across(g, most)), mostRows));
}

/** Rows and columns in between, on straight lines from one to the next, so that a surface of few spectra has fine enough steps of colour. */
export function finer(g: Grid, least: number, leastRows = least): Grid {
  const more = (axis: Float64Array, n: number): Float64Array => {
    const by = Math.ceil((n - 1) / Math.max(1, axis.length - 1));
    if (axis.length < 2 || by < 2) return axis;
    return Float64Array.from({ length: (axis.length - 1) * by + 1 }, (_, k) => along(axis, k / by));
  };
  const [x, y] = [more(g.x, least), more(g.y, leastRows)];
  if (x === g.x && y === g.y) return g;
  const z = new Float64Array(x.length * y.length);
  for (let j = 0; j < y.length; j++) for (let i = 0; i < x.length; i++) z[j * x.length + i] = heightAt(g, x[i], y[j]);
  return { x, y, z };
}

/** The lowest and highest height. */
export function extremes(g: Pick<Grid, "z">): [number, number] {
  let [lo, hi] = [Infinity, -Infinity];
  for (const v of g.z) if (Number.isFinite(v)) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
  return [lo, hi];
}

/** The part of each row that was recorded, from its first reading to its last, or null where a row has none. */
export function recordedPart(g: Grid): ([number, number] | null)[] {
  return Array.from(g.y, (_, j) => {
    const { y } = rowOf(g, j);
    let [a, b] = [0, y.length - 1];
    while (a <= b && !Number.isFinite(y[a])) a++;
    while (b >= a && !Number.isFinite(y[b])) b--;
    return a < b ? [g.x[a], g.x[b]] : null;
  });
}

/** Every place filled: gaps in a row by a straight line across them, and beyond its ends by the reading next to them. */
export function filledIn(g: Grid): Grid {
  const z = g.z.slice();
  const nx = g.x.length;
  for (let j = 0; j < g.y.length; j++) {
    const row = z.subarray(j * nx, (j + 1) * nx);
    let last = -1;
    for (let i = 0; i <= nx; i++) {
      if (i < nx && !Number.isFinite(row[i])) continue;
      for (let k = last + 1; k < i; k++) row[k] = last < 0 ? (i < nx ? row[i] : NaN) : i === nx ? row[last] : row[last] + ((row[i] - row[last]) * (g.x[k] - g.x[last])) / (g.x[i] - g.x[last]);
      last = i;
    }
  }
  return { ...g, z };
}
