import { multiplet, multipletAs, neighbours, type Multiplet } from "./multiplet";
import { quiet } from "./nmr";
import type { Points } from "./process";
import { IMPURITIES, SEVEN, SOLVENT } from "./shifts";

/* Finding the lines of an NMR spectrum, putting them together to signals, and measuring those. */

export interface NmrPeak {
  /** In ppm. */
  at: number;
  height: number;
  /** At half its height, in Hz. */
  width: number;
}

/** Of a peak that isn't from the sample. */
export type Known = { of: "solvent" | "water" | "reference"; name: string };

export interface Found {
  peaks: NmrPeak[];
  noise: number;
}

/** Water makes a narrow line where it hardly dissolves, and can make a very wide one where it swaps its protons. */
const DRY = ["CDCl3", "CD2Cl2", "C6D6", "toluene-d8"];

/** What the solvent and the reference give in a spectrum. */
export type Expected = Known & {
  at: number;
  /** How far from there it may be, in ppm. */
  near: number;
  shape: string;
  /** How wide its lines are at most, in Hz. Something wider at the same place is from the sample, such as a ligand on a dot. */
  wide: number;
};

/** Is this peak at most as wide as the solvent's could be? If all lines of a spectrum are wide, so are those of the solvent. */
export const fits = (e: Expected, width: number, narrow = 0): boolean => width <= Math.max(e.wide, 2.5 * narrow);
export const narrowest = (peaks: { width: number }[]): number => (peaks.length ? Math.min(...peaks.map((q) => q.width)) : 0);

/** What the solvent and the reference give in the spectrum of this nucleus. */
export function expected(nucleus: string, solvent: string | undefined): Expected[] {
  const s = solvent ? SOLVENT[solvent] : undefined;
  const H = nucleus === "1H";
  const out: Expected[] = [];
  if (!H && nucleus !== "13C") return out;
  for (const p of (H ? s?.H : s?.C) ?? []) out.push({ of: "solvent", name: H ? s!.residual : s!.text, at: p.at, near: H ? 0.05 : 0.8, shape: p.shape, wide: !H ? 40 : p.at === s!.water ? 40 : 20 });
  if (H && s && s.water !== s.H[0].at) out.push({ of: "water", name: "water", at: s.water, near: 0.1, shape: "s", wide: DRY.includes(solvent!) ? 15 : 80 });
  out.push({ of: "reference", name: "TMS", at: 0, near: H ? 0.03 : 0.3, shape: "s", wide: 10 });
  return out;
}

/** What a peak at this shift is likely to be, if it isn't from the sample. */
export function knownAt(at: number, nucleus: string, solvent: string | undefined, width = 0, narrow = 0): Known | undefined {
  const near = expected(nucleus, solvent).filter((e) => Math.abs(e.at - at) <= e.near && fits(e, width, narrow)).sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0];
  return near && { of: near.of, name: near.name };
}

/**
 * All lines that stand clear of the noise and are at least the share `least` as tall as the tallest of the sample.
 * Ripples beside a very tall line come from the end of the recording and are left out.
 */
