import { asRecorded, careFor, clearest, findFeatures, flatBackground, flatTop, measurePeak, NEXT, stretchOf, type Feature, type Peak } from "./peak";
import { list, scaledTitle } from "./labels";
import { noise } from "./fit";
import { italics } from "./ink";
import { doneOf, type Prep } from "./prepare";
import { partsOut, stepsIn, toUnit, usable, valueAt, withoutSteps, type Points } from "./process";
import { sampleIn } from "./samples";
import { CITE, type Source } from "./sources";
import type { Table } from "./tables";
import { canTauc, fitEdge, inDoubt, isGap, isPercent, lifted, ONSET, onset, suggestRange, tauc, type Edge, type Transition } from "./tauc";
import type { Recorded, Spectrum, XUnit } from "./types";
import { convertX, HC_EV_NM, isPhoton } from "./units";
import { emitted, lightFor, lostIn, relativeYield, type Emitted, type Lost, type Solution, type Standard } from "./yield";

/** An answer with the working behind it. Text can hold `_{}` and `^{}` for sub- and superscripts. */
export interface Report {
  results: { name: string; value: string; note?: string }[];
  /** What a table of many samples lists in place of the results: more of the numbers, with a digit more to go on counting with. */
  table?: { name: string; value: string }[];
  steps: string[];
  /** Reasons to doubt the answer. */
  cautions: string[];
  sources: Source[];
  /** For a paper or a report: what was found, and how. */
  written: Written;
}

export interface Sentence {
  text: string;
  cites?: Source[];
}

export interface Written {
  /** Belongs to one sample, so the range that was fitted goes here. */
  result: string;
  /** What there is to doubt about the result, which goes wherever the result goes. */
  doubts?: string[];
  /** True of every sample measured this way, so that repeats can be left out. */
  method: Sentence[];
  /** The wavelength in nm that this was told for the light of these spectra, which is true of them in all of the text. */
  excited?: { at: number; of: Pick<Cuvette["emission"], "name" | "fixed" | "prep">[] };
  /** The area in cm\u00b2 that this took for the electrode of its traces. */
  electrode?: number;
  /** The path length in cm that this took for the cells of its traces. */
  path?: number;
  /** The traces that were measured, filled in where the text is put together. */
  from?: object[];
  /** The table that the result speaks of, as "Table [number]". */
  table?: Table;
  /** What came out, as sample, quantity and value, for a table of all such results. */
  values?: string[][];
}

type Trace = Pick<Spectrum, "name" | "x" | "y" | "xUnit" | "yUnit" | "kind" | "yTitle"> & { raw?: Points };

const HC = HC_EV_NM.toFixed(2);
const CM_PER_EV = 1e7 / HC_EV_NM;
const round = (v: number, d: number) => Number(v.toFixed(d));
export const minus = (s: string) => s.replaceAll("-", "\u2212");
const nm = (v: number) => v.toFixed(1);
const ev = (v: number) => v.toFixed(4);
const mev = (v: number) => (1000 * v).toFixed(0);
/** Full width from the rounded crossings, so that a reader who subtracts them gets the same number. */
const width = (p: Pick<Peak, "low" | "high"> | null, digits: number) => (p?.low !== undefined && p.high !== undefined ? round(p.high, digits) - round(p.low, digits) : undefined);

/** A measured quantity to about four figures, as 8.42 × 10^5 when large or small. */
export function figure(v: number, digits = 4): string {
  if (v === Infinity || v === -Infinity) return v > 0 ? "\u221e" : "\u2212\u221e";
  if (v !== 0 && (Math.abs(v) >= 1e5 || Math.abs(v) < 1e-3)) {
    const [m, e] = v.toExponential(Math.max(0, digits - 1)).split("e");
    return minus(`${m} \u00d7 10^{${Number(e)}}`);
  }
  return minus(String(Number(v.toPrecision(digits))));
}

/** The same with all of its figures, so 31.0 stays 31.0 and says how well it is known. */
export const full = (v: number, digits = 3): string => (v === 0 || !Number.isFinite(v) || Math.abs(v) >= 1e5 || Math.abs(v) < 1e-3 ? figure(v, digits) : minus(Math.abs(v) >= 10 ** digits ? v.toFixed(0) : v.toPrecision(digits)));

/** The square of R, which isn't 1 as long as anything is left over. The text has to say the same as the results on the page. */
export const squareOf = (r2: number): string => figure(Math.min(r2, r2 < 1 ? 0.99999 : 1), r2 > 0.999 ? 5 : 4);

/** A number of decimals that suits an axis. */
export const position = (v: number, unit: XUnit): string => (unit === "eV" ? v.toFixed(3) : unit === "cm-1" || unit === "raman" ? v.toFixed(0) : v.toFixed(1));

/* ---------- peaks ---------- */

/** Measure a feature on a given axis. The background comes off before emission is rescaled. */
export function measureOn(whole: Trace, f: Feature, unit: XUnit, background: boolean, scaleEmission = true): Peak | null {
  if (f.type === "shoulder") return null;
  const { trace, holes } = usable(whole);
  // as it was recorded around the feature
  const s = withoutSteps(trace, f.at);
  const under = background ? flatBackground(s) : 0;
  const y = under ? s.y.map((v) => v - under) : s.y;
  const sign = f.type === "trough" ? -1 : 1;
  const as = (x: number) => (isPhoton(s.xUnit) && isPhoton(unit) ? convertX(x, s.xUnit, unit) : x);
  const peak = measurePeak(toUnit({ ...s, y }, unit, scaleEmission), as(f.at), sign, 0, careFor(s), stretchOf(f, as));
  if (!peak) return null;
  // a line across readings that were left out would be a guess
  const gone = (x?: number) => x !== undefined && holes.some(([a, b]) => convertX(x, unit, "nm") >= a && convertX(x, unit, "nm") <= b);
  for (const side of ["low", "high"] as const) if (gone(peak[side])) peak[side] = peak.fwhm = undefined;
  // looked for on the axis of the file, because rescaling makes equal readings differ
  const flat = flatTop(s, f.at, sign);
  if (!flat) return peak;
  const [a, b] = [as(flat[0]), as(flat[1])].sort((p, q) => p - q);
  return { ...peak, x: (a + b) / 2, error: (b - a) / 2, flat: [a, b] };
}

/**
 * The same peak in eV. Emission is measured again after rescaling. Anything else is converted from the
 * rounded nm values, so that a reader who does the division gets the same number.
 */
function inEnergy(s: Trace, f: Feature, own: Peak, background: boolean): Pick<Peak, "x" | "low" | "high"> | null {
  if (!isPhoton(s.xUnit)) return null;
  if (s.kind === "emission") return measureOn(s, f, "eV", background);
  const e = (v: number | undefined) => (v === undefined ? undefined : round(HC_EV_NM / round(v, 1), 4));
  return { x: e(own.x)!, low: e(own.high), high: e(own.low) };
}

export interface Row {
  feature: Feature;
  /** Position and widths on each axis; one axis only for Raman and other traces. */
  own: { x: number; fwhm?: number };
  energy?: { x: number; fwhm?: number };
  height?: number;
}

