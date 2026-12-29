import { AREA, areaFactor, fitBands, fitFrom, MOST, type BandFit, type Baseline, type FittedBand, type Shape } from "./bandfit";
import { findBands } from "./bands";
import { absorbance, opaque, treated } from "./infrared";
import { list, scaledTitle } from "./labels";
import { withError } from "./lifetime";
import { findFeatures, flatTop, measurePeak, stretchOf } from "./peak";
import { toUnit, usable, type Points } from "./process";
import { CITE } from "./sources";
import type { Spectrum, XUnit } from "./types";
import { convertX, HC_EV_NM, isInfrared, isPhoton, jacobian } from "./units";
import { figure, impossible, type Report } from "./working";

/* Fitting the overlapping bands of one spectrum: what to fit, where to start, and the working. */

type Trace = Pick<Spectrum, "name" | "x" | "y" | "xUnit" | "yUnit" | "kind" | "yTitle"> & { raw?: Points };

export interface OverlapInput {
  trace: Trace;
  shape: Shape;
  baseline: Baseline;
  /** Left out, there are as many bands as can be seen. */
  n?: number;
  /** In the unit of `axisOf`. */
  range?: [number, number];
  /** Positions to start from, typed by the user. */
  at?: number[];
}

export interface Overlap {
  /** With one band, two bands and so on, or only the fit from typed positions. */
  fits: BandFit[];
  /** The one to show, as a place in `fits`. */
  chosen: number;
  range: [number, number];
  unit: XUnit;
  /** How many bands can be seen without fitting. */
  seen: number;
}

const isLight = (t: Pick<Trace, "kind">) => t.kind === "transmittance" || t.kind === "reflectance";
const isSigned = (t: Pick<Trace, "kind">) => t.kind === "cd" || t.kind === "g";

/** Bands have simple shapes on an energy axis. In nm they don't. */
export const axisOf = (t: Trace): XUnit => (isInfrared(t) ? "cm-1" : isPhoton(t.xUnit) ? "eV" : t.xUnit);
export const unitName = (u: XUnit): string => (u === "eV" ? "eV" : u === "cm-1" || u === "raman" ? "cm^{\u22121}" : "");
export const usualShape = (t: Trace): Shape => (isPhoton(t.xUnit) && !isInfrared(t) ? "gauss" : "voigt");

const prepared = new WeakMap<Float64Array, { kind: Trace["kind"]; points: Points }>();

/** The readings to fit: on an energy axis, as absorbance where light was measured, and without those that had no light. */
export function toFit(t: Trace): Points {
  const had = prepared.get(t.y);
  if (had?.kind === t.kind) return had.points;
  let p: Points;
  if (isInfrared(t)) {
    const a = treated(t, "absorbance", false);
    const bad = a.kind === "absorption" ? opaque(a) : [];
    p = only(a, (i) => !bad[i]);
  } else {
    const s = isLight(t) ? { ...t, y: absorbance(t), kind: "absorption" as const } : t;
    p = only(toUnit(usable(s).trace, axisOf(t)), () => true);
  }
  prepared.set(t.y, { kind: t.kind, points: p });
  return p;
}

function only(p: Points, keep: (i: number) => boolean): Points {
  const at = [...p.x.keys()].filter((i) => keep(i) && Number.isFinite(p.y[i]));
  return { x: Float64Array.from(at, (i) => p.x[i]), y: Float64Array.from(at, (i) => p.y[i]) };
}

/** Stretches inside the range where no light came through, so that no reading there could be used. */
function gaps(t: Trace, [lo, hi]: [number, number]): [number, number][] {
  if (!isInfrared(t)) return [];
  const a = treated(t, "absorbance", false);
  const kept = new Set(toFit(t).x);
  const out: [number, number][] = [];
  for (let i = 0, open = false; i < a.x.length; i++) {
    const gone = a.x[i] >= lo && a.x[i] <= hi && !kept.has(a.x[i]);
    if (gone && open) out[out.length - 1][1] = a.x[i];
    else if (gone) out.push([a.x[i], a.x[i]]);
    open = gone;
  }
  return out;
}

/** How wide a band is taken to be when it can't be measured, because it is a shoulder or sits on an edge. */
const USUAL = { eV: 0.12, other: 12 };

