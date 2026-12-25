import type { Fitted } from "./curve";
import { phases, slope, straight, work, type Node, type Values } from "./expression";
import { likeness } from "./leastsq";
import { sizesIn } from "./ownsizes";
import { t95 } from "./stats";

/*
 * Fitting a formula that somebody typed, of which nothing is known beforehand. Values that the formula is a straight
 * line in follow from the others. The others are tried at many places that their part in the formula allows, and the best
 * of these are followed down (D. W. Marquardt, J. Soc. Ind. Appl. Math. 1963, 11, 431).
 */

/** How uncertain a reading is: all the same, in proportion to the value, or as counts are. */
export type Weigh = "even" | "share" | "counts";

export interface OwnInput {
  x: Float64Array;
  y: Float64Array;
  body: Node;
  variable: string;
  /** The values in the formula, in the order in which they turn up. */
  names: string[];
  /** Where the search starts for some of them, as the user typed it. */
  start?: Record<string, number>;
  /** Those that stay as they are. */
  held?: Record<string, number>;
  /** What came out for a sample like this one. */
  near?: Record<string, number>;
  weigh?: Weigh;
  /** Neighbouring readings of a trace can miss alike, which makes errors larger than they look. */
  trace?: boolean;
}

export interface OwnFit {
  /** The readings that were used, in the order of x. */
  x: Float64Array;
  y: Float64Array;
  /** Readings for which the formula has no value, such as ln(x) at zero. */
  left: number;
  /** The names that were fitted, and what they came to. */
  names: string[];
  found: Record<string, Fitted>;
  /** All values, those that were held included. */
  values: Record<string, number>;
  /** The sum of the squared differences in units of the uncertainties, and the readings beyond the values fitted. */
  sum: number;
  dof: number;
  /** The usual distance of a reading: in the unit of y, as a share of it, or in units of the root of the counts. */
  sd: number;
  r2: number;
  fit: Float64Array;
  /** What is left, in standard deviations. */
  residuals: Float64Array;
  /** How alike neighbouring ones are, and by how much that widens the errors. */
  alike: number;
  wider: number;
  /** Values that can't be told apart: changing one is undone by the others. */
  loose: string[][];
  /** The two that vary together most. */
  pair?: { a: string; b: string; r: number };
  /** Another set of values that fits nearly as well, or just as well. */
  other?: { values: Record<string, number>; even: boolean };
  /** Where the typed start values lead was worse than this by so many times, in the sum of the squares. */
  missed?: number;
  /** How many places the search began at, and how many of those that were followed led here. */
  tried: number;
  followed: number;
  agreed: number;
  /** Whether ranges are where the misfit has risen too far, or the errors times Student's t. */
  exact: boolean;
  at(x: Float64Array): Float64Array;
}

/* ---------- linear algebra ---------- */

/** What is needed to take a step from a place: singular values of the slopes, each scaled to length 1. */
interface Turned {
  /** Lengths of the slopes. */
  d: number[];
  s: number[];
  /** By column. */
  v: number[][];
  /** The misfit along each direction. */
  g: number[];
}

