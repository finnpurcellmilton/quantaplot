import { lineFit, smooth, type Line } from "./fit";
import { toUnit, usable, withoutSteps, type Points } from "./process";
import type { Kind, Spectrum } from "./types";
import { HC_EV_NM, isPhoton } from "./units";

export type Transition = "direct" | "indirect";

/** What a Tauc plot can start from. */
export const TAUC_KINDS: ReadonlySet<Kind> = new Set(["absorption", "transmittance", "reflectance"]);

export const canTauc = (s: Pick<Spectrum, "kind" | "xUnit">): boolean => TAUC_KINDS.has(s.kind) && isPhoton(s.xUnit);

/** So many readings over 2 can't be shares from 0 to 1. A few can, where a detector had next to no light. */
const OVER = 0.05;

/** Is this stored as 0 to 100 and not 0 to 1? The file may say so, and otherwise the readings do. */
export function isPercent(s: Pick<Spectrum, "y" | "yUnit">): boolean {
  if (s.yUnit.includes("%")) return true;
  let over = 0;
  for (const v of s.y) if (v > 2) over++;
  return over > OVER * s.y.length;
}

/**
 * What stands in for α, against photon energy. Only the shape matters for the band gap, so absorbance does.
 * Reflectance goes through Kubelka–Munk, (1 − R)² / 2R. A step of the instrument is closed first, because it climbs
 * faster than any edge, and no baseline can be laid across it.
 */
function alpha(s: Pick<Spectrum, "x" | "y" | "xUnit" | "yUnit" | "kind">): Points {
  const p = toUnit(withoutSteps(usable(s).trace), "eV");
  const scale = s.kind !== "absorption" && isPercent(s) ? 100 : 1;
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i < p.x.length; i++) {
    const v = p.y[i] / scale;
    const a = s.kind === "absorption" ? v : v <= 0 ? NaN : s.kind === "transmittance" ? -Math.log10(v) : (1 - v) ** 2 / (2 * v);
    if (!Number.isFinite(a)) continue;
    x.push(p.x[i]);
    y.push(a);
  }
  return { x: Float64Array.from(x), y: Float64Array.from(y) };
}

/** absorbance just below zero is noise; squaring must not turn it into signal */
const shaped = (ahv: number, transition: Transition): number => (transition === "direct" ? Math.sign(ahv) * ahv * ahv : Math.sqrt(Math.max(0, ahv)));

/** (αhν)² or (αhν)^½ against photon energy, if need be with a `level` taken off α first. */
export function tauc(s: Pick<Spectrum, "x" | "y" | "xUnit" | "yUnit" | "kind">, transition: Transition, level = 0): Points {
  const { x, y } = alpha(s);
  return { x, y: y.map((v, i) => shaped((v - level) * x[i], transition)) };
}

const BEND = 0.04;

/**
 * A straight, rising stretch to start from, for the user to judge. With a band at `band` eV it is the
 * steepest part just below it; otherwise the first real edge going up in energy. A plot that only gets steeper
 * has no edge. Its steepest place is wherever the scan ends, so none is suggested.
 */
export function suggestRange(p: Points, band?: number): [number, number] | null {
  const n = p.x.length;
  if (n < 9) return null;
  const { slope } = smooth(p, BEND);
  /** The stretch around a point where the slope stays about the same. */
  const around = (i: number): { range: [number, number]; line: Line; cut: boolean } | null => {
    const same = (v: number) => v >= 0.85 * slope[i] && v <= 1.02 * slope[i];
    let [a, b] = [i, i];
    while (a > 0 && same(slope[a - 1])) a--;
    while (b < n - 1 && same(slope[b + 1])) b++;
    const line = b - a >= 3 ? lineFit(p, p.x[a], p.x[b]) : null;
    const range = trim(p.x[a], p.x[b]);
    return line && line.slope > 0 && lineFit(p, ...range) ? { range, line, cut: p.x[b] > p.x[n - 1] - BEND } : null;
  };
  const high = Float64Array.from(p.y).sort()[Math.floor(n * 0.98)];
  /** An edge climbs well clear of its own scatter and of whatever lies beneath it. One that the end of the scan cuts off has to show more of itself. */
  const clear = ({ range, line, cut }: { range: [number, number]; line: Line; cut: boolean }): boolean => {
    const rise = line.slope * (range[1] - range[0]);
    const end = line.intercept + line.slope * range[1];
    return rise > 8 * line.scatter && rise > (cut ? 0.5 : 0.2) * end && end > 0.02 * high;
  };
  if (band !== undefined) {
    let best = -1;
    for (let i = 0; i < n; i++) if (p.x[i] > band - 0.35 && p.x[i] < band && slope[i] > 0 && (best < 0 || slope[i] > slope[best])) best = i;
    const found = best < 0 ? null : around(best);
    if (found) return found.range;
  }
  for (let i = 1; i < n - 1; i++) {
    if (!(slope[i] > 0 && slope[i] >= slope[i - 1] && slope[i] >= slope[i + 1])) continue;
    const found = around(i);
    if (found && clear(found)) return found.range;
  }
  return null;
}

/** Leave the very ends out, where the curve starts to bend. */
const trim = (a: number, b: number): [number, number] => [a + 0.1 * (b - a), b - 0.1 * (b - a)];

export interface Edge {
  /** Band gap in eV. */
  gap: number;
  line: Line;
  /** The line through the flat part below the edge, if it was used. */
  base?: { line: Line; range: [number, number] };
  /** What lies below the edge climbs too fast to be a baseline. */
  steep?: true;
  /** The smallest and largest gap when either end of the range moves by 10% of its width. */
  spread: [number, number];
  /** The gap from the next stretch up, of the same width, where the plot climbs on at least as fast. */
  next?: { gap: number; range: [number, number] };
  /** How fast the plot still climbs from 0.3 to 0.05 eV below the gap, as a share of the line. An edge has ended there. */
  foot?: number;
}

