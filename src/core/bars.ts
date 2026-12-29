import type { Series } from "./figure";
import { list } from "./labels";
import { t95 } from "./stats";
import type { TraceStyle } from "./trace";

/* Bar charts: values that belong to names, such as samples or solvents, instead of to places on an axis. */

/** What was measured for one name. */
export interface Cell {
  name: string;
  /** One value, or those of repeats. Empty where nothing was measured. */
  values: number[];
  /** An error that was given with the value. */
  error?: number;
  /** How many measurements the value is the mean of, where only the mean was given. */
  n?: number;
}

/** What an error that was given is: a standard deviation, a standard error, or half of a 95% confidence interval. */
export type GivenError = "sd" | "se" | "ci";
export type ErrorBars = "auto" | "given" | GivenError | "none";
export const ERROR_NAME: Record<GivenError, string> = { sd: "standard deviation", se: "standard error of the mean", ci: "95% confidence interval of the mean" };
/** What the error bars of a figure show, for its caption. "given" where a table doesn't say what its errors are. */
export const barsShow = (kinds: (GivenError | "given")[]): string => (kinds.length ? `error bars show ${list(kinds.map((k) => (k === "given" ? "[what the error bars are]" : `the ${ERROR_NAME[k]}`)))}` : "");

export type BarStyle = "group" | "stack" | "share" | "points" | "line";

export const isStack = (s: BarStyle): boolean => s === "stack" || s === "share";

/** How a bar is filled. */
export type BarFill = "solid" | "tint" | "open" | "stripes";

const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
export const meanOf = (c: Pick<Cell, "values">): number => (c.values.length ? sum(c.values) / c.values.length : NaN);
/** The spread of repeats, with n − 1 as for any sample. */
export function sdOf(values: number[]): number | undefined {
  const n = values.length;
  if (n < 2) return undefined;
  // rounding would leave a trace of a spread where there is none
  if (values.every((v) => v === values[0])) return 0;
  const mean = sum(values) / n;
  return Math.sqrt(sum(values.map((v) => (v - mean) ** 2)) / (n - 1));
}

/** Half the length of the error bar of one value, or undefined where there is none to draw. `is` says what a given error was. */
export function errorOf(c: Cell, want: ErrorBars, is?: GivenError): number | undefined {
  if (want === "none") return undefined;
  // left to the program, repeats show their spread, and other values the error that came with them
  if (want === "auto") return sdOf(c.values) ?? c.error;
  if (want === "given" || (want === is && c.error !== undefined && c.values.length < 2)) return c.error;
  const n = c.values.length > 1 ? c.values.length : (c.n ?? 0);
  // one kind of error can be worked out from another when the number of measurements is known
  const given = c.error === undefined || n < 2 ? undefined : is === "sd" ? c.error : is === "se" ? c.error * Math.sqrt(n) : is === "ci" ? (c.error * Math.sqrt(n)) / t95(n - 1) : undefined;
  const sd = sdOf(c.values) ?? given;
  if (sd === undefined) return undefined;
  return want === "sd" ? sd : want === "se" ? sd / Math.sqrt(n) : (t95(n - 1) * sd) / Math.sqrt(n);
}

/** What the error bar of one value shows: "given" where the table doesn't say what its errors are, and undefined without a bar. */
export function errorKind(c: Cell, want: ErrorBars, is?: GivenError): GivenError | "given" | undefined {
  if (errorOf(c, want, is) === undefined || want === "none") return undefined;
  if (want === "auto" && c.values.length > 1) return "sd";
  return want === "auto" || want === "given" ? (is ?? "given") : want;
}

/** The names of all of these, in the order in which they first come. */
export const namesOf = (traces: { cells: Cell[] }[]): string[] => [...new Set(traces.flatMap((t) => t.cells.map((c) => c.name)))];

/**
 * The cells of a series with these put in, in the order of a table with these names. Names that only the other series of
 * the table have aren't added, or this one would have empty places where it is shown alone.
 */
export function withCells(own: Cell[], put: Cell[], names: string[]): Cell[] {
  const all = new Map([...own, ...put].map((c) => [c.name, c]));
  return names.flatMap((n) => all.get(n) ?? []);
}

/** A trace needs numbers along its axis as well: the names count from 1. */
export const pointsOf = (cells: Cell[]): { x: Float64Array; y: Float64Array } => ({ x: Float64Array.from(cells, (_, i) => i + 1), y: Float64Array.from(cells, meanOf) });

/** Values as they are written on bars: all with as many decimals as the largest needs, and no more than are used. */
export function barTexts(values: number[]): string[] {
  const most = Math.max(...values.filter(Number.isFinite).map(Math.abs));
  if (!(most > 0) || !Number.isFinite(most)) return values.map((v) => (Number.isFinite(v) ? "0" : ""));
  const e = Math.floor(Math.log10(most) + 1e-9);
  if (e > 5 || e < -4) return values.map((v) => {
    if (!Number.isFinite(v)) return "";
    if (v === 0) return "0";
    const own = Math.floor(Math.log10(Math.abs(v)) + 1e-9);
    return `${Number((v / 10 ** own).toPrecision(3))}\u00d710^{${own}}`.replace(/^-/, "\u2212");
  });
  let decimals = Math.max(0, 2 - e);
  while (decimals > 0 && values.every((v) => !Number.isFinite(v) || Math.abs(Number(v.toFixed(decimals)) - Number(v.toFixed(decimals - 1))) < 1e-12)) decimals--;
  return values.map((v) => (Number.isFinite(v) ? v.toFixed(decimals).replace(/^-/, "\u2212") : ""));
}

