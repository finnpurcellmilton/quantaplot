import { likeness, minimise, type Problem } from "./leastsq";
import type { Kind } from "./types";

/*
 * Impedance spectra: how a cell resists an alternating current at each frequency, and the circuits that behave the same.
 * Impedances are in ohms, or in ohms times cm\u00b2, and frequencies in Hz.
 */

export const isImpedance = (kind: Kind): boolean => kind === "eis";

/** Readings from the highest frequency to the lowest. The imaginary part is negative for a capacitor, as it is defined. */
export interface Impedance {
  f: Float64Array;
  re: Float64Array;
  im: Float64Array;
}

/** The readings behind a trace, whose \u2212Z\u2033 is drawn against Z\u2032, or null for one without its frequencies. */
export function impedanceOf(t: { x: Float64Array; y: Float64Array; hertz?: Float64Array }): Impedance | null {
  const { hertz } = t;
  if (!hertz || hertz.length !== t.x.length) return null;
  const at = [...hertz.keys()].filter((i) => hertz[i] > 0).sort((a, b) => hertz[b] - hertz[a]);
  const take = (of: (i: number) => number) => Float64Array.from(at, of);
  return { f: take((i) => hertz[i]), re: take((i) => t.x[i]), im: take((i) => -t.y[i]) };
}

/** The readings between two frequencies. */
export function between(z: Impedance, from = 0, to = Infinity): Impedance {
  // a frequency that was typed or read off a plot has fewer digits than the one in the file
  const keep = (_: number, i: number) => z.f[i] >= from * 0.995 && z.f[i] <= to * 1.005;
  return { f: z.f.filter(keep), re: z.re.filter(keep), im: z.im.filter(keep) };
}

export const sizeOf = (z: Impedance): Float64Array => z.re.map((v, i) => Math.hypot(v, z.im[i]));
/** In degrees, and above zero for a capacitor. */
export const phaseOf = (z: Impedance): Float64Array => z.re.map((v, i) => (-180 / Math.PI) * Math.atan2(z.im[i], v));

/* ---------- circuits ---------- */

/** "line" has no arc, only a resistance and a capacitor. "coat" has the second arc inside the first, as under a coating with pores. */
export type Layout = "line" | "one" | "two" | "coat";
/** Nothing, into a liquid without end, to a wall that lets it through, or to one that doesn\u2019t. */
export type Diffusion = "none" | "deep" | "open" | "closed";

export interface Circuit {
  layout: Layout;
  /** Constant phase elements in the place of ideal capacitors. */
  cpe: boolean;
  diffusion: Diffusion;
  /** The inductance of the cables. */
  cable: boolean;
}

export const LAYOUTS: Layout[] = ["line", "one", "two", "coat"];
export const DIFFUSIONS: Diffusion[] = ["none", "deep", "open", "closed"];

/** R in ohms. Q in S s\u207f, or C in F where n is 1. `s` is Warburg\u2019s coefficient in \u03a9 s^\u2212\u00bd. Rw and tw belong to diffusion over a distance, and L is in H. */
export type Part = "R0" | "R1" | "Q1" | "n1" | "R2" | "Q2" | "n2" | "s" | "Rw" | "tw" | "L";
export type Values = Partial<Record<Part, number>>;

/** The values that a circuit has, in the order in which they are given. */
export function partsOf(c: Circuit): Part[] {
  const n = (k: 1 | 2): Part[] => [`Q${k}`, ...(c.cpe ? [`n${k}` as const] : [])] as Part[];
  const w: Part[] = c.diffusion === "none" ? [] : c.diffusion === "deep" ? ["s"] : ["Rw", "tw"];
  const l: Part[] = c.cable ? ["L"] : [];
  if (c.layout === "line") return ["R0", ...(w.length ? w : n(1)), ...l];
  if (c.layout === "one") return ["R0", "R1", ...n(1), ...w, ...l];
  return ["R0", "R1", ...n(1), "R2", ...n(2), ...w, ...l];
}

type Complex = [number, number];
const over = ([a, b]: Complex): Complex => {
  const d = a * a + b * b;
  return [a / d, -b / d];
};
const plus = ([a, b]: Complex, [c, d]: Complex): Complex => [a + c, b + d];
/** (j\u03c9\u03c4)\u207f for \u03c9\u03c4 to this power. */
const power = (wt: number, n: number): Complex => {
  const m = wt ** n;
  return [m * Math.cos((n * Math.PI) / 2), m * Math.sin((n * Math.PI) / 2)];
};

