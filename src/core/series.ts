import { findBands } from "./bands";
import { absorbance, treated } from "./infrared";
import { scaledTitle } from "./labels";
import { flatTop } from "./peak";
import { toUnit, usable, valueAt, type Points } from "./process";
import type { Spectrum, XUnit } from "./types";
import { convertX, isInfrared, isPhoton } from "./units";
import { areaOf } from "./adsorbed";
import { isWeight, meanOf, sizePeaks } from "./sizing";
import { mainFeature, peakRows } from "./working";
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
export const axisName = (u: XUnit): string => (u === "nm" ? "nm" : u === "cm-1" || u === "raman" ? "cm^{\u22121}" : u === "min" || u === "mins" ? "min" : u === "C" ? "\u00b0C" : u === "K" ? "K" : u === "size" ? "nm" : u === "lag" ? "\u03bcs" : u === "mV" ? "mV" : u === "kPa" ? "kPa" : u === "Hz" ? "Hz" : u === "ohm" ? "\u03a9" : u === "BE" ? "eV" : "");

/** Light that came through a solution, turned into absorbance, which follows the amount. */
const absorbed = (t: Trace): Trace => (t.kind === "transmittance" && !isInfrared(t) ? { ...t, y: absorbance(t), kind: "absorption" } : t);

/** The readings that numbers are taken from. */
const readings = (t: Trace): Points => (isInfrared(t) ? treated(t, "absorbance", false) : toUnit(absorbed(t), axis(t)));

