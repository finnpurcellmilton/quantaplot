import { list } from "./labels";
import { CORES, nameOf, type Core } from "./levels";
import { countIn, isSurvey, photonName, photonOf, tubeOf } from "./photo";
import { doneOf } from "./prepare";
import type { Points } from "./process";
import { endsOf, GROUND_NAME, groundOf, groundTerm, mean, type Ground, type Under } from "./shirley";
import { CITE } from "./sources";
import { inEv, leftBeside, lineNames, type PhotoTrace } from "./stated";
import { DEEPER } from "./surveyed";
import { figure, type Report } from "./working";

/* How many atoms of each element a photoelectron spectrum shows, from the areas of its lines. */

type Measured = PhotoTrace & { raw?: Points; yUnit?: string };

export interface AtomLine {
  trace: Measured;
  core: Core;
  range: [number, number];
  ground: Ground;
}

export interface Ways {
  /** The escape depth grows with this power of the kinetic energy. */
  deeper: number;
  /** Factors of the instrument, by the name of the level, "C 1s". They take the place of all that is worked out here. */
  own?: Map<string, number>;
}

export interface Atom {
  line: AtomLine;
  under: { x: Float64Array; y: Float64Array; ground: Float64Array } & Pick<Under, "way" | "open">;
  /** Where its highest point lies, in eV. */
  top: number;
  /** Above the background, in the unit of the readings times eV, with what the counting leaves open. */
  area: number;
  error: number;
  /** Every line of the level lies inside the range. */
  both: boolean;
  /** The cross section of the lines inside, over that of C 1s. */
  strength: number;
  /** Kinetic energy, in eV. */
  energy: number;
  /** What the instrument lets through there. */
  passed?: number;
  /** What the area is divided by. */
  factor: number;
  /** The share of all atoms, from 0 to 1. */
  share: { v: number; error: number };
  /** More than three times its uncertainty. */
  clear: boolean;
  /** Something stands out from the noise over a straight line, be it a line or a bend of the background. */
  stands: boolean;
}

/** The background under one line, and the area above it. */
function areaIn({ trace: t, range, ground }: AtomLine): Pick<Atom, "under" | "area" | "error" | "top" | "clear" | "stands"> | null {
  const at = [...t.x.keys()].filter((i) => t.x[i] >= range[0] && t.x[i] <= range[1]);
  if (at.length < 5) return null;
  const [x, y] = [Float64Array.from(at, (i) => t.x[i]), Float64Array.from(at, (i) => t.y[i])];
  const n = x.length;
  const { y: under, way, open } = groundOf({ x, y }, ground);
  const count = countIn((t.raw ?? t).y, t.photo?.count) ?? 0;
  const width = x.map((_, i) => (x[Math.min(i + 1, n - 1)] - x[Math.max(i - 1, 0)]) / 2);
  const above = (y: Float64Array, under: Float64Array) => y.reduce((s, v, i) => s + (v - under[i]) * width[i], 0);
  const area = above(y, under);
  const top = y.reduce((a, v, i) => (v - under[i] > y[a] - under[a] ? i : a), 0);
  // the background hangs on the few readings at each end: how far does the area go when their mean is off by its own error?
  const k = Math.min(endsOf(n), n >> 1);
  const ends = [0, n - k].map((from) => {
    const off = Math.sqrt((count * Math.max(mean(y, from, from + k), 0)) / k);
    const moves = [off, -off].map((by) => {
      const moved = y.map((v, i) => (i >= from && i < from + k ? v + by : v));
      return Math.abs(above(moved, groundOf({ x, y: moved }, ground).y) - area);
    });
    const straight = (off * (x[n - 1] - x[0])) / 2;
    // a curve goes further than a straight line where the line is weak or the step is high
    return { straight, any: Math.max(straight, ...moves) };
  });
  const counted = y.reduce((s, v, i) => s + count * Math.max(v, 0) * width[i] ** 2, 0);
  const [error, plain] = (["any", "straight"] as const).map((w) => Math.sqrt(ends.reduce((s, e) => s + e[w] ** 2, counted)));
  const stands = above(y, groundOf({ x, y }, "line").y) > 3 * plain;
  // Tougaard's curve explains a rise by a line alone, so a line has to stand out over a straight one as well
  return { under: { x, y, ground: under, way, open }, area, error, top: x[top], stands, clear: area > 3 * error && (stands || way !== "tougaard") };
}