/** tanh(\u221aj\u03c9\u03c4)/\u221aj\u03c9\u03c4, or the same with coth: diffusion to a wall that is open, or closed. */
function finite(wt: number, closed: boolean): Complex {
  const s = Math.sqrt(wt / 2);
  const [a, b] = [2 * s, 2 * s];
  // for long ways both come to 1
  const [sh, ch] = a > 50 ? [1, 1] : [Math.sinh(a), Math.cosh(a)];
  const far = a > 50;
  const [p, q]: Complex = far ? [1, 0] : closed ? [sh / (ch - Math.cos(b)), -Math.sin(b) / (ch - Math.cos(b))] : [sh / (ch + Math.cos(b)), Math.sin(b) / (ch + Math.cos(b))];
  // divided by (1 + j)s
  return [(p + q) / (2 * s), (q - p) / (2 * s)];
}

/** The impedance of diffusion at \u03c9. */
const wander = (c: Circuit, v: Values, w: number): Complex => {
  if (c.diffusion === "deep") return [v.s! / Math.sqrt(w), -v.s! / Math.sqrt(w)];
  const [a, b] = finite(w * v.tw!, c.diffusion === "closed");
  return [v.Rw! * a, v.Rw! * b];
};

/** The impedance of a circuit at a frequency in Hz. */
export function impedanceAt(c: Circuit, v: Values, f: number): Complex {
  const w = 2 * Math.PI * f;
  const store = (k: 1 | 2): Complex => {
    const [a, b] = power(w, c.cpe ? v[`n${k}`]! : 1);
    return [a * v[`Q${k}`]!, b * v[`Q${k}`]!];
  };
  const after = c.diffusion === "none" ? ([0, 0] as Complex) : wander(c, v, w);
  const arc = (k: 1 | 2, inside: Complex): Complex => over(plus(store(k), over(inside)));
  let z: Complex;
  if (c.layout === "line") z = c.diffusion === "none" ? over(store(1)) : after;
  else if (c.layout === "one") z = arc(1, plus([v.R1!, 0], after));
  else if (c.layout === "two") z = plus(arc(1, [v.R1!, 0]), arc(2, plus([v.R2!, 0], after)));
  else z = arc(1, plus([v.R1!, 0], arc(2, plus([v.R2!, 0], after))));
  return [z[0] + v.R0!, z[1] + (c.cable ? w * v.L! : 0)];
}

export function impedanceFor(c: Circuit, v: Values, f: ArrayLike<number>): Impedance {
  const all = Array.from(f, (q) => impedanceAt(c, v, q));
  return { f: Float64Array.from(f), re: Float64Array.from(all, (z) => z[0]), im: Float64Array.from(all, (z) => z[1]) };
}

/** Frequencies close enough together for a smooth line, from the highest to the lowest. */
export function smoothly(z: Impedance): Float64Array {
  const [a, b] = [Math.log(z.f[0]), Math.log(z.f[z.f.length - 1])];
  const n = Math.max(60, Math.round((a - b) * 18));
  return Float64Array.from({ length: n + 1 }, (_, i) => Math.exp(a + ((b - a) * i) / n));
}

/* ---------- the fit ---------- */

/**
 * For the search, every circuit is written as a sum of curves, each multiplied by a resistance: an arc is
 * R/[(j\u03c9\u03c4)\u207f + 1/(1 + w)], where w is the impedance of the diffusion behind it over R. The resistances follow from linear
 * equations, so only times, powers and ratios have to be searched for.
 */
interface Searched {
  /** What is searched for, by name: the logarithm of a time or ratio, or a power. */
  names: ("t1" | "n1" | "t2" | "n2" | "ratio" | "s" | "Rw" | "tw")[];
  curves(p: number[], w: Float64Array): [Float64Array, Float64Array][];
  values(p: number[], scale: number[]): Values;
}

