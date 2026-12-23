import type { Crystal } from "./lattice";
import { isElement } from "./scattering";
import { ReadError, type Kind, type Radiation, type Recorded, type XUnit } from "./types";
import { KIND_NAME } from "./labels";
import { tidyPrep, type Member, type Prep } from "./prepare";
import type { Points } from "./process";
import type { Trace } from "./trace";
import type { Picture } from "./microscopy";
import { pictureOf, type PackedPicture } from "./pack";
import { piecesFrom, type Pieces } from "./pieces";

/*
 * Saved work: a text file in JSON that holds the traces themselves and everything set on the page. The numbers are
 * written in full, so anybody can read them from it without this program.
 */

const APP = "quantaplot";
/** Raised when older versions of the program could no longer read the file. */
const FORMAT = 1;

export interface StoredStructure {
  name: string;
  named: boolean;
  molfile: string;
  size: number;
  at: Record<string, [number, number]>;
}

/** The settings of one plot. */
export interface Plot {
  /** By the name of their control. */
  controls: Record<string, string | boolean>;
  view: {
    group: string;
    unit: XUnit;
    range?: [number, number];
    normalise: string;
    normaliseChosen: boolean;
    /** Settings of the ordinary figure, while a tool's own plot is in its place. */
    aside?: { unit: XUnit; range?: [number, number]; log: boolean; xlabel: string; ylabel: string; marks?: string };
  };
  structures: StoredStructure[];
  /** Read back by the tools that wrote it. */
  measure?: unknown;
  micrograph?: unknown;
}

export interface Work extends Plot {
  traces: Trace[];
  pictures: Picture[];
  /** The panels of the figure, if it has several. The settings above are then those of the one that was on screen. */
  panels?: (Plot & { wide: boolean; visible: number[] })[];
  /** Which one that was, and whether all were shown together. */
  active?: number;
  whole?: boolean;
  /** Crystal structures that the user opened, besides those that the program knows. */
  crystals?: Crystal[];
  /** Read back by the write-up. */
  text?: unknown;
  /** The equations and structures of the other page, and whether that page was on screen. */
  chemistry?: Pieces & { shown?: boolean };
}

export const isWork = (top: string): boolean => /^\ufeff?\s*\{\s*"app"\s*:\s*"quantaplot"/.test(top);

/** Work as it comes out of a file, with its pictures still packed. */
export type StoredWork = Omit<Work, "pictures"> & { pictures: PackedPicture[] };

export function writeWork(w: StoredWork, version: string): string {
  const { traces, pictures, ...rest } = w;
  const head = { app: APP, format: FORMAT, version, about: "Work saved from Quantaplot, https://finnpurcellmilton.github.io/quantaplot/. Open it there to go on with it. The traces are listed under \"traces\", with their numbers under \"x\" and \"y\"." };
  // one trace to a line, which keeps the rest easy to read
  const lines = traces.map((t) => JSON.stringify(t, (_, v) => (v instanceof Float64Array ? Array.from(v) : v)));
  const more = pictures.length ? `,\n "pictures": [\n${pictures.map((p) => JSON.stringify(p)).join(",\n")}\n ]` : "";
  return `${JSON.stringify({ ...head, ...rest }, null, 1).replace(/\n\}$/, "")},\n "traces": [\n${lines.join(",\n")}\n ]${more}\n}\n`;
}

const UNITS: XUnit[] = ["nm", "eV", "cm-1", "raman", "ns", "us", "ms", "keV", "2theta", "q", "other"];
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, other = ""): string => (typeof v === "string" ? v : other);
const unitFrom = (v: unknown): XUnit => (UNITS.includes(v as XUnit) ? (v as XUnit) : "other");
const pairFrom = (v: unknown): [number, number] | undefined => (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) && v[0] < v[1] ? [v[0], v[1]] : undefined);

