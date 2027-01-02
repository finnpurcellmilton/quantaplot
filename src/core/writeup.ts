import { barsShow, type GivenError } from "./bars";
import { coreOf, isCounted, isPhoto, isSurvey, photonName, photonOf, regionName } from "./photo";
import { italicName, italicNote, italics } from "./ink";
import { list, lowered, yLabel } from "./labels";
import { nucleusText } from "./nmr";
import { referenced } from "./nmrsignals";
import { planeRecorded, planeTreated } from "./planetext";
import { SOLVENT } from "./shifts";
import { hostsOf } from "./panels";
import { partsOf, type Plate } from "./plate";
import { radiationOf, radiationText } from "./powder";
import { plural, preparation, type Preparable } from "./prepare";
import { SIGNED, type Normalise } from "./process";
import { bandsAt, type FirstBand } from "./firstband";
import { isThermal, massOf, rateOfRamp, rateText } from "./thermal";
import { gasName, isSorption } from "./adsorption";
import { hertz } from "./impeded";
import { isImpedance } from "./impedance";
import { equationIn, theirZeta, ZETA } from "./scattered";
import { isSizing, isWeight } from "./sizing";
import { CITE, type Source } from "./sources";
import type { Table } from "./tables";
import { curveName, firstWays } from "./sweeps";
import type { Kind, Recorded, Spectrum, XUnit } from "./types";
import { isCurve, isFalling, isInfrared, isPhoton, isTime, X_LABEL } from "./units";
import { figure, SHOULDER_PLACED, type Sentence, type Written } from "./working";

/**
 * Writes the caption and methods for a figure. It says only what the files and the settings say.
 * Anything else is left as a gap in square brackets for the author to fill in.
 */

type Trace = Partial<Pick<Spectrum, "y">> & Pick<Spectrum, "name" | "kind" | "x" | "xUnit" | "sizing" | "gas" | "recorded" | "radiation" | "photo" | "calculated" | "taken" | "fixed" | "nmr" | "plane" | "dosy" | "loop" | "cycle" | "down" | "clock" | "slope" | "hertz"> & Pick<Preparable, "prep" | "averaged"> & Partial<Pick<Spectrum, "yUnit" | "xTitle" | "yTitle">>;

/** What the figure, or one panel of it, shows and how it was treated. */
export interface Shown {
  /** The letter of the panel, where there are several. */
  letter?: string;
  traces: Trace[];
  unit: XUnit;
  normalise: Normalise;
  /** Where traces were set to 1, in the unit of the axis. */
  at?: number;
  /** The first band of each trace, where absorption spectra were set to 1 there. Those without one go by their highest value. */
  bands?: (FirstBand | undefined)[];
  /** Where no light came through, such as "below 284 nm", if those readings don't set the scale. */
  dark?: string;
  /** Emission was rescaled for an energy axis. */
  rescaled: boolean;
  strip: boolean;
  /** Bands are named on the figure. */
  labelled: boolean;
  /** Names of the structures drawn on it, empty for one without a name. */
  structures: string[];
  /** The caption of a plot that a tool draws, which takes the place of the usual one. */
  own?: string;
  /** What there is to doubt about the numbers in it. */
  doubts?: string[];
  /** That plot is a map or a surface of many spectra, whose caption says at which wavelengths they were excited. */
  together?: boolean;
  /** An EDX figure. */
  xrays?: boolean;
  /** Diffraction patterns: the crystals whose lines are under the plot, and what angles are given for, in Å. */
  powder?: { references: { name: string; source: string }[]; wavelength: number };
  /** NMR spectra: whether areas are written under them, and shifts over their peaks. */
  nmr?: { areas: boolean; shifts: boolean; /** Peaks go out of the figure, because the others were made taller. */ cut?: boolean };
  /** An infrared figure, and what was done to it. */
  infrared?: boolean;
  /** What some traces were converted to for the figure. */
  converted?: "absorption" | "transmittance";
  /** Thermal analysis: which way heat that is set free points, and what is written on the curves. */
  thermal?: { exo?: "up" | "down"; labels?: string };
  /** Particles in a liquid: what is written on the curves. */
  particles?: { labels: string };
  /** Isotherms: whether hollow symbols tell the way down from the way up. */
  gas?: { hollow: boolean };
  /** Baselines were taken off. */
  flat?: boolean;
  /** Traces were moved apart. */
  stacked?: boolean;
  /** What the error bars on its points show. */
  barred?: (GivenError | "given")[];
  /** The traces that are measured on the axis on the right. */
  right?: Trace[];
  /** The part of the horizontal axis that is left out. */
  gone?: [number, number];
  /** How many shaded parts, boxes, circles and arrows have no name. */
  shaded?: number;
  boxes?: number;
  circles?: number;
  arrows?: number;
  /** The part of a picture that is shown. */
  plate?: Pick<Plate, "crop" | "part">;
  /** Drawn small inside the panel before it. */
  inset?: boolean;
  /** The part of the horizontal axis that is shown, if it isn't all. */
  part?: [number, number];
}

/** Details that no file holds, typed by the user. */
export interface About {
  sample?: string;
  medium?: string;
  excitation?: string;
  /** Decays need a lamp or laser that flashes, which is seldom the light that the spectra were recorded with. */
  pulse?: string;
  detection?: string;
  /** How infrared samples were held. */
  held?: string;
}

export const GAPS: Record<keyof About, string> = { sample: "[sample]", medium: "[solvent]", excitation: "[excitation wavelength]", pulse: "[excitation wavelength of the decays]", detection: "[detection wavelength]", held: "[as solids by ATR, in KBr discs or in solution]" };

/** Put what the user typed into the gaps. */
export function fill(text: string, about: About): string {
  return (Object.keys(GAPS) as (keyof About)[]).reduce((t, k) => (about[k]?.trim() ? t.replaceAll(GAPS[k], about[k].trim()) : t), text);
}

const unique = <T>(a: T[]): T[] => [...new Set(a)];
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const KIND: Record<Kind, string> = {
  absorption: "absorption",
  emission: "emission",
  excitation: "excitation",
  cd: "circular dichroism (CD)",
  ht: "detector voltage",
  g: "g-factor",
  transmittance: "transmittance",
  reflectance: "reflectance",
  decay: "photoluminescence decay",
  irf: "instrument response function (IRF)",
  edx: "energy-dispersive X-ray (EDX)",
  xrd: "X-ray diffraction",
  nmr: "NMR",
  chrom: "chromatogram",
  cv: "voltammogram",
  iv: "current\u2013voltage curve",
  dsc: "heat flow (DSC)",
  tga: "mass (TGA)",
  dtg: "rate of the mass loss (DTG)",
  temp: "temperature",
  psd: "particle sizes",
  acf: "correlogram",
  zeta: "zeta potential",
  iso: "gas adsorption",
  eis: "impedance",
  xps: "X-ray photoelectron",
  bat: "cell voltage",
  other: "",
};
const UNIT: Partial<Record<XUnit, string>> = { nm: "nm", eV: "eV", "cm-1": "cm^{\u22121}", raman: "cm^{\u22121}", ns: "ns", us: "\u03bcs", ms: "ms", min: "min", "2theta": "\u00b0", V: "V", q: "\u00c5^{\u22121}", ppm: "ppm", C: "\u00b0C", K: "K", mins: "min", size: "nm", lag: "\u03bcs", mV: "mV", "p/p0": "", kPa: "kPa", ohm: "\u03a9", Hz: "Hz", BE: "eV", h: "h" };

/** A sentence of the text, with what there is to doubt about it. */
export interface Line extends Sentence {
  doubts?: string[];
}

const doubted = (text: string, doubts: string[] = []): Line => ({ text, ...(doubts.length && { doubts }) });

export const caption = (shown: Shown | Shown[]): string => captionLines(shown).map((l) => l.text).join(" ");

/** Whether a caption tells a number of these answers, so that what is to doubt about them is so about the caption too. */
export function tells(own: string, values: string[]): boolean {
  const numbers = (s: string) => (s.replace(/[_^]\{[^{}]*\}/g, " ").match(/\d+(\.\d+)?/g) ?? []).map(Number);
  const said = numbers(own);
  return values.flatMap(numbers).some((v) => said.some((q) => Math.abs(q - v) <= 0.006 * v));
}

/** The caption of a figure, or of its panels one after another, sentence by sentence. */
export function captionLines(shown: Shown | Shown[], measured: Written[] = []): Line[] {
  const lines = (said: string[], s: Shown, letter = "") => said.map((text, i) => (i ? { text } : doubted(letter + text, s.own ? s.doubts : [])));
  const typed = typedFor(measured);
  if (!Array.isArray(shown)) return lines(describe(shown, typed), shown);
  const panels = shown.filter((s) => s.traces.length || s.own);
  if (panels.length === 1) return captionLines(panels[0], measured);
  let around = 0;
  // what is true of several panels is said once, at the end
  const last = LIT.filter((k) => unique(panels.map((s) => lightIn([s], k)).filter((l) => l.length).map((l) => wavelengthOf(l, "", typed))).length === 1);
  const said = panels.map((s, i) => {
    if (!s.inset || !i) return describe(panels[(around = i)], typed, last);
    return insetIn(panels[around], s, typed, last);
  });
  const lone = panels.filter((s, i) => !s.inset || !i).length === 1;
  for (const [part, whole] of partsOf(panels.map((s) => s.plate), hostsOf(panels.map((s) => ({ inset: s.inset ? { size: 0 } : undefined }))))) said[part].push(panels[part].inset ? "The dashed box marks this part." : `The dashed box in (${panels[whole].letter ?? whole + 1}) marks this part.`);
  return [...said.flatMap((s, i) => lines(s, panels[i], lone || (panels[i].inset && i) ? "" : `(${panels[i].letter ?? i + 1}) `)), ...last.flatMap((k) => excitedAt(panels, k, typed)).map((text) => ({ text }))];
}

