import type { Spectrum } from "../core/types";

export interface Trace extends Spectrum {
  id: number;
  visible: boolean;
  /** Position in the palette, given when first plotted and kept when others are hidden or removed. */
  slot?: number;
  /** A colour the user picked. */
  color?: string;
}
