import { rings } from "./contour";
import { Fourier, powerOfTwo } from "./fft";
import type { Points } from "./process";

/*
 * Two-dimensional NMR spectra: from the many signals that a spectrometer recorded, each after a longer wait than the one
 * before, to a map of shifts against shifts. "Across" is the axis of each signal (F2), and "up" that of the waits (F1).
 *
 * Shifts ascend with the points in both directions, as everywhere in this program. The figure turns the axes round.
 */

/** How the rows belong together, which says how the sign of a frequency along F1 is found. */
export type Mode =
  /** Every row is a wait of its own, and only the size of the peaks is of use. */
  | "size"
  /** Rows come in pairs, a quarter of a turn apart. */
  | "states"
  /** The same, and every second pair has the other sign, which moves the spectrum by half its width. */
  | "states-tppi"
  /** Rows come in pairs that gradients chose: one that turns the one way and one that turns the other. */
  | "echo"
  /** Rows follow at half the usual wait, each a quarter of a turn on from the one before. */
  | "tppi";

/** The signals as they were recorded. Row after row, each with `points` complex numbers. */
export interface PlaneFid {
  re: Float32Array;
  im: Float32Array;
  points: number;
  mode: Mode;
  /** The widths across and up in Hz. */
  width: [number, number];
  /** The shifts in the middle, in ppm. */
  centre: [number, number];
  /** Points of each signal before it begins. */
  delay: number;
}

/** A map of heights at even steps of both shifts. The value of column i in row j is `z[j * nx + i]`. */
export interface Sheet {
  z: Float32Array;
  nx: number;
  ny: number;
  /** The shifts of the first and last column, and of the first and last row. */
  x: [number, number];
  y: [number, number];
  /** How many columns and rows make one point of the recording. */
  grain?: [number, number];
  /** Made by another program, which can leave more ripples around the peaks than this one does. */
  rough?: boolean;
  /** The two ends of the upper axis are different places. In other spectra, what leaves at one end comes in at the other. */
  apart?: boolean;
}

export interface Turn {
  /** Degrees at the lowest shift, and how many more there are at the other end. */
  zero: number;
  first: number;
}

export interface PlaneHow {
  /** Begin with the recorded signals, or with the spectrum that is in the file. */
  from: "signal" | "file";
  /** The phases across and up. Left out, the program finds them. */
  phase?: [Turn, Turn];
  /** Turn the signs round, after the program has found them. */
  flip?: boolean;
  /** Keep only what a COSY spectrum has on both sides of its diagonal. */
  even?: boolean;
  /** The signals turn the other way round than usual, across and up. */
  mirror?: [boolean, boolean];
  /** Added to the shifts across and up, in ppm. */
  moved: [number, number];
  /** What was used for that, as in "CHCl3 at 7.26 ppm". */
  by?: string;
}

/** The experiments that this program knows by name, and what else there is. */
export type Sort = "COSY" | "TOCSY" | "NOESY" | "ROESY" | "HSQC" | "HMQC" | "HMBC" | "H2BC" | "HSQC-TOCSY" | "HMQC-TOCSY" | "2D";

/** Couplings leave every peak of these with a phase of its own across, so only sizes are of use along that axis. */
export const onlySizes = (sort: Sort): boolean => sort === "HMBC" || sort === "H2BC";

/** What is known about a two-dimensional spectrum besides its projection. */
export interface Plane {
  sort: Sort;
  /** The nuclei across and up, as in "1H" and "13C". */
  nuclei: [string, string];
  /** How many Hz make one ppm. */
  mhz: [number, number];
  solvent?: string;
  /** CH2 groups have the other sign than CH and CH3. */
  edited?: boolean;
  fid?: PlaneFid;
  made?: Sheet;
  how: PlaneHow;
}

export const startPlane = (p: Pick<Plane, "made">): PlaneHow => ({ from: p.made ? "file" : "signal", moved: [0, 0] });

export const sameNucleus = (p: Pick<Plane, "nuclei">): boolean => p.nuclei[0] === p.nuclei[1];
/** Does this map have peaks of both signs, or of the one that is below zero? */
const goesDown = (s: Sheet): boolean => lowest(s.z) < -0.05 * highest(s.z);
/** Can peaks have either sign? */
export const signed = (p: Plane): boolean => (p.how.from === "signal" && p.fid ? p.fid.mode !== "size" : p.made ? goesDown(p.made) : false);

const cache = new WeakMap<Float32Array, [number, number]>();
function ends(z: Float32Array): [number, number] {
  let had = cache.get(z);
  if (!had) {
    let [lo, hi] = [Infinity, -Infinity];
    for (const v of z) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    cache.set(z, (had = [lo, hi]));
  }
  return had;
}
export const lowest = (z: Float32Array): number => ends(z)[0];
export const highest = (z: Float32Array): number => ends(z)[1];

/* ---------- from the signals to a spectrum ---------- */

/** More columns and rows than this can't be told apart, and cost a lot of memory. */
const MOST: [number, number] = [2048, 1024];

/** The four parts of the spectrum: real and imaginary across, times real and imaginary up. */
interface Hyper {
  nx: number;
  ny: number;
  grain: [number, number];
  /** Real in both directions. */
  rr: Float32Array;
  /** Imaginary across, real up. */
  ir: Float32Array;
  /** Real across, imaginary up. */
  ri: Float32Array;
  ii: Float32Array;
}

