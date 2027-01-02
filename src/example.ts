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
  const common = { x, xUnit: "nm" as const, source: "Example", recorded: { simulated: true }, warnings: [] };
  return [
    { ...common, name: "Absorption (simulated)", kind: "absorption", y: absorbance, yUnit: "" },
    { ...common, name: "Emission (simulated)", kind: "emission", y: emission, yUnit: "" },
  ];
}

/**
 * Made-up scans of an integrating sphere, excited at 405 nm: with toluene, and with a sample in toluene beside the beam
 * and in it. The beam loses 38% of its photons in the sample, the scattered light another 9%, and the sample sends out 71%.
 */
export const SPHERE = { phi: 0.71, beam: 0.38, scattered: 0.09 };
export function exampleSphere(): Spectrum[] {
  const next = random(405);
  const normal = () => next() + next() + next() + next() + next() + next() - 3;
  const x = Float64Array.from({ length: 1141 }, (_, i) => 380 + 0.25 * i);
  const shape = (at: number, fwhm: number) => {
    const y = x.map((nm) => Math.exp(-4 * Math.LN2 * ((nm - at) / fwhm) ** 2));
    const sum = y.reduce((s, v) => s + v, 0);
    return y.map((v) => v / sum);
  };
  const [laser, glow] = [shape(405, 2.6), shape(588, 30)];
  const { phi, beam, scattered } = SPHERE;
  const states: [string, number, number][] = [
    ["Sphere with toluene (simulated)", 1, 0],
    ["Sample beside the beam (simulated)", 1 - scattered, phi * scattered],
    ["Sample in the beam (simulated)", (1 - beam) * (1 - scattered), phi * (beam + (1 - beam) * scattered)],
  ];
  return states.map(([name, line, band]) => {
    const y = laser.map((v, i) => {
      const counts = 2e7 * (line * v + band * glow[i]) + 40;
      return Math.round(counts + Math.sqrt(counts) * normal() * 1.41);
    });
    return { name, source: "Sphere example", kind: "emission", x, y, xUnit: "nm", yUnit: "counts", recorded: { simulated: true }, warnings: [], hidden: true };
  });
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
  const common = { x, xUnit: "nm" as const, source: "Example", recorded: { simulated: true }, warnings: [], yUnit: "", hidden: true };
  return [
    { ...common, name: "Sample, dilute: absorption (simulated)", kind: "absorption", y: dots },
    { ...common, name: "Sample, dilute: emission (simulated)", kind: "emission", ...emission((nm) => band(nm, 2.11, 0.105), 0.62, 0.07, 1.4969) },
    { ...common, name: "Rhodamine 6G: absorption (simulated)", kind: "absorption", y: ref },
    { ...common, name: "Rhodamine 6G: emission (simulated)", kind: "emission", ...emission((nm) => band(nm, 2.24, 0.12) + 0.3 * band(nm, 2.08, 0.18), 0.95, 0.06, 1.3614) },
  ];
}

/** Repeatable random numbers, so that the example is the same every time. */
export function random(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}

/** Repeatable noise around 0 with a spread of 1. */
export function normal(seed: number): () => number {
  const next = random(seed);
  return () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
}

