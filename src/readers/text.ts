import { isElectric } from "../core/currents";
import { isWavelength } from "../core/scan";
import { radiationFrom } from "../core/powder";
import { sweepsIn } from "../core/sweeps";
import { ReadError, tidy, type Kind, type Place, type Radiation, type Recorded, type Spectrum } from "../core/types";
import { conditionOf } from "../core/series";
import { alikeInSteps, aloneNote, rateText, baseName, decayKind, DRIVEN, errorIn, errorsAmong, errorsNote, isNext, isPosition, kindOf, neverBack, leftNote, positionIn, spectrumOf, strictlyMonotonic, takeTurns, unitOf, type Beside, type Left } from "./columns";
import { electrodePairs, mended } from "./electrode";
import { acrossIn, areHeaded, areNames, countsRows, isApart, isHeaded, isSetting, lacksFirst, listed, listedOver, loneIn, overTable, titleFor } from "./heads";
import { checkG } from "./jasco";
import { pointsIn } from "./sets";
import { bySize, dataSet, downBy, fromShimadzu, isWavelengthTitle } from "./shimadzu";
import { codesIn, codesNote, elapsedIn, elapsedTitle, holesIn, holesNote, isClock, isDate, isMissing, isNumeral, markOver, marksIn, mayHaveErrors, numberFrom, plusMinus, unsureNote, type Code, type Hole, type Mark, type Unsure } from "./numbers";
import { missing } from "./trouble";

/** UTF-16 without a mark at its beginning: every second byte of plain letters and digits is zero. */
function wide(b: Uint8Array): "utf-16le" | "utf-16be" | null {
  if (b[0] === 0xff && b[1] === 0xfe) return "utf-16le";
  if (b[0] === 0xfe && b[1] === 0xff) return "utf-16be";
  const n = Math.min(b.length - (b.length % 2), 2048);
  if (n < 40) return null;
  const zeros = [0, 0];
  for (let i = 0; i < n; i++) {
    if (b[i] === 0) zeros[i % 2]++;
    // small whole numbers in a binary file look alike, but some of them are no characters
    else if (b[i] < 9 || (b[i] > 13 && b[i] < 32)) return null;
  }
  const [few, most] = [0.01 * n, 0.45 * n];
  return zeros[0] < few && zeros[1] > most ? "utf-16le" : zeros[1] < few && zeros[0] > most ? "utf-16be" : null;
}

/** Decode text as spectrometer software writes it: UTF-8, UTF-16, or Windows-1252. */
export function decode(b: Uint8Array): string {
  const two = wide(b);
  if (two) return new TextDecoder(two).decode(b);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return new TextDecoder("windows-1252").decode(b);
  }
}

export const looksLikeText = (b: Uint8Array): boolean => wide(b) !== null || (b.length > 0 && !b.subarray(0, 8192).includes(0));

export const unquoted = (c: string): string => (c.startsWith('"') ? c.replace(/^"(.*)"$/, "$1").trim() : c);
const bySep = (sep: string) => (line: string) => line.split(sep).map((c) => unquoted(c.trim()));
/** Commas inside quotes do not separate. */
const byComma = (line: string) =>
  line.includes('"') ? [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].slice(0, -1).map((m) => m[1].trim().replace(/^"(.*)"$/s, "$1").replace(/""/g, '"').trim()) : bySep(",")(line);

interface Layout {
  sep: string;
  split(line: string): string[];
  /** Which of the cells these are, where some were left out. */
  kept?: number[];
  /** The columns with the names of points in a file of this page. `split` gives them empty. */
  names?: number[];
  /** What to tell of times that were read from a clock. */
  note?: string;
}

