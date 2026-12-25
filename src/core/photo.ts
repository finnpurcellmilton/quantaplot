import { parabola } from "./fit";
import { coreIn, CORES, nameOf, RATIO, type Core, type Tube } from "./levels";
import type { Points } from "./process";
import type { Spectrum } from "./types";

/* What photoelectron spectra (XPS) have in common: the X-rays, the regions, and how sure each reading is. */

/** What the file of a photoelectron spectrum says about it. */
export interface Photo {
  /** Energy of the X-rays in eV. */
  photon?: number;
  /** The file doesn't say, so this is a guess. Once somebody has said it, this is false. */
  guessed?: boolean;
  /** Binding energies were worked out from kinetic ones with that guess, so they move with it. */
  kinetic?: boolean;
  /** What was scanned, "Ti 2p" or "Survey". */
  region?: string;
  /** The sample, which all regions of one measurement share. */
  sample?: string;
  /** The other regions of this sample are in files of their own. */
  apart?: boolean;
  /** Which share of the electrons the instrument lets through, at each reading as it was recorded. */
  passed?: Float64Array;
  /** What one electron adds to a reading, in the unit of the trace. */
  count?: number;
  /** The pass energy of the analyser, in eV. */
  pass?: number;
  /** The X-rays came through a monochromator. */
  mono?: boolean;
  /** Electrons were sprayed on the sample to make up for those that left. */
  flood?: boolean;
  /** A value that a series was measured at, as in "60 s" of etching. */
  at?: string;
  /** Not a measurement, but a curve of the fit that another program made of one. */
  part?: "line" | "background" | "sum";
}

/** Energies of the X-rays that laboratories use, in eV. */
export const PHOTONS: [name: string, energy: number][] = [["Al K\u03b1", 1486.6], ["Mg K\u03b1", 1253.6], ["Ag L\u03b1", 2984.3], ["Cr K\u03b1", 5414.8]];

export const isPhoto = (t: Pick<Spectrum, "kind">): boolean => t.kind === "xps";
/** These electrons were counted, and aren't a curve of somebody's fit. */
export const isCounted = (t: Pick<Spectrum, "kind" | "photo">): boolean => isPhoto(t) && !t.photo?.part;

/** Al K\u03b1 is what nearly every instrument has. */
export const photonOf = (t: Pick<Spectrum, "photo">): number => t.photo?.photon ?? PHOTONS[0][1];
/** The name of these X-rays, "Al K\u03b1", if they are those of a tube. */
export const photonName = (energy: number): string | undefined => PHOTONS.find(([, e]) => Math.abs(e - energy) < 1.5)?.[0];
/** The tube, if there are cross sections for it. */
export const tubeOf = (t: Pick<Spectrum, "photo">): Tube | undefined => ({ "Al K\u03b1": "Al", "Mg K\u03b1": "Mg" })[photonName(photonOf(t)) ?? ""] as Tube | undefined;

/** A spectrum that covers many elements, with peaks too coarse to be fitted. */
export const isSurvey = (t: Pick<Spectrum, "x">): boolean => t.x[t.x.length - 1] - t.x[0] > 180;

/** Traces of one sample share its charge, and make up its composition. */
export const sampleOf = (t: Pick<Spectrum, "photo" | "source">): string => `${t.photo?.apart ? "" : t.source}|${t.photo?.sample ?? ""}|${t.photo?.at ?? ""}`;

const inside = (t: Pick<Spectrum, "x">, at: number): boolean => at >= t.x[0] && at <= t.x[t.x.length - 1];

/**
 * The level that a region shows: what its name says, or otherwise the strongest line that is used for elements and lies in
 * its middle part. A survey has none.
 */
