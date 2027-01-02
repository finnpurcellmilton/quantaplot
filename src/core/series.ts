import { findBands } from "./bands";
import { absorbance, treated } from "./infrared";
import { list as joined, scaledTitle } from "./labels";
import { flatTop } from "./peak";
import { MEASURED } from "./samples";
import { toUnit, usable, valueAt, type Points } from "./process";
import type { Spectrum, XUnit } from "./types";
import { convertX, isInfrared, isPhoton } from "./units";
import { areMany, atStart, sideOf } from "./owned";
import { areaOf } from "./adsorbed";
import { isWeight, meanOf, sizePeaks } from "./sizing";
import { figure, mainFeature, peakRows, strongestAtEnd, type Row } from "./working";
import { emitted } from "./yield";

/* A series of spectra: one number from each, and what was changed from one to the next. */

type Trace = Pick<Spectrum, "name" | "x" | "y" | "xUnit" | "yUnit" | "kind" | "sizing" | "gas" | "recorded" | "down">;

/** What to take from each spectrum. */
export type Take = "at" | "top" | "area" | "place" | "peak" | "tall" | "mean" | "pdi" | "main" | "zeta" | "bet" | "volume";
/** Numbers that a measurement of particles or an isotherm has: the Z-average, the polydispersity index, the largest peak and the zeta potential, or the surface area and the volume of the pores. */
export const FROM_PARTICLES: ReadonlySet<Take> = new Set(["mean", "pdi", "main", "zeta", "bet", "volume"]);

export interface Taking {
  take: Take;
  /** Where, in the unit of `axis`. */
  at?: number;
  /** Take the mean of the readings this far to either side. */
  around?: number;
  /** A second place, whose reading is taken off or divided by. */
  second?: { at: number; how: "minus" | "over"; called?: string };
  /** The name of a peak of a chromatogram. */
  called?: string;
  range?: [number, number];
  /** For an area: take off a straight line between its ends. */
  background?: boolean;
}

/** The unit in which places in these traces are given. */
export const axis = (t: Trace): XUnit => (isInfrared(t) ? "cm-1" : isPhoton(t.xUnit) ? "nm" : t.xUnit);
export const axisName = (u: XUnit): string => (u === "nm" ? "nm" : u === "cm-1" || u === "raman" ? "cm^{\u22121}" : u === "min" || u === "mins" ? "min" : u === "C" ? "\u00b0C" : u === "K" ? "K" : u === "size" ? "nm" : u === "lag" ? "\u03bcs" : u === "mV" ? "mV" : u === "kPa" ? "kPa" : u === "Hz" ? "Hz" : u === "ohm" ? "\u03a9" : u === "BE" ? "eV" : u === "h" ? "h" : "");

/** Light that came through a solution, turned into absorbance, which follows the amount. */
const absorbed = (t: Trace): Trace => (t.kind === "transmittance" && !isInfrared(t) ? { ...t, y: absorbance(t), kind: "absorption" } : t);

/** The readings that numbers are taken from. */
const readings = (t: Trace): Points => (isInfrared(t) ? treated(t, "absorbance", false) : toUnit(absorbed(t), axis(t)));

/** The tops in a spectrum, which stay known as long as its readings do. To find them takes a while. */
function topsIn(t: Trace): Row[] {
  const last = known.get(t.y);
  if (last?.kind === t.kind && last.xUnit === t.xUnit) return last.rows;
  const rows = peakRows(absorbed(t), false).filter((r) => r.feature.type !== "shoulder");
  known.set(t.y, { kind: t.kind, xUnit: t.xUnit, rows });
  return rows;
}
const known = new WeakMap<Float64Array, Pick<Trace, "kind" | "xUnit"> & { rows: Row[] }>();

/** Where the bands of a trace are, and the one that most people would want. Shoulders are left out. */
function bandsOf(t: Trace, [lo, hi]: [number, number] = [-Infinity, Infinity]): { all: number[]; main: number | undefined } {
  const inside = (x: number) => x >= lo && x <= hi;
  if (isInfrared(t)) {
    const bands = findBands(t).filter((b) => inside(b.x) && !b.stray);
    return { all: bands.map((b) => b.x), main: bands.reduce<(typeof bands)[0] | undefined>((a, b) => (a && a.height >= b.height ? a : b), undefined)?.x };
  }
  const rows = topsIn(t).filter((r) => inside(r.own.x));
  return { all: rows.map((r) => r.own.x), main: mainFeature(absorbed(t), rows)?.own.x };
}

/** What to say of spectra that are there more than once, as when a file was opened again. A copy is no repeat, but it counts as one. */
export function hereTwice(list: Pick<Trace, "name" | "x" | "y">[]): string | undefined {
  const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.prototype.every.call(a, (v: number, i: number) => v === b[i]);
  const copies = list.flatMap((t, i) => {
    const first = list.slice(0, i).find((o) => same(o.y, t.y) && same(o.x, t.x));
    return first ? [first.name === t.name ? `${t.name} is there twice, with the same readings` : `${t.name} holds the same readings as ${first.name}`] : [];
  });
  if (!copies.length) return undefined;
  return `${joined(copies.length > 3 ? [...copies.slice(0, 2), `${copies.length - 2} more are copies too`] : copies)}. A copy counts as a repeat here, though nobody measured again. Untick or remove it, unless you want that.`;
}

/** What to say where the strongest band of some spectra isn't all in them, so that the place of another band stands for it. */
export function notAllThere(list: Trace[], { take, range }: Taking): string | undefined {
  if (take !== "place" || range) return undefined;
  const cut = list.flatMap((t) => strongestAtEnd(t, t.name));
  if (cut.length <= 2) return cut.join(" ") || undefined;
  return `${cut.length} of these spectra are highest where they begin or end. That is scattered light, or a strongest band that isn\u2019t all there, and the place of another band was taken for them. Measure over a wider range, or type a range around the band you want.`;
}

function meanNear(p: Points, at: number, around: number): number {
  if (!(around > 0)) return valueAt(p, at);
  let [sum, n] = [0, 0];
  for (let i = 0; i < p.x.length; i++) if (Math.abs(p.x[i] - at) <= around && Number.isFinite(p.y[i])) [sum, n] = [sum + p.y[i], n + 1];
  return n ? sum / n : valueAt(p, at);
}

/** One reading further than this from an end is still at the end. */
const NEARLY = 1.5;
const reach = (p: Points): [number, number] => [p.x[0], p.x[p.x.length - 1]];
const stepIn = (p: Points) => (p.x[p.x.length - 1] - p.x[0]) / Math.max(1, p.x.length - 1);

