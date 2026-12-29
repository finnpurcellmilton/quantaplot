import type { Dosy, DosyMap, Rows } from "./dosy";
import type { Grid } from "./grid";
import { without, type NmrTrace } from "./nmrsignals";
import { SOLVENT } from "./shifts";
import { columnAt, crossPeaks, rowAt, sameNucleus, skyline, usualLevels, xAt, yAt, type Plane, type Sheet } from "./plane";

/* What part of a two-dimensional spectrum to show, which spectrum belongs along its axes, and its numbers as a table. */

export interface Window2D {
  x: [number, number];
  y: [number, number];
}

/** The ends of some shifts with space around them, at round numbers and within what was recorded. */
function around(at: number[], nucleus: string, ends: [number, number]): [number, number] {
  const H = nucleus === "1H";
  const [lo, hi] = [Math.min(...at), Math.max(...at)];
  const room = Math.max(H ? 0.3 : 4, 0.06 * (hi - lo));
  const round = H ? 10 : 1;
  return [Math.max(ends[0], Math.floor((lo - room) * round) / round), Math.min(ends[1], Math.ceil((hi + room) * round) / round)];
}

/** The part of a spectrum that has peaks. Both axes show the same part where they are of the same nucleus. */
export function planeWindow(s: Sheet, p: Plane): Window2D {
  const all = crossPeaks(s, p, usualLevels(s).least, 300).filter((q) => !q.ripple);
  if (!all.length) return { x: s.x, y: s.y };
  // a tall signal leaves noise all along its column, which would stretch the window
  const near = p.nuclei[0] === "1H" ? 0.03 : 0.3;
  const peaks = all.filter((q) => !all.some((o) => Math.abs(o.x - q.x) < near && Math.abs(o.height) > 12 * Math.abs(q.height)));
  const x = around(peaks.map((q) => q.x), p.nuclei[0], s.x);
  // signals from outside the recorded width come in at the other end of the upper axis, but not of the lower one
  return sameNucleus(p) ? { x, y: x } : { x, y: around(peaks.map((q) => q.y), p.nuclei[1], s.y) };
}

/** The same for diffusion. */
export function dosyWindow(d: Dosy, r: Rows, m: DosyMap): Window2D {
  const ends: [number, number] = [r.x[0], r.x[r.x.length - 1]];
  return { x: m.peaks.length ? around(m.peaks.map((q) => q.x), d.nucleus, ends) : ends, y: m.sheet.y };
}

/**
 * Where the solvent shows in a map, and where it should: the peak of its CH group in an HSQC spectrum, or its place on
 * the diagonal among hydrogens. Null where nothing is near enough to be it.
 */
export function solventOn(s: Sheet, p: Plane): { name: string; at: [number, number]; should: [number, number] } | null {
  const known = p.solvent === undefined ? undefined : SOLVENT[p.solvent];
  const same = sameNucleus(p) && p.nuclei[0] === "1H";
  const direct = (p.sort === "HSQC" || p.sort === "HMQC") && p.nuclei[0] === "1H" && p.nuclei[1] === "13C";
  if (!known || known.H[0].loose || !(same || (direct && known.C.length))) return null;
  // the first peaks in the lists of both nuclei belong to one group in all of them
  const should: [number, number] = [known.H[0].at, same ? known.H[0].at : known.C[0].at];
  const near = crossPeaks(s, p, usualLevels(s).least / 3, 400).filter((q) => Math.abs(q.x - should[0]) < 0.15 && Math.abs(q.y - should[1]) < (same ? 0.15 : 2.5) && (!same || Math.abs(q.x - q.y) < 0.05));
  const best = near.sort((a, b) => Math.abs(b.height) - Math.abs(a.height))[0];
  // on a diagonal nothing tells the solvent from what is dissolved in it, so it has to be alone there
  if (!best || (same && near.some((q) => Math.abs(q.x - best.x) > 0.02))) return null;
  const at: [number, number] = same ? [best.x, best.x] : [best.x, best.y];
  return { name: known.residual, at, should };
}

/** The highest value within some points on each side of every point. */
function widened(y: Float64Array, by: number): Float64Array {
  return y.map((_, i) => {
    let top = 0;
    for (let k = Math.max(0, i - by); k <= Math.min(y.length - 1, i + by); k++) if (y[k] > top) top = y[k];
    return top;
  });
}

/** The outline of a map and a spectrum at the same steps, with their heights pressed together, as those say little. */
function side(s: Sheet, along: "x" | "y", t: NmrTrace): { own: Float64Array; line: Float64Array; step: number } {
  const line = skyline(s, along);
  const n = line.x.length;
  const [first, step] = [line.x[0], (line.x[n - 1] - line.x[0]) / (n - 1)];
  const own = new Float64Array(n);
  const y = without(t);
  for (let i = 0; i < t.x.length; i++) {
    const k = Math.round((t.x[i] - first) / step);
    if (k >= 0 && k < n && y[i] > own[k]) own[k] = y[i];
  }
  const by = Math.max(1, Math.round((t.nmr.nucleus === "1H" ? 0.02 : 0.3) / step));
  const pressed = (v: Float64Array) => {
    const wide = widened(v, by);
    const floor = Float64Array.from(wide).sort()[n >> 1];
    const top = Math.max(...wide) - floor;
    return top > 0 ? wide.map((q) => Math.sqrt(Math.min(1, Math.max(0, q - floor) / (0.25 * top)))) : wide.map(() => 0);
  };
  return { own: pressed(own), line: pressed(line.y), step };
}

