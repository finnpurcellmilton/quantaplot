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

/** The number that is written here when `decimal` stands before the decimals, or NaN. */
export function numberFrom(s: string, decimal: Mark): number {
  if (decimal === "." && PLAIN.test(s)) return Number(s.replace(/[dD]/, "e"));
  let t = bare(s);
  const between = other(decimal);
  if (t.includes(between)) {
    if (!GROUPED[between].test(t)) return NaN;
    t = t.replaceAll(between, "");
  }
  if (decimal === ",") t = t.replace(",", ".");
  return PLAIN.test(t) ? Number(t.replace(/[dD]/, "e")) : NaN;
}

/** Digits and marks, and no more than an exponent beside them. Most other texts end here, which keeps long files quick. */
const DIGITS = new RegExp(`^\\s*[+${MINUS}]?[\\d.,'\u2019\u00a0\u2009\u202f ]*\\d[\\d.,]*([eEdD][+-]?\\d+)?\\s*$`);

/** Can this be a number, whichever mark is which? */
export const isNumeral = (s: string): boolean => PLAIN.test(s) || (DIGITS.test(s) && (Number.isFinite(numberFrom(s, ".")) || Number.isFinite(numberFrom(s, ","))));

/** What instruments, spreadsheets and programs write where a reading is missing or beyond their range. */
export const isMissing = (s: string): boolean =>
  /^([+-]?(nan|inf(inity)?)|[+-]?1\.#\w+|#(n\/?a|num!?|value!?|div\/0!?|ref!?|wert!?|zahl!?|nv)|n\/?a|n\.\s?[ad]\.?|nd|null|none|nil|missing|over(flow|load|range)?|ovr?(ld|fl\w*)?|under(flow|range)?|sat(\.|urated)?|error|err\.?|out of range|off ?scale|bdl|[<>]\s*[\d.,]+|[-\u2013\u2014_*?.]+)$/i.test(s.trim());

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

export interface Marks {
  /** The mark before the decimals of each column. */
  decimal: Mark[];
  /** A number that could have been meant the other way, as it is written. */
  unsure?: string;
}

/** So many whole numbers without a mark among others with three digits behind theirs show that it stands between thousands. */
const WHOLE = 3;

/** Which mark stands before the decimals in each of these columns of one table, whose cells were parted by `sep`. */
export function marksIn(columns: string[][], sep: string): Marks {
  const seen = columns.map((cells) => {
    const count = { ".": 0, ",": 0, either: 0, whole: 0, mark: "." as Mark, example: "" };
    for (const s of cells) {
      if (s === "") continue;
      const said = saidBy(s);
      if (said === null) {
        // a zero looks the same however the others are written
        if (isNumeral(s) && Number(numberFrom(s, ".")) !== 0) count.whole++;
        continue;
      }
      count[said]++;
      if (said === "either" && !count.example) [count.mark, count.example] = [bare(s).includes(",") ? "," : ".", s.trim()];
    }
    return count;
  });
  const sum = (m: Mark) => seen.reduce((a, c) => a + c[m], 0);
  const known: Mark | null = sum(",") === sum(".") ? null : sum(",") > sum(".") ? "," : ".";
  let unsure: string | undefined;
  const open = seen.filter((c) => c.either > 0 && !c["."] && !c[","]);
  const both = new Set(open.map((c) => c.mark)).size > 1;
  const decimal = seen.map((c): Mark => {
    if (c["."] || c[","]) return c[","] > c["."] ? "," : ".";
    if (!c.either) return known ?? ".";
    if (known) return known;
    if (c.whole >= WHOLE) return other(c.mark);
    // semicolons part the cells where the comma is taken
    if (both) return sep === ";" ? "," : ".";
    if (c.mark === ".") return ".";
    if (sep === ";" || seen.every((q) => q.either > 0 || q.whole === 0)) return ",";
    unsure ??= c.example;
    return ".";
  });
  return { decimal, ...(unsure && { unsure }) };
}

/** What to tell of numbers that could have been meant the other way. */
export const unsureNote = (s: string): string => `Numbers such as ${s} were read as ${numberFrom(s, ".")}, with the comma between the thousands. If it is a decimal comma, save the file with decimal points and open it again.`;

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
  const says = one.says ? `${quoted(one.says)} and no number` : "no number";
  if (holes.length === 1 && !one.outside) return [`The file has ${says}${at || " in one place"}. The curve runs straight across from the reading before to the one after.`];
  return [`The file has no number in ${holes.length} ${holes.length > 1 ? "places" : "place"} of ${many ? "these curves" : "this curve"}${at || one.says ? `, such as ${one.says ? quoted(one.says) : "an empty cell"}${at}` : ""}. There are no points there${holes.every((h) => h.outside) ? "" : `, and ${many ? "the curves run" : "the curve runs"} straight across the gaps`}.`];
}