export function findPeaks(p: Points, mhz: number, least = 0.01, apart: (q: NmrPeak, narrow: number) => boolean = () => false): Found {
  const { x, y } = p;
  const n = x.length;
  const noise = quiet(y);
  const hz = n > 1 ? ((x[n - 1] - x[0]) / (n - 1)) * (mhz || 1) : 1;
  const all: (NmrPeak & { i: number })[] = [];
  // the ends are where the filter of the spectrometer bends the baseline
  const edge = Math.round(n * 0.015);
  for (let i = Math.max(1, edge); i < n - 1 - edge; i++) {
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
    let [l, r] = [i, i];
    while (l > 0 && y[l] > v / 2) l--;
    while (r < n - 1 && y[r] > v / 2) r++;
    const part = (k: number, o: number) => (y[k] === y[o] ? 0 : (v / 2 - y[k]) / (y[o] - y[k]));
    // where a neighbour hides one side, the other one says how wide the line is
    const [toLeft, toRight] = [i - l - part(l, l + 1), r - i - part(r, r - 1)];
    // on the side of a broad signal, noise alone makes tops, but they hardly rise above what is around them
    if (v - Math.max(low, right) < 12 * noise) {
      const [near, far] = [1, 4].map((k) => Math.ceil(k * Math.max(2, Math.min(toLeft, toRight) * 2)));
      let [sum, count] = [0, 0];
      for (let k = near; k <= far; k++) for (const o of [i - k, i + k]) if (o >= 0 && o < n) [sum, count] = [sum + y[o], count + 1];
      if (v - sum / (count || 1) < 6 * noise) continue;
    }
    const half = 2 * Math.min(toLeft + off, toRight - off);
    // one over the height of a line is a parabola, which three points give exactly. That counts where there are few.
    const [p, q] = [(1 / y[i + 1] - 1 / y[i - 1]) / 2, (1 / y[i - 1] - 2 / v + 1 / y[i + 1]) / 2];
    const exact = half < 8 && y[i - 1] > 0 && y[i + 1] > 0 && q > 0 ? 2 * Math.sqrt((1 / v - (p * p) / (4 * q)) / q) : NaN;
    all.push({ i, at: x[i] + off * (x[1] - x[0]), height: v, width: (Math.abs(exact / half - 1) < 0.3 ? exact : half) * hz });
  }
  const narrow = narrowest(all);
  const top = Math.max(0, ...all.filter((q) => !apart(q, narrow)).map((q) => q.height));
  const tall = [...all].sort((a, b) => b.height - a.height).slice(0, 12);
  const kept = all.filter((q) => q.height >= least * (top || 1) && !tall.some((t) => {
    if (t === q || q.height > 0.05 * t.height) return false;
    const d = (Math.abs(t.at - q.at) * (mhz || 1)) / Math.max(t.width, 2 * hz);
    return q.height < (0.25 * t.height) / (1 + d) && d < 20;
  }));
  return { peaks: kept.map(({ at, height, width }) => ({ at, height, width })), noise };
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
 * has to move to be right.
 */
export function signalsOf(p: Points, found: Found, nucleus: string, mhz: number, solvent?: string, off = 0): Signal[] {
  const { peaks, noise } = found;
  const f = mhz || 1;
  const groups: NmrPeak[][] = [];
  for (const q of peaks) {
    const last = groups[groups.length - 1];
    // carbon is recorded without its couplings, except for those of the solvent
    const reach = nucleus === "13C" ? (solventNear(q.at + off, nucleus, solvent) ? 40 : 0) : 20;
    if (last && (q.at - last[last.length - 1].at) * f < reach) last.push(q);
    else groups.push([q]);
  }
  const step = p.x[1] - p.x[0];
  const index = (ppm: number) => Math.min(p.x.length - 1, Math.max(0, Math.round((ppm - p.x[0]) / step)));
  const low = (a: number, b: number) => p.y.subarray(index(a), index(b) + 1).reduce((m, v) => Math.min(m, v), Infinity);
  const all = groups.flatMap((g) => (nucleus === "13C" ? [g] : parted(g, f, low)));
  return all.map((g, k): Signal => {
    const width = Math.max(...g.map((q) => q.width));
    const tall = Math.max(...g.map((q) => q.height));
    // most of a line lies within some widths of its middle, but the foot of a tall one can go on under others
    const most = Math.max(4, Math.min(30, 12 * width), 6 * width) / f;
    const [before, after] = [all[k - 1], all[k + 1]];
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
    const [a, b] = [g[0], g[g.length - 1]];
    const from = walk(a.at, -1, before ? before[before.length - 1].at : -Infinity);
    const to = walk(b.at, 1, after ? after[0].at : Infinity);
    const known = knownOf(g, nucleus, solvent, off, narrowest(peaks));
    return { from, to, peaks: g, ...(known && { known }) };
  }).map((s, k, list) => {
    // two neighbours share the place between them
    const next = list[k + 1];
    if (next && next.from < s.to) {
      const half = (s.to + next.from) / 2;
      [s.to, next.from] = [half, half];
    }
    return s;
  });
}

const solventNear = (at: number, nucleus: string, solvent?: string): boolean => expected(nucleus, solvent).some((e) => e.of === "solvent" && Math.abs(e.at - at) < e.near);

/** The solvent, water or the reference, when that is most of a signal. */
export function knownOf(g: NmrPeak[], nucleus: string, solvent?: string, off = 0, narrow = 0): Known | undefined {
  const tall = g.reduce((a, b) => (b.height > a.height ? b : a));
  const known = knownAt(tall.at + off, nucleus, solvent, tall.width, narrow);
  if (!known) return undefined;
  if (known.of === "solvent" && nucleus !== "1H") return known;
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

/** A known peak that isn't where it belongs, and how far the spectrum has to move to put it there. */
export interface Misplaced {
  name: string;
  at: number;
  should: number;
  by: number;
}

/**
 * Where the peak of the solvent, of water in it, or of TMS is. The spectrum can be a little off as a whole, so of
 * several possible peaks those count that agree with one another.
 */
export function misplaced(found: Found, nucleus: string, mhz: number, solvent: string | undefined): Misplaced | null {
  const H = nucleus === "1H";
  const reach = H ? 0.35 : 3;
  const all = expected(nucleus, solvent);
  const f = mhz || 1;
  const { peaks } = found;
  // the three lines of CDCl3 are equally high, and the middle one counts
  const middle = (q: NmrPeak): number => {
    const beside = (way: 1 | -1) => peaks.some((o) => Math.abs((o.at - q.at) * f * way - 32.1) < 2 && o.height > 0.5 * q.height && o.height < 2 * q.height);
    return beside(1) && beside(-1) ? 2 : 1;
  };
  const narrow = narrowest(peaks);
  const near = (e: (typeof all)[number]) => peaks.filter((q) => Math.abs(q.at - e.at) < reach && fits(e, q.width, narrow)).map((q) => ({ e, q, by: e.at - q.at, weight: (e.of === "solvent" ? 2 : 1) * (!H && e.name === "CDCl_{3}" ? middle(q) : 1) }));
  const options = all.flatMap(near);
  // water moves with what is dissolved, so it doesn't count except in D2O, where there is nothing else
  const firm = options.filter((o) => o.e.of === "solvent" || (o.e.of === "reference" && o.q.height > 0.02 * Math.max(...peaks.map((q) => q.height))));
  if (!firm.length) return null;
  const same = H ? 0.012 : 0.12;
  const tall = Math.max(...peaks.map((q) => q.height));
  const score = (o: (typeof firm)[number]) => [...new Set(all)].reduce((s, e) => s + Math.max(0, ...options.filter((k) => k.e === e && Math.abs(k.by - o.by) < (e.of === "water" ? 4 * same : same)).map((k) => (k.e.of === "water" ? 0.5 : k.weight))), 0) + 0.5 * Math.sqrt(o.q.height / tall) - (1.2 * Math.abs(o.by)) / reach;
  const best = firm.reduce((a, b) => (score(b) > score(a) ? b : a));
  const first = best.e.of === "solvent" ? best : (firm.filter((o) => o.e.of === "solvent" && Math.abs(o.by - best.by) < same)[0] ?? best);
  return { name: first.e.name, at: first.q.at, should: first.e.at, by: first.by };
}

/**
 * How many units of area make one proton, so that as many integrals as possible are near whole numbers, and those as
 * small as they can be. Tiny integrals are left out, as they come from impurities.
 */
export function perProton(areas: number[]): number {
  const good = areas.filter((a) => a > 0);
  if (!good.length) return 1;
  const sample = good.filter((a) => a > 0.02 * Math.max(...good));
  const least = Math.min(...sample);
  // most signals of a molecule stand for one to three protons, however small those of its impurities are
  const usual = [...sample].sort((a, b) => a - b)[sample.length >> 1];
  let best = { cost: Infinity, unit: least };
  // each of them could be the one that is right, and some are off because they are broad or lie on a neighbour
  for (const a of sample) {
    for (let n = 1; a / n > least / 9.5; n++) {
      for (let by = 0.97; by <= 1.0301; by += 0.01) {
        const u = (a / n) * by;
        const cost = sample.reduce((s, b) => {
          const v = b / u;
          const whole = Math.max(1, Math.round(v));
          return s + Math.min(1, ((v - whole) / (0.16 + 0.045 * whole)) ** 2);
        }, 0) / sample.length + (0.05 * least) / u + 0.06 * Math.min(12, usual / u) + 2 * Math.abs(by - 1);
        if (cost < best.cost) best = { cost, unit: u };
      }
    }
  }
  return best.unit;
}

/** Impurities that would explain some of these peaks. Each of their fixed peaks has to be there. */
export function impurities(peaks: NmrPeak[], nucleus: string, solvent: string | undefined, off = 0): { name: string; at: number[] }[] {
  const column = SEVEN.indexOf(solvent as (typeof SEVEN)[number]);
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
