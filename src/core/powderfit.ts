import { weightOf } from "./formula";
import type { Crystal } from "./lattice";
import { errors, heights, likeness, minimise, type Problem, type Solution } from "./leastsq";
import { combine, envelopeOf, freeIn, gridOf, pattern, powderLines, tubeOf, volume, withFree, inverseSpacing, type Grid, type PowderLine } from "./powder";
import type { Points } from "./process";
import type { Radiation } from "./types";
import { uncertainty } from "./xrdpeaks";

/*
 * A whole powder pattern worked out from crystal structures and fitted to a measured one, after H. M. Rietveld (J. Appl.
 * Crystallogr. 1969, 2, 65). The atoms stay where they are in the cell. What changes is the cell, the size of the crystals,
 * how much there is of each kind, and the background.
 */

export interface PatternInput {
  crystals: Crystal[];
  /** In degrees; the whole pattern if left out. */
  range?: [number, number];
  /** How many terms the background has besides its level. */
  terms: number;
  /** Width of a line of large crystals, in degrees. */
  instrument: number;
  /** The sample may lie above or below the right height, which moves lines by an amount that goes with cos θ. */
  height: boolean;
  /** Spacings differ within the crystals. */
  strain: boolean;
  /** Each line has a strength of its own, for crystals that lie in the same direction. */
  loose: boolean;
}

export interface Known {
  v: number;
  error: number;
}

export interface PhaseFit {
  crystal: Crystal;
  /** Å and degrees. */
  cell: number[];
  /** Uncertainties of the same six, 0 for those that symmetry fixes. */
  cellErrors: number[];
  /** How wide small crystals make the lines, at half height in 1/Å. Sizes follow from it. */
  width: Known;
  /** The lines are hardly wider than those of the instrument. Only the most that `width` could be is known then: all of theirs, which is this. */
  limit?: number;
  /** The width of the instrument in the middle of the pattern, in the same unit. */
  instrument: number;
  /** Δd/d. */
  strain?: Known;
  /** By weight, of all that is crystalline. */
  share: Known;
  part: Float64Array;
  /** Where its lines are, in degrees, and which planes give them. */
  lines: { at: number; hkl: string; strength: number }[];
}

export interface PatternFit {
  x: Float64Array;
  y: Float64Array;
  total: Float64Array;
  under: Float64Array;
  /** Differences in units of the uncertainties. */
  residuals: Float64Array;
  phases: PhaseFit[];
  /** How far lines are moved at θ = 0, in degrees. */
  shift?: Known;
  /** In Å². */
  B: Known;
  /** Weighted differences over the weighted readings, and the least that noise would leave. */
  rwp: number;
  expected: number;
  alike: number;
  radiation: Radiation;
}

/** The most the cell can grow or shrink from that of the database. */
const REACH = 0.05;
const MOST_LINES = 90;

interface Ready {
  p: Points;
  weight: Float64Array;
  by: number;
}

/** Readings averaged until there are at most `most`. */
function thinned(p: Points, sigma: Float64Array, most: number): Ready {
  const by = Math.max(1, Math.ceil(p.x.length / most));
  const n = Math.floor(p.x.length / by);
  const [x, y, weight] = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let k = i * by; k < (i + 1) * by; k++) {
      x[i] += p.x[k] / by;
      y[i] += p.y[k] / by;
      v += sigma[k] ** 2;
    }
    weight[i] = by / Math.sqrt(v);
  }
  return { p: { x, y }, weight, by };
}

/** A smooth background, and the rise towards the direct beam that air gives. */
export function backgrounds(x: Float64Array, terms: number): Float64Array[] {
  const [a, b] = [x[0], x[x.length - 1]];
  const u = x.map((v) => Math.acos(Math.min(1, Math.max(-1, (2 * v - a - b) / (b - a)))));
  return [...Array.from({ length: terms + 1 }, (_, k) => u.map((v) => Math.cos(k * v))), ...(a < 20 ? [x.map((v) => 10 / Math.max(v, 1))] : [])];
}

interface Phase {
  crystal: Crystal;
  cell: number[];
  free: number[];
  lines: PowderLine[];
  envelope(s: number): number;
}

const angstrom = (c: Crystal): number[] => [...c.cell.slice(0, 3).map((v) => 10 * v), ...c.cell.slice(3)];

