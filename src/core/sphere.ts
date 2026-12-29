import { italics } from "./ink";
import { area, toUnit, valueAt, type Points } from "./process";
import { CITE } from "./sources";
import type { Spectrum } from "./types";
import { figure, percent, type Report } from "./working";

/*
 * Quantum yields without a reference, from an integrating sphere that catches all the light. The line of excitation gets
 * lower when a sample is put in, by as many photons as it absorbs, and beside it are those that it sends out.
 */

type Trace = Pick<Spectrum, "name" | "x" | "y" | "xUnit" | "kind">;

/** One state of the sphere: the line of excitation, and the emission, which can be in another scan. */
export interface Filled<T extends Trace = Trace> {
  line: T;
  band: T;
}

export interface SphereInput<T extends Trace = Trace> {
  /** With nothing in the sphere, or only the solvent or substrate. */
  blank: Filled<T>;
  /** With the sample in the beam. */
  sample: Filled<T>;
  /** With the sample in the sphere but beside the beam. */
  beside?: Filled<T>;
  /** Where the line of excitation is, and where the emission is, in nm. */
  line: [number, number];
  band: [number, number];
  /** How many times weaker the scans of the line were recorded than those of the emission. */
  weaker: number;
  /** The values are power and not numbers of photons. */
  power: boolean;
  /** Take off a straight line between the ends of the range of excitation. */
  background: boolean;
  /** The emission of a sample so thin or dilute that it absorbs none of it, and where the two should agree, from this wavelength in nm on. */
  thin?: { trace: T; from: number };
}

export interface SphereYield {
  phi: number;
  /** The share of the excitation that was absorbed: by the beam itself where the sample was also measured beside it, and otherwise altogether. */
  absorbed: number;
  /** Photons in the line and in the band, for each state. */
  counts: Record<"blank" | "sample" | "beside", { line: number; band: number } | undefined>;
  /** The share of the emission that the sample absorbed again, and the yield without that. */
  again?: number;
  inner?: number;
}

/** The photons at each wavelength. Power is that of one photon times their number, so it is multiplied by the wavelength. */
export function photons(t: Trace, power: boolean): Points {
  const { x, y } = toUnit(t, "nm");
  return { x, y: power ? y.map((v, i) => (v * x[i]) / 500) : y };
}

/** The mean of the readings in the outer twentieth of a range, on one side. */
function edge(p: Points, [a, b]: [number, number], side: 1 | -1): number {
  const inside: number[] = [];
  for (let i = 0; i < p.x.length; i++) if (p.x[i] >= a && p.x[i] <= b) inside.push(p.y[i]);
  const k = Math.max(1, Math.floor(inside.length / 20));
  const some = side > 0 ? inside.slice(0, k) : inside.slice(-k);
  return some.length ? some.reduce((s, v) => s + v, 0) / some.length : 0;
}

const covers = (p: Points, [a, b]: [number, number]) => p.x.length > 1 && p.x[0] < b && p.x[p.x.length - 1] > a;

/** The yield, or what stands in its way. */
export function sphereYield(o: SphereInput): SphereYield | string {
  if (!(o.line[1] > o.line[0]) || !(o.band[1] > o.band[0])) return "Each range has to end at a longer wavelength than it starts at.";
  if (o.line[1] > o.band[0] && o.line[0] < o.band[1]) return "The two ranges overlap, so the same light would count as excitation and as emission.";
  const count = (f: Filled): { line: number; band: number } | string => {
    const [l, b] = [photons(f.line, o.power), photons(f.band, o.power)];
    if (!covers(l, o.line)) return `${f.line.name} doesn\u2019t reach the range of the excitation.`;
    if (!covers(b, o.band)) return `${f.band.name} doesn\u2019t reach the range of the emission.`;
    const wide = Math.min(o.line[1], l.x[l.x.length - 1]) - Math.max(o.line[0], l.x[0]);
    const under = o.background ? ((edge(l, o.line, 1) + edge(l, o.line, -1)) / 2) * wide : 0;
    return { line: o.weaker * (area(l, o.line) - under), band: area(b, o.band) };
  };
  const [blank, sample, beside] = [count(o.blank), count(o.sample), o.beside && count(o.beside)];
  for (const c of [blank, sample, beside]) if (typeof c === "string") return c;
  const [a, c, b] = [blank, sample, beside] as [{ line: number; band: number }, { line: number; band: number }, { line: number; band: number } | undefined];
  if (!(a.line > 0)) return "There is no light in the range of the excitation.";
  const left = b ? c.line / b.line : c.line / a.line;
  if (!(left < 1)) return "The excitation isn\u2019t weaker with the sample in the beam, so no light was absorbed. Check which scan is which.";
  const absorbed = 1 - left;
  // what the sample sends out when it is only lit by the light that the sphere scatters belongs to the share that passed it
  const phi = b ? (c.band - a.band - left * (b.band - a.band)) / (a.line * absorbed) : (c.band - a.band) / (a.line - c.line);
  const out: SphereYield = { phi, absorbed, counts: { blank: a, sample: c, beside: b } };
  if (o.thin) {
    const lost = absorbedAgain(photons(o.sample.band, o.power), photons(o.blank.band, o.power), photons(o.thin.trace, o.power), o.thin.from, o.band);
    if (typeof lost === "string") return lost;
    out.again = lost;
    out.inner = phi / (1 - lost + lost * phi);
  }
  return out;
}

