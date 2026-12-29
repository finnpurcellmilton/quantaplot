/*
 * Where solvents and common impurities show in NMR spectra, in ppm.
 *
 * H. E. Gottlieb, V. Kotlyar, A. Nudelman, J. Org. Chem. 1997, 62, 7512 and G. R. Fulmer et al., Organometallics 2010,
 * 29, 2176, whose corrections are used where the two differ. For 2-propanol and tert-butyl alcohol in CD3OD the values
 * are those that were measured again by N. R. Babij et al., Org. Process Res. Dev. 2016, 20, 661.
 */

/** Solvents in the order of the lists below. */
export const SEVEN = ["CDCl3", "acetone-d6", "DMSO-d6", "C6D6", "CD3CN", "CD3OD", "D2O"] as const;

export interface SolventPeak {
  at: number;
  /** As in "quint". */
  shape: string;
  /** The coupling with deuterium in a 13C spectrum, in Hz. */
  J?: number;
}

export interface Solvent {
  /** For text, with subscripts. */
  text: string;
  /** What gives the peak in a 1H spectrum. */
  residual: string;
  H: SolventPeak[];
  C: SolventPeak[];
  /** Water dissolved in it. */
  water: number;
  /** Names that spectrometers and people use for it, in small letters without spaces. */
  names: string[];
}

export const SOLVENT: Record<string, Solvent> = {
  CDCl3: { text: "CDCl_{3}", residual: "CHCl_{3}", H: [{ at: 7.26, shape: "s" }], C: [{ at: 77.16, shape: "t", J: 32 }], water: 1.56, names: ["cdcl3", "chloroform-d", "chloroform", "chcl3", "cdcl3_spe"] },
  "acetone-d6": { text: "acetone-d_{6}", residual: "acetone-d_{5}", H: [{ at: 2.05, shape: "quint" }], C: [{ at: 29.84, shape: "sept", J: 19.4 }, { at: 206.26, shape: "s" }], water: 2.84, names: ["acetone", "acetone-d6", "(cd3)2co", "cd3cocd3"] },
  "DMSO-d6": { text: "DMSO-d_{6}", residual: "DMSO-d_{5}", H: [{ at: 2.5, shape: "quint" }], C: [{ at: 39.52, shape: "sept", J: 21 }], water: 3.33, names: ["dmso", "dmso-d6", "(cd3)2so", "dmso_spe"] },
  C6D6: { text: "C_{6}D_{6}", residual: "C_{6}D_{5}H", H: [{ at: 7.16, shape: "s" }], C: [{ at: 128.06, shape: "t", J: 24.3 }], water: 0.4, names: ["c6d6", "benzene", "benzene-d6"] },
  CD3CN: { text: "CD_{3}CN", residual: "CD_{2}HCN", H: [{ at: 1.94, shape: "quint" }], C: [{ at: 1.32, shape: "sept", J: 20.6 }, { at: 118.26, shape: "s" }], water: 2.13, names: ["cd3cn", "acetonitrile", "acetonitrile-d3", "acetic-nitrile"] },
  CD3OD: { text: "CD_{3}OD", residual: "CD_{2}HOD", H: [{ at: 3.31, shape: "quint" }], C: [{ at: 49, shape: "sept", J: 21.4 }], water: 4.87, names: ["cd3od", "meod", "methanol", "methanol-d4", "cd3od_spe", "meoh-d4"] },
  D2O: { text: "D_{2}O", residual: "HOD", H: [{ at: 4.79, shape: "s" }], C: [], water: 4.79, names: ["d2o", "deuteriumoxide", "deuterium-oxide", "d2o_salt"] },
  "H2O/D2O": { text: "H_{2}O/D_{2}O (9:1)", residual: "H_{2}O", H: [{ at: 4.79, shape: "s" }], C: [], water: 4.79, names: ["h2o+d2o", "h2o/d2o", "d2o/h2o", "d2o+h2o", "h2o:d2o", "h2o-d2o", "h2o", "water", "h2o+d2o_salt"] },
  CD2Cl2: { text: "CD_{2}Cl_{2}", residual: "CDHCl_{2}", H: [{ at: 5.32, shape: "t" }], C: [{ at: 53.84, shape: "quint", J: 27.2 }], water: 1.52, names: ["cd2cl2", "dichloromethane", "methylene-chloride-d2", "dichloromethane-d2", "dcm"] },
  "toluene-d8": { text: "toluene-d_{8}", residual: "toluene-d_{7}", H: [{ at: 2.08, shape: "quint" }, { at: 6.97, shape: "quint" }, { at: 7.01, shape: "s" }, { at: 7.09, shape: "m" }], C: [{ at: 20.43, shape: "sept", J: 19.2 }, { at: 125.13, shape: "t", J: 24 }, { at: 127.96, shape: "t", J: 24 }, { at: 128.87, shape: "t", J: 24 }, { at: 137.48, shape: "s" }], water: 0.43, names: ["tol", "toluene", "toluene-d8", "c7d8"] },
  "THF-d8": { text: "THF-d_{8}", residual: "THF-d_{7}", H: [{ at: 1.72, shape: "m" }, { at: 3.58, shape: "m" }], C: [{ at: 25.31, shape: "quint", J: 20.2 }, { at: 67.21, shape: "quint", J: 22.2 }], water: 2.46, names: ["thf", "thf-d8", "c4d8o", "tetrahydrofuran"] },
  "DMF-d7": { text: "DMF-d_{7}", residual: "DMF-d_{6}", H: [{ at: 2.75, shape: "quint" }, { at: 2.92, shape: "quint" }, { at: 8.03, shape: "s" }], C: [{ at: 29.76, shape: "sept", J: 21 }, { at: 34.89, shape: "sept", J: 21 }, { at: 163.15, shape: "t", J: 29.5 }], water: 3.5, names: ["dmf", "dmf-d7"] },
};