/** Every signal transformed on its own. Where only sizes will be shown, the window has to take the long tails off the peaks. */
function across(f: PlaneFid, sizes: boolean): { re: Float32Array; im: Float32Array; rows: number; nx: number; grain: number } {
  const { points } = f;
  const rows = Math.floor(f.re.length / points);
  const whole = Math.floor(f.delay + 1e-6);
  const rest = f.delay - whole;
  const used = Math.min(points, MOST[0] + whole);
  const nx = Math.min(MOST[0], Math.max(512, 2 * powerOfTwo(used - whole)));
  const long = used - whole;
  const window = Float64Array.from({ length: long }, (_, t) => (sizes ? Math.sin((Math.PI * (t + 0.5)) / long) ** 2 : Math.cos((Math.PI * t) / long / 2) ** 2));
  if (!whole && !sizes) window[0] /= 2;
  const fourier = new Fourier(nx);
  const [a, b] = [new Float64Array(nx), new Float64Array(nx)];
  const out = { re: new Float32Array(rows * nx), im: new Float32Array(rows * nx), rows, nx, grain: nx / long };
  const half = nx / 2;
  const turn = Array.from({ length: nx }, (_, k): [number, number] => {
    const angle = (2 * Math.PI * rest * (k - half)) / nx;
    return [Math.cos(angle), Math.sin(angle)];
  });
  for (let r = 0; r < rows; r++) {
    a.fill(0);
    b.fill(0);
    for (let i = 0; i < used; i++) {
      const t = i - whole;
      // what the filter lets through before the signal begins belongs to its start
      const w = window[Math.abs(t)] ?? 0;
      const at = t < 0 ? nx + t : t;
      if (at < 0 || at >= nx) continue;
      a[at] += f.re[r * points + i] * w;
      b[at] += f.im[r * points + i] * w;
    }
    fourier.run(a, b);
    for (let k = 0; k < nx; k++) {
      const from = (k + half) % nx;
      const [c, s] = turn[k];
      out.re[r * nx + k] = a[from] * c - b[from] * s;
      out.im[r * nx + k] = a[from] * s + b[from] * c;
    }
  }
  return out;
}

/** The second transform, up the columns. For spectra of sizes only, `rr` and `ri` hold one complex spectrum. */
function hyper(f: PlaneFid, sizes: boolean): Hyper {
  const { re, im, rows, nx, grain } = across(f, sizes || f.mode === "size");
  const pairs = f.mode !== "size" && f.mode !== "tppi";
  const long = pairs ? rows >> 1 : rows;
  // with rows at half the wait, one half of the spectrum is the mirror image of the other
  const twice = f.mode === "tppi" ? 2 : 1;
  const ny = Math.min(MOST[1], Math.max(512, 4 * powerOfTwo(Math.max(2, long / twice))));
  const full = ny * twice;
  const used = Math.min(long, full);
  const window = Float64Array.from({ length: used }, (_, t) => (f.mode === "size" ? Math.sin((Math.PI * (t + 0.5)) / used) ** 2 : Math.cos((Math.PI * t) / used / 2) ** 2 / (t ? 1 : 2)));
  const fourier = new Fourier(full);
  const make = () => new Float32Array(nx * ny);
  const out: Hyper = { nx, ny, grain: [grain, full / used], rr: make(), ri: make(), ir: f.mode === "size" ? new Float32Array() : make(), ii: f.mode === "size" ? new Float32Array() : make() };
  const [a, b] = [new Float64Array(full), new Float64Array(full)];
  const half = full / 2;
  /** One column of complex numbers over the waits, transformed into these two parts. */
  const column = (k: number, value: (t: number) => [number, number], real: Float32Array, imaginary: Float32Array) => {
    a.fill(0);
    b.fill(0);
    for (let t = 0; t < used; t++) {
      const [p, q] = value(t);
      a[t] = p * window[t];
      b[t] = q * window[t];
    }
    fourier.run(a, b);
    for (let j = 0; j < ny; j++) {
      // rows that each turn a quarter back put the whole width below zero, and pairs that change their sign move it by half
      const from = f.mode === "states-tppi" ? j : (j + half) % full;
      real[j * nx + k] = a[from];
      imaginary[j * nx + k] = b[from];
    }
  };
  for (let k = 0; k < nx; k++) {
    const at = (r: number) => r * nx + k;
    // the gradients choose signals that turn the other way during the waits
    if (f.mode === "size") column(k, (t) => [re[at(t)], -im[at(t)]], out.rr, out.ri);
    else if (f.mode === "tppi") {
      column(k, (t) => [re[at(t)], 0], out.rr, out.ri);
      column(k, (t) => [im[at(t)], 0], out.ir, out.ii);
    } else if (f.mode === "echo") {
      // sum and difference of the two make the pair of the usual kind, with a quarter of a turn for the difference
      column(k, (t) => [re[at(2 * t)] + re[at(2 * t + 1)], im[at(2 * t + 1)] - im[at(2 * t)]], out.rr, out.ri);
      column(k, (t) => [im[at(2 * t)] + im[at(2 * t + 1)], re[at(2 * t)] - re[at(2 * t + 1)]], out.ir, out.ii);
    } else {
      column(k, (t) => [re[at(2 * t)], re[at(2 * t + 1)]], out.rr, out.ri);
      column(k, (t) => [im[at(2 * t)], im[at(2 * t + 1)]], out.ir, out.ii);
    }
  }
  return out;
}

const RADIAN = Math.PI / 180;

interface Top {
  /** Column and row. */
  i: number;
  j: number;
  height: number;
}

