import type { Crystal, Index } from "./lattice";
import { dispersionOf, TUBES, xrayFactor, type Tube } from "./scattering";
import type { Radiation, Spectrum } from "./types";
import { toQ } from "./units";

/*
 * X-rays scattered by a powder of small crystals: which lines a crystal gives, how strong they are, and how wide
 * they become when the crystals are small. Lengths are in ångström and s is 1/d, as is usual for X-rays.
 */

/** Kα lines in ångström, from the energies of Deslattes et al. (Rev. Mod. Phys. 2003, 75, 35). */
export const RADIATION: Record<Tube, Radiation> = {
  Cr: { tube: "Cr", first: 2.289726, second: 2.293651 },
  Fe: { tube: "Fe", first: 1.936041, second: 1.939973 },
  Co: { tube: "Co", first: 1.788996, second: 1.792835 },
  Cu: { tube: "Cu", first: 1.540593, second: 1.544428 },
  Mo: { tube: "Mo", first: 0.709317, second: 0.713607 },
  Ag: { tube: "Ag", first: 0.559422, second: 0.563813 },
};

/** What is assumed where a file doesn't say. */
export const usualRadiation = (): Radiation => ({ ...RADIATION.Cu, guessed: true });

const isTube = (s: string | undefined): s is Tube => TUBES.includes(s as Tube);
export const tubeOf = (r: Radiation): Tube | undefined => (isTube(r.tube) ? r.tube : undefined);

/** The radiation behind a wavelength or the name of an anode that a file gives. */
export function radiationFrom(wavelength?: number, anode?: string, second?: number): Radiation {
  const named = (anode ?? "").trim().slice(0, 2).replace(/[^A-Za-z]/g, "");
  const metal = named && named[0].toUpperCase() + named.slice(1).toLowerCase();
  const first = wavelength && wavelength > 0.05 && wavelength < 10 ? wavelength : undefined;
  const only = second === 0 && { second: undefined };
  // a file can hold the mean of both lines, which lies between them
  const near = TUBES.find((t) => first !== undefined && first > RADIATION[t].first * 0.9995 && first < RADIATION[t].second! * 1.0003);
  if (near && (!isTube(metal) || metal === near)) return { ...RADIATION[near], ...only };
  if (first !== undefined) return { first, ...(second && second > first && second < 1.02 * first && { second }) };
  return isTube(metal) ? { ...RADIATION[metal], ...only } : usualRadiation();
}

/** "Cu Kα radiation (λ = 1.5406 Å)". */
export function radiationText(r: Radiation): string {
  const name = r.tube ? `${r.tube} K\u03b1${r.second ? "" : "_{1}"} radiation (\u03bb = ` : "radiation with a wavelength of ";
  return `${name}${r.first.toFixed(4)} \u00c5${r.tube ? ")" : ""}`;
}

export const radiationOf = (t: Pick<Spectrum, "radiation">): Radiation => t.radiation ?? usualRadiation();
/** The distance between planes in Å that goes with an angle. */
export const spacingAt = (twoTheta: number, wavelength: number): number => (2 * Math.PI) / toQ(twoTheta, wavelength);

/* ---------- cells ---------- */

export type System = "cubic" | "tetragonal" | "hexagonal" | "rhombohedral" | "orthorhombic" | "monoclinic" | "triclinic";

const same = (a: number, b: number) => Math.abs(a - b) < 1e-4 * Math.abs(a);

export function systemOf([a, b, c, al, be, ga]: number[]): System {
  const right = [al, be, ga].filter((v) => same(v, 90)).length;
  if (right === 3) return same(a, b) && same(b, c) ? "cubic" : same(a, b) ? "tetragonal" : "orthorhombic";
  if (same(a, b) && right === 2 && same(ga, 120)) return "hexagonal";
  if (same(a, b) && same(b, c) && same(al, be) && same(be, ga)) return "rhombohedral";
  return right === 2 ? "monoclinic" : "triclinic";
}

/** The lengths and angles that can change without changing the symmetry, as places in the list of six. */
export function freeIn(cell: number[]): number[] {
  const angle = [3, 4, 5].find((i) => !same(cell[i], 90)) ?? 4;
  return { cubic: [0], tetragonal: [0, 2], hexagonal: [0, 2], rhombohedral: [0, 3], orthorhombic: [0, 1, 2], monoclinic: [0, 1, 2, angle], triclinic: [0, 1, 2, 3, 4, 5] }[systemOf(cell)];
}

