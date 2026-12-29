import { multiplet, multipletAs, neighbours, SAME_HZ, type Multiplet } from "./multiplet";
import { quiet } from "./nmr";
import type { Points } from "./process";
import { byFluorine, IMPURITIES, isWater, LISTED, SOLVENT } from "./shifts";

/* Finding the lines of an NMR spectrum, putting them together to signals, and measuring those. */

export interface NmrPeak {
  /** In ppm. */
  at: number;
  height: number;
  /** At half its height, in Hz. */
  width: number;
  /** It points down, as those of CH_{2} groups do in a DEPT-135. */
  down?: true;
}

/** Of a peak that isn't from the sample. */
export type Known = { of: "solvent" | "water" | "reference"; name: string };

export interface Found {
  peaks: NmrPeak[];
  noise: number;
  /** Lines at the very ends, where the filter of the spectrometer bends the baseline. `findPeaks` keeps them apart. */
  ends: NmrPeak[];
}

/** Water makes a narrow line where it hardly dissolves, and can make a very wide one where it swaps its protons. */
export const DRY = ["CDCl3", "CD2Cl2", "C6D6", "toluene-d8", "C6D5Cl", "cyclohexane-d12"];

/** What the solvent and the reference give in a spectrum. */
export type Expected = Known & {
  at: number;
  /** How far from there it may be, in ppm. */
  near: number;
  shape: string;
  /** How wide its lines are at most, in Hz. Something wider at the same place is from the sample, such as a ligand on a dot. */
  wide: number;
  /** Between the lines of a carbon next to deuterium, in Hz. */
  J?: number;
  /** Where it really is most of the time, in ppm around `at`. Further out it is only a guess. */
  sure: number;
  /** It moves, as OH does, so it says nothing about where 0 ppm is. */
  loose?: true;
};

/** Is this peak at most as wide as the solvent's could be? If all lines of a spectrum are wide, so are those of the solvent. */
export const fits = (e: Expected, width: number, narrow = 0): boolean => width <= Math.max(e.wide, 2.5 * narrow);
export const narrowest = (peaks: { width: number }[]): number => (peaks.length ? Math.min(...peaks.map((q) => q.width)) : 0);

/**
 * What the solvent and the reference give in the spectrum of this nucleus. `water` is a line that is taken for water, too,
 * or where water is when it is the solvent itself. TMS doesn't dissolve in that.
 */
export function expected(nucleus: string, solvent: string | undefined, water?: number): Expected[] {
  const s = solvent ? SOLVENT[solvent] : undefined;
  const H = nucleus === "1H";
  const out: Expected[] = [];
  if (!H && nucleus !== "13C") return out;
  for (const p of (H ? s?.H : s?.C.filter((c) => !byFluorine(c))) ?? []) out.push({ of: "solvent", name: H ? s!.residual : s!.text, at: H && isWater(solvent) ? (water ?? p.at) : p.at, near: !H ? 0.8 : p.loose ? 0.1 : 0.05, shape: p.shape, wide: p.loose ? 80 : !H ? 40 : p.at === s!.water ? 40 : 20, sure: !H ? 0.15 : p.loose ? 0.08 : 0.02, ...(p.J && { J: p.J }), ...(p.loose && { loose: p.loose }) });
  const dry = DRY.includes(solvent!);
  if (H && s && s.water !== s.H[0].at) for (const at of water === undefined ? [s.water] : [water, s.water]) out.push({ of: "water", name: "water", at, near: at === water ? 0.03 : 0.1, shape: "s", wide: dry ? 15 : 80, sure: dry ? 0.05 : 0.08 });
  out.push({ of: "reference", name: isWater(solvent) ? "DSS or TSP" : "TMS", at: 0, near: H ? 0.03 : 0.3, shape: "s", wide: 10, sure: H ? 0.012 : 0.15 });
  return out;
}

/** What a peak at this shift is likely to be, if it isn't from the sample. */
export function knownAt(at: number, nucleus: string, solvent: string | undefined, width = 0, narrow = 0, water?: number): Known | undefined {
  const near = expected(nucleus, solvent, water).filter((e) => Math.abs(e.at - at) <= e.near && fits(e, width, narrow)).sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0];
  return near && { of: near.of, name: near.name };
}

/**
 * The nearest point on one side of `i` whose reading is at most `level`, or the end. Where the baseline of a clean
 * spectrum lies a little above zero, that can be far away, so whole blocks of readings above the level are passed over.
 */