/** Slopes and misfit brought into the directions that change the fit independently. The columns are used up. */
function turn(columns: Float64Array[], r: Float64Array): Turned {
  const [n, m] = [r.length, columns.length];
  const d = columns.map((c) => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += c[i] * c[i];
    const size = Math.sqrt(sum);
    if (size > 0 && Number.isFinite(size)) for (let i = 0; i < n; i++) c[i] /= size;
    else c.fill(0);
    return size > 0 && Number.isFinite(size) ? size : 0;
  });
  // Householder's reflections leave a triangle
  const q = Float64Array.from(r);
  const top: number[][] = columns.map(() => new Array<number>(m).fill(0));
  for (let k = 0; k < Math.min(m, n); k++) {
    const c = columns[k];
    let size = 0;
    for (let i = k; i < n; i++) size += c[i] * c[i];
    size = Math.sqrt(size);
    if (size === 0) {
      // nothing to turn, but this row of the triangle still belongs to the columns after it
      for (let j = k + 1; j < m; j++) top[j][k] = columns[j][k];
      continue;
    }
    const head = c[k] > 0 ? -size : size;
    const first = c[k] - head;
    c[k] = first;
    const by = -1 / (head * first);
    const reflect = (t: Float64Array) => {
      let along = 0;
      for (let i = k; i < n; i++) along += c[i] * t[i];
      along *= by;
      for (let i = k; i < n; i++) t[i] -= along * c[i];
    };
    for (let j = k + 1; j < m; j++) reflect(columns[j]);
    reflect(q);
    top[k][k] = head;
    for (let j = k + 1; j < m; j++) top[j][k] = columns[j][k];
  }
  // and Jacobi's rotations turn its columns at right angles to each other
  const v = columns.map((_, j) => columns.map((_, i) => Number(i === j)));
  for (let sweep = 0; sweep < 40; sweep++) {
    let turned = false;
    for (let a = 0; a < m; a++) {
      for (let b = a + 1; b < m; b++) {
        let [aa, bb, ab] = [0, 0, 0];
        for (let i = 0; i < m; i++) {
          aa += top[a][i] * top[a][i];
          bb += top[b][i] * top[b][i];
          ab += top[a][i] * top[b][i];
        }
        if (Math.abs(ab) <= 1e-15 * Math.sqrt(aa * bb) || ab === 0) continue;
        turned = true;
        const z = (bb - aa) / (2 * ab);
        const t = (z >= 0 ? 1 : -1) / (Math.abs(z) + Math.sqrt(1 + z * z));
        const cos = 1 / Math.sqrt(1 + t * t);
        const sin = cos * t;
        for (const w of [top, v]) {
          for (let i = 0; i < m; i++) {
            const [p, o] = [w[a][i], w[b][i]];
            w[a][i] = cos * p - sin * o;
            w[b][i] = sin * p + cos * o;
          }
        }
      }
    }
    if (!turned) break;
  }
  const s = top.map((c) => Math.hypot(...c));
  const g = top.map((c, k) => (s[k] > 0 ? c.reduce((t, w, i) => t + w * (i < n ? q[i] : 0), 0) / s[k] : 0));
  return { d, s, v, g };
}

/** Directions along which nothing changes, beside the one along which most does. */
const FLAT = 1e-10;

/** The step that takes off most of the misfit, held back by the damping. */
function stepOf(t: Turned, damping: number, flat = 1e-14): number[] {
  const most = Math.max(...t.s);
  return t.d.map((d, i) => (d ? t.s.reduce((sum, s, k) => (s > flat * most ? sum + (t.v[k][i] * s * t.g[k]) / (s * s + damping) : sum), 0) / d : 0));
}

/* ---------- the search ---------- */

/** Some readings, how much each counts, and what is held. */
interface Problem {
  x: Float64Array;
  y: Float64Array;
  /** One over the uncertainty of each. */
  w: Float64Array;
  names: string[];
  body: Node;
  slopes: Node[];
  fixed: Values;
}

interface Place {
  p: number[];
  sum: number;
  off: Float64Array;
}

const full = (v: number | Float64Array, n: number): Float64Array => (typeof v === "number" ? new Float64Array(n).fill(v) : v);
const valuesAt = (q: Problem, p: number[]): Values => ({ ...q.fixed, ...Object.fromEntries(q.names.map((name, i) => [name, p[i]])) });

function at(q: Problem, p: number[]): Place {
  const f = full(work([q.body], valuesAt(q, p))[0], q.y.length);
  const off = new Float64Array(q.y.length);
  let sum = 0;
  for (let i = 0; i < off.length; i++) {
    off[i] = (q.y[i] - f[i]) * q.w[i];
    sum += off[i] * off[i];
  }
  return { p, sum: Number.isFinite(sum) ? sum : Infinity, off };
}

function slopesAt(q: Problem, p: number[]): Float64Array[] {
  const n = q.y.length;
  return work(q.slopes, valuesAt(q, p)).map((v, i) => {
    let c = full(v, n);
    // x^n is flat at x = 0 for most n, but the rule for its slope has no value there
    if (c.some((s) => !Number.isFinite(s))) {
      const by = 1e-6 * (Math.abs(p[i]) || 1);
      const [up, down] = [by, -by].map((d) => full(work([q.body], valuesAt(q, p.map((o, k) => (k === i ? o + d : o))))[0], n));
      c = c.map((s, k) => (Number.isFinite(s) ? s : Number.isFinite(up[k] - down[k]) ? (up[k] - down[k]) / (2 * by) : 0));
    }
    const out = new Float64Array(n);
    for (let k = 0; k < n; k++) out[k] = c[k] * q.w[k];
    return out;
  });
}

