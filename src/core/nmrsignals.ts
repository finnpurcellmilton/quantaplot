import { list } from "./labels";
import { nucleusText, type Nmr } from "./nmr";
import { DRY, expected, findPeaks, fits, integral, knownOf, misplaced, nameSignal, narrowest, paired, perProton, signalsOf, sliceOf, solventLines, splitByMagnet, upright, type Found, type Known, type Misplaced, type NmrPeak, type Signal } from "./nmrpeaks";
import { SHARP, broadIn, broadSignals, isBroad, partOf, steps, type Broad, type Steps } from "./nmrbroad";
import type { Points } from "./process";
import { unsplit, type Multiplet } from "./multiplet";
import { byFluorine, isWater, LISTED, SOLVENT, waterAt } from "./shifts";
import { CITE } from "./sources";
import type { Spectrum } from "./types";
import type { Report, Sentence } from "./working";

/* The signals of an NMR spectrum as a list, with what to write about them in a paper. */

export type NmrTrace = Pick<Spectrum, "name" | "x" | "y" | "recorded"> & { nmr: Nmr };

export const hasNmr = <T extends Pick<Spectrum, "nmr">>(t: T): t is T & { nmr: Nmr } => t.nmr !== undefined;

/** A signal in the list. Places are in ppm of the spectrum before it was moved, so that they stay with their peaks. */
export interface Listed {
  from: number;
  to: number;
  /** What the user says it is, where the program is wrong. */
  kind?: string;
  /** What it was assigned to, as in "H-3". */
  note?: string;
  /** Left out of the text and of the figure. */
  skip?: boolean;
}

/** Which signal says how large the area of one nucleus is. */
export interface Counted {
  from: number;
  to: number;
  n: number;
}

/** What a structure on the figure says about the compound. The H on O, N or S are loose: they can be missing. */
export interface Compound {
  formula: string;
  H: number;
  loose: number;
}

export interface SignalRow {
  item: Listed;
  /** In ppm as plotted. */
  from: number;
  to: number;
  at: number;
  m: Multiplet;
  /** "br s" and the like, as it goes into the text. */
  kind: string;
  area: number;
  /** How many nuclei the area stands for. */
  n: number;
  known?: Known;
  /** Its tallest line points down. */
  down?: true;
  /** Its lines are all less tall than `usualShare` of the tallest one. */
  weak?: true;
  /** The foot of the far larger line at this place lies under the signal. This share of all that is there was taken off, and `rest` is what stays. */
  foot?: { at: number; share: number; rest: Points };
  /** Its broad line, where that doesn't stand out and was found by its area. */
  broad?: Broad;
  /** A broad line with narrow ones on its side, which are counted together. */
  mixed?: true;
}

const offsets = new WeakMap<Float64Array, Map<string, number>>();
/** How far a spectrum has to move for its solvent to be where it belongs, unless somebody has seen to that. */
export function offsetOf(t: NmrTrace): number {
  const { nucleus, mhz, solvent, how } = t.nmr;
  if (how.by) return 0;
  const key = [nucleus, mhz, solvent].join(" ");
  const had = offsets.get(t.y) ?? new Map<string, number>();
  offsets.set(t.y, had);
  let by = had.get(key);
  if (by === undefined) {
    const m = misplaced(findPeaks(t, mhz, 0.005), nucleus, mhz, solvent, waterIn(t));
    had.set(key, (by = m && !m.weak ? m.by : 0));
  }
  return by;
}

/** Where water is when it is the solvent and the file says how warm it was. */
function waterIn(t: Pick<NmrTrace, "nmr" | "recorded">): number | undefined {
  const celsius = Number.parseFloat(t.recorded?.temperature ?? "") - 273.15;
  return isWater(t.nmr.solvent) && celsius > -5 && celsius < 105 ? waterAt(celsius) : undefined;
}

/** The peak that says where 0 ppm is, if there is one. */
export const placeIn = (t: NmrTrace): Misplaced | null => misplaced(linesOf(t), t.nmr.nucleus, t.nmr.mhz, t.nmr.solvent, waterIn(t));

/** Whether that peak stands where it belongs, and what to say about it. */
export function placeText(t: Pick<NmrTrace, "nmr" | "recorded">, m: Misplaced): { right: boolean; text: string } {
  const { nucleus, solvent } = t.nmr;
  const H = nucleus === "1H";
  const right = Math.abs(m.by) < (H ? 0.004 : 0.04);
  const moves = H && isWater(solvent) && m.name === SOLVENT[solvent!].residual;
  const known = waterIn(t) !== undefined;
  const should = `${m.should.toFixed(2)} ppm${moves && known ? ` at ${t.recorded!.temperature}` : ""}`;
  const text = right ? `${m.name} is at ${should}, where it belongs.` : m.weak ? `The line at ${minus(m.at.toFixed(H ? 3 : 2))} ppm could be ${m.name}, which belongs at ${should}. Nothing else in the spectrum confirms it, so check first that it isn\u2019t from your sample.` : `${m.name} seems to be at ${minus(m.at.toFixed(H ? 3 : 2))} ppm, and belongs at ${should}.`;
  return { right, text: `${text}${moves && !known ? " That is for 23 \u00b0C. Water is 0.01 ppm lower for each degree above it, and the file doesn\u2019t say how warm the sample was." : ""}` };
}

export interface Places<T> {
  /** Their known peak isn't where it belongs. */
  move: { t: T; m: Misplaced }[];
  right: T[];
  /** A line of these could be the solvent, but nothing confirms it. */
  unsure: { t: T; m: Misplaced }[];
  /** No known peak was found in these. */
  unknown: T[];
  /** Somebody placed these already. */
  placed: T[];
}
/** For several spectra, such as those of a titration, where the known peak of each is. */
export function placesOf<T extends NmrTrace>(list: T[]): Places<T> {
  const out: Places<T> = { move: [], right: [], unsure: [], unknown: [], placed: [] };
  const found = list.map((t) => ({ t, m: t.nmr.how.by ? null : placeIn(t) }));
  // what something confirms in one spectrum is the same line at the same place in another
  const confirmed = (t: T, m: Misplaced) => found.some((o) => o.m && !o.m.weak && o.m.name === m.name && o.t.nmr.solvent === t.nmr.solvent && Math.abs(o.m.at - m.at) < 0.012);
  for (const { t, m } of found) {
    if (t.nmr.how.by) out.placed.push(t);
    else if (!m) out.unknown.push(t);
    else if (m.weak && !confirmed(t, m)) out.unsure.push({ t, m });
    else if (placeText(t, m).right) out.right.push(t);
    else out.move.push({ t, m });
  }
  return out;
}

/** What is known to be at this place, for a peak that somebody puts there. */
export const nameAt = (t: Pick<NmrTrace, "nmr" | "recorded">, at: number): string | undefined =>
  expected(t.nmr.nucleus, t.nmr.solvent, waterIn(t)).find((e) => Math.abs(e.at - at) < (isWater(t.nmr.solvent) ? 0.006 : 0.001))?.name;

/** What a reference is called in the methods: "residual CHCl3 at 7.26 ppm". */
export function referenceName(t: Pick<NmrTrace, "nmr" | "recorded">, name: string, should: number): string {
  const { nucleus, solvent } = t.nmr;
  const of = expected(nucleus, solvent).find((e) => e.name === name)?.of;
  // which of the two was in the tube, only people know
  if (of === "reference" && isWater(solvent)) return `[${name}] at ${minus(should.toFixed(2))} ppm`;
  const warm = of === "solvent" && Math.abs(should - (waterIn(t) ?? NaN)) < 0.006 ? ` (${t.recorded!.temperature})` : "";
  return `${of === "solvent" && nucleus === "1H" && solvent !== "H2O/D2O" ? "residual " : ""}${name} at ${minus(should.toFixed(2))} ppm${warm}`;
}

/** Solvents in which water moves up: those that draw it, but not water itself, nor acids. */
const draws = (nucleus: string, solvent: string | undefined) => {
  const s = solvent && !DRY.includes(solvent) ? SOLVENT[solvent] : undefined;
  return nucleus === "1H" && s && s.water < 6 && s.water !== s.H[0].at ? s : undefined;
};

const waters = new WeakMap<Float64Array, Map<string, number | undefined>>();
/**
 * Where water is in a wet sample. The more of it there is in a solvent that draws it, the higher its line moves, from the
 * usual place towards that of water itself. One line there that is far larger than the usual signal of the sample is water.
 * Where water is the solvent, its place follows from the temperature, unless the largest line around there says otherwise.
 */
