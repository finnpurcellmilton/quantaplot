import { isElectric } from "../core/currents";
import { list as joined } from "../core/labels";
import { sweepsIn } from "../core/sweeps";
import { tidy, type Kind, type Place, type Spectrum, type XUnit } from "../core/types";
import { isWork } from "../core/work";
import { usualRadiation } from "../core/powder";
import { withScans } from "../core/scan";
import { ERROR_NAME, type GivenError } from "../core/bars";
import { baseName, COUNTER, errorIn, errorsAmong, falling, kindOf, ownersOf, spectrumOf, strictlyMonotonic, unitOf, withBeside, type Beside, type Role } from "./columns";
import { isCompound, openCompound } from "./compound";
import { codesIn, codesNote, elapsedIn, elapsedTitle, holesIn, holesNote, isClock, isNumeral, markOver, marksIn, numberFrom, plusMinus, withoutPercent, type Mark, type Unsure } from "./numbers";
import { arranged, countsRows, isLetter, listed, listedOver, loneIn, overTable, titleFor, type Row } from "./heads";
import { isQuantity } from "./sets";
import { lyingIn, lyingInText } from "./lying";
import { headsIn, inNumbers, letters, nameOf, rowsOver, sheetOf, tended, titlesOf, type Grid } from "./table";
import { fromShimadzu } from "./shimadzu";
import { cellSettings, cellsOf, decode, isXray, linesOf, lostNote, looksLikeText, numbered, oneBelowTheOther, settingsIn, tablesParted, whole, widest } from "./text";
import { openOldWorkbook } from "./xls";
import { openWorkbook } from "./xlsx";
import { mendText } from "./trouble";
import { isZip, openZip } from "./zip";

/*
 * Reading a table the way the user says: which lines hold it, what parts the cells, which mark stands before the
 * decimals, and what is in each column. What was said once can be used again for the next file like it.
 */

/** A text, or a sheet of a workbook, by its lines. */
export interface Leaf {
  /** The name of the sheet, and nothing for a text. */
  title: string;
  lines: string[];
  /** The cells of a sheet, with real numbers in them, and the sheet itself. */
  rows?: (number | string | undefined)[][];
  grid?: Grid;
  /** What to say of a text whose end is missing. */
  lost?: string;
}

/** One table, from its first line with readings to the last. */
export interface Span {
  from: number;
  to: number;
  titles?: number;
}

export interface Way {
  /** Which sheet, by its place in the workbook. */
  leaf: number;
  sep: string;
  /** Left out when it is as each column looks. */
  decimal?: Mark;
  tables: Span[];
  roles: Role[];
  /** What the numbers in a column are, by a key of POSITIONS, READINGS or ERROR_NAME. Without an entry the title says it. */
  says: Record<number, string>;
  /** Where no column holds the positions: the first of them, and the step from one to the next. */
  even?: { first: number; step: number };
  /** The file that this was said about, if the way was taken over from there. */
  as?: string;
}

/* ---------- what a column can be said to hold ---------- */

interface Said {
  text: string;
  /** The title that would say it. The numbers are then read as they always are under such a title. */
  head: string;
  /** Where no title leads to it by itself. */
  xUnit?: XUnit;
  kind?: Kind;
  yUnit?: string;
}

export const POSITIONS: Record<string, Said> = {
  nm: { text: "Wavelength (nm)", head: "Wavelength (nm)", xUnit: "nm" },
  eV: { text: "Energy (eV)", head: "Energy (eV)", xUnit: "eV" },
  BE: { text: "Binding energy (eV)", head: "Binding Energy (eV)", xUnit: "BE" },
  KE: { text: "Kinetic energy of electrons (eV)", head: "Kinetic Energy (eV)", xUnit: "BE" },
  "cm-1": { text: "Wavenumber (cm\u207b\u00b9)", head: "Wavenumber (cm-1)", xUnit: "cm-1" },
  raman: { text: "Raman shift (cm\u207b\u00b9)", head: "Raman shift (cm-1)", xUnit: "raman" },
  "2theta": { text: "Angle 2\u03b8 (\u00b0)", head: "2theta", xUnit: "2theta" },
  q: { text: "q (\u00c5\u207b\u00b9)", head: "q (A-1)", xUnit: "q" },
  qnm: { text: "q (nm\u207b\u00b9)", head: "q (nm-1)", xUnit: "q" },
  ns: { text: "Time (ns)", head: "Time (ns)" },
  us: { text: "Time (\u03bcs)", head: "Time (us)" },
  ms: { text: "Time (ms)", head: "Time (ms)" },
  s: { text: "Time (s)", head: "Time (s)" },
  min: { text: "Retention time (min)", head: "Retention time (min)", xUnit: "min", kind: "chrom" },
  ppm: { text: "Chemical shift (ppm)", head: "Chemical shift (ppm)" },
  V: { text: "Potential or voltage (V)", head: "Potential (V)" },
  mV: { text: "Potential or voltage (mV)", head: "Potential (mV)" },
  keV: { text: "X-ray energy (keV)", head: "", xUnit: "keV", kind: "edx" },
  C: { text: "Temperature (\u00b0C)", head: "Temperature (\u00b0C)" },
  K: { text: "Temperature (K)", head: "Temperature (K)" },
  other: { text: "Something else", head: "", xUnit: "other" },
};

