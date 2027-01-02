import { meanOf, sdOf } from "./bars";
import { scatterAt, scatterIn, smoothBaseline, spikesIn, STEEPEST, STRUCK, sunk, tooSteep, without } from "./baseline";
import { noise, parabola } from "./fit";
import { FERROCENE, NERNST } from "./currents";
import { isImpedance } from "./impedance";
import { italics } from "./ink";
import { isPhoto } from "./photo";
import { list, measures } from "./labels";
import { inStep, pick, valueAt, valuesAt, type Points } from "./process";
import { CITE } from "./sources";
import { isSizing } from "./sizing";
import { curveName } from "./sweeps";
import { isPercent } from "./tauc";
import { massOf } from "./thermal";
import { inOrder, type Kind, type Recorded, type Spectrum, type XUnit } from "./types";
import { convertX, isCurve, isHeat, isInfrared, isPhoton, isTime } from "./units";
import type { Sentence } from "./working";

/*
 * What is done to readings before they are plotted and measured. The readings as recorded are kept beside the
 * result, and the steps are always taken in the same order, so any of them can be changed or undone later.
 */

export interface Blank extends Points {
  /** The trace it came from, which may have been removed since. */
  id?: number;
  name: string;
  kind: Kind;
  yUnit: string;
  /** What it is multiplied by before it is subtracted. */
  times: number;
  /** Its own readings were already corrected for the detector. */
  corrected?: true;
}

/** Another trace that is used to correct this one. */
export interface Curve extends Points {
  /** The trace it came from, which may have been removed since. */
  id?: number;
  name: string;
  xUnit: XUnit;
}

/** What the detector made of the light, or the factors that put that right. */
export interface Response extends Curve {
  /** Readings are divided by a response, and multiplied by factors. */
  divide: boolean;
}

/** Light that the sample absorbed on its way in or out. */
export interface Inner extends Curve {
  /** Path of the light, in cm, where the absorbance was measured, and through the cell of the emission. */
  path: number;
  cell: number;
  /** The wavelength in nm at which the other half of the spectrometer stood. */
  fixed: number;
}

/** What is taken off under the bands. */
export type Under =
  /** A smooth curve under bands that are at most this wide, in the unit of the trace. */
  | { way: "smooth"; width: number }
  /** Scattered light, as a power of the wavelength fitted over this range. Which power that was, once it is known, and whether it had to be held down. */
  | { way: "scatter"; range: [number, number]; power?: number; held?: boolean };

/** The electrode that potentials were measured against, the one they are given against, and by how many V that moves them. */
export interface Against {
  from: string;
  to: string;
  shift: number;
  /** For the reversible hydrogen electrode. */
  pH?: number;
  /** The potential of the first electrode against SHE, where it was typed. */
  at?: number;
}

/** The charge that a sample held while its electrons were counted moves all of its lines alike. */
export interface Charge {
  /** The line that is set to a known energy, "C 1s". */
  line: string;
  /** Where it was found, and where it belongs, in eV. */
  at: number;
  to: number;
}

export interface Prep {
  /** For photoelectron spectra. */
  charge?: Charge;
  /** Readings that stand this many times the noise above those beside them are replaced. */
  spikes?: number;
  response?: Response;
  inner?: Inner;
  under?: Under;
  /** Subtracted; transmittance and reflectance are divided by it. */
  blank?: Blank;
  /** The mean of this stretch, in the unit of the trace, is taken to be zero. */
  level?: [number, number];
  times?: number;
  /** For voltammograms: the resistance between the working and the reference electrode, which is still in the potentials. In \u03a9, or in \u03a9 cm\u00b2 for a current density. */
  resistance?: number;
  /** Whether oxidation points down on the figure, so that the current by which the resistance is multiplied has the other sign. Undefined where nothing hangs on it, and what the curve looks like counts. */
  down?: boolean;
  against?: Against;
  /** The current is turned over, so that oxidation points up, or the heat flow, so that heat that is set free counts as positive. */
  flip?: true;
  /** The area of the electrode in cm\u00b2, by which the current is divided, or an impedance multiplied. */
  area?: number;
  /** The mass of the sample in mg, by which a heat flow is divided. */
  mass?: number;
  /** The temperature, in the unit of the trace, at which the mass on a thermobalance is taken to be 100%. */
  whole?: number;
  /** How many readings the smoothing filter spans. An odd number. */
  smooth?: number;
  /** Only this stretch is kept. */
  keep?: [number, number];
}

/** What a mean was made from, with as much of the preparation as its text needs. */
export interface Member {
  name: string;
  prep?: Told;
}
/** The steps without the numbers of other traces. */
type Told = Omit<Prep, "blank" | "response" | "inner"> & { blank?: Pick<Blank, "name" | "times">; response?: Pick<Response, "name" | "divide">; inner?: Pick<Inner, "name" | "path" | "cell" | "fixed"> };

/** A trace that may have been prepared. */
export interface Preparable extends Points {
  kind: Kind;
  xUnit: XUnit;
  yUnit: string;
  raw?: Points;
  prep?: Prep;
  recorded?: Recorded;
  /** The traces that it is the mean of. */
  averaged?: Member[];
}

export function asMember(t: { name: string } & Asked): Member {
  const { name } = t;
  const { blank: b, response: r, inner: i, ...rest } = doneOf(t);
  if (!t.prep) return { name };
  return { name, prep: { ...rest, ...(b && { blank: { name: b.name, times: b.times } }), ...(r && { response: { name: r.name, divide: r.divide } }), ...(i && { inner: { name: i.name, path: i.path, cell: i.cell, fixed: i.fixed } }) } };
}

export const WINDOWS = [5, 7, 9, 11, 15, 21, 31, 41, 51];

