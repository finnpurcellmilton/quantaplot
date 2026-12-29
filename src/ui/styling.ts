/** Text and line sizes that suit the size of the figure. */

import { isNmr } from "../core/units";
import { $, beside, input, now, select, tidyNumber } from "./now";

/** Text and line sizes that suit the printed width of a plot. On a slide they have to be read from the back of a room. */
export function style(): [font: string, line: string] {
  const width = Number(select("size").value) / (beside() > 1 ? Number(select("columns").value) : 1);
  // these journals ask for letters of 5 to 7 points
  if (["8.9", "18.3"].includes(select("size").value)) return ["7", width < 7 ? "0.75" : "1"];
  if (select("size").value === "24") return width > 20 ? ["18", "2.5"] : width > 10 ? ["14", "2"] : ["11", "1.5"];
  return width < 5.6 ? ["7", "0.75"] : width < 9 ? ["8", "1"] : width < 14 ? ["9", "1.25"] : ["10", "1.25"];
}
/** Infrared, Raman, diffraction, EDX, XPS and decays. */
const CROWDED = ["infrared", "raman", "xrd", "keV", "BE", "ns"];
/** Close bands and noise run together in a line of the usual width, so these spectra get a thinner one, unless the user chose a width. */
export function thinLine(): number | undefined {
  const { value } = input("line");
  if (!now.styled.endsWith(`,${value}`)) return undefined;
  if (input("old-colors").checked) return isNmr(now.group) ? 0.6 * Number(value) : undefined;
  // journals take lines from half a point
  return isNmr(now.group) || CROWDED.includes(now.group) ? Math.max(0.5, 0.6 * Number(value)) : undefined;
}
/** Says so under the box for the width. */
export function sayThin(): void {
  const thin = thinLine();
  $("thin").hidden = thin === undefined;
  if (thin) $("thin").textContent = `The lines of this plot are thinner, ${tidyNumber(thin)} pt, so that close bands and noise stay apart. Any other number that you type here is used as it is.`;
}
input("line").addEventListener("input", sayThin);
/** The panels are wider or narrower now. Text and lines change with them, unless the user chose their own. */
export function restyle(): void {
  if ([input("font").value, input("line").value].join() === now.styled) size();
}
/** The width that a figure with several panels takes, by that of one column in the same journal. */
const TWO_COLUMNS: Record<string, string> = { "8.3": "17.1", "8.46": "17.78", "8.9": "18.3", "9": "19", "8": "18" };
/**
 * A second panel beside the first needs the width of two columns, and without it the figure gets its old width back,
 * unless the user chose another one in between. `Was` is how many there were.
 */
export function suitPanels(was: number): void {
  const [width, one] = [select("size"), input("one-column")];
  if (was < 2 && beside() > 1 && TWO_COLUMNS[width.value]) [one.value, width.value] = [width.value, TWO_COLUMNS[width.value]];
  else if (beside() < 2 && TWO_COLUMNS[one.value] === width.value) width.value = one.value;
  restyle();
}
export function size(): void {
  const s = style();
  [input("font").value, input("line").value] = s;
  now.styled = s.join();
}