function search(c: Circuit): Searched {
  const two = c.layout === "two" || c.layout === "coat";
  const arcs = c.layout !== "line";
  const w: Searched["names"] = c.diffusion === "none" ? [] : c.diffusion === "deep" ? (arcs ? ["s"] : []) : arcs ? ["Rw", "tw"] : ["tw"];
  const bare = !arcs && c.diffusion === "none";
  const names: Searched["names"] = [...(arcs ? (["t1"] as const) : []), ...(c.cpe && (arcs || bare) ? (["n1"] as const) : []), ...(two ? (["t2"] as const) : []), ...(two && c.cpe ? (["n2"] as const) : []), ...(c.layout === "coat" ? (["ratio"] as const) : []), ...w];
  const read = (p: number[]) => Object.fromEntries(names.map((k, i) => [k, k[0] === "n" ? p[i] : Math.exp(p[i])])) as Partial<Record<Searched["names"][number], number>>;
  return {
    names,
    curves(p, omega) {
      const v = read(p);
      const n = omega.length;
      const make = (of: (w: number) => Complex): [Float64Array, Float64Array] => {
        const [re, im] = [new Float64Array(n), new Float64Array(n)];
        for (let i = 0; i < n; i++) [re[i], im[i]] = of(omega[i]);
        return [re, im];
      };
      const [n1, n2] = [v.n1 ?? 1, v.n2 ?? 1];
      /** Diffusion, over the resistance before it. */
      const after = (q: number): Complex => {
        if (c.diffusion === "none") return [0, 0];
        if (c.diffusion === "deep") return [v.s! / Math.sqrt(q), -v.s! / Math.sqrt(q)];
        const [a, b] = finite(q * v.tw!, c.diffusion === "closed");
        return [v.Rw! * a, v.Rw! * b];
      };
      const arc = (q: number, t: number, m: number, inside: Complex): Complex => over(plus(power(q * t, m), over(inside)));
      const behind = (q: number): Complex => plus([1, 0], after(q));
      const own: ((q: number) => Complex)[] =
        c.layout === "line" ? [bare ? (q) => over(power(q, n1)) : c.diffusion === "deep" ? (q) => [1 / Math.sqrt(q), -1 / Math.sqrt(q)] : (q) => finite(q * v.tw!, c.diffusion === "closed")]
        : c.layout === "one" ? [(q) => arc(q, v.t1!, n1, behind(q))]
        : c.layout === "two" ? [(q) => arc(q, v.t1!, n1, [1, 0]), (q) => arc(q, v.t2!, n2, behind(q))]
        : [(q) => { const [a, b] = arc(q, v.t2!, n2, behind(q)); return arc(q, v.t1!, n1, [1 + v.ratio! * a, v.ratio! * b]); }];
      return [make(() => [1, 0]), ...own.map(make), ...(c.cable ? [make((q) => [0, q])] : [])];
    },
    values(p, scale) {
      const v = read(p);
      const [R0, a, b] = scale;
      const L = c.cable ? { L: scale[scale.length - 1] } : {};
      const n = (k: 1 | 2) => (c.cpe ? { [`n${k}`]: v[`n${k}`] } : {});
      const wide = (R: number): Values => (c.diffusion === "none" ? {} : c.diffusion === "deep" ? { s: v.s! * R } : { Rw: v.Rw! * R, tw: v.tw! });
      if (c.layout === "line") return { R0, ...(bare ? { Q1: 1 / a, ...n(1) } : c.diffusion === "deep" ? { s: a } : { Rw: a, tw: v.tw! }), ...L };
      const Q = (t: number, m: number | undefined, R: number) => t ** (m ?? 1) / R;
      if (c.layout === "one") return { R0, R1: a, Q1: Q(v.t1!, v.n1, a), ...n(1), ...wide(a), ...L };
      const R2 = c.layout === "two" ? b : a * v.ratio!;
      return { R0, R1: a, Q1: Q(v.t1!, v.n1, a), ...n(1), R2, Q2: Q(v.t2!, v.n2, R2), ...n(2), ...wide(R2), ...L };
    },
  };
}

/** How much each reading counts: by its own size, so that small and large impedances count alike, or all the same. */
export type Weights = "size" | "same";