/** What stands in the way of a composition, in words. */
export function noAtoms(lines: AtomLine[], ways: Ways): string | null {
  if (!lines.length) return "No region of this sample shows a line that is known here.";
  const strange = lines.find((l) => !tubeOf(l.trace) && !ways.own?.has(nameOf(l.core)));
  if (strange) return `Cross sections are known here for Al K\u03b1 and Mg K\u03b1 X-rays, not for ${figure(photonOf(strange.trace), 5)} eV. Type the sensitivity factors of your instrument instead.`;
  return null;
}

export function atomsOf(lines: AtomLine[], ways: Ways): Atom[] {
  const lets = (l: AtomLine, top: number): number | undefined => {
    const { photo, prep, raw } = l.trace;
    const x = (raw ?? l.trace).x;
    if (!photo?.passed || photo.passed.length !== x.length) return undefined;
    // as it was recorded, before a charge was taken off
    const place = top - (prep?.charge ? prep.charge.to - prep.charge.at : 0);
    let near = 0;
    for (let i = 1; i < x.length; i++) if (Math.abs(x[i] - place) < Math.abs(x[near] - place)) near = i;
    return photo.passed[near];
  };
  const found = lines.flatMap((line) => {
    const a = areaIn(line);
    if (!a) return [];
    return [{ line, ...a, passed: lets(line, a.top) }];
  });
  // a transmission that is known for some of the regions only can't be used
  const all = found.every((a) => a.passed !== undefined);
  const parts = found.map((a) => {
    const { core, range, trace } = a.line;
    // no split means an s level, whose second cross section is 0, or two lines at one energy in the table
    const both = !core.split || a.top + core.split + 0.8 <= range[1];
    const [first, second] = core.strength[tubeOf(trace) ?? "Al"];
    const strength = first + (both ? second : 0);
    const energy = photonOf(trace) - core.at;
    const passed = all ? a.passed : undefined;
    const factor = ways.own?.get(nameOf(core)) ?? strength * (passed ?? 1) * (energy / 1000) ** ways.deeper;
    return { ...a, passed, both, strength, energy, factor };
  });
  const amount = (a: (typeof parts)[number]) => Math.max(a.area, 0) / a.factor;
  const sum = parts.reduce((s, a) => s + amount(a), 0);
  const off = parts.map((a) => (a.error / a.factor) ** 2);
  const total = off.reduce((s, v) => s + v, 0);
  return parts.map((a, i): Atom => {
    const v = sum > 0 ? amount(a) / sum : 0;
    return { ...a, share: { v, error: sum > 0 ? Math.sqrt((1 - v) ** 2 * off[i] + v * v * (total - off[i])) / sum : 0 } };
  });
}

/** "45.2", "0.8" or "< 0.3", in %. */
export const atPercent = (a: Pick<Atom, "share" | "clear">, error = false): string => {
  if (!a.clear) return `< ${Math.max(0.1, 100 * (a.share.v + 3 * a.share.error)).toFixed(1)}`;
  const e = 100 * a.share.error;
  return `${(100 * a.share.v).toFixed(1)}${error && e > 0 ? ` \u00b1 ${Math.max(e, 0.1).toFixed(1)}` : ""}`;
};

/** Lines of the other elements that lie inside the range of one. */
function strangers(a: AtomLine, all: AtomLine[]): string[] {
  return [...new Set(all.map((l) => l.core.element))].flatMap((e) =>
    e === a.core.element ? [] : (CORES.get(e) ?? []).flatMap((c) => {
      const tube = tubeOf(a.trace) ?? "Al";
      const strong = c.strength[tube][0] > 0.12 * a.core.strength[tube][0];
      return strong && (within(c.at, a.range) || (c.split > 0 && within(c.at + c.split, a.range))) ? [nameOf(c)] : [];
    }),
  );
}
const within = (at: number, [from, to]: [number, number]): boolean => at + 1 > from && at + 1 < to;

