/*
 * How a workbook shows a number, where that changes what it means: a cell that shows 85 % holds 0.85, and one that shows
 * 0:10:00 holds a part of a day. People go by what they see, and so does the title over the column.
 */
import { isBeyond } from "./numbers";

export type Shown = "percent" | "clock" | "date" | "both" | undefined;

/** The formats that Excel has built in, by their numbers (ECMA-376, 18.8.30). */
function builtIn(id: number): Shown {
  if (id === 9 || id === 10) return "percent";
  if (id === 22) return "both";
  if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47) || (id >= 32 && id <= 35) || id === 55 || id === 56) return "clock";
  if ((id >= 14 && id <= 17) || (id >= 27 && id <= 31) || id === 36 || (id >= 50 && id <= 58)) return "date";
  return undefined;
}

/** What a format shows, from its number, and from its code where the workbook brings its own. */
export function shownBy(id: number, code?: string): Shown {
  if (code === undefined) return builtIn(id);
  // letters in quotes, behind a backslash or in brackets are only written, apart from those of a time that goes past a day
  const bare = code.split(";")[0].replace(/"[^"]*"|\\.|_.|\*./g, "").replace(/\[(h+|m+|s+)\]/gi, "$1:").replace(/\[[^\]]*\]/g, "").toLowerCase();
  if (/general|standard/.test(bare)) return undefined;
  if (bare.includes("%")) return "percent";
  const [clock, date] = [/h|s/.test(bare), /y|d/.test(bare) || (/m/.test(bare) && !/h|s/.test(bare))];
  return clock ? (date ? "both" : "clock") : date ? "date" : undefined;
}

const two = (v: number): string => String(v).padStart(2, "0");
/** Days are counted from here. */
const FIRST = Date.UTC(1899, 11, 30);
const DAY = 86_400;
/** Days before this many are a time that has gone by and not a date. */
const LONG = 1000;

/** The value of a cell as it is shown. Times and dates become the words that a text file would have. */
export function asShown(v: number, how: Shown): number | string {
  // as text it is no reading, as in a text file
  if (Math.abs(v) > 9e37 && isBeyond(String(v))) return String(v).toUpperCase();
  if (how === undefined || !Number.isFinite(v)) return v;
  if (how === "percent") return Number((v * 100).toPrecision(12));
  if (v < 0) return v;
  const day = Math.floor(v + 1e-9);
  const date = new Date(FIRST + day * DAY * 1000).toISOString().slice(0, 10);
  if (how === "date" && day > 0 && Math.abs(v - day) < 1e-6) return date;
  // to the thousandth of a second, as days are kept with some 15 digits
  const dated = how !== "clock" || v >= LONG;
  const all = Math.round((dated ? Math.max(0, v - day) : v) * DAY * 1000) / 1000;
  const [h, m, s] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, Number((all % 60).toFixed(3))];
  const clock = `${h}:${two(m)}:${s < 10 ? "0" : ""}${s}`;
  return dated ? `${date} ${clock}` : clock;
}