export function wetAt(t: NmrTrace): number | undefined {
  const { nucleus, mhz, solvent } = t.nmr;
  const itself = nucleus === "1H" && isWater(solvent);
  const s = itself ? SOLVENT[solvent!] : draws(nucleus, solvent);
  if (!s) return undefined;
  const off = offsetOf(t);
  const usual = (itself && waterIn(t)) || s.water;
  // from 5.06 ppm at 0 \u00b0C down to 4.05 at 100 \u00b0C
  const [below, above] = itself ? [usual - 4, 5.1 - usual] : [0.15, 1.5];
  const key = [mhz, solvent, off].join(" ");
  const had = waters.get(t.y) ?? new Map<string, number | undefined>();
  waters.set(t.y, had);
  if (!had.has(key)) {
    const all = signalsOf(t, findPeaks(t, mhz, 0), nucleus, mhz, solvent, off, itself ? usual : undefined).filter((g) => !g.known || g.known.of === (itself ? "solvent" : "water")).map((g) => ({ q: tallest(g.peaks), g, area: integral(t, g.from, g.to, mhz) }));
    const alone = ({ q, g }: (typeof all)[number]) => q.at + off > usual - below && q.at + off < usual + above && q.height > 0.6 * g.peaks.reduce((sum, o) => sum + o.height, 0) && !paired(q, g.peaks, mhz, 3.5);
    const water = all.filter(alone).sort((a, b) => b.area - a.area)[0];
    const times = itself && water && Math.abs(water.q.at + off - usual) < 0.25 ? 3 : 12;
    const others = all.filter((o) => o !== water && o.area > 0).map((o) => o.area).sort((a, b) => a - b);
    // those of impurities say nothing about what is usual
    const own = others.filter((a) => a > 0.02 * others[others.length - 1]);
    had.set(key, water && own.length && water.area > times * own[own.length >> 1] ? water.q.at + off : itself ? usual : undefined);
  }
  return had.get(key);
}

/** Parts with peaks that aren't from the sample. */
const strange = (t: NmrTrace) => {
  const all = expected(t.nmr.nucleus, t.nmr.solvent, wetAt(t));
  const off = offsetOf(t);
  return (q: NmrPeak, narrow: number) => all.some((e) => Math.abs(e.at - q.at - off) < 2 * e.near && fits(e, q.width, narrow));
};

const below = new WeakMap<Float64Array, NmrPeak[]>();
/** Clear lines that point down, as tall as a tenth of the tallest. The other half of a line in the wrong phase isn't one. */
function pointingDown(t: NmrTrace): NmrPeak[] {
  let had = below.get(t.y);
  if (!had) {
    const { peaks, noise } = findPeaks(t, t.nmr.mhz, 0, undefined, true);
    const top = Math.max(0, ...peaks.map((q) => q.height));
    const f = t.nmr.mhz || 1;
    had = peaks.filter((q) => q.down && q.height > Math.max(0.1 * top, 20 * noise) && !peaks.some((o) => !o.down && o.height > 0.5 * q.height && Math.abs(o.at - q.at) * f < 6 * Math.max(o.width, q.width)));
    below.set(t.y, had);
  }
  return had;
}

/** Signals of a DEPT-135 or an APT spectrum point up or down, and both count. The file doesn't always say that it is one. */
export const signedLines = (t: NmrTrace): boolean => t.nmr.both === true || (t.nmr.nucleus === "13C" && pointingDown(t).length > 0);
const pointsOf = (t: NmrTrace): Points => (signedLines(t) ? { x: t.x, y: upright(t.y) } : t);

/** Lines have to be this share of the tallest one to be listed as a matter of course. */
export const usualShare = (nucleus: string): number => (nucleus === "1H" ? 0.01 : 0.03);

/** A shift that a carbon can have. */
const ofCarbon = (ppm: number): boolean => ppm > -10 && ppm < 230;

const peaksOf = new WeakMap<Float64Array, Map<string, Found>>();
/** The lines of a spectrum that reach this share of the tallest one of the sample. */
export function linesOf(t: NmrTrace, least?: number): Found {
  const share = least ?? usualShare(t.nmr.nucleus);
  const both = signedLines(t);
  const key = [share, t.nmr.mhz, t.nmr.solvent, t.nmr.nucleus, t.nmr.how.by, both].join(" ");
  const had = peaksOf.get(t.y) ?? new Map<string, Found>();
  peaksOf.set(t.y, had);
  let found = had.get(key);
  if (!found) {
    found = findPeaks(t, t.nmr.mhz, share, strange(t), both);
    // Heights say nothing for carbon, so a line at the very end counts too. But it isn't the bend of the baseline there,
    // nor at a shift that carbon hardly has: then it is one from beyond the other end.
    const { peaks, ends } = found;
    const widths = peaks.map((q) => q.width).sort((a, b) => a - b);
    const real = t.nmr.nucleus === "13C" ? ends.filter((q) => q.width < Math.min(SHARP, 4 * (widths[widths.length >> 1] ?? 0)) && ofCarbon(q.at)) : [];
    if (real.length) found = { ...found, peaks: [...peaks, ...real].sort((a, b) => a.at - b.at) };
    had.set(key, found);
  }
  return found;
}

/** Whether a line lies further from the place of the solvent, water or reference than that is ever found in a clean sample. */
const unsure = (known: Known, at: number, t: NmrTrace): boolean => {
  const e = placeOf(known, at, t);
  return e !== undefined && Math.abs(at + offsetOf(t) - e.at) > e.sure;
};
const placeOf = (known: Known, at: number, t: NmrTrace) => {
  const away = (e: { at: number }) => Math.abs(at + offsetOf(t) - e.at);
  return expected(t.nmr.nucleus, t.nmr.solvent, wetAt(t)).filter((e) => e.of === known.of && e.name === known.name).sort((a, b) => away(a) - away(b))[0];
};
const tallest = (peaks: NmrPeak[]): NmrPeak => peaks.reduce((a, b) => (b.height > a.height ? b : a));

/**
 * One proton in a hundred sits on a carbon-13, which splits its line into two that stand far apart to either side of it.
 */
const satellite = (q: NmrPeak, peaks: NmrPeak[], mhz: number): boolean =>
  peaks.some((t) => {
    const d = Math.abs(q.at - t.at) * mhz;
    return q.height < 0.012 * t.height && d > 55 && d < 135 && peaks.some((o) => Math.abs(o.at + q.at - 2 * t.at) * mhz < 2.5 && o.height < 2 * q.height && q.height < 2 * o.height);
  });

/** By how many Hz the magnet splits every line, if it does. */
const splitOf = (t: NmrTrace) => splitByMagnet(linesOf(t).peaks, t.nmr.nucleus, t.nmr.mhz, t.nmr.solvent, offsetOf(t), wetAt(t));

/** At most so many weak signals are listed. */
const MOST = 12;

/** Signals that are clear of the noise, but less tall than what is usually listed: broad ones, quaternary carbons and impurities. */
function weaker(t: NmrTrace, listed: Signal[]): { signals: Signal[]; more: number } {
  const { nucleus, mhz, solvent } = t.nmr;
  const f = mhz || 1;
  const all = linesOf(t, 0.0005);
  const free = all.peaks.filter((q) => q.height > 8 * all.noise && !listed.some((s) => q.at > s.from - 6 / f && q.at < s.to + 6 / f) && !(nucleus === "1H" && satellite(q, all.peaks, f)));
  const signals = signalsOf(pointsOf(t), { ...all, peaks: free }, nucleus, mhz, solvent, offsetOf(t), wetAt(t), splitOf(t)?.by)
    .filter((s) => !s.known)
    // what is listed already keeps its place
    .map((s) => ({ ...s, from: Math.max(s.from, ...listed.map((l) => (l.to <= s.peaks[0].at ? l.to : -Infinity))), to: Math.min(s.to, ...listed.map((l) => (l.from >= s.peaks[s.peaks.length - 1].at ? l.from : Infinity))) }));
  const kept = [...signals].sort((a, b) => tallest(b.peaks).height - tallest(a.peaks).height).slice(0, MOST);
  return { signals: signals.filter((s) => kept.includes(s)), more: signals.length - kept.length };
}

/**
 * The signals that the program finds. Those that aren't from the sample aren't counted, nor are those that stand for
 * less than half a nucleus, as impurities do, or can't be counted at all. How large a nucleus is follows from a number
 * that was typed or from the formula, if there is one. What could be from the sample after all is said by `doubtsAbout`.
 */
export function suggested(t: NmrTrace, counted?: Counted, compound?: Compound): Listed[] {
  const { found, unit } = searched(t);
  const by = (one: number) => found.map(({ item, counts }): Listed => (counts(one) ? item : { ...item, skip: true }));
  if (!counted && !compound) return by(unit);
  const known = rowsOf(t, by(unit), counted, compound).find((r) => r.n > 0);
  return by(known ? known.area / known.n : unit);
}

/**
 * The area of a signal, without the foot of a far larger line, such as that of water. A foot falls with the square of the
 * distance, and the readings at both ends of the signal say how high it is. If one is far higher than the height and the
 * width of the large line give, something else lies there too, and these are used. If one is far lower, nothing is taken off.
 */