function falling(y: ArrayLike<number>): (i: number, way: 1 | -1, level: number) => number {
  const n = y.length;
  const lows = new Float64Array(Math.ceil(n / 64)).fill(Infinity);
  for (let i = 0; i < n; i++) if (y[i] < lows[i >> 6]) lows[i >> 6] = y[i];
  return (i, way, level) => {
    let k = i;
    while (k > 0 && k < n - 1 && y[k] > level) {
      const block = k >> 6;
      const starts = way > 0 ? (k & 63) === 0 : (k & 63) === 63;
      if (starts && lows[block] > level) k = way > 0 ? Math.min(n - 1, (block + 1) << 6) : Math.max(0, (block << 6) - 1);
      else k += way;
    }
    return k;
  };
}

/**
 * All lines that stand clear of the noise and are at least the share `least` as tall as the tallest of the sample.
 * Ripples beside a very tall line come from the end of the recording and are left out. With `both`, lines that point down
 * count like the others.
 */
export function findPeaks(p: Points, mhz: number, least = 0.01, apart: (q: NmrPeak, narrow: number) => boolean = () => false, both = false): Found {
  const { x } = p;
  const y = both ? upright(p.y) : p.y;
  const n = x.length;
  const noise = quiet(p.y);
  const hz = n > 1 ? ((x[n - 1] - x[0]) / (n - 1)) * (mhz || 1) : 1;
  const all: (NmrPeak & { i: number })[] = [];
  // the ends are where the filter of the spectrometer bends the baseline
  const edge = Math.round(n * 0.015);
  const fall = falling(y);
  const sums = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sums[i + 1] = sums[i] + y[i];
  for (let i = 1; i < n - 1; i++) {
    const v = y[i];
    if (!(v > 6 * noise && v > y[i - 1] && v >= y[i + 1])) continue;
    const need = Math.max(4 * noise, 0.025 * v);
    let [a, low] = [i - 1, v];
    while (a >= 0 && y[a] <= v && v - low < need) low = Math.min(low, y[a--]);
    if (v - low < need) continue;
    let [b, right] = [i + 1, v];
    while (b < n && y[b] <= v && v - right < need) right = Math.min(right, y[b++]);
    if (v - right < need) continue;
    const bend = y[i - 1] - 2 * v + y[i + 1];
    const off = bend < 0 ? (0.5 * (y[i - 1] - y[i + 1])) / bend : 0;
    const [l, r] = [fall(i, -1, v / 2), fall(i, 1, v / 2)];
    const part = (k: number, o: number) => (y[k] === y[o] ? 0 : (v / 2 - y[k]) / (y[o] - y[k]));
    // where a neighbour hides one side, the other one says how wide the line is
    const [toLeft, toRight] = [i - l - part(l, l + 1), r - i - part(r, r - 1)];
    // on the side of a broad signal, noise alone makes tops, but they hardly rise above what is around them
    if (v - Math.max(low, right) < 12 * noise) {
      const [near, far] = [1, 4].map((k) => Math.ceil(k * Math.max(2, Math.min(toLeft, toRight) * 2)));
      const parts = [[i - far, i - near + 1], [i + near, i + far + 1]].map((e) => e.map((k) => Math.min(n, Math.max(0, k))));
      const count = parts.reduce((s, [a, b]) => s + b - a, 0);
      if (v - parts.reduce((s, [a, b]) => s + sums[b] - sums[a], 0) / (count || 1) < 6 * noise) continue;
    }
    const half = 2 * Math.min(toLeft + off, toRight - off);
    // one over the height of a line is a parabola, which three points give exactly. That counts where there are few.
    const [p, q] = [(1 / y[i + 1] - 1 / y[i - 1]) / 2, (1 / y[i - 1] - 2 / v + 1 / y[i + 1]) / 2];
    const exact = half < 8 && y[i - 1] > 0 && y[i + 1] > 0 && q > 0 ? 2 * Math.sqrt((1 / v - (p * p) / (4 * q)) / q) : NaN;
    all.push({ i, at: x[i] + off * (x[1] - x[0]), height: v, width: (Math.abs(exact / half - 1) < 0.3 ? exact : half) * hz });
  }
  const inside = (q: { i: number }) => q.i >= edge && q.i < n - 1 - edge;
  const narrow = narrowest(all.filter(inside));
  const top = Math.max(0, ...all.filter((q) => inside(q) && !apart(q, narrow)).map((q) => q.height));
  const tall = all.filter(inside).sort((a, b) => b.height - a.height).slice(0, 12);
  const widths = (q: { at: number }, t: (typeof all)[number]) => (Math.abs(t.at - q.at) * (mhz || 1)) / Math.max(t.width, 2 * hz);
  const foot = (q: (typeof all)[number], t: (typeof all)[number]) => t !== q && q.height <= 0.05 * t.height && q.height < (0.25 * t.height) / (1 + widths(q, t)) && widths(q, t) < 20;
  // its foot never comes down, ripples grow towards it, and side bands stand on both sides. Any other line is of the sample.
  const twin = (q: (typeof all)[number], t: (typeof all)[number]) => {
    const [i, near] = [2 * t.i - q.i, Math.ceil(3 / hz)];
    return y.subarray(Math.max(0, i - near), Math.max(0, i + near + 1)).some((v) => v > 0.5 * q.height);
  };
  const own = (q: (typeof all)[number], t: (typeof all)[number]): boolean => {
    // nothing that belongs to a wide line is much narrower than it
    if (t.width > 5 && q.width < 0.4 * t.width) return true;
    const far = (o: { at: number }) => Math.abs(q.at - o.at) * (mhz || 1);
    const [a, b] = [Math.min(q.i, t.i), Math.max(q.i, t.i)];
    return widths(q, t) >= 10 && far(t) >= 40 && !twin(q, t) && y.subarray(a, b).some((v) => v < 0.5 * q.height)
      && !all.some((o) => o.i > a && o.i < b && o.height > 0.5 * q.height && far(o) > 20 && !twin(o, t));
  };
  const kept = all.filter((q) => q.height >= least * (top || 1) && !tall.some((t) => foot(q, t) && !own(q, t)));
  const plain = ({ i, at, height, width }: (typeof all)[number]): NmrPeak => ({ at, height, width, ...(p.y[i] < 0 && { down: true }) });
  return { peaks: kept.filter(inside).map(plain), noise, ends: kept.filter((q) => !inside(q)).map(plain) };
}

