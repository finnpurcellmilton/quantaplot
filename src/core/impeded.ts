import { acrossSurface, between, compareCircuits, FLATTEST, impedanceOf, isSound, partsOf, throughLayer, timeOf, unseenSeries, type Circuit, type CircuitFit, type Compared, type Impedance, type Part, type Values } from "./impedance";
import { italics } from "./ink";
import { failing, kramersKronig, soundRange, type Check } from "./kramers";
import { list } from "./labels";
import { plusMinus } from "./sizes";
import { CITE } from "./sources";
import type { Trace } from "./trace";
import { KELVIN } from "./units";
import { figure, full, type Report } from "./working";

/* What the tools for impedance answer: whether the readings can be trusted, and the values of a circuit, with the working behind them. */

type Spectrum = Pick<Trace, "name" | "x" | "y" | "yUnit" | "hertz" | "recorded" | "prep">;

const empty = (): Report => ({ results: [], steps: [], cautions: [], sources: [], written: { result: "", method: [] } });
export const percent = (v: number): string => (v >= 0.1 ? `${(100 * v).toFixed(0)}%` : v >= 0.01 ? `${(100 * v).toFixed(1)}%` : `${(100 * v).toFixed(2)}%`);

const PREFIX: [number, string][] = [[1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "\u03bc"], [1e-9, "n"], [1e-12, "p"]];
const prefixFor = (v: number): [number, string] => PREFIX.find(([p]) => Math.abs(v) >= 0.9995 * p) ?? PREFIX[PREFIX.length - 1];
/** A value with its error in a unit that suits it, such as "12.3 \u00b1 0.2 k\u03a9". */
export function quantity(v: number, error: number, unit: string, digits = 4): string {
  const [p, letter] = v ? prefixFor(v) : [1, ""];
  return `${Number.isFinite(error) && error > 1e-6 * Math.abs(v) ? plusMinus(v / p, error / p) : figure(v / p, digits)} ${letter}${unit}`;
}
/** A number with its error over one power of ten, for units without prefixes. */
function scaled(v: number, error: number): string {
  if (!(v > 0) || (v >= 0.01 && v < 1e4)) return Number.isFinite(error) && error > 1e-6 * v ? plusMinus(v, error) : figure(v);
  const e = Math.floor(Math.log10(v));
  const by = 10 ** e;
  return `${Number.isFinite(error) && error > 1e-6 * v ? `(${plusMinus(v / by, error / by)})` : full(v / by, 4)} \u00d7 10^{${String(e).replace("-", "\u2212")}}`;
}
export const hertz = (f: number): string => {
  const [p, letter] = f < 1 && f >= 0.1 ? [1, ""] : prefixFor(f);
  return `${Number((f / p).toPrecision(3))} ${letter}Hz`;
};

/** Is it for each cm\u00b2 of the electrode? */
const perArea = (t: Pick<Spectrum, "yUnit" | "prep">): boolean => t.yUnit === "ohm cm2" || t.prep?.area !== undefined;
export const ohmOf = (t: Pick<Spectrum, "yUnit" | "prep">): string => (perArea(t) ? "\u03a9 cm^{2}" : "\u03a9");

/* ---------- which readings are used ---------- */

export interface Range {
  from?: number;
  to?: number;
  /** Frequencies of readings to leave out. */
  skip?: number[];
}

const memory = new WeakMap<Float64Array, Map<string, Impedance>>();
/** The readings of a trace in a range. The same ones come back as the same object, so that what was found out about them is kept. */
export function readings(t: Spectrum, r: Range = {}): Impedance | null {
  if (!t.hertz) return null;
  const known = memory.get(t.y) ?? new Map<string, Impedance>();
  memory.set(t.y, known);
  const key = `${r.from ?? ""} ${r.to ?? ""} ${(r.skip ?? []).join(" ")}`;
  const had = known.get(key);
  if (had) return had;
  const whole = impedanceOf(t);
  if (!whole) return null;
  const part = between(whole, r.from, r.to);
  const keep = (_: number, i: number) => !(r.skip ?? []).some((f) => Math.abs(part.f[i] / f - 1) < 0.004);
  const z = r.skip?.length ? { f: part.f.filter(keep), re: part.re.filter(keep), im: part.im.filter(keep) } : part;
  known.set(key, z);
  return z;
}