function sizeOf(t: NmrTrace, p: Points, from: number, to: number): Pick<SignalRow, "area" | "foot"> {
  const f = t.nmr.mhz || 1;
  const area = integral(p, from, to, f);
  if (!countable(t.nmr.nucleus)) return { area };
  const mine = linesOf(t, 0.0005).peaks.filter((q) => q.at >= from && q.at <= to);
  const top = Math.max(0, ...mine.map((q) => q.height));
  const lines = linesOf(t).peaks;
  const away = (q: NmrPeak, x: number) => ((x - q.at) * f) / (q.width / 2);
  const [thin, narrow, apart] = [Math.min(...mine.map((q) => q.width)), narrowest(lines), strange(t)];
  // The wider a line, the higher its foot, so one can be large without being tall. Two signals of the sample both leave a
  // foot under the other, so there one has to be far larger. Lines that run together have the width of them all.
  const wide = (q: NmrPeak) => {
    const [large, alike] = thin < 0.4 * q.width && apart(q, narrow) ? [0.5, 0.75] : [4, 0];
    return areaOf(q) > large * area && (areaOf(q) / Math.PI) * (Math.atan(away(q, to)) - Math.atan(away(q, from))) > 0.05 * area
      && !lines.some((o) => o !== q && Math.abs(away(q, o.at)) < 3 && o.height > 0.2 * q.height && o.width > alike * q.width);
  };
  const tall = top && area > 0 ? lines.filter((q) => (q.at < from || q.at > to) && (q.height > 20 * top || wide(q))) : [];
  if (!tall.length) return { area };
  const under = (q: NmrPeak, x: number, half = q.width / 2) => q.height / (1 + (((x - q.at) * f) / half) ** 2);
  const { x, y } = sliceOf(p, from, to, f);
  const foot = x.map((v) => tall.reduce((sum, q) => sum + under(q, v / f), 0));
  const mean = (v: Float64Array) => v.reduce((a, b) => a + b, 0) / v.length;
  // the signal has a small foot of its own, which stays
  const half = Math.min(...mine.map((q) => q.width)) / 2;
  const rest = Math.max(0, area - mean(foot) * (to - from) * f) / (Math.PI * half * mine.reduce((sum, q) => sum + q.height, 0));
  const own = x.map((v) => rest * mine.reduce((sum, q) => sum + under(q, v / f, half), 0));
  const some = Math.max(3, Math.round(0.08 * x.length));
  const read = [[0, some], [-some, undefined]].map(([a, b]) => (mean(y.slice(a, b)) - mean(own.slice(a, b))) / mean(foot.slice(a, b)));
  if (!(Math.min(...read) > 0.2)) return { area };
  const [first, last] = read.map((v) => (v < 2 ? v : 1));
  const less = foot.map((v, i) => v * (first + ((last - first) * i) / (x.length - 1)));
  const off = less.reduce((a, b) => a + b, 0) * (x[1] - x[0]);
  const middle = (from + to) / 2;
  return off > 0.03 * area ? { area: area - off, foot: { at: tall.reduce((a, b) => (under(b, middle) > under(a, middle) ? b : a)).at, share: off / area, rest: { x: x.map((v) => v / f), y: y.map((v, i) => v - less[i]) } } } : { area };
}

type Sized = { s: Signal } & Pick<SignalRow, "area" | "foot">;
const areaOf = (q: NmrPeak) => (Math.PI / 2) * q.height * q.width;

/**
 * Signals on the side of a broad one, such as free ligands beside those that are bound to a dot. The spectrum doesn't
 * come down between them, so a cut there takes a part of the broad one away. Tops that noise makes on it count too.
 */
function onBroad(p: Points, f: number, all: Sized[], least: number): Sized[][] {
  const out: Sized[][] = [];
  const free = () => all.filter((a) => !a.s.known && !out.some((g) => g.includes(a)));
  const index = (ppm: number) => Math.round((ppm - p.x[0]) / (p.x[1] - p.x[0]));
  const low = (a: number, b: number) => p.y.subarray(index(Math.min(a, b)), index(Math.max(a, b)) + 1).reduce((m, v) => Math.min(m, v), Infinity);
  const broad = free().flatMap((a) => a.s.peaks.filter((q) => q.width > 15 && areaOf(q) > least && isBroad(p, q, f)).map((q) => ({ a, q })));
  for (const { a, q } of broad.sort((u, v) => areaOf(v.q) - areaOf(u.q))) {
    if (!free().includes(a)) continue;
    const away = (l: NmrPeak) => (Math.abs(l.at - q.at) * f) / q.width;
    const under = (l: NmrPeak) => q.height / (1 + 4 * away(l) ** 2);
    const beside = free().filter(({ s }) => s !== a.s
      && s.peaks.some((l) => (away(l) < 1.2 && low(l.at, q.at) > 0.3 * q.height) || (away(l) < 1.5 && tallest(s.peaks).height < 1.5 * under(l)))
      // the numbers of a signal that is larger than the broad one hardly change
      && s.peaks.reduce((sum, l) => sum + areaOf({ ...l, height: Math.max(0, l.height - under(l)) }), 0) < areaOf(q));
    if (beside.length) out.push([a, ...beside]);
  }
  return out;
}

/** Most of what is there is the foot of another line. Such a signal says nothing about the scale. */
const rough = (r: Pick<SignalRow, "foot">): boolean => (r.foot?.share ?? 0) > 0.5;

interface Search {
  /** Each signal, and whether it is counted if a nucleus is so large. */
  found: { item: Listed; counts: (one: number) => boolean }[];
  unit: number;
  /** How many clear signals are too weak for the list. */
  more: number;
  /** The broad signals, and what is needed to measure one that somebody marks. */
  broad: Broad[];
  steps?: Steps;
}
const searches = new WeakMap<Float64Array, Map<string, Search>>();
function searched(t: NmrTrace): Search {
  const key = [t.nmr.nucleus, t.nmr.mhz, t.nmr.solvent, t.nmr.how.moved, t.nmr.how.by, t.nmr.both].join(" ");
  const had = searches.get(t.y) ?? new Map<string, Search>();
  searches.set(t.y, had);
  let found = had.get(key);
  if (!found) had.set(key, (found = search(t)));
  return found;
}

function search(t: NmrTrace): Search {
  const { nucleus, mhz, solvent, how } = t.nmr;
  const [p, counts] = [pointsOf(t), countable(nucleus)];
  const sized = (s: Signal): Sized => ({ s, ...sizeOf(t, p, s.from, s.to) });
  const main = signalsOf(p, linesOf(t), nucleus, mhz, solvent, offsetOf(t), wetAt(t), splitOf(t)?.by).map(sized);
  const own = main.filter(({ s }) => !s.known);
  const least = counts ? 0.003 * own.reduce((sum, a) => sum + a.area, 0) : -Infinity;
  const mine = own.filter((a) => a.area >= least && !rough(a)).map((a) => a.area);
  const { signals, more } = weaker(t, main.map(({ s }) => s));
  const weak = signals.map(sized);
  let unit = counts && mine.length ? perProton(mine) : Infinity;
  // a weak signal can be the one proton that all the others are multiples of
  if (unit < Infinity) unit = perProton([...mine, ...weak.filter((a) => a.area >= 0.4 * unit && !rough(a)).map((a) => a.area)]);
  const listed = (s: { from: number; to: number }, counts: (one: number) => boolean, kind?: string) => ({ item: { from: s.from - how.moved, to: s.to - how.moved, ...(kind && { kind }) }, counts });
  const f = mhz || 1;
  const groups = unit < Infinity ? onBroad(p, f, [...main, ...weak], 0.25 * unit).map((all) => ({ all, from: Math.min(...all.map(({ s }) => s.from)), to: Math.max(...all.map(({ s }) => s.to)) })) : [];
  const sharp = linesOf(t, 0.0005).peaks.filter((q) => q.width < SHARP);
  const clear = (s: { from: number; to: number }) => sharp.some((q) => q.at >= s.from && q.at <= s.to);
  const busy = [...[...main, ...weak].map(({ s }) => s).filter((s, i) => i < main.length || clear(s)), ...groups.filter(clear)].map((s): [number, number] => [s.from, s.to]);
  const seen = nucleus === "1H" && unit < Infinity ? steps(p, f, sharp, [...busy, ...sharp.map((q): [number, number] => [q.at - Math.max(6 * q.width, 10) / f, q.at + Math.max(6 * q.width, 10) / f])], unit) : undefined;
  const every = seen ? broadSignals(seen, f, 0.4 * unit) : [];
  // where there is only noise on a broad line, the fit measures it better
  const both = groups.filter((g) => clear(g) || !every.some((b) => b.at > g.from && b.at < g.to));
  const alone = (a: Sized) => !both.some((g) => g.all.includes(a));
  const [rest, large] = [main.filter(alone), weak.filter((a) => alone(a) && (!counts || a.area >= 0.03 * unit))];
  const over = (b: Broad) => [...rest, ...large.filter((a) => clear(a.s))].filter(({ s }) => b.at > s.from && b.at < s.to);
  // the foot of a line isn't a broad signal under it
  const broad = every.filter((b) => over(b).every(({ s }) => s.peaks.every((q) => b.wide * f > 3 * q.width)));
  const wide = broad.flatMap((b) => {
    const narrow = over(b);
    // larger ones, and those that aren't from the sample, stay as they are: `doubtsAbout` says what lies under them
    if (narrow.some((a) => a.s.known) || narrow.reduce((sum, { s, area }) => sum + area - partOf(b, s.from, s.to), 0) > b.area) return [];
    // tops that noise makes on it aren't signals of their own
    const parts = [...narrow, ...large.filter(({ s }) => !clear(s) && Math.abs(tallest(s.peaks).at - b.at) < 1.1 * b.wide)];
    const ends = [...[...rest, ...large].filter((q) => !parts.includes(q)).map(({ s }) => s), ...both].flatMap((s) => [s.from, s.to]);
    // two broad ones share the place between them
    ends.push(...broad.filter((o) => o !== b).map((o) => (b.at * o.wide + o.at * b.wide) / (b.wide + o.wide)));
    const [from, to] = [Math.max(b.at - 1.1 * b.wide, ...ends.filter((v) => v < b.at)), Math.min(b.at + 1.1 * b.wide, ...ends.filter((v) => v > b.at))];
    return [{ parts, item: listed({ from, to }, (one) => parts.some((a) => rest.includes(a) || a.area >= 0.5 * one), narrow.length ? "br" : undefined) }];
  });
  const single = (a: Sized) => !wide.some((b) => b.parts.includes(a));
  return {
    found: [
      // those that are as large as a signal of the sample, and not quite where water or TMS is, count as well
      ...rest.filter(single).map(({ s, area }) => listed(s, (one) => (s.known ? area >= 0.8 * one && unsure(s.known, tallest(s.peaks).at, t) : one < Infinity ? area >= 0.45 * one : area >= least))),
      ...large.filter(single).map(({ s, area }) => listed(s, (one) => area >= 0.5 * one)),
      ...wide.map((b) => b.item),
      ...both.map((g) => listed(g, (one) => g.all.reduce((sum, a) => sum + a.area, 0) >= 0.5 * one, "br")),
    ].sort((a, b) => a.item.from - b.item.from),
    unit,
    more: more + weak.filter(alone).length - large.length,
    broad,
    steps: seen,
  };
}