/**
 * Points that are the highest for `dx` columns and `dy` rows around them, from the highest down, by the size of their value.
 * Only those that stand out count for the number asked for: the noise in the column of a strong line has hundreds of tops,
 * all of them higher than a weak peak elsewhere.
 */
function tops(z: ArrayLike<number>, nx: number, ny: number, least: number, dx: number, dy: number, most: number, stands: (t: Top) => boolean = () => true): Top[] {
  const out: Top[] = [];
  for (let j = 1; j < ny - 1; j++) {
    for (let i = 1; i < nx - 1; i++) {
      const v = Math.abs(z[j * nx + i]);
      if (v < least || v < Math.abs(z[j * nx + i - 1]) || v <= Math.abs(z[j * nx + i + 1]) || v < Math.abs(z[(j - 1) * nx + i]) || v <= Math.abs(z[(j + 1) * nx + i])) continue;
      out.push({ i, j, height: v });
    }
  }
  out.sort((a, b) => b.height - a.height);
  const kept: Top[] = [];
  // a field of cells as large as the reach, so that each has room for one, and only the neighbours have to be compared
  const wide = Math.floor(nx / dx) + 3;
  const cells: (Top | undefined)[] = new Array(wide * (Math.floor(ny / dy) + 3));
  let left = most;
  for (const t of out) {
    if (!left) break;
    const cell = (Math.floor(t.j / dy) + 1) * wide + Math.floor(t.i / dx) + 1;
    let free = true;
    for (let row = cell - wide; row <= cell + wide && free; row += wide) for (let c = row - 1; c <= row + 1 && free; c++) {
      const o = cells[c];
      free = !o || Math.abs(o.i - t.i) >= dx || Math.abs(o.j - t.j) >= dy;
    }
    if (!free) continue;
    cells[cell] = t;
    kept.push(t);
    if (stands(t)) left--;
  }
  return kept;
}

/** The usual scatter of a map in which most places hold no signal. */
export function scatter(z: ArrayLike<number>): number {
  const n = z.length;
  const step = Math.max(1, Math.floor(n / 200_000)) | 1;
  const some = new Float32Array(Math.ceil(n / step));
  for (let k = 0, i = 0; k < n; k += step) some[i++] = Math.abs(z[k]);
  some.sort();
  return 1.4826 * some[some.length >> 1];
}

/** A line of phases that are the same after half a turn, with the strongest counting most. */
function through(points: { at: number; angle: number; weight: number }[]): Turn {
  let best = { score: -Infinity, zero: 0, first: 0 };
  const dear = 2e-4 * (1 + 20 / points.length);
  for (let first = -400; first <= 400; first += 2) {
    let [c, s] = [0, 0];
    for (let round = 0; round < 4; round++) {
      const near = Math.atan2(s, c);
      [c, s] = [0, 0];
      for (const p of points) {
        const a = 2 * (p.angle - first * RADIAN * p.at);
        const off = a - near - 2 * Math.PI * Math.round((a - near) / (2 * Math.PI));
        const w = round ? p.weight * Math.exp(-0.5 * (off / 0.5) ** 2) : p.weight;
        c += w * Math.cos(a);
        s += w * Math.sin(a);
      }
    }
    // with few peaks many slopes do as well, and then the small ones are the likely ones
    const score = Math.hypot(c, s) / points.reduce((q, p) => q + p.weight, 0) - dear * Math.abs(first);
    if (score > best.score) best = { score, zero: Math.atan2(s, c) / 2 / RADIAN, first };
  }
  return { zero: best.zero, first: best.first };
}

/**
 * The phases that turn the strongest peaks upright in both directions. At the middle of a peak the four parts of the
 * spectrum are products of the cosines and sines of two angles, from which each angle follows but for half a turn.
 */
function phases(h: Hyper): { turns: [Turn, Turn]; peaks: Top[] } {
  const { nx, ny, rr, ir, ri, ii } = h;
  const size = new Float32Array(nx * ny);
  for (let k = 0; k < size.length; k++) size[k] = Math.sqrt(rr[k] ** 2 + ir[k] ** 2 + ri[k] ** 2 + ii[k] ** 2);
  // a strong line leaves noise all the way up its column, and the many tops in it would outvote the peaks
  const usual = new Map<number, number>();
  const usualIn = (i: number): number => {
    if (!usual.has(i)) usual.set(i, Float32Array.from({ length: ny }, (_, j) => size[j * nx + i]).sort()[ny >> 1]);
    return usual.get(i)!;
  };
  const [wide, high] = [12, 8];
  const stands = (t: Top) => t.i > nx * 0.02 && t.i < nx * 0.98 && t.height > 6 * usualIn(t.i);
  const found = tops(size, nx, ny, 5 * scatter(size), wide, high, 400, stands).filter(stands);
  // where there is little noise, the many bumps in the tails of a strong peak would do the same, a quarter of a turn off
  const peaks = found.filter((t) => !found.some((o) => o.height > 6 * t.height && (Math.abs(o.i - t.i) < wide || Math.abs(o.j - t.j) < high))).slice(0, 60);
  if (!peaks.length) return { turns: [{ zero: 0, first: 0 }, { zero: 0, first: 0 }], peaks };
  /**
   * The angle of a whole signal and its middle, by all points around the peak, of which the high ones count most. At one
   * line of a multiplet the others would bend it, but what they do on the one side is made good on the other.
   */
  const settled = (t: Top, up: boolean): { at: number; angle: number } => {
    const [reach, n, step] = up ? [high, ny, nx] : [wide, nx, 1];
    const mid = up ? t.j : t.i;
    // the real and imaginary part along this axis, once for each part along the other one
    const [turned, rest] = up ? [ri, ir] : [ir, ri];
    const k0 = t.j * nx + t.i;
    let [c, s, sum, at] = [0, 0, 0, 0];
    for (let d = -reach; d <= reach; d++) {
      if (mid + d < 0 || mid + d >= n) continue;
      const k = k0 + d * step;
      const w = size[k] ** 2;
      c += w * (rr[k] ** 2 + rest[k] ** 2 - turned[k] ** 2 - ii[k] ** 2);
      s += w * 2 * (rr[k] * turned[k] + rest[k] * ii[k]);
      sum += w;
      at += w * (mid + d);
    }
    return { at: at / sum / n, angle: 0.5 * Math.atan2(s, c) };
  };
  const strongest = peaks[0].height;
  const [a, b] = [false, true].map((up) => through(peaks.map((t) => {
    const { at, angle } = settled(t, up);
    return { at, angle: -angle, weight: Math.sqrt(t.height / strongest) };
  })));
  return { turns: [a, b], peaks };
}