/* ---------- the check ---------- */

/** Differences that are alike by more than this go in waves, and noise doesn\u2019t. */
const WAVES = 0.55;

/** A reading is wrong if it is off by so many times what is typical. One good reading in a hundred is off by 2.5 times that. */
const ASTRAY = 4;
/** Noise above this share of the limit takes many readings past it. */
const NOISY = 0.6;

export interface Verdict {
  /** All is well but for noise, or a few single readings aren\u2019t, or many scatter, or a part of them goes one way together. */
  kind: "good" | "single" | "noisy" | "bent";
  check: Check;
  /** The places of the readings that are off by more than the limit. */
  off: number[];
  /** Those of them that are wrong, and not only at the edge of the noise. */
  wrong: number[];
  /** For a part that goes one way: the frequencies between which the rest passes. */
  sound: [number, number] | null;
}

export function verdict(z: Impedance, limit: number): Verdict | null {
  const check = kramersKronig(z);
  if (!check) return null;
  const off = failing(check, limit);
  // from the middle one of the differences, so that a few wrong readings don\u2019t count
  const each = [...check.re, ...check.im].map(Math.abs).sort((a, b) => a - b);
  const typical = 1.48 * each[each.length >> 1] * Math.sqrt(each.length / Math.max(1, each.length - check.count - 3));
  const wrong = failing(check, Math.max(limit, ASTRAY * typical));
  const alone = wrong.every((i, k) => i !== wrong[k - 1] + 1) && wrong.length <= Math.max(1, 0.08 * z.f.length);
  const kind = !off.length ? "good" : check.waves > WAVES ? "bent" : typical > NOISY * limit || !alone ? "noisy" : wrong.length ? "single" : "good";
  return { kind, check, off, wrong, sound: kind === "bent" ? soundRange(z, limit) : null };
}

/** How far the readings scatter, for judging a fit. */
export const noiseOf = (z: Impedance): number => kramersKronig(z)?.miss ?? 0;