const isLight = (t: Pick<Preparable, "kind">) => t.kind === "transmittance" || t.kind === "reflectance";
/** Counts of single photons have to stay as they are, or their statistics no longer hold. */
export const canPrepare = (t: Pick<Preparable, "kind" | "xUnit">): boolean => !isTime(t.xUnit) && t.kind !== "ht" && t.kind !== "nmr" && t.kind !== "temp" && t.kind !== "iso" && t.kind !== "bat" && !isSizing(t.kind);
/** Zero light is zero already, and a ratio isn't diluted. A mass in % has a beginning of its own. */
export const canShift = (t: Pick<Preparable, "kind">): boolean => !isLight(t) && !isWeight(t) && !isImpedance(t.kind);
const isWeight = (t: Pick<Preparable, "kind">) => t.kind === "tga" || t.kind === "dtg";
/** A run with nothing in the pan has no mass that a % of it could be. */
export const canBlank = (t: Pick<Preparable, "kind">): boolean => !isWeight(t) && !isImpedance(t.kind) && !isPhoto(t);
/** Units of chromatograms that say the same thing: the first of them, and how much of it each one is. */
const PART: Record<string, [string, number]> = { AU: ["AU", 1], mAU: ["AU", 1e-3], mV: ["mV", 1], "\u03bcV": ["mV", 1e-3], nA: ["nA", 1], pA: ["nA", 1e-3] };
type Read = Pick<Preparable, "kind" | "yUnit">;
/** What a blank is multiplied by to be in the unit of a trace, 1000 from AU to mAU, or nothing where the two measure different things. */
export function blankScale(t: Read, b: Read): number | undefined {
  const [to, from] = [PART[t.yUnit], PART[b.yUnit]];
  if (t.kind === "chrom" && b.kind === "chrom" && to && from && to[0] === from[0]) return from[1] / to[1];
  return measures(t.kind, t.yUnit) === measures(b.kind, b.yUnit) ? 1 : undefined;
}
const reads = (t: Read): string => measures(t.kind, t.yUnit).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
/** Each reading of an impedance belongs to a frequency, so none may move or go. A fit can leave some out instead. */
export const canCut = (t: Pick<Preparable, "kind">): boolean => !isImpedance(t.kind);
/** A resistance grows as the electrode gets smaller, so it is multiplied by the area. */
export const canSpread = (t: Pick<Preparable, "kind" | "yUnit">): boolean => t.yUnit === (isImpedance(t.kind) ? "ohm" : "A");

type Of = Pick<Preparable, "kind" | "xUnit">;
const isGlow = (t: Pick<Preparable, "kind">) => t.kind === "emission" || t.kind === "excitation";
/** Cosmic rays strike cameras. Counts of X-rays have sharp peaks of their own. */
export const canSpike = (t: Of): boolean => t.kind !== "edx" && t.kind !== "xrd" && !isPhoto(t) && !isImpedance(t.kind) && t.xUnit !== "name" && t.xUnit !== "V" && !isHeat(t.xUnit) && t.xUnit !== "mins";
/** Only light that was sent out needs to be corrected for the detector, and for what the sample absorbed of it. */
export const canCorrect = (t: Of): boolean => isGlow(t) && isPhoton(t.xUnit);
/** Bands that point both ways have no curve under them, and infrared spectra and X-rays have a baseline of their own. */
export const canSmooth = (t: Of & Pick<Preparable, "x">): boolean => canShift(t) && canSpike(t) && t.kind !== "cd" && t.kind !== "g" && !isInfrared(t);
/** Potentials and currents have steps of their own: the way they point, the resistance and electrode in them, and an area. */
export const canCharge = (t: Of): boolean => t.kind === "cv" || t.kind === "iv";
/** Only a potential is against an electrode, and a current without a unit says nothing about volts. */
export const canRefer = (t: Of): boolean => t.kind === "cv";
/** Volts from a current density take a resistance times an area. */
export const ohmsOf = (t: { yUnit?: string }): string => (t.yUnit === "A/cm2" ? "\u03a9 cm^{2}" : "\u03a9");
export const canResist = (t: Of & Pick<Preparable, "yUnit">): boolean => t.kind === "cv" && t.yUnit !== "";
/** Heat flows can point the wrong way, and are divided by the mass of the sample. */
export const canTurn = (t: Of): boolean => canCharge(t) || t.kind === "dsc";
export const canWeigh = (t: Of & Pick<Preparable, "yUnit" | "recorded">): boolean => t.kind === "tga" || (t.kind === "dsc" && (t.yUnit === "mW" || (t.yUnit === "W/g" && massOf({ recorded: t.recorded }) !== undefined)));
export const canWhole = (t: Of): boolean => t.kind === "tga" && isHeat(t.xUnit);
export const canScatter = (t: Of): boolean => t.kind === "absorption" && isPhoton(t.xUnit);

/** Steps that change nothing are left out, so that they aren't written about. */
export function tidyPrep(p: Prep): Prep | undefined {
  const out: Prep = {
    ...(p.charge && Number.isFinite(p.charge.at) && Number.isFinite(p.charge.to) && { charge: p.charge }),
    ...(p.spikes && { spikes: p.spikes }),
    ...(p.response && { response: p.response }),
    ...(p.inner && { inner: p.inner }),
    ...(p.blank && { blank: p.blank }),
    ...(p.flip && { flip: true as const }),
    ...(p.resistance && p.resistance > 0 && { resistance: p.resistance }),
    ...(p.down !== undefined && { down: p.down }),
    ...(p.against && { against: p.against }),
    ...(p.area && p.area > 0 && { area: p.area }),
    ...(p.mass && p.mass > 0 && { mass: p.mass }),
    ...(p.whole !== undefined && Number.isFinite(p.whole) && { whole: p.whole }),
    ...(p.under && { under: p.under }),
    ...(p.level && { level: p.level }),
    ...(p.times !== undefined && Number.isFinite(p.times) && p.times !== 0 && p.times !== 1 && { times: p.times }),
    ...(p.smooth && { smooth: p.smooth }),
    ...(p.keep && { keep: p.keep }),
  };
  return Object.keys(out).length ? out : undefined;
}

/**
 * Savitzky and Golay's filter: every reading is replaced by the value there of a parabola fitted to the `n`
 * readings around it. At the ends, the parabola of the last full window is used.
 */
