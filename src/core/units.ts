import type { Kind, Spectrum, XUnit } from "./types";

/** Planck constant × speed of light, in eV·nm (CODATA 2018, exact by definition of the SI). */
export const HC_EV_NM = 1239.841984;

/** Units that describe the same photon and so convert into each other. */
const PHOTON: ReadonlySet<XUnit> = new Set(["nm", "eV", "cm-1"]);

export const isPhoton = (u: XUnit): boolean => PHOTON.has(u);

/** Time units, in ns. */
const TIME: Partial<Record<XUnit, number>> = { ns: 1, us: 1e3, ms: 1e6 };

export const isTime = (u: XUnit): boolean => u in TIME;

/** Temperatures in \u00b0C and K. */
export const isHeat = (u: XUnit): boolean => u === "C" || u === "K";
/** 0 \u00b0C in K. */
export const KELVIN = 273.15;

/** An impedance is drawn in its plane, or against the frequency. */
export const isOhm = (u: XUnit): boolean => u === "ohm" || u === "Hz";

/** Axes that run from high to low by convention. */
export const isFalling = (u: XUnit): boolean => u === "cm-1" || u === "ppm" || u === "BE";

/** Angles and scattering vectors of a diffraction pattern. */
export const isAngle = (u: XUnit): boolean => u === "2theta" || u === "q";

/** Traces can share an axis when their families match. */
export function family(u: XUnit): string {
  return isPhoton(u) ? "photon" : isTime(u) ? "ns" : isAngle(u) ? "xrd" : isHeat(u) ? "heat" : isOhm(u) ? "ohm" : u;
}

/** Sizes, delays and frequencies run over many powers of ten, so their axis is logarithmic until the user says otherwise. */
export const isWide = (u: XUnit): boolean => u === "size" || u === "lag" || u === "Hz";
/** Pressures of an isotherm can have one too, which shows how narrow pores fill, and so can times and what stands in a table, such as doses. */
export const canWide = (u: XUnit): boolean => couldWide(u) || u === "other" || isTime(u);
/** The same up to version 0.34.0, whose saved work can hold a tick for other axes that meant nothing there. */
export const couldWide = (u: XUnit): boolean => isWide(u) || u === "p/p0" || u === "kPa";

/** Kα₁ of copper in ångström, which most laboratories use. */
export const COPPER = 1.540593;

const DEGREE = Math.PI / 180;
/** The length of the scattering vector, q = 4π sin θ / λ, in 1/Å. */
export const toQ = (twoTheta: number, wavelength: number): number => (4 * Math.PI * Math.sin((twoTheta / 2) * DEGREE)) / wavelength;
/** NaN where this wavelength can't reach. */
export const toTwoTheta = (q: number, wavelength: number): number => (2 * Math.asin((q * wavelength) / (4 * Math.PI))) / DEGREE;

const INFRARED: ReadonlySet<Kind> = new Set(["absorption", "transmittance", "reflectance", "other"]);

/** Is this an infrared spectrum? It reaches below 5000 cm⁻¹ (2 μm), where UV-visible instruments stop. */
export function isInfrared(s: Pick<Spectrum, "x" | "xUnit" | "kind">): boolean {
  return s.xUnit === "cm-1" && INFRARED.has(s.kind) && s.x[0] < 5000 && s.x[s.x.length - 1] <= 16000;
}

/** Axes that make a spectrum or a pattern of whatever is plotted over them. */
const SPREAD: ReadonlySet<XUnit> = new Set(["nm", "eV", "cm-1", "raman", "keV", "BE", "2theta", "q", "ppm"]);
/** Readings over time, temperature or something that only the file has a name for aren't a spectrum, whatever was measured. */
export const isCurve = (s: Pick<Spectrum, "xUnit" | "kind">): boolean => s.xUnit === "other" || (s.kind === "other" && !SPREAD.has(s.xUnit));

/** The group a trace is plotted with. Infrared shares its units with UV-visible spectra but not its axis. */
export const groupOf = (s: Pick<Spectrum, "x" | "xUnit" | "kind"> & { nmr?: { nucleus: string }; plane?: { nuclei: [string, string] }; dosy?: { nucleus: string } }): string => {
  if (s.plane) return `2d ${s.plane.nuclei.join(" ")}`;
  if (s.dosy) return `dosy ${s.dosy.nucleus}`;
  return isInfrared(s) ? "infrared" : s.xUnit === "ppm" ? `nmr ${s.nmr?.nucleus ?? "1H"}` : family(s.xUnit);
};

/** NMR spectra of different nuclei have nothing in common on their axes, so each nucleus is a group of its own. */
export const isNmr = (group: string): boolean => group.startsWith("nmr ");

function toNm(v: number, from: XUnit): number {
  if (from === "nm") return v;
  return (from === "eV" ? HC_EV_NM : 1e7) / v;
}

/** `wavelength` is that of the X-rays, for a diffraction pattern. */
export function convertX(v: number, from: XUnit, to: XUnit, wavelength = COPPER): number {
  if (from === to) return v;
  if (isAngle(from) && isAngle(to)) return to === "q" ? toQ(v, wavelength) : toTwoTheta(v, wavelength);
  if (isHeat(from) && isHeat(to)) return to === "K" ? v + KELVIN : v - KELVIN;
  if (isTime(from) && isTime(to)) return (v * TIME[from]!) / TIME[to]!;
  if (!isPhoton(from) || !isPhoton(to)) throw new Error(`cannot convert ${from} to ${to}`);
  const nm = toNm(v, from);
  if (to === "nm") return nm;
  return (to === "eV" ? HC_EV_NM : 1e7) / nm;
}

/**
 * |d(from)/d(to)| at a point: the factor that keeps the area of an emission band the same when
 * a spectrum recorded per nm is drawn per eV (Mooney & Kambhampati, J. Phys. Chem. Lett. 2013).
 */
export function jacobian(v: number, from: XUnit, to: XUnit): number {
  if (from === to) return 1;
  const nm = toNm(v, from);
  const perNm = (u: XUnit) => (u === "nm" ? 1 : (u === "eV" ? HC_EV_NM : 1e7) / (nm * nm));
  return perNm(from) / perNm(to);
}

export const X_LABEL: Record<XUnit, string> = {
  nm: "Wavelength (nm)",
  eV: "Photon energy (eV)",
  "cm-1": "Wavenumber (cm^{-1})",
  raman: "Raman shift (cm^{-1})",
  ns: "Time (ns)",
  us: "Time (\u03bcs)",
  ms: "Time (ms)",
  min: "Retention time (min)",
  keV: "X-ray energy (keV)",
  "2theta": "2\u03b8 (\u00b0)",
  q: "q (\u00c5^{-1})",
  ppm: "Chemical shift (ppm)",
  V: "Potential (V)",
  C: "Temperature (\u00b0C)",
  K: "Temperature (K)",
  mins: "Time (min)",
  h: "Time (h)",
  size: "Diameter (nm)",
  lag: "Delay time (\u03bcs)",
  mV: "Zeta potential (mV)",
  "p/p0": "Relative pressure (p/p_{0})",
  kPa: "Pressure (kPa)",
  ohm: "Z\u2032 (\u03a9)",
  Hz: "Frequency (Hz)",
  BE: "Binding energy (eV)",
  name: "",
  other: "x",
};