export function checkReport(t: Spectrum, z: Impedance, limit: number): Report | string {
  const v = verdict(z, limit);
  if (!v) return "This check needs six readings or more at different frequencies.";
  const { check: c, off, wrong, sound, kind } = v;
  const [n, last] = [z.f.length, z.f.length - 1];
  const past = `${off.length} of ${n} readings ${off.length > 1 ? "are" : "is"} off by more than ${percent(limit)}`;
  const only = kind === "good" || kind === "single" ? off.length - wrong.length : 0;
  const out = empty();
  const worst = [...z.f.keys()].reduce((a, b) => (Math.max(Math.abs(c.re[b]), Math.abs(c.im[b])) > Math.max(Math.abs(c.re[a]), Math.abs(c.im[a])) ? b : a));
  out.results.push(
    { name: "Kramers\u2013Kronig check", value: kind === "good" ? "passed" : kind === "single" ? "passed but for single readings" : kind === "noisy" ? "noisy" : "not passed", note: !off.length ? `all ${n} readings agree within ${percent(limit)}` : `${past}${!only ? "" : only === off.length ? ", but no further than noise goes" : `, ${only} of them no further than noise goes`}` },
    { name: "Typical difference", value: percent(c.miss), note: "of the impedance" },
    { name: "Largest difference", value: percent(c.most), note: `at ${hertz(z.f[worst])}` },
  );
  if (kind === "bent") out.results.push({ name: "Range that passes", value: sound ? `${hertz(sound[0])} to ${hertz(sound[1])}` : "none", note: sound ? "found by leaving out readings from the ends" : "however many readings are left out from the ends" });
  const named = kind === "single" ? wrong : kind === "noisy" ? off : [];
  if (named.length) out.results.push({ name: named.length > 1 ? "Readings that are off" : "The reading that is off", value: named.length > 6 ? `${named.length} of them` : list(named.map((i) => hertz(z.f[i]))) });
  out.steps.push(
    "In a cell that answers in proportion to a small voltage, only to that, and that doesn\u2019t change meanwhile, the real part of the impedance follows from the imaginary part and the other way round. These are the relations of Kramers and Kronig.",
    `A row of resistors with a capacitor across each obeys them always. Such a row is fitted to the readings: Z(\u03c9) = R + j\u03c9L + 1/(j\u03c9C) + \u03a3 R_{k}/(1 + j\u03c9\u03c4_{k}). The times \u03c4_{k} are fixed, evenly spread on a logarithmic scale from ${hertz(z.f[0])} to ${hertz(z.f[last])}. So the resistances, which may be negative, follow from linear equations.`,
    `${c.count} times were enough here. Their number goes up until the negative resistances reach 15% of the positive ones, and beyond that as long as the row still comes clearly nearer to the readings.`,
    `Difference = (measured \u2212 row)/|Z|, for the real and the imaginary part. Typical difference: \u221a[\u03a3 difference^{2}/(2 \u00d7 ${n} \u2212 ${c.count + 3})] = ${percent(c.miss)}.`,
  );
  if (kind === "bent") {
    const low = off.filter((i) => i > n / 2).length > off.length / 2;
    out.cautions.push(`The differences go in waves and don\u2019t scatter, so something other than noise is wrong, mostly at ${low ? "low" : "high"} frequencies. ${low ? "These readings take longest. The cell probably changed meanwhile: its potential drifted, its surface changed, or it wasn\u2019t at rest yet." : "There, the cables, the reference electrode or the limits of the instrument often show."}${sound ? ` Fit only the readings from ${hertz(sound[0])} to ${hertz(sound[1])}.` : ""}`);
  } else if (kind === "single") out.cautions.push(`${wrong.length > 1 ? "These readings stand" : "This reading stands"} alone, and the ones beside ${wrong.length > 1 ? "them" : "it"} are good.${wrong.some((i) => [50, 60, 100, 120, 150, 180].some((m) => Math.abs(z.f[i] / m - 1) < 0.08)) ? " The mains (50 or 60 Hz and multiples) often cause this." : ""} Leave ${wrong.length > 1 ? "them" : "it"} out of a fit.`);
  else if (kind === "noisy") out.cautions.push(`The differences scatter to both sides, as noise does. The cell probably didn\u2019t change, but values from a fit are less certain. A higher amplitude, more periods for each frequency or a shielded cell would help.`);
  if (z.f[0] / z.f[last] < 100) out.cautions.push("The readings run over less than two powers of ten in frequency. In so short a range, the check finds little.");
  out.steps.push("What passes can still be wrong for another reason: this check doesn\u2019t notice a wrong area, a resistance of the cables, or a cell that settled before the first reading.");
  out.sources.push(CITE.boukamp, CITE.linkk);
  out.written = {
    result: `${t.name}: ${!off.length ? `all readings from ${hertz(z.f[last])} to ${hertz(z.f[0])} agree with the Kramers\u2013Kronig relations within ${percent(limit)}` : sound ? `the readings from ${hertz(sound[0])} to ${hertz(sound[1])} agree with the Kramers\u2013Kronig relations within ${percent(limit)}` : `${n - off.length} of ${n} readings agree with the Kramers\u2013Kronig relations within ${percent(limit)}`}.`,
    method: [{ text: "The consistency of the impedance spectra was checked with the linear Kramers\u2013Kronig test, a fit of RC elements in series with fixed time constants.", cites: [CITE.boukamp, CITE.linkk] }],
  };
  return out;
}

/* ---------- circuits ---------- */

const arcText = (c: Circuit, k: number, inside: string): string => `(${c.cpe ? "Q" : "C"}_{${k}}\u2225${inside.includes("\u2013") ? `(${inside})` : inside})`;
/** Diffusion elements have names of their own: W, and T and O for a layer with an open or a closed end. */
export const DIFFUSE = { none: "", deep: "W", open: "W_{s}", closed: "W_{o}" } as const;
/** A circuit in one line, such as R\u2080\u2013(Q\u2081\u2225(R\u2081\u2013W)). */
export function circuitText(c: Circuit): string {
  const w = DIFFUSE[c.diffusion];
  const then = (r: string) => (w ? `${r}\u2013${w}` : r);
  const body = c.layout === "line" ? w || `${c.cpe ? "Q" : "C"}_{1}` : c.layout === "one" ? arcText(c, 1, then("R_{1}")) : c.layout === "two" ? `${arcText(c, 1, "R_{1}")}\u2013${arcText(c, 2, then("R_{2}"))}` : arcText(c, 1, `R_{1}\u2013${arcText(c, 2, then("R_{2}"))}`);
  return `${c.cable ? "L\u2013" : ""}R_{0}\u2013${body}`;
}

