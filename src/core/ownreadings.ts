import { gasName, inAmounts, isSorption } from "./adsorption";
import { AMPERES, ampsLabel, fittingUnit, isDensity, isElectric, isMeasured, voltsLabel } from "./currents";
import { suggestWindow } from "./decay";
import { treated } from "./infrared";
import { ramanLabel, unitNow, yLabel } from "./labels";
import { sideOf, type Side } from "./owned";
import type { Weigh } from "./ownfit";
import { toUnit, usable, type Points } from "./process";
import { isPercent } from "./tauc";
import { heatLabel } from "./thermal";
import type { Trace } from "./trace";
import type { XUnit } from "./types";
import { isInfrared, isPhoton, isTime, X_LABEL } from "./units";
import { figure } from "./working";

/* The readings of a trace as a typed formula meets them: in the units of the figure, and with words for both axes. */

export interface Readable extends Points {
  xSide: Side;
  ySide: Side;
  /** For the axes of the plot. */
  xLabel: string;
  yLabel: string;
  /** The start of a caption. */
  what: string;
  /** What was done to the readings before the fit. */
  before: string[];
  /** Each is a measurement of its own, and not a part of a scan. */
  apart: boolean;
}

/** Traces that a formula can be fitted to. The others have better tools here, or no axis that a formula could be against. */
export const canFit = (t: Trace): boolean => ["absorption", "emission", "excitation", "transmittance", "reflectance", "cd", "g", "decay", "cv", "iv", "dsc", "tga", "dtg", "acf", "iso", "other"].includes(t.kind) && !["keV", "2theta", "q", "ppm", "ohm", "Hz", "BE", "name", "min", "mins", "size", "mV"].includes(t.xUnit) && !t.plane && !t.dosy && !t.calculated;

const SPECTRA: Partial<Record<Trace["kind"], string>> = { absorption: "Absorption", emission: "Emission", excitation: "Excitation", cd: "CD", transmittance: "Transmittance", reflectance: "Reflectance", g: "g-factor" };

function whatIs(t: Trace, x: Side, y: Side): string {
  if (t.kind === "decay") return "Photoluminescence decay of [sample] in [solvent]";
  if (t.kind === "cv") return "Voltammogram of [sample]";
  if (t.kind === "iv") return "Current of [sample] against the voltage";
  if (t.kind === "dsc") return "DSC curve of [sample]";
  if (t.kind === "tga") return "Thermogravimetric curve of [sample]";
  if (t.kind === "dtg") return "Rate of mass loss of [sample]";
  if (t.kind === "acf") return "Correlogram of [sample] in [solvent]";
  if (isSorption(t.kind)) return `${t.down ? "Desorption" : "Adsorption"} isotherm of ${gasName(t.gas?.gas)} on [sample]`;
  if (isInfrared(t)) return "Infrared spectrum of [sample]";
  if (t.xUnit === "raman") return "Raman spectrum of [sample]";
  if (isPhoton(t.xUnit)) return `${SPECTRA[t.kind] ?? "Measured"} spectrum of [sample] in [solvent]`;
  const name = y.words.replace(/^the /, "");
  // a symbol, such as k or pH, stays as it is
  return `${/^[a-z]{2}/.test(name) ? name.charAt(0).toUpperCase() + name.slice(1) : name} of [sample] against ${x.words}`;
}

const known = new WeakMap<Float64Array, { key: string; r: Readable }>();

/** A trace in this unit of its horizontal axis. */
export function readable(t: Trace, unit: XUnit): Readable {
  const key = JSON.stringify([t.kind, t.xUnit, unit, t.yUnit, t.xTitle, t.yTitle, t.prep, t.recorded?.reference]);
  const had = known.get(t.y);
  if (had?.key === key) return had.r;
  const r = made(t, unit);
  known.set(t.y, { key, r });
  return r;
}