export function savitzkyGolay({ x, y }: Points, n: number): Float64Array {
  const size = x.length;
  if (n < 5 || size < n) return y;
  const half = n >> 1;
  return y.map((v, i) => {
    const from = Math.min(Math.max(i - half, 0), size - n);
    const h = Math.max(x[i] - x[from], x[from + n - 1] - x[i]);
    return h > 0 ? (parabola({ x, y }, from, from + n, x[i], h)?.[0] ?? v) : v;
  });
}

export interface Prepared extends Points {
  /** What the user should know about the result. */
  notes: string[];
  /** The steps that were taken. Not all that is asked for can be done: a blank may not reach the trace. */
  done: Prep;
  /** Why the others were left out. */
  left: string[];
  /** The curve that was taken off under the bands. */
  under?: Points;
}

/** The value of a curve at a position in the unit of another trace. */
const curveAt = (c: Curve, v: number, unit: XUnit): number => valueAt(c, isPhoton(c.xUnit) && isPhoton(unit) ? convertX(v, unit, c.xUnit) : v);
/** An absorbance this small at the end of its spectrum is taken to stay there. */
const DARK = 0.01;
/** Below this absorbance it can be the baseline of the instrument, which is seldom better than a few thousandths. */
const FAINT = 0.004;
/** From this share of what lies apart from a smooth baseline, what lies below it is worth a word. */
const CUTS = 0.02;
/** Up to this absorbance, at both wavelengths together and in a cell of 1 cm, the correction holds (Kothawala and others). */
const DEEPEST = 1.5;

/** A resistance is too large once this share of all steps in the potential goes backwards. */
const FOLDED = 0.05;