/** The arc whose resistance the diffusion comes after, or 0 without one. */
const inner = (c: Circuit): 0 | 1 | 2 => (c.layout === "line" ? 0 : c.layout === "one" ? 1 : 2);

/** What the user knows about the cell. */
export interface Cell {
  /** The concentration of each of the two forms, in mM. */
  concentration?: number;
  electrons?: number;
  /** Of the electrode, in cm\u00b2, where the impedances aren\u2019t for each cm\u00b2 already. */
  area?: number;
  /** Of the layer that something diffuses through, in \u03bcm. */
  thickness?: number;
}

const NOTE: Record<Part, string> = {
  R0: "in series with the rest, mostly the electrolyte",
  R1: "the width of the first arc",
  R2: "the width of the second arc",
  Q1: "", Q2: "",
  n1: "1 for a capacitor, 0.5 for diffusion",
  n2: "1 for a capacitor, 0.5 for diffusion",
  s: "Warburg\u2019s coefficient \u03c3",
  Rw: "the resistance of the diffusion, once it has crossed the layer",
  tw: "the time that this takes, d^{2}/D",
  L: "of the cables",
};
const SIGN: Record<Part, string> = { R0: "R_{0}", R1: "R_{1}", R2: "R_{2}", Q1: "Q_{1}", Q2: "Q_{2}", n1: "n_{1}", n2: "n_{2}", s: "\u03c3", Rw: "R_{W}", tw: "\u03c4_{W}", L: "L" };
export const signOf = (k: Part, cpe = true): string => (cpe ? SIGN[k] : SIGN[k].replace("Q", "C"));

/** One value of a fit with its error and its unit. */
export function valueText(t: Spectrum, f: CircuitFit, k: Part): string {
  const [v, e] = [f.values[k]!, f.errors[k]!];
  const per = perArea(t) ? " cm^{\u22122}" : "";
  const by = perArea(t) ? " cm^{2}" : "";
  if (k === "n1" || k === "n2") return e > 0 && Number.isFinite(e) ? plusMinus(v, e) : full(v, 3);
  if (k === "Q1" || k === "Q2") return f.circuit.cpe ? `${scaled(v, e)} S s^{n}${per}` : `${quantity(v, e, "F")}${per}`;
  if (k === "s") return `${scaled(v, e)} \u03a9${by} s^{\u2212\u00bd}`;
  if (k === "tw") return quantity(v, e, "s");
  if (k === "L") return `${quantity(v, e, "H")}${by}`;
  return `${quantity(v, e, "\u03a9")}${by}`;
}

/** A value whose error is more than this share of it isn\u2019t fixed by the readings. */
const LOOSE = 0.5;
export const isLoose = (f: CircuitFit, k: Part): boolean => k[0] !== "n" && k !== "L" && !(f.errors[k]! <= LOOSE * f.values[k]!);

/** One unit for a column of a table, from the value in the middle of it. */
function unitFor(values: number[], unit: string): { by: number; unit: string } {
  const sorted = values.filter((v) => v > 0).sort((a, b) => a - b);
  const [by, letter] = sorted.length ? prefixFor(sorted[sorted.length >> 1]) : [1, ""];
  // nobody says kiloseconds
  return unit === "s" && by > 1 ? { by: 1, unit } : { by, unit: `${letter}${unit}` };
}