/** A made-up photon-counting decay of quantum dots, with lifetimes of 6 and 24 ns, and the instrument response. */
export function exampleDecay(): Spectrum[] {
  const step = 0.11;
  const n = 2000;
  const next = random(20261222);
  const normal = () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
  const count = (mean: number) => {
    if (mean > 50) return Math.max(0, Math.round(mean + Math.sqrt(mean) * normal()));
    let [k, p] = [0, next()];
    for (const stop = Math.exp(-mean); p > stop; k++) p *= next();
    return k;
  };
  const pulse = Float64Array.from({ length: n }, (_, i) => Math.exp(-0.5 * ((i - 150) / 4) ** 2) + (i > 150 ? 0.02 * Math.exp(-(i - 150) / 12) : 0));
  const light = new Float64Array(n);
  for (const [tau, height] of [[6, 0.45], [24, 0.55]]) {
    const keep = Math.exp(-step / tau);
    let v = 0;
    for (let i = 0; i < n; i++) {
      v = keep * (v + (i ? pulse[i - 1] / 2 : 0)) + pulse[i] / 2;
      light[i] += height * v;
    }
  }
  const top = light.reduce((a, b) => Math.max(a, b));
  const x = Float64Array.from({ length: n }, (_, i) => i * step);
  const common = { x, xUnit: "ns" as const, yUnit: "counts", source: "Example", recorded: { simulated: true }, warnings: [] };
  return [
    { ...common, name: "Decay (simulated)", kind: "decay", y: light.map((v) => count((15000 * v) / top + 4)) },
    { ...common, name: "Instrument response (simulated)", kind: "irf", hidden: true, y: pulse.map((v) => count(15000 * v + 1)) },
  ];
}

/**
 * Made-up infrared spectra of a fatty acid, free and bound to the surface of particles. Once it is bound, the C=O band near
 * 1708 cm⁻¹ gives way to the two carboxylate bands.
 */
export function exampleInfrared(): Spectrum[] {
  const next = random(1708);
  const x = Float64Array.from({ length: 1801 }, (_, i) => 400 + 2 * i);
  const chain: [at: number, width: number, height: number][] = [[3006, 16, 0.05], [2955, 18, 0.1], [2922, 26, 0.42], [2853, 18, 0.29], [1464, 14, 0.12], [1378, 10, 0.03], [722, 12, 0.07]];
  const free: typeof chain = [...chain, [3000, 620, 0.1], [2670, 160, 0.03], [1708, 24, 0.46], [1412, 22, 0.1], [1284, 40, 0.16], [1246, 24, 0.06], [937, 46, 0.11]];
  const bound: typeof chain = [...chain, [3390, 330, 0.05], [1546, 58, 0.31], [1438, 34, 0.17], [1110, 60, 0.04]];
  const light = (bands: typeof chain, slope: number) =>
    x.map((v) => {
      // bands of liquids are close to Lorentzian; the baseline rises to low wavenumber, as it does with ATR
      const a = bands.reduce((s, [at, width, height]) => s + height / (1 + (2 * (v - at) / width) ** 2), 0.012 + slope * ((4000 - v) / 3600) ** 2);
      return 100 * 10 ** -a + 0.16 * (next() + next() + next() - 1.5);
    });
  const common = { x, xUnit: "cm-1" as const, yUnit: "%", kind: "transmittance" as const, source: "Infrared example", recorded: { simulated: true }, warnings: [] };
  return [
    { ...common, name: "Free ligand (simulated)", y: light(free, 0.05) },
    { ...common, name: "On the particles (simulated)", y: light(bound, 0.09) },
  ];
}

/** Made-up CD of chiral quantum dots, with the detector voltage and absorbance recorded beside it. */
export function exampleCd(): Spectrum[] {
  const next = random(4711);
  const x = Float64Array.from({ length: 351 }, (_, i) => 350 + i);
  const band = (nm: number, at: number, fwhm: number) => Math.exp(-4 * Math.LN2 * ((HC_EV_NM / nm - at) / fwhm) ** 2);
  const [abs] = example();
  const absorbance = x.map((_, i) => abs.y[i] * 1.6);
  // each band splits into two of opposite sign, as in dots with chiral ligands
  const cd = x.map((nm) => 7 * (band(nm, 2.17, 0.11) - band(nm, 2.26, 0.12)) + 5 * (band(nm, 2.5, 0.22) - band(nm, 2.75, 0.26)) + 0.12 * (next() + next() + next() - 1.5));
  const common = { x, xUnit: "nm" as const, source: "CD example", recorded: { simulated: true }, warnings: [] };
  return [
    { ...common, name: "CD (simulated)", kind: "cd", y: cd, yUnit: "mdeg" },
    { ...common, name: "Detector voltage (simulated)", kind: "ht", y: x.map((nm, i) => 290 + 95 * absorbance[i] + 0.0012 * (nm - 480) ** 2), yUnit: "V", hidden: true },
    { ...common, name: "Absorbance of the CD sample (simulated)", kind: "absorption", y: absorbance, yUnit: "", hidden: true },
  ];
}

