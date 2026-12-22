import type { XUnit } from "./types";

/** Planck constant × speed of light, in eV·nm (CODATA 2018, exact by definition of the SI). */
export const HC_EV_NM = 1239.841984;

/** Units that describe the same photon and so convert into each other. */
const PHOTON: ReadonlySet<XUnit> = new Set(["nm", "eV", "cm-1"]);

export const isPhoton = (u: XUnit): boolean => PHOTON.has(u);

/** Traces can share an axis when their families match. */
export function family(u: XUnit): string {
  return isPhoton(u) ? "photon" : u;
}

function toNm(v: number, from: XUnit): number {
  if (from === "nm") return v;
  return (from === "eV" ? HC_EV_NM : 1e7) / v;
}

export function convertX(v: number, from: XUnit, to: XUnit): number {
  if (from === to) return v;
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
  other: "x",
};
