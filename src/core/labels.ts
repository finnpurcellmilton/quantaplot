import type { Kind } from "./types";
import type { Normalise } from "./process";

/** "a, b and c". */
export const list = (words: string[]): string => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

export const KIND_NAME: Record<Kind, string> = {
  absorption: "Absorption",
  emission: "Emission",
  excitation: "Excitation",
  cd: "CD",
  ht: "HT voltage",
  g: "g-value",
  transmittance: "Transmittance",
  reflectance: "Reflectance",
  decay: "Decay",
  irf: "Instrument response",
  edx: "X-rays (EDX)",
  xrd: "X-ray diffraction",
  nmr: "NMR",
  other: "Other",
};

const Y_LABEL: Record<Kind, [plain: string, normalised: string]> = {
  absorption: ["Absorbance", "Normalised absorbance"],
  emission: ["PL intensity (a.u.)", "Normalised PL intensity"],
  excitation: ["PL intensity (a.u.)", "Normalised PL intensity"],
  cd: ["CD (mdeg)", "Normalised CD"],
  ht: ["HT voltage (V)", "Normalised HT voltage"],
  g: ["g-factor", "Normalised g-factor"],
  transmittance: ["Transmittance", "Normalised transmittance"],
  reflectance: ["Reflectance", "Normalised reflectance"],
  decay: ["Counts", "Normalised counts"],
  irf: ["Counts", "Normalised counts"],
  edx: ["Counts", "Normalised counts"],
  xrd: ["Intensity (a.u.)", "Normalised intensity"],
  nmr: ["Intensity (a.u.)", "Normalised intensity"],
  other: ["Intensity (a.u.)", "Normalised intensity"],
};

/** What is measured against a potential is nearly always a current, whatever its columns are called. */
export const againstPotential = (xTitle: string | undefined): boolean => /\bpotential\b|^\s*(E|Ewe)\s*[/([]|\bvs\.?\s*(Ag|SCE|Fc|NHE|RHE|SHE|Li)/.test((xTitle ?? "").replace(/^Potential/, "potential"));

/** What the values of a kind are, "Absorbance". Kinds that share it can share an axis. */
export const measures = (kind: Kind): string => Y_LABEL[kind][0];

/** Do these traces measure different things, so that raw values cannot share one axis? */
export function mixed(kinds: Kind[]): boolean {
  return new Set(kinds.map((k) => Y_LABEL[k][0])).size > 1;
}

/** Light that a sample scatters isn't emission, whatever its column is called. */
export const ramanLabel = (mode: Normalise): string => (mode === "none" ? "Raman intensity (a.u.)" : "Normalised Raman intensity");

/** `percent` when transmittance and reflectance run to 100 and not to 1. */
export function yLabel(kinds: Kind[], mode: Normalise, percent = false): string {
  if (kinds.length === 0) return "";
  if (mixed(kinds)) return mode === "none" ? "Signal (mixed units)" : "Normalised intensity";
  const label = Y_LABEL[kinds[0]][mode === "none" ? 0 : 1];
  return percent && mode === "none" && (kinds[0] === "transmittance" || kinds[0] === "reflectance") ? `${label} (%)` : label;
}