/** Bands that can be seen, the clearest first, with rough widths. */
function visible(t: Trace): { at: number; width: number; weight: number }[] {
  const unit = axisOf(t);
  if (isInfrared(t)) return findBands(t).map((b) => ({ at: b.x, width: b.fwhm ?? USUAL.other, weight: b.prominence })).sort((a, b) => b.weight - a.weight);
  const p = toFit(t);
  const source = isLight(t) ? { ...t, ...p, xUnit: unit, kind: "absorption" as const } : t;
  // the fit has to follow the readings also where the light ends
  return findFeatures(source, true)
    .map((f) => {
      const as = (x: number) => (isPhoton(source.xUnit) ? convertX(x, source.xUnit, unit) : x);
      const at = as(f.at);
      const m = f.type === "shoulder" ? null : measurePeak(p, at, f.type === "trough" ? -1 : 1, 0, undefined, stretchOf(f, as));
      const width = m?.low !== undefined && m.high !== undefined ? m.high - m.low : unit === "eV" ? USUAL.eV : (p.x[p.x.length - 1] - p.x[0]) / 30;
      return { at: m?.x ?? at, width, weight: f.type === "shoulder" ? 0 : f.prominence };
    })
    .sort((a, b) => b.weight - a.weight);
}

/** The stretch that holds the bands: all of them, or in infrared and Raman the strongest and those that run into it. */
export function suggestStretch(t: Trace): [number, number] | null {
  const p = toFit(t);
  if (p.x.length < 9) return null;
  const ends: [number, number] = [p.x[0], p.x[p.x.length - 1]];
  const seen = visible(t);
  if (!seen.length) return ends;
  const around = seen.map((b): [number, number] => [b.at - 1.7 * b.width, b.at + 1.7 * b.width]);
  let [lo, hi] = around[0];
  const near = axisOf(t) === "eV" ? Infinity : 0;
  for (let grew = true; grew; ) {
    grew = false;
    for (const [a, b] of around) {
      if (a > hi + near || b < lo - near || (a >= lo && b <= hi)) continue;
      [lo, hi, grew] = [Math.min(lo, a), Math.max(hi, b), true];
    }
  }
  return [Math.max(lo, ends[0]), Math.min(hi, ends[1])];
}

/** The stretch for bands that the user named. Against energy it still holds the other bands that can be seen. */
function around(t: Trace, at: number[]): [number, number] | null {
  const p = toFit(t);
  if (p.x.length < 9) return null;
  const energy = axisOf(t) === "eV";
  const [lo, hi] = [Math.min(...at), Math.max(...at)];
  const beside = Math.max(2 * (energy ? USUAL.eV : USUAL.other), 0.5 * (hi - lo));
  const all = energy ? suggestStretch(t)! : [lo, hi];
  return [Math.max(Math.min(lo - beside, all[0]), p.x[0]), Math.min(Math.max(hi + beside, all[1]), p.x[p.x.length - 1])];
}

const within = (p: Points, [lo, hi]: [number, number]): Points => {
  let a = p.x.findIndex((v) => v >= lo);
  if (a < 0) a = p.x.length;
  let b = p.x.length;
  while (b > a && p.x[b - 1] > hi) b--;
  return { x: p.x.subarray(a, b), y: p.y.subarray(a, b) };
};

/** Emission in counts per nm is rescaled for energy, and that bends a flat background. */
export const bent = (t: Trace): boolean => t.kind === "emission" && t.xUnit === "nm";

/** A level and a slope in the recorded readings, rescaled as those were. */
function recorded(t: Trace, { x }: Points): Float64Array[] | undefined {
  if (!bent(t)) return undefined;
  const nm = x.map((v) => convertX(v, axisOf(t), "nm"));
  const [mid, half] = [(nm[0] + nm[nm.length - 1]) / 2, (nm[0] - nm[nm.length - 1]) / 2];
  const by = nm.map((v) => jacobian(v, "nm", axisOf(t)));
  return [by, by.map((v, i) => (v * (nm[i] - mid)) / half)];
}

/** Fit the overlapping bands of a trace, or say why it can't be done. */
export function overlap(o: OverlapInput): Overlap | string {
  const range = o.range ?? (o.at?.length ? around(o.trace, o.at) : suggestStretch(o.trace));
  const p = range && within(toFit(o.trace), range);
  if (!range || !p || p.x.length < 9) return "There are too few readings in this range to fit.";
  const seen = visible(o.trace).filter((b) => b.at >= range[0] && b.at <= range[1]);
  const input = { shape: o.shape, baseline: o.baseline, signed: isSigned(o.trace), seen: seen.map((b) => b.at), under: recorded(o.trace, p) };
  const unit = axisOf(o.trace);
  if (o.at?.length) {
    const from = o.at.filter((v) => v > range[0] && v < range[1]);
    if (from.length < o.at.length) return `Some of the positions to start from lie outside ${figure(range[0])} to ${figure(range[1])} ${unitName(unit)}, the range to fit.`;
    const fit = fitFrom(p, input, from);
    return fit ? { fits: [fit], chosen: 0, range, unit, seen: seen.length } : `There can be up to ${MOST} bands, with at least three readings for each.`;
  }
  const n = Math.min(o.n ?? Math.max(1, seen.length), MOST);
  // the same table whichever fit is chosen, because each fit also learns from the larger ones
  const fits = fitBands(p, input, Math.min(MOST, Math.max(5, seen.length + 1)));
  if (!fits.length) return "This range can't be fitted.";
  return { fits, chosen: Math.min(n, fits.length) - 1, range, unit, seen: seen.length };
}