export function peakRows(s: Trace, background: boolean): Row[] {
  return findFeatures(s).flatMap((feature): Row[] => {
    const photon = isPhoton(s.xUnit);
    const unit = photon ? "nm" : s.xUnit;
    if (feature.type === "shoulder") return [{ feature, own: { x: convertX(feature.at, s.xUnit, "nm") }, energy: { x: convertX(feature.at, s.xUnit, "eV") } }];
    const own = measureOn(s, feature, unit, background);
    if (!own) return [];
    const energy = inEnergy(s, feature, own, background);
    return [{ feature, own: { x: own.x, fwhm: width(own, 1) }, energy: energy ? { x: energy.x, fwhm: width(energy, 4) } : undefined, height: own.height }];
  });
}

/**
 * The feature most people would want: the tallest band, or for absorption the one lowest in energy,
 * passing over a bump that is tiny beside the next band up, which is usually an impurity or the baseline.
 */
export function mainFeature(s: Trace, rows: Row[]): Row | undefined {
  if (s.kind === "absorption") {
    const up = [...rows].sort((a, b) => (a.energy?.x ?? 0) - (b.energy?.x ?? 0));
    return up.find((r, i) => {
      const next = up[i + 1];
      return !next || next.feature.height < 6 * r.feature.height || (next.energy?.x ?? 0) - (r.energy?.x ?? 0) > 1;
    });
  }
  return rows.reduce<Row | undefined>((a, b) => (a && Math.abs(a.height ?? 0) >= Math.abs(b.height ?? 0) ? a : b), undefined);
}

/**
 * Light can be strongest where the trace ends, as emission that goes on beyond the range, or light of the lamp beside its
 * start. No peak can be listed there, so another one is measured, and this has to be said.
 */
export function strongestAtEnd(s: Trace, which: string): string[] {
  if ((s.kind !== "emission" && s.kind !== "excitation") || !isPhoton(s.xUnit)) return [];
  const { x, y } = toUnit(s, "nm", false);
  const n = x.length;
  const level = (i: number) => [-2, -1, 0, 1, 2].reduce((sum, k) => sum + y[i + k], 0) / 5;
  const peaks = findFeatures(s).map((f) => level(Math.min(n - 3, Math.max(2, x.findIndex((v) => v >= convertX(f.at, s.xUnit, "nm"))))));
  const enough = 1.05 * Math.max(...peaks) + 2 * noise(y);
  const few = Math.max(5, Math.round(0.05 * n));
  const over = (from: number, to: number): string | undefined => {
    let best = from;
    for (let i = from; i < to; i++) if (level(i) > level(best)) best = i;
    return level(best) > enough ? `${x[best].toFixed(0)} nm` : undefined;
  };
  const [start, end] = [over(2, few), over(n - few, n - 2)];
  if (end) return [`${which} is highest where it ends, at ${end}. ${s.kind === "emission" ? "Its strongest band isn\u2019t all there, so it can\u2019t be measured. Record it to longer wavelengths." : "That is often scattered light, close to the wavelength at which the emission was recorded."}`];
  if (start && s.kind === "emission") return [`${which} is highest where it begins, at ${start}. That is often scattered light from the excitation. If it is emission, its strongest band isn\u2019t all there.`];
  return [];
}

/** Why an emission band can have a place in nm and none in eV. */
export const NO_TOP = "After that, this band has no highest point of its own, because the readings keep rising to the end of the trace or into the band beside it.";

/** How it was done, for a paper. */
export const SHOULDER_PLACED: Sentence = { text: "Shoulders were located at the minimum of the second derivative with respect to photon energy." };
const SHOULDER = "This is a shoulder, not a maximum. It is placed where the second derivative against energy is lowest, so it is less certain than a peak.";