const decimals = (v: number) => String(Number(v.toPrecision(4))).replace("-", "\u2212");
/** "from 400 to 450 nm" */
/** Axes that run from high to low are read that way. */
const fromTo = ([a, b]: [number, number], unit: XUnit) => `from ${decimals(isFalling(unit) ? b : a)} to ${decimals(isFalling(unit) ? a : b)}${UNIT[unit] ? `${unit === "2theta" ? "" : " "}${UNIT[unit]}` : ""}`;

/** An inset often shows a part of the plot around it, and then only the part has to be said. */
function insetIn(around: Shown, s: Shown, typed: Typed, last: Lighted[]): string[] {
  const own = describe(s, typed, last);
  const same = !s.own && !around.own && s.part && s.traces.every((t) => around.traces.includes(t));
  if (!same) return [`Inset: ${/^[A-Z][a-z]/.test(own[0] ?? "") ? own[0].charAt(0).toLowerCase() + own[0].slice(1) : (own[0] ?? "")}`, ...own.slice(1)];
  const some = s.traces.length < around.traces.length;
  const before = describe(around, typed, last);
  return [`The inset shows ${some ? list(s.traces.map((t) => t.name)) : "the range"} ${fromTo(s.part!, s.unit)}.`, ...own.slice(1).filter((q) => !before.includes(q))];
}

/** The kinds whose excitation has to be said. */
const LIT = ["emission", "decay"] as const;
type Lighted = (typeof LIT)[number];
const lightIn = (panels: Shown[], kind: Lighted) => unique(panels.filter((s) => !s.together).flatMap((s) => s.traces)).filter((t) => t.kind === kind && !t.recorded?.simulated);

/** "Emission was excited at 480 nm.", if these panels show any. */
function excitedAt(panels: Shown[], kind: Lighted, typed: Typed): string[] {
  const mine = lightIn(panels, kind);
  const what = kind === "emission" ? "Emission was" : mine.length > 1 ? "The decays were" : "The decay was";
  return mine.length ? [`${what} excited at ${wavelengthOf(mine, GAPS[kind === "emission" ? "excitation" : "pulse"], typed)}.`] : [];
}

/** What was typed for a measurement and is true of its traces in all of the text: the wavelength of excitation, the area of the electrode, and the path length. */
interface Typed {
  lit: Map<object, number>;
  areas: Map<object, number>;
  paths: Map<object, number>;
}
const typedFor = (measured: Written[]): Typed => ({
  lit: new Map(measured.flatMap(({ excited }) => (excited ? excited.of.map((t) => [t, excited.at] as const) : []))),
  areas: new Map(measured.flatMap(({ electrode, from = [] }) => (electrode ? from.map((t) => [t, electrode] as const) : []))),
  paths: new Map(measured.flatMap(({ path, from = [] }) => (path ? from.map((t) => [t, path] as const) : []))),
});
const waveOf = (t: Trace, typed: Typed) => t.fixed ?? t.prep?.inner?.fixed ?? typed.lit.get(t);

/** The wavelength at which these were excited, or detected in the case of excitation spectra, "405 and 480 nm". There is a gap for those of which nobody has said it. */
function wavelengthOf(traces: Trace[], gap: string, typed: Typed): string {
  const known = unique(traces.map((t) => waveOf(t, typed))).filter((v) => v !== undefined).sort((a, b) => a - b).map((v) => String(Number(v.toFixed(1))));
  if (!known.length) return `${gap} nm`;
  const rest = traces.filter((t) => waveOf(t, typed) === undefined).map((t) => t.name);
  return `${known.length > 3 ? `${known[0]} to ${known.at(-1)}` : list(known)} nm${rest.length ? ` (${rest.length > 3 ? `${rest.length} others` : list(rest)} at ${gap} nm)` : ""}`;
}

/** Which spectra went by their first bands, and which absorption spectra have none. Nothing where none has one, as all go by their maxima then. */
function banded(s: Shown): { clear: FirstBand[]; without: Trace[]; others: Trace[] } | undefined {
  const clear = s.normalise === "band" ? (s.bands ?? []).filter((b) => b !== undefined) : [];
  const rest = s.traces.filter((_, i) => !s.bands?.[i]);
  return clear.length ? { clear, without: rest.filter((t) => t.kind === "absorption"), others: rest.filter((t) => t.kind !== "absorption") } : undefined;
}

/** Did all traces go by their maxima, also because no absorption spectrum has a clear first band? */
const toHighest = (s: Shown): boolean => s.normalise === "max" || (s.normalise === "band" && !banded(s));

/** What didn't count when the traces were scaled. */
const unlit = (s: Shown): string => (s.dark && (toHighest(s) || s.normalise === "area" || banded(s)?.without.length) ? `, not counting absorbances ${s.dark}, where almost no light was transmitted` : "");

/** What the axis on the right is for: the kinds of traces there, if the left one has others, and their names if not. */
function onRight(s: Shown): string {
  const there = s.right ?? [];
  const kinds = (of: Trace[]) => unique(of.map((t) => KIND[t.kind]));
  const here = kinds(s.traces.filter((t) => !there.includes(t)));
  return list(kinds(there).every((k) => k && !here.includes(k)) ? kinds(there) : unique(there.map((t) => (t.loop === undefined ? t.name : curveName(t.name)))));
}

/** Short names of the kinds that can be negative, where they are on one figure with others. */
const BOTH_WAYS: Partial<Record<Kind, string>> = { cd: "CD", g: "g", dsc: "DSC", dtg: "DTG" };

/** What traces were divided by, where that is the highest value of each. */
function highest(traces: Trace[], many: boolean, nmr?: boolean): string {
  const their = (one: string, more = `${one}s`) => (many ? `their ${more}` : `its ${one}`);
  const signed = unique(traces.filter((t) => SIGNED.has(t.kind)).map((t) => BOTH_WAYS[t.kind] ?? KIND[t.kind]));
  const all = traces.every((t) => SIGNED.has(t.kind));
  const most = nmr ? their("tallest signal") : all ? their("largest absolute value") : their("maximum", "maxima");
  return `${most} in the range shown${signed.length && !all ? ` (for ${list(signed)}, to the largest absolute value)` : ""}`;
}

/** How spectra were scaled to their first bands, and what the others went by. */
function toBands(s: Shown, { clear, without, others }: NonNullable<ReturnType<typeof banded>>): string {
  // the sentence before says what CD is
  const kinds = unique(others.map((t) => (t.kind === "cd" ? "CD" : KIND[t.kind])));
  const rest = `the ${kinds.length > 1 || !kinds[0] ? "other" : kinds[0]} ${others.length > 1 ? "spectra" : "spectrum"} to ${highest(others, others.length > 1)}`;
  const one = without.length === 1;
  const names = without.length > 8 ? `${without.length} other absorption spectra` : list(without.map((t) => t.name));
  return [
    `The absorption ${clear.length > 1 ? "spectra are normalised to their first absorption bands" : "spectrum is normalised to the first absorption band"} (${bandsAt(clear, s.unit)})${others.length ? `, and ${rest}` : ""}.`,
    ...(without.length ? [`${names} ${one ? "has" : "have"} no clear first band, so ${one ? "it is" : "they are"} normalised to ${highest(without, !one)}${unlit(s)}.`] : []),
  ].join(" ");
}

/** What was done to all traces for the figure, which every caption says in the same words. `noun` is what one of them is called. */
function arranged(s: Shown, noun: string, many: boolean): string[] {
  const these = many ? `The ${plural(noun)} are` : `The ${noun} is`;
  const less = s.nmr ? ", not counting solvent, water and reference signals" : unlit(s);
  const bands = banded(s);
  return [
    bands && toBands(s, bands),
    toHighest(s) && `${these} normalised to ${highest(s.traces, many, Boolean(s.nmr))}${less}.`,
    s.normalise === "area" && `${these} normalised to unit area in the range shown${less}.`,
    s.normalise === "at" && s.at !== undefined && `${these} normalised to 1 at ${s.unit === "p/p0" ? "p/p_{0} = " : ""}${`${s.at}${s.unit === "2theta" ? "" : " "}${UNIT[s.unit] ?? ""}`.trim()}.`,
    s.dark && !unlit(s) && `Absorbances ${s.dark}, where almost no light was transmitted, are off scale.`,
    s.stacked && `${these} offset for clarity.`,
    s.right?.length && `Right axis: ${onRight(s)}.`,
    s.gone && `The range ${fromTo(s.gone, s.unit)} is omitted.`,
  ].filter((q): q is string => Boolean(q));
}

