/**
 * Decays of emitters whose rates are spread smoothly, instead of falling into one, two or three groups.
 *
 * Each shape has two numbers: a lifetime, and a width that is zero when every emitter is the same. The curve starts
 * at one. The spread is that of the light at time zero, so emitters count by their radiative rate
 * (van Driel and others, Phys. Rev. B 2007, 75, 035329).
 */
export type Shape = "lognormal" | "gamma" | "stretched";

export const SHAPES: readonly Shape[] = ["lognormal", "gamma", "stretched"];
export const SHAPE_NAME: Record<Shape, string> = { lognormal: "log-normal spread", gamma: "gamma spread", stretched: "stretched exponential" };

/** The two numbers as they are written, and the second one as the literature gives it. */
export const SYMBOLS: Record<Shape, { tau: string; width: string; value(width: number): number }> = {
  lognormal: { tau: "\u03c4_{m}", width: "\u03c3", value: (w) => w },
  gamma: { tau: "\u03c4", width: "r", value: (w) => w },
  stretched: { tau: "\u03c4", width: "\u03b2", value: (w) => 1 / (1 + w) },
};

/** At the least width the averages are within 0.1% of one exponential's; above the greatest a curve hardly decays at all. */
export const NARROWEST: Record<Shape, number> = { lognormal: 0.02, gamma: 0.02, stretched: 0.0005 };
export const WIDEST = 3;

/** The curve, and how it changes with ln τ and with the logarithm of the width. */
export interface SpreadCurve {
  y: Float64Array;
  slopes: [Float64Array, Float64Array];
}

/** Points across the normal distribution, close enough together for the widest spread allowed. */
const NODES = Array.from({ length: 49 }, (_, i) => (i - 24) / 4);
const WEIGHTS = NODES.map((z) => Math.exp(-z * z / 2) / (4 * Math.sqrt(2 * Math.PI)));

/**
 * `n` readings from time `from`, `step` apart. The lifetime is 1/k for the middle rate (log-normal), 1/k for the mean
 * rate (gamma), or the τ in exp(−(t/τ)^β) (stretched). The width is the standard deviation of ln k, that of k over
 * its mean, or 1/β − 1.
 */
export function spreadCurve(shape: Shape, tau: number, width: number, from: number, step: number, n: number): SpreadCurve {
  const y = new Float64Array(n);
  const [a, b] = [new Float64Array(n), new Float64Array(n)];
  if (shape === "lognormal") {
    NODES.forEach((z, j) => {
      const k = Math.exp(width * z) / tau;
      const down = Math.exp(-k * step);
      let v = WEIGHTS[j] * Math.exp(-k * from);
      for (let i = 0; i < n && v > 1e-18; i++, v *= down) {
        const slope = v * k * (from + i * step);
        y[i] += v;
        a[i] += slope;
        b[i] -= slope * width * z;
      }
    });
    return { y, slopes: [a, b] };
  }
  const [square, beta] = [width * width, 1 / (1 + width)];
  for (let i = 0; i < n; i++) {
    const x = (from + i * step) / tau;
    if (!(x > 0)) y[i] = 1;
    else if (shape === "gamma") {
      const grow = 1 + square * x;
      const log = Math.log1p(square * x) / square;
      y[i] = Math.exp(-log);
      a[i] = (y[i] * x) / grow;
      b[i] = 2 * y[i] * (log - x / grow);
    } else {
      const power = x ** beta;
      y[i] = Math.exp(-power);
      a[i] = beta * power * y[i];
      b[i] = beta * (1 - beta) * Math.log(x) * power * y[i];
    }
  }
  return { y, slopes: [a, b] };
}

/** ln Γ(x) for x above zero (Lanczos). */
export function logGamma(x: number): number {
  const c = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  const z = x - 1;
  const s = c.reduce((v, q, i) => v + q / (z + i + 1), 0.99999999999980993);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(s);
}
export const gammaOf = (x: number): number => Math.exp(logGamma(x));

/** The two average lifetimes, over all time. Infinite where the slowest emitters outweigh the rest. */
export function spreadAverages(shape: Shape, tau: number, width: number): { byAmplitude: number; byLight: number } {
  const square = width * width;
  if (shape === "lognormal") return { byAmplitude: tau * Math.exp(square / 2), byLight: tau * Math.exp(1.5 * square) };
  if (shape === "gamma") return { byAmplitude: square < 1 ? tau / (1 - square) : Infinity, byLight: square < 0.5 ? tau / (1 - 2 * square) : Infinity };
  const turns = 1 + width; // 1/β
  return { byAmplitude: tau * turns * gammaOf(turns), byLight: (tau * gammaOf(2 * turns)) / gammaOf(turns) };
}

/** Share of the area under the curve that comes after a time. */
export function after(shape: Shape, tau: number, width: number, time: number): number {
  const all = spreadAverages(shape, tau, width).byAmplitude;
  if (!Number.isFinite(all)) return 1;
  // even steps in the square root of time, because a wide spread falls steeply at first
  const n = 400;
  const root = Math.sqrt(time) / n;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) * root) ** 2;
    area += spreadCurve(shape, tau, width, t, 1, 1).y[0] * 2 * (i + 0.5) * root * root;
  }
  return Math.min(Math.max(1 - area / all, 0), 1);
}
