import type { Kind } from "./types";
import type { Normalise } from "./process";
import { isWeight } from "./sizing";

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
  chrom: "Chromatogram",
  cv: "Voltammogram",
  iv: "Current and voltage",
  dsc: "Heat flow (DSC)",
  tga: "Mass (TGA)",
  dtg: "Rate of mass loss (DTG)",
  temp: "Temperature",
  psd: "Particle sizes (DLS)",
  acf: "Correlogram (DLS)",
  zeta: "Zeta potential",
  iso: "Gas adsorption",
  eis: "Impedance",
  xps: "Photoelectrons (XPS)",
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
  chrom: ["Signal", "Normalised signal"],
  cv: ["Current", "Normalised current"],
  iv: ["Current", "Normalised current"],
  dsc: ["Heat flow", "Normalised heat flow"],
  tga: ["Mass (%)", "Normalised mass"],
  dtg: ["Rate of mass loss (% \u00b0C^{\u22121})", "Normalised rate of mass loss"],
  temp: ["Temperature (\u00b0C)", "Normalised temperature"],
  psd: ["Share (%)", "Normalised share"],
  acf: ["g_{2} \u2212 1", "Normalised g_{2} \u2212 1"],
  zeta: ["Intensity (a.u.)", "Normalised intensity"],
  iso: ["Quantity adsorbed", "Normalised quantity adsorbed"],
  eis: ["\u2212Z\u2033 (\u03a9)", "Normalised \u2212Z\u2033"],
  xps: ["Intensity (a.u.)", "Normalised intensity"],
  other: ["Intensity (a.u.)", "Normalised intensity"],
};