/** The share of the emission that is missing on its blue side, compared with that of a thin sample. */
function absorbedAgain(p: Points, blank: Points, thin: Points, from: number, band: [number, number]): number | string {
  const at = (q: Points, x: number) => valueAt(q, x) || 0;
  let [xy, xx, n] = [0, 0, 0];
  for (let i = 0; i < p.x.length; i++) {
    if (p.x[i] < Math.max(from, band[0]) || p.x[i] > band[1]) continue;
    const t = at(thin, p.x[i]);
    [xy, xx, n] = [xy + t * (p.y[i] - at(blank, p.x[i])), xx + t * t, n + 1];
  }
  if (n < 3 || !(xx > 0) || !(xy > 0)) return "The emission of the thin sample can\u2019t be matched there. Choose a wavelength on the red side of the band, where both still emit.";
  const whole = (xy / xx) * area(thin, band);
  const own = area(p, band) - area(blank, band);
  return Math.min(0.99, Math.max(0, 1 - own / whole));
}

/** Where the line of excitation seems to be, and the emission, from the scan without a sample. */
export function sphereRanges(blank: Filled): { line: [number, number]; band: [number, number] } {
  const p = photons(blank.line, false);
  const top = p.y.reduce((b, v, i) => (v > p.y[b] ? i : b), 0);
  const low = [...p.y].sort((a, b) => a - b)[p.y.length >> 1];
  const end = (way: 1 | -1) => {
    let i = top;
    while (p.x[i + way] !== undefined && Math.abs(p.x[i + way] - p.x[top]) < 25 && p.y[i] - low > 0.002 * (p.y[top] - low)) i += way;
    return p.x[i];
  };
  const [from, to] = [Math.floor(end(-1)), Math.ceil(end(1))];
  const b = toUnit(blank.band, "nm").x;
  return { line: [from, to], band: [Math.max(to + 5, Math.ceil(b[0])), Math.floor(b[b.length - 1])] };
}

/** Did the detector have more light than it can count? Its highest readings are then all alike. */
function full(t: Trace, [a, b]: [number, number]): boolean {
  // as they were recorded, because a flat top is no longer flat once it is turned into photons
  const p = photons(t, false);
  const y = [...t.y].length === p.y.length ? p.y.filter((_, i) => p.x[i] >= a && p.x[i] <= b) : p.y;
  const top = y.reduce((m, v) => Math.max(m, v), 0);
  let [run, most] = [0, 0];
  for (const v of y) most = Math.max(most, (run = v > 0.9995 * top ? run + 1 : 0));
  return most >= 3;
}