export function peakReport(s: Trace, f: Feature, background: boolean): Report | null {
  const out: Report = { results: [], steps: [], cautions: [], sources: [], written: { result: "", method: [] } };
  const what = { absorption: "absorption ", emission: "emission ", excitation: "excitation ", cd: "CD ", g: "g-factor " }[s.kind as string] ?? "";
  if (f.type === "shoulder") {
    const [w, e] = [convertX(f.at, s.xUnit, "nm"), convertX(f.at, s.xUnit, "eV")];
    out.results.push({ name: "Shoulder", value: `${nm(w)} nm`, note: `${e.toFixed(3)} eV` });
    out.steps.push(
      "The trace has no maximum here, so its curvature is used. A parabola is fitted to the readings within 0.06 eV of each point, which gives the second derivative.",
      `The second derivative is lowest at ${ev(e)} eV, or hc/E = ${HC} / ${ev(e)} = ${nm(w)} nm.`,
    );
    out.cautions.push(SHOULDER, ...impossible(s), ...lastLight(s));
    out.written = {
      result: `${s.name}: ${what}shoulder at ${nm(w)} nm (${e.toFixed(3)} eV).`,
      method: [SHOULDER_PLACED],
    };
    return out;
  }
  const photon = isPhoton(s.xUnit);
  const unit = photon ? "nm" : s.xUnit;
  const p = measureOn(s, f, unit, background);
  if (!p) return null;
  const u = photon ? "nm" : unit === "raman" ? "cm^{\u22121}" : "";
  const e = inEnergy(s, f, p, background);
  const rescaled = s.kind === "emission";
  const good = usable(s);
  const steps = stepsIn(good.trace);
  const part = withoutSteps(good.trace, f.at, steps);
  const gap = (blue: boolean) => (good.holes.some(([, b]) => !blue || b < p.x) ? " or the part that was left out" : "");
  const word = f.type === "trough" ? "Lowest" : "Highest";
  const end = f.type === "trough" ? "bottom" : "top";

  out.results.push({ name: f.type === "trough" ? "Trough" : "Peak", value: `${position(p.x, unit)} ${u}`.trim(), note: e ? `${e.x.toFixed(3)} eV` : undefined });
  if (background) out.steps.push(`A flat background of ${figure(flatBackground(part))}, the mean of the lower end of the trace, is subtracted first.`);
  if (p.flat) out.steps.push(`${s.raw ? "As recorded, the" : "The"} ${end} is flat from ${position(p.flat[0], unit)} to ${position(p.flat[1], unit)} ${u}, where the readings stop at one value, so it is missing. The position is the middle of that, ${position(p.x, unit)} ${u}.`);
  else out.steps.push(`${word} point: a smooth curve through the ${p.fitted} readings around the ${end} puts it at ${position(p.x, unit)} ${u}. ${p.error >= (photon ? 0.05 : 0.5) ? `Their scatter and the shape of the band make that uncertain by about \u00b1${figure(p.error, 1)} ${u}.` : `Readings are ${figure(p.step, 2)} ${u} apart.`}`);

  if (steps.some(({ at }) => at > (p.low ?? p.x) && at < (p.high ?? p.x))) out.steps.push("The trace jumps within this band. To read its place and width, the far side of the jump was moved to meet the near one.");

  const half = figure(Number(p.height.toPrecision(4)) / 2, 5);
  const [low, high] = [p.low, p.high].map((v) => (v === undefined ? undefined : round(v, 1)));
  if (low !== undefined && high !== undefined) {
    out.steps.push(`Half of the height is ${figure(p.height)} / 2 = ${half}. The trace crosses it at ${low.toFixed(1)} and ${high.toFixed(1)} ${u}.`);
    out.steps.push(`Full width at half maximum (FWHM) = ${high.toFixed(1)} \u2212 ${low.toFixed(1)} = ${(high - low).toFixed(1)} ${u}.`);
    out.results.push({ name: "FWHM", value: `${(high - low).toFixed(1)} ${u}`.trim(), note: width(e, 4) === undefined ? undefined : `${mev(width(e, 4)!)} meV` });
    if ((high - low) / p.step < 8) out.cautions.push(`There are only about ${Math.round((high - low) / p.step)} readings across the width. Measure with a smaller step for a reliable FWHM.`);
  } else if (photon && high !== undefined && s.kind === "absorption") {
    const side = high - round(p.x, 1);
    const wide = e!.x - e!.low!;
    out.steps.push(`Half of the height is ${figure(p.height)} / 2 = ${half}. Only the long-wavelength side falls that far, at ${high.toFixed(1)} nm, because the other side runs into stronger absorption${gap(true)}.`);
    out.steps.push(`So only the half width (HWHM) can be read: ${high.toFixed(1)} \u2212 ${nm(p.x)} = ${side.toFixed(1)} nm, or ${ev(e!.x)} \u2212 ${ev(e!.low!)} = ${ev(wide)} eV.`);
    out.results.push({ name: "Half width (HWHM)", value: `${side.toFixed(1)} nm`, note: `${mev(wide)} meV` });
  } else {
    out.steps.push(`The trace doesn't fall to half of the height (${half}) on both sides before it ends or meets a taller band${gap(false)}, so no width is given.`);
  }

  if (e && rescaled) {
    const wide = width(e, 4);
    const across = wide !== undefined ? ` At half height the width is FWHM = ${ev(e.high!)} \u2212 ${ev(e.low!)} = ${ev(wide)} eV.` : low !== undefined && high !== undefined ? " It doesn't fall to half of its height on both sides before it ends or meets a taller band, so no width in eV is given." : "";
    out.steps.push(
      `For energy, each reading is multiplied by \u03bb^{2}/hc, because one nm covers more energy in the blue than in the red. The rescaled band peaks at ${ev(e.x)} eV.${across}`,
      `Converting the nm peak directly would give hc/\u03bb = ${HC} / ${nm(p.x)} = ${ev(HC_EV_NM / round(p.x, 1))} eV, which is ${mev(Math.abs(HC_EV_NM / round(p.x, 1) - e.x))} meV away.`,
    );
    out.sources.push(MOONEY);
  } else if (photon && rescaled) {
    out.steps.push(`For energy, each reading is multiplied by \u03bb^{2}/hc, because one nm covers more energy in the blue than in the red. ${NO_TOP} So no energy is given.`);
  } else if (e) {
    out.steps.push(`Photon energy: E = hc/\u03bb = ${HC} / ${nm(p.x)} = ${ev(e.x)} eV.`);
    if (width(e, 4) !== undefined) out.steps.push(`Width in energy: the two crossings are at ${ev(e.high!)} and ${ev(e.low!)} eV, so FWHM = ${ev(width(e, 4)!)} eV.`);
  }

  const [place, broad] = out.results;
  const both = (v: Report["results"][number]) => `${v.value}${v.note ? ` (${v.note})` : ""}`;
  const half1 = broad?.name === "FWHM" ? `, with a full width at half maximum of ${both(broad)}` : broad ? `, with a half width at half maximum of ${both(broad)} on the long-wavelength side` : "";
  out.written.result = `${s.name}: ${what}${f.type === "trough" ? "minimum" : "peak"} at ${both(place)}${half1}.`;
  out.written.method.push({ text: `Peak positions were taken from a polynomial fitted to the readings around each ${s.kind === "cd" || s.kind === "g" ? "extremum" : "maximum"}, and widths from the points where the trace crosses half of the peak height.` });
  if (background) out.written.method.push({ text: "A constant background, the mean of the lower end of each trace, was subtracted before peaks were measured." });
  if (e && rescaled) out.written.method.push({ text: `For values in eV, emission intensities were first multiplied by ${italics("\u03bb^{2}/hc")}.`, cites: [CITE.mooney] });

  out.cautions.push(...impossible(s), ...lastLight(s), ...strongestAtEnd(s, "This trace"));
  if (p.flat && s.kind === "cd") out.cautions.push(`The ${end} is flat, so it went over the end of the scale that the instrument was set to. The true one is ${end === "top" ? "higher" : "deeper"}, its width is smaller, and it can be anywhere in the flat part. Record it again on a larger scale or with a weaker sample.`);
  else if (p.flat) out.cautions.push(`${CUT} The true peak is higher, its width is smaller, and it can be anywhere in the flat part.`);
  // what the instrument read there, whatever was done with the numbers later. None reads 10
  const read = s.kind === "absorption" && photon && f.type === "peak" && !p.flat && !scaledTitle(s) ? valueAt(toUnit({ ...s, ...asRecorded(s) }, "nm"), convertX(f.at, s.xUnit, "nm")) : 0;
  if (read > 2 && read < 10) out.cautions.push(`The absorbance at this peak is ${figure(read, 3)}. Above about 2, stray light makes most instruments read too low, which flattens a band and can move its top. Dilute the sample and measure it again.`);
  if (s.kind !== "cd" && s.kind !== "g" && !background && broad) {
    const left = flatBackground(part) / p.height;
    if (left > 0.03) out.cautions.push(`The lower end of this trace is at ${Math.round(100 * left)}% of the peak. If that is background${s.kind === "emission" ? " and not emission" : s.kind === "absorption" ? " or scattering" : ""}, subtract it, or the width comes out too large.`);
  }
  return out;
}

/** What to say where the top of a trace is missing. */
export const CUT = "The top is flat, with several readings of the same value, so the detector was probably saturated.";

const MOONEY = { ...CITE.mooney, text: "Rescaling emission for energy: Mooney and Kambhampati, J. Phys. Chem. Lett. 2013, 4, 3316" };

/** Below this many nm it is common that no light comes through, so nothing has to be said on how to use those readings. */
const VISIBLE = 400;

/** Say so when part of an absorption trace was left out, and where a trace jumps because the instrument changed something. */
export function impossible(s: Trace): string[] {
  const good = usable(s);
  const [out, steps] = [partsOut(good), stepsIn(good.trace)];
  const beside = good.holes.length ? ` No band is listed within ${NEXT} nm of the gap, because one side of it would be missing.` : "";
  const way = good.from !== undefined && good.from >= VISIBLE ? " If those at short wavelengths are good, type their range at \u201cKeep only\u201d under \u201cPrepare the data\u201d." : "";
  return [
    ...(out ? [`Readings ${out} are left out. They jump or are impossible as absorbances, usually because the solvent or sample lets no light through there.${beside}${way}`] : []),
    ...(steps.length ? [`The trace jumps ${steps.map(({ at, by }) => `by ${figure(Math.abs(by), 2)} at ${at.toFixed(0)} nm`).join(" and ")}, from one reading to the next. Instruments do that where they change the detector, the lamp or the grating. The two sides don\u2019t fit together, so don\u2019t compare heights across it. A small band right beside it isn\u2019t listed, because it can come from the jump.`] : []),
  ];
}

/** Say where an absorption trace turns down because its light ends, and why no peak is listed there. */
export function lastLight(s: Trace): string[] {
  const { turn } = clearest(s);
  return turn === undefined ? [] : [`The curve turns down at ${convertX(turn, s.xUnit, "nm").toFixed(0)} nm, where the light seems to end. The solvent, the cuvette or a sample that is too strong takes it, so no peak is listed there.`];
}

/* ---------- Stokes shift ---------- */

