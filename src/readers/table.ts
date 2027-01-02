import { alikeInSteps, aloneNote, baseName, beforeZeros, DRIVEN, errorIn, errorsAmong, errorsNote, isCompared, isNext, isPosition, isResult, kindOf, neverBack, leftNote, positionIn, spectrumOf, strictlyMonotonic, takeTurns, unitOf, type ErrorColumn, type Left } from "./columns";
import { isWavelength } from "../core/scan";
import { conditionOf } from "../core/series";
import { sweepsIn } from "../core/sweeps";
import type { Spectrum } from "../core/types";
import { electrodePairs } from "./electrode";
import { acrossIn, areNames, arranged, countsRows, isApart, isHeaded, isLetter, isNames, isSection, isUnit, lacksFirst, listedOver, loneIn, titleFor, withUnit, type Row } from "./heads";
import { codesIn, codesNote, elapsedIn, elapsedTitle, holesIn, holesNote, isBeyond, isClock, isDate, isMissing, isNumeral, marksIn, numberFrom, plusMinus, unsureNote, withoutPercent, type Mark, type Unsure } from "./numbers";
import { namedIn, tracesFrom } from "./named";
import { distinct, isQuantity, pointsIn, type Offer, type OfferSet } from "./sets";
import { ENOUGH, lostNote, readText, TAIL } from "./text";
import { batterySets } from "./battery";
import { impedanceSets } from "./impedance";
import { lyingIn } from "./lying";
import { isothermSets } from "./isotherm";
import { sizerSets } from "./sizer";
import { thermalSets } from "./thermal";

/** A sheet of cells. Empty cells are undefined. */
export interface Grid {
  title: string;
  /** Cells by column, then by row. */
  columns: (number | string | undefined)[][];
  /** A number stored as text that could have been meant another way. */
  unsure?: Unsure;
  /** What to tell of times that were read from a clock. */
  note?: string;
  /** How many cells have a formula and no result. Programs that write workbooks without working them out leave such. */
  blank?: number;
  /** The mark before the decimals on this computer, where the cells come from its clipboard. */
  usual?: Mark;
  /** The errors that stood in the cells themselves, as in "120 ± 14", by column and row. */
  errors?: Grid["columns"];
  /** What parts the cells, where this was a text. Empty where blanks do, which can stand inside a name as well. */
  sep?: string;
  /** The rows of the sheet that are columns here, where the table lay on its side and was turned round. */
  lying?: number[];
}

/** What the sheet of this table is called where one can be chosen. There can be several that were turned round. */
export const sheetOf = ({ title, lying }: Grid): string => (lying ? `${title}, turned round${lying[0] ? ` from row ${lying[0] + 1}` : ""}` : title);
/** The sheet that such a table stands in. */
export const sheetAsIs = (sheet = ""): string => sheet.replace(/, turned round( from row \d+)?$/, "");

const NUMBER = /^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i;
/** Numbers are sometimes stored as text. */
export const cellOf = (s: string): number | string => (NUMBER.test(s) && !isBeyond(s.trim()) ? Number(s) : s);

/** `0` is A, `26` is AA. */
export const letters = (c: number): string => (c >= 26 ? letters(Math.floor(c / 26) - 1) : "") + String.fromCharCode(65 + (c % 26));

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
/** Fewer points than this make no trace, unless a file has nothing longer. Then it may be a calibration. */
const FEWEST = 8;
const FEWEST_OF_ALL = 3;
/** Shorter tables beside a curve aren't told of. They are nearly always results, such as those of three samples. */
const FEWEST_TOLD = 4;
const HEADINGS = 4;
/** The columns of one sample are no more than this where two of them stand side by side. */
const BESIDE = 12;

interface Run {
  column: number;
  /** First row, and the row after the last. */
  from: number;
  to: number;
  rising: boolean;
  /** It can be the X of a table: it never goes back, but stands still now and then, as times do that were rounded. */
  climbs: boolean;
  /** Its readings are too few for a table of their own, and the rows are those of the table that it stands in or beside. */
  few?: "taken" | "apart";
}

interface Table {
  from: number;
  to: number;
  columns: number[];
  /** The X column. It can lie to the left of the table, when several share it. */
  x: number;
  /** The first row of the table above, whose titles count for this one as well. */
  under?: number;
  /** Those of the columns that have few readings. */
  few?: number[];
  /** A small table that was typed in right beside this one, by its first column. */
  apart?: number;
}

/** Where numbers are stored as text, such as "1,234", they are read as the column shows that they are meant. */
export function inNumbers(given: Grid): Grid {
  const grid = passed({ ...given, columns: given.columns.map((c) => (c.some((v) => typeof v === "string" && v.includes("%")) ? shares(c) : c)) });
  const texts = grid.columns.map((c) => c.some((v) => typeof v === "string" && isNumeral(v)));
  if (!texts.includes(true)) return grid;
  const { decimal, unsure } = marksIn(grid.columns.map((c) => Array.from(c, (v) => (v === undefined ? "" : String(v)))), "\t", grid.usual);
  const columns = grid.columns.map((cells, c) => (texts[c] ? Array.from(cells, (v) => {
    const n = typeof v === "string" ? numberFrom(v, decimal[c]) : NaN;
    return Number.isFinite(n) ? n : v;
  }) : cells));
  return { ...grid, columns, ...(unsure && { unsure }) };
}

