import { minimise, type Problem } from "./leastsq";

/*
 * What a group of lines in an NMR spectrum is: a doublet, a triplet of doublets and so on, with its coupling constants.
 * Every pattern that the places of the lines allow is drawn with the shape of a line and compared with the spectrum
 * itself, so lines that lie on top of one another are no problem. The simplest pattern that fits is taken.
 */

export interface Multiplet {
  /** As chemists write it: "s", "d", "td", "m". */
  name: string;
  /** In Hz, the largest first. */
  J: number[];
  /** The middle, in Hz. */
  at: number;
  /** The width of a single line at half its height, in Hz. */
  width: number;
  /** The share of the signal that the pattern leaves unexplained. */
  off: number;
  /** The pattern as drawn, at the places that were given. */
  drawn?: Float64Array;
}

const LETTER: Record<number, string> = { 1: "d", 2: "t", 3: "q", 4: "quint", 5: "sext", 6: "sept", 7: "oct", 8: "non" };
/** Numbers of equal neighbours behind each coupling, for the patterns that turn up in practice. */
const PATTERNS: number[][][] = [
  [[1], [2], [3], [4], [5], [6], [8]],
  [[1, 1], [1, 2], [2, 1], [1, 3], [3, 1], [2, 2], [2, 3], [3, 2], [1, 4], [1, 6]],
  [[1, 1, 1], [1, 1, 2], [1, 2, 1], [2, 1, 1], [1, 1, 3], [1, 3, 1], [3, 1, 1]],
];

/** Other ways of writing them. */
const SAME: Record<string, string> = { p: "quint", pent: "quint", quin: "quint", h: "sext", hex: "sext", hept: "sept", nonet: "non", octet: "oct" };

/** The numbers of neighbours that a name such as "ddt" stands for, or null for one that says nothing about them. */
export function neighbours(name: string): number[] | null {
  const words = name.toLowerCase().replace(/\s|\bbr\b|\bapp(arent)?\.?/g, "").match(/quint|quin|pent|sext|sept|hept|nonet|octet|oct|non|hex|[dtqph]|./g) ?? [];
  if (words.join("") === "s") return [];
  const of = words.map((w) => Number(Object.entries(LETTER).find(([, l]) => l === (SAME[w] ?? w))?.[0]));
  return of.length && of.every((n) => n > 0) ? of : null;
}

/** The same pattern without one splitting of about so many Hz, for one that is no coupling. */
export function unsplit(m: Multiplet, by: number): Multiplet {
  const n = neighbours(m.name);
  const i = m.J.reduce((best, J, k) => (Math.abs(J - by) < Math.abs(m.J[best] - by) ? k : best), 0);
  if (!n || n.length !== m.J.length || !(Math.abs(m.J[i] - by) < SAME_HZ)) return m;
  // a coupling as large as this splitting makes a triplet with it, and is a doublet without it
  const left = n.map((v, k) => (k === i ? v - 1 : v));
  return { ...m, name: left.filter((v) => v > 0).map((v) => LETTER[v]).join("") || "s", J: m.J.filter((_, k) => left[k] > 0) };
}
/** Two distances between lines that differ by less than this can be the same one. */
export const SAME_HZ = 0.4;

const row = new Map<number, number[]>();
/** A row of Pascal's triangle, adding up to 1. */
function shares(n: number): number[] {
  let had = row.get(n);
  if (!had) {
    had = [1];
    for (let k = 0; k < n; k++) had = Array.from({ length: k + 2 }, (_, i) => ((had![i - 1] ?? 0) + (had![i] ?? 0)) / 2);
    row.set(n, had);
  }
  return had;
}

/** The lines of a pattern around its middle: places in Hz and shares of the whole. */
export function linesOf(n: number[], J: number[]): { at: number; share: number }[] {
  let out = [{ at: 0, share: 1 }];
  n.forEach((of, i) => {
    out = out.flatMap((l) => shares(of).map((s, k) => ({ at: l.at + (k - of / 2) * J[i], share: l.share * s })));
  });
  return out.sort((a, b) => a.at - b.at);
}

interface Seen {
  /** Peaks in Hz, ascending, with their heights. */
  at: number[];
  height: number[];
  width: number;
}

/** How badly the lines of a pattern match the peaks that were found: 0 is perfect. */
function mismatch(seen: Seen, n: number[], J: number[]): number {
  const all: { at: number; share: number }[] = [];
  // lines closer than a width look like one
  for (const l of linesOf(n, J)) {
    const last = all[all.length - 1];
    if (last && l.at - last.at < 0.7 * seen.width) {
      last.at = (last.at * last.share + l.at * l.share) / (last.share + l.share);
      last.share += l.share;
    } else all.push({ ...l });
  }
  const top = Math.max(...all.map((l) => l.share));
  const tallest = Math.max(...seen.height);
  const middle = (seen.at[0] + seen.at[seen.at.length - 1]) / 2;
  const least = Math.max(0.5, 0.35 * seen.width);
  let sum = 0;
  for (const [i, at] of seen.at.entries()) {
    const near = all.reduce((a, b) => (Math.abs(b.at + middle - at) < Math.abs(a.at + middle - at) ? b : a));
    const h = seen.height[i] / tallest;
    sum += Math.min(9, ((near.at + middle - at) / least) ** 2) + Math.min(4, 4 * (near.share / top - h) ** 2);
  }
  for (const l of all) {
    const near = Math.min(...seen.at.map((at) => Math.abs(at - middle - l.at)));
    if (near > 2 * least) sum += (9 * l.share) / top;
  }
  return sum / seen.at.length;
}