/** The values of one circuit for several spectra with their errors, each column in one unit that suits its values. */
export function fitTable(all: { t: Spectrum; fit: CircuitFit | null }[], c: Circuit): { head: string[]; body: string[][]; mixed: boolean } {
  const parts = partsOf({ ...c, cable: all.some(({ fit }) => fit?.circuit.cable) });
  const dense = all.every(({ t }) => perArea(t));
  const [per, by] = dense ? [" cm^{\u22122}", " cm^{2}"] : ["", ""];
  const dash = "\u2014";
  const unitOf = (k: Part): [string, string] => (k[0] === "Q" ? (c.cpe ? ["S", ` s^{n}${per}`] : ["F", per]) : k === "s" ? ["\u03a9", `${by} s^{\u2212\u00bd}`] : k === "tw" ? ["s", ""] : k === "L" ? ["H", by] : ["\u03a9", by]);
  const written = (v: number, error: number, size: number): string => (Number.isFinite(error) && error > 1e-6 * Math.abs(v) ? plusMinus(v / size, error / size) : figure(v / size));
  const hidden = (f: CircuitFit, k: Part): number | null => (k === "R0" ? unseenSeries(f) : null);
  const column = (name: string, [unit, rest]: [string, string], of: (f: CircuitFit) => { value: number; error: number } | string): { head: string; cells: string[] } => {
    const found = all.map(({ fit }) => (fit ? of(fit) : dash));
    const u = unitFor(found.flatMap((q) => (typeof q === "string" ? [] : [q.value])), unit);
    return { head: `${name} (${u.unit}${rest})`, cells: found.map((q) => (typeof q !== "string" ? written(q.value, q.error, u.by) : q[0] === "<" ? `< ${figure(Number(q.slice(1)) / u.by, 1)}` : q)) };
  };
  const columns = [
    ...parts.map((k) => (k[0] === "n" ? { head: signOf(k), cells: all.map(({ fit }) => (fit ? written(fit.values[k]!, fit.errors[k]!, 1) : dash)) } : column(signOf(k, c.cpe), unitOf(k), (f) => (f.values[k] === undefined ? dash : hidden(f, k) !== null ? `<${hidden(f, k)}` : isLoose(f, k) ? "not fixed" : { value: f.values[k]!, error: f.errors[k]! })))),
    ...((c.cpe && c.layout !== "line" ? (c.layout === "one" ? [1] : [1, 2]) : []) as (1 | 2)[]).map((i) => column(`Capacitance ${i}`, ["F", per], (f) => (isLoose(f, `R${i}`) || !(f.values.R0! > 0) ? dash : capacitance(f, i)))),
    { head: "Misfit (%)", cells: all.map(({ fit }) => (fit ? figure(100 * fit.miss, 3) : dash)) },
  ];
  return { head: ["Spectrum", ...columns.map((q) => q.head)], body: all.map(({ t }, i) => [t.name, ...columns.map((q) => q.cells[i])]), mixed: !dense && all.some(({ t }) => perArea(t)) };
}

/** The capacitance behind a constant phase element at an electrode, by the equation of Brug, with the resistances before the arc in series. */
export function capacitance(f: CircuitFit, k: 1 | 2): { value: number; error: number } {
  const c = f.circuit;
  const before = (v: Values) => v.R0! + (c.layout === "coat" && k === 2 ? v.R1! : 0);
  return f.derive((v) => (c.cpe ? acrossSurface(v, k, Math.max(before(v), 1e-12)) : v[`Q${k}`]!));
}

const [GAS, FARADAY] = [8.314462618, 96485.33212];
/** The temperature of the cell in K, or that of a warm room where the file has none. */
function kelvinOf(said: string | undefined): number {
  const m = /([-\d.]+)\s*(K|\u00b0C)/.exec(said ?? "");
  return m && Number.isFinite(Number(m[1])) ? Number(m[1]) + (m[2] === "K" ? 0 : KELVIN) : KELVIN + 25;
}

export interface Judged {
  noise: number;
  /** Other circuits that come as near to the readings. */
  others: Circuit[];
  verdict: Verdict | null;
}

/** How the result compares with the others that were tried. */
export function judge(z: Impedance, f: CircuitFit, limit: number, compared: Compared | null = compareCircuits(z, noiseOf(z), f.weights, f.circuit.cable)): Judged {
  // a circuit with more to it always comes as near, so only those that take no more values are rivals
  const others = (compared?.good ?? []).map((g) => g.circuit).filter((c) => circuitText(c) !== circuitText(f.circuit) && partsOf(c).length <= partsOf(f.circuit).length);
  return { noise: noiseOf(z), others, verdict: verdict(z, limit) };
}

