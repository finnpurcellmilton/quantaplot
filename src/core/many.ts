import { list as joined } from "./labels";
import { axisTitle, pointsOf, repeats, type Reading } from "./relations";
import { conditionsFrom, howTaken, leftOut, sortsIn } from "./series";
import type { Spectrum } from "./types";
import { figure } from "./working";

/* The same measurement on many traces, put into one table: which numbers belong in a column, and which of them need a look. */

/** What a measurement gave for one trace. */
export interface Outcome {
  results: { name: string; value: string; note?: string }[];
  /** Reasons to doubt it, in the words of the tool. */
  doubts: string[];
  /** Why nothing came out. */
  failed?: string;
}

export interface Value {
  n: number;
  err?: number;
  unit: string;
  /** One in the last digit that was written, of the number and of its error. */
  step: number;
  errStep?: number;
}

const MINUS = "\u2212";
const NUM = "[\u2212-]?\\d+(?:\\.\\d+)?";
const POWER = "(?:\\s*\u00d7\\s*10\\^\\{([\u2212-]?\\d+)\\})";
const NEAR = new RegExp(`^\\((${NUM})\\s*\u00b1\\s*(${NUM})\\)${POWER}\\s*(.*)$`);
const PLAIN = new RegExp(`^(${NUM})${POWER}?(?:\\s*\u00b1\\s*(${NUM})${POWER}?)?\\s*(.*)$`);
const number = (s: string) => Number(s.replace(MINUS, "-"));
const lastDigit = (s: string) => 10 ** -(s.split(".")[1]?.length ?? 0);
/** A unit has no digits but those in exponents, and a remark in brackets such as "(w)" for a weak band is none. */
const isUnit = (s: string) => !s.startsWith("(") && !/\d/.test(s.replace(/[_^]\{[^{}]*\}/g, "")) && s.length < 40;

/** A number with its error and unit, as the reports write it, or null for anything else. */
export function valueIn(text: string): Value | null {
  const s = text.trim();
  const a = NEAR.exec(s);
  const m = a ? { n: a[1], err: a[2], by: a[3], errBy: a[3], unit: a[4] } : (([, n, by, err, errBy, unit]) => ({ n, err, by, errBy, unit }))(PLAIN.exec(s) ?? []);
  if (m.n === undefined || !isUnit(m.unit)) return null;
  const by = m.by ? 10 ** number(m.by) : 1;
  const tidy = (v: number) => Number(v.toPrecision(12));
  const errBy = m.errBy ? 10 ** number(m.errBy) : 1;
  return { n: tidy(number(m.n) * by), ...(m.err !== undefined && { err: tidy(number(m.err) * errBy), errStep: tidy(lastDigit(m.err) * errBy) }), unit: m.unit.trim(), step: tidy(lastDigit(m.n) * by) };
}

/** Notes that are the same thing in another unit, and not a remark. */
const OTHER_UNIT = /^(nm|eV|meV|cm\^\{\u22121\}|\u03bcm|mg)$/;

/** All numbers of one result: "0.440 V, 20.7 μA" has two, and so has 562.7 nm with the note 2.203 eV. */
function valuesOf({ name, value, note }: Outcome["results"][number]): { name: string; value: Value }[] {
  const one = valueIn(value);
  const second = note === undefined ? null : valueIn(note);
  if (one) return [{ name, value: one }, ...(second && OTHER_UNIT.test(second.unit) ? [{ name, value: second }] : [])];
  const parts = value.split(/,\s+|\s+and\s+/);
  const each = parts.map(valueIn);
  if (parts.length < 2 || each.some((v) => !v)) return [];
  const names = name.split(/,\s+|\s+and\s+/);
  // "58.5, 92.9 and 147.5 nm" says its unit once
  const unit = each[each.length - 1]!.unit;
  return each.map((v, i) => ({ name: names.length === parts.length ? names[i] : name, value: { ...v!, unit: v!.unit || unit } }));
}

const PREFIX: Record<string, number> = { p: 1e-12, n: 1e-9, "\u03bc": 1e-6, "\u00b5": 1e-6, m: 1e-3, "": 1, k: 1e3, M: 1e6, G: 1e9 };
/** "ps" is a thousandth of "ns", so both can go in one column. Powers of a unit don't follow its prefix like that. */
function split(unit: string): { base: string; by: number } {
  const m = /^([pn\u03bc\u00b5mkMG]?)(s|V|A|eV|mol|m|\u03a9|g|Hz|H|F|S|W|J|L|M|Pa)(?![A-Za-z^])(.*)$/.exec(unit);
  return m ? { base: `${m[2]}${m[3]}`, by: PREFIX[m[1]] } : { base: unit, by: 1 };
}