function phaseOf(crystal: Crystal, last: number, r: Radiation): Phase {
  const cell = angstrom(crystal);
  const to = ((2 * Math.sin((last * Math.PI) / 360)) / r.first) * (1 + REACH);
  const envelope = envelopeOf(crystal, tubeOf(r));
  return { crystal, cell, free: freeIn(cell), envelope, lines: powderLines(crystal, to, tubeOf(r)).map((l) => ({ ...l, power: l.power / envelope(l.s) })) };
}

/** Values of one phase: changes of its free lengths (relative) and angles (relative), then the widths, then strain. */
const perPhase = (f: Phase, o: PatternInput) => f.free.length + 2 + (o.strain ? 1 : 0);

function movedLines(f: Phase, by: number[]): PowderLine[] {
  const at = inverseSpacing(withFree(f.cell, f.free.map((place, i) => f.cell[place] * (1 + by[i]))));
  return f.lines.map((l) => ({ ...l, s: at(l.hkl) }));
}

/** Everything that the search changes, in one list: phase by phase, then B, then the shift. */
function problemOf(q: Ready, phases: Phase[], r: Radiation, o: PatternInput, start: number[][], B: number, shift: number): Problem {
  const base = backgrounds(q.p.x, o.terms);
  const loose = o.loose && phases.length === 1;
  const setting = (d: number): { shift: number; grid: Grid; over: Float64Array[] } => {
    // lines of a sample at the wrong height move by an amount that goes with cos θ
    const grid = gridOf(d ? q.p.x.map((v) => v - d * Math.cos((v * Math.PI) / 360)) : q.p.x, r);
    return { shift: d, grid, over: phases.map((f) => grid.s[0].at.map(f.envelope)) };
  };
  const plain = setting(0);
  let moved = plain;
  const settingAt = (d: number) => (d === 0 ? plain : moved.shift === d ? moved : (moved = setting(d)));
  // most of the time only one phase changes, so the others are kept
  const kept = phases.map(() => new Map<string, Float64Array[]>());
  const curveOf = (k: number, v: number[], b: number, d: number): Float64Array[] => {
    const key = [...v, b, d].join();
    const had = kept[k].get(key);
    if (had) return had;
    const f = phases[k];
    const m = f.free.length;
    const lines = movedLines(f, v);
    const wide = { gauss: v[m], lorentz: v[m + 1], strain: o.strain ? v[m + 2] : 0 };
    const { grid, over } = settingAt(d);
    const out = loose ? lines.map((l) => pattern([l], grid, wide, o.instrument, b, over[k])) : [pattern(lines, grid, wide, o.instrument, b, over[k])];
    if (kept[k].size > 3) kept[k].delete(kept[k].keys().next().value!);
    kept[k].set(key, out);
    return out;
  };
  const sizes = phases.map((f) => perPhase(f, o));
  const limits: [number, number][] = phases.flatMap((f): [number, number][] => [...f.free.map((): [number, number] => [-REACH, REACH]), [0, 0.2], [0, 0.2], ...(o.strain ? [[0, 0.05] as [number, number]] : [])]);
  return {
    y: q.p.y,
    weight: q.weight,
    start: [...start.flat(), B, ...(o.height ? [shift] : [])],
    limits: [...limits, loose ? [0.5, 0.5] : [0, 6], ...(o.height ? [[-0.6, 0.6] as [number, number]] : [])],
    step: [...phases.flatMap((f) => [...f.free.map(() => 2e-5), 2e-5, 2e-5, ...(o.strain ? [2e-5] : [])]), 0.02, ...(o.height ? [1e-3] : [])],
    positive: loose ? phases[0].lines.length : phases.length,
    curves(p) {
      const last = p.length - (o.height ? 2 : 1);
      let from = 0;
      return [...phases.flatMap((_, k) => curveOf(k, p.slice(from, (from += sizes[k])), p[last], o.height ? p[last + 1] : 0)), ...base];
    },
  };
}