export interface CircuitFit {
  circuit: Circuit;
  values: Values;
  /** One standard error of each value, or Infinity for one that the readings don\u2019t fix. */
  errors: Values;
  /** Typical distance of a reading from the fit, as a share of its impedance, with the number of values taken into account. */
  miss: number;
  /** The sum of the squared distances over the squared impedances. */
  sum: number;
  /** What the readings have more or less than the fit, as shares of the impedance. */
  off: { re: Float64Array; im: Float64Array };
  /** How much neighbouring differences are alike, from 0 to 1. */
  waves: number;
  /** A value worked out from those of the circuit, with its standard error. */
  derive(of: (v: Values) => number): { value: number; error: number };
  weights: Weights;
  z: Impedance;
}

/** The lowest power of a constant phase element. A half is diffusion, and less has no meaning for a capacitor. */
export const FLATTEST = 0.4;
/** A search from this many of the best starting points finds the best fit. */
const TRIES = 6;

const memory = new WeakMap<Impedance, Map<string, CircuitFit | null>>();

/** The values of a circuit that come nearest to the readings, or null for too few of them. */
export function fitCircuit(z: Impedance, circuit: Circuit, weights: Weights = "size"): CircuitFit | null {
  const key = JSON.stringify([circuit, weights]);
  const known = memory.get(z) ?? new Map<string, CircuitFit | null>();
  memory.set(z, known);
  if (!known.has(key)) known.set(key, fitted(z, circuit, weights));
  return known.get(key)!;
}

function fitted(z: Impedance, circuit: Circuit, weights: Weights): CircuitFit | null {
  const n = z.f.length;
  const parts = partsOf(circuit);
  if (2 * n < parts.length + 3 || !(z.f[0] > z.f[n - 1])) return null;
  const s = search(circuit);
  const omega = z.f.map((f) => 2 * Math.PI * f);
  const size = sizeOf(z);
  const usual = [...size].sort((a, b) => a - b)[n >> 1];
  const w = size.map((v) => (weights === "size" ? 1 / v : 1 / usual));
  const both = (a: ArrayLike<number>, b: ArrayLike<number>) => Float64Array.from({ length: 2 * n }, (_, i) => (i < n ? a[i] : b[i - n]));
  const [first, last] = [Math.log(1 / omega[0]), Math.log(1 / omega[n - 1])];
  /** Times lie within the range that was measured, or outside of it: an arc of which only the beginning was seen has a very long one. */
  const ends = [first - Math.log(30), last + Math.log(1e7)];
  const spread = (from: number, to: number, k: number) => Array.from({ length: k }, (_, i) => from + ((to - from) * (i + 0.5)) / k);
  const slow = Math.log(Math.sqrt(omega[n - 1]));
  const options: Record<Searched["names"][number], { from: number[]; limits: [number, number]; step: number }> = {
    t1: { from: spread(first, last, 8), limits: ends as [number, number], step: 1e-4 },
    t2: { from: spread(first, last, 8), limits: ends as [number, number], step: 1e-4 },
    n1: { from: [0.88], limits: [FLATTEST, 1], step: 1e-5 },
    n2: { from: [0.88], limits: [FLATTEST, 1], step: 1e-5 },
    ratio: { from: [Math.log(0.3), Math.log(3), Math.log(30)], limits: [Math.log(1e-5), Math.log(1e6)], step: 1e-4 },
    // over the resistance before it, at the lowest frequency
    s: { from: [slow + Math.log(0.1), slow, slow + Math.log(10)], limits: [slow - 14, slow + 14], step: 1e-4 },
    Rw: { from: [Math.log(0.4), Math.log(4)], limits: [Math.log(1e-5), Math.log(1e6)], step: 1e-4 },
    tw: { from: spread((first + last) / 2, last + 1, 4), limits: ends as [number, number], step: 1e-4 },
  };
  let starts: number[][] = [[]];
  for (const k of s.names) starts = starts.flatMap((p) => options[k].from.map((v) => [...p, v]));
  const [i1, i2] = [s.names.indexOf("t1"), s.names.indexOf("t2")];
  // two arcs are told apart by their times, and the first is the faster one
  if (i2 >= 0) starts = starts.filter((p) => p[i1] < p[i2]);
  const problem: Problem = {
    y: both(z.re, z.im),
    weight: both(w, w),
    start: [],
    limits: s.names.map((k) => options[k].limits),
    step: s.names.map((k) => options[k].step),
    curves: (p) => s.curves(p, omega).map(([a, b]) => both(a, b)),
    positive: 2 + Number(circuit.layout === "two") + Number(circuit.cable),
  };
  const rated = starts.map((start) => ({ start, sum: minimise({ ...problem, start }, 0).sum })).sort((a, b) => a.sum - b.sum);
  let best: { p: number[]; scale: number[]; sum: number } | null = null;
  for (const { start } of rated.slice(0, TRIES)) {
    const found = minimise({ ...problem, start }, 120, 1e-10);
    if (!best || found.sum < best.sum) best = found;
    if (!s.names.length) break;
  }
  if (!best || !Number.isFinite(best.sum)) return null;
  let values = s.values(best.p, best.scale);
  if (circuit.layout === "two" && circuit.diffusion === "none" && timeOf(values, 1)! > timeOf(values, 2)!) {
    values = { ...values, R1: values.R2, Q1: values.Q2, R2: values.R1, Q2: values.Q1, ...(circuit.cpe && { n1: values.n2, n2: values.n1 }) };
  }
  if (!parts.every((k) => Number.isFinite(values[k]))) return null;
  return judged(z, circuit, values, w, weights);
}