/** A spectrum has one wavelength of excitation, so where two were typed for it, one of them is wrong. What its file says is compared by the measurement itself. */
function otherwise({ excited }: Written, measured: Written[]): string[] {
  return unique(excited?.of ?? []).flatMap((t) => {
    if (t.fixed !== undefined) return [];
    const typed = [[t.prep?.inner?.fixed, "its correction for the inner filter effect"] as const, ...measured.map((m) => [m.excited?.of.includes(t) ? m.excited.at : undefined, "another answer in this text"] as const)];
    const other = typed.find(([at]) => at !== undefined && Math.abs(at - excited!.at) > 0.5);
    return other ? [`This takes ${excited!.at} nm as the excitation of ${t.name}, and ${other[1]} takes ${other[0]} nm. One of them is wrong.`] : [];
  });
}

/** "voltage and current against time": what curves show, by the titles of their axes without the units. */
function followed(traces: Trace[]): { text: string; many: boolean } {
  const words = (title: string) => title.replace(/\s+(\([^()]*\)|\[[^[\]]*\])$/, "").replace(/^[A-Z](?=[a-z]{3,}( |$))/, (c) => c.toLowerCase());
  const up = (t: Trace) => words(t.kind !== "other" ? yLabel([t.kind], "none", false, [t.yUnit ?? ""]) : (t.yTitle ?? "[what was measured]"));
  const across = (t: Trace) => words(t.xUnit !== "other" ? X_LABEL[t.xUnit] : (t.xTitle ?? "[what it depends on]"));
  const each = unique(traces.map(across)).map((x) => ({ x, up: unique(traces.filter((t) => across(t) === x).map(up)) }));
  return { text: list(each.map((e) => `${list(e.up)} against ${e.x}`)), many: each.flatMap((e) => e.up).length > 1 };
}

/** `last` are the kinds of spectra whose excitation is said elsewhere. */
function describe(s: Shown, typed: Typed, last: Lighted[] = []): string[] {
  const simulated = s.traces.length > 0 && s.traces.every((t) => t.recorded?.simulated);
  const electrons = s.traces.length > 0 && s.traces.every(isPhoto);
  const samples = electrons ? unique(s.traces.map((t) => t.photo?.sample)) : [];
  // the plot of a tool has no infrared looks, but its samples were measured as they are all the same
  const solid = s.infrared || (!!s.own && s.traces.length > 0 && s.traces.every(isInfrared));
  const of = electrons && samples.length && samples.every((q) => q !== undefined) ? `${simulated ? "simulated " : ""}${list(samples)}` : electrons ? GAPS.sample : simulated ? (!solid && !s.powder && s.traces.every((t) => t.kind === "cv") ? "a simulated substance" : "simulated samples") : solid || s.xrays || s.powder ? GAPS.sample : `${GAPS.sample} in ${GAPS.medium}`;
  const out: string[] = [];
  const has = (k: Kind) => s.traces.some((t) => t.kind === k);
  if (s.own && s.traces.length && s.traces.every((t) => isSizing(t.kind))) out.push(s.own.replaceAll(GAPS.medium, liquidOf(s.traces)).replaceAll(GAPS.sample, simulated ? "simulated particles" : GAPS.sample));
  else if (s.own && s.traces.length && s.traces.every((t) => isSorption(t.kind))) out.push(s.own.replaceAll(`${GAPS.sample} in ${GAPS.medium}`, GAPS.sample).replaceAll(GAPS.sample, simulated ? `${s.traces.length > 1 ? "" : "a "}simulated sample${s.traces.length > 1 ? "s" : ""}` : GAPS.sample));
  else if (s.own && s.traces.length && s.traces.every((t) => isImpedance(t.kind))) out.push(s.own.replaceAll(GAPS.sample, simulated ? (s.traces.length > 1 ? "simulated electrodes" : "a simulated electrode") : GAPS.sample));
  else if (s.own && s.traces.length && s.traces.every(isBattery)) out.push(s.own.replaceAll(GAPS.sample, cellsIn(s, simulated)));
  else if (s.own) out.push(s.own.replaceAll(`${GAPS.sample} in ${GAPS.medium}`, of));
  else if (s.nmr && s.traces.length) out.push(...shifted(s, simulated));
  else if (s.traces.length && s.traces.every((t) => t.kind === "chrom")) out.push(...eluted(s, simulated));
  else if (s.traces.length && s.traces.every((t) => t.kind === "cv" || t.kind === "iv")) out.push(...swept(s, simulated));
  else if (s.traces.length && s.traces.every(isBattery)) out.push(`Cell voltage of ${cellsIn(s, simulated)} against time, while ${s.traces.length > 1 ? "they were" : "it was"} charged and discharged.`, ...arranged(s, "curve", s.traces.length > 1));
  else if (s.traces.length && s.traces.every((t) => isThermal(t.kind))) out.push(...heated(s, simulated));
  else if (s.traces.length && s.traces.every((t) => isSizing(t.kind))) out.push(...dispersed(s, simulated));
  else if (s.traces.length && s.traces.every((t) => isSorption(t.kind))) out.push(...adsorbed(s, simulated));
  else {
    const kinds = s.infrared ? ["infrared"] : unique(s.traces.filter((t) => t.kind !== "irf").map((t) => (t.xUnit === "raman" ? "Raman" : KIND[t.kind])));
    // the ways of a curve that runs back are one curve
    const many = firstWays(s.traces.filter((t) => t.kind !== "irf")).length > 1;
    const worked = s.traces.filter((t) => t.calculated);
    const curves = s.traces.every(isCurve);
    // what isn't light has no solvent that anybody could know of
    const bare = curves && s.traces.every((t) => t.kind === "other");
    const timed = !curves && s.traces.some((t) => isTime(t.xUnit));
    const what = curves ? capital(followed(s.traces).text) : electrons ? electronsIn(s.traces) : s.powder ? `X-ray diffraction pattern${many ? "s" : ""}` : timed ? `${has("decay") ? "Photoluminescence decay" : "Instrument response function"}${many ? "s" : ""}` : capital(`${list(kinds.filter(Boolean))} spectr${many ? "a" : "um"}`.trim());
    if (s.powder && worked.length === s.traces.length) out.push(`X-ray diffraction pattern${many ? "s" : ""} calculated from ${list(worked.map((t) => t.calculated!))}.`);
    else {
      out.push(`${what} ${curves ? "for" : "of"} ${bare ? (simulated ? "simulated samples" : GAPS.sample) : of}${has("irf") && kinds.length ? `, with the ${KIND.irf}` : ""}.`);
      if (worked.length) out.push(`${list(worked.map((t) => t.name))} ${worked.length > 1 ? "are" : "is"} calculated from ${list(worked.map((t) => t.calculated!))}.`);
    }
    // an instrument response beside a decay is a trace as well
    out.push(...arranged(s, curves ? "curve" : s.powder ? "pattern" : timed ? "trace" : "spectrum", firstWays(s.traces).length > 1));
  }
  out.push(...LIT.filter((k) => !last.includes(k)).flatMap((k) => excitedAt([s], k, typed)));
  if (s.powder?.references.length) out.push(`Bars below the pattern${s.traces.length > 1 ? "s" : ""} mark the reflections of ${list(s.powder.references.map((r) => `${r.name} (${r.source})`))}.`);
  if (s.labelled && !s.own && !s.nmr && !s.traces.every((t) => t.kind === "chrom" || t.kind === "cv" || isThermal(t.kind) || isSizing(t.kind) || isSorption(t.kind))) out.push(s.powder ? "Labels above the peaks give their positions or Miller indices." : electrons ? "Labels on the peaks give the elements and core levels." : s.xrays ? "Labels on the peaks give the elements." : `Numbers on the curves give the positions of the ${s.traces.every(isCurve) ? "peaks" : "bands"}${s.infrared ? ` in ${UNIT[s.unit]}` : ""}.`);
  if (s.barred?.length) out.push(`${capital(barsShow(s.barred))}.`);
  if (s.strip) out.push(`The coloured bar shows the ${s.unit === "nm" ? "wavelengths" : "energies"} of visible light.`);
  for (const [n, what] of [[s.shaded, "shaded area"], [s.boxes, "box"], [s.circles, "circle"], [s.arrows, "arrow"]] as const) {
    if (n) out.push(n > 1 ? `The ${what}${what === "box" ? "es" : "s"} mark [what they mark].` : `The ${what} marks [what it marks].`);
  }
  if (s.structures.length) {
    const names = s.structures.map((n) => n || "[name of the structure]");
    out.push(names.length === 1 ? `The structure is ${names[0]}.` : `The structures are ${list(names)}.`);
  }
  return out;
}

/** "Ti 2p regions of the X-ray photoelectron spectra", for what is plotted of them. */
function electronsIn(traces: Trace[]): string {
  const counted = traces.filter(isCounted);
  const some = counted.length ? counted : traces;
  const many = some.length > 1;
  const name = `${some.every((t) => photonOf(t) < 100) ? "Ultraviolet" : "X-ray"} photoelectron`;
  const regions = unique(some.map((t) => regionName(t)));
  if (some.every(isSurvey)) return `${name} survey spectr${many ? "a" : "um"}`;
  if (regions.length === 1 && coreOf(some[0])) return `${regions[0]} region${many ? "s" : ""} of the ${name} spectr${many ? "a" : "um"}`;
  return `${name} spectr${many ? "a" : "um"}`;
}