/** Turn both phases and keep the real part. In an HMBC spectrum every peak has a phase of its own across, and only its size is of use. */
function turned(h: Hyper, [a, b]: [Turn, Turn], sizes: boolean): Float32Array {
  const { nx, ny, rr, ir, ri, ii } = h;
  const out = new Float32Array(nx * ny);
  const [c2, s2] = [Math.cos, Math.sin].map((f) => Float64Array.from({ length: nx }, (_, i) => f((a.zero + (a.first * i) / nx) * RADIAN)));
  for (let j = 0; j < ny; j++) {
    const angle = (b.zero + (b.first * j) / ny) * RADIAN;
    const [c1, s1] = [Math.cos(angle), Math.sin(angle)];
    for (let i = 0, k = j * nx; i < nx; i++, k++) {
      const p = rr[k] * c1 - ri[k] * s1;
      const q = ir[k] * c1 - ii[k] * s1;
      out[k] = sizes ? Math.sqrt(p * p + q * q) : p * c2[i] - q * s2[i];
    }
  }
  return out;
}

/** What takes long to work out, kept while the settings behind it stay as they are. */
const kept = new WeakMap<Float32Array, { h: Hyper; sizes: boolean; auto?: { turns: [Turn, Turn]; peaks: Top[] }; key?: string; sheet?: Sheet; phase?: [Turn, Turn] }>();

const rangeOf = (centre: number, hz: number, mhz: number, n: number): [number, number] => [centre - hz / mhz / 2, centre - hz / mhz / 2 + ((n - 1) * hz) / mhz / n];

/**
 * Which sign CH and CH3 have in an edited spectrum; more than 0 for upwards. They are most of the strong peaks, and in
 * some places nothing else is likely. Two hydrogens with shifts of their own on one carbon are a CH2.
 */
function editedSign(s: Sheet, peaks: Top[], mhz: number): number {
  // two lines of one signal can be this far apart in ppm on a small magnet
  const apart = Math.max(0.12, 30 / (mhz || 400));
  const list = peaks.map((t) => ({ H: xAt(s, t.i), C: yAt(s, t.j), sign: Math.sign(s.z[t.j * s.nx + t.i]), weight: Math.sqrt(t.height) }));
  let sum = 0;
  for (const { H, C, sign, weight } of list) {
    const aromatic = C > 112 && C < 137 && H > 6.7 && H < 8.6;
    const methoxy = C > 53 && C < 57.5 && H > 3.3 && H < 4.1;
    const methyl = C < 25 && H < 1.3;
    const pair = list.some((o) => o.sign === sign && Math.abs(o.C - C) < 0.4 && Math.abs(o.H - H) > apart && Math.min(o.weight, weight) > 0.6 * Math.max(o.weight, weight));
    sum += sign * weight * (aromatic ? 1.3 : methoxy ? 1 : methyl ? 0.8 : pair ? -0.4 : 0.3);
  }
  return sum;
}

/** The strong peaks of a finished spectrum, without the ripples around them. */
function strongest(s: Sheet): Top[] {
  const [wide, high] = [12, 8];
  const all = tops(s.z, s.nx, s.ny, Math.max(8 * scatter(s.z), Math.max(highest(s.z), -lowest(s.z)) * 1e-4), wide, high, 60);
  return all.filter((t) => !all.some((o) => o.height > 25 * t.height && (Math.abs(o.i - t.i) < wide || Math.abs(o.j - t.j) < high))).slice(0, 40);
}

/**
 * Has a finished edited spectrum its CH2 groups pointing up? Those who made it chose which way round it is, so its signs
 * say as little by themselves as those of the recorded signals.
 */
export const madeUpsideDown = (p: Pick<Plane, "edited" | "made" | "mhz">): boolean => {
  if (!p.edited || !p.made || !goesDown(p.made) || highest(p.made.z) < -0.05 * lowest(p.made.z)) return false;
  return editedSign(p.made, strongest(p.made), p.mhz[0]) < 0;
};

/** A spectrum turned round about its middle, across, up or both. */
function mirrored(s: Sheet, [across, up]: [boolean, boolean]): Sheet {
  const { nx, ny, z } = s;
  const out = new Float32Array(z.length);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) out[j * nx + i] = z[(up ? (ny - j) % ny : j) * nx + (across ? (nx - i) % nx : i)];
  return { ...s, z: out };
}