/** Cells such as "120 ± 14" as numbers, with their errors beside them. */
function errorsApart(grid: Grid): Grid {
  const both = grid.columns.map((c) => Array.from(c, (v) => (typeof v === "string" ? plusMinus(v) : null)));
  if (!both.some((c) => c.some(Boolean))) return grid;
  const readings = grid.columns.map((c, k) => Array.from(c, (v, r) => both[k][r]?.[0] ?? v));
  // read together, as the marks in the readings tell how those in the errors are meant
  const { columns, ...rest } = inNumbers({ ...grid, columns: [...readings, ...both.map((c) => c.map((e) => e?.[1]))] });
  return { ...rest, columns: columns.slice(0, both.length), errors: columns.slice(both.length) };
}

/** "85.0%" all the way down a column is the number that its title speaks of. */
function shares(cells: Grid["columns"][number]): Grid["columns"][number] {
  const texts = Array.from(cells, (v) => (typeof v === "string" ? v : ""));
  const bare = withoutPercent(texts);
  return bare === texts ? cells : Array.from(cells, (v, i) => (typeof v === "string" ? bare[i] : v));
}

export const NO_TABLE = "No columns to plot were found in this workbook. It needs a column of X values with a column of Y values beside it, and titles over them where the X values go up and down.";
export const blankNote = (n: number): string => `${n === 1 ? "One cell of this sheet has a formula" : `${n} cells of this sheet have formulas`} without a result, so ${n === 1 ? "it was" : "they were"} left out. Open the workbook in Excel or LibreOffice and save it there, which calculates them.`;

/** Times of a clock and dates as the time that has gone by, unless the column beside them holds positions of its own. */
function passed(grid: Grid): Grid {
  const columns = [...grid.columns];
  let note: string | undefined;
  for (const [c, cells] of grid.columns.entries()) {
    const timed = (v: unknown): v is string => typeof v === "string" && (isClock(v) || isDate(v));
    const from = cells.findIndex(timed);
    if (from < 0) continue;
    let to = from + 1;
    while (to < cells.length && timed(cells[to])) to++;
    if (to - from < FEWEST_OF_ALL || (to - from < FEWEST && !isClock(cells[from] as string))) continue;
    const beside = Array.from((grid.columns[c + 1] ?? []).slice(from, to), (v) => (typeof v === "number" ? v : NaN));
    const title = String(grid.columns[c + 1]?.slice(0, from).findLast((v) => v !== undefined && v !== "") ?? "");
    if (beside.every(Number.isFinite) && strictlyMonotonic(beside) && (!title || unitOf(title) !== null || conditionOf(title)?.what === "time" || DRIVEN.test(title))) continue;
    const over = cells.slice(0, from).findLastIndex((v) => typeof v === "string" && v !== "");
    const since = elapsedIn(cells.slice(from, to) as string[], over < 0 ? "" : String(cells[over]));
    // names of samples can look like dates
    if (!since || (since.unit === "days" && ((over >= 0 && !/date|datum|\bdays?\b|time/i.test(String(cells[over]))) || !neverBack(since.since)))) continue;
    note ??= since.note;
    columns[c] = Array.from(cells, (v, r) => (r === over ? elapsedTitle(since.unit) : r >= from && r < to ? since.since[r - from] : v));
    if (over < 0 && from > 0) columns[c][from - 1] = elapsedTitle(since.unit);
  }
  return { ...grid, columns, ...(note && { note }) };
}

/** Does this cell hold words where a reading should be? Its row begins with a number then, as all others do. */
function isGap(grid: Grid, column: number, row: number): boolean {
  if (isMissing(String(grid.columns[column][row]))) return true;
  const first = grid.columns.findIndex((c) => c[row] !== undefined && c[row] !== "");
  return first !== column && isNumber(grid.columns[first][row]);
}

/** Columns that can hold the positions, besides those that only rise or only fall: any that run back, or any with a title. */
type Wanted = "back" | "titled";

/** Do the positions go on behind a remark in row `r` as they went up to row `to`? */
function goesOn(cells: Grid["columns"][number], to: number, r: number): boolean {
  const next = isNumber(cells[r + 1]) ? r + 1 : r + 2;
  const [a, b, c] = [cells[to - 2], cells[to - 1], cells[next]];
  const steps = isNumber(a) && isNumber(b) && isNumber(c) ? (c - b) / (b - a) : 0;
  return steps > 0 && steps <= 1.6 * (next - to + 1);
}

/** The rows with one word and nothing else, such as the name of the next spectrum over its readings. */
function rowsNamed({ columns }: Grid): Set<number> {
  const all = Array.from({ length: Math.max(0, ...columns.map((c) => c.length)) }, () => 0);
  for (const c of columns) c.forEach((v, r) => (all[r] += v === "" || v === undefined ? 0 : typeof v === "string" ? 1 : 2));
  return new Set(all.flatMap((n, r) => (n === 1 ? [r] : [])));
}

/** Every stretch of numbers in a column. Up to two empty cells don't end it, and neither do words for missing readings, or a remark between two of them. */
function runsOf(grid: Grid, column: number, fewest: number, named: Set<number>, also?: Wanted): Run[] {
  const cells = grid.columns[column];
  const out: Run[] = [];
  for (let from = 0; from < cells.length; from++) {
    if (!isNumber(cells[from])) continue;
    let to = from + 1;
    const remarks = new Set<number>();
    let climbing = true;
    for (let gap = 0, r = to; r < cells.length && gap < 3; r++) {
      if (isNumber(cells[r])) [to, gap] = [r + 1, 0];
      else if (cells[r] === undefined || cells[r] === "") {
        if (climbing && named.has(r) && isNumber(cells[r + 1]) && !goesOn(cells, to, r)) {
          climbing = strictlyMonotonic(cells.slice(from, to).filter(isNumber));
          if (climbing) break;
        }
        gap++;
      } else if (!isGap(grid, column, r)) {
        if (!goesOn(cells, to, r)) break;
        remarks.add(r);
      }
    }
    if (to - from >= fewest) {
      const values = remarks.size ? cells.slice(from, to).filter((_, i) => !remarks.has(from + i)) : cells.slice(from, to);
      const title = titleOver(grid, column, from);
      const numbers = values.filter(isNumber);
      const given = numbers.slice(0, beforeZeros(numbers));
      const whole = values.every((v) => v === undefined || v === "" || isNumber(v));
      const loop = () => (also === "back" || DRIVEN.test(title)) && sweepsIn(given, given) !== null;
      const rising = whole && (strictlyMonotonic(given) || (fewest < FEWEST && repeated(given)) || loop());
      const titled = also === "titled" && title !== "" && given.length > (2 / 3) * values.length && new Set(given).size > 2;
      out.push({ column, from, to, rising, climbs: rising || titled || (whole && neverBack(given)) });
    }
    from = to;
  }
  return out;
}