/** Read saved work back. Somebody may have edited the file, so nothing in it is taken on trust. */
export function readWork(source: string): StoredWork {
  let raw: unknown;
  try {
    raw = JSON.parse(source.replace(/^\ufeff/, ""));
  } catch {
    throw new ReadError("This saved work is damaged and couldn't be read.");
  }
  if (!isObject(raw) || raw.app !== APP || !Array.isArray(raw.traces)) throw new ReadError("This isn't work saved from Quantaplot.");
  if (Number(raw.format) > FORMAT) throw new ReadError("This was saved by a newer version of Quantaplot. Reload the page to get it, then try again.");
  const panels = Array.isArray(raw.panels) ? raw.panels.filter(isObject) : [];
  const chemistry = piecesFrom(raw.chemistry);
  return {
    traces: raw.traces.filter(isObject).map(traceFrom),
    pictures: (Array.isArray(raw.pictures) ? raw.pictures.filter(isObject) : []).map(pictureOf),
    ...plotFrom(raw),
    ...(panels.length > 1 && {
      panels: panels.map((p) => ({ ...plotFrom(p), wide: p.wide === true, visible: (Array.isArray(p.visible) ? p.visible : []).filter((v) => Number.isInteger(v)) })),
      active: Number.isInteger(raw.active) ? (raw.active as number) : 0,
      whole: raw.whole === true,
    }),
    ...(Array.isArray(raw.crystals) && raw.crystals.length > 0 && { crystals: raw.crystals.filter(isObject).flatMap(crystalFrom) }),
    text: raw.text,
    ...(chemistry && { chemistry: { ...chemistry, shown: (raw.chemistry as { shown?: unknown }).shown === true } }),
  };
}

function plotFrom(raw: Record<string, unknown>): Plot {
  const view = isObject(raw.view) ? raw.view : {};
  const aside = isObject(view.aside) ? view.aside : undefined;
  return {
    controls: isObject(raw.controls) ? Object.fromEntries(Object.entries(raw.controls).filter((e): e is [string, string | boolean] => typeof e[1] === "string" || typeof e[1] === "boolean")) : {},
    view: {
      group: text(view.group, "photon"),
      unit: unitFrom(view.unit),
      range: pairFrom(view.range),
      normalise: text(view.normalise, "none"),
      normaliseChosen: view.normaliseChosen === true,
      aside: aside && { unit: unitFrom(aside.unit), range: pairFrom(aside.range), log: aside.log === true, xlabel: text(aside.xlabel), ylabel: text(aside.ylabel), ...(text(aside.marks) && { marks: text(aside.marks) }) },
    },
    structures: (Array.isArray(raw.structures) ? raw.structures : []).filter(isObject).map((s) => ({
      name: text(s.name),
      named: s.named === true,
      molfile: text(s.molfile),
      size: typeof s.size === "number" ? Math.min(Math.max(s.size, 10), 400) : 100,
      at: Object.fromEntries(Object.entries(isObject(s.at) ? s.at : {}).filter((e): e is [string, [number, number]] => Array.isArray(e[1]) && e[1].length === 2 && e[1].every(Number.isFinite))),
    })),
    measure: raw.measure,
    micrograph: raw.micrograph,
  };
}

/** Two columns of numbers, or null when they can't be a trace. */
function pointsFrom(v: Record<string, unknown>): Points | null {
  const numbers = (a: unknown) => (Array.isArray(a) ? Float64Array.from(a, (n) => (typeof n === "number" ? n : NaN)) : new Float64Array());
  const [x, y] = [numbers(v.x), numbers(v.y)];
  return !x.length || x.length !== y.length || x.some((q, k) => !Number.isFinite(q) || (k > 0 && q < x[k - 1])) ? null : { x, y };
}

const finite = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const kindFrom = (v: unknown): Kind => (Object.hasOwn(KIND_NAME, text(v)) ? (v as Kind) : "other");

/** How a trace was prepared. A step that can't be read is left out. */
function prepFrom(p: Record<string, unknown>): Prep | undefined {
  const smooth = finite(p.smooth);
  const b = isObject(p.blank) ? p.blank : null;
  const points = b && pointsFrom(b);
  return tidyPrep({
    blank: b && points ? { id: finite(b.id), name: text(b.name), kind: kindFrom(b.kind), yUnit: text(b.yUnit), times: finite(b.times) ?? 1, ...points } : undefined,
    level: pairFrom(p.level),
    times: finite(p.times),
    smooth: smooth !== undefined && smooth >= 5 && smooth % 2 === 1 ? smooth : undefined,
    keep: pairFrom(p.keep),
  });
}

