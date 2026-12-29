import { conditionOf } from "../core/series";
import { COUNTER, DRIVEN, errorIn, inNoOrder, isEven, isNext, isResult, kindOf, neverBack, scaleOf, strictlyMonotonic, unitOf } from "./columns";
import { isClock, isDate, isMissing, isNumeral, numberFrom } from "./numbers";
import { isQuantity } from "./sets";

/*
 * Titles that take up several rows over a table: what each column holds, its unit in the row below, and the names of the
 * samples above that or under it. Origin writes all three, and people put them in any order.
 */

const LENGTH = "[cmnkdu\u00b5\u03bc]?m";
const PLAIN = "[pnu\u00b5\u03bcmcdk]?(?:m|g|s|L|l|M|mol|V|A|W|J|eV|Hz|Pa|C|F|N|S|T|P|rad|cal|bar)|cd|lm|lx|dyn|[MG](?:Hz|Pa|eV|J|\u03a9)|[km]?\u03a9|[km]?[Oo]hms?|K|atm|torr|psi|h|hrs?|hours?|d|days?|min|minutes?|secs?|seconds?|\u00c5|\u212b|\u00b0\\s?[CFK]?|deg(?:rees?)?|mdeg|%|wt\\.?\\s?%|mol\\s?%|at\\.?\\s?%|vol\\.?\\s?%|ppm|ppb|rpm|eq|equiv|emu|k?Oe|a\\.?\\s?u\\.?|A\\.?U\\.?|mAU|nRIU|LU|O\\.?D\\.?|arb\\.?(?:\\s?units?)?|arbitrary units?|counts?|cts|cps|photons?|norm(?:\\.|ali[sz]ed)?";
const ONE = `(?:${LENGTH}\\^?[23\u00b2\u00b3]|(?:${PLAIN})(?:\\s?\\^?\\{?[-\u2212\u207b]\\s?[1-4\u00b9\u00b2\u00b3]\\}?)?)`;
const UNIT = new RegExp(`^[([]?\\s*(?:(?:1\\s?/\\s?)?\\(?${ONE}(?:\\s?[/\u00b7\u22c5* ]\\s?\\(?${ONE}\\)?)*|[-\u2013\u2014])\\s*[)\\]]?$`);
/** "A", "C-1" and "S2" can be units, and names of samples just as well. */
const LETTER = /^[([]?[A-Z](-?\d+)?[)\]]?$/;
export const isLetter = (s: string): boolean => LETTER.test(s);
const differ = (some: string[]): boolean => new Set(some.filter(isLetter)).size > 1;

/** Do words that differ from row to row stand in most of these cells, such as the names of samples? Times and dates are none. */
export function areNames(cells: unknown[]): boolean {
  const some = cells.filter((v) => typeof v === "string" && v.trim() !== "" && !isNumeral(v) && !isMissing(v) && !isClock(v) && !isDate(v));
  return some.length > cells.length / 2 && new Set(some).size >= some.length / 3;
}

/** Is this a unit and nothing else, such as "nm", "(a.u.)" or "mA/cm2"? A dash says that there is none. */
export const isUnit = (s: string): boolean => UNIT.test(s.trim());
const endsInUnit = (s: string): boolean => {
  const unit = /[([/]\s*([^()[\]]+?)\s*[)\]]?\s*$/.exec(s)?.[1];
  return unit !== undefined && isUnit(unit);
};
/** "Wavelength" over "nm" is "Wavelength (nm)". A title that has its unit already stays as it is. */
export const withUnit = (title: string, unit: string): string => {
  const bare = unit.replace(/^[([]\s*|\s*[)\]]$/g, "");
  return !bare || /^[-\u2013\u2014]$/.test(bare) || endsInUnit(title) ? title : `${title} (${bare})`;
};