/** Made-up emission of quantum dots with more and more of a quencher, for a Stern–Volmer constant of 300 M⁻¹. */
export function exampleSeries(): Spectrum[] {
  const next = random(1912);
  const x = Float64Array.from({ length: 251 }, (_, i) => 500 + i);
  const band = (nm: number) => Math.exp(-4 * Math.LN2 * ((HC_EV_NM / nm - 2.11) / 0.105) ** 2) * (588 / nm) ** 2;
  return [0, 0.5, 1, 2, 3, 5, 7.5, 10].map((c) => {
    // every sample is made up by hand, so its amount is off by a percent or two
    const height = (8.4e5 / (1 + 0.3 * c)) * (1 + 0.012 * (next() + next() + next() - 1.5));
    const y = x.map((nm) => height * band(nm) + 900 + 60 * (next() + next() + next() - 1.5));
    return { name: `Dye, ${c} mM quencher (simulated)`, source: "Series example", kind: "emission", x, y, xUnit: "nm", yUnit: "", recorded: { simulated: true }, warnings: [] };
  });
}

/** Made-up absorption of CdSe dots with their first peak at 550 nm: 3.19 nm across and 3 \u03bcM, going by the curve of Jasieniak and co-workers. */
export function exampleDots(): Spectrum[] {
  const next = random(550);
  const x = Float64Array.from({ length: 401 }, (_, i) => 350 + i);
  const [at, a] = [HC_EV_NM / 550, 0.5718];
  const band = (e: number, more: number, fwhm: number) => Math.exp(-4 * Math.LN2 * ((e - at - more) / fwhm) ** 2);
  const shape = (e: number) => band(e, 0, 0.125) + 0.55 * band(e, 0.19, 0.19) + 0.7 * band(e, 0.46, 0.3) + (1.9 * Math.max(0, e - at - 0.12) ** 1.5) / (1 + Math.exp(-(e - at - 0.42) / 0.1));
  const y = x.map((nm) => (a * shape(HC_EV_NM / nm)) / shape(at) + 0.0006 * (next() + next() + next() - 1.5));
  return [{ name: "CdSe dots (simulated)", source: "Dot size example", kind: "absorption", x, y, xUnit: "nm", yUnit: "", recorded: { simulated: true }, warnings: [] }];
}

/** Made-up emission of green quantum dots, and the absorption of a dye that takes their energy over. */
export function exampleTransfer(): Spectrum[] {
  const x = Float64Array.from({ length: 301 }, (_, i) => 400 + i);
  const band = (nm: number, at: number, fwhm: number) => Math.exp(-4 * Math.LN2 * ((HC_EV_NM / nm - at) / fwhm) ** 2);
  const common = { x, xUnit: "nm" as const, source: "Energy transfer example", recorded: { simulated: true }, warnings: [], yUnit: "" };
  return [
    { ...common, name: "Donor dots (simulated)", kind: "emission", y: x.map((nm) => 6e5 * band(nm, 2.34, 0.13) * (530 / nm) ** 2) },
    { ...common, name: "Acceptor dye (simulated)", kind: "absorption", y: x.map((nm) => 0.42 * band(nm, 2.2, 0.15) + 0.16 * band(nm, 2.37, 0.2) + 0.02 * band(nm, 2.7, 0.4)) },
  ];
}

/**
 * Made-up emission of orange quantum dots mixed with a blue dye, for excitation from 320 to 560 nm. The dots take up
 * more light the shorter its wavelength, and the dye most at 365 nm. Light is scattered at the excitation wavelength
 * and, in the second order of the grating, at twice that.
 */