/** Take the steps, always in this order: charge of the sample, spikes, detector, inner filter, blank, sign, resistance, electrode, area or mass, baseline, zero, factor, smoothing, range. */
export function prepare(t: Pick<Preparable, "kind" | "yUnit" | "recorded"> & { xUnit?: XUnit }, raw: Points, p: Prep): Prepared {
  let { x, y, errors, called } = raw;
  const unit = t.xUnit ?? "other";
  const notes: string[] = [];
  const done: Prep = {};
  const left: string[] = [];
  const more: Partial<Prepared> = {};
  /** One step that can't be taken doesn't keep the others from being taken. */
  const leave = (why: string) => {
    notes.push(why);
    left.push(why);
  };
  /** Whether there are two readings or more for which a step can be worked out with these. */
  const reach = (with_: ArrayLike<number>) => x.filter((_, i) => Number.isFinite(y[i] + with_[i])).length > 1;
  const only = (keep: (i: number) => boolean) => ({ x, y, errors, called } = pick({ x, y, errors, called }, [...x.keys()].filter(keep)));
  /** Multiply the readings, and the errors of a table with them. */
  const multiply = (by: (i: number) => number) => {
    y = y.map((v, i) => v * by(i));
    errors = errors?.map((v, i) => v * Math.abs(by(i)));
  };
  /** The readings that a step could be worked out for. */
  const known = (step: string, had = x.length) => {
    only((i) => Number.isFinite(y[i]));
    if (x.length < had) notes.push(`${had - x.length} of ${had} readings were left out, because ${step}.`);
  };
  const of: Of = { kind: t.kind, xUnit: unit };
  if (p.charge && isPhoto(t)) {
    x = x.map((v) => v + p.charge!.to - p.charge!.at);
    done.charge = p.charge;
  }
  if (p.spikes && canSpike(of)) {
    const found = spikesIn({ x, y }, p.spikes);
    if (found.length) {
      y = without({ x, y }, found);
      done.spikes = p.spikes;
    }
    const at = found.slice(0, 8).map((s) => Number(((x[s.from] + x[s.to]) / 2).toPrecision(5)));
    notes.push(found.length ? `${found.length === 1 ? "One spike was" : `${found.length} spikes were`} removed, at ${list(at.map(String))}${found.length > 8 ? " and further on" : ""}${NAMED[unit] ? ` ${bareUnit(unit)}` : ""}. Check that none of them was a band.` : "No spikes were found.");
  }
  const { response: r, inner } = p;
  const byDetector = (v: number) => {
    const c = r ? curveAt(r, v, unit) : 1;
    return c > 0 ? (r?.divide ? 1 / c : c) : NaN;
  };
  if (r && canCorrect(of) && !reach(x.map(byDetector))) leave(`${r.name} doesn't cover the range of this trace, so it wasn't corrected for the detector.`);
  else if (r && canCorrect(of)) {
    multiply((i) => byDetector(x[i]));
    if (t.recorded?.corrected) notes.push("The file says that the program of the instrument has corrected this spectrum already. Now it is corrected twice.");
    known(`${r.name} doesn't reach them`);
    done.response = r;
  }
  if (inner && canCorrect(of)) {
    const scale = inner.cell / inner.path;
    const [first, last] = [inner.y[0], inner.y[inner.y.length - 1]];
    const read = (v: number) => {
      const at = isPhoton(inner.xUnit) ? convertX(v, unit, inner.xUnit) : v;
      // spectra of absorption often stop where nothing is absorbed any more, before the emission ends
      if (at > inner.x[inner.x.length - 1] && Math.abs(last) < DARK) return scale * last;
      if (at < inner.x[0] && Math.abs(first) < DARK) return scale * first;
      return scale * valueAt(inner, at);
    };
    // no sample gives light away, so what is below zero comes from the blank or the baseline
    let below = 0;
    const absorbance = (v: number) => {
      const a = read(v);
      if (a < below) below = a;
      return a < 0 ? 0 : a;
    };
    const there = absorbance(convertX(inner.fixed, "nm", unit));
    const here = x.map(absorbance);
    const without = "so this trace wasn't corrected for the inner filter effect";
    if (!Number.isFinite(there)) leave(`${inner.name} doesn't reach ${figureOf(inner.fixed)} nm, ${without}.`);
    else if (!reach(here)) leave(`${inner.name} doesn't cover the range of this trace, ${without}.`);
    else {
      const total = Math.max(...here.filter(Number.isFinite)) + there;
      multiply((i) => 10 ** ((there + here[i]) / 2));
      known(`${inner.name} doesn't reach them`);
      if (below < -DARK) notes.push(`${inner.name} goes down to ${below.toFixed(2)} there. No sample has an absorbance below zero, so it was taken as zero. Check its blank and baseline.`);
      if (total > DEEPEST) notes.push(`The absorbance at both wavelengths adds up to ${total.toFixed(1)}. This correction holds up to about ${DEEPEST}, so dilute the sample and measure it again.`);
      else notes.push(`At most ${Math.round(100 * (1 - 10 ** (-total / 2)))}% of the light was lost, at an absorbance of ${total.toFixed(2)} for both wavelengths together.`);
      done.inner = inner;
    }
  }
  if (p.blank && canBlank(t)) {
    const b = p.blank;
    const scale = blankScale(t, b);
    // a blank that was measured on the same instrument needs the same correction
    const read = valuesAt(b, { x, y });
    const under = x.map((v, i) => (scale ?? NaN) * read[i] * (done.response && !b.corrected ? byDetector(v) : 1));
    const full = isPercent(b) ? 100 : 1;
    if (scale === undefined) leave(`${b.name} gives ${reads(b)} and this trace ${reads(t)}, so it wasn't used as a blank.`);
    else if (!reach(under.map((v) => (isLight(t) && v <= 0 ? NaN : v)))) leave(`${b.name} ${isLight(t) ? "lets no light through here or " : ""}doesn't cover the range of this trace, so it wasn't used as a blank.`);
    else {
      if (isLight(t)) multiply((i) => (under[i] > 0 ? full / under[i] : NaN));
      else y = y.map((v, i) => v - b.times * under[i]);
      const had = x.length;
      only((i) => Number.isFinite(y[i]));
      if (x.length < had) notes.push(`${had - x.length} of ${had} readings were left out, because the blank ${isLight(t) ? "lets no light through there or " : ""}doesn't reach them.`);
      done.blank = b;
    }
  }
  if (p.flip && canTurn(of)) {
    y = y.map((v) => -v);
    done.flip = true;
  }
  // the mass on a thermobalance changes nothing here, but the tools count with it
  if (p.mass && canWeigh({ ...of, yUnit: t.yUnit, recorded: t.recorded })) done.mass = p.mass;
  if (done.mass && t.kind === "dsc") {
    // 1 mW for each mg is 1 W for each g, and what the instrument divided already gets the new mass
    const by = (t.yUnit === "mW" ? 1 : massOf({ recorded: t.recorded })!) / done.mass;
    multiply(() => by);
  }
  if (p.whole !== undefined && canWhole(of)) {
    const at = wholeAt({ x, y }, p.whole);
    if (at > 0) {
      multiply(() => 100 / at);
      done.whole = p.whole;
    } else leave(`${figureOf(p.whole)}${NAMED[unit] ?? ""} lies outside this curve, so the mass there couldn't be taken as 100%.`);
  }
  if (canCharge(of)) {
    // it changes no reading by itself, but the sign of the next step and the tools go by it
    if (p.down !== undefined) done.down = p.down;
    if (p.resistance && canResist({ ...of, yUnit: t.yUnit })) {
      const ohms = p.down ? -p.resistance : p.resistance;
      const moved = x.map((v, i) => v - y[i] * ohms);
      const [first, last] = [Math.min(...ends(moved)), Math.max(...ends(moved))];
      const back = moved.reduce((n, v, i) => n + (i > 0 && v < moved[i - 1] - 0.002 * (last - first) ? 1 : 0), 0);
      if (back > FOLDED * x.length) notes.push(`With ${figureOf(p.resistance)} ${ohmsOf(t)} the potential runs back on itself in places, so this is more than the resistance can be.`);
      ({ x, y, errors, called } = pick({ x: moved, y, errors, called }, inOrder(moved, y)));
      done.resistance = p.resistance;
    }
    if (p.against && canRefer(of)) {
      x = x.map((v) => v + p.against!.shift);
      done.against = p.against;
    }
    if (p.area && t.yUnit === "A") {
      multiply(() => 1 / p.area!);
      done.area = p.area;
    }
  }
  if (p.area && isImpedance(t.kind) && t.yUnit === "ohm") {
    x = x.map((v) => v * p.area!);
    multiply(() => p.area!);
    done.area = p.area;
  }
  const { under } = p;
  if (under?.way === "smooth" && canSmooth({ ...of, x })) {
    // what is cut off in the end mustn't bend the curve, such as the edge of the filter beside a laser line
    if (p.keep) {
      const [a, b] = p.keep;
      if (x.filter((v) => v >= a && v <= b).length > 1) only((i) => x[i] >= a && x[i] <= b);
    }
    const z = smoothBaseline({ x, y }, under.width);
    if (!z) leave("There are too few readings for a smooth baseline, so that step was left out.");
    else {
      if (t.kind === "absorption") notes.push("A smooth baseline also removes absorption that rises steadily towards short wavelengths, as that of quantum dots does. For scattered light, choose that instead.");
      const deepest = y.reduce((m, v, i) => (v - z[i] < y[m] - z[m] ? i : m), 0);
      if (sunk(y, z) > CUTS) notes.push(`The baseline cuts through the spectrum in places, most of all near ${figureOf(Number(x[deepest].toPrecision(3)))}${NAMED[unit] ? ` ${bareUnit(unit)}` : ""}. A smaller width follows it more closely. \u201cPlot what was subtracted\u201d shows where it runs.`);
      more.under = { x, y: z };
      y = y.map((v, i) => v - z[i]);
      done.under = under;
    }
  }
  if (under?.way === "scatter" && canScatter(of)) {
    const nm = x.map((v) => convertX(v, unit, "nm"));
    const [a, b] = under.range.map((v) => convertX(v, unit, "nm")).sort((c, d) => c - d);
    // what is cut off in the end mustn't hold it down, such as readings with too little light
    const kept = p.keep ? Math.min(...p.keep.map((v) => convertX(v, unit, "nm"))) : 0;
    const s = scatterIn(nm, y, [a, b], kept);
    if (typeof s === "string") leave(s);
    else {
      const z = nm.map((v) => scatterAt(s, v));
      more.under = { x, y: z };
      const held = s.over !== undefined || s.best > STEEPEST || s.best < 0;
      done.under = { way: "scatter", range: under.range, power: s.power, ...(held && { held }) };
      y = y.map((v, i) => v - z[i]);
      const power = s.power.toFixed(1);
      const range = `from ${figureOf(a)} to ${figureOf(b)} nm`;
      if (tooSteep(s)) notes.push(`The absorbance ${range} falls faster than scattering can, with the power ${s.best.toFixed(1)} of the wavelength, so something still absorbs there. Particles give at most ${STEEPEST}. ${s.over === undefined ? `So ${STEEPEST} was used` : `That would be more than the whole absorbance near ${Math.round(s.over)} nm, so ${power} was used`}. Choose a range at longer wavelengths if you can.`);
      else if (s.over !== undefined) notes.push(`The absorbance ${range} falls with the power ${s.best.toFixed(1)} of the wavelength. Scattering like that would be more than the whole absorbance near ${Math.round(s.over)} nm, so the highest power that stays below the spectrum was used, ${power}. This is the most that can be scattering, and the real amount may be less.`);
      else if (s.power < 1) notes.push(`The absorbance ${range} hardly changes: it ${s.best < 0 ? "rises towards longer wavelengths" : `falls with the power ${power} of the wavelength`}. Scattering by particles gives 1 to 4, so much of this is an offset, or the baseline of the instrument.`);
      else notes.push(`The scattering falls with the power ${power} of the wavelength. It was fitted ${range}, and what it is elsewhere is a guess that gets worse further away.`);
      if (s.past !== undefined) notes.push(`From about ${Math.round(s.past)} nm down, the readings are too noisy or too strong to be trusted, and more than all of their absorbance was subtracted in places. Leave that part out with \u201cKeep only\u201d.`);
      const share = 100 * s.share;
      notes.push(`${share < 1 ? "Less than 1%" : `${share.toFixed(0)}%`} of the absorbance at shorter wavelengths was subtracted.${scatterAt(s, b) < FAINT ? ` At ${figureOf(b)} nm the absorbance is so small (${Number(scatterAt(s, b).toPrecision(1))}) that it may be the baseline of the instrument instead.` : ""}`);
    }
  }
  if (p.level && canShift(t)) {
    const [a, b] = p.level;
    const inside = y.filter((_, i) => x[i] >= a && x[i] <= b);
    if (!inside.length) leave("No readings lie in the range to set to zero, so that step was left out.");
    else {
      const mean = inside.reduce((s, v) => s + v, 0) / inside.length;
      y = y.map((v) => v - mean);
      done.level = p.level;
    }
  }
  if (p.times !== undefined && canShift(t)) {
    multiply(() => p.times!);
    done.times = p.times;
  }
  if (p.smooth && canCut(t)) {
    if (x.length < p.smooth) leave(`There are only ${x.length} readings, too few to smooth over ${p.smooth}.`);
    else {
      done.smooth = p.smooth;
      const lost = flattened({ x, y }, p.smooth);
      if (lost > 0.02) notes.push(`Smoothing over ${p.smooth} readings lowers the tallest band by about ${(100 * lost).toFixed(0)}% and widens it. Use fewer readings to keep its shape.`);
      y = savitzkyGolay({ x, y }, p.smooth);
      if (errors) notes.push("The error bars are those of the readings before smoothing. They no longer hold, so they aren\u2019t drawn.");
      errors = undefined;
    }
  }
  if (p.keep && canCut(t)) {
    const [a, b] = p.keep;
    const inside = x.filter((v) => v >= a && v <= b).length;
    if (inside < 2) leave("No readings lie in the range to keep, so that step was left out.");
    else {
      only((i) => x[i] >= a && x[i] <= b);
      done.keep = p.keep;
    }
  }
  return { x, y, ...(errors && { errors }), ...(called && { called }), notes, done, left, ...more };
}