function made(t: Trace, unit: XUnit): Readable {
  const before: string[] = [];
  let s: Pick<Trace, "x" | "y" | "xUnit" | "kind" | "yUnit"> = t;
  let title: string;
  if (isInfrared(t)) {
    s = treated(t, "absorbance", false);
    title = t.kind === "other" ? t.yTitle?.trim() || "Intensity (a.u.)" : "Absorbance";
    if (s.kind !== t.kind) before.push(`${t.kind === "reflectance" ? "Reflectance" : "Transmittance"} was turned into absorbance first, A = \u2212log T, because bands add up only there.`);
  } else if (isElectric(t.kind)) {
    const top = t.y.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
    const u = isMeasured(t) ? fittingUnit(top, isDensity(t)) : null;
    if (u) s = { ...t, y: t.y.map((v) => v / AMPERES[u]) };
    title = ampsLabel(u, isDensity(t));
  } else if (isSorption(t.kind)) {
    const as = inAmounts(t, t.xUnit === "kPa" ? "mmol/g" : "cm3/g");
    s = { ...t, ...as };
    title = yLabel(["iso"], "none", false, [as.yUnit]);
  } else if (t.kind === "dsc") title = heatLabel(unitNow(t), "up");
  else if (t.xUnit === "raman") title = ramanLabel("none");
  else if (t.kind === "other") title = t.yTitle?.trim() || (t.xUnit === "other" ? "Value" : yLabel(["other"], "none"));
  else {
    const u = usable(t);
    if (u.from !== undefined) before.push(`Readings below ${u.from.toFixed(0)} nm were left out, because no light came through there.`);
    s = u.trace;
    title = yLabel([t.kind], "none", isPercent(t), [unitNow(t)]);
  }
  const p = toUnit(s, unit);
  if (t.kind === "emission" && isPhoton(t.xUnit) && !isInfrared(t) && t.xUnit !== unit) before.push(`The emission was recorded for equal steps in ${t.xUnit === "nm" ? "wavelength" : "energy"}, so each reading was multiplied by |d${t.xUnit === "nm" ? "\u03bb" : "E"}/d${unit === "nm" ? "\u03bb" : "E"}| for this axis.`);
  // ranges are cut out of readings that go one way
  const good = [...p.x.keys()].filter((i) => Number.isFinite(p.x[i]) && Number.isFinite(p.y[i])).sort((a, b) => p.x[a] - p.x[b]);
  const all = good.length === p.x.length && good.every((v, i) => v === i);

  const across = t.xUnit === "V" ? voltsLabel([t]) : unit === "other" ? t.xTitle?.trim() || "x" : X_LABEL[unit];
  const xSide = unit === "p/p0" ? { words: "the relative pressure p/p_{0}", unit: "" } : sideOf(across.replace(/ vs [^()]*(?=\))/, ""));
  const against = / (vs [^()]*)\)/.exec(across)?.[1];
  if (against) xSide.words += ` ${against}`;
  const ySide = t.kind === "acf" ? { words: "g_{2} \u2212 1", unit: "" } : sideOf(title.replace(/, exo up$/, ""));
  if (t.kind === "decay") ySide.words = "the number of counts";
  if (t.kind === "dsc") before.push("Heat that the sample gives off counts as above zero.");
  return {
    x: all ? p.x : Float64Array.from(good, (i) => p.x[i]),
    y: all ? p.y : Float64Array.from(good, (i) => p.y[i]),
    xSide, ySide, xLabel: across, yLabel: title, before,
    what: whatIs(t, xSide, ySide),
    apart: (t.xUnit === "other" && t.x.length <= 40) || (isSorption(t.kind) && t.x.length <= 150),
  };
}

/** How uncertain the readings of such a trace usually are. Numbers of photons scatter by their root. */
export const usualWeigh = (t: Trace): Weigh => (t.kind === "decay" && t.y.every((v) => Number.isInteger(v) && v >= 0) ? "counts" : "even");

/** A part of the readings, and from where x is counted. */
export interface Part extends Points {
  range: [number, number];
  /** Taken off x before the fit. */
  zero: number;
  xSide: Side;
  before: string[];
}

/** Where a fit of a decay starts until the user says otherwise: once the pulse is over. */
function tail(t: Trace, r: Readable): [number, number] | undefined {
  if (t.kind !== "decay") return undefined;
  const w = suggestWindow(r.y, false);
  return w ? [r.x[w.lo], r.x[w.hi]] : undefined;
}

/** Time is counted from the start of the range, or as it is in the file. */
export const canCount = (t: Trace): boolean => isTime(t.xUnit);

/** The readings to fit, or why there are none. */
export function partOf(t: Trace, r: Readable, range: [number, number] | undefined, fresh: boolean): Part | string {
  const n = r.x.length;
  if (!n) return "This trace has no readings that a formula could be fitted to.";
  const [lo, hi] = range ?? tail(t, r) ?? [r.x[0], r.x[n - 1]];
  let from = r.x.findIndex((v) => v >= lo - 1e-9 * Math.abs(lo));
  let to = r.x.findLastIndex((v) => v <= hi + 1e-9 * Math.abs(hi));
  if (from < 0 || to < from) [from, to] = [0, -1];
  if (to < from) return "There are no readings in this range.";
  const all = from === 0 && to === n - 1;
  const zero = fresh ? r.x[from] : 0;
  const u = r.xSide.unit && ` ${r.xSide.unit}`;
  const x = all ? r.x : r.x.subarray(from, to + 1);
  return {
    x: zero ? x.map((v) => v - zero) : x,
    y: all ? r.y : r.y.subarray(from, to + 1),
    range: [r.x[from], r.x[to]],
    zero,
    xSide: fresh ? { ...r.xSide, words: "the time from the start of the range" } : r.xSide,
    before: [...r.before, ...(fresh ? [`The time is counted from ${figure(r.x[from], 5)}${u}, where the range starts.`] : [])],
  };
}