/**
 * When the direct plot still climbs at the foot by more than this, there is no edge at the gap. Simulated edges with
 * tails, scattered light and noise stay below the first number, and traces without an edge lie above the second.
 */
const FOOT = { doubt: 0.06, none: 0.12 };
/** Does this line give a band gap? The plot for indirect gaps can't tell: its root lifts tails and noise. */
export const isGap = (edge: Edge, transition: Transition): boolean => edge.gap > 0 && !(transition === "direct" && edge.foot !== undefined && edge.foot > FOOT.none);
export const inDoubt = (edge: Edge, transition: Transition): boolean => transition === "direct" && edge.foot !== undefined && edge.foot > FOOT.doubt;

/** The flat part below the edge: everything at least 0.15 eV under where the line meets zero. */
function below(p: Points, root: number): { line: Line; range: [number, number] } | null {
  const range: [number, number] = [p.x[0], root - 0.15];
  const line = lineFit(p, ...range);
  return line && line.points >= 5 ? { line, range } : null;
}

/** The edge has to climb so many times as fast as what is under it. Otherwise the two lines meet far from where the edge begins. */
const CLIMBS = 2;

export function fitEdge(p: Points, range: [number, number], useBase: boolean): Edge | null {
  const solve = (lo: number, hi: number) => {
    const line = lineFit(p, lo, hi);
    if (!line || !(line.slope > 0)) return null;
    const under = useBase ? below(p, line.root) : null;
    const steep = under !== null && line.slope < CLIMBS * under.line.slope;
    const base = steep ? null : under;
    const gap = base ? (base.line.intercept - line.intercept) / (line.slope - base.line.slope) : line.root;
    return { line, base: base ?? undefined, gap, ...(steep && { steep: true as const }) };
  };
  const main = solve(...range);
  if (!main) return null;
  const width = range[1] - range[0];
  const d = 0.1 * width;
  const all = [-d, 0, d].flatMap((a) => [-d, 0, d].map((b) => solve(range[0] + a, range[1] + b)?.gap ?? main.gap));
  const up: [number, number] = [range[1], range[1] + width];
  const next = up[1] <= p.x[p.x.length - 1] ? solve(...up) : null;
  const foot = lineFit(p, main.gap - 0.3, main.gap - 0.05);
  const flat = main.base?.line.slope ?? 0;
  return {
    ...main,
    spread: [Math.min(...all), Math.max(...all)],
    ...(next && next.line.slope >= 0.85 * main.line.slope && { next: { gap: next.gap, range: up } }),
    ...(foot && { foot: (foot.slope - flat) / (main.line.slope - flat) }),
  };
}

/** What lies below the edge matters from this share of the height in the middle of the fit on. */
const LIFTS: Record<Transition, number> = { direct: 0.05, indirect: 0.15 };

/**
 * Signal below the edge bends the plot, so it has to come off α before the plot is made. This is the gap after its mean
 * was taken off, if there is enough of it to matter, and whether it grows with the energy, as scattered light does.
 * It is worked out from α itself, because the root in the plot for indirect gaps turns noise into signal.
 */
export function lifted(s: Parameters<typeof alpha>[0], transition: Transition, edge: Edge, range: [number, number]): { gap: number; grows: boolean } | null {
  const a = alpha(s);
  // a line that is pulled down far enough leaves nothing below it but the start of the trace
  const to = Math.max(edge.line.root - 0.15, a.x[0] + 0.1);
  const line = lineFit(a, a.x[0], to);
  if (!line || line.points < 5) return null;
  const at = (e: number) => line.intercept + line.slope * e;
  const middle = (a.x[0] + to) / 2;
  const height = edge.line.intercept + (edge.line.slope * (range[0] + range[1])) / 2;
  if (!(shaped(at(middle) * middle, transition) > LIFTS[transition] * height)) return null;
  const again = fitEdge(tauc(s, transition, at(middle)), range, false);
  return again && { gap: again.gap, grows: at(to) > 1.3 * at(a.x[0]) };
}

/** Where an onset is read: at this share of the absorbance at one wavelength, with the mean over a range as zero. In nm. */
export const ONSET = { share: 0.05, of: 350, zero: [750, 800] as [number, number] };

/**
 * Where the absorbance reaches a twentieth of what it is at 350 nm. For traces without an edge: it compares samples
 * that were measured in the same way, and is no band gap.
 */
export function onset(s: Parameters<typeof alpha>[0]): { energy: number; level: number; high: number } | null {
  if (s.kind !== "absorption") return null;
  const a = alpha(s);
  const eV = (nm: number) => HC_EV_NM / nm;
  const last = a.x.length - 1;
  const [red, blue] = [eV(ONSET.zero[1]), eV(ONSET.zero[0])];
  const zero = lineFit(a, red, blue);
  if (!zero || zero.points < 5 || a.x[last] < eV(ONSET.of) - 1e-6) return null;
  const level = zero.intercept + (zero.slope * (red + blue)) / 2;
  const { y } = smooth(a, BEND);
  let i = last;
  while (i > 0 && a.x[i - 1] >= eV(ONSET.of) - 1e-6) i--;
  const high = y[i];
  const goal = level + ONSET.share * (high - level);
  // more than the readings scatter about the zero, or it is read from noise
  if (!(goal - level > 3 * zero.scatter)) return null;
  while (i > 0 && y[i] > goal) i--;
  if (a.x[i] <= blue) return null;
  return { energy: a.x[i] + ((goal - y[i]) * (a.x[i + 1] - a.x[i])) / (y[i + 1] - y[i]), level, high };
}