/**
 * The range to take areas over, so that they can be compared: what was asked for, as far as any of these spectra reach,
 * or else the part that all of them cover. Undefined where all of them end at the same places.
 */
export function areaRange(list: Trace[], range?: [number, number]): [number, number] | undefined {
  const all = list.map(readings).filter((p) => p.x.length > 1);
  if (!all.length) return range;
  const ends = all.map(reach);
  const most: [number, number] = [Math.min(...ends.map((e) => e[0])), Math.max(...ends.map((e) => e[1]))];
  if (range) return [Math.max(range[0], most[0]), Math.min(range[1], most[1])];
  const least: [number, number] = [Math.max(...ends.map((e) => e[0])), Math.min(...ends.map((e) => e[1]))];
  const near = NEARLY * Math.max(...all.map(stepIn));
  return least[0] - most[0] < near && most[1] - least[1] < near ? undefined : least;
}

/** Is the top of this spectrum missing, where the number is taken from it? */
export function cutIn(t: Trace, o: Taking): boolean {
  if (t.kind !== "emission" && t.kind !== "excitation") return false;
  const top = flatTop(t);
  if (!top) return false;
  if (o.take !== "at") return o.take === "area" || o.take === "top" || o.take === "place";
  const [a, b] = top.map((v) => (isPhoton(t.xUnit) ? convertX(v, t.xUnit, "nm") : v)).sort((p, q) => p - q);
  return [o.at, o.second?.at].some((v) => v !== undefined && v >= a && v <= b);
}

/** The number taken from one spectrum, or NaN where it has none. */
export function takeFrom(t: Trace, o: Taking): number {
  if (o.take === "mean" || o.take === "pdi") return t.sizing?.[o.take] ?? NaN;
  if (o.take === "main") return sizePeaks(t)[0]?.mean ?? NaN;
  if (o.take === "zeta") return t.sizing?.zeta ?? meanOf(t).mean;
  if (o.take === "bet" || o.take === "volume") {
    const a = areaOf(t);
    return typeof a === "string" ? NaN : o.take === "bet" ? a.fit.area : (a.pores?.volume ?? NaN);
  }
  const p = readings(t);
  if (o.take === "at") {
    if (o.at === undefined) return NaN;
    const v = meanNear(p, o.at, o.around ?? 0);
    if (!o.second) return v;
    const w = meanNear(p, o.second.at, o.around ?? 0);
    return o.second.how === "minus" ? v - w : v / w;
  }
  // already in the unit of the axis, so nothing is left to convert
  if (o.take === "area") {
    const near = NEARLY * stepIn(p);
    const [a, b] = reach(p);
    // an area over less than the others would only look smaller
    if (o.range && (a > o.range[0] + near || b < o.range[1] - near)) return NaN;
    return emitted({ ...p, xUnit: "nm", kind: t.kind }, o.range, o.background ?? false).area;
  }
  if (o.take === "place") return bandsOf(t, o.range).main ?? NaN;
  const [lo, hi] = o.range ?? [-Infinity, Infinity];
  let top = NaN;
  for (let i = 0; i < p.x.length; i++) if (p.x[i] >= lo && p.x[i] <= hi && !(p.y[i] <= top) && Number.isFinite(p.y[i])) top = p.y[i];
  return top;
}

/** The band where these spectra differ most, which is where to read them until the user says otherwise. */
export function whereTheyDiffer(list: Trace[]): number | undefined {
  // isotherms have no bands, and rise to the highest pressure that all of them reach
  if (list.length && list.every((t) => t.kind === "iso")) return Number((0.995 * Math.min(...list.map((t) => t.x[t.x.length - 1]))).toPrecision(2));
  const all = list.map((t) => ({ t, p: readings(usable(t as Spectrum).trace) }));
  let best: { at: number; by: number } | undefined;
  for (const { t } of all) {
    for (const at of bandsOf(t).all) {
      const values = all.map(({ p }) => valueAt(p, at)).filter(Number.isFinite);
      if (values.length < Math.max(2, 0.6 * all.length)) continue;
      const by = Math.max(...values) - Math.min(...values);
      if (!best || by > best.by * 1.02) best = { at, by };
    }
  }
  if (!best) return undefined;
  return Number(best.at.toFixed(list.every((t) => axis(t) === "nm") ? 0 : 1));
}

/** Bands below this share of the strongest don't count, because noise moves their tops. */
const FAINT = 0.2;

/** From where to where the band at this place moves through a set of spectra, if that is far enough to change what is read here by 5% or more. */
export function wanders(list: Trace[], at: number): [number, number] | null {
  const nearest = (rows: Row[]) => rows.reduce<Row | undefined>((a, b) => (a && Math.abs(a.own.x - at) <= Math.abs(b.own.x - at) ? a : b), undefined);
  const all = list.flatMap((t) => {
    const top = isPhoton(t.xUnit) && !isInfrared(t) ? nearest(topsIn(t)) : undefined;
    return top ? [{ top, p: readings(t) }] : [];
  });
  const first = nearest(all.map((q) => q.top))?.own;
  const wide = first?.fwhm ?? 40;
  if (!first || Math.abs(first.x - at) > wide / 2) return null;
  const away = (q: (typeof all)[0]) => Math.abs(q.top.own.x - first.x);
  let [from, to] = [first.x, first.x];
  // outwards in steps that are no wider than the band, so that it isn't taken for another one
  const mine = [...all].sort((a, b) => away(a) - away(b)).flatMap(({ top: { own }, p }) => {
    if (own.x < from - wide || own.x > to + wide) return [];
    [from, to] = [Math.min(from, own.x), Math.max(to, own.x)];
    return [{ x: own.x, top: meanNear(p, own.x, wide / 10), here: meanNear(p, at, wide / 10) }];
  });
  const least = FAINT * Math.max(...mine.map((q) => q.top));
  const seen = mine.filter((q) => q.top > least);
  const [places, shares] = [seen.map((q) => q.x), seen.map((q) => q.here / q.top)];
  const ends: [number, number] = [Math.min(...places), Math.max(...places)];
  return ends[1] - ends[0] > 5 && Math.min(...shares) < 0.95 * Math.max(...shares) ? ends : null;
}

/** What an axis or a report calls the number, and what kind of number it is. */
export interface Taken {
  /** For the vertical axis. */
  label: string;
  /** In a sentence: "the absorbance at 520 nm". */
  words: string;
  /** Goes up in proportion to the amount, as in the Beer-Lambert law. */
  absorbance?: boolean;
  /** Light that is given off, which a quencher lowers. */
  light?: boolean;
  /** Can start anywhere, so the axis needn't start at zero. */
  place?: boolean;
  /** Belongs to one substance and not to the whole sample. */
  peak?: boolean;
  /** Can be above or below zero, and where it is zero has a name. */
  zeta?: boolean;
}