/** The scatter isn\u2019t even once a third of the range has so many times the squares of the other two. */
const UNEVEN = 4;

/** Do the readings scatter much more in one third of the range? */
function uneven(rest: Float64Array, n: number): boolean {
  const squares = [0, 0, 0];
  const many = [0, 0, 0];
  for (let i = 0; i < 2 * n; i++) {
    const third = Math.floor((3 * (i % n)) / n);
    squares[third] += rest[i] ** 2;
    many[third]++;
  }
  const sum = (v: number[]) => v[0] + v[1] + v[2];
  return squares.some((q, k) => q / many[k] > (UNEVEN * (sum(squares) - q)) / (sum(many) - many[k]));
}

/** How far a reading pulls the fit towards itself, from 0 to 1, which makes its own distance from the fit too small. */
function reach(slopes: Float64Array[], spread: number[][], i: number): number {
  let sum = 0;
  for (let j = 0; j < slopes.length; j++) for (let k = 0; k < slopes.length; k++) sum += slopes[j][i] * spread[j][k] * slopes[k][i];
  return Math.min(0.9, sum);
}

const times = (a: number[][], b: number[][]): number[][] => a.map((row) => b[0].map((_, j) => row.reduce((q, v, k) => q + v * b[k][j], 0)));

/** The errors of a fit, and how far it is off. */
function judged(z: Impedance, circuit: Circuit, values: Values, w: Float64Array, weights: Weights): CircuitFit {
  const n = z.f.length;
  const parts = partsOf(circuit);
  const size = sizeOf(z);
  const made = impedanceFor(circuit, values, z.f);
  const off = { re: z.re.map((v, i) => (v - made.re[i]) / size[i]), im: z.im.map((v, i) => (v - made.im[i]) / size[i]) };
  const free = Math.max(1, 2 * n - parts.length);
  const total = (a: ArrayLike<number>, b: ArrayLike<number>, by?: ArrayLike<number>) => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += (a[i] ** 2 + b[i] ** 2) * (by ? by[i] ** 2 : 1);
    return sum;
  };
  const sum = total(off.re, off.im);
  /** The same as the search counts them. */
  const weighed = total(off.re, off.im, size.map((v, i) => v * w[i])) / free;
  // slopes against the logarithm of a value, or against a power itself
  const moving = parts.filter((k) => values[k]! > 0 && !(k[0] === "n" && (values[k]! >= 1 - 1e-9 || values[k]! <= FLATTEST + 1e-9)));
  const moved = (k: Part, by: number): Values => ({ ...values, [k]: k[0] === "n" ? values[k]! + by : values[k]! * Math.exp(by) });
  const H = 1e-4;
  const slopes = moving.map((k) => {
    const [a, b] = [impedanceFor(circuit, moved(k, H), z.f), impedanceFor(circuit, moved(k, -H), z.f)];
    return Float64Array.from({ length: 2 * n }, (_, i) => (i < n ? ((a.re[i] - b.re[i]) / (2 * H)) * w[i] : ((a.im[i - n] - b.im[i - n]) / (2 * H)) * w[i - n]));
  });
  const products = (by: (i: number) => number) => slopes.map((a) => slopes.map((b) => a.reduce((q, v, i) => q + v * b[i] * by(i), 0)));
  const spread = inverse(products(() => 1));
  const rest = Float64Array.from({ length: 2 * n }, (_, i) => (i < n ? off.re[i] : off.im[i - n]) * size[i % n] * w[i % n]);
  // readings that scatter more in a part of the range count with their own scatter, by the sandwich of H. White, and not with that of all
  const own = spread && uneven(rest, n) ? times(times(spread, products((i) => (rest[i] / (1 - reach(slopes, spread, i))) ** 2)), spread) : null;
  const derive = (of: (v: Values) => number) => {
    const value = of(values);
    if (!spread) return { value, error: Infinity };
    const g = moving.map((k) => (of(moved(k, H)) - of(moved(k, -H))) / (2 * H));
    let square = 0;
    for (let i = 0; i < g.length; i++) for (let j = 0; j < g.length; j++) square += g[i] * g[j] * (own ? own[i][j] : spread[i][j] * weighed);
    return { value, error: Math.sqrt(Math.max(0, square)) };
  };
  const errors = Object.fromEntries(parts.map((k) => [k, moving.includes(k) ? derive((v) => v[k]!).error : 0])) as Values;
  return { circuit, values, errors, miss: Math.sqrt(sum / free), sum, off, waves: Math.max(likeness(off.re), likeness(off.im)), derive, weights, z };
}

