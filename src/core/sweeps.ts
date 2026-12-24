import type { Spectrum } from "./types";

/*
 * Curves that run back: a voltammogram goes to a potential and returns, and so does the field of a hysteresis loop. Every
 * trace of this program has its positions in order, so such a curve becomes one trace for each way that it goes. They
 * share a colour and a name in the key, and together look like the curve that was recorded.
 */

/** One way of a curve, in the order in which positions rise. */
export interface Sweep {
  x: Float64Array;
  y: Float64Array;
  /** It was recorded from its highest position to its lowest. */
  down: boolean;
}

/** A curve has turned when it is this share of its whole width back from where it was furthest. Less is only scatter. */
const TURNED = 0.02;
const FEWEST = 5;
/** Points in no order at all, such as those of a calibration, turn round all the time. */
const MOST = 200;

/** The ways that a curve goes, one after the other, or null for one that only goes one way. */
export function sweepsIn(xs: ArrayLike<number>, ys: ArrayLike<number>): Sweep[] | null {
  const at: number[] = [];
  for (let i = 0; i < Math.min(xs.length, ys.length); i++) if (Number.isFinite(xs[i]) && Number.isFinite(ys[i])) at.push(i);
  if (at.length < 2 * FEWEST) return null;
  let [lo, hi] = [Infinity, -Infinity];
  for (const i of at) [lo, hi] = [Math.min(lo, xs[i]), Math.max(hi, xs[i])];
  const least = TURNED * (hi - lo);
  if (!(least > 0)) return null;
  /** Each part from its first to its last place in the list. The place where a curve turns belongs to both ways. */
  const parts: { from: number; to: number; down: boolean }[] = [];
  let [from, far, way] = [0, 0, 0];
  for (let k = 1; k < at.length; k++) {
    const [now, best] = [xs[at[k]], xs[at[far]]];
    if (!way) {
      if (Math.abs(now - xs[at[from]]) > least) [way, far] = [Math.sign(now - xs[at[from]]), k];
      continue;
    }
    if ((now - best) * way >= 0) far = k;
    else if ((best - now) * way > least) {
      parts.push({ from, to: far, down: way < 0 });
      [from, far, way] = [far, k, -way];
    }
  }
  if (way) parts.push({ from, to: at.length - 1, down: way < 0 });
  // one step from the end of a scan to the beginning of the next isn't a way of its own
  const real = parts.flatMap((p, i) => {
    if (p.to - p.from === 1 && i && i < parts.length - 1) return [];
    const after = (q: typeof p | undefined) => q !== undefined && q.to - q.from === 1;
    return [{ ...p, from: after(parts[i - 1]) ? parts[i - 1].to : p.from }];
  });
  if (real.length < 2 || real.length > MOST || real.some((p) => p.to - p.from + 1 < FEWEST)) return null;
  return real.map(({ from: a, to: b, down }) => {
    const own = at.slice(a, b + 1);
    // readings scatter a little, also in where they were taken
    own.sort((p, q) => xs[p] - xs[q] || (down ? q - p : p - q));
    return { x: Float64Array.from(own, (i) => xs[i]), y: Float64Array.from(own, (i) => ys[i]), down };
  });
}

/** A curve that runs back as traces for each of its ways, and any other as it is. */
export function sweepsApart(s: Spectrum): Spectrum[] {
  const { sweeps, ...rest } = s;
  if (!sweeps) return [s];
  const there = sweeps.length === 2 && sweeps[0].down !== sweeps[1].down;
  return sweeps.map(({ x, y }, i) => ({ ...rest, x, y, name: `${s.name} (${there ? (i ? "back" : "forward") : `sweep ${i + 1}`})`, loop: s.name }));
}

/** The name of the whole curve. */
export const curveName = (name: string): string => name.replace(/ \((forward|back|sweep \d+)\)$/, "");