export function describeTaking(list: Trace[], o: Taking): Taken {
  const t = list[0];
  if (!t) return { label: "", words: "the values" };
  if (o.take === "peak" || o.take === "tall") {
    const what = o.take === "peak" ? "area" : "height";
    const of = (at: number | undefined, called?: string) => (called ? `${what} of ${called}` : `${what} of the peak at ${at?.toFixed(2) ?? "?"} min`);
    const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
    const unit = t.yUnit && ` (${t.yUnit}${o.take === "peak" ? "\u00b7s" : ""})`;
    if (o.second) return { label: `${capital(of(o.at, o.called))} / ${of(o.second.at, o.second.called)}`, words: `the ${of(o.at, o.called)} divided by the ${of(o.second.at, o.second.called)}`, peak: true };
    return { label: `${capital(of(o.at, o.called))}${unit}`, words: `the ${of(o.at, o.called)}`, peak: true };
  }
  if (o.take === "mean") return { label: "Z-average diameter (nm)", words: "the Z-average diameter", place: true };
  if (o.take === "pdi") return { label: "Polydispersity index", words: "the polydispersity index" };
  if (o.take === "main") return { label: `Diameter of the main peak${isWeight(t.yUnit) ? ` by ${t.yUnit}` : ""} (nm)`, words: `the diameter of the main peak${isWeight(t.yUnit) ? ` by ${t.yUnit}` : ""}`, place: true };
  if (o.take === "zeta") return { label: "Zeta potential (mV)", words: "the zeta potential", place: true, zeta: true };
  if (o.take === "bet") return { label: "BET surface area (m^{2} g^{\u22121})", words: "the BET surface area" };
  if (o.take === "volume") return { label: "Pore volume (cm^{3} g^{\u22121})", words: "the total pore volume" };
  if (t.kind === "iso") return { label: `Uptake at ${t.xUnit === "p/p0" ? `p/p_{0} = ${o.at ?? "?"}` : `${o.at ?? "?"} kPa`} (cm^{3}(STP) g^{\u22121})`, words: `the uptake at ${t.xUnit === "p/p0" ? `p/p_{0} = ${o.at ?? "?"}` : `${o.at ?? "?"} kPa`}` };
  const u = axisName(axis(t));
  const unit = u ? ` ${u}` : "";
  const kind = isInfrared(t) && t.kind !== "other" ? "absorption" : t.kind === "transmittance" ? "absorption" : t.kind;
  // an absorption coefficient is called by its own title, and no rule for an absorbance holds for it
  const scaled = scaledTitle(t);
  const what = scaled ?? { absorption: "absorbance", emission: "emission", excitation: "excitation", cd: "CD", g: "g-factor", reflectance: "reflectance", ht: "detector voltage" }[kind as string] ?? "signal";
  const capital = scaled ?? `${what.charAt(0).toUpperCase()}${what.slice(1)}`;
  const flags = { absorbance: kind === "absorption" && !scaled && !(o.take === "at" && o.second?.how === "over"), light: kind === "emission" || kind === "excitation" };
  const own = scaled ? "" : kind === "chrom" ? t.yUnit && ` (${t.yUnit})` : { cd: " (mdeg)", emission: " (a.u.)", excitation: " (a.u.)" }[kind as string] ?? "";
  const n = (v: number | undefined) => (v === undefined ? "?" : String(Number(v.toFixed(2))));
  const near = o.around ? `, as the mean of the readings within ${n(o.around)}${unit}` : "";
  const range = o.range ? ` from ${n(o.range[0])} to ${n(o.range[1])}${unit}` : "";
  if (o.take === "place") return { label: `Position of the band${u ? ` (${u})` : ""}`, words: `the position of the ${kind === "absorption" || kind === "emission" ? `${kind} ` : ""}band${range}`, place: true };
  if (o.take === "area") return { ...flags, absorbance: false, label: `${kind === "emission" ? "Integrated emission" : `Area of the ${what}`} (a.u.)`, words: `the ${kind === "emission" ? "integrated emission" : `area of the ${what}`}${range}${o.background ? ", above a linear baseline" : ""}` };
  if (o.take === "top") return { ...flags, label: `Maximum ${what}${own}`, words: `the maximum ${what}${range}` };
  if (!o.second) return { ...flags, label: `${capital} at ${n(o.at)}${unit}${own}`, words: `the ${what} at ${n(o.at)}${unit}${near}` };
  if (o.second.how === "minus") return { ...flags, label: `${capital}, ${n(o.at)} \u2212 ${n(o.second.at)}${unit}${own}`, words: `the ${what} at ${n(o.at)}${unit} minus that at ${n(o.second.at)}${unit}${near}` };
  return { label: `${capital} ratio, ${n(o.at)} / ${n(o.second.at)}${unit}`, words: `the ${what} at ${n(o.at)}${unit} divided by that at ${n(o.second.at)}${unit}${near}`, place: true };
}

/**
 * Name the samples that aren't in the fit, with their values, so that a reader can judge whether they should be.
 * For the points of a table, `which` says where they lie, such as "above 150 mM".
 */
export function leftOut(list: { name: string; y: number }[], which?: string, unit = ""): string {
  const n = list.length;
  const some = list.slice(0, n > 6 ? 5 : 6).map((q) => `${q.name} (${Number.isFinite(q.y) ? `${figure(q.y)}${unit && unit !== "a.u." ? (unit === "%" ? "%" : ` ${unit}`) : ""}` : "nothing to read there"})`);
  const names = joined(n > 6 ? [...some, `${n - 5} more`] : some);
  const were = `${n > 1 ? "were" : "was"} excluded from the fit`;
  return which === undefined ? `${names} ${were}.` : `The ${n > 1 ? `${n} points` : "point"} ${which} ${were}${n > 6 ? "" : `: ${names}`}.`;
}

/**
 * From which traces the points of a series were taken, of how many repeats each is the mean, and what was left out: for
 * the methods, once the points are a trace of their own.
 */
export function howTaken({ words }: Pick<Taken, "words">, names: string[], left = "", repeats: number[] = []): string {
  const n = names.length;
  const [least, most] = [Math.min(...repeats), Math.max(...repeats)];
  const means = most > 1 ? `Points are means of ${least < most ? `${least} to ` : ""}${most} repeats, with their standard deviation. ` : "";
  return `${atStart(words)} ${areMany(words) ? "were" : "was"} taken from ${n > 6 ? `${n} traces, ${names[0]} to ${names[n - 1]}` : joined(names)}. ${means}${left.replace(" from the fit", "")}`.trim();
}

/* ---------- what was changed ---------- */

