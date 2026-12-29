/*
 * How numbers are written in files: with a decimal point or a decimal comma, with or without marks between the thousands,
 * and the words that stand where there is no number. A column is looked at as a whole, because "1,234" by itself can be
 * either a thousand and more or a little over one.
 */

export type Mark = "." | ",";

const PLAIN = /^[+-]?(\d+\.?\d*|\.\d+)([eEdD][+-]?\d+)?$/;
/** With one mark between all thousands, and perhaps the other one before the decimals. */
const GROUPED: Record<Mark, RegExp> = { ",": /^[+-]?[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/, ".": /^[+-]?[1-9]\d{0,2}(\.\d{3})+(,\d*)?$/ };
/** Apostrophes and spaces are never decimal marks. */
const SPACED = /^[+-]?[1-9]\d{0,2}(['\u2019\u00a0\u2009\u202f ]\d{3})+(?!\d)/;

/** Minus signs and the dashes that word processors and people put in their place. */
const MINUS = "\\-\u2010-\u2013\u2212\uff0d";
const LEADING = new RegExp(`^[${MINUS}](?=[\\d.,])`);
const bare = (s: string): string => {
  const t = s.trim().replace(LEADING, "-");
  return SPACED.test(t) ? t.replace(/['\u2019\u00a0\u2009\u202f ](?=\d{3})/g, "") : t;
};
const other = (m: Mark): Mark => (m === "," ? "." : ",");

/** What the SCPI standard has bench instruments send where there is no reading: 9.9E+37 beyond their range, and 9.91E+37 for "not a number". */
const BEYOND = /^[+-]?9[.,]91?0*e\+?37$/i;
export const isBeyond = (s: string): boolean => s.endsWith("37") && BEYOND.test(s);
const valueOf = (s: string): number => (isBeyond(s) ? NaN : Number(s.replace(/[dD]/, "e")));

/** The number that is written here when `decimal` stands before the decimals, or NaN. */
export function numberFrom(s: string, decimal: Mark): number {
  if (decimal === "." && PLAIN.test(s)) return valueOf(s);
  let t = bare(s);
  const between = other(decimal);
  if (t.includes(between)) {
    if (!GROUPED[between].test(t)) return NaN;
    t = t.replaceAll(between, "");
  }
  if (decimal === ",") t = t.replace(",", ".");
  return PLAIN.test(t) ? valueOf(t) : NaN;
}

/** Digits and marks, and no more than an exponent beside them. Most other texts end here, which keeps long files quick. */
const DIGITS = new RegExp(`^\\s*[+${MINUS}]?[\\d.,'\u2019\u00a0\u2009\u202f ]*\\d[\\d.,]*([eEdD][+-]?\\d+)?\\s*$`);

/** Can this be a number, whichever mark is which? */
export const isNumeral = (s: string): boolean => (PLAIN.test(s) && !isBeyond(s)) || (DIGITS.test(s) && (Number.isFinite(numberFrom(s, ".")) || Number.isFinite(numberFrom(s, ","))));

const PLUS_MINUS = `(?:\u00b1|\\+\\s*/?\\s*[${MINUS}])`;
const SIGN = new RegExp(PLUS_MINUS);
const WITH_ERROR = new RegExp(`^\\s*(.*\\d[.,]?)\\s*${PLUS_MINUS}\\s*([.,]?\\d.*?)\\s*%?\\s*$`);
/** Can there be a reading with its error in this line? */
export const mayHaveErrors = (line: string): boolean => SIGN.test(line);
/** "120 ± 14" as the reading and its error, each as it is written, or null for a cell that holds no error. */
export function plusMinus(cell: string): [reading: string, error: string] | null {
  const m = cell.length < 60 && SIGN.test(cell) ? WITH_ERROR.exec(cell) : null;
  return m && isNumeral(m[1]) && isNumeral(m[2]) ? [m[1], m[2]] : null;
}

/** What instruments, spreadsheets and programs write where a reading is missing or beyond their range. */
export const isMissing = (s: string): boolean =>
  isBeyond(s.trim()) || /^([+-]?(nan|inf(inity)?)|[+-]?1\.#\w+|#(n\/?a|num!?|value!?|div\/0!?|ref!?|wert!?|zahl!?|nv)|n\/?a|n\.\s?[ad]\.?|nd|null|none|nil|missing|over(flow|load|range)?|ovr?(ld|fl\w*)?|under(flow|range)?|sat(\.|urated)?|error|err\.?|out of range|off ?scale|bdl|[<>]\s*[\d.,]+|[-\u2013\u2014_*?.]+)$/i.test(s.trim());

/** What one cell says for certain about which mark stands before the decimals. */
function saidBy(s: string): Mark | "either" | null {
  const t = bare(s);
  const [comma, point] = [t.includes(","), t.includes(".")];
  if (!comma && !point) return null;
  if (!isNumeral(t)) return null;
  if (comma && point) return t.lastIndexOf(",") > t.lastIndexOf(".") ? "," : ".";
  const mark = comma ? "," : ".";
  if (!GROUPED[mark].test(t)) return mark;
  // twice in one number is only possible between thousands
  return t.indexOf(mark) !== t.lastIndexOf(mark) ? other(mark) : "either";
}

/** The mark before the decimals that these cells show for certain, if they do. */
export function surelyIn(cells: Iterable<string>): Mark | undefined {
  const count = { ".": 0, ",": 0 };
  for (const s of cells) {
    const said = saidBy(s);
    if (said === "." || said === ",") count[said]++;
  }
  return count["."] === count[","] ? undefined : count["."] > count[","] ? "." : ",";
}

/** A number that could have been meant the other way, as it is written, and the mark that was taken to stand before its decimals. */
export interface Unsure {
  text: string;
  as: Mark;
}

export interface Marks {
  /** The mark before the decimals of each column. */
  decimal: Mark[];
  unsure?: Unsure;
}

/** A whole number below this has no mark between its thousands. */
const THOUSAND = 1000;
/**
 * "987" beside "1,234" shows that the mark stands there, since one would be 800 times the other if it stood before decimals.
 * "6" beside "5.613" is as large as that: many programs leave out zeros at the end. The line is drawn at the root of 1,000.
 */
const LARGER = 32;
/** So many whole numbers leave no doubt. */
const WHOLE = 3;

/** The numbers of settings such as "450,0 nm" or "Slit (nm): 5.0". That of a version has no unit. */
const UNIT = "(?:nm|eV|cm|mm|m?s|min|h|K|\\u00b0C|m?V|m?A|m?W|%)";
const SETTING = new RegExp(`(?<![\\d.,])\\d+[.,]\\d+(?=\\s*${UNIT}(?![a-z]))|(?<=\\(${UNIT}\\)["'\\s:=,;]*)\\d+[.,]\\d+(?![\\d.,])`, "gi");
/** The mark before the decimals of the settings over the table that begins in line `from`, if they agree. They stand at the top of the file or right over the table. */
export function markOver(lines: string[], from: number): Mark | undefined {
  const over = from < 400 ? lines.slice(0, from) : [...lines.slice(0, 200), ...lines.slice(from - 200, from)];
  const said = new Set(over.flatMap((l) => l.match(SETTING) ?? []).map(saidBy).filter((m): m is Mark => m === "." || m === ","));
  return said.size === 1 ? [...said][0] : undefined;
}

/**
 * Which mark stands before the decimals in each of these columns of one table, whose cells were parted by `sep`. `usual` is
 * the one of this computer, for cells from its clipboard, and `over` finds that of the settings over the table.
 */
export function marksIn(columns: string[][], sep: string, usual?: Mark, over?: () => Mark | undefined): Marks {
  const seen = columns.map((cells) => {
    const count = { ".": 0, ",": 0, either: 0, whole: 0, long: 0, mark: "." as Mark, example: "", larger: 0 };
    // the last and the largest of the whole numbers, and of those with a mark that can be meant both ways
    const [last, most] = [{ whole: NaN, marked: NaN }, { whole: 0, marked: 0 }];
    const compare = (kind: "whole" | "marked", v: number) => {
      last[kind] = v;
      most[kind] = Math.max(most[kind], v);
      if (last.whole / last.marked > count.larger) count.larger = last.whole / last.marked;
      last[kind === "whole" ? "marked" : "whole"] = NaN;
    };
    for (const s of cells) {
      if (s === "") continue;
      const said = saidBy(s);
      if (said === null) {
        // a zero looks the same however the others are written
        const v = isNumeral(s) ? Math.abs(Number(numberFrom(s, "."))) : 0;
        if (v !== 0) count[v < THOUSAND ? "whole" : "long"]++;
        if (v !== 0 && v < THOUSAND) compare("whole", v);
        continue;
      }
      count[said]++;
      if (said !== "either") continue;
      if (!count.example) [count.mark, count.example] = [bare(s).includes(",") ? "," : ".", s.trim()];
      compare("marked", Math.abs(numberFrom(s, count.mark)));
    }
    count.larger = Math.max(count.larger, most.whole / most.marked);
    return count;
  });
  const sum = (m: Mark) => seen.reduce((a, c) => a + c[m], 0);
  const known: Mark | null = sum(",") === sum(".") ? null : sum(",") > sum(".") ? "," : ".";
  let unsure: Unsure | undefined;
  let shown: Mark | null | undefined;
  const open = seen.filter((c) => c.either > 0 && !c["."] && !c[","]);
  const both = new Set(open.map((c) => c.mark)).size > 1;
  const guess = (c: (typeof seen)[number], m: Mark): Mark => {
    // a point before decimals is the rule where commas part the cells
    if (sep !== "," || m !== "." || c.mark !== ".") unsure ??= { text: c.example, as: m };
    return m;
  };
  const decimal = seen.map((c): Mark => {
    if (c["."] || c[","]) return c[","] > c["."] ? "," : ".";
    if (!c.either) return known ?? ".";
    if (known) return known;
    const between = c.whole > 0 && !c.long && c.larger > LARGER;
    if (between && c.whole >= WHOLE) return other(c.mark);
    // the same program wrote the settings, and there the mark stands before decimals
    if (over && (shown ??= over() ?? null) === c.mark) return c.mark;
    // from here on it is a guess, and that is told
    if (c.whole && !c.long) return guess(c, between ? other(c.mark) : c.mark);
    if (!c.long && usual) return guess(c, usual);
    // semicolons part the cells where the comma is taken
    if (both) return sep === ";" ? guess(c, ",") : guess(c, ".");
    if (c.mark === ".") return c.long ? "." : guess(c, ".");
    if (sep === ";" || c.long || seen.every((q) => q.either > 0 || !(q.whole + q.long))) return guess(c, ",");
    return guess(c, ".");
  });
  return { decimal, ...(unsure && { unsure }) };
}

/** What to tell of numbers that could have been meant the other way. */
export function unsureNote({ text, as }: Unsure, again = true): string {
  const mark = text.includes(",") ? "comma" : "point";
  const between = (mark === "comma") === (as === ".");
  return `Numbers such as ${text} were read as ${numberFrom(text, as)}, with ${between ? `the ${mark} between the thousands` : `a decimal ${mark}`}.${again ? ` If ${between ? `it is a decimal ${mark}` : "it stands between the thousands"}, say so under \u201cHow it was read\u201d.` : ""}`;
}

/* ---------- times and dates ---------- */

const DATE = String.raw`\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.](?:\d{4}|\d{2})`;
const CLOCK = new RegExp(String.raw`^(?:(${DATE})[\sT,]+)?(\d{1,4}):([0-5]\d|\d(?=:))(?::([0-5]?\d(?:[.,]\d+)?))?\s*(?:([ap])\.?m\.?)?$`, "i");
const DAY = new RegExp(`^(${DATE})$`);
/** "10:05:30", "0:30", "2:15 pm", also behind a date. */
export const isClock = (s: string): boolean => CLOCK.test(s.trim());
export const isDate = (s: string): boolean => DAY.test(s.trim());

/** The days that these dates are after the first of them. Where day and month can be told both ways, the way in which they pass sooner is taken. */
function daysOf(dates: (string | undefined)[]): number[] {
  const parts = dates.map((d) => d?.split(/[-/.]/).map(Number));
  const way = (order: (p: number[]) => [number, number, number]): number[] =>
    parts.map((p) => {
      if (!p) return NaN;
      const [y, m, d] = p[0] > 31 ? (p as [number, number, number]) : order(p);
      return m > 12 || d > 31 ? NaN : Date.UTC(y < 100 ? 2000 + y : y, m - 1, d) / 86_400_000;
    });
  const span = (days: number[]): number => {
    const v = days.filter((_, i) => parts[i]);
    return v.every(Number.isFinite) && v.every((q, i) => i === 0 || q >= v[i - 1]) ? v[v.length - 1] - v[0] : Infinity;
  };
  const [dayFirst, monthFirst] = [way(([d, m, y]) => [y, m, d]), way(([m, d, y]) => [y, m, d])];
  return span(monthFirst) < span(dayFirst) ? monthFirst : dayFirst;
}

export interface Elapsed {
  /** The time since the first of them, and NaN for cells that hold none. */
  since: number[];
  unit: "s" | "min" | "h" | "days";
  /** Where minutes and seconds could have been hours and minutes. */
  note?: string;
}

/** So many of the cells hold a time where a column is one of times. */
const MOSTLY = 0.9;
const TIMES = 3;

/** Titles over ratios of two amounts, which look like times of a clock: "Ratio", "Dilution" and "Cu:In", but not "h:mm". */
const RATIO = /\bratios?\b|\bdilutions?\b|^(?!.*(time|h:m|m:s)).*[a-z\d)]\s*:\s*[a-z(]/i;

/** How much time has gone by since the first of these cells, if they are times of a clock or dates. `title` is what stands over them. */
export function elapsedIn(cells: string[], title = ""): Elapsed | null {
  if (RATIO.test(title)) return null;
  const full = cells.filter((s) => s.trim() !== "");
  if (full.length < TIMES) return null;
  const clocks = cells.map((s) => CLOCK.exec(s.trim()));
  if (clocks.filter(Boolean).length < MOSTLY * full.length) {
    if (full.filter(isDate).length < MOSTLY * full.length) return null;
    const days = daysOf(cells.map((s) => (isDate(s) ? s.trim() : undefined)));
    const first = days.find(Number.isFinite);
    return first === undefined || days.every((d) => !Number.isFinite(d) || d === first) ? null : { since: days.map((d) => d - first), unit: "days" };
  }
  const known = clocks.filter((m) => m !== null);
  const short = known.every((m) => m[4] === undefined);
  // 90:10, 80:20 and 50:50 are the shares of two things
  if (short && known.every((m) => Number(m[2]) + Number(m[3]) === Number(known[0][2]) + Number(known[0][3]))) return null;
  // two numbers can be hours and minutes, or minutes and seconds
  const said = /m{1,2}:s{1,2}/i.test(title) ? true : /h{1,2}:m{1,2}/i.test(title) ? false : undefined;
  const seconds = short && !known.some((m) => m[1] || m[5]) && (said ?? (known.some((m) => Number(m[2]) > 23) || Number(known[0][2]) === 0));
  const read = clocks.map((m) => {
    if (!m) return NaN;
    const hours = m[5] ? (Number(m[2]) % 12) + (m[5].toLowerCase() === "p" ? 12 : 0) : Number(m[2]);
    return seconds ? hours * 60 + Number(m[3]) : hours * 3600 + Number(m[3]) * 60 + Number((m[4] ?? "0").replace(",", "."));
  });
  const dates = known.every((m) => m[1]) ? daysOf(clocks.map((m) => m?.[1])) : [];
  let all = read.map((t, i) => t + 86_400 * dates[i]);
  const real = all.filter(Number.isFinite);
  if (!dates.length || real.some((t, i) => t < real[i - 1])) {
    // past midnight a clock begins again, also beside a date that is only that of the first reading
    let [days, before] = [0, NaN];
    all = read.map((t) => {
      if (before - t > 43_200) days++;
      if (Number.isFinite(t)) before = t;
      return t + 86_400 * days;
    });
  }
  const first = all.find(Number.isFinite)!;
  const since = all.map((t) => t - first);
  const longest = since.reduce((a, b) => (b > a ? b : a), 0);
  if (!(longest > 0)) return null;
  const unit = longest <= 600 ? "s" : longest <= 172_800 ? "min" : "h";
  const by = { s: 1, min: 60, h: 3600 }[unit];
  const one = clocks.findIndex((m, i) => m && since[i] > 0);
  const note = short && said === undefined && !known.some((m) => m[1] || m[5]) ? `Times such as ${cells[one].trim()} were read as ${seconds ? "minutes and seconds" : "hours and minutes"}. If that is wrong, write h:mm or mm:ss into the title over them.` : undefined;
  return { since: since.map((t) => Number((t / by).toPrecision(12))), unit, ...(note && { note }) };
}

/** The title of a column of times that is now one of the time that has gone by. */
export const elapsedTitle = (unit: Elapsed["unit"]): string => `Time (${unit})`;

/** Cells such as "85.0%" without their sign, where a whole column has it. */
const SHARE = /^\s*[-+]?[\d.,]*\d\s?%\s*$/;
export const withoutPercent = (cells: string[]): string[] => (cells.filter((s) => SHARE.test(s)).length >= TIMES ? cells.map((s) => (SHARE.test(s) ? s.replace("%", "").trim() : s)) : cells);

/** Places without a number in a curve. */
export interface Hole {
  /** The position beside it, if there is one. */
  x: number;
  /** What stands there, or nothing. */
  says: string;
  /** Before the first reading or after the last. */
  outside?: true;
}

/** What only fills up a column that is shorter than others. */
const FILLED = /^([+-]?nan|n\/?a|#n\/a|null|none|nil|[-\u2013\u2014.]+)?$/i;

/** An empty cell now and then is a missing reading. Where many are empty, the column was recorded in larger steps. */
const SPARSE = 0.1;

/** The readings that are missing inside a curve, with every empty cell where the table has only this curve. */
export function holesIn(x: ArrayLike<number>, y: ArrayLike<number>, cell: (i: number) => string, alone = false): Hole[] {
  let [first, last] = [0, y.length - 1];
  while (first < y.length && !Number.isFinite(y[first])) first++;
  while (last > first && !Number.isFinite(y[last])) last--;
  const holes: Hole[] = [];
  let empty = 0;
  for (let i = 0; i < y.length; i++) {
    if (Number.isFinite(y[i])) continue;
    const says = cell(i).trim();
    // an empty row has neither a position nor a reading
    if (says === "" && !Number.isFinite(x[i])) continue;
    const outside = i < first || i > last;
    if (outside && FILLED.test(says)) continue;
    if (says === "") empty++;
    holes.push({ x: x[i], says, ...(outside && { outside }) });
  }
  return !alone && empty > SPARSE * (last - first) ? holes.filter((h) => h.says !== "") : holes;
}

const quoted = (s: string) => `\u201c${s.length > 24 ? `${s.slice(0, 22)}\u2026` : s}\u201d`;

/** What to tell of missing readings in one curve, or in `many`. Nothing is told when there are none. */
export function holesNote(holes: Hole[], many = false): string[] {
  if (!holes.length) return [];
  const one = holes.find((h) => h.says !== "" && Number.isFinite(h.x)) ?? holes.find((h) => Number.isFinite(h.x)) ?? holes[0];
  const at = Number.isFinite(one.x) ? ` at ${Number(one.x.toPrecision(7))}` : "";
  const says = one.says ? `${quoted(one.says)}${isBeyond(one.says) ? "" : " and no number"}` : "no number";
  const code = holes.find((h) => isBeyond(h.says));
  const known = code ? ` ${quoted(code.says)} is what many instruments send for a reading that is missing or beyond their range.` : "";
  if (holes.length === 1 && !one.outside) return [`The file has ${says}${at || " in one place"}. The curve runs straight across from the reading before to the one after.${known}`];
  return [`The file has no number in ${holes.length} ${holes.length > 1 ? "places" : "place"} of ${many ? "these curves" : "this curve"}${at || one.says ? `, such as ${one.says ? quoted(one.says) : "an empty cell"}${at}` : ""}. There are no points there${holes.every((h) => h.outside) ? "" : `, and ${many ? "the curves run" : "the curve runs"} straight across the gaps`}.${known}`];
}

/** A value that probably stands for missing readings, and how many of a curve have it. */
export interface Code {
  value: number;
  count: number;
}

/** Nines as programs write them for no reading, such as -9999, -999.99 and 99999. */
const NINES = /^(-99+|999+)(\.9+)?$/;

/** The lowest and the highest of these numbers, without `but`. */
function endsOf(y: ArrayLike<number>, but?: number): [low: number, high: number] {
  let [low, high] = [Infinity, -Infinity];
  for (let i = 0; i < y.length; i++) {
    if (y[i] < low && y[i] !== but) low = y[i];
    if (y[i] > high && y[i] !== but) high = y[i];
  }
  return [low, high];
}

/** Such values far from all other readings of a curve. They stay in it, as only the user can know what they are. */
export function codesIn(y: ArrayLike<number>): Code[] {
  return endsOf(y).filter((v, i, both) => NINES.test(String(v)) && both.indexOf(v) === i).flatMap((value) => {
    const others = Array.from(y).filter((v) => Number.isFinite(v) && v !== value);
    const count = Array.from(y).filter((v) => v === value).length;
    const [low, high] = endsOf(y, value);
    // a single one can also be a spike, and has to lie further away. The highest peak in a list of masses is often scaled to 999 or 9999
    const away = count > 1 ? 0.5 : value === 999 || value === 9999 ? Infinity : 3;
    return others.length > 2 && Math.max(low - value, value - high) > away * (high - low) ? [{ value, count }] : [];
  });
}

/** What to tell of them in one curve, or in `many`. */
export function codesNote(codes: Code[], many = false): string[] {
  return [...new Set(codes.map((c) => c.value))].map((value) => {
    const n = codes.filter((c) => c.value === value).reduce((sum, c) => sum + c.count, 0);
    return `${n > 1 ? `${n} readings` : "One reading"} of \u201c${value}\u201d${many ? " in these curves" : ""} ${n > 1 ? "lie" : "lies"} far from all others and probably ${n > 1 ? "stand for missing ones" : "stands for a missing one"}.`;
  });
}
