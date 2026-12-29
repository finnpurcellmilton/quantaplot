import type { Points } from "./process";

/*
 * The background under the lines of a photoelectron spectrum. Electrons that lose energy on their way out of the sample
 * are counted at higher binding energies, so the background goes up in a step under every line. All functions take binding
 * energies that ascend.
 */

export type Ground = "shirley" | "tougaard" | "line" | "none";

export const GROUND_NAME: Record<Ground, string> = { shirley: "Shirley background", tougaard: "Tougaard background", line: "straight line", none: "none" };
/** The same as papers call it. */
export const groundTerm = (g: Ground): string => (g === "line" ? "linear background" : GROUND_NAME[g]);

/** So many readings at each end are averaged, so that the noise of one doesn't decide where the background goes. */
export const endsOf = (n: number): number => Math.min(Math.max(Math.round(n / 40), 3), 9);

export const mean = (y: ArrayLike<number>, from: number, to: number): number => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += y[i];
  return sum / (to - from);
};

/** The area from the first reading up to each one, by the trapezoidal rule. */
function running(x: Float64Array, y: ArrayLike<number>): Float64Array {
  const out = new Float64Array(x.length);
  for (let i = 1; i < x.length; i++) out[i] = out[i - 1] + ((y[i] + y[i - 1]) * (x[i] - x[i - 1])) / 2;
  return out;
}

/** The loss of energy that electrons suffer in most solids, B T/(C + T\u00b2)\u00b2 with C in eV\u00b2 (S. Tougaard, Surf. Interface Anal. 1997, 25, 137). */
const UNIVERSAL = 1643;

export interface Under {
  y: Float64Array;
  /** What it is: a straight line where a Shirley background was asked for and didn't settle. */
  way: Ground;
  /** How often the background was worked out again until it stopped changing. */
  rounds?: number;
  /** It never stopped, so a straight line takes its place. */
  open?: boolean;
  /** The spectrum is lower on the side of high binding energies, where a step can't be. */
  falls?: boolean;
}

/** The background under a stretch of a spectrum, which touches it at both ends. */
export function groundOf({ x, y }: Points, way: Ground): Under {
  const n = x.length;
  if (way === "none" || n < 3) return { y: new Float64Array(n), way: "none" };
  const k = Math.min(endsOf(n), n >> 1);
  const [low, high] = [mean(y, 0, k), mean(y, n - k, n)];
  const [a, b] = [mean(x, 0, k), mean(x, n - k, n)];
  const line = x.map((v) => low + ((high - low) * (v - a)) / (b - a));
  const falls = high < low;
  if (way === "line") return { y: line, way };
  if (way === "tougaard") {
    // the share of each loss, summed over all electrons that left with more energy
    const over = y.map((v) => v - low);
    const lost = new Float64Array(n);
    for (let i = 1; i < n; i++) {
      let sum = 0;
      for (let j = 0; j < i; j++) {
        const loss = x[i] - x[j];
        const width = (x[Math.min(j + 1, n - 1)] - x[Math.max(j - 1, 0)]) / 2;
        sum += (over[j] * loss * width) / (UNIVERSAL + loss * loss) ** 2;
      }
      lost[i] = sum;
    }
    const end = mean(lost, n - k, n);
    const scale = end > 0 ? (high - low) / end : 0;
    return { y: lost.map((v) => low + scale * v), way, ...(falls && { falls }) };
  }
  // D. A. Shirley, Phys. Rev. B 1972, 5, 4709: at each energy, the step so far goes with the area of the lines so far
  const [least, most] = falls ? [high, low] : [low, high];
  let under = line;
  for (let round = 1; round <= 100; round++) {
    const area = running(x, y.map((v, i) => v - under[i]));
    const [from, to] = [mean(area, 0, k), mean(area, n - k, n)];
    if (!(Math.abs(to - from) > 0)) break;
    // noise can bring the area so far below nothing or above the whole, but the step can't leave its two ends
    const next = area.map((v) => Math.min(Math.max(low + ((high - low) * (v - from)) / (to - from), least), most));
    let moved = 0;
    for (let i = 0; i < n; i++) moved = Math.max(moved, Math.abs(next[i] - under[i]));
    under = next;
    if (moved < 1e-6 * Math.max(Math.abs(high - low), 1e-12 * Math.abs(high))) return { y: under, way, rounds: round, ...(falls && { falls }) };
  }
  // hardly a line, so where the curve stopped is chance, and it can make a line out of noise
  return { y: line, way: "line", open: true, ...(falls && { falls }) };
}