/** Amounts in order, with some of them measured more than once. */
function repeated(v: number[]): boolean {
  const up = v[v.length - 1] > v[0];
  return new Set(v).size > 2 && v.every((x, i) => i === 0 || (up ? x >= v[i - 1] : x <= v[i - 1]));
}

/** The columns of a short table beside a long one that has the title of its positions again, or a name over them as well, such as the points that a line was fitted to. */
function shortIn(grid: Grid, long: Run[], head: (c: number, row: number) => string): Run[] {
  const out: Run[] = [];
  for (const top of new Set(long.map((r) => r.from))) {
    const mine = long.filter((r) => r.from === top);
    const firsts = mine.filter((r) => r.climbs && head(r.column, top));
    const over = new Set(firsts.map((r) => head(r.column, top).toLowerCase()));
    const saved = mine[0] === firsts[0] && headedAt(grid, mine[0].column, top);
    let open = false;
    for (const c of firsts.length ? grid.columns.keys() : []) {
      const run = mine.some((r) => r.column === c) ? undefined : runsOf(grid, c, 2, new Set()).find((r) => Math.abs(r.from - top) <= 2);
      // two readings are enough here
      const climbs = run && (run.climbs || (run.to - run.from === 2 && grid.columns[c][run.from] !== grid.columns[c][run.from + 1]));
      const begins = climbs && (over.has(head(c, top).toLowerCase()) || (saved && headedAt(grid, c, top)));
      open = run !== undefined && (open || begins === true);
      if (open) out.push(begins ? { ...run!, rising: true, climbs: true } : run!);
    }
  }
  return out;
}

/** Does the name of a trace stand over the positions in this column, as in the files of this page? */
function headedAt(grid: Grid, column: number, from: number): boolean {
  const [mine, next] = [column, column + 1].map((c) => headsOver(grid, c, from).map((h) => h.text));
  return mine.length < 3 && isHeaded([mine[1], next[1]], [mine[0], next[0]]);
}

/** Columns with few readings, in or right beside a table, whose titles stand in the same row as the others. */
function sparseIn(grid: Grid, runs: Run[], head: (c: number, row: number) => string): Run[] {
  const out: Run[] = [];
  const by = new Map<number, Run[]>();
  for (const r of runs) by.set(r.column, [...(by.get(r.column) ?? []), r]);
  /** The tables that reach as far as this column: their first one and its first row, and the rows of their longest run. */
  let open: { x: number; top: number; from: number; to: number }[] = [];
  const row = (c: number, from: number) => headsOver(grid, c, from)[0]?.row;
  for (const [c, column] of grid.columns.entries()) {
    const mine = by.get(c) ?? [];
    open = open.filter((t) => {
      const own = mine.filter((r) => r.from < t.to && r.to > t.from);
      if (own.length) [t.from, t.to] = [Math.min(t.from, ...own.map((r) => r.from)), Math.max(t.to, ...own.map((r) => r.to))];
      if (own.length || isNamed(column, t)) return true;
      const cells = Array.from(column.slice(t.from, t.to));
      if (!cells.some(isNumber) || row(c, t.top) !== row(t.x, t.top) || !cells.every((v) => isNumber(v) || v === undefined || v === "" || isMissing(v))) return false;
      // a column of a sheet ends with its last cell
      const numbers = (k: number) => Array.from({ length: t.to - t.from }, (_, i) => [grid.columns[k]?.[t.from + i]].find(isNumber) ?? NaN);
      const apart = isApart([t.x, c - 1, c, c + 1].map((k) => head(k, t.top)), numbers(c), numbers(c + 1));
      out.push({ column: c, from: t.from, to: t.to, rising: false, climbs: false, few: apart ? "apart" : "taken" });
      return !apart;
    });
    for (const r of mine) if (r.climbs && !open.some((t) => r.from < t.to && r.to > t.from)) open.push({ x: c, top: r.from, from: r.from, to: r.to });
  }
  return out;
}

/** The text over a cell, nearest first. It ends at a number, after two empty rows, or with the heading of this part of the sheet. */
function headsOver(grid: Grid, column: number, row: number): { row: number; text: string }[] {
  const out: { row: number; text: string }[] = [];
  const cells = grid.columns[column] ?? [];
  for (let r = row - 1, gap = 0; r >= 0 && row - r <= HEADINGS + 2 && out.length < HEADINGS && gap < 2; r--) {
    const v = cells[r];
    if (v === undefined || v === "") gap++;
    else {
      // a number can name a column, such as a concentration, unless it is the end of another table
      if (isNumber(v) && (gap || isNumber(cells[r - 1]))) break;
      out.push({ row: r, text: String(v).trim() });
      if (isNumber(v) || isSection(String(v).trim())) break;
      gap = 0;
    }
  }
  return out;
}

