/*
 * Drawing while somebody types. As long as a drawing is quick, each letter shows on the figure at once. Where it takes
 * longer, as with forty traces, the letters themselves would come late, so the drawing waits until the typing rests.
 */

/** A drawing that took longer than this, in ms, holds up the next letter. */
const QUICK = 50;
/** The typing rests so long after the last key, in ms. Less than that often passes between two letters. */
const REST = 400;

export interface Drawing {
  /** Draw now. */
  now(): void;
  /** Draw now if that is quick, and otherwise once the typing rests. */
  soon(): void;
  /** Draw what still waits, because it is needed now. */
  finish(): void;
}

export function createDrawing(work: () => void): Drawing {
  let [took, waits] = [0, 0];
  function now(): void {
    clearTimeout(waits);
    waits = 0;
    const began = performance.now();
    work();
    took = performance.now() - began;
  }
  return {
    now,
    soon() {
      if (took < QUICK) return now();
      clearTimeout(waits);
      waits = window.setTimeout(now, REST);
    },
    finish() {
      if (waits) now();
    },
  };
}