/** Values of one series, ready to be drawn. */
export interface BarTrace {
  label: string;
  color: string;
  cells: Cell[];
  given?: GivenError;
  right?: boolean;
  style?: TraceStyle;
}

export interface BarOptions {
  as: BarStyle;
  error: ErrorBars;
  /** Show repeats as dots on the bars. */
  dots: boolean;
  /** Write each value over its bar. */
  values: boolean;
  /** A colour for each bar, by its name, where there is one series. */
  colors?: (names: string[]) => string[];
  order: "given" | "high" | "low";
}

/** The share of the space of a name that its bars take, and that of a bar's own space that the bar takes. */
const GROUP = 0.78;
const ALONE = 0.62;
const BAR = 0.94;

/** Work out where the bars, points and error bars of a chart go. Names count from 1 along the axis. */
export function layBars(traces: BarTrace[], o: BarOptions): { names: string[]; series: Series[] } {
  const given = namesOf(traces);
  const of = new Map(traces.map((t) => [t, new Map(t.cells.map((c) => [c.name, c]))]));
  const total = (name: string) => sum(traces.map((t) => meanOf(of.get(t)!.get(name) ?? { values: [] })).filter(Number.isFinite));
  const names = o.order === "given" ? given : [...given].sort((a, b) => (o.order === "high" ? total(b) - total(a) : total(a) - total(b)));
  const m = traces.length;
  const alone = o.as === "line" || isStack(o.as);
  const pitch = (m > 1 && !isStack(o.as) ? GROUP : ALONE) / (alone ? 1 : m);
  const width = pitch * (m > 1 && !alone ? BAR : 1);
  /** How high the bars of each name reach so far, up from zero and down from it. */
  const up = names.map(() => 0);
  const down = names.map(() => 0);
  const scales = names.map((n) => (o.as === "share" ? 100 / sum(traces.map((t) => Math.abs(meanOf(of.get(t)!.get(n) ?? { values: [] }))).filter((v) => v > 0)) : 1));
  const series = traces.map((t, k): Series => {
    const cells = names.map((n) => of.get(t)!.get(n));
    const x = Float64Array.from(names, (_, i) => i + 1 + (alone ? 0 : (k - (m - 1) / 2) * pitch));
    const spread = Float64Array.from(cells, (c, i) => ((c && errorOf(c, o.error, t.given)) ?? NaN) * scales[i]);
    const values = cells.map((c, i) => (c ? meanOf(c) : NaN) * scales[i]);
    const common = { label: t.label, color: t.color, dash: "", x, ...(t.right && !isStack(o.as) && { right: true }), ...(spread.some((v) => v > 0) && { spread }) };
    const { line: _, marks: __, shade: ___, fill, ...style } = t.style ?? {};
    if (o.as === "points" || o.as === "line") return { ...common, ...style, y: Float64Array.from(values), marks: o.as === "line" ? "both" : "points", ...(o.dots && { dots: dotsOf(cells, x.map((v) => v - pitch * 0.27), pitch * 0.4) }), ...(o.values && { texts: barTexts(values) }) };
    const base = new Float64Array(names.length);
    const y = Float64Array.from(values, (v, i) => {
      if (!isStack(o.as) || !Number.isFinite(v)) return v;
      const to = v < 0 ? down : up;
      base[i] = to[i];
      return (to[i] += v);
    });
    return {
      ...common,
      y,
      bars: { width, base, fill: fill ?? "solid", stacked: isStack(o.as) },
      ...(o.colors && m === 1 && { tints: o.colors(names) }),
      ...(o.dots && !isStack(o.as) && { dots: dotsOf(cells, x, width) }),
      ...(o.values && { texts: barTexts(values) }),
    };
  });
  return { names, series };
}

/** Repeats as dots side by side, in the order in which they were measured. On a point they would hide it, so there they stand to its left. */
function dotsOf(cells: (Cell | undefined)[], x: Float64Array, width: number): { x: Float64Array; y: Float64Array } {
  const all = cells.flatMap((c, i) => (c && c.values.length > 1 ? c.values.map((v, k) => [x[i] + ((k + 0.5) / c.values.length - 0.5) * width * 0.7, v]) : []));
  return { x: Float64Array.from(all, (p) => p[0]), y: Float64Array.from(all, (p) => p[1]) };
}

const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const inWords = (n: number) => NUMBERS[n] ?? String(n);
const bare = (title: string) => title.replace(/\s*[([][^()[\]]*[)\]]\s*$/, "").trim();
const small = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
/** "Lifetime (ns)" as it is written within a sentence. */
export const quantityIn = (title: string): string => small(bare(title));