export function stokesReport(abs: Trace, fa: Feature, em: Trace, fe: Feature): Report | null {
  const a = fa.type === "shoulder" ? { x: convertX(fa.at, abs.xUnit, "nm") } : measureOn(abs, fa, "nm", false);
  const own = measureOn(em, fe, "nm", false);
  const e = measureOn(em, fe, "eV", false);
  if (!a || !own || !e) return null;
  const [wa, we] = [round(a.x, 1), round(own.x, 1)];
  const [ea, ee] = [round(HC_EV_NM / wa, 4), round(e.x, 4)];
  const shift = ea - ee;
  const out: Report = {
    results: [
      { name: "Stokes shift", value: minus(`${mev(shift)} meV`), note: minus(`${(shift * CM_PER_EV).toFixed(0)} cm^{\u22121}`) },
      { name: "In wavelength", value: minus(`${nm(we - wa)} nm`) },
    ],
    steps: [
      `Absorption ${fa.type}: ${nm(a.x)} nm, so E = hc/\u03bb = ${HC} / ${nm(a.x)} = ${ev(ea)} eV.`,
      `Emission peak: ${nm(own.x)} nm as recorded. After rescaling for energy (each reading \u00d7 \u03bb^{2}/hc) it peaks at ${ev(ee)} eV.`,
      minus(`Stokes shift = ${ev(ea)} \u2212 ${ev(ee)} = ${ev(shift)} eV = ${mev(shift)} meV.`),
      minus(`In wavenumbers: ${ev(shift)} eV \u00d7 ${CM_PER_EV.toFixed(1)} cm^{\u22121}/eV = ${(shift * CM_PER_EV).toFixed(0)} cm^{\u22121}.`),
      minus(`In wavelength: ${nm(own.x)} \u2212 ${nm(a.x)} = ${nm(we - wa)} nm. The same shift in energy covers more nm in the red, so compare samples in meV.`),
    ],
    cautions: [],
    sources: [MOONEY],
    written: {
      // only the numbers: "CdSe-540" is a name
      result: `${em.name}: Stokes shift of ${minus(`${mev(shift)} meV (${(shift * CM_PER_EV).toFixed(0)} cm^{\u22121})`)}, from the absorption ${fa.type} of ${abs.name} at ${ev(ea)} eV (${nm(a.x)} nm) to the emission maximum at ${ev(ee)} eV on the energy scale (${nm(own.x)} nm on the wavelength scale).`,
      method: [{ text: `Stokes shifts are differences in energy between the absorption band and the emission maximum, the latter found after multiplying the emission intensities by ${italics("\u03bb^{2}/hc")}.`, cites: [CITE.mooney] }],
    },
  };
  if (fa.type === "shoulder") out.cautions.push(SHOULDER);
  out.cautions.push(...strongestAtEnd(em, em.name));
  if (shift < 0) out.cautions.push("The emission is higher in energy than the absorption band. Check that the right two bands are chosen.");
  return out;
}

/* ---------- Tauc plot ---------- */

export const TAUC_LABEL: Record<Transition, string> = { direct: "(\u03b1h\u03bd)^{2} (a.u.)", indirect: "(\u03b1h\u03bd)^{1/2} (a.u.)" };

/** The first band of an absorption trace, in eV. */
const firstBand = (s: Trace): Row | undefined => (s.kind === "absorption" ? mainFeature(s, peakRows(s, false)) : undefined);

export const suggestFit = (s: Trace, transition: Transition): [number, number] | null => suggestRange(tauc(s, transition), firstBand(s)?.energy?.x);

/** What to say of a trace that gives no band gap: where its absorption begins, if that can be read. */
function onsetPart(s: Trace): Pick<Report, "results" | "steps"> & { result: string; method: string } | null {
  const o = onset(s);
  if (!o) return null;
  const [share, zero] = [`${100 * ONSET.share}%`, `${ONSET.zero.join(" to ")} nm`];
  const at = nm(HC_EV_NM / o.energy);
  return {
    results: [{ name: "Absorption onset", value: `${o.energy.toFixed(2)} eV`, note: `${at} nm` }],
    steps: [
      `The absorption onset is where the absorbance reaches ${share} of what it is at ${ONSET.of} nm. With the mean from ${zero} (${figure(o.level, 3)}) taken as zero, the absorbance at ${ONSET.of} nm is ${figure(o.high - o.level, 3)}, and ${share} of that is reached at ${at} nm, or ${o.energy.toFixed(3)} eV. This is no band gap. It compares samples that were measured in the same way.`,
    ],
    result: `absorption onset is at ${o.energy.toFixed(2)} eV (${at} nm)`,
    method: `The absorption onset was read where the absorbance reaches ${share} of its value at ${ONSET.of} nm, with the mean from ${zero} set to zero.`,
  };
}

/** Does the plot for direct gaps show an edge? */
function hasEdge(s: Trace): boolean {
  const range = suggestFit(s, "direct");
  const edge = range && fitEdge(tauc(s, "direct"), range, false);
  return !!edge && isGap(edge, "direct");
}

/** What absorbs or scatters below the edge spoils the gap: how, and what to do about it. */
function underEdge(s: Trace, transition: Transition, edge: Edge, range: [number, number]): string[] {
  const own = s.kind === "absorption";
  const wash = "subtract that first, with \u201cSubtract a baseline\u201d under \u201cPrepare the data\u201d";
  if (inDoubt(edge, transition)) {
    const climbs = `Just below ${edge.gap.toFixed(2)} eV, where this line ends, the plot still climbs at ${(100 * edge.foot!).toFixed(0)}% of its slope`;
    const scatter = own ? ` If the sample scatters light, ${wash}.` : "";
    if (isGap(edge, transition)) return [`${climbs}, so something else absorbs or scatters there and this answer is in doubt.${scatter}`];
    return [`${climbs}. An edge would have ended there, so the line gives no band gap.${scatter}${own ? " If the plot climbs all the same, the trace" : " The trace"} has no straight edge, as that of many quantum dots.`];
  }
  const lift = lifted(s, transition, edge, range);
  if (!lift) return [];
  const less = `With its mean subtracted from \u03b1 before the plot is made, the line meets zero at ${lift.gap.toFixed(2)} eV.`;
  if (edge.base) return transition === "direct" || lift.grows ? [] : [`There is signal below the edge. If it goes on under the edge, this answer is too high, because the root in this plot bends it. ${less}`];
  const low = "There is signal below the edge, which makes this answer too low.";
  if (!lift.grows) return [`${low} ${less}${own ? " Set the trace to zero there first, with \u201cSet to zero\u201d under \u201cPrepare the data\u201d." : ""}`];
  return [`${low} ${own ? `It grows with the energy, as scattered light does, so ${wash}, and read the gap again.` : "Take the line to the baseline below the edge instead."}`];
}