const turned = new WeakMap<Float64Array, Float64Array>();
/** The same readings with those below zero turned up. */
export function upright(y: Float64Array): Float64Array {
  let had = turned.get(y);
  if (!had) turned.set(y, (had = y.map(Math.abs)));
  return had;
}

/**
 * The lines of a carbon solvent are split by deuterium into 3, 5 or 7 with the same distance between them. Whatever else
 * lies among them is from the sample. For each line of the solvent, which of its peaks it is.
 */
export function solventLines(peaks: NmrPeak[], solvent: string | undefined, mhz: number, off = 0): Map<NmrPeak, Expected> {
  const out = new Map<NmrPeak, Expected>();
  const f = mhz || 1;
  for (const e of expected("13C", solvent)) {
    if (e.of !== "solvent") continue;
    const many = { t: 1, quint: 2, sept: 3 }[e.shape] ?? 0;
    const near = peaks.filter((q) => !q.down && Math.abs(q.at + off - e.at) < e.near + (many * (e.J ?? 0)) / f && fits(e, q.width, narrowest(peaks)));
    let best: { mine: NmrPeak[]; worth: number } | undefined;
    for (const middle of near) {
      if (Math.abs(middle.at + off - e.at) > e.near) continue;
      const mine = near.filter((q) => {
        const k = many && e.J ? Math.round(((q.at - middle.at) * f) / e.J) : 0;
        return Math.abs(k) <= many && Math.abs((q.at - middle.at) * f - k * (e.J ?? 0)) < (q === middle ? 1 : Math.min(4, Math.max(2.5, 0.8 * q.width)));
      });
      // the lines lie evenly around the middle one, and none is taller than it
      const even = mine.filter((q) => mine.some((o) => Math.abs(q.at + o.at - 2 * middle.at) * f < 8)).reduce((s, q) => s + Math.min(q.height, 1.3 * middle.height), 0);
      const worth = even - (2 * middle.height * Math.abs(middle.at + off - e.at)) / e.near;
      if (!best || worth > best.worth) best = { mine, worth };
    }
    for (const q of best?.mine ?? []) out.set(q, e);
  }
  return out;
}

export interface Signal {
  /** Where the integral begins and ends, in ppm. */
  from: number;
  to: number;
  peaks: NmrPeak[];
  known?: Known;
}

/** Do these lines lie the same way on both sides of their middle, as the lines of one signal do? */
function even(group: NmrPeak[], mhz: number): boolean {
  const middle = (group[0].at + group[group.length - 1].at) / 2;
  const tall = Math.max(...group.map((q) => q.height));
  return group.every((q) => {
    if (q.height < 0.08 * tall) return true;
    const other = group.reduce((a, b) => (Math.abs(b.at - 2 * middle + q.at) < Math.abs(a.at - 2 * middle + q.at) ? b : a));
    const share = other.height / q.height;
    return Math.abs(other.at - 2 * middle + q.at) * mhz < 1.2 && share > 0.38 && share < 2.6;
  });
}