/** The area of a part of the spectrum. Where no line stands out, there can be a broad signal, also with narrow ones on it. */
function measured(t: NmrTrace, p: Points, from: number, to: number, kind?: string): Pick<SignalRow, "area" | "foot" | "broad"> {
  const within = (q: { at: number }) => q.at >= from && q.at <= to;
  const { broad: all, steps: seen } = searched(t);
  const found = all.filter(within);
  if (kind?.trim() === "br" && found.length === 1 && linesOf(t, 0.0005).peaks.some((q) => within(q) && q.width < SHARP)) {
    const size = sizeOf(t, p, from, to);
    // the broad one goes on beyond the ends
    return { ...size, area: size.area + found[0].area - partOf(found[0], from, to), broad: found[0] };
  }
  const broad = linesOf(t).peaks.some(within) ? [] : found.length ? found : seen ? [broadIn(seen, t.nmr.mhz, from, to)] : [];
  return broad.length === 1 && broad[0] ? { area: broad[0].area, broad: broad[0] } : sizeOf(t, p, from, to);
}

/** What can be wrong about the water in the list: a line that was taken for it, one that could be it, and one inside a signal. */
function aboutWater(t: NmrTrace, rows: SignalRow[]): string[] {
  const { nucleus, solvent } = t.nmr;
  const s = nucleus === "1H" && solvent ? SOLVENT[solvent] : undefined;
  if (!s) return [];
  if (Number.isNaN(s.water)) return [`The program doesn\u2019t know where water is in ${s.text}. If its line is counted, untick it.`];
  const [off, digits] = [offsetOf(t), (v: number) => v.toFixed(2)];
  const free = (r: SignalRow) => !r.item.skip && !r.item.note;
  const itself = isWater(solvent);
  const usual = waterIn(t) ?? s.water;
  const rises = itself ? `at ${digits(usual)} ppm at ${waterIn(t) ? t.recorded!.temperature : "23 \u00b0C"}, and lower the warmer it is` : s.water > 4.5 ? `at about ${digits(s.water)} ppm in ${s.text}` : `at ${digits(s.water)} ppm in dry ${s.text}, and higher the more of it there is`;
  const wet = rows.find((r) => isWet(t, r));
  if (wet) return wet.item.skip ? [`The line at ${ppm(wet.at, nucleus)} is taken for water and not counted, as it is far larger than the other signals. Water is ${rises}. Tick the line if it is from your sample, such as that of a polymer.${wet.n > 150 ? " There is so much of it that a signal less than 0.15 ppm away can be hidden." : ""}`] : free(wet) ? [`The line at ${ppm(wet.at, nucleus)} is counted, but it is so large that it could be water. Untick it if it is.`] : [];
  if (rows.some((r) => r.known?.of === (itself ? "solvent" : "water"))) return [];
  const alone = itself || draws(nucleus, solvent) ? rows.filter((r) => free(r) && /\bs$/.test(r.kind) && r.at + off > usual - (itself ? 0.4 : 0.1) && r.at + off < usual + (itself ? 0.3 : 0.4)) : [];
  if (alone.length) return [`${alone.length === 1 ? "The single line" : "One of the single lines"} at ${listOfPpm(alone.map((r) => r.at).sort((a, b) => b - a), nucleus)} could be water, which is ${rises}. Untick it if it is.`];
  const { peaks } = linesOf(t);
  const over = rows.find((r) => {
    const [first, next] = peaks.filter((q) => q.at >= r.from && q.at <= r.to).sort((a, b) => b.height - a.height);
    return free(r) && next && Math.abs(first.at + off - usual) < 0.03 && first.height > 1.5 * next.height;
  });
  return over ? [`The tallest line of the signal from ${minus(digits(over.to))} to ${ppm(over.from, nucleus)} is where water is in ${s.text}. If it is water, this signal has fewer H than its number says.`] : [];
}
/** Is this the line that was taken for the water of a wet sample, away from its usual place? */
const isWet = (t: NmrTrace, r: SignalRow): boolean => {
  const wet = r.known?.of === "water" ? wetAt(t) : undefined;
  return wet !== undefined && Math.abs(r.at + offsetOf(t) - wet) < 0.03 && Math.abs(wet - SOLVENT[t.nmr.solvent!].water) > 0.05;
};

