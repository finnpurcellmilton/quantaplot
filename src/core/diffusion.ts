import { areasOf, factorsOf, fitDecay, gammaOf, LIGHT, massFor, massOf, ofHDO, radiusOf, timeOf, twoKinds, viscosityOf, type Decay, type Dosy, type DosySignal, type Rows } from "./dosy";
import { italics } from "./ink";
import { nucleusText } from "./nmr";
import { SOLVENT } from "./shifts";
import { CITE, type Source } from "./sources";
import type { Report } from "./working";

/* From the decay of a signal to a coefficient of diffusion, a size and a molar mass, with the working. */

/** What was typed or known about the sample. */
export interface Conditions {
  /** In kelvin. */
  temperature?: number;
  /** In Pa s. */
  viscosity?: number;
  /** Was the viscosity worked out from the solvent, and not typed? */
  known?: boolean;
}

const minus = (s: string) => s.replace(/-(?=\d)/g, "\u2212");

/** The viscosity that was typed, in mPa s, or that of the solvent at this temperature. */
export function conditionsOf(d: Dosy, typed: { temperature: string; viscosity: string }): Conditions {
  const n = (v: string) => (v.trim() !== "" && Number(v) > 0 ? Number(v) : undefined);
  const temperature = n(typed.temperature) ?? d.temperature;
  const own = n(typed.viscosity);
  if (own !== undefined) return { temperature, viscosity: own / 1000 };
  const viscosity = temperature === undefined ? undefined : viscosityOf(d.solvent, temperature);
  return { temperature, viscosity, ...(viscosity !== undefined && { known: true }) };
}

/** A coefficient with its uncertainty, in powers of ten: "(8.21 ± 0.04) × 10^{−10}". */
export function coefficientText(D: number, error?: number): string {
  const power = Math.floor(Math.log10(D));
  const [v, e] = [D / 10 ** power, (error ?? 0) / 10 ** power];
  if (!(e > 0)) return `${v.toFixed(2)} \u00d7 10^{${minus(String(power))}}`;
  // two digits of an uncertainty that begins with 1, and one of others
  const digits = Math.min(4, Math.max(0, -Math.floor(Math.log10(e)) + (e / 10 ** Math.floor(Math.log10(e)) < 1.95 ? 1 : 0)));
  return `(${v.toFixed(digits)} \u00b1 ${e.toFixed(digits)}) \u00d7 10^{${minus(String(power))}}`;
}

/** A coefficient without the power, for tables and keys that say 10^{−10} m^{2}/s. */
export const inTens = (v: number): string => (v * 1e10).toFixed(v * 1e10 >= 100 ? 0 : v * 1e10 >= 10 ? 1 : 2);
/** The same with its uncertainty, which is never given as nothing at all. */
export function withError(D: number, error: number): string {
  const [v, e] = [D * 1e10, error * 1e10];
  const digits = e >= 9.5 ? 0 : e >= 0.95 ? 1 : 2;
  return `${v.toFixed(digits)} \u00b1 ${Math.max(e, 0.01).toFixed(digits)}`;
}

export interface Size {
  /** The diameter of a ball that moves as fast, in nm. */
  diameter?: number;
  /** In g/mol, for small molecules in one of the solvents that are known. */
  mass?: number;
}

export function sizeOf(D: number, d: Dosy, c: Conditions): Size {
  if (!c.temperature || !c.viscosity) return {};
  const diameter = 2 * radiusOf(D, c.temperature, c.viscosity) * 1e9;
  const solvent = massOf(d.solvent);
  const mass = solvent && c.known ? massFor(D, c.temperature, c.viscosity, solvent) : undefined;
  // the estimate was tested with molecules up to about 1500 g/mol
  return { diameter, ...(mass !== undefined && mass < 2000 && mass > 15 && { mass }) };
}

/** Fit a signal again, with one or two kinds of molecules in it. */
export function decayOf(d: Dosy, r: Rows, from: number, to: number, count: 1 | 2): { areas: number[]; decay: Decay | null } {
  const areas = areasOf(r, from, to);
  return { areas, decay: fitDecay(factorsOf(d).slice(0, areas.length), areas, count) };
}

/** How much of a signal moves slowly, such as ligands that are bound to a particle, in per cent: "90.1 \u00b1 0.4". */
export function shareText({ share, error }: NonNullable<Decay["slow"]>): string {
  const digits = error >= 0.0095 ? 0 : 1;
  return `${(100 * share).toFixed(digits)} \u00b1 ${Math.max(100 * error, 0.1).toFixed(digits)}`;
}