/** `range` is null where no edge was found to fit. Then the report says so, and what can be read instead. */
export function taucReport(s: Trace, transition: Transition, range: [number, number] | null, useBase: boolean): Report | null {
  if (!canTauc(s)) return null;
  const p = tauc(s, transition);
  const edge = range && fitEdge(p, range, useBase);
  if (range && !edge) return null;
  const y = TAUC_LABEL[transition].replace(" (a.u.)", "");
  const real = edge !== null && isGap(edge, transition);
  const instead = real ? null : onsetPart(s);
  const first = firstBand(s);
  /** The line lies above a band, which is then what the plot climbs on below it. */
  const over = !!first?.energy && !!edge && edge.gap > first.energy.x;
  const signed = (v: number) => (v < 0 ? `\u2212 ${figure(-v, 5)}` : `+ ${figure(v, 5)}`);
  const percent = s.kind === "absorption" ? "" : `${isPercent(s) ? ", after dividing the percentages by 100" : ""}${s.yUnit ? "" : `. The file doesn\u2019t say if its readings are percentages. They were taken for ${isPercent(s) ? "percentages, because many are over 2" : "shares from 0 to 1, because hardly any is over 2"}`}`;
  const start =
    s.kind === "absorption"
      ? "Absorbance stands in for \u03b1. The two are proportional, and the scale doesn't change where the line meets zero."
      : s.kind === "transmittance"
        ? `A = \u2212log_{10}(T) stands in for \u03b1${percent}.`
        : `The Kubelka\u2013Munk function F(R) = (1 \u2212 R)^{2} / 2R stands in for \u03b1${percent}.`;
  const out: Report = {
    results: [
      { name: "Band gap", value: real ? `${edge.gap.toFixed(2)} eV` : "\u2014", note: `${transition}, allowed` },
      ...(real && edge.next ? [{ name: "The next stretch up gives", value: `${edge.next.gap.toFixed(2)} eV (from ${edge.next.range[0].toFixed(2)} to ${edge.next.range[1].toFixed(2)} eV)` }] : []),
      ...(real && !edge.next ? [{ name: "If the range moves by 10%", value: `${edge.spread[0].toFixed(3)} to ${edge.spread[1].toFixed(3)} eV` }] : []),
      ...(instead?.results ?? []),
    ],
    steps: [
      `${y} is plotted against photon energy h\u03bd. ${start}`,
      ...(stepsIn(usable(s).trace).length ? ["The trace jumps. Before the plot was made, its part at longer wavelengths was moved to meet the rest."] : []),
    ],
    cautions: [],
    sources: [],
    written: {
      result: real ? `${s.name}: optical band gap of ${edge.gap.toFixed(2)} eV (${transition}, allowed), from a line fitted between ${range![0].toFixed(2)} and ${range![1].toFixed(2)} eV.` : `${s.name}: no band gap could be determined${instead ? `. The ${instead.result}` : ""}.`,
      method: [
        real || !instead
          ? {
              text: `Optical band gaps were estimated from Tauc plots of ${italics(y)} against photon energy, for ${transition}, allowed transitions, with ${s.kind === "absorption" ? "absorbance" : s.kind === "transmittance" ? "\u2212log_{10}(transmittance)" : "the Kubelka\u2013Munk function of the reflectance"} in place of ~{\u03b1}. A straight line fitted to the edge was extrapolated to ${edge?.base ? "the baseline below it" : "zero"}.`,
              cites: edge?.base ? [CITE.makula] : undefined,
            }
          : { text: instead.method },
      ],
    },
  };
  if (!edge) {
    out.cautions.push(...impossible(s), "No straight edge was found in this trace, so there is no band gap to read from it. If you see one in the plot, drag across it.");
  } else {
    out.steps.push(`A straight line through the ${edge.line.points} readings from ${range![0].toFixed(3)} to ${range![1].toFixed(3)} eV gives ${y} = ${figure(edge.line.slope, 5)} \u00d7 h\u03bd ${signed(edge.line.intercept)}.`);
    if (edge.base) {
      const b = edge.base;
      out.steps.push(
        `A second line through the flat part below the edge, ${b.range[0].toFixed(2)} to ${b.range[1].toFixed(2)} eV, gives ${y} = ${figure(b.line.slope, 5)} \u00d7 h\u03bd ${signed(b.line.intercept)}.`,
        `The two lines cross at ${real ? "E_{g} = " : ""}${edge.gap.toFixed(3)} eV.`,
      );
      out.sources.push(MAKULA);
    } else {
      out.steps.push(`The line meets zero at ${real ? "E_{g} = " : ""}${figure(-edge.line.intercept, 5)} / ${figure(edge.line.slope, 5)} = ${edge.gap.toFixed(3)} eV.`);
      if (useBase) out.cautions.push(edge.steep ? "What lies below the edge climbs almost as fast as the edge itself, so it is no baseline, and the line is taken to zero. There may be another band below it." : "There isn't enough flat trace below the edge to use as a baseline, so the line is taken to zero.");
    }
    out.cautions.push(...impossible(s));
    if (edge.gap <= 0) out.cautions.push("The line meets zero below 0 eV, which no band gap can be. This range doesn\u2019t lie on an edge. Choose the steepest straight rise.");
    else if (edge.gap < p.x[0]) out.cautions.push(`The line meets zero at ${edge.gap.toFixed(2)} eV, but the trace only begins at ${p.x[0].toFixed(2)} eV, so nothing shows that the edge starts there. Choose a steeper stretch, or measure to longer wavelengths.`);
    if (!over) out.cautions.push(...underEdge(s, transition, edge, range!));
    if (edge.line.points < 8) out.cautions.push(`Only ${edge.line.points} readings are in the range. Fit a longer stretch, or measure with a smaller step.`);
    if (real && edge.next && Math.abs(edge.next.gap - edge.gap) > 0.1) out.cautions.push(`The next stretch up gives ${edge.next.gap.toFixed(2)} eV. Along a straight edge the answer would stay the same, so this one depends on where the range was put. Look for a longer straight stretch, and quote the range you used.`);
    else if (real && edge.spread[1] - edge.spread[0] > 0.05) out.cautions.push("The answer depends strongly on which part is fitted. Look for a longer straight stretch, and quote the range you used.");
  }
  if (real && transition === "indirect" && !hasEdge(s)) out.cautions.push("The plot for direct gaps has no straight edge here. The root in this one makes most smooth curves look straight, so take this answer only for a material that is known to have an indirect gap.");
  if (first?.energy && over) {
    out.cautions.push(`The line meets zero above the first band of this trace, at ${nm(first.own.x)} nm (${first.energy.x.toFixed(2)} eV). Unless that band is an impurity or a fault in the scan, fit the rise just below it instead.`);
  }
  if (first?.energy && (!real || Math.abs(first.energy.x - edge.gap) < 0.5)) {
    out.cautions.push(`This trace has a band at ${nm(first.own.x)} nm (${first.energy.x.toFixed(2)} eV). A Tauc plot assumes the smooth edge of a bulk semiconductor, so for quantum dots the position of the first band is usually the better number to quote.`);
  }
  out.steps.push(...(instead?.steps ?? []));
  return out;
}

const MAKULA = { ...CITE.makula, text: "Using the baseline: Maku\u0142a, Pacia and Macyk, J. Phys. Chem. Lett. 2018, 9, 6814" };

/* ---------- quantum yield ---------- */

export interface Cuvette {
  emission: Trace & { prep?: Prep; /** The wavelength of excitation, in nm, where the file says it. */ fixed?: number; recorded?: Recorded };
  absorbance: number;
  /** The spectrum that the absorbance was read from, where it wasn't typed. */
  from?: Trace;
}

export interface YieldInput {
  sample: Cuvette[];
  reference: Cuvette[];
  /** Excitation wavelength in nm, if given. */
  excitation?: number;
  range?: [number, number];
  background: boolean;
  n: number;
  nRef: number;
  phiRef: number;
  standard?: Standard;
}

/** A share in percent, to two figures below 10%, so that a weak emitter keeps its yield. */
export function percent(phi: number): string {
  const v = 100 * phi;
  return `${v !== 0 && Math.abs(v) < 1e-3 ? figure(v, 2) : minus(Math.abs(v) < 9.95 ? v.toPrecision(2) : v.toFixed(0))}%`;
}
/** Its error, in the same unit: 0.5, or 0.004 for a small one. */
/** A yield with its error as a paper has it, such as "(29.2 ± 1.6)%". */
const withError = (phi: number, e: number): string => {
  const error = percentError(e);
  const value = /^[\d.]+$/.test(error) ? (100 * phi).toFixed(error.split(".")[1]?.length ?? 0) : percent(phi).slice(0, -1);
  return `(${value} \u00b1 ${error})%`;
};
const percentError = (e: number): string => (100 * e >= 0.095 ? (100 * e).toFixed(1) : 100 * e > 1e-5 ? (100 * e).toPrecision(1) : figure(100 * e, 1));