export type What = "concentration" | "time" | "ph" | "temperature" | "other";

const MOLAR = ["M", "mM", "\u03bcM", "nM", "pM"];
/** By weight. In water, 1 ppm is 1 mg/L. */
const WEIGHED = ["g/L", "mg/mL", "\u03bcg/mL", "mg/L", "\u03bcg/L", "ppm", "ppb"];

export const UNITS: Record<What, string[]> = {
  concentration: [...MOLAR, ...WEIGHED, "%", "equivalents"],
  time: ["s", "min", "h", "days", "weeks", "ms", "\u03bcs", "ns", "ps"],
  ph: [""],
  temperature: ["\u00b0C", "K"],
  other: [""],
};

/** How many M, g/L or seconds one of these is. Units that don't convert are left out. */
export const SCALE: Record<string, number> = { M: 1, mM: 1e-3, "\u03bcM": 1e-6, nM: 1e-9, pM: 1e-12, s: 1, min: 60, h: 3600, days: 86400, weeks: 604800, ms: 1e-3, "\u03bcs": 1e-6, ns: 1e-9, ps: 1e-12, "g/L": 1, "mg/mL": 1, "\u03bcg/mL": 1e-3, "mg/L": 1e-3, "\u03bcg/L": 1e-6, ppm: 1e-3, ppb: 1e-6 };
export const isMolar = (unit: string): boolean => MOLAR.includes(unit);

/* ---------- units as people write them ---------- */

/** Raised numbers as "^-3", one kind of dash and one kind of micro. */
const simple = (s: string): string => s.replace(/[\u207a\u207b\u2070\u00b9\u00b2\u00b3\u2074-\u2079]+/g, "^$&").normalize("NFKC").replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\u03bc/g, "u").replace(/[{}]/g, "");

/** Powers of ten of the letters before a unit. */
const PREFIX: Record<string, number> = { "": 0, d: -1, c: -2, m: -3, u: -6, n: -9, p: -12 };
/** An amount in a volume: "mol dm-3", "mmol/L", "mg mL-1", "moles per litre". */
const PER_VOLUME = /^([munp]?)(mol(?:es?|s)?|g(?:rams?)?)(?: ?per |[ /-])?(?:([mucd]?)(?:l|lit(?:re|er)s?)(?:-?1)?|([mcd]?)m-?3)$/i;

const WRITTEN: [RegExp, What, string][] = [
  [/^((wt|w|vol|v|mol)(\/(wt|w|vol|v))? ?)?%( ?\(?(wt|w|vol|v)(\/(wt|w|vol|v))?\)?)?$|^percent$/i, "concentration", "%"],
  [/^ppm$/i, "concentration", "ppm"],
  [/^ppb$/i, "concentration", "ppb"],
  [/^(eq|equiv|equivalents?)$/i, "concentration", "equivalents"],
  [/^(s|secs?|seconds?)$/i, "time", "s"],
  [/^m$|^(mins?|minutes?|MINS?|MINUTES?|Mins?|Minutes?)$/, "time", "min"],
  [/^(h|hrs?|hours?)$/i, "time", "h"],
  [/^(d|days?)$/i, "time", "days"],
  [/^(wks?|weeks?)$/i, "time", "weeks"],
  [/^m(s|secs?|seconds?)$/, "time", "ms"],
  [/^u(s|secs?|seconds?)$/, "time", "\u03bcs"],
  [/^n(s|secs?|seconds?)$/, "time", "ns"],
  [/^p(s|secs?|seconds?)$/, "time", "ps"],
  [/^((\u00b0|o|deg(rees?)?)? ?C|((\u00b0|deg(rees?)?) ?)?[Cc]elsius)$/, "temperature", "\u00b0C"],
  [/^(K|[Kk]elvins?)$/, "temperature", "K"],
];

interface Unit {
  what: What;
  unit: string;
}

/** The unit that this text is. Nothing else may stand in it, so "?mol/L" is none. */
function unitIn(text: string): Unit | undefined {
  const t = simple(text)
    .replace(/(micro|milli|nano|pico)[ -]?(?=mol|g|l|s)/gi, (p) => (/^micro/i.test(p) ? "u" : p[0].toLowerCase()))
    .replace(/\^|\((?=-?\d\))|(?<=\d)\)/g, "")
    .replace(/[\s_.*\u00b7\u22c5\u2219\u2022]+/g, " ")
    .replace(/ ?([/-]) ?/g, "$1")
    .trim();
  const molar = /^([munp]?)(?:M|molar|Molar|MOLAR)$/.exec(t);
  if (molar) return { what: "concentration", unit: MOLAR[PREFIX[molar[1]] / -3] };
  const v = PER_VOLUME.exec(t);
  if (!v) return WRITTEN.flatMap(([q, what, unit]) => (q.test(t) ? [{ what, unit }] : []))[0];
  // a cubic metre is a thousand litres
  const volume = v[4] === undefined ? PREFIX[v[3].toLowerCase()] : 3 + 3 * PREFIX[v[4].toLowerCase()];
  const power = PREFIX[v[1].toLowerCase()] - volume;
  const small = volume === -3;
  const unit = /^mol/i.test(v[2]) ? MOLAR[power / -3] : power === 0 ? (small ? "mg/mL" : "g/L") : power === -3 ? (small ? "\u03bcg/mL" : "mg/L") : power === -6 ? "\u03bcg/L" : undefined;
  return unit ? { what: "concentration", unit } : undefined;
}

/** The same with a power of ten before it, as in "10^-4 M", where each number counts that many. */
function amountIn(text: string): (Unit & { by: number }) | undefined {
  const t = simple(text);
  const power = /^\s*(?:[x*\u00d7\u00b7]\s*)?(?:10\s*\^?|1e)\s*-\s*(\d{1,2})\s*[x*\u00d7\u00b7]?\s*(?=[^\d\s])/i.exec(t);
  const unit = unitIn(power ? t.slice(power[0].length) : t);
  return unit && { ...unit, by: power ? Number(`1e-${power[1]}`) : 1 };
}

interface Token extends Partial<Unit> {
  value: number;
  /** Where the number and its unit stand in the name. */
  from: number;
  to: number;
}

/** The unit behind a number in a name. Files can't be called "mg/L", so "mg-L" and "mgL" are the same. */
const BEHIND = /^[\s_]*((?:wt|vol)?\.?\s?%|(?:(?:micro|milli|nano|pico|[munp])?(?:mol(?:es?)?|g)(?:(?:\/|[\s_]?per[\s_])[mucd]?(?:l|lit(?:re|er)|m\^?-?3)(?:\^?-1)?|-[mucd]?l(?!-?[a-z\d])|[\s_.\u00b7\u22c5]*[mucd]?[lm]\^?-[13])|(?:\u00b0|deg\.?|o)?\s?C|[a-z]+)(?![a-z\d]))/i;
/**
 * Numbers with a power of ten: "1x10-4", "1e-4 M" and "10-4 M". The last two only count before M, as "2e-5 mM" can be
 * 5 mM of a compound called 2e.
 */