/** Which cell and width suit a phase roughly, given curves that are there already. */
function guesses(q: Ready, f: Phase, r: Radiation, o: PatternInput, others: Float64Array[]): { start: number[]; sum: number }[] {
  const grid = gridOf(q.p.x, r);
  const over = grid.s[0].at.map(f.envelope);
  const base = [...others, ...backgrounds(q.p.x, o.terms)];
  const m = f.free.length;
  const out: { start: number[]; sum: number }[] = [];
  // from wide lines, which find their place from far away, to narrow ones
  for (const width of [0.045, 0.02, 0.009, 0.004]) {
    const step = Math.min(0.01, Math.max(0.0015, width * 1.6));
    const tried: typeof out = [];
    for (let by = -0.03; by <= 0.0301; by += step) {
      const lines = movedLines(f, f.free.map((place) => (place < 3 ? by : 0)));
      const curves = [pattern(lines, grid, { gauss: 0.7 * width, lorentz: 0.45 * width }, o.instrument, 0.6, over), ...base];
      const h = heights(curves, q.p.y, q.weight, 1 + others.length);
      let sum = 0;
      for (let i = 0; i < q.p.y.length; i++) {
        let v = q.p.y[i];
        for (let k = 0; k < curves.length; k++) v -= h[k] * curves[k][i];
        sum += (v * q.weight[i]) ** 2;
      }
      tried.push({ start: [...Array.from({ length: m }, (_, i) => (f.free[i] < 3 ? by : 0)), 0.7 * width, 0.45 * width, ...(o.strain ? [0.0005] : [])], sum });
    }
    out.push(...tried.sort((a, b) => a.sum - b.sum).slice(0, 2));
  }
  return out.sort((a, b) => a.sum - b.sum);
}

/** Fit the pattern of these crystals to the readings. Null when there is too little to fit. */
export function fitPattern(all: Points, r: Radiation, o: PatternInput): PatternFit | null {
  const [from, to] = o.range ?? [-Infinity, Infinity];
  const inside = all.x.reduce<[number, number]>(([a, b], v, i) => (v >= Math.max(from, 1) && v <= to ? [Math.min(a, i), Math.max(b, i + 1)] : [a, b]), [Infinity, 0]);
  if (inside[1] - inside[0] < 60) return null;
  const p = { x: all.x.subarray(...inside), y: all.y.subarray(...inside) };
  if (!p.y.every(Number.isFinite)) return null;
  const sigma = uncertainty(all).subarray(...inside);
  const phases = o.crystals.filter((c) => c.atoms?.length).map((c) => phaseOf(c, p.x[p.x.length - 1], r));
  if (!phases.length || (o.loose && phases[0].lines.length > MOST_LINES)) return null;

  const rough = thinned(p, sigma, 700);
  const fixed: PatternInput = { ...o, loose: false, height: false, strain: false };
  /** The best start for each phase, found one after the other. */
  const starts: number[][] = [];
  const drawn: Float64Array[] = [];
  phases.forEach((f, k) => {
    const found = guesses(rough, f, r, fixed, drawn);
    let best: Solution | null = null;
    for (const g of found.slice(0, 4)) {
      const s = minimise(problemOf(rough, phases.slice(0, k + 1), r, fixed, [...starts, g.start], 0.6, 0), k ? 6 : 12);
      if (!best || s.sum < best.sum) best = s;
    }
    let at = 0;
    starts.length = 0;
    for (const f2 of phases.slice(0, k + 1)) starts.push(best!.p.slice(at, (at += perPhase(f2, fixed))));
    drawn.length = 0;
    drawn.push(...best!.curves.slice(0, k + 1));
  });
  if (o.strain) for (const s of starts) s.push(0.0005);

  const fine = thinned(p, sigma, 2500);
  const problem = problemOf(fine, phases, r, o, starts, 0.6, 0);
  const s = minimise(problem, 40);
  return describe(p, sigma, fine, phases, r, o, problem, s);
}