/** How alike two rows of numbers are, from 0 to 1, with the second one moved by so many places. */
function alike(a: Float64Array, b: Float64Array, by = 0): number {
  const [from, to] = [Math.max(0, by), Math.min(a.length, a.length + by)];
  let [sa, sb, ab, aa, bb] = [0, 0, 0, 0, 0];
  const n = to - from;
  for (let k = from; k < to; k++) {
    const [p, q] = [a[k], b[k - by]];
    [sa, sb, ab, aa, bb] = [sa + p, sb + q, ab + p * q, aa + p * p, bb + q * q];
  }
  const [va, vb] = [aa - (sa * sa) / n, bb - (sb * sb) / n];
  return va > 0 && vb > 0 ? (ab - (sa * sb) / n) / Math.sqrt(va * vb) : 0;
}

/**
 * By how many ppm a map lies best on a spectrum if it is moved along an axis, and how well it goes with it there and
 * here: near 1 for a spectrum of the same sample, and near 0 for another.
 */
export function bestPlace(s: Sheet, along: "x" | "y", t: NmrTrace): { by: number; match: number; here: number } {
  const { own, line, step } = side(s, along, t);
  const most = Math.round((t.nmr.nucleus === "1H" ? 0.3 : 3) / step);
  const here = alike(own, line);
  let best = { by: 0, match: here };
  const all = new Map<number, number>();
  for (let by = -most; by <= most; by++) {
    const match = alike(own, line, by);
    all.set(by, match);
    if (match > best.match) best = { by, match };
  }
  // the top of the curve lies between two steps
  const [p, r] = [all.get(best.by - 1) ?? best.match, all.get(best.by + 1) ?? best.match];
  const off = (p - r) / 2 / (p - 2 * best.match + r) || 0;
  return { by: (best.by + Math.min(0.5, Math.max(-0.5, off))) * step, match: best.match, here };
}

/** By how many ppm a map has to be moved along an axis so that it lies on a spectrum. 0 where it does already. */
export function offsetTo(s: Sheet, along: "x" | "y", t: NmrTrace): number {
  const { by, match, here } = bestPlace(s, along, t);
  return match < 0.3 || match < here + 0.03 ? 0 : by;
}

/** Spectra like DEPT have peaks of both signs, or leave some out, so they aren't what one expects along an axis. */
export function plainSpectrum(t: NmrTrace): boolean {
  if (/dept|apt|noe|cpmg/i.test(t.recorded?.pulses ?? "")) return false;
  let [lo, hi] = [0, 0];
  for (const v of t.y) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
  return -lo < 0.25 * hi;
}

/** The numbers in view as a table of at most so many columns and rows. Of those that are drawn together the largest is kept. */
export function gridFrom(s: Sheet, view: Window2D, most = 512): Grid {
  const part = (from: number, to: number, n: number): [number, number] => {
    const [a, b] = [from, to].sort((p, q) => p - q);
    return [Math.max(0, Math.ceil(a - 1e-6)), Math.min(n - 1, Math.floor(b + 1e-6))];
  };
  const [i0, i1] = part(columnAt(s, view.x[0]), columnAt(s, view.x[1]), s.nx);
  const [j0, j1] = part(rowAt(s, view.y[0]), rowAt(s, view.y[1]), s.ny);
  if (i1 < i0 || j1 < j0) return { x: new Float64Array(), y: new Float64Array(), z: new Float64Array() };
  const [di, dj] = [Math.ceil((i1 - i0 + 1) / most), Math.ceil((j1 - j0 + 1) / most)];
  const [nx, ny] = [Math.floor((i1 - i0 + 1) / di) || 1, Math.floor((j1 - j0 + 1) / dj) || 1];
  const z = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let best = 0;
    for (let b = 0; b < dj; b++) for (let a = 0; a < di; a++) {
      const v = s.z[(j0 + j * dj + b) * s.nx + i0 + i * di + a] ?? 0;
      if (Math.abs(v) > Math.abs(best)) best = v;
    }
    z[j * nx + i] = best;
  }
  return { x: Float64Array.from({ length: nx }, (_, i) => xAt(s, i0 + i * di + (di - 1) / 2)), y: Float64Array.from({ length: ny }, (_, j) => yAt(s, j0 + j * dj + (dj - 1) / 2)), z };
}

/**
 * How high to draw a spectrum along an axis, if one signal, often that of water, is so much taller than the others that
 * they could not be seen beside it.
 */
export function ceiling(x: ArrayLike<number>, y: ArrayLike<number>, [lo, hi]: [number, number]): number | undefined {
  const PIECES = 60;
  const high = new Float64Array(PIECES);
  for (let i = 0; i < x.length; i++) {
    const k = Math.floor(((x[i] - lo) / (hi - lo)) * PIECES);
    if (k >= 0 && k < PIECES && y[i] > high[k]) high[k] = y[i];
  }
  const floor = Float64Array.from(high).sort()[PIECES >> 2];
  const tops = [...high].filter((v, i) => v > 8 * floor && v > (high[i - 1] ?? 0) && v >= (high[i + 1] ?? 0)).sort((a, b) => b - a);
  return tops.length >= 4 && tops[0] > 5 * tops[2] ? 1.3 * tops[2] : undefined;
}