/** What the list of signals can be wrong about, or doesn't show. */
export function doubtsAbout(t: NmrTrace, rows: SignalRow[]): string[] {
  const { nucleus } = t.nmr;
  const [counts, symbol] = [countable(nucleus), symbolOf(nucleus)];
  const at = (list: number[]) => listOfPpm([...list].sort((a, b) => b - a), nucleus);
  const out: string[] = [];
  const split = splitOf(t);
  if (split) out.push(`Every line is split by the same ${split.by.toFixed(1)} Hz, that of ${split.name} too. This comes from the magnet (the shims are off) and not from your sample, so ${nucleus === "13C" ? "each pair is listed as one carbon" : "the list leaves this splitting out"}. Shim again and record the spectrum once more if you can.`);
  const several = rows.some((r) => !r.item.skip && !r.known);
  const known = rows.filter((r) => r.known && !r.item.note && !isWet(t, r)).sort((a, b) => b.at - a.at);
  for (const r of known.filter((q) => !q.item.skip)) {
    const should = placeOf(r.known!, r.at, t)!.at.toFixed(nucleus === "1H" ? 2 : 1);
    const large = counts && several && Number.isFinite(r.n) ? `, but a little off, and as large as ${r.n.toFixed(1)} ${symbol}` : "";
    out.push(`The signal at ${ppm(r.at, nucleus)} is close to where ${r.known!.name} is (${should} ppm)${large}. It is counted. Untick it if it is ${r.known!.name}.`);
  }
  // those of a size that could be a signal of the sample, or hide one
  const large = known.filter((r) => counts && several && r.item.skip && r.n >= 0.8 && r.n < 15);
  if (large.length) out.push(`Not counted, because ${large.length === 1 ? "it lies" : "they lie"} where the solvent, water or the reference is: ${list(large.map((r) => `${minus(r.at.toFixed(nucleus === "1H" ? 2 : 1))} ppm (${r.known!.name}, as large as ${r.n.toFixed(1)} ${symbol})`))}. Tick ${large.length === 1 ? "it if it is from your sample, or if a signal of yours lies under it" : "one if it is from your sample, or if a signal of yours lies under it"}.`);
  out.push(...aboutWater(t, rows));
  const fluorine = nucleus === "13C" ? (SOLVENT[t.nmr.solvent ?? ""]?.C.filter(byFluorine) ?? []) : [];
  if (fluorine.length) out.push(`Fluorine splits the carbon${fluorine.length === 1 ? "" : "s"} of ${SOLVENT[t.nmr.solvent!].text} at ${at(fluorine.map((c) => c.at))} into many lines, which the program doesn\u2019t tell from those of your sample. Untick them.`);
  const under = rows.filter((r) => counts && !r.item.skip && rough(r));
  if (under.length) out.push(`Most of what is at ${at(under.map((r) => r.at))} is the foot of the line at ${ppm(under[0].foot!.at, nucleus)}, which is far larger. It is subtracted, so ${under.length === 1 ? "the integral of this signal is" : "the integrals of these signals are"} rough.`);
  for (const r of rows) if (r.broad && r.item.skip) out.push(`There is a broad signal at ${ppm(r.at, nucleus)}, about ${r.n.toFixed(1)} ${symbol} and ${Number(r.m.width.toPrecision(2))} Hz wide. It isn\u2019t counted. An acid, an OH or an NH can look like this. Tick it if it is from your sample.`);
  const mixed = rows.filter((r) => r.mixed && !r.item.skip);
  if (mixed.length) out.push(`${mixed.length === 1 ? `The signal at ${at(mixed.map((r) => r.at))} is a broad line` : `The signals at ${at(mixed.map((r) => r.at))} are broad lines`} with narrow ones on the side, as of a ligand that is partly bound and partly free. The spectrum doesn\u2019t come down between them, so they are counted together.`);
  for (const b of searched(t).broad) {
    const r = rows.find((q) => !q.broad && b.at > q.from && b.at < q.to);
    const unit = r && r.area / r.n;
    if (unit) out.push(`Under the signal at ${ppm(r.at, nucleus)} lies a broad one of about ${(b.area / unit).toFixed(1)} ${symbol}, as of an OH, an NH or a bound ligand. A part of it is in the integral of that signal.`);
  }
  const weak = rows.filter((r) => r.item.skip && !r.known && !r.broad && (r.weak || (counts && r.n < 0.5)));
  if (weak.length && !counts) out.push(`${weak.length === 1 ? "A weaker line is" : `${weak.length} weaker lines are`} in the list but not counted: ${at(weak.map((r) => r.at))}. ${nucleus === "13C" ? "Carbons without hydrogen are often this weak. " : ""}Tick ${weak.length === 1 ? "it" : "them"} if ${weak.length === 1 ? "it is" : "they are"} from your sample.`);
  else if (weak.length) {
    const [small, enough] = [weak.filter((r) => r.n < 0.5), weak.filter((r) => !(r.n < 0.5))];
    const half = `half ${/^[FHN]$/.test(symbol) ? "an" : "a"} ${symbol}`;
    if (small.length === 1) out.push(`The signal at ${ppm(small[0].at, nucleus)} is less than ${half}, as of an impurity, and isn\u2019t counted. Tick it if it is from your sample.`);
    if (small.length > 1) out.push(`${small.length} signals of less than ${half} each, as of impurities, are in the list but not counted: ${at(small.map((r) => r.at))}. Tick one if it is from your sample.`);
    // when somebody typed a number after changing the list
    if (enough.length) out.push(`The weak signal${enough.length === 1 ? "" : "s"} at ${at(enough.map((r) => r.at))} ${enough.length === 1 ? "stands for" : "stand for"} ${half} or more and ${enough.length === 1 ? "isn" : "aren"}\u2019t counted. Tick ${enough.length === 1 ? "it if it" : "one if it"} is from your sample.`);
  }
  const { more } = searched(t);
  if (more) out.push(`${more} more signal${more === 1 ? " is" : "s are"} too weak for the list. Drag across one to mark it.`);
  if (!signedLines(t)) {
    const down = pointingDown(t);
    if (down.length) out.push(`${down.length === 1 ? "A line points" : `${down.length} lines point`} down, at ${at(down.slice(0, 8).map((q) => q.at))}${down.length > 8 ? " and more" : ""}, and ${down.length === 1 ? "isn\u2019t" : "aren\u2019t"} in the list. If the whole spectrum should point up, correct its phase.`);
  }
  const { ends, peaks } = linesOf(t);
  const [taken, left] = [ends.filter((q) => peaks.includes(q)), ends.filter((q) => !peaks.includes(q))];
  // what lies beyond one end of the window comes in at the other
  const [low, high] = [t.x[0], t.x[t.x.length - 1]];
  const folded = (list: NmrPeak[]) => {
    const from = nucleus === "13C" ? list.map((q) => q.at + (q.at > (low + high) / 2 ? low - high : high - low)).filter(ofCarbon) : [];
    return from.length ? ` A line at ${at(from)} would appear there, too.` : "";
  };
  if (taken.length) out.push(`The line${taken.length === 1 ? "" : "s"} at ${at(taken.map((q) => q.at))} ${taken.length === 1 ? "is" : "are"} in the list, but at the very end of the spectrum.${folded(taken)} Record it once more with a wider window to be sure.`);
  if (left.length) out.push(`There ${left.length === 1 ? "is a line" : "are lines"} at the very end of the spectrum, at ${at(left.map((q) => q.at))}, which ${left.length === 1 ? "isn\u2019t" : "aren\u2019t"} in the list. The filter of the spectrometer changes heights there.${folded(left)}`);
  // two lines of the same height are a doublet or two singlets, and only its partner tells
  if (nucleus === "1H" && !rows.some((r) => !r.item.skip && /\bm\b|br/.test(r.kind))) {
    const alone = rows.filter((r) => !r.item.skip && !r.item.kind && r.kind === "d" && !rows.some((o) => o !== r && o.m.J.some((J) => Math.abs(J - r.m.J[0]) < Math.max(0.7, 0.06 * J))));
    if (alone.length) out.push(`The doublet${alone.length === 1 ? "" : "s"} at ${at(alone.map((r) => r.at))} ${alone.length === 1 ? "has a coupling constant" : "have coupling constants"} that no other signal shows. ${alone.length === 1 ? "It" : "Each"} can also be two singlets side by side.`);
  }
  return out;
}

const listOfPpm = (v: number[], nucleus: string): string => `${list(v.map((q) => minus(q.toFixed(nucleus === "1H" ? 2 : 1))))} ppm`;

/**
 * Put a part that was dragged over in the list. Signals that it covers go, and others end where it begins. A signal that
 * only gets other limits keeps its pattern and what it is assigned to.
 */
export function withPart(list: Listed[], from: number, to: number): Listed[] {
  const [out, gone]: Listed[][] = [[], []];
  for (const s of list) {
    const both = Math.min(s.to, to) - Math.max(s.from, from);
    if (both <= 0) out.push(s);
    else if (both < 0.5 * (s.to - s.from)) out.push(s.from < from && s.to > to ? { ...s, to: from } : s.from < from ? { ...s, to: from } : { ...s, from: to });
    else gone.push(s);
  }
  const [kind, note] = [gone.length === 1 && gone[0].kind, gone.flatMap((g) => g.note ?? []).join(", ")];
  return [...out, { from, to, ...(kind && { kind }), ...(note && { note }) }].sort((a, b) => a.from - b.from);
}

const named = new WeakMap<Float64Array, Map<string, Multiplet>>();

export function rowsOf(t: NmrTrace, items: Listed[], counted?: Counted, compound?: Compound): SignalRow[] {
  const { nucleus, mhz, solvent, how } = t.nmr;
  const [found, p] = [linesOf(t), pointsOf(t)];
  const had = named.get(t.y) ?? new Map<string, Multiplet>();
  named.set(t.y, had);
  const carbon = nucleus === "13C" ? solventLines(found.peaks, solvent, mhz, offsetOf(t)) : undefined;
  const split = splitOf(t)?.by;
  const rows = items.map((item): SignalRow => {
    const [from, to] = [item.from + how.moved, item.to + how.moved];
    const peaks = found.peaks.filter((q) => q.at >= from && q.at <= to);
    // weak peaks count where somebody marked them
    const all = peaks.length ? peaks : linesOf(t, 0.0005).peaks.filter((q) => q.at >= from && q.at <= to);
    // a carbon of the sample can lie among the lines of the solvent, and has its own row
    const ofSolvent = carbon ? all.filter((q) => carbon.has(q)) : [];
    const lines = ofSolvent.length > 1 ? ofSolvent : all;
    const size = measured(t, p, from, to, item.kind);
    const key = [from, to, mhz, item.kind].join(" ");
    // what is only called broad is where its largest line is, as there can be narrow ones on its side
    const inside = item.kind?.trim() === "br" ? linesOf(t, 0.0005).peaks.filter((q) => q.at >= from && q.at <= to) : [];
    const main = inside.length && !size.broad ? inside.reduce((a, b) => (areaOf(b) > areaOf(a) ? b : a)) : undefined;
    const wide = size.broad ? size.broad.wide * (mhz || 1) : (main?.width ?? 0);
    let m = size.broad ? { name: "s", J: [], at: size.broad.at * (mhz || 1), width: size.broad.wide * (mhz || 1), off: 0 } : main ? { name: "br", J: [], at: main.at * (mhz || 1), width: main.width, off: 0 } : had.get(key);
    if (!m) had.set(key, (m = nucleus === "13C" && !item.kind ? alone(lines, from, to, mhz) : nameSignal(size.foot?.rest ?? p, { from, to, peaks: lines }, mhz, found.noise, item.kind)));
    // this isn't a coupling, but what somebody typed stays
    if (split && !item.kind) m = lines.length === 2 ? { ...m, name: "s", J: [], at: ((lines[0].at + lines[1].at) / 2) * (mhz || 1) } : unsplit(m, split);
    const s: Signal | undefined = lines.length ? { from, to, peaks: lines } : undefined;
    return { item, from, to, m, at: m.at / (mhz || 1), kind: item.kind?.trim() || (m.name === "s" && m.width > 8 ? "br s" : m.name), ...size, n: NaN, known: s && knownOf(s.peaks, nucleus, mhz, solvent, offsetOf(t), narrowest(found.peaks), carbon, wetAt(t), split), ...(lines.length && tallest(lines).down && { down: true }), ...(!peaks.length && !size.broad && { weak: true }), ...(inside.some((q) => q.width < wide / 3) && { mixed: true }) };
  });
  // the scale stays as it was when somebody marks or ticks another signal
  const before = suggested(t).filter((s) => !s.skip);
  const usual = (r: SignalRow) => before.some((s) => Math.min(s.to, r.item.to) - Math.max(s.from, r.item.from) > 0.5 * Math.min(s.to - s.from, r.item.to - r.item.from));
  const sure = [(r: SignalRow) => !rough(r), usual].reduce((all, test) => (all.some(test) ? all.filter(test) : all), rows.filter((r) => !r.item.skip));
  const unit = counted ? measured(t, p, counted.from + how.moved, counted.to + how.moved, items.find((s) => s.from === counted.from && s.to === counted.to)?.kind).area / counted.n : perProton(sure.map((r) => r.area), compound && { least: compound.H - compound.loose, most: compound.H });
  for (const r of rows) r.n = r.area / unit;
  return rows;
}

