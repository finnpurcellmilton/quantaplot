import { columnOf, extremes, median, onAxes, rowOf, turned, type Grid } from "./grid";
import { valueAt } from "./process";
import type { Spectrum } from "./types";
import { isInfrared, isPhoton } from "./units";

/* Scans in two dimensions: an emission spectrum for each of many excitation wavelengths, or the other way round. */

/* ---------- which spectra belong to one scan ---------- */

/** Wavelengths that the other monochromator of a fluorescence spectrometer can stand at, in nm. */
export const isWavelength = (v: number): boolean => v >= 180 && v <= 1700;

const NUMBER = String.raw`(\d{3,4}(?:[.,]\d+)?)`;
/** "EX_250.00", "ex 350 nm", "Excitation: 400" and "λ_{em} = 520 nm". */
const NAMED = new RegExp(String.raw`(?<![a-z])(ex(?:c(?:it(?:ation|ed)?)?)?|em(?:ission)?)\.?[\s_:=@}-]*(?:at[\s_]*)?${NUMBER}(?!\d)(?:[\s_]*nm\b)?`, "i");
/** "350 nm ex". */
const AFTER = new RegExp(String.raw`(?<![\d.])${NUMBER}[\s_]*(?:nm)?[\s_]*(ex|em)(?![a-z])`, "i");
/** A title that is only a number, or a number in brackets behind a name, as HORIBA's software writes them. */
const BARE = new RegExp(String.raw`^\s*${NUMBER}\s*(?:nm)?\s*$`, "i");
const BRACKETS = new RegExp(String.raw`\(${NUMBER}(?:\s*nm)?\)\s*$`, "i");

interface Said {
  /** What is left of the name without the wavelength. */
  stem: string;
  at: number;
  /** What the name calls the wavelength. */
  of?: "ex" | "em";
}

