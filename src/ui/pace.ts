/**
 * Draws now and then while many files are read: after the first, so that something is seen, and then not before ten times
 * as long has passed as the last drawing took. On a slow computer nearly all of the time went into drawing otherwise.
 */
export function pacer(draw: () => void, clock = () => performance.now()): () => void {
  let next = -Infinity;
  return () => {
    const began = clock();
    if (began < next) return;
    draw();
    const ended = clock();
    next = ended + Math.max(500, 10 * (ended - began));
  };
}