/** The title of a column, with its unit where that stands in the row below. */
function titleOver(grid: Grid, column: number, row: number): string {
  const [low, up] = headsOver(grid, column, row);
  return low && up && isUnit(low.text) && !isUnit(up.text) ? withUnit(up.text, low.text) : (low?.text ?? "");
}

/**
 * Find the tables in a sheet: each has a column of X, which only rises or only falls, and columns beside it. The potential
 * of a voltammogram runs back, and is known by its title. So are the amounts of two samples side by side, in any order.
 */
function tablesIn(grid: Grid, fewest: number, also?: Wanted): Table[] {
  const named = rowsNamed(grid);
  const head = (c: number, row: number) => titleOver(grid, c, row);
  const found = grid.columns.flatMap((_, c) => runsOf(grid, c, fewest, named, also));
  const long = [...found, ...shortIn(grid, found, head)].sort((a, b) => a.column - b.column || a.from - b.from);
  const all = [...long, ...sparseIn(grid, long, head)].sort((a, b) => a.column - b.column || a.from - b.from);
  const tables: Table[] = [];
  const near = (a: number, b: number) => Math.abs(a - b) <= 2;
  // a column that only counts the rows is no X
  const runs = all.filter(({ column, from, to }) => {
    const beside = [0, 1, 2].map((k) => Array.from(grid.columns[column + k]?.slice(from, to) ?? [], (v) => (isNumber(v) ? v : NaN)));
    return !beside.every((v) => v.some(Number.isFinite)) || !countsRows([0, 1, 2].map((k) => head(column + k, from)), beside);
  });
  const pairs = new Map(runs.map((r) => [r, runs.some((q) => q.column === r.column + 1 && near(q.from, r.from)) ? [head(r.column, r.from), head(r.column + 1, r.from)] : null]));
  /** Do the titles say that another sample begins with the second of these columns, not far from the first? */
  const follows = (a: Run, b: Run) => {
    const far = b.column - a.column;
    const [first, second] = far > 1 && far <= BESIDE && near(a.from, b.from) ? [pairs.get(a), pairs.get(b)] : [];
    return !!first?.[0] && !!second?.[0] && isNext(first, second);
  };
  const headed = new Set(runs.filter((r) => r.rising && headedAt(grid, r.column, r.from)));
  // the last column that nothing was found for, as the readings beside it can be against that one
  let lost: number | undefined;
  for (const run of runs) {
    const c = run.column;
    const beside = tables.find((t) => t.columns.at(-1) === c - 1 && run.from < t.to && run.to > t.from && (run.from >= t.from - 2 || !run.rising));
    const title = head(c, run.from);
    if (run.few === "apart") {
      if (beside) beside.apart = c;
      continue;
    }
    const next = runs.some((r) => (follows(r, run) || (headed.has(run) && headed.has(r) && near(r.from, run.from))) && tables.some((t) => t.x === r.column && near(t.from, r.from)));
    if (beside) {
      const xTitle = head(beside.x, beside.from);
      const again = run.rising && !errorIn(title) && (title !== "" && title.toLowerCase() === xTitle.toLowerCase() || (unitOf(title) !== null && unitOf(title) === unitOf(xTitle) && beside.columns.length > 1));
      if (!again && !next) {
        beside.columns.push(c);
        if (run.few) (beside.few ??= []).push(c);
        continue;
      }
    } else if (!next) {
      const left = tables.findLast((t) => near(t.from, run.from) && (near(t.to, run.to) || run.to > t.to));
      const again = left !== undefined && title !== "" && title.toLowerCase() === head(left.x, left.from).toLowerCase();
      // readings of unknown samples can go on below the amounts
      const longer = left !== undefined && !near(left.to, run.to);
      // a second table with the same rows and no X of its own uses the X of the first
      const owner = left && (!run.rising || (title !== "" && unitOf(title) === null && !again)) && !(longer && (again || lost === c - 1)) ? left : undefined;
      if (owner) {
        tables.push({ from: owner.from, to: owner.to, columns: [c], x: owner.x, ...(run.few && { few: [c] }) });
        continue;
      }
    }
    if (run.climbs || next || runs.some((r) => follows(run, r))) tables.push({ from: run.from, to: run.to, columns: [c], x: c });
    else lost = c;
  }
  for (const t of tables) {
    const above = tables.findLast((u) => u.x === t.x && u.to <= t.from && u.columns.length > 1);
    if (!above || t.x !== t.columns[0]) continue;
    // a row with a name ends the positions above it, but not the readings beside them, which have an empty cell there
    if (t.columns.length === 1) t.columns.push(...above.columns.filter((c) => c !== t.x && grid.columns[c].slice(t.from, t.to).some(isNumber)));
    const own = rowsOver(grid, t.columns, t.from);
    const xs = (u: Table) => grid.columns[u.x].slice(u.from, u.to).filter(isNumber);
    if (own.length < 2 && own.every((r) => loneIn(r.cells)) && alikeInSteps(xs(above), xs(t))) t.under = above.under ?? above.from;
  }
  return tables.flatMap((t) => inTurns(grid, t, head)).map((t) => (t.x === t.columns[0] ? { ...t, x: t.columns[acrossIn(t.columns.map((c) => head(c, t.from)), t.columns.map((c) => Array.from(grid.columns[c].slice(t.from, t.to), (v) => (isNumber(v) ? v : NaN))))] } : t));
}

