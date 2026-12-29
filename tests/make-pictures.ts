import { gauss, noise, opj, type Sheet } from "./make.ts";
import { dm, dmPicture } from "./make-micrographs.ts";
import { drawn } from "./make-nmr.ts";
import { range } from "./make-practice.ts";

/* Made-up data for the pictures in docs/ (scripts/pictures.mjs) that need more than the examples on the page. Each function gives files by their names. */

const HC = 1239.84198;
/** Columns of numbers under their titles. */
const table = (...columns: [title: string, cells: number[]][]): string =>
  [columns.map(([title]) => `"${title}"`), ...columns[0][1].map((_, i) => columns.map(([, cells]) => Number(cells[i].toPrecision(5)))), []].map((row) => row.join()).join("\n");

/** What dots take up whose first band is at `first` nm and `wide` eV wide, 1 at the top of that band. */
const taken = (nm: number, first: number, wide: number): number => {
  const e = HC / nm - HC / first;
  return gauss(e, 0, wide) + 0.55 * gauss(e, 0.19, 1.5 * wide) + 0.7 * gauss(e, 0.46, 2.4 * wide) + (1.9 * Math.max(0, e - 0.12) ** 1.5) / (1 + Math.exp(-(e - 0.42) / 0.1));
};

/** Absorption of CdSe dots that grow. */
export const growing = (): Record<string, string> =>
  Object.fromEntries([[1, 502, 0.2], [3, 526, 0.198], [10, 553, 0.194], [30, 577, 0.19]].map(([minutes, first, height], k) => {
    const [x, next] = [range(350, 750, 1), noise(500 + k)];
    return [`CdSe, ${minutes} min.csv`, table(["Wavelength (nm)", x], ["Absorbance", x.map((nm) => height * taken(nm, first, 0.125) + 0.0003 * next())])];
  }));

/** Absorption of nine batches of InP dots. One is another size, one was measured over less, and a tenth file has no readings. */
export const batches = (): Record<string, string> => ({
  ...Object.fromEntries([560.1, 559.1, 560.9, 559.8, 558.6, 560.3, 540.5, 559.6, 561.1].map((first, k) => {
    const [x, next] = [range(k === 4 ? 490 : 400, 750, 1), noise(700 + k)];
    return [`InP batch ${k + 1}.csv`, table(["Wavelength (nm)", x], ["Absorbance", x.map((nm) => 0.31 * taken(nm, first, 0.16) + 0.0004 * next())])];
  })),
  "InP batch 10.csv": "Lamp not ready\n",
});

/** Emission of dots at a temperature in K: how tall it is, and how wide in eV. */
const height = (T: number): number => 8.2e4 / (1 + 8 * Math.exp(-40 / (0.08617 * T)));
const width = (T: number): number => 0.052 + 0.00018 * T;
/** Its spectra at these temperatures. It gets weaker, broader and redder the warmer the dots are. */
export const warming = (kelvin: number[]): Record<string, string> =>
  Object.fromEntries(kelvin.map((T) => {
    const [x, next] = [range(520, 760, 1), noise(T)];
    const at = 2.142 - (3.7e-4 * T ** 2) / (T + 150);
    return [`${T} K.csv`, table(["Wavelength (nm)", x], ["PL intensity", x.map((nm) => height(T) * gauss(HC / nm, at, width(T)) * (585 / nm) ** 2 + 60 * next() + 400)])];
  }));
/** The area under it from 80 to 300 K. */
export function areas(): string {
  const [next, x] = [noise(45), range(80, 300, 20)];
  return table(["Temperature (K)", x], ["PL intensity", x.map((T) => (height(T) * width(T)) / 500 + 0.1 * next())]);
}

/** Absorption of a film whose band gap of 2.3 eV is direct, so that its edge is straight in a Tauc plot. */
export function film(): string {
  const [next, x] = [noise(46), range(400, 750, 1)];
  // it doesn't begin at once
  const above = (e: number) => 0.02 * Math.log(1 + Math.exp((e - 2.3) / 0.02));
  return table(["Wavelength (nm)", x], ["Absorbance", x.map((nm) => (2.9 * Math.sqrt(above(HC / nm)) * nm) / HC + 0.0005 * next())]);
}

/** Proton spectra of a fatty acid: free, on dots, which makes its lines wide and moves them, and some of both. */
export function ligands(): string {
  const [next, x] = [noise(47), range(0, 6.2, 0.002)];
  const chain = [[5.34, 2], [2.33, 2], [2.01, 4], [1.62, 2], [1.3, 20], [0.88, 3]];
  const free = drawn(chain.map(([ppm, n]) => ({ ppm, n, by: [[2, 7]], width: 2 })), x);
  const bound = drawn(chain.map(([ppm, n]) => ({ ppm: ppm + 0.1, n, width: 38 })), x);
  const loud = (y: number[], by: number) => y.map((v) => v + by * next());
  return table(["Chemical shift (ppm)", x], ["Free ligand", loud(free, 0.008)], ["Ligand on the dots", loud(bound, 0.002)], ["Dots with free ligand", loud(bound.map((v, i) => v + 0.1 * free[i]), 0.002)]);
}