export const SHAPE_NAME: Record<Shape, string> = { gauss: "Gaussian", lorentz: "Lorentzian", voigt: "pseudo-Voigt" };
const EQUATION: Record<Shape, string> = {
  gauss: "A Gaussian band is h exp(\u22124 ln2 (x \u2212 x_{0})^{2}/w^{2})",
  lorentz: "A Lorentzian band is h/(1 + 4(x \u2212 x_{0})^{2}/w^{2})",
  voigt: "A pseudo-Voigt band is a mixture of a Lorentzian, h/(1 + 4(x \u2212 x_{0})^{2}/w^{2}), and a Gaussian, h exp(\u22124 ln2 (x \u2212 x_{0})^{2}/w^{2}), with the same share of each in every band",
};
const WORD = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight"];
export const baselineInWords = (t: Trace, b: Baseline): string => (b === "none" ? "" : bent(t) ? `a baseline that is ${b === "level" ? "constant" : "straight"} against wavelength` : `a ${b === "level" ? "constant" : "straight"} baseline`);
export const bandsInWords = (n: number, shape: Shape): string => `${WORD[n]} ${SHAPE_NAME[shape]} band${n === 1 ? "" : "s"}`;

/** A value as it is written, with its error where there is one. */
const plusMinus = (v: number, error: number, decimals: number) => (Number.isFinite(error) && error > 0 ? withError(v, Math.max(error, 0.5 * 10 ** -decimals)) : v.toFixed(decimals)).replace("-", "\u2212");

/** Position and width as text, in the units people quote: eV with meV, or cm⁻¹. */
export function inWords(b: FittedBand, unit: XUnit): { at: string; width: string; nm?: string } {
  if (unit !== "eV") return { at: `${plusMinus(b.x.v, b.x.error, 1)} ${unitName(unit)}`.trim(), width: `${plusMinus(b.width.v, b.width.error, 1)} ${unitName(unit)}`.trim() };
  return { at: `${plusMinus(b.x.v, b.x.error, 4)} eV`, width: `${plusMinus(1000 * b.width.v, 1000 * b.width.error, 0)} meV`, nm: `${(HC_EV_NM / Number(b.x.v.toFixed(4))).toFixed(1)} nm` };
}

/** Noise alone can give a second band up to ten times as high as its own error, but never one with much of the area. */
export const isNoise = (b: FittedBand): boolean => b.share < 0.01 && !(Math.abs(b.height.v) > 10 * b.height.error);