function describe(p: Points, sigma: Float64Array, q: Ready, phases: Phase[], r: Radiation, o: PatternInput, problem: Problem, s: Solution): PatternFit {
  const e = errors(problem, s);
  const free = Math.max(1, q.p.x.length - s.p.length - s.scale.filter(Boolean).length);
  const offs = q.p.y.map((v, i) => (v - s.curves.reduce((a, c, k) => a + s.scale[k] * c[i], 0)) * q.weight[i]);
  const alike = likeness(offs);
  const gof = Math.sqrt(s.sum / free);
  const worse = Math.max(1, gof) * Math.sqrt((1 + alike) / (1 - alike));
  const loose = o.loose && phases.length === 1;

  // the same curves at every reading
  const whole = problemOf({ p, weight: sigma.map((v) => 1 / v), by: 1 }, phases, r, o, [], 0, 0).curves(s.p);
  const first = loose ? phases[0].lines.length : phases.length;
  const sumOf = (k0: number, k1: number) => p.x.map((_, i) => {
    let v = 0;
    for (let k = k0; k < k1; k++) v += s.scale[k] * whole[k][i];
    return v;
  });
  const under = sumOf(first, whole.length);
  const parts = loose ? [sumOf(0, first)] : phases.map((_, k) => sumOf(k, k + 1));
  const total = under.map((v, i) => parts.reduce((a, c) => a + c[i], v));
  let [top, bottom] = [0, 0];
  for (let i = 0; i < p.x.length; i++) {
    top += ((p.y[i] - total[i]) / sigma[i]) ** 2;
    bottom += (p.y[i] / sigma[i]) ** 2;
  }

  let from = 0;
  const amounts: number[] = [];
  const out = phases.map((f, k): PhaseFit => {
    const m = f.free.length;
    const n = perPhase(f, o);
    const [v, u] = [s.p.slice(from, from + n), e.p.slice(from, from + n)];
    const first = from + m;
    from += n;
    const cell = withFree(f.cell, f.free.map((place, i) => f.cell[place] * (1 + v[i])));
    const cellErrors = [0, 0, 0, 0, 0, 0];
    f.free.forEach((place, i) => (cellErrors[place] = f.cell[place] * u[i] * worse));
    const { width } = combine(v[m], v[m + 1]);
    // how the width changes with each of the two parts
    const slope = (i: number) => (combine(v[m] + (i ? 0 : 1e-6), v[m + 1] + (i ? 1e-6 : 0)).width - width) / 1e-6;
    // the two parts trade against each other, so how they vary together counts as well
    const spread = [0, 1].reduce((sum, i) => sum + [0, 1].reduce((t, j) => t + slope(i) * slope(j) * (u[m + i] < Infinity && u[m + j] < Infinity ? e.both(first + i, first + j) : 0), 0), 0);
    const known = Math.sqrt(Math.max(spread, 0));
    const instrument = ((o.instrument * Math.PI) / 180) * (Math.cos(0.3) / r.first);
    const mass = f.crystal.atoms!.reduce((a, q2) => a + q2.share * weightOf(q2.element), 0);
    amounts.push(loose ? 1 : s.scale[k] * volume(cell) * mass);
    return {
      crystal: f.crystal,
      cell,
      cellErrors,
      width: { v: width, error: known ? known * worse : Infinity },
      limit: width < 0.4 * instrument ? width + instrument : undefined,
      instrument,
      strain: o.strain ? { v: v[m + 2], error: u[m + 2] * worse } : undefined,
      share: { v: 0, error: loose ? 0 : (e.scale[k] / s.scale[k]) * worse },
      part: parts[k],
      lines: movedLines(f, v).flatMap((l, i) => {
        const sin = (l.s * r.first) / 2;
        const at = sin < 1 ? (2 * Math.asin(sin) * 180) / Math.PI : NaN;
        const strength = (loose ? s.scale[i] * l.power : l.power) * f.envelope(l.s);
        return at >= p.x[0] && at <= p.x[p.x.length - 1] ? [{ at, hkl: l.hkl.join(" "), strength: strength * lorentzAt(at) }] : [];
      }),
    };
  });
  const amount = amounts.reduce((a, b) => a + b, 0) || 1;
  out.forEach((f, k) => {
    const v = amounts[k] / amount;
    f.share = { v, error: v * (1 - v) * Math.hypot(...out.map((g) => (Number.isFinite(g.share.error) ? g.share.error : 1))) };
  });
  const last = s.p.length - (o.height ? 2 : 1);
  return {
    x: p.x,
    y: p.y,
    total,
    under,
    residuals: p.y.map((v, i) => (v - total[i]) / sigma[i]),
    phases: out,
    shift: o.height ? { v: s.p[last + 1], error: e.p[last + 1] * worse } : undefined,
    B: { v: s.p[last], error: e.p[last] * worse },
    rwp: Math.sqrt(top / bottom),
    expected: Math.sqrt((p.x.length - s.p.length) / bottom),
    alike,
    radiation: r,
  };
}

function lorentzAt(twoTheta: number): number {
  const t = (twoTheta * Math.PI) / 360;
  return (1 + Math.cos(2 * t) ** 2) / (Math.sin(t) ** 2 * Math.cos(t));
}