const indexed = (formula: string) => formula.replace(/\d+/g, "_{$&}");

/** How many of the H of the compound were counted, and where the others can be. Less than half an H is an impurity. */
export function tally(rows: SignalRow[], { formula, H, loose }: Compound): string {
  const n = rows.filter((r) => !r.item.skip && r.n >= 0.5).reduce((sum, r) => sum + Math.round(r.n), 0);
  const of = `${indexed(formula)}, the structure on the figure`;
  if (n > H) return `Counted: ${n} H, and ${of}, has ${H}. A signal can be from an impurity or a solvent, or there is one under it.`;
  if (n === H) return `Counted: all ${H} H of ${of}.`;
  const why = H - n > loose ? "A signal can lie under that of the solvent, or be too broad to see." : `H on O, N or S give${loose === 1 ? "s" : ""} broad signals, or none in D_{2}O and methanol.`;
  return `Counted: ${n} of the ${H} H of ${of}. ${why}`;
}

/** A carbon has one line, and that of the solvent is told by its middle. */
function alone(peaks: Signal["peaks"], from: number, to: number, mhz: number): Multiplet {
  if (!peaks.length) return { name: "s", J: [], at: ((from + to) / 2) * mhz, width: 0, off: 1 };
  const tall = peaks.reduce((a, b) => (b.height > a.height ? b : a));
  const middle = peaks.length > 2 ? peaks[peaks.length >> 1] : tall;
  return { name: "s", J: [], at: middle.at * (mhz || 1), width: tall.width, off: 0 };
}

/** With the sign that belongs in print, and none for zero. */
const minus = (s: string) => s.replace(/-(?=0(?:\.0+)?(?![.\d]))/g, "").replace(/-(?=\d)/g, "\u2212");
/** The name of the program for a nucleus whose areas are counted: "H" for hydrogen. */
export const symbolOf = (nucleus: string): string => nucleus.replace(/^\d+/, "");
/** Are areas proportional to the number of nuclei in the usual experiment? Those of carbon aren't. */
export const countable = (nucleus: string): boolean => nucleus !== "13C" && nucleus !== "15N" && nucleus !== "29Si";

/** How many nuclei, as papers say it: whole numbers, unless there is less than half a nucleus. */
export const wholeOf = (n: number): string => (n >= 0.5 ? n.toFixed(0) : minus(Math.max(0, n).toFixed(1)));

const jText = (J: number[]) => (J.some(Number.isFinite) ? `, J = ${J.filter(Number.isFinite).map((j) => j.toFixed(1)).join(", ")} Hz` : "");

/**
 * What a signal is assigned to, as people type it, with the numbers of a formula as subscripts: CH3, N(CH3)2, CO2H, CHMe2.
 * H2 or C3 alone stay as they are, because there the number is the place of an atom in the molecule.
 */
export function assigned(note: string): string {
  if (/[_^]\{/.test(note)) return note;
  return note.replace(/[^\s,;/=\u2013-]+/g, (word) => (/(?:[CNOSPB]|Si)H\d|\)\d|CF\d|C\d+H|[CNSP]O[2-4]|(?:[A-Z]|Si)(?:Me|Et|Pr|Bu|Ph)\d/.test(word) ? word.replace(/(?<=[A-Za-z)])\d+/g, "_{$&}") : word));
}

/** One signal, "7.26 (d, J = 8.1 Hz, 2H)". */
export function signalText(r: SignalRow, nucleus: string): string {
  const note = assigned(r.item.note?.trim() ?? "");
  if (nucleus === "13C") return `${minus(r.at.toFixed(1))}${note ? ` (${note})` : r.down ? " (negative)" : ""}`;
  const digits = nucleus === "1H" ? 2 : 1;
  const many = /\bm\b/.test(r.kind);
  const [high, low] = [r.to, r.from].map((v) => minus(v.toFixed(digits)));
  // a dash beside a minus sign is hard to read
  const at = !many ? minus(r.at.toFixed(digits)) : high === low ? high : `${high}${/\u2212/.test(high + low) ? " to " : "\u2013"}${low}`;
  return `${at} (${r.kind}${many || /\bs\b/.test(r.kind) ? "" : jText(r.m.J)}${countable(nucleus) ? `, ${wholeOf(r.n)}${symbolOf(nucleus)}` : ""}${note ? `, ${note}` : ""})`;
}

/**
 * Was hydrogen decoupled, which is written behind the nucleus? For carbon it nearly always is, but not by the plain pulse
 * programs of Bruker, zg and zg30, by zggd, where it stops before the recording, and by those that end in "nd".
 */
function decoupled(nucleus: string, pulses = ""): boolean {
  if (/^zg(dc|ig|pg)/i.test(pulses)) return nucleus !== "1H";
  return nucleus === "13C" && !/^zg(gd)?(\d|[._-]|$)|nd\d*$/i.test(pulses);
}

/** What chemists write about a spectrum, from high shifts to low ones. */
export function paperText(t: NmrTrace, rows: SignalRow[]): string {
  const { nucleus, mhz, solvent } = t.nmr;
  const from = [mhz ? `${Math.round(mhz)} MHz` : "", solvent ? (SOLVENT[solvent]?.text ?? solvent) : "[solvent]"].filter(Boolean).join(", ");
  const own = rows.filter((r) => !r.item.skip).sort((a, b) => b.at - a.at);
  let each = own.map((r) => signalText(r, nucleus));
  // two carbons that would read the same get another digit
  if (nucleus === "13C") each = own.map((r, i) => (each.filter((e) => e === each[i]).length > 1 ? each[i].replace(/^[\u2212\d.]+/, minus(r.at.toFixed(2))) : each[i]));
  return `${nucleusText(nucleus)}${decoupled(nucleus, t.recorded?.pulses) ? "{^{1}H}" : ""} NMR (${from})${each.length ? ` \u03b4 ${each.join(", ")}` : ": no signal is counted"}.`;
}

/** "7.26 ppm" as part of a sentence. */
export const ppm = (v: number, nucleus: string): string => `${minus(v.toFixed(nucleus === "1H" ? 2 : 1))} ppm`;

/** Which table the shifts of a solvent are from. */
const tableOf = (solvent = "") => (isWater(solvent) ? CITE.gottlieb : SOLVENT[solvent] && !LISTED.includes(solvent) ? CITE.cil : CITE.fulmer);

/** How shifts were set, for the methods. */
export function referenced({ how: { by }, solvent }: Nmr): Sentence {
  if (!by) return { text: "Chemical shifts are given in ppm relative to [reference]." };
  const s = solvent ? SOLVENT[solvent] : undefined;
  const solventSaid = s && [s.residual, s.text, "HDO"].some((name) => by.includes(name));
  return { text: `Chemical shifts are given relative to ${by}.`, ...(solventSaid && { cites: [tableOf(solvent)] }) };
}

/** The time from one pulse to the next, in s. The signal is recorded in a part of it, in which the sample recovers as well. */
function betweenPulses(t: NmrTrace): number {
  const { fid } = t.nmr;
  return Number.parseFloat(t.recorded?.wait ?? "") + (fid ? fid.re.length / fid.width : Number.parseFloat(t.recorded?.recording ?? ""));
}
const seconds = (v: number) => `${v < 10 ? v.toFixed(1).replace(/\.0$/, "") : v.toFixed(0)} s`;