function parted(group: NmrPeak[], mhz: number, low: (a: number, b: number) => number): NmrPeak[][] {
  if (group.length < 2 || even(group, mhz)) return [group];
  let [at, wide] = [0, 0];
  for (let i = 1; i < group.length; i++) if (group[i].at - group[i - 1].at > wide) [at, wide] = [i, group[i].at - group[i - 1].at];
  const gaps = group.slice(1).map((q, i) => q.at - group[i].at).filter((_, i) => i !== at - 1);
  const usual = gaps.length ? Math.max(...gaps) : 0;
  // lines of two signals are further apart than those within either of them, and the spectrum comes down in between
  if (wide * mhz < 6 || wide < 1.25 * usual) return [group];
  const two = [group.slice(0, at), group.slice(at)];
  const [a, b] = [group[at - 1], group[at]];
  const tops = two.map((g) => Math.max(...g.map((q) => q.height)));
  if (low(a.at, b.at) > 0.3 * Math.min(...tops)) return [group];
  // a single line says nothing about where it belongs, unless it is well away
  if (!two.some((g) => g.length > 1 && even(g, mhz)) && !(wide * mhz > 12 && wide > 1.6 * usual)) return [group];
  return two.flatMap((g) => parted(g, mhz, low));
}

/**
 * Put lines together that belong to one signal, and find where each signal ends. `off` is how far the spectrum still
 * has to move to be right, and `water` a line that is taken for water then. By `split`, the magnet splits every line.
 */
export function signalsOf(p: Points, found: Found, nucleus: string, mhz: number, solvent?: string, off = 0, water?: number, split = Number.NaN): Signal[] {
  const { peaks, noise } = found;
  const f = mhz || 1;
  const groups: NmrPeak[][] = [];
  // carbon is recorded without its couplings, except for those of the solvent
  const carbon = nucleus === "13C" ? solventLines(peaks, solvent, mhz, off) : undefined;
  for (const q of peaks) {
    const last = groups[groups.length - 1];
    if (carbon) {
      const of = carbon.get(q);
      const mine = of && groups.find((g) => carbon.get(g[0]) === of);
      if (mine) mine.push(q);
      else if (last?.length === 1 && !of && !carbon.get(last[0]) && Math.abs((q.at - last[0].at) * f - split) < SAME_HZ) last.push(q);
      else groups.push([q]);
    } else if (last && (q.at - last[last.length - 1].at) * f < 20) last.push(q);
    else groups.push([q]);
  }
  const step = p.x[1] - p.x[0];
  const index = (ppm: number) => Math.min(p.x.length - 1, Math.max(0, Math.round((ppm - p.x[0]) / step)));
  const low = (a: number, b: number) => p.y.subarray(index(a), index(b) + 1).reduce((m, v) => Math.min(m, v), Infinity);
  const all = groups.flatMap((g) => (nucleus === "13C" ? [g] : parted(g, f, low)));
  const amid = (g: NmrPeak[]) => all.some((o) => o !== g && o[0].at < g[0].at && o[o.length - 1].at > g[g.length - 1].at);
  return all.map((g): Signal => {
    // a carbon between the lines of the solvent has only the place around itself
    if (carbon && amid(g)) return { from: g[0].at - Math.min(4, 1.5 * g[0].width) / f, to: g[0].at + Math.min(4, 1.5 * g[0].width) / f, peaks: g };
    const width = Math.max(...g.map((q) => q.width));
    const tall = Math.max(...g.map((q) => q.height));
    // most of a line lies within some widths of its middle, but the foot of a tall one can go on under others
    const most = Math.max(4, Math.min(30, 12 * width), 6 * width) / f;
    // a neighbour that lies between the lines of this one is no end
    const [first, last] = [g[0].at, g[g.length - 1].at];
    const before = all.reduce((m, o) => (o[o.length - 1].at < first ? Math.max(m, o[o.length - 1].at) : m), -Infinity);
    const after = all.reduce((m, o) => (o[0].at > last ? Math.min(m, o[0].at) : m), Infinity);
    // the foot of a broad line is lower than the noise, but not when neighbouring readings are put together
    const some = Math.max(1, Math.min(200, Math.round(width / 4 / (step * f))));
    const least = Math.max((2.5 * noise) / Math.sqrt(some), 0.002 * tall);
    const height = (i: number, way: 1 | -1) => {
      let [sum, n] = [0, 0];
      for (let j = i; n < some && j >= 0 && j < p.y.length; j += way) [sum, n] = [sum + p.y[j], n + 1];
      return sum / (n || 1);
    };
    const walk = (from: number, way: 1 | -1, stop: number): number => {
      let i = index(from);
      let low = i;
      for (; i > 0 && i < p.x.length - 1 && (p.x[i] - stop) * way < 0 && Math.abs(p.x[i] - from) < most; i += way) {
        if (p.y[i] < p.y[low]) low = i;
        if (height(i, way) < least) return p.x[i] + way * Math.min(2 / f, most / 4) * (Math.abs(p.x[i] - from) < most / 2 ? 1 : 0);
      }
      return (p.x[i] - stop) * way >= 0 ? p.x[low] : p.x[i];
    };
    const from = walk(first, -1, before);
    const to = walk(last, 1, after);
    const known = knownOf(g, nucleus, mhz, solvent, off, narrowest(peaks), carbon, water, split);
    return { from, to, peaks: g, ...(known && { known }) };
  }).map((s, k, list) => {
    // two neighbours share the place between them
    const next = list.slice(k + 1).find((o) => o.to > s.to);
    if (next && next.from < s.to) {
      const half = (s.to + next.from) / 2;
      [s.to, next.from] = [half, half];
    }
    return s;
  });
}