/** Where one dot without rows is, as a share of the picture from its left and from its top. */
export const plain = [0.55, 0.17];
/** A micrograph of 54 by 42 nm. Most dots show the rows of their atoms, as the one in the middle does, and every fifth lies so that it doesn't. */
export function crystals(): Uint8Array {
  const [wide, high, pixel] = [1000, 780, 0.054];
  // with this number there is room for the words, the box and the bars that the picture gets
  let last = 35083;
  const next = () => (last = (last * 16807) % 2147483647) / 2147483647;
  const dots = [{ x: 0.48 * wide, y: 0.53 * high, r: 2.35 / pixel, turn: 0.5, rows: true }, { x: plain[0] * wide, y: plain[1] * high, r: 1.8 / pixel, turn: 0, rows: false }];
  for (let k = 0; k < 4000 && dots.length < 48; k++) {
    const d = { x: next() * wide, y: next() * high, r: (1.6 + 0.8 * next()) / pixel, turn: Math.PI * next(), rows: dots.length % 5 !== 0 };
    if (dots.every((q) => Math.hypot(q.x - d.x, q.y - d.y) > q.r + d.r + 14)) dots.push(d);
  }
  const taken = new Float64Array(wide * high);
  for (const { x, y, r, turn, rows } of dots) {
    // two families of planes, 0.35 nm apart and at 70.5\u00b0
    const waves = [turn, turn + 1.23].map((a) => [Math.cos(a), Math.sin(a)].map((v) => (2 * Math.PI * pixel * v) / 0.35));
    for (let v = Math.max(0, Math.ceil(y - r)); v < Math.min(high, y + r); v++) {
      for (let u = Math.max(0, Math.ceil(x - r)); u < Math.min(wide, x + r); u++) {
        const deep = Math.sqrt(Math.max(0, 1 - ((u - x) ** 2 + (v - y) ** 2) / r ** 2));
        const atoms = rows ? waves.reduce((sum, [kx, ky]) => sum + Math.cos(kx * (u - x) + ky * (v - y)), 0) : 0;
        taken[v * wide + u] += 0.75 * deep + 0.22 * Math.min(1, 3 * deep) * atoms;
      }
    }
  }
  const film = noise(48);
  const counts = Array.from(taken, (t, i) => Math.round(2400 * Math.exp(-t) * (1 + 0.04 * Math.sin(i / wide / 90) * Math.cos((i % wide) / 130) + 0.035 * film())));
  return dm(dmPicture(wide, high, counts, pixel, "nm", { Voltage: 200000 }));
}

/** Three readings of each standard of a dye. */
export function standards(): string {
  const [next, x] = [noise(41), [0, 2, 4, 6, 8, 10].flatMap((c) => [c, c, c])];
  return table(["Concentration (\u03bcM)", x], ["Absorbance", x.map((c) => 0.0035 + 0.0413 * c + 0.0018 * next())]);
}
/** A reaction of first order. */
export function reaction(): string {
  const [next, x] = [noise(42), [0, 1, 2, 4, 6, 8, 10, 13, 16, 20, 25, 30, 40, 50]];
  return table(["Time (min)", x], ["Absorbance", x.map((t) => 0.08 + 0.84 * Math.exp(-0.0845 * t) + 0.004 * next())]);
}
/** Emission that fades with heat. */
export function fading(): string {
  const [next, x] = [noise(43), [...range(80, 300, 20), 325, 350, 375, 400]];
  return table(["Temperature (K)", x], ["PL intensity", x.map((T) => 1000 / (1 + 180 * Math.exp(-84 / (0.08617333 * T))) + 9 * next())]);
}

/** A Raman spectrum of a plastic that also shines, so that its bands stand on a hill. */
export function shining(): string {
  const [next, x] = [noise(44), range(200, 3000, 2)];
  const bands = [[621, 900, 14], [1001, 3300, 10], [1031, 1500, 13], [1602, 1750, 16]];
  return table(["Raman shift (cm-1)", x], ["Raman intensity", x.map((v) => 1000 + 8700 * gauss(v, 1500, 1800) + bands.reduce((s, [at, high, wide]) => s + high * gauss(v, at, wide), 0) + 45 * next())]);
}

/** A file of a home-made spectrometer: two tables in one, with notes over them, and nothing about what the positions are. */
export function homeMade(): string {
  const x = range(200, 1800, 10);
  const comma = (v: number) => v.toFixed(1).replace(".", ",");
  const film = (v: number, bands: number[][], period: number, start: number) => comma(12 + 5 * Math.sin((2 * Math.PI * v) / period + start) + bands.reduce((s, [at, high]) => s + high * gauss(v, at, 38), 0));
  return [
    "Home-made spectrometer", "Lamp hours: 212", "",
    "Position;Film A;Film B;Shutter",
    ...x.map((v) => `${v};${film(v, [[520, 470], [960, 150]], 130, 2)};${film(v, [[520, 225], [1350, 480]], 520, 6)};1`),
    "", "Position;Dark",
    ...x.map((v) => `${v};${film(v, [], 330, 1)}`),
    "",
  ].join("\n");
}

/** An Origin project with the emission and the absorption of dots of four sizes, as graphs and as sheets. */
export function project(): Uint8Array {
  const x = range(400, 750, 1);
  const sizes: [string, number][] = [["3.0", 520], ["3.6", 552], ["4.2", 585], ["4.9", 616]];
  const sheet = (book: string, title: string, y: (nm: number, first: number) => number): Sheet => ({
    book,
    title,
    columns: [{ name: "A", label: "Wavelength (nm)", role: "X", cells: x }, ...sizes.map(([d, first], k) => ({ name: "BCDE"[k], label: `CdSe dots, ${d} nm`, role: "Y" as const, cells: x.map((nm) => y(nm, first)) }))],
  });
  const curves = (after: number) => sizes.map((_, k) => ({ y: after + 2 + k, x: after + 1 }));
  return opj(
    [sheet("Book1", "Emission by size", (nm, first) => 9e4 * gauss(nm, first, 28)), sheet("Book2", "Absorption by size", (nm, first) => 0.2 * taken(nm, first - 14, 0.125))],
    [{ name: "Emission", yTitle: "PL intensity (counts)", curves: curves(0) }, { name: "Absorption", yTitle: "Absorbance", curves: curves(5) }],
  );
}
