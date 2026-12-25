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
  /** The file it was opened from, as long as the page is open: its number, the name that the reader gave the trace, and whether the user said how to read it, now or for an earlier file like it. */
  opened?: { file: number; name: string; said?: "now" | "before" };
}
