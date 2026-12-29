/*
 * Where solvents and common impurities show in NMR spectra, in ppm.
 *
 * H. E. Gottlieb, V. Kotlyar, A. Nudelman, J. Org. Chem. 1997, 62, 7512 and G. R. Fulmer et al., Organometallics 2010,
 * 29, 2176, whose corrections are used where the two differ. For 2-propanol and tert-butyl alcohol in CD3OD the values
 * are those that were measured again by N. R. Babij et al., Org. Process Res. Dev. 2016, 20, 661.
 *
 * Three numbers of the tables can't be right and are left out: for 13C, 2-propanol has the shift of diethyl ether in
 * THF-d8, and in DMSO-d6 the two seem to be exchanged. The two carbons of acetone in trifluoroethanol are printed the
 * wrong way round.
 */

/** Solvents in the order of the lists of impurities below: those of the two tables. */
export const LISTED = ["CDCl3", "acetone-d6", "DMSO-d6", "C6D6", "CD3CN", "CD3OD", "D2O", "CD2Cl2", "toluene-d8", "THF-d8", "C6D5Cl", "TFE-d3"];

export interface SolventPeak {
  at: number;
  /** Of OH, which moves with water and the temperature, or known only roughly. No spectrum is placed by it. */
  loose?: true;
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
  /** Water dissolved in it. NaN where the sources don't say. */
  water: number;
  /** Names that spectrometers and people use for it, in small letters without spaces. */
  names: string[];
}

/** In each, the first peaks for both nuclei belong to one group. */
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
  // its coupling with deuterium isn't in the sources, so it is that of C6D6
  C6D5Cl: { text: "C_{6}D_{5}Cl", residual: "C_{6}D_{4}HCl", H: [{ at: 6.96, shape: "m" }, { at: 6.99, shape: "m" }, { at: 7.14, shape: "m" }], C: [{ at: 125.96, shape: "t", J: 24.3 }, { at: 128.25, shape: "t", J: 24.3 }, { at: 129.26, shape: "t", J: 24.3 }, { at: 134.19, shape: "s" }], water: 1.03, names: ["c6d5cl", "chlorobenzene", "chlorobenzene-d5"] },
  "TFE-d3": { text: "TFE-d_{3}", residual: "TFE-d_{2}", H: [{ at: 3.88, shape: "m" }, { at: 5.02, shape: "s", loose: true }], C: [{ at: 61.5, shape: "m" }, { at: 126.28, shape: "q" }], water: 3.66, names: ["tfe", "tfe-d3", "trifluoroethanol", "trifluoroethanol-d3", "2,2,2-trifluoroethanol-d3", "cf3cd2od"] },
  // like DMF-d7, the others are from the chart of Cambridge Isotope Laboratories
  "pyridine-d5": { text: "pyridine-d_{5}", residual: "pyridine-d_{4}", H: [{ at: 7.22, shape: "s" }, { at: 7.58, shape: "s" }, { at: 8.74, shape: "s" }], C: [{ at: 123.87, shape: "t", J: 25 }, { at: 135.91, shape: "t", J: 24.5 }, { at: 150.35, shape: "t", J: 27.5 }], water: 5, names: ["pyr", "pyridine", "pyridine-d5", "c5d5n"] },
  "cyclohexane-d12": { text: "cyclohexane-d_{12}", residual: "cyclohexane-d_{11}", H: [{ at: 1.38, shape: "s" }], C: [{ at: 26.43, shape: "quint", J: 19 }], water: 0.8, names: ["c6d12", "cyclohexane", "cyclohexane-d12"] },
  "dioxane-d8": { text: "dioxane-d_{8}", residual: "dioxane-d_{7}", H: [{ at: 3.53, shape: "m" }], C: [{ at: 66.66, shape: "quint", J: 21.9 }], water: 2.4, names: ["dioxane", "dioxane-d8", "1,4-dioxane", "1,4-dioxane-d8", "p-dioxane-d8"] },
  "ethanol-d6": { text: "ethanol-d_{6}", residual: "ethanol-d_{5}", H: [{ at: 1.11, shape: "m" }, { at: 3.56, shape: "s" }, { at: 5.19, shape: "s", loose: true }], C: [{ at: 17.31, shape: "sept", J: 19 }, { at: 56.96, shape: "quint", J: 22 }], water: 5.3, names: ["etod", "ethanol", "ethanol-d6", "etoh-d6", "cd3cd2od"] },
  "acetic acid-d4": { text: "acetic acid-d_{4}", residual: "acetic acid-d_{3}", H: [{ at: 2.04, shape: "quint" }, { at: 11.65, shape: "s", loose: true }], C: [{ at: 20, shape: "sept", J: 20 }, { at: 178.99, shape: "s" }], water: 11.5, names: ["acetic", "aceticacid", "acetic-acid", "aceticacid-d4", "acetic-acid-d4", "cd3cood", "cd3co2d"] },
  "TFA-d": { text: "TFA-d", residual: "TFA", H: [{ at: 11.5, shape: "s", loose: true }], C: [{ at: 116.6, shape: "q" }, { at: 164.2, shape: "q" }], water: 11.5, names: ["tfa", "tfa-d", "trifluoroaceticacid", "trifluoroaceticacid-d", "trifluoroacetic-acid-d", "cf3cood", "cf3co2d"] },
  // here it is that of CD2Cl2, and the chart gives one decimal for hydrogen and nothing for water
  C2D2Cl4: { text: "C_{2}D_{2}Cl_{4}", residual: "C_{2}DHCl_{4}", H: [{ at: 6, shape: "s", loose: true }], C: [{ at: 73.78, shape: "t", J: 27.2 }], water: Number.NaN, names: ["c2d2cl4", "tce", "tce-d2", "tetrachloroethane", "tetrachloroethane-d2", "1,1,2,2-tetrachloroethane-d2"] },
};

