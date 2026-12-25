import { lineFit, smooth, type Line } from "./fit";
import { toUnit, usable, type Points } from "./process";
import type { Kind, Spectrum } from "./types";
import { isPhoton } from "./units";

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
 * (αhν)² or (αhν)^½ against photon energy. Only the shape matters for the band gap, so absorbance
 * stands in for α. Reflectance goes through Kubelka–Munk, (1 − R)² / 2R.
 */
export function tauc(s: Pick<Spectrum, "x" | "y" | "xUnit" | "yUnit" | "kind">, transition: Transition): Points {
  const p = toUnit(usable(s).trace, "eV");
  const scale = s.kind !== "absorption" && isPercent(s) ? 100 : 1;
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i < p.x.length; i++) {
    const v = p.y[i] / scale;
    const alpha = s.kind === "absorption" ? v : v <= 0 ? NaN : s.kind === "transmittance" ? -Math.log10(v) : (1 - v) ** 2 / (2 * v);
    if (!Number.isFinite(alpha)) continue;
    const ahv = alpha * p.x[i];
    x.push(p.x[i]);
    // absorbance just below zero is noise; squaring must not turn it into signal
    y.push(transition === "direct" ? Math.sign(ahv) * ahv * ahv : Math.sqrt(Math.max(0, ahv)));
  }
  return { x: Float64Array.from(x), y: Float64Array.from(y) };
}

const BEND = 0.04;

/**
 * A straight, rising stretch to start from, for the user to judge. With a band at `band` eV it is the
 * steepest part just below it; otherwise the first real edge going up in energy.
 */
export function suggestRange(p: Points, band?: number): [number, number] | null {
  const n = p.x.length;
  if (n < 9) return null;
  const { slope } = smooth(p, BEND);
  /** The stretch around a point where the slope stays about the same. */
  const around = (i: number): { range: [number, number]; line: Line } | null => {
    const same = (v: number) => v >= 0.85 * slope[i] && v <= 1.02 * slope[i];
    let [a, b] = [i, i];
    while (a > 0 && same(slope[a - 1])) a--;
    while (b < n - 1 && same(slope[b + 1])) b++;
    const line = b - a >= 3 ? lineFit(p, p.x[a], p.x[b]) : null;
    return line && line.slope > 0 ? { range: trim(p.x[a], p.x[b]), line } : null;
  };
  const high = Float64Array.from(p.y).sort()[Math.floor(n * 0.98)];
  /** An edge climbs well clear of its own scatter and of whatever lies beneath it. */
  const clear = ({ range, line }: { range: [number, number]; line: Line }): boolean => {
    const rise = line.slope * (range[1] - range[0]);
    const end = line.intercept + line.slope * range[1];
    return rise > 8 * line.scatter && rise > 0.2 * end && end > 0.02 * high;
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
  // no clear edge: the steepest place there is
  let best = 0;
  for (let i = 1; i < n; i++) if (slope[i] > (slope[best] || 0)) best = i;
  return around(best)?.range ?? null;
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
}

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
  const d = 0.1 * (range[1] - range[0]);
  const all = [-d, 0, d].flatMap((a) => [-d, 0, d].map((b) => solve(range[0] + a, range[1] + b)?.gap ?? main.gap));
  return { ...main, spread: [Math.min(...all), Math.max(...all)] };
}

/** How far the plot stands above zero below the edge, as a share of its height in the middle of the fit. */
export function offset(p: Points, edge: Edge, range: [number, number]): number {
  const base = below(p, edge.line.root);
  if (!base) return 0;
  const middle = edge.line.intercept + (edge.line.slope * (range[0] + range[1])) / 2;
  return (base.line.intercept + (base.line.slope * (base.range[0] + base.range[1])) / 2) / middle;
}