/** What saw the sample come out of the column, as in "with UV detection at 254 nm". */
const DETECTION: Record<string, string> = { FID: "flame ionisation detection (FID)", TCD: "thermal conductivity detection (TCD)", ECD: "electron capture detection (ECD)", NPD: "nitrogen\u2013phosphorus detection (NPD)", FPD: "flame photometric detection (FPD)", "diode array": "UV detection", UV: "UV detection", "refractive index": "refractive index detection", fluorescence: "fluorescence detection", "light scattering": "evaporative light scattering detection", "mass spectrometer": "detection by mass spectrometry" };
function detection(traces: Trace[]): string {
  const said = unique(traces.map((t) => t.recorded?.detector));
  if (!said.length || said.some((d) => d === undefined)) return "";
  const parts = said.map((d) => /^(.*?)(?: at (.*) nm)?$/.exec(d!)!);
  const waves = unique(parts.flatMap((p) => p[2] ?? [])).sort((a, b) => Number(a) - Number(b));
  return `${list(unique(parts.map((p) => DETECTION[p[1]] ?? p[1])))}${waves.length ? ` at ${waves.length > 3 ? `${waves[0]} to ${waves.at(-1)}` : list(waves)} nm` : ""}`;
}
const carriedBy = (traces: Trace[]): string => {
  const by = unique(traces.map((t) => t.recorded?.separation));
  return by.length === 1 && by[0] ? by[0] : "";
};

/** The caption of chromatograms. */
function eluted(s: Shown, simulated: boolean): string[] {
  const many = s.traces.length > 1;
  const by = { HPLC: "HPLC chromatogram", GC: "Gas chromatogram", "": "Chromatogram" }[carriedBy(s.traces)]!;
  const seen = detection(s.traces);
  const out = [`${by}${many ? "s" : ""} of ${simulated ? "simulated samples" : GAPS.sample}${seen ? `, with ${seen}` : ""}.`];
  out.push(...arranged(s, "chromatogram", many));
  if (s.labelled) out.push("Labels above the peaks give their names or retention times in minutes.");
  return out;
}

/** "2, 3 and 4" or "2 to 9" */
const numbers = (v: number[]): string => (v.length > 3 && v.every((n, i) => !i || n === v[i - 1] + 1) ? `${v[0]} to ${v[v.length - 1]}` : list(v.map(String)));

/** "50, 100 and 200 mV/s", or "50 to 400 mV/s" for more of them. */
function rates(traces: Trace[]): string {
  const v = unique(traces.flatMap((t) => t.recorded?.scan ?? [])).map((s) => parseFloat(s)).sort((a, b) => a - b);
  return v.length ? `${v.length > 3 ? `${v[0]} to ${v[v.length - 1]}` : list(v.map(String))} mV/s` : "";
}

const isBattery = (t: Pick<Trace, "kind">): boolean => t.kind === "bat";
const cellsIn = (s: Shown, simulated: boolean): string => (simulated ? (s.traces.length > 1 ? "simulated cells" : "a simulated cell") : "[cell, such as its two electrodes and its electrolyte]");

/** How batteries were tested, one passage for each instrument. */
function cycled(traces: Trace[]): Sentence[] {
  const out: Sentence[] = [];
  for (const name of unique(traces.map((t) => t.recorded?.instrument))) {
    const mine = traces.filter((t) => t.recorded?.instrument === name);
    const ends = mine.map((t) => [t.y!.reduce((a, b) => Math.min(a, b)), t.y!.reduce((a, b) => Math.max(a, b))].map((v) => v.toFixed(2).replace("-", "\u2212")).join(" and "));
    out.push({ text: `Cells were charged and discharged on ${name ? `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}` : "[battery cycler]"} between ${unique(ends).length === 1 ? ends[0] : "[lower limit] and [upper limit]"} V at [current or C-rate] and [temperature].` });
    out.push({ text: "They had a [positive electrode, with its composition and mass loading], a [negative electrode], a [separator] and [volume] of [electrolyte]." });
  }
  return out;
}

/** The caption of voltammograms, and of the curves of devices. */
function swept(s: Shown, simulated: boolean): string[] {
  const curves = unique(s.traces.map((t) => t.loop ?? t.name));
  const many = curves.length > 1;
  const back = s.traces.some((t) => t.loop !== undefined);
  const [cells, devices] = [s.traces.some((t) => t.kind === "cv"), s.traces.some((t) => t.kind === "iv")];
  const against = unique(s.traces.map((t) => t.prep?.against?.to ?? t.recorded?.reference));
  const rate = s.traces.every((t) => t.recorded?.scan) ? ` at ${rates(s.traces)}` : "";
  const what = [cells && `${back ? "cyclic" : "linear sweep"} voltammogram${many ? "s" : ""}`, devices && `current\u2013voltage curve${many ? "s" : ""}`].filter(Boolean).join(" and ");
  const of = cells ? (simulated ? "a simulated substance" : `${GAPS.sample} in ${GAPS.medium} with [supporting electrolyte]`) : `${simulated ? "a simulated device" : "[device]"} under [light, or in the dark]`;
  const out = [`${capital(what)} of ${of}${rate}.`];
  if (cells && against.length === 1 && against[0]) out.push(`Potentials are given vs ${against[0]}.`);
  const cycles = unique(s.traces.flatMap((t) => t.cycle ?? []));
  if (!many && cycles.length === 1 && cycles[0] > 1) out.push(`Cycle ${cycles[0]} is shown.`);
  else if (!many && cycles.length > 1) out.push(`Cycles ${numbers(cycles)} are shown.`);
  out.push(...arranged(s, devices ? "curve" : "voltammogram", many));
  if (s.labelled) out.push("Numbers at the peaks give potentials in V.");
  return out;
}

/** The caption of curves from thermal analysis. */
function heated(s: Shown, simulated: boolean): string[] {
  const of = (k: Kind) => s.traces.filter((t) => t.kind === k).length;
  const curves = (k: Kind, name: string) => of(k) > 0 && `${name} curve${of(k) > 1 ? "s" : ""}`;
  const what = [curves("tga", "TGA"), curves("dtg", "DTG"), curves("dsc", "DSC"), of("temp") > 0 && "temperature"].filter(Boolean) as string[];
  const real = s.traces.filter((t) => t.kind !== "temp" && t.xUnit !== "mins");
  const gas = unique(real.map((t) => t.recorded?.gas));
  const rate = paces(real);
  const out = [`${capital(list(what))} of ${simulated ? "simulated samples" : GAPS.sample}${rate ? `, recorded at ${rate}` : ""}${gas.length === 1 && gas[0] ? ` under ${gas[0]}` : ""}.`];
  if (s.thermal?.exo) out.push(`Exothermic heat flow points ${s.thermal.exo}.`);
  out.push(...arranged(s, "curve", s.traces.length > 1));
  if (s.thermal?.labels) out.push(`Labels give ${s.thermal.labels}.`);
  return out;
}

/** "5 and 10 \u00b0C/min", as far as it is known for all of them. */
function paces(traces: Trace[]): string {
  const v = traces.map((t) => rateOfRamp(t));
  if (!v.length || v.some((r) => r === undefined)) return "";
  const said = unique(v.map((r) => rateText(r!))).sort((a, b) => parseFloat(a) - parseFloat(b)).map((r) => r.replace(" \u00b0C/min", ""));
  return `${said.length > 3 ? `${said[0]} to ${said[said.length - 1]}` : list(said)} \u00b0C/min`;
}

/** How curves of thermal analysis were recorded, one passage for each instrument. */
function thermally(traces: Trace[]): Sentence[] {
  const out: Sentence[] = [];
  const degrees = (v: number) => String(Math.round(v)).replace("-", "\u2212");
  for (const name of unique(traces.map((t) => t.recorded?.instrument))) {
    const mine = traces.filter((t) => t.recorded?.instrument === name && t.kind !== "temp");
    if (!mine.length) continue;
    const [heat, mass] = [mine.some((t) => t.kind === "dsc"), mine.some((t) => t.kind !== "dsc")];
    // a thermobalance that measures both gives both kinds of curve for one file
    const both = heat && mass;
    const what = both ? "Thermogravimetric analysis (TGA) with simultaneous differential scanning calorimetry (DSC)" : heat ? "Differential scanning calorimetry (DSC)" : "Thermogravimetric analysis (TGA)";
    const masses = unique(mine.flatMap((t) => massOf(t) ?? [])).sort((a, b) => a - b).map((m) => String(Number(m.toPrecision(3))));
    const pans = unique(mine.map((t) => t.recorded?.crucible));
    const gases = unique(mine.map((t) => t.recorded?.gas));
    const ramps = mine.filter((t) => t.xUnit === "C" || t.xUnit === "K");
    const ends = ramps.map((t) => [t.x[0], t.x[t.x.length - 1]].map((v) => (t.xUnit === "K" ? v - 273.15 : v)));
    const [lo, hi] = [Math.min(...ends.map((e) => e[0])), Math.max(...ends.map((e) => e[1]))];
    const [up, down] = [ramps.some((t) => !t.down), ramps.some((t) => t.down)];
    const range = !ramps.length ? "" : up && down ? ` between ${degrees(lo)} and ${degrees(hi)} \u00b0C` : ` from ${degrees(down ? hi : lo)} to ${degrees(down ? lo : hi)} \u00b0C`;
    const on = name ? `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}` : "[instrument]";
    out.push({ text: `${what} was carried out on ${on}, with ${masses.length ? `${masses.length > 1 ? `${masses[0]} to ${masses[masses.length - 1]}` : masses[0]} mg` : "[mass]"} of ${GAPS.sample} in ${pans.length === 1 && pans[0] ? `a crucible (${pans[0]})` : heat && !mass ? "[a sealed aluminium pan]" : "[an open alumina crucible]"} under ${gases.length === 1 && gases[0] ? gases[0] : "[gas and flow rate]"}. Samples were ${[up && "heated", down && "cooled"].filter(Boolean).join(" and ") || "heated"} at ${paces(ramps) || "[heating rate]"}${range}.` });
    if (heat) out.push({ text: "Temperature and heat flow were calibrated with [indium or other standards]." });
  }
  const slopes = unique(traces.flatMap((t) => t.slope ?? [])).sort((a, b) => a - b);
  if (slopes.length) out.push({ text: `DTG curves (rate of mass loss) are negative first derivatives of the TGA curves, from second-order polynomials fitted over ${slopes.length > 1 ? `${slopes[0]} to ${slopes[slopes.length - 1]}` : slopes[0]} \u00b0C around each point.` });
  return out;
}