/** The signal that was picked, with where its numbers come from. */
export function signalReport(t: NmrTrace, rows: SignalRow[], picked: SignalRow, counted?: Counted, compound?: Compound): Report {
  const { nucleus, mhz } = t.nmr;
  const { m } = picked;
  const symbol = symbolOf(nucleus);
  const counts = countable(nucleus);
  const inside = linesOf(t).peaks.filter((q) => q.at >= picked.from && q.at <= picked.to);
  const reference = counted ? rows.find((r) => Math.abs(r.item.from - counted.from) < 1e-9 && Math.abs(r.item.to - counted.to) < 1e-9) : undefined;
  const digits = nucleus === "1H" ? 3 : 2;
  const cautions = doubtsAbout(t, rows);
  const split = splitOf(t);
  const wait = betweenPulses(t);
  if (t.nmr.guessed) cautions.push("The file doesn\u2019t say at how many MHz this was recorded, so the coupling constants in Hz rest on a guess. Set it under \u201cProcess the spectrum\u201d.");
  if (counts && wait > 0 && wait < 5) cautions.push(`Only ${seconds(wait)} passed from one pulse to the next. Signals that relax slowly, often aromatic ones and those of solvents, then come out too small.`);
  if (m.name === "m" && !picked.item.kind) cautions.push("No simple splitting pattern fits these lines. They can belong to several signals, or to protons that couple strongly.");
  else if (m.off > 0.03 && m.off < 1) cautions.push(`This multiplicity leaves ${(100 * m.off).toFixed(0)}% of the signal unexplained. Look at whether it is the right one.`);
  const text = paperText(t, rows);
  return {
    results: [
      { name: "Chemical shift", value: `${minus(picked.at.toFixed(digits))} ppm`, note: `${minus((picked.at * mhz).toFixed(1))} Hz` },
      ...(nucleus === "13C" ? [] : [{ name: "Multiplicity", value: picked.kind, ...(m.J.length && { note: `J = ${m.J.map((j) => j.toFixed(1)).join(", ")} Hz` }) }]),
      ...(m.width > 0 ? [{ name: "Line width", value: `${m.width.toFixed(1)} Hz` }] : []),
      ...(counts ? [{ name: "Integral", value: `${picked.n.toFixed(2)} ${symbol}` }] : []),
    ],
    steps: [
      `The signal runs from ${minus(picked.to.toFixed(digits))} to ${minus(picked.from.toFixed(digits))} ppm. In it ${inside.length === 1 ? "is one line" : `are ${inside.length || "no clear"} lines`}${inside.length ? `, at ${list([...inside].reverse().slice(0, 12).map((q) => minus(q.at.toFixed(digits + 1))))}${inside.length > 12 ? " and more" : ""} ppm` : ""}.`,
      ...(m.J.length ? [`${mhz.toFixed(2)} Hz are one ppm at this frequency. The multiplet \u201c${m.name}\u201d with J = ${m.J.map((j) => j.toFixed(1)).join(" and ")} Hz and lines ${m.width.toFixed(1)} Hz wide${split && !picked.item.kind ? `, each split by another ${split.by.toFixed(1)} Hz,` : ""} was fitted to the spectrum in this range, and explains ${(100 * (1 - m.off)).toFixed(m.off < 0.01 ? 1 : 0)}% of it.`] : []),
      ...(picked.mixed ? [`It is a broad line with narrow ones on its side. As the spectrum doesn\u2019t come down between them, they are counted together.`] : picked.broad ? [`It is so broad that no line of it stands out. Its shift and its integral are those of one broad line on a straight baseline, fitted to the spectrum in steps of 0.05 ppm.`] : []),
      ...(counts && picked.foot ? [`Under this signal lies the foot of the line at ${ppm(picked.foot.at, nucleus)}, which is far larger. From the readings at both ends of the signal, ${(100 * picked.foot.share).toFixed(0)}% of the integral belongs to it and is subtracted.`] : []),
      ...(counts ? [reference ? (reference === picked ? `The integral of this signal was set to ${counted!.n} ${symbol}, and the others follow from it.` : `Its integral is ${(picked.area / reference.area).toFixed(3)} times that of the signal at ${ppm(reference.at, nucleus)}, which was set to ${counted!.n} ${symbol}: ${(picked.area / reference.area).toFixed(3)} \u00d7 ${counted!.n} = ${picked.n.toFixed(2)}.`) : counted ? `The part from ${minus((counted.to + t.nmr.how.moved).toFixed(digits))} to ${minus((counted.from + t.nmr.how.moved).toFixed(digits))} ppm was set to ${counted.n} ${symbol}, and all integrals follow from it.` : `${compound ? `Of the scales at which most integrals are near whole numbers, the program chose the one that suits the ${compound.H} H of ${indexed(compound.formula)}, the structure on the figure, best.` : "The program chose a scale at which most integrals are near whole numbers."} Type the integral of one signal that you are sure of, and the others follow.`] : []),
    ],
    cautions,
    sources: [...new Set([CITE.gottlieb, CITE.fulmer, tableOf(t.nmr.solvent)])],
    written: { result: text, method: [referenced(t.nmr)] },
  };
}

/** The part of the axis with signals in it, and the heights in it without those of the solvent. */
export function windowOf(t: NmrTrace): [number, number] {
  const { peaks } = linesOf(t);
  const [a, b] = [t.x[0], t.x[t.x.length - 1]];
  if (!peaks.length) return [a, b];
  const H = t.nmr.nucleus === "1H";
  // what is counted belongs on the figure, however low it is
  const low = suggested(t).map((s) => ({ from: s.from + t.nmr.how.moved, to: s.to + t.nmr.how.moved, skip: s.skip })).filter((s) => !s.skip && !peaks.some((q) => q.at >= s.from && q.at <= s.to));
  const own = [...peaks.map((q) => q.at), ...low.map((s) => (s.from + s.to) / 2)].sort((u, v) => u - v);
  const room = H ? 0.5 : 0.05 * Math.max(20, own[own.length - 1] - own[0]);
  const [lo, hi] = [Math.min(own[0], H ? 1 : 10) - room, Math.max(own[own.length - 1], H ? 7.5 : 80) + room];
  return H || t.nmr.nucleus === "13C" ? [Math.max(a, H ? Math.floor(2 * lo) / 2 : Math.floor(lo / 5) * 5), Math.min(b, H ? Math.ceil(2 * hi) / 2 : Math.ceil(hi / 5) * 5)] : [Math.max(a, own[0] - Math.max(room, 0.15 * (b - a))), Math.min(b, own[own.length - 1] + Math.max(room, 0.15 * (b - a)))];
}

/** What was recorded, where the figure shows only the part of the axis with signals in it. */
export function beyond(list: NmrTrace[], [a, b]: [number, number]): string {
  const [lo, hi] = [Math.min(...list.map((t) => t.x[0])), Math.max(...list.map((t) => t.x[t.x.length - 1]))];
  const say = (v: number) => minus(String(Number(v.toFixed(1))));
  return a - lo > 0.5 || hi - b > 0.5 ? `Recorded from ${say(lo)} to ${say(hi)} ppm, shown from ${say(a)} to ${say(b)}. ` : "";
}

/** Which points belong to the solvent, water or the reference, so that they don't decide how tall the rest is. */
export function without(t: NmrTrace): Float64Array {
  const { mhz, nucleus, solvent } = t.nmr;
  const { peaks } = linesOf(t);
  const off = offsetOf(t);
  const apart = strange(t);
  const narrow = narrowest(peaks);
  const own = peaks.filter((q) => !apart(q, narrow));
  // where there is nothing else, they are what there is to see
  if (!own.length) return t.y;
  // water and the reference are single lines, so one with a line on each side is the middle of a signal of the sample
  const inside = (q: NmrPeak) => [-1, 1].every((way) => peaks.some((o) => (o.at - q.at) * way * (mhz || 1) > 2 && (o.at - q.at) * way * (mhz || 1) < 15 && o.height > 0.25 * q.height));
  const parts = expected(nucleus, solvent, wetAt(t)).flatMap((e) => peaks.filter((q) => Math.abs(q.at + off - e.at) < 2 * e.near && !(e.shape === "s" && inside(q)) && fits(e, q.width, narrow) && q.height > 1.05 * Math.max(...own.map((o) => o.height))).map((q) => [q.at - Math.max(12 * q.width, 10) / (mhz || 1), q.at + Math.max(12 * q.width, 10) / (mhz || 1)]));
  return parts.length ? t.y.map((v, i) => (parts.some(([a, b]) => t.x[i] > a && t.x[i] < b) ? NaN : v)) : t.y;
}

/* ---------- amounts ---------- */