function memberFrom(m: Record<string, unknown>): Member {
  const p = isObject(m.prep) ? m.prep : null;
  const b = p && isObject(p.blank) ? p.blank : null;
  return { name: text(m.name), ...(p && { prep: { ...prepFrom({ ...p, blank: undefined }), ...(b && { blank: { name: text(b.name), times: finite(b.times) ?? 1 } }) } }) };
}

function traceFrom(t: Record<string, unknown>, i: number): Trace {
  const points = pointsFrom(t);
  const raw = isObject(t.raw) ? pointsFrom(t.raw) : undefined;
  if (!points || raw === null) throw new ReadError(`The numbers of trace ${i + 1} are damaged in this saved work.`);
  const prep = raw && isObject(t.prep) ? prepFrom(t.prep) : undefined;
  return {
    id: Number.isInteger(t.id) ? (t.id as number) : i + 1,
    name: text(t.name),
    source: text(t.source),
    kind: kindFrom(t.kind),
    // without a way to say what was done to them, the recorded readings are the ones to trust
    ...(raw && !prep ? raw : points),
    ...(raw && prep && { raw, prep }),
    ...(Array.isArray(t.averaged) && { averaged: t.averaged.filter(isObject).map(memberFrom) }),
    xUnit: unitFrom(t.xUnit),
    yUnit: text(t.yUnit),
    xUnitGuessed: t.xUnitGuessed === true || undefined,
    xTitle: text(t.xTitle) || undefined,
    yTitle: text(t.yTitle) || undefined,
    hidden: t.hidden === true || undefined,
    visible: t.visible === true,
    recorded: isObject(t.recorded) ? recordedFrom(t.recorded) : undefined,
    radiation: isObject(t.radiation) ? radiationFrom(t.radiation) : undefined,
    calculated: text(t.calculated) || undefined,
    fixed: finite(t.fixed),
    scan: text(t.scan) || undefined,
    warnings: Array.isArray(t.warnings) ? t.warnings.filter((w) => typeof w === "string") : [],
    slot: Number.isInteger(t.slot) && (t.slot as number) >= 0 ? (t.slot as number) : undefined,
    color: /^#[\da-f]{6}$/i.test(text(t.color)) ? text(t.color) : undefined,
  };
}

function radiationFrom(r: Record<string, unknown>): Radiation | undefined {
  const wave = (v: unknown) => (typeof v === "number" && v > 0.01 && v < 50 ? v : undefined);
  const first = wave(r.first);
  return first === undefined ? undefined : { first, second: wave(r.second), tube: text(r.tube) || undefined, guessed: typeof r.guessed === "boolean" ? r.guessed : undefined };
}

const symbol = (v: unknown): string | null => (typeof v === "string" && isElement(v) ? v : null);

/** Crystals that the user opened. One that can't be read is left out. */
function crystalFrom(c: Record<string, unknown>): Crystal[] {
  const numbers = (v: unknown, n: number): number[] | null => (Array.isArray(v) && v.length === n && v.every(Number.isFinite) ? v : null);
  const cell = numbers(c.cell, 6);
  if (!cell || !cell.slice(0, 3).every((v) => v > 0.1 && v < 50) || !cell.slice(3).every((v) => v > 10 && v < 170) || !text(c.name)) return [];
  const atoms = (Array.isArray(c.atoms) ? c.atoms : []).filter(isObject).flatMap((a) => {
    const [element, at, share] = [symbol(a.element), numbers(a.at, 3), finite(a.share)];
    return element && at && share !== undefined && share > 0 && share <= 1 ? [{ element, share, at: at as [number, number, number] }] : [];
  });
  return atoms.length && atoms.length < 5000 ? [{ name: text(c.name), source: text(c.source), cell, atoms }] : [];
}

const recordedFrom = (r: Record<string, unknown>): Recorded => Object.fromEntries(Object.entries(r).filter(([k, v]) => (k === "scans" ? typeof v === "number" : k === "baseline" || k === "simulated" ? typeof v === "boolean" : typeof v === "string")));