/** The wavelength in the name of a spectrum. */
export function wavelengthIn(name: string): Said | null {
  const m = NAMED.exec(name) ?? AFTER.exec(name) ?? BARE.exec(name) ?? BRACKETS.exec(name);
  if (!m) return null;
  const [number, word] = /^\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
  const at = Number(number.replace(",", "."));
  if (!isWavelength(at)) return null;
  const stem = `${name.slice(0, m.index)}${name.slice(m.index + m[0].length)}`.replace(/^[\s_,;:-]+|[\s_,;:(-]+$/g, "");
  return { stem, at, ...(word && { of: word.toLowerCase().slice(0, 2) as "ex" | "em" }) };
}

/** "Excitation 300-500 nm" says what was scanned, and no wavelength that something stood at. */
const RANGE = /\d{3,4}([.,]\d+)?\s*(nm)?\s*(-|\u2013|\u2014|to|\.\.)\s*\d{3,4}([.,]\d+)?/gi;
/** People begin a scan a little below the wavelength of excitation, or end it a little past that of emission. */
const NEAR = 5;
/** What was scanned, where a name has the word for it and the wavelength of the other: "Emission (ex 980 nm)". */
const SCANNED = { ex: /(?<![a-z])em(ission)?\b(?![\s_:=@.-]*(at\s*)?\d)/i, em: /(?<![a-z])(ex(c(itation)?)?|PLE)\b(?![\s_:=@.-]*(at\s*)?\d)/i };
/** Light of this wavelength and above is what up-conversion is excited with, to give off visible light. */
const INFRARED = 780;

/**
 * What was scanned from one wavelength to another, where the name of the spectrum gives the one that the other half of
 * the spectrometer stood at. Light comes out at longer wavelengths than it goes in, so "Excitation 400 nm" over a scan
 * from 470 to 700 nm names an emission spectrum. Null for a wavelength inside the scan, which can be that of a band.
 */
export function scannedBy(name: string, from: number, to: number): { kind: "emission" | "excitation"; fixed?: number } | null {
  const text = name.replace(RANGE, " ");
  const said = wavelengthIn(text);
  if (!said?.of) return null;
  const { at, of } = said;
  if ((of === "ex" && at <= from + NEAR) || SCANNED[of].test(text)) return { kind: of === "ex" ? "emission" : "excitation", fixed: at };
  if (of === "em" && at >= to - NEAR) return { kind: "excitation", fixed: at };
  // the word fits the scan, and the wavelength is that at which it was watched
  return /\d\s*nm\b/i.test(text) && (at > to || at < from) && !(of === "ex" && at >= INFRARED) ? { kind: of === "ex" ? "excitation" : "emission" } : null;
}

/** Fewer spectra than this are looked at one by one. */
const FEWEST = 5;

/** Signals that watch the lamp, in HORIBA's names. */
const LAMP = /^R\d?c?$/i;

/** Scattered light reaches this far from the wavelength of excitation, in nm. */
const BESIDE = 25;

/**
 * Which way a scan was recorded, by the side that has the signal: light only comes out at longer wavelengths than it goes
 * in. Null where one side was hardly recorded, or neither stands out.
 */
function brighter(run: { s: Spectrum; at: number }[]): "emission" | "excitation" | null {
  const sides = { above: [] as number[], below: [] as number[] };
  for (const { s, at } of run) {
    if (s.xUnit !== "nm") return null;
    s.x.forEach((x, i) => Math.abs(x - at) > BESIDE && Number.isFinite(s.y[i]) && sides[x > at ? "above" : "below"].push(s.y[i]));
  }
  const few = 0.1 * (sides.above.length + sides.below.length);
  if (sides.above.length < few || sides.below.length < few) return null;
  // the brightest twentieth of each side, above what is usual there
  const height = (v: number[]) => {
    const sorted = Float64Array.from(v).sort();
    return sorted[Math.floor(0.95 * (sorted.length - 1))] - sorted[Math.floor(0.2 * (sorted.length - 1))];
  };
  const [above, below] = [height(sides.above), height(sides.below)];
  return above > 2 * below ? "emission" : below > 2 * above ? "excitation" : null;
}

/**
 * Find the scans among the spectra of one file, by the wavelengths in their names. Each spectrum of a scan gets the
 * name of the scan and its own wavelength, and the others stay as they are.
 */
export function withScans(list: Spectrum[]): Spectrum[] {
  const groups = new Map<string, { s: Spectrum; said: Said }[]>();
  for (const s of list) {
    if (s.scan !== undefined || !isPhoton(s.xUnit) || isInfrared(s) || !["emission", "excitation", "other"].includes(s.kind)) continue;
    const said = wavelengthIn(s.name);
    if (!said) continue;
    // a word beside the wavelength says what was scanned, whatever each of them was taken for
    const key = [said.stem, said.of ?? s.kind, s.xUnit].join("|");
    groups.set(key, [...(groups.get(key) ?? []), { s, said }]);
  }
  const names = new Set(list.map((s) => s.scan).filter((s) => s !== undefined));
  const found = new Map<Spectrum, Spectrum>();
  for (const all of groups.values()) {
    // the same wavelength again is the next scan
    const runs: (typeof all)[] = [];
    for (const m of all) {
      const free = runs.find((r) => !r.some((q) => q.said.at === m.said.at));
      if (free) free.push(m);
      else runs.push([m]);
    }
    for (const run of runs) {
      if (run.length < FEWEST) continue;
      const at = run.map((m) => m.said.at).sort((a, b) => a - b);
      const { stem, of } = run[0].said;
      const steps = at.slice(1).map((v, i) => v - at[i]);
      // numbers without a word beside them could be anything, but a scan goes in even steps
      if (!of && !steps.every((v) => Math.abs(v - steps[0]) < 0.05 * steps[0])) continue;
      const { kind } = run[0].s;
      const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
      // light comes out at longer wavelengths than it goes in, so that side has the signal where both were scanned
      const guess = brighter(run.map((m) => ({ s: m.s, at: m.said.at }))) ?? (mean(at) > mean(run.map((m) => (m.s.x[0] + m.s.x[m.s.x.length - 1]) / 2)) && run[0].s.xUnit === "nm" ? "excitation" : "emission");
      const as = of === "ex" ? "emission" : of === "em" ? "excitation" : kind === "other" ? guess : kind;
      const own = stem || run[0].s.source.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");
      let name = own;
      for (let n = 2; names.has(name); n++) name = `${own} (${n})`;
      names.add(name);
      for (const m of run) found.set(m.s, { ...m.s, ...(!m.said.stem && { name: `${m.said.at} nm` }), kind: kind === "other" && LAMP.test(stem) ? "other" : as, fixed: m.said.at, scan: name });
    }
  }
  return list.map((s) => found.get(s) ?? s);
}

/* ---------- scattered light ---------- */

/**
 * Light that the sample scatters: at the excitation wavelength, and shifted by a vibration of the solvent. A grating also
 * sends light of a half and a third of the wavelength the same way. Behind the sample, that puts scattered light at two and
 * three times the excitation wavelength. In front of the sample, it lets in light of half the wavelength.
 */
export interface Scatter {
  of: Order | "raman";
  /** Half the width of what is left out, in nm. */
  half: number;
  /** The Raman shift, in cm⁻¹. */
  shift?: number;
}

type Order = "first" | "second" | "third" | "half";
const TIMES: Record<Order, number> = { first: 1, second: 2, third: 3, half: 0.5 };

/** Where scattered light arrives for an excitation wavelength, both in nm. */
export const scatterAt = (s: Pick<Scatter, "of" | "shift">, excitation: number): number => (s.of === "raman" ? 1 / (1 / excitation - (s.shift ?? 0) * 1e-7) : TIMES[s.of] * excitation);

/** The stretching of O–H in water and of C–H in organic solvents, in cm⁻¹. */
export const RAMAN: Record<string, { shift: number; name: string }> = {
  water: { shift: 3400, name: "water" },
  organic: { shift: 2920, name: "the C\u2013H bonds of the solvent" },
};

/** How far to either side to look for scattered light, in nm. */
const REACH = 30;

/**
 * Half the width of the band of scattered light, in nm, or null when there is none to see. The excitation goes up
 * along y, and the emission along x. What all spectra have in common at the same distance from their excitation
 * wavelength is scattered light. Nothing fluoresces at shorter wavelengths, so that side shows its width best.
 */
export function scatterHalf(g: Grid, of: Order): number | null {
  // excitation spectra are read in finer steps along the excitation, so the width shows best that way. Turned around with
  // both axes backwards, the scattered light and the side without fluorescence are where they were
  const times = TIMES[of];
  const each = (v: Float64Array) => (v[v.length - 1] - v[0]) / Math.max(1, v.length - 1);
  if (times * each(g.y) < 0.75 * each(g.x)) return bandHalf(turned(onAxes(g, (x) => -x, (y) => -times * y)), of, (v) => v);
  return bandHalf(g, of, (ex) => scatterAt({ of }, ex));
}

function bandHalf(g: Grid, of: Order, place: (y: number) => number): number | null {
  const [x0, x1] = [g.x[0], g.x[g.x.length - 1]];
  const step = Math.max((x1 - x0) / (g.x.length - 1), 0.5);
  const rows = Array.from(g.y, (ex, j) => ({ row: rowOf(g, j), at: place(ex), j })).filter(({ at }) => at >= x0 && at <= x1);
  if (rows.length < 3) return null;
  const [, top] = extremes(g);
  // the highest of a few readings always stands out of the noise a little
  const near = rows.map(({ row, at, j }) => ({ row, at, noise: noiseOf(g, { i: Math.round((at - x0) / step), j }), tall: Math.max(...[-2, -1, 0, 1, 2].map((k) => valueAt(row, at + k * step)).filter(Number.isFinite)) })).filter((r) => r.tall > Math.max(0.002 * top, 5 * r.noise));
  if (near.length < Math.max(3, 0.3 * rows.length)) return null;
  const typical = (d: number) => median(near.map((r) => valueAt(r.row, r.at + d) / r.tall));
  const level = (sign: 1 | -1) => median(Array.from({ length: 6 }, (_, k) => typical(sign * (REACH / 2 + (k * REACH) / 10))));
  const [before, after] = [level(-1), level(1)];
  const base = Number.isFinite(before) ? before : after;
  if (!Number.isFinite(base) || base > (of === "first" ? 0.33 : 0.5) || (of !== "first" && after > 0.5)) return null;
  const sign = Number.isFinite(before) ? -1 : 1;
  // a line falls off to both sides, and the flank of a band only to one
  const beyond = Array.from({ length: Math.floor(REACH / step) }, (_, k) => typical((k + 1) * step)).filter(Number.isFinite);
  if (beyond.length && Math.min(...beyond) > 0.75) return null;
  let last = 1;
  for (let d = step; d <= REACH; d += step) {
    const v = typical(sign * d);
    if (!Number.isFinite(v)) break;
    if ((v - base) / (1 - base) < 0.02 || (sign > 0 && v > last && d > 2 * step)) return Math.min(REACH, Math.max(3, 2 * step, d + step));
    last = v;
  }
  return REACH / 2;
}

/**
 * The scattered light of a scan. Light of another order often only reaches a corner, with too few rows to measure its width.
 * It is then taken to be as wide as the light of the first order, where it stands well out of what is beside it.
 */
export function scatterIn(g: Grid): Scatter[] {
  const first = scatterHalf(g, "first");
  const corner = (of: Order, half: number): number | null => {
    const step = (g.x[g.x.length - 1] - g.x[0]) / (g.x.length - 1);
    const stands = Array.from(g.y, (ex, j) => ({ row: rowOf(g, j), at: scatterAt({ of }, ex) })).filter(({ at }) => at >= g.x[0] - step / 2 && at <= g.x[g.x.length - 1] + step / 2).map(({ row, at }) => {
      const values = Array.from(row.x, (x, i) => ({ off: Math.abs(x - at), y: row.y[i] })).filter((q) => Number.isFinite(q.y));
      const [on, beside] = [values.filter((q) => q.off <= step), values.filter((q) => q.off > half && q.off <= half + 3 * Math.max(step, half / 2))];
      return on.length > 0 && beside.length > 1 && Math.max(...on.map((q) => q.y)) > 3 * Math.max(...beside.map((q) => q.y), 0);
    });
    return stands.length > 0 && stands.length < 5 && stands.every(Boolean) ? half : null;
  };
  return (["first", "second", "third", "half"] as const).flatMap((of) => {
    const half = of === "first" ? first : (scatterHalf(g, of) ?? (first && corner(of, first)));
    return half ? [{ of, half }] : [];
  });
}

/** The grid without scattered light, which leaves gaps. */
export function without(g: Grid, all: Scatter[]): Grid {
  if (!all.length) return g;
  const nx = g.x.length;
  const z = g.z.slice();
  g.y.forEach((ex, j) => {
    for (const s of all) {
      const at = scatterAt(s, ex);
      for (let i = 0; i < nx; i++) if (Math.abs(g.x[i] - at) <= s.half) z[j * nx + i] = NaN;
    }
  });
  return { ...g, z };
}

/**
 * Gaps inside the rows bridged by a straight line, from the mean of a few readings on one side to that on the other. A
 * gap at the end of a row has only one side, so what was cut out of `whole` there gets that mean, and what was never
 * recorded stays empty.
 */
export function bridged(g: Grid, whole: Grid): Grid {
  const nx = g.x.length;
  const z = g.z.slice();
  for (let j = 0; j < g.y.length; j++) {
    const row = g.z.subarray(j * nx, (j + 1) * nx);
    for (let i = 0; i < nx; i++) {
      if (Number.isFinite(row[i])) continue;
      let to = i;
      while (to < nx && !Number.isFinite(row[to])) to++;
      if (i === 0 && to === nx) break;
      const side = (from: number, way: 1 | -1): [number, number] => {
        const some: number[] = [];
        for (let k = from; k >= 0 && k < nx && some.length < 3 && Number.isFinite(row[k]); k += way) some.push(k);
        const mean = (v: ArrayLike<number>) => some.reduce((sum, k) => sum + v[k], 0) / some.length;
        return [mean(g.x), mean(row)];
      };
      const [[x0, a], [x1, b]] = [side(i - 1, -1), side(to, 1)];
      for (let k = i; k < to; k++) if ((i > 0 && to < nx) || Number.isFinite(whole.z[j * nx + k])) z[j * nx + k] = i === 0 ? b : to === nx ? a : a + ((b - a) * (g.x[k] - x0)) / (x1 - x0);
      i = to;
    }
  }
  return { ...g, z };
}

/* ---------- the highest places ---------- */

export interface Summit {
  x: number;
  y: number;
  height: number;
  /** How far it stands above the pass to a higher one. */
  prominence: number;
  /** It lies on the first or last column, or row, so the real one may lie outside. */
  edgeX: boolean;
  edgeY: boolean;
}

/** A maximum between the readings. */
export interface Top {
  x: number;
  y: number;
  /** How far it moves, for each unit that the readings scatter by. */
  loose: number;
}

/** The top of a parabola through three points, as far as it lies between the outer two. */
function topOf(x: ArrayLike<number>, y: ArrayLike<number>, i: number): Top {
  if (i <= 0 || i >= x.length - 1 || ![y[i - 1], y[i], y[i + 1]].every(Number.isFinite)) return { x: x[i], y: y[i], loose: NaN };
  const [p, q] = [x[i - 1] - x[i], x[i + 1] - x[i]];
  const [a, b] = [y[i - 1] - y[i], y[i + 1] - y[i]];
  const curve = (a / p - b / q) / (p - q);
  const slope = a / p - curve * p;
  if (!(curve < 0)) return { x: x[i], y: y[i], loose: NaN };
  const at = Math.min(Math.max(-slope / (2 * curve), p), q);
  return { x: x[i] + at, y: y[i] + slope * at + curve * at * at, loose: 1 / (2 * -curve * Math.hypot(p, q)) };
}

/** Where a spectrum is highest: a parabola through the readings around the top that are above 80% of it. */
export function peakOf(p: { x: ArrayLike<number>; y: ArrayLike<number> }, i: number): Top {
  const n = p.x.length;
  let [a, b] = [i, i];
  while (a > 0 && p.y[a - 1] > 0.8 * p.y[i]) a--;
  while (b < n - 1 && p.y[b + 1] > 0.8 * p.y[i]) b++;
  // on both sides alike, as a band seldom is the same on both
  const reach = Math.min(i - a, b - i);
  if (reach < 2) return topOf(p.x, p.y, i);
  const [xs, ys]: number[][] = [[], []];
  for (let k = i - reach; k <= i + reach; k++) if (Number.isFinite(p.y[k])) xs.push(p.x[k] - p.x[i]), ys.push(p.y[k]);
  // least squares for c0 + c1 x + c2 x²
  const s = [0, 1, 2, 3, 4].map((k) => xs.reduce((t, x) => t + x ** k, 0));
  const t = [0, 1, 2].map((k) => xs.reduce((sum, x, q) => sum + x ** k * ys[q], 0));
  const det = (m: number[]) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
  const m = [s[0], s[1], s[2], s[1], s[2], s[3], s[2], s[3], s[4]];
  const by = (c: number) => det(m.map((v, k) => (k % 3 === c ? t[(k - c) / 3] : v))) / det(m);
  const [c0, c1, c2] = [by(0), by(1), by(2)];
  const at = -c1 / (2 * c2);
  return c2 < 0 && Math.abs(at) <= p.x[i + reach] - p.x[i] ? { x: p.x[i] + at, y: c0 + (c1 * at) / 2, loose: 1 / (2 * -c2 * Math.sqrt(s[2])) } : topOf(p.x, p.y, i);
}

/** Take the noise off: the mean of a reading and its neighbours along the row, a few times over. */
function calmed(g: Grid, times: number): Grid {
  const nx = g.x.length;
  let z = g.z;
  for (let t = 0; t < times; t++) {
    const next = z.slice();
    for (let j = 0; j < g.y.length; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i;
        const v = (z[k - 1] + 2 * z[k] + z[k + 1]) / 4;
        if (Number.isFinite(v)) next[k] = v;
      }
      // the ends have a neighbour on one side only
      for (const [k, beside] of [[j * nx, 1], [(j + 1) * nx - 1, -1]]) {
        const v = (z[k] + z[k + beside]) / 2;
        if (Number.isFinite(v)) next[k] = v;
      }
    }
    z = next;
  }
  return { ...g, z };
}