export interface Cell {
  n: number;
  err?: number;
  step: number;
  errStep?: number;
}
export interface Column {
  /** Which of the measurements it belongs to. */
  of: number;
  name: string;
  unit: string;
  /** One for each trace. */
  cells: (Cell | undefined)[];
}

/** "g at 590.3 nm" and "g at 590.1 nm" are the same quantity. */
const alike = (name: string) => name.replace(/\d+\.\d+/g, "\u2026");

/** The numbers of all traces in columns. `all` has one row for each trace, with an outcome for each measurement. */
export function columnsOf(all: (Outcome | undefined)[][]): Column[] {
  const out: (Column & { key: string; by: number; names: Set<string> })[] = [];
  const steps = Math.max(0, ...all.map((r) => r.length));
  for (let of = 0; of < steps; of++) {
    const mine: typeof out = [];
    all.forEach((row, i) => {
      // columns stand in the order of the first trace that has them
      let after = -1;
      for (const { name, value } of (row[of]?.results ?? []).flatMap(valuesOf)) {
        const { base, by } = split(value.unit);
        const key = `${alike(name)}|${base}`;
        let at = mine.findIndex((c) => c.key === key && !c.cells[i]);
        if (at < 0) {
          at = after + 1;
          mine.splice(at, 0, { of, key, by, name, unit: value.unit, names: new Set(), cells: all.map(() => undefined) });
        }
        after = at;
        const c = mine[at];
        c.names.add(name);
        const f = by / c.by;
        const tidy = (v: number) => Number((v * f).toPrecision(12));
        c.cells[i] = { n: tidy(value.n), step: tidy(value.step), ...(value.err !== undefined && { err: tidy(value.err), errStep: tidy(value.errStep!) }) };
      }
    });
    out.push(...mine);
  }
  // "size of the crystals" starts a column, but the a of a cell stays small
  const start = (s: string) => (/^[a-z]{3,} /.test(s) ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  return out.map(({ of, name, names, unit, cells }) => ({ of, name: start(names.size > 1 ? alike(name) : name), unit, cells }));
}

const DIGITS = (step: number) => Math.min(12, Math.max(0, -Math.floor(Math.log10(step) + 1e-9)));
/** A number as the report wrote it, with its error if it has one. */
export function cellText(c: Cell | undefined): string {
  if (!c) return "";
  // as (5.9 \u00b1 0.5) \u00d7 10^{\u22127} where it is very large or small
  const large = Math.abs(c.n) >= 1e6 || (c.n !== 0 && Math.abs(c.n) < 1e-4);
  const power = large ? Math.floor(Math.log10(Math.abs(c.n)) + 1e-9) : 0;
  const write = (v: number, step: number) => (v / 10 ** power).toFixed(DIGITS(step / 10 ** power)).replace("-", MINUS);
  const text = c.err === undefined ? write(c.n, c.step) : `${write(c.n, c.step)} \u00b1 ${write(c.err, c.errStep ?? c.step)}`;
  return large ? `${c.err === undefined ? text : `(${text})`} \u00d7 10^{${String(power).replace("-", MINUS)}}` : text;
}

/* ---------- which ones need a look ---------- */

const median = (v: number[]): number => {
  const s = [...v].sort((a, b) => a - b);
  return s.length % 2 ? s[s.length >> 1] : (s[(s.length >> 1) - 1] + s[s.length >> 1]) / 2;
};

/**
 * How many times the usual distance from the median one has to be away, by how many there are. Among readings that
 * scatter like a bell curve, one column in a hundred has such a one by chance. With few samples the usual distance is
 * not well known, so the limit is wide. From a simulation of 200,000 columns for each number.
 */
const LIMIT: [number, number][] = [[5, 18.7], [6, 10.7], [7, 10.7], [8, 8.2], [10, 6.8], [12, 6.3], [15, 6], [20, 5.2], [30, 4.8], [50, 4.5], [100, 4.3]];
export function limitFor(n: number): number {
  if (n < LIMIT[0][0]) return Infinity;
  const i = LIMIT.findIndex(([k]) => k >= n);
  if (i < 0) return LIMIT[LIMIT.length - 1][1];
  if (LIMIT[i][0] === n) return LIMIT[i][1];
  const [[a, u], [b, v]] = [LIMIT[i - 1], LIMIT[i]];
  return u + ((v - u) * (n - a)) / (b - a);
}

function distances(v: number[], least: number): number[] {
  const m = median(v);
  const usual = Math.max(1.4826 * median(v.map((q) => Math.abs(q - m))), least);
  return v.map((q) => (q === m ? 0 : Math.abs(q - m) / usual));
}

/**
 * Those that lie far from all others. A series that rises evenly, or that doubles from one to the next, has none:
 * a value has to be far away on an ordinary scale, and on a logarithmic one if all are positive.
 */
export function farOff(cells: (Cell | undefined)[]): Set<number> {
  const some = cells.flatMap((c, i) => (c && Number.isFinite(c.n) ? [{ c, i }] : []));
  const limit = limitFor(some.length);
  if (limit === Infinity) return new Set();
  const v = some.map(({ c }) => c.n);
  // numbers that agree to the last digit or within their errors don't make the next one an outlier
  const least = Math.max(median(some.map(({ c }) => c.step)), median(some.map(({ c }) => c.err ?? 0)));
  const plain = distances(v, least);
  const logs = v.every((q) => q > 0) ? distances(v.map(Math.log), least / median(v)) : plain;
  return new Set(some.flatMap(({ i }, k) => (Math.min(plain[k], logs[k]) > limit ? [i] : [])));
}

/** What was said about most of the traces. */
export interface Shared {
  text: string;
  /** About how many of them. */
  n: number;
  /** The row that the words are from, where the numbers in them aren't the same for all. */
  from?: number;
}

/** What belongs to all of them, and what to each. Sentences that differ only in their numbers are the same. */
export function shareDoubts(all: string[][]): { shared: Shared[]; own: string[][] } {
  const key = (s: string) => s.replace(/[\d.,\u2212]+/g, "#");
  const counted = new Map<string, Shared & { first: number }>();
  all.forEach((row, i) => {
    for (const s of new Map(row.map((q) => [key(q), q])).values()) {
      const had = counted.get(key(s));
      if (!had) counted.set(key(s), { text: s, n: 1, first: i });
      else {
        had.n++;
        if (had.text !== s) had.from = had.first;
      }
    }
  });
  const most = new Set([...counted].filter(([, c]) => all.length >= 4 && c.n > 0.6 * all.length).map(([k]) => k));
  return { shared: [...counted].filter(([k]) => most.has(k)).map(([, { first: _, ...c }]) => c), own: all.map((row) => row.filter((s) => !most.has(key(s)))) };
}

/** What is said about each of them, less what is said about every one. Sentences that differ only in their numbers are the same. */
export function notOfAll(all: string[][]): string[][] {
  const key = (s: string) => s.replace(/[\d.,\u2212]+/g, "#");
  const keys = all.map((row) => new Set(row.map(key)));
  return all.map((row) => row.filter((s) => !keys.every((k) => k.has(key(s)))));
}

/**
 * Why each trace may not belong with the others: a shorter range than most, or the same readings as one before it.
 * `ends` are the first and last frequency where the positions are something else.
 */
export function oddOnes(traces: { name: string; x: ArrayLike<number>; y: ArrayLike<number>; ends?: [number, number] }[], unit: string): string[][] {
  const ends = traces.map(({ x, ends: e = [x[0], x[x.length - 1]] }) => [Math.min(...e), Math.max(...e)]);
  const usual = [0, 1].map((k) => median(ends.map((e) => e[k])));
  // frequencies run over powers of ten
  const at = traces.some((t) => t.ends) && ends.every((e) => e[0] > 0) ? Math.log10 : (v: number) => v;
  const room = 0.1 * (at(usual[1]) - at(usual[0]));
  const short = ends.map(([lo, hi]) => at(lo) > at(usual[0]) + room || at(hi) < at(usual[1]) - room);
  const most = traces.length >= 4 && ends.filter(([lo, hi], i) => !short[i] && at(lo) > at(usual[0]) - room && at(hi) < at(usual[1]) + room).length > 0.6 * traces.length;
  const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.prototype.every.call(a, (v: number, i: number) => v === b[i]);
  const show = (v: number) => String(Number(v.toPrecision(4))).replace("-", MINUS);
  return traces.map((t, i) => {
    const out: string[] = [];
    const twin = traces.slice(0, i).find((o) => same(o.y, t.y) && same(o.x, t.x));
    if (twin) out.push(`Holds the same readings as ${twin.name}.`);
    if (most && short[i]) out.push(`Covers only ${show(ends[i][0])} to ${show(ends[i][1])}${unit && ` ${unit}`}, where most cover ${show(usual[0])} to ${show(usual[1])}.`);
    return out;
  });
}

/* ---------- to take away ---------- */

const flat = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
export const headOf = (c: Column): string => (c.unit ? `${c.name} (${c.unit})` : c.name);

/** The table as plain cells. Errors get columns of their own, so that a spreadsheet can count with the numbers. */
export function plainTable(names: string[], columns: Column[], remarks: string[]): string[][] {
  const wide = columns.flatMap((c) => [{ head: flat(headOf(c)), of: (i: number) => c.cells[i]?.n }, ...(c.cells.some((q) => q?.err !== undefined) ? [{ head: `\u00b1 ${flat(headOf(c))}`, of: (i: number) => c.cells[i]?.err }] : [])]);
  const noted = remarks.some(Boolean);
  return [["Sample", ...wide.map((w) => w.head), ...(noted ? ["Remarks"] : [])], ...names.map((n, i) => [flat(n), ...wide.map((w) => String(w.of(i) ?? "")), ...(noted ? [flat(remarks[i])] : [])])];
}

export const csvOf = (rows: string[][]): string => rows.map((r) => r.map((c) => (/[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\r\n");

/** A mean with its standard deviation to two figures, both with the same decimals, and at most one more than the values have. */
export function spreadText({ mean, sd, step }: { mean: number; sd: number; step: number }): string {
  if (Math.abs(mean) >= 1e6 || (mean !== 0 && Math.abs(mean) < 1e-4)) return `${figure(mean, 4)} \u00b1 ${figure(sd, 2)}`;
  if (!(sd > 1e-9 * Math.abs(mean))) return `${figure(mean, 6)} \u00b1 0`;
  const digits = Math.min(DIGITS(step) + 1, 1 - Math.floor(Math.log10(Number(sd.toPrecision(2)))));
  const write = (v: number) => (digits < 0 ? String(Math.round(v * 10 ** digits) / 10 ** digits) : v.toFixed(digits)).replace("-", MINUS);
  return `${write(mean)} \u00b1 ${write(sd)}`;
}

/**
 * One column against what the names of the samples say was changed, such as the time: repeats as their mean with its
 * standard deviation, and each kind of samples as a trace of its own. `noted` are the samples on which the table has a
 * remark. Null where the names don't say it.
 */
export function against(names: string[], c: Column, noted: string[] = []): { by: string; traces: Spectrum[] } | null {
  const said = conditionsFrom(names);
  if (!said) return null;
  const { what, unit, values } = said;
  const sorts = sortsIn(names, said.stems.map((v, i) => v || names[i]), values);
  const all = names.map((name, i) => ({ name, x: values[i], y: c.cells[i]?.n ?? NaN, error: c.cells[i]?.err, of: sorts.length ? (sorts.find((q) => q.of.includes(i))?.name ?? name) : undefined }));
  const able = all.filter((q): q is typeof q & Reading => q.x !== undefined && Number.isFinite(q.y));
  const out = all.filter((q) => !able.includes(q as Reading & typeof q));
  const left = out.length ? leftOut(out).replace(" of the fit", "") : "";
  const label = c.name.replace(/^[A-Z](?=[a-z])/, (q) => q.toLowerCase());
  // the error of one value says how well it was measured, and not how much samples differ
  const mean = repeats(able).some((g) => g.n > 1);
  return {
    by: { concentration: "concentration", time: "time", ph: "pH", temperature: "temperature", other: "the numbers in the names" }[what],
    traces: [...new Set(able.map((q) => q.of))].map((of, k): Spectrum => {
      const mine = able.filter((q) => q.of === of).map((q) => (mean ? { ...q, error: undefined } : q)).sort((a, b) => a.x - b.x);
      const doubtful = mine.map((q) => q.name).filter((n) => noted.includes(n));
      const remarks = doubtful.length ? [`The table has remarks on ${doubtful.length > 6 ? `${doubtful.length} of these samples` : joined(doubtful)}. Read them before you use these points.`] : [];
      return {
        name: of ? `${of}, ${label}` : c.name, source: "Table", kind: "other", ...pointsOf(mine, true), xUnit: "other", yUnit: "", xTitle: what === "other" ? "" : axisTitle({ what, unit }), yTitle: headOf(c),
        taken: howTaken({ words: `the ${label}` }, mine.map((q) => q.name), k ? "" : left, repeats(mine).map((g) => g.n)), warnings: [...(k || !left ? [] : [left]), ...remarks],
      };
    }),
  };
}

export function meanAndSpread(cells: (Cell | undefined)[]): { mean: number; sd: number; n: number; step: number } | null {
  const v = cells.flatMap((c) => (c && Number.isFinite(c.n) ? [c.n] : []));
  if (v.length < 2) return null;
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  return { mean, sd: Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (v.length - 1)), n: v.length, step: median(cells.flatMap((c) => (c ? [c.step] : []))) };
}