/** The cell with new values at the places that `freeIn` gives. */
export function withFree(cell: number[], values: number[]): number[] {
  const out = [...cell];
  const system = systemOf(cell);
  freeIn(cell).forEach((place, i) => (out[place] = values[i]));
  if (system === "cubic" || system === "rhombohedral") out[1] = out[2] = out[0];
  if (system === "tetragonal" || system === "hexagonal") out[1] = out[0];
  if (system === "rhombohedral") out[4] = out[5] = out[3];
  return out;
}

export function volume([a, b, c, al, be, ga]: number[]): number {
  const [x, y, z] = [al, be, ga].map((v) => Math.cos((v * Math.PI) / 180));
  return a * b * c * Math.sqrt(1 - x * x - y * y - z * z + 2 * x * y * z);
}

/** Gives 1/d for any plane of a cell. */
export function inverseSpacing(cell: number[]): (h: Index) => number {
  const [a, b, c] = cell;
  const [ca, cb, cg] = cell.slice(3).map((v) => Math.cos((v * Math.PI) / 180));
  const [sa, sb, sg] = [ca, cb, cg].map((v) => 1 - v * v);
  const v = 1 - ca * ca - cb * cb - cg * cg + 2 * ca * cb * cg;
  const m = [sa / (a * a * v), sb / (b * b * v), sg / (c * c * v), (2 * (ca * cb - cg)) / (a * b * v), (2 * (cg * ca - cb)) / (a * c * v), (2 * (cb * cg - ca)) / (b * c * v)];
  return ([h, k, l]) => Math.sqrt(m[0] * h * h + m[1] * k * k + m[2] * l * l + m[3] * h * k + m[4] * h * l + m[5] * k * l);
}

/* ---------- lines ---------- */

export interface PowderLine {
  /** One of the sets of planes behind it, written with the largest positive numbers first. */
  hkl: Index;
  /** 1/d, in 1/Å. */
  s: number;
  /** |F|² of one cell in electrons, added up over every set of planes that gives this line. */
  power: number;
}

/** The largest q that copper X-rays reach, in 1/Å. Further out, the lines of most crystals lie too close together to tell them apart. */
export const FAR = 8.2;
/** Where that is for these X-rays, in degrees of 2θ. */
export const farthest = (r: Radiation): number => (360 / Math.PI) * Math.asin(Math.min(1, (FAR * r.first) / (4 * Math.PI)));
/** The largest 1/d that planes are counted to, which is a q of 20. Their number grows with its third power. */
const MOST = 3.2;

const lead = ([h, k, l]: Index): number => 1e4 * ((h >= 0 ? 1 : 0) + (k >= 0 ? 1 : 0) + (l >= 0 ? 1 : 0)) + 100 * h + 10 * k + l;
const cache = new WeakMap<Crystal, Map<string, { to: number; lines: PowderLine[] }>>();

/** The lines of a powder of this crystal out to `end`, which is 1/d in 1/Å, with those of the widest planes first. */
export function powderLines(c: Crystal, end: number, tube?: Tube): PowderLine[] {
  const to = Math.min(end, MOST);
  const kept = cache.get(c) ?? new Map<string, { to: number; lines: PowderLine[] }>();
  cache.set(c, kept);
  const had = kept.get(tube ?? "");
  if (had && had.to >= to) return had.to === to ? had.lines : had.lines.filter((l) => l.s <= to);
  const lines = c.atoms ? work(c, to, tube) : [];
  kept.set(tube ?? "", { to, lines });
  return lines;
}

function work(c: Crystal, to: number, tube?: Tube): PowderLine[] {
  const cell = [...c.cell.slice(0, 3).map((v) => 10 * v), ...c.cell.slice(3)];
  const at = inverseSpacing(cell);
  // planes belong to one line when they stay together in another cell of the same symmetry
  const other = inverseSpacing(withFree(cell, freeIn(cell).map((place, i) => cell[place] * [1, 1.0137, 1.0291, 1.0113, 1.0171, 0.9871][i])));
  const elements = [...new Set(c.atoms!.map((a) => a.element))];
  const extra = elements.map((e) => dispersionOf(e, tube));
  const atoms = c.atoms!.map((a) => ({ ...a, of: elements.indexOf(a.element) }));
  const most = cell.slice(0, 3).map((v) => Math.floor(v * to));
  const found = new Map<string, PowderLine>();
  for (let h = 0; h <= most[0]; h++) for (let k = h ? -most[1] : 0; k <= most[1]; k++) for (let l = h || k ? -most[2] : 1; l <= most[2]; l++) {
    const hkl: Index = [h, k, l];
    const s = at(hkl);
    if (s > to) continue;
    const f = elements.map((e, i) => xrayFactor(e, (s * s) / 4) + extra[i][0]);
    let [re, im, are, aim] = [0, 0, 0, 0];
    for (const a of atoms) {
      const phase = 2 * Math.PI * (h * a.at[0] + k * a.at[1] + l * a.at[2]);
      const [cos, sin] = [Math.cos(phase), Math.sin(phase)];
      const [w, v] = [a.share * f[a.of], a.share * extra[a.of][1]];
      re += w * cos;
      im += w * sin;
      are += v * cos;
      aim += v * sin;
    }
    // this plane and its back together: what absorption adds to one it takes from the other
    const power = 2 * (re * re + im * im + are * are + aim * aim);
    const key = `${s.toFixed(6)} ${other(hkl).toFixed(6)}`;
    const line = found.get(key);
    const back: Index = [-h || 0, -k || 0, -l || 0];
    const better = lead(back) > lead(hkl) ? back : hkl;
    if (!line) found.set(key, { hkl: better, s, power });
    else {
      line.power += power;
      if (lead(better) > lead(line.hkl)) line.hkl = better;
    }
  }
  const all = [...found.values()].sort((a, b) => a.s - b.s);
  const top = all.reduce((m, l) => Math.max(m, l.power), 0);
  return all.filter((l) => l.power > 1e-6 * top);
}

