import { COUNTER, kindOf, strictlyMonotonic } from "./columns";
import { isAcross, LABEL, loneIn } from "./heads";
import { gridOf } from "./named";
import { isNumeral, numberFrom } from "./numbers";
import type { Grid } from "./table";

/*
 * Tables that lie on their side: the positions stand across the top, and each sample has a row of its own. Plate readers
 * write them, and so do Python and R. They are turned round here, and then read like any other.
 */

type Cell = Grid["columns"][number][number];

/** So many numbers across the top are positions also where no word says so. */
const MANY = 20;
/** The first of such tables begins no further down than this, and a text with more lines than that is no such table. */
const [TOP, LINES] = [40, 400];

const isEmpty = (v: Cell): boolean => v === undefined || v === "";
const numberIn = (v: Cell): number => (typeof v === "number" ? v : v !== undefined && isNumeral(v) ? numberFrom(v, v.includes(",") ? "," : ".") : NaN);

/** Titles such as "400 nm", or "X400" as R writes it. */
const ONE = /^(?:x\s*)?(\d+(?:[.,]\d+)?)\s*(nm|ev|cm\s*\^?[-\u2212\u207b][1\u00b9])?$/i;
const CALLED: Record<string, string> = { n: "Wavelength (nm)", e: "Energy (eV)", c: "Wavenumber (cm-1)" };

/** The steps between these are the same, or up to `most` times as large as one another. */
function isEven(v: number[], most: number): boolean {
  const steps = v.slice(1).map((q, i) => Math.abs(q - v[i]));
  return Math.max(...steps) <= most * Math.min(...steps);
}

/** The positions in a row, with what they are and the column that they begin in. */
function across(row: Cell[], above: Cell[]): { title: string; start: number; v: number[] } | null {
  const last = row.findLastIndex((c) => !isEmpty(c));
  const parts = row.slice(0, last + 1).map((c) => (Number.isFinite(numberIn(c)) ? ["", String(numberIn(c)), ""] : ONE.exec(String(c ?? "").trim())));
  const start = parts.findLastIndex((p) => !p) + 1;
  const v = parts.slice(start).map((p) => Number(p![1].replace(",", ".")));
  if (start < 1 || v.length < 3) return null;
  const corner = String(row.slice(0, start).findLast((c) => !isEmpty(c)) ?? "").trim();
  // titles over the numbers say that these are readings themselves
  if (isAcross(corner)) return new Set(v).size > 2 && !above.slice(start).some((c) => !isEmpty(c) && !Number.isFinite(numberIn(c))) ? { title: corner, start, v } : null;
  const units = new Set(parts.slice(start).map((p) => (p![2] ?? "").slice(0, 1).toLowerCase()));
  // 1, 2, 3 number the repeats
  if (v.length < MANY || units.size > 1 || !strictlyMonotonic(v) || (v[0] === 1 && v[1] === 2)) return null;
  return isEven(v, corner === "" || LABEL.test(corner) ? 3 : 1.01) ? { title: CALLED[[...units][0]] ?? "", start, v } : null;
}

/** The tables in this sheet that lie on their side, turned round. None, unless most of its numbers stand in them. */
export function lyingIn(grid: Grid): Grid[] {
  if (grid.columns.length < 4) return [];
  const height = grid.columns.reduce((n, c) => Math.max(n, c.length), 0);
  const row = (r: number): Cell[] => grid.columns.map((c) => c[r]);
  const out: Grid[] = [];
  let mine = 0;
  for (let r = 0; r < height && (out.length || r < TOP); r++) {
    const head = across(row(r), r ? row(r - 1) : []);
    if (!head) continue;
    const { title, start, v } = head;
    const corner = String(grid.columns[start - 1][r] ?? "").trim();
    const rows: { at: number; name: string; cells: Cell[] }[] = [];
    let end = r;
    for (let q = r + 1; q < height && q - end < 3; q++) {
      const [names, cells] = [row(q).slice(0, start).filter((c) => !isEmpty(c)), row(q).slice(start, start + v.length)];
      if (!names.length && cells.every(isEmpty)) continue;
      const some = cells.filter((c) => Number.isFinite(numberIn(c))).length;
      const numbered = names.every((c) => Number.isFinite(numberIn(c)));
      if (some < v.length / 2 || !names.length || (numbered && !COUNTER.test(corner) && !LABEL.test(corner))) break;
      rows.push({ at: q, name: numbered ? `${corner} ${names.join(", ")}` : names.join(", "), cells });
      mine += some;
      end = q;
    }
    if (!rows.length) continue;
    mine += v.length;
    // what was measured can stand in the corner or in a line over the table
    const what = [corner, ...[r - 1, r - 2].map((q) => (q < 0 ? "" : loneIn(row(q).map((c) => String(c ?? "").trim()))))].find((s) => kindOf(s) !== "other");
    out.push({
      title: grid.title, usual: grid.usual, lying: [r, ...rows.map((q) => q.at)],
      columns: [[...(what ? [undefined] : []), title || undefined, ...v], ...rows.map((q) => [q.name, ...(what ? [kindOf(q.name) === "other" ? what : undefined] : []), ...q.cells])],
      note: "The X values stand across the top of this table and each sample has a row of its own, so it was read by its rows.",
    });
    r = end;
  }
  const all = out.length ? grid.columns.reduce((n, c) => n + c.filter((q) => Number.isFinite(numberIn(q))).length, 0) : 0;
  return mine >= 0.8 * all ? out : [];
}

/** The same in a text, whose cells are parted by commas, semicolons, tabs or blanks. */
export const lyingInText = (text: string, title: string): Grid[] => (text.split(/\r\n|\n|\r/, LINES + 1).length > LINES ? [] : lyingIn(gridOf(text, title)));