/** What is measured against a potential is nearly always a current, whatever its columns are called. */
export const againstPotential = (xTitle: string | undefined): boolean => /\bpotential\b|^\s*(E|Ewe)\s*[/([]|\bvs\.?\s*(Ag|SCE|Fc|NHE|RHE|SHE|Li)/.test((xTitle ?? "").replace(/^Potential/, "potential"));

/** What a detector gives: absorbance in mAU, a current in pA or counts of ions. */
const detected = (yUnit: string): string => (yUnit ? `${/AU$/.test(yUnit) ? "Absorbance" : yUnit === "counts" ? "Intensity" : "Signal"} (${yUnit})` : "Signal");

/** Electrons that were counted, in all or for each second. */
const ELECTRONS: Record<string, string> = { counts: "Counts", cps: "Intensity (counts s^{\u22121})" };

/** Amounts of a gas that a solid takes up, for each gram of it. */
const AMOUNT: Record<string, string> = { "cm3/g": "cm^{3}(STP) g^{\u22121}", "mmol/g": "mmol g^{\u22121}", "mg/g": "mg g^{\u22121}", cm3: "cm^{3}(STP)" };
export const amountLabel = (units: string[]): string => {
  const one = units.length > 0 && units.every((u) => u === units[0]) ? AMOUNT[units[0]] : undefined;
  return `Quantity adsorbed${one ? ` (${one})` : units.length > 1 ? " (mixed units)" : ""}`;
};

/** Shares of a size distribution are counted by the light that particles scatter, by their volume or by their number. */
function shares(units: string[], mode: Normalise): string {
  const one = units.length > 0 && units.every((u) => u === units[0]) && isWeight(units[0]) ? units[0] : "share";
  return mode === "none" ? `${one.charAt(0).toUpperCase()}${one.slice(1)} (%)` : `Normalised ${one}`;
}

/** What the values of a kind are, "Absorbance". Kinds that share it can share an axis, and so can detectors with one unit. */
export const measures = (kind: Kind, yUnit = ""): string => (kind === "chrom" ? detected(yUnit) : isCurrent(kind) ? (yUnit === "A/cm2" ? "Current density" : yUnit === "A" ? "Current" : "Current without a unit") : kind === "dsc" ? `Heat flow in ${yUnit || "no unit"}` : kind === "zeta" ? `Zeta potentials in ${yUnit || "no unit"}` : kind === "iso" && yUnit === "cm3" ? "Gas taken up by the whole sample" : kind === "eis" && yUnit === "ohm cm2" ? "\u2212Z\u2033 (\u03a9 cm^{2})" : Y_LABEL[kind][0]);

const isCurrent = (kind: Kind): boolean => kind === "cv" || kind === "iv";
/** The unit of a trace, which becomes another one when a current is divided by the area of its electrode or an impedance multiplied by it, or a heat flow divided by the mass of the sample. */
export const unitNow = (t: { yUnit: string; prep?: { area?: number; mass?: number } }): string => (t.yUnit === "A" && t.prep?.area !== undefined ? "A/cm2" : t.yUnit === "ohm" && t.prep?.area !== undefined ? "ohm cm2" : t.yUnit === "mW" && t.prep?.mass !== undefined ? "W/g" : t.yUnit);

/** Titles of readings that aren't in the usual unit of their kind: an absorption coefficient, a molar CD or an ellipticity. */
const SCALED = /\bmolar\b|\bmol\b|dmol|coefficient|absorptivity|\bM\s*\^?\{?[-\u2212\u207b]|\bcm\s*\^?\{?[-\u2212\u207b]?\s*[12\u00b9\u00b2]|\u03b5|\bepsilon\b|\bmrw\b/i;
/** The title of such readings. "Absorbance" or "CD (mdeg)" would be wrong for them, and so are rules for either. */
export const scaledTitle = (t: { kind: Kind; yTitle?: string }): string | undefined => ((t.kind === "absorption" || t.kind === "cd") && t.yTitle && SCALED.test(t.yTitle) ? t.yTitle : undefined);

/** The same as `mixed`, for traces whose units count as well. */
export const unlike = (list: { kind: Kind; yUnit: string; yTitle?: string; prep?: { area?: number; mass?: number } }[]): boolean => new Set(list.map((t) => scaledTitle(t) ?? measures(t.kind, unitNow(t)))).size > 1;

/** Do these traces measure different things, so that raw values cannot share one axis? */
export function mixed(kinds: Kind[]): boolean {
  return new Set(kinds.map((k) => Y_LABEL[k][0])).size > 1;
}

/** Light that a sample scatters isn't emission, whatever its column is called. */
export const ramanLabel = (mode: Normalise): string => (mode === "none" ? "Raman intensity (a.u.)" : "Normalised Raman intensity");

/** `percent` when transmittance and reflectance run to 100 and not to 1. */
export function yLabel(kinds: Kind[], mode: Normalise, percent = false, units: string[] = []): string {
  if (kinds.length === 0) return "";
  if (mode === "none" && kinds.every((k) => k === "chrom")) return new Set(units).size > 1 ? "Signal (mixed units)" : detected(units[0] ?? "");
  if (kinds.every(isCurrent) && units.some((u) => u === "A/cm2")) return units.every((u) => u === "A/cm2") ? (mode === "none" ? "Current density" : "Normalised current density") : mode === "none" ? "Current (mixed units)" : "Normalised current";
  if (kinds.every((k) => k === "psd")) return shares(units, mode);
  if (kinds.every((k) => k === "zeta") && mode === "none" && units.length && units.every((u) => u === "%")) return "Relative frequency (%)";
  if (kinds.every((k) => k === "zeta") && mode === "none" && units.length && units.every((u) => u === "counts")) return "Total counts";
  if (kinds.every((k) => k === "iso") && mode === "none") return amountLabel(units);
  if (kinds.every((k) => k === "xps") && mode === "none" && units.length && units.every((u) => u === units[0]) && ELECTRONS[units[0]]) return ELECTRONS[units[0]];
  if (mixed(kinds)) return mode === "none" ? "Signal (mixed units)" : "Normalised intensity";
  const label = Y_LABEL[kinds[0]][mode === "none" ? 0 : 1];
  return percent && mode === "none" && (kinds[0] === "transmittance" || kinds[0] === "reflectance") ? `${label} (%)` : label;
}
