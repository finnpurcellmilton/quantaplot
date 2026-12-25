/** Text and line sizes that suit the size of the figure. */

import { beside, input, now, select } from "./now";

/** Text and line sizes that suit the printed width of a plot. On a slide they have to be read from the back of a room. */
export function style(): [font: string, line: string] {
  const width = Number(select("size").value) / (beside() > 1 ? Number(select("columns").value) : 1);
  // these journals ask for letters of 5 to 7 points
  if (["8.9", "18.3"].includes(select("size").value)) return ["7", width < 7 ? "0.75" : "1"];
  if (select("size").value === "24") return width > 20 ? ["18", "2.5"] : width > 10 ? ["14", "2"] : ["11", "1.5"];
  return width < 5.6 ? ["7", "0.75"] : width < 9 ? ["8", "1"] : width < 14 ? ["9", "1.25"] : ["10", "1.25"];
}
/** The lines of an NMR spectrum are so close together that it needs a thinner one, unless the user chose a width. */
export const thinLine = (): number | undefined => (now.styled.endsWith(`,${input("line").value}`) ? 0.6 * Number(input("line").value) : undefined);
/** The panels are wider or narrower now. Text and lines change with them, unless the user chose their own. */
export function restyle(): void {
  if ([input("font").value, input("line").value].join() === now.styled) size();
}
export function size(): void {
  const s = style();
  [input("font").value, input("line").value] = s;
  now.styled = s.join();
}