/** The liquid of these measurements, as part of a sentence, or a gap. */
function liquidOf(traces: Trace[]): string {
  const said = unique(traces.map((t) => t.sizing?.liquid));
  const [one] = said;
  return said.length === 1 && one ? (/^(water|toluene|ethanol|methanol|hexane|chloroform)$/i.test(one) ? one.toLowerCase() : one) : GAPS.medium;
}
const temperaturesOf = (traces: Trace[]): string => {
  const v = unique(traces.map((t) => (t.sizing?.temperature === undefined ? undefined : Math.round(t.sizing.temperature))));
  return !v.length || v.some((q) => q === undefined) ? "" : `${list((v as number[]).sort((a, b) => a - b).map(String))} \u00b0C`;
};

/** The caption of size distributions, correlograms and zeta potentials. */
function dispersed(s: Shown, simulated: boolean): string[] {
  const { kind } = s.traces[0];
  const many = s.traces.length > 1;
  const of = `${simulated ? "simulated particles" : GAPS.sample} in ${liquidOf(s.traces)}${temperaturesOf(s.traces) && ` at ${temperaturesOf(s.traces)}`}`;
  const weights = unique(s.traces.map((t) => t.yUnit ?? "")).filter(isWeight);
  const out = [
    kind === "psd" ? `Size distribution${many ? "s" : ""}${weights.length ? ` by ${list(weights)}` : ""} of ${of}, from dynamic light scattering.` : kind === "acf" ? `Correlogram${many ? "s" : ""} of ${of}, from dynamic light scattering.` : `Zeta potential distribution${many ? "s" : ""} of ${of}.`,
  ];
  out.push(...arranged(s, kind === "acf" ? "correlogram" : "distribution", many));
  if (s.particles?.labels) out.push(`Labels give ${s.particles.labels}.`);
  return out;
}

/** How particles in a liquid were measured, one passage for each instrument. */
function scattered(traces: Trace[]): Sentence[] {
  const out: Sentence[] = [];
  for (const name of unique(traces.map((t) => t.recorded?.instrument))) {
    const mine = traces.filter((t) => t.recorded?.instrument === name);
    const on = name ? `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}` : "[instrument]";
    const [light, field] = [mine.filter((t) => t.kind !== "zeta"), mine.filter((t) => t.kind === "zeta")];
    const same = (list: Trace[], key: "wavelength" | "angle" | "viscosity" | "index") => {
      const v = unique(list.map((t) => (t.sizing?.[key] === undefined ? undefined : Number(t.sizing[key]!.toPrecision(4)))));
      return v.length === 1 ? v[0] : undefined;
    };
    if (light.length) {
      const [laser, angle] = [same(light, "wavelength"), same(light, "angle")];
      out.push({ text: `Dynamic light scattering (DLS) was measured on ${on} at ${temperaturesOf(light) || "[temperature]"}, with a laser at ${laser ?? "[laser wavelength]"} nm and a scattering angle of ${angle ?? "[angle]"}\u00b0.`, cites: [CITE.iso22412] });
      const [eta, n] = [same(light, "viscosity"), same(light, "index")];
      out.push({ text: `Samples were dispersed in ${liquidOf(light)}${eta || n ? ` (${[eta && `viscosity ${eta} mPa s`, n && `refractive index ${n}`].filter(Boolean).join(", ")})` : ""} at [concentration] and [filtered through a membrane of pore size].` });
      const weights = unique(light.filter((t) => t.kind === "psd").map((t) => t.yUnit)).filter((w): w is "volume" | "number" => w === "volume" || w === "number");
      const material = unique(light.map((t) => t.sizing?.material));
      if (weights.length) out.push({ text: `Distributions by ${list(weights)} were calculated by the instrument software from those by intensity with Mie theory, with a refractive index of [index] and an absorption index of [absorption] for ${material.length === 1 && material[0] ? material[0].toLowerCase() : "the particles"}.` });
    }
    if (field.length) {
      const [models, eta] = [unique(field.map(equationIn)), same(field, "viscosity")];
      out.push({ text: `Zeta potentials were measured by electrophoretic light scattering on ${on} at ${temperaturesOf(field) || "[temperature]"} in [type of cell]. Samples were dispersed in ${liquidOf(field)}${eta ? ` (viscosity ${eta} mPa s)` : ""} with [concentration of salt] at pH [pH].` });
      out.push(theirZeta(models.length === 1 && models[0] ? models[0] : "[Smoluchowski]"));
    }
  }
  return out;
}

/** "nitrogen at 77 K", for all gases and temperatures of these isotherms. */
function gasesOf(traces: Trace[]): string {
  const at = (t: Trace) => (t.gas?.temperature === undefined ? "[temperature]" : `${Math.round(t.gas.temperature)} K`);
  return list(unique(traces.map((t) => gasName(t.gas?.gas))).map((name) => `${name} at ${list(unique(traces.filter((t) => gasName(t.gas?.gas) === name).map(at)))}`));
}

const waysOf = (traces: Trace[]): string[] => unique(traces.map((t) => (t.down ? "desorption" : "adsorption"))).sort();

/** The caption of isotherms. */
function adsorbed(s: Shown, simulated: boolean): string[] {
  const ways = waysOf(s.traces);
  const several = ways.length > 1 || unique(s.traces.map((t) => t.loop ?? t.name)).length > 1;
  const what = `${list(ways)} isotherm${several ? "s" : ""}`;
  const out = [`${what.charAt(0).toUpperCase()}${what.slice(1)} of ${gasesOf(s.traces)} on ${simulated ? "simulated samples" : GAPS.sample}.`];
  if (s.gas?.hollow && ways.length > 1) out.push("Filled symbols show adsorption and open symbols desorption.");
  return [...out, ...arranged(s, "isotherm", s.traces.length > 1)];
}

/** How isotherms were measured, one passage for each instrument. */
function takenUp(traces: Trace[]): Sentence[] {
  const out: Sentence[] = [];
  for (const name of unique(traces.map((t) => t.recorded?.instrument))) {
    const mine = traces.filter((t) => t.recorded?.instrument === name);
    out.push({ text: `${capital(list(waysOf(mine)))} isotherms of ${gasesOf(mine)} were measured on ${name ? `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}` : "[instrument]"}.`, cites: [CITE.thommes] });
    const dried = unique(mine.map((t) => t.gas?.degas));
    const [one] = dried;
    out.push({ text: `Before the measurement, samples were degassed ${dried.length === 1 && one ? `at ${one.replace(", ", " for ")}` : "at [temperature] for [time]"} under [vacuum or flowing gas].` });
  }
  return out;
}

/** The area of the electrode of these. One that was typed counts more than the one in the file, which is often rounded. */
function areaOf(traces: Trace[], typed: Typed): string {
  const areas = traces.map((t) => t.prep?.area ?? typed.areas.get(t) ?? t.recorded?.area).map((a) => (typeof a === "number" ? `${figure(a)} cm\u00b2` : a));
  return areas.includes(undefined) ? "[area]" : either(areas).replace("\u00b2", "^{2}");
}