const POWERS = [
  /^(\d+(?:[.,]\d+)?|\.\d+)\s?[x*\u00d7\u00b7]\s?10(?:\^|(?=[-+]))([-+]?\d{1,2})(?!\d)/i,
  /^(\d+(?:[.,]\d+)?|\.\d+)[eE](-\d{1,2})(?=[\s_]*(?:M(?![a-zA-Z\d])|mol[\s_.]?[/Lld]))/,
  /^()10(?:\^|(?=-\d{1,2}[\s_]*(?:M(?![a-zA-Z\d])|mol[\s_.]?[/Lld])))(-?\d{1,2})(?!\d)/,
];

/** The numbers in a name, with the units behind them. */
function tokens(name: string): Token[] {
  const out: Token[] = [];
  // a dash before a number is a minus only where nothing stands before it; in "dots-5" it isn't
  const each = /(?<![\d.])((?:^|[\s=(_])-)?(\d+(?:[.,]\d+)?|\.\d+)/g;
  for (let m = each.exec(name); m; m = each.exec(name)) {
    const from = m.index + (m[1]?.length ?? 0);
    const before = name.slice(0, from);
    const power = POWERS.slice(0, /[a-zA-Z\d.-]$/.test(before) && !m[1] ? 2 : 3).map((q) => q.exec(name.slice(from))).find(Boolean);
    const value = Number(`${((power ? power[1] || "1" : m[2])).replace(",", ".")}e${power?.[2] ?? 0}`) * (m[1] ? -1 : 1);
    let to = power ? from + power[0].length : each.lastIndex;
    if (/ph[\s_=]*$/i.test(before) && value >= 0 && value <= 14) out.push({ value, what: "ph", unit: "", from, to });
    else {
      const behind = BEHIND.exec(name.slice(to));
      const known = behind && unitIn(behind[1]);
      if (known) to += behind[0].length;
      out.push({ value, ...known, from, to });
    }
    each.lastIndex = to;
  }
  return out;
}

const EMPTY = /\b(blank|control|none|no|without|only|free|start|initial|before)\b/i;

export interface Conditions {
  what: What;
  unit: string;
  values: (number | undefined)[];
  /** What each name says without its amount: see `stemOf`. */
  stems: string[];
}

/** The place in a name that is this far along its simple form. */
function placeIn(name: string, along: number): number {
  let i = 0;
  while (i < name.length && simple(name.slice(0, i)).length < along) i++;
  return i;
}

/** Words that count repeats, with their number or letter: "run 2", "rep_b", "#3" and "Copy (2)". */
const COUNTED = /(?<![a-z\d])(?:(?:rep(?:eat|licate)?|run|scan|no\.?|nr\.?)[\s._-]*\(?(?:\d{1,3}|[a-h])\)?|#\s?\d{1,3}|copy(?:\s*\(\d+\))?)(?![a-z\d])/gi;

/** The letter or number of a repeat right behind the amount. Only what was measured can stand after it, as in "Dots 5 mM b emission". */
const REPEAT = new RegExp(`^[\\s_-]*\\(?(?:\\d{1,2}|[a-h])\\)?(?=(?:[\\s._-]+(?:${MEASURED}))*\\s*$)`, "i");

/**
 * A name without its amount and without what counts repeats, so that it is the same for all samples of one kind: "Dots" for "Dots 5 mM b".
 * A letter or a number counts repeats where it stands right behind the amount. Further from it, it can be a part of the name.
 */
export function stemOf(name: string, amount?: Partial<Token>): string {
  const [from, to] = [amount?.from, amount?.to].map((v) => (v === undefined ? undefined : placeIn(name, v)));
  const before = from === undefined ? name.replace(/(?:[\s_-]*\(?\d{1,3}\)?|[\s_-]+[a-h])$/i, "") : name.slice(0, from).replace(/(?<![a-z\d])(?:ph[\s_=]*|[ct]\s?=\s?)$/i, "");
  const behind = to === undefined ? "" : name.slice(to).replace(REPEAT, "");
  return `${before} ${behind}`.replace(COUNTED, " ").replace(/\(\s*\)|\[\s*\]|\s+|_+(?!\{)/g, " ").replace(/ {2,}/g, " ").replace(/^[\s,;:=.-]+|[\s,;:=.(-]+$/g, "");
}

/** Samples of one kind, by their names. */
export interface Sort {
  name: string;
  /** Their places in the list. */
  of: number[];
}

/**
 * The kinds of samples in a list, where a mean or a fit would mix them: several that each have different amounts, or one whose amounts
 * others have too. Empty where all can be one series. A blank belongs to every kind, and so stands in none.
 */
export function sortsIn(names: string[], stems: string[], x: (number | undefined)[]): Sort[] {
  const all = new Map<string, Sort>();
  stems.forEach((s, i) => {
    if (x[i] === undefined) return;
    const had = all.get(s.toLowerCase());
    if (had) had.of.push(i);
    else all.set(s.toLowerCase(), { name: s || names[i], of: [i] });
  });
  const amounts = (s: Sort) => new Set(s.of.map((i) => x[i]));
  const sorts = [...all.values()].filter((s) => !s.of.every((i) => x[i] === 0 && EMPTY.test(names[i])));
  const lines = sorts.filter((s) => amounts(s).size > 1).length;
  const given = sorts.flatMap((s) => [...amounts(s)]);
  return lines > 1 || (lines && new Set(given).size < given.length) ? sorts : [];
}

/** What the names of these traces say was changed from one to the next, such as "5 mM", or null when they don't. */
export function conditionsFrom(names: string[]): Conditions | null {
  if (names.length < 2) return null;
  const all = names.map((n) => tokens(simple(n)));
  type Found = Omit<Conditions, "stems"> & { score: number; from: (Partial<Token> | undefined)[] };
  let best: Found | null = null;
  const offer = (what: What, unit: string, values: (number | undefined)[], known: boolean, from: Found["from"]) => {
    const given = values.filter((v) => v !== undefined);
    const different = new Set(given).size;
    if (different < 2 || given.length < 0.6 * names.length) return;
    // a count of the files goes up in ones; a series of amounts seldom does from the first to the last
    const counted = !known && given.every((v, i) => i === 0 || v === given[i - 1] + 1);
    const score = given.length + different + (known ? names.length : 0) - (counted ? 1 : 0);
    if (!best || score > best.score) best = { what, unit, values, score, from };
  };
  for (const what of ["concentration", "time", "ph", "temperature"] as const) {
    const mine = all.map((t) => t.filter((q) => q.what === what));
    const most = Math.max(...mine.map((t) => t.length));
    for (let i = 0; i < most; i++) {
      const picked = mine.map((t, k): Pick<Token, "value" | "unit"> | undefined => (t.length === most ? t[i] : t.length === 1 && most > 1 ? undefined : !t.length && what === "concentration" && EMPTY.test(names[k]) ? { value: 0, unit: "" } : undefined));
      const units = picked.flatMap((t) => (t?.unit ? [t.unit] : []));
      if (!units.length && what !== "ph") continue;
      // the unit that most of them have; the others are converted where they can be
      const unit = what === "ph" ? "" : [...units].sort((a, b) => units.filter((q) => q === b).length - units.filter((q) => q === a).length)[0];
      const values = picked.map((t) => {
        if (!t) return undefined;
        if (t.value === 0 || !t.unit || t.unit === unit) return t.value;
        return alike(t.unit, unit) ? inUnit(t.value, t.unit, unit) : undefined;
      });
      offer(what, unit, values, true, picked);
    }
  }
  const plain = all.map((t) => t.filter((q) => !q.what));
  const most = Math.max(...plain.map((t) => t.length));
  if (plain.every((t) => t.length === most)) for (let i = 0; i < most; i++) offer("other", "", plain.map((t) => t[i].value), false, plain.map((t) => t[i]));
  if (!best) return null;
  const { what, unit, values, from } = best as Found;
  return { what, unit, values, stems: names.map((n, k) => stemOf(n, from[k])) };
}

/**
 * The names in these lists from the lowest to the highest amount, if they are four or more of one series, such as growth
 * times, and each list only rises or only falls. A number without a unit doesn't count: it can be that of a sample.
 */
export function seriesIn(lists: string[][]): { what: What; names: string[] } | null {
  const names = [...new Set(lists.flat())];
  const found = names.length < 4 ? null : conditionsFrom(names);
  if (!found || found.what === "other" || found.values.includes(undefined)) return null;
  const at = new Map(names.map((n, i) => [n, found.values[i]!]));
  const runs = (list: string[]) => [1, -1].some((way) => list.every((n, i) => !i || way * (at.get(n)! - at.get(list[i - 1])!) > 0));
  return lists.every(runs) ? { what: found.what, names: names.sort((a, b) => at.get(a)! - at.get(b)!) } : null;
}

const byName = new Intl.Collator("en", { numeric: true });

/**
 * The places of these names once they are in order: by the amounts in them, so that 30 min comes before 1 h, or else by
 * the names, with 2 before 10. Names without an amount go to the end. `Sure` is for a page that does it unasked: null
 * unless every name has an amount of its own.
 */
export function inOrder(names: string[]): number[];
export function inOrder(names: string[], sure: boolean): number[] | null;
export function inOrder(names: string[], sure = false): number[] | null {
  const found = conditionsFrom(names);
  const at = found && found.what !== "other" ? found.values : [];
  const given = at.filter((v) => v !== undefined);
  // two samples at each of three times are better kept together
  const good = given.length > 0 && new Set(given).size === given.length;
  if (sure && !(good && given.length === names.length)) return null;
  const place = (i: number) => (good ? (at[i] ?? Number.MAX_VALUE) : 0);
  return names.map((_, i) => i).sort((a, b) => place(a) - place(b) || byName.compare(names[a], names[b]) || a - b);
}

/** Can one of these units be turned into the other? */
export const alike = (a: string, b: string): boolean => a === b || [MOLAR, WEIGHED, UNITS.time, UNITS.temperature].some((f) => f.includes(a) && f.includes(b));

/** What the title of a column says it holds. */
export interface Condition extends Unit {
  /** How many of its unit each number counts: 1e-4 for "10^-4 M". */
  by: number;
  /** What stands where the unit should, and isn't one that is known here. */
  odd?: string;
  /** The title without its unit. */
  name: string;
}

/** A title without what stands between brackets or behind a stroke at its end. */
const bare = (t: string): string => t.replace(/\s*(\/\s*[^/()[\]]+|\([^()]*\))\s*$/, "").trim();

const SAID: [RegExp, What][] = [[/\bconc(entrations?)?\b|^\[(?!.*\]\s*\/\s*\[).+\]/i, "concentration"], [/\btimes?\b/i, "time"], [/\btemp(erature)?s?\b/i, "temperature"]];

/** Where a unit can stand in a title, and what is left of the title without it. Between brackets or behind a stroke there is nothing else. */
function placesIn(t: string): { sure: { text: string; name: string }[]; loose: { text: string; name: string }[] } {
  const end = /^(.*?)\s*(?:\(((?:[^()]|\([^()]*\))*)\)|\[([^[\]]*)\])$/.exec(t);
  // "[L]/[M]" is a ratio, and "[M]" the concentration of a metal
  const ratio = end?.[3] !== undefined && (end[1].endsWith("/") || t === "[M]");
  const stroke = /^((?:[^/()[\]]|\([^()]*\)|\[[^[\]]*\])+)\/\s*(.+)$/.exec(t);
  const words = t.split(/\s+|_(?!\{)/).filter(Boolean);
  const inside = [...t.matchAll(/(?<=\S\s*)\(([^()]+)\)|(?<=[^/\s]\s*)\[([^[\]]+)\]/g)].map((m) => ({ text: m[1] ?? m[2], name: `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}` }));
  return {
    sure: [
      ...(end && !ratio ? [{ text: end[2] ?? end[3], name: end[1] }] : []),
      // in "Concentration mol/L" the stroke belongs to the unit
      ...(stroke && /\s$|^\S+$/.test(stroke[1]) ? [{ text: stroke[2].replace(/^\((.*)\)$/, "$1"), name: stroke[1] }] : []),
      ...inside,
    ],
    loose: [4, 3, 2, 1].filter((k) => k < words.length).flatMap((k) => [
      { text: words.slice(-k).join(" "), name: words.slice(0, -k).join(" ") },
      { text: words.slice(0, k).join(" "), name: words.slice(k).join(" ") },
    ]),
  };
}

/** What the title of a column says it holds: "[KI] / mM", "Time (min)" or "pH". Null where it is nothing of this kind. */
export function conditionOf(title: string): Condition | null {
  const t = title.trim();
  if (/^ph\b/i.test(t)) return { what: "ph", unit: "", by: 1, name: bare(t) };
  // a logarithm or a reciprocal is none of these, whatever unit stands behind it
  if (/^\W*(log|Log|LOG|ln|lg)(10)?\b|^1\s?\//.test(simple(t))) return null;
  const said = SAID.find(([q]) => q.test(t.replace(/_(?!\{)/g, " ")))?.[1];
  const tidy = (name: string) => name.replace(/\s+/g, " ").replace(/^\s*(?:of|in)\s|(?:[\s,;:_/]+(?:in)?)$/gi, "").trim();
  const { sure, loose } = placesIn(t);
  const whole = t.length > 1 && amountIn(t);
  if (whole) return { ...whole, name: "" };
  // with a power of ten before it, the numbers aren't in this unit
  const turned = (name: string) => /^10{2,}\b|(^|[^a-z\d.])10\s?(\^\s?[-+]?\s?\d|[-+]\s?\d)|[x*\u00d7]\s?\d/.test(simple(name));
  for (const { text, name } of sure) {
    const unit = amountIn(text);
    // letters that are units of other things too: metres, siemens, henries, debyes and coulombs
    const clear = unit && (unit.what === said || !/^[mSHDC]$/.test(text.trim()) || (text.trim() === "C" ? !/charge|^\W*Q\b/i.test(name) : /^\W*t\W*$/.test(name)));
    if (clear && !turned(name)) return { ...unit, name: tidy(name) };
    if (clear) return said || unit.what === "concentration" ? { what: said ?? unit.what, unit: "", by: 1, odd: t, name: tidy(name) } : null;
  }
  if (!sure.some((p) => p.text.trim())) for (const { text, name } of loose) {
    const unit = amountIn(text);
    // "KI mM" is clear without the word, and "Sample M" or "5 mM" isn't a title of a concentration
    if (unit && !turned(name) && !/(^|\s)[\d.,]+$/.test(name) && (unit.what === said || (alike(unit.unit, "M") && text.length > 1) || (/\//.test(unit.unit) && text.length > 1))) return { ...unit, name: tidy(name) };
  }
  if (!said) return null;
  const odd = sure.find((p) => p.text.trim() && p.name.trim());
  return { what: said, unit: "", by: 1, name: tidy(odd?.name ?? t), ...(odd && { odd: odd.text.trim() }) };
}

const CALLED: Partial<Record<What, string>> = { concentration: "Concentration", time: "Time", ph: "pH", temperature: "Temperature" };

/** The units along an axis, where all of these titles are of one quantity. If there are two, such as mM and uM, the numbers of the tables have no axis in common. */
export function unitsAcross(titles: string[]): string[] {
  const all = titles.map(conditionOf);
  // the axis has the numbers of the table, so a power of ten and a unit that isn't known here stay in its title
  const unitOf = ({ unit, by, odd }: Condition) => (by === 1 ? unit || odd || "" : `10^{\u2212${Math.round(-Math.log10(by))}} ${unit}`);
  return all.every((c) => c && c.what === all[0]?.what) ? [...new Set(all.map((c) => unitOf(c!)))] : [];
}

/** One title for the amounts of several samples, which each table gives a name of its own: "Conc. dye (uM)" and "Conc. dots (uM)" are "Conc. (\u03bcM)". */
export function commonTitle(titles: string[]): string {
  const units = unitsAcross(titles);
  // where one title has no unit, nobody knows whether it is the same
  if (!units.length || (units.length > 1 && units.includes(""))) return "";
  const bare = (word: string) => word.replace(/_?\{?\d+\}?$/, "");
  const [one, ...rest] = titles.map((t) => conditionOf(t)!);
  const [first, ...others] = [one, ...rest].map((c) => c.name.split(/\s+/));
  const kept = first.map((w) => (others.every((l) => l.includes(w)) ? w : others.every((l) => l.some((q) => bare(q).toLowerCase() === bare(w).toLowerCase())) ? bare(w) : "")).filter(Boolean);
  const unit = units.length > 1 ? "mixed units" : units[0];
  return `${kept.join(" ") || CALLED[one.what]}${unit && ` (${unit})`}`;
}

/** An amount in another unit. */
export function inUnit(v: number, from: string, to: string): number {
  if (from === to || !alike(from, to)) return v;
  return Number((from === "\u00b0C" ? v + 273.15 : from === "K" ? v - 273.15 : (v * SCALE[from]) / SCALE[to]).toPrecision(12));
}

/** A number as it was typed, also with a decimal comma. Undefined where it is none. */
export function parse(v: string): number | undefined {
  const n = v.trim().replace(",", ".").replace("\u2212", "-");
  return n === "" || !Number.isFinite(Number(n)) ? undefined : Number(n);
}

/** Readings in one text, as people type them: "0.42 0.57", "0.42, 0.57", "0,42 0,57", or behind a name as in "River: 0.42 0.44, Tap: 0.57". */
export function listIn(text: string): { name: string; text: string; y: number | undefined }[] {
  const out: ReturnType<typeof listIn> = [];
  const parts = text.split(/[:=]/);
  let name = "";
  parts.forEach((part, i) => {
    const words = part.split(/[\s;]+/).filter(Boolean);
    // before a colon stand the readings of the last sample, and then the name of the next
    const next = words.findIndex((w) => !/^,*[-\u2212]?[\d.]/.test(w) || parse(w.replace(/^,+|,+$/g, "").split(",")[0]) === undefined);
    const own = i === parts.length - 1 ? words : words.slice(0, next < 0 ? words.length : next);
    // a comma is a decimal comma, unless the number has a point or the comma ends it
    for (const w of own.flatMap((v) => (/\.\d*,|,\d*\./.test(v) ? v.split(",") : [v.replace(/^,+|,+$/g, "")]))) if (w) out.push({ name, text: w, y: parse(w) });
    name = words.slice(own.length).join(" ").replace(/^,+|,+$/g, "");
  });
  return out;
}

/** An amount that was typed, in another unit: "? 2.5" in \u03bcM is "? 0.0025" in mM. */
export function typedIn(text: string, from: string, to: string): string {
  const [, before, amount] = /^(\s*\??\s*)(.*)$/.exec(text)!;
  const v = parse(amount);
  return v === undefined || from === to || !alike(from, to) ? text : `${before}${inUnit(v, from, to)}`;
}

/** The horizontal axis of a table, or of several that are taken together. */
export interface Across {
  what: What;
  /** Empty where nothing gives it. */
  unit: string;
  /** The one that the title of the table gives, whichever was chosen. */
  given: string;
  title: string;
  /** The numbers of each table, in this unit. */
  x: number[][];
  /** For the working: how the numbers got into this unit. */
  steps: string[];
  doubts: string[];
  /** Why these tables have no place on one axis. */
  clash?: string;
}

/** What a table has along its axis, in a few words. */
const along = (c: Condition): string => `${{ concentration: "concentrations", time: "times", temperature: "temperatures", ph: "values of pH", other: "numbers" }[c.what]}${c.unit && ` in ${c.unit}`}`;
const TOGETHER = (reason: string) => `These tables can\u2019t be taken as repeats of each other: ${reason}. Choose one of them under \u201cTrace\u201d.`;

/** What a table has along its horizontal axis, by its title, and its numbers in the unit that was chosen. */
export function across(tables: Pick<Spectrum, "name" | "x" | "xTitle">[], chosen: { what: What | ""; unit: string; title: string }): Across {
  const said = tables.map((t) => conditionOf(t.xTitle ?? ""));
  const known = said.flatMap((c, i) => (c ? [{ c, name: tables[i].name }] : []));
  const several = tables.length > 1;
  const what = chosen.what || known[0]?.c.what || "other";
  const own = said.map((c) => (c && (c.what === what || (several && what === "other")) ? c : undefined));
  const from = own.findIndex((c) => c?.unit);
  const given = own[from]?.unit ?? "";
  const unit = UNITS[what].includes(chosen.unit) ? chosen.unit : given;
  const first = tables[0].xTitle?.trim() ?? "";
  const other = known.find(({ c }) => c.what !== known[0].c.what || (c.unit && given && !alike(c.unit, given)));
  const base = other && (other.c.what === known[0].c.what ? known.find(({ c }) => c.unit) : known[0]);
  const [steps, doubts]: [string[], string[]] = [[], []];
  const x = tables.map((t, i) => {
    // a table without a unit beside others that have one
    const bare = several && given && what !== "other" && !own[i]?.unit;
    const c = bare ? { what, unit: given, by: 1, name: "" } : own[i];
    const of = several ? `\u201c${t.name}\u201d` : "the table";
    const doubt = bare ? `The title of ${of} gives no unit that is known here. Its numbers are taken to be in ${given}, like those of \u201c${tables[from].name}\u201d.` : doubtOf(what, unit, `the title of ${of}`, c?.unit, c?.odd);
    // brackets can hold a remark as well as a unit, and that needn't worry anybody once a unit was chosen
    if (doubt) (bare || !unit || c?.unit || /\b10|[/?%\ufffd]/.test(c?.odd ?? "") ? doubts : steps).push(doubt);
    if (!c?.unit) return [...t.x];
    // several tables have to be in one unit, also where that isn't the one that was chosen
    const to = alike(given, unit) ? unit : given;
    const turned = [...t.x].map((v) => inUnit(Number((v * c.by).toPrecision(12)), c.unit, to));
    const at = t.x.findIndex((v) => v !== 0 && Number.isFinite(v));
    if (at >= 0 && turned[at] !== t.x[at]) steps.push(turning(of, c, to, t.x[at], turned[at]));
    return turned;
  });
  return { what, unit, given, title: chosen.title || (what === "other" || !unit ? first : (own[0]?.name ?? bare(first))), x, steps: [...new Set(steps)], doubts: [...new Set(doubts)], ...(other && { clash: TOGETHER(`\u201c${base!.name}\u201d has ${along(base!.c)}, and \u201c${other.name}\u201d ${along(other.c)}`) }) };
}

/** Why the readings of several tables can't be repeats of each other, by their kinds and titles, or what is doubtful about it. */
export function readingsOf(tables: Pick<Spectrum, "name" | "kind" | "yTitle">[]): { clash?: string; doubt?: string } {
  const all = tables.map((t) => {
    const light = { absorption: "the absorbance", emission: "the emission" }[t.kind as string];
    const title = t.yTitle?.trim() ?? "";
    // "Run 1" and "Run 2" are the same thing
    return { name: t.name, light, says: light ?? (title ? `\u201c${title}\u201d` : "readings without a title"), unit: light ? "" : sideOf(title).unit, stem: light ?? stemOf(title).toLowerCase() };
  });
  const said = (b: (typeof all)[0], a = all[0]) => `\u201c${a.name}\u201d holds ${a.says}, and \u201c${b.name}\u201d ${b.says}`;
  const other = all.find((b) => (b.light && all[0].light && b.light !== all[0].light) || (b.unit && all[0].unit && b.unit !== all[0].unit));
  if (other) return { clash: TOGETHER(said(other)) };
  const doubtful = all.find((b) => b.stem !== all[0].stem);
  return doubtful ? { doubt: `By their titles, ${said(doubtful)}. They are averaged all the same, so check that they are the same thing.` } : {};
}

/** How a number of a table got into the unit of the axis, for the working. */
function turning(of: string, c: Condition, unit: string, v: number, to: number): string {
  const by = to / v;
  const f = (n: number) => figure(n, c.what === "temperature" ? 6 : 4);
  const sum = c.what === "temperature" ? `${f(v)} ${to > v ? "+" : "\u2212"} 273.15` : by >= 1 ? `${f(v)} \u00d7 ${f(by)}` : `${f(v)} / ${f(1 / by)}`;
  return `${c.by === 1 ? `The numbers of ${of} are in ${c.unit}` : `Each number of ${of} stands for 10^{\u2212${Math.round(-Math.log10(c.by))}} ${c.unit}`}${c.unit === unit ? "" : `, and the axis is in ${unit}`}: ${sum} = ${f(to)} ${unit} for the first above zero.`;
}

/** What has to be said about a unit: that none is known, or that the one that was chosen isn't the one that is given. */
export function doubtOf(what: What, unit: string, from: string, own = "", odd = ""): string | undefined {
  if (UNITS[what].length < 2) return undefined;
  const all = { concentration: "concentrations", time: "times", temperature: "temperatures" }[what as "time"];
  if (!unit) return odd ? `\u201c${odd}\u201d in ${from} isn\u2019t a unit that is known here, so the numbers below have none. If it means one of those under \u201cUnit\u201d, choose that one.` : `Nothing says in which unit these ${all} are, so the numbers below have none. Choose it under \u201cUnit\u201d.`;
  if (own) return alike(own, unit) ? undefined : `${from.charAt(0).toUpperCase()}${from.slice(1)} ${from.endsWith("s") ? "give" : "gives"} ${own}, which can\u2019t be turned into ${unit} here. The ${all} are taken as if they were in ${unit} already.`;
  return odd ? `\u201c${odd}\u201d in ${from} isn\u2019t a unit that is known here. The ${all} are taken to be in ${unit}, as chosen.` : undefined;
}

/** For a place typed in nm, where it is on the axis of the figure. */
export const onAxis = (v: number, t: Trace, unit: XUnit): number => convertX(v, axis(t), unit);