/**
 * Does another line of about the same height stand so near that the two are a doublet, and neither is a single line?
 * Where the magnet splits every line by so many Hz, `split`, that is no doublet.
 */
export const paired = (q: NmrPeak, peaks: NmrPeak[], mhz: number, least: number, split = Number.NaN): boolean =>
  peaks.some((o) => {
    const d = Math.abs(o.at - q.at) * (mhz || 1);
    return o !== q && d < 20 && d > Math.max(least, q.width) && !(Math.abs(d - split) < SAME_HZ) && o.height > 0.6 * q.height && q.height > 0.6 * o.height;
  });

/**
 * By how many Hz the magnet splits every line when its shims are off. Then what is always one line, such as that of
 * CHCl_{3} or TMS, is two, and nearly all others are split by the same. No coupling does that.
 */
export function splitByMagnet(peaks: NmrPeak[], nucleus: string, mhz: number, solvent?: string, off = 0, water?: number): { by: number; name: string } | undefined {
  const f = mhz || 1;
  const twins = (q: NmrPeak) => peaks.filter((o) => o !== q && Math.min(o.height, q.height) > 0.4 * Math.max(o.height, q.height)).map((o) => Math.abs(o.at - q.at) * f);
  const narrow = narrowest(peaks);
  const single = expected(nucleus, solvent, water).filter((e) => nucleus === "13C" || e.shape === "s").flatMap((e) => {
    const there = peaks.filter((q) => Math.abs(q.at + off - e.at) < e.sure + 3 / f && fits(e, q.width, narrow));
    if (!there.length) return [];
    const q = there.reduce((a, b) => (b.height > a.height ? b : a));
    return [{ q, name: e.name, by: Math.min(...twins(q)), there: there.filter((o) => o.height > 0.1 * q.height) }];
  });
  if (!single.length) return undefined;
  const { by, name } = single[0];
  const isSplit = (q: NmrPeak) => twins(q).some((d) => Math.abs(d - by) < SAME_HZ);
  // a line that is still single there means that the two are a doublet of the sample
  if (!(by > 0.8 && by < 6) || !single.every((s) => s.there.every(isSplit))) return undefined;
  const others = peaks.filter((q) => !single.some((s) => Math.abs(q.at - s.q.at) * f < 20));
  // two or three protons of a ring can couple with one another, and with nothing else
  const signals = others.filter((q, i) => !i || (q.at - others[i - 1].at) * f > 20).length;
  const sum = (list: NmrPeak[]) => list.reduce((s, q) => s + q.height, 0);
  return signals > 2 && sum(others.filter(isSplit)) > 0.8 * sum(others) ? { by, name } : undefined;
}