/**
 * How much readings scatter: from how far each lies off the line between its neighbours. Bright light scatters more than
 * weak light, and a row where the lamp is weak more than the others, so it is also asked for around one place in a row.
 */
function noiseOf(g: Grid, at?: { i: number; j: number }): number {
  const [nx, ny] = [g.x.length, g.y.length];
  const [i0, i1, j0, j1] = at ? [at.i - 15, at.i + 15, at.j, at.j] : [1, nx - 2, 0, ny - 1];
  const off: number[] = [];
  for (let j = j0; j <= j1; j++) {
    for (let i = Math.max(1, i0); i <= Math.min(nx - 2, i1); i++) off.push(Math.abs(g.z[j * nx + i] - (g.z[j * nx + i - 1] + g.z[j * nx + i + 1]) / 2));
  }
  return (1.4826 * median(off)) / Math.sqrt(1.5);
}

/**
 * The highest places, highest first. A place counts when it stands above the pass to a higher one by `least` of the
 * whole height, and by more than the noise there. Going down from the top, each reading joins the hill beside it; where two
 * hills meet, the lower one ends. `rough` is how many times more noise there is than neighbours show, as in smoothed spectra.
 */
export function summits(g: Grid, least = 0.05, rough = 1): Summit[] {
  const [nx, ny] = [g.x.length, g.y.length];
  if (nx < 3 || ny < 1) return [];
  // over about 4 nm, which is narrower than any band in solution
  const step = (g.x[nx - 1] - g.x[0]) / (nx - 1);
  const times = Math.min(8, Math.max(1, Math.round(4 / Math.max(step, 0.5))));
  const calm = calmed(g, times);
  const [lo, hi] = extremes(calm);
  if (!(hi > lo)) return [];
  const base = Math.max(lo, 0);
  const order = Array.from(calm.z.keys()).filter((k) => Number.isFinite(calm.z[k])).sort((a, b) => calm.z[b] - calm.z[a]);
  const hill = new Int32Array(nx * ny).fill(-1);
  const top: number[] = [];
  const pass: number[] = [];
  const into: number[] = [];
  const root = (h: number): number => {
    while (into[h] !== h) h = into[h] = into[into[h]];
    return h;
  };
  for (const k of order) {
    const [i, j] = [k % nx, Math.floor(k / nx)];
    const beside = new Set<number>();
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        const [p, q] = [i + di, j + dj];
        if (p >= 0 && q >= 0 && p < nx && q < ny && hill[q * nx + p] >= 0) beside.add(root(hill[q * nx + p]));
      }
    }
    if (!beside.size) {
      hill[k] = top.length;
      into.push(top.length);
      top.push(k);
      pass.push(NaN);
      continue;
    }
    const [tallest, ...others] = [...beside].sort((a, b) => calm.z[top[b]] - calm.z[top[a]]);
    hill[k] = tallest;
    for (const h of others) {
      pass[h] = calm.z[k];
      into[h] = tallest;
    }
  }
  return top
    .flatMap((k, h): Summit[] => {
      const [i, j] = [k % nx, Math.floor(k / nx)];
      const height = calm.z[k];
      const prominence = height - (Number.isFinite(pass[h]) ? pass[h] : base);
      if (prominence < least * (hi - base) || prominence < 3 * rough * noiseOf(g, { i, j })) return [];
      const across = peakOf(rowOf(calm, j), i);
      const up = topOf(g.y, columnOf(calm, i).y, j);
      // taking the noise off lowers a narrow band, so its height is that of the highest reading there
      const own = Math.max(...Array.from(rowOf(g, j).y.subarray(Math.max(0, i - times), i + times + 1)).filter(Number.isFinite));
      return [{ x: across.x, y: up.x, height: own, prominence, edgeX: i < 2 || i > nx - 3, edgeY: j === 0 || j === ny - 1 }];
    })
    .sort((a, b) => b.height - a.height);
}