/** Without titles, X and Y can still take turns: every other column only rises or only falls, and those between don't. */
function inTurns(grid: Grid, t: Table, head: (c: number, row: number) => string): Table[] {
  const n = t.columns.length;
  if (t.x !== t.columns[0] || t.few || n < 4 || n % 2 || t.columns.some((c) => head(c, t.from) !== "" && unitOf(head(c, t.from)) !== null && c !== t.x)) return [t];
  if (!takeTurns(t.columns.map((c) => head(c, t.from)), t.columns.map((c) => grid.columns[c].slice(t.from, t.to).filter(isNumber)))) return [t];
  return t.columns.filter((_, i) => i % 2 === 0).map((x) => ({ ...t, columns: [x, x + 1], x }));
}

/** Is the first row the wavelengths of a 3D scan, with a zero in the corner? */
function cornered(grid: Grid, t: Table): boolean {
  const [corner, next] = [grid.columns[t.x][t.from], grid.columns[t.x][t.from + 1]];
  const over = t.columns.filter((c) => c !== t.x).map((c) => grid.columns[c][t.from]);
  return corner === 0 && isNumber(next) && next > 100 && over.length > 2 && over.every((v) => isNumber(v) && isWavelength(v)) && strictlyMonotonic(over as number[]);
}

/** The rows of titles over these columns, with what they hold last. `x` is the column of positions. */
export const headsIn = (grid: Grid, columns: number[], from: number, x: number): Row[] =>
  listedOver((at) => grid.columns.map((c) => String(c[at] ?? "").trim()), 0, from, x) ?? arranged(rowsOver(grid, columns, from), x);

/** The rows of text over these columns, as they stand in the sheet. */
export function rowsOver(grid: Grid, columns: number[], from: number): Row[] {
  const all = columns.map((c) => [c, headsOver(grid, c, from)] as const);
  const top = Math.max(-1, ...all.flatMap(([, l]) => l.filter((h) => isSection(h.text)).map((h) => h.row)));
  const at = [...new Set(all.flatMap(([, l]) => l.map((h) => h.row)))].filter((row) => row >= top).sort((a, b) => a - b);
  return at.map((row) => {
    const cells = Array.from({ length: Math.max(...columns) + 1 }, () => "");
    for (const [c, l] of all) cells[c] = l.find((h) => h.row === row)?.text ?? "";
    return { at: row, cells };
  });
}

/** What is written over a column, and over the group of columns it belongs to, from the top down. `first` is the first column of the table, and `from` its first row. */
export function titlesOf(rows: Row[], c: number, first: number, from: number): { own: string; all: string[] } {
  const mine = rows.findLastIndex((r) => r.cells[c]);
  // a title over several columns stands in the first of them
  const all = rows.map(({ at, cells }, i) => cells[c] || (i < mine || (mine < 0 && at < from - 1) ? (cells.slice(first, c).findLast(Boolean) ?? "") : ""));
  return { own: rows[mine]?.cells[c] ?? "", all: all.filter(Boolean) };
}

/**
 * The name of a sample from what stands over its column: everything that is no quantity. A title that all the readings
 * have tells none from the others, and neither does one that stands over several columns.
 */
export function nameOf({ own, all }: { own: string; all: string[] }, alike: boolean, shared: boolean): string {
  const twice = (s: string) => s === own && all.some((q) => q !== own && (own.startsWith(q) || q.startsWith(own)));
  const said = all.filter((s, i) => !isQuantity(s) && all.indexOf(s) === i && !twice(s));
  const others = alike ? said.filter((s) => s !== own) : said;
  const over = others.length || shared ? others : said;
  // "Mean" under the name of a sample names nothing
  return (over.length > 1 ? over.filter((s) => !/^(mean|average|avg\.?)$/i.test(s)) : over).join(", ");
}

const isNamed = (cells: Grid["columns"][number] = [], { from, to }: Pick<Table, "from" | "to">): boolean => areNames(Array.from({ length: to - from }, (_, i) => cells[from + i]));

/**
 * The column with the names of the samples. It stands between the amounts and the readings, or else next to them, on the
 * left or on the right. `taken` tells which amounts those names belong to that were found already.
 */
function namesBeside(grid: Grid, t: Table, taken: Map<number, number>): number | undefined {
  const between = Array.from({ length: Math.max(0, t.columns[0] - t.x - 1) }, (_, i) => t.x + 1 + i);
  const before = grid.columns.findLastIndex((v, c) => c < t.x && v.slice(t.from, t.to).some((q) => q !== undefined && q !== ""));
  const c = [...between, before, t.columns[t.columns.length - 1] + 1].find((k) => (taken.get(k) ?? t.x) === t.x && isNamed(grid.columns[k], t));
  if (c !== undefined) taken.set(c, t.x);
  return c;
}

/** The readings of a column that have no number in the column of positions, with the first word in their row. */
function aloneIn(grid: Grid, { from, to }: Table, across: number, c: number): [number, string][] {
  const out: [number, string][] = [];
  const [xs, ys] = [grid.columns[across], grid.columns[c]];
  for (let [r, gap] = [from, 0]; r < ys.length && gap < 3 && !(r >= to && (typeof ys[r] === "string" || isNumber(xs[r]))); r++) {
    const v = ys[r];
    gap = isNumber(v) || r < to ? 0 : gap + 1;
    if (isNumber(v) && !isNumber(xs[r])) out.push([v, String(grid.columns.find((q) => typeof q[r] === "string" && !isMissing(q[r] as string))?.[r] ?? "").trim()]);
  }
  return out;
}

/** A table with names down its first column, for a bar chart. */
export function barsIn(grid: Grid, source: string): OfferSet[] {
  const table = namedIn(grid);
  if (!table) return [];
  const traces = tracesFrom(table, source);
  if (grid.unsure && traces[0]) traces[0].warnings = [...traces[0].warnings, unsureNote(grid.unsure, false)];
  const first = traces[0]?.yTitle;
  return traces.length ? [{ kind: "sheet", title: `${grid.title}, as bars`, about: "", ask: traces.some((t) => t.yTitle !== first), bars: true, offers: traces.map((t) => ({ name: t.name, detail: "", points: t.cells!.filter((c) => c.values.length).length, first: t.yTitle === first, read: () => t })) }] : [];
}