/** Substances that people weigh in to compare others with: their singlets, and what a mole of them weighs. */
export const STANDARDS: { name: string; mass: number; signals: { n: number; about: string }[] }[] = [
  { name: "1,3,5-Trimethoxybenzene", mass: 168.19, signals: [{ n: 3, about: "CH, near 6.1 ppm" }, { n: 9, about: "OCH_{3}, near 3.8 ppm" }] },
  { name: "Maleic acid", mass: 116.07, signals: [{ n: 2, about: "CH, near 6.3 ppm" }] },
  { name: "Dimethyl sulfone", mass: 94.13, signals: [{ n: 6, about: "CH_{3}, near 3.0 ppm" }] },
  { name: "Dibromomethane", mass: 173.83, signals: [{ n: 2, about: "CH_{2}, near 4.9 ppm" }] },
  { name: "1,4-Dioxane", mass: 88.11, signals: [{ n: 8, about: "CH_{2}, near 3.7 ppm" }] },
  { name: "Ferrocene", mass: 186.03, signals: [{ n: 10, about: "CH, near 4.2 ppm" }] },
  { name: "Mesitylene", mass: 120.19, signals: [{ n: 3, about: "CH, near 6.8 ppm" }, { n: 9, about: "CH_{3}, near 2.3 ppm" }] },
  { name: "1,2,4,5-Tetrachloro-3-nitrobenzene", mass: 260.88, signals: [{ n: 1, about: "CH" }] },
];

export interface AmountInput {
  sample: { row: SignalRow; n: number };
  standard: { row: SignalRow; n: number; name: string };
  /** The whole list, to see what lies beside the two. */
  rows?: SignalRow[];
  /** The concentration of the standard in the tube, in mmol/L. */
  concentration?: number;
  /** That of the particles that the molecules are on, such as quantum dots, in \u03bcmol/L. */
  dots?: number;
  /** What was weighed in: milligrams, grams per mole, and the purity of the standard in percent. */
  weighed?: { sample: number; sampleMass: number; standard: number; standardMass: number; purity: number };
}

/**
 * Where the spectrum hasn't come down at the ends of a signal: `by` are the neighbours that begin there, at more than a
 * tenth of the height of a broad line. The foot of a line falls with the square of the distance, so without a neighbour,
 * the height at an end times the distance from the middle is what is `lost` beyond it, here as a share of the area.
 */
export function outside(t: NmrTrace, r: SignalRow, rows: SignalRow[]): { by: SignalRow[]; ends: number[]; lost: number } {
  // the area of a broad line that was fitted has nothing to do with its ends
  if (r.broad) return { by: [], ends: [], lost: 0 };
  const p = pointsOf(t);
  const [long, dx] = [r.to - r.from, p.x[1] - p.x[0]];
  const level = (at: number) => {
    const part = p.y.subarray(...[at - 0.03 * long, at + 0.03 * long].map((v, i) => Math.max(0, Math.round((v - p.x[0]) / dx) + i)) as [number, number]);
    return part.reduce((sum, v) => sum + v, 0) / part.length;
  };
  const mean = r.area / (long * (t.nmr.mhz || 1));
  const both = [-1, 1].map((way) => {
    const at = way < 0 ? r.from : r.to;
    return { at, share: level(at) / mean, next: rows.find((o) => o !== r && (way < 0 ? at - o.to : o.from - at) > -2 * dx && (way < 0 ? at - o.to : o.from - at) < long / 4) };
  });
  const alone = both.filter((e) => !e.next && e.share > 0.05);
  const lost = alone.reduce((sum, e) => sum + e.share / 2, 0);
  return { by: both.flatMap((e) => (e.next && e.share > 0.25 ? [e.next] : [])), ...(lost > 0.08 ? { ends: alone.map((e) => e.at), lost } : { ends: [], lost: 0 }) };
}

const sig = (v: number, digits = 3) => (v !== 0 && Math.abs(v) < 1e4 && Math.abs(v) >= 1e-3 ? String(Number(v.toPrecision(digits))) : v.toExponential(digits - 1));

/** How much there is of something, from its signal and that of a substance whose amount is known. */
export function amountReport(t: NmrTrace, o: AmountInput): Report {
  const { nucleus } = t.nmr;
  const [s, r] = [o.sample, o.standard];
  const ratio = (s.row.area / s.n) / (r.row.area / r.n);
  const symbol = symbolOf(nucleus);
  const results: Report["results"] = [{ name: "Molecules for each one of the standard", value: sig(ratio) }];
  const standard = r.name || "the standard";
  const steps = [
    `The integral of the signal at ${ppm(s.row.at, nucleus)} is ${(s.row.area / r.row.area).toFixed(4)} times that of ${standard} at ${ppm(r.row.at, nucleus)}.`,
    `They stand for ${s.n} and ${r.n} ${symbol} of a molecule: ${(s.row.area / r.row.area).toFixed(4)} \u00d7 ${r.n} / ${s.n} = ${sig(ratio, 4)} molecules for each one of the standard.`,
  ];
  let written = `The ${nucleusText(nucleus)} NMR spectrum of ${t.name}, with ${r.name || "[standard]"} as the internal standard, gives `;
  const found: string[] = [];
  /** What an area that is so many times as large would give. */
  const given = (more: number) => `${sig(more * ratio)} molecules for each one of the standard${o.concentration ? `, ${sig(more * ratio * o.concentration)} mmol/L` : ""}${o.concentration && o.dots ? `, ${sig((1000 * more * ratio * o.concentration) / o.dots)} for each particle` : ""}`;
  if (o.concentration) {
    const c = ratio * o.concentration;
    results.push({ name: "Concentration", value: `${sig(c)} mmol/L` });
    steps.push(`Times the ${sig(o.concentration, 4)} mmol/L of the standard, that is ${sig(c, 4)} mmol/L.`);
    found.push(`a concentration of ${sig(c)} mmol/L`);
    if (o.dots) {
      const each = (1000 * c) / o.dots;
      results.push({ name: "Ligands for each particle", value: sig(each) });
      steps.push(`There are ${sig(o.dots, 4)} \u03bcmol/L of particles, so ${sig(1000 * c, 4)} / ${sig(o.dots, 4)} = ${sig(each, 4)} for each of them.`);
      found.push(`${sig(each)} ligands per particle`);
    }
  }
  if (o.weighed) {
    const w = o.weighed;
    const purity = (ratio * w.sampleMass * w.standard * w.purity) / (w.standardMass * w.sample);
    results.push({ name: "Purity by mass", value: `${purity.toFixed(1)}%` });
    steps.push(`Purity = ${sig(ratio, 4)} \u00d7 (${w.sampleMass} / ${w.standardMass}) \u00d7 (${w.standard} mg / ${w.sample} mg) \u00d7 ${w.purity}% = ${purity.toFixed(1)}%.`);
    found.push(`a purity of ${purity.toFixed(1)}% by mass`);
  }
  if (!found.length) found.push(`a molar ratio of ${sig(ratio)} to the standard`);
  written += `${list(found)}.`;
  const wait = betweenPulses(t);
  const [mine, its] = [s, r].map(({ row }) => outside(t, row, o.rows ?? []));
  const beside = mine.by;
  const drag = "Under \u201cSignals\u201d, drag across";
  return {
    results,
    steps,
    cautions: [
      ...(wait > 0 && wait < 30 ? [`The file says that ${seconds(wait)} passed from one pulse to the next. For amounts it should be at least five times the longest T_{1}, often 30 to 60 s, or slow signals count for too little.`] : wait > 0 ? [] : ["Integrals only give amounts when the time from one pulse to the next was at least five times the longest T_{1}, often 30 to 60 s. The file doesn\u2019t say how long it was."]),
      ...(s.row.mixed ? ["The signal is a broad line with narrow ones on its side, as of bound and free ligands. The number is that of both together."] : []),
      ...(beside.length ? [`The spectrum doesn\u2019t come down between this signal and ${beside.length === 1 ? "the one" : "those"} at ${listOfPpm(beside.map((q) => q.at), nucleus)}, so a part of its integral is counted there. Together they give ${given((s.row.area + beside.reduce((sum, q) => sum + q.area, 0)) / s.row.area)}. ${drag} all of them with \u201cMarks a signal\u201d to use them as one.`] : []),
      ...(mine.ends.length ? [`The spectrum hasn\u2019t come down at the end of this signal, at ${listOfPpm(mine.ends, nucleus)}, as if a broad one lay under it, such as that of bound ligands. About ${(100 * mine.lost).toFixed(0)}% more than its integral is outside. ${drag} all of it with \u201cMarks a signal\u201d.`] : []),
      ...(its.by.length || its.ends.length ? ["The signal of the standard isn\u2019t clear of what is beside it, so its integral isn\u2019t sure, and all amounts are off by as much. Take another signal of it, if there is one."] : []),
      ...(o.dots ? ["Ligands bound to particles have broad signals. If those lie under others, or are too broad to see, the number comes out too small."] : []),
    ],
    sources: [CITE.bharti],
    written: { result: written, method: [{ text: `Amounts were determined by quantitative ${nucleusText(nucleus)} NMR (qNMR), from the integrals of the signals relative to those of an internal standard.`, cites: [CITE.bharti] }] },
  };
}
