import { pointsOf, type Cell, type GivenError } from "./bars";
import type { Crystal } from "./lattice";
import { GIVEN } from "./currents";
import { isElement } from "./scattering";
import { SIZING_NUMBERS, SIZING_TEXTS, type Sizing } from "./sizing";
import { SORPTION_NUMBERS, SORPTION_TEXTS, type Sorption } from "./adsorption";
import { ReadError, type Cycling, type Integrated, type Kind, type Radiation, type Recorded, type XUnit } from "./types";
import { KIND_NAME } from "./labels";
import type { Photo } from "./photo";
import { blankScale, leftOf, setPrep, tidyPrep, type Curve, type Member, type Prep, type Under } from "./prepare";
import type { Points } from "./process";
import type { NoteKind, Spot } from "./notes";
import type { Inset } from "./panels";
import { LINES } from "./palette";
import type { Trace, TraceStyle } from "./trace";
import type { Picture } from "./microscopy";
import { nmrOf, pictureOf, unpackPicture, unpackSpectrum, type PackedPicture, type PackedTrace } from "./pack";
import { dosyFrom, planeFrom } from "./packplane";
import { piecesFrom, type Pieces } from "./pieces";
import { couldWide } from "./units";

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

/** Something that the user wrote or drew on a plot. */
export interface StoredNote {
  /** The kind of plot it stands on. */
  on: string;
  kind: NoteKind;
  text: string;
  color?: string;
  /** Size of the letters, in percent of the figure's own. */
  size: number;
  heads: "end" | "both" | "none";
  dashed: boolean;
  /** The unit of `x`, and how the traces were scaled when `y` was set. */
  unit: XUnit;
  scale?: string;
  at: Spot[];
}

/** The settings of one plot. */
/** Settings of a figure that another one is in the place of. */
export interface Aside {
  unit: XUnit;
  range?: [number, number];
  log: boolean;
  xlabel: string;
  ylabel: string;
  marks?: string;
  xstep?: string;
  ystep?: string;
  /** Whether the horizontal axis is logarithmic, for kinds that can have one. */
  xlog?: boolean;
}

/** How the traces of another tab were plotted when it was left. */
export interface Parked extends Aside {
  /** How the traces were scaled and laid out. Work from before 0.35 doesn't say it for each tab. */
  normalise?: string;
  normaliseChosen?: boolean;
  controls?: Plot["controls"];
  rlabel?: string;
  above?: string;
  gap?: Plot["view"]["gap"];
}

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
    aside?: Aside;
    /** The other tabs, by what is plotted in them. */
    parked?: Record<string, Parked>;
    /** The part of a vertical axis that was chosen, by how the traces were scaled then. */
    heights?: Record<string, [number, number]>;
    /** Ids of the traces that are measured on the right. */
    right?: number[];
    /** The part of the horizontal axis that is left out. */
    gap?: { unit: XUnit; part: [number, number] };
  };
  notes?: StoredNote[];
  structures: StoredStructure[];
  /** Read back by the tools that wrote it. */
  measure?: unknown;
  micrograph?: unknown;
}

export interface Work extends Plot {
  /** When it was written into a file. */
  saved?: string;
  traces: Trace[];
  pictures: Picture[];
  /** The panels of the figure, if it has several. The settings above are then those of the one that was on screen. */
  panels?: (Plot & { wide: boolean; visible: number[]; inset?: Inset })[];
  /** Which one that was, and whether all were shown together. */
  active?: number;
  whole?: boolean;
  /** Crystal structures that the user opened, besides those that the program knows. */
  crystals?: Crystal[];
  /** Read back by the write-up. */
  text?: unknown;
  /** The equations and structures of the other page, and whether that page was on screen. */
  chemistry?: Pieces & { shown?: boolean };
  /** The file that it came from, under whose name it is saved again. It isn't written into the file. */
  name?: string;
}