/** A sheet with an empty title over the names of the rows, if its table came from R. */
function withFirst(grid: Grid): Grid {
  const { columns } = grid;
  const isFull = (v: unknown) => v !== undefined && v !== "";
  const wide = columns.findLastIndex((c) => c.some(isFull)) + 1;
  if (wide < 3) return grid;
  const top = Math.min(...columns.map((c) => c.findIndex(isFull)).filter((r) => r >= 0));
  const [titles, ...rows] = Array.from({ length: ENOUGH }, (_, i) => columns.slice(0, wide).map((c) => String(c[top + i] ?? "").trim())).filter((r) => r.some(Boolean));
  if (titles.pop() || !lacksFirst(titles, rows, "sheet")) return grid;
  return { ...grid, columns: columns.map((c, k) => Object.assign([...c], { [top]: k ? columns[k - 1][top] : undefined })) };
}

/** A sheet with only the first of the many rows of zeros at its end. */
function withoutTail(grid: Grid): Grid {
  const last = Math.max(-1, ...grid.columns.map((c) => c.findLastIndex((v) => v !== undefined && v !== "" && v !== 0)));
  return grid.columns.some((c) => c.length - last > TAIL) ? { ...grid, columns: grid.columns.map((c) => c.slice(0, last + 2)) } : grid;
}

/** A sheet as it is read. */
export const tended = (grid: Grid): Grid => withFirst(withoutTail(grid));

/** The traces in these sheets. Short tables are only offered where there is nothing else, as most of them are summaries. `drawn` gives those that charts show. */
export function offersIn(sheets: Grid[], source: string, drawn: () => Spectrum[] = () => []): OfferSet[] {
  const all = sheets.map(tended).map(inNumbers);
  const sizer = sizerSets(all, source);
  const none = { sets: [], taken: [] };
  const gas = sizer.sets.length ? none : isothermSets(all, source);
  const cells = sizer.sets.length || gas.sets.length ? none : impedanceSets(all, source);
  const thermal = sizer.sets.length || gas.sets.length || cells.sets.length ? none : thermalSets(all, source);
  const batteries = sizer.sets.length || gas.sets.length || cells.sets.length || thermal.sets.length ? none : batterySets(all, source);
  const sets = [...sizer.sets, ...gas.sets, ...cells.sets, ...thermal.sets, ...batteries.sets];
  const taken = new Set([...sizer.taken, ...gas.taken, ...cells.taken, ...thermal.taken, ...batteries.taken]);
  const rest = all.filter((g) => !taken.has(g));
  return sets.length ? [...sets, ...rest.flatMap((g) => offersOf(g, source, FEWEST))] : ordinary(rest, source, drawn);
}

function ordinary(given: Grid[], source: string, drawn: () => Spectrum[]): OfferSet[] {
  const grids = given.flatMap((g) => {
    const turned = lyingIn(g).map(inNumbers);
    return turned.length ? turned : [g];
  });
  const own = grids.map((g) => {
    const points = offersOf(g, source, FEWEST, undefined, drawn);
    // only the first is read at once, as a workbook can hold thousands
    const bars = points[0]?.offers[0].read().called && areResults(points.flatMap((s) => s.offers.map((o) => o.read()))) ? barsIn(g, source) : [];
    return bars.length ? bars : points;
  });
  /** The traces of all sheets. The first of them tells of the tables on sheets that gave none. */
  const together = (sets: OfferSet[][]) => {
    const first = sets.flat()[0]?.offers[0];
    if (!first) return [];
    const { read } = first;
    first.read = () => {
      const [t, more] = [read(), shortNote(grids.filter((_, k) => !sets[k].length).flatMap((g) => shortOnes(errorsApart(g), [], drawn)))];
      return more.length ? { ...t, warnings: [...t.warnings, ...more] } : t;
    };
    return sets.flat();
  };
  const usual = together(own);
  if (usual.length) return usual;
  const loops = together(grids.map((g) => offersOf(g, source, FEWEST, "back", drawn)));
  if (loops.length) return loops;
  const all = grids.map((g) => ({ g, bars: barsIn(g, source), points: offersOf(g, source, FEWEST_OF_ALL) }));
  const none = all.every((o) => !o.bars.length && !o.points.length);
  const kept = all.map(({ g, bars, points }) => asBarsOrPoints(bars, points.length || !(none || bars.length) ? points : offersOf(g, source, FEWEST_OF_ALL, "titled")));
  return [...kept.flatMap((o) => o.bars), ...kept.flatMap((o) => o.points)];
}

/** Signals of a detector, as opposed to results that were worked out from them. */
const isSignal = (t: Spectrum): boolean => t.kind !== "other" || /\b(area|height|signal|response|counts?)\b/i.test(t.yTitle ?? "");

/** Are these readings against an amount that was set, or against a result for the same samples from elsewhere? */
const isAgainst = ({ xTitle = "", yTitle = "", xUnit }: Spectrum): boolean => isCompared(xTitle, yTitle) || (!isResult(xTitle) && !/^\s*(t|tau|\u03c4)[\s_]*\d\b/i.test(xTitle) && (xUnit !== "other" || conditionOf(xTitle) !== null));

/** Pairs of numbers beside the names of samples, such as the lifetimes and amplitudes of fits, are results of each sample where the first of them is in no order, and nothing says that it was set. */
export const areResults = (all: Spectrum[]): boolean => all.some((t) => t.called) && all.some((t) => t.samples) && !all.some(isAgainst);