/** `missing`: elements that the survey of the sample shows, but that have no narrow region. */
export function atomsReport(sample: string, atoms: Atom[], ways: Ways, missing: string[] = []): Report {
  const out: Report = { results: [], steps: [], cautions: [], sources: [], written: { result: "", method: [] } };
  const lines = atoms.map((a) => a.line);
  const survey = lines.some((l) => isSurvey(l.trace));
  const name = (a: Atom) => (a.line.core.split && !a.both ? lineNames(a.line.core)[0] : nameOf(a.line.core));
  const own = (a: Atom) => ways.own?.has(nameOf(a.line.core)) ?? false;
  const worked = atoms.filter((a) => !own(a));
  for (const a of atoms) out.results.push({ name: a.line.core.element, value: `${atPercent(a, true)} at.%`, note: `from ${name(a)}` });

  const step = (s: string) => out.steps.push(s);
  step(`The area of a line above its background goes with the number of atoms, so each area is divided by a sensitivity factor, which says how strongly the element shows. The shares of what comes out are the shares of the atoms.`);
  if (worked.length) step(`Factor = \u03c3${worked[0].passed !== undefined ? " \u00b7 T" : ""} \u00b7 (E_{k}/1000 eV)^{${figure(ways.deeper, 3)}}. Here \u03c3 is the cross section for ${photonName(photonOf(worked[0].line.trace)) ?? "these X-rays"} over that of C 1s, from the tables in xraylib and those of Scofield, which agree to about 1%${worked[0].passed !== undefined ? ", T the share of the electrons that the instrument lets through, from the file" : ""}, and E_{k} the kinetic energy, h\u03bd less the binding energy. Faster electrons escape from deeper down, by about the power ${figure(ways.deeper, 3)} of their energy.`);
  for (const a of atoms) {
    const o = own(a);
    const range = `${inEv(a.line.range[0])} to ${inEv(a.line.range[1])} eV`;
    step(`${name(a)}: area ${figure(a.area)}${a.error > 0 ? ` \u00b1 ${figure(a.error, 2)}` : ""} over a ${GROUND_NAME[a.under.way]}${a.under.open ? " (the Shirley background didn\u2019t settle)" : ""} from ${range}. ${o ? `Factor ${figure(a.factor, 4)}, as it was typed.` : `Factor ${figure(a.strength, 4)}${a.passed !== undefined ? ` \u00d7 ${figure(a.passed, 4)}` : ""} \u00d7 ${(a.energy / 1000).toFixed(3)}^{${figure(ways.deeper, 3)}} = ${figure(a.factor, 4)}.`} ${figure(a.area, 4)}/${figure(a.factor, 4)} = ${figure(a.area / a.factor, 4)}.`);
  }
  step(`Sum: ${figure(atoms.reduce((s, a) => s + Math.max(a.area, 0) / a.factor, 0), 4)}. Each part over it gives ${atoms.map((a) => `${a.line.core.element} ${(100 * a.share.v).toFixed(1)}%`).join(", ")}.`);
  step("Errors come from the counting of electrons alone, in the line and in the few readings at each end of its range, which set the background. The factors add far more: such a composition is usually right to within 10 to 20% of each value. Compare it between samples that were measured alike, where most of that cancels out.");
  step("This holds for a surface whose elements are mixed evenly over the top 5 to 10 nm. Hydrogen and helium don\u2019t show in XPS, so they aren\u2019t counted.");

  const doubt = (s: string) => out.cautions.push(s);
  const [they, arent] = missing.length === 1 ? ["It has", "it isn\u2019t"] : ["They have", "they aren\u2019t"];
  if (missing.length) doubt(`The survey also shows ${list(missing)}. ${they} no narrow region here, so ${arent} counted, and the others come out too high. Take the areas from the survey to have all of them.`);
  if (atoms.length === 1) doubt("There is only one element, so its share is 100% whatever its area.");
  if (survey) doubt("The areas are from a survey. Weak lines and ones that overlap come out better from narrow regions.");
  if (worked.length && worked[0].passed === undefined) {
    const passes = [...new Set(lines.map((l) => l.trace.photo?.pass).filter((v) => v !== undefined))];
    doubt(`The file doesn\u2019t say how many electrons the instrument lets through at each energy, so all energies count as equal. ${passes.length > 1 ? `The regions also differ in their pass energy (${list(passes.map((v) => `${figure(v, 3)} eV`))}), which changes that a lot, so their areas can\u2019t be compared.` : "Elements whose lines lie far apart can be off by a factor of two. Type the sensitivity factors of your instrument if you have them."}`);
  }
  const units = [...new Set(lines.map((l) => l.trace.yUnit ?? ""))];
  if (units.length > 1 || (units[0] === "counts" && !survey)) doubt("The readings are counts and not counts per second. That is all right only if every region was measured for the same time per reading.");
  const changed = lines.filter(({ trace }) => doneOf(trace).under || doneOf(trace).level || doneOf(trace).times);
  if (changed.length) doubt(`${list(changed.map((l) => nameOf(l.core)))} ${changed.length === 1 ? "was" : "were"} changed in height under \u201cPrepare the data\u201d, which changes the areas.`);
  for (const a of atoms) {
    if (a.area <= 0) doubt(`${name(a)} has no area above its background. Move the ends of its range beside the line, or leave it out.`);
    else if (!a.clear) doubt(a.stands ? `The area of ${name(a)} hangs so much on the readings at the ends of its range that only an upper limit is given. If you see a line there, end the range closer to it.` : `${name(a)} doesn\u2019t stand out from the noise, so only an upper limit is given.`);
    else if (a.under.open) doubt(`The Shirley background under ${name(a)} didn\u2019t settle, as happens where there is hardly a line, so a straight line was taken. The area can be off by far more than its error says. If you see no line there, leave ${a.line.core.element} out.`);
    const { core, range } = a.line;
    if (a.area > 0 && core.split && !a.both && a.top + core.split - 1.5 < range[1]) doubt(`The range of ${nameOf(core)} ends inside its second line. Widen it to take in both lines, or end it before the second one.`);
    if (a.top - range[0] < 0.6 || range[1] - a.top < 0.6) doubt(`The highest reading of ${nameOf(core)} lies at an end of its range. Something else is there, or the range has to move.`);
    const beside = leftBeside(a.line.trace, core, range, `is counted for ${nameOf(core)}`);
    if (beside) doubt(beside);
    const others = strangers(a.line, lines);
    if (others.length) doubt(`${list(others)} ${others.length === 1 ? "lies" : "lie"} in the range of ${nameOf(core)} and adds to its area. Use another line, or subtract what the other element should give.`);
  }
  const carbon = atoms.find((a) => a.line.core.element === "C");
  if (carbon && carbon.share.v > 0.05 && atoms.length > 2) step("Carbon from the air lies on top of nearly every sample. It weakens the lines of everything below it, those of slow electrons the most. The ratios of the other elements say more than their shares.");

  const shares = atoms.filter((a) => a.clear);
  out.written.result = `${sample}: ${list(shares.map((a) => `${atPercent(a, true)} at.% ${a.line.core.element}`))}${atoms.length > shares.length ? `; ${list(atoms.filter((a) => !a.clear).map((a) => a.line.core.element))} not detected above the noise` : ""}.`;
  const taken = [...new Set(atoms.map((a) => a.under.way))];
  const grounds = taken.map((g) => groundTerm(g).replace(" background", ""));
  const known = worked[0]?.passed !== undefined;
  out.written.method.push({
    text: `Atomic percentages were calculated from the peak areas of ${list(atoms.map(name))}${survey ? " in the survey" : ""} above ${list(grounds)} backgrounds, with ${worked.length ? `relative sensitivity factors from the product of photoionisation cross section${known ? ", analyser transmission" : ""} and electron escape depth, the latter taken as proportional to ~{E}_{k}^{${figure(ways.deeper, 3)}} (~{E}_{k}: kinetic energy)${known ? "" : ". The analyser transmission was taken as constant"}` : "the relative sensitivity factors of the instrument"}${worked.length && worked.length < atoms.length ? `${known ? "." : ","} ${known ? "For" : "and for"} ${list(atoms.filter(own).map(name))}, the factors of the instrument were used` : ""}.`,
    cites: worked.length ? [CITE.xraylib, ...(ways.deeper === DEEPER ? [CITE.tanuma] : [])] : [],
  });
  if (shares.length > 1) out.written.method.push({ text: "Uncertainties (\u00b1) include counting statistics only. The sensitivity factors add an estimated 10 to 20% of each value." });
  if (missing.length) out.written.method.push({ text: `${list(missing)}, which the survey also shows, ${missing.length === 1 ? "was" : "were"} not included.` });
  const grounded = taken.flatMap((g) => (g === "shirley" ? [CITE.shirley] : g === "tougaard" ? [CITE.tougaard] : []));
  out.sources.push(...(worked.length ? [CITE.scofield, CITE.xraylib, CITE.tanuma] : []), CITE.brundle, ...grounded);
  return out;
}

/** Factors that were typed, as in "C 1s 0.296, O 1s 0.711", and what of it couldn't be read. */
export function factorsIn(text: string, read: (name: string) => Core | null): { own: Map<string, number>; unread: string[] } {
  const own = new Map<string, number>();
  const unread: string[] = [];
  for (const part of text.split(/[;\n]|,(?!\d)/).map((q) => q.trim()).filter(Boolean)) {
    const m = part.match(/^(.*?)[\s=:]+(\d*[.,]?\d+)$/);
    const core = m && read(m[1]);
    const v = m ? Number(m[2].replace(",", ".")) : 0;
    if (core && v > 0) own.set(nameOf(core), v);
    else unread.push(part);
  }
  return { own, unread };
}