/** How voltammograms and the curves of devices were recorded, one passage for each instrument. */
function electric(traces: Trace[], typed: Typed): Sentence[] {
  const out: Sentence[] = [];
  const key = (t: Trace) => `${t.kind} ${t.recorded?.instrument}`;
  for (const k of unique(traces.map(key))) {
    const mine = traces.filter((t) => key(t) === k);
    const cell = mine[0].kind === "cv";
    const name = mine[0].recorded?.instrument;
    const on = name ? `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}${name.includes("[") || /potentiostat/i.test(name) ? "" : cell ? " potentiostat" : ""}` : cell ? "[potentiostat]" : "[source meter]";
    const rate = rates(mine) || "[scan rate]";
    const area = areaOf(mine, typed);
    const reference = unique(mine.map((t) => t.prep?.against?.from ?? t.recorded?.reference));
    if (cell) {
      out.push({ text: `Voltammograms were recorded on ${on} at ${rate} and [temperature], with a [material] working electrode (${area}), a [material] counter electrode and ${reference.length === 1 && reference[0] ? `${/^[AEHRS]/.test(reference[0]) ? "an" : "a"} ${reference[0]}` : "a [reference electrode]"} reference electrode.` });
      out.push({ text: `The solution contained [concentration] of ${GAPS.sample} and [concentration] of [supporting electrolyte] in ${GAPS.medium}, and was deoxygenated with [nitrogen or argon].` });
    } else out.push({ text: `Current\u2013voltage curves were recorded on ${on} at ${rate}, under [light, such as AM 1.5G at 100 mW cm^{\u22122}], from an active area of ${area}.` });
  }
  return out;
}

/** How impedance spectra were recorded, one passage for each instrument. */
function alternating(traces: Trace[], typed: Typed): Sentence[] {
  const out: Sentence[] = [];
  for (const name of unique(traces.map((t) => t.recorded?.instrument))) {
    const mine = traces.filter((t) => t.recorded?.instrument === name);
    const f = mine.flatMap((t) => (t.hertz ? Array.from(t.hertz) : []));
    const on = name ? `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}${name.includes("[") || /potentiostat/i.test(name) ? "" : " potentiostat"}` : "[potentiostat]";
    out.push({ text: `Impedance spectra were recorded on ${on}${f.length ? ` from ${hertz(f.reduce((a, b) => Math.max(a, b)))} to ${hertz(f.reduce((a, b) => Math.min(a, b)))}` : ""}, with an AC amplitude of [amplitude] at [DC potential, such as the open-circuit potential] and [temperature].` });
    out.push({ text: `The cell had a [material] working electrode (${areaOf(mine, typed)}), a [material] counter electrode and a [reference electrode] in [electrolyte].` });
  }
  return out;
}

/** How chromatograms were recorded, one passage for each kind and instrument. */
function chromatography(traces: Trace[]): Sentence[] {
  const out: Sentence[] = [];
  const key = (t: Trace) => `${t.recorded?.separation} ${t.recorded?.instrument}`;
  for (const k of unique(traces.map(key))) {
    const mine = traces.filter((t) => key(t) === k);
    const [by, name] = [mine[0].recorded?.separation, mine[0].recorded?.instrument];
    const on = name ? `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}${name.includes("[") || /chromatograph|\bgc\b/i.test(name) ? "" : " chromatograph"}` : "[instrument]";
    const how = { HPLC: "high-performance liquid chromatography (HPLC)", GC: "gas chromatography (GC)", "": "[liquid or gas chromatography]" }[by ?? ""];
    out.push({ text: `Samples were analysed by ${how} on ${on} with a [column, with its length, inner diameter and particle size or film thickness]${by === "GC" ? ", [carrier gas] at [flow rate] and [temperature programme]" : by === "HPLC" ? ", [mobile phase] at [flow rate] and a column temperature of [temperature]" : ""}.` });
    out.push({ text: `The injection volume was ${either(mine.map((t) => t.recorded?.injection)) || "[volume]"}${by === "GC" ? " with a split ratio of [ratio]" : ""}, with ${detection(mine) || "[detector]"}.` });
  }
  return out;
}

/** The caption of NMR spectra. */
function shifted(s: Shown, simulated: boolean): string[] {
  const known = s.traces.flatMap((t) => t.nmr ?? []);
  const many = s.traces.length > 1;
  const nuclei = unique(known.map((n) => nucleusText(n.nucleus)));
  const solvents = unique(known.map((n) => solventText(n.solvent)));
  const fields = unique(known.filter((n) => n.mhz > 0).map((n) => Math.round(n.mhz)));
  const out = [`${list(nuclei)} NMR spectr${many ? "a" : "um"} of ${simulated ? unique(s.traces.map((t) => t.name.replace(/ \(simulated\)$/, ""))).map(lowered).join(" and ") : GAPS.sample} in ${list(solvents)}${fields.length ? ` (${fields.join(" and ")} MHz${simulated ? ", simulated" : ""})` : ""}.`];
  out.push(...arranged(s, "spectrum", many));
  if (s.nmr!.cut) out.push("The tallest peaks are truncated.");
  if (s.nmr!.areas) out.push(`Numbers under the signals are integrals (${unique(known.map((n) => n.nucleus.replace(/^\d+/, ""))).join(" and ")}).`);
  if (s.nmr!.shifts) out.push("Numbers above the peaks are chemical shifts in ppm.");
  return out;
}
const solventText = (s: string | undefined): string => (s ? (SOLVENT[s]?.text ?? s) : GAPS.medium);

/** How NMR spectra were recorded: one sentence for each nucleus and instrument. */
function resonance(traces: Trace[]): Sentence[] {
  const out: Sentence[] = [];
  const key = (t: Trace) => `${t.nmr!.nucleus} ${t.recorded?.instrument} ${Math.round(t.nmr!.mhz)}`;
  for (const k of unique(traces.map(key))) {
    const mine = traces.filter((t) => key(t) === k);
    const r = mine.map((t): Recorded => t.recorded ?? {});
    const { nucleus, mhz } = mine[0].nmr!;
    const name = r[0].instrument;
    const scans = unique(r.flatMap((q) => q.scans ?? []));
    const settings = [
      scans.length > 0 && `${scans.join(" or ")} scans`,
      either(r.map((q) => q.pulses)) && `the pulse program ${either(r.map((q) => q.pulses))}`,
      either(r.map((q) => q.wait)) && `${either(r.map((q) => q.wait))} between scans`,
    ].filter(Boolean) as string[];
    out.push({ text: `${nucleusText(nucleus)} NMR spectra were recorded at ${mhz > 0 ? Math.round(mhz) : "[frequency]"} MHz and ${either(r.map((q) => q.temperature)) || "[temperature]"} on ${name ? `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}${name.includes("[") ? "" : " spectrometer"}` : "[instrument]"} in ${unique(mine.map((t) => solventText(t.nmr!.solvent))).join(" or ")}${settings.length ? `, with ${list(settings)}` : ""}.` });
  }
  return out;
}

/** What was done to recorded signals to make spectra of them, and how the shifts were set. */
function resolved(traces: Trace[]): Sentence[] {
  const mine = traces.flatMap((t) => (t.nmr ? [{ name: t.name, n: t.nmr }] : []));
  if (!mine.length) return [];
  const said = mine.map(({ n }) => {
    const { how } = n;
    const own = how.from === "signal" && n.fid;
    const steps = [how.broaden > 0 && `multiplied by an exponential window function (line broadening ${how.broaden} Hz)`, how.fill && "zero-filled", "Fourier transformed"].filter(Boolean) as string[];
    return [
      own && `The FID was ${list(steps)}.`,
      own || how.phase ? `The spectrum was phase-corrected${how.flat ? ", and a polynomial baseline was subtracted" : ""}.` : how.flat && "A polynomial baseline was subtracted from the spectrum.",
    ].filter(Boolean).join(" ");
  });
  const out: Sentence[] = [];
  for (const alone of unique(said).filter(Boolean)) {
    const of = mine.filter((_, i) => said[i] === alone);
    const text = of.length > 1 ? alone.replace(/\b(t)he (?=FID|spectrum)/gi, (_, t: string) => (t === "T" ? "Each " : "each ")) : alone;
    out.push({ text: of.length === mine.length ? text : `For ${list(unique(of.map((q) => `${q.name} (${nucleusText(q.n.nucleus)})`)))}, ${text.charAt(0).toLowerCase()}${text.slice(1)}` });
  }
  const refs = mine.map(({ n }) => referenced(n));
  const kinds = unique(refs.map((s) => s.text));
  if (kinds.length === 1) return [...out, refs[0]];
  // spectra that were set by different peaks: for each, which ones
  const each = kinds.map((text) => {
    const own = mine.filter((_, i) => refs[i].text === text);
    const nuclei = unique(own.map((q) => q.n.nucleus));
    const all = nuclei.every((k) => mine.every((q) => q.n.nucleus !== k || own.includes(q)));
    const which = all ? `${list(nuclei.map(nucleusText))} NMR spectra` : list(unique(own.map((q) => `${q.name} (${nucleusText(q.n.nucleus)})`)));
    return `${text.replace(/^.*? relative to (.*)\.$/, "relative to $1")} for ${which}`;
  });
  out.push({ text: `Chemical shifts are given ${each.join("; ")}.`, cites: unique(refs.flatMap((s) => s.cites ?? [])) });
  return out;
}

/** Settings from files hold a superscript minus one as characters; Word gets a real superscript. */
const raised = (text: string) => text.replaceAll("\u207b\u00b9", "^{\u22121}");