const UNIT = /^(?:[munpfkMGcd\u00b5\u03bc]?(?:m|g|[lL]|s|mol|M|V|A|W|J|K|Hz|Pa|F|C|S|T|N|eV|Da|cal|AU|\u03a9|ohm|bar)|(?:wt|at|mol|vol)?\.?%|\u00b0[CF]?|\u00c5|min|h|d|days?|pp[mb]|a\.?u\.?|counts?|cps)(?:\^?\{?[-\u2212]?\d\}?|[\u207b\u00b9\u00b2\u00b3]+)?$/;
/** The unit at the end of a title, or "" for an index or a ratio, which have none. In "After (day 2)" and "Yield" nothing says what the unit is. */
export function unitIn(title = ""): string | undefined {
  const said = /[([]([^()[\]]+)[)\]]\s*$/.exec(title)?.[1].trim();
  if (said === undefined) return /\b(PdI|index|ratio|factor)\b/i.test(title) ? "" : undefined;
  return said.replace(/\s+%/, "%").split(/[\s/\u00b7]+/).every((u) => UNIT.test(u)) ? said.replace(/\u00b5/g, "\u03bc") : undefined;
}
const big = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The caption of a chart, with gaps for what the table doesn't say. */
export function barCaption(traces: BarTrace[], o: Pick<BarOptions, "as" | "error" | "dots">, titles: { across: string; up: string; right?: string }): string {
  const thing = o.as === "points" || o.as === "line" ? "point" : "bar";
  const across = bare(titles.across);
  const what = [titles.up, titles.right].filter((t): t is string => Boolean(t)).map(bare).filter(Boolean);
  const shown = what.length ? list(what.map((w, i) => (i || o.as === "share" ? small(w) : w))) : "[what was measured]";
  const out = [`${o.as === "share" ? `Shares of ${what.length ? "the " : ""}${shown}` : what.length ? big(shown) : "[What was measured]"} ${across ? `for each ${small(across)}` : "of [samples]"}.`];
  const cells = traces.flatMap((t) => t.cells.filter((c) => c.values.length));
  const ns = [...new Set(cells.map((c) => (c.values.length > 1 ? c.values.length : (c.n ?? 1))))].sort((a, b) => a - b);
  const most = ns[ns.length - 1] ?? 1;
  const unknown = cells.some((c) => c.error !== undefined && c.values.length < 2 && c.n === undefined);
  const kinds = [...new Set(traces.flatMap((t) => t.cells.filter((c) => c.values.length).map((c) => errorKind(c, o.error, t.given))))].filter((k) => k !== undefined);
  const error = barsShow(kinds);
  // a mean says of how many, and a number that was given with an error is a mean of an unknown number
  if (most > 1) out.push(`The ${thing}s are means of ${unknown ? "[number of] measurements" : ns.length === 1 ? `${inWords(most)} measurements` : `${inWords(ns[0])} to ${inWords(most)} measurements`}${error ? `, and the ${error}` : ""}.`);
  else if (error) out.push(`${big(error)} (~{n} = [number of measurements]).`);
  if (o.dots && cells.some((c) => c.values.length > 1) && !isStack(o.as)) out.push("Small circles show the individual measurements.");
  if (o.as === "share") out.push("Each bar is normalised to 100%.");
  return out.join(" ");
}

/* ---------- a cell as text, for typing ---------- */

const NUMBER = "[+\\-\u2212]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+\\-\u2212]?\\d+)?";
const ONE = new RegExp(`^${NUMBER}$`, "i");
const PLUS_MINUS = new RegExp(`^(${NUMBER})\\s*(?:\u00b1|\\+\\s*/?\\s*[-\u2212])\\s*(${NUMBER})$`, "i");
const NOTHING = /^(|[-\u2013\u2014\u2212]|n\.?\s*[ad]\.?|n\/a|nan|#n\/a)$/i;

const numberFrom = (s: string): number => (ONE.test(s) ? Number(s.replace(/\u2212/g, "-")) : NaN);

/** What a cell holds: "52", "52 ± 3", or repeats as in "52; 55; 49". Null where that is no number. `comma` is what a comma between digits means. */
export function cellFrom(text: string, comma: "decimal" | "thousands" = "decimal"): Omit<Cell, "name"> | null {
  const t = text.trim().replace(/(\d),(?=\d)/g, comma === "decimal" ? "$1." : "$1").replace(/\s*%$/, "");
  if (NOTHING.test(t)) return { values: [] };
  const one = numberFrom(t);
  if (Number.isFinite(one)) return { values: [one] };
  const both = PLUS_MINUS.exec(t);
  if (both) return { values: [numberFrom(both[1])], error: Math.abs(numberFrom(both[2])) };
  const many = t.split(/\s*[;|]\s*/).filter(Boolean).map(numberFrom);
  return many.length > 1 && many.every(Number.isFinite) ? { values: many } : null;
}

export const cellText = (c: Omit<Cell, "name"> | undefined): string => (!c?.values.length ? "" : `${c.values.join("; ")}${c.error !== undefined && c.values.length === 1 ? ` \u00b1 ${c.error}` : ""}`);
