import { MDEG_PER_DELTA_A } from "../readers/jasco";
import { noise } from "./fit";
import { italics } from "./ink";
import { withError } from "./lifetime";
import { toUnit, usable, valueAt, type Points } from "./process";
import { CITE } from "./sources";
import type { Spectrum } from "./types";
import { figure, type Report } from "./working";

type Trace = Pick<Spectrum, "name" | "x" | "y" | "xUnit" | "kind">;

export interface GInput {
  /** In mdeg. */
  cd: Trace;
  absorbance: Trace;
  /** Detector voltage recorded with the CD. */
  ht?: Trace;
  /** Scans of the solvent, taken off first. */
  cdBlank?: Trace;
  absorbanceBlank?: Trace;
  /** Set both to zero at this wavelength. */
  zeroAt?: number;
  /** Absorbance is multiplied by this when it was measured in another cell or dilution. */
  factor: number;
  /** Leave out readings where the absorbance is lower than this. */
  least: number;
}

/** Above this the detector gets too little light, by JASCO's own advice for its J-1000 series. */
export const HT_LIMIT = 700;

/** The detector voltage recorded with a CD trace. If a file holds several, they stand in the same order. */
export function voltageOf<T extends Pick<Spectrum, "kind" | "source">>(cd: T, all: T[]): T | undefined {
  const [cds, voltages] = ["cd", "ht"].map((kind) => all.filter((t) => t.kind === kind && t.source === cd.source));
  return cds.length === voltages.length ? voltages[cds.indexOf(cd)] : undefined;
}

/** Say so where too little light reached the detector for a band of a CD trace. `at` is in nm. */
export function tooDark(ht: Trace | undefined, at: number, what: string): string[] {
  const volts = ht ? valueAt(toUnit(ht, "nm"), at) : NaN;
  return volts >= HT_LIMIT ? [`At ${at.toFixed(0)} nm the detector voltage was ${volts.toFixed(0)} V. Above ${HT_LIMIT} V too little light arrives, so this ${what} may not be real.`] : [];
}

export interface GSpectrum extends Points {
  /** CD and absorbance as used, on the same wavelengths. */
  cd: Float64Array;
  a: Float64Array;
  /** Readings left out because of low absorbance and of high detector voltage. */
  weak: number;
  dark: number;
  /** Scatter of single readings of the CD, in mdeg, and how many times more of it stays in a mean because neighbours are alike. */
  scatter: number;
  alike: number;
}

/** Instruments average while they scan, mostly over less than this, in nm. */
const APART = 3;

/**
 * Neighbouring readings that share light differ too little, and so tell too little of the scatter. Readings further apart
 * tell all of it, but also differ by the bend of the bands. Fourth differences take that off.
 */
function scatterOf({ x, y }: Points): { scatter: number; alike: number } {
  const v = y.filter(Number.isFinite);
  const near = noise(v);
  const lag = Math.max(1, Math.round((APART * (x.length - 1)) / (x[x.length - 1] - x[0])));
  const bends = v.slice(lag, -lag).map((q, i) => v[i] - 2 * q + v[i + 2 * lag]);
  const far = noise(bends, lag) * Math.sqrt(6 / 70);
  return far > near ? { scatter: far, alike: far / near } : { scatter: near, alike: 1 };
}

/** Subtract a blank and the value at one wavelength. NaN where the blank wasn't measured. */
function corrected(s: Trace, blank: Trace | undefined, zeroAt: number | undefined): Points {
  const p = toUnit(usable(s).trace, "nm");
  const b = blank && toUnit(blank, "nm");
  const y = p.y.map((v, i) => v - (b ? valueAt(b, p.x[i]) : 0));
  const zero = zeroAt === undefined ? 0 : near({ x: p.x, y }, zeroAt);
  return { x: p.x, y: y.map((v) => v - zero) };
}

/** Mean of the readings within 2 nm, which is steadier than one reading. */
function near(p: Points, x: number, half = 2): number {
  let [s, n] = [0, 0];
  for (let i = 0; i < p.x.length; i++) {
    if (Math.abs(p.x[i] - x) > half + 1e-9 || !Number.isFinite(p.y[i])) continue;
    s += p.y[i];
    n++;
  }
  return n ? s / n : NaN;
}