export function overlapReport(o: OverlapInput, r: Overlap): Report {
  const f = r.fits[r.chosen];
  const { bands } = f;
  const n = bands.length;
  const u = unitName(r.unit);
  const where = (v: number) => (r.unit === "eV" ? v.toFixed(3) : v.toFixed(0));
  const out: Report = { results: [], steps: [], cautions: [], sources: [], written: { result: "", method: [] } };
  const emission = bent(o.trace);
  const base = baselineInWords(o.trace, f.baseline);
  const [lo, hi] = [where(f.x[0]), where(f.x[f.x.length - 1])];

  const by = Number(areaFactor(f.shape, f.mix && Number(f.mix.v.toFixed(3))).toFixed(4));
  const rounded = bands.map((b) => ({ h: figure(b.height.v), w: figure(b.width.v) }));
  const areas = rounded.map(({ h, w }) => figure(by * number(h) * number(w)));
  const sizes = areas.map((a) => a.replace(/^\u2212/, ""));
  const all = sizes.reduce((s, a) => s + number(a), 0);
  const shares = sizes.map((a) => number(a) / all);
  const words = bands.map((b) => inWords(b, r.unit));

  bands.forEach((_, i) => {
    const { at, width, nm } = words[i];
    out.results.push({ name: n === 1 ? "Band" : `Band ${i + 1}`, value: at, note: [nm, `${width} wide`, ...(n > 1 ? [`${(100 * shares[i]).toFixed(0)}% of the area`] : [])].filter(Boolean).join(", ") });
  });

  /* working */
  if (emission) out.steps.push(`Emission is rescaled for energy first: each reading in counts per nm is multiplied by \u03bb^{2}/hc${base ? ", and so is the baseline" : ""}. Only then do the shapes and areas of the bands mean something on this axis.`);
  if (isLight(o.trace)) out.steps.push(`The readings are converted to absorbance first, A = \u2212log_{10}${o.trace.kind === "reflectance" ? "R" : "T"}.`);
  out.steps.push(
    `The model is the sum of ${bandsInWords(n, f.shape)}${base && ` and ${base}`}. ${EQUATION[f.shape]}. Here h is the height, x_{0} the position and w the full width at half maximum.`,
    `It is fitted to ${f.readings} readings from ${lo} to ${hi} ${u}`.trim() + ". Least squares finds the values that make the sum of the squared differences between readings and model as small as it can be, starting from several guesses.",
  );
  if (f.mix) out.steps.push(`The best Lorentzian share is ${plusMinus(f.mix.v, f.mix.error, 3)}, so a band has the area (${f.mix.v.toFixed(3)} \u00d7 ${AREA.lorentz.toFixed(4)} + ${(1 - Number(f.mix.v.toFixed(3))).toFixed(3)} \u00d7 ${AREA.gauss.toFixed(4)}) = ${by.toFixed(4)} times h \u00d7 w.`);
  else out.steps.push(`The area of a ${SHAPE_NAME[f.shape]} band is ${f.shape === "gauss" ? "\u221a(\u03c0/(4 ln2))" : "\u03c0/2"} \u00d7 h \u00d7 w, which is ${by.toFixed(4)} \u00d7 h \u00d7 w.`);
  bands.forEach((_, i) => {
    const label = n === 1 ? "The band" : `Band ${i + 1}`;
    out.steps.push(`${label}: x_{0} = ${words[i].at}, w = ${words[i].width}, h = ${rounded[i].h}. Area = ${by.toFixed(4)} \u00d7 ${rounded[i].h} \u00d7 ${rounded[i].w} = ${areas[i]}.${r.unit === "eV" ? ` In nm: ${HC_EV_NM.toFixed(2)} / ${bands[i].x.v.toFixed(4)} = ${words[i].nm}.` : ""}`);
  });
  if (n > 1) out.steps.push(`Shares of the area: ${sizes.map((a, i) => `${a} / (${sizes.join(" + ")}) = ${shares[i].toFixed(3)}`).join("; ")}.`);
  const [missed, total] = [figure(f.squares), figure(f.spread)];
  out.steps.push(
    `R^{2} = 1 \u2212 (squares left over)/(squares about the mean) = 1 \u2212 ${missed} / ${total} = ${rSquared(f)}.`,
    `The error bars are one standard error. They come from how fast the misfit grows when a value is changed, and are widened by \u221a((1 + r)/(1 \u2212 r)) for the likeness r = ${f.alike.toFixed(2)} between neighbouring residuals. They don't cover the choice of shape, baseline and number of bands, which often matters more.`,
    "More bands always fit better, so a good fit doesn't prove that the bands are real. Add one only where the residuals show it is missing and you can say what it is.",
  );

  /* for a paper */
  const wide = r.unit === "eV" ? "meV" : u;
  const positions = words.map((w) => w.at.replace(` ${u}`, ""));
  const widths = words.map((w) => w.width.replace(` ${wide}`, ""));
  const known = bands.some((b) => Number.isFinite(b.x.error) && b.x.error > 0);
  const each = n > 1 ? ", respectively" : "";
  out.written = {
    result: `${o.trace.name}: ${bandsInWords(n, f.shape)} at ${`${list(positions)} ${u}`.trim()}, with ${n > 1 ? "full widths" : "a full width"} at half maximum of ${`${list(widths)} ${wide}`.trim()}${n > 1 ? ` and ${list(shares.map((s) => `${(100 * s).toFixed(0)}%`))} of the area` : ""}${each}. The fit runs from ${`${lo} to ${hi} ${u}`.trim()}, with ~{R}^{2} = ${rSquared(f)}.`,
    method: [
      { text: `${emission ? "After the Jacobian conversion to photon energy, spectra" : "Spectra"} were fitted by least squares with a sum of ${SHAPE_NAME[f.shape]} bands${base && ` and ${base}`}${r.unit === "eV" ? ", against photon energy" : ""}.`, ...(emission && { cites: [CITE.mooney] }) },
      ...(known ? [{ text: "The uncertainties (\u00b1) are standard errors of the fit and do not include the choice of the model." }] : []),
    ],
  };
  if (emission) out.sources.push(CITE.mooney);

  /* reasons for doubt */
  const say = (text: string) => out.cautions.push(text);
  const name = (i: number) => (n === 1 ? "The band" : `Band ${i + 1}`);
  const span = f.x[f.x.length - 1] - f.x[0];
  const top = Math.max(...bands.map((b) => Math.abs(b.height.v)));
  const tallest = f.total.reduce((m, v, i) => Math.max(m, Math.abs(v), Math.abs(v - f.under[i])), 0);
  const dark = gaps(o.trace, r.range);
  const lost = (b: FittedBand) => dark.some(([a, z]) => b.x.v > a - b.width.v / 4 && b.x.v < z + b.width.v / 4);
  if (dark.length) {
    const cut = bands.flatMap((b, i) => (lost(b) ? [i + 1] : []));
    say(`Almost no light came through from ${list(dark.map(([a, z]) => `${a.toFixed(0)} to ${z.toFixed(0)}`))} ${u}, so the readings there are left out.${cut.length ? ` The top of ${n === 1 ? "the band" : `band${cut.length > 1 ? "s" : ""} ${list(cut.map(String))}`} is missing. Its height and area are calculated from the sides alone and depend on the shape that was chosen. Measure a thinner or more dilute sample.` : ""}`);
  }
  bands.forEach((b, i) => {
    if (isNoise(b)) say(`${name(i)} holds less than 1% of the area and is hardly higher than the noise. The data don't need it, so use fewer bands.`);
    else if (Math.abs(b.height.v) > 3 * tallest && !lost(b)) say(`${name(i)} is ${(Math.abs(b.height.v) / tallest).toFixed(0)} times taller than the data, ${n > 1 ? "and only fits because another band cancels it. Use fewer bands." : "so most of it lies outside the readings or is cancelled by the baseline."}`);
    else if (b.width.v > 1.2 * span) say(`${name(i)} is broader than the range, so it acts as a baseline and not as a band.`);
    else if (b.x.v - f.x[0] < 0.02 * span || f.x[f.x.length - 1] - b.x.v < 0.02 * span) say(`${name(i)} sits at the end of the range, so half of it is a guess. Widen the range if you can.`);
    // a fit to noise alone finds one band up to four times as high as its error
    else if (!(b.x.error < 0.25 * b.width.v && b.height.error < (n > 1 ? 0.5 : 0.2) * Math.abs(b.height.v))) say(`${name(i)} is poorly fixed by the data${n > 1 ? ": it overlaps so much with the others that they can trade places. Use fewer bands, or a narrower choice of shape." : ", so there may be no band here, or not all of it. Try another range or baseline."}`);
  });
  if (f.alike > 0.8 && f.scatter > 0.004 * top) say(`The residuals run in waves, so the model misses something: another band, a different shape, or the baseline.`);
  out.cautions.push(...impossible(o.trace));
  const flat = isInfrared(o.trace) ? undefined : flatTop({ raw: o.trace.raw, ...within(o.trace, isPhoton(o.trace.xUnit) ? ([convertX(r.range[0], r.unit, o.trace.xUnit), convertX(r.range[1], r.unit, o.trace.xUnit)].sort((a, b) => a - b) as [number, number]) : r.range) });
  if (flat) say("The top is flat, with several readings of the same value, so the detector was probably saturated. The bands are then too low and too wide.");
  const most = Math.max(...f.total);
  if ((o.trace.kind === "absorption" || isLight(o.trace)) && !dark.length && most > 2 && !scaledTitle(o.trace)) say(`The absorbance goes up to ${figure(most, 3)}. Above about 2, stray light makes most instruments read too low, and the bands come out too low and too wide.`);
  if (o.trace.kind === "absorption" && r.unit === "eV" && Math.max(...f.under) < 0.5 * f.total[f.total.length - 1] && f.total[f.total.length - 1] > 0.6 * Math.max(...f.total)) say("The absorption keeps rising at the high-energy end of the range. A constant or a straight line doesn't describe such a rise, so the areas depend strongly on where the range ends.");
  return out;
}

/** Read back a number written by `figure`, so that sums can be done with what the reader sees. */
const number = (s: string) => Number(s.replaceAll("\u2212", "-").replace(/ \u00d7 10\^\{(.*)\}/, "e$1"));

/** With enough nines to tell good fits apart. */
export function rSquared(f: Pick<BandFit, "squares" | "spread">): string {
  const left = f.spread > 0 ? number(figure(f.squares)) / number(figure(f.spread)) : 0;
  const decimals = left > 0 ? Math.min(Math.max(3, 1 - Math.floor(Math.log10(left))), 6) : 3;
  return (1 - left).toFixed(decimals).replace("-", "\u2212");
}
