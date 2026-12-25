import { likeness } from "./leastsq";
import { between, sizeOf, type Impedance } from "./impedance";

/*
 * The check of Kramers and Kronig: in a cell that is linear, that answers only to what it is given, and that doesn\u2019t change
 * while it is measured, the real part of the impedance follows from the imaginary one. A row of resistors with capacitors
 * across them obeys this always, so what it can\u2019t follow is wrong with the readings (B. A. Boukamp). How many of them to
 * take is found as M. Sch\u00f6nleber and others do it: more are added until some of the resistances fall below zero. For a
 * single arc that comes too early, while the row is still far off, so here they go on as long as it comes nearer.
 */

export interface Check {
  z: Impedance;
  /** What the readings have more or less than the row of resistors, as shares of the impedance. */
  re: Float64Array;
  im: Float64Array;
  /** How many resistors with a capacitor were taken. */
  count: number;
  /** Typical difference, with the number of values taken into account. */
  miss: number;
  /** The largest difference. */
  most: number;
  /** How much neighbouring differences are alike: near 0 for noise. */
  waves: number;
}

/** There are enough once this is reached: one less the resistances below zero over those above it. */
const MU = 0.85;
/** More of them for each power of ten in frequency only follow the noise. */
const DENSE = 7;
const MOST = 60;
/** Coming nearer by less than this share isn\u2019t worth another one. */
const NEARER = 1.08;

const memory = new WeakMap<Impedance, Check | null>();

export function kramersKronig(z: Impedance): Check | null {
  if (!memory.has(z)) memory.set(z, checked(z));
  return memory.get(z)!;
}

function checked(z: Impedance): Check | null {
  const n = z.f.length;
  if (n < 6 || !(z.f[0] > z.f[n - 1])) return null;
  const omega = z.f.map((f) => 2 * Math.PI * f);
  const size = sizeOf(z);
  const y = Float64Array.from({ length: 2 * n }, (_, i) => (i < n ? z.re[i] / size[i] : z.im[i - n] / size[i - n]));
  const column = (of: (w: number) => [number, number]) => {
    const out = new Float64Array(2 * n);
    for (let i = 0; i < n; i++) [out[i], out[n + i]] = of(omega[i]).map((v) => v / size[i]);
    return out;
  };
  // a resistance, an inductance and a capacitance in series, which obey the rule as well
  const always = [column(() => [1, 0]), column((w) => [0, w]), column((w) => [0, -1 / w])];
  const [first, last] = [Math.log(1 / omega[0]), Math.log(1 / omega[n - 1])];
  const most = Math.max(4, Math.min(MOST, n - 1, Math.ceil(((last - first) / Math.LN10) * DENSE)));
  const tried: { off: Float64Array; count: number; miss: number }[] = [];
  let enough = most;
  for (let m = 2; m <= most; m++) {
    const times = Array.from({ length: m }, (_, k) => Math.exp(first + ((last - first) * k) / (m - 1)));
    const { x, off } = leastSquares([...always, ...times.map((t) => column((w) => { const d = 1 + (w * t) ** 2; return [1 / d, (-w * t) / d]; }))], y);
    tried.push({ off, count: m, miss: Math.sqrt(off.reduce((a, v) => a + v * v, 0) / Math.max(1, 2 * n - m - 3)) });
    let [up, down] = [0, 0];
    for (const r of x.slice(3)) if (r >= 0) up += r;
    else down -= r;
    if (1 - down / (up || 1) <= MU) enough = Math.min(enough, m);
  }
  const least = Math.min(...tried.map((t) => t.miss));
  const { off, count, miss } = tried.find((t) => t.count >= enough && t.miss <= NEARER * least) ?? tried.at(-1)!;
  const [re, im] = [off.slice(0, n), off.slice(n)];
  return { z, re, im, count, miss, most: off.reduce((a, v) => Math.max(a, Math.abs(v)), 0), waves: Math.max(likeness(re), likeness(im)) };
}