export const isWork = (top: string): boolean => /^\ufeff?\s*\{\s*"app"\s*:\s*"quantaplot"/.test(top);

/** Which version of the program wrote this file, and when. Before 0.35, the day wasn't written. */
export function writtenBy(source: string): { version: string; at?: Date } | null {
  const said = (key: string) => new RegExp(`"${key}"\\s*:\\s*"([^"]*)"`).exec(source.slice(0, 1000))?.[1];
  const [version, at] = [said("version"), new Date(said("saved") ?? "")];
  return version ? { version, ...(Number.isFinite(at.getTime()) && { at }) } : null;
}

/** Work as it comes out of a file, with its pictures and NMR signals still packed. */
export type StoredWork = Omit<Work, "pictures" | "traces"> & { pictures: PackedPicture[]; traces: PackedTrace[] };

export function writeWork(w: Omit<StoredWork, "traces"> & { traces: (Trace | PackedTrace)[] }, version: string): string {
  const { traces, pictures, name: _, ...rest } = w;
  const head = { app: APP, format: FORMAT, version, about: "Work saved from Quantaplot, https://finnpurcellmilton.github.io/quantaplot/. Open it there to go on with it. The traces are listed under \"traces\", with their numbers under \"x\" and \"y\"." };
  // one trace to a line, which keeps the rest easy to read, and what is whole can be found when the file is damaged
  const lines = traces.map((t) => {
    // the long list of an NMR spectrum is only there to be read by others, as the signal beside it has every digit
    const [x, y] = t.nmr || t.plane || t.dosy ? [Array.from(t.x, (v) => Number(v.toFixed(5))), Array.from(t.y, (v) => Number(v.toPrecision(5)))] : [t.x, t.y];
    // which file it came from is only known while the page is open
    return JSON.stringify({ ...t, x, y, at: undefined, opened: undefined }, (_, v) => (v instanceof Float64Array ? Array.from(v) : v));
  });
  const more = pictures.length ? `,\n "pictures": [\n${pictures.map((p) => JSON.stringify(p)).join(",\n")}\n ]` : "";
  return `${JSON.stringify({ ...head, ...rest }, null, 1).replace(/\n\}$/, "")},\n "traces": [\n${lines.join(",\n")}\n ]${more}\n}\n`;
}

/** Every unit by its name, so that the type check asks for a new one here too. One that is missing would come back as "other". */
const UNITS = { nm: 1, eV: 1, "cm-1": 1, raman: 1, ns: 1, us: 1, ms: 1, min: 1, keV: 1, "2theta": 1, q: 1, ppm: 1, V: 1, C: 1, K: 1, mins: 1, size: 1, lag: 1, mV: 1, "p/p0": 1, kPa: 1, ohm: 1, Hz: 1, BE: 1, h: 1, name: 1, other: 1 } satisfies Record<XUnit, 1>;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, other = ""): string => (typeof v === "string" ? v : other);
const unitFrom = (v: unknown): XUnit => (Object.hasOwn(UNITS, text(v)) ? (v as XUnit) : "other");
const pairFrom = (v: unknown): [number, number] | undefined => (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) && v[0] < v[1] ? [v[0], v[1]] : undefined);