type Outcome = Pick<Prepared, "done" | "left">;
/** What came of the steps that a trace was given, so that it isn't worked out again for every line that is written about it. */
const outcomes = new WeakMap<Prep, Outcome>();
/** A trace, as far as it has to be known to say what was done to it. */
export type Asked = Pick<Preparable, "kind" | "xUnit"> & Partial<Pick<Preparable, "yUnit" | "recorded" | "prep" | "raw">>;
function outcome(t: Asked): Outcome {
  const { prep, raw } = t;
  // what a mean was made from has no readings any more, and only says what was done
  if (!prep || !raw) return { done: prep ?? {}, left: [] };
  const { done, left } = outcomes.get(prep) ?? prepare({ ...t, yUnit: t.yUnit ?? "" }, raw, prep);
  outcomes.set(prep, { done, left });
  return { done, left };
}
/** The steps that a trace went through. `prep` is what was asked for, which is for the form alone. */
export const doneOf = (t: Asked): Prep => outcome(t).done;
/** Why some of what was asked for couldn't be done. */
export const leftOf = (t: Asked): string[] => outcome(t).left;

/**
 * How much of the tallest band the filter takes away. Smoothing a second time lowers it by about as much again,
 * and by then the noise is gone, which would otherwise be counted as height that was lost.
 */
function flattened(p: Points, n: number): number {
  const once = savitzkyGolay(p, n);
  const twice = savitzkyGolay({ x: p.x, y: once }, n);
  const [low, high] = once.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, -Infinity]);
  const middle = [...once].sort((a, b) => a - b)[once.length >> 1];
  const top = once.indexOf(high - middle >= middle - low ? high : low);
  const lost = Math.abs(once[top] - twice[top]);
  return lost > (3 * noise(p.y)) / Math.sqrt(n) ? lost / (high - low || 1) : 0;
}


/**
 * The mean of several traces, on the readings of the first and where all of them reach. With it come how far the traces
 * lie apart, as their standard deviation, and what the readings are called where all of them call them the same.
 */