const LAYOUTS: Layout[] = [
  { sep: "\t", split: bySep("\t") },
  { sep: ";", split: bySep(";") },
  { sep: ",", split: byComma },
  // a title in quotes can have spaces inside it: "Wavelength nm." "Abs.", and so can a reading with its error: 120 ± 14
  { sep: " ", split: (l) => (l.includes('"') ? [...l.trim().replace(/^#\s*(?=")/, "").matchAll(/"([^"]*)"(?=\s|$)|\S+/g)].map((m) => (m[1] ?? m[0]).trim()) : l.trim().replace(/(\d)\s*(\u00b1|\+\/-)\s*(?=[\d.])/g, "$1$2").split(/\s+/)) },
];

/** Where commas part the cells, a space inside one doesn't stand between thousands: "1,5 123,4" is two numbers. */
const numeral = (cell: string, sep: string): boolean => (isNumeral(cell) && !(sep === "," && cell.includes(" "))) || plusMinus(cell) !== null;

/** The longest of these, without handing them all over at once, which fails for very many. */
export const widest = (rows: ArrayLike<unknown>[]): number => rows.reduce((most, r) => Math.max(most, r.length), 0);

/** A row has at least two numbers, or one and words for readings that are missing. A part of one begins with a number, and has something else beside it, or nothing. */
type Row = "row" | "part" | null;

function rowOf(cells: string[], sep: string): Row {
  let [full, numbers, words] = [0, 0, 0];
  let begins = false;
  for (const c of cells) {
    if (c === "") continue;
    full++;
    if (numeral(c, sep)) {
      numbers++;
      begins ||= full === 1;
    } else if (!isMissing(c)) words++;
  }
  if (full >= 2 && !words && (numbers === full || begins)) return "row";
  return begins ? "part" : null;
}

interface Block {
  /** The lines that hold a row, and those that were left out between them. */
  rows: number[];
  lost: number[];
  /** The table above, whose titles count for this one as well. */
  under?: Block;
}

/** So many rows of nothing but zeros at the end of a table are no readings any more, but a formula that was dragged down to the last row of its sheet. There can be a million of them. */
export const TAIL = 100;

/** So many rows show how a table is written. */
export const ENOUGH = 200;

/** The titles of a table that R or Python printed: the first one ends above the second column, and there is nothing above the first. */
function printed(line: string, rows: string[]): string[] {
  const end = /^ +\S.*?(?= {2}|$)/.exec(line)?.[0].length;
  return end && rows.every((l) => /^\d+ +\S+/.exec(l)?.[0].length === end) ? line.trim().split(/ {2,}/) : [];
}

/** The lines of a text, with an empty title over the names of the rows if R wrote it. */
function withFirst(lines: string[]): string[] {
  const top = lines.findIndex((l) => !isBlank(l));
  const rows = lines.slice(top + 1, top + 1 + ENOUGH).filter((l) => !isBlank(l));
  if (rows.length < FEWEST) return lines;
  const above = printed(lines[top], rows);
  if (above.length && lacksFirst(above, rows.map((l) => cellsOf(l, " ")), "print")) return lines.map((l, i) => (i === top ? ["", ...above].map((s) => `"${s}"`).join(" ") : l));
  const layout = LAYOUTS.find(({ split }) => split(rows[0]).length > 1 && split(rows[0]).length === split(lines[top]).length + 1);
  const quoted = rows.every((l) => /^"[^"]*"[\t ,;]/.test(l) && /\d/.test(l.replace(/"[^"]*"/g, "")));
  if (!layout || !lacksFirst(layout.split(lines[top]), rows.map(layout.split), quoted ? "quotes" : "text")) return lines;
  return lines.map((l, i) => (i === top ? `${layout.sep === " " ? '"" ' : layout.sep}${l}` : l));
}

/** The lines of a text, with only the first of such rows. */
export function linesOf(text: string): string[] {
  const lines = text.replace(/^\ufeff/, "").split(/\r\n|\n|\r/);
  let to = lines.length;
  while (to > 0 && lines[to - 1].trim() === "") to--;
  let from = to;
  while (from > 0 && lines[from - 1] === lines[to - 1]) from--;
  return to - from > TAIL && /^ *[\t,;][\s,;".0eE+-]*$/.test(lines[from]) ? lines.slice(0, from + 1) : withFirst(lines);
}

/** Excel writes the marks between the cells in an empty row too. */
export const isBlank = (line: string): boolean => /^[\s,;]*$/.test(line);

/** So many lines of something else can stand between the rows of one table, such as a remark or its titles again on a new page. */
const BETWEEN = 5;

/** The tables in a text whose cells are parted like this. One goes on past a line that holds something else, as long as its first column does. */
function blocksIn(lines: string[], { sep, split }: Layout): Block[] {
  const cells = lines.map((l) => (/\d/.test(l) ? split(l) : null));
  const kind = cells.map((c): Row => (c ? rowOf(c, sep) : null));
  const blank = (i: number) => isBlank(lines[i]);
  const runs: Block[] = [];
  for (let i = 0; i < kind.length; i++) {
    if (kind[i] !== "row") continue;
    const rows = [i];
    let j = i + 1;
    for (; j < kind.length && (kind[j] === "row" || (blank(j) && kind[j + 1] === "row")); j++) if (kind[j] === "row") rows.push(j);
    runs.push({ rows, lost: [] });
    i = j;
  }
  if (!runs.length) return [];
  // the first column with anything in it, and the mark in its numbers, to see where it goes on
  const [all, wide] = [runs.flatMap((r) => r.rows), runs.reduce((most, r) => Math.max(most, cells[r.rows[0]]!.length), 0)];
  let first = 0;
  while (first < wide - 1 && all.every((i) => !cells[i]![first])) first++;
  const mark = marksIn([all.map((i) => cells[i]![first] ?? "")], sep).decimal[0];
  const at = (i: number) => numberFrom(cells[i]?.[first] ?? "", mark);
  /** The usual step of the first column, with the way that it goes. */
  const stepOf = ({ rows }: Block, end: "first" | "last"): number => {
    const near = end === "first" ? rows.slice(0, 12) : rows.slice(-12);
    const steps = near.slice(1).map((i, k) => at(i) - at(near[k])).filter((d) => Number.isFinite(d) && d !== 0);
    return steps.sort((a, b) => a - b)[steps.length >> 1] ?? NaN;
  };
  const evenly = (all: number[]) => all.every((v, i) => i === 0 || (v !== all[0] && Math.abs(v - all[i - 1] - (all[1] - all[0])) < 0.01 * Math.abs(all[1] - all[0])));
  const inOrder = (all: number[], way: number) => all.every((v, i) => Number.isFinite(v) && (i === 0 || (v - all[i - 1]) * way > 0));
  /** Does the table go on from `a` to `b`, with these lines between? */
  const goesOn = (a: Block, b: Block, between: number[]): boolean => {
    const [last, next] = [at(a.rows[a.rows.length - 1]), at(b.rows[0])];
    const steps = [stepOf(a, "last"), stepOf(b, "first")].filter(Number.isFinite);
    const empty = between.length > 0 && between.every((i) => kind[i] === "part" && Number.isFinite(at(i)));
    // where every other reading is missing, no two of them stand together to give the step
    if (!steps.length && empty) return evenly([last, ...between.map(at), next]);
    if (!steps.length || !steps.every((d) => (next - last) * d > 0)) return false;
    if (empty) return inOrder([last, ...between.map(at), next], next - last);
    return between.length <= BETWEEN && Math.abs(next - last) <= 1.6 * (between.length + 1) * Math.max(...steps.map(Math.abs));
  };
  const out: Block[] = [runs[0]];
  for (const b of runs.slice(1)) {
    const a = out[out.length - 1];
    const between: number[] = [];
    for (let i = a.rows[a.rows.length - 1] + 1; i < b.rows[0]; i++) if (!blank(i)) between.push(i);
    if (!goesOn(a, b, between)) {
      out.push(b);
      continue;
    }
    for (const i of between) (kind[i] === "part" && Number.isFinite(at(i)) ? a.rows : a.lost).push(i);
    for (const i of b.rows) a.rows.push(i);
  }
  // the first and last readings can be missing as well, such as "<0.001" on both sides of a peak
  for (const [k, b] of out.entries()) {
    const width = cells[b.rows[0]]!.length;
    const reach = (from: number, way: 1 | -1, stop: number): number[] => {
      const more: number[] = [];
      const step = stepOf(b, way > 0 ? "last" : "first") * way;
      for (let [i, had] = [from + way, at(from)]; i !== stop && kind[i] === "part" && (cells[i]!.length === width || (sep === " " && cells[i]!.length === 1)) && (at(i) - had) * step > 0 && Math.abs(at(i) - had) < 1.6 * Math.abs(step); [i, had] = [i + way, at(i)]) more.push(i);
      return more;
    };
    const after = reach(b.rows[b.rows.length - 1], 1, out[k + 1]?.rows[0] ?? lines.length);
    b.rows = [...reach(b.rows[0], -1, k ? out[k - 1].rows[out[k - 1].rows.length - 1] : -1).reverse(), ...b.rows, ...after];
  }
  return out;
}

/** A time of day, as programs that log readings write it before each of them. */
const CLOCK = /\b\d{1,4}:\d{2}(:\d{2})?\b/;

/**
 * The same way to part the cells, without columns that hold words all the way down, such as "OK" for each reading, or the
 * time of day before it. Where the readings have no other positions than the times of a clock, those become the time that
 * has gone by. Names that differ from row to row are left in place, as those belong to a bar chart.
 */
function withoutWords(lines: string[], layout: Layout): Layout | null {
  if (layout.sep === " ") return null;
  const tables = new Map<number, { rows: string[][]; at: number[] }>();
  for (const [i, l] of lines.entries()) {
    if (!/\d/.test(l)) continue;
    const cells = layout.split(l);
    const numbers = cells.filter((c) => c !== "" && numeral(c, layout.sep)).length;
    if (cells.length < 2 || numbers < (cells.length > 2 && !cells.some(isClock) ? 2 : 1) || (cells.length === 2 && !isClock(cells[0]))) continue;
    const had = tables.get(cells.length) ?? { rows: [], at: [] };
    had.rows.push(cells);
    had.at.push(i);
    tables.set(cells.length, had);
  }
  const [width, { rows, at }] = [...tables].reduce((a, b) => (b[1].rows.length > a[1].rows.length ? b : a), [0, { rows: [], at: [] }] as [number, { rows: string[][]; at: number[] }]);
  if (rows.length < SECOND) return null;
  const words = Array.from({ length: width }, (_, c) => {
    const texts = rows.map((r) => r[c]).filter((v) => v !== "" && !numeral(v, layout.sep) && !isMissing(v));
    return texts.length > 0.9 * rows.length && (texts.every((v) => CLOCK.test(v)) || texts.every(isDate) || (c > 0 && new Set(texts).size <= Math.max(3, 0.1 * rows.length)));
  });
  if (!words.includes(true)) return null;
  const titled = lines.slice(Math.max(0, at[0] - 3), at[0]).findLastIndex((l) => l.trim() !== "") + Math.max(0, at[0] - 3);
  const titles = at[0] > 0 && titled < at[0] ? layout.split(lines[titled] ?? "") : [];
  const times = timesIn(rows, words, titles.length === width ? titles : [], layout.sep);
  if (times) words[times.column] = false;
  const passed = new Map(times ? at.map((i, k) => [lines[i], times.cells[k]]) : []);
  const split = (l: string) => {
    const cells = layout.split(l);
    if (cells.length !== width) return cells;
    if (times) cells[times.column] = passed.get(l) ?? (l === lines[titled] ? times.title : cells[times.column]);
    return cells.filter((_, c) => !words[c]);
  };
  return { ...layout, split, kept: words.flatMap((w, c) => (w ? [] : [c])), ...(times?.note && { note: times.note }) };
}

/** A number without a decimal mark, which can stand among others whichever mark they have. */
const markless = (v: number): string => (Number.isFinite(v) ? v.toExponential(11).replace(/^(-?\d)\.(\d+)e(.*)$/, (_, a, b, e) => `${a}${b}e${Number(e) - 11}`) : "");

/** Times of a clock are the positions of a table where the first column of numbers holds none itself. */
function timesIn(rows: string[][], words: boolean[], titles: string[], sep: string): { column: number; cells: string[]; title: string; note?: string } | null {
  const column = words.findIndex((w, c) => w && rows.every((r) => r[c] === "" || CLOCK.test(r[c])));
  const next = words.indexOf(false);
  if (column < 0 || next < 0) return null;
  const own = rows.map((r) => r[next]);
  const title = titles[next] ?? "";
  const mark = marksIn([own], sep).decimal[0];
  if (strictlyMonotonic(own.map((s) => numberFrom(s, mark))) && (!title || unitOf(title) !== null || conditionOf(title)?.what === "time" || DRIVEN.test(title))) return null;
  // the date can stand in a column of its own
  const day = words.findIndex((w, c) => w && c !== column && rows.every((r) => isDate(r[c])));
  const passed = elapsedIn(rows.map((r) => (day < 0 ? r[column] : `${r[day]} ${r[column]}`)), titles[column]);
  return passed && { column, cells: passed.since.map(markless), title: elapsedTitle(passed.unit), ...(passed.note && { note: passed.note }) };
}

/**
 * The same way to part the cells, with the names of points apart where this page saved them: under "Name" behind the
 * readings, with the names of the traces in the line above. They can be numbers, and the next trace can be longer.
 */
function withNames(lines: string[], layout: Layout): Layout {
  const [over = [], titles = []] = lines.slice(0, 2).map(layout.split);
  const names = titles.flatMap((t, c) => (c > 1 && t === "Name" && over.some(Boolean) && !over[c] && !over[c - 1] ? [c] : []));
  return names.length ? { ...layout, names, split: (l) => layout.split(l).map((s, c) => (names.includes(c) ? "" : s)) } : layout;
}

/** The cells of a line that are parted by this. */
export const cellsOf = (line: string, sep: string): string[] => (LAYOUTS.find((l) => l.sep === sep) ?? LAYOUTS[3]).split(line);

/** Every table in a text whose cells are parted by this, with its first line and its last, and how many columns it has. */
export function tablesParted(lines: string[], sep: string): { from: number; to: number; width: number }[] {
  const layout = withNames(lines, LAYOUTS.find((l) => l.sep === sep) ?? LAYOUTS[3]);
  const rowsIn = (list: Block[]) => list.reduce((n, b) => Math.max(n, b.rows.length), 0);
  const plain = blocksIn(lines, layout);
  const fewer = withoutWords(lines, layout);
  const other = fewer ? blocksIn(lines, fewer) : [];
  const blocks = rowsIn(other) > rowsIn(plain) ? other : plain;
  return blocks.filter((b) => b.rows.length >= FEWEST).map(({ rows }) => ({ from: rows[0], to: rows[rows.length - 1], width: widest(rows.map((i) => layout.split(lines[i]))) }));
}

/** Fewer rows than this make no table, and a second table in a file has at least as many as the other number. */
const FEWEST = 3;
const SECOND = 8;
const ALL = 0.98;

interface Found {
  layout: Layout;
  /** The table with the most rows, and others like it, in the order of the file. */
  blocks: Block[];
  /** Other tables, which hold something else or are too short. */
  others: Block[];
}

/** The longest table of numbers in a text, and those that are like it. */
function findBlocks(lines: string[]): Found | null {
  let best: { layout: Layout; blocks: Block[]; main: Block } | null = null;
  const attempt = (layout: Layout): void => {
    const blocks = blocksIn(lines, layout);
    const main = blocks.reduce<Block | null>((a, b) => (!a || b.rows.length > a.rows.length ? b : a), null);
    if (main && (!best || main.rows.length > best.main.rows.length)) best = { layout, blocks, main };
  };
  // once a table has nearly every line with a digit in it, no other way to part the cells can do better
  const most = lines.reduce((n, l) => n + (/\d/.test(l) ? 1 : 0), 0);
  const done = (): boolean => best !== null && best.main.rows.length > ALL * most;
  // a mark that is nowhere parts nothing, and a file can have a million lines to look through
  const layouts = LAYOUTS.filter((l) => l.sep === " " || lines.some((s) => s.includes(l.sep))).map((l) => withNames(lines, l));
  for (const layout of layouts) if (!done()) attempt(layout);
  for (const layout of layouts) {
    const fewer = done() ? null : withoutWords(lines, layout);
    if (fewer) attempt(fewer);
  }
  if (!best) return null;
  const { layout, blocks, main } = best as { layout: Layout; blocks: Block[]; main: Block };
  if (main.rows.length < FEWEST) return null;
  const width = (b: Block) => layout.split(lines[b.rows[b.rows.length >> 1]]).length;
  const titles = (b: Block) => {
    let i = b.rows[0] - 1;
    while (i >= 0 && isBlank(lines[i])) i--;
    return i >= 0 && !blocks.some((q) => q.rows[q.rows.length - 1] === i) ? lines[i].trim() : "";
  };
  const many = blocks.filter((b) => b !== main && b.rows.length >= SECOND);
  // a spectrum can stand under another one without titles of its own, with nothing between them or with its name
  const positions = (b: Block) => {
    const first = b.rows.map((i) => layout.split(lines[i]).find((c) => c !== "") ?? "");
    const [mark] = marksIn([first], layout.sep).decimal;
    return first.map((c) => numberFrom(c, mark));
  };
  for (const [k, b] of blocks.entries()) {
    const a = blocks[k - 1];
    if (!a || a.rows.length < SECOND || b.rows.length < SECOND || width(a) !== width(b)) continue;
    const between = lines.slice(a.rows[a.rows.length - 1] + 1, b.rows[0]).map(layout.split).filter((c) => c.some(Boolean));
    if (between.length < 2 && between.every((c) => loneIn(c)) && alikeInSteps(positions(a), positions(b))) b.under = a.under ?? a;
  }
  const root = (b: Block) => b.under ?? b;
  const alike = many.filter((b) => root(b) === root(main) || (width(b) === width(main) && titles(b) === titles(main)));
  // over a table there can be numbers among the settings, but what stands under it was measured or worked out
  const below = blocks.filter((b) => b.rows.length < SECOND && b.rows[0] > main.rows[0] && (b.rows.length >= FEWEST || width(b) === width(main)));
  return { layout, blocks: [main, ...alike].sort((a, b) => a.rows[0] - b.rows[0]), others: [...many.filter((b) => !alike.includes(b)), ...below].sort((a, b) => a.rows[0] - b.rows[0]) };
}

interface Numbers {
  cells: string[][];
  rows: number[][];
  /** The errors in cells such as "120 ± 14", if there are any. */
  errors?: number[][];
  marks: Mark[];
  unsure?: Unsure;
}

/** The cells of a table and the numbers in them, by row, with the mark that stands before their decimals. */
function numbersOf(lines: string[], { rows: at }: Block, { sep, split }: Pick<Layout, "sep" | "split">): Numbers {
  const all = at.map((i) => split(lines[i]));
  const apart = at.some((i) => mayHaveErrors(lines[i])) ? all.map((r) => r.map(plusMinus)) : null;
  const cells = apart ? all.map((r, i) => r.map((s, c) => apart[i][c]?.[0] ?? s)) : all;
  const { decimal, unsure } = marksIn(Array.from({ length: widest(cells) }, (_, c) => cells.map((r) => r[c] ?? "")), sep, undefined, () => markOver(lines, at[0]));
  return {
    cells, rows: cells.map((r) => r.map((s, c) => numberFrom(s, decimal[c]))), marks: decimal, ...(unsure && { unsure }),
    ...(apart?.some((r) => r.some(Boolean)) && { errors: apart.map((r) => r.map((e, c) => (e ? numberFrom(e[1], decimal[c]) : NaN))) }),
  };
}

/**
 * A table without the columns that hold no number, such as an empty one that keeps two samples apart. `full` says which
 * columns are left, and `title` does the same to a line over them. A title over an empty column belongs to the next one, if that has none.
 */
function withoutEmpty({ cells, rows, errors, marks }: Numbers, sep: string): Omit<Numbers, "unsure"> & { full: number[]; title(line: string[]): string[] } {
  const all = Array.from({ length: widest(rows) }, (_, c) => c);
  const full = all.filter((c) => rows.some((r) => Number.isFinite(r[c])));
  if (full.length === all.length || !full.length) return { full: all, cells, rows, errors, marks, title: (line) => line };
  const only = <V>(r: V[]): V[] => full.filter((c) => c < r.length).map((c) => r[c]);
  return {
    full, cells: cells.map(only), rows: rows.map(only), errors: errors?.map(only), marks: only(marks),
    title: (line) => {
      // titles with blanks inside, that were cut there, don't stand over their columns
      if ((sep === " " && line.length !== all.length) || mended(line, full.length) !== line) return line;
      const own = [...line];
      for (let c = 1; c < own.length; c++) if (!full.includes(c - 1)) own[c] ||= own[c - 1];
      return own.filter((_, c) => c >= all.length || full.includes(c));
    },
  };
}

/** A plain table by its columns, with what stands over each of them, the nearest first. */
export interface PlainTable {
  columns: { heads: string[]; v: number[] }[];
  /** A line over the titles that can name the sample. */
  name?: string;
}

/** The plain tables of a text that are like its longest, the lines around them, and what to tell of what was left out or could be wrong. */
export function plainTables(text: string): { tables: PlainTable[]; around: string[]; notes: string[] } | null {
  const lines = withoutSigns(linesOf(text));
  const found = findBlocks(lines);
  if (!found) return null;
  const { split, note } = found.layout;
  const notes = new Set<string>(note ? [note] : []);
  const inside = new Set(found.blocks.flatMap((b) => b.rows));
  const tables = found.blocks.map((block, k): PlainTable => {
    const { rows, unsure } = numbersOf(lines, block, found.layout);
    if (unsure) notes.add(unsureNote(unsure, false));
    for (const l of lostNote(lines, block)) notes.add(l);
    const width = widest(rows);
    const over: string[][] = [];
    let top = block.rows[0];
    let name: string | undefined;
    const stop = k ? found.blocks[k - 1].rows[found.blocks[k - 1].rows.length - 1] + 1 : 0;
    for (; top > stop && over.length < 3; top--) {
      const line = lines[top - 1];
      if (line.trim() === "") continue;
      // where spaces part the numbers, the titles have some inside them too
      const cells = [split(line), line.trim().split(/\s{2,}|\t|(?<=[)\]])\s+/)].find((q) => q.length > 1 && q.length <= width);
      if (!cells) {
        if (over.length) name = line.trim();
        break;
      }
      over.push(cells);
    }
    return { columns: Array.from({ length: width }, (_, c) => ({ heads: over.map((r) => r[c]?.trim() ?? "").filter(Boolean), v: rows.map((r) => r[c] ?? NaN) })), ...(name && { name }) };
  });
  const other = othersNote(found.others);
  return { tables, around: lines.filter((_, i) => !inside.has(i)), notes: [...notes, ...(other ? [other] : [])] };
}

function othersNote(others: Block[]): string | null {
  if (!others.length) return null;
  const [n, line] = [others[0].rows.length, others[0].rows[0] + 1];
  const long = `${n} ${n > 1 ? "rows" : "row"}`;
  return others.length > 1 ? `${others.length} other tables in this file were not read. The first has ${long} and begins in line ${line}.` : `Another table in this file was not read. It has ${long} and begins in line ${line}.`;
}

/** Lines whose readings all have a sign for per cent behind them, without it. Titles such as "10%" keep theirs. */
function withoutSigns(lines: string[]): string[] {
  const signed = /\d\s?%\s*"?\s*(?=[\t;,]|$)/;
  const begins = /^\s*"?[-+]?[\d.]/;
  const rows = lines.filter((l) => begins.test(l));
  if (rows.length < FEWEST || rows.filter((l) => signed.test(l)).length < 0.5 * rows.length) return lines;
  return lines.map((l) => (begins.test(l) ? l.replace(/(\d)\s?%(?=\s*"?\s*([\t;,]|$))/g, "$1") : l));
}

export const readText = (text: string, source: string): Spectrum[] => readTables(text, source).flat();

/** The spectra in a text, a list for each table in it. */
export function readTables(text: string, source: string): Spectrum[][] {
  const lines = withoutSigns(linesOf(text));
  if (/^TITLE\t/.test(lines[0]) && lines.some((l) => l.trim() === "XYDATA")) return [readJascoText(lines, source)];
  if (/^#FORMAT\s*:\s*EMSA/i.test(lines[0])) return [readEmsa(lines, source)];
  const cal = lines.slice(0, 80).map((l) => /time calibration\s*[:=]\s*([\d.,eE+-]+)\s*(ns|sec)\/ch/i.exec(l)).find(Boolean);
  const decay = cal && readDecay(lines, Number(cal[1].replace(",", ".")) * (cal[2].toLowerCase() === "ns" ? 1 : 1e9), source);
  if (decay) return [decay];

  const found = findBlocks(lines);
  if (!found) throw new ReadError("No columns of numbers were found in this file.");
  const { blocks, others } = found;
  const inside = new Set(blocks.flatMap((b) => b.rows));
  const around = lines.filter((_, i) => !inside.has(i));
  const tables: Spectrum[][] = [];
  const titles = new Map<Block, number | undefined>();
  let problem: unknown;
  for (const [k, b] of blocks.entries()) {
    try {
      tables.push(readBlock(lines, b, k ? blocks[k - 1].rows[blocks[k - 1].rows.length - 1] + 1 : 0, found.layout, around, source, b.under && titles.get(b.under)));
      titles.set(b, tables[tables.length - 1][0].at?.titles);
    } catch (e) {
      problem = e;
    }
  }
  if (!tables.length) throw problem;
  const all = tables.flat();
  if (tables.length > 1) numbered(all);
  const other = othersNote(others);
  if (other) all[0].warnings = [...all[0].warnings, other];
  return tables;
}

/** Give traces with the same name a number each. */
export function numbered(list: Spectrum[]): void {
  const same = (s: Spectrum) => list.filter((q) => q.name === s.name);
  const names = list.map((s) => (same(s).length > 1 ? `${s.name} ${same(s).indexOf(s) + 1}` : s.name));
  list.forEach((s, i) => (s.name = names[i]));
}

/** What to tell of lines that stood between the readings and hold none. Titles that come again on every page are no loss. */
export function lostNote(lines: string[], { rows, lost }: Block): string[] {
  const over = new Set(lines.slice(Math.max(0, rows[0] - 4), rows[0]).map((l) => l.trim()));
  const real = lost.map((i) => lines[i].trim()).filter((l) => !over.has(l));
  if (!real.length) return [];
  const one = `\u201c${real[0].length > 50 ? `${real[0].slice(0, 48)}\u2026` : real[0].replace(/\s+/g, " ")}\u201d`;
  return [real.length > 1 ? `${real.length} lines between the readings were left out, such as ${one}.` : `A line between the readings was left out: ${one}.`];
}

/** "300,5,0,123" can be two numbers with decimal commas. Nothing says so but the titles, or a zero that no number begins with. */
function commasNote(titles: string[], cells: string[][], width: number): string[] {
  if (titles.length >= width) return [];
  const some = cells.slice(0, 200);
  const names = titles.filter((c) => c !== "").length;
  const whole = names > 1 && some.every((r) => r.every((c) => /^\s*(-?\d+)?\s*$/.test(c)));
  // two digits can be a month or a minute
  const end = some.flatMap((r) => r.slice(1)).find((c) => /^\s*0\d\d/.test(c));
  if (!whole && !end) return [];
  const sign = whole ? `There are ${names} titles over ${width} columns of whole numbers.` : `\u201c${end!.trim()}\u201d looks like the end of a number.`;
  return [`${sign} If commas stand inside the numbers as well as between them, the columns are wrong. Save the file with semicolons or tabs between the columns, and open it again.`];
}

/**
 * The spectra in one table of a text. What stands over it is no further up than line `from`, but for `titles` that it
 * shares with the table above. `counts` are columns that only count the rows.
 */
function readBlock(lines: string[], block: Block, from: number, layout: Layout, around: string[], source: string, titles?: number, counts: number[] = []): Spectrum[] {
  const { split } = layout;
  const start = block.rows[0];
  const found = numbersOf(lines, block, layout);
  for (const r of found.rows) for (const c of counts) r[c] = NaN;
  const { full, cells, rows, errors, marks, title } = withoutEmpty(found, layout.sep);
  const { unsure } = found;
  // a name stands before the first reading of each sample only, and the rows under it are no table without that one
  const first = start > from ? split(lines[start - 1]) : [];
  if (first.slice(0, full[0]).some((s, c) => s && !counts.includes(c)) && first.filter((c) => numeral(c, layout.sep)).length > 1) throw new ReadError("No columns of numbers were found in this file.");
  const tops = [...(titles === undefined ? [] : [titles]), ...lines.map((_, i) => i).slice(Math.max(from, start - 3), start).filter((i) => !isBlank(lines[i]))];
  const above = tops.map((i) => title(split(lines[i])));
  const before = rows.length;
  const across = numbersAcross(rows, above, marks);
  const shifted = rows.length < before;
  if (shifted) for (const r of [cells, errors]) r?.shift();
  const width = widest(rows);
  const col = Array.from({ length: width }, (_, c) => rows.map((r) => r[c] ?? NaN));
  const small = across || layout.names ? null : smallBeside(col, full);
  const used = col.map((c, i) => c.some(Number.isFinite) && !(small && i >= small.from && i < small.to));
  const many = used.filter(Boolean).length;
  // what each column holds comes last, and the names of the samples before that
  const heads = across ? [] : (listedOver((i) => listed(title(split(lines[i])), layout.sep, many), from, start) ?? overTable(above.map((r, i) => ({ at: tops[i], cells: whole(r, lines[tops[i]], layout.sep, many) })), many, layout.sep));
  const titled = shifted ? start : across ? tops.findLast((_, i) => above[i].slice(1, 3).every((c) => c !== "" && isNumeral(c))) : heads.at(-1)?.at;
  /** Where a curve stands, by the columns of the file. */
  const inFile = (c: number) => layout.kept?.[full[c]] ?? full[c];
  const placeOf = (x: number, y: number, errors?: number): Place => ({ sep: layout.sep, from: block.rows[shifted ? 1 : 0], to: block.rows[block.rows.length - 1], ...(titled !== undefined && { titles: titled }), x: inFile(x), y: inFile(y), ...(errors !== undefined && { errors: inFile(errors) }) });
  const shimadzu = fromShimadzu(around);
  const recorded = settingsIn(around) ?? shimadzu?.recorded;
  // the wavelengths of excitation can go down a 3D scan, and those of emission across
  const down = across ? downBy(above.map((l) => l[0] ?? "").findLast((s) => s !== "") ?? "") : null;
  const modes = modesIn(around);
  const told = shimadzu || recorded || down ? { ...shimadzu, ...(recorded && { recorded }), ...(down && { kind: (down === "ex" ? "excitation" : "emission") as Kind }) } : undefined;
  const remarks = [...(layout.sep === "," ? commasNote(titled === undefined ? [] : split(lines[titled]), cells, width) : []), ...(unsure ? [unsureNote(unsure)] : []), ...(layout.note ? [layout.note] : []), ...lostNote(lines, block)];

  if (width === 2 && isXray(col[0], col[1])) {
    return [{ ...tidy(col[0].map((v) => v / 1000), col[1]), name: baseName(source), source, kind: "edx", xUnit: "keV", yUnit: "counts", xUnitGuessed: true, at: placeOf(0, 1), warnings: remarks }];
  }

  const own = heads.at(-1)?.cells ?? [];
  const counting = across ? [] : full.filter((_, c) => countsRows([0, 1, 2].map((k) => own[c + k] ?? ""), col.slice(c, c + 3)));
  if (counting.length) return readBlock(lines, block, from, layout, around, source, titles, [...counts, ...counting]);
  if (width === 2 && !across) {
    const parts = oneBelowTheOther(col[0], col[1]);
    if (parts) {
      const base = baseName(source);
      const warnings = [`This file has ${parts.length} spectra one below the other, and doesn\u2019t say what changed from one to the next. Type that under \u201cMap and 3D\u201d.`];
      return parts.map((p, i) => ({ ...spectrumOf({ ...p, xHead: own[0] ?? "", yHead: own[1] ?? "", name: `${base} ${i + 1}`, source }), ...told, scan: base, at: placeOf(0, 1), warnings: [...warnings, ...remarks] }));
    }
  }

  // numbers across the top name the columns, and what stands around them says what is in the first
  const x = positionIn(above.map((l) => l[0] ?? "").reverse());
  const distinct = own.length > 3 && own.slice(1).every((s, i) => s !== "" && !own.includes(s, i + 2));
  const head = across ? [x, ...across] : own;
  // a few titles over many columns with names of their own are those of the quantities
  const names = heads.at(-2)?.cells ?? [];
  const headed = !across && areHeaded(names, own);
  const over = distinct && !headed && names.filter(Boolean).length < own.length / 2 ? [] : names;
  /** "RawData ..." over a column says what was done to the readings, and nothing about what they are. */
  const text1 = (c: number) => (c > 0 && dataSet(head[c] ?? "") ? "" : (head[c] ?? ""));
  const says = (c: number, x: number) => (head[c] && !text1(c) ? "" : titleFor(col.map((_, k) => text1(k)), c, x, (k) => full[k] - full[k - 1] > 1));
  const lone = above.flatMap((l) => (l.filter(Boolean).length === 1 ? (dataSet(l[0]) ?? []) : []))[0];
  const bothSets = ["RawData", "CorrectionData"].every((w) => around.some((l) => l.includes(w)));

  const even = col.map((_, c) => c).filter((c) => c % 2 === 0 && used[c]);
  // voltammograms one beside the other, each with its own potential, which runs back
  const back = even.every((c) => DRIVEN.test(text1(c)) && text1(c) === text1(0) && (strictlyMonotonic(col[c]) || sweepsIn(col[c], col[c]) !== null));
  const pairs =
    even.length > 1 &&
    even.every((c) => used[c + 1]) &&
    (back || even.every((c) => strictlyMonotonic(col[c]))) &&
    (back || even.every((c) => unitOf(text1(c)) !== null && unitOf(text1(c)) === unitOf(text1(0))) || takeTurns(even.flatMap((c) => [text1(c), text1(c + 1)]), even.flatMap((c) => [col[c], col[c + 1]])));

  /**
   * Does another sample begin here, with positions of its own? They have the title of the first column again, but for the
   * name of the sample. Behind an empty column the same unit is enough, or steps like those of the first where neither has
   * a title.
   */
  const begins = (c: number): boolean => {
    if (c < 2 || c === width - 1 || !used[c] || errorIn(text1(c))) return false;
    if (used[c + 1] && ((headed && isHeaded(names, own, c) && (strictlyMonotonic(col[c]) || pointsIn(col[c], col[c + 1]) === 2)) || isNext([text1(0), text1(1)], [text1(c), text1(c + 1)]))) return true;
    const [mine, main] = [text1(c).trim().toLowerCase(), text1(0).trim().toLowerCase()];
    if (mine && mine === main) return neverBack(col[c]) || DRIVEN.test(mine) || (text1(c + 1) === text1(1) && text1(1).trim().toLowerCase() !== main);
    return full[c] - full[c - 1] > 1 && strictlyMonotonic(col[c]) && (mine ? unitOf(mine) !== null && unitOf(mine) === unitOf(main) : !main && alikeInSteps(col[0], col[c]));
  };

  /** The errors of the readings in each column, from their own cells or from a column of errors. */
  const beside = new Map<number, Beside & { at?: number }>();
  col.forEach((_, c) => {
    const own = errors?.map((r) => r[c] ?? NaN);
    if (own?.some(Number.isFinite)) beside.set(c, { errors: own, given: errorIn(text1(c))?.is });
  });

  const cellsIn = layout.kept || layout.names ? block.rows.map((i) => cellsOf(lines[i], layout.sep)) : found.cells;
  /** The names of the points of a curve, which stand behind its readings and their errors, and their column in the file. */
  const namesOf = (cx: number, cy: number): { names?: number; called?: string[] } => {
    let names = inFile(cy) + 1;
    const holds = () => full.findIndex((_, c) => inFile(c) === names);
    while (holds() > 0 && errorIn(text1(holds()))) names++;
    if (layout.sep === " " || holds() >= 0) return {};
    const called = cellsIn.map((r) => r[names] ?? "");
    const mine = called.filter((_, i) => Number.isFinite(col[cx][i]) && Number.isFinite(col[cy][i]));
    return (layout.names?.includes(names) ? mine.some(Boolean) : areNames(mine)) ? { names, called } : {};
  };
  const [holes, codes]: [Hole[][], Code[][]] = [[], []];
  const alone: string[][] = [];
  const left: Left = { single: [], same: [], ...(small && { apart: [small.rows, inFile(small.from) + 1] }) };
  const make = (cx: number, cy: number, title: string, rate?: number): Spectrum => {
    holes.push(holesIn(col[cx], col[cy], (i) => cells[i][cy] ?? "", width === 2));
    codes.push(codesIn(col[cy]));
    // readings without a position can stand between the others too
    const inside = col[cy].flatMap((v, i): [number, string][] => (Number.isFinite(v) && !Number.isFinite(col[cx][i]) ? [[v, wordIn(split(lines[block.rows[i]]), layout.sep)]] : []));
    alone.push(across ? [] : aloneNote([...inside, ...aloneUnder(lines, block.rows[block.rows.length - 1], layout, full[cx], full[cy], marks[cy])], text1(cx)));
    if (col[cy].filter((v, i) => Number.isFinite(v) && Number.isFinite(col[cx][i])).length === 1) left.single.push(text1(cy) || `Column ${inFile(cy) + 1}`);
    const set = dataSet(title) ?? (across ? lone : dataSet(head[cy] ?? ""));
    const name = dataSet(title) ? `${set!.name || (width > 2 ? `${baseName(source)} ${cy}` : baseName(source))}${bothSets && !set!.corrected ? " (raw)" : ""}` : title || baseName(source);
    const { names, called } = across ? {} : namesOf(cx, cy);
    const s = { ...spectrumOf({ rate, x: col[cx], y: col[cy], ...beside.get(cy), called, xHead: text1(cx), yHead: says(cy, cx), xTitle: text1(cx), yTitle: says(cy, cx) || text1(cy), name, source }), at: { ...placeOf(cx, cy, beside.get(cy)?.at), ...(names !== undefined && { names }) } };
    if (s.xUnit === "nm" && (s.kind === "emission" || s.kind === "excitation")) Object.assign(s, modes.get(name)?.shift() ?? modes.get("")?.[0]);
    if (set) stages.set(s, set.corrected);
    if (s.kind === "xrd" && tube) s.radiation = { ...tube };
    return s;
  };
  const stages = new Map<Spectrum, boolean>();
  const tube = tubeIn(around);

  /** The title of a reading as a name. One headed only "Abs" says what it is, not which sample, and one over several columns tells none from the others. */
  const nameBy = (c: number, x: number): string => {
    const own = text1(c);
    if (dataSet(head[c] ?? "")) return head[c];
    if (!own || (c + 1 < width && !text1(c + 1) && says(c + 1, x) === own)) return "";
    return kindOf(says(c, x)) === "other" ? own : `${baseName(source)} (${own})`;
  };
  const out: Spectrum[] = [];
  const measured = across ? null : electrodePairs(col.map((_, c) => text1(c)).slice(0, used.lastIndexOf(true) + 1), col);
  if (measured) {
    for (const { x: cx, y: cy, rate } of measured) out.push(make(cx, cy, measured.length > 1 ? `${baseName(source)} (${text1(cy)})` : "", rate));
  } else if (across) {
    for (let c = 1; c < width; c++) if (used[c]) out.push(make(0, c, text1(c)));
  } else if (pairs) {
    const labels = even.map((c) => text1(c + 1));
    const differ = labels.every((l, i) => l && labels.indexOf(l) === i);
    for (const c of even) out.push(make(c, c + 1, over[c] || over[c + 1] || (differ ? nameBy(c + 1, c) : "")));
  } else {
    const starts = col.map((_, c) => c).filter((c) => c === 0 || begins(c));
    for (const [k, first] of starts.entries()) {
      const mineAll = col.map((_, c) => c).filter((c) => c === first || (c > first && c < (starts[k + 1] ?? width) && used[c]));
      const x = mineAll[acrossIn(mineAll.map(text1), mineAll.map((c) => col[c]))];
      // the third column of an .xye file is the uncertainty of the second
      const near = mineAll.filter((c) => c !== x && !(c === 2 && /\.xye$/i.test(source)));
      const apart = near.find((c) => isApart([x, c - 1, c, c + 1].map(text1), col[c], col[c + 1]));
      if (apart !== undefined) left.apart = [col[apart].filter(Number.isFinite).length, inFile(apart) + 1];
      const mine = near.filter((c) => c < (apart ?? width));
      const errorsOf = errorsAmong([x, ...mine].map((c) => ({ at: c, title: text1(c), v: col[c] })));
      for (const [c, e] of errorsOf) beside.set(c, { at: e.at, errors: col[e.at], given: e.given, notes: errorsNote([e.at, ...e.more].map(text1)) });
      const all = mine.filter((c) => ![...errorsOf.values()].some((e) => e.at === c || e.more.includes(c)));
      const own = all.filter((c) => !isPosition(text1(c), col[c], text1(x), col[x]) && !isSetting(text1(c), col[c]));
      if (own.length) for (const c of all) if (isSetting(text1(c), col[c])) left.same.push([text1(c), col[c].find(Number.isFinite)!]);
      const ys = own.length ? own : all;
      const several = ys.length > 1 || starts.length > 1;
      const alike = ys.length > 1 && ys.every((c) => text1(c) === text1(ys[0]));
      // a name under the titles is that of this part of the table
      const sample = starts.length > 1 || (heads.at(-2)?.at ?? 0) > (titled ?? 0) ? (over[x] ?? "") : "";
      for (const c of ys) {
        const label = several ? (alike ? nameBy(c, x).replace(/ [([][^()[\]]*[)\]]\)$/, ")") : nameBy(c, x)) : "";
        const said = over[c] || (sample && (ys.length > 1 && label ? `${sample} (${text1(c)})` : sample)) || label || (ys.length === 1 ? over[0] : "");
        out.push(make(x, c, said || (several ? `${baseName(source)} ${c}` : "")));
      }
    }
  }
  // repeats often stand in columns with the same title
  numbered(out);
  /** One remark for each curve, or one for all of them where there are many. */
  const notesOf = <T,>(found: T[][], note: (found: T[], many?: boolean) => string[]) => (found.filter((f) => f.length).length > APART ? out.map(() => note(found.flat(), true)) : found.map((f) => note(f)));
  const [gaps, nines] = [notesOf(holes, holesNote), notesOf(codes, codesNote)];
  out.forEach((s, i) => (s.warnings = [...s.warnings, ...alone[i], ...gaps[i], ...nines[i], ...remarks]));
  const good = out.filter((s) => s.x.length > 1);
  if (!good.length) throw new ReadError("No columns of numbers were found in this file.");
  good[0].warnings = [...good[0].warnings, ...leftNote(left)];
  const cell = good.some((s) => isElectric(s.kind)) ? cellSettings(lines.slice(0, start)) : {};
  const sized = isWavelengthTitle(text1(0)) && !across && !told?.kind && good.every((s) => s.kind === "other") ? bySize(good) : null;
  if (sized?.note) good[0].warnings = [...good[0].warnings, sized.note];
  const lamp = (s: Spectrum) => BASELINE.test(s.name) || (/^cary\b/i.test(recorded?.instrument ?? "") && /^baseline\b/i.test(s.name));
  if (!good.every(lamp)) for (const s of good) if (lamp(s)) s.hidden = true;
  return checkG(good.map((s) => {
    if (isElectric(s.kind)) return { ...s, recorded: { ...cell, ...s.recorded } };
    const kind = told?.kind ?? sized?.kind ?? s.kind;
    const corrected = (kind === "emission" || kind === "excitation") && stages.has(s) ? { corrected: stages.get(s)! } : null;
    return { ...s, ...told, kind, ...(kind !== s.kind && kind !== "other" && { yTitle: undefined, ...((kind === "transmittance" || kind === "reflectance") && s.y.some((v) => v > 1.5) && { yUnit: "%" }) }), ...((told?.recorded || corrected) && { recorded: { ...s.recorded, ...told?.recorded, ...corrected } }) };
  }));
}

/** Cary spectrometers save the baselines that they measured beside the samples. Those stay in the list, but aren't plotted, as in files of their own. */
const BASELINE = /^baseline\b.*\d\s*%\s*T\b|^\d+\s*%\s*T\s+baseline\b/i;

/** The titles in a line where blanks part the cells, and stand inside the titles as well. */
export function whole(cells: string[], line: string, sep: string, many: number): string[] {
  const wide = sep === " " && cells.length !== many ? line.trim().split(/\s{2,}|\t/) : [];
  return wide.length === many ? wide : mended(cells, many);
}

/** Behind an empty column, a few rows of numbers beside a long table are one of their own, such as the results that were typed in there. */
function smallBeside(col: number[][], full: number[]): { from: number; to: number; rows: number } | null {
  const count = col.map((c) => c.findLastIndex(Number.isFinite) + 1);
  const from = col.findIndex((_, c) => c > 1 && full[c] - full[c - 1] > 1 && count.slice(c).every((n) => n < SECOND && n < 0.1 * count[0]));
  return from < 0 ? null : { from, to: col.length, rows: Math.max(...count.slice(from)) };
}

/** The first word in a line, such as the name of a sample. */
const wordIn = (cells: string[], sep: string): string => cells.find((c) => c !== "" && !numeral(c, sep) && !isMissing(c)) ?? "";

/** Readings in column `y` right under a table that ends in line `last`, where column `x` holds no number, with the first word in their line. */
function aloneUnder(lines: string[], last: number, { sep, split }: Layout, x: number, y: number, mark: Mark): [number, string][] {
  const out: [number, string][] = [];
  // where blanks part the cells, the words of a name shift the number behind it
  if (sep === " ") return out;
  for (let [i, gap] = [last + 1, 0]; i < lines.length && gap < 3; i++) {
    const cells = split(lines[i]);
    // a line such as "Unknowns" can stand over them
    if (cells.every((c) => c === "") || (!out.length && loneIn(cells))) gap++;
    else {
      const v = numberFrom(cells[y] ?? "", mark);
      if (!Number.isFinite(v) || numeral(cells[x] ?? "", sep)) break;
      out.push([v, wordIn(cells, sep)]);
      gap = 0;
    }
  }
  return out;
}

/** More curves than this with missing readings get one remark together. */
const APART = 4;

/** What CH Instruments, PalmSens and others write over the readings of a voltammogram. */
export function cellSettings(lines: string[]): Recorded {
  const all = lines.slice(0, 120).join("\n");
  const rate = /\bscan ?rate\s*(?:\(\s*(m)?V\/s\s*\))?\s*[=:,;\t]\s*"?([\d.]+(?:e[-+]?\d+)?)\s*(m)?(?:V\/s)?/i.exec(all);
  const volts = rate ? Number(rate[2]) * (rate[1] || rate[3] ? 1e-3 : 1) : 0;
  const model = /\bCHI\s?(\d{3,4}\w?)\b/.exec(all)?.[1];
  return { ...(model && { instrument: `CH Instruments CHI${model}` }), ...(volts > 0 && { scan: rateText(volts) }) };
}

const goesOneWay = (v: number[]): boolean => v.length > 2 && v.every(Number.isFinite) && strictlyMonotonic(v);
const written = (v: number[]): string[] => v.map(String);

/**
 * Numbers across the top of a table, such as the excitation wavelengths of a 3D scan: the row itself, in a line above
 * the readings or as their first line. In the second case it is taken out of `rows`.
 */
function numbersAcross(rows: number[][], above: string[][], marks: Mark[]): string[] | null {
  let width = widest(rows.slice(1));
  // a mark at the end of every row makes a column with nothing in it
  while (width > 1 && rows.slice(1).every((r) => !Number.isFinite(r[width - 1]))) width--;
  // titles are written like the numbers below them, and the first column has none
  const mark = marks.slice(1).filter((m) => m === ",").length > marks.length / 2 ? "," : (marks[1] ?? ".");
  // HORIBA's Aqualog has two more lines between them and the readings
  for (const line of [...above].reverse()) {
    const v = line.slice(1, width).map((c) => numberFrom(c, mark));
    if (width > 3 && v.length === width - 1 && line.slice(width).every((c) => c === "") && goesOneWay(v)) return written(v);
  }
  if (rows.length < 4 || width < 4) return null;
  const [top, next] = rows;
  const taller = rows.slice(1).every((r) => Number.isFinite(r[0]));
  const full = top.slice(1).filter((_, i) => i < width - 1);
  // Hitachi and most spreadsheets leave the corner empty, and some write a zero in it
  const corner = Number.isNaN(top[0]) || (top[0] === 0 && next[0] > 100 && full.every(isWavelength));
  if (taller && corner && full.length === width - 1 && goesOneWay(full)) {
    // a row that only counts the columns says less than their names above it
    const counts = full.every((v, i) => v === i + 1);
    if (counts && above.at(-1)?.slice(1, width).every((c) => c !== "" && Number.isNaN(numberFrom(c, mark)))) return null;
    rows.shift();
    return written(full);
  }
  // or the first line is one number shorter
  if (top.length === width - 1 && rows.slice(1).every((r) => r.length === width) && goesOneWay(top)) {
    rows.shift();
    return written(top);
  }
  return null;
}

/** Fewer spectra than this one below the other are more likely a scan there and back. */
const STACK = 5;

/** Spectra one below the other in the same two columns, as Shimadzu writes a 3D scan: the wavelengths start again for each. */
export function oneBelowTheOther(x: number[], y: number[]): { x: number[]; y: number[] }[] | null {
  const way = Math.sign(x[1] - x[0]);
  const n = x.findIndex((v, i) => i > 0 && Math.sign(v - x[i - 1]) !== way);
  const near = Math.abs(x[1] - x[0]) / 10;
  if (n < 8 || x.length % n || x.length / n < STACK || !x.every((v, i) => Math.abs(v - x[i % n]) < near)) return null;
  return Array.from({ length: x.length / n }, (_, k) => ({ x: x.slice(k * n, (k + 1) * n), y: y.slice(k * n, (k + 1) * n) }));
}

/** Which half of a fluorimeter was scanned, and where the other one stood, as its program wrote it down. */
interface Mode {
  kind: "emission" | "excitation";
  fixed?: number;
}

/**
 * The Cary Eclipse lists the settings of each spectrum below the readings, under its name, and Hitachi's FL Solutions
 * lists those of its one spectrum without a name. In order, because two spectra can have the same name.
 */
function modesIn(lines: string[]): Map<string, Mode[]> {
  const out = new Map<string, Mode[]>();
  let [name, mode] = ["", undefined as Mode | undefined];
  for (const [i, l] of lines.entries()) {
    if (/^\s*collection time\b/i.test(lines[i + 1] ?? "")) [name, mode] = [l.replace(/[\s,;]+$/, "").trim(), undefined];
    const scanned = /^\s*scan mode:?\s+(emission|excitation)\b/i.exec(l)?.[1].toLowerCase() as Mode["kind"] | undefined;
    if (scanned) out.set(name, [...(out.get(name) ?? []), (mode = { kind: scanned })]);
    const stood = /^\s*(ex|em)(?:\. wavelength \(nm\)| wl:)\s+([\d.]+)/i.exec(l);
    if (stood && mode && !mode.kind.startsWith(stood[1].toLowerCase()) && Number(stood[2]) > 0) mode.fixed = Number(stood[2]);
  }
  return out;
}

/** The X-rays that the programs of PANalytical list over a pattern: "Anode material,Cu" and "K-Alpha1 wavelength,1.540598". */
function tubeIn(around: string[]): Radiation | undefined {
  const get = (r: RegExp) => around.map((l) => r.exec(l)?.[1]).find(Boolean);
  const [anode, first] = [get(/^"?anode(?:\s+material)?"?\s*[,;:=\t]\s*"?([A-Z][a-z])\b/i), get(/^"?k-?\s?alpha-?\s?1(?:\s+wavelength)?"?\s*[,;:=\t]\s*"?(\d\.\d+)/i)];
  return anode || first ? radiationFrom(first ? Number(first) : undefined, anode) : undefined;
}

/** What Hitachi's FL Solutions and the Cary software write around the readings. Of a setting that changes in the file, nothing is said. */
export function settingsIn(lines: string[]): Recorded | undefined {
  const said = new Map<string, Set<string>>();
  for (const l of lines) {
    const m = /^\s*"?([a-z][^:\t]{1,40}?)\s*(?::\s|:?\t|\s{3,})\s*(\S.*?)[\s",]*$/i.exec(l);
    if (m) said.set(m[1].toLowerCase(), (said.get(m[1].toLowerCase()) ?? new Set()).add(m[2]));
  }
  const one = (key: string) => (said.get(key)?.size === 1 ? [...said.get(key)!][0] : "");
  const hitachi = /\b(?:F|U|UH)-?\d{4}\b/.exec(one("model"))?.[0];
  const cary = /^cary\b.*/i.exec(one("instrument"))?.[0];
  if (!hitachi && !cary) return undefined;
  /** The unit stands behind the number, or in the name of the setting. */
  const amount = (keys: string[], unit: string): string | undefined => {
    const v = keys.map(one).map((s) => /^([\d.]+)\s*([a-z/]*)$/i.exec(s)).find((m) => m && Number(m[1]) > 0 && (m[2] === "" || m[2] === unit));
    return v ? `${Number(v[1])} ${unit}` : undefined;
  };
  const [into, out] = [amount(["ex slit", "ex. slit (nm)"], "nm"), amount(["em slit", "em. slit (nm)"], "nm")];
  const all: Recorded = {
    instrument: hitachi ? `Hitachi ${hitachi}` : cary,
    scan: amount(["scan speed", "scan rate (nm/min)"], "nm/min"),
    interval: amount(["em sampling interval", "sampling interval", "data interval (nm)"], "nm"),
    averaging: amount(["averaging time (s)", "ave. time (sec)", "ave. time (s)"], "s"),
    bandwidth: amount(["sbw (nm)"], "nm"),
    slits: into && out ? (into === out ? into : `${into} for excitation and ${out} for emission`) : undefined,
    response: amount(["response"], "s"),
  };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined));
}

/** EDX spectra come out of FEI's TIA as energies in eV, in even steps from zero or a little below, and whole counts. */
export function isXray(x: number[], y: number[]): boolean {
  const step = x[1] - x[0];
  return x.length >= 500 && [2.5, 5, 10, 20, 40].includes(step) && x[0] <= 0 && x[0] > -2000 && x.at(-1)! >= 5000 && x.every((v, i) => Math.abs(v - x[0] - i * step) < 1e-6) && y.every((v) => v >= 0 && v === Math.round(v));
}

/** The EMSA/MAS format (ISO 22029), in which most programs for EDX and EELS can save spectra. */
function readEmsa(lines: string[], source: string): Spectrum[] {
  const start = lines.findIndex((l) => /^#SPECTRUM/i.test(l));
  const head = new Map(lines.slice(0, start).flatMap((l) => {
    const m = /^#([A-Z#]+)[^:]*:\s*(.*)$/i.exec(l);
    return m ? [[m[1].toUpperCase(), m[2].trim()] as [string, string]] : [];
  }));
  const numbers = lines.slice(start + 1).filter((l) => !l.startsWith("#")).flatMap((l) => l.split(/[\s,]+/).filter(Boolean).map(Number));
  const paired = /^XY/i.test(head.get("DATATYPE") ?? "");
  const [offset, step] = [Number(head.get("OFFSET") ?? 0), Number(head.get("XPERCHAN") ?? 1)];
  const y = paired ? numbers.filter((_, i) => i % 2) : numbers;
  const x = paired ? numbers.filter((_, i) => i % 2 === 0) : y.map((_, i) => offset + i * step);
  if (start < 0 || y.length < 2 || !x.every(Number.isFinite)) throw new ReadError("This EMSA file holds no data.");
  const loss = /^(ELS|EEL)/i.test(head.get("SIGNALTYPE") ?? "");
  const per = /^kev$/i.test(head.get("XUNITS") ?? "") ? 1 : 1000;
  // some programs count both numbers of a pair
  const said = Number(head.get("NPOINTS"));
  const common = { name: head.get("TITLE") || baseName(source), source, yUnit: "counts", warnings: said === numbers.length ? [] : missing(said, y.length) };
  if (loss) return [{ ...tidy(x.map((v) => (v * 1000) / per), y), ...common, kind: "other", xUnit: "other", xTitle: "Energy loss (eV)", yTitle: "Counts" }];
  const volts = Number(head.get("BEAMKV"));
  return [{ ...tidy(x.map((v) => v / per), y), ...common, kind: "edx", xUnit: "keV", ...(volts > 0 && { recorded: { voltage: `${volts} kV` } }) }];
}

/** The scans and resolution that JASCO lists under the readings of an infrared spectrum. */
function jascoInfrared(lines: string[]): Pick<Recorded, "scans" | "resolution"> {
  const find = (name: string) => lines.map((l) => l.split("\t").map((c) => c.trim())).find((c) => c[0] === name)?.[1] ?? "";
  const scans = Number(find("Accumulation"));
  const resolution = /^([\d.]+)\s*cm-1$/.exec(find("Resolution"))?.[1];
  return { scans: scans > 0 ? scans : undefined, resolution: resolution && `${Number(resolution)} cm⁻¹` };
}

/** The text export of JASCO Spectra Manager: named header lines, then x and up to three channels. */
function readJascoText(lines: string[], source: string): Spectrum[] {
  const start = lines.findIndex((l) => l.trim() === "XYDATA");
  const head = new Map(lines.slice(0, start).map((l) => [l.split("\t")[0].trim(), l.split("\t").slice(1).join(" ").trim()]));
  const found = findBlocks(lines.slice(start + 1));
  if (!found) throw new ReadError("This JASCO export holds no data.");
  const { cells, rows } = numbersOf(lines.slice(start + 1), found.blocks[0], found.layout);
  // "Time [sec]" of a reaction and "Temperature [C]" of a melting curve are no wavelengths, and seconds no decay
  const across = head.get("XUNITS") ?? "";
  const named = unitOf(across);
  const unit = across && (named === null || named === "ns") ? "other" : named;
  const x = rows.map((r) => r[0]);
  const model = /\b(J|V|FP|FT\/IR)-\w+/.exec(head.get("SPECTROMETER/DATA SYSTEM") ?? "")?.[0];
  const step = Math.abs(Number(head.get("DELTAX") || NaN));
  const recorded = { instrument: model ? `JASCO ${model}` : "JASCO [model]", interval: step > 0 && unit === "nm" ? `${step} nm` : undefined, ...(unit === "cm-1" ? jascoInfrared(lines.slice(start)) : {}) };
  const out: Spectrum[] = [];
  for (let c = 1; c < rows[0].length; c++) {
    const label = head.get(c === 1 ? "YUNITS" : `Y${c}UNITS`) ?? "";
    const y = rows.map((r) => r[c] ?? NaN);
    const kind = kindOf(label);
    out.push({
      ...tidy(x, y),
      name: c === 1 ? baseName(source) : `${baseName(source)} (${{ ht: "detector voltage", cd: "CD" }[kind as string] ?? label.toLowerCase()})`,
      source,
      kind,
      xUnit: unit ?? "nm",
      xUnitGuessed: unit === null,
      ...(unit === "other" && { xTitle: across }),
      yUnit: kind === "cd" ? "mdeg" : kind === "ht" ? "V" : "",
      hidden: c > 1,
      recorded,
      warnings: holesNote(holesIn(x, y, (i) => cells[i][c] ?? "")),
    });
  }
  return checkG(out);
}

/**
 * A photon-counting decay from HORIBA (IBH) DataStation: a calibration line, then channel and counts.
 * A saved fit has more columns, named in the line above, and a report of the fit before them. Null where the first column
 * counts no channels, as somebody has worked out the times then, and the file is read as any other.
 */
function readDecay(lines: string[], nsPerChannel: number, source: string): Spectrum[] | null {
  const top = lines.findIndex((l) => /^\s*"?chan(\b|nels?"?\s*[\t,;])/i.test(l));
  // spaces or tabs stand between the cells, and in a CSV file commas or semicolons
  const mark = /[\t,;]/.exec(lines.slice(Math.max(top, 1)).find((l) => l.trim()) ?? "")?.[0];
  const between = mark === "," ? /\s*,\s*/ : mark === ";" ? /\s*;\s*/ : /\s+/;
  const cut = (l: string) => l.replace(/"/g, "").trim().replace(/[,;]+$/, "").split(between);
  const head = top < 0 ? [] : cut(lines[top]).map((h) => h.toLowerCase());
  const rows = lines.slice(top < 0 ? 1 : top + 1).map((l) => cut(l).map((c) => numberFrom(c, c.includes(",") ? "," : "."))).filter((r) => r.length >= 2 && r.every(Number.isFinite));
  if (top < 0 && !rows.every((r, i) => Number.isInteger(r[1]) && (i === 0 || r[0] === rows[i - 1][0] + 1))) return null;
  if (rows.length < 2 || !(nsPerChannel > 0)) throw new ReadError("This decay file holds no data.");
  const base = baseName(source);
  const make = (c: number, name: string, kind: Kind, hidden: boolean): Spectrum => ({ ...tidy(rows.map((r) => (r[0] - 1) * nsPerChannel), rows.map((r) => r[c] ?? NaN)), name, source, kind, xUnit: "ns", yUnit: "counts", hidden, recorded: { instrument: "HORIBA [model]" }, warnings: [] });
  const decay = Math.max(1, head.indexOf("decay"));
  const out = [make(decay, base, decayKind(base), false)];
  if (head.includes("prompt")) out.push(make(head.indexOf("prompt"), `${base} (prompt)`, "irf", true));
  return out;
}
