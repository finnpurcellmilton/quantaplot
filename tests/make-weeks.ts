// The files that go with docs/five-weeks.md: node tests/make-weeks.ts writes docs/practice-weeks.zip.
// Everything in them is simulated, as in make-practice.ts, and a test compares what the program finds with what the guide says.
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { archive, band, dyeAbsorption, dyeEmission, file, noise, range, SIMULATED, TRUTH } from "./make-practice.ts";

const HC = 1239.84198;
/** Dots made with some zinc: where they shine and begin to absorb (nm, eV), and the quantum yields of three batches in %. */
export const ZINC: [percent: number, shines: number, edge: number, yields: [number, number, number]][] = [
  [0, 620, 2.125, [19, 21, 20]],
  [20, 600, 2.24, [33, 35, 37]],
  [40, 555, 2.36, [27, 30, 30]],
];
/** One batch is cloudy. */
export const CLOUDY = "Dots Zn 20% b";
/** What is left of the light after some hours: two kinds of dots, with their rate constants per hour. */
export const FADES: [string, number][] = [["Bare", 0.06], ["Coated", 0.012]];
export const HOURS = [0, 2, 5, 10, 24, 48];
/** The quenching constant in L/mol, and the quencher in mmol/L. */
export const QUENCHED = { ksv: 150, mM: [0, 1, 2, 4, 6, 8] };
/** Absorbance for each µmol/L of a dye, in a cell of 1 cm. */
export const DYE = { slope: 0.082, uM: [0, 2, 4, 6, 8, 10] };
/** Infrared bands: place, width and height in cm⁻¹, cm⁻¹ and absorbance. */
export const LIGAND = [[3050, 420, 0.1], [2935, 50, 0.05], [2570, 36, 0.05], [1705, 34, 0.32], [1412, 34, 0.12], [1250, 60, 0.16], [935, 50, 0.07]];
export const BOUND = [[3340, 420, 0.12], [2925, 50, 0.02], [1560, 62, 0.24], [1402, 40, 0.18], [1290, 40, 0.03]];

/** Dots that absorb more and more towards the blue, from about `edge` eV on. */
const climb = (nm: number, edge: number): number => Math.log(1 + Math.exp((HC / nm - edge) / 0.07)) ** 1.5;
const lit = TRUTH.excitation;

export function weekFiles(): Record<string, string> {
  const out: Record<string, string> = {};
  let seed = 100;
  const absorbance = (path: string, name: string, shape: (nm: number) => number, a: number, cloud = 0.0015) => {
    const n = noise(++seed);
    out[path] = file(`${name} - RawData`, "Abs.", range(300, 800, 1).map((x) => [x, ((a * shape(x)) / shape(lit) + cloud * (lit / x) ** 4 + 0.0002 * n()).toFixed(4)]));
  };
  const counts = (from: number, to: number, step: number, y: (nm: number) => number): [number, string][] => {
    const n = noise(++seed);
    return range(from, to, step).map((x) => [x, (y(x) + Math.sqrt(9 + 0.4 * y(x)) * n()).toFixed(1)]);
  };
  // light out = quantum yield x light taken up / refractive index squared. All of the light, also what lies outside of the scan
  const emission = (path: string, name: string, shape: (nm: number) => number, phi: number, a: number, index: number) => {
    const all = range(400, 1000, 1).reduce((s, x) => s + shape(x) / x ** 2, 0);
    out[path] = file(`${name} - CorrectionData`, "Intensity", counts(490, 850, 1, (x) => (((3.4e7 * phi * (1 - 10 ** -a)) / index ** 2) * shape(x)) / x ** 2 / all));
  };
  for (const [percent, shines, edge, yields] of ZINC) {
    for (const [k, phi] of yields.entries()) {
      const name = `Dots Zn ${percent}% ${"abc"[k]}`;
      const a = 0.058 + 0.009 * k + 0.0003 * percent;
      absorbance(`Zinc/${name} absorption.txt`, name, (x) => climb(x, edge), a, name === CLOUDY ? 0.06 : undefined);
      emission(`Zinc/${name} emission.txt`, name, (x) => band(x, shines + k - 1, 100), phi / 100, a, TRUTH.waterIndex);
    }
  }
  absorbance("Zinc/Rhodamine 6G absorption.txt", "Rhodamine 6G", dyeAbsorption, TRUTH.dye, 0);
  emission("Zinc/Rhodamine 6G emission.txt", "Rhodamine 6G", dyeEmission, TRUTH.dyePhi, TRUTH.dye, TRUTH.ethanolIndex);
  const glow = (path: string, name: string, at: number, high: number) => (out[path] = file(`${name} - CorrectionData`, "Intensity", counts(500, 750, 2, (x) => high * band(x, at, 100))));
  for (const [kind, k] of FADES) for (const h of HOURS) glow(`Stability/${kind} ${h} h.txt`, `${kind} ${h} h`, 600, 42000 * Math.exp(-k * h));
  for (const c of QUENCHED.mM) glow(`Quenching/Dots ${c} mM.txt`, `Dots ${c} mM`, 600, 42000 / (1 + (QUENCHED.ksv * c) / 1000));
  const n = noise(203);
  out["Calibration.csv"] = [SIMULATED, "Calibration", "Concentration (uM),Absorbance", ...DYE.uM.map((c) => `${c},${(DYE.slope * c + 0.002 + 0.0025 * n()).toFixed(3)}`), ""].join("\r\n");
  for (const [name, bands] of [["Ligand", LIGAND], ["Dots with ligand", BOUND]] as const) {
    const m = noise(++seed);
    const a = (v: number) => 0.02 + bands.reduce((s, [at, wide, high]) => s + (wide > 100 ? high * Math.exp(-4 * Math.LN2 * ((v - at) / wide) ** 2) : high / (1 + 4 * ((v - at) / wide) ** 2)), 0);
    out[`Infrared/${name}.csv`] = [SIMULATED, name, "cm-1,%T", ...range(0, 1800, 1).map((i) => 4000 - 2 * i).map((v) => `${v},${(100 * 10 ** -(a(v) + 0.0004 * m())).toFixed(2)}`), ""].join("\r\n");
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const zip = archive(weekFiles(), "Five weeks");
  writeFileSync(new URL("../docs/practice-weeks.zip", import.meta.url), zip);
  console.log(`docs/practice-weeks.zip, ${zip.length} bytes`);
}
