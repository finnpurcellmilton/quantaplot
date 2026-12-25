import { impedanceAt, type Circuit, type Values } from "./core/impedance";
import type { Spectrum } from "./core/types";
import { impedanceSpectrum } from "./readers/impedance";

/*
 * Impedance spectra of an electrode of 0.0707 cm\u00b2 in a solution with 5 mM each of ferrocyanide and ferricyanide: as it is,
 * under a film that slows the transfer of electrons, and under one that is still changing while it is measured.
 */

const CELL: Circuit = { layout: "one", cpe: true, diffusion: "deep", cable: false };
/** Warburg\u2019s coefficient for 5 mM of both forms with D = 7 \u00d7 10\u207b\u2076 cm\u00b2/s at 0.0707 cm\u00b2 and 25 \u00b0C. */
const SIGMA = 402.7;

export function exampleImpedance(): Spectrum[] {
  let seed = 23;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const gauss = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
  /** Eight readings for each power of ten, from 100 kHz to 0.1 Hz. */
  const f = Array.from({ length: 49 }, (_, i) => Number((10 ** (5 - i / 8)).toPrecision(5)));
  const make = (name: string, v: Values, growing = 0): Spectrum => {
    let time = 0;
    const z = f.map((q) => {
      // each reading takes about three waves
      time += 3 / q;
      const [re, im] = impedanceAt(CELL, { ...v, R1: v.R1! * (1 + growing * (1 - Math.exp(-time / 60))) }, q);
      const noise = 0.003 * Math.hypot(re, im);
      return [re + noise * gauss(), im + noise * gauss()];
    });
    return impedanceSpectrum({ name, f, re: z.map((q) => q[0]), im: z.map((q) => -q[1]) }, "Impedance example", { area: "0.0707 cm\u00b2", simulated: true });
  };
  return [
    make("Bare electrode", { R0: 52, R1: 185, Q1: 6.1e-6, n1: 0.91, s: SIGMA }),
    make("With a film", { R0: 54, R1: 820, Q1: 3.4e-6, n1: 0.93, s: SIGMA }),
    make("Changing film", { R0: 53, R1: 1350, Q1: 3.1e-6, n1: 0.93, s: SIGMA }, 0.45),
  ];
}