/** g = ΔA/A at every wavelength of the CD trace where it means something. */
export function gSpectrum(o: GInput): GSpectrum | string {
  const cd = corrected(o.cd, o.cdBlank, o.zeroAt);
  const abs = corrected(o.absorbance, o.absorbanceBlank, o.zeroAt);
  if (cd.y.every(Number.isNaN) || abs.y.every(Number.isNaN)) return "The zero wavelength or a solvent scan lies outside these traces.";
  const ht = o.ht && toUnit(o.ht, "nm");
  const keep: { x: number; g: number; cd: number; a: number }[] = [];
  let [weak, dark, both] = [0, 0, 0];
  for (let i = 0; i < cd.x.length; i++) {
    const x = cd.x[i];
    const a = valueAt(abs, x) * o.factor;
    if (!Number.isFinite(a) || !Number.isFinite(cd.y[i])) continue;
    both++;
    if (ht && valueAt(ht, x) >= HT_LIMIT) dark++;
    else if (!(a >= o.least) || a <= 0) weak++;
    else keep.push({ x, g: cd.y[i] / MDEG_PER_DELTA_A / a, cd: cd.y[i], a });
  }
  if (!both) return "The CD and absorbance traces don't cover the same wavelengths.";
  if (keep.length < 5) return dark > weak ? `The detector voltage is above ${HT_LIMIT} V almost everywhere, so there is no usable CD here.` : "The absorbance is too low almost everywhere to divide by. Lower the limit only if you trust the baseline.";
  const pick = (k: "x" | "g" | "cd" | "a") => Float64Array.from(keep, (v) => v[k]);
  return { x: pick("x"), y: pick("g"), cd: pick("cd"), a: pick("a"), weak, dark, ...scatterOf(cd) };
}

export interface GAt {
  x: number;
  cd: number;
  a: number;
  g: number;
}

/** g is nearly always small, so it is written with a power of ten and keeps its last zeros. */
export function gText(v: number, digits = 3): string {
  if (v === 0 || Math.abs(v) >= 0.1) return figure(v, digits);
  const [m, e] = v.toExponential(digits - 1).split("e");
  return `${m} \u00d7 10^{${Number(e)}}`.replace(/-/g, "\u2212");
}

/** With its error, as (1.23 ± 0.04) × 10⁻³. */
function gWithError(v: number, error: number): string {
  if (!(error > 0)) return gText(v);
  const power = v === 0 || Math.abs(v) >= 0.1 ? 0 : Math.floor(Math.log10(Math.abs(v)));
  const text = withError(v / 10 ** power, error / 10 ** power).replace("-", "\u2212");
  return power ? `(${text}) \u00d7 10^{\u2212${-power}}` : text;
}

/** g at one wavelength, from the mean of the readings around it. */
export function gAt(s: GSpectrum, x: number): GAt | null {
  const [cd, a] = [near({ x: s.x, y: s.cd }, x), near({ x: s.x, y: s.a }, x)];
  return Number.isFinite(cd) && Number.isFinite(a) ? { x, cd, a, g: cd / MDEG_PER_DELTA_A / a } : null;
}