/** The solvent, water or the reference, when that is most of a signal. `carbon` says which lines are those of the solvent. */
export function knownOf(g: NmrPeak[], nucleus: string, mhz: number, solvent?: string, off = 0, narrow = 0, carbon?: Map<NmrPeak, Expected>, water?: number, split?: number): Known | undefined {
  const tall = g.reduce((a, b) => (b.height > a.height ? b : a));
  const mine = carbon?.get(tall);
  if (mine) return { of: mine.of, name: mine.name };
  const known = knownAt(tall.at + off, nucleus, solvent, tall.width, narrow, water);
  if (carbon && known?.of === "solvent") return undefined;
  if (!known) return undefined;
  if (known.of === "solvent" && nucleus !== "1H") return known;
  // two lines alike are a doublet of the sample, except for HDO, which deuterium splits a little
  const least = known.of === "water" && !DRY.includes(solvent!) ? 3.5 : 1.5;
  const single = expected(nucleus, solvent, water).some((e) => e.of === known.of && e.name === known.name && e.shape === "s" && Math.abs(e.at - tall.at - off) <= e.near);
  if (single && paired(tall, g, mhz, least, split)) return undefined;
  // the others are single lines, or narrow ones
  const near = g.filter((q) => Math.abs(q.at - tall.at) < 0.03).reduce((s, q) => s + q.height, 0);
  return near > 0.6 * g.reduce((s, q) => s + q.height, 0) ? known : undefined;
}

/** The area under a part of a spectrum, in height times Hz. */
export function integral(p: Points, from: number, to: number, mhz: number): number {
  const { x, y } = p;
  const step = x[1] - x[0];
  const [a, b] = [(from - x[0]) / step, (to - x[0]) / step].map((v) => Math.min(x.length - 1, Math.max(0, v)));
  let sum = 0;
  for (let i = Math.ceil(a); i <= Math.floor(b); i++) sum += y[i];
  return sum * step * (mhz || 1);
}

/** The readings of a signal, in Hz. */
export function sliceOf(p: Points, from: number, to: number, mhz: number): Points {
  const a = p.x.findIndex((v) => v >= from);
  const b = p.x.findLastIndex((v) => v <= to);
  return { x: p.x.slice(a, b + 1).map((v) => v * (mhz || 1)), y: p.y.slice(a, b + 1) };
}

/** What kind of multiplet a signal is. With `as`, somebody said what it is, and only its couplings are to be found. */
export function nameSignal(p: Points, s: Pick<Signal, "from" | "to" | "peaks">, mhz: number, noise: number, as?: string): Multiplet {
  const f = mhz || 1;
  const { x, y } = sliceOf(p, s.from, s.to, f);
  const inside = s.peaks.filter((q) => q.at >= s.from && q.at <= s.to);
  if (!inside.length || x.length < 8) return { name: "m", J: [], at: ((s.from + s.to) / 2) * f, width: 0, off: 1 };
  const widths = inside.map((q) => q.width).sort((a, b) => a - b);
  const seen = { at: inside.map((q) => q.at * f), height: inside.map((q) => q.height), width: Math.max(0.3, widths[widths.length >> 1]) };
  const said = as === undefined ? null : neighbours(as);
  return (said && multipletAs(x, y, seen, said)) ?? multiplet(x, y, seen, noise);
}

/**
 * Does this line stand alone, and is it smaller than all other signals, or far larger? No proton of the sample gives such
 * a line, as each counts as much as the others.
 */
function oddOne(peaks: NmrPeak[], q: NmrPeak, f: number): boolean {
  const areas: number[] = [];
  let last = -Infinity;
  for (const o of peaks.filter((o) => o !== q).sort((a, b) => a.at - b.at)) {
    if (Math.abs(o.at - q.at) * f < 25) return false;
    // lines that stand together are one signal
    if ((o.at - last) * f < 25) areas[areas.length - 1] += o.height * o.width;
    else areas.push(o.height * o.width);
    last = o.at;
  }
  const own = q.height * q.width;
  return areas.length > 1 && (own < 0.7 * perProton(areas) || own > 3 * Math.max(...areas));
}

/** The lines to one side of the middle one, next to one, two or three deuterium nuclei, as a share of its height. */
const SPLIT: Record<string, number[]> = { t: [1], quint: [2 / 3, 1 / 3], sept: [6 / 7, 3 / 7, 1 / 7] };

/** A known peak that isn't where it belongs, and how far the spectrum has to move to put it there. */
export interface Misplaced {
  name: string;
  at: number;
  should: number;
  by: number;
  /** A line of the sample could look the same, and nothing else in the spectrum agrees. */
  weak?: true;
}

/**
 * Where the peak of the solvent, of water in it, or of TMS is. The spectrum can be a little off as a whole, so of
 * several possible peaks those count that agree with one another. `water` is where water is in D2O at the temperature of
 * the sample, if that is known.
 */
