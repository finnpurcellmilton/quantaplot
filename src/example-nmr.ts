import { linesOf } from "./core/multiplet";
import { develop, frequencyOf, startWith, steady, type Fid, type Nmr } from "./core/nmr";
import type { Spectrum } from "./core/types";
import { random } from "./example";

/* Spectra of ethyl 4-aminobenzoate (benzocaine) as a spectrometer would record them, for trying the program out. */

interface Group {
  at: number;
  /** How many nuclei, or how tall for carbon. */
  n: number;
  /** Numbers of neighbours, and their couplings in Hz. */
  by?: number[];
  J?: number[];
  /** In Hz. */
  width?: number;
}

const HYDROGENS: Group[] = [
  { at: 7.86, n: 2, by: [1], J: [8.7] },
  { at: 7.26, n: 0.35 },
  { at: 6.63, n: 2, by: [1], J: [8.7] },
  { at: 4.31, n: 2, by: [3], J: [7.1] },
  { at: 4.04, n: 2, width: 14 },
  { at: 1.56, n: 0.25, width: 2.5 },
  { at: 1.36, n: 3, by: [2], J: [7.1] },
  { at: 0, n: 0.3 },
];
const CARBONS: Group[] = [
  { at: 166.8, n: 0.4 },
  { at: 150.9, n: 0.45 },
  { at: 131.6, n: 2 },
  { at: 120.1, n: 0.4 },
  { at: 113.8, n: 2 },
  { at: 77.55, n: 1.6 },
  { at: 77.23, n: 1.6 },
  { at: 76.91, n: 1.6 },
  { at: 60.3, n: 1 },
  { at: 14.4, n: 1 },
];

/** What the receiver gets: waves that die away, each as fast as its line is wide, with noise on top. */
function recorded(groups: Group[], mhz: number, o: { points: number; width: number; centre: number; line: number; noise: number; phase: number; seed: number }): Fid {
  const next = random(o.seed);
  const normal = () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
  const re = new Float64Array(o.points);
  const im = new Float64Array(o.points);
  for (const g of groups) {
    const wide = g.width ?? o.line;
    for (const l of linesOf(g.by ?? [], g.J ?? [])) {
      const turn = (2 * Math.PI * ((g.at - o.centre) * mhz + l.at)) / o.width;
      const [c, s, fall] = [Math.cos(turn), Math.sin(turn), Math.exp((-Math.PI * wide) / o.width)];
      let [a, b] = [g.n * l.share * Math.cos(o.phase), g.n * l.share * Math.sin(o.phase)];
      for (let i = 0; i < o.points; i++) {
        re[i] += a;
        im[i] += b;
        [a, b] = [(a * c - b * s) * fall, (a * s + b * c) * fall];
      }
    }
  }
  for (let i = 0; i < o.points; i++) {
    re[i] += o.noise * normal();
    im[i] += o.noise * normal();
  }
  return { re: steady(re), im: steady(im), width: o.width, centre: o.centre, delay: 0 };
}

export function exampleNmr(): Spectrum[] {
  const carbon = frequencyOf("13C", 400.13);
  const made: [string, number, Fid][] = [
    ["1H", 400.13, recorded(HYDROGENS, 400.13, { points: 16384, width: 6410, centre: 5.5, line: 0.9, noise: 0.06, phase: 0.7, seed: 1601 })],
    ["13C", carbon, recorded(CARBONS, carbon, { points: 16384, width: 24038, centre: 95, line: 1.1, noise: 0.35, phase: -0.5, seed: 1602 })],
  ];
  return made.map(([nucleus, mhz, fid]) => {
    const nmr: Nmr = { nucleus, mhz, solvent: "CDCl3", fid, how: startWith({ nucleus, fid }) };
    return { name: "Ethyl 4-aminobenzoate (simulated)", source: "Example", kind: "nmr", ...pointsOf(nmr), xUnit: "ppm", yUnit: "", nmr, recorded: { simulated: true }, warnings: [] };
  });
}

const pointsOf = (n: Nmr) => {
  const { x, y } = develop(n);
  return { x, y };
};