/** From this share of its height on, the end of an emission spectrum is more than noise. */
const STILL = 0.03;

/**
 * What the ends of the range say. Emission that goes on beyond them isn't counted, and a straight line from one to the
 * other takes it for background. `off` is what missing light does to the yield.
 */
function endsDoubt(name: string, i: Emitted, off: "low" | "high"): string | undefined {
  const [first, last] = i.ends;
  const later = last > first;
  const at = `${i.range[later ? 1 : 0].toFixed(0)} nm`;
  const high = `${Math.round(100 * i.cut)}% of its height`;
  if (i.line > 0.1 || (i.line > 0 && i.cut > STILL)) return `The straight line subtracts ${i.line < 1 ? `${Math.round(100 * i.line)}%` : "all"} of the area of ${name}, which is still at ${high} at ${at}. That is right only if the solvent alone gives as much light there. If it is emission that goes on beyond the range, leave the line out.`;
  if (!(i.cut > STILL)) return undefined;
  if (Math.min(first, last) > STILL && Math.abs(first - last) < 0.05) return `${name} is still at ${high} at both ends of the range. If the solvent alone gives as much light, subtract a scan of it under \u201cPrepare the data\u201d, or else the straight line between the ends. If it is emission, widen the range.`;
  return `${name} is still at ${high} at ${at}, where the range ${later ? "ends" : "begins"}. Emission beyond that isn\u2019t counted, which makes the yield too ${off}. Widen the range, or record more of the spectrum if you can.`;
}

/** From this share of the absorbance on, what isn't absorbed light is worth a word. */
const LOST = 0.05;

/** Why some of the absorbance isn't light that was absorbed. `off` is what that does to the yield. */
function lostDoubt(name: string, l: Lost, absorbance: number, excitation: number, off: "low" | "high"): string {
  const [end, at] = [`${figure(l.left, 2)} at ${l.range[1].toFixed(0)} nm`, `at ${figure(excitation)} nm`];
  if (l.here < 0) return `The absorbance of ${name} goes down to ${end}. No sample has one below zero, so its baseline is too low, and the absorbance ${at} was read too low with it. That makes the yield too ${off === "low" ? "high" : "low"}. Set it to zero where nothing is absorbed, under \u201cPrepare the data\u201d.`;
  return `The absorbance of ${name} is still ${end}. If nothing is absorbed there, that is scattered light or an offset of the baseline. About ${figure(l.here, 2)} of the ${figure(absorbance, 3)} ${at} is then no absorbed light, which makes the yield too ${off}. Subtract it under \u201cPrepare the data\u201d, with \u201cSubtract a baseline\u201d.`;
}