/**
 * HDO among the signals of a sample in D2O: the largest one near 4.7 ppm, if nothing else moves as fast. Its place depends
 * on the temperature and on what the shifts are given against, but no other molecule in a usual sample is as small.
 */
export function waterIn<T extends Pick<DosySignal, "at" | "areas" | "decay">>(d: Dosy, signals: T[]): T | undefined {
  if (d.solvent !== "D2O" || d.nucleus !== "1H") return undefined;
  const sure = signals.filter((s) => s.decay && s.decay.species[0].error < 0.1 * s.decay.species[0].D);
  const [own] = sure.filter((s) => Math.abs(s.at - 4.7) < 0.32).sort((a, b) => Math.max(...b.areas) - Math.max(...a.areas));
  const D = (s: T) => s.decay!.species[0].D;
  return own && sure.every((s) => s === own || D(s) < 0.9 * D(own)) ? own : undefined;
}

/** HDO as it was measured, and as it is in pure D2O at the temperature of the sample. */
export interface Checked {
  at: number;
  D: number;
  should: number;
  /** In kelvin. */
  temperature: number;
}

export function checkedBy(d: Dosy, signals: Pick<DosySignal, "at" | "areas" | "decay">[], c: Conditions): Checked | undefined {
  // gradients that were calibrated, or a viscosity that was typed, already say what this could tell
  const own = d.how.strength === undefined && c.known ? waterIn(d, signals) : undefined;
  const should = own && ofHDO(c.temperature!);
  return should ? { at: own!.at, D: own!.decay!.species[0].D, should, temperature: c.temperature! } : undefined;
}

const degrees = (kelvin: number) => `${(kelvin - 273.15).toFixed(0)} \u00b0C`;
/** What the gradients are called in methods and beside the button, once HDO has set them. */
export const byHDO = ({ at, should, temperature }: Omit<Checked, "D">): string => `HDO at ${at.toFixed(2)} ppm, taken as D = ${coefficientText(should)} m^{2}/s at ${degrees(temperature)}`;

/** What it means that HDO isn\u2019t as fast as it should be. Up to 5% can come from a degree or two in the tube. */
export function doubtOf(d: Dosy, { at, D, should, temperature }: Checked): string | undefined {
  const by = D / should;
  if (Math.abs(by - 1) < 0.05) return undefined;
  const than = d.guessed === "strength" ? "the usual ones that were taken" : "the file says";
  const [g, size] = [Math.abs(1 - Math.sqrt(by)), Math.abs(1 / by - 1)].map((v) => `${(100 * v).toFixed(0)}%`);
  return `HDO, at ${at.toFixed(2)} ppm, has D = ${inTens(D)} here, and ${inTens(should)} \u00d7 10^{\u221210} m^{2}/s in pure D_{2}O at ${degrees(temperature)}. ${by < 1
    ? `Either the gradients are ${g} weaker than ${than}, or the sample is more viscous than D_{2}O. Both make diameters ${size} too large, and molar masses too high. Calibrating with HDO corrects them.`
    : `Either the gradients are ${g} stronger than ${than}, which calibrating with HDO corrects, or the liquid moved in the tube (convection), which it doesn\u2019t. Both make diameters ${size} too small.`}`;
}

const ms = (s: number) => `${Number((s * 1e3).toPrecision(4))} ms`;

/** \u0394\u2032 as a formula. The two pulses of a pair in the sequence Oneshot are (1 + \u03b1) and (1 \u2212 \u03b1) times as strong as the usual ones. */
function timeText(d: Dosy): string {
  if (d.way === "single") return d.shape === "sine" ? "\u0394 \u2212 \u03b4/4" : "\u0394 \u2212 \u03b4/3";
  if (d.lean) return `\u0394 \u2212 ${d.shape === "sine" ? "(5 \u2212 3\u03b1^{2})\u03b4/16" : "(2 \u2212 \u03b1^{2})\u03b4/6"} \u2212 (1 \u2212 \u03b1^{2})\u03c4/2`;
  return d.shape === "sine" ? "\u0394 \u2212 5\u03b4/16 \u2212 \u03c4/2" : "\u0394 \u2212 \u03b4/3 \u2212 \u03c4/2";
}

