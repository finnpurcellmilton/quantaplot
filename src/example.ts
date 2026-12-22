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