/** The working of a quantum yield. `solutions` are those of the sample and of the reference, as they were counted. What a series of them says of itself is added in `yieldFrom`. */
export function yieldReport(o: YieldInput): Report & { solutions: [sample: Solution[], reference: Solution[]] } {
  const out: Report = { results: [], steps: [], cautions: [], sources: [BROUWER], written: { result: "", method: [] } };
  const spectra = [...o.sample, ...o.reference].map((c) => c.emission);
  // with typed absorbances nobody has to type it, and then the files may say it
  const lit = o.excitation ?? (spectra.every((e) => e.fixed === spectra[0].fixed) ? spectra[0].fixed : undefined);
  if (lit !== undefined) out.written.excited = { at: lit, of: spectra };
  const at = o.excitation === undefined ? "" : ` at ${figure(o.excitation)} nm`;
  // two solutions can only be compared in cells of one width, so one that wasn't corrected is taken to have stood in the same cell as those that were
  const cells = new Map([...o.sample, ...o.reference].flatMap(({ emission }) => {
    const { inner } = doneOf(emission);
    return inner ? [[inner.cell / inner.path, inner.cell] as const] : [];
  }));
  const [[over, wide]] = cells.size === 1 ? cells : [[1, 1] as const];
  let doubted = false;
  /** Those whose range begins where the light of the excitation can be. */
  const near: { name: string; from: string }[] = [];
  const lost = new Map<Cuvette, Lost>();
  const solve = (list: Cuvette[], role: string): Solution[] =>
    list.map((c) => {
      const { emission, absorbance, from } = c;
      const i = emitted(emission, o.range, o.background);
      if (from && sampleIn(from.name) !== sampleIn(emission.name)) out.cautions.push(`The absorbance of ${emission.name} was read from ${from.name}. If these aren\u2019t the same sample, the yield is wrong.`);
      const flat = flatTop(emission);
      if (flat) {
        const [a, b] = flat.map((v) => convertX(v, emission.xUnit, "nm")).sort((p, q) => p - q);
        out.cautions.push(`The top of ${emission.name} is flat from ${a.toFixed(0)} to ${b.toFixed(0)} nm, with several readings of the same value, so the detector was probably saturated. Its area is too small, which makes the yield too ${role === "Sample" ? "low" : "high"}. Measure it again with narrower slits, and the ${role === "Sample" ? "reference" : "sample"} with the same ones.`);
      }
      const { inner } = doneOf(emission);
      // the light of a corrected spectrum rises with the absorbance over the path in the fluorescence cell
      const a = absorbance * (inner ? inner.cell / inner.path : over);
      const within = a === absorbance ? "" : ` for the ${figure(inner ? inner.cell : wide)} cm of the fluorescence cell`;
      const solution: Solution = { name: emission.name, absorbance: a, area: i.area, ...(inner && { straight: true }) };
      const f = lightFor(solution);
      const read = from ? `, read from ${from.name}` : "";
      out.steps.push(
        `${role}, ${emission.name}: I = ${figure(i.area, 5)}, the area from ${i.range[0].toFixed(0)} to ${i.range[1].toFixed(0)} nm${o.background ? " above a straight line between its ends" : ""}. ` +
          (inner ? `A = ${figure(a)}${at}${within}${read}. The emission was corrected for the inner filter effect, so it rises with A itself: f = 2.303 A = ${figure(f)}.` : `A = ${figure(a)}${at}${within}${read}, so f = 1 \u2212 10^{\u2212${figure(a)}} = ${figure(f)}.`),
      );
      const below = from && o.excitation !== undefined ? lostIn(from, o.excitation) : null;
      if (below && Math.abs(below.least) > LOST * absorbance) {
        lost.set(c, below);
        out.cautions.push(lostDoubt(from!.name, below, absorbance, o.excitation!, role === "Sample" ? "low" : "high"));
      }
      if (a !== absorbance && !inner) out.cautions.push(`${emission.name} wasn\u2019t corrected for the inner filter effect, as others here were. It was taken to have stood in the same cell, ${figure(wide)} cm wide. If its cell was another one, the answer is wrong.`);
      if (a > 0.1 && !inner) out.cautions.push(`${emission.name} has an absorbance of ${figure(a, 2)}${within}. IUPAC advises staying below about 0.1, to avoid inner-filter effects.`);
      else if (absorbance < 0.01) out.cautions.push(`${emission.name} has an absorbance of only ${figure(absorbance, 2)}. A baseline error of 0.001 would change the answer by ${Math.round(0.1 / absorbance)}%.`);
      const doubt = endsDoubt(emission.name, i, role === "Sample" ? "low" : "high");
      if (doubt) out.cautions.push(doubt);
      doubted ||= !!doubt;
      if (o.excitation !== undefined && i.range[0] < o.excitation + 5 && i.range[1] > o.excitation) near.push({ name: emission.name, from: i.range[0].toFixed(0) });
      return solution;
    });

  out.steps.push("\u03a6 = \u03a6_{r} \u00d7 (I/f) / (I_{r}/f_{r}) \u00d7 n^{2}/n_{r}^{2}. I is the integrated emission, f = 1 \u2212 10^{\u2212A} is the fraction of light absorbed, n is the refractive index of the solvent, and r marks the reference.");
  if (cells.size > 1) out.cautions.push("The solutions stood in cells of different widths. Their emission can only be compared if the instrument collects light from the whole width of each. Measure them in the same cell.");
  const straight = [...o.sample, ...o.reference].filter((c) => doneOf(c.emission).inner).length;
  const all = o.sample.length + o.reference.length;
  const [sample, reference] = [solve(o.sample, "Sample"), solve(o.reference, "Reference")];
  for (const from of new Set(near.map((q) => q.from))) {
    const names = near.filter((q) => q.from === from).map((q) => q.name);
    out.cautions.push(`The range for ${names.length > 3 ? `${names.length} of these spectra` : list(names)} starts at ${from} nm, so it may count scattered light from excitation at ${figure(o.excitation!)} nm. Start it further above.`);
  }
  const y = relativeYield(sample, reference, o.n, o.nRef, o.phiRef);
  /** The yield if this were different in each solution. */
  const otherwise = (name: string, note: string, change: (c: Cuvette, q: Solution) => Partial<Solution>): void => {
    const [s, r] = [[sample, o.sample] as const, [reference, o.reference] as const].map(([list, from]) => list.map((q, k) => ({ ...q, ...change(from[k], q) })));
    const { phi } = relativeYield(s, r, o.n, o.nRef, o.phiRef);
    const known = Number.isFinite(phi) && phi >= 0;
    out.results.push({ name, value: known ? percent(phi) : "\u2014", note });
    out.table!.push({ name, value: known ? `${full(100 * phi)}%` : "\u2014" });
  };
  const ratio = (r: string, list: Solution[], v: { slope: number; error?: number }) =>
    list.length === 1
      ? `I${r}/f${r} = ${figure(list[0].area, 5)} / ${figure(lightFor(list[0]))} = ${figure(v.slope)}`
      : `I${r}/f${r} is the slope of I against f through zero for ${list.length} solutions: ${figure(v.slope)} \u00b1 ${figure(v.error ?? 0, 2)}`;
  out.steps.push(`${ratio("", sample, y.sample)}. ${ratio("_{r}", reference, y.reference)}.`);
  out.steps.push(`\u03a6 = ${o.phiRef} \u00d7 (${figure(y.sample.slope)} / ${figure(y.reference.slope)}) \u00d7 (${o.n}^{2} / ${o.nRef}^{2}) = ${figure(y.phi, 3)}.`);
  if (!straight && Math.abs(y.withAbsorbance / y.phi - 1) > 0.02) out.steps.push(`Using A itself in place of f, a common shortcut, would give ${figure(y.withAbsorbance, 3)}. The two agree only when the absorbances are small or equal.`);
  // the reference is as uncertain as it was measured, however well the dilutions agree
  const known = o.standard?.error ? o.standard.error / o.standard.phi : 0;
  const scatter = y.error !== undefined && y.error > 0 ? y.error : 0;
  const total = Math.hypot(scatter, known * y.phi);
  if (known) out.steps.push(`The value for the reference is itself uncertain by \u00b1${o.standard!.error}, which is \u00b1${(100 * known).toFixed(1)}% of the answer.${scatter ? ` With the \u00b1${percentError(scatter)} from the scatter between dilutions, that makes \u00b1\u221a(${percentError(scatter)}^{2} + ${percentError(known * y.phi)}^{2}) = \u00b1${percentError(total)}.` : ""}`);
  out.steps.push("This holds if both were measured with the same excitation wavelength, slits and detector settings, and if the spectra are corrected for the detector\u2019s response and count photons. Spectra in units of power make the yield of a sample too low if it shines at longer wavelengths than the reference, and too high at shorter ones.");

  const none = [...sample, ...reference].filter((q) => !(q.area > 0));
  const found = !none.length && Number.isFinite(y.phi);
  if (none.length) out.cautions.unshift(`No light is left of ${list(none.map((q) => q.name))}, so there is no yield. ${o.background ? "The straight line subtracted more than there was." : "More was subtracted as a blank or background than there was."}`);
  out.results.push({
    name: "Quantum yield",
    value: found ? percent(y.phi) : "\u2014",
    note: scatter
      ? `\u00b1${percentError(total)} percentage points from the scatter between dilutions${known ? " and the error of the reference" : ". The error of the reference is not in it"}`
      : o.standard ? `against ${o.standard.name} in ${o.standard.solvent}${known ? `, whose own error makes this at least \u00b1${percentError(total)} percentage points` : ""}` : `against a reference of ${o.phiRef}`,
  });
  out.table = [
    ...(sample.length === 1 ? [{ name: `Absorbance${at}`, value: full(o.sample[0].absorbance) }, { name: "Area", value: full(sample[0].area, 4) }] : []),
    { name: "Quantum yield", value: found ? `${full(100 * y.phi)}${scatter ? ` \u00b1 ${percentError(total)}` : ""}%` : "\u2014" },
  ];
  if (o.background && doubted) otherwise("Without the straight line", "with all of the light in the range", (c) => ({ area: emitted(c.emission, o.range, false).area }));
  if (lost.size) {
    for (const [c, l] of lost) {
      const [a, less] = [c.absorbance, l.here].map((v) => Number(v.toPrecision(4)));
      const part = `from ${l.range[0].toFixed(0)} to ${l.range[1].toFixed(0)} nm`;
      out.steps.push(`Without scattered light or an offset in ${c.from!.name}: ${l.here < 0 ? `${part} its absorbance is ${figure(less)}, and it is taken to be as much too low everywhere` : `${part} its absorbance ${l.power < 0.05 ? "stays the same" : `falls with the power ${l.power.toFixed(1)} of the wavelength`}, which comes to ${figure(less)}${at}`}. That leaves A = ${figure(a)} ${less < 0 ? "+" : "\u2212"} ${figure(Math.abs(less))} = ${figure(a - less)}.`);
    }
    otherwise("Without scattered light or offset", "if nothing is absorbed at the long-wavelength end", (c, q) => (lost.has(c) ? { absorbance: q.absorbance * (1 - lost.get(c)!.here / c.absorbance) } : {}));
  }
  const against = o.standard ? `${o.standard.name} in ${o.standard.solvent}` : "[reference dye and its solvent]";
  const [value] = out.results;
  out.written.result = !found ? `${o.sample[0].emission.name}: no quantum yield could be determined, because no emission remained after the background was subtracted.` : `${o.sample[0].emission.name}: photoluminescence quantum yield of ${scatter ? withError(y.phi, total) : value.value}, relative to ${against}.`;
  const covers = [...new Set([...o.sample, ...o.reference].map((c) => emitted(c.emission, o.range, o.background).range.map((v) => v.toFixed(0)).join(" to ")))];
  out.written.method.push(
    {
      text:
        `Photoluminescence quantum yields were measured relative to ${against} (~{\u03a6}_{r} = ${o.phiRef}), with excitation at ${lit === undefined ? "[excitation wavelength]" : figure(lit)} nm, from ${italics("\u03a6 = \u03a6_{r} (I/f)/(I_{r}/f_{r}) n^{2}/n_{r}^{2}")}. ` +
        `~{I} is the emission integrated from ${covers.join(" nm or ")} nm${o.background ? " above a linear baseline between the ends of the range" : ""}, ${straight === all ? "~{f} = 2.303~{A} is the light absorbed without an inner filter effect, for which the emission was corrected" : `${italics("f = 1 \u2212 10^{\u2212A}")} is the fraction of light absorbed${straight ? ", or 2.303~{A} where the emission was corrected for the inner filter effect" : ""}`}${over === 1 ? "" : `, where ~{A} is the absorbance over the ${figure(wide)} cm of the fluorescence cell`}, and ~{n} is the refractive index of the solvent (${o.n} for the sample and ${o.nRef} for the reference).`,
      cites: [CITE.brouwer],
    },
    ...(o.sample.length > 1 || o.reference.length > 1 ? [{ text: `For a series of dilutions, ~{I}/~{f} was taken as the slope of a straight line through the origin, fitted to ~{I} against ~{f}.${scatter ? ` The error given is the standard error of the slopes${known ? `, together with that of the reference (\u00b1${o.standard!.error})` : ", without that of the reference"}.` : ""}` }] : []),
    // where they were corrected here, that is said with the other steps
    ...([...o.sample, ...o.reference].every((c) => doneOf(c.emission).response) ? [] : [{ text: [...o.sample, ...o.reference].every(byInstrument) ? "The emission spectra were corrected for the spectral response of the instrument by its software." : "[Say whether the emission spectra were corrected for the response of the detector.]" }]),
  );
  const seen = [...o.sample, ...o.reference].filter((c) => doneOf(c.emission).response);
  out.cautions.push(...unlike([...o.sample, ...o.reference], o.excitation));
  if (seen.length && (seen.length < all || new Set(seen.map((c) => doneOf(c.emission).response!.name)).size > 1)) out.cautions.push("Not all of these spectra were corrected for the detector in the same way, so they can\u2019t be compared. Do the same to each under \u201cPrepare the data\u201d.");
  if (y.phi > 1) out.cautions.unshift("The answer is above 100%, so one of the inputs must be wrong.");
  const s = o.standard;
  if (s && o.excitation !== undefined && (o.excitation < s.excitation[0] || o.excitation > s.excitation[1])) out.cautions.push(`${s.name} is recommended for excitation from ${s.excitation[0]} to ${s.excitation[1]} nm.`);
  return { ...out, solutions: [sample, reference] };
}