/** Does this title belong to positions, or to what was changed from one reading to the next? Results can have the same units. */
export const isAcross = (s: string): boolean => {
  const unit = unitOf(s);
  if (unit !== null) return !["nm", "eV", "ns"].includes(unit) || !isResult(s);
  return DRIVEN.test(s) || (conditionOf(s) !== null && !isResult(s) && kindOf(s) === "other");
};
/** Titles of a column that numbers the samples, the runs or the images. Python calls it "Unnamed: 0" where it had none. */
const NUMBERS = /^((serial|sample|data|scan|point|row|entry|exp\.?|experiment|run|standard|s\.?|sl\.?)[\s_]*(no\.?|nr\.?|number|#|index|id)|samples?|scans?|data[\s_]*points?|entry|standards?|runs?|vials?|tubes?|frames?|slices?|steps?|pixels?|number|id|unnamed: \d+)$/i;

/**
 * Does a column only count the rows or the samples, so that the positions stand in the next one? Python writes such a
 * column without a title. The titles and the numbers are those of this column and the two behind it.
 */
export function countsRows([head, next, third]: string[], [own, along, readings]: ArrayLike<number>[]): boolean {
  if (!readings || !(isAcross(next) || /^(x|distance|position|depth)\b(?!.*\bpeak)/i.test(next)) || !Array.from(own).every((v, i) => Number.isInteger(v) && v === own[0] + i)) return false;
  if (head) return COUNTER.test(head) || NUMBERS.test(head);
  // "Time 0 s" and "Time 10 s" are two readings beside wavelengths that have no title
  const bare = (s: string) => s.replace(/[\d.,]+/g, "");
  return bare(next) !== bare(third) && (neverBack(along) || !/\d/.test(next));
}

/**
 * R writes the names of the rows before a table, which are 1, 2, 3 where there are no others, and gives them no title. So the
 * first line has one cell less than the rest, and every title stands one column too early. Where of all numbers only those
 * names are in quotes, that is certain, and so it is where R or Python printed the table with each title above its column.
 * Otherwise they could be times of 1, 2, 3 s, with a column at the end that nobody gave a title. In a sheet that is usual,
 * and in a text the line is then as long as the others.
 */
export function lacksFirst(titles: string[], rows: string[][], from: "quotes" | "print" | "text" | "sheet"): boolean {
  const [first, last] = [titles[0], titles.length];
  if (rows.length < 3 || !titles.every(Boolean) || isNumeral(first) || !rows.every((r) => r.length === last + 1 && r[0]) || rows.every((r) => !r[last])) return false;
  const own = rows.map((r) => Number(r[0]));
  if ((from === "quotes" || from === "print") && own.every(Number.isFinite)) return true;
  // names never stand under the title of a quantity
  const named = (r: string[]) => /^[^\d.,+-]/.test(r[0]) && !isMissing(r[0]) && r.slice(1).every((s) => !s || isNumeral(s) || isMissing(s));
  if (rows.every(named)) return isAcross(first) || sayWhat([first]) > 0;
  const along = rows.map((r) => numberFrom(r[1], r[1].includes(",") ? "," : "."));
  if (last < 2 || !own.every((v, i) => Number.isInteger(v) && v > (own[i - 1] ?? 0)) || !along.every(Number.isFinite) || !strictlyMonotonic(along)) return false;
  const [unit, what] = [unitOf(first), conditionOf(first)?.what];
  if (unit === "nm") return own[0] < 100 && along.every((v) => v >= 100);
  if (!own.every((v, i) => v === i + 1)) return false;
  if (unit === "cm-1") return true;
  // the names that R gives have no blanks and no brackets
  if (rows.length < 5 || /[\s()[\]]/.test(first) || COUNTER.test(first) || NUMBERS.test(first) || LABEL.test(first)) return false;
  // readings are hardly ever as even as times
  return (from === "text" && what !== undefined && what !== "time") || (isEven(along, 1.01) && (what !== "time" || along[1] > along[0]));
}

/**
 * Which column of a table holds the positions, where it isn't the first: "Counts, Wavelength (nm)" and "Iron, Copper, Distance".
 * No other goes all the way up or down, and what stands in the first has to be readings, by its title or its numbers.
 */
export function acrossIn(titles: string[], columns: number[][]): number {
  const [first] = titles;
  if (!first || isAcross(first)) return 0;
  const can = titles.flatMap((s, c) => (c && s && (isAcross(s) || kindOf(s) === "other") && !isResult(s) && !errorIn(s) && !COUNTER.test(s) && !NUMBERS.test(s) && strictlyMonotonic(columns[c]) && columns[c].every(Number.isFinite) ? [c] : []));
  const named = can.find((c) => isAcross(titles[c]));
  const loose = inNoOrder(columns[0]);
  // the distance of a scan can have a title that says little, but its steps are even and many
  if (named === undefined) return can.length === 1 && loose && columns[0].length >= 20 && isEven(columns[can[0]], 1.5) ? can[0] : 0;
  const light = ![null, "ns"].includes(unitOf(titles[named]));
  return kindOf(first) !== "other" || loose || (light ? !neverBack(columns[0]) : isResult(first)) ? named : 0;
}

/** A setting that was written down in every row, such as the wavelength of excitation or the number of runs, is no reading. */
export function isSetting(title: string, v: number[]): boolean {
  const all = v.filter(Number.isFinite);
  return all.length > 1 && all.every((q) => q === all[0]) && (isAcross(title) || isCounted(title));
}

/**
 * Was a small table typed in right beside a longer one, that begins with this column? It fills the first rows alone, and has
 * positions of its own. Beside a spectrum, its results are such a table as well. The titles are those of the positions, of the
 * column before this one, of this one and of the next.
 */
export function isApart([across, before, title, next]: string[], v: number[], beside: number[] = []): boolean {
  const rows = v.filter(Number.isFinite).length;
  if (rows < 2 || rows === v.length || !v.slice(0, rows).every(Number.isFinite) || scaleOf(title) === scaleOf(before) || isNext([across, before], [title, next])) return false;
  const light = ["nm", "eV", "cm-1"].includes(unitOf(across) ?? "");
  return (light && isResult(title)) || (isAcross(title) && (light || v.every((q, i) => Number.isFinite(q) === Number.isFinite(beside[i]))));
}

/** What stands before a row of names, where the positions have none. */
export const LABEL = /^(comments?|samples?(\s*names?)?|names?|labels?|legends?|series|id)$/i;
const isCounted = (s: string): boolean => /^\(?n\)?$/i.test(s.trim());
/** Does this stand over the names of the points, as in the files that this page saves? */
export const isNames = (s: string): boolean => /^names?$/i.test(s.trim());
/** Errors, names and the number of runs belong to the readings beside them. */
const isBeside = (s: string): boolean => errorIn(s) !== null || isCounted(s) || isNames(s);
const MEAN = /^(mean|average|avg\.?)$/i;
const MEASURED = /\b(current|voltage|potential|charge|resistance|pressure|mass|weight|volume|rate|ratio|fraction|area|height|density|signal|response)\b/i;

/** How much these titles say about what was measured: nothing, as names of samples do, a little, or all of it. */
function sayWhat(titles: string[]): 0 | 1 | 2 {
  const some = titles.filter((s) => s && !isBeside(s));
  if (!some.length || differ(some)) return 0;
  const pure = (s: string) => isUnit(s) || endsInUnit(s) || isResult(s) || MEASURED.test(s) || (isQuantity(s) && kindOf(s) !== "other");
  return some.every(pure) ? 2 : some.every((s) => pure(s) || isQuantity(s) || kindOf(s) !== "other") ? 1 : 0;
}

/** Titles over several columns stand in the first of them. `whole` is one that stands over the whole table. */
const spread = (row: string[], x: number, whole = ""): string[] => {
  let last = whole;
  return row.map((s, c) => (c === x ? s : (last = s || last)));
};

/** Is `low` a row of units for the titles above it? Some of them can be rare ones, which aren't known here. */
function areUnits(low: string[], words: string[], x: number): boolean {
  const some = low.flatMap((s, c) => (s ? [c] : []));
  const over = spread(words, x);
  const known = some.filter((c) => isUnit(low[c]));
  if (!some.length || !words[x] || words.filter(Boolean).length < 2 || !some.every((c) => over[c])) return false;
  if (known.length < some.length && !(known.includes(x) && known.length - 1 > (some.length - 1) / 2)) return false;
  // one title has one unit, so different letters under it are the names of samples
  if (some.some((c) => c !== x && LETTER.test(low[c]) && some.some((k) => k !== x && over[k] === over[c] && low[k] !== low[c]))) return false;
  return some.some((c) => !LETTER.test(low[c])) || (low[x] !== "" && isAcross(withUnit(words[x], low[x])));
}

/** A row of cells over a table. */
export interface Row {
  /** Where it stands. */
  at: number;
  cells: string[];
}

const besides = (cells: string[], x: number): string[] => cells.filter((_, c) => c !== x);

/** The units of a row put behind the words in the row above it. */
function withUnits(list: Row[], x: number): Row[] {
  const k = list.findLastIndex((r, i) => i > 0 && areUnits(r.cells, list[i - 1].cells, x));
  if (k < 0) return list;
  const { at, cells } = list[k - 1];
  const [words, units] = [spread(cells, x), list[k].cells];
  const says = sayWhat(besides(words, x));
  // samples would all have the same unit
  const what = says > 0 || new Set(besides(units, x).filter(Boolean)).size > 1 || (cells.length === 2 && conditionOf(withUnit(words[x], units[x])) !== null);
  // a title doesn't go on over a column with another unit
  const ends = (c: number) => c !== x && !cells[c] && units[cells.slice(0, c).findLastIndex((s, i) => s !== "" && i !== x)] !== units[c];
  const own = words.map((s, c) => (ends(c) ? units[c] : c === x || what ? withUnit(s, units[c]) : units[c] || s));
  // words such as "PL dots" can name the samples as well, unless another row does
  const names = words.map((s, c) => (c === x || isQuantity(s) ? "" : s));
  const others = list.some((r, i) => i !== k && i !== k - 1 && besides(r.cells, x).some(Boolean));
  return [...list.slice(0, k - 1), ...(says === 2 || (what && others) || !names.some(Boolean) ? [] : [{ at, cells: names }]), { at, cells: own }, ...list.slice(k + 1)];
}

/** Names that stand under the titles put over them. */
function namesFirst(list: Row[], x: number): Row[] {
  const [up, low] = [list[list.length - 2], list[list.length - 1]];
  if (!up || !besides(low.cells, x).some(Boolean)) return list;
  const [over, mine] = [up.cells[x], low.cells[x]];
  const bare = !mine || LABEL.test(mine) || isUnit(mine);
  if (!bare && !isAcross(mine)) return list;
  const whole = !isAcross(over) && sayWhat([over]) === 2 ? over : "";
  const words = spread(up.cells, x, whole);
  const [upper, lower] = [words, low.cells].map((cells) => sayWhat(besides(cells, x)));
  const some = besides(up.cells, x).filter(Boolean);
  // the row with the title of the positions is that of the titles, unless it is a setting such as "Slit (nm)" and its value
  const below = isAcross(over) && bare && !some.some((s) => /^[\d.,+-]/.test(s)) && (upper > 0 || some.length > 1 || !LABEL.test(mine));
  const across = below ? withUnit(over, isUnit(mine) ? mine : "") : mine;
  if (upper <= lower && !(below && !lower && some.length > 1)) {
    return below ? [...list.slice(0, -1), { at: low.at, cells: low.cells.map((s, c) => (c === x ? across : s)) }] : list;
  }
  const own = words.map((s, c) => (c === x ? across : isBeside(low.cells[c]) ? low.cells[c] : s));
  // "Mean" and "Value" name no sample
  const isName = (s: string) => s !== "" && !isBeside(s) && !MEAN.test(s) && !isQuantity(s);
  const names = low.cells.map((s, c) => (c === x || !s || isBeside(s) ? "" : !isName(s) ? words[c] : upper ? s : [words[c], s].filter(Boolean).join(", ")));
  const caption = over && !whole && !below ? [{ at: up.at, cells: up.cells.map((s, c) => (c === x ? s : "")) }] : [];
  return [...list.slice(0, -2), ...caption, ...(besides(low.cells, x).some(isName) ? [{ at: low.at, cells: names }] : []), { at: below ? up.at : low.at, cells: own }];
}

/** Units that stand under the names of the samples put behind the words over those. */
function unitsUnderNames(list: Row[], x: number): Row[] {
  const last = list[list.length - 1];
  const units = last ? besides(last.cells, x).filter(Boolean) : [];
  if (!units.length || !units.every(isUnit)) return list;
  const k = list.slice(0, -1).findLastIndex((r) => sayWhat(besides(r.cells, x)) === 2 && !besides(r.cells, x).some(isUnit));
  if (k < 0) return list;
  const words = spread(list[k].cells, x);
  return [...list.slice(0, k), ...list.slice(k + 1, -1), { at: last.at, cells: last.cells.map((s, c) => (c === x ? s : withUnit(words[c], s))) }];
}

/** The word in a row that holds nothing else. */
export function loneIn(cells: string[]): string {
  const some = cells.filter((s) => s !== "");
  return some.length === 1 && /\p{L}/u.test(some[0]) && !isNumeral(some[0]) ? some[0] : "";
}

/** The name of what follows can stand alone under the titles of the whole table. It goes over them. */
function nameOverTitles(list: Row[], x: number): Row[] {
  const [up, low] = [list[list.length - 2], list[list.length - 1]];
  const word = up ? loneIn(low.cells) : "";
  if (!word || low.cells[x] !== word || isAcross(word) || isUnit(word) || !isAcross(up.cells[x]) || !besides(up.cells, x).some(Boolean)) return list;
  return [...list.slice(0, -2), ...(LABEL.test(word) ? [] : [low]), up];
}

/** "[Scan points]" and "[Data]" head a part of a file. */
export const isSection = (s: string): boolean => /^\[[^[\]]*(data|points|scan|reading|measure|result|condition|parameter|header)[^[\]]*\]$/i.test(s);

/**
 * Does a trace with positions of its own begin in column `c`? In the files of this page its name stands over those, and
 * nothing over its readings. `names` and `titles` are the two rows over the table.
 */
export function isHeaded(names: (string | undefined)[], titles: (string | undefined)[], c = 0): boolean {
  const [name, title] = [names[c] ?? "", titles[c] ?? ""];
  return name !== "" && !names[c + 1] && !isAcross(name) && kindOf(title) === "other" && !isResult(title) && !errorIn(titles[c + 1] ?? "");
}
/** Are there several such traces? */
export const areHeaded = (names: string[], titles: string[], x = 0): boolean => isHeaded(names, titles, x) && titles.some((_, c) => c > x + 1 && isHeaded(names, titles, c));

/** The rows over a table in one order: names of samples, and then what each column holds, with its unit. `x` is the column of positions. */
export function arranged(given: Row[], x = 0): Row[] {
  const width = given.reduce((n, r) => Math.max(n, r.cells.length), 0);
  const list = given.map(({ at, cells }): Row => ({ at, cells: Array.from({ length: width }, (_, c) => cells[c]?.trim() ?? "") }));
  // a line drawn under the titles is none of them, and nor is the heading of this part of the file
  const isLine = ({ cells }: Row) => cells.some(Boolean) && cells.every((s) => !s || /^[-=_*~\u2500]{3,}$/.test(s) || isSection(s));
  const rows = list.filter((r) => !isLine(r));
  // the name of a trace can sound like a title
  if (rows.length > 1 && areHeaded(rows[rows.length - 2].cells, rows[rows.length - 1].cells, x)) return rows;
  return unitsUnderNames(namesFirst(nameOverTitles(withUnits(rows, x), x), x), x);
}

/**
 * The same for the lines right over a table of a text with so many columns. A setting such as "Integration time, 100, ms"
 * names nothing, and nor does one that a blank line parts from the titles. Where blanks part the cells, each needs its column.
 */
export function overTable(given: Row[], many: number, sep: string, x = 0): Row[] {
  const [up, last] = [given.at(-2), given.at(-1)];
  const apart = up && last && last.at - up.at > 1 && up.cells.filter(Boolean).length < many;
  const fits = (cells: string[]) => (sep === " " ? cells.length === many || cells.length === 1 : cells.findLastIndex(Boolean) < many || !cells[x] || !isNumeral(cells[x + 1]));
  return arranged(given.slice(apart ? -1 : 0).filter((r) => r === last || fits(r.cells)), x);
}

/** So many rows over a table are looked through for the properties of its scans. */
const PROPERTIES = 40;

/**
 * The names and titles over a table that a program of Edinburgh Instruments saved with the properties of its scans, as the
 * manual of the F900 prints them. Each row begins with what it holds: "Labels", "Type", "start(nm)", "fixed/offset(nm)",
 * "Xaxis", "Yaxis". `cells` gives a row, of those from line `top` up to the readings in line `from`.
 */
export function listedOver(cells: (at: number) => string[], top: number, from: number, x = 0): Row[] | null {
  const rows = Array.from({ length: Math.min(PROPERTIES, from - top) }, (_, i): Row => ({ at: from - 1 - i, cells: cells(from - 1 - i) }));
  const [names, across, up, type, start, fixed] = [/^labels$/i, /^x\s?axis$/i, /^y\s?axis$/i, /^type$/i, /^start\b/i, /^fixed\b/i].map((r) => rows.find((q) => r.test(q.cells[x] ?? "")));
  if (!names || !across || !up) return null;
  /** The scan says more about its readings than "Counts", and so does where the other half of the instrument stood. */
  const title = (c: number): string => {
    const scanned = /^(emission|excitation|synchronous)\s+scan$/i.exec(type?.cells[c] ?? "")?.[1].toLowerCase();
    if (scanned === "synchronous") return "Signal (both wavelengths scanned together)";
    const at = Number.parseFloat((fixed?.cells[c] ?? "").replace(",", "."));
    return scanned ? `${scanned === "emission" ? "Emission" : "Excitation"}${at > 0 ? ` (${scanned === "emission" ? "ex" : "em"} ${at} nm)` : ""}` : (up.cells[c] ?? "");
  };
  const unit = /\(([^()]+)\)/.exec(start?.cells[x] ?? "")?.[1] ?? "";
  return [
    { at: names.at, cells: names.cells.map((s, c) => (c === x ? "" : s)) },
    { at: up.at, cells: up.cells.map((_, c) => (c === x ? withUnit(across.cells[x + 1] ?? "", unit) : title(c))) },
  ];
}

/** The cells of a line in such a list. In two columns a name can have the mark inside it that parts the cells. */
export const listed = (cells: string[], sep: string, many: number): string[] => {
  const last = cells.findLastIndex(Boolean);
  return many === 2 && last > 1 ? [cells[0], cells.slice(1, last + 1).join(sep === " " ? sep : `${sep} `)] : cells;
};

/**
 * The title that says what was measured in column `c`. One over several columns stands in the first of them, and samples
 * can be called A and B, or S1 and S2, which is no absorbance and no signal. `apart` says where an empty column lies before one.
 */
export function titleFor(titles: string[], c: number, x = 0, apart: (c: number) => boolean = () => false): string {
  const own = titles[c]?.trim() ?? "";
  const both = (...two: string[]) => two.every((n) => titles.some((t) => t?.trim().toUpperCase() === n));
  if (own) return (LETTER.test(own) && (both("A", "B") || both("S1", "S2"))) || (/^[RH]T$/i.test(own) && both("RT", "HT")) ? "" : own;
  let k = c;
  while (k - 1 > x && !titles[k] && !apart(k)) k--;
  return k > x && titles[k] && !isAcross(titles[k]) && sayWhat([titles[k]]) ? titles[k] : "";
}
