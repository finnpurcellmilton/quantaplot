import type { Spectrum } from "./core/types";
import { HC_EV_NM } from "./core/units";

/** Made-up spectra shaped like a green-to-orange quantum dot, so the program can be tried without a file. */
export function example(): Spectrum[] {
  const x = Float64Array.from({ length: 451 }, (_, i) => 350 + i);
  const band = (e: number, at: number, fwhm: number) => Math.exp(-4 * Math.LN2 * ((e - at) / fwhm) ** 2);
  const absorbance = x.map((nm) => {
    const e = HC_EV_NM / nm;
    const rise = 1 / (1 + Math.exp(-(e - 2.72) / 0.13));
    return 0.24 * band(e, 2.2, 0.13) + 0.13 * band(e, 2.4, 0.2) + 0.17 * band(e, 2.66, 0.28) + 0.7 * rise * Math.max(0, e - 2.1) ** 1.4 + 0.002;
  });
  // the band is Gaussian in energy; dividing by λ² gives counts per nm, as an instrument records
  const emission = x.map((nm) => (8.4e5 * 588 ** 2 * band(HC_EV_NM / nm, 2.11, 0.105)) / nm ** 2 + 900);
  const common = { x, xUnit: "nm" as const, source: "Example", warnings: [] };
  return [
    { ...common, name: "Absorption (simulated)", kind: "absorption", y: absorbance, yUnit: "" },
    { ...common, name: "Emission (simulated)", kind: "emission", y: emission, yUnit: "" },
  ];
}

/**
 * A made-up quantum yield measurement: quantum dots in toluene against rhodamine 6G in ethanol, both
 * excited at 480 nm. The emission is scaled so that the dots come out at 62%.
 */
export function exampleYield(): Spectrum[] {
  const x = Float64Array.from({ length: 451 }, (_, i) => 350 + i);
  const [abs] = example();
  const band = (nm: number, at: number, fwhm: number) => Math.exp(-4 * Math.LN2 * ((HC_EV_NM / nm - at) / fwhm) ** 2);
  const dye = (nm: number) => band(nm, 2.34, 0.13) + 0.42 * band(nm, 2.5, 0.2);
  const at480 = abs.y[130];
  const scale = (y: Float64Array, by: number) => y.map((v) => v * by);
  const dots = scale(abs.y, 0.07 / at480);
  const ref = Float64Array.from(x, (nm) => (0.06 * dye(nm)) / dye(480));
  // recorded from a little above the excitation, as it should be
  const above = x.subarray(145);
  // photons out = quantum yield × light absorbed ÷ refractive index squared
  const emission = (shape: (nm: number) => number, phi: number, a: number, n: number) => {
    const y = Float64Array.from(above, (nm) => shape(nm) / nm ** 2);
    const sum = y.reduce((s, v) => s + v, 0);
    return { x: above, y: scale(y, (4e8 * phi * (1 - 10 ** -a)) / n ** 2 / sum) };
  };
  const common = { x, xUnit: "nm" as const, source: "Example", warnings: [], yUnit: "", hidden: true };
  return [
    { ...common, name: "Dots, dilute: absorption (simulated)", kind: "absorption", y: dots },
    { ...common, name: "Dots, dilute: emission (simulated)", kind: "emission", ...emission((nm) => band(nm, 2.11, 0.105), 0.62, 0.07, 1.4969) },
    { ...common, name: "Rhodamine 6G: absorption (simulated)", kind: "absorption", y: ref },
    { ...common, name: "Rhodamine 6G: emission (simulated)", kind: "emission", ...emission((nm) => band(nm, 2.24, 0.12) + 0.3 * band(nm, 2.08, 0.18), 0.95, 0.06, 1.3614) },
  ];
}