export function diffusionReport(d: Dosy, s: Pick<DosySignal, "at" | "from" | "to">, fit: { areas: number[]; decay: Decay }, c: Conditions, checked?: Checked): Report {
  const { decay, areas } = fit;
  const H = d.nucleus === "1H";
  const at = `${minus(s.at.toFixed(H ? 2 : 1))} ppm`;
  const g = d.gradients.slice(0, areas.length).map((v) => Math.abs(v) * (d.how.strength ?? 1));
  const time = timeOf(d);
  const b = factorsOf(d);
  const [weak, strong] = [Math.min(...b), Math.max(...b)];
  const two = decay.species.length === 2;
  const { slow } = decay;
  const fitted = b.slice(0, areas.length);
  const better = twoKinds(fitted, areas, two ? fitDecay(fitted, areas) : decay);
  const results: Report["results"] = [];
  const steps: string[] = [];
  const names = two ? ["Fast molecules", "Slow molecules"] : [""];
  decay.species.forEach((q, i) => {
    const size = sizeOf(q.D, d, c);
    const of = names[i] && `${names[i]}: `;
    results.push({ name: `${of}D`.replace(/: D$/, ", D"), value: `${coefficientText(q.D, q.error)} m^{2}/s` });
    if (size.diameter !== undefined) results.push({ name: names[i] ? `${names[i]}, diameter` : "Diameter", value: `${size.diameter.toPrecision(3)} nm`, note: "of a ball that moves as fast" });
    if (size.mass !== undefined && !two) results.push({ name: "Molar mass", value: `about ${Number(size.mass.toPrecision(2))} g/mol`, note: "an estimate for small molecules" });
  });
  if (slow) results.push({ name: "Share of the slow ones", value: `${shareText(slow)}%`, note: "of the integral at " + at });

  steps.push(
    `The signal at ${at} was integrated from ${minus(s.to.toFixed(H ? 2 : 1))} to ${minus(s.from.toFixed(H ? 2 : 1))} ppm in each of the ${areas.length} spectra.`,
    `\u0394\u2032 = ${timeText(d)} = ${(time * 1e3).toFixed(2)} ms, with \u0394 = ${ms(d.wait)}, \u03b4 = ${ms(d.pulse)}${d.way === "bipolar" ? ` (both pulses of a pair) and \u03c4 = ${ms(d.gap)} between them` : ""}${d.lean ? `, and \u03b1 = ${d.lean}: the pulses of a pair have gradients of (1 + \u03b1)g and (1 \u2212 \u03b1)g` : ""}.`,
    ...(d.how.strength === undefined ? [] : [`The gradients are taken as ${(100 * d.how.strength).toFixed(1)}% of what the file says${d.how.scaledBy ? `, from ${d.how.scaledBy}` : ""}.`]),
    `B = (\u03b3g\u03b4)^{2}\u0394\u2032, with \u03b3 = ${(gammaOf(d.nucleus) / 1e8).toFixed(4)} \u00d7 10^{8} rad s^{\u22121} T^{\u22121} for ${nucleusText(d.nucleus)} and g from ${(100 * Math.min(...g)).toFixed(1)} to ${(100 * Math.max(...g)).toFixed(1)} G/cm, goes from ${(weak / 1e9).toPrecision(3)} to ${(strong / 1e9).toPrecision(3)} \u00d7 10^{9} s/m^{2}.`,
    two ? `I = I_{1} exp(\u2212D_{1}B) + I_{2} exp(\u2212D_{2}B) was fitted to the integrals by least squares.` : `I = I_{0} exp(\u2212DB) was fitted to the integrals by least squares. They scatter by ${(100 * decay.scatter).toPrecision(2)}% of I_{0} around the curve.`,
  );
  if (checked) steps.push(`HDO, at ${checked.at.toFixed(2)} ppm, has D = ${inTens(checked.D)} \u00d7 10^{\u221210} m^{2}/s in this spectrum. In pure D_{2}O at ${degrees(checked.temperature)} it is ${inTens(checked.should)}.`);
  if (c.temperature && c.viscosity) {
    const D = decay.species[decay.species.length - 1].D;
    steps.push(
      `Viscosity: ${(1000 * c.viscosity).toPrecision(3)} mPa s at ${c.temperature.toFixed(1)} K${c.known && d.solvent ? `, that of ${d.solvent === "H2O/D2O" ? `a mixture of ${100 * LIGHT}% H_{2}O and ${100 - 100 * LIGHT}% D_{2}O` : `pure ${SOLVENT[d.solvent]?.text ?? d.solvent}`}` : ""}.`,
      `Diameter: d = k_{B}T/(3\u03c0\u03b7D) = 1.3806 \u00d7 10^{\u221223} \u00d7 ${c.temperature.toFixed(1)}/(3\u03c0 \u00d7 ${(1000 * c.viscosity).toPrecision(3)} \u00d7 10^{\u22123} \u00d7 ${(D * 1e10).toPrecision(3)} \u00d7 10^{\u221210}) m = ${(2 * radiusOf(D, c.temperature, c.viscosity) * 1e9).toPrecision(3)} nm${two ? " for the slow ones" : ""}.`,
    );
  }
  const slowest = decay.species[decay.species.length - 1].D;
  const left = Math.exp(-slowest * (strong - weak));
  const ofViscosity = !c.known ? [] : d.solvent === "D2O" ? [CITE.assael] : d.solvent === "H2O/D2O" ? [CITE.kestin, CITE.assael] : [CITE.evans];
  const weighed = results.some((q) => q.name === "Molar mass");
  const sources: Source[] = [...new Set([CITE.stejskal, CITE.sinnaeve, ...ofViscosity, ...(weighed ? [CITE.evans] : []), ...(checked || d.how.scaledBy?.startsWith("HDO") ? [CITE.mills] : [])])];
  const calibrated = d.how.strength !== undefined;
  const doubt = checked && doubtOf(d, checked);
  const off = (f: Decay) => (f.scatter < 1e-4 ? "less than 0.01%" : `${(100 * f.scatter).toPrecision(2)}%`);
  const known = better?.species.every((q) => q.error < 0.5 * q.D);
  const cautions = [
    ...(!two && better ? [`One kind of molecule doesn\u2019t fit well: the points are ${off(decay)} of I_{0} off its curve, and ${off(better)} off that of two kinds. ${known ? `With two, D is ${better.species.map((q) => `(${withError(q.D, q.error)})`).join(" and ")} \u00d7 10^{\u221210} m^{2}/s, and (${shareText(better.slow!)})% of the signal belongs to the slower one. Tick \u201cTwo kinds\u201d to use them.` : "These data can\u2019t say how fast each of the two is, so D is less certain than the fit says."}`] : []),
    ...(doubt ? [doubt] : []),
    ...(left > 0.7 ? [`Even with the strongest gradient, ${(100 * left).toFixed(0)}% of the ${two ? "slow part" : "signal"} is left, so D is less certain than the fit says. Use stronger or longer gradients, or a longer \u0394.`] : []),
    ...(!two && !better && decay.scatter > 0.02 ? ["The points scatter widely around the curve. The signal can be weak, or two kinds of molecules can have a signal at this shift."] : []),
    ...(two && !better && decay.species.some((q) => q.error > 0.25 * q.D) ? ["The two kinds of molecules can hardly be told apart in these data. One kind may do as well."] : []),
    ...(two ? ["The shares hold if both kinds relax equally fast. Bound molecules often relax faster, and then their share is too low."] : []),
    ...(d.unknown?.length ? [`The file doesn\u2019t say ${d.unknown.map((k) => (k === "pulse" ? "\u03b4" : "\u0394")).join(" or ")}, so ${d.unknown.length > 1 ? "usual values were" : "a usual value was"} taken. D is wrong until you type in the right one${d.unknown.length > 1 ? "s" : ""}.`] : []),
    ...(d.guessed === "steps" && calibrated ? ["The file doesn\u2019t say in which steps the gradients rose. Even steps were taken, so D can still be wrong for molecules that are much faster or slower than the one used for the calibration."] : []),
    ...(d.guessed && !calibrated ? ["The file doesn\u2019t say how strong the gradients of the probe are, so a usual value was taken. Measure a substance with a known D to calibrate them."] : !calibrated && !checked ? ["D is as good as the calibration of the gradients. A substance with a known D shows how good that is."] : []),
    "Convection in the tube makes D too high. Measure again with another \u0394: without convection, D stays the same.",
  ];
  const own = decay.species.map((q) => `${coefficientText(q.D, q.error)} m^{2}/s`);
  return {
    results,
    steps,
    cautions,
    sources,
    written: {
      result: two ? `The signal at ${at} decays with ~{D} = ${own[0]} and ${own[1]}, and (${shareText(slow!)})% of it belongs to the species that diffuses more slowly.` : `The signal at ${at} decays with ~{D} = ${own[0]}${results[1]?.name === "Diameter" ? `, which corresponds to a hydrodynamic diameter of ${results[1].value}` : ""}.`,
      method: [
        { text: `Diffusion coefficients ~{D} of single signals were obtained by fitting the Stejskal\u2013Tanner equation, ${italics("I = I_{0} exp(\u2212D(\u03b3g\u03b4)^{2}~{\u0394}\u2032)")}, to their integrals${two ? ", or the sum of two such decays where two species share a signal" : ""}.`, cites: [CITE.stejskal, CITE.sinnaeve] },
        ...(c.temperature && c.viscosity ? [{ text: `Hydrodynamic diameters were calculated with the Stokes\u2013Einstein equation, for a viscosity of ${(1000 * c.viscosity).toPrecision(3)} mPa s at ${c.temperature.toFixed(1)} K.`, ...(c.known && { cites: ofViscosity }) }] : []),
      ],
    },
  };
}
