import { cumulants, diameterOf, scattering, sizeBelow, zetaFrom } from "../../src/core/sizing";
import { normal, random } from "../../src/example";
import { between, errors, percent, times, type Row } from "../check";

export const title = "Light scattering";
export const about = "Correlograms added up from 200 sizes, with noise. The diffusion of each size is worked out here from the constants of nature.";

export function run(): Row[] {
  const [pick, noise] = [between(random(1201)), normal(1202)];
  const [narrow, broad]: number[][] = [[], []];
  // water at 25 °C, a red laser and 173°, as in a Zetasizer
  const q = ((4 * Math.PI * 1.33) / 633e-9) * Math.sin((173 / 2) * (Math.PI / 180));
  const diffusion = (nm: number) => (1.380649e-23 * 298.15) / (3 * Math.PI * 0.89e-3 * nm * 1e-9);
  times(200, (k) => {
    const [at, wide] = [10 ** pick(1, 3), k % 2 ? pick(0.05, 0.3) : pick(0.3, 0.45)];
    const sizes = times(200, (i) => at * Math.exp((i / 199 - 0.5) * 8 * wide));
    const light = sizes.map((d) => Math.exp(-((Math.log(d / at) / wide) ** 2) / 2));
    const all = light.reduce((a, b) => a + b);
    const rates = sizes.map((d) => q * q * diffusion(d));
    // the size that belongs to the mean of the rates is what is called the Z-average
    const mean = light.reduce((s, v, i) => s + (v * rates[i]) / all, 0);
    const x = Float64Array.from({ length: 150 }, (_, i) => 0.5 * 10 ** ((i * 6.2) / 149));
    const y = x.map((t) => 0.93 * light.reduce((s, v, i) => s + (v / all) * Math.exp(-rates[i] * t * 1e-6), 0) ** 2 + 0.0012 * noise());
    const f = cumulants({ x, y })!;
    const size = diameterOf(f.rate / scattering(1.33, 633, 173) ** 2, 25, 0.89);
    (k % 2 ? narrow : broad).push(percent(size, (q * q * diffusion(1)) / mean));
  });

  /* ---- percentiles of a bell curve on a logarithmic axis, in the classes of an instrument ---- */
  const middle: number[] = [];
  const tenth: number[] = [];
  times(100, () => {
    const [at, wide] = [10 ** pick(1.3, 3), pick(0.25, 0.6)];
    const x = Float64Array.from({ length: 70 }, (_, i) => 0.4 * 25000 ** (i / 69));
    const y = x.map((d) => Math.exp(-((Math.log(d / at) / wide) ** 2) / 2));
    middle.push(percent(sizeBelow({ x, y }, 50), at));
    tenth.push(percent(sizeBelow({ x, y }, 10), at * Math.exp(-1.2815515655 * wide)));
  });

  // Smoluchowski: ζ = ημ/ε
  const zeta = times(50, () => {
    const [mobility, eta] = [pick(-5, 5), pick(0.5, 1.5)];
    return percent(zetaFrom(mobility, eta, 78.5), ((eta * 1e-3 * mobility * 1e-8) / (78.5 * 8.8541878128e-12)) * 1e3);
  });
  return [
    errors("Mean size from the decay, narrow samples", "100 samples of 10 to 1000 nm, polydispersity index below 0.1", narrow, "%", 0.3, 1.2),
    errors("The same, broader samples", "100 samples, polydispersity index 0.1 to 0.25", broad, "%", 1.5, 3),
    errors("D50", "100 distributions in 70 classes", middle, "%", 0.05, 0.15),
    errors("D10", "the same", tenth, "%", 1, 2),
    errors("Zeta potential from the mobility (Smoluchowski)", "50 mobilities and viscosities", zeta, "%", 0.00001, 0.00001),
  ];
}