/** The polarisation of X-rays from a tube, for a line at an angle θ. */
export const polarised = (theta: number): number => (1 + Math.cos(2 * theta) ** 2) / 2;

/**
 * How strong a line is on a diffractometer, besides the planes themselves: the Lorentz factor and the polarisation.
 * `theta` is in radians.
 */
export const lorentz = (theta: number): number => polarised(theta) / (Math.sin(theta) ** 2 * Math.cos(theta));

export interface Line {
  hkl: Index;
  /** In 1/Å, so that it holds for any wavelength. */
  q: number;
  /** Height over that of the strongest line. */
  height: number;
}

/** The lines of a crystal up to an angle, as strong as a diffractometer sees them. `scale` makes the cell larger or smaller. */
export function linesOf(c: Crystal, r: Radiation, to = 90, scale = 1, B = 0.6): Line[] {
  const reach = (2 * Math.sin((Math.min(to, 179) * Math.PI) / 360)) / r.first;
  const out = powderLines(c, reach * scale, tubeOf(r)).flatMap((l) => {
    const s = l.s / scale;
    return s < reach ? [{ hkl: l.hkl, q: 2 * Math.PI * s, height: l.power * lorentz(Math.asin((s * r.first) / 2)) * Math.exp((-B * s * s) / 2) }] : [];
  });
  const top = out.reduce((m, l) => Math.max(m, l.height), 1e-30);
  return out.map((l) => ({ ...l, height: l.height / top })).filter((l) => l.height >= 1e-3);
}

/* ---------- shapes of lines ---------- */

/** What makes lines wide. */
export interface Broadening {
  /** Full widths at half maximum in 1/Å, the same for every line: the Gaussian and the Lorentzian part of the size. */
  gauss: number;
  lorentz: number;
  /** Differences in spacing within the crystals, as Δd/d. */
  strain?: number;
}

/** The part of a pseudo-Voigt shape that is Lorentzian, and its width, for a Gaussian and a Lorentzian on top of each other (Thompson, Cox & Hastings, J. Appl. Crystallogr. 1987, 20, 79). */
export function combine(g: number, l: number): { width: number; mix: number } {
  const width = (g ** 5 + 2.69269 * g ** 4 * l + 2.42843 * g ** 3 * l ** 2 + 4.47163 * g ** 2 * l ** 3 + 0.07842 * g * l ** 4 + l ** 5) ** 0.2;
  const q = width > 0 ? l / width : 0;
  return { width, mix: Math.min(1, Math.max(0, 1.36603 * q - 0.47719 * q * q + 0.11116 * q ** 3)) };
}

const GAUSS = Math.sqrt(Math.PI / (4 * Math.LN2));

/**
 * Lines of a sphere are 1.107/D wide at half height. Their shape isn't quite one that is fitted here, and the fitted one
 * that comes nearest to it is this wide, over D.
 */
export const SPHERE = 1.068;
/** A sphere this wide, in Å, gives nearly this shape. */
export const ofSphere = (diameter: number): Broadening => ({ gauss: 0.955 / diameter, lorentz: 0.208 / diameter });

/**
 * How much the atoms of a crystal scatter on average, squared. This falls towards higher angles within a line as well,
 * and lines of small crystals are wide enough for that to matter.
 */
export function envelopeOf(c: Crystal, tube?: Tube): (s: number) => number {
  const parts = [...new Set(c.atoms?.map((a) => a.element))].map((element) => ({ element, share: c.atoms!.reduce((sum, a) => sum + (a.element === element ? a.share : 0), 0), extra: dispersionOf(element, tube) }));
  return (s) => parts.reduce((sum, q) => sum + q.share * ((xrayFactor(q.element, (s * s) / 4) + q.extra[0]) ** 2 + q.extra[1] ** 2), 0);
}

