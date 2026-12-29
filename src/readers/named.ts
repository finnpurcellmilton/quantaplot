import { cellFrom, pointsOf, type Cell, type GivenError } from "../core/bars";
import type { Spectrum } from "../core/types";
import { isQuantity } from "./sets";
import { cellOf, type Grid } from "./table";

/* Tables whose first column holds names and not numbers, such as samples or solvents. They become bar charts. */

const text = (v: unknown): string => (v === undefined || v === null ? "" : String(v).trim());
const isEmpty = (v: unknown): boolean => text(v) === "";

/** Titles of columns with errors, and what kind of error they say it is. */
const ERRORS: [RegExp, GivenError | undefined][] = [
  [/\b(std|st\.?|standard)\s*\.?\s*err(or)?\b|\bs\.?e\.?m\.?\b/i, "se"],
  [/\bSE\b|\bS\.E\./, "se"],
  [/\bst(andar)?d\.?\s*dev(iation)?s?\b|\bs\.?t\.?\s*dev\b|\bstdev[ps]?\b|\bstd\b|\bsd\b|\bs\.d\./i, "sd"],
  [/\b95\s*%\s*(ci|c\.i\.|conf)|\bCI\b|\bconfidence\b/, "ci"],
  [/\b(errors?|err|uncertainty|uncert)\b|\u00b1|\+\s*\/?\s*[-\u2212]/i, undefined],
];
const errorIn = (head: string): { is?: GivenError } | null => {
  const h = head.replace(/_/g, " ");
  const known = ERRORS.find(([r]) => r.test(h));
  return known ? { is: known[1] } : null;
};