/** Beside the names of samples there can be an amount to plot against. Signals over it make a curve, and for results only the user knows what is wanted. */
function asBarsOrPoints(bars: OfferSet[], points: OfferSet[]): { bars: OfferSet[]; points: OfferSet[] } {
  const all = points.flatMap((s) => s.offers.map((o) => o.read()));
  const against = all.filter(isAgainst);
  const curve = against.length > 0 && all.every((t) => against.includes(t) && conditionOf(t.xTitle ?? "") !== null && isSignal(t));
  return { bars: curve ? [] : bars, points: !bars.length || against.length ? points : [] };
}

/** A table that is too short to be read beside longer ones, and where it stands from them. */
interface Short {
  grid: Grid;
  table: Table;
  place: "beside" | "same sheet" | "other sheet";
}

/** Those of a sheet, but for the ones that a chart shows. */
function shortOnes(grid: Grid, long: Table[], drawn: () => Spectrum[]): Short[] {
  if (grid.sep !== undefined || grid.lying) return [];
  const columns = grid.columns.map((c) => c.slice());
  const numbers = ({ from, to }: Table, c: number) => Array.from({ length: to - from }, (_, i) => [columns[c]?.[from + i]].find(isNumber) ?? NaN);
  for (const t of long) {
    const mine = [t.x, ...t.columns];
    // that one is told of already
    for (let c = t.apart ?? columns.length; numbers(t, c).some(Number.isFinite); c++) mine.push(c);
    for (const c of mine) columns[c].fill(undefined, t.from, t.to);
  }
  const isLeft = (t: Table) => {
    const curves = t.columns.map((c) => numbers(t, c)).filter((y, k) => t.columns[k] !== t.x && pointsIn(numbers(t, t.x), y) >= FEWEST_TOLD);
    return curves.length > 0 && !drawn().some((d) => curves.some((y) => y.every((v) => Number.isNaN(v) || d.y.includes(v))));
  };
  const placeOf = (t: Table) => (!long.length ? "other sheet" : long.some((l) => l.from < t.to && l.to > t.from) ? "beside" : "same sheet");
  return tablesIn({ ...grid, columns }, FEWEST_OF_ALL).filter(isLeft).map((table) => ({ grid, table, place: placeOf(table) }));
}

/** What to tell of them, in the words for those of a text. */
function shortNote(all: Short[]): string[] {
  if (!all.length) return [];
  const [{ grid, table, place }] = all;
  const [there, long] = [place === "other sheet" ? `\u201c${grid.title}\u201d` : "", `has ${table.to - table.from} rows and begins in`];
  const row = `row ${table.from + 1}`;
  if (all.length > 1) return [there ? `${all.length} tables on other sheets were not read. The first ${long} ${row} of ${there}.` : `${all.length} other tables in this sheet were not read. The first ${long} ${row}.`];
  if (place === "beside") return [`Another table beside the readings was not read. It ${long} column ${letters(Math.min(table.x, ...table.columns))}.`];
  return [`Another table ${there ? `on the sheet ${there}` : "in this sheet"} was not read. It ${long} ${row}.`];
}