/** Take all steps from the signals, or from the spectrum in the file, to what is plotted. */
export function developPlane(p: Plane): { sheet: Sheet; phase?: [Turn, Turn] } {
  const { fid, made, how } = p;
  if (!(how.from === "signal" && fid) && !made) return { sheet: { z: new Float32Array(4), nx: 2, ny: 2, x: [0, 1], y: [0, 1] } };
  const own = how.from === "signal" && fid ? fid : undefined;
  const source = own ? own.re : made!.z;
  const sizes = own !== undefined && onlySizes(p.sort);
  let had = kept.get(source);
  if (had?.sizes !== sizes) {
    had = { sizes, h: own ? hyper(own, sizes) : { nx: 0, ny: 0, grain: [1, 1], rr: made!.z, ri: made!.z, ir: made!.z, ii: made!.z } };
    kept.set(source, had);
  }
  const key = JSON.stringify([how, p.sort, p.edited, p.nuclei, p.mhz]);
  if (had.key === key && had.sheet) return { sheet: had.sheet, phase: had.phase };
  let sheet: Sheet;
  let phase: [Turn, Turn] | undefined;
  if (own) {
    const { h } = had;
    const at = { nx: h.nx, ny: h.ny, grain: h.grain, x: rangeOf(own.centre[0], own.width[0], p.mhz[0] || 1, h.nx), y: rangeOf(own.centre[1], own.width[1], p.mhz[1] || 1, h.ny), ...(own.mode === "tppi" && { apart: true }) };
    if (own.mode === "size") sheet = { ...at, z: h.rr.map((v, k) => Math.hypot(v, h.ri[k])) };
    else {
      had.auto ??= phases(h);
      phase = how.phase ?? had.auto.turns;
      sheet = { ...at, z: turned(h, phase, sizes) };
      if (!sizes) {
        // both phases are only known but for half a turn, so the spectrum may be upside down
        const { peaks } = had.auto;
        const up = (p.edited && editedSign(sheet, peaks, p.mhz[0])) || peaks.reduce((s, t) => s + sheet.z[t.j * h.nx + t.i], 0);
        const over = !how.phase && up < 0;
        // half a turn across does the same, so that is what the phase is
        if (over) phase = [{ zero: phase[0].zero + (phase[0].zero > 0 ? -180 : 180), first: phase[0].first }, phase[1]];
        if (over !== (how.flip === true)) for (let k = 0; k < sheet.z.length; k++) sheet.z[k] = -sheet.z[k];
      }
    }
    if (how.mirror) sheet = mirrored(sheet, how.mirror);
  } else sheet = { ...made!, rough: true, ...(madeUpsideDown(p) !== (how.flip === true) && { z: made!.z.map((v) => -v) }) };
  if (how.even && sameNucleus(p)) sheet = evened(sheet);
  const [dx, dy] = how.moved;
  if (dx || dy) sheet = { ...sheet, x: [sheet.x[0] + dx, sheet.x[1] + dx], y: [sheet.y[0] + dy, sheet.y[1] + dy] };
  Object.assign(had, { key, sheet, phase });
  return { sheet, phase };
}

/** The shift of a column that needn't be whole, and of a row. */
export const xAt = (s: Sheet, i: number): number => s.x[0] + (i * (s.x[1] - s.x[0])) / (s.nx - 1);
export const yAt = (s: Sheet, j: number): number => s.y[0] + (j * (s.y[1] - s.y[0])) / (s.ny - 1);
export const columnAt = (s: Sheet, x: number): number => ((x - s.x[0]) / (s.x[1] - s.x[0])) * (s.nx - 1);
export const rowAt = (s: Sheet, y: number): number => ((y - s.y[0]) / (s.y[1] - s.y[0])) * (s.ny - 1);

/** The height at any place, or 0 outside. */
export function levelAt(s: Sheet, x: number, y: number): number {
  const [p, q] = [columnAt(s, x), rowAt(s, y)];
  if (!(p >= 0 && q >= 0 && p <= s.nx - 1 && q <= s.ny - 1)) return 0;
  const [i, j] = [Math.min(Math.floor(p), s.nx - 2), Math.min(Math.floor(q), s.ny - 2)];
  const [a, b] = [p - i, q - j];
  const k = j * s.nx + i;
  return (s.z[k] * (1 - a) + s.z[k + 1] * a) * (1 - b) + (s.z[k + s.nx] * (1 - a) + s.z[k + s.nx + 1] * a) * b;
}

/**
 * Keep of every pair of places on the two sides of the diagonal the smaller value, as noise is rarely on both. What points
 * up on one side and down on the other isn't the same thing.
 */
function evened(s: Sheet): Sheet {
  const z = new Float32Array(s.z.length);
  for (let j = 0; j < s.ny; j++) {
    const y = yAt(s, j);
    for (let i = 0; i < s.nx; i++) {
      const own = s.z[j * s.nx + i];
      const other = levelAt(s, y, xAt(s, i));
      z[j * s.nx + i] = own * other <= 0 ? 0 : Math.abs(other) < Math.abs(own) ? other : own;
    }
  }
  return { ...s, z };
}

