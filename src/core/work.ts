import { ReadError, type Kind, type Recorded, type XUnit } from "./types";
import { KIND_NAME } from "./labels";
import type { Trace } from "./trace";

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

export interface Work {
  traces: Trace[];
  /** Settings of the figure, by the name of their control. */
  controls: Record<string, string | boolean>;
  view: {
    group: string;
    unit: XUnit;
    range?: [number, number];
    normalise: string;
    normaliseChosen: boolean;
    /** Settings of the ordinary figure, while a tool's own plot is in its place. */
    aside?: { unit: XUnit; range?: [number, number]; log: boolean; xlabel: string; ylabel: string };
  };
  structures: StoredStructure[];
  /** These two are read back by the panels that wrote them. */
  measure?: unknown;
  text?: unknown;
}

export const isWork = (top: string): boolean => /^\ufeff?\s*\{\s*"app"\s*:\s*"quantaplot"/.test(top);

export function writeWork(w: Work, version: string): string {
  const { traces, ...rest } = w;
  const head = { app: APP, format: FORMAT, version, about: "Work saved from Quantaplot, https://finnpurcellmilton.github.io/quantaplot/. Open it there to go on with it. The traces are listed under \"traces\", with their numbers under \"x\" and \"y\"." };
  // one trace to a line, which keeps the rest easy to read
  const lines = traces.map((t) => JSON.stringify({ ...t, x: Array.from(t.x), y: Array.from(t.y) }));
  return `${JSON.stringify({ ...head, ...rest }, null, 1).replace(/\n\}$/, "")},\n "traces": [\n${lines.join(",\n")}\n ]\n}\n`;
}

const UNITS: XUnit[] = ["nm", "eV", "cm-1", "raman", "ns", "us", "ms", "other"];
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, other = ""): string => (typeof v === "string" ? v : other);
const unitFrom = (v: unknown): XUnit => (UNITS.includes(v as XUnit) ? (v as XUnit) : "other");
const pairFrom = (v: unknown): [number, number] | undefined => (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) && v[0] < v[1] ? [v[0], v[1]] : undefined);

/** Read saved work back. Somebody may have edited the file, so nothing in it is taken on trust. */
export function readWork(source: string): Work {
  let raw: unknown;
  try {
    raw = JSON.parse(source.replace(/^\ufeff/, ""));
  } catch {
    throw new ReadError("This saved work is damaged and couldn't be read.");
  }
  if (!isObject(raw) || raw.app !== APP || !Array.isArray(raw.traces)) throw new ReadError("This isn't work saved from Quantaplot.");
  if (Number(raw.format) > FORMAT) throw new ReadError("This was saved by a newer version of Quantaplot. Reload the page to get it, then try again.");
  const view = isObject(raw.view) ? raw.view : {};
  const aside = isObject(view.aside) ? view.aside : undefined;
  return {
    traces: raw.traces.filter(isObject).map(traceFrom),
    controls: isObject(raw.controls) ? Object.fromEntries(Object.entries(raw.controls).filter((e): e is [string, string | boolean] => typeof e[1] === "string" || typeof e[1] === "boolean")) : {},
    view: {
      group: text(view.group, "photon"),
      unit: unitFrom(view.unit),
      range: pairFrom(view.range),
      normalise: text(view.normalise, "none"),
      normaliseChosen: view.normaliseChosen === true,
      aside: aside && { unit: unitFrom(aside.unit), range: pairFrom(aside.range), log: aside.log === true, xlabel: text(aside.xlabel), ylabel: text(aside.ylabel) },
    },
    structures: (Array.isArray(raw.structures) ? raw.structures : []).filter(isObject).map((s) => ({
      name: text(s.name),
      named: s.named === true,
      molfile: text(s.molfile),
      size: typeof s.size === "number" ? Math.min(Math.max(s.size, 10), 400) : 100,
      at: Object.fromEntries(Object.entries(isObject(s.at) ? s.at : {}).filter((e): e is [string, [number, number]] => Array.isArray(e[1]) && e[1].length === 2 && e[1].every(Number.isFinite))),
    })),
    measure: raw.measure,
    text: raw.text,
  };
}

function traceFrom(t: Record<string, unknown>, i: number): Trace {
  const numbers = (v: unknown) => (Array.isArray(v) ? Float64Array.from(v, (n) => (typeof n === "number" ? n : NaN)) : new Float64Array());
  const [x, y] = [numbers(t.x), numbers(t.y)];
  if (!x.length || x.length !== y.length || x.some((v, k) => !Number.isFinite(v) || (k > 0 && v < x[k - 1]))) throw new ReadError(`The numbers of trace ${i + 1} are damaged in this saved work.`);
  return {
    id: Number.isInteger(t.id) ? (t.id as number) : i + 1,
    name: text(t.name),
    source: text(t.source),
    kind: Object.hasOwn(KIND_NAME, text(t.kind)) ? (t.kind as Kind) : "other",
    x,
    y,
    xUnit: unitFrom(t.xUnit),
    yUnit: text(t.yUnit),
    xUnitGuessed: t.xUnitGuessed === true || undefined,
    xTitle: text(t.xTitle) || undefined,
    yTitle: text(t.yTitle) || undefined,
    hidden: t.hidden === true || undefined,
    visible: t.visible === true,
    recorded: isObject(t.recorded) ? recordedFrom(t.recorded) : undefined,
    warnings: Array.isArray(t.warnings) ? t.warnings.filter((w) => typeof w === "string") : [],
    slot: Number.isInteger(t.slot) && (t.slot as number) >= 0 ? (t.slot as number) : undefined,
    color: /^#[\da-f]{6}$/i.test(text(t.color)) ? text(t.color) : undefined,
  };
}

const recordedFrom = (r: Record<string, unknown>): Recorded => Object.fromEntries(Object.entries(r).filter(([k, v]) => (k === "scans" ? typeof v === "number" : k === "baseline" || k === "simulated" ? typeof v === "boolean" : typeof v === "string")));