export const READINGS: Record<string, Said> = {
  absorption: { text: "Absorbance", head: "Absorbance", kind: "absorption" },
  T: { text: "Transmittance (%)", head: "Transmittance (%)", kind: "transmittance", yUnit: "%" },
  T1: { text: "Transmittance, 0 to 1", head: "Transmittance", kind: "transmittance" },
  R: { text: "Reflectance (%)", head: "Reflectance (%)", kind: "reflectance", yUnit: "%" },
  R1: { text: "Reflectance, 0 to 1", head: "Reflectance", kind: "reflectance" },
  emission: { text: "Emission intensity", head: "Emission intensity", kind: "emission" },
  excitation: { text: "Excitation intensity", head: "Excitation intensity", kind: "excitation" },
  counts: { text: "Counts", head: "Counts" },
  signal: { text: "Signal of a detector (mAU)", head: "Signal (mAU)" },
  cd: { text: "Circular dichroism (mdeg)", head: "CD (mdeg)", kind: "cd" },
  A: { text: "Current (A)", head: "Current (A)" },
  mA: { text: "Current (mA)", head: "Current (mA)" },
  uA: { text: "Current (\u03bcA)", head: "Current (uA)" },
  nA: { text: "Current (nA)", head: "Current (nA)" },
  mAcm: { text: "Current density (mA/cm\u00b2)", head: "Current density (mA/cm2)" },
  uAcm: { text: "Current density (\u03bcA/cm\u00b2)", head: "Current density (uA/cm2)" },
  other: { text: "Something else", head: "", kind: "other" },
};

/** The key for what a trace is now, where the page let the user change it. */
export function saidOf(t: Pick<Spectrum, "xUnit" | "kind" | "yUnit">): { x?: string; y?: string } {
  const x = t.xUnit in POSITIONS && t.xUnit !== "other" ? t.xUnit : undefined;
  const y = t.kind === "transmittance" ? (t.yUnit === "%" ? "T" : "T1") : t.kind === "reflectance" ? (t.yUnit === "%" ? "R" : "R1") : t.kind in READINGS && t.kind !== "other" ? t.kind : undefined;
  return { ...(x && { x }), ...(y && { y }) };
}

/* ---------- the lines and cells of a file ---------- */

const lineOf = (row: (number | string | undefined)[]): string => row.map((c) => (c === undefined ? "" : String(c).replace(/[\t\r\n]+/g, " "))).join("\t").trimEnd();

function leafOf(grid: Grid): Leaf {
  const { columns } = grid;
  const height = widest(columns);
  const rows = Array.from({ length: height }, (_, r) => columns.map((c) => c[r]));
  return { title: sheetOf(grid), rows, grid, lines: rows.map(lineOf) };
}

/** Tables that lay on their side, to be read in the window as they are read by themselves. */
const turned = (lying: Grid[]): Leaf[] => lying.map((g) => leafOf(inNumbers(g)));

export const leafOfText = (text: string): Leaf => ({ title: "", lines: linesOf(text) });

const withTurned = (grid: Grid): Leaf[] => [leafOf(tended(grid)), ...turned(lyingIn(grid))];

/** The lines of a text, and its table turned round where that lies on its side. */
export const leavesOfText = (text: string, name: string): Leaf[] => [leafOfText(text), ...turned(lyingInText(text, baseName(name)))];

