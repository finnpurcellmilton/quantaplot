import type { Points } from "./process";

/** Least-squares polynomial, lowest power first. Give x scaled to about -1..1, or high powers lose precision. */
export function polyfit(x: ArrayLike<number>, y: ArrayLike<number>, degree: number): number[] | null {
  const n = degree + 1;
  if (x.length < n) return null;
  const a = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0));
  const power = new Array<number>(2 * degree + 1);
  for (let i = 0; i < x.length; i++) {
    power[0] = 1;
    for (let k = 1; k < power.length; k++) power[k] = power[k - 1] * x[i];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) a[r][c] += power[r + c];
      a[r][n] += power[r] * y[i];
    }
  }
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[best][c])) best = r;
    if (Math.abs(a[best][c]) < 1e-12 * x.length) return null; // the points don't fix a curve of this degree
    [a[c], a[best]] = [a[best], a[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const by = a[r][c] / a[c][c];
      for (let k = c; k <= n; k++) a[r][k] -= by * a[c][k];
    }
  }
  return a.map((row, r) => row[n] / row[r]);
}

export interface Line {
  slope: number;
  intercept: number;
  /** Where the line is zero. */
  root: number;
  /** Typical distance of the points from the line. */
  scatter: number;
  points: number;
}

/** The straight line through the points between two x values. */
export function lineFit(p: Points, lo: number, hi: number): Line | null {
  let [n, sx, sy] = [0, 0, 0];
  const inside: number[] = [];
  for (let i = 0; i < p.x.length; i++) {
    if (p.x[i] < lo || p.x[i] > hi) continue;
    inside.push(i);
    n++;
    sx += p.x[i];
    sy += p.y[i];
  }
  if (n < 3) return null;
  const [mx, my] = [sx / n, sy / n];
  let [xx, xy] = [0, 0];
  for (const i of inside) {
    xx += (p.x[i] - mx) ** 2;
    xy += (p.x[i] - mx) * (p.y[i] - my);
  }
  if (!(xx > 0)) return null;
  const slope = xy / xx;
  const intercept = my - slope * mx;
  let ss = 0;
  for (const i of inside) ss += (p.y[i] - intercept - slope * p.x[i]) ** 2;
  return { slope, intercept, root: -intercept / slope, scatter: Math.sqrt(ss / Math.max(1, n - 2)), points: n };
}

/** The slope of the best line through the origin, with its standard error when there are enough points. */
export function throughOrigin(x: number[], y: number[]): { slope: number; error?: number } {
  let [xx, xy] = [0, 0];
  for (let i = 0; i < x.length; i++) {
    xx += x[i] * x[i];
    xy += x[i] * y[i];
  }
  const slope = xy / xx;
  if (x.length < 2) return { slope };
  let ss = 0;
  for (let i = 0; i < x.length; i++) ss += (y[i] - slope * x[i]) ** 2;
  return { slope, error: Math.sqrt(ss / (x.length - 1) / xx) };
}

/** Standard deviation of point-to-point noise, from second differences so that slow changes don't count. */
export function noise(y: ArrayLike<number>): number {
  const d: number[] = [];
  for (let i = 1; i + 1 < y.length; i++) d.push(Math.abs(y[i - 1] - 2 * y[i] + y[i + 1]));
  if (!d.length) return 0;
  d.sort((a, b) => a - b);
  return (1.4826 * d[d.length >> 1]) / Math.sqrt(6);
}

/** A parabola fitted around every point within `half` of it: the smoothed value and its first two derivatives. */
export function smooth(p: Points, half: number, least = 5): { y: Float64Array; slope: Float64Array; bend: Float64Array } {
  const n = p.x.length;
  const out = { y: Float64Array.from(p.y), slope: new Float64Array(n).fill(NaN), bend: new Float64Array(n).fill(NaN) };
  let [a, b] = [0, 0];
  for (let i = 0; i < n; i++) {
    while (p.x[a] < p.x[i] - half) a++;
    while (b < n && p.x[b] <= p.x[i] + half) b++;
    let [from, to] = [a, b];
    // sparse data: take the nearest points instead
    while (to - from < Math.min(least, n)) {
      if (from > 0 && (to >= n || p.x[i] - p.x[from - 1] <= p.x[to] - p.x[i])) from--;
      else to++;
    }
    const h = Math.max(p.x[i] - p.x[from], p.x[to - 1] - p.x[i]);
    if (!(h > 0)) continue;
    const c = polyfit(p.x.subarray(from, to).map((v) => (v - p.x[i]) / h), p.y.subarray(from, to), 2);
    if (!c) continue;
    out.y[i] = c[0];
    out.slope[i] = c[1] / h;
    out.bend[i] = (2 * c[2]) / (h * h);
  }
  return out;
}