/** Water isn't dissolved in it, but is the solvent. */
export const isWater = (solvent: string | undefined): boolean => solvent === "D2O" || solvent === "H2O/D2O";

/**
 * Where water is in D2O, in ppm from DSS, at a temperature in \u00b0C: equation 1 of Gottlieb and others, who measured it from
 * 2 to 97 \u00b0C. The 4.79 ppm of the tables hold for 23 \u00b0C.
 */
export const waterAt = (celsius: number): number => 5.06 - 0.0122 * celsius + 2.11e-5 * celsius ** 2;

/** The solvent that a file or a person means by this name, or undefined. */
export function solventNamed(name: string | undefined): string | undefined {
  const said = (name ?? "").toLowerCase().replace(/[{}]/g, "").replace(/₂/g, "2").replace(/₃/g, "3").replace(/₆/g, "6");
  const exact = (s: string): string | undefined => {
    const plain = s.replace(/\s+/g, "");
    const bare = plain.replace(/_/g, "");
    return bare ? Object.keys(SOLVENT).find((k) => k.toLowerCase() === bare || SOLVENT[k].names.some((n) => n === plain || n.replace(/_/g, "") === bare)) : undefined;
  };
  const whole = exact(said);
  if (whole) return whole;
  // "CDCl3 + 0.03% TMS", "Chloroform-d 90vol%" and "90% H2O, 10% D2O": what the amounts are, and what else is in there
  const parts = said.replace(/\b\d+([.,]\d+)?\s*(vol|wt|v\/v|w\/w)?\.?\s*%(\s*\(?(v\/v|w\/w|vol|wt)\b\)?)?|\(\s*\d+\s*:\s*\d+\s*\)/g, ",").split(/[+/,;&]/);
  const found = [...new Set(parts.flatMap((p) => exact(p) ?? p.split(/\s+/).flatMap((w) => exact(w) ?? [])))];
  if (found.length === 2 && found.includes("H2O/D2O") && found.includes("D2O")) return "H2O/D2O";
  return found.length === 1 ? found[0] : undefined;
}

/** One of the peaks of something that is often in a sample by accident. */
export interface Trace1H {
  /** Which atoms, as in "CH_{3}". Peaks of OH and water move about, so they prove nothing. */
  of: string;
  shape: string;
  /** In the solvents of `SEVEN`; null where it wasn't measured. */
  at: (number | null)[];
  loose?: boolean;
}

export interface Impurity {
  name: string;
  H: Trace1H[];
  C?: Trace1H[];
}

const h = (of: string, shape: string, ...at: (number | null)[]): Trace1H => ({ of, shape, at });
const oh = (...at: (number | null)[]): Trace1H => ({ of: "OH", shape: "s", at, loose: true });
const c = (of: string, ...at: (number | null)[]): Trace1H => ({ of, shape: "s", at });

