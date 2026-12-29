import { unitNow } from "./labels";
import type { Against, Prep } from "./prepare";
import { rescaled, type Points } from "./process";
import type { Kind, Recorded, Spectrum } from "./types";
import { farApart } from "./voltammetry";

/*
 * Potentials and currents: what the titles of their columns say, the units they are drawn in, and the electrodes that
 * potentials are measured against. Traces keep volts and amperes, or amperes per square centimetre.
 */

export const isElectric = (kind: Kind): boolean => kind === "cv" || kind === "iv";

/* ---------- what titles say ---------- */

/** Superscripts and dashes as they are typed on a keyboard: "10\u207b\u2076 A cm\u207b\u00b2" becomes "10^-6 A cm^-2". */
const typedOut = (s: string): string => s.replace(/[\u207a\u207b\u2070\u00b9\u00b2\u00b3\u2074-\u2079]+/g, "^$&").normalize("NFKC").replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\*\*/g, "^").replace(/[{}]/g, "");
/** A negative power of ten right before the unit says what each number counts: "(10^-6 A)", "/1e-5A", "(x10-3 mA/cm2)". */
const TENS = /(^|[([/,\s])(?:[xX*\u00d7\u00b7]\s*)?(?:10\s*\^?|1[eE])\s*-\s*(\d{1,2})\s*[xX*\u00d7\u00b7]?\s*(?=[munpfk\u03bc]?(?:A(?:mp)?|V(?:olt)?)(?![a-z])|[munpfk\u03bc]?(?:Amp|Volt))/;
/** Anywhere else it can be read in two ways: "I x 10^6 (A)" can be read as millionths of an ampere, or as millions. That of a concentration is no such power. */
const FACTOR = /(?:[xX*\u00d7\u00b7]\s*10+(?!\d)|(?<![\d.])10\s*\^|(?<![\d.])10?[eE](?=\s*[-+]?\d))(?!\s*\^?\s*[-+]?\s*\d+\s*[munp\u03bc]?(?:M\b|mol))/;
/** A title without its power of ten, and how much each number counts, which is left out where it can be read in two ways. */
function counted(title: string): { t: string; by?: number } {
  const t = typedOut(title).trim();
  const m = TENS.exec(t);
  if (m) return { t: t.replace(m[0], m[1]), by: Number(`1e-${m[2]}`) };
  return FACTOR.test(t) ? { t } : { t, by: 1 };
}

const NOT_VOLTS = /\benergy\b|\bev\b|\btime\b/i;
/** A unit of potential behind a name, as in "(V)", "/mV", "[V vs. SCE]" and "/ V". */
const VOLTS = /(?:[([/,]|\bin)\s*(m|\u00b5|\u03bc|u)?V(?:olts?)?(?![a-z])/i;
const REFERENCE = /\bvs\.?\s*\(?\s*([A-Z][A-Za-z0-9()/+\u207a\u2080-\u2089 .,_{}^-]*)/i;

/** Is this the title of a potential or a voltage? `scale` turns its numbers into volts. A lone letter V is `vague` about which. */
export function voltsIn(title: string): { scale: number; kind: "cv" | "iv"; vague?: true; against?: string } | null {
  const t = title.trim();
  const { t: bare, by } = counted(t);
  if (NOT_VOLTS.test(t) || by === undefined) return null;
  const unit = VOLTS.exec(bare);
  const named = /\bpotential(?![a-z])/i.test(t) ? "cv" : /\b(voltage|bias|volts?)(?![a-z])/i.test(t) ? "iv" : null;
  const letter = /^(?:<?E(?:we|cell)?>?|Vf)\b/.test(t) ? "cv" : /^[UV](?:_?\{?[a-z]*\}?)?\s*[([/]|^V$/.test(t) ? "iv" : null;
  const against = REFERENCE.exec(t)?.[1].replace(/\s*(?:[/,]\s*m?V|[([]\s*m?V\s*[)\]])$/i, "").trim().replace(/[\s.,)\]]+$/, (end) => (end.includes(")") ? ")" : ""));
  const kind = named ?? letter ?? (against ? "cv" : null);
  if (!kind || (!unit && !named && !against)) return null;
  const closed = against && (against.split("(").length > against.split(")").length ? `${against})` : against.split("(").length < against.split(")").length ? against.replace(/\)$/, "") : against);
  return { scale: by * (unit?.[1] ? (/m/.test(unit[1]) ? 1e-3 : 1e-6) : 1), kind: against ? "cv" : kind, ...(!named && !against && kind === "iv" && { vague: true as const }), ...(closed && !/^ref/i.test(closed) && { against: closed }) };
}

const SMALLER: Record<string, number> = { m: 1e-3, u: 1e-6, "\u00b5": 1e-6, "\u03bc": 1e-6, n: 1e-9, p: 1e-12, f: 1e-15, k: 1e3 };
/** "mA/cm\u00b2", "A cm^-2", "mA.cm-2", "\u00b5A cm^{\u22122}" and "A/m\u00b2" */
const AMPS = /(?:^|[([/,\s])([munpfk\u00b5\u03bc])?A(?:mp(?:ere)?s?)?(?![a-z])\s*(?:[\u00b7.*]?\s*(\/|per)?\s*(c)?m\s*\^?\s*\{?\s*([-\u2212\u207b])?\s*(?:2|\u00b2)\}?)?/;
const OTHER = /\b(charge|capacit\w*|power|luminance|efficien\w*|eqe|pce|resist\w*|impedance|temperature|time|absorb\w*|abs|energy|frequency|phase|mass|cycle|capacity|conductance|noise|error)\b/i;

/** Is this the title of a current? `scale` turns its numbers into A, or into A/cm\u00b2 where they are `per` area. Without a unit it is left out, and where a power of ten leaves two ways to read it, which is `odd`. */
export function ampsIn(title: string): { scale?: number; per: boolean; odd?: true } | null {
  const { t, by } = counted(title);
  if (OTHER.test(t)) return null;
  const m = AMPS.exec(t);
  const density = m !== null && m[4] !== undefined ? true : m !== null && m[2] !== undefined;
  const named = /\b(photo)?current(?![a-z])/i.test(t);
  const letter = /^<?(?:\|?[IiJj]\|?)(?:_?\{?[a-z0-9]*\}?)?>?\s*(?:[([/,]|$)/.test(t);
  if (!named && !(m && (letter || /^\s*[([]?\s*[munp\u00b5\u03bc]?A\b/.test(t)))) return letter && t.length < 3 ? { per: /j/i.test(t) } : null;
  if (!m) return { per: /density/i.test(t) };
  if (by === undefined) return { per: density, odd: true };
  return { scale: by * (m[1] ? SMALLER[m[1]] : 1) * (density && !m[3] ? 1e-4 : 1), per: density };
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
    kind: x.vague && s.sweeps && farApart(s.sweeps) ? "cv" : x.kind,
    xUnit: "V",
    yUnit: y.scale === undefined ? "" : y.per ? "A/cm2" : "A",
    ...own(s),
    ...(s.sweeps && { sweeps: s.sweeps.map((w) => ({ ...w, ...own(w) })) }),
    ...(x.against && !s.recorded?.reference && { recorded: { ...s.recorded, ...referenceFrom(x.against) } }),
    ...(y.odd && { warnings: [...s.warnings, `The power of ten in \u201c${title}\u201d can be read in two ways. Choose the unit of the current in the list, and check how large it is.`] }),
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
 * same standard potential of 0.222 V and the activity of chloride in it, and so does that for 1 M, which deBethune et al.
 * measured as well (doi 10.1149/1.2427448). Those of Hg/HgO are from Kawashima et al.
 * (doi 10.1021/acscatal.2c05655), who calculated them and measured the same within 3 mV. The 0.140 V that Metrohm gives
 * for 1 M NaOH belongs to about 0.25 M.
 */
export const ELECTRODES: Electrode[] = [
  { id: "agcl", name: "Ag/AgCl (sat. KCl)", volts: 0.197 },
  { id: "agcl3", name: "Ag/AgCl (3 M KCl)", volts: 0.21 },
  { id: "agcl1", name: "Ag/AgCl (1 M KCl)", volts: 0.235 },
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

export const RHE = "RHE";
/** An electrode that isn't in the list, which the text leaves open to be filled in. */
export const ANOTHER = "[reference electrode]";
export const voltsOf = (name: string): number | undefined => ELECTRODES.find((e) => e.name === name)?.volts;

/** The ways to write one half of the name. A normal calomel electrode, and one with sodium chloride, lie elsewhere. */
const HALVES: [RegExp, string][] = [
  [/^(?!.*\b(?:sodium|normal|SSCE|NCE)\b).*(?:\bSCE\b|calomel).*/i, "SCE"],
  [/^Ag\s*\/\s*AgCl/i, "Ag/AgCl"], [/^Hg\s*\/\s*Hg2SO4/i, "Hg/Hg_{2}SO_{4}"], [/^Hg\s*\/\s*HgO(?![a-z])/i, "Hg/HgO"],
];
const SATURATED = /\bsat(?:urated|\.|'?d)?(?![a-z])/i;
const MOLAR = /(\d+(?:[.,]\d+)?)\s*(?:M\b|mol\s*(?:\/\s*|dm-?|L-?)\w*)/;
const SALT = /\b(KCl|NaCl|LiCl|K2SO4|H2SO4|NaOH|KOH)\b/;

/**
 * An electrode as a file or a title names it, such as "Ag/AgCl / KCl (sat'd) (0.197 V)", by its name in the list, so that it
 * can be converted. A name with more in it than that stays as it is, and so does the potential beside one that isn't listed.
 */
export function electrodeOf(said: string): { name: string; volts?: number } | undefined {
  const [part, number] = /\(\s*([-+]?\d*[.,]?\d+)\s*V\b[^()]*\)/i.exec(said) ?? ["", ""];
  const volts = number ? Number(number.replace(",", ".")) : undefined;
  const own = said.replace(part, "").trim();
  if (!own || /unspecified|none|\?/i.test(own)) return undefined;
  const t = typedOut(own).replace(/[\^_]/g, "");
  const [form, half] = HALVES.find(([q]) => q.test(t)) ?? [];
  let name = ["Ag/Ag^{+}", "Li/Li^{+}"].find((n) => n.replace(/[\^{}]/g, "") === t) ?? /^(NCE|SSCE|NHE|SHE|RHE)\b/.exec(own)?.[1] ?? own;
  if (half === "SCE") name = half;
  else if (form && half) {
    const [salt, molar] = [SALT.exec(t)?.[1], MOLAR.exec(t)?.[1]];
    const strength = SATURATED.test(t) ? "sat." : molar && `${Number(molar.replace(",", "."))} M`;
    const more = [form, SATURATED, MOLAR, SALT, /\b(?:reference|electrode|in|aq)\b/gi].reduce<string>((r, q) => r.replace(q, " "), t);
    if (!/[a-z\d]/i.test(more)) name = salt && strength ? `${half} (${strength} ${salt.replace(/\d/g, "_{$&}")})` : strength || salt ? own : half;
    // without its filling, the potential tells which one it is
    if (name === half && volts !== undefined) name = ELECTRODES.find((e) => e.name.startsWith(half) && Math.abs(e.volts - volts) < 0.0025)?.name ?? half;
  }
  return { name, ...(volts !== undefined && voltsOf(name) === undefined && { volts }) };
}
/** The same for what a trace keeps about its recording. */
export function referenceFrom(said: string): Pick<Recorded, "reference" | "referenceAt"> {
  const e = electrodeOf(said);
  return e ? { reference: e.name, ...(e.volts !== undefined && { referenceAt: `${e.volts} V` }) } : {};
}

/** What potentials were measured against, and the conversion for it, or undefined where a number for it is missing. Of the potentials of that electrode, the typed one (`at`) counts first, then that of the file, then that of the list. */
export function converted(from: string, to: string, more: { pH?: number; fc?: number; at?: number; file?: number } = {}): Against | undefined {
  const own = more.at === undefined ? {} : { at: more.at };
  if (to === "") return from ? { from, to: from, shift: 0, ...own } : undefined;
  if (to === FERROCENE) return more.fc === undefined ? undefined : { from, to, shift: -more.fc, ...own };
  const volts = more.at ?? more.file ?? voltsOf(from);
  if (volts === undefined) return undefined;
  if (to === RHE) return more.pH === undefined ? undefined : { from, to, shift: volts + NERNST * more.pH, pH: more.pH, ...own };
  const other = voltsOf(to);
  return other === undefined ? undefined : { from, to, shift: Number((volts - other).toFixed(4)), ...own };
}

/** What the potentials of a trace are against, as far as anybody said. */
export function againstOf(t: Electric & { prep?: Pick<Prep, "area" | "against"> }): string | undefined {
  const name = t.prep?.against?.to ?? t.recorded?.reference;
  return name === ANOTHER ? undefined : name;
}

/** The title of the axis for these traces: "Potential (V vs Ag/AgCl)", or "Voltage (V)" for devices. */
export function voltsLabel(all: Parameters<typeof againstOf>[0][]): string {
  if (all.length && all.every((t) => t.kind === "iv")) return "Voltage (V)";
  const against = new Set(all.map(againstOf));
  const [one] = against;
  return against.size === 1 && one ? `Potential (V vs ${one})` : "Potential (V)";
}