/** The file says that the program of the instrument has corrected this emission. */
const byInstrument = ({ emission }: Cuvette): boolean => emission.recorded?.corrected === true && !doneOf(emission).response;

/** What the files say was different between the spectra of a relative quantum yield, which have to be recorded in the same way. */
function unlike(all: Cuvette[], excitation?: number): string[] {
  const out: string[] = [];
  const spectra = [...new Map(all.map((c) => [c.emission, c])).values()];
  /** "QD1 with 5 nm and R6G with 3 nm", where the files differ. */
  const differ = (of: (c: Cuvette) => string | undefined): string | null => {
    const said = spectra.flatMap((c) => (of(c) === undefined ? [] : [[c.emission.name, of(c)!] as const]));
    const other = said.find(([, v]) => v !== said[0][1]);
    return other ? `${said[0][0]} with ${said[0][1]} and ${other[0]} with ${other[1]}` : null;
  };
  const at = (c: Cuvette) => (c.emission.fixed === undefined ? undefined : `${figure(c.emission.fixed)} nm`);
  const light = differ(at);
  const typed = spectra.find((c) => excitation !== undefined && c.emission.fixed !== undefined && Math.abs(c.emission.fixed - excitation) > 0.5);
  if (light) out.push(`The files say that these spectra were excited at different wavelengths: ${light}. The lamp isn\u2019t equally bright at both, so they can\u2019t be compared.`);
  else if (typed) out.push(`The file of ${typed.emission.name} says that it was excited at ${at(typed)}, and not at ${figure(excitation!)} nm. The absorbance has to be the one at the wavelength of excitation.`);
  const slits = differ((c) => c.emission.recorded?.slits);
  if (slits) out.push(`The files say that these spectra were recorded with different slits: ${slits}. Wider slits let more light through, so they can\u2019t be compared.`);
  const strength = differ((c) => c.emission.recorded?.sensitivity);
  if (strength) out.push(`The files say that these spectra were recorded with different sensitivities of the detector: ${strength}. Measure both with the same one.`);
  else if (spectra.some((c) => /^auto/i.test(c.emission.recorded?.sensitivity ?? ""))) out.push("The files give the sensitivity of the detector as \u201cAuto\u201d, so they don\u2019t tell which one was used. Measure sample and reference both with High, or both with Low, and it is sure to be the same.");
  const raw = spectra.filter((c) => c.emission.recorded?.corrected === false && !doneOf(c.emission).response);
  if (raw.length) out.push(raw.length < spectra.length && spectra.some(byInstrument) ? `The program of the instrument corrected some of these spectra for the lamp and the detector, but not ${raw.map((c) => c.emission.name).join(", ")}. Export all of them corrected.` : `The file${raw.length > 1 ? "s" : ""} of ${raw.map((c) => c.emission.name).join(", ")} hold${raw.length > 1 ? "" : "s"} raw readings. If sample and reference shine in different colours, export the corrected ones from the program of the instrument, or correct them under \u201cPrepare the data\u201d.`);
  return out;
}

const BROUWER = { ...CITE.brouwer, text: "Equation and reference values: Brouwer, IUPAC Technical Report, Pure Appl. Chem. 2011, 83, 2213" };

/* ---------- writing a report down ---------- */

/** How a doubt looks beside a number that leaves the page. In Word it is yellow as well. */
export const toCheck = (doubt: string) => `[Check: ${doubt}]`;

/** What came out for a sample, as rows of a table: sample, quantity and value, the same as the table of many samples lists. */
export function valueRows(sample: string, { results, table }: Report): string[][] {
  const all: Report["results"] = table ?? results;
  // on the page "In wavelength" stands beside the main result and has the working under it, and here each row stands by itself
  const name = (s: string) => (/^(In|By|Without) /.test(s) ? `${results[0].name}, ${s[0].toLowerCase()}${s.slice(1)}` : s);
  return all.map((v) => [sample, name(v.name), `${v.value}${v.note && v.note !== "see the working" ? ` (${v.note})` : ""}`]);
}

/** Plain text for a lab book, with superscripts as ^2 and subscripts run on. */
export function plainReport(title: string, r: Report): string {
  const plain = (s: string) => s.replace(/_\{([^{}]*)\}/g, "$1").replace(/\^\{([^{}]*)\}/g, "^$1");
  return [
    plain(title),
    ...r.results.map((v) => plain(`${v.name}: ${v.value}${v.note ? ` (${v.note})` : ""}`)),
    ...r.cautions.map((d) => plain(toCheck(d))),
    "",
    ...r.steps.map((s, i) => `${i + 1}. ${plain(s)}`),
    ...(r.sources.length ? ["", ...r.sources.map((s) => `${s.text}. ${s.url}`)] : []),
  ].join("\n");
}

