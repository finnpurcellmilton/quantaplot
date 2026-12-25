import { cumulants, diameterOf, scattering, zetaFrom, waterPermittivity, type Sizing } from "./core/sizing";
import type { Spectrum } from "./core/types";
import { normal } from "./example";

/*
 * Particles of titanium dioxide in water, as light scattering sees them: single ones at pH 3, clumps at pH 6, and their
 * zeta potential from pH 3 to 10. They clump where the zeta potential is near zero.
 */

const WATER = { temperature: 25, viscosity: 0.89, index: 1.33, liquid: "Water", material: "Titanium dioxide" };
const OPTICS = { angle: 173, wavelength: 633 };

/** Shares of the light by the diameter of the particles, with the logarithm of the diameter spread evenly to both sides. */
function bell(classes: ArrayLike<number>, at: number, wide: number): number[] {
  const v = Array.from(classes, (d) => Math.exp(-((Math.log(d / at) / wide) ** 2) / 2));
  const all = v.reduce((a, b) => a + b, 0);
  return v.map((q) => (100 * q) / all).map((q) => (q < 0.02 ? 0 : q));
}

/** What an instrument gives for particles that scatter like this: a correlogram, its mean size and the distribution. */
export function scattered(o: { at: number; wide: number; seed: number; noise?: number; intercept?: number }): { sizes: { x: Float64Array; y: Float64Array }; correlogram: { x: Float64Array; y: Float64Array }; sizing: Sizing } {
  const { at, wide, seed, noise = 0.0012, intercept = 0.93 } = o;
  const random = normal(seed);
  const fine = Array.from({ length: 200 }, (_, i) => at * Math.exp((i / 199 - 0.5) * 8 * wide));
  const light = bell(fine, at, wide).map((v) => v / 100);
  // a ball of 1 nm diffuses d times as fast as one of d nm
  const q = scattering(WATER.index, OPTICS.wavelength, OPTICS.angle);
  const one = q * q * diameterOf(1, WATER.temperature, WATER.viscosity) * 1e-6;
  const rates = fine.map((d) => one / d);
  const x = Float64Array.from({ length: 150 }, (_, i) => 0.5 * 10 ** ((i * 6.2) / 149));
  const clean = x.map((t) => intercept * light.reduce((s, v, i) => s + v * Math.exp(-rates[i] * t), 0) ** 2);
  const fit = cumulants({ x, y: clean })!;
  const classes = Float64Array.from({ length: 70 }, (_, i) => 0.4 * 25000 ** (i / 69));
  // the program can only find the sizes a little broader than they are
  return { sizes: { x: classes, y: Float64Array.from(bell(classes, at, Math.hypot(wide, 0.14))) }, correlogram: { x, y: clean.map((v) => v + noise * random()) }, sizing: { ...WATER, ...OPTICS, mean: (one * 1e6) / fit.rate, pdi: fit.pdi } };
}

/** Counts by the zeta potential in mV. */
export function charged(zeta: number, wide: number, seed: number): { x: Float64Array; y: Float64Array } {
  const random = normal(seed);
  const x = Float64Array.from({ length: 91 }, (_, i) => -150 + (i * 300) / 90);
  return { x, y: x.map((v) => Math.max(0, Math.round(2.4e5 * Math.exp(-(((v - zeta) / wide) ** 2) / 2) * (1 + 0.02 * random())))) };
}

/** The zeta potential of titanium dioxide, which is zero at about pH 6. */
const potentialAt = (pH: number): number => 43 * Math.tanh((6.1 - pH) / 2.1);

export function exampleSizes(): Spectrum[] {
  const random = normal(21);
  const recorded = { simulated: true };
  const runs = [[3, 92, 0.33], [6, 710, 0.42]].flatMap(([pH, at, wide]) => [1, 2, 3].map((run) => ({ name: `TiO_{2} at pH ${pH}, run ${run}`, ...scattered({ at: at * (1 + 0.012 * random() * (pH === 6 ? 3 : 1)), wide: wide * (1 + 0.03 * random()), seed: 10 * pH + run }) })));
  const sizes = runs.map(({ name, sizes: { x, y }, sizing }): Spectrum => ({ name, source: "Example", kind: "psd", x, y, xUnit: "size", yUnit: "intensity", sizing, recorded, warnings: [] }));
  const curves = runs.map(({ name, correlogram: { x, y }, sizing }): Spectrum => ({ name, source: "Example", kind: "acf", x, y, xUnit: "lag", yUnit: "", sizing, recorded, warnings: [] }));
  const factor = zetaFrom(1, WATER.viscosity, waterPermittivity(WATER.temperature));
  const zetas = [3, 4, 5, 6, 7, 8, 9, 10].map((pH): Spectrum => {
    const zeta = potentialAt(pH) + 0.7 * random();
    const wide = 5.4 + 0.4 * random();
    return { name: `TiO_{2} at pH ${pH}`, source: "Example", kind: "zeta", ...charged(zeta, wide, 40 + pH), xUnit: "mV", yUnit: "counts", sizing: { ...WATER, zeta, spread: wide, mobility: zeta / factor, conductivity: 0.9, model: "Smoluchowski" }, recorded, warnings: [] };
  });
  return [...sizes, ...curves, ...zetas];
}