export function gReport(o: GInput, s: GSpectrum, x: number): Report | null {
  const v = gAt(s, x);
  if (!v) return null;
  const theta = Number(v.cd.toPrecision(4));
  const a = Number(v.a.toPrecision(4));
  const delta = theta / MDEG_PER_DELTA_A;
  const g = delta / a;
  const count = s.x.reduce((n, q) => n + Number(Math.abs(q - x) <= 2 + 1e-9), 0);
  const error = (s.scatter * Math.min(1, s.alike / Math.sqrt(count))) / MDEG_PER_DELTA_A / v.a;
  const at = `${x.toFixed(1)} nm`;
  const out: Report = {
    results: [
      { name: `g at ${at}`, value: gText(g), note: error > 0 ? `\u00b1 ${gText(error, 1)} from noise in the CD` : undefined },
      { name: "CD", value: `${figure(theta, 3)} mdeg` },
      { name: "Absorbance", value: figure(a, 3) },
    ],
    steps: [],
    cautions: [],
    sources: [],
    written: {
      result: `${o.cd.name}: ~{g} = ${gWithError(g, error)} at ${at}.`,
      method: [
        { text: `The dissymmetry factor is ${italics("g = \u0394A/A")}, with ${italics("\u0394A = \u03b8")}/${MDEG_PER_DELTA_A} for the CD signal ~{\u03b8} in mdeg.`, cites: [CITE.jasco] },
        ...(o.cdBlank || o.absorbanceBlank ? [{ text: `A solvent blank was subtracted from the ${[o.cdBlank && "CD", o.absorbanceBlank && "absorbance"].filter(Boolean).join(" and the ")} first.` }] : []),
        ...(o.zeroAt !== undefined ? [{ text: `Both were set to zero at ${figure(o.zeroAt)} nm.` }] : []),
        ...(o.factor !== 1 ? [{ text: `Absorbance was multiplied by ${o.factor}, because [it was measured in another cell or at another dilution].` }] : []),
        { text: `Values are means over the readings within 2 nm${error > 0 ? ", and their uncertainties (\u00b1) are standard errors from the noise in the CD" : ""}. Readings with an absorbance below ${o.least}${o.ht ? ` or a detector voltage of ${HT_LIMIT} V or more` : ""} were excluded.`, cites: o.ht ? [CITE.jascoTips] : undefined },
      ],
    },
  };
  const first = [o.cdBlank && `the solvent scan ${o.cdBlank.name} is subtracted from the CD`, o.absorbanceBlank && `the solvent scan ${o.absorbanceBlank.name} is subtracted from the absorbance`, o.zeroAt !== undefined && `both are set to zero at ${figure(o.zeroAt)} nm`].filter(Boolean);
  if (first.length) out.steps.push(`First, ${first.join(", and ")}.`);
  out.steps.push(
    `CD at ${at} is \u03b8 = ${figure(theta)} mdeg, the mean of the ${count} readings within 2 nm.`,
    `The spectrometer measures \u0394A = A_{L} \u2212 A_{R}, the difference in absorbance between left- and right-circularly polarised light, and shows it as an angle: \u03b8 (mdeg) = ${MDEG_PER_DELTA_A} \u00d7 \u0394A. So \u0394A = ${figure(theta)} / ${MDEG_PER_DELTA_A} = ${figure(delta)}.`,
    o.factor === 1 ? `Absorbance at ${at} is A = ${figure(a)}.` : `Absorbance at ${at}, multiplied by ${o.factor} for the different cell or dilution, is A = ${figure(a)}.`,
    `g = \u0394A/A = ${figure(Number(delta.toPrecision(5)), 5)} / ${figure(a)} = ${gText(g, 4)}.`,
    `g is ${g < 0 ? "negative, so right" : "positive, so left"}-circularly polarised light is absorbed more strongly here. Because g is a ratio, it doesn't depend on concentration or path length, as long as both were the same for the two measurements.`,
    `The \u00b1 is one standard error and covers only the noise in the CD. Instruments average while they scan, which makes neighbouring readings alike, so the noise is taken from readings ${APART} nm apart. A baseline that drifts between scans is often the larger error, so repeat the measurement if the size of g matters.`,
  );
  out.sources.push(JASCO_THEORY);

  const say = (text: string) => out.cautions.push(text);
  if (Math.abs(g) > 0.1) say(`A g-factor of ${gText(g, 2)} is very large. Check that the CD is in mdeg and that the absorbance is from the same solution.`);
  if (v.a > 2) say(`An absorbance of ${figure(a, 2)} lets through less than 1% of the light, so both numbers are unreliable here. Dilute the sample.`);
  if (Math.abs(theta) < 3 * s.scatter) say("The CD here is no larger than the noise.");
  const far = longEnd(corrected(o.absorbance, o.absorbanceBlank, o.zeroAt)) * o.factor;
  if (o.zeroAt === undefined && far > 0.1 * v.a) say(`The absorbance is still ${figure(far, 2)} at the long-wavelength end. If the sample doesn't absorb there, that is scattering or a baseline offset, and it makes g too small. Set both to zero at a wavelength where nothing absorbs.`);
  if (s.dark) {
    say(`${s.dark} ${s.dark === 1 ? "reading is" : "readings are"} left out because the detector voltage was ${HT_LIMIT} V or more, where too little light reaches the detector.`);
    out.sources.push(JASCO_TIPS);
  }
  if (!o.ht) say("There is no detector (HT) voltage for this CD trace, so readings where too little light got through can't be spotted.");
  return out;
}

/** Mean absorbance over the last 10 nm. */
function longEnd(p: Points): number {
  const end = p.x[p.x.length - 1];
  return near(p, end - 5, 5);
}

const JASCO_THEORY = { ...CITE.jasco, text: "CD units: JASCO, Circular dichroism spectroscopy" };
const JASCO_TIPS = { ...CITE.jascoTips, text: "Detector voltage limit: JASCO, CD tips and tricks" };