/** What is whole in a file that was cut short or damaged on its way: the settings, which come first, and every line that can still be read. */
function wholeLines(source: string): unknown {
  const parsed = (s: string): unknown => {
    try {
      return JSON.parse(s);
    } catch {
      return null;
    }
  };
  const first = /,\r?\n "traces": \[\r?\n/.exec(source);
  const head = first && parsed(`${source.slice(0, first.index)}\n}`);
  if (!first || !isObject(head)) return null;
  const [traces, pictures]: unknown[][] = [[], []];
  let into = traces;
  for (const line of source.slice(first.index + first[0].length).split(/\r?\n/)) {
    if (line.startsWith(' "pictures"')) into = pictures;
    // of one that is broken, the name can say which it was
    else if (line.startsWith("{")) into.push(parsed(line.replace(/,$/, "")) ?? { name: parsed(/"name":("(?:[^"\\]|\\.)*")/.exec(line)?.[1] ?? "") });
  }
  return { ...head, traces, pictures };
}

/** Read each of them. One that is damaged is left out, and `lost` says which. */
function each<T>(list: unknown, read: (v: Record<string, unknown>, i: number) => T, lost: string[]): T[] {
  return (Array.isArray(list) ? list : []).flatMap((v, i) => {
    try {
      return [read(isObject(v) ? v : {}, i)];
    } catch (e) {
      lost.push((e as Error).message);
      return [];
    }
  });
}

/** Read saved work back, with its numbers unpacked. What can't be read is left out, and `lost` says what that was. */
export async function openWork(source: string): Promise<{ work: Work; lost: string[] }> {
  const { traces, pictures, lost, ...rest } = readWork(source);
  const seen = await Promise.all(pictures.map((p) => unpackPicture(p).catch((e: Error) => void lost.push(e.message))));
  const work: Work = { ...rest, traces: await Promise.all(traces.map(unpackSpectrum)), pictures: seen.filter((p) => p !== undefined) };
  if (lost.length && !work.traces.length && !work.pictures.length && !work.chemistry) throw new ReadError(lost[0]);
  return { work, lost };
}

/** Somebody may have edited the file, so nothing in it is taken on trust. */
export function readWork(source: string): StoredWork & { lost: string[] } {
  const lost: string[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(source.replace(/^\ufeff/, ""));
  } catch {
    raw = wholeLines(source.replace(/^\ufeff/, ""));
    if (!raw) throw new ReadError("This saved work is damaged and couldn't be read.");
  }
  if (!isObject(raw) || raw.app !== APP || !Array.isArray(raw.traces)) throw new ReadError("This isn't work saved from Quantaplot.");
  if (Number(raw.format) > FORMAT) throw new ReadError("This was saved by a newer version of Quantaplot. Reload the page to get it, then try again.");
  const panels = Array.isArray(raw.panels) ? raw.panels.filter(isObject) : [];
  const chemistry = piecesFrom(raw.chemistry);
  const [oldest, older] = [isBefore(text(raw.version), [0, 17, 1]), isBefore(text(raw.version), [0, 35, 0])];
  const traces = each(raw.traces, (t, i) => traceFrom(t, i, oldest), lost);
  if (older) traces.forEach(blankAgain);
  const pictures = each(raw.pictures, pictureOf, lost);
  if (!/\}\s*$/.test(source)) lost.push("The end of this file is missing, so there may have been more in it. Look for another copy of it.");
  return {
    traces,
    pictures,
    lost,
    ...plotFrom(raw, older),
    ...(panels.length > 1 && {
      panels: panels.map((p) => ({ ...plotFrom(p, older), wide: p.wide === true, ...(isObject(p.inset) && { inset: insetFrom(p.inset) }), visible: (Array.isArray(p.visible) ? p.visible : []).filter((v) => Number.isInteger(v)) })),
      active: Number.isInteger(raw.active) ? (raw.active as number) : 0,
      whole: raw.whole === true,
    }),
    ...(Array.isArray(raw.crystals) && raw.crystals.length > 0 && { crystals: raw.crystals.filter(isObject).flatMap(crystalFrom) }),
    text: raw.text,
    ...(chemistry && { chemistry: { ...chemistry, shown: (raw.chemistry as { shown?: unknown }).shown === true } }),
  };
}

const asideFrom = (a: Record<string, unknown>, older: boolean): Aside => ({ unit: unitFrom(a.unit), range: pairFrom(a.range), log: a.log === true, xlabel: text(a.xlabel), ylabel: text(a.ylabel), ...(text(a.marks) && { marks: text(a.marks) }), ...(text(a.xstep) && { xstep: text(a.xstep) }), ...(text(a.ystep) && { ystep: text(a.ystep) }), ...(typeof a.xlog === "boolean" && { xlog: a.xlog && (!older || couldWide(unitFrom(a.unit))) }) });
/** Before 0.35, the page took the highest points of absorption and emission by itself, and now it may take the first bands. Such work stays as it was. */
const chosen = (v: Record<string, unknown>, group: string, older: boolean): boolean => v.normaliseChosen === true || (older && group === "photon" && v.normalise === "max");
const parkedFrom = (p: Record<string, unknown>, group: string, older: boolean): Parked => ({ ...asideFrom(p, older), ...(isObject(p.controls) && { normalise: text(p.normalise, "none"), normaliseChosen: chosen(p, group, older), controls: controlsFrom(p.controls) }), ...(text(p.rlabel) && { rlabel: text(p.rlabel) }), ...(text(p.above) && { above: text(p.above) }), ...gapFrom(p.gap) });
const gapFrom = (g: unknown): { gap?: Parked["gap"] } => (isObject(g) && pairFrom(g.part) ? { gap: { unit: unitFrom(g.unit), part: pairFrom(g.part)! } } : {});

const controlsFrom = (v: unknown): Plot["controls"] => (isObject(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string | boolean] => typeof e[1] === "string" || typeof e[1] === "boolean")) : {});

