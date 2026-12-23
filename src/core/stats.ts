/* What a few points can say: Student's t for ranges, and Fisher's F for whether another number in a fit is worth having. */

/** ln Γ(x) for x > 0, by Stirling's series far enough out. */
function lnGamma(x: number): number {
  let [z, over] = [x, 0];
  while (z < 15) over += Math.log(z++);
  return (z - 0.5) * Math.log(z) - z + Math.log(2 * Math.PI) / 2 + 1 / (12 * z) - 1 / (360 * z ** 3) + 1 / (1260 * z ** 5) - over;
}

/** The regularised incomplete beta function, by its continued fraction (Lentz's way of working it out). */
export function beta(x: number, a: number, b: number): number {
  if (!(x > 0)) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - beta(1 - x, b, a);
  const least = 1e-300;
  let [c, d] = [1, 1 / Math.max(1 - ((a + b) * x) / (a + 1), least)];
  let sum = d;
  for (let m = 1; m < 500; m++) {
    for (const k of [(m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)), (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1))]) {
      d = 1 + k * d;
      c = 1 + k / c;
      d = 1 / (Math.abs(d) < least ? least : d);
      if (Math.abs(c) < least) c = least;
      sum *= d * c;
    }
    if (Math.abs(d * c - 1) < 1e-14) break;
  }
  return (Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x)) * sum) / a;
}

/** How often chance alone gives a t at least this far from zero, on either side. */
export const tChance = (t: number, dof: number): number => beta(dof / (dof + t * t), dof / 2, 0.5);

/** How often chance alone gives an F at least this large. */
export const fChance = (f: number, more: number, dof: number): number => (f > 0 ? beta(dof / (dof + more * f), dof / 2, more / 2) : 1);

const known = new Map<number, number>();

/** How many standard errors to either side hold the truth 95 times in 100. */
export function t95(dof: number): number {
  const had = known.get(dof);
  if (had !== undefined) return had;
  let [lo, hi] = [0, 1000];
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (tChance(mid, dof) > 0.05) lo = mid;
    else hi = mid;
  }
  known.set(dof, lo);
  return lo;
}