/** Words that number a repeat: "Run 2", "Rep. 1", "#3" and "PLQY (2)". */
const REPEAT = /^(run|rep(eat|licate|\.)?|trial|meas(urement|\.)?|exp(eriment|\.)?|test|aliquot|#|n)?\s*[-_.:#]?\s*\(?(\d{1,2})\)?$/i;

/** Words for what is measured on a sample, as opposed to what is set or added before. */
const RESULT = /\b(pl)?qy\b|yield|life\s?time|\btau\b|τ|efficien|peak|\bmax(imum)?\b|λ_?\{?max|\bfwhm\b|width|shift|\bsize|diameter|\bgap\b|brightness|conversion|selectivity|activity|stability|retained|remaining|\bg[-_ ]?factor|loss/i;
export const isResult = (title: string): boolean => RESULT.test(title);
// S, Y and Cd over a column are elements
export const isMeasured = (title: string): boolean => isResult(title) || (isQuantity(title) && !/^[A-Z][a-z]?$/.test(title));
/** The unit in brackets at the end of a title. */
const UNIT = /\s*(\([^()]*[^\d()][^()]*\)|\[[^[\]]*\])\s*$/;

/** What a title says apart from the number of a repeat, or null where it numbers none. */
function repeated(head: string): string | null {
  if (REPEAT.test(head)) return "";
  // the unit can stand behind the number: "PLQY 1 (%)"
  const unit = UNIT.exec(head);
  if (unit) {
    const stem = repeated(head.slice(0, unit.index));
    return stem === null ? null : `${stem}${unit[0]}`.trim();
  }
  const m = /^(.*?)[\s,_-]*((run|rep(eat|licate)?\.?|trial|measurement|#)\s*\d{1,2}|\(\d{1,2}\))$/i.exec(head) ?? /^(.*\D)\s*(\d{1,2})$/.exec(head);
  if (!m) return null;
  const stem = m[1].trim();
  // "PLQY 1" and "PLQY 2" are repeats, and "Sample 1" and "Sample 2" are not
  return m[3] || m[2].startsWith("(") || isMeasured(stem) ? stem : null;
}

const MEAN = /^(mean|average|avg\.?|av\.?)\b/i;

export interface NamedTable {
  title: string;
  /** What the names are, from the title over them. */
  across: string;
  series: { name: string; yTitle?: string; cells: Cell[]; given?: GivenError }[];
  /** Cells with something in them that is no number. */
  unread: string[];
  /** The row, counted from 1, in which another such table begins, which wasn't read. */
  below?: number;
}

/** How a comma between digits is meant in this column: 1,234 is only a thousand and more where every comma could be. */
function commas(cells: unknown[]): "decimal" | "thousands" {
  const mine = cells.filter((v): v is string => typeof v === "string" && /\d,\d/.test(v)).map((s) => s.trim());
  return mine.length > 0 && mine.every((s) => /^[+-]?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(s)) ? "thousands" : "decimal";
}

const read = (v: unknown, comma: "decimal" | "thousands") => (typeof v === "number" ? (Number.isFinite(v) ? { values: [v] } : null) : cellFrom(text(v), comma));

/** Look for a table with names down its first column. */
export function namedIn(grid: Grid): NamedTable | null {
  const height = Math.max(0, ...grid.columns.map((c) => c.length));
  const at = (c: number, r: number): unknown => grid.columns[c]?.[r];
  const comma = grid.columns.map(commas);
  const holds = (c: number, r: number) => (read(at(c, r), comma[c])?.values.length ?? 0) > 0;
  const wide = grid.columns.length;

  // the longest stretch of rows with a name and a number to its right
  let best: { c: number; from: number; to: number } | null = null;
  const all: { from: number; to: number }[] = [];
  for (let c = 0; c < wide - 1; c++) {
    const named = (r: number) => {
      if (isEmpty(at(c, r))) return false;
      for (let k = c + 1; k < wide; k++) if (holds(k, r)) return true;
      return false;
    };
    for (let from = 0; from < height; from++) {
      if (!named(from)) continue;
      let to = from + 1;
      // an empty row between can be one of the table, and so can names without a value
      while (to < height && (named(to) || named(to + 1) || (!isEmpty(at(c, to)) && named(to + 2)))) to++;
      const texts = Array.from({ length: to - from }, (_, i) => at(c, from + i)).filter((v) => typeof v === "string" && !isEmpty(v) && !cellFrom(v)?.values.length);
      if (texts.length >= 2 && texts.length > (to - from) / 2) {
        all.push({ from, to });
        if (!best || to - from > best.to - best.from) best = { c, from, to };
      }
      from = to;
    }
    // names stand to the left of everything that belongs to them
    if (best) break;
  }
  if (!best) return null;
  let { from } = best;
  const other = all.find((t) => t.to !== best.to);
  const { c: first, to } = best;
  // a row of titles can have numbers in it, such as "Sample, 1, 2, 3", which then number the columns
  const isTitles = (r: number) => repeats(titlesAt(r).filter(Boolean)) && !isEmpty(at(first, r)) && to - r > 2;
  const titlesAt = (r: number) => Array.from({ length: wide - first - 1 }, (_, i) => text(at(first + 1 + i, r)));
  const repeats = (all: string[]) => all.length > 1 && all.every((s, i) => s === String(i + 1));
  let head = from - 1;
  if (isTitles(from)) [head, from] = [from, from + 1];
  while (head > 0 && titlesAt(head).every((s) => s === "") && from - head < 3) head--;
  const over = (r: number) => (r < 0 || titlesAt(r).every((s) => s === "") ? null : titlesAt(r));
  const own = head >= 0 && from - head < 4 ? over(head) : null;
  const above = own && head > 0 ? over(head - 1) : null;
  const columns = Array.from({ length: wide - first - 1 }, (_, i) => first + 1 + i).filter((c) => Array.from({ length: to - from }, (_, i) => from + i).some((r) => holds(c, r)));
  if (!columns.length) return null;
  const titleOf = (c: number) => own?.[c - first - 1] ?? "";
  /** A title over several columns stands in the first of them. */
  const groupOf = (c: number) => (above ? (above.slice(0, c - first).findLast((s) => s !== "") ?? "") : "");

  interface Column {
    name: string;
    group: string;
    values: number[];
    errors: { column: number; is?: GivenError }[];
    n?: number;
    /** The columns with the measurements that a mean was made from. */
    raw?: number[];
  }
  const found: Column[] = [];
  for (const c of columns) {
    const [title, group] = [titleOf(c), groupOf(c)];
    const last = found.at(-1);
    const error = errorIn(title);
    if (error && last && last.group === group) {
      last.errors.push({ column: c, is: error.is });
      continue;
    }
    // the mean of the columns before it says nothing new
    if (MEAN.test(title) && last && last.group === group && last.values.length > 1) continue;
    const spread = last && (last.errors.length > 0 || Array.from({ length: to - from }, (_, i) => read(at(last.values[0], from + i), comma[last.values[0]])).some((v) => v?.error !== undefined));
    if ((title === "n" || (title === "N" && spread)) && last && Array.from({ length: to - from }, (_, i) => at(c, from + i)).every((v) => isEmpty(v) || (Number.isInteger(Number(text(v))) && Number(text(v)) > 0))) {
      last.n = c;
      continue;
    }
    const stem = repeated(title);
    if (stem === "" && last && last.group === group && (last.raw || last.errors.length || last.n || MEAN.test(titleOf(last.values[0]))) && last.values.length === 1) {
      (last.raw ??= []).push(c);
      continue;
    }
    const same = last && !last.errors.length && last.group === group && (stem !== null ? (repeated(titleOf(last.values[0])) ?? titleOf(last.values[0])) === stem : title !== "" && titleOf(last.values[0]) === title);
    if (same) last.values.push(c);
    else found.push({ name: title, group, values: [c], errors: [] });
  }

  const unread: string[] = [];
  const rows = Array.from({ length: to - from }, (_, i) => from + i).filter((r) => !isEmpty(at(first, r)));
  const kinds = new Map<Column, GivenError | undefined>();
  const cellAt = (f: Column, r: number): Omit<Cell, "name"> => {
    const own = (f.raw ?? []).flatMap((c) => read(at(c, r), comma[c])?.values ?? []);
    if (own.length) return { values: own };
    const all = f.values.map((c) => {
      const got = read(at(c, r), comma[c]);
      if (!got) unread.push(text(at(c, r)));
      return got ?? { values: [] };
    });
    const errors = f.errors.map((e) => ({ is: e.is, by: read(at(e.column, r), comma[e.column])?.values[0] })).filter((e) => e.by !== undefined);
    const error = errors[0]?.by;
    if (errors.length && !kinds.has(f)) kinds.set(f, errors[0].is);
    const n = f.n === undefined ? NaN : Number(text(at(f.n, r)));
    const values = all.flatMap((v) => v.values);
    const given = error ?? (all.length === 1 ? all[0].error : undefined);
    return { values, ...(given !== undefined && values.length === 1 && { error: Math.abs(given) }), ...(n > 1 && values.length === 1 && { n }) };
  };
  const titles = found.map((f) => {
    const stem = f.values.length > 1 ? (repeated(f.name) ?? f.name) : f.name;
    return { own: stem, all: [f.group, stem].filter((s, i, a) => s && a.indexOf(s) === i) };
  });
  /** What the numbers are: their own title where there is one series, or the title over all of them. */
  const shared = found.length > 1 && titles.every((t) => t.all[0] === titles[0].all[0]) && titles.every((t) => t.all.length > 1) ? titles[0].all[0] : undefined;
  /** Or the title that comes back under the name of each sample. */
  const again = found.length > 1 && titles.every((t) => t.all.length > 1 && t.all[1] === titles[0].all[1]) && isMeasured(titles[0].all[1]);
  const series = found.map((f, k) => {
    const cells: Cell[] = [];
    for (const r of rows) {
      const name = text(at(first, r));
      const cell = cellAt(f, r);
      // the same name again is a repeat of the measurement
      const had = cells.find((q) => q.name === name);
      if (had && had.error === undefined && cell.error === undefined) had.values.push(...cell.values);
      else cells.push({ name: had ? free(name, cells) : name, ...cell });
    }
    const { own: title, all } = titles[k];
    const name = found.length === 1 ? all.at(-1) || grid.title : (shared ? all.slice(1) : again ? all.slice(0, 1) : all).join(", ") || `${grid.title} ${k + 1}`;
    return { name, yTitle: shared ?? (all.length > 1 && isMeasured(all[1]) ? all[1] : found.length === 1 || /[([]/.test(title) || isMeasured(title) ? title || undefined : undefined), cells, ...(kinds.get(f) && { given: kinds.get(f) }) };
  });
  // "Name" over the names says nothing
  const turned = runsDown({ title: grid.title, across: (text(at(first, head)) || (above ? text(at(first, head - 1)) : "")).replace(/^names?$/i, ""), series, unread, ...(other && { below: other.from + 1 }) });
  return turned.series.some((s) => s.cells.length > 1 && s.cells.some((c) => c.values.length)) ? turned : null;
}

const free = (name: string, cells: Cell[]): string => {
  let k = 2;
  while (cells.some((c) => c.name === `${name} (${k})`)) k++;
  return `${name} (${k})`;
};

/** Rows that only number the repeats belong to the names across the top. */
function runsDown(t: NamedTable): NamedTable {
  const names = t.series[0].cells.map((c) => c.name);
  const summary = /^(mean|average|avg\.?|st(andar)?d\.? ?dev(iation)?\.?|s\.?d\.?|stdev|s\.?e\.?m?\.?|error)$/i;
  const runs = names.filter((n) => !summary.test(n));
  if (t.series.length < 2 || runs.length < 2 || !runs.every((n) => REPEAT.test(n))) return t;
  const cells = t.series.map((s): Cell => ({ name: s.name, values: s.cells.filter((c) => !summary.test(c.name)).flatMap((c) => c.values) }));
  return { ...t, across: "", series: [{ name: t.title, cells }] };
}

/** The series of a table as traces. */
export function tracesFrom(t: NamedTable, source: string): Spectrum[] {
  return t.series.filter((s) => s.cells.some((c) => c.values.length)).map((s, i) => ({
    ...pointsOf(s.cells), name: s.name, source, kind: "other", xUnit: "name", yUnit: "", xTitle: t.across || undefined, yTitle: s.yTitle, cells: s.cells, ...(s.given && { given: s.given }),
    warnings: i ? [] : [
      ...(t.unread.length ? [`${t.unread.length === 1 ? "One cell holds" : `${t.unread.length} cells hold`} no number, such as \u201c${t.unread[0].slice(0, 30)}\u201d, and ${t.unread.length === 1 ? "was" : "were"} left out.`] : []),
      ...(t.below ? [`Another table with names was not read. It is at row ${t.below}.`] : []),
    ],
  }));
}

/** Text as a sheet of cells. */
export function gridOf(source: string, title: string): Grid {
  const lines = source.replace(/^\ufeff/, "").replace(/[\r\n]+$/, "").split(/\r\n|\n|\r/);
  const some = lines.filter((l) => l.trim());
  const most = (sep: RegExp) => some.filter((l) => sep.test(l)).length > some.length * 0.6;
  // a semicolon separates columns where there is one on every line, and repeats within a cell otherwise
  const split = most(/\t/) ? (l: string) => l.split("\t") : most(/;/) && !most(/,/) ? (l: string) => l.split(";") : most(/;/) && some.every((l) => (l.match(/;/g)?.length ?? 0) === (some[0].match(/;/g)?.length ?? 0)) ? (l: string) => l.split(";") : most(/,/) ? quoted : (l: string) => l.trim().split(/\s{2,}/);
  const rows = lines.map((l) => split(l).map((s) => s.trim().replace(/^"(.*)"$/s, "$1").replace(/""/g, '"')));
  const wide = Math.max(0, ...rows.map((r) => r.length));
  return { title, columns: Array.from({ length: wide }, (_, c) => rows.map((r) => (r[c] ? cellOf(r[c]) : undefined))) };
}
const quoted = (l: string): string[] => (l.includes('"') ? [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].slice(0, -1).map((m) => m[1]) : l.split(","));

/** A text file that is nothing but such a table. Settings before a spectrum look like one, so most lines have to belong to it. */
export function namedInText(source: string, title: string): NamedTable | null {
  const lines = source.split(/\r\n|\n|\r/).filter((l) => l.trim()).length;
  if (lines < 2 || lines > 400) return null;
  const t = namedIn(gridOf(source, title));
  const rows = t ? Math.max(...t.series.map((s) => s.cells.reduce((n, c) => n + Math.max(1, c.values.length), 0))) : 0;
  return t && rows + 3 >= lines ? t : null;
}
