import type { Kind } from "./types";
import { upright } from "./ink";
import type { Normalise } from "./process";
import { isWeight } from "./sizing";

/** "a, b and c". */
export const list = (words: string[]): string => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

/** What a file can be called on every computer: "Ti^{3+}, 10 mg/L" becomes "Ti3+, 10 mg-L". */
export const fileName = (said: string): string =>
  said.replace(/[_^]\{([^{}]*)\}/g, "$1").replace(/[\\/:|]+/g, "-").replace(/[*?"<>]|\p{Cc}/gu, "").replace(/\s+/g, " ").trim().slice(0, 60).replace(/[. ]+$/, "");

export const KIND_NAME: Record<Kind, string> = {
  absorption: "Absorption",
  emission: "Emission",
  excitation: "Excitation",
  cd: "CD",
  ht: "Detector voltage (HT)",
  g: "g-factor",
  transmittance: "Transmittance",
  reflectance: "Reflectance",
  decay: "Decay",
  irf: "Instrument response (IRF)",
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
  bat: "Battery cycling",
  other: "Other",
};

const Y_LABEL: Record<Kind, [plain: string, normalised: string]> = {
  absorption: ["Absorbance", "Normalised absorbance"],
  emission: ["PL intensity (a.u.)", "Normalised PL intensity"],
  excitation: ["PL intensity (a.u.)", "Normalised PL intensity"],
  cd: ["CD (mdeg)", "Normalised CD"],
  ht: ["Detector voltage (V)", "Normalised detector voltage"],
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
  bat: ["Cell voltage (V)", "Normalised cell voltage"],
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
export const measures = (kind: Kind, yUnit = ""): string => (kind === "chrom" ? detected(yUnit) : isCurrent(kind) ? (yUnit === "A/cm2" ? "Current density" : yUnit === "A" ? "Current" : "Current without a unit") : kind === "dsc" ? `Heat flow in ${yUnit || "no unit"}` : kind === "zeta" ? `Zeta potentials in ${yUnit || "no unit"}` : kind === "iso" && yUnit === "cm3" ? "Gas adsorbed by the whole sample" : kind === "eis" && yUnit === "ohm cm2" ? "\u2212Z\u2033 (\u03a9 cm^{2})" : Y_LABEL[kind][0]);

const isCurrent = (kind: Kind): boolean => kind === "cv" || kind === "iv";
/** The unit of a trace, which becomes another one when a current is divided by the area of its electrode or an impedance multiplied by it, or a heat flow divided by the mass of the sample. */
export const unitNow = (t: { yUnit: string; prep?: { area?: number; mass?: number } }): string => (t.yUnit === "A" && t.prep?.area !== undefined ? "A/cm2" : t.yUnit === "ohm" && t.prep?.area !== undefined ? "ohm cm2" : t.yUnit === "mW" && t.prep?.mass !== undefined ? "W/g" : t.yUnit);

/** Titles of readings that aren't in the usual unit of their kind: an absorption coefficient, a molar CD or an ellipticity. */
const SCALED = /\bmolar\b|\bmol\b|dmol|coefficient|absorptivity|\bM\s*\^?\{?[-\u2212\u207b]\s*[1\u00b9]|\bcm\s*\^?\{?[-\u2212\u207b]?\s*[12\u00b9\u00b2]|\u03b5|\bepsilon\b|\bmrw\b/i;
/** How much is dissolved, as in "Dye 10 \u00b5mol/L Abs" or "Abs, 0.1 mol dm-3". That is about the sample and not about its readings. */
const DISSOLVED = /\d\s*[\u00b5\u03bcmnpf]?mol(?:\s*\/\s*|[\s\u00b7.]*(?=(?:dm|L)\s*\^?\{?[-\u2212\u207b]))(?:dm|L)/gi;
/** Titles of readings that were divided by the highest or the first of them: "Abs (norm.)", "Relative absorbance" or "Abs/Abs0". */
const SHARE = /(?<![a-z])(norm(ali[sz]\w*|iert\w*)?|rel(ative)?(?!\s+to\s+(the\s+)?(blank|air|solvent|buffer|water|background|baseline|reference)))(?![a-z])|\/\s*(a|abs|od)\.?\s*[_{(]*\s*(0|o|max)\b/i;
/** The title of such readings. "Absorbance" or "CD (mdeg)" would be wrong for them, and so are rules for either. */
export const scaledTitle = ({ kind, yTitle }: { kind: Kind; yTitle?: string }): string | undefined =>
  (kind !== "absorption" && kind !== "cd") || !yTitle ? undefined : SCALED.test(yTitle.replace(DISSOLVED, " ")) ? yTitle : SHARE.test(yTitle) ? Y_LABEL[kind][1] : undefined;

/** The same as `mixed`, for traces whose units count as well. */
export const unlike = (list: { kind: Kind; yUnit: string; yTitle?: string; prep?: { area?: number; mass?: number } }[]): boolean => new Set(list.map((t) => scaledTitle(t) ?? measures(t.kind, unitNow(t)))).size > 1;

/** Do these traces measure different things, so that raw values cannot share one axis? */
export function mixed(kinds: Kind[]): boolean {
  return new Set(kinds.map((k) => Y_LABEL[k][0])).size > 1;
}

/** What a title says, and its unit in brackets, such as "Conversion (%)". What stands behind that counts the runs. */
const splitTitle = (head: string): [name: string, unit: string] => {
  const m = !/\b(ln|log|exp)\w*\s*[([]/.test(head) && /^(.*?\S)\s*[([]([^()[\]]*[^()[\]\d\s][^()[\]]*)[)\]]/.exec(head);
  return m ? [m[1], m[2].trim()] : [head, ""];
};
/** Columns that are called so, or after a time or a temperature, are named after a sample. */
const SAMPLE = /\b(dots?|qds?|samples?|blank|control|batch|films?|solutions?|powders?)\b|\d\s*(s|min|h|hours?|days?|\u00b0C|K)\b/i;
/** Does the heading of a column say what was measured, and not on what? Over a spectrum nearly every heading without a unit is a sample. */
export const saysWhat = (head: string, spectrum: boolean, known: (s: string) => boolean): boolean => head !== "" && (known(head) || splitTitle(head)[1] !== "" || (!spectrum && !SAMPLE.test(head)));

/** Do these headings give different units, so that their columns can't share an axis? */
export const unitsApart = (heads: string[]): boolean => new Set(heads.map((h) => splitTitle(h)[1]).filter(Boolean)).size > 1;

/** The title of an axis for readings of no known kind, from the headings of their columns, or nothing where those don't say enough. */
export function headedLabel(heads: string[], mode: Normalise): string | undefined {
  const own = [...new Set(heads)];
  if (!own.length || !own.every(Boolean)) return undefined;
  const say = (name: string, unit = "") => (mode === "none" ? `${name}${unit && ` (${unit})`}` : `Normalised ${lowered(name)}`);
  const [name, unit] = splitTitle(own[0]);
  if (own.length === 1) return mode === "none" ? own[0] : say(name);
  if (unitsApart(own)) return say("Value", "mixed units");
  if (!own.every((h) => splitTitle(h)[1] === unit)) return say("Value");
  if (!unit) return undefined;
  // runs of one measurement have one name
  const names = [...new Set(own.map((h) => splitTitle(h)[0]))];
  const all = [names[0], ...names.slice(1).map(lowered)].join(", ");
  return say(names.length > 2 || all.length > 40 || (names.length > 1 && /\d/.test(all)) ? "Value" : all, unit);
}
/** "Yield" is "yield" within a title, and "PLQY", "Pb content" and "TiO2" stay as they are. */
export const lowered = (s: string): string => (/^[A-Z][a-z]{3,}(?![\w{])/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/** What was measured, within a sentence: the name on its button, without the order that a button gives. */
export const toolInText = (name: string): string =>
  name === "Check the data" ? "Kramers\u2013Kronig check" : /^(?:Stokes|NMR|Z-)/.test(name) ? name : name.replace(/^Fit (?:an? |the )?/, "fitted ").replace(/^[A-Z]/, (c) => c.toLowerCase());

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

/** A cell of a table as plain text for a spreadsheet. A power of ten keeps its meaning: 1.68 \u00d7 10^{5} is 1.68e5 there, and not 1.68 \u00d7 105. */
export function forSheet(cell: string): string {
  const flat = upright(cell).replace(/10\^\{/g, "10^").replace(/[_^]\{([^{}]*)\}/g, "$1").replace(/(10\^[-\u2212\d]+)\}/g, "$1");
  const m = /^([-\u2212]?)([\d.]+)(?: \u00d7 10\^([-\u2212]?)(\d+))?$/.exec(flat);
  return m ? `${m[1] && "-"}${m[2]}${m[4] ? `e${m[3] && "-"}${m[4]}` : ""}` : flat;
}