export function misplaced(found: Found, nucleus: string, mhz: number, solvent: string | undefined, water?: number): Misplaced | null {
  const H = nucleus === "1H";
  const reach = H ? 0.35 : 3;
  const all = expected(nucleus, solvent, isWater(solvent) ? water : undefined);
  const moves = (e: (typeof all)[number]) => e.of === "water" || e.loose === true;
  const f = mhz || 1;
  const { peaks } = found;
  const narrow = narrowest(peaks);
  // deuterium splits the line of a solvent, and the middle one counts: there, both sides look the same
  const middle = (e: (typeof all)[number], q: NmrPeak): number => {
    const heights = SPLIT[e.shape];
    // beside the H of a CD2H group, the lines are 1.6 to 2.5 Hz apart
    const J = H ? (e.shape === "quint" ? 2 : 0) : e.J;
    if (!heights || !J) return 1;
    const beside = (k: number) => Math.max(0, ...peaks.filter((o) => Math.abs((o.at - q.at) * f - k * J) < (H ? 0.6 * Math.abs(k) : 2.5)).map((o) => o.height));
    const alike = heights.reduce((s, _, i) => s + Math.min(beside(i + 1), beside(-i - 1), q.height), 0) / q.height / heights.reduce((s, h) => s + h, 0);
    // or they run together, and are wider than one line
    if (H && alike < 0.5) return q.width > 0.75 * Math.hypot(narrow, 4) ? 1 : 0;
    return 1 + Math.min(1, alike);
  };
  const tall = Math.max(...peaks.map((q) => q.height));
  // one half of a doublet isn't the single line of CHCl3, unless there is no other
  const single = (e: (typeof all)[number]) => {
    const inReach = peaks.filter((q) => Math.abs(q.at - e.at) < reach && fits(e, q.width, narrow));
    const alone = H && e.shape === "s" ? inReach.filter((q) => !paired(q, peaks, f, 3.5)) : inReach;
    return alone.length || isWater(solvent) ? alone : inReach;
  };
  // nor is the middle one of a triplet, with a line on each side that is as far away and as tall as the other
  const amid = (q: NmrPeak) => peaks.some((a) => {
    const d = (a.at - q.at) * f;
    return d > Math.max(3.5, q.width) && d < 20 && a.height > 0.3 * q.height && peaks.some((b) => Math.abs((q.at - b.at) * f - d) < SAME_HZ && Math.min(a.height, b.height) > 0.75 * Math.max(a.height, b.height));
  });
  // where water was taken out of the spectrum, a low line at its place can be from the sample
  const near = (e: (typeof all)[number]) => single(e).map((q) => ({ e, q, by: e.at - q.at, weight: (e.of !== "solvent" ? 1 : isWater(solvent) && q.height < 0.5 * tall ? 0.5 : 2) * (H && e.shape === "s" && amid(q) ? 0.5 : middle(e, q)) }));
  const options = all.flatMap(near).filter((o) => o.weight > 0);
  // water moves with what is dissolved, so it doesn't count except in D2O, where there is nothing else
  const firm = options.filter((o) => (o.e.of === "solvent" && !o.e.loose) || (o.e.of === "reference" && o.q.height > 0.02 * tall));
  if (!firm.length) return null;
  const same = H ? 0.012 : 0.12;
  const score = (o: (typeof firm)[number]) => [...new Set(all)].reduce((s, e) => s + Math.max(0, ...options.filter((k) => k.e === e && Math.abs(k.by - o.by) < (moves(e) ? 4 * same : same)).map((k) => (moves(k.e) ? 0.5 : k.weight))), 0) + 0.5 * Math.sqrt(o.q.height / tall) - (1.2 * Math.abs(o.by)) / reach - (H && Math.abs(o.by) > 0.02 ? 0.5 : 0);
  const best = firm.reduce((a, b) => (score(b) > score(a) ? b : a));
  // the line of water moves with the temperature, acids and salt, so one of the reference where it can be comes first
  const zero = H && isWater(solvent) ? options.filter(({ e, q, by }) => e.of === "reference" && (Math.abs(by) < e.near || (water !== undefined && best.e.of === "solvent" && Math.abs(by - best.by) < e.near)) && q.height > 0.02 * Math.max(...peaks.filter((o) => o !== best.q).map((o) => o.height))).sort((a, b) => b.q.height - a.q.height)[0] : undefined;
  const first = zero ?? (best.e.of === "solvent" ? best : (firm.filter((o) => o.e.of === "solvent" && Math.abs(o.by - best.by) < same)[0] ?? best));
  const agrees = all.some((e) => e !== first.e && options.some((k) => k.e === e && Math.abs(k.by - first.by) < (moves(e) ? 4 * same : same)));
  // the line of water isn't from the sample either
  const odd = oddOne(peaks, first.q, f) && !all.some((e) => e !== first.e && Math.abs(e.at - first.q.at) < 0.03);
  // so near its place, the list takes it for the solvent anyway
  const weak = H && !isWater(solvent) && Math.abs(first.by) > first.e.near && !agrees && !odd && middle(first.e, first.q) < 1.5;
  return { name: first.e.name, at: first.q.at, should: first.e.at, by: first.by, ...(weak && { weak }) };
}