export const IMPURITIES: Impurity[] = [
  { name: "acetic acid", H: [h("CH_{3}", "s", 2.1, 1.96, 1.91, 1.52, 1.96, 1.99, 2.08)] },
  { name: "acetone", H: [h("CH_{3}", "s", 2.17, 2.09, 2.09, 1.55, 2.08, 2.15, 2.22)], C: [c("CO", 207.07, 205.87, 206.31, 204.43, 207.43, 209.67, 215.94), c("CH_{3}", 30.92, 30.6, 30.56, 30.14, 30.91, 30.67, 30.89)] },
  { name: "acetonitrile", H: [h("CH_{3}", "s", 2.1, 2.05, 2.07, 0.58, 1.96, 2.03, 2.06)], C: [c("CN", 116.43, 117.6, 117.91, 116.02, 118.26, 118.06, 119.68), c("CH_{3}", 1.89, 1.12, 1.03, 0.2, 1.79, 0.85, 1.47)] },
  { name: "benzene", H: [h("CH", "s", 7.36, 7.36, 7.37, 7.15, 7.37, 7.33, null)] },
  { name: "tert-butyl alcohol", H: [h("CH_{3}", "s", 1.28, 1.18, 1.11, 1.05, 1.16, 1.22, 1.24)] },
  { name: "chloroform", H: [h("CH", "s", 7.26, 8.02, 8.32, 6.15, 7.58, 7.9, null)], C: [c("CH", 77.36, 79.19, 79.16, 77.79, 79.17, 79.44, null)] },
  { name: "cyclohexane", H: [h("CH_{2}", "s", 1.43, 1.43, 1.4, 1.4, 1.44, 1.45, null)] },
  { name: "1,2-dichloroethane", H: [h("CH_{2}", "s", 3.73, 3.87, 3.9, 2.9, 3.81, 3.78, null)] },
  { name: "dichloromethane", H: [h("CH_{2}", "s", 5.3, 5.63, 5.76, 4.27, 5.44, 5.49, null)], C: [c("CH_{2}", 53.52, 54.95, 54.84, 53.46, 55.32, 54.78, null)] },
  { name: "diethyl ether", H: [h("CH_{3}", "t", 1.21, 1.11, 1.09, 1.11, 1.12, 1.18, 1.17), h("CH_{2}", "q", 3.48, 3.41, 3.38, 3.26, 3.42, 3.49, 3.56)], C: [c("CH_{3}", 15.2, 15.78, 15.12, 15.46, 15.63, 15.46, 14.77), c("CH_{2}", 65.91, 66.12, null, 65.94, 66.32, 66.88, 66.42)] },
  { name: "1,4-dioxane", H: [h("CH_{2}", "s", 3.71, 3.59, 3.57, 3.35, 3.6, 3.66, 3.75)] },
  { name: "DMF", H: [h("CHO", "s", 8.02, 7.96, 7.95, 7.63, 7.92, 7.97, 7.92), h("CH_{3}", "s", 2.96, 2.94, 2.89, 2.36, 2.89, 2.99, 3.01), h("CH_{3}", "s", 2.88, 2.78, 2.73, 1.86, 2.77, 2.86, 2.85)], C: [c("CHO", 162.62, 162.79, 162.29, 162.13, 163.31, 164.73, 165.53), c("CH_{3}", 36.5, 36.15, 35.73, 35.25, 36.57, 36.89, 37.54), c("CH_{3}", 31.45, 31.03, 30.73, 30.72, 31.32, 31.61, 32.03)] },
  { name: "DMSO", H: [h("CH_{3}", "s", 2.62, 2.52, 2.54, 1.68, 2.5, 2.65, 2.71)], C: [c("CH_{3}", 40.76, 41.23, 40.45, 40.03, 41.31, 40.45, 39.39)] },
  { name: "ethanol", H: [h("CH_{3}", "t", 1.25, 1.12, 1.06, 0.96, 1.12, 1.19, 1.17), h("CH_{2}", "q", 3.72, 3.57, 3.44, 3.34, 3.54, 3.6, 3.65), oh(1.32, 3.39, 4.63, 0.5, 2.47, null, null)], C: [c("CH_{3}", 18.41, 18.89, 18.51, 18.72, 18.8, 18.4, 17.47), c("CH_{2}", 58.28, 57.72, 56.07, 57.86, 57.96, 58.26, 58.05)] },
  { name: "ethyl acetate", H: [h("CH_{3}CO", "s", 2.05, 1.97, 1.99, 1.65, 1.97, 2.01, 2.07), h("OCH_{2}", "q", 4.12, 4.05, 4.03, 3.89, 4.06, 4.09, 4.14), h("CH_{3}", "t", 1.26, 1.2, 1.17, 0.92, 1.2, 1.24, 1.24)], C: [c("CO", 171.36, 170.96, 170.31, 170.44, 171.68, 172.89, 175.26), c("OCH_{2}", 60.49, 60.56, 59.74, 60.21, 60.98, 61.5, 62.32), c("CH_{3}CO", 21.04, 20.83, 20.68, 20.56, 21.16, 20.88, 21.15), c("CH_{3}", 14.19, 14.5, 14.4, 14.19, 14.54, 14.49, 13.92)] },
  { name: "grease", H: [h("CH_{3}", "m", 0.86, 0.87, null, 0.92, 0.86, 0.88, null), h("CH_{2}", "br s", 1.26, 1.29, null, 1.36, 1.27, 1.29, null)], C: [c("CH_{2}", 29.76, 30.73, 29.2, 30.21, 30.86, 31.29, null)] },
  { name: "n-hexane", H: [h("CH_{3}", "t", 0.88, 0.88, 0.86, 0.89, 0.89, 0.9, null), h("CH_{2}", "m", 1.26, 1.28, 1.25, 1.24, 1.28, 1.29, null)], C: [c("CH_{3}", 14.14, 14.34, 13.88, 14.32, 14.43, 14.45, null), c("CH_{2}", 22.7, 23.28, 22.05, 23.04, 23.4, 23.68, null), c("CH_{2}", 31.64, 32.3, 30.95, 31.96, 32.36, 32.73, null)] },
  { name: "methanol", H: [h("CH_{3}", "s", 3.49, 3.31, 3.16, 3.07, 3.28, 3.34, 3.34), oh(1.09, 3.12, 4.01, null, 2.16, null, null)], C: [c("CH_{3}", 50.41, 49.77, 48.59, 49.97, 49.9, 49.86, 49.5)] },
  { name: "n-pentane", H: [h("CH_{3}", "t", 0.88, 0.88, 0.86, 0.87, 0.89, 0.9, null), h("CH_{2}", "m", 1.27, 1.27, 1.27, 1.23, 1.29, 1.29, null)] },
  { name: "2-propanol", H: [h("CH_{3}", "d", 1.22, 1.1, 1.04, 0.95, 1.09, 1.15, 1.17), h("CH", "sept", 4.04, 3.9, 3.78, 3.67, 3.87, 3.92, 4.02)], C: [c("CH_{3}", 25.14, 25.67, 25.43, 25.18, 25.55, 25.27, 24.38), c("CH", 64.5, 63.85, null, 64.23, 64.3, 64.71, 64.88)] },
  { name: "pyridine", H: [h("CH(2,6)", "m", 8.62, 8.58, 8.58, 8.53, 8.57, 8.53, 8.52), h("CH(4)", "m", 7.68, 7.76, 7.79, 6.98, 7.73, 7.85, 7.87), h("CH(3,5)", "m", 7.29, 7.35, 7.39, 6.66, 7.33, 7.44, 7.45)] },
  { name: "silicone grease", H: [h("CH_{3}", "s", 0.07, 0.13, -0.06, 0.29, 0.08, 0.1, null)] },
  { name: "THF", H: [h("OCH_{2}", "m", 3.76, 3.63, 3.6, 3.57, 3.64, 3.71, 3.74), h("CH_{2}", "m", 1.85, 1.79, 1.76, 1.4, 1.8, 1.87, 1.88)], C: [c("OCH_{2}", 67.97, 68.07, 67.03, 67.8, 68.33, 68.83, 68.68), c("CH_{2}", 25.62, 26.15, 25.14, 25.72, 26.27, 26.48, 25.67)] },
  { name: "toluene", H: [h("CH_{3}", "s", 2.36, 2.32, 2.3, 2.11, 2.33, 2.32, null), h("CH(2,4,6)", "m", 7.17, 7.15, 7.18, 7.02, 7.2, 7.16, null), h("CH(3,5)", "m", 7.25, 7.15, 7.25, 7.13, 7.2, 7.16, null)], C: [c("CH_{3}", 21.46, 21.46, 20.99, 21.1, 21.5, 21.5, null), c("CH(2,6)", 129.07, 129.76, 128.88, 129.33, 129.94, 129.91, null), c("CH(3,5)", 128.26, 129.03, 128.18, 128.56, 129.23, 129.2, null), c("CH(4)", 125.33, 126.12, 125.29, 125.68, 126.28, 126.29, null)] },
  { name: "triethylamine", H: [h("CH_{3}", "t", 1.03, 0.96, 0.93, 0.96, 0.96, 1.05, 0.99), h("CH_{2}", "q", 2.53, 2.45, 2.43, 2.4, 2.45, 2.58, 2.57)] },
];