export function average(traces: (Points & Pick<Preparable, "kind" | "xUnit">)[]): Points | string {
  const [first, ...rest] = traces;
  if (!rest.length) return "Averaging needs two traces or more.";
  if (rest.some((t) => t.kind !== first.kind || t.xUnit !== first.xUnit)) return "Only traces of the same kind, recorded in the same unit, can be averaged.";
  const read = traces.map((t) => valuesAt(t, first));
  const at = [...first.x.keys()].filter((i) => read.every((y) => Number.isFinite(y[i])));
  if (at.length < 2) return "These traces don't cover the same range.";
  const all = at.map((i) => read.map((y) => y[i]));
  const { called } = first;
  const alike = called && rest.every((t) => inStep(t, first) && t.called?.every((s, i) => s === called[i]));
  return {
    x: Float64Array.from(at, (i) => first.x[i]),
    y: Float64Array.from(all, (values) => meanOf({ values })),
    errors: Float64Array.from(all, (values) => sdOf(values)!),
    ...(alike && { called: at.map((i) => called[i]) }),
  };
}

/** Prepare a trace, or put its readings back when nothing is left to do. Returns what the user should know. */
export function setPrep(t: Preparable, prep: Prep): string[] {
  const p = tidyPrep(prep);
  const raw = t.raw ?? { x: t.x, y: t.y, ...(t.errors && { errors: t.errors }), ...(t.called && { called: t.called }) };
  delete t.errors;
  delete t.called;
  if (!p) {
    Object.assign(t, raw);
    delete t.raw;
    delete t.prep;
    return [];
  }
  const { notes, done, left, under: _, ...now } = prepare(t, raw, p);
  if (done.under) p.under = done.under;
  outcomes.set(p, { done, left });
  Object.assign(t, { raw, prep: p, ...now });
  return notes;
}

/**
 * Turn a trace to other units by multiplying its positions, and its readings, and with them the numbers of the steps that
 * were taken. What was found in readings is remembered by their array, so they come in a new one.
 */
export function rescale(t: Preparable, across: number, up = 1): void {
  const times = (v: Float64Array, by: number) => v.map((q) => (by === 1 ? q : Number((q * by).toPrecision(12))));
  const both = (p: Points): Points => ({ x: times(p.x, across), y: times(p.y, up), ...(p.errors && { errors: times(p.errors, Math.abs(up)) }) });
  Object.assign(t, both(t));
  if (t.raw) t.raw = { ...t.raw, ...both(t.raw) };
  const { level, keep, under, blank } = t.prep ?? {};
  const range = ([a, b]: [number, number]): [number, number] => [a * across, b * across];
  if (t.prep) {
    t.prep = {
      ...t.prep,
      ...(level && { level: range(level) }),
      ...(keep && { keep: range(keep) }),
      ...(under?.way === "smooth" && { under: { ...under, width: under.width * across } }),
      ...(blank && { blank: { ...blank, ...both(blank) } }),
    };
  }
}

/** The mass at a temperature, in % of that at the beginning: the mean over 2 degrees. */
export function wholeAt(p: Points, at: number): number {
  const near = p.y.filter((_, i) => Math.abs(p.x[i] - at) <= 1);
  return near.length > 2 ? near.reduce((s, v) => s + v, 0) / near.length : valueAt(p, at);
}

const ends = (v: Float64Array): number[] => [v[0], v[v.length - 1]];
const NAMED: Partial<Record<XUnit, string>> = { V: " V", nm: " nm", eV: " eV", "cm-1": " cm^{\u22121}", raman: " cm^{\u22121}", BE: " eV", min: " min", mins: " min", C: " \u00b0C", K: " K" };
export const bareUnit = (u: XUnit) => ({ nm: "nm", eV: "eV", "cm-1": "cm\u207b\u00b9", raman: "cm\u207b\u00b9", BE: "eV", V: "V", min: "min", mins: "min", C: "\u00b0C", K: "K" })[u as string] ?? "";
const signed = (v: number) => `${v < 0 ? "\u2212" : "+"}${Math.abs(v).toFixed(2)}`;
const figureOf = (v: number) => String(Number(v.toPrecision(4)));
const between = ([a, b]: [number, number], u: XUnit) => `${Number(a.toPrecision(5))} to ${Number(b.toPrecision(5))}${NAMED[u] ?? ""}`;

/** The steps in a few words each, for the list of traces. */
export function inShort(t: Asked & Pick<Preparable, "averaged">): string {
  const p = doneOf(t);
  return [
    t.averaged && `mean of ${t.averaged.length}`,
    p.charge && p.charge.to !== p.charge.at && isPhoto(t) && `moved by ${signed(p.charge.to - p.charge.at)} eV, for ${p.charge.line} at ${figureOf(p.charge.to)} eV`,
    p.spikes && canSpike(t) && "spikes removed",
    p.response && canCorrect(t) && "corrected for the detector",
    p.inner && canCorrect(t) && "corrected for the inner filter effect",
    p.blank && `blank ${p.blank.name} ${isLight(t) ? "divided out" : "subtracted"}`,
    p.flip && canTurn(t) && `${t.kind === "dsc" ? "heat flow" : "current"} inverted`,
    p.resistance && canRefer(t) && `corrected for ${figureOf(p.resistance)} ${ohmsOf(t)}`,
    p.down !== undefined && !p.flip && !p.resistance && canRefer(t) && `oxidation gives a ${p.down ? "negative" : "positive"} current`,
    p.against && canRefer(t) && `against ${p.against.to}`,
    p.area && canCharge(t) && t.yUnit !== "A/cm2" && `divided by ${figureOf(p.area)} cm^{2}`,
    p.area && isImpedance(t.kind) && t.yUnit !== "ohm cm2" && `times ${figureOf(p.area)} cm^{2}`,
    p.mass && (t.kind === "dsc" ? `divided by ${figureOf(p.mass)} mg` : t.kind === "tga" && `${figureOf(p.mass)} mg of sample`),
    p.whole !== undefined && canWhole(t) && `100% at ${figureOf(p.whole)}${NAMED[t.xUnit] ?? ""}`,
    p.under && (p.under.way === "smooth" ? canShift(t) && "smooth baseline subtracted" : canScatter(t) && "scattering subtracted"),
    p.level && canShift(t) && `set to zero from ${between(p.level, t.xUnit)}`,
    p.times !== undefined && canShift(t) && `\u00d7 ${p.times}`,
    p.smooth && canCut(t) && `smoothed over ${p.smooth}`,
    p.keep && canCut(t) && `cut to ${between(p.keep, t.xUnit)}`,
  ].filter(Boolean).join(", ");
}