export function coreOf(t: Pick<Spectrum, "x" | "photo" | "name">): ReturnType<typeof coreIn> {
  if (isSurvey(t)) return null;
  const said = coreIn(t.photo?.region ?? "") ?? coreIn(t.name);
  if (said && inside(t, said.at + 1)) return said;
  // a name such as "Valence" or "Cu LMM" says that this is something else
  if (/\p{L}{2}/u.test((t.photo?.region ?? "").replace(/\b(eV|to|region|scan|spectrum)\b/gi, ""))) return null;
  const [a, b] = [t.x[0], t.x[t.x.length - 1]];
  const middle = (at: number) => at > a + 0.1 * (b - a) - 1 && at < b - 0.2 * (b - a);
  const all = USUAL.flatMap((e) => mainOf(e) ?? []).filter((c) => middle(c.at + 1));
  return all[0] ?? null;
}

/** Elements that are often measured, from the most usual on. */
export const USUAL = "C O N Si Ti S F Al Fe Cu Zn Cl Na P Ca K Mg Au Ag Pt Ni Co Mn Cr Cd Se Te In Sn Pd Mo W V Pb I Br Zr Nb Hf Ta Bi Sb As Ga Ge Ru Rh Ir Cs Ba Sr Y La Ce B Hg Li Tl Eu Gd Nd Sc Re Os Be Ar".split(" ");
/** Which shell an element is measured by, where that isn't the strongest one. */
const MEASURED: Record<string, string> = {
  ...{ Ge: "3d", As: "3d", Se: "3d", Ga: "2p", Mg: "1s", Na: "1s", Al: "2p", Si: "2p" },
  ...Object.fromEntries("Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Th U".split(" ").map((e) => [e, "4f"])),
};

/** The line that an element is usually known by. */
export function mainOf(element: string, tube: Tube = "Al"): Core | null {
  const all = CORES.get(element) ?? [];
  const strength = (c: Core) => c.strength[tube][0] + c.strength[tube][1];
  const seen = all.filter((c) => strength(c) > 0);
  const usual = seen.find((c) => c.shell === MEASURED[element]);
  return usual ?? seen.reduce<Core | null>((best, c) => (!best || strength(c) > strength(best) ? c : best), null);
}

export interface Pair {
  /** By how much the second line lies above the first, in eV. */
  split: number;
  /** Its area over that of the first. */
  ratio: number;
}

/** The two lines that every state of this level gives, or null for one line. */
export const pairOf = (c: Pick<Core, "shell" | "split"> | null): Pair | null => (c?.split ? { split: c.split, ratio: RATIO[c.shell[1]] } : null);

/** "Ti 2p" or "C 1s", for a trace. */
export const regionName = (t: Pick<Spectrum, "x" | "photo" | "name">): string => {
  if (isSurvey(t)) return "survey";
  const c = coreOf(t);
  return c ? nameOf(c) : t.photo?.region || t.name;
};

/**
 * What one electron adds to a reading. Counts scatter by their square root, so the scatter between neighbours shows it.
 * That is better than what follows from the time in the file (`said`), because many instruments divide by the number of
 * their detectors as well. Undefined where the numbers can't be counts, because some of them are below zero.
 */
export function countIn(y: ArrayLike<number>, said?: number): number | undefined {
  const off: number[] = [];
  let whole = true;
  for (let i = 0; i < y.length; i++) {
    if (!(y[i] >= 0)) return undefined;
    if (y[i] % 1) whole = false;
    // a parabola through three readings leaves six times the scatter of one
    if (i > 0 && i < y.length - 1 && y[i] > 0) off.push((y[i - 1] - 2 * y[i] + y[i + 1]) ** 2 / (6 * y[i]));
  }
  if (off.length < 8) return said ?? (whole ? 1 : undefined);
  off.sort((a, b) => a - b);
  // the middle of the squares of normal deviates lies at 0.455
  const count = off[off.length >> 1] / 0.455;
  // counts that were never divided by a time
  if (whole && count > 0.5 && count < 2) return 1;
  // steep lines with few readings look like scatter
  if (said && !(count > 0 && count < said)) return said;
  return count > 0 ? count : undefined;
}