/** Infrared spectra, whichever way they were saved, come from one kind of instrument with settings of its own. */
function infrared(traces: Trace[]): Sentence[] {
  const out: Sentence[] = [];
  for (const name of unique(traces.map((t) => t.recorded?.instrument))) {
    const mine = traces.filter((t) => t.recorded?.instrument === name);
    const scans = unique(mine.map((t) => t.recorded?.scans ?? "[number of scans]"));
    const resolution = unique(mine.map((t) => t.recorded?.resolution ?? "[resolution] cm\u207b\u00b9"));
    const on = name ? `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}${name.includes("[") ? "" : " FTIR spectrometer"}` : "[instrument]";
    out.push({ text: `Infrared spectra were recorded on ${on}, as the average of ${scans.join(" or ")} scans at a resolution of ${raised(resolution.join(" or "))}.` });
  }
  if (out.length) out.push({ text: `Samples were measured ${GAPS.held}.` });
  return out;
}

/** The kinds that are measured in one go, and the name of the usual instrument. */
const GROUPS: { kinds: Kind[]; what: string; instrument: string }[] = [
  { kinds: ["absorption"], what: "absorption", instrument: "spectrophotometer" },
  { kinds: ["transmittance"], what: "transmittance", instrument: "spectrophotometer" },
  { kinds: ["reflectance"], what: "reflectance", instrument: "spectrophotometer" },
  { kinds: ["emission"], what: "emission", instrument: "fluorescence spectrometer" },
  { kinds: ["excitation"], what: "excitation", instrument: "fluorescence spectrometer" },
  { kinds: ["cd", "g"], what: "CD", instrument: "CD spectrometer" },
  { kinds: ["decay"], what: "", instrument: "" },
  { kinds: ["other"], what: "", instrument: "" },
];

const either = (values: (string | undefined)[]): string => {
  const v = unique(values.filter((q) => q !== undefined));
  const units = unique(v.map((q) => q.replace(/^[\d.]+ /, "")));
  // "300 or 600 nm/min", and "300 nm/min" when there is only one
  return v.length > 1 && units.length === 1 ? `${v.map((q) => q.split(" ")[0]).join(" or ")} ${units[0]}` : v.join(" or ");
};

/** Diffraction patterns, one sentence for each instrument and each way of scanning. */
function powders(traces: Trace[]): Sentence[] {
  const said = traces.map((t) => {
    const [r, x] = [t.recorded ?? {}, radiationOf(t)];
    const name = r.instrument;
    const by = x.guessed ? "[Cu K\u03b1] radiation" : radiationText(x).replace("\u03bb", "~{\u03bb}");
    const angles = t.xUnit === "2theta" ? ` from ${Number(t.x[0].toFixed(1))} to ${Number(t.x[t.x.length - 1].toFixed(1))}\u00b0 in 2~{\u03b8}` : "";
    const steps = [r.interval && `steps of ${r.interval}`, r.averaging && `${r.averaging} per step`].filter(Boolean);
    return `X-ray diffraction (XRD) patterns were recorded on ${name ? `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}${name.includes("[") || /diffractometer/i.test(name) ? "" : " diffractometer"}` : "[instrument]"} with ${by}${angles}${steps.length ? `, in ${steps.join(" and ")}` : ""}.`;
  });
  return said.length ? [...unique(said).map((text) => ({ text })), { text: "Samples were measured as [powders, or films dried on a holder]." }] : [];
}

/** Lamps that knock out the outermost electrons only. */
const LAMPS: [string, number][] = [["He I", 21.22], ["He II", 40.81]];

/** Photoelectron spectra, one sentence for each instrument and each kind of X-rays. */
function photoelectrons(traces: Trace[]): Sentence[] {
  const counted = traces.filter(isCounted);
  const out: Sentence[] = [];
  const keyOf = (t: Trace) => JSON.stringify([t.recorded?.instrument, t.photo?.guessed ? 0 : photonOf(t), t.photo?.mono]);
  for (const key of unique(counted.map(keyOf))) {
    const mine = counted.filter((t) => keyOf(t) === key);
    const { photo, recorded } = mine[0];
    const photon = photonOf(mine[0]);
    const lamp = LAMPS.find(([, e]) => Math.abs(e - photon) < 0.3)?.[0];
    const tube = photonName(photon);
    const by = photo?.guessed ? "[monochromatic Al K\u03b1] radiation (1486.6 eV)" : lamp ? `${lamp} light (${photon} eV)` : tube ? `${photo?.mono ? "monochromatic " : "[monochromatic] "}${tube} radiation (${photon} eV)` : `X-rays of ${photon} eV`;
    // surveys are scanned faster than the regions of single elements
    const [wide, narrow] = [mine.filter(isSurvey), mine.filter((t) => !isSurvey(t))];
    const each = (of: (t: Trace) => string | undefined): string => {
      const [a, b] = [wide, narrow].map((some) => either(some.map(of)));
      return a && b && a !== b ? `${a} for surveys and ${b} for single regions` : a || b;
    };
    const pass = each((t) => (t.photo?.pass ? `${Number(t.photo.pass.toPrecision(4))} eV` : undefined));
    const step = each((t) => t.recorded?.interval);
    const name = recorded?.instrument;
    out.push({ text: `${lamp ? "Ultraviolet photoelectron (UPS)" : "X-ray photoelectron (XPS)"} spectra were recorded on ${name ? `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}${name.includes("[") || /spectrometer/i.test(name) ? "" : " spectrometer"}` : "[instrument]"} with ${by}, at a pass energy of ${pass || "[pass energy] eV"}${step ? ` and in steps of ${step}` : ""}.` });
  }
  // where the page moved the energies itself, it says so with the other steps
  const asRead = counted.filter((t) => !t.prep?.charge || t.prep.charge.at === t.prep.charge.to);
  if (asRead.length) out.push({ text: `Binding energies${asRead.length < counted.length ? ` of ${list(unique(asRead.map((t) => t.name)))}` : ""} were referenced to ${asRead.every((t) => LAMPS.some(([, e]) => Math.abs(e - photonOf(t)) < 0.3)) ? "[the Fermi edge of a metal]" : "[C 1s at 284.8 eV]"}.` });
  if (counted.some((t) => t.photo?.flood)) out.push({ text: "A low-energy electron flood gun was used for charge neutralisation." });
  if (counted.length) out.push({ text: "Samples were mounted on [conductive tape, foil or the holder] and measured at [pressure] mbar." });
  if (traces.some((t) => t.photo?.part)) out.push({ text: "Fitted curves were taken from the file, as calculated with [program]." });
  return out;
}