/** The highest value of every column, or of every row: what a spectrum along that axis looks like. */
export function skyline(s: Sheet, along: "x" | "y", within?: [number, number]): Points {
  const n = along === "x" ? s.nx : s.ny;
  const [from, to] = within ? (along === "x" ? within.map((v) => rowAt(s, v)) : within.map((v) => columnAt(s, v))).sort((a, b) => a - b) : [0, Infinity];
  const y = new Float64Array(n);
  for (let j = 0; j < s.ny; j++) {
    for (let i = 0; i < s.nx; i++) {
      const [own, other] = along === "x" ? [i, j] : [j, i];
      if (other < from || other > to) continue;
      const v = Math.abs(s.z[j * s.nx + i]);
      if (v > y[own]) y[own] = v;
    }
  }
  return { x: Float64Array.from({ length: n }, (_, k) => (along === "x" ? xAt(s, k) : yAt(s, k))), y };
}

/* ---------- lines of equal height ---------- */

export interface Levels {
  /** The lowest line, and how many times higher each next one is. */
  least: number;
  by: number;
}

/** Lines beyond this many only make strong peaks black. */
const MOST_LINES = 14;

/**
 * The lines that show a spectrum best at first: well above the noise, and above the ridges that strong peaks leave along
 * their columns, but low enough for the weaker ones of the real peaks.
 */
export function usualLevels(s: Sheet): Levels {
  const noise = scatter(s.z);
  const top = Math.max(highest(s.z), -lowest(s.z)) || 1;
  // the usual height of strong peaks says more than the highest, which is often that of a solvent
  // and the ripples around it, which are there where there is hardly any noise, say nothing
  const strong = strongest(s);
  const usual = strong.length ? strong[Math.min(strong.length - 1, Math.floor(strong.length / 3))].height : top;
  const least = Math.min(Math.max(7 * noise, 0.05 * usual), 0.5 * top);
  return levelsFrom(s, least);
}

const groups = new WeakMap<Float32Array, boolean>();
/**
 * Does the sign of its peaks tell CH2 groups from CH and CH3 groups? That takes peaks of both signs: where all have the
 * same one, nothing says which of the two it is.
 */
export function tellsGroups(p: Plane): boolean {
  if (!p.edited || !signed(p)) return false;
  const { sheet } = developPlane(p);
  let known = groups.get(sheet.z);
  if (known === undefined) {
    const [up, down] = [highest(sheet.z), -lowest(sheet.z)];
    groups.set(sheet.z, (known = Math.min(up, down) > Math.max(usualLevels(sheet).least, 0.03 * Math.max(up, down))));
  }
  return known;
}

/** Lines from this height up, spread so that the last ones are near the top of the highest peak. */
export function levelsFrom(s: Sheet, least: number): Levels {
  const top = Math.max(highest(s.z), -lowest(s.z)) || 1;
  return { least, by: Math.max(1.2, (top / least) ** (1 / MOST_LINES)) };
}

/** A closed line around everything that is higher, as columns and rows one after the other. */
export interface Loop {
  points: number[];
  /** First and last column, first and last row. */
  box: [number, number, number, number];
}

/** Lines of one height, for peaks that point up or for those that point down. */
export interface Contour {
  height: number;
  down: boolean;
  loops: Loop[];
}

/** Fewer points than this above the lowest line are a speck of noise. */
const SPECK = 5;

const drawn = new WeakMap<Float32Array, { key: string; found: Contour[] }>();

/**
 * All lines of a map. Peaks take up a small part of it, so each island above the lowest line is found first, and the
 * lines are drawn island by island.
 */
export function contoursOf(s: Sheet, { least, by }: Levels): Contour[] {
  const key = `${least} ${by}`;
  const had = drawn.get(s.z);
  if (had?.key === key) return had.found;
  const { z, nx, ny } = s;
  const found: Contour[] = [];
  for (const down of [false, true]) {
    const sign = down ? -1 : 1;
    const top = down ? -lowest(z) : highest(z);
    if (!(top > least)) continue;
    const heights: number[] = [];
    for (let v = least; v < top && heights.length < 40; v *= by) heights.push(v);
    const loops: Loop[][] = heights.map(() => []);
    for (const land of islands(z, nx, ny, least, sign)) {
      const [i0, i1, j0, j1] = [Math.max(0, land.box[0] - 1), Math.min(nx - 1, land.box[1] + 1), Math.max(0, land.box[2] - 1), Math.min(ny - 1, land.box[3] + 1)];
      const [w, h] = [i1 - i0 + 1, j1 - j0 + 1];
      const part = new Float64Array(w * h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const k = (j0 + j) * nx + i0 + i;
        const v = z[k] * sign;
        // what belongs to a neighbour is drawn with that one
        part[j * w + i] = v < least || land.label[k] === land.number ? v : 0;
      }
      heights.forEach((v, n) => {
        if (v >= land.top) return;
        for (const ring of rings({ z: part }, w, h, v)) {
          let [a, b, c, d] = [Infinity, -Infinity, Infinity, -Infinity];
          for (let k = 0; k < ring.length; k += 2) {
            ring[k] += i0;
            ring[k + 1] += j0;
            [a, b, c, d] = [Math.min(a, ring[k]), Math.max(b, ring[k]), Math.min(c, ring[k + 1]), Math.max(d, ring[k + 1])];
          }
          loops[n].push({ points: ring, box: [a, b, c, d] });
        }
      });
    }
    heights.forEach((v, n) => loops[n].length && found.push({ height: v * sign, down, loops: loops[n] }));
  }
  drawn.set(z, { key, found });
  return found;
}