export function exampleScan(): Spectrum[] {
  const next = random(365);
  const x = Float64Array.from({ length: 201 }, (_, i) => 320 + 2 * i);
  const [abs] = example();
  const band = (nm: number, at: number, fwhm: number) => Math.exp(-4 * Math.LN2 * ((HC_EV_NM / nm - at) / fwhm) ** 2);
  const line = (nm: number, at: number, fwhm: number) => Math.exp(-4 * Math.LN2 * ((nm - at) / fwhm) ** 2);
  const taken = (nm: number) => (nm >= 350 ? abs.y[nm - 350] : abs.y[0] * (1 + 0.012 * (350 - nm)));
  return Array.from({ length: 25 }, (_, k) => 320 + 10 * k).map((ex) => {
    const y = x.map((nm) => {
      const dots = 7.5e5 * taken(ex) * band(nm, 2.11, 0.105) * (588 / nm) ** 2;
      const dye = 5.2e5 * band(ex, 3.397, 0.42) * band(nm, 2.8, 0.36) * (443 / nm) ** 2;
      const light = dots + dye + 9e5 * line(nm, ex, 7) + 1.6e5 * line(nm, 2 * ex, 8) + 700;
      return Math.max(0, light + 2.2 * Math.sqrt(light) * (next() + next() + next() - 1.5));
    });
    return { name: `Dots and dye (simulated), excited at ${ex} nm`, source: "Scan example", kind: "emission", x, y, xUnit: "nm", yUnit: "", fixed: ex, scan: "Dots and a blue dye (simulated)", recorded: { simulated: true }, warnings: [] };
  });
}

/** Made-up HPLC runs of three substances from tea: standards of five strengths, and a tea with 41.7 mg/L of caffeine. */
export function exampleRuns(): Spectrum[] {
  const next = random(1903);
  const step = 0.2 / 60;
  const x = Float64Array.from({ length: 2251 }, (_, i) => i * step);
  /** Area in mAU\u00b7s for each mg/L, retention time in min, plates and tailing. */
  const made = { theobromine: [58, 2.86, 6400, 0.018], theophylline: [54, 3.62, 7100, 0.02], caffeine: [49, 5.38, 8300, 0.026], gallic: [21, 1.98, 5200, 0.02], catechin: [9, 4.41, 7000, 0.024] } as const;
  const run = (name: string, amounts: Partial<Record<keyof typeof made, number>>): Spectrum => {
    const y = x.map((t) => 1.2 + 0.08 * t + 0.02 * (next() + next() + next() - 1.5));
    const late = 1 + 0.004 * (next() - 0.5);
    // not every injection is of the same size
    const size = 1 + 0.012 * (next() + next() + next() - 1.5);
    const put = (area: number, at: number, plates: number, tail: number) => {
      const sigma = at / Math.sqrt(plates);
      const keep = Math.exp(-step / tail);
      let held = 0;
      for (let i = 0; i < x.length; i++) {
        held = keep * held + (1 - keep) * (area / (60 * sigma * Math.sqrt(2 * Math.PI))) * Math.exp(-(((x[i] - at * late) / sigma) ** 2) / 2);
        y[i] += held;
      }
    };
    // what isn't held back comes out first
    put(16, 1.31, 3000, 0.02);
    for (const [k, amount] of Object.entries(amounts)) {
      const [area, at, plates, tail] = made[k as keyof typeof made];
      put(area * amount * size, at, plates, tail);
    }
    return { name: `${name} (simulated)`, source: "HPLC example", kind: "chrom", x, y, xUnit: "min", yUnit: "mAU", channel: "273 nm", recorded: { simulated: true, separation: "HPLC", detector: "UV at 273 nm" }, warnings: [] };
  };
  return [...[10, 25, 50, 75, 100].map((c) => run(`${c} mg/L`, { theobromine: c, theophylline: c, caffeine: c })), run("Tea", { theobromine: 3.4, caffeine: 41.7, gallic: 18, catechin: 26 })];
}