/** The inverse of a matrix that is the same across its diagonal, or null where the readings don\u2019t fix all values. */
function inverse(a: number[][]): number[][] | null {
  const n = a.length;
  // on one scale, so that a value in farads and one in ohms can be compared
  const d = a.map((row, i) => 1 / Math.sqrt(row[i] || 1));
  const m = a.map((row, i) => [...row.map((v, j) => v * d[i] * d[j]), ...row.map((_, j) => Number(i === j))]);
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[best][c])) best = r;
    if (!(Math.abs(m[best][c]) > 1e-11)) return null;
    [m[c], m[best]] = [m[best], m[c]];
    const by = m[c][c];
    for (let k = 0; k < 2 * n; k++) m[c][k] /= by;
    for (let r = 0; r < n; r++) {
      if (r === c || m[r][c] === 0) continue;
      const f = m[r][c];
      for (let k = 0; k < 2 * n; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => row.slice(n).map((v, j) => v * d[i] * d[j]));
}

/* ---------- what follows from the values ---------- */

/** The time of an arc in s, (RQ)^(1/n). Its top lies at 1/(2\u03c0\u03c4). */
export function timeOf(v: Values, k: 1 | 2): number | undefined {
  const [R, Q, n] = [v[`R${k}`], v[`Q${k}`], v[`n${k}`] ?? 1];
  return R === undefined || Q === undefined ? undefined : (R * Q) ** (1 / n);
}

/** The capacitance of a constant phase element, if its times are spread through the thickness of a layer (Hsu and Mansfeld): that at the top of the arc. */
export const throughLayer = (v: Values, k: 1 | 2): number => timeOf(v, k)! / v[`R${k}`]!;

/** The same, if they are spread across the surface of the electrode (Brug and others). `before` is the resistance in series. */
export const acrossSurface = (v: Values, k: 1 | 2, before: number): number => {
  const n = v[`n${k}`] ?? 1;
  return v[`Q${k}`]! ** (1 / n) * (1 / before + 1 / v[`R${k}`]!) ** ((n - 1) / n);
};

/** Does the voltage run ahead at the highest frequencies, as cables make it, and by more than noise does? */
export function hasCable(z: Impedance): boolean {
  let [n, by] = [0, 0];
  for (; n < z.f.length && z.im[n] > 0; n++) by += z.im[n] / Math.hypot(z.re[n], z.im[n]);
  return n >= 2 && by > 0.02;
}

/** Neighbouring differences that are alike by more than this go in waves. */
const WAVES = 0.5;

/**
 * Is the inductance of the cables needed? They can show in the fit where no reading runs ahead: a circuit misses in waves
 * without it, by more than `noise`, and by less than half as much with it.
 */