function offersOf(given: Grid, source: string, fewest: number, also?: Wanted, drawn?: () => Spectrum[]): OfferSet[] {
  const special = asExport(given, source);
  if (special) return special;
  const grid = errorsApart(given);
  const sets: OfferSet[] = [];
  const offers: Offer[] = [];
  const taken = new Map<number, number>();
  const tables = tablesIn(grid, fewest, also).map((t) => (cornered(grid, t) ? { ...t, from: t.from + 1 } : t));
  /** Over the readings of how many tables each title stands. */
  const over = new Map<string, number>();
  for (const t of tables) for (const title of new Set(t.columns.filter((c) => c !== t.x).map((c) => titleOver(grid, c, t.from)))) over.set(title, (over.get(title) ?? 0) + 1);
  const others = () => (drawn ? shortNote(shortOnes(grid, tables, drawn)) : []);
  for (const t of tables) {
    const numbers = (c: number) => Array.from(grid.columns[c].slice(t.from, t.to), (v) => (isNumber(v) ? v : NaN));
    // a potentiostat writes the time first, and that is seldom what the current is plotted against
    const used = [...new Set([t.x, ...t.columns])];
    const rows = t.under === undefined ? headsIn(grid, used, t.from, t.x) : arranged([...headsIn(grid, used, t.under, t.x).slice(-1), ...rowsOver(grid, used, t.from)], t.x);
    const title = (c: number) => rows.findLast((r) => r.cells[c])?.cells[c] ?? "";
    const measured = electrodePairs(t.columns.map(title), t.columns.map(numbers));
    const across = measured ? t.columns[measured[0].x] : t.x;
    const xs = numbers(across);
    const xHead = rows.map((r) => r.cells[across]).filter(Boolean).reverse();
    const titles = grid.columns.map((_, c) => (c === t.x || t.columns.includes(c) ? title(c) : ""));
    /** What was measured in a column. */
    const what = (c: number) => titleFor(titles, c, across, (k) => !t.columns.includes(k - 1));
    const errorsOf = measured ? new Map<number, ErrorColumn>() : errorsAmong([t.x, ...t.columns.filter((c) => c !== t.x)].map((c) => ({ at: c, title: title(c), v: numbers(c) })));
    const errors = [...errorsOf.values()].flatMap((e) => [e.at, ...e.more]);
    // samples can be numbered
    const names = t.columns.find((c) => c !== t.x && isNames(title(c))) ?? namesBeside(grid, t, taken);
    const called = names === undefined ? undefined : xs.map((_, i) => String(grid.columns[names][t.from + i] ?? "").trim());
    const readings = t.columns.filter((c) => (measured ? measured.some((q) => t.columns[q.y] === c) : c !== t.x && c !== names && !errors.includes(c)));
    const alike = readings.length > 1 ? readings.every((c) => (what(c) || titles[c]) === (what(readings[0]) || titles[readings[0]])) : over.get(titles[readings[0]])! > 1;
    const left: Left = { single: [], same: [], ...(t.apart !== undefined && { apart: [numbers(t.apart).filter(Number.isFinite).length, grid.sep === undefined ? letters(t.apart) : t.apart + 1] }) };
    let first: number | undefined;
    for (const c of readings) {
      const ys = xs.map((_, i) => {
        const v = grid.columns[c][t.from + i];
        return isNumber(v) ? v : NaN;
      });
      const got = ys.filter((v, i) => isNumber(v) && isNumber(xs[i]));
      const points = got.length;
      if (points === 1 && t.few?.includes(c)) left.single.push(title(c) || `Column ${letters(c)}`);
      // the readings of another table can begin beside the last rows of this one
      if (points < 2 || (points < fewest && aloneIn(grid, t, across, c).length > points)) continue;
      const { own, all } = titlesOf(rows, c, t.columns[0], t.from);
      if (isPosition(own, ys, positionIn(xHead) || xHead[0], xs)) continue;
      // templates have many columns with nothing but zeros, so they are only read when they are asked for
      if (got.every((v) => v === got[0])) {
        left.same.push([own || `Column ${letters(c)}`, got[0]]);
        continue;
      }
      first ??= c;
      const name = nameOf({ own, all }, alike, readings.some((k) => !titles[k])) || (what(c) ? "" : own) || grid.title;
      const opening = offers.length === 0;
      offers.push({
        name,
        detail: grid.lying ? `${grid.title} row ${grid.lying[c] + 1}` : grid.sep === undefined ? `${grid.title} ${letters(c)}` : `column ${c + 1}`,
        points,
        read: () => {
          const says = (i: number) => String(grid.columns[c][t.from + i] ?? "");
          const inside = grid.errors?.[c]?.slice(t.from, t.to).map((v) => (isNumber(v) ? v : NaN));
          const e = errorsOf.get(c);
          const s = spectrumOf({
            x: xs,
            y: ys,
            ...(inside?.some(Number.isFinite) ? { errors: inside, given: errorIn(own)?.is } : e && { errors: numbers(e.at), given: e.given, notes: errorsNote([e.at, ...e.more].map(title)) }),
            called,
            xHead: positionIn(xHead),
            yHead: [what(c), ...all.filter((s) => s !== own && !isLetter(s))].find((s) => kindOf(s) !== "other") ?? "",
            xTitle: xHead[0],
            yTitle: what(c) || own,
            name,
            source,
            rate: measured?.[0].rate,
          });
          const at = { ...(grid.sep === undefined && { sheet: sheetOf(grid) }), sep: grid.sep ?? "\t", from: t.from, to: t.to - 1, ...(rows.length && { titles: rows.at(-1)!.at }), x: across, y: c, ...(e && { errors: e.at }), ...(names !== undefined && { names }) };
          const remarks = grid.columns[across].slice(t.from, t.to).filter((v): v is string => typeof v === "string" && !isMissing(v) && !xHead.includes(v.trim()));
          const notes = [...lostNote(remarks, { rows: [0], lost: remarks.map((_, i) => i) }), ...aloneNote(aloneIn(grid, t, across, c), xHead[0] ?? ""), ...holesNote(holesIn(xs, ys, says, t.columns.length === 2)), ...codesNote(codesIn(ys)), ...(c === first ? leftNote(left) : []), ...(opening ? others() : []), ...(grid.unsure ? [unsureNote(grid.unsure)] : []), ...(grid.note ? [grid.note] : []), ...(grid.blank ? [blankNote(grid.blank)] : [])];
          return { ...s, ...(grid.sep !== "" && { at }), ...(notes.length && { warnings: [...s.warnings, ...notes] }) };
        },
      });
    }
  }
  if (offers.length) sets.push({ kind: "sheet", title: grid.title, about: "", offers: distinct(offers, grid.sep === undefined) });
  return sets;
}

/** Instrument exports pasted into a sheet, and text that Excel left in one column, are read as the text they were. */
function asExport(grid: Grid, source: string): OfferSet[] | null {
  const first = grid.columns[0] ?? [];
  const top = first.slice(0, 80);
  const known = top.some((v) => typeof v === "string" && (/time calibration\s*[:=]/i.test(v) || /^XYDATA$/.test(v.trim())));
  const oneColumn = first.length >= FEWEST && grid.columns.slice(1).every((c) => !c.some(isNumber)) && first.filter((v) => typeof v === "string" && /^[\d\s.,;+\-e"]+$/i.test(v)).length > first.length / 2;
  if (!known && !oneColumn) return null;
  const rows = Math.max(0, ...grid.columns.map((c) => c.length));
  const lines: string[] = [];
  for (let r = 0; r < rows; r++) lines.push(grid.columns.map((c) => c[r] ?? "").join("\t").trimEnd());
  try {
    const traces = readText(lines.join("\n"), source);
    const name = (s: string) => (s.startsWith(baseName(source)) ? s.replace(baseName(source), () => grid.title) : s);
    return [{ kind: "sheet", title: grid.title, about: "", offers: distinct(traces.map((t, i) => ({ name: name(t.name), detail: `${grid.title} ${i + 1}`, points: t.x.length, read: () => ({ ...t, name: name(t.name), ...(t.at && { at: { ...t.at, sheet: grid.title } }) }) }))) }];
  } catch {
    return null;
  }
}
