import { forSheet } from "./labels";
import { toCheck } from "./working";

/** A table as it stands on the page. Its cells can hold `_{}` and `^{}`, and brackets in them are no gaps. */
export interface Table {
  /** What it is, for the line above it. */
  title?: string;
  head: string[];
  rows: string[][];
  /** What was worked out from the rows, such as their mean. A spreadsheet does that itself. */
  foot?: string[][];
  /** What there is to check about all of it, and about each of its rows. */
  doubts?: string[];
  remarks?: string[];
}

/** What there is to check about a table, to stand under it. */
export const checks = (t: Table): string[] => [...(t.doubts ?? []), ...(t.remarks ?? []).flatMap((r, i) => (r ? [`${t.rows[i][0]}: ${r}`] : []))].map(toCheck);

/* ---------- for spreadsheets ---------- */

const SPREAD = /^\(?([\u2212-]?\d+(?:\.\d+)?) \u00b1 (\d+(?:\.\d+)?)(?:\) \u00d7 10\^\{([\u2212-]?\d+)\})?$/;

/** A number and its error, each with the figures that stand on the page: "(6.01 \u00b1 0.06) \u00d7 10^{\u22126}" is 6.01e-6 and 6e-8. */
function parted(cell: string): [string, string] {
  const [, v, error, power] = SPREAD.exec(cell) ?? [];
  if (v === undefined) return [/^[\u2013\u2014]$/.test(cell) ? "" : forSheet(cell), ""];
  if (power === undefined) return [forSheet(v), error];
  const figures = error.replace(/^0\.0*|\./g, "").length;
  return [forSheet(`${v} \u00d7 10^{${power}}`), (Number(error) * 10 ** Number(power.replace("\u2212", "-"))).toExponential(Math.max(0, figures - 1)).replace("+", "")];
}

/**
 * A table for a spreadsheet: numbers that it can count with, as they stand on the page, their errors in a column of
 * their own, and nothing where there is a dash. Remarks stand beside their row, and what is about all of it stands below.
 */
export function sheetOf({ head, rows, doubts = [], remarks = [] }: Table): string[][] {
  const columns = head.flatMap((h, c) => {
    const cells = rows.map((r) => parted(r[c] ?? ""));
    const title = forSheet(h);
    return [[title, ...cells.map(([v]) => v)], ...(cells.some(([, error]) => error) ? [[`\u00b1 ${title}`, ...cells.map(([, error]) => error)]] : [])];
  });
  if (remarks.some(Boolean)) columns.push(["Remarks", ...remarks.map(forSheet)]);
  return [...[head, ...rows].map((_, i) => columns.map((c) => c[i])), ...(doubts.length ? [[""], ...doubts.map((d) => [forSheet(toCheck(d))])] : [])];
}

/** A number as `sheetOf` writes it: its value without a percent sign, the places after its point, its power of ten, and the percent sign. */
export const NUMBER = /^([-+]?(?:0|[1-9]\d*)(\.\d+)?(e[-+]?\d+)?)(%)?$/;

const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
/** What Excel makes a formula or a date of when it opens a file, and the name is lost: -OH, +Cu(II), 2-1, 10/12, Dec 12. A space in front stops it. */
const TAKEN = new RegExp(`^(?:[=+\\-@]|\\d+[-/:]\\d|(?:${MONTH})[-/ ]?\\d)`, "i");
export const kept = (s: string): string => (TAKEN.test(s) && !NUMBER.test(s) ? ` ${s}` : s);

export const csvCell = (s: string): string => (/[",\r\n]/.test(s) ? `"${kept(s).replace(/"/g, '""')}"` : kept(s));
export const csvOf = (rows: string[][]): string => rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
/** The same as plain text for the clipboard. */
export const tabbed = (rows: string[][]): string => rows.map((r) => r.map((c) => kept(c).replace(/[\t\r\n]+/g, " ")).join("\t")).join("\n");