/** The same for all that was asked for, also where a step found nothing to do, such as light that no sample scatters. */
export const askedInShort = (t: Asked & Pick<Preparable, "averaged">): string => inShort({ ...t, raw: undefined });

/** Sentences for the methods text. Steps that were taken for only some of the traces say which. */
export function preparation(traces: (Pick<Spectrum, "name" | "loop"> & Asked & Pick<Preparable, "averaged">)[]): Sentence[] {
  const able = traces.filter(canPrepare).map((t) => ({ ...t, raw: undefined, prep: t.prep && doneOf(t) }));
  // the ways of a voltammogram were all treated alike, and are one curve to a reader
  const curves = new Map(able.filter(canCharge).map((t) => [t.loop ?? t.name, { ...t, name: t.loop === undefined ? t.name : curveName(t.name) }]));
  const all = able.filter((t) => !canCharge(t));
  const nouns = [...new Set(all.map(noun))];
  if (nouns.length > 1) return [...steps([...curves.values()], true), ...nouns.flatMap((n) => preparation(all.filter((t) => noun(t) === n)))];
  const means = all.filter((t) => t.averaged);
  const single: Shown[] = all.filter((t) => !t.averaged);
  for (const t of means) for (const m of t.averaged!) if (!single.some((s) => s.name === m.name)) single.push({ ...m, kind: t.kind, xUnit: t.xUnit, yUnit: t.yUnit });
  return [...steps([...curves.values()], true), ...steps(single, !means.some((t) => t.prep)), ...means.map((t) => ({ text: `${t.name} is the mean of the ${plural(noun(t))} of ${list(t.averaged!.map((m) => m.name))}.` })), ...steps(means, false)];
}

type Shown = Pick<Spectrum, "name" | "kind" | "xUnit"> & { yUnit?: string } & { prep?: Member["prep"] };