interface Island {
  number: number;
  label: Int32Array;
  box: [number, number, number, number];
  top: number;
}

/** Connected places at or above a height. */
function islands(z: Float32Array, nx: number, ny: number, least: number, sign: number): Island[] {
  const label = new Int32Array(nx * ny);
  const out: Island[] = [];
  const stack: number[] = [];
  let number = 0;
  for (let start = 0; start < z.length; start++) {
    if (label[start] || z[start] * sign < least) continue;
    number++;
    let [count, top] = [0, 0];
    const box: [number, number, number, number] = [nx, 0, ny, 0];
    label[start] = number;
    stack.push(start);
    while (stack.length) {
      const k = stack.pop()!;
      const i = k % nx;
      const j = (k - i) / nx;
      count++;
      top = Math.max(top, z[k] * sign);
      if (i < box[0]) box[0] = i;
      if (i > box[1]) box[1] = i;
      if (j < box[2]) box[2] = j;
      if (j > box[3]) box[3] = j;
      for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) {
        const q = b * nx + a;
        if (label[q] || z[q] * sign < least) continue;
        label[q] = number;
        stack.push(q);
      }
    }
    if (count >= SPECK) out.push({ number, label, box, top });
  }
  return out;
}

/* ---------- peaks ---------- */

export interface CrossPeak {
  /** The shifts across and up. */
  x: number;
  y: number;
  /** Its height, below zero for one that points down. */
  height: number;
  /** It can be a signal that belongs to no carbon, or noise beside one, as these lie at the ends of the upper axis. */
  edge?: boolean;
  /** It can be a ripple that a much higher peak leaves on both sides of itself in its column or row. */
  ripple?: boolean;
}

/** How much higher a peak is than the ripples that the end of the recording leaves beside it, or other programs, and how many of the finest steps they reach. */
export const RIPPLES = { times: 25, rough: 9, far: 8 };

/** Peaks nearer to each other than this are the lines of one signal, in Hz. */
const WIDE: Record<string, number> = { "1H": 16, "19F": 30 };

/** The middle value of the sizes in every column, or in every row. */
function middles(s: Sheet, along: "x" | "y"): Float32Array {
  const [n, m] = along === "x" ? [s.nx, s.ny] : [s.ny, s.nx];
  const step = Math.max(1, Math.floor(m / 256));
  const some = new Float32Array(Math.ceil(m / step));
  return Float32Array.from({ length: n }, (_, a) => {
    for (let b = 0, i = 0; b < m; b += step) some[i++] = Math.abs(along === "x" ? s.z[b * s.nx + a] : s.z[a * s.nx + b]);
    some.sort();
    return 1.4826 * some[some.length >> 1];
  });
}

/** How far beside the edge its noise reaches, in the finest steps that the recording tells apart, and how much higher peaks there have to be. */
export const EDGE = { far: 16, times: 7 };

/** The usual scatter of values, some of which can belong to peaks. */
const scatterAmong = (values: number[]): number => (values.length ? values.map(Math.abs).sort((a, b) => a - b)[Math.floor(0.35 * values.length)] / 0.454 : 0);

/**
 * Hydrogens that aren't on a carbon with a signal leave one at the edge of the upper axis, as it doesn't change during the
 * waits. Where it is unsteady, there is more noise beside it than in the rest of its column. This says which peaks can be
 * that signal, or its noise. Real ones can be there too, so they are only marked. This is only for pairs over one bond,
 * where a hydrogen has one peak: columns with many of them have no place that shows the noise alone.
 */
function ofEdge(s: Sheet, sort: string | undefined): (t: Top) => boolean {
  const { z, nx, ny } = s;
  if ((sort !== "HSQC" && sort !== "HMQC") || !s.grain) return () => false;
  const [wide, step] = s.grain.map((g) => Math.max(1, Math.round(g)));
  const reach = Math.min(EDGE.far * step, ny >> 2);
  return (t) => {
    const low = t.j < ny / 2;
    const off = low ? t.j : ny - t.j;
    if (off > reach) return false;
    /** What is `d` rows from the edge on the side of the peak. Rows below zero are those at the other end, which is the same place. */
    const value = (d: number, i = t.i) => z[(((low ? d : -d) + ny) % ny) * nx + i];
    const sign = Math.sign(value(off));
    if (off <= Math.max(1, step / 2)) return true;
    // with a phase of its own, that signal points up on one side of the edge and down on the other
    if (off <= 1.5 * step && (s.apart || Array.from({ length: Math.ceil(1.5 * step) }, (_, d) => -sign * value(-d - 1)).some((v) => v > t.height / 4))) return true;
    let edge = 0;
    for (let d = s.apart ? 1 : -step; d <= step; d++) for (let i = Math.max(0, t.i - wide); i <= Math.min(nx - 1, t.i + wide); i++) edge = Math.max(edge, Math.abs(value(d, i)));
    if (edge <= t.height) return false;
    // such a signal also has a smooth tail, which isn't noise, so only what differs from the places on both sides counts
    const differs = (d: number) => (value(d) - (value(d - step) + value(d + step)) / 2) / Math.sqrt(1.5);
    const free = (d: number) => Math.abs(d) > 3 * step && Math.abs(d - off) > 3 * step && !(s.apart && d < 0);
    // the noise is less further off, so it is taken from around the peak and from what is nearer to the edge, on both sides
    const [around, nearer]: number[][] = [[], []];
    for (let d = off - reach; d <= off + reach; d++) if (free(d)) around.push(differs(d));
    const far = Math.max(off, Math.min(8 * step, ny >> 2));
    for (let d = -far; d <= far; d++) if (free(d)) nearer.push(differs(d));
    return t.height < EDGE.times * Math.max(scatterAmong(around), scatterAmong(nearer));
  };
}