/** Lines of a pattern that should be easy to see, and aren't there. */
function unseen(seen: Seen, f: { n: number[]; J: number[]; at: number }): number {
  const lines = linesOf(f.n, f.J);
  const top = Math.max(...lines.map((l) => l.share));
  const reach = 0.35 * Math.min(...f.J);
  let missing = 0;
  for (const [i, l] of lines.entries()) {
    // of lines that lie together one peak is enough
    if (l.share < 0.2 * top || (i && l.at - lines[i - 1].at < 0.8 * seen.width)) continue;
    if (!seen.at.some((at) => Math.abs(at - f.at - l.at) < Math.max(reach, 0.8 * seen.width))) missing++;
  }
  return missing;
}

/** Couplings that would put the outer lines of a pattern where the outer peaks are. */
function guesses(seen: Seen, n: number[]): number[][] {
  const { at } = seen;
  const span = at[at.length - 1] - at[0];
  const least = Math.max(0.7, 0.4 * seen.width);
  const steps: number[] = [];
  for (let i = 0; i < at.length; i++) for (let k = i + 1; k < at.length; k++) {
    const d = at[k] - at[i];
    if (d >= least && !steps.some((s) => Math.abs(s - d) < 0.25)) steps.push(d);
  }
  if (n.length === 1) {
    // the outer lines of a septet are easily lost in the noise
    const out = [[span / n[0]]];
    if (n[0] >= 5) out.push([span / (n[0] - 2)]);
    return out.filter(([j]) => j >= least);
  }
  if (n.length === 2) return [...steps.map((a) => [a, (span - n[0] * a) / n[1]]), ...(n[1] === 6 ? steps.map((a) => [a, (span - n[0] * a) / 4]) : [])].filter(([a, b]) => b >= least && a >= b - 0.2);
  return steps.flatMap((a) => steps.filter((b) => b <= a + 0.2).map((b) => [a, b, (span - n[0] * a - n[1] * b) / n[2]])).filter(([, b, c]) => c >= least && b >= c - 0.2);
}

/** Lines with half their height at half of `w` from the middle, and height 1. */
const lorentz = (d: number, w: number) => 1 / (1 + 4 * (d / w) ** 2);
const gauss = (d: number, w: number) => Math.exp(-2.772588722239781 * (d / w) ** 2);

interface Fitted {
  n: number[];
  J: number[];
  at: number;
  width: number;
  off: number;
  drawn: Float64Array;
}

function fit(x: Float64Array, y: Float64Array, n: number[], J: number[], at: number, width: number): Fitted {
  const whole = Math.max(1, x[x.length - 1] - x[0]);
  const curves = (p: number[]): Float64Array[] => {
    const lines = linesOf(n, p.slice(2));
    const w = p[1];
    const span = Math.max(1e-6, lines[lines.length - 1].at);
    const [l, g, roof] = [0, 1, 2].map(() => new Float64Array(x.length));
    for (const { at: d, share } of lines) {
      for (let i = 0; i < x.length; i++) {
        const v = share * lorentz(x[i] - p[0] - d, w);
        l[i] += v;
        g[i] += share * gauss(x[i] - p[0] - d, w);
        // lines lean towards the signal that they couple with
        roof[i] += (v * d) / span;
      }
    }
    return [l, g, ...(lines.length > 1 ? [roof] : []), new Float64Array(x.length).fill(1)];
  };
  const q: Problem = {
    y,
    weight: new Float64Array(x.length).fill(1),
    start: [at, width, ...J],
    limits: [[x[0], x[x.length - 1]], [0.2, whole], ...J.map((): [number, number] => [0.3, whole])],
    step: [0.02, 0.02, ...J.map(() => 0.02)],
    curves,
    positive: 2,
  };
  const s = minimise(q, 14, 1e-4);
  const drawn = new Float64Array(x.length);
  s.curves.forEach((c, i) => c.forEach((v, k) => (drawn[k] += v * s.scale[i])));
  const lean = s.curves.length === 4 ? Math.abs(s.scale[2]) / Math.max(1e-30, s.scale[0] + s.scale[1]) : 0;
  const mean = y.reduce((a, v) => a + v, 0) / y.length;
  const all = y.reduce((a, v) => a + (v - mean) ** 2, 0);
  return { n, J: s.p.slice(2), at: s.p[0], width: s.p[1], off: s.sum / (all || 1) + (lean > 1 ? 1 : 0), drawn };
}

