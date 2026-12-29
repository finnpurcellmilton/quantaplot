import type { BarFill } from "./bars";
import type { Member, Prep } from "./prepare";
import type { LineName } from "./palette";
import type { Points } from "./process";
import type { Spectrum } from "./types";

export interface TraceStyle {
  line?: LineName;
  /** In points. */
  width?: number;
  marks?: "line" | "points" | "both";
  /** Circle, square, triangle or diamond. */
  shape?: number;
  hollow?: boolean;
  /** The area under it is tinted. */
  shade?: boolean;
  /** How its bars are filled. */
  fill?: BarFill;
}

export interface Trace extends Spectrum {
  id: number;
  visible: boolean;
  /** Position in the palette, given when first plotted and kept when others are hidden or removed. */
  slot?: number;
  /** A colour the user picked. */
  color?: string;
  /** How the user wants it drawn. What isn't there is as for the other traces. */
  style?: TraceStyle;
  /** The readings as recorded, when `x` and `y` hold something that was made from them. */
  raw?: Points;
  prep?: Prep;
  /** The traces that this is the mean of. */
  averaged?: Member[];
  /**
   * The file it was opened from, as long as the page is open: its number, that of the first file that was opened along with
   * it, the name that the reader gave the trace, and whether the user said how to read it, now or for an earlier file like it.
   */
  opened?: { file: number; batch: number; name: string; said?: "now" | "before"; /** The user said what its horizontal unit is. */ unit?: true };
}

/** Do they cover about the same range? What nobody gave a heading can only be the same thing if it does. */
export function sameRange(...pair: [Trace, Trace]): boolean {
  const [a, b] = pair.map(({ x }) => [Math.min(x[0], x[x.length - 1]), Math.max(x[0], x[x.length - 1])]);
  return Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > 0.5 * Math.max(a[1] - a[0], b[1] - b[0]);
}

/** Were they opened together, from one table or from files of the same making that say the same of them? Then what the user says of one holds for the other. */
export function openedAlike(a: Trace, b: Trace): boolean {
  const [p, q] = [a.opened, b.opened];
  if (!p || !q || p.batch !== q.batch || (p.file !== q.file && (a.at?.sep !== b.at?.sep || a.at?.x !== b.at?.x))) return false;
  // a heading is often the name of a sample, but its unit is that of what was measured
  const unit = (t: Trace) => /[([]([^()[\]]*)[)\]]\s*$/.exec(t.yTitle ?? "")?.[1].replace(/[\d.]+/g, "");
  return a.recorded?.instrument === b.recorded?.instrument && a.kind === b.kind && a.xUnit === b.xUnit && a.yUnit === b.yUnit && a.xTitle === b.xTitle && unit(a) === unit(b);
}
