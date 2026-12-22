import type { Member, Prep } from "./prepare";
import type { Points } from "./process";
import type { Spectrum } from "./types";

export interface Trace extends Spectrum {
  id: number;
  visible: boolean;
  /** Position in the palette, given when first plotted and kept when others are hidden or removed. */
  slot?: number;
  /** A colour the user picked. */
  color?: string;
  /** The readings as recorded, when `x` and `y` hold something that was made from them. */
  raw?: Points;
  prep?: Prep;
  /** The traces that this is the mean of. */
  averaged?: Member[];
}
