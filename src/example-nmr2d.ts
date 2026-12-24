import { factorsOf, type Dosy } from "./core/dosy";
import { linesOf } from "./core/multiplet";
import { frequencyOf } from "./core/nmr";
import type { Mode, Plane, PlaneFid } from "./core/plane";
import type { Spectrum } from "./core/types";
import { normal } from "./example";
import { recorded } from "./example-nmr";
import { dosyOf, planeOf } from "./readers/nmr2d";

/*
 * Two-dimensional spectra of ethyl 4-aminobenzoate as a spectrometer would record them, and a diffusion experiment on a
 * mixture with a polymer, for trying the program out.
 */

/** A shift in ppm with its lines around it in Hz. */
export interface Lines {
  ppm: number;
  lines?: { at: number; share: number }[];
  /** In Hz. */
  width?: number;
}
/** One peak of a map: its lines across and up. */
export interface Spot {
  x: Lines;
  y: Lines;
  high: number;
  /** How far the signals are turned, in radians. */
  turn?: number;
}

export interface PlaneRecording {
  points: number;
  /** All rows, of which two belong to each wait in most ways to record. */
  rows: number;
  mhz: [number, number];
  /** In Hz. */
  width: [number, number];
  /** In ppm. */
  centre: [number, number];
  mode: Mode;
  noise: number;
  seed: number;
  /** Points of each signal before it begins. */
  delay?: number;
}

/** What the receiver gets for all waits. */
export function recordedPlane(spots: Spot[], o: PlaneRecording): PlaneFid {
  const { points, rows, mhz, width, centre, mode, delay = 0 } = o;
  const [re, im] = [new Float32Array(rows * points), new Float32Array(rows * points)];
  const loud = normal(o.seed);
  for (let k = 0; k < re.length; k++) [re[k], im[k]] = [o.noise * loud(), o.noise * loud()];
  const wave = (l: Lines, way: 0 | 1, t: number): [number, number] => {
    let [a, b] = [0, 0];
    for (const { at, share } of l.lines ?? [{ at: 0, share: 1 }]) {
      const angle = 2 * Math.PI * ((l.ppm - centre[way]) * mhz[way] + at) * t;
      a += share * Math.cos(angle);
      b += share * Math.sin(angle);
    }
    const fall = Math.exp(-Math.PI * (l.width ?? (way ? 4 : 1.5)) * t);
    return [a * fall, b * fall];
  };
  const pairs = mode !== "size" && mode !== "tppi";
  for (const s of spots) {
    const [c, d] = [s.high * Math.cos(s.turn ?? 0), s.high * Math.sin(s.turn ?? 0)];
    const across = Array.from({ length: points }, (_, i) => (i < delay ? [0, 0] : wave(s.x, 0, (i - delay) / width[0]))).map(([a, b]) => [a * c - b * d, a * d + b * c]);
    for (let r = 0; r < rows; r++) {
      const t = pairs ? r >> 1 : r;
      const second = pairs && r % 2 === 1;
      let [a, b] = wave(s.y, 1, t / width[1] / (mode === "tppi" ? 2 : 1));
      if (mode === "size" || (mode === "echo" && !second)) b = -b;
      else if (mode === "tppi") {
        // each row is a quarter of a turn on from the one before
        const [p, q] = [Math.cos((Math.PI * t) / 2), Math.sin((Math.PI * t) / 2)];
        [a, b] = [a * p - b * q, 0];
      } else if (mode !== "echo") [a, b] = [(second ? b : a) * (mode === "states-tppi" && t % 2 ? -1 : 1), 0];
      for (let i = 0, k = r * points; i < points; i++, k++) {
        const [p, q] = across[i];
        re[k] += p * a - q * b;
        im[k] += p * b + q * a;
      }
    }
  }
  return { re, im, points, mode, width, centre, delay };
}

/** The lines of a peak beside the diagonal: those of one coupling point in opposite directions. */
function opposed(neighbours: number, J: number): { at: number; share: number }[] {
  const sum = new Map<number, number>();
  for (const l of linesOf([neighbours - 1], [J])) for (const way of [-1, 1]) {
    const at = Math.round((l.at + (way * J) / 2) * 1e6) / 1e6;
    sum.set(at, (sum.get(at) ?? 0) + (way * l.share) / 2);
  }
  return [...sum].map(([at, share]) => ({ at, share }));
}

const RING = 8.7;
const ETHYL = 7.1;
/** The hydrogens: beside the ester, beside the amine, and those of the ethyl group. */
const H = {
  a: { ppm: 7.86, lines: linesOf([1], [RING]) },
  b: { ppm: 6.63, lines: linesOf([1], [RING]) },
  c: { ppm: 4.31, lines: linesOf([3], [ETHYL]) },
  d: { ppm: 1.36, lines: linesOf([2], [ETHYL]) },
  amine: { ppm: 4.04, width: 14 },
  solvent: { ppm: 7.26 },
} satisfies Record<string, Lines>;
const C = (ppm: number): Lines => ({ ppm });

const MHZ = 400.13;
const CARBON = frequencyOf("13C", MHZ);
const NAME = "Ethyl 4-aminobenzoate (simulated)";