type Kind = Pick<Plane, "nuclei" | "mhz"> & Partial<Pick<Plane, "sort">>;
/** The lists that were worked out for a map, as the page asks for the same one several times. */
const lists = new WeakMap<Sheet, Map<string, CrossPeak[]>>();

/**
 * The peaks above a height, strongest first. The lines of a multiplet count as one peak, whose place is the mean of
 * them. A strong signal leaves a ridge along its whole column, so a peak has to stand out from its own column and row.
 */
export function crossPeaks(s: Sheet, p: Kind, least: number, most = 400): CrossPeak[] {
  const mine = lists.get(s) ?? new Map<string, CrossPeak[]>();
  const key = [least, most, p.sort, p.nuclei, p.mhz].join(" ");
  const had = mine.get(key) ?? peaksOf(s, p, least, most);
  lists.set(s, mine.set(key, had));
  return had;
}

function peaksOf(s: Sheet, p: Kind, least: number, most: number): CrossPeak[] {
  const [columns, rows] = [middles(s, "x"), middles(s, "y")];
  const reach = (way: 0 | 1, step: number) => Math.max(3, (WIDE[p.nuclei[way]] ?? 70) / (p.mhz[way] || 1) / step);
  const [dx, dy] = [reach(0, (s.x[1] - s.x[0]) / (s.nx - 1)), reach(1, (s.y[1] - s.y[0]) / (s.ny - 1))];
  const same = sameNucleus(p);
  // the lines of one peak of a COSY spectrum point up and down in turn, so its signs say nothing and all lines count
  const mixed = p.sort === "COSY";
  const stands = (t: Top) => t.height > 6 * columns[t.i] && t.height > 6 * rows[t.j];
  const all = tops(s.z, s.nx, s.ny, least, dx, dy, most, stands);
  // the end of the recording leaves ripples of up to 3% on both sides of a peak
  const [gx, gy] = (s.grain ?? [0, 0]).map((g) => RIPPLES.far * g);
  const down = (t: Top) => s.z[t.j * s.nx + t.i] < 0;
  // other programs often leave larger ones up the column, on one side or both, and those of the other sign look like CH2 groups
  const rough = (o: Top, t: Top) => s.rough === true && !mixed && down(o) !== down(t);
  /** Is there something like it at the same distance on the other side of the higher peak? A cross peak has nothing there. */
  const mirrored = (o: Top, t: Top) => {
    const [wide, high] = (s.grain ?? [1, 1]).map((g) => Math.ceil(0.75 * g) + 1);
    let most = 0;
    for (let j = 2 * o.j - t.j - high; j <= 2 * o.j - t.j + high; j++) for (let i = Math.max(0, 2 * o.i - t.i - wide); i <= Math.min(s.nx - 1, 2 * o.i - t.i + wide); i++) most = Math.max(most, Math.abs(s.z[((j + 2 * s.ny) % s.ny) * s.nx + i]));
    return most > 0.4 * t.height;
  };
  const ripple = (t: Top) => {
    // from the highest down, so none after the first that is too low
    for (const o of all) {
      if (o.height <= RIPPLES.rough * t.height) break;
      const [column, row] = [Math.abs(o.i - t.i) <= dx && Math.abs(o.j - t.j) < gy, Math.abs(o.j - t.j) <= dy && Math.abs(o.i - t.i) < gx];
      if ((column && rough(o, t)) || ((column || row) && o.height > RIPPLES.times * t.height && mirrored(o, t))) return true;
    }
    return false;
  };
  const edge = ofEdge(s, p.sort);
  const found = all
    .filter(stands)
    .map((t) => {
      const sign = mixed ? 1 : Math.sign(s.z[t.j * s.nx + t.i]);
      let [mi, mj] = [t.i, t.j];
      // the highest point can be at the edge of a multiplet, so look once more around the middle of what was found
      for (let round = 0; round < 2; round++) {
        let [sum, a, b] = [0, 0, 0];
        for (let j = Math.max(0, Math.ceil(mj - dy)); j <= Math.min(s.ny - 1, mj + dy); j++) for (let i = Math.max(0, Math.ceil(mi - dx)); i <= Math.min(s.nx - 1, mi + dx); i++) {
          const h = s.z[j * s.nx + i];
          const v = (mixed ? Math.abs(h) : h * sign) - 0.4 * t.height;
          if (v > 0) [sum, a, b] = [sum + v, a + v * i, b + v * j];
        }
        if (!sum) break;
        [mi, mj] = [a / sum, b / sum];
      }
      return { x: xAt(s, mi), y: yAt(s, mj), height: t.height * sign, ...(edge(t) && { edge: true }), ...(ripple(t) && { ripple: true }) };
    });
  // the outer lines of a wide multiplet can be a peak of their own, whose middle is that of the whole again
  const near = p.nuclei.map((n, k) => ((WIDE[n] ?? 70) * (same ? 1.3 : 1)) / (p.mhz[k] || 1));
  return found.filter((q, k) => !found.some((o, i) => i < k && (q.ripple || !o.ripple) && Math.sign(o.height) === Math.sign(q.height) && Math.abs(o.x - q.x) < near[0] && Math.abs(o.y - q.y) < near[1]));
}