/** Marquardt's search, until nothing more is gained. */
function descend(q: Problem, from: number[], rounds: number, least = 1e-14): Place {
  let now = at(q, from);
  if (!Number.isFinite(now.sum) || !from.length) return now;
  let damping = 1e-3;
  let still = 0;
  for (let round = 0; round < rounds && still < 3; round++) {
    const t = turn(slopesAt(q, now.p), now.off);
    let moved = false;
    for (let tries = 0; tries < 24; tries++) {
      const by = stepOf(t, damping);
      const next = at(q, now.p.map((v, i) => v + by[i]));
      const tiny = by.every((v, i) => Math.abs(v) <= 1e-13 * Math.abs(now.p[i]));
      if (next.sum < now.sum) {
        still = now.sum - next.sum < least * now.sum || tiny ? still + 1 : 0;
        now = next;
        damping = Math.max(damping / 9, 1e-16);
        moved = true;
        break;
      }
      if (tiny) break;
      damping = Math.min(damping * 5, 1e14);
    }
    if (!moved) break;
  }
  return now;
}

/** A random number from 0 to 1 that is the same every time (mulberry32). */
function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** So many of the readings, more of them where the curve moves. */
function thinned(x: Float64Array, y: Float64Array, most: number): number[] {
  const n = x.length;
  if (n <= most) return [...x.keys()];
  const [across, up] = [x[n - 1] - x[0], y.reduce((s, v, i) => (i ? s + Math.abs(v - y[i - 1]) : 0), 0)];
  const out: number[] = [];
  let along = 0;
  for (let i = 0; i < n; i++) {
    if (i) along += 0.7 * ((x[i] - x[i - 1]) / (across || 1)) + 0.3 * (Math.abs(y[i] - y[i - 1]) / (up || 1));
    if (along * (most - 1) >= out.length - 1e-9 || i === n - 1) out.push(i);
  }
  return out;
}

/** Where a curve stands out from its middle value, so that a random number from 0 to 1 becomes such a place. */
function standing(x: Float64Array, y: Float64Array): (u: number) => number {
  const middle = [...y].sort((a, b) => a - b)[y.length >> 1];
  const sums: number[] = [];
  let sum = 0;
  for (const v of y) sums.push((sum += (v - middle) ** 2));
  return (u) => (sum > 0 ? x[sums.findIndex((s) => s >= u * sum)] : x[Math.floor(u * (x.length - 1))]);
}

const MOST_POINTS = 160;
/** Values that aren't known to be places or powers are tried over so many powers of e to either side. */
const REACH = { size: 2.3, power: 0.8 };

interface Beginning {
  p: number[];
  sum: number;
}