function recording(traces: Trace[], typed: Typed): Sentence[] {
  const out: Sentence[] = [];
  if (traces.some((t) => t.recorded?.simulated)) out.push({ text: `${traces.every((t) => t.recorded?.simulated) ? "The data are" : "Some of the data are"} simulated examples that come with Quantaplot.` });
  const all = traces.filter((t) => !t.recorded?.simulated && !t.taken);
  const real = all.filter((t) => !isInfrared(t) && t.xUnit !== "raman" && t.xUnit !== "name" && t.kind !== "edx" && !isPhoto(t) && t.kind !== "xrd" && t.kind !== "nmr" && t.kind !== "chrom" && t.xUnit !== "V" && !isThermal(t.kind) && !isSizing(t.kind) && !isSorption(t.kind) && !isImpedance(t.kind) && !isBattery(t));
  const runs: { what: string[]; how: string; name?: string; instrument: string; rest: string }[] = [];
  for (const [g, curve] of GROUPS.flatMap((q) => [[q, false], [q, true]] as const)) {
    const mine = real.filter((t) => g.kinds.includes(t.kind) && isCurve(t) === curve);
    for (const name of unique(mine.map((t) => t.recorded?.instrument))) {
      const these = mine.filter((t) => t.recorded?.instrument === name);
      const r = these.map((t): Recorded => t.recorded ?? {});
      const of = (k: "scan" | "interval" | "averaging" | "bandwidth" | "response") => either(r.map((q) => q[k]));
      const settings = [
        of("bandwidth") && `a bandwidth of ${of("bandwidth")}`,
        of("response") && `a response time of ${of("response")}`,
        of("interval") && `a data interval of ${of("interval")}`,
        of("averaging") && `an averaging time of ${of("averaging")}`,
        r.every((q) => q.baseline) && "baseline correction by the instrument",
      ].filter(Boolean) as string[];
      let rest = of("scan") && ` at ${of("scan")}`;
      if (settings.length) rest += `, with ${list(settings)}`;
      const slits = `slits of ${either(r.map((q) => q.slits)) || "[slit widths]"}`;
      if (g.kinds[0] === "emission") rest += `, with excitation at ${wavelengthOf(these, GAPS.excitation, typed)} and ${slits}`;
      if (g.kinds[0] === "excitation") rest += `, with detection at ${wavelengthOf(these, GAPS.detection, typed)} and ${slits}`;
      if (g.kinds[0] === "decay") rest += `, with excitation at ${wavelengthOf(these, GAPS.pulse, typed)} and detection at ${GAPS.detection} nm`;
      if (curve) {
        // light that is followed over time is that of one wavelength
        const { text, many } = followed(these);
        runs.push({ what: [text], how: `${many ? "were" : "was"} recorded${g.what && " at [wavelength] nm"}`, name, instrument: g.instrument, rest });
        continue;
      }
      const [what, how] = g.kinds[0] === "decay" ? ["photoluminescence decays", "were recorded by [time-correlated single-photon counting]"] : [g.what, "spectra were recorded"];
      // a CD spectrometer records absorption in the same scan, which is one sentence and not two
      const same = name && what && runs.find((q) => q.name === name && q.rest === rest && q.how === how);
      if (same) Object.assign(same, { what: [...same.what, what], instrument: g.instrument });
      else runs.push({ what: [what], how, name, instrument: g.instrument, rest });
    }
  }
  for (const { what, how, name, instrument, rest } of runs) {
    const on = name ? `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}${name.includes("[") ? "" : ` ${instrument}`}`.trim() : "[instrument]";
    out.push({ text: `${capital(`${list(what)} ${how}`.trim())} on ${on}${rest}.` });
  }
  if (real.some((t) => t.kind === "irf")) out.push({ text: `The ${KIND.irf} was recorded with [a scattering sample].` });
  for (const name of unique(all.filter((t) => t.kind === "edx").map((t) => t.recorded?.instrument))) {
    const volts = unique(all.filter((t) => t.kind === "edx" && t.recorded?.instrument === name).map((t) => t.recorded?.voltage ?? "[voltage] kV"));
    out.push({ text: `Energy-dispersive X-ray (EDX) spectra were recorded on ${name ? `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}` : "[instrument and detector]"} at ${volts.join(" or ")}.` });
  }
  out.push(...photoelectrons(all.filter((t) => isPhoto(t) && !t.calculated)));
  out.push(...powders(all.filter((t) => t.kind === "xrd" && !t.calculated)));
  out.push(...chromatography(all.filter((t) => t.kind === "chrom")));
  out.push(...electric(all.filter((t) => t.kind === "cv" || t.kind === "iv"), typed));
  out.push(...alternating(all.filter((t) => isImpedance(t.kind)), typed));
  out.push(...cycled(all.filter(isBattery)));
  out.push(...thermally(all.filter((t) => isThermal(t.kind))));
  out.push(...scattered(all.filter((t) => isSizing(t.kind))));
  out.push(...takenUp(all.filter((t) => isSorption(t.kind))));
  out.push(...resonance(all.filter((t) => t.nmr)), ...planeRecorded(all.filter((t) => t.plane || t.dosy), GAPS.medium));
  const bare = real.filter((t) => isCurve(t) && t.kind === "other").length;
  const paths = unique(real.filter((t) => !isCurve(t) || t.kind !== "other").map((t) => typed.paths.get(t)));
  if (real.length > bare) out.push({ text: `Samples were measured in ${GAPS.medium} at [temperature], in cells with a path length of ${paths.length === 1 && paths[0] ? `${figure(paths[0])} cm` : "[path length]"}.` });
  if (bare) out.push({ text: "[Say how the samples were held, and at which temperature.]" });
  for (const name of unique(all.filter((t) => t.xUnit === "raman").map((t) => t.recorded?.instrument))) {
    out.push({ text: `Raman spectra were recorded on ${name ? `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}` : "[instrument]"} with a laser at [laser wavelength] nm and [laser power] at the sample, as the mean of [number] accumulations of [time] each. Samples were measured as [powders, films or solutions].` });
  }
  return [...out, ...infrared(all.filter(isInfrared)), ...unique(traces.flatMap((t) => t.taken ?? [])).map((text) => ({ text: italicNote(text) }))];
}

export interface Methods {
  /** The same as below in single sentences, by paragraph. */
  lines: { results: Line[][]; methods: Line[][] };
  /** The tables that stand under the results, in the order of their numbers. */
  tables: Table[];
  /** One line for each measurement that was added. */
  results: string[];
  /** Paragraphs, with the numbers of the sources as superscripts. */
  methods: string[];
  sources: Source[];
}

/** What was done to the traces of one panel for the figure. */
function treated(s: Shown): Sentence[] {
  const treatment: Sentence[] = [];
  if (!s.own && s.traces.length) {
    if (s.unit !== "nm" && isPhoton(s.unit) && s.traces.some((t) => t.xUnit === "nm")) treatment.push({ text: `Wavelengths were converted to ${s.unit === "eV" ? `photon energies with ${italics("E = hc/\u03bb")}` : "wavenumbers"}.` });
    const others = s.powder && s.traces.filter((t) => !t.calculated && Math.abs(radiationOf(t).first / s.powder!.wavelength - 1) > 1e-4);
    if (others?.length && s.unit === "2theta") treatment.push({ text: `Angles of patterns recorded with other X-ray wavelengths were converted to those for a wavelength of ${s.powder!.wavelength.toFixed(4)} \u00c5.` });
    if (s.unit === "q") treatment.push({ text: `Angles were converted to scattering vectors with ${italics("q = 4\u03c0 sin \u03b8/\u03bb")}.` });
    if (s.rescaled) treatment.push({ text: `Emission intensities were multiplied by ${italics(s.unit === "eV" ? "\u03bb^{2}/hc" : "\u03bb^{2}")}, so that the area of a band stays the same on the new axis (Jacobian conversion).`, cites: [CITE.mooney] });
    if (s.converted) treatment.push({ text: s.converted === "absorption" ? `Transmittance was converted to absorbance, ${italics("A = \u2212log_{10}T")}.` : `Absorbance was converted to transmittance, ${italics("T = 10^{\u2212A}")}.` });
    if (s.flat && s.powder) treatment.push({ text: `A smooth background was subtracted from ${s.traces.length > 1 ? "each" : "the"} pattern.` });
    else if (s.flat) treatment.push({ text: `A rubber-band baseline was subtracted from ${s.traces.length > 1 ? "each" : "the"} absorbance spectrum.` });
    // how they were normalised stands in the caption
  }
  return treatment;
}

/** The same for every panel. What was done in only some of them says which. */
function treatments(shown: Shown[]): Sentence[] {
  const panels = shown.filter((s) => s.traces.length);
  const lone = shown.filter((s, i) => !s.inset || !i).length === 1;
  const name = (s: Shown, i: number) => (s.inset ? `the inset${lone ? "" : ` of (${s.letter ?? i + 1})`}` : lone ? "the main plot" : `(${s.letter ?? i + 1})`);
  const out = new Map<string, { sentence: Sentence; of: string[] }>();
  panels.forEach((s, i) => {
    for (const sentence of treated(s)) {
      const had = out.get(sentence.text);
      if (had) had.of.push(name(s, i));
      else out.set(sentence.text, { sentence, of: [name(s, i)] });
    }
  });
  return [...out.values()].map(({ sentence, of }) => (of.length === panels.length ? sentence : { ...sentence, text: `In ${list(of)}, ${sentence.text.charAt(0).toLowerCase()}${sentence.text.slice(1)}` }));
}

/** `used` holds every trace behind the figure and the measurements, and `pictures` says how micrographs were taken. */
export function methods(shown: Shown | Shown[], used: Trace[], measured: Written[], version: string, pictures: Sentence[] = []): Methods {
  const treatment = treatments([shown].flat());
  const first = resolved(used);
  const shifts = [...first, ...planeTreated(used.filter((t) => t.plane || t.dosy)).filter((s) => !first.some((f) => f.text === s.text))];
  // how the shifts were set is told above, for all nuclei together
  const told = [...shifts.map((s) => s.text), ...used.flatMap((t) => (t.nmr ? [referenced(t.nmr).text] : []))];
  const how: Sentence[] = [shown].flat().some((s) => banded(s)?.clear.some((b) => b.shoulder)) ? [SHOULDER_PLACED] : [];
  for (const m of measured.flatMap((w) => w.method)) if (!told.includes(m.text) && !how.some((h) => h.text === m.text)) how.push(m);

  const sources: Source[] = [];
  const write = (sentences: Sentence[]) =>
    sentences
      .map(({ text, cites = [] }) => {
        const n = cites.map((c) => {
          if (!sources.some((q) => q.url === c.url)) sources.push(c);
          return sources.findIndex((q) => q.url === c.url) + 1;
        });
        return n.length ? `${text}^{${n.sort((a, b) => a - b).join(",")}}` : text;
      })
      .join(" ");
  const program: Sentence = { text: `${measured.length ? "Figures were drawn and values measured" : "Figures were drawn"} with Quantaplot ${version} (https://finnpurcellmilton.github.io/quantaplot/).` };
  // the equation that was chosen here takes the place of the one of the instrument
  const recorded = recording(used, typedFor(measured)).filter((s) => !s.text.startsWith(ZETA) || !how.some((h) => h.text.startsWith(ZETA)));
  const said = [recorded, pictures, [...preparation(used), ...shifts, ...treatment, ...how, program]].filter((p) => p.length);
  const tables: Table[] = [];
  const results = measured.map((w) => [doubted(w.table ? w.result.replace("[number]", String(tables.push(w.table))) : w.result, unique([...(w.doubts ?? []), ...otherwise(w, measured)]))]);
  // one of them is told by its sentence, and several are easier to find in a table
  const single = measured.flatMap((w) => (w.values?.length ? [w.values] : []));
  if (single.length > 1) results.push([{ text: `The measured values are listed in Table ${tables.push({ title: "Measured values.", head: ["Sample", "Quantity", "Value"], rows: single.flat().map(([of, name, value]) => [of, italicName(name), italicNote(value)]) })}.` }]);
  return {
    lines: { results, methods: said },
    tables,
    results: results.map((p) => p.map((l) => l.text).join(" ")),
    methods: said.map(write),
    sources,
  };
}
