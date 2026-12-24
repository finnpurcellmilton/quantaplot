import type { Box } from "./figure";

/** The place for a box with the most space around it, preferring the top right. `hits` is above 0 when it has to cover something. */
export function roomiest(size: { width: number; height: number }, a: { left: number; right: number; top: number; bottom: number }, busy: (b: Box) => number, taken: Box[], small: number): Box & { hits: number } {
  const over = (b: Box) => taken.reduce((n, t) => n + (t.x < b.x + b.width && t.x + t.width > b.x && t.y < b.y + b.height && t.y + t.height > b.y ? 500 : 0), 0);
  const grow = (b: Box, by: number): Box => ({ x: b.x - by, y: b.y - by, width: b.width + 2 * by, height: b.height + 2 * by });
  const edge = small * 0.6;
  const [w, h] = [a.right - a.left - 2 * edge - size.width, a.bottom - a.top - 2 * edge - size.height];
  let best: (Box & { hits: number }) | null = null;
  let top = -Infinity;
  for (let i = 0; i <= 30; i++) {
    for (let j = 0; j <= 20; j++) {
      const b: Box = { width: size.width, height: size.height, x: a.left + edge + Math.max(0, w) * (1 - i / 30), y: a.top + edge + Math.max(0, h) * (j / 20) };
      const hits = busy(grow(b, 1)) + over(grow(b, 1));
      let clear = 0;
      if (!hits) while (clear < 3 && !busy(grow(b, small * 0.5 * (clear + 1))) && !over(grow(b, small * 0.5 * (clear + 1)))) clear++;
      const score = -1000 * hits + 10 * clear - i / 30 - (1.5 * j) / 20;
      if (score > top) [best, top] = [{ ...b, hits: hits + (w < 0 || h < 0 ? 1 : 0) }, score];
    }
  }
  return best!;
}