export function circuitReport(t: Spectrum, f: CircuitFit, j: Judged, cell: Cell = {}): Report {
  const { circuit: c, z, values: v } = f;
  const parts = partsOf(c);
  const out = empty();
  const [n, last] = [z.f.length, z.f.length - 1];
  const wide = `${hertz(z.f[last])} to ${hertz(z.f[0])}`;
  const unseen = unseenSeries(f);
  const loose = parts.filter((k) => isLoose(f, k) && !(k === "R0" && unseen !== null));
  for (const k of parts) {
    if (k === "n1" || k === "n2") continue;
    if (k === "Q1" || k === "Q2") {
      const i = Number(k[1]) as 1 | 2;
      out.results.push({ name: signOf(k, c.cpe), value: valueText(t, f, k), ...(c.cpe && { note: `n_{${i}} = ${valueText(t, f, `n${i}`)}` }) });
      continue;
    }
    if (k === "R0" && unseen !== null) {
      out.results.push({ name: SIGN.R0, value: `less than about ${quantity(unseen, Infinity, "\u03a9", 1)}${perArea(t) ? " cm^{2}" : ""}`, note: "in series with the rest, and too small to see beside it" });
      continue;
    }
    out.results.push({ name: SIGN[k], value: loose.includes(k) && k !== "s" ? `about ${valueText(t, { ...f, errors: { ...f.errors, [k]: Infinity } }, k)}` : valueText(t, f, k), note: loose.includes(k) ? "not fixed by the readings" : c.layout === "one" && k === "R1" ? "the width of the arc, such as that of the charge transfer" : NOTE[k] });
  }
  const per = perArea(t) ? " cm^{\u22122}" : "";
  for (const i of c.cpe && c.layout !== "line" ? (c.layout === "one" ? [1] : [1, 2]) as (1 | 2)[] : []) {
    if ((v[`n${i}`] ?? 1) < 0.6 || loose.includes(`R${i}`) || !(v.R0! > 0)) continue;
    const q = capacitance(f, i);
    if (Number.isFinite(q.error) && q.error < q.value) out.results.push({ name: `Capacitance behind Q_{${i}}`, value: `${quantity(q.value, q.error, "F")}${per}`, note: "for an uneven surface, by the equation of Brug" });
  }
  out.results.push({ name: "Typical misfit", value: percent(f.miss), note: `of the impedance, ${j.verdict?.kind === "bent" ? `and the Kramers\u2013Kronig check misses by ${percent(j.noise)}` : `and the readings scatter by ${percent(j.noise)}`}` });

  /* what follows about the cell */
  const area = perArea(t) ? 1 : cell.area;
  const e = cell.electrons ?? 1;
  const k = inner(c);
  const T = kelvinOf(t.recorded?.temperature);
  if (c.diffusion === "deep" && area && cell.concentration! > 0 && v.s! > 0) {
    const mol = cell.concentration! * 1e-6;
    const D = f.derive((q) => ((GAS * T) / (Math.SQRT2 * e * e * FARADAY ** 2 * area * q.s!) * (2 / mol)) ** 2);
    out.results.push({ name: "Diffusion coefficient D", value: `${scaled(D.value, D.error)} cm^{2}/s`, note: "the same for both forms" });
    out.steps.push(`\u03c3 = [RT/(\u221a2 n^{2}F^{2}A)] \u00d7 [1/(c_{O}\u221aD_{O}) + 1/(c_{R}\u221aD_{R})]. With c = ${figure(cell.concentration!)} mM and the same D for both forms, D = [\u221a2 RT/(n^{2}F^{2}A\u03c3c)]^{2} = ${figure(D.value, 3)} cm^{2}/s, for n = ${e}${perArea(t) ? "" : `, A = ${figure(area)} cm^{2}`} and T = ${T.toFixed(0)} K.`);
    if (k && !loose.includes(`R${k}`)) {
      const rate = f.derive((q) => (GAS * T) / (e * e * FARADAY ** 2 * area * q[`R${k}`]! * mol));
      out.results.push({ name: "Rate constant k^{0}", value: `${scaled(rate.value, rate.error)} cm/s`, note: "at the formal potential, with as much of one form as of the other" });
      out.steps.push(`k^{0} = RT/(n^{2}F^{2}A R_{${k}} c) = ${figure(rate.value, 3)} cm/s.`);
    }
  }
  if ((c.diffusion === "open" || c.diffusion === "closed") && cell.thickness! > 0 && !loose.includes("tw")) {
    const D = f.derive((q) => (cell.thickness! * 1e-4) ** 2 / q.tw!);
    out.results.push({ name: "Diffusion coefficient D", value: `${scaled(D.value, D.error)} cm^{2}/s`, note: `for a layer of ${figure(cell.thickness!)} \u03bcm` });
    out.steps.push(`D = d^{2}/\u03c4_{W} = (${figure(cell.thickness!)} \u03bcm)^{2}/${figure(v.tw!)} s = ${figure(D.value, 3)} cm^{2}/s.`);
  }

  const w = "\u03c9 = 2\u03c0f";
  out.steps.unshift(
    `The circuit is ${circuitText(c)}. A dash stands for parts in series, whose impedances add up, and \u2225 for parts in parallel, where one over the impedances adds up.`,
    [
      c.cpe && parts.includes("n1") ? `Q is a constant phase element: Z = 1/[Q(j\u03c9)^{n}], with ${w}. It takes the place of a capacitor, because real surfaces are uneven.` : parts.includes("Q1") ? `C is a capacitor: Z = 1/(j\u03c9C), with ${w}.` : "",
      c.diffusion === "deep" ? "W is semi-infinite diffusion, into a deep liquid (Warburg): Z = \u03c3(1 \u2212 j)/\u221a\u03c9." : c.diffusion === "open" ? "W_{s} is finite, transmissive diffusion, through a layer that lets it out at the far side: Z = R_{W} tanh\u221a(j\u03c9\u03c4_{W})/\u221a(j\u03c9\u03c4_{W})." : c.diffusion === "closed" ? "W_{o} is finite, reflective diffusion, into a layer with a wall at the far side: Z = R_{W} coth\u221a(j\u03c9\u03c4_{W})/\u221a(j\u03c9\u03c4_{W})." : "",
    ].filter(Boolean).join(" "),
    `The real and imaginary parts of ${n} readings from ${wide} were fitted together (complex nonlinear least squares). ${f.weights === "size" ? "Each difference is divided by |Z|, so small and large impedances count alike." : "All differences count the same, so the largest impedances decide."}`,
    `Typical misfit: \u221a[\u03a3|Z_{measured} \u2212 Z_{fit}|^{2}/|Z|^{2}/(2 \u00d7 ${n} \u2212 ${parts.length})] = ${percent(f.miss)}. \u00b1 is one standard error, from how sharply the misfit rises around the best values.`,
  );
  const arcs = ([1, 2] as const).flatMap((i) => { const q = timeOf(v, i); return q && !loose.includes(`R${i}`) ? [{ i, at: 1 / (2 * Math.PI * q) }] : []; });
  if (arcs.length) out.steps.push(`${arcs.length > 1 ? "The arcs have their tops" : "The arc has its top"} at f = 1/(2\u03c0\u03c4) with \u03c4 = (RQ)^{(1/n)}: ${list(arcs.map((a) => hertz(a.at)))}.`);
  if (c.cpe && c.layout !== "line") {
    const [i, q] = [1 as const, throughLayer(v, 1)];
    out.steps.push(`Brug\u2019s equation for a surface: C = Q^{(1/n)}(1/R_{before} + 1/R)^{((n \u2212 1)/n)}. If the times are spread through the thickness of a film instead, C = Q^{(1/n)}R^{((1 \u2212 n)/n)} (Hsu and Mansfeld), which is ${quantity(q, Infinity, "F", 3)}${per} for Q_{${i}}.`);
  }

  /* reasons to doubt it */
  const { noise, others } = j;
  if (f.miss > 1.6 * Math.max(noise, 0.002) && f.waves > 0.5) out.cautions.push(`The fit misses in waves, by ${percent(f.miss)} where the readings scatter by ${percent(noise)}. This circuit lacks something that the cell has.`);
  else if (f.miss > 2.5 * Math.max(noise, 0.002)) out.cautions.push(`The fit misses by ${percent(f.miss)}, and the readings scatter by only ${percent(noise)}. Another circuit may suit them better.`);
  const slow = ([1, 2] as const).filter((i) => v[`R${i}`] !== undefined && 1 / (2 * Math.PI * timeOf(v, i)!) < z.f[last]);
  if (slow.length) out.cautions.push(`The readings end before the top of ${c.layout === "one" ? "the arc" : slow.length > 1 ? "both arcs" : `arc ${slow[0]}`}, so ${list(slow.map((i) => `R_{${i}}`))} ${slow.length > 1 ? "are guesses" : "is a guess"}. Measure at lower frequencies, or take ${slow.length > 1 ? "them" : "it"} as a lower limit.`);
  const rest = loose.filter((q) => !slow.some((i) => q === `R${i}`));
  if (rest.length) out.cautions.push(`The readings don\u2019t fix ${list(rest.map((q) => signOf(q, c.cpe)))}. A simpler circuit would say as much.`);
  for (const i of [1, 2] as const) {
    const m = v[`n${i}`];
    if (c.cpe && m !== undefined && m < 0.65 && m > FLATTEST + 0.001 && c.layout !== "line") out.cautions.push(`n_{${i}} is ${full(m, 2)}, which is nearer to diffusion (0.5) than to a capacitor (1). Try diffusion, or think of a porous electrode.`);
    if (c.cpe && m !== undefined && m <= FLATTEST + 0.001) out.cautions.push(`n_{${i}} would go below ${FLATTEST}, which no capacitor does. This circuit doesn\u2019t suit the readings.`);
  }
  if (others.length && isSound(f) && f.miss <= 1.3 * Math.max(noise, 0.002, 1e-9) * 1.25) out.cautions.push(`${list(others.slice(0, 3).map(circuitText))}${others.length > 3 ? ` and ${others.length - 3} more` : ""} ${others.length > 1 ? "fit" : "fits"} these readings as well. The fit can\u2019t tell you which is right. Only what you know about the cell can.`);
  if (j.verdict && j.verdict.kind === "bent") out.cautions.push(`${j.verdict.off.length} of the readings don\u2019t pass the Kramers\u2013Kronig check. ${j.verdict.sound ? `It passes from ${hertz(j.verdict.sound[0])} to ${hertz(j.verdict.sound[1])}, so fit that range.` : "See \u201cCheck the data\u201d."}`);
  if (z.f[0] / z.f[last] < 100) out.cautions.push("The readings run over less than two powers of ten in frequency, which is little for a circuit.");

  out.sources.push(CITE.cnls, ...(c.cpe && c.layout !== "line" ? [CITE.brug, CITE.hirschorn] : []), ...(c.diffusion !== "none" ? [CITE.jacobsen] : []), CITE.lazanas);
  const said = parts.filter((q) => q !== "L" && !loose.includes(q)).map((q) => `${italics(signOf(q, c.cpe))} ${q === "R0" && unseen !== null ? `< ${quantity(unseen, Infinity, "\u03a9", 1)}${perArea(t) ? " cm^{2}" : ""}` : `= ${valueText(t, f, q).replace("s^{n}", "s^~{n}")}`}`);
  out.written = {
    result: `${t.name}: ${list(said)}, fitted from ${wide}.`,
    method: [
      { text: `Impedance spectra were fitted with the equivalent circuit ${italics(circuitText(c))} by complex nonlinear least squares${f.weights === "size" ? " with modulus weighting (residuals divided by |~{Z}|)" : ""}.${c.cpe && parts.includes("n1") ? " ~{Q} is a constant phase element (CPE), ~{Z} = 1/(~{Q}(j~{\u03c9})^~{n})." : ""}`, cites: [CITE.cnls] },
      ...(c.diffusion !== "none" ? [{ text: `${italics(DIFFUSE[c.diffusion])} is a Warburg ${c.diffusion === "deep" ? "element (semi-infinite diffusion)" : c.diffusion === "open" ? "short element (finite-length diffusion, transmissive boundary)" : "open element (finite-length diffusion, reflective boundary)"}.`, cites: [CITE.jacobsen] }] : []),
      ...(c.cpe && c.layout !== "line" ? [{ text: "Effective capacitances were calculated from the CPE parameters with the equation of Brug.", cites: [CITE.brug] }] : []),
      ...(said.some((q) => q.includes("\u00b1")) ? [{ text: "Uncertainties (\u00b1) are standard errors of the fit and do not include the choice of the circuit." }] : []),
    ],
    ...(!perArea(t) && { electrode: cell.area }),
  };
  return out;
}
