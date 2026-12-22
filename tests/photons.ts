/** Made-up photon counting data for the tests. */
import { lifetime, type Lifetime, type LifetimeInput } from "../src/core/lifetime";
import type { Kind, Spectrum } from "../src/core/types";
import { exampleDecay } from "../src/example";

/** The same "random" numbers every run. */
const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
/** Photon counts scattered about a mean. */
export function counts(mean: ArrayLike<number>, seed: number): Float64Array {
  const r = random(seed);
  return Float64Array.from(mean, (m) => {
    if (m > 60) return Math.max(0, Math.round(m + Math.sqrt(m) * Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r())));
    let [k, p] = [0, r()];
    for (const stop = Math.exp(-m); p > stop; k++) p *= r();
    return k;
  });
}
export const times = (n: number, step: number) => Float64Array.from({ length: n }, (_, i) => i * step);
/** A pulse at channel 60, and the light it causes, worked out here by adding up every channel. */
export const PULSE = Float64Array.from({ length: 700 }, (_, i) => Math.exp(-0.5 * ((i - 60) / 3) ** 2));
export function light(parts: [tau: number, height: number][], step: number, move = 0): Float64Array {
  return PULSE.map((_, i) => {
    let s = 0;
    for (let j = 0; j <= i; j++) {
      const p = Math.exp(-0.5 * ((j - move - 60) / 3) ** 2) * (j === i || j === 0 ? 0.5 : 1);
      for (const [tau, h] of parts) s += p * h * Math.exp((-(i - j) * step) / tau);
    }
    return s;
  });
}
export const trace = (name: string, y: Float64Array, step: number, kind: Kind = "decay"): Spectrum => ({ name, source: name, kind, x: times(y.length, step), y, xUnit: "ns", yUnit: "counts", warnings: [] });
export const input = (decay: Spectrum, more: Partial<LifetimeInput> = {}): LifetimeInput => ({ decay, background: "free", ...more });
export const solved = (o: LifetimeInput): Lifetime => {
  const r = lifetime(o);
  if (typeof r === "string") throw new Error(r);
  return r;
};
export const [DECAY, PROMPT] = exampleDecay();