/** `corrected` says that every scan was corrected for the detector here. */
export function sphereReport(o: SphereInput, r: SphereYield, corrected = false): Report {
  const { blank: a, sample: c, beside: b } = r.counts as { blank: { line: number; band: number }; sample: { line: number; band: number }; beside?: { line: number; band: number } };
  const name = o.sample.band.name;
  const nm = ([from, to]: [number, number]) => `${figure(from)} to ${figure(to)} nm`;
  const out: Report = { results: [], steps: [], cautions: [], sources: [CITE.deMello, CITE.wurth], written: { result: "", method: [] } };
  const say = (role: string, v: { line: number; band: number }) => out.steps.push(`${role}: L = ${figure(v.line, 5)} photons in the line of excitation (${nm(o.line)}${o.background ? ", above a straight line between its ends" : ""}${o.weaker === 1 ? "" : `, times ${figure(o.weaker)}`}) and E = ${figure(v.band, 5)} in the emission (${nm(o.band)}), in the units of the instrument.`);
  if (o.power) out.steps.push("The values are power, so each was multiplied by its wavelength to get numbers of photons.");
  say("Without the sample (a)", a);
  if (b) say("With the sample beside the beam (b)", b);
  say(`With the sample in the beam (${b ? "c" : "s"})`, c);
  if (b) {
    out.steps.push(`The beam lost A = 1 \u2212 L_{c}/L_{b} = 1 \u2212 ${figure(c.line, 5)}/${figure(b.line, 5)} = ${figure(r.absorbed)} of its photons in the sample.`);
    out.steps.push(`\u03a6 = (E_{c} \u2212 (1 \u2212 A)E_{b}) / (L_{a}A) = ${figure(r.phi, 3)}, with the light without a sample subtracted from each E. The part with E_{b} is what the sample sends out when only scattered light reaches it.`);
  } else {
    out.steps.push(`The sample absorbed L_{a} \u2212 L_{s} = ${figure(a.line - c.line, 5)} photons, which is ${percent(r.absorbed)} of them, and sent out E_{s} \u2212 E_{a} = ${figure(c.band - a.band, 5)}.`);
    out.steps.push(`\u03a6 = (E_{s} \u2212 E_{a}) / (L_{a} \u2212 L_{s}) = ${figure(r.phi, 3)}.`);
  }
  const first = b ? b.line : a.line;
  const shaken = (0.01 * first) / (first - c.line);
  out.steps.push(`If the lamp or laser were 1% stronger in one of the scans of the line, the answer would be about ${figure(100 * shaken, 2)}% off.`);
  if (r.again !== undefined && r.inner !== undefined) {
    out.steps.push(`Above ${figure(o.thin!.from)} nm the emission has the shape of ${o.thin!.trace.name}. Compared with it, a = ${figure(r.again, 3)} of the photons are missing, because the sample absorbed them again. \u03a6 / (1 \u2212 a + a\u03a6) = ${figure(r.inner, 3)}.`);
    out.sources.push(CITE.ahn);
  }
  const value = r.inner ?? r.phi;
  out.results.push({ name: "Quantum yield", value: Number.isFinite(value) ? percent(value) : "\u2014", note: r.inner === undefined ? "in the integrating sphere" : `corrected for light absorbed again; ${percent(r.phi)} before that` });
  out.results.push({ name: "Light absorbed", value: percent(r.absorbed) });

  if (value > 1) out.cautions.push("The answer is above 100%, so something is wrong. Look at the ranges, at which scan is which, and at whether the scans of the line were recorded with a filter or a shorter time.");
  if (r.phi < 0) out.cautions.push("There is less light in the range of the emission with the sample than without. Check which scan is which.");
  if (r.absorbed < 0.1) out.cautions.push(`The sample absorbed only ${percent(r.absorbed)} of the light, so a small change of the lamp or laser between the scans makes a large error.`);
  for (const f of [o.blank, o.sample, ...(o.beside ? [o.beside] : [])]) if (full(f.line, o.line)) out.cautions.push(`The line of excitation in ${f.line.name} is cut off at its top, so the detector had more light than it can count. Record it with a filter or a shorter time.`);
  const s = photons(o.sample.band, o.power);
  const top = s.y.reduce((m, v, i) => (s.x[i] >= o.band[0] && s.x[i] <= o.band[1] ? Math.max(m, v) : m), 0);
  const still = Math.max(edge(s, o.band, 1), edge(s, o.band, -1)) / top;
  if (still > 0.05) out.cautions.push(`The emission is still at ${Math.round(100 * still)}% of its height at one end of its range. Widen the range if emission is cut off there, or start it further from the excitation.`);
  if (a.band > 0.3 * c.band) out.cautions.push(`Without the sample there is already ${percent(a.band / c.band)} as much light in the range of the emission, so the blank matters much. Record both in the same way.`);
  if (r.again === undefined) out.steps.push("If emission and absorption of the sample overlap, some of the emission is absorbed again in the sphere, and the answer is too low. Use a dilute sample, or give the emission of one.");
  if (!corrected) out.steps.push("The excitation and the emission are far apart, so this holds only if the scans are corrected for the response of the sphere and the detector.");

  out.written.result = `${name}: absolute photoluminescence quantum yield of ${percent(value)}${r.inner === undefined ? "" : ` (${percent(r.phi)} before the correction for reabsorption)`}, with ${percent(r.absorbed)} of the excitation absorbed.`;
  const lit = figure((o.line[0] + o.line[1]) / 2, 3);
  out.written.excited = { at: Number(lit), of: [o.blank, o.sample, ...(o.beside ? [o.beside] : [])].flatMap((f) => [f.band, f.line]) };
  out.written.method.push({
    text:
      `Absolute photoluminescence quantum yields were measured in an integrating sphere [maker and diameter] with excitation at ${lit} nm. ` +
      (b
        ? `The spectra were recorded without the sample (a), with the sample beside the beam (b) and in the beam (c), and ${italics("\u03a6 = (E_{c} \u2212 (1 \u2212 A)E_{b}) / (L_{a}A)")} with ${italics("A = 1 \u2212 L_{c}/L_{b}")}, where ~{E} and ~{L} are the numbers of photons in the emission band and in the excitation line. `
        : `The spectra were recorded without (a) and with (s) the sample in the beam, and ${italics("\u03a6 = (E_{s} \u2212 E_{a}) / (L_{a} \u2212 L_{s})")}, where ~{E} and ~{L} are the numbers of photons in the emission band and in the excitation line. `) +
      `The excitation line was integrated from ${nm(o.line)} and the emission from ${nm(o.band)}.${o.power ? " Power was converted to numbers of photons by multiplying by the wavelength." : ""}`,
    cites: [b ? CITE.deMello : CITE.wurth],
  });
  if (r.inner !== undefined) out.written.method.push({ text: `Reabsorption was corrected for as ${italics("\u03a6/(1 \u2212 a + a\u03a6)")}, where ~{a} is the reabsorbed share of the emission, from a comparison of its band with that of a dilute sample scaled to the same height above ${figure(o.thin!.from)} nm.`, cites: [CITE.ahn] });
  if (!corrected) out.written.method.push({ text: "[Say whether the spectra were corrected for the response of the sphere and the detector.]" });
  return out;
}