/** These are more often in a sample than around it, as in "D2O + dioxane". So beside another solvent they don't count. */
const ADDED = ["TFE-d3", "pyridine-d5", "cyclohexane-d12", "dioxane-d8", "ethanol-d6", "acetic acid-d4", "TFA-d"];

/** Is this carbon split by fluorine? Then there are many lines, and none in its middle. */
export const byFluorine = (carbon: SolventPeak): boolean => carbon.shape === "q" || carbon.shape === "m";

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
  const main = found.length > 1 ? found.filter((k) => !ADDED.includes(k)) : found;
  return main.length === 1 ? main[0] : undefined;
}

/** One of the peaks of something that is often in a sample by accident. */
export interface Trace1H {
  /** Which atoms, as in "CH_{3}". Peaks of OH and water move about, so they prove nothing. */
  of: string;
  shape: string;
  /** In the solvents of `LISTED`; null where it wasn't measured. */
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
  { name: "acetic acid", H: [h("CH_{3}", "s", 2.1, 1.96, 1.91, 1.52, 1.96, 1.99, 2.08, 2.06, 1.57, 1.89, 1.76, 2.06)] },
  { name: "acetone", H: [h("CH_{3}", "s", 2.17, 2.09, 2.09, 1.55, 2.08, 2.15, 2.22, 2.12, 1.57, 2.05, 1.77, 2.19)], C: [c("CO", 207.07, 205.87, 206.31, 204.43, 207.43, 209.67, 215.94, 206.78, 204, 204.19, 204.83, 214.98), c("CH_{3}", 30.92, 30.6, 30.56, 30.14, 30.91, 30.67, 30.89, 31, 30.03, 30.17, 30.12, 32.35)] },
  { name: "acetonitrile", H: [h("CH_{3}", "s", 2.1, 2.05, 2.07, 0.58, 1.96, 2.03, 2.06, 1.97, 0.69, 1.95, 1.21, 1.95)], C: [c("CN", 116.43, 117.6, 117.91, 116.02, 118.26, 118.06, 119.68, 116.92, 115.76, 116.79, 115.93, 118.95), c("CH_{3}", 1.89, 1.12, 1.03, 0.2, 1.79, 0.85, 1.47, 2.03, 0.03, 0.45, 0.63, 1)] },
  { name: "benzene", H: [h("CH", "s", 7.36, 7.36, 7.37, 7.15, 7.37, 7.33, null, 7.35, 7.12, 7.31, 7.2, 7.36)] },
  { name: "tert-butyl alcohol", H: [h("CH_{3}", "s", 1.28, 1.18, 1.11, 1.05, 1.16, 1.22, 1.24, 1.24, 1.03, 1.15, 1.12, 1.28)] },
  { name: "chloroform", H: [h("CH", "s", 7.26, 8.02, 8.32, 6.15, 7.58, 7.9, null, 7.32, 6.1, 7.89, 6.74, 7.33)], C: [c("CH", 77.36, 79.19, 79.16, 77.79, 79.17, 79.44, null, 77.99, 77.89, 79.24, 77.67, 78.83)] },
  { name: "cyclohexane", H: [h("CH_{2}", "s", 1.43, 1.43, 1.4, 1.4, 1.44, 1.45, null, 1.44, 1.4, 1.44, 1.37, 1.47)] },
  { name: "1,2-dichloroethane", H: [h("CH_{2}", "s", 3.73, 3.87, 3.9, 2.9, 3.81, 3.78, null, 3.76, 2.91, 3.77, 3.26, 3.71)] },
  { name: "dichloromethane", H: [h("CH_{2}", "s", 5.3, 5.63, 5.76, 4.27, 5.44, 5.49, null, 5.33, 4.32, 5.51, 4.77, 5.24)], C: [c("CH_{2}", 53.52, 54.95, 54.84, 53.46, 55.32, 54.78, null, 54.24, 53.47, 54.67, 53.54, 54.46)] },
  { name: "diethyl ether", H: [h("CH_{3}", "t", 1.21, 1.11, 1.09, 1.11, 1.12, 1.18, 1.17, 1.15, 1.1, 1.12, 1.1, 1.2), h("CH_{2}", "q", 3.48, 3.41, 3.38, 3.26, 3.42, 3.49, 3.56, 3.43, 3.25, 3.38, 3.31, 3.58)], C: [c("CH_{3}", 15.2, 15.78, 15.12, 15.46, 15.63, 15.46, 14.77, 15.44, 15.47, 15.49, 15.35, 15.33), c("CH_{2}", 65.91, 66.12, null, 65.94, 66.32, 66.88, 66.42, 66.11, 65.94, 66.14, 65.79, 67.55)] },
  { name: "1,4-dioxane", H: [h("CH_{2}", "s", 3.71, 3.59, 3.57, 3.35, 3.6, 3.66, 3.75, 3.65, 3.33, 3.56, 3.45, 3.76)] },
  { name: "DMF", H: [h("CHO", "s", 8.02, 7.96, 7.95, 7.63, 7.92, 7.97, 7.92, 7.96, 7.57, 7.91, 7.73, 7.86), h("CH_{3}", "s", 2.96, 2.94, 2.89, 2.36, 2.89, 2.99, 3.01, 2.91, 2.37, 2.88, 2.51, 2.98), h("CH_{3}", "s", 2.88, 2.78, 2.73, 1.86, 2.77, 2.86, 2.85, 2.82, 1.96, 2.76, 2.3, 2.88)], C: [c("CHO", 162.62, 162.79, 162.29, 162.13, 163.31, 164.73, 165.53, 162.57, 161.93, 161.96, 162.01, 166.01), c("CH_{3}", 36.5, 36.15, 35.73, 35.25, 36.57, 36.89, 37.54, 36.56, 35.22, 35.65, 35.45, 37.76), c("CH_{3}", 31.45, 31.03, 30.73, 30.72, 31.32, 31.61, 32.03, 31.39, 30.64, 30.7, 30.71, 30.96)] },
  { name: "DMSO", H: [h("CH_{3}", "s", 2.62, 2.52, 2.54, 1.68, 2.5, 2.65, 2.71, null, null, null, null, null)], C: [c("CH_{3}", 40.76, 41.23, 40.45, 40.03, 41.31, 40.45, 39.39, null, null, null, null, null)] },
  { name: "ethanol", H: [h("CH_{3}", "t", 1.25, 1.12, 1.06, 0.96, 1.12, 1.19, 1.17, 1.19, 0.97, 1.1, 1.06, 1.22), h("CH_{2}", "q", 3.72, 3.57, 3.44, 3.34, 3.54, 3.6, 3.65, 3.66, 3.36, 3.51, 3.51, 3.71), oh(1.32, 3.39, 4.63, 0.5, 2.47, null, null, 1.33, 0.83, 3.3, 1.39, null)], C: [c("CH_{3}", 18.41, 18.89, 18.51, 18.72, 18.8, 18.4, 17.47, 18.69, 18.78, 18.9, 18.55, 18.11), c("CH_{2}", 58.28, 57.72, 56.07, 57.86, 57.96, 58.26, 58.05, 58.57, 57.81, 57.6, 57.63, 59.68)] },
  { name: "ethyl acetate", H: [h("CH_{3}CO", "s", 2.05, 1.97, 1.99, 1.65, 1.97, 2.01, 2.07, 2, 1.69, 1.94, 1.78, 2.03), h("OCH_{2}", "q", 4.12, 4.05, 4.03, 3.89, 4.06, 4.09, 4.14, 4.08, 3.87, 4.04, 3.96, 4.14), h("CH_{3}", "t", 1.26, 1.2, 1.17, 0.92, 1.2, 1.24, 1.24, 1.23, 0.94, 1.19, 1.04, 1.26)], C: [c("CO", 171.36, 170.96, 170.31, 170.44, 171.68, 172.89, 175.26, 171.24, 170.02, 170.32, 170.2, 175.55), c("OCH_{2}", 60.49, 60.56, 59.74, 60.21, 60.98, 61.5, 62.32, 60.63, 60.08, 60.3, 60.06, 62.7), c("CH_{3}CO", 21.04, 20.83, 20.68, 20.56, 21.16, 20.88, 21.15, 21.15, 20.46, 20.45, 20.5, 21.18), c("CH_{3}", 14.19, 14.5, 14.4, 14.19, 14.54, 14.49, 13.92, 14.37, 14.23, 14.37, 14.07, 14.36)] },
  { name: "grease", H: [h("CH_{3}", "m", 0.86, 0.87, null, 0.92, 0.86, 0.88, null, 0.87, 0.93, 0.88, 0.89, 0.91), h("CH_{2}", "br s", 1.26, 1.29, null, 1.36, 1.27, 1.29, null, 1.27, 1.33, 1.29, 1.3, 1.33)], C: [c("CH_{2}", 29.76, 30.73, 29.2, 30.21, 30.86, 31.29, null, 30.14, 30.31, 30.45, 30.11, null)] },
  { name: "n-hexane", H: [h("CH_{3}", "t", 0.88, 0.88, 0.86, 0.89, 0.89, 0.9, null, 0.89, 0.88, 0.89, 0.85, 0.91), h("CH_{2}", "m", 1.26, 1.28, 1.25, 1.24, 1.28, 1.29, null, 1.27, 1.22, 1.29, 1.19, 1.31)], C: [c("CH_{3}", 14.14, 14.34, 13.88, 14.32, 14.43, 14.45, null, 14.28, 14.34, 14.22, 14.18, 14.63), c("CH_{2}", 22.7, 23.28, 22.05, 23.04, 23.4, 23.68, null, 23.07, 23.12, 23.33, 22.86, 24.06), c("CH_{2}", 31.64, 32.3, 30.95, 31.96, 32.36, 32.73, null, 32.01, 32.06, 32.34, 31.77, 33.17)] },
  { name: "methanol", H: [h("CH_{3}", "s", 3.49, 3.31, 3.16, 3.07, 3.28, 3.34, 3.34, 3.42, 3.03, 3.27, 3.25, 3.44), oh(1.09, 3.12, 4.01, null, 2.16, null, null, 1.09, null, 3.02, 1.3, null)], C: [c("CH_{3}", 50.41, 49.77, 48.59, 49.97, 49.9, 49.86, 49.5, 50.45, 49.9, 49.64, 49.66, 50.67)] },
  { name: "n-pentane", H: [h("CH_{3}", "t", 0.88, 0.88, 0.86, 0.87, 0.89, 0.9, null, 0.89, 0.87, 0.89, 0.84, 0.9), h("CH_{2}", "m", 1.27, 1.27, 1.27, 1.23, 1.29, 1.29, null, 1.3, 1.25, 1.31, 1.23, 1.33)] },
  { name: "2-propanol", H: [h("CH_{3}", "d", 1.22, 1.1, 1.04, 0.95, 1.09, 1.15, 1.17, 1.17, 0.95, 1.08, 1.04, 1.2), h("CH", "sept", 4.04, 3.9, 3.78, 3.67, 3.87, 3.92, 4.02, 3.97, 3.65, 3.82, 3.82, 4.05)], C: [c("CH_{3}", 25.14, 25.67, 25.43, 25.18, 25.55, 25.27, 24.38, 25.43, 25.24, 25.7, 25.14, 25.21), c("CH", 64.5, 63.85, null, 64.23, 64.3, 64.71, 64.88, 64.67, 64.12, null, 64.18, 66.69)] },
  { name: "pyridine", H: [h("CH(2,6)", "m", 8.62, 8.58, 8.58, 8.53, 8.57, 8.53, 8.52, 8.59, 8.47, 8.54, 8.51, 8.45), h("CH(4)", "m", 7.68, 7.76, 7.79, 6.98, 7.73, 7.85, 7.87, 7.68, 6.99, 7.65, 7.25, 7.82), h("CH(3,5)", "m", 7.29, 7.35, 7.39, 6.66, 7.33, 7.44, 7.45, 7.28, 6.67, 7.25, 6.9, 7.4)] },
  { name: "silicone grease", H: [h("CH_{3}", "s", 0.07, 0.13, -0.06, 0.29, 0.08, 0.1, null, 0.09, 0.26, 0.11, 0.14, 0.16)] },
  { name: "THF", H: [h("OCH_{2}", "m", 3.76, 3.63, 3.6, 3.57, 3.64, 3.71, 3.74, 3.69, 3.54, 3.62, 3.59, 3.78), h("CH_{2}", "m", 1.85, 1.79, 1.76, 1.4, 1.8, 1.87, 1.88, 1.82, 1.43, 1.79, 1.55, 1.91)], C: [c("OCH_{2}", 67.97, 68.07, 67.03, 67.8, 68.33, 68.83, 68.68, 68.16, 67.75, 68.03, 67.64, 69.53), c("CH_{2}", 25.62, 26.15, 25.14, 25.72, 26.27, 26.48, 25.67, 25.98, 25.79, 26.19, 25.68, 26.69)] },
  { name: "toluene", H: [h("CH_{3}", "s", 2.36, 2.32, 2.3, 2.11, 2.33, 2.32, null, 2.34, 2.11, 2.31, 2.16, 2.33), h("CH(2,4,6)", "m", 7.17, 7.15, 7.18, 7.02, 7.2, 7.16, null, 7.15, 6.99, 7.1, 7.05, 7.2), h("CH(3,5)", "m", 7.25, 7.15, 7.25, 7.13, 7.2, 7.16, null, 7.24, 7.09, 7.19, 7.14, 7.2)], C: [c("CH_{3}", 21.46, 21.46, 20.99, 21.1, 21.5, 21.5, null, 21.53, 21.37, 21.29, 21.23, 21.62), c("CH(2,6)", 129.07, 129.76, 128.88, 129.33, 129.94, 129.91, null, 129.35, 129.33, 129.47, 129.12, 130.58), c("CH(3,5)", 128.26, 129.03, 128.18, 128.56, 129.23, 129.2, null, 128.54, 128.51, 128.71, 128.31, 129.79), c("CH(4)", 125.33, 126.12, 125.29, 125.68, 126.28, 126.29, null, 125.62, 125.66, 125.84, 125.43, 126.82)] },
  { name: "triethylamine", H: [h("CH_{3}", "t", 1.03, 0.96, 0.93, 0.96, 0.96, 1.05, 0.99, 0.99, 0.95, 0.97, 0.93, 1.31), h("CH_{2}", "q", 2.53, 2.45, 2.43, 2.4, 2.45, 2.58, 2.57, 2.48, 2.39, 2.46, 2.39, 3.12)] },
];