/** "Survey", "wide scan" and the like. */
const WIDE = /\b(xps[\s_-]*)?(survey|overview|wide[\s_-]*scan|wide|full[\s_-]*scan)\b/i;

/** The region that a name speaks of, and what else it says: "Sample A" and "C 1s" from "Sample A_C1s scan". */
export function parted(name: string): { region?: string; rest: string } {
  const tidied = (s: string) => s.replace(/\b(scan|region|spectrum|xps)\b/gi, " ").replace(/[\s_,;]+/g, " ").replace(/^[\s\-.:]+|[\s\-.:]+$/g, "");
  const spaced = name.replace(/_/g, " ");
  const core = coreIn(spaced);
  if (core) {
    const own = new RegExp(`${core.element}[\\s-]*${core.shell}([\\s{]*[1357]\\s*[/\u2044]\\s*2\\}?|[1357](?!\\d))?`, "i");
    return { region: `${nameOf(core)}${core.spin ? `_{${core.spin}}` : ""}`, rest: tidied(spaced.replace(own, " ")) };
  }
  return WIDE.test(spaced) ? { region: "Survey", rest: tidied(spaced.replace(WIDE, " ")) } : { rest: name };
}

/** Where the highest point of a line lies between two energies, from a parabola through its top. */
export function topOf(p: Points, from: number, to: number): number | null {
  const at = [...p.x.keys()].filter((i) => p.x[i] >= from && p.x[i] <= to);
  if (at.length < 5) return null;
  // a mean over a few readings finds the top through the noise
  const step = (p.x[at[at.length - 1]] - p.x[at[0]]) / (at.length - 1);
  const half = Math.max(1, Math.round(0.35 / step));
  const soft = (i: number) => {
    let [sum, n] = [0, 0];
    for (let j = Math.max(0, i - half); j <= Math.min(p.x.length - 1, i + half); j++) [sum, n] = [sum + p.y[j], n + 1];
    return sum / n;
  };
  const best = at.reduce((m, i) => (soft(i) > soft(m) ? i : m), at[0]);
  if (best === at[0] || best === at[at.length - 1]) return null;
  const reach = Math.max(0.5, 2 * step);
  const near = at.filter((i) => Math.abs(p.x[i] - p.x[best]) <= reach);
  const bent = parabola(p, near[0], near[near.length - 1] + 1, p.x[best], reach);
  const by = bent && bent[2] < 0 ? (-reach * bent[1]) / (2 * bent[2]) : 0;
  return p.x[best] + (Math.abs(by) <= reach ? by : 0);
}

/** Lines that are set to a known energy to correct for the charge of a sample. */
export const FIXED: { line: string; core: string; to: number; what: string }[] = [
  { line: "C 1s", core: "C 1s", to: 284.8, what: "C 1s of carbon from the air" },
  { line: "Au 4f_{7/2}", core: "Au 4f", to: 84, what: "Au 4f\u2087/\u2082 of gold" },
];

type Readings = Pick<Spectrum, "x" | "y" | "kind" | "photo" | "name"> & { raw?: Points };

/** Where one of these lines was recorded, from its own region, or otherwise from a survey. The highest point counts. */
export function foundAt(line: string, traces: Readings[]): { at: number; name: string } | null {
  const core = coreIn(FIXED.find((f) => f.line === line)?.core ?? "");
  if (!core) return null;
  const asRecorded = (t: Readings) => ({ ...t, ...(t.raw && { x: t.raw.x, y: t.raw.y }) });
  const some = traces.filter(isCounted).map(asRecorded);
  const narrow = some.filter((t) => coreOf(t)?.element === core.element && coreOf(t)?.shell === core.shell);
  for (const t of [...narrow, ...some.filter(isSurvey)]) {
    const at = topOf(t, core.at - 8, core.at + 10);
    if (at !== null) return { at: Number(at.toFixed(2)), name: t.name };
  }
  return null;
}