/** In a row lower than this many times its noise, the highest reading can be anywhere on the band. */
const CLEAR = 10;

/** Where one row has its maximum, and how far noise can move that. */
export interface Crest {
  y: number;
  x: number;
  height: number;
  error: number;
}

/** Where each row has its maximum, for the rows that are high enough to tell. */
export function ridge(g: Grid, least = 0.1, rough = 1): Crest[] {
  const nx = g.x.length;
  const step = (g.x[nx - 1] - g.x[0]) / (nx - 1);
  const calm = calmed(g, Math.min(8, Math.max(1, Math.round(4 / Math.max(step, 0.5)))));
  const [, hi] = extremes(calm);
  return Array.from(g.y, (y, j) => {
    const row = rowOf(calm, j);
    let best = -1;
    for (let i = 0; i < nx; i++) if (Number.isFinite(row.y[i]) && !(best >= 0 && row.y[i] <= row.y[best])) best = i;
    // a maximum at the end of a row, or beside a gap, is where the readings stop and not where they are highest
    const inner = best > 1 && best < nx - 2 && Number.isFinite(row.y[best - 2]) && Number.isFinite(row.y[best + 2]);
    if (!inner || row.y[best] < least * hi) return null;
    const noise = rough * noiseOf(g, { i: best, j });
    if (row.y[best] < CLEAR * noise) return null;
    const top = peakOf(row, best);
    return { y, x: top.x, height: top.y, error: top.loose * noise };
  }).filter((r) => r !== null);
}