/** Places to begin at, the best first, with the values that follow from the others filled in. `mix` makes new ones out of good ones. */
function beginnings(q: Problem, typed: Record<string, number>): { all: Beginning[]; mix(parents: Beginning[]): Beginning[]; turned(p: number[]): Beginning[] } {
  const open = q.names.filter((name) => !(name in typed));
  const line = straight(q.body, open);
  const shape = open.filter((name) => !line.includes(name));
  const nodes = [q.body, ...line.map((name) => q.slopes[q.names.indexOf(name)])];
  const n = q.y.length;
  const placed = line.length ? Object.fromEntries(line.map((name) => [name, 0])) : {};
  /** The best that can be done with these shapes. */
  const best = (values: Record<string, number>): Beginning | null => {
    const [base, ...columns] = work(nodes, { ...q.fixed, ...typed, ...values, ...placed }).map((v) => full(v, n));
    const r = new Float64Array(n);
    for (let i = 0; i < n; i++) r[i] = (q.y[i] - base[i]) * q.w[i];
    const all: Record<string, number> = { ...typed, ...values };
    if (line.length) {
      const by = stepOf(turn(columns.map((c) => {
        const out = new Float64Array(n);
        for (let i = 0; i < n; i++) out[i] = c[i] * q.w[i];
        return out;
      }), r), 0, 1e-7);
      line.forEach((name, i) => (all[name] = by[i]));
    }
    const p = q.names.map((name) => all[name]);
    const { sum } = at(q, p);
    return Number.isFinite(sum) ? { p, sum } : null;
  };
  if (!shape.length) return { all: [best({})].filter((v) => v !== null), mix: () => [], turned: () => [] };

  const some = q.x.map(Math.abs).filter((v) => v > 0);
  const usual = Math.exp(some.reduce((s, v) => s + Math.log(v), 0) / Math.max(1, some.length));
  const [lo, hi] = [q.x[0], q.x[n - 1]];
  const span = hi - lo || Math.abs(hi) || 1;
  const tall = q.y.reduce((s, v) => Math.max(s, Math.abs(v)), 0) || 1;
  const { size, place, power } = sizesIn(q.body, String(Object.keys(q.fixed)[0]), q.names, { usual, span }, tall);
  const stand = standing(q.x, q.y);
  const next = dice(20261225);
  const count = shape.length === 1 ? 200 : shape.length === 2 ? 700 : 1500;
  // a Latin square: every value goes through its whole range evenly, whatever the others do
  const rows = shape.map(() => {
    const order = Array.from({ length: count }, (_, i) => i);
    for (let i = count - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order.map((v) => (v + next()) / count);
  });
  /** A value for this name, for a number from 0 to 1. */
  const pick = (name: string, u: number): number => {
    const side = place.get(name);
    const kind = side === undefined ? 1 : next();
    if (side !== undefined && kind < 0.75) {
      // a place on the axis, more often where something happens, and now and then beside it
      return side * (kind < 0.35 ? stand(u) : kind < 0.6 ? lo + span * u : lo + span * (3 * u - 1));
    }
    const wide = power.has(name) ? REACH.power : REACH.size;
    // the bell curve of Tukey's lambda, which needs no logarithm
    const bell = 4.91 * (u ** 0.14 - (1 - u) ** 0.14);
    return (next() < (power.has(name) ? 0.1 : 0.2) ? -1 : 1) * Math.exp((size.get(name) ?? 0) + wide * bell);
  };
  const sorted = (list: (Beginning | null)[]) => list.filter((v) => v !== null).sort((a, b) => a.sum - b.sum);
  const all = sorted(Array.from({ length: count }, (_, i) => best(Object.fromEntries(shape.map((name, k) => [name, pick(name, rows[k][i])])))));
  return {
    all,
    /** The same values with their signs the other way, for those that are below zero without being a place. */
    turned(p) {
      const of = (name: string) => p[q.names.indexOf(name)];
      const low = shape.filter((name) => !place.has(name) && of(name) < 0);
      return sorted([...low.map((name) => [name]), ...(low.length > 1 ? [low] : [])].map((some) => best(Object.fromEntries(shape.map((name) => [name, some.includes(name) ? -of(name) : of(name)])))));
    },
    mix(parents) {
      const from = shape.map((name) => q.names.indexOf(name));
      return sorted(Array.from({ length: 500 }, () => {
        const parent = parents[Math.floor(next() * parents.length)];
        const fresh = Math.floor(next() * shape.length);
        return best(Object.fromEntries(shape.map((name, k) => [name, k === fresh || next() < 0.35 ? pick(name, next()) : parent.p[from[k]]])));
      }));
    },
  };
}

/** Values that belong to parts of the same kind, such as t1 and t2, put in the order of their size where that changes nothing. */
function ordered(q: Problem, now: Place, keep: ReadonlySet<string>): Place {
  const of = new Map<string, Map<string, number>>();
  q.names.forEach((name, i) => {
    const m = /^(.*?)_?(\d+)$/.exec(name);
    if (m) of.set(m[2], (of.get(m[2]) ?? new Map()).set(m[1], i));
  });
  const groups = [...of.values()];
  const line = new Set(straight(q.body, q.names));
  const same = (a: number, b: number) => Number.isFinite(a) && Math.abs(a - b) <= 1e-9 * b + 1e-300;
  let p = now.p;
  for (let round = 0; round < groups.length; round++) {
    for (let k = 1; k < groups.length; k++) {
      const [a, b] = [groups[k - 1], groups[k]];
      if (a.size !== b.size || [...a.keys()].some((s) => !b.has(s))) continue;
      const stem = [...a.keys()].find((s) => !line.has(q.names[a.get(s)!])) ?? [...a.keys()][0];
      if (!(p[a.get(stem)!] > p[b.get(stem)!]) || [...a.values(), ...b.values()].some((i) => keep.has(q.names[i]))) continue;
      const next = [...p];
      for (const [s, i] of a) [next[i], next[b.get(s)!]] = [p[b.get(s)!], p[i]];
      if (same(at(q, next).sum, now.sum)) p = next;
    }
  }
  // a whole turn, or half of one with the sign of what is in front
  for (const name of phases(q.body)) {
    const i = q.names.indexOf(name);
    if (i < 0 || keep.has(name)) continue;
    const within = (v: number) => v - 2 * Math.PI * Math.round(v / (2 * Math.PI));
    const next = p.map((v, k) => (k === i ? within(v) : v));
    if (same(at(q, next).sum, now.sum)) p = next;
    q.names.forEach((other, j) => {
      if (!line.has(other) || !(p[j] < 0) || keep.has(other)) return;
      const half = p.map((v, k) => (k === i ? within(v + Math.PI) : k === j ? -v : v));
      if (same(at(q, half).sum, now.sum)) p = half;
    });
  }
  return p === now.p ? now : at(q, p);
}

/** A width that only turns up squared can come out below zero. It gets the sign of the one in `like`, or none. */
function signed(q: Problem, now: Place, keep: ReadonlySet<string>, like?: number[]): Place {
  let { p } = now;
  now.p.forEach((v, i) => {
    if (!(v * (like?.[i] || 1) < 0) || keep.has(q.names[i])) return;
    const next = p.map((o, k) => (k === i ? -o : o));
    if (Math.abs(at(q, next).sum - now.sum) <= 1e-9 * now.sum + 1e-300) p = next;
  });
  return p === now.p ? now : at(q, p);
}

/** One over the uncertainty of each reading, from the curve itself. Taken from the readings, low ones would count too much. */
function weights(kind: Weigh, f: ArrayLike<number>, top: number): Float64Array {
  if (kind === "even") return new Float64Array(f.length).fill(1);
  return Float64Array.from(f, (v) => (kind === "share" ? 1 / Math.max(Math.abs(v), 1e-3 * top) : 1 / Math.sqrt(Math.max(v, 0.25))));
}

/** Fit a formula to readings, or say why it can't be. */
export function fitOwn(o: OwnInput): OwnFit | string {
  const held = Object.fromEntries(Object.entries(o.held ?? {}).filter(([k, v]) => o.names.includes(k) && Number.isFinite(v)));
  const names = o.names.filter((name) => !(name in held));
  const typed = Object.fromEntries(Object.entries(o.start ?? {}).filter(([k, v]) => names.includes(k) && Number.isFinite(v)));
  const weigh = o.weigh ?? "even";
  const slopes = names.map((name) => slope(o.body, name));
  const make = (x: Float64Array, y: Float64Array, w: Float64Array, free = names, fixed: Record<string, number> = held): Problem => ({ x, y, w, names: free, body: o.body, slopes: free === names ? slopes : free.map((name) => slopes[names.indexOf(name)]), fixed: { [o.variable]: x, ...fixed } });

  let [x, y] = [o.x, o.y];
  if (weigh === "share" && y.some((v) => v < 0) && y.some((v) => v > 0)) return "Uncertainties in percent need values that are all above zero. Choose the same uncertainty for all.";
  const tall = y.reduce((s, v) => Math.max(s, Math.abs(v)), 0);
  if (!tall) return "The values are all zero, so there is nothing to fit.";
  // their squares have to be numbers too
  if (tall > 1e100 || tall < 1e-100) return `The values are too ${tall > 1 ? "large" : "small"} to be fitted. Use another unit.`;
  const few = () => (names.length ? `There ${x.length === 1 ? "is one reading" : `are ${x.length} readings`} for ${names.length === 1 ? "one value" : `${names.length} values`}. A fit needs more readings than values.` : "There are no readings here.");
  if (x.length <= names.length) return few();
  const rough = (y: Float64Array) => weights(weigh, y, tall);

  // a formula can have no value at some places whatever its numbers are, such as ln(x) at zero
  const start = (px: Float64Array, py: Float64Array) => {
    const keep = thinned(px, py, MOST_POINTS);
    const [sx, sy] = [Float64Array.from(keep, (i) => px[i]), Float64Array.from(keep, (i) => py[i])];
    const q = make(sx, sy, rough(sy));
    return { q, ...beginnings(q, typed) };
  };
  let first = start(x, y);
  let left = 0;
  if (!first.all.length) {
    const next = dice(7);
    const good = new Uint8Array(x.length);
    for (let i = 0; i < 40; i++) {
      const f = full(work([o.body], { [o.variable]: x, ...held, ...Object.fromEntries(names.map((name) => [name, typed[name] ?? Math.exp(4 * next() - 2)])) })[0], x.length);
      f.forEach((v, k) => Number.isFinite(v) && (good[k] = 1));
    }
    const keep = [...x.keys()].filter((i) => good[i]);
    if (keep.length < x.length && keep.length > names.length) {
      left = x.length - keep.length;
      [x, y] = [Float64Array.from(keep, (i) => x[i]), Float64Array.from(keep, (i) => y[i])];
      first = start(x, y);
    }
    if (!first.all.length) return Object.keys(typed).length ? "The formula has no value with these start values. Change them, or clear the boxes." : "No values were found for which this formula can be worked out at all of these readings. Type start values, or fit only a part.";
  }

  const n = x.length;
  let q = make(x, y, rough(y));
  const dof = n - names.length;

  /** The best places to begin at, unless one is just beside another. */
  const chosen = (all: Beginning[], most: number): Beginning[] => {
    const out = all.slice(0, 1);
    for (const b of all) {
      if (out.length >= most) break;
      if (out.every((c) => c.p.some((v, i) => Math.abs(v - b.p[i]) > 0.15 * Math.max(Math.abs(v), Math.abs(b.p[i]))))) out.push(b);
    }
    return out;
  };
  /** Follow all of them a little, and those that do best further. */
  const follow = (from: Beginning[]): Place[] => {
    let ends: Place[] = from.map((b) => at(first.q, b.p));
    for (const [rounds, keep] of [[8, 14], [20, 8], [60, 8]]) ends = ends.map((e) => descend(first.q, e.p, rounds, 1e-9)).filter((e) => Number.isFinite(e.sum)).sort((a, b) => a.sum - b.sum).slice(0, keep);
    return ends;
  };
  const near = o.near && names.every((name) => Number.isFinite(o.near![name])) ? names.map((name) => typed[name] ?? o.near![name]) : undefined;
  const begun = names.length < 3 ? 8 : names.length < 5 ? 20 : 40;
  let ends = follow([...chosen(first.all, begun), ...(near ? [{ p: near, sum: 0 }] : [])]);
  let tried = first.all.length;
  const agree = () => ends.filter((e) => e.sum <= ends[0].sum * (1 + 1e-4) + 1e-12 * tall * tall).length;
  // where hardly two of them end at the same place, parts of the good ones are put together anew
  for (let wave = 0; wave < 3 && ends.length > 1 && agree() < 3; wave++) {
    const mixed = first.mix(ends);
    if (!mixed.length) break;
    tried += mixed.length;
    ends = [...ends, ...follow(chosen(mixed, begun))].sort((a, b) => a.sum - b.sum).slice(0, 8);
  }
  if (!ends.length) return "This formula can\u2019t be fitted to these readings.";

  /** Sums of squares that differ by no more than rounding. */
  const nothing = n * (1e-13 * tall * Math.max(...q.w)) ** 2;
  const equal = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(a, b) + nothing;
  /** How far a curve goes up and down altogether, between the readings too. */
  const grid = Float64Array.from({ length: 1001 }, (_, i) => x[0] + ((x[n - 1] - x[0]) * i) / 1000);
  const travel = (p: number[]): number => {
    const v = full(work([o.body], { ...valuesAt(q, p), [o.variable]: grid })[0], grid.length);
    const sum = v.reduce((t, c, i) => (i ? t + Math.abs(c - v[i - 1]) : 0), 0);
    return Number.isFinite(sum) ? sum : Infinity;
  };
  const alikeCurve = (a: number[], b: number[]) => {
    const [ta, tb] = [travel(a), travel(b)];
    return ta === tb || Math.abs(ta - tb) <= 0.01 * Math.max(ta, tb);
  };

  // the best few go on with all readings
  const apart: Place[] = [];
  for (const e of ends) if (apart.length < 5 && apart.every((c) => !equal(c.sum, e.sum) || !alikeCurve(c.p, e.p))) apart.push(e);
  const done = apart.map((e, i) => ({ ...descend(q, e.p, i ? 100 : 600, i ? 1e-10 : 1e-14), from: e })).filter((e) => Number.isFinite(e.sum)).sort((a, b) => a.sum - b.sum);
  if (!done.length) return "This formula can\u2019t be fitted to these readings.";
  // a time, a width or a power below zero is seldom what was meant
  const low = (p: number[]) => p.filter((v) => v < 0).length;
  // evenly spaced readings fit a fast oscillation just as well as a slow one, and the calmest curve goes first
  const evens = done.filter((e) => equal(e.sum, done[0].sum)).map((e) => ({ e, low: low(e.p), far: travel(e.p) })).sort((a, b) => (Math.abs(a.far - b.far) > 0.01 * Math.max(a.far, b.far) ? a.far - b.far : a.low - b.low));
  let best = descend(q, evens[0].e.p, 600);
  /** A sum of squares above this can be ruled out 95 times in 100. */
  const limitOf = (sum: number) => sum * (1 + t95(Math.max(1, dof)) ** 2 / Math.max(1, dof));
  let rival: Place | undefined;
  const upright = first.turned(best.p).map((b) => descend(q, b.p, 200)).filter((e) => e.sum <= limitOf(best.sum) && low(e.p) < low(best.p)).sort((a, b) => a.sum - b.sum)[0];
  if (upright) {
    if (!equal(upright.sum, best.sum)) rival = best;
    best = descend(q, upright.p, 600);
  }
  const touched = new Set(Object.keys(typed));
  // the same numbers under the same names as for the other samples
  const same = near && best.sum > 0 ? descend(q, near, 200) : undefined;
  best = same && same.sum <= best.sum * (1 + 1e-7) ? signed(q, same, touched, near) : signed(q, ordered(q, best, touched), touched);

  // uncertainties that depend on the curve are settled together with it
  if (weigh !== "even") {
    for (let round = 0; round < 30; round++) {
      const f = full(work([o.body], valuesAt(q, best.p))[0], n);
      q = make(x, y, weights(weigh, f, tall));
      const was = best.p;
      best = descend(q, was, 100);
      if (best.p.every((v, i) => Math.abs(v - was[i]) <= 1e-9 * Math.max(Math.abs(v), 1e-300))) break;
    }
  }
  best = at(q, best.p);
  const f = full(work([o.body], valuesAt(q, best.p))[0], n);
  const { sum } = best;

  const t = turn(slopesAt(q, best.p), best.off);
  const most = Math.max(...t.s, 0);
  const flat = t.s.map((s) => !(s > FLAT * most));
  const usual = dof > 0 ? Math.sqrt(sum / dof) : 0;
  // rounding in the computer isn't scatter
  const exactly = Math.sqrt(sum / n) <= 1e-13 * tall * Math.max(...q.w);
  const alike = o.trace && !exactly ? likeness(best.off) : 0;
  const wider = Math.sqrt((1 + alike) / (1 - alike));
  const errors = names.map((_, i) => {
    if (!t.d[i]) return Infinity;
    let v = 0;
    for (let k = 0; k < names.length; k++) {
      if (!flat[k]) v += (t.v[k][i] / t.s[k]) ** 2;
      else if (Math.abs(t.v[k][i]) > 1e-4) return Infinity;
    }
    return (Math.sqrt(v) / t.d[i]) * usual * wider;
  });
  const loose = [
    ...names.flatMap((name, i) => (t.d[i] ? [] : [[name]])),
    ...t.v.flatMap((v, k) => {
      const of = names.filter((_, i) => t.d[i] && Math.abs(v[i]) > 0.05);
      return flat[k] && of.length > 1 ? [of] : [];
    }),
  ];
  let pair: OwnFit["pair"];
  if (!loose.length) {
    const cover = (i: number, j: number) => t.s.reduce((c, s, k) => c + (t.v[k][i] * t.v[k][j]) / (s * s), 0);
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        const r = cover(i, j) / Math.sqrt(cover(i, i) * cover(j, j));
        if (Number.isFinite(r) && Math.abs(r) > Math.abs(pair?.r ?? 0)) pair = { a: names[i], b: names[j], r };
      }
    }
  }

  /* ranges */
  const by = dof > 0 ? t95(dof) : 0;
  const limit = sum * (1 + (by * wider) ** 2 / Math.max(1, dof));
  const exact = !exactly && dof > 0 && n * names.length <= 2500;
  const range = (i: number): [number, number] => {
    const [v, e] = [best.p[i], errors[i]];
    if (exactly) return [v, v];
    if (!Number.isFinite(e)) return [-Infinity, Infinity];
    if (!exact) return [v - by * e, v + by * e];
    return [-1, 1].map((side) => {
      const free = names.filter((_, k) => k !== i);
      const rise = Math.sqrt(limit - sum);
      // the others are looked for from where they were at the last value that is still allowed
      let from = best.p.filter((_, k) => k !== i);
      const beyond = (far: number): { f: number; p: number[] } => {
        const r = descend(make(x, y, q.w, free, { ...held, [names[i]]: v + side * far }), from, 25, 1e-7);
        return { f: (Math.sqrt(Math.max(0, r.sum - sum)) || 0) - rise, p: r.p };
      };
      // the root of the rise is nearly a straight line, so a secant finds the end fast
      let [a, fa] = [0, -rise];
      let b = by * e;
      let out = beyond(b);
      for (let grow = 0; out.f < 0; grow++) {
        if (grow > 14) return side * Infinity;
        [a, fa, from] = [b, out.f, out.p];
        b *= grow < 2 ? 1.5 : 3;
        out = beyond(b);
      }
      let fb = out.f;
      for (let k = 0; k < 24 && b - a > 1e-4 * b; k++) {
        // far outside it isn't straight at all
        const c = fb < 3 * rise ? Math.min(Math.max(a - (fa * (b - a)) / (fb - fa), a + 0.02 * (b - a)), b - 0.02 * (b - a)) : (a + b) / 2;
        out = beyond(c);
        if (Math.abs(out.f) < 1e-3 * rise) return v + side * c;
        if (out.f < 0) [a, fa, from] = [c, out.f, out.p];
        else [b, fb] = [c, out.f];
      }
      return v + (side * (a + b)) / 2;
    }) as [number, number];
  };
  const found = Object.fromEntries(names.map((name, i): [string, Fitted] => [name, { value: best.p[i], error: exactly && Number.isFinite(errors[i]) ? 0 : errors[i], range: range(i) }]));

  // another set of values that can't be ruled out
  rival ??= done.find((d) => d.sum <= limitOf(sum) && (equal(d.sum, sum) ? !alikeCurve(d.p, best.p) : d.sum > sum));
  if (weigh !== "even" || !rival?.p.some((v, i) => Math.abs(v - best.p[i]) > 4 * errors[i])) rival = undefined;
  let missed: number | undefined;
  if (Object.keys(typed).length) {
    const free = fitOwn({ ...o, x, y, start: undefined, near: undefined });
    if (typeof free !== "string" && free.sum < sum * (1 - 1e-3)) missed = sum / Math.max(free.sum, 1e-300);
  }

  const mean = y.reduce((s, v) => s + v, 0) / n;
  let [rest, all] = [0, 0];
  for (let i = 0; i < n; i++) {
    rest += (y[i] - f[i]) ** 2;
    all += (y[i] - mean) ** 2;
  }
  const values = { ...held, ...Object.fromEntries(names.map((name, i) => [name, best.p[i]])) };
  const { from } = evens[0].e;
  const agreed = ends.filter((e) => Math.abs(e.sum - from.sum) <= 1e-4 * from.sum + 1e-12 * tall * tall && alikeCurve(e.p, from.p)).length;
  return {
    x, y, left, names, found, values, sum, dof, sd: usual, r2: all > 0 ? 1 - rest / all : 0, fit: f, residuals: best.off.map((v) => (usual > 0 ? v / usual : 0)), alike, wider, loose, pair,
    ...(rival && { other: { values: Object.fromEntries(names.map((name, i) => [name, rival!.p[i]])), even: equal(rival.sum, sum) } }),
    missed, tried, followed: ends.length, agreed, exact,
    at: (xs: Float64Array) => full(work([o.body], { ...values, [o.variable]: xs })[0], xs.length),
  };
}