/** `alone` when no other traces are around, so that a step taken for all of these was taken for all there are. */
function steps(all: Shown[], alone: boolean): Sentence[] {
  const out = new Map<string, { names: string[]; write: (of: string, many: boolean) => string; cites?: Sentence["cites"] }>();
  const add = (key: string, name: string, write: (of: string, many: boolean) => string, cites?: Sentence["cites"]) => {
    const had = out.get(key);
    if (had) had.names.push(name);
    else out.set(key, { names: [name], write, cites });
  };
  // one step at a time over all traces, so that the sentences come in the order the steps were taken
  for (const { name, kind, prep: p } of all) {
    const c = p?.charge;
    if (!c || c.at === c.to || !isPhoto({ kind })) continue;
    add(`charge ${c.line} ${c.at} ${c.to}`, name, (of) => `Binding energies in ${lower(of)} were corrected for sample charging by ${signed(c.to - c.at)} eV, which sets the ${c.line} line${c.line === "C 1s" ? " of adventitious carbon" : ""} to ${figureOf(c.to)} eV.`, [CITE.charging]);
  }
  for (const { name, kind, xUnit, prep: p } of all) if (p?.spikes && canSpike({ kind, xUnit })) add(`spikes ${p.spikes}`, name, (of) => `Cosmic-ray spikes, at most ${STRUCK} readings wide and at least ${p.spikes} times as high as the noise, were replaced by linear interpolation in ${lower(of)}.`);
  for (const { name, kind, xUnit, prep: p } of all) {
    if (!p || !canCorrect({ kind, xUnit })) continue;
    if (p.response) add(`response ${p.response.name} ${p.response.divide}`, name, (of, many) => `${of} ${many ? "were" : "was"} corrected for the spectral response of the detector, by ${p.response!.divide ? "dividing by it" : "multiplying by the correction factors of the instrument"} (${p.response!.name}).`);
  }
  for (const { name, kind, xUnit, prep: p } of all) {
    if (!p?.inner || !canCorrect({ kind, xUnit })) continue;
    const i = p.inner;
    const [own, other] = kind === "emission" ? ["emission", "excitation"] : ["excitation", "emission"];
    add(`inner ${i.name} ${i.path} ${i.cell} ${i.fixed} ${kind}`, name, (of, many) => `${of} ${many ? "were" : "was"} corrected for the inner filter effect, by multiplying by the antilogarithm of ${italics("(A_{ex} + A_{em})/2")}, where ~{A}_{ex} and ~{A}_{em} are the absorbances (${i.name}) at the excitation and emission wavelengths, for the ${figureOf(i.cell)} cm path of the fluorescence cell${i.cell === i.path ? "" : ` and measured over ${figureOf(i.path)} cm`}. The ${other} wavelength was ${figureOf(i.fixed)} nm, and the ${own} wavelength was scanned.`, [CITE.kothawala]);
  }
  for (const { name, kind, xUnit, prep: p } of all) {
    if (!p?.blank) continue;
    const { name: blank, times } = p.blank;
    if (isLight({ kind })) add(`divide ${blank}`, name, (of, many) => `${of} ${many ? "were" : "was"} divided by that of a blank (${blank}).`);
    else add(`blank ${blank} ${times}`, name, (of) => `The ${noun({ kind, xUnit })} of a blank (${blank})${times === 1 ? "" : `, multiplied by ${times},`} was subtracted from ${lower(of)}.`);
  }
  for (const { name, kind, xUnit, prep: p } of all) if (p?.flip && canCharge({ kind, xUnit })) add(`flip ${p.down}`, name, (of) => `The sign of the current was inverted in ${lower(of)}, so that oxidation currents are ${p.down ? "negative" : "positive"}.`);
  for (const { name, kind, prep: p } of all) if (p?.flip && kind === "dsc") add("turn", name, (of) => `The sign of the heat flow was inverted in ${lower(of)}, because the file gives exothermic heat flow as negative.`);
  for (const { name, kind, prep: p } of all) if (p?.mass && kind === "dsc") add(`mass ${p.mass}`, name, (of) => `The heat flow in ${lower(of)} was divided by the mass of the sample, ${figureOf(p.mass!)} mg.`);
  for (const { name, kind, xUnit, prep: p } of all) if (p?.whole !== undefined && canWhole({ kind, xUnit })) add(`whole ${p.whole}`, name, (of) => `The mass in ${lower(of)} is given in % of that at ${figureOf(p.whole!)}${NAMED[xUnit]}.`);
  for (const { name, kind, xUnit, yUnit, prep: p } of all) if (p?.resistance && canRefer({ kind, xUnit })) add(`resistance ${p.resistance} ${ohmsOf({ yUnit })} ${p.down}`, name, (of) => `Potentials in ${lower(of)} were corrected for the ohmic drop as ~{E} \u2212 ~{IR}, with an uncompensated resistance ~{R} of ${figureOf(p.resistance!)} ${ohmsOf({ yUnit })} [measured by impedance spectroscopy or current interruption]${p.down ? " and ~{I} positive for oxidation, which points down in the figure" : ""}.`);
  for (const { name, kind, xUnit, prep: p } of all) {
    const a = p?.against;
    if (!a || !canRefer({ kind, xUnit })) continue;
    const by = `${Math.abs(a.shift).toFixed(3)} V`;
    const from = a.from || "[reference electrode]";
    add(`against ${a.from} ${a.to} ${a.shift}`, name, (of) =>
      a.pH !== undefined ? `Potentials in ${lower(of)}, measured vs ${from}, were converted to the reversible hydrogen electrode (RHE) scale at pH ${figureOf(a.pH)} by ${a.shift < 0 ? "subtracting" : "adding"} ${by}, as ~{E}_{RHE} = ~{E} ${a.shift < NERNST * a.pH ? "\u2212" : "+"} ${Math.abs(a.shift - NERNST * a.pH).toFixed(3)} V + ${NERNST} V \u00d7 pH.`
      : a.to === FERROCENE ? `Potentials in ${lower(of)}, measured vs ${from}, are given vs the ferrocenium/ferrocene couple (Fc^{+}/Fc), whose half-wave potential was ${(-a.shift).toFixed(3)} V under the same conditions.`
      : a.shift === 0 ? `Potentials in ${lower(of)} are given vs ${a.to}.`
      : `Potentials in ${lower(of)} were converted from ${from} to ${a.to} by ${a.shift > 0 ? "adding" : "subtracting"} ${by}.`);
  }
  for (const { name, kind, xUnit, yUnit, prep: p } of all) if (p?.area && yUnit !== "A/cm2" && canCharge({ kind, xUnit })) add(`area ${p.area}`, name, (of) => `The current in ${lower(of)} was divided by the area of the ${kind === "iv" ? "device" : "electrode"}, ${figureOf(p.area!)} cm^{2}.`);
  for (const { name, kind, xUnit, prep: p } of all) {
    const u = p?.under;
    if (u?.way === "smooth" && canShift({ kind })) add(`smooth baseline ${u.width} ${p!.keep} ${xUnit}`, name, (of) => `A smooth baseline, stiff enough to pass under bands up to ${figureOf(u.width)}${NAMED[xUnit] ?? ""} wide, was fitted ${p!.keep ? `from ${between(p!.keep, xUnit)} ` : ""}by penalised least squares to the readings that peak clipping left unchanged, and subtracted from ${lower(of)}.`, [CITE.ryan, CITE.eilers]);
    // each spectrum has a power of its own
    if (u?.way === "scatter" && u.power !== undefined && canScatter({ kind, xUnit })) add(`scatter ${u.range} ${xUnit} ${u.power.toFixed(1)} ${u.held}`, name, (of) => `A light-scattering background was fitted from ${between(u.range, xUnit)} as ${italics("c\u03bb^{\u2212n}")}, with ~{n} = ${u.power!.toFixed(1)}${u.held ? ` (the power was kept between 0 and ${STEEPEST}, and low enough for the scattering to stay below the spectrum)` : ""}, and subtracted from ${lower(of)}.`, [CITE.leach]);
  }
  for (const { name, kind, xUnit, prep: p } of all) if (p?.level && canShift({ kind })) add(`level ${p.level} ${xUnit}`, name, (of) => `The mean from ${between(p.level!, xUnit)} was subtracted from ${lower(of)}, to set the baseline to zero.`);
  for (const { name, kind, prep: p } of all) if (p?.times !== undefined && canShift({ kind })) add(`times ${p.times}`, name, (of, many) => `${of} ${many ? "were" : "was"} multiplied by ${p.times} [${kind === "dsc" ? "to calibrate the heat flow with a standard" : "to correct for dilution"}].`);
  for (const { name, kind, yUnit, prep: p } of all) if (p?.area && isImpedance(kind) && yUnit !== "ohm cm2") add(`spread ${p.area}`, name, (of) => `The impedances in ${lower(of)} were multiplied by the area of the electrode, ${figureOf(p.area!)} cm^{2}.`);
  for (const { name, kind, prep: p } of all) if (p?.smooth && canCut({ kind })) add(`smooth ${p.smooth}`, name, (of, many) => `${of} ${many ? "were" : "was"} smoothed with a Savitzky\u2013Golay filter of second order over ${p.smooth} readings.`, [CITE.savitzky]);
  return [...out.values()].map(({ names, write, cites }) => {
    const many = names.length > 1;
    const what = noun(all[0]);
    const every = alone && names.length === all.length;
    const of = every ? (many ? `All ${plural(what)}` : `The ${what}`) : many ? `The ${plural(what)} of ${list(names)}` : `The ${what} of ${names[0]}`;
    return { text: write(of, many), ...(cites && { cites }) };
  });
}

const NOUN: Partial<Record<Spectrum["kind"], string>> = { cv: "voltammogram", iv: "current\u2013voltage curve", dsc: "DSC curve", tga: "TGA curve", dtg: "DTG curve", eis: "impedance spectrum", chrom: "chromatogram", xrd: "diffraction pattern" };
const noun = (t: Pick<Spectrum, "kind" | "xUnit">): string => NOUN[t.kind] ?? (isCurve(t) ? "curve" : "spectrum");
export const plural = (s: string): string => (s.endsWith("spectrum") ? s.replace(/um$/, "a") : `${s}s`);
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