function plotFrom(raw: Record<string, unknown>, older: boolean): Plot {
  const view = isObject(raw.view) ? raw.view : {};
  const aside = isObject(view.aside) ? view.aside : undefined;
  const controls = controlsFrom(raw.controls);
  return {
    controls: older && !couldWide(unitFrom(view.unit)) ? { ...controls, ...(controls.xlog && { xlog: false }) } : controls,
    view: {
      group: text(view.group, "photon"),
      unit: unitFrom(view.unit),
      range: pairFrom(view.range),
      normalise: text(view.normalise, "none"),
      normaliseChosen: chosen(view, text(view.group, "photon"), older),
      aside: aside && asideFrom(aside, older),
      ...(isObject(view.parked) && { parked: Object.fromEntries(Object.entries(view.parked).flatMap(([g, p]) => (isObject(p) ? [[g, parkedFrom(p, g, older)]] : []))) }),
      ...(isObject(view.heights) && { heights: Object.fromEntries(Object.entries(view.heights).flatMap(([k, v]) => { const p = pairFrom(v); return p ? [[k, p]] : []; })) }),
      ...(Array.isArray(view.right) && { right: view.right.filter((v): v is number => Number.isInteger(v)) }),
      ...gapFrom(view.gap),
    },
    ...(Array.isArray(raw.notes) && { notes: raw.notes.filter(isObject).flatMap(noteFrom) }),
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

const shares = (v: unknown): [number, number] | undefined => (Array.isArray(v) && v.length === 2 && v.every((s) => typeof s === "number" && s >= -0.5 && s <= 1.5) ? [v[0], v[1]] : undefined);
const between = (v: unknown, lo: number, hi: number, other: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(Math.max(v, lo), hi) : other);

function insetFrom(i: Record<string, unknown>): Inset {
  const at = shares(i.at);
  return { size: between(i.size, 0.15, 0.9, 0.42), ...(at && { at }), ...(typeof i.ratio === "number" && { ratio: between(i.ratio, 0.2, 3, 0.76) }) };
}

const NOTES: Record<NoteKind, number> = { text: 1, arrow: 2, box: 2, ring: 2, part: 2, upright: 1, level: 1 };

/** A note, or nothing where it doesn't say where it stands. */
function noteFrom(n: Record<string, unknown>): StoredNote[] {
  const kind = text(n.kind) as NoteKind;
  const at = (Array.isArray(n.at) ? n.at : []).filter(isObject).flatMap((s): Spot[] => {
    const [x, y, share] = [finite(s.x), finite(s.y), finite(s.share)];
    return x === undefined || (y === undefined && share === undefined) ? [] : [{ x, ...(y !== undefined && { y }), ...(share !== undefined && { share }) }];
  });
  if (!Object.hasOwn(NOTES, kind) || at.length !== NOTES[kind]) return [];
  const heads = (["end", "both", "none"] as const).find((h) => h === n.heads) ?? "end";
  return [{ on: text(n.on), kind, text: text(n.text), ...(hex(n.color) && { color: hex(n.color) }), size: between(n.size, 30, 400, 100), heads, dashed: n.dashed === true, unit: unitFrom(n.unit), ...(text(n.scale) && { scale: text(n.scale) }), at }];
}

/** Two columns of numbers, or null when they can't be a trace. */
function pointsFrom(v: Record<string, unknown>): Points | null {
  const numbers = (a: unknown) => (Array.isArray(a) ? Float64Array.from(a, (n) => (typeof n === "number" ? n : NaN)) : new Float64Array());
  const [x, y] = [numbers(v.x), numbers(v.y)];
  if (!x.length || x.length !== y.length || x.some((q, k) => !Number.isFinite(q) || (k > 0 && q < x[k - 1]))) return null;
  const errors = numbers(v.errors);
  const called = Array.isArray(v.called) && v.called.length === x.length ? v.called.map((s) => text(s)) : null;
  return { x, y, ...(errors.length === x.length && { errors }), ...(called && { called }) };
}

const finite = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const hex = (v: unknown): string | undefined => (/^#[\da-f]{6}$/i.test(text(v)) ? text(v) : undefined);

/** How points were taken from other traces. Version 0.34 and before kept them from the tool Series without a word about it. */
const takenFrom = (t: Record<string, unknown>): string =>
  text(t.taken) || (t.source === "Series" && t.xUnit === "other" ? `The points of \u201c${text(t.name)}\u201d were taken from [which samples].` : "");

/** How the user wanted a trace drawn, as far as that can be read. */
function styleFrom(s: Record<string, unknown>): TraceStyle | undefined {
  const width = finite(s.width);
  const out: TraceStyle = {
    ...(Object.hasOwn(LINES, text(s.line)) && { line: s.line as TraceStyle["line"] }),
    ...(width !== undefined && width >= 0.1 && width <= 20 && { width }),
    ...(["line", "points", "both"].includes(text(s.marks)) && { marks: s.marks as TraceStyle["marks"] }),
    ...(Number.isInteger(s.shape) && (s.shape as number) >= 0 && (s.shape as number) < 4 && { shape: s.shape as number }),
    ...(s.hollow === true && { hollow: true }),
    ...(s.shade === true && { shade: true }),
    ...(["solid", "tint", "open", "stripes"].includes(text(s.fill)) && { fill: s.fill as TraceStyle["fill"] }),
  };
  return Object.keys(out).length ? out : undefined;
}
const kindFrom = (v: unknown): Kind => (Object.hasOwn(KIND_NAME, text(v)) ? (v as Kind) : "other");

/** How a trace was prepared. A step that can't be read is left out. */
/** Another trace that this one was corrected with. */
function curveFrom(v: unknown): Curve | undefined {
  const points = isObject(v) ? pointsFrom(v) : null;
  return points && isObject(v) ? { ...(finite(v.id) !== undefined && { id: finite(v.id) }), name: text(v.name), xUnit: unitFrom(v.xUnit), ...points } : undefined;
}
const above = (v: unknown): number | undefined => (typeof v === "number" && v > 0 && v < Infinity ? v : undefined);
function underFrom(v: unknown): Under | undefined {
  if (!isObject(v)) return undefined;
  const [width, range, power] = [above(v.width), pairFrom(v.range), finite(v.power)];
  if (v.way === "smooth" && width) return { way: "smooth", width };
  return v.way === "scatter" && range ? { way: "scatter", range, ...(power !== undefined && { power }) } : undefined;
}

function prepFrom(p: Record<string, unknown>): Prep | undefined {
  const smooth = finite(p.smooth);
  const b = isObject(p.blank) ? p.blank : null;
  const points = b && pointsFrom(b);
  const [response, inner] = [curveFrom(p.response), curveFrom(p.inner)];
  const i = isObject(p.inner) ? p.inner : {};
  const c = isObject(p.charge) ? p.charge : {};
  return tidyPrep({
    charge: finite(c.at) !== undefined && finite(c.to) !== undefined ? { line: text(c.line), at: finite(c.at)!, to: finite(c.to)! } : undefined,
    spikes: above(p.spikes),
    response: response && { ...response, divide: (p.response as { divide?: unknown }).divide === true },
    inner: inner && above(i.fixed) ? { ...inner, path: above(i.path) ?? 1, cell: above(i.cell) ?? 1, fixed: above(i.fixed)! } : undefined,
    blank: b && points ? { id: finite(b.id), name: text(b.name), kind: kindFrom(b.kind), yUnit: text(b.yUnit), times: finite(b.times) ?? 1, ...(b.corrected === true && { corrected: true }), ...points } : undefined,
    resistance: above(p.resistance),
    down: typeof p.down === "boolean" ? p.down : undefined,
    against: isObject(p.against) && text(p.against.to) && finite(p.against.shift) !== undefined ? { from: text(p.against.from), to: text(p.against.to), shift: finite(p.against.shift)!, ...(finite(p.against.pH) !== undefined && { pH: finite(p.against.pH) }), ...(finite(p.against.at) !== undefined && { at: finite(p.against.at) }) } : undefined,
    flip: p.flip === true || undefined,
    area: above(p.area),
    mass: above(p.mass),
    whole: finite(p.whole),
    under: underFrom(p.under),
    level: pairFrom(p.level),
    times: finite(p.times),
    smooth: smooth !== undefined && smooth >= 5 && smooth % 2 === 1 ? smooth : undefined,
    keep: pairFrom(p.keep),
  });
}

function memberFrom(m: Record<string, unknown>): Member {
  const p = isObject(m.prep) ? m.prep : null;
  const b = p && isObject(p.blank) ? p.blank : null;
  const [r, i] = [p && isObject(p.response) ? p.response : null, p && isObject(p.inner) ? p.inner : null];
  return {
    name: text(m.name),
    ...(p && {
      prep: {
        ...prepFrom({ ...p, blank: undefined, response: undefined, inner: undefined }),
        ...(b && { blank: { name: text(b.name), times: finite(b.times) ?? 1 } }),
        ...(r && { response: { name: text(r.name), divide: r.divide === true } }),
        ...(i && above(i.fixed) && { inner: { name: text(i.name), path: above(i.path) ?? 1, cell: above(i.cell) ?? 1, fixed: above(i.fixed)! } }),
      },
    }),
  };
}

/** The names and values of a bar chart. A value that can't be read is left out. */
function cellsFrom(v: unknown): Cell[] {
  const seen = new Set<string>();
  return (Array.isArray(v) ? v : []).filter(isObject).flatMap((c) => {
    const name = text(c.name);
    if (seen.has(name)) return [];
    seen.add(name);
    const [error, n] = [finite(c.error), finite(c.n)];
    return [{ name, values: (Array.isArray(c.values) ? c.values : []).filter((q): q is number => Number.isFinite(q)), ...(error !== undefined && error >= 0 && { error }), ...(n !== undefined && n >= 1 && { n }) }];
  });
}

/** Was this version of the program out before that one? */
export function isBefore(version: string, that: [number, number, number]): boolean {
  const own = /^(\d+)\.(\d+)\.(\d+)/.exec(version)?.slice(1).map(Number);
  if (!own) return false;
  const k = own.findIndex((v, i) => v !== that[i]);
  return k >= 0 && own[k] < that[k];
}

/** Before 0.35, a blank in another unit was taken off as if it were in the same one, such as AU from mAU. */
function blankAgain(t: PackedTrace): void {
  const b = t.prep?.blank;
  const scale = b && blankScale(t, b);
  if (!b || scale === 1) return;
  setPrep(t, { ...t.prep, ...(scale === undefined && { blank: undefined }) });
  t.warnings.push(`The blank ${b.name} is in another unit than this trace, which this program didn't notice before version 0.35. ${scale === undefined ? "It isn't subtracted any more" : "It was converted and subtracted anew"}, so what was measured here has changed.`);
}

function traceFrom(t: Record<string, unknown>, i: number, older = false): PackedTrace {
  const cells = t.xUnit === "name" ? cellsFrom(t.cells) : null;
  const points = cells ? pointsOf(cells) : pointsFrom(t);
  const raw = isObject(t.raw) ? pointsFrom(t.raw) : undefined;
  if (!points || raw === null) throw new ReadError(`Trace ${i + 1}${text(t.name) && ` (${text(t.name)})`} is damaged in this saved work and can't be shown.`);
  const prep = raw && isObject(t.prep) ? prepFrom(t.prep) : undefined;
  const shifts = t.xUnit === "ppm";
  const plane = shifts ? planeFrom(t.plane, older) : undefined;
  const dosy = shifts && !plane ? dosyFrom(t.dosy) : undefined;
  const nmr = shifts && !plane && !dosy ? nmrOf(t.nmr) : undefined;
  const lost = shifts && !plane && !dosy && (isObject(t.plane) || isObject(t.dosy));
  const trace: PackedTrace = {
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
    ...(text(t.yUnitSaid) in GIVEN && { yUnitSaid: text(t.yUnitSaid) }),
    xTitle: text(t.xTitle) || undefined,
    yTitle: text(t.yTitle) || undefined,
    ...(text(t.seriesTitle) && { seriesTitle: text(t.seriesTitle) }),
    hidden: t.hidden === true || undefined,
    visible: t.visible === true,
    recorded: isObject(t.recorded) ? recordedFrom(t.recorded) : undefined,
    ...(cells && { cells }),
    ...(nmr && { nmr }),
    ...(plane && { plane }),
    ...(dosy && { dosy }),
    ...(["sd", "se", "ci"].includes(text(t.given)) && { given: t.given as GivenError }),
    radiation: isObject(t.radiation) ? radiationFrom(t.radiation) : undefined,
    calculated: text(t.calculated) || undefined,
    ...(takenFrom(t) && { taken: takenFrom(t) }),
    ...(Array.isArray(t.integrated) && { integrated: t.integrated.filter(isObject).flatMap(integratedFrom) }),
    ...(text(t.channel) && { channel: text(t.channel) }),
    fixed: finite(t.fixed),
    samples: t.samples === true || undefined,
    scan: text(t.scan) || undefined,
    loop: text(t.loop) || undefined,
    ...(above(t.cycle) && { cycle: above(t.cycle) }),
    ...(typeof t.down === "boolean" && { down: t.down }),
    ...clockFrom(t.clock, raw ?? points),
    ...hertzFrom(t.hertz, raw ?? points),
    ...cyclingFrom(t.cycling, raw ?? points),
    ...(isObject(t.photo) && { photo: photoFrom(t.photo, raw ?? points) }),
    ...(above(t.slope) && { slope: above(t.slope) }),
    ...((t.exo === "up" || t.exo === "down") && { exo: t.exo }),
    ...told<Sizing, "sizing">("sizing", t.sizing, SIZING_NUMBERS, SIZING_TEXTS),
    ...told<Sorption, "gas">("gas", t.gas, SORPTION_NUMBERS, SORPTION_TEXTS),
    warnings: [...(Array.isArray(t.warnings) ? t.warnings.filter((w): w is string => typeof w === "string") : []), ...(lost ? ["What this saved work says about the two-dimensional spectrum is damaged, so only an outline of it is left."] : [])],
    slot: Number.isInteger(t.slot) && (t.slot as number) >= 0 ? (t.slot as number) : undefined,
    color: hex(t.color),
    ...(isObject(t.style) && styleFrom(t.style) && { style: styleFrom(t.style) }),
  };
  // before 0.35, a blank that couldn't be used kept all other steps from being taken as well, though they were said to be
  if (trace.prep && leftOf(trace).length) setPrep(trace, trace.prep);
  return trace;
}

/** What an instrument said about particles or about an isotherm, as far as it makes sense. */
function told<T, K extends string>(as: K, v: unknown, numbers: readonly string[], texts: readonly string[]): { [k in K]?: T } {
  if (typeof v !== "object" || v === null) return {};
  const o = v as Record<string, unknown>;
  const all = [...numbers.filter((k) => typeof o[k] === "number" && Number.isFinite(o[k])), ...texts.filter((k) => typeof o[k] === "string")];
  return all.length ? ({ [as]: Object.fromEntries(all.map((k) => [k, o[k]])) } as { [k in K]?: T }) : {};
}

/** The times of the readings, or nothing where there isn't one for each. */
function clockFrom(v: unknown, { x }: Points): { clock?: Float64Array } {
  return Array.isArray(v) && v.length === x.length && v.every(Number.isFinite) ? { clock: Float64Array.from(v) } : {};
}

/** The frequencies of an impedance spectrum, one for each of its readings. */
function hertzFrom(v: unknown, { x }: Points): { hertz?: Float64Array } {
  return Array.isArray(v) && v.length === x.length && v.every((f) => Number.isFinite(f) && f > 0) ? { hertz: Float64Array.from(v) } : {};
}

/** What flowed through a battery at each of its readings. */
function cyclingFrom(v: unknown, { x }: Points): { cycling?: Cycling } {
  if (!isObject(v)) return {};
  const [amps, passed] = [v.amps, v.passed].map((q) => (Array.isArray(q) && q.length === x.length && q.every(Number.isFinite) ? Float64Array.from(q) : undefined));
  return amps && passed ? { cycling: { amps, passed, counted: v.counted === true } } : {};
}

/** What a file said about a photoelectron spectrum. */
function photoFrom(v: Record<string, unknown>, { x }: Points): Photo {
  const passed = Array.isArray(v.passed) && v.passed.length === x.length && v.passed.every((q) => Number.isFinite(q) && q > 0) ? Float64Array.from(v.passed) : undefined;
  return {
    ...(above(v.photon) && { photon: above(v.photon) }),
    ...(typeof v.guessed === "boolean" && { guessed: v.guessed }),
    ...Object.fromEntries((["region", "sample", "at"] as const).flatMap((k) => (text(v[k]) ? [[k, text(v[k])]] : []))),
    ...(passed && { passed }),
    ...(above(v.count) && { count: above(v.count) }),
    ...(above(v.pass) && { pass: above(v.pass) }),
    ...Object.fromEntries((["mono", "flood", "apart", "kinetic"] as const).flatMap((k) => (v[k] === true ? [[k, true]] : []))),
    ...(["line", "background", "sum"].includes(v.part as string) && { part: v.part as Photo["part"] }),
  };
}

/** A peak that the program of the instrument measured. */
function integratedFrom(q: Record<string, unknown>): Integrated[] {
  const [t, area, height, from, to] = [q.t, q.area, q.height, q.from, q.to].map(finite);
  return t === undefined || area === undefined ? [] : [{ t, area, ...(height !== undefined && { height }), ...(from !== undefined && to !== undefined && from < to && { from, to }), ...(text(q.name) && { name: text(q.name) }) }];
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

const recordedFrom = (r: Record<string, unknown>): Recorded => Object.fromEntries(Object.entries(r).filter(([k, v]) => (k === "scans" || k === "increments" || k === "sampled" ? typeof v === "number" && Number.isFinite(v) && v > 0 : k === "baseline" || k === "simulated" || k === "corrected" ? typeof v === "boolean" : typeof v === "string")));