/** The values that bring a sum of columns nearest to `y`, and what is left, by the reflections of Householder. */
export function leastSquares(columns: Float64Array[], y: Float64Array): { x: number[]; off: Float64Array } {
  const scale = columns.map((c) => 1 / (Math.sqrt(c.reduce((a, v) => a + v * v, 0)) || 1));
  const a = columns.map((c, k) => c.map((v) => v * scale[k]));
  const [m, n] = [y.length, a.length];
  const b = Float64Array.from(y);
  const diagonal: number[] = [];
  const reflect = (v: Float64Array, u: Float64Array, from: number, half: number) => {
    let dot = 0;
    for (let i = from; i < m; i++) dot += u[i] * v[i];
    dot /= half;
    for (let i = from; i < m; i++) v[i] -= dot * u[i];
  };
  const mirrors: { u: Float64Array; half: number }[] = [];
  for (let k = 0; k < n; k++) {
    const c = a[k];
    let norm = 0;
    for (let i = k; i < m; i++) norm += c[i] * c[i];
    norm = Math.sqrt(norm);
    const alpha = c[k] > 0 ? -norm : norm;
    const u = new Float64Array(m);
    for (let i = k; i < m; i++) u[i] = c[i];
    u[k] -= alpha;
    let half = 0;
    for (let i = k; i < m; i++) half += u[i] * u[i];
    half /= 2;
    diagonal.push(alpha);
    // nothing is left of a column that the ones before it make up
    if (norm < 1e-12 || half === 0) {
      diagonal[k] = 0;
      mirrors.push({ u: new Float64Array(m), half: 1 });
      continue;
    }
    mirrors.push({ u, half });
    for (let j = k + 1; j < n; j++) reflect(a[j], u, k, half);
    reflect(b, u, k, half);
  }
  const x = new Array<number>(n).fill(0);
  for (let k = n - 1; k >= 0; k--) {
    if (!diagonal[k]) continue;
    let v = b[k];
    for (let j = k + 1; j < n; j++) v -= a[j][k] * x[j];
    x[k] = v / diagonal[k];
  }
  const off = Float64Array.from(y);
  columns.forEach((c, k) => {
    for (let i = 0; i < m; i++) off[i] -= c[i] * scale[k] * x[k];
  });
  return { x: x.map((v, k) => v * scale[k]), off };
}

/** Does every reading come this near, as a share of its impedance? */
export const passes = (c: Check, limit: number): boolean => c.most <= limit;

/** The places of the readings that are further off than this. */
export const failing = (c: Check, limit: number): number[] => [...c.z.f.keys()].filter((i) => Math.max(Math.abs(c.re[i]), Math.abs(c.im[i])) > limit);

/** Fewer readings than this don\u2019t make a range worth keeping. */
const FEWEST = 10;

/**
 * The widest range of frequencies that passes. Readings go from the end that is further off, a tenth of a decade or so at a
 * time, because the ones that are wrong also spoil the check of their neighbours.
 */
export function soundRange(z: Impedance, limit: number): [number, number] | null {
  let now = z;
  for (;;) {
    const c = kramersKronig(now);
    if (!c || now.f.length < FEWEST) return null;
    const n = now.f.length;
    const bad = failing(c, limit);
    // a single one between good ones, such as at the frequency of the mains, is no reason to end the range
    if (!bad.length || (bad.length <= 0.05 * n && bad.every((i) => i > 1 && i < n - 2 && !bad.includes(i + 1)))) return [now.f[n - 1], now.f[0]];
    const end = Math.max(2, Math.round(n / 8));
    const worst = (from: number) => {
      let sum = 0;
      for (let i = from; i < from + end; i++) sum += c.re[i] ** 2 + c.im[i] ** 2;
      return sum;
    };
    const by = Math.max(1, Math.round(n / 25));
    now = worst(0) > worst(n - end) ? between(now, now.f[n - 1], now.f[by]) : between(now, now.f[n - 1 - by], now.f[0]);
  }
}
