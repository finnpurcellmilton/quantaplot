import { unitNow } from "./labels";
import type { Prep } from "./prepare";
import { rescaled, type Points } from "./process";
import type { Kind, Recorded, Spectrum } from "./types";
import { loopOf } from "./voltammetry";

/*
 * Potentials and currents: what the titles of their columns say, the units they are drawn in, and the electrodes that
 * potentials are measured against. Traces keep volts and amperes, or amperes per square centimetre.
 */

export const isElectric = (kind: Kind): boolean => kind === "cv" || kind === "iv";

/* ---------- what titles say ---------- */

const NOT_VOLTS = /\benergy\b|\bev\b|\btime\b/i;
/** A unit of potential behind a name, as in "(V)", "/mV", "[V vs. SCE]" and "/ V". */
const VOLTS = /(?:[([/,]|\bin)\s*(m|\u00b5|\u03bc|u)?V(?:olts?)?(?![a-z])/i;
const REFERENCE = /\bvs\.?\s*\(?\s*([A-Z][A-Za-z0-9()/+\u207a\u2080-\u2089 .,_{}^-]*)/i;

/** Is this the title of a potential or a voltage? `scale` turns its numbers into volts. A lone letter V is `vague` about which. */
export function voltsIn(title: string): { scale: number; kind: "cv" | "iv"; vague?: true; against?: string } | null {
  const t = title.trim();
  if (NOT_VOLTS.test(t)) return null;
  const unit = VOLTS.exec(t);
  const named = /\bpotential(?![a-z])/i.test(t) ? "cv" : /\b(voltage|bias|volts?)(?![a-z])/i.test(t) ? "iv" : null;
  const letter = /^(?:<?E(?:we|cell)?>?|Vf)\b/.test(t) ? "cv" : /^[UV](?:_?\{?[a-z]*\}?)?\s*[([/]|^V$/.test(t) ? "iv" : null;
  const against = REFERENCE.exec(t)?.[1].replace(/\s*(?:[/,]\s*m?V|[([]\s*m?V\s*[)\]])$/i, "").trim().replace(/[\s.,)\]]+$/, (end) => (end.includes(")") ? ")" : ""));
  const kind = named ?? letter ?? (against ? "cv" : null);
  if (!kind || (!unit && !named && !against)) return null;
  const closed = against && (against.split("(").length > against.split(")").length ? `${against})` : against.split("(").length < against.split(")").length ? against.replace(/\)$/, "") : against);
  return { scale: unit?.[1] ? (/m/.test(unit[1]) ? 1e-3 : 1e-6) : 1, kind: against ? "cv" : kind, ...(!named && !against && kind === "iv" && { vague: true as const }), ...(closed && !/^ref/i.test(closed) && { against: closed }) };
}

const SMALLER: Record<string, number> = { m: 1e-3, u: 1e-6, "\u00b5": 1e-6, "\u03bc": 1e-6, n: 1e-9, p: 1e-12, f: 1e-15, k: 1e3 };
/** "mA/cm\u00b2", "A cm^-2", "mA.cm-2", "\u00b5A cm^{\u22122}" and "A/m\u00b2" */
const AMPS = /(?:^|[([/,\s])([munpfk\u00b5\u03bc])?A(?:mp(?:ere)?s?)?(?![a-z])\s*(?:[\u00b7.*]?\s*(\/|per)?\s*(c)?m\s*\^?\s*\{?\s*([-\u2212\u207b])?\s*(?:2|\u00b2)\}?)?/;
const OTHER = /\b(charge|capacit\w*|power|luminance|efficien\w*|eqe|pce|resist\w*|impedance|temperature|time|absorb\w*|abs|energy|frequency|phase|mass|cycle|capacity|conductance|noise|error)\b/i;

/** Is this the title of a current? `scale` turns its numbers into A, or into A/cm\u00b2 where they are `per` area. Without a unit it is left out. */
export function ampsIn(title: string): { scale?: number; per: boolean } | null {
  const t = title.trim();
  if (OTHER.test(t)) return null;
  const m = AMPS.exec(t);
  const density = m !== null && m[4] !== undefined ? true : m !== null && m[2] !== undefined;
  const named = /\b(photo)?current(?![a-z])/i.test(t);
  const letter = /^<?(?:\|?[IiJj]\|?)(?:_?\{?[a-z0-9]*\}?)?>?\s*(?:[([/,]|$)/.test(t);
  if (!named && !(m && (letter || /^\s*[([]?\s*[munp\u00b5\u03bc]?A\b/.test(t)))) return letter && t.length < 3 ? { per: /j/i.test(t) } : null;
  if (!m) return { per: /density/i.test(t) };
  return { scale: (m[1] ? SMALLER[m[1]] : 1) * (density && !m[3] ? 1e-4 : 1), per: density };
}

/** Said to be a potential and a current by its titles, a trace becomes a voltammogram, or the curve of a device. */
export function asElectric(s: Spectrum): Spectrum {
  if (s.kind !== "other" || s.xUnit !== "other") return s;
  const x = voltsIn(s.xTitle ?? "");
  if (!x) return s;
  const title = s.yTitle?.trim() ?? "";
  // against a potential it is nearly always a current, unless its title says something else or gives another unit
  const y = ampsIn(title) ?? (OTHER.test(title) || /[([/]\s*[^\s)\]]+\s*[)\]]?\s*$/.test(title) ? null : { per: false });
  if (!y) return s;
  const own = (p: Points) => rescaled(p, x.scale, y.scale ?? 1);
  const { xTitle: _, yTitle: __, xUnitGuessed: ___, ...rest } = s;
  return {
    ...rest,
    // the current of a device is nearly the same there and back, and that of a voltammogram isn't
    kind: x.vague && s.sweeps && loopOf(s.sweeps) ? "cv" : x.kind,
    xUnit: "V",
    yUnit: y.scale === undefined ? "" : y.per ? "A/cm2" : "A",
    ...own(s),
    ...(s.sweeps && { sweeps: s.sweeps.map((w) => ({ ...w, ...own(w) })) }),
    ...(x.against && { recorded: { ...s.recorded, reference: s.recorded?.reference ?? x.against } }),
  };
}

/** Units that somebody can say their currents are in, when the file doesn't. */
export const GIVEN: Record<string, { by: number; unit: "A" | "A/cm2" }> = {
  A: { by: 1, unit: "A" }, mA: { by: 1e-3, unit: "A" }, "\u03bcA": { by: 1e-6, unit: "A" }, nA: { by: 1e-9, unit: "A" },
  "A/cm\u00b2": { by: 1, unit: "A/cm2" }, "mA/cm\u00b2": { by: 1e-3, unit: "A/cm2" }, "\u03bcA/cm\u00b2": { by: 1e-6, unit: "A/cm2" },
};

/* ---------- which way oxidation points ---------- */

type Way = 1 | -1;
/** What oxidation gives in the file: as it was settled, as a resistance was taken out, or as the curve looks (0 where it doesn't show it). */
export function givesOf(p: Prep | undefined, looks: number): Way {
  const turned = p?.flip ? -1 : 1;
  if (p?.down !== undefined) return p.down ? (-turned as Way) : turned;
  return looks && !p?.resistance ? (looks > 0 ? 1 : -1) : turned;
}
/** The steps once it is known what oxidation gives in the file. E \u2212 IR needs a current that is positive for it, whichever way that is drawn. */
export function turnedSo(gives: Way, looks: number, flip: boolean, resistance: number | undefined): Prep {
  const settled = flip || resistance || gives !== (looks || 1);
  return { flip: flip || undefined, resistance, down: settled ? (gives < 0) !== flip : undefined };
}

/* ---------- units to draw them in ---------- */

export const AMPERES: Record<string, number> = { A: 1, mA: 1e-3, "\u03bcA": 1e-6, nA: 1e-9, pA: 1e-12 };

type Electric = Pick<Spectrum, "kind" | "yUnit"> & { prep?: Pick<Prep, "area">; recorded?: Pick<Recorded, "reference"> };
/** Is this a current for each square centimetre, from the file or after dividing by the area? */
export const isDensity = (t: Electric): boolean => unitNow(t) === "A/cm2";
/** Does the file say how large the currents are? */
export const isMeasured = (t: Pick<Spectrum, "yUnit">): boolean => t.yUnit === "A" || t.yUnit === "A/cm2";

/** The unit that gives numbers from about 1 to 1000. Current densities are given in mA cm\u207b\u00b2 as long as that makes sense. */
export function fittingUnit(highest: number, density: boolean): string {
  if (!(highest > 0)) return density ? "mA" : "A";
  if (density && highest >= 5e-5 && highest < 10) return "mA";
  return Object.keys(AMPERES).find((u) => highest >= AMPERES[u] * 0.9995) ?? "pA";
}

/** "\u03bcA cm^{\u22122}" */
export const ampsText = (unit: string, density: boolean): string => `${unit}${density ? " cm^{\u22122}" : ""}`;
export const ampsLabel = (unit: string | null, density: boolean): string => `${density ? "Current density" : "Current"}${unit === null ? "" : ` (${ampsText(unit, density)})`}`;

/* ---------- reference electrodes ---------- */

export interface Electrode {
  id: string;
  name: string;
  /** Against the standard hydrogen electrode at 25 \u00b0C, in V. */
  volts: number;
}

/**
 * Potentials in water at 25 \u00b0C, as Metrohm gives them (application note AN-EC-002). That for 3 M KCl follows from the
 * same standard potential of 0.222 V and the activity of chloride in it. Those of Hg/HgO are from Kawashima et al.
 * (doi 10.1021/acscatal.2c05655), who calculated them and measured the same within 3 mV. The 0.140 V that Metrohm gives
 * for 1 M NaOH belongs to about 0.25 M.
 */
export const ELECTRODES: Electrode[] = [
  { id: "agcl", name: "Ag/AgCl (sat. KCl)", volts: 0.197 },
  { id: "agcl3", name: "Ag/AgCl (3 M KCl)", volts: 0.21 },
  { id: "sce", name: "SCE", volts: 0.241 },
  { id: "hg2so4", name: "Hg/Hg_{2}SO_{4} (0.5 M H_{2}SO_{4})", volts: 0.68 },
  { id: "hgo", name: "Hg/HgO (1 M NaOH)", volts: 0.108 },
  { id: "hgokoh", name: "Hg/HgO (1 M KOH)", volts: 0.105 },
  { id: "she", name: "SHE", volts: 0 },
];
/** 2.303 RT/F at 25 \u00b0C, in V for each step of pH. */
export const NERNST = 0.05916;
/** What potentials are given against in solvents other than water. */
export const FERROCENE = "Fc^{+}/Fc";

/** What the potentials of a trace are against, as far as anybody said. */
export const againstOf = (t: Electric & { prep?: Pick<Prep, "area" | "against"> }): string | undefined => t.prep?.against?.to ?? t.recorded?.reference;

/** The title of the axis for these traces: "Potential (V vs Ag/AgCl)", or "Voltage (V)" for devices. */
export function voltsLabel(all: Parameters<typeof againstOf>[0][]): string {
  if (all.length && all.every((t) => t.kind === "iv")) return "Voltage (V)";
  const against = new Set(all.map(againstOf));
  const [one] = against;
  return against.size === 1 && one ? `Potential (V vs ${one})` : "Potential (V)";
}