/** The lines of a text file, or of every sheet in a workbook. Null for any other file. */
export async function leavesOf(bytes: Uint8Array, name: string): Promise<Leaf[] | null> {
  let leaves: Leaf[];
  if (isZip(bytes)) {
    if (!openZip(bytes).names.some((n) => /^xl\//.test(n))) return null;
    leaves = (await openWorkbook(bytes)).grids.flatMap(withTurned);
  } else if (isCompound(bytes)) {
    const streams = openCompound(bytes);
    if (!streams.has("Workbook") && !streams.has("Book")) return null;
    leaves = openOldWorkbook(bytes).flatMap(withTurned);
  } else {
    let mended: ReturnType<typeof mendText>;
    try {
      mended = mendText(bytes);
    } catch {
      return null;
    }
    const { bytes: whole, torn, lost = torn } = mended;
    if (!looksLikeText(whole) || /\.(svg|cdxml|cif|mol|sdf)$/i.test(name)) return null;
    const text = decode(whole);
    if (isWork(text.slice(0, 4000)) || /^\ufeff?\s*<\??\w/.test(text)) return null;
    leaves = leavesOfText(text, name).map((l, i) => (i || !lost ? l : { ...l, lost }));
  }
  const some = leaves.filter((l) => l.lines.reduce((n, s) => n + (/\d/.test(s) ? 1 : 0), 0) > 2);
  return some.length ? some : null;
}

/** The cells in one line. */
export const cellsAt = (leaf: Leaf, line: number, sep: string): (number | string)[] =>
  leaf.rows && sep === "\t" ? Array.from(leaf.rows[line] ?? [], (c) => c ?? "") : cellsOf(leaf.lines[line] ?? "", sep);

/** The titles in a line, one for each column. Where blanks part the cells, there are some inside the titles too. */
export function titlesAt(leaf: Leaf, line: number | undefined, sep: string, width: number): string[] {
  if (line === undefined) return Array.from({ length: width }, () => "");
  const cells = cellsAt(leaf, line, sep).map(String);
  const wide = sep === " " && cells.length !== width ? whole(cells, leaf.lines[line], sep, width) : cells;
  return Array.from({ length: width }, (_, c) => wide[c]?.trim() ?? "");
}

export interface Table extends Span {
  width: number;
}

const upTo = (width: number): number[] => Array.from({ length: width }, (_, c) => c);

/** The rows of titles over a table, with what its `used` columns hold last. No line up to `stop` is one of them. */
function rowsFor(leaf: Leaf, { from, width }: Pick<Table, "from" | "width">, sep: string, x: number, stop = -1, used = upTo(width)): Row[] {
  if (leaf.grid && sep === "\t") return headsIn(leaf.grid, used, from, x);
  const properties = listedOver((at) => listed(cellsOf(leaf.lines[at], sep), sep, width), stop + 1, from, x);
  if (properties) return properties;
  const lines = [from - 3, from - 2, from - 1].filter((i) => i > stop && leaf.lines[i]?.trim());
  return overTable(lines.map((at) => ({ at, cells: titlesAt(leaf, at, sep, width).map((s, c) => (used.includes(c) ? s : "")) })), width, sep, x);
}

const isWord = (c: number | string): boolean => typeof c === "string" && c.trim() !== "" && !isNumeral(c);

/** The tables that are found when the cells are parted like this, with the line that seems to name their columns. */
export function tablesOf(leaf: Leaf, sep: string): Table[] {
  const tables = tablesParted(leaf.lines, sep);
  return tables.map((t, k) => {
    const stop = k ? tables[k - 1].to : -1;
    let i = t.from - 1;
    while (i > stop && i >= t.from - 3 && (leaf.lines[i] ?? "").trim() === "") i--;
    const cells = i > stop && i >= 0 ? cellsAt(leaf, i, sep) : [];
    const named = cells.length > 1 && cells.some(isWord);
    return { ...t, ...(named && { titles: rowsFor(leaf, t, sep, 0, stop).at(-1)?.at ?? i }) };
  });
}

/** What parts the cells of this text, by which way gives the longest table. */
export function sepOf(leaf: Leaf): string {
  if (leaf.rows?.some((r) => r.filter((c) => typeof c === "number").length > 1)) return "\t";
  let [best, most] = ["\t", 0];
  for (const sep of ["\t", ";", ",", " "]) {
    const rows = tablesOf(leaf, sep).reduce((n, t) => Math.max(n, t.to - t.from + 1), 0);
    if (rows > 1.02 * most) [best, most] = [sep, rows];
  }
  if (most) return best;
  // one column of numbers, or a table that isn't recognised
  const count = (sep: string) => leaf.lines.reduce((n, l) => n + (l.includes(sep) ? 1 : 0), 0);
  return ["\t", ";", ","].find((s) => count(s) > leaf.lines.length / 2) ?? "\t";
}

/** A column that only counts, or that repeats the positions in another unit, isn't a reading. */
function rolesFor(leaf: Leaf, sep: string, t: Table | undefined): Role[] {
  if (!t) return [];
  const titles = titlesAt(leaf, t.titles, sep, t.width);
  const { numbers: some, times } = columnsOf(leaf, { from: t.from, to: Math.min(t.to, t.from + 200) }, sep, t.width);
  const full = some.map((c) => c.filter(Number.isFinite).length > 0.5 * c.length);
  const first = full.indexOf(true);
  const counts = full.map((_, c) => COUNTER.test(titles[c]) || countsRows([c, c + 1, c + 2].map((k) => titles[k] ?? ""), some.slice(c, c + 3)));
  const steady = full.map((f, c) => f && strictlyMonotonic(some[c]) && !counts[c]);
  // positions with a title come before the times of a clock beside them
  const best = steady.findIndex((s, c) => s && !(times[c] && steady.some((q, k) => q && k !== c && unitOf(titles[k]) !== null)));
  const x = best < 0 ? steady.indexOf(true) : best;
  const across = x < 0 ? first : x;
  const errors = errorsAmong([across, ...full.keys()].filter((c, i) => c >= 0 && (!i || (c > across && full[c]))).map((c) => ({ at: c, title: titles[c], v: some[c] })));
  const besides = [...errors.values()];
  return full.map((f, c) => (c === across && full.filter(Boolean).length > 1 ? "x" : besides.some((e) => e.at === c) ? "e" : f && !besides.some((e) => e.more.includes(c)) ? "y" : ""));
}

/** How to begin: as the traces were read, or as the longest table suggests. */
export function startWith(leaves: Leaf[], places: Place[] = [], leaf = 0): Way {
  const [p] = places;
  if (p) {
    const k = Math.max(0, leaves.findIndex((l) => l.title === (p.sheet ?? "")));
    const mine = places.filter((q) => q.sheet === p.sheet && q.sep === p.sep);
    const width = Math.max(...mine.flatMap((q) => [q.x, q.y, q.errors ?? 0, q.names ?? 0]).map((c) => c + 1), ...tablesOf(leaves[k], p.sep).filter((t) => mine.some((q) => q.from <= t.to && q.to >= t.from)).map((t) => t.width));
    const tables: Span[] = [];
    for (const { from, to, titles } of [...mine].sort((a, b) => a.from - b.from)) {
      // tables side by side in a sheet are one here, though one of them can be longer
      const same = tables.find((t) => t.titles === titles && from <= t.to);
      if (same) same.to = Math.max(same.to, to);
      else tables.push({ from, to, ...(titles !== undefined && { titles }) });
    }
    const roles = Array.from({ length: width }, (_, c): Role => (mine.some((q) => q.x === c) ? "x" : mine.some((q) => q.y === c) ? "y" : mine.some((q) => q.errors === c) ? "e" : mine.some((q) => q.names === c) ? "n" : ""));
    return { leaf: k, sep: p.sep, tables, roles, says: {} };
  }
  return freshWay(leaves, leaf, sepOf(leaves[leaf]));
}

/** One table of a file, by itself the longest that this way to part the cells gives, or else a column of numbers. */
export function freshWay(leaves: Leaf[], leaf: number, sep: string, one?: Table): Way {
  const l = leaves[leaf];
  const best = one ?? tablesOf(l, sep).reduce<Table | undefined>((a, b) => (!a || b.to - b.from > a.to - a.from ? b : a), undefined) ?? loneColumn(l, sep);
  const span = best && { from: best.from, to: best.to, ...(best.titles !== undefined && { titles: best.titles }) };
  return { leaf, sep, tables: span ? [span] : [], roles: rolesFor(l, sep, best), says: {}, ...(best?.width === 1 && { even: { first: 1, step: 1 } }) };
}

/** The longest stretch of lines that begin with a number, for a file with only one column. */
function loneColumn(leaf: Leaf, sep: string): Table | undefined {
  let best: Table | undefined;
  for (let i = 0; i < leaf.lines.length; i++) {
    const starts = (k: number) => cellsAt(leaf, k, sep).some((c) => typeof c === "number" || isNumeral(c));
    if (!starts(i)) continue;
    let to = i;
    while (to + 1 < leaf.lines.length && starts(to + 1)) to++;
    if (!best || to - i > best.to - best.from) {
      const width = widest(Array.from({ length: Math.min(20, to - i + 1) }, (_, k) => cellsAt(leaf, i + k, sep)));
      best = { from: i, to, width, ...(i > 0 && cellsAt(leaf, i - 1, sep).some(isWord) && { titles: i - 1 }) };
    }
    i = to;
  }
  return best;
}

/** The columns of a table as numbers and as they are written, with the mark before their decimals, and the errors of cells such as "120 ± 14". */
export function columnsOf(leaf: Leaf, { from, to }: Span, sep: string, width: number, decimal?: Mark): { numbers: number[][]; errors: number[][]; cells: (number | string)[][]; marks: Mark[]; unsure?: Unsure; times: (string | undefined)[] } {
  const rows = Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => cellsAt(leaf, from + i, sep));
  const apart = Array.from({ length: width }, (_, c) => rows.map((r) => (typeof r[c] === "string" ? plusMinus(r[c]) : null)));
  const cells = apart.map((both, c) => rows.map((r, i) => both[i]?.[0] ?? r[c] ?? ""));
  const found = marksIn(cells.map((c) => c.map((v) => (typeof v === "string" ? v : ""))), sep, undefined, leaf.grid ? undefined : () => markOver(leaf.lines, from));
  const marks = decimal ? cells.map(() => decimal) : found.decimal;
  // times of a clock are read as the time that has gone by
  const passed = cells.map((c) => (c.some((v) => typeof v === "string" && isClock(v)) ? elapsedIn(c.map(String)) : null));
  const numbers = cells.map((c, k) => passed[k]?.since ?? (c.some((v) => typeof v === "string" && v.includes("%")) ? withoutPercent(c.map(String)) : c).map((v) => (typeof v === "number" ? v : v === "" ? NaN : numberFrom(v, marks[k]))));
  const errors = apart.map((both, k) => both.map((e) => (e ? numberFrom(e[1], marks[k]) : NaN)));
  return { cells, marks, numbers, errors, times: passed.map((p) => p ? elapsedTitle(p.unit) : undefined), ...(!decimal && found.unsure && { unsure: found.unsure }) };
}

/** The column with the positions for a reading: the nearest one on its left, or else the first. */
export const xFor = (roles: Role[], y: number): number => {
  const left = roles.findLastIndex((r, c) => r === "x" && c < y);
  return left >= 0 ? left : roles.indexOf("x");
};

/** The column with the errors of these readings, from those that the user said hold errors. */
function errorsFor(roles: Role[], heads: string[], y: number): number | undefined {
  const across = xFor(roles, y);
  const mine = [across, ...roles.keys()].filter((c, i) => !i || (roles[c] !== "x" && xFor(roles, c) === across));
  const as = mine.map((c, i): Role => (i ? roles[c] : "x"));
  const owners = ownersOf(mine.map((c) => heads[c] ?? ""), as);
  // where the titles leave it open, errors belong to the readings on their left
  return mine[as.findIndex((r, i) => r === "e" && mine[owners[i] ?? as.lastIndexOf("y", i)] === y)];
}

/** The column with the names of these readings. In one table they all stand before the positions, or all behind them and their readings. */
function namesFor(roles: Role[], y: number): number {
  const across = xFor(roles, y);
  return roles.indexOf("n") < roles.indexOf("x") ? roles.findLastIndex((r, c) => r === "n" && c < across) : roles.findIndex((r, c) => r === "n" && c > across && xFor(roles, c) === across);
}

/** The rows over a table with that of the titles last, as where it is read by itself, unless the user chose another line. */
function headsFor(leaf: Leaf, { from, titles }: Span, { sep, roles }: Way): Row[] {
  if (titles === undefined) return [];
  const width = roles.length;
  const x = Math.max(roles.indexOf("x"), 0);
  // a column that only counts has a title that says nothing about the others
  const used = upTo(width).filter((c) => roles[c] && roles[c] !== "n");
  const rows = rowsFor(leaf, { from, width }, sep, x, -1, used.length ? used : undefined);
  if (rows.at(-1)?.at === titles) return rows;
  const row = (at: number): Row => ({ at, cells: titlesAt(leaf, at, sep, width) });
  // the second spectrum under the same titles has only its name over it
  const near = leaf.lines.slice(0, from).findLastIndex((l) => /[^\s,;]/.test(l));
  if (near > titles && loneIn(row(near).cells)) return arranged([row(titles), row(near)], x);
  return [...(leaf.grid && sep === "\t" ? rowsOver(leaf.grid, upTo(width), titles) : titles ? [row(titles - 1)] : []), row(titles)];
}

/* ---------- reading ---------- */

function curve(x: number[], y: number[], [xHead, yHead, ySure]: [string, string, string?], [xSaid, ySaid]: [Said | undefined, Said | undefined], name: string, source: string, beside: Beside): Spectrum {
  const [xTitle, yTitle] = [xSaid?.head || xHead, ySaid?.head || yHead];
  const plain = (kind: Kind, xUnit: XUnit): Spectrum => withBeside({ ...tidy(x, y), name, source, kind, xUnit, yUnit: ySaid?.yUnit ?? "", warnings: [], ...(xUnit === "other" && { xTitle: xHead || undefined }), ...(kind === "other" && { yTitle: yHead || undefined }) }, { x, y, ...beside });
  if (xSaid === POSITIONS.other) {
    const sweeps = sweepsIn(x, y);
    return { ...plain(ySaid?.kind ?? kindOf(yTitle), "other"), ...(sweeps && { sweeps }) };
  }
  if (xSaid?.kind) return { ...plain(xSaid.kind, xSaid.xUnit!), yUnit: xSaid.kind === "edx" ? "counts" : (/\b(mAU|AU|nRIU|pA|nA|LU|nC|mV)\b/.exec(yTitle)?.[1] ?? "") };
  const s = spectrumOf({ x, y, ...beside, xHead: xTitle, yHead: ySaid ? ySaid.head : (ySure ?? yHead), xTitle, yTitle, name, source });
  if (xSaid) delete s.xUnitGuessed;
  // the title that says it may not be enough, as for light that is scattered or for infrared spectra
  if (ySaid?.kind && s.kind !== ySaid.kind && !["decay", "irf", "xrd", "nmr"].includes(s.kind)) return { ...s, kind: ySaid.kind, yUnit: ySaid.yUnit ?? "", ...(ySaid.kind === "other" && { yTitle: yHead || undefined }) };
  return s;
}

/** Tables are looked for again and again while a file is read by hand. */
const foundIn = new WeakMap<Leaf, Map<string, Table[]>>();

/** What to tell of the lines at both ends of a table that this span leaves out: whoever sees the trace later may not know of them. */
function cutNotes(leaf: Leaf, sep: string, span: Span, as?: string): string[] {
  const known = foundIn.get(leaf) ?? foundIn.set(leaf, new Map()).get(leaf)!;
  const tables = known.get(sep) ?? known.set(sep, tablesOf(leaf, sep)).get(sep)!;
  const mine = tables.filter((t) => overlap(t, span) > 0);
  if (!mine.length) return [];
  const between = (from: number, to: number) => leaf.lines.slice(Math.max(0, from), Math.max(0, to)).filter((l) => l.trim() !== "");
  const ends: [string, string[]][] = [["first", between(mine[0].from, span.from)], ["last", between(span.to + 1, mine[mine.length - 1].to + 1)]];
  return ends.flatMap(([which, cut]) => {
    const said = cut.map((l) => l.trim().replace(/\s+/g, " ")).map((l) => `\u201c${l.length > 50 ? `${l.slice(0, 48)}\u2026` : l}\u201d`);
    const n = said.length;
    if (!n) return [];
    return [`The ${which} ${n > 1 ? `${n} lines` : "line"} of the table ${n > 1 ? "were" : "was"} left out${as ? `, as in ${as}` : ""}${n > 4 ? `, from ${said[0]} to ${said[n - 1]}` : `: ${joined(said)}`}.`];
  });
}
/** Whether a remark on a trace is one of these. */
export const isCut = (remark: string): boolean => /^The (first|last) (\d+ lines|line) of the table w/.test(remark);

/** The traces of a file, read as the user says. */
export function readBy(leaves: Leaf[], way: Way, source: string): Spectrum[] {
  const leaf = leaves[way.leaf];
  const width = way.roles.length;
  const base = leaf.grid?.title || baseName(source);
  const ys = way.roles.flatMap((r, c) => (r === "y" ? [c] : []));
  const out: Spectrum[] = [];
  const around = leaf.lines.filter((_, i) => !way.tables.some((t) => i >= t.from && i <= t.to));
  const recorded = settingsIn(around) ?? fromShimadzu(around)?.recorded;
  for (const span of way.tables) {
    const { numbers, errors, cells, times } = columnsOf(leaf, span, way.sep, width, way.decimal);
    const height = Math.max(0, span.to - span.from + 1);
    const rows = headsFor(leaf, span, way);
    const heads = Array.from({ length: width }, (_, c) => times[c] ?? rows.at(-1)?.cells[c] ?? "");
    // the line above the titles can name the samples
    const over = rows.at(-2)?.cells ?? [];
    const part = loneIn(over) !== "" && rows.at(-2)!.at > rows.at(-1)!.at;
    const sampled = over.filter((s) => s !== "" && !isNumeral(s)).length > 0 && (part || cellsAt(leaf, rows.at(-2)!.at, way.sep).length > 1);
    const counted = Array.from({ length: height }, (_, i) => (way.even?.first ?? 1) + i * (way.even?.step ?? 1));
    // lines without a position are left out, and the user is told when they hold something
    const xs = way.roles.flatMap((r, c) => (r === "x" ? [c] : []));
    const lost = Array.from({ length: height }, (_, i) => i).filter((i) => leaf.lines[span.from + i]?.trim() && ![...(xs.length ? xs : ys)].some((c) => Number.isFinite(numbers[c][i])));
    /** What was measured in a column. */
    const what = (c: number) => titleFor(heads, c, Math.max(xFor(way.roles, c), 0), (k) => !numbers[k - 1].some(Number.isFinite));
    // the same title over all readings with these positions tells none from the others, and nor does one that others have too
    const same = (a: number, b: number) => (what(a) || heads[a]) === (what(b) || heads[b]);
    const mates = (c: number) => ys.filter((k) => k !== c && xFor(way.roles, k) === xFor(way.roles, c));
    const areAlike = (c: number) => (mates(c).length ? mates(c).every((k) => same(k, c)) : ys.some((k) => k !== c && same(k, c)));
    const shared = ys.some((c) => !heads[c]);
    const notes = [...(leaf.lost ? [leaf.lost] : []), ...lostNote(leaf.lines, { rows: [span.from, span.to], lost: lost.map((i) => span.from + i) }), ...cutNotes(leaf, way.sep, span, way.as)];
    for (const c of ys) {
      const at = xFor(way.roles, c);
      const alike = areAlike(c);
      const [x, y] = [at < 0 ? counted : numbers[at], numbers[c]];
      const group = sampled ? over.slice(0, c + 1).findLast((s, k) => s !== "" && (k === c || k >= Math.max(at, 0))) : undefined;
      const label = heads[c];
      // in a sheet a title can stand over several columns, and its kind in another line than its name
      const all = leaf.grid && way.sep === "\t" && span.titles !== undefined ? titlesOf(rows, c, Math.max(at, 0), span.titles + 1) : null;
      const names = all && nameOf(all, alike, shared);
      const mine = label !== "" && !(alike && shared) && (!what(c) || (!isQuantity(label) && kindOf(label) === "other")) ? label : "";
      const name = names || ((group && !isQuantity(group) ? (part && ys.length > 1 && label ? `${group} (${label})` : group) : "") || (ys.length > 1 ? mine || (alike && what(c) ? base : label ? `${base} (${label})` : `${base} ${leaf.rows ? letters(c) : c + (at === 0 ? 0 : 1)}`) : mine && leaf.title ? mine : base));
      const [xSaid, ySaid] = [POSITIONS[way.says[at]], READINGS[way.says[c]]];
      const e = errorsFor(way.roles, heads, c);
      const n = namesFor(way.roles, c);
      const beside: Beside = {
        ...(errors[c].some(Number.isFinite) ? { errors: errors[c], given: errorIn(label)?.is } : e !== undefined && { errors: numbers[e], given: way.says[e] in ERROR_NAME ? (way.says[e] as GivenError) : errorIn(heads[e])?.is }),
        ...(n >= 0 && { called: cells[n].map((v) => String(v).trim()) }),
      };
      const place: Place = { ...(leaf.title && { sheet: leaf.title }), sep: way.sep, from: span.from, to: span.to, ...(span.titles !== undefined && { titles: span.titles }), x: at, y: c, ...(e !== undefined && { errors: e }), ...(n >= 0 && { names: n }) };
      const holes = [...holesNote(holesIn(x, y, (i) => String(cells[c][i] ?? ""), ys.length === 1)), ...codesNote(codesIn(y))];
      const more = { at: place, ...(recorded && { recorded }) };
      const said: [string, string] = [at < 0 ? "" : heads[at], what(c) || label];
      const sure = [what(c), ...(all?.all ?? []).filter((s) => s !== label && !isLetter(s))].find((s) => kindOf(s) !== "other") ?? "";
      const stack = ys.length === 1 && at >= 0 ? oneBelowTheOther(x, y) : null;
      if (stack) {
        const long = stack[0].x.length;
        for (const [i, p] of stack.entries()) out.push({ ...curve(p.x, p.y, said, [xSaid, ySaid], `${name} ${i + 1}`, source, { errors: beside.errors && Array.from(beside.errors).slice(i * long, (i + 1) * long), given: beside.given, called: beside.called?.slice(i * long, (i + 1) * long) }), ...more, scan: name, warnings: notes });
        continue;
      }
      if (!way.says[at] && !way.says[c] && !said.some(Boolean) && at >= 0 && isXray(x, y)) {
        out.push({ ...curve(x.map((v) => v / 1000), y, said, [POSITIONS.keV, undefined], name, source, beside), ...more, xUnitGuessed: true, warnings: [...holes, ...notes] });
        continue;
      }
      const s = curve(x, y, [...said, sure], [xSaid, ySaid], name, source, beside);
      const about = { ...(isElectric(s.kind) ? cellSettings(leaf.lines.slice(0, span.from)) : recorded), ...s.recorded };
      out.push({ ...s, ...more, ...(Object.keys(about).length && { recorded: about }), warnings: [...s.warnings, ...holes, ...notes], ...(s.kind === "xrd" && !s.radiation && { radiation: usualRadiation() }), ...(s.xUnit === "V" && !s.sweeps && { down: falling(x) }) });
    }
  }
  // in a sheet, columns are told apart by their letters
  if (leaf.rows && way.sep === "\t") {
    const mates = (s: Spectrum) => out.filter((o) => o.name === s.name);
    const told = out.filter((s) => mates(s).length > 1 && new Set(mates(s).map((o) => o.at!.y)).size === mates(s).length);
    for (const s of told) s.name = `${s.name} (${letters(s.at!.y)})`;
  }
  numbered(out);
  return withScans(out.filter((s) => s.x.length > 1));
}

/* ---------- files like one that was read before ---------- */

/** What the user said about a file, for the next one like it. */
export interface Kept {
  /** The file that it was said about. */
  name: string;
  ext: string;
  sep: string;
  decimal?: Mark;
  roles: Role[];
  says: Record<number, string>;
  even?: { first: number; step: number };
  /** The titles of the columns, if there are any, and how many lines they stand above the readings. */
  titles?: string[];
  up?: number;
  /** Without titles: from where to where the positions went. */
  range?: [number, number];
  /** Lines at both ends of a table that were left out. The last ones aren't for files that are opened later (`forLater`). */
  skip: [number, number];
  /** Which of the tables with so many columns, and all of them if this is left out. */
  which?: number[];
}

const extOf = (name: string): string => (/\.([^./\\]+)$/.exec(name)?.[1] ?? "").toLowerCase();
/** Small letters, with all numbers alike, so that "Sample 12 (nm)" is the same as "sample 3 (nm)". */
const loose = (s: string): string => s.toLowerCase().replace(/\d+([.,]\d+)*/g, "#").replace(/\s+/g, " ").trim();
const overlap = (a: Span, b: Span): number => Math.min(a.to, b.to) - Math.max(a.from, b.from) + 1;

/** How far the first column of positions goes. */
function rangeOf(leaf: Leaf, span: Span, way: Pick<Way, "sep" | "roles" | "decimal">): [number, number] | undefined {
  const c = way.roles.indexOf("x");
  if (c < 0) return undefined;
  const v = columnsOf(leaf, span, way.sep, way.roles.length, way.decimal).numbers[c].filter(Number.isFinite);
  return v.length ? [v.reduce((a, b) => Math.min(a, b), Infinity), v.reduce((a, b) => Math.max(a, b), -Infinity)] : undefined;
}

/** The tables with so many columns. One column of numbers is a table only when that is what was asked for. */
function withWidth(leaf: Leaf, sep: string, width: number): Table[] {
  const same = tablesOf(leaf, sep).filter((t) => t.width === width);
  const lone = width === 1 && !same.length ? loneColumn(leaf, sep) : undefined;
  return lone?.width === 1 ? [lone] : same;
}

/** What to keep of a way to read, or null where nothing would tell that another file is like this one. */
export function keptFrom(leaves: Leaf[], way: Way, name: string): Kept | null {
  const leaf = leaves[way.leaf];
  const width = way.roles.length;
  const same = withWidth(leaf, way.sep, width);
  const mine = way.tables.map((s) => same.findIndex((t) => overlap(t, s) > 0));
  const first = way.tables[0];
  if (!first || mine[0] < 0) return null;
  const table = same[mine[0]];
  const titles = first.titles === undefined ? [] : titlesAt(leaf, first.titles, way.sep, width).map(loose);
  const named = titles.some((t) => t !== "" && t !== "#");
  const range = rangeOf(leaf, first, way);
  if (!named && !range) return null;
  const { sep, decimal, roles, says, even } = way;
  return {
    name, ext: extOf(name), sep, roles, says, skip: [Math.max(0, first.from - table.from), Math.max(0, table.to - first.to)],
    ...(decimal && { decimal }), ...(even && { even }), ...(named ? { titles } : { range }), ...(first.titles !== undefined && { up: first.from - first.titles }),
    ...(new Set(mine).size < same.length && { which: [...new Set(mine)].filter((k) => k >= 0) }),
  };
}

/** Without the lines that were left out at the end. That was said about the readings of one file, and not about its kind. */
export const forLater = (k: Kept): Kept => ({ ...k, skip: [k.skip[0], 0] });

/** Is this table like the one that it was said about? Columns that were taken as they are may have other names. */
function isLike(leaf: Leaf, t: Table, k: Kept, ext: string): Span | null {
  const from = t.from + k.skip[0];
  const to = t.to - k.skip[1];
  if (t.width !== k.roles.length || to - from < 1) return null;
  const line = from - (k.up ?? 0);
  if (line < 0) return null;
  if (k.titles) {
    const titles = titlesAt(leaf, line, k.sep, t.width).map(loose);
    const counts = k.roles.map((r, c) => r !== "y" || c in k.says || !k.roles.includes("x"));
    return titles.some(Boolean) && titles.every((s, c) => !counts[c] || s === k.titles![c]) ? { from, to, titles: line } : null;
  }
  const now = rangeOf(leaf, { from, to }, k);
  // a line of names over them says that this is another kind of table
  if (ext !== k.ext || !now || !k.range || (t.titles !== undefined && k.up === undefined)) return null;
  const both = Math.min(now[1], k.range[1]) - Math.max(now[0], k.range[0]);
  return both >= 0.5 * Math.max(now[1] - now[0], k.range[1] - k.range[0]) ? { from, to, ...(k.up !== undefined && { titles: line }) } : null;
}

/** How to read this file, if something was said about one like it. Of a workbook, every sheet with a table has to be like it. */
export function wayFor(leaves: Leaf[], name: string, kept: Kept[]): Way[] | null {
  const ext = extOf(name);
  const known = new Map<string, Table[][]>();
  const tables = (sep: string, width: number) => {
    const key = `${sep} ${Math.min(width, 2)}`;
    return known.get(key) ?? known.set(key, leaves.map((l) => (width > 1 ? tablesOf(l, sep) : withWidth(l, sep, 1)))).get(key)!;
  };
  for (const k of [...kept].reverse()) {
    const ways: Way[] = [];
    let strange = false;
    for (const [i, list] of tables(k.sep, k.roles.length).entries()) {
      const same = list.filter((t) => t.width === k.roles.length);
      const spans = same.flatMap((t, n) => (k.which && !k.which.includes(n) ? [] : (isLike(leaves[i], t, k, ext) ?? [])));
      if (spans.length) ways.push({ leaf: i, sep: k.sep, ...(k.decimal && { decimal: k.decimal }), tables: spans, roles: [...k.roles], says: { ...k.says }, ...(k.even && { even: k.even }), ...(k.name !== name && { as: k.name }) });
      else if (!leaves[i + 1]?.grid?.lying && list.some((t) => t.to - t.from > 6)) strange = true;
    }
    if (ways.length && !(leaves.length > 1 && strange)) return ways;
  }
  return null;
}