/**
 * How many units of area make one proton, so that as many integrals as possible are near whole numbers, and those as
 * small as they can be. Tiny integrals are left out, as they come from impurities. Where the formula is known, `whole`
 * says how many protons there are in all: more than that is hardly possible, but a few can be hidden under water.
 */
export function perProton(areas: number[], whole?: { least: number; most: number }): number {
  const good = areas.filter((a) => a > 0);
  if (!good.length) return 1;
  const sample = good.filter((a) => a > 0.02 * Math.max(...good));
  const least = Math.min(...sample);
  // most signals of a molecule stand for one to three protons, however small those of its impurities are
  const usual = [...sample].sort((a, b) => a - b)[sample.length >> 1];
  // a few signals say little about what is usual
  const share = 0.06 * Math.min(1, sample.length / 7);
  const total = good.reduce((sum, a) => sum + a, 0);
  // never so much that a structure of something else spoils numbers that fit without it
  const off = (u: number) => (whole ? 0.4 * Math.min(1, (Math.max(0, Math.log(total / u / whole.most)) / 0.2) ** 2) + Math.min(0.3, 0.5 * Math.max(0, Math.log((whole.least * u) / total))) : 0);
  let best = { cost: Infinity, unit: least };
  // each of them could be the one that is right, and some are off because they are broad or lie on a neighbour
  for (const a of sample) {
    for (let n = 1; a / n > least / 9.5; n++) {
      for (let by = 0.97; by <= 1.0301; by += 0.01) {
        const u = (a / n) * by;
        const cost = sample.reduce((s, b) => {
          const v = b / u;
          const n = Math.max(1, Math.round(v));
          return s + Math.min(1, ((v - n) / (0.16 + 0.045 * n)) ** 2);
        }, 0) / sample.length + (0.05 * least) / u + share * Math.min(12, usual / u) + 2 * Math.abs(by - 1) + off(u);
        if (cost < best.cost) best = { cost, unit: u };
      }
    }
  }
  return best.unit;
}

/** Which of the shifts of an impurity are for this solvent. */
const columnOf = (solvent: string | undefined): number => LISTED.indexOf(isWater(solvent) ? "D2O" : (solvent ?? ""));

/** Why nothing can be said about impurities in this spectrum. Undefined if something can, or if nobody expects it. */
export function withoutList(nucleus: string, solvent: string | undefined): string | undefined {
  if ((nucleus !== "1H" && nucleus !== "13C") || columnOf(solvent) >= 0) return undefined;
  return solvent ? `There is no list of common impurities for ${SOLVENT[solvent]?.text ?? solvent}, so the program can\u2019t say whether there are any.` : "Choose the solvent under \u201cProcess the spectrum\u201d, and the program looks for common impurities.";
}

/** Impurities that would explain some of these peaks. Each of their fixed peaks has to be there. */
export function impurities(peaks: NmrPeak[], nucleus: string, solvent: string | undefined, off = 0): { name: string; at: number[] }[] {
  const column = columnOf(solvent);
  if (column < 0 || (nucleus !== "1H" && nucleus !== "13C")) return [];
  const near = nucleus === "1H" ? 0.02 : 0.15;
  const own = solvent ? SOLVENT[solvent] : undefined;
  return IMPURITIES.flatMap(({ name, H, C }) => {
    const fixed = ((nucleus === "1H" ? H : C) ?? []).filter((q) => !q.loose && q.at[column] !== null);
    if (!fixed.length) return [];
    // what the solvent hides can't be looked for
    const seen = fixed.filter((q) => !(nucleus === "1H" ? own?.H : own?.C)?.some((e) => Math.abs(e.at - q.at[column]!) < (nucleus === "1H" ? 0.04 : 0.8)));
    if (!seen.length) return [];
    const at = seen.map((q) => peaks.filter((k) => Math.abs(k.at + off - q.at[column]!) <= near + (q.shape === "s" || q.shape === "br s" || nucleus !== "1H" ? 0 : 0.03)).sort((a, b) => b.height - a.height)[0]?.at);
    return at.every((v) => v !== undefined) ? [{ name, at: at as number[] }] : [];
  });
}
