import { noise, parabola } from "./fit";
import { list } from "./labels";
import { valueAt, type Points } from "./process";
import { CITE } from "./sources";
import { isPercent } from "./tauc";
import type { Kind, Spectrum, XUnit } from "./types";
import { isTime } from "./units";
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
}

export interface Prep {
  /** Subtracted; transmittance and reflectance are divided by it. */
  blank?: Blank;
  /** The mean of this stretch, in the unit of the trace, is taken to be zero. */
  level?: [number, number];
  times?: number;
  /** How many readings the smoothing filter spans. An odd number. */
  smooth?: number;
  /** Only this stretch is kept. */
  keep?: [number, number];
}

/** What a mean was made from, with as much of the preparation as its text needs. */
export interface Member {
  name: string;
  prep?: Omit<Prep, "blank"> & { blank?: Pick<Blank, "name" | "times"> };
}

/** A trace that may have been prepared. */
export interface Preparable extends Points {
  kind: Kind;
  xUnit: XUnit;
  yUnit: string;
  raw?: Points;
  prep?: Prep;
  /** The traces that it is the mean of. */
  averaged?: Member[];
}

export const asMember = ({ name, prep }: { name: string; prep?: Prep }): Member => ({ name, ...(prep && { prep: { ...prep, blank: prep.blank && { name: prep.blank.name, times: prep.blank.times } } }) });

export const WINDOWS = [5, 7, 9, 11, 15, 21, 31, 41, 51];

const isLight = (t: Pick<Preparable, "kind">) => t.kind === "transmittance" || t.kind === "reflectance";
/** Counts of single photons have to stay as they are, or their statistics no longer hold. */
export const canPrepare = (t: Pick<Preparable, "kind" | "xUnit">): boolean => !isTime(t.xUnit) && t.kind !== "ht" && t.kind !== "nmr";
/** Zero light is zero already, and a ratio isn't diluted. */
export const canShift = (t: Pick<Preparable, "kind">): boolean => !isLight(t);