/** Where the bands of a trace are, and the one that most people would want. Shoulders are left out. */
function bandsOf(t: Trace, [lo, hi]: [number, number] = [-Infinity, Infinity]): { all: number[]; main: number | undefined } {
  const inside = (x: number) => x >= lo && x <= hi;
  if (isInfrared(t)) {
    const bands = findBands(t).filter((b) => inside(b.x) && !b.stray);
    return { all: bands.map((b) => b.x), main: bands.reduce<(typeof bands)[0] | undefined>((a, b) => (a && a.height >= b.height ? a : b), undefined)?.x };
  }
  const s = absorbed(t);
  const rows = peakRows(s, false).filter((r) => r.feature.type !== "shoulder" && inside(r.own.x));
  return { all: rows.map((r) => r.own.x), main: mainFeature(s, rows)?.own.x };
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

/** What an axis or a report calls the number, and what kind of number it is. */
export interface Taken {
  /** For the vertical axis. */
  label: string;
  /** In a sentence: "the absorbance at 520 nm". */
  words: string;
  /** Goes up in proportion to the amount, as in Beer and Lambert's law. */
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
  if (o.take === "volume") return { label: "Pore volume (cm^{3} g^{\u22121})", words: "the volume of all pores" };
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
  if (o.take === "area") return { ...flags, absorbance: false, label: `${kind === "emission" ? "Integrated emission" : `Area of the ${what}`} (a.u.)`, words: `the ${kind === "emission" ? "integrated emission" : `area of the ${what}`}${range}${o.background ? ", above a straight line between the ends" : ""}` };
  if (o.take === "top") return { ...flags, label: `Highest ${what}${own}`, words: `the highest ${what}${range}` };
  if (!o.second) return { ...flags, label: `${capital} at ${n(o.at)}${unit}${own}`, words: `the ${what} at ${n(o.at)}${unit}${near}` };
  if (o.second.how === "minus") return { ...flags, label: `${capital}, ${n(o.at)} \u2212 ${n(o.second.at)}${unit}${own}`, words: `the ${what} at ${n(o.at)}${unit} less that at ${n(o.second.at)}${unit}${near}` };
  return { label: `${capital} ratio, ${n(o.at)} / ${n(o.second.at)}${unit}`, words: `the ${what} at ${n(o.at)}${unit} divided by that at ${n(o.second.at)}${unit}${near}`, place: true };
}

/* ---------- what was changed ---------- */

export type What = "concentration" | "time" | "ph" | "temperature" | "other";

export const UNITS: Record<What, string[]> = {
  concentration: ["M", "mM", "\u03bcM", "nM", "g/L", "mg/mL", "\u03bcg/mL", "mg/L", "%", "equivalents"],
  time: ["s", "min", "h", "days"],
  ph: [""],
  temperature: ["\u00b0C", "K"],
  other: [""],
};

/** How many M, or seconds, one of these is. Units that don't convert are left out. */
export const SCALE: Record<string, number> = { M: 1, mM: 1e-3, "\u03bcM": 1e-6, nM: 1e-9, s: 1, min: 60, h: 3600, days: 86400, "g/L": 1, "mg/mL": 1, "\u03bcg/mL": 1e-3, "mg/L": 1e-3 };
export const isMolar = (unit: string): boolean => ["M", "mM", "\u03bcM", "nM"].includes(unit);

/** How people write units in the names of files. */
const WRITTEN: [RegExp, What, string][] = [
  [/^m(mol(\/l|\s?l-1|\sdm-3)?|M)$/, "concentration", "mM"],
  [/^([u\u00b5\u03bc]|micro)(mol(\/l)?|M|molar)$/, "concentration", "\u03bcM"],
  [/^n(mol\/l|M)$/, "concentration", "nM"],
  [/^(M|mol\/l|mol\/L)$/, "concentration", "M"],
  [/^mg\/?m[lL]$/, "concentration", "mg/mL"],
  [/^[u\u00b5\u03bc]g\/?m[lL]$/, "concentration", "\u03bcg/mL"],
  [/^(mg\/?[lL]|ppm)$/, "concentration", "mg/L"],
  [/^g\/?[lL]$/, "concentration", "g/L"],
  [/^(%|wt%|percent)$/, "concentration", "%"],
  [/^(eq|equiv|equivalents?)$/, "concentration", "equivalents"],
  [/^(s|secs?|seconds?)$/i, "time", "s"],
  [/^(m|mins?|minutes?)$/, "time", "min"],
  [/^(h|hrs?|hours?)$/i, "time", "h"],
  [/^(d|days?)$/i, "time", "days"],
  [/^(\u00b0\s?C|C|deg\s?C|degC|\u00baC)$/, "temperature", "\u00b0C"],
  [/^K$/, "temperature", "K"],
];

interface Token {
  value: number;
  what?: What;
  unit?: string;
}

/** The numbers in a name, with the units behind them. */
function tokens(name: string): Token[] {
  const out: Token[] = [];
  // a dash before a number is a minus only where nothing stands before it; in "dots-5" it isn't
  const each = /(?<![\d.])((?:^|[\s=(_])[-\u2212])?(\d+(?:[.,]\d+)?|\.\d+)(?:[\s_]*(\u00b0\s?C|deg\s?C|[a-zA-Z\u00b5\u03bc%][a-zA-Z\d%]*(?:\/[a-zA-Z]+)?))?/gu;
  for (const m of name.matchAll(each)) {
    const value = Number(m[2].replace(",", ".")) * (m[1] ? -1 : 1);
    const before = name.slice(0, m.index + (m[1]?.length ?? 0));
    if (/ph[\s_=]*$/i.test(before) && value >= 0 && value <= 14) {
      out.push({ value, what: "ph", unit: "" });
      continue;
    }
    const known = m[3] ? WRITTEN.find(([q]) => q.test(m[3])) : undefined;
    out.push(known ? { value, what: known[1], unit: known[2] } : { value });
  }
  return out;
}

const EMPTY = /\b(blank|control|none|no|without|only|free|start|initial|before)\b/i;

export interface Conditions {
  what: What;
  unit: string;
  values: (number | undefined)[];
}

/** What the names of these traces say was changed from one to the next, such as "5 mM", or null when they don't. */
export function conditionsFrom(names: string[]): Conditions | null {
  if (names.length < 2) return null;
  const all = names.map(tokens);
  let best: (Conditions & { score: number }) | null = null;
  const offer = (what: What, unit: string, values: (number | undefined)[], known: boolean) => {
    const given = values.filter((v) => v !== undefined);
    const different = new Set(given).size;
    if (different < 2 || given.length < 0.6 * names.length) return;
    // a count of the files goes up in ones; a series of amounts seldom does from the first to the last
    const counted = !known && given.every((v, i) => i === 0 || v === given[i - 1] + 1);
    const score = given.length + different + (known ? names.length : 0) - (counted ? 1 : 0);
    if (!best || score > best.score) best = { what, unit, values, score };
  };
  for (const what of ["concentration", "time", "ph", "temperature"] as const) {
    const mine = all.map((t) => t.filter((q) => q.what === what));
    const most = Math.max(...mine.map((t) => t.length));
    for (let i = 0; i < most; i++) {
      const picked = mine.map((t, k) => (t.length === most ? t[i] : t.length === 1 && most > 1 ? undefined : !t.length && what === "concentration" && EMPTY.test(names[k]) ? { value: 0, unit: "" } : undefined));
      const units = picked.flatMap((t) => (t?.unit ? [t.unit] : []));
      if (!units.length && what !== "ph") continue;
      // the unit that most of them have; the others are converted where they can be
      const unit = what === "ph" ? "" : [...units].sort((a, b) => units.filter((q) => q === b).length - units.filter((q) => q === a).length)[0];
      const values = picked.map((t) => {
        if (!t) return undefined;
        if (t.value === 0 || !t.unit || t.unit === unit) return t.value;
        return alike(t.unit, unit) ? Number(((t.value * SCALE[t.unit]) / SCALE[unit]).toPrecision(12)) : undefined;
      });
      offer(what, unit, values, true);
    }
  }
  const plain = all.map((t) => t.filter((q) => !q.what));
  const most = Math.max(...plain.map((t) => t.length));
  if (plain.every((t) => t.length === most)) for (let i = 0; i < most; i++) offer("other", "", plain.map((t) => t[i].value), false);
  if (!best) return null;
  const { what, unit, values } = best as Conditions;
  return { what, unit, values };
}

/** Can one of these units be turned into the other? */
export const alike = (a: string, b: string): boolean => a === b || (isMolar(a) && isMolar(b)) || (UNITS.time.includes(a) && UNITS.time.includes(b)) || (UNITS.concentration.slice(4, 8).includes(a) && UNITS.concentration.slice(4, 8).includes(b));

/** What the title of a column says it holds: "[KI] / mM", "Time (min)" or "pH". */
export function conditionOf(title: string): { what: What; unit: string } | null {
  if (/^\s*ph\b/i.test(title)) return { what: "ph", unit: "" };
  const unit = /[([/]\s*([^()[\]/]+(?:\/[a-zA-Z]+)?)\s*[)\]]?\s*$/.exec(title)?.[1]?.trim() ?? "";
  const known = WRITTEN.find(([q]) => q.test(unit));
  if (known) return { what: known[1], unit: known[2] };
  if (/\b(conc|concentration)\b|^\s*\[.+\]/i.test(title)) return { what: "concentration", unit: "" };
  if (/\btime\b/i.test(title)) return { what: "time", unit: "" };
  if (/\btemp(erature)?\b/i.test(title)) return { what: "temperature", unit: "" };
  return null;
}

/** An amount in another unit. */
export const inUnit = (v: number, from: string, to: string): number => (from === to || !alike(from, to) ? v : Number(((v * SCALE[from]) / SCALE[to]).toPrecision(12)));

/** For a place typed in nm, where it is on the axis of the figure. */
export const onAxis = (v: number, t: Trace, unit: XUnit): number => convertX(v, axis(t), unit);