export function needsCable(z: Impedance, circuit: Circuit, noise: number, weights: Weights = "size"): boolean {
  if (hasCable(z)) return true;
  const bare = fitCircuit(z, { ...circuit, cable: false }, weights);
  if (!bare || bare.waves < WAVES || bare.miss < ALIKE * Math.max(noise, EXACT)) return false;
  const more = fitCircuit(z, { ...circuit, cable: true }, weights);
  return more !== null && more.miss < 0.5 * bare.miss && more.errors.L! < 0.5 * more.values.L!;
}

/* ---------- which circuits fit ---------- */

/** The circuits that are tried, from the simplest on. */
const TRIED: [Layout, boolean, Diffusion][] = [
  ["line", true, "none"], ["line", true, "deep"], ["line", true, "closed"], ["one", false, "none"], ["one", true, "none"], ["one", true, "deep"], ["one", true, "open"], ["one", true, "closed"], ["two", true, "none"], ["coat", true, "none"], ["two", true, "deep"],
];
/** Fits whose misses differ by less than this factor are equally good: the errors of an instrument aren\u2019t known any better. */
const ALIKE = 1.3;
/** No instrument is right to better than this share, so a fit needn\u2019t come nearer. */
const EXACT = 0.002;

export interface Compared {
  fits: CircuitFit[];
  /** The least that any of these fits, or the check of Kramers and Kronig, leaves. */
  floor: number;
  /** Does a circuit come down to what the check leaves, which is how far the readings scatter? */
  reached: boolean;
  /** Fits that miss by no more than this are equally good. */
  alike: number;
  /** Those that come down to the least, the simplest first. */
  good: CircuitFit[];
  /** The simplest of the good ones, or else the nearest. */
  best: CircuitFit;
}

const compared = new WeakMap<Impedance, Map<string, Compared | null>>();

/** Try the usual circuits. `noise` is what the check of Kramers and Kronig leaves, as a share of the impedance. */
export function compareCircuits(z: Impedance, noise: number, weights: Weights = "size", cable = hasCable(z)): Compared | null {
  const known = compared.get(z) ?? new Map<string, Compared | null>();
  compared.set(z, known);
  const key = `${weights} ${cable} ${noise}`;
  if (known.has(key)) return known.get(key)!;
  const fits = TRIED.flatMap(([layout, cpe, diffusion]) => fitCircuit(z, { layout, cpe, diffusion, cable }, weights) ?? []);
  let out: Compared | null = null;
  if (fits.length) {
    const least = Math.min(...fits.map((f) => f.miss));
    const floor = Math.max(least, EXACT, Math.min(noise, 0.05));
    const alike = ALIKE * floor;
    const good = fits.filter((f) => f.miss <= alike && isSound(f)).sort((a, b) => partsOf(a.circuit).length - partsOf(b.circuit).length || a.miss - b.miss);
    const nearest = fits.reduce((a, b) => (b.miss < a.miss && (isSound(b) || !isSound(a)) ? b : a));
    out = { fits, floor, reached: floor <= ALIKE * Math.max(EXACT, noise), alike, good, best: good[0] ?? nearest };
  }
  known.set(key, out);
  return out;
}

/**
 * The resistance in series can be too small to see beside everything else. This is what it is below then, and null if the
 * readings fix it or if it may be large.
 */
export function unseenSeries(f: CircuitFit): number | null {
  const [v, e] = [f.values.R0, f.errors.R0];
  if (v === undefined || e === undefined || (v > 0 && e < 0.5 * v)) return null;
  const least = f.z.re.reduce((m, r, i) => Math.min(m, Math.hypot(r, f.z.im[i])), Infinity);
  const below = Math.max(v + 2 * e, 2 * f.miss * least);
  return below < 0.1 * least ? below : null;
}

/** Do the readings fix every value of this fit at least roughly? One that is too small to see does no harm. */
export const isSound = (f: CircuitFit): boolean => partsOf(f.circuit).every((k) => k === "L" || (f.values[k]! > 0 && f.errors[k]! < f.values[k]!) || (k === "R0" && unseenSeries(f) !== null));

/** The same circuit, whatever stands in the place of a capacitor. */
export const sameCircuit = (a: Circuit, b: Circuit): boolean => a.layout === b.layout && a.cpe === b.cpe && a.diffusion === b.diffusion && a.cable === b.cable;