const spot = (x: Lines, y: Lines, high: number, turn = 0): Spot => ({ x, y, high, turn });

function maps(): (Omit<Plane, "how" | "mhz" | "fid"> & { spots: Spot[]; o: Omit<PlaneRecording, "mhz"> })[] {
  const [a, b] = [opposed(1, RING), opposed(3, ETHYL)];
  const methyl = opposed(2, ETHYL);
  const cross = (p: number, q: number, x: typeof a, y: typeof a, high: number) => [spot({ ppm: p, lines: x }, { ppm: q, lines: y }, high), spot({ ppm: q, lines: y }, { ppm: p, lines: x }, high)];
  /** In an HMBC spectrum every peak has a phase of its own across. */
  const far = (x: Lines, shift: number, high: number, k: number) => spot(x, C(shift), high, k * 2.4);
  const base = { solvent: "CDCl3" };
  return [
    {
      ...base, sort: "HSQC", nuclei: ["1H", "13C"], edited: true,
      spots: [spot(H.a, C(131.6), 2), spot(H.b, C(113.8), 2), spot(H.c, C(60.3), -2), spot(H.d, C(14.4), 3), spot(H.solvent, C(77.23), 0.25)],
      o: { points: 512, rows: 256, width: [4000, 165 * CARBON], centre: [4.2, 70], mode: "echo", noise: 0.18, seed: 1701 },
    },
    {
      ...base, sort: "COSY", nuclei: ["1H", "1H"],
      spots: [spot(H.a, H.a, 2), spot(H.b, H.b, 2), spot(H.c, H.c, 2), spot(H.d, H.d, 3), spot(H.amine, H.amine, 2), spot(H.solvent, H.solvent, 0.35), ...cross(H.a.ppm, H.b.ppm, a, a, 3), ...cross(H.c.ppm, H.d.ppm, b, methyl, 6)],
      o: { points: 512, rows: 256, width: [4000, 4000], centre: [4.2, 4.2], mode: "size", noise: 0.15, seed: 1702 },
    },
    {
      ...base, sort: "HMBC", nuclei: ["1H", "13C"],
      spots: [far(H.a, 150.9, 2, 1), far(H.a, 166.8, 1.4, 2), far(H.a, 131.6, 1.3, 3), far(H.b, 120.1, 2, 4), far(H.b, 113.8, 1.3, 5), far(H.c, 166.8, 1.3, 6), far(H.c, 14.4, 1.2, 7), far(H.d, 60.3, 2.4, 8)],
      o: { points: 512, rows: 256, width: [4000, 220 * CARBON], centre: [4.2, 90], mode: "echo", noise: 0.2, seed: 1703 },
    },
  ];
}

export function exampleNmr2d(): Spectrum[] {
  return [
    ...maps().map(({ spots, o, ...about }) => {
      const mhz: [number, number] = [MHZ, about.nuclei[1] === "1H" ? MHZ : CARBON];
      return planeOf({ ...about, mhz, fid: recordedPlane(spots, { ...o, mhz }) }, NAME, "Example", { simulated: true });
    }),
    exampleDosy(),
  ];
}

/** What is in the tube, with the coefficient of diffusion of each in m²/s. */
const MIXTURE: { D: number; groups: Parameters<typeof recorded>[0] }[] = [
  { D: 1.6e-9, groups: [{ at: 7.86, n: 2, by: [1], J: [RING] }, { at: 6.63, n: 2, by: [1], J: [RING] }, { at: 4.31, n: 2, by: [3], J: [ETHYL] }, { at: 4.04, n: 2, width: 14 }, { at: 1.36, n: 3, by: [2], J: [ETHYL] }] },
  { D: 2.2e-10, groups: [{ at: 3.64, n: 4, width: 2.5 }] },
  { D: 2.3e-9, groups: [{ at: 7.26, n: 0.6 }] },
];

export function exampleDosy(): Spectrum {
  const [points, width, centre, count] = [8192, 6410, 5.5, 16];
  const about: Omit<Dosy, "how" | "fid"> = {
    nucleus: "1H", mhz: MHZ, solvent: "CDCl3", temperature: 298.15,
    gradients: Array.from({ length: count }, (_, i) => 0.0096 + (0.4478 * i) / (count - 1)),
    pulse: 2e-3, wait: 0.05, gap: 2.2e-4, way: "bipolar", shape: "rectangle",
  };
  const factors = factorsOf({ ...about, how: { broaden: 0, flat: true, moved: 0 }, fid: { re: new Float32Array(), im: new Float32Array(), points, width, centre, delay: 0 } });
  const [re, im] = [new Float32Array(count * points), new Float32Array(count * points)];
  factors.forEach((b, r) => {
    const own = recorded(MIXTURE.flatMap(({ D, groups }) => groups.map((g) => ({ ...g, n: g.n * Math.exp(-D * b) }))), MHZ, { points, width, centre, line: 1.5, noise: 0.02, phase: 0.7, seed: 1710 + r });
    re.set(own.re, r * points);
    im.set(own.im, r * points);
  });
  return dosyOf({ ...about, fid: { re, im, points, width, centre, delay: 0 } }, "Ethyl 4-aminobenzoate and poly(ethylene glycol) (simulated)", "Example", { simulated: true });
}