export interface Beam {
  radiation: Radiation;
  /** Width of a line of large crystals, in degrees of 2θ. */
  instrument: number;
}

export interface Grid {
  /** In degrees. */
  twoTheta: Float64Array;
  /** 1/d for each wavelength. */
  s: { at: Float64Array; share: number; wavelength: number }[];
  /** Polarisation over s, which belongs to the place and not to the line, as lines of small crystals are wide. */
  factor: Float64Array;
}

export function gridOf(twoTheta: Float64Array, r: Radiation, shift = 0): Grid {
  const theta = twoTheta.map((v) => ((v - shift) * Math.PI) / 360);
  const s = [{ wavelength: r.first, share: r.second ? 2 / 3 : 1 }, ...(r.second ? [{ wavelength: r.second, share: 1 / 3 }] : [])];
  return { twoTheta, s: s.map((w) => ({ ...w, at: theta.map((t) => (2 * Math.sin(t)) / w.wavelength) })), factor: theta.map((t) => polarised(t) / Math.max(Math.sin(t), 1e-3)) };
}

/** How far out a line is followed, in widths. Lorentzian tails are long. */
const REACH = 25;

/**
 * The pattern of a powder on a grid. A line of small crystals is symmetric in s, not in 2θ, and what falls off
 * towards higher angles does so within the line as well. With an `envelope`, the powers of the lines are over that.
 */
export function pattern(lines: PowderLine[], grid: Grid, b: Broadening, instrument: number, B = 0, envelope?: Float64Array): Float64Array<ArrayBuffer> {
  const n = grid.twoTheta.length;
  const out = new Float64Array(n);
  for (const { at, share, wavelength } of grid.s) {
    const step = (at[n - 1] - at[0]) / (n - 1);
    for (const { s, power } of lines) {
      const sin = (s * wavelength) / 2;
      if (sin >= 1) break;
      const own = ((instrument * Math.PI) / 180) * (Math.sqrt(1 - sin * sin) / wavelength);
      const { width, mix } = combine(Math.hypot(b.gauss, own), b.lorentz + 2 * (b.strain ?? 0) * s);
      const w = Math.max(width, 1e-7);
      const reach = w * (mix > 0.02 ? REACH : 2.5);
      if (s + reach < at[0] || s - reach > at[n - 1]) continue;
      const height = (share * power) / s;
      const [low, high] = [(height * mix * 2) / (Math.PI * w), (height * (1 - mix)) / (GAUSS * w)];
      const [k, e] = [4 / (w * w), (4 * Math.LN2) / (w * w)];
      let i = Math.max(0, Math.floor((s - reach - at[0]) / step) - 2);
      while (i > 0 && at[i] > s - reach) i--;
      while (i < n && at[i] < s - reach) i++;
      const near = 3 * w;
      for (; i < n && at[i] <= s + reach; i++) {
        const x = at[i] - s;
        out[i] += low / (1 + k * x * x) + (x < near && x > -near ? high * Math.exp(-e * x * x) : 0);
      }
    }
  }
  const s = grid.s[0].at;
  for (let i = 0; i < n; i++) out[i] *= grid.factor[i] * Math.exp((-B * s[i] * s[i]) / 2) * (envelope ? envelope[i] : 1);
  return out;
}

/** The pattern to expect of crystals this size, in nm, with its highest point at 100. */
export function calculated(c: Crystal, r: Radiation, size: number, range: [number, number] = [5, 90]): Omit<Spectrum, "source"> {
  const n = Math.round((range[1] - range[0]) / 0.02) + 1;
  const x = Float64Array.from({ length: n }, (_, i) => range[0] + 0.02 * i);
  const tube = tubeOf(r);
  const grid = gridOf(x, r);
  const envelope = envelopeOf(c, tube);
  const lines = powderLines(c, (2.2 * Math.sin((range[1] * Math.PI) / 360)) / r.first, tube).map((l) => ({ ...l, power: l.power / envelope(l.s) }));
  const y = pattern(lines, grid, ofSphere(10 * size), 0.1, 0.6, grid.s[0].at.map(envelope));
  const top = y.reduce((m, v) => Math.max(m, v), 1e-30);
  return {
    name: `${c.name}, calculated for ${size} nm`,
    kind: "xrd",
    x,
    y: y.map((v) => (100 * v) / top),
    xUnit: "2theta",
    yUnit: "%",
    radiation: { ...r, guessed: undefined },
    calculated: `the structure of ${c.name} (${c.source}) for spheres ${size} nm across`,
    warnings: [],
  };
}