/** Steps that change nothing are left out, so that they aren't written about. */
export function tidyPrep(p: Prep): Prep | undefined {
  const out: Prep = {
    ...(p.blank && { blank: p.blank }),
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
}

/** Take the steps, always in this order: blank, zero, factor, smoothing, range. */
export function prepare(t: Pick<Preparable, "kind" | "yUnit">, raw: Points, p: Prep): Prepared {
  let { x, y } = raw;
  const notes: string[] = [];
  const only = (keep: (i: number) => boolean) => {
    const at = [...x.keys()].filter(keep);
    [x, y] = [Float64Array.from(at, (i) => x[i]), Float64Array.from(at, (i) => y[i])];
  };
  if (p.blank) {
    const b = p.blank;
    const under = x.map((v) => valueAt(b, v));
    const full = isPercent(b) ? 100 : 1;
    y = y.map((v, i) => (isLight(t) ? (under[i] > 0 ? (v / under[i]) * full : NaN) : v - b.times * under[i]));
    const had = x.length;
    only((i) => Number.isFinite(y[i]));
    if (x.length < 2) return { ...raw, notes: [`${b.name} doesn't cover the range of this trace, so nothing was changed.`] };
    if (x.length < had) notes.push(`${had - x.length} of ${had} readings were left out, because the blank ${isLight(t) ? "lets no light through there or " : ""}doesn't reach them.`);
  }
  if (p.level && canShift(t)) {
    const [a, b] = p.level;
    const inside = y.filter((_, i) => x[i] >= a && x[i] <= b);
    if (!inside.length) notes.push("No readings lie in the range to set to zero, so that step was left out.");
    else {
      const mean = inside.reduce((s, v) => s + v, 0) / inside.length;
      y = y.map((v) => v - mean);
    }
  }
  if (p.times !== undefined && canShift(t)) y = y.map((v) => v * p.times!);
  if (p.smooth) {
    if (x.length < p.smooth) notes.push(`There are only ${x.length} readings, too few to smooth over ${p.smooth}.`);
    else {
      const lost = flattened({ x, y }, p.smooth);
      if (lost > 0.02) notes.push(`Smoothing over ${p.smooth} readings lowers the tallest band by about ${(100 * lost).toFixed(0)}% and widens it. Use fewer readings to keep its shape.`);
      y = savitzkyGolay({ x, y }, p.smooth);
    }
  }
  if (p.keep) {
    const [a, b] = p.keep;
    const inside = x.filter((v) => v >= a && v <= b).length;
    if (inside < 2) notes.push("No readings lie in the range to keep, so that step was left out.");
    else only((i) => x[i] >= a && x[i] <= b);
  }
  return { x, y, notes };
}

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

/** The mean of several traces, on the readings of the first and where all of them reach. */
export function average(traces: (Points & Pick<Preparable, "kind" | "xUnit">)[]): Points | string {
  const [first, ...rest] = traces;
  if (!rest.length) return "Averaging needs two traces or more.";
  if (rest.some((t) => t.kind !== first.kind || t.xUnit !== first.xUnit)) return "Only traces of the same kind, recorded in the same unit, can be averaged.";
  const at = [...first.x.keys()].filter((i) => rest.every((t) => Number.isFinite(valueAt(t, first.x[i]))));
  if (at.length < 2) return "These traces don't cover the same range.";
  return { x: Float64Array.from(at, (i) => first.x[i]), y: Float64Array.from(at, (i) => rest.reduce((s, t) => s + valueAt(t, first.x[i]), first.y[i]) / traces.length) };
}

/** Prepare a trace, or put its readings back when nothing is left to do. Returns what the user should know. */
export function setPrep(t: Preparable, prep: Prep): string[] {
  const p = tidyPrep(prep);
  const raw = t.raw ?? { x: t.x, y: t.y };
  if (!p) {
    [t.x, t.y] = [raw.x, raw.y];
    delete t.raw;
    delete t.prep;
    return [];
  }
  const { x, y, notes } = prepare(t, raw, p);
  Object.assign(t, { raw, prep: p, x, y });
  return notes;
}

const NAMED: Partial<Record<XUnit, string>> = { nm: " nm", eV: " eV", "cm-1": " cm^{\u22121}", raman: " cm^{\u22121}" };
const between = ([a, b]: [number, number], u: XUnit) => `${Number(a.toPrecision(5))} to ${Number(b.toPrecision(5))}${NAMED[u] ?? ""}`;

/** The steps in a few words each, for the list of traces. */
export function inShort(t: Pick<Preparable, "kind" | "xUnit" | "prep" | "averaged">): string {
  const p = t.prep ?? {};
  return [
    t.averaged && `mean of ${t.averaged.length}`,
    p.blank && `blank ${p.blank.name} ${isLight(t) ? "divided out" : "subtracted"}`,
    p.level && canShift(t) && `set to zero from ${between(p.level, t.xUnit)}`,
    p.times !== undefined && canShift(t) && `\u00d7 ${p.times}`,
    p.smooth && `smoothed over ${p.smooth}`,
    p.keep && `cut to ${between(p.keep, t.xUnit)}`,
  ].filter(Boolean).join(", ");
}

/** Sentences for the methods text. Steps that were taken for only some of the traces say which. */
export function preparation(traces: (Pick<Spectrum, "name" | "kind" | "xUnit"> & Pick<Preparable, "prep" | "averaged">)[]): Sentence[] {
  const all = traces.filter(canPrepare);
  const means = all.filter((t) => t.averaged);
  const single: Told[] = all.filter((t) => !t.averaged);
  for (const t of means) for (const m of t.averaged!) if (!single.some((s) => s.name === m.name)) single.push({ ...m, kind: t.kind, xUnit: t.xUnit });
  return [...steps(single, !means.some((t) => t.prep)), ...means.map((t) => ({ text: `${t.name} is the mean of the spectra of ${list(t.averaged!.map((m) => m.name))}.` })), ...steps(means, false)];
}

type Told = Pick<Spectrum, "name" | "kind" | "xUnit"> & { prep?: Member["prep"] };

/** `alone` when no other traces are around, so that a step taken for all of these was taken for all there are. */
function steps(all: Told[], alone: boolean): Sentence[] {
  const out = new Map<string, { names: string[]; write: (of: string, many: boolean) => string; cites?: Sentence["cites"] }>();
  const add = (key: string, name: string, write: (of: string, many: boolean) => string, cites?: Sentence["cites"]) => {
    const had = out.get(key);
    if (had) had.names.push(name);
    else out.set(key, { names: [name], write, cites });
  };
  // one step at a time over all traces, so that the sentences come in the order the steps were taken
  for (const { name, kind, prep: p } of all) {
    if (!p?.blank) continue;
    const { name: blank, times } = p.blank;
    if (isLight({ kind })) add(`divide ${blank}`, name, (of, many) => `${of} ${many ? "were" : "was"} divided by that of a blank (${blank}).`);
    else add(`blank ${blank} ${times}`, name, (of) => `The spectrum of a blank (${blank})${times === 1 ? "" : `, multiplied by ${times},`} was subtracted from ${lower(of)}.`);
  }
  for (const { name, kind, xUnit, prep: p } of all) if (p?.level && canShift({ kind })) add(`level ${p.level} ${xUnit}`, name, (of) => `The mean from ${between(p.level!, xUnit)} was subtracted from ${lower(of)}, to set the baseline to zero.`);
  for (const { name, kind, prep: p } of all) if (p?.times !== undefined && canShift({ kind })) add(`times ${p.times}`, name, (of, many) => `${of} ${many ? "were" : "was"} multiplied by ${p.times} [to correct for dilution].`);
  for (const { name, prep: p } of all) if (p?.smooth) add(`smooth ${p.smooth}`, name, (of, many) => `${of} ${many ? "were" : "was"} smoothed with a Savitzky\u2013Golay filter of second order over ${p.smooth} readings.`, [CITE.savitzky]);
  return [...out.values()].map(({ names, write, cites }) => {
    const many = names.length > 1;
    const of = alone && names.length === all.length ? (many ? "All spectra" : "The spectrum") : many ? `The spectra of ${list(names)}` : `The spectrum of ${names[0]}`;
    return { text: write(of, many), ...(cites && { cites }) };
  });
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