/** The coupling constants of a group of lines that somebody says is this pattern. */
export function multipletAs(x: Float64Array, y: Float64Array, seen: Seen, n: number[]): Multiplet | null {
  const middle = (seen.at[0] + seen.at[seen.at.length - 1]) / 2;
  if (n.length > 3 || !seen.at.length) return null;
  const by = Math.max(1, Math.floor(x.length / 300));
  const [u, v] = by > 1 ? [x, y].map((a) => Float64Array.from({ length: Math.floor(a.length / by) }, (_, i) => a[i * by])) : [x, y];
  // in the order of their names, and with the largest coupling of each kind first
  const orders = n.length < 2 ? [n] : [n, [...n].reverse(), ...(n.length === 3 ? [[n[0], n[2], n[1]], [n[1], n[0], n[2]], [n[1], n[2], n[0]], [n[2], n[0], n[1]]] : [])];
  const tried = (n.length ? orders.flatMap((o) => guesses(seen, o).map((J) => ({ n: o, J, cost: mismatch(seen, o, J) }))).sort((a, b) => a.cost - b.cost).slice(0, 6) : [{ n, J: [] as number[], cost: 0 }]).map((c) => fit(u, v, c.n, c.J, middle, seen.width));
  if (!tried.length) return null;
  const f = tried.reduce((a, b) => (b.off < a.off ? b : a));
  // coupling constants go in the order of the letters
  const left = f.J.map((j, i) => ({ j, n: f.n[i] })).sort((a, b) => b.j - a.j);
  const J = n.map((k) => left.splice(left.findIndex((l) => l.n === k), 1)[0]?.j ?? NaN);
  return { name: n.map((k) => LETTER[k]).join("") || "s", J, at: f.at, width: f.width, off: f.off };
}

/**
 * Name a group of lines. `x` is in Hz and ascends, and `seen` are the peaks in it. `noise` is the scatter of the
 * readings, below which nothing has to be explained.
 */
export function multiplet(x: Float64Array, y: Float64Array, seen: Seen, noise = 0): Multiplet {
  // more points than a few hundred don't make it any surer
  const by = Math.max(1, Math.floor(x.length / 300));
  const [u, v] = by > 1 ? [x, y].map((a) => Float64Array.from({ length: Math.floor(a.length / by) }, (_, i) => a[i * by])) : [x, y];
  const mean = v.reduce((a, q) => a + q, 0) / v.length;
  const floor = (v.length * noise * noise) / (v.reduce((a, q) => a + (q - mean) ** 2, 0) || 1);
  const middle = (seen.at[0] + seen.at[seen.at.length - 1]) / 2;
  const many = (at: number): Multiplet => ({ name: "m", J: [], at, width: seen.width, off: 1 });
  const named = (f: Fitted): Multiplet => {
    const order = f.J.map((_, i) => i).sort((a, b) => f.J[b] - f.J[a]);
    return { name: order.map((i) => LETTER[f.n[i]]).join("") || "s", J: order.map((i) => f.J[i]), at: f.at, width: f.width, off: f.off, drawn: by > 1 ? undefined : f.drawn };
  };
  const left = (f: Fitted) => Math.max(0, f.off - floor);
  const cost = (f: Fitted) => (left(f) + 0.002) * (1 + (f.J.length ? unseen(seen, f) : 0));
  let best = seen.at.length === 1 || seen.at[seen.at.length - 1] - seen.at[0] < 0.6 * seen.width ? fit(u, v, [], [], middle, seen.width) : null;
  if (best && left(best) < (seen.at.length === 1 ? 0.12 : 0.03)) return named(best);
  if (seen.at.length > 12) return many(middle);
  for (const patterns of PATTERNS) {
    const tried = patterns
      .flatMap((n) => guesses(seen, n).map((J) => ({ n, J, cost: mismatch(seen, n, J) })).sort((a, b) => a.cost - b.cost).slice(0, 2))
      .filter((c) => c.cost < 6)
      .sort((a, b) => a.cost - b.cost)
      .slice(0, 5)
      .map((c) => fit(u, v, c.n, c.J, middle, seen.width))
      // two couplings that come out the same are one, with more neighbours
      .filter((f) => f.J.every((j, i) => j > 0.45 * f.width && f.J.every((k, o) => o <= i || Math.abs(j - k) > 0.35)));
    if (!tried.length) continue;
    const good = tried.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    // a more complicated pattern always fits a little better, which proves nothing
    if (!best || cost(good) < 0.4 * cost(best)) best = good;
    if (left(best) < 0.006) break;
  }
  // where lines are too broad to part, many patterns come close to the same shape
  const blur = best?.J.length ? best.width / Math.max(...best.J) : 0;
  const most = blur > 1 || (blur > 0 && best!.width > 5) ? 0 : blur > 0.6 || (blur > 0.3 && best!.J.length > 1) ? 0.02 : 0.06;
  return best && left(best) < most ? named(best) : many(middle);
}
