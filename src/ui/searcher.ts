import { findParticles, type Search } from "../core/particles";
import type { Micrograph, Rect } from "../core/micrograph";

/* Runs beside the page, in a web worker, and looks for the particles in the pictures that it is sent. */

export interface Asked {
  m: Pick<Micrograph, "data" | "width" | "height">;
  rect: Rect;
  search: Search;
}

addEventListener("message", ({ data: { m, rect, search } }: MessageEvent<Asked>) => postMessage(findParticles(m, rect, search)));
