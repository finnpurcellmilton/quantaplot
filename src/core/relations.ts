import type { GivenError } from "./bars";
import { atEnd, chance, fitCurve, type Curve, type CurveFit, type Fitted, type Sought } from "./curve";
import { italicNote, italics } from "./ink";
import { list } from "./labels";
import { withError } from "./lifetime";
import { areMany, atStart, fitTyped, formulaText, ownReport, sideOf, understand, unitsFor, UNNAMED, untyped, valuesText, type Owned, type Side, type Typed } from "./owned";
import type { Points } from "./process";
import { isMolar, SCALE, type Taken, type What } from "./series";
import { CITE } from "./sources";
import { t95, tChance } from "./stats";
import type { Spectrum } from "./types";
import { about, between, pm, RANGE } from "./valued";
import { figure, squareOf, type Report } from "./working";

/* What a series of numbers follows: a straight line, quenching, a rate, binding, a pKa, an activation energy or a formula that the user typed. */

export type Relation = "none" | "line" | "quench" | "rate" | "bind" | "pka" | "arrhenius" | "zero" | "own";

export interface Reading {
  name: string;
  x: number;
  y: number;
  /** Which kind of sample it is, where there are several. Only readings of one kind are repeats of each other. */
  of?: string;
  /** The error that a table gives for it, and what that is, where the table says so. */
  error?: number;
  given?: GivenError;
}

export interface Asked {
  readings: Reading[];
  /** Samples whose amount is to be read from the line. */
  unknown?: { name: string; y: number; /** What it should have, for the recovery. */ expected?: number; /** The readings of which its value is the mean. */ of?: number[] }[];
  what: What;
  unit: string;
  /** What the horizontal axis says, for something that has no name of its own. */
  title?: string;
  taken: Taken;
  /** Which kind of samples these are, where there were several to choose from. */
  sample?: string;
  relation: Relation;
  /** Which form of it, where there are several: "one", "two" or "part" for quenching, "0", "1" or "2" for a rate. */
  form?: string;
  /** A line through zero. */
  origin?: boolean;
  /** Path length in cm, for an absorption coefficient. */
  path?: number;
  /** The values are F₀/F already. */
  ratio?: boolean;
  /** Lifetime without quencher, in ns. */
  tau?: number;
  /** Where a reaction ends: a value, or left out to fit it. */
  end?: number;
  /** The concentration at the start of a reaction, or that of the partner that stays the same in a titration. */
  amount?: number;
  /** Draw the plot on which this relation is a straight line. */
  straight?: boolean;
  /** A formula of the user's own, with what was said about its values. */
  own?: Typed;
  /** How the readings were made, for the start of the working. */
  before?: string[];
  /** What was measured but isn't in the fit, for the working and the text. */
  left?: string;
  /** What isn't certain about them, whatever is fitted. */
  doubts?: string[];
}

export interface Choice {
  form: string;
  name: string;
  cells: string[];
  verdict: string;
}

export interface Answer {
  points: Reading[];
  curve?: Points;
  /** For the key. */
  curveName: string;
  xLabel: string;
  yLabel: string;
  /** The vertical axis need not start at zero. */
  high: boolean;
  /** Readings that have no place on this plot. */
  left: string[];
  /** The value of the curve at each reading, in the unit of the readings. */
  fitted: number[];
  report: Report | null;
  /** The constants behind the answer, the most important first. */
  found: Fitted[];
  /** Other forms, to choose from. */
  choices: Choice[];
  heads: string[];
  form?: string;
  caption: string;
  /** What came of a formula of the user's own. */
  own?: Owned;
}

export { pm };

/* ---------- writing numbers ---------- */

const signed = (v: number, digits = 4): string => (v < 0 ? `(${figure(v, digits)})` : figure(v, digits));
const p6 = (v: number) => Number(v.toPrecision(6));
const f6 = (v: number) => figure(v, 6);
/** The digits of a number that a sum of other rounded numbers can still give right. */
const from = (sum: number, ...parts: number[]): string => {
  const largest = Math.max(...parts.map(Math.abs), Math.abs(sum));
  const digits = 5 - Math.max(0, Math.ceil(Math.log10(largest / Math.max(Math.abs(sum), largest * 1e-5))));
  return figure(sum, Math.max(1, digits));
};
const per = (unit: string): string => (unit === "%" ? "%^{\u22121}" : /^[^/]+\/[^/]+$/.test(unit) ? `(${unit})^{\u22121}` : unit ? `${unit}^{\u22121}` : "");
const times = (v: Fitted, by: number): Fitted => ({ value: v.value * by, error: v.error * by, range: [v.range[0] * by, v.range[1] * by] });

export function axisTitle(o: Pick<Asked, "what" | "unit" | "title">): string {
  const name = { concentration: "Concentration", time: "Time", temperature: "Temperature", ph: "pH", other: "" }[o.what];
  if (o.what === "other") return o.title?.trim() || "What was changed";
  return `${o.title?.trim() || name}${o.unit ? ` (${o.unit})` : ""}`;
}
const inWords = (o: Asked) => ({ concentration: "concentration", time: "time", temperature: "temperature", ph: "pH", other: o.title?.trim() || "[the quantity that was varied]" })[o.what];
const symbolOf = (o: Asked) => ({ concentration: "c", time: "t", temperature: "T", ph: "pH", other: "x" })[o.what];

/* ---------- the parts that every answer has ---------- */

function empty(): Report {
  return { results: [], steps: [], cautions: [], sources: [], written: { result: "", method: [] } };
}

/** Where to look for a constant whose product with x matters: from far too small to see to far too large. */
function reach(x: number[]): Sought {
  const some = x.map(Math.abs).filter((v) => v > 0);
  return { from: 1e-3 / Math.max(...some), to: 1e3 / Math.min(...some), log: true };
}

function drawn(f: CurveFit, x: number[], change: (x: number, y: number) => [number, number] = (a, b) => [a, b]): Points {
  const [lo, hi] = [Math.min(...x), Math.max(...x)];
  const xs = Array.from({ length: 241 }, (_, i) => lo + ((hi - lo) * i) / 240);
  const pairs = f.at(xs).map((y, i) => change(xs[i], y)).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
  pairs.sort((a, b) => a[0] - b[0]);
  return { x: Float64Array.from(pairs, (p) => p[0]), y: Float64Array.from(pairs, (p) => p[1]) };
}

const usualDistance = (f: CurveFit) => `The usual distance of a point from the curve is s = (\u03a3d^{2}/(n \u2212 ${f.fit.length - f.dof}))^{(1/2)} = (${figure(f.sum, 6)} / ${f.dof})^{(1/2)} = ${figure(Math.sqrt(Number(f.sum.toPrecision(6)) / f.dof), 4)}.`;

/** Fit the relation that was asked for. A string says why it can't be. */
export function relate(o: Asked): Answer | string {
  const readings = o.readings.filter((r) => Number.isFinite(r.x) && Number.isFinite(r.y)).sort((a, b) => a.x - b.x);
  const base: Answer = {
    points: readings, curveName: "", xLabel: axisTitle(o), yLabel: o.taken.label, high: o.taken.place ?? false, left: [], fitted: [], report: null, found: [], choices: [], heads: [],
    caption: `${o.taken.peak ? o.taken.label.replace(/ \([^()]*\)$/, "") : `${italicNote(o.taken.label.replace(/ \((a\.u\.|mdeg|nm|eV|mV|cm\^\{\u22121\}|(cm\^\{3\}(\(STP\))?|m\^\{2\}) g\^\{\u22121\})\)$/, ""))} of [sample] in [solvent]`} against ${inWords(o)}`,
  };
  if (readings.length < 2) return "This needs at least two samples with a number each. Type them in the table.";
  if (o.relation === "none") return { ...base, caption: `${base.caption}.` };
  if (new Set(readings.map((r) => r.x)).size < 2) return "All the numbers in the table are the same, so there is nothing to follow.";
  const tall = Math.max(...readings.map((r) => Math.abs(r.y)));
  if (o.relation !== "line" && readings.every((r) => Math.abs(r.y - readings[0].y) <= 1e-9 * tall)) return "The values are all the same, so there is nothing to fit.";
  const answer = { line, quench, rate, bind, pka, zero: crossing, own: typed, arrhenius }[o.relation]({ ...o, readings }, base);
  if (typeof answer === "string" || !answer.report) return answer;
  const first = answer.report.results.find((v) => v.value.includes("\u00b1"));
  if (first) first.note = `\u00b1 is one standard error${first.note ? `, ${first.note}` : ""}`;
  // the name of what was read off can hold symbols, as in "the uptake at p/p_{0} = 0.95"
  const [said, marked] = [o.taken.words, italicNote(o.taken.words)].map((w) => w.replace(/^the /, ""));
  const inWord = (s: string) => (said === marked ? s : s.replaceAll(said, marked));
  const { written } = answer.report;
  Object.assign(written, { result: inWord(written.result), method: written.method.map((m) => ({ ...m, text: inWord(m.text) })) });
  answer.caption = inWord(answer.caption);
  if (o.sample) Object.assign(answer.report.written, { result: `For ${o.sample}, ${lower(answer.report.written.result).replace(/^A (?=\S+ fit )/, "a ")}` });
  const unused = o.readings.some((q) => q.error !== undefined) ? ["The errors of the table don\u2019t go into the fit. Each point counts as it would without them."] : [];
  answer.report.steps.unshift(...(o.before ?? []), ...(o.left ? [o.left] : []), ...unused);
  if (o.left) answer.report.written.method.push({ text: o.left });
  answer.report.cautions.unshift(...(o.doubts ?? []));
  return answer;
}

/** A reading at its place on the plot, where the height changes `by` so much with the reading. Its error is turned with it. */
const placed = (q: Reading, y: number, by: number, x = q.x): Reading => ({ ...q, x, y, ...(q.error !== undefined && { error: Math.abs(by * q.error) }) });

const few = (n: number, least: number): string => `This needs at least ${least} samples, and there ${n === 1 ? "is" : "are"} ${n}. With fewer, the curve goes through every point whatever they are, and there is nothing to judge it by.`;

/* ---------- a formula of one's own ---------- */

/** Both axes in words, for a formula and the units of its values. */
export function sidesOf(o: Asked): { x: Side; y: Side } {
  const x = o.what === "other" ? sideOf(o.title?.trim() || UNNAMED) : { words: o.what === "ph" ? "the pH" : `the ${inWords(o)}`, unit: o.unit };
  return { x: o.what === "other" && !o.title?.trim() ? { words: UNNAMED, unit: "" } : x, y: { words: o.taken.words, unit: sideOf(o.taken.label).unit } };
}

function typed(o: Asked, base: Answer): Answer | string {
  const own = o.own ?? untyped();
  const { x: across, y: up } = sidesOf(o);
  const u = understand(own, across);
  if ("problem" in u) return u.problem;
  const x = o.readings.map((r) => r.x);
  const r = fitTyped(own, u, Float64Array.from(x), Float64Array.from(o.readings, (q) => q.y), false);
  if (typeof r === "string") return r;
  const units = unitsFor(u, own.units, across, up);
  const values = valuesText(r, units);
  const [lo, hi] = [r.fit.x[0], r.fit.x[r.fit.x.length - 1]];
  const xs = Float64Array.from({ length: 501 }, (_, i) => lo + ((hi - lo) * i) / 500);
  return {
    ...base,
    curve: { x: xs, y: r.fit.at(xs) },
    curveName: "Fit",
    fitted: [...r.fit.at(Float64Array.from(x))],
    report: ownReport(r, { x: across, y: up, units, weigh: own.weigh || "even", of: "points" }),
    found: r.fit.names.map((n) => r.fit.found[n]),
    own: r,
    caption: `${base.caption}. The line is a fit with ${italics(formulaText(r))}${values && `, where ${values}`}${values.endsWith(".") ? "" : "."}`,
  };
}

/* ---------- checks of a straight line, for other tools too ---------- */

/** A straight line through points: its slope, and then where it meets the axis. Null for fewer than three of them. */
export const lineThrough = (x: number[], y: number[], origin = false): CurveFit | null => fitCurve(x, y, { sought: [], shapes: (q) => (origin ? [q] : [q, q.map(() => 1)]) });

/** Points that lie on their line but for rounding give nothing to judge by. */
const scatters = (line: CurveFit, y: number[]): boolean => line.sum > 1e-16 * y.reduce((t, v) => t + v * v, 0);

/** Do these points bend away from their straight line, more than chance would explain? How often chance does that, and whether the line levels off. */
export function bend(x: number[], y: number[], line: CurveFit): { p: number; levels: boolean } | null {
  // repeats can be readings of one solution, and share what went wrong when it was made. So the means are judged, and three of them don't show a bend
  const at = [...new Set(x)];
  if (at.length < 4) return null;
  if (at.length < x.length) {
    const means = at.map((v) => y.filter((_, i) => x[i] === v)).map((own) => own.reduce((t, v) => t + v, 0) / own.length);
    const through = lineThrough(at, means);
    return through && bend(at, means, through);
  }
  if (!scatters(line, y)) return null;
  const [lo, hi] = [Math.min(...x), Math.max(...x)];
  const bent = fitCurve(x, y, { sought: [], shapes: (q) => [q.map((v) => ((v - (lo + hi) / 2) / (hi - lo)) ** 2), q, q.map(() => 1)] });
  const p = bent ? chance(line, bent) : 1;
  return bent && p < 0.05 ? { p, levels: bent.scale[0].value * line.scale[0].value < 0 } : null;
}

/**
 * Readings of one sample share what went wrong when it was made. Then they agree far better with one another than with the line, and
 * errors that count each reading as a sample are too small. The scatter of the samples about the line, for which each of them counts
 * once, or null where repeats scatter as much as the rest.
 */
export function bySample(x: number[], y: number[], line: CurveFit): { sum: number; dof: number; samples: number } | null {
  const each = [...new Set(x)].map((v) => y.filter((_, i) => x[i] === v));
  const dof = each.length - line.scale.length;
  if (each.length === x.length || dof < 1 || !scatters(line, y)) return null;
  const within = each.reduce((t, own) => t + own.reduce((u, v) => u + (v - own.reduce((a, b) => a + b, 0) / own.length) ** 2, 0), 0);
  const sum = line.sum - within;
  // one sample of many that was read twice changes little
  if (Math.sqrt(sum / dof) < 1.2 * line.sd) return null;
  return chance(line, { ...line, sum: within, dof: x.length - each.length }) < 0.05 ? { sum, dof, samples: each.length } : null;
}

/** Where a straight line meets the axis, if the points say that this isn't at zero: the range that holds it 95 times in 100. */
export function offZero(line: CurveFit): [number, number] | null {
  const cut = line.scale[1] as Fitted | undefined;
  return cut && line.dof > 1 && (cut.range[0] > 0 || cut.range[1] < 0) ? cut.range : null;
}

/** The one point that lies further from the line through all others than chance would explain, and how far above it. Of a hundred good lines, one at most has such a point. */
export function astray(x: number[], y: number[], line: CurveFit): { i: number; above: number } | null {
  const [n, values] = [x.length, line.scale.length];
  const dof = n - values - 1;
  if (dof < 2 || !scatters(line, y)) return null;
  const mean = values > 1 ? x.reduce((a, b) => a + b, 0) / n : 0;
  const sxx = x.reduce((t, v) => t + (v - mean) ** 2, 0);
  let worst: { i: number; above: number; p: number } | null = null;
  for (let i = 0; i < n; i++) {
    // how much a point pulls the line towards itself; one that sets it alone can't be judged
    const free = 1 - (values > 1 ? 1 / n : 0) - (x[i] - mean) ** 2 / sxx;
    if (free < 1e-3) continue;
    const off = y[i] - line.fit[i];
    const others = Math.sqrt(Math.max(0, line.sum - off ** 2 / free) / dof);
    const p = others > 0 ? tChance(off / (others * Math.sqrt(free)), dof) : 0;
    if (!worst || p < worst.p) worst = { i, above: off / free, p };
  }
  return worst && worst.p * n < 0.01 ? worst : null;
}

/* ---------- a straight line ---------- */

function line(o: Asked, base: Answer): Answer | string {
  const [x, y] = [o.readings.map((r) => r.x), o.readings.map((r) => r.y)];
  const n = x.length;
  const f = lineThrough(x, y, o.origin);
  if (!f) return few(n, o.origin ? 2 : 3);
  const [slope, cut] = [f.scale[0], f.scale[1] as Fitted | undefined];
  const out = empty();
  const [s, w] = [symbolOf(o), o.taken.words];
  // an area in mAU·s gives a slope in mAU·s per mg/L; an absorbance has no unit
  const high = o.taken.absorbance ? "" : sideOf(o.taken.label).unit;
  const unit = [high, per(o.unit)].filter(Boolean).join(" ");
  const u = o.unit && ` ${o.unit}`;
  const molar = isMolar(o.unit);
  const path = o.path && o.path > 0 ? o.path : 1;
  const beer = o.taken.absorbance && o.what === "concentration" && molar && slope.value > 0;

  if (beer) {
    const e = times(slope, 1 / SCALE[o.unit] / path);
    out.results.push({ name: "Molar absorption coefficient", value: `${pm(e.value, e.error)} M^{\u22121} cm^{\u22121}`, note: between(e.range) });
  }
  out.results.push({ name: "Slope", value: `${pm(slope.value, slope.error)}${unit && ` ${unit}`}`, note: beer ? undefined : between(slope.range) });
  if (cut) out.results.push({ name: "Intercept", value: `${pm(cut.value, cut.error)}${high && ` ${high}`}` });
  out.results.push({ name: "R^{2}", value: squareOf(f.r2) });

  const mean = (v: number[]) => p6(v.reduce((a, b) => a + b, 0) / n);
  const [mx, my] = [mean(x), mean(y)];
  let sxx: number;
  if (o.origin) {
    sxx = p6(x.reduce((t, v) => t + v * v, 0));
    const sxy = p6(x.reduce((t, v, i) => t + v * y[i], 0));
    out.steps.push(`The line y = b${s} goes through zero and is fitted to ${n} points by least squares, where y is ${w}.`, `b = \u03a3${s}y / \u03a3${s}^{2} = ${f6(sxy)} / ${f6(sxx)} = ${figure(sxy / sxx)}${unit && ` ${unit}`}.`);
  } else {
    sxx = p6(x.reduce((t, v) => t + (v - mx) ** 2, 0));
    const sxy = p6(x.reduce((t, v, i) => t + (v - mx) * (y[i] - my), 0));
    const b = Number((sxy / sxx).toPrecision(5));
    out.steps.push(
      `The line y = a + b${s} is fitted to ${n} points by least squares, where y is ${w}. The means are ${f6(mx)}${u} and ${f6(my)}.`,
      `Slope: b = \u03a3(${s} \u2212 mean)(y \u2212 mean) / \u03a3(${s} \u2212 mean)^{2} = ${f6(sxy)} / ${f6(sxx)} = ${figure(b, 5)}${unit && ` ${unit}`}.`,
      `Intercept: a = ${f6(my)} \u2212 ${signed(b, 5)} \u00d7 ${f6(mx)} = ${from(my - b * mx, my, b * mx)}.`,
    );
  }
  const sum = Number(f.sum.toPrecision(6));
  const sd = Number(Math.sqrt(sum / f.dof).toPrecision(4));
  out.steps.push(
    `The usual distance of a point from the line is s = (\u03a3d^{2}/(n \u2212 ${n - f.dof}))^{(1/2)} = (${figure(sum, 6)} / ${f.dof})^{(1/2)} = ${figure(sd)}.`,
    `The standard error of the slope is s / (\u03a3(${o.origin ? s : `${s} \u2212 mean`})^{2})^{(1/2)} = ${figure(sd)} / ${figure(p6(Math.sqrt(sxx)), 6)} = ${figure(sd / p6(Math.sqrt(sxx)), 3)}. For ${f.dof} degree${f.dof > 1 ? "s" : ""} of freedom, the truth lies within ${t95(f.dof).toFixed(2)} of these 95 times in 100 (Student's t).`,
  );
  if (beer) {
    const b = Number(slope.value.toPrecision(5));
    out.steps.push(`The Beer\u2013Lambert law is A = \u03b5cl, so \u03b5 is the slope over the path length: ${figure(b, 5)} ${unit} / ${path} cm = ${figure(b / path)} ${unit} cm^{\u22121}${o.unit === "M" ? "" : `, and with 1${u} = 10^{\u2212${-Math.log10(SCALE[o.unit])}} M that is ${figure(b / path / SCALE[o.unit])} M^{\u22121} cm^{\u22121}`}.`);
  }

  // amounts can only be read from a line that is known to rise or fall
  const sloping = slope.range[0] > 0 || slope.range[1] < 0;
  if (!sloping && (o.what === "concentration" || o.unknown?.length)) out.cautions.push("The slope can't be told from zero, so no amounts can be read from this line.");
  if (o.what === "concentration" && sloping && f.sd > 1e-6 * Math.max(...y.map(Math.abs))) {
    const size = Math.abs(slope.value);
    const [detect, quantify] = [(3.3 * f.sd) / size, (10 * f.sd) / size];
    out.results.push({ name: "Detection limit", value: `${figure(detect, 2)}${u}`, note: `quantification limit ${figure(quantify, 2)}${u}` });
    out.steps.push(`Detection limit: 3.3 s/b = 3.3 \u00d7 ${figure(sd)} / ${figure(size)} = ${figure((3.3 * sd) / Number(size.toPrecision(4)), 3)}${u}. For amounts it is 10 s/b = 10 \u00d7 ${figure(sd)} / ${figure(size)} = ${figure((10 * sd) / Number(size.toPrecision(4)), 3)}${u}. Both assume that weak samples scatter as these do.`);
    out.sources.push(CITE.ich);
    out.written.method.push({ text: "Detection and quantification limits are 3.3 and 10 times the residual standard deviation of the calibration line, divided by its slope.", cites: [CITE.ich] });
  }
  const names: string[] = [];
  for (const q of sloping ? (o.unknown ?? []) : []) {
    if (!Number.isFinite(q.y)) continue;
    const [a, b] = [cut ? Number(cut.value.toPrecision(5)) : 0, Number(slope.value.toPrecision(5))];
    const at = (q.y - (cut?.value ?? 0)) / slope.value;
    const m = q.of?.length ?? 1;
    const lever = (at - (o.origin ? 0 : mx)) ** 2 / sxx;
    const error = (f.sd / Math.abs(slope.value)) * Math.sqrt(1 / m + (o.origin ? 0 : 1 / n) + lever);
    const back = q.expected ? `${figure((100 * at) / q.expected, 4)}%` : "";
    const known = error > 1e-6 * Math.abs(at);
    const wide = t95(f.dof) * error;
    out.results.push({ name: q.name, value: `${pm(at, error)}${u}`, note: [known && between([at - wide, at + wide]), back && `recovery ${back}`].filter(Boolean).join(", ") || undefined });
    const top = Number(q.y.toPrecision(5)) - a;
    if (m > 1) out.steps.push(`${q.name} was read ${m} times: (${q.of!.map((v) => figure(v, 5)).join(" + ")}) / ${m} = ${figure(q.y, 5)}.`);
    out.steps.push(`${q.name}: ${cut ? "(y \u2212 a)/b = (" : "y/b = "}${figure(q.y, 5)}${cut ? ` ${a < 0 ? "+" : "\u2212"} ${figure(Math.abs(a), 5)})` : ""} / ${signed(b, 5)} = ${from(top / b, q.y / b, a / b)}${u}.`);
    if (known) {
      const l3 = Number(lever.toPrecision(3));
      const size = Math.abs(b);
      const parts = [`1/${m}`, ...(o.origin ? [] : [`1/${n}`]), figure(l3, 3)];
      out.steps.push(`Its standard error is s/b times the square root of 1/m${o.origin ? "" : " + 1/n"} + ${o.origin ? `${s}^{2}/\u03a3${s}^{2}` : `(${s} \u2212 mean)^{2}/\u03a3(${s} \u2212 mean)^{2}`}: ${figure(sd)} / ${figure(size, 5)} \u00d7 (${parts.join(" + ")})^{(1/2)} = ${figure((sd / size) * Math.sqrt(1 / m + (o.origin ? 0 : 1 / n) + l3), 3)}${u}. That is the scatter of ${m > 1 ? `its ${m} readings` : "its one reading"} and of the line${o.origin ? "" : ` through ${n} points`}.`);
    }
    if (back) out.steps.push(`Recovery of ${q.name}: 100 \u00d7 found / added = 100 \u00d7 ${figure(at, 5)} / ${figure(q.expected!, 5)} = ${back}.`);
    names.push(`${q.name}: ${pm(at, error)}${u}${m > 1 ? ` from ${m} readings` : ""}${back && `, a recovery of ${back}`}`);
    if (at < Math.min(...x) || at > Math.max(...x)) out.cautions.push(`${q.name} lies outside the range of the standards, where the line may no longer hold. ${at > Math.max(...x) ? "Dilute it" : "Add weaker standards"} and measure again.`);
  }

  if (f.dof < 3) out.cautions.push(`With ${n} points, the errors are only a rough guide. Six or more over the whole range are better.`);
  const bent = o.origin ? null : bend(x, y, f);
  const stray = astray(x, y, f);
  // one bad point can look like a bend, and the end of a bend like a bad point
  const others = stray && ([x, y].map((q) => q.filter((_, i) => i !== stray.i)) as [number[], number[]]);
  const rest = others && !o.origin && bend(...others, lineThrough(...others)!);
  const atTop = stray && bent?.levels && x[stray.i] === Math.max(...x);
  if (stray && !rest && !atTop) {
    const q = o.readings[stray.i];
    out.cautions.push(`${q.name} (${figure(q.y, 3)}) lies ${figure(Math.abs(stray.above), 2)} ${stray.above > 0 ? "above" : "below"} the line through the other points, far more than they scatter. Check how it was made. Leave it out only if you find a reason, and say so.`);
  } else if (bent) {
    const falls = slope.value < 0;
    out.cautions.push(`The points bend away from a straight line, more than chance would explain (p = ${figure(bent.p, 2)}). ${falls ? (o.taken.light && o.what === "concentration" ? "Emission that falls as something is added is seldom straight. Try the fit for quenching." : "Fit only the straight part.") : o.taken.absorbance && bent.levels ? "High absorbances often come out too low, because of stray light. Leave out the strongest samples." : o.taken.light && bent.levels ? "In fluorescence, strong samples absorb much of the light before it reaches the middle of the cell. Keep the absorbance below 0.1 there. Otherwise fit only the straight part." : "Fit only the straight part."}`);
  } else {
    const own = bySample(x, y, f);
    if (own) {
      const all = Number(own.sum.toPrecision(6));
      const apart = Number(Math.sqrt(all / own.dof).toPrecision(4));
      const error = apart / p6(Math.sqrt(sxx));
      const e = times({ ...slope, error }, 1 / SCALE[o.unit] / path);
      out.steps.push(`With each sample counted once, the usual distance of the means from the line is (\u03a3md^{2}/(${own.samples} \u2212 ${own.samples - own.dof}))^{(1/2)} = (${figure(all, 6)} / ${own.dof})^{(1/2)} = ${figure(apart)}, where m is the number of readings of a sample. With that in place of s, the standard error of the slope is ${figure(apart)} / ${figure(p6(Math.sqrt(sxx)), 6)} = ${figure(error, 3)}.`);
      out.cautions.push(`Repeated readings agree far better with one another than with the line. If each sample was made once and read several times, every \u00b1 here is too small. With each sample counted once, the ${beer ? `molar absorption coefficient is ${pm(e.value, e.error)} M^{\u22121} cm^{\u22121}` : `slope is ${pm(slope.value, error)}${unit && ` ${unit}`}`}.`);
    }
  }
  strong(o, out);
  const off = slope.value > 0 && o.what === "concentration" && offZero(f);
  if (off) out.cautions.push(`The line doesn't go through zero (95%: ${figure(off[0], 3)} to ${figure(off[1], 3)}). The blank may differ from the solvent of the standards.`);

  out.written.result = `A linear fit of ${w} against ${inWords(o)} has a slope of ${pm(slope.value, slope.error)}${unit && ` ${unit}`}${beer ? `, which gives a molar absorption coefficient of ${pm(slope.value / SCALE[o.unit] / path, slope.error / SCALE[o.unit] / path)} M^{\u22121} cm^{\u22121}` : ""} (~{R}^{2} = ${squareOf(f.r2)}, ~{n} = ${n}).${names.length ? ` ${names.join("; ")}.` : ""}`;
  if (beer) out.written.path = path;
  out.written.method.unshift({ text: `${atStart(w)} ${areMany(w) ? "were" : "was"} fitted against ${inWords(o)} with a straight line${o.origin ? " through the origin" : ""} by unweighted least squares.${beer ? ` The path length was ${path} cm.` : ""} Uncertainties (\u00b1) are standard errors.` });
  return { ...base, curve: drawn(f, o.origin ? [0, ...x] : x), curveName: "Straight line", fitted: f.fit, report: out, found: f.scale, caption: `${base.caption}, with a linear fit${o.origin ? " through the origin" : ""}.` };
}

/** Say so where little light was left to measure. */
function strong(o: Asked, out: Report): void {
  const most = Math.max(...o.readings.map((r) => r.y));
  if (o.taken.absorbance && most > 2) out.cautions.push(`The highest absorbance is ${figure(most, 3)}. Above about 2, stray light makes most instruments read too low.`);
}

/** How unlikely it has to be that chance makes a fuller curve fit better, before that is said. */
const RARE = 0.01;

/** Does the same curve fit clearly better if it is `m` times as steep? The best of a few such, which is far quicker than to look for the best of all. */
function steeper(x: number[], y: number[], less: CurveFit, make: (m: number) => Curve): { m: number; p: number } | null {
  let best: { m: number; f: CurveFit } | undefined;
  for (const m of [0.4, 0.55, 0.75, 1.35, 1.8, 2.5]) {
    const f = fitCurve(x, y, make(m));
    if (f && !(f.sum >= (best?.f.sum ?? less.sum))) best = { m, f };
  }
  const p = best && best.f.dof > 1 ? chance(less, { ...best.f, dof: best.f.dof - 1 }) : 1;
  return best && p < RARE ? { m: best.m, p } : null;
}

const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/* ---------- quenching ---------- */

const ln = Math.log;

/** ln F, less what quenching takes from it. Fitting logarithms gives every reading the same uncertainty in percent. */
const QUENCH = {
  one: (x: number[]): Curve => ({ sought: [reach(x)], shapes: (q) => [q.map(() => 1)], fixed: (q, [k]) => q.map((c) => -ln(1 + k * c)) }),
  /** The second constant as a share of the first, so that the first is always the larger. */
  two: (x: number[]): Curve => ({ sought: [reach(x), { from: 0, to: 1 }], shapes: (q) => [q.map(() => 1)], fixed: (q, [k, r]) => q.map((c) => -ln(1 + k * c) - ln(1 + r * k * c)) }),
  part: (x: number[]): Curve => ({ sought: [reach(x), { from: 0, to: 1 }], shapes: (q) => [q.map(() => 1)], fixed: (q, [k, a]) => q.map((c) => ln(1 - a + a / (1 + k * c))) }),
};
/** The same as `two`, by the smaller constant, to find how well that one is known. */
const smaller = (x: number[]): Curve => ({ sought: [{ ...reach(x), from: reach(x).from / 100 }, { from: 1e-4, to: 1, log: true }], shapes: (q) => [q.map(() => 1)], fixed: (q, [k, r]) => q.map((c) => -ln(1 + k * c) - ln(1 + (k / r) * c)) });

function quench(o: Asked, base: Answer): Answer | string {
  const x = o.readings.map((r) => r.x);
  if (x.some((v) => v < 0)) return "An amount of quencher can't be below zero. Check the numbers in the table.";
  const given = o.readings.map((r) => (o.ratio ? 1 / r.y : r.y));
  if (given.some((v) => !(v > 0) || !Number.isFinite(v))) return "Quenching needs values above zero. Subtract less background, or leave out the samples without light.";
  const n = x.length;
  const y = given.map(ln);
  const fits = { one: fitCurve(x, y, QUENCH.one(x)), two: fitCurve(x, y, QUENCH.two(x)), part: fitCurve(x, y, QUENCH.part(x)) };
  if (!fits.one) return few(n, 3);
  type Form = keyof typeof fits;
  // a perfect fit leaves nothing for a better one to gain
  const exact = fits.one.sum < 1e-18 * n;
  const gain = (k: Form) => (fits[k] && !exact ? chance(fits.one!, fits[k]!) : 1);
  const better = (["two", "part"] as const).filter((k) => gain(k) < RARE).sort((a, b) => fits[a]!.sum - fits[b]!.sum)[0];
  const form = (o.form && fits[o.form as Form] ? o.form : (better ?? "one")) as Form;
  const f = fits[form]!;
  const u = o.unit && ` ${o.unit}`;
  const molar = isMolar(o.unit);
  const scale = molar ? SCALE[o.unit] : 1;
  const unit = molar ? " M^{\u22121}" : per(o.unit) && ` ${per(o.unit)}`;
  const k = times(f.v[0], 1 / scale);
  const none = Math.exp(f.scale[0].value);
  const most = Math.max(...x);
  const out = empty();
  const spare = f.scale[0].error * 100;

  const name = { one: "K_{SV}", two: "Larger constant", part: "K_{SV}, for the part that is reached" }[form];
  out.results.push({ name, value: `${about(k.value, k.error)}${unit}`, note: between(k.range, "") });
  let second: Fitted | undefined;
  if (form === "two") {
    const found = fitCurve(x, y, smaller(x))?.v[0];
    if (found) {
      second = times(found, 1 / scale);
      out.results.push({ name: "Smaller constant", value: `${about(second.value, second.error)}${unit}`, note: between(second.range, "") });
    }
  }
  if (form === "part") {
    const a = f.v[1];
    out.results.push({ name: "Part that is reached", value: `${withError(100 * a.value, 100 * a.error)}%`, note: `95%: ${figure(100 * Math.max(a.range[0], 0), 3)} to ${figure(100 * Math.min(a.range[1], 1), 3)}%` });
  }
  if (form === "one" && k.range[0] > 0) out.results.push({ name: "Half is quenched at", value: `${figure(1 / f.v[0].value, 3)}${u}` });
  const kq = o.tau && o.tau > 0 && molar && form !== "two" ? times(k, 1 / (o.tau * 1e-9)) : undefined;
  if (kq) out.results.push({ name: "k_{q}", value: `${about(kq.value, kq.error)} M^{\u22121} s^{\u22121}` });

  const law = { one: "F_{0}/F = 1 + K[Q]", two: "F_{0}/F = (1 + K_{1}[Q])(1 + K_{2}[Q])", part: "F/F_{0} = 1 \u2212 a + a/(1 + K[Q])" }[form];
  const why = {
    one: "This is Stern and Volmer's equation.",
    two: "This is for a quencher that both binds to the emitter and collides with it. The data don't say which constant is which.",
    part: "This is for emitters of which only a part, a, can be reached by the quencher.",
  }[form];
  out.steps.push(
    `${law}, where F is ${o.ratio ? "the value without quencher divided by the ratio in the table" : o.taken.words} and [Q] the ${inWords(o)} of the quencher. ${why}`,
    `The constants and F_{0} are fitted together to all ${n} values by least squares, with every value uncertain by the same percentage. Dividing by one reading of F_{0} instead would pass its error on to every point.`,
    `Best fit: ${form === "two" ? `K_{1} = ${about(k.value, k.error)}${unit}${second ? ` and K_{2} = ${about(second.value, second.error)}${unit}` : ""}` : form === "part" ? `K = ${about(k.value, k.error)}${unit} and a = ${withError(f.v[1].value, f.v[1].error)}` : `K = ${about(k.value, k.error)}${unit}`}, with F_{0} = ${figure(none)}${Number.isFinite(spare) && spare > 0 ? `, known to ${figure(spare, 2)}%` : ""}. Points typically lie ${figure(100 * f.sd, 2)}% from the curve.`,
  );
  const [cq, kk] = [p6(most * scale), Number(k.value.toPrecision(5))];
  const last = o.readings.at(-1)!;
  const measured = none / (o.ratio ? 1 / last.y : last.y);
  if (form === "one") out.steps.push(`To check, at ${figure(most)}${u}: 1 + ${figure(kk, 5)} \u00d7 ${f6(cq)} = ${figure(1 + kk * cq, 4)}. Measured: ${figure(measured, 4)}.`);
  if (form === "two") {
    const k2 = Number((f.v[0].value * f.v[1].value / scale).toPrecision(5));
    out.steps.push(`To check, at ${figure(most)}${u}: (1 + ${figure(kk, 5)} \u00d7 ${f6(cq)}) \u00d7 (1 + ${figure(k2, 5)} \u00d7 ${f6(cq)}) = ${figure((1 + kk * cq) * (1 + k2 * cq), 4)}. Measured: ${figure(measured, 4)}.`);
  }
  if (form === "part") {
    const a = Number(f.v[1].value.toPrecision(5));
    out.steps.push(`To check, at ${figure(most)}${u}: F/F_{0} = 1 \u2212 ${figure(a, 5)} + ${figure(a, 5)} / (1 + ${figure(kk, 5)} \u00d7 ${f6(cq)}) = ${figure(1 - a + a / (1 + kk * cq), 4)}. Measured: ${figure(1 / measured, 4)}.`);
  }
  if (kq) out.steps.push(`k_{q} = K_{SV}/\u03c4_{0} = ${figure(kk, 5)} / ${figure(o.tau! * 1e-9)} = ${figure(kk / Number((o.tau! * 1e-9).toPrecision(4)))} M^{\u22121} s^{\u22121}, if all of the quenching is by collision.`);
  out.steps.push(RANGE, "This holds if the quencher neither absorbs at the wavelengths of excitation and emission nor dilutes the sample. Correct the values for both first.");

  if (gain("two") < RARE && form === "one") out.cautions.push(`The points curve upwards, more than chance would explain (p = ${figure(gain("two"), 2)}). Two ways of quenching together fit better.`);
  if (gain("part") < RARE && form === "one") out.cautions.push(`The points level off, more than chance would explain (p = ${figure(gain("part"), 2)}). A part that the quencher can't reach fits better.`);
  if (form !== "one" && !(gain(form) < RARE)) out.cautions.push(`A second constant isn't ${gain(form) < 0.05 ? "clearly " : ""}supported by the points (p = ${figure(gain(form), 2)}). ${o.form ? "Use the simple equation." : ""}`.trim());
  if (form === "two" && f.v[1].value > 0.97 && fits.two!.sd > 0.02) out.cautions.push("The points rise as fast as this equation allows, and may rise faster. Quenching without contact, by a neighbour that is close enough, gives such curves.");
  if (!(Math.min(...x) === 0)) out.cautions.push("There is no sample without quencher, so F_{0} comes from the curve alone. Measure one.");
  const drop = 1 - 1 / Math.max(...given.map((v) => none / v));
  if (drop < 0.2) out.cautions.push(`At most ${figure(100 * drop, 2)}% of the light is quenched, so the constant rests on small differences. Go to higher concentrations if you can.`);
  if (kq && kq.value > 2e10) out.cautions.push(`k_{q} is above about 10^{10} M^{\u22121} s^{\u22121}, faster than molecules can meet in ordinary solvents. The quencher is then bound to the emitter before it is excited, at least in part (static quenching), and K_{SV} is a binding constant.`);
  if (f.dof < 3) out.cautions.push(`With ${n} points, the errors are only a rough guide.`);
  if (!Number.isFinite(k.range[1]) || k.range[0] <= 0) out.cautions.push("The points don't fix this constant. Its value here is only the best guess.");
  out.steps.push("Intensities alone can't tell quenching by collision from binding. Lifetimes can: they fall with F in the first, and stay the same in the second.");
  out.sources.push(CITE.photochemistry);
  out.written = {
    result: `Quenching of ${lower(o.taken.words.replace(/^the /, ""))}: ${form === "two" ? `constants of ${about(k.value, k.error)}${second ? ` and ${about(second.value, second.error)}` : ""}${unit}` : `~{K}_{SV} = ${about(k.value, k.error)}${unit}`}${form === "part" ? ` for the accessible ${figure(100 * f.v[1].value, 3)}% of the emission` : ""}${kq ? `, ~{k}_{q} = ${about(kq.value, kq.error)} M^{\u22121} s^{\u22121}` : ""} (~{n} = ${n}).`,
    // in the text for Word, square brackets are gaps to fill in
    method: [{ text: `Quenching was described with ${{ one: "the Stern\u2013Volmer equation", two: "the Stern\u2013Volmer equation for combined dynamic and static quenching", part: "the Stern\u2013Volmer equation for a fraction ~{a} of accessible emitters" }[form]}, ${italics(law.replace("K[", "K_{SV}[").replaceAll("[Q]", "c_{Q}"))}, where ~{c}_{Q} is the ${inWords(o)} of the quencher. The constants and ~{F}_{0} were fitted simultaneously by least squares to the logarithm of ${o.ratio ? "the values" : o.taken.words}, which gives all values the same relative uncertainty.`, cites: [CITE.photochemistry] }],
  };

  const verdict = (key: Form) => (key === "one" ? (better ? "Too simple" : "Enough") : gain(key) < RARE ? (key === better ? "Fits best" : "Better than one constant") : gain(key) < 0.05 ? "A little better" : "No real gain");
  const NAMES = { one: "One constant", two: "Two ways at once", part: "A part out of reach" };
  const choices = (["one", "two", "part"] as const).flatMap((key): Choice[] => {
    const g = fits[key];
    if (!g) return [];
    const kv = g.v[0].value / scale;
    return [{ form: key, name: NAMES[key], cells: [key === "one" ? figure(kv, 3) : key === "two" ? `${figure(kv, 3)}, ${figure(kv * g.v[1].value, 3)}` : `${figure(kv, 3)} (${(100 * g.v[1].value).toFixed(0)}%)`, `${figure(100 * g.sd, 2)}%`], verdict: verdict(key) }];
  });
  const curve = drawn(f, x, (q, v) => [q, none / Math.exp(v)]);
  return {
    ...base,
    points: o.readings.map((r, i) => placed(r, none / given[i], o.ratio ? none : none / r.y ** 2)),
    curve,
    curveName: { one: "Stern\u2013Volmer fit", two: "Fit, two ways of quenching", part: "Fit, a part out of reach" }[form],
    yLabel: "F_{0}/F",
    high: true,
    fitted: f.fit.map((v) => (o.ratio ? 1 / Math.exp(v) : Math.exp(v))),
    report: out,
    found: [k, ...(form === "two" ? (second ? [second] : []) : form === "part" ? [f.v[1]] : [])],
    choices,
    heads: ["Quenching", `K${unit && `,${unit}`}`, "Scatter"],
    form,
    caption: `Stern\u2013Volmer plot of [sample] in [solvent], from ${o.taken.words}. The line is a fit ${form === "one" ? "with ~{K}_{SV} =" : form === "two" ? "for combined dynamic and static quenching, with constants of" : "for a fraction of accessible emitters, with ~{K}_{SV} ="} ${form === "two" ? `${figure(k.value, 3)}${second ? ` and ${figure(second.value, 3)}` : ""}` : figure(k.value, 3)}${unit}.`,
  };
}

/* ---------- rates ---------- */

const NAMES: Record<string, string> = { "0": "Zero order", "1": "First order", "2": "Second order" };

function rate(o: Asked, base: Answer): Answer | string {
  const [x, y] = [o.readings.map((r) => r.x), o.readings.map((r) => r.y)];
  const n = x.length;
  const end = o.end;
  const curve = (order: 1 | 2): Curve => {
    const shape = (q: number[], k: number) => q.map((t) => (order === 1 ? Math.exp(-k * t) : 1 / (1 + k * t)));
    return end === undefined ? { sought: [reach(x)], shapes: (q, [k]) => [shape(q, k), q.map(() => 1)] } : { sought: [reach(x)], shapes: (q, [k]) => [shape(q, k)], fixed: (q) => q.map(() => end) };
  };
  if (x.some((v) => v < 0)) return "Times have to count from the start of the reaction, so none can be below zero.";
  const fits: Record<string, CurveFit | null> = { "1": fitCurve(x, y, curve(1)), "2": fitCurve(x, y, curve(2)), "0": fitCurve(x, y, { sought: [], shapes: (q) => [q, q.map(() => 1)] }) };
  if (!fits["1"]) return few(n, end === undefined ? 4 : 3);
  const all = y.reduce((t, v) => t + v * v, 0);
  /** Lower is better: the misfit, with a charge for each value that was fitted. */
  const score = (f: CurveFit) => n * ln(Math.max(f.sum, 1e-20 * all) / n) + (n - f.dof) * ln(n);
  const given = Object.entries(fits).filter((e): e is [string, CurveFit] => e[1] !== null);
  const best = given.reduce((a, b) => (score(b[1]) < score(a[1]) ? b : a));
  /** From how much on another order is clearly better. With few points, chance makes larger differences. */
  const clear = (6 * n) / fits["1"].dof;
  // second order has as many values to fit as first, and is far rarer; a straight line has one less
  const usual = score(fits["1"]) - score(best[1]) < (best[0] === "2" ? clear : 2) ? "1" : best[0];
  const form = o.form && fits[o.form] ? o.form : usual;
  const f = fits[form]!;
  const unit = per(o.unit) || "per unit of time";
  const u = o.unit && ` ${o.unit}`;
  const out = empty();
  const seconds = SCALE[o.unit] ?? NaN;
  const [t0, t1] = [Math.min(...x), Math.max(...x)];

  /** Undefined where the value has nowhere known to go. */
  let half: number | undefined;
  /** How long a value that changes evenly takes to get halfway to where it ends, or to zero. */
  const halfway = (from: number, k: number) => {
    const t = ((end ?? 0) - from) / 2 / k;
    return t > 0 ? t : undefined;
  };
  const word = { "0": "zero", "1": "first", "2": "second" }[form]!;
  const tEnd = end === undefined ? (f.scale[1]?.value ?? 0) : end;
  if (form === "0") {
    const k = f.scale[0];
    const start = f.scale[1].value;
    half = halfway(start, k.value);
    out.results.push({ name: "Rate", value: `${pm(Math.abs(k.value), k.error)} ${unit}`, note: `${k.value < 0 ? "falling" : "rising"}; ${between(k.value < 0 ? [-k.range[1], -k.range[0]] : k.range)}` });
    out.steps.push(`Zero order: the value changes by the same amount in every ${o.unit || "unit of time"}, y = y_{0} ${k.value < 0 ? "\u2212" : "+"} kt, where y is ${o.taken.words}.`, `Best fit: k = ${pm(Math.abs(k.value), k.error)} ${unit}, from y_{0} = ${pm(start, f.scale[1].error)}.`);
    const [last, y5, k5] = [o.readings.at(-1)!, Number(start.toPrecision(5)), Number(Math.abs(k.value).toPrecision(5))];
    out.steps.push(`To check, at ${figure(last.x)}${u}: ${figure(y5, 5)} ${k.value < 0 ? "\u2212" : "+"} ${figure(k5, 5)} \u00d7 ${f6(p6(last.x))} = ${from(y5 + Math.sign(k.value) * k5 * p6(last.x), y5)}. Measured: ${figure(last.y)}.`, usualDistance(f));
    if (half !== undefined) out.steps.push(`Half-life = (y_{0} \u2212 y_{\u221e})/2k${end === undefined ? ", if the value goes on falling to zero," : ` with y_{\u221e} = ${figure(end)}`} = ${figure(half, 3)}${u}. At this order it depends on how much there was at the start.`);
  } else {
    const k = f.v[0];
    half = form === "1" ? Math.LN2 / k.value : 1 / k.value;
    const edges: [number, number] = [k.range[1], k.range[0]].map((v) => (v > 0 ? (form === "1" ? Math.LN2 : 1) / v : Infinity)) as [number, number];
    out.results.push({ name: form === "1" ? "Rate constant k" : "Rate constant, k[A]_{0}", value: `${about(k.value, k.error)} ${unit}`, note: between(k.range) }, { name: form === "1" ? "Half-life" : "First half-life", value: `${figure(half, 3)}${u}`, note: between(edges) });
    const [b, five] = [f.scale[0], Number(k.value.toPrecision(5))];
    const stop = end === undefined ? "y_{\u221e}" : end === 0 ? "" : figure(end);
    const sign = stop ? `${stop} + ` : "";
    const inner = end === 0 ? "y_{0}" : `(y_{0} \u2212 ${stop})`;
    out.steps.push(
      form === "1" ? `First order: y = ${sign}${inner} e^{\u2212kt}, where y is ${o.taken.words}. In every half-life, half of what is left reacts.` : `Second order: y = ${sign}${inner} / (1 + k[A]_{0}t), where y is ${o.taken.words}, for A + A or for two partners that start at the same concentration.`,
      `Best fit: ${form === "1" ? "k" : "k[A]_{0}"} = ${about(k.value, k.error)} ${unit}. The value goes from y_{0} = ${figure(tEnd + b.value)} to ${end === undefined ? `y_{\u221e} = ${pm(f.scale[1].value, f.scale[1].error)}, which is fitted too` : `${figure(end)}, which was given`}.`,
      form === "1" ? `Half-life = ln 2 / k = ${Math.LN2.toFixed(5)} / ${figure(five, 5)} = ${figure(Math.LN2 / five)}${u}.` : `First half-life = 1 / (k[A]_{0}) = 1 / ${figure(five, 5)} = ${figure(1 / five)}${u}. Each one after that is twice as long.`,
    );
    if (Number.isFinite(seconds) && o.unit !== "s") out.steps.push(`With ${seconds} s in one ${o.unit.replace(/(day|week)s/, "$1")}, that is ${figure(five, 5)} / ${seconds} = ${figure(five / seconds)} s^{\u22121}.`);
    if (form === "2" && o.amount && o.amount > 0) {
      const second = times(k, 1 / o.amount);
      out.results.push({ name: "k", value: `${about(second.value, second.error)} M^{\u22121} ${unit}` });
      out.steps.push(`k = ${figure(five, 5)} / ${figure(o.amount)} M = ${figure(five / Number(o.amount.toPrecision(4)))} M^{\u22121} ${unit}, for a rate of \u2212d[A]/dt = k[A]^{2}.`);
    }
    const last = o.readings.at(-1)!;
    const [rest, size] = [Number(tEnd.toPrecision(5)), Number(b.value.toPrecision(5))];
    const model = form === "1" ? rest + size * Math.exp(-Number((five * last.x).toPrecision(5))) : rest + size / (1 + five * p6(last.x));
    out.steps.push(form === "1" ? `To check, at ${figure(last.x)}${u}: ${figure(rest, 5)} + ${signed(size, 5)} \u00d7 e^{\u2212${figure(Number((five * last.x).toPrecision(5)), 5)}} = ${from(model, rest, size)}. Measured: ${figure(last.y)}.` : `To check, at ${figure(last.x)}${u}: ${figure(rest, 5)} + ${signed(size, 5)} / (1 + ${figure(five, 5)} \u00d7 ${f6(last.x)}) = ${from(model, rest, size)}. Measured: ${figure(last.y)}.`);
    out.steps.push(usualDistance(f), RANGE);
    const lives = (t1 - t0) / half!;
    if (end === undefined && lives < (form === "1" ? 2 : 3)) out.cautions.push(`The reaction was followed for only ${figure(lives, 2)} half-li${lives < 1.05 && lives > 0.95 ? "fe" : "ves"}, so where it ends is a guess that the rate depends on. Follow it for longer, or type the end value if you know it.`);
    if (!Number.isFinite(k.range[1]) || k.range[0] <= 0) out.cautions.push("The points don't fix this rate. Its value here is only the best guess.");
    if (lives > 60) out.cautions.push("The reaction was over before the second reading. Measure more often at the start.");
  }
  out.results.push({ name: "R^{2}", value: squareOf(f.r2) });
  const off = score(f) - score(best[1]);
  if (off > 2) out.cautions.push(`${NAMES[best[0]]} fits these points ${off > clear ? "clearly better." : "a little better, but not clearly. Follow the reaction for longer to tell them apart."}`);
  if (f.dof < 3) out.cautions.push(`With ${n} points, the errors are only a rough guide, and the order can't be judged.`);
  strong(o, out);
  if (form === "1" && !out.cautions.length) out.steps.push("If other reactants are in large excess, this is a pseudo-first-order constant, which holds for their concentration only.");

  const k = form === "0" ? { ...f.scale[0], value: Math.abs(f.scale[0].value) } : f.v[0];
  const own = form === "2" && o.amount && o.amount > 0 ? times(k, 1 / o.amount) : null;
  const product = `~{kc}_{0} = ${about(k.value, k.error)} ${unit}, ${own ? `and thus a rate constant ~{k} = ${about(own.value, own.error)} M^{\u22121} ${unit} for an initial concentration ~{c}_{0} = ${figure(o.amount!)} M,` : "the product of the rate constant and the initial concentration,"}`;
  out.written = {
    result: `A ${word}-order fit of ${o.taken.words} against time gives ${form === "2" ? product : `~{k} = ${about(k.value, k.error)} ${unit}`}${half === undefined ? "" : ` and ${form === "2" ? "a first half-life" : "a half-life"} of ${figure(half, 3)}${u}`} (~{R}^{2} = ${squareOf(f.r2)}, ~{n} = ${n}).`,
    method: [{ text: `Rate constants were determined by fitting ${o.taken.words} against time with the equation for a ${word}-order reaction by unweighted least squares${form === "0" ? "" : end === undefined ? ", with the final value as a free parameter" : `, with a final value of ${figure(end)}`}. Uncertainties (\u00b1) are standard errors.` }],
  };
  const choices = ["0", "1", "2"].flatMap((key): Choice[] => {
    const g = fits[key];
    if (!g) return [];
    const [kv, h] = key === "0" ? [Math.abs(g.scale[0].value), halfway(g.scale[1].value, g.scale[0].value)] : [g.v[0].value, (key === "1" ? Math.LN2 : 1) / g.v[0].value];
    const gap = score(g) - score(best[1]);
    return [{ form: key, name: NAMES[key], cells: [figure(kv, 3), h === undefined ? "\u2014" : figure(h, 3), squareOf(g.r2)], verdict: key === best[0] ? "Fits best" : gap < 2 ? "Can't be told apart" : gap < clear ? "Fits a little less well" : "Clearly worse" }];
  });

  const answer: Answer = { ...base, curve: drawn(f, x), curveName: `${NAMES[form]} fit`, fitted: f.fit, report: out, found: [form === "0" ? f.scale[0] : f.v[0]], choices, heads: ["Order", `k, ${unit}`, `Half-life${o.unit && `,${u}`}`, "R^{2}"], form, caption: `${base.caption}, with a ${word}-order fit.` };
  if (!o.straight || form === "0") return answer;
  const size = f.scale[0].value;
  const turn = (t: number, v: number): [number, number] => {
    const share = (v - tEnd) / size;
    return [t, share > 0 ? (form === "1" ? ln(share) : 1 / share) : NaN];
  };
  const points = o.readings.map((r) => placed(r, turn(r.x, r.y)[1], form === "1" ? 1 / (r.y - tEnd) : size / (r.y - tEnd) ** 2));
  const sub = end === 0 ? ["y", "y_{0}"] : ["(y \u2212 y_{\u221e})", "(y_{0} \u2212 y_{\u221e})"];
  return {
    ...answer,
    points: points.filter((r) => Number.isFinite(r.y)),
    left: points.filter((r) => !Number.isFinite(r.y)).map((r) => r.name),
    curve: drawn(f, x, turn),
    yLabel: form === "1" ? `ln[${sub[0]}/${sub[1]}]` : `${sub[1]}/${sub[0]}`,
    high: true,
    caption: `${form === "1" ? "First" : "Second"}-order kinetic plot of [sample] in [solvent], from ${o.taken.words}${end === undefined ? ", with the final value from the fit" : ""}. The line is the fit.`,
  };
}

/* ---------- binding ---------- */

/** The share of the partner that is bound, when `x` was added to `h` of it. */
const bound = (x: number, k: number, h: number): number => {
  if (!(h > 0)) return x / (k + x);
  const s = h + x + k;
  // written so that nothing is lost when one amount is far larger than the others
  return (2 * x) / (s + Math.sqrt(Math.max(0, s * s - 4 * h * x)));
};

/** The same where the curve can be steeper or less steep, by `m`. What stays free is found by halving the range it lies in. */
const boundBy = (x: number, k: number, h: number, m: number): number => {
  const share = (c: number) => (c > 0 ? 1 / (1 + (k / c) ** m) : 0);
  let [lo, hi] = [0, x];
  if (h > 0) for (let i = 0; i < 40; i++) {
    const c = (lo + hi) / 2;
    if (c + h * share(c) > x) hi = c;
    else lo = c;
  }
  return share(hi);
};

function bind(o: Asked, base: Answer): Answer | string {
  const [x, y] = [o.readings.map((r) => r.x), o.readings.map((r) => r.y)];
  if (x.some((v) => v < 0)) return "An amount can't be below zero. Check the numbers in the table.";
  const n = x.length;
  const h = o.amount && o.amount > 0 ? o.amount : 0;
  const r = reach(x);
  const sought = { from: 1 / r.to, to: 1 / r.from, log: true };
  const f = fitCurve(x, y, { sought: [sought], shapes: (q, [k]) => [q.map((v) => bound(v, k, h)), q.map(() => 1)] });
  if (!f) return few(n, 4);
  const [k, change, start] = [f.v[0], f.scale[0], f.scale[1]];
  const most = Math.max(...x);
  const full = bound(most, k.value, h);
  const out = empty();
  const u = o.unit && ` ${o.unit}`;
  const molar = isMolar(o.unit);
  out.results.push({ name: "K_{d}", value: `${about(k.value, k.error)}${u}`, note: between(k.range) });
  if (molar) out.results.push({ name: "K_{a}", value: `${figure(1 / (k.value * SCALE[o.unit]), 3)} M^{\u22121}`, note: `log K_{a} = ${(-Math.log10(k.value * SCALE[o.unit])).toFixed(2)}` });
  out.results.push({ name: "Bound at the last point", value: `${(100 * full).toFixed(0)}%` });
  out.steps.push(
    h
      ? `One to one binding: y = y_{0} + \u0394\u03b8, where y is ${o.taken.words}, x the ${inWords(o)} that was added and h = ${figure(h)}${u} that of the partner. The share that is bound is \u03b8 = [s \u2212 (s^{2} \u2212 4hx)^{(1/2)}]/2h, with s = h + x + K_{d}. This allows for what binding removes from the solution.`
      : `One to one binding: y = y_{0} + \u0394\u03b8 with \u03b8 = x/(K_{d} + x), where y is ${o.taken.words} and x the ${inWords(o)} that was added. This takes the free concentration to be the one added, which holds if the partner is far more dilute than K_{d}.`,
    `Best fit: K_{d} = ${about(k.value, k.error)}${u}, from y_{0} = ${pm(start.value, start.error)} with a change of \u0394 = ${pm(change.value, change.error)} when all of it is bound.`,
  );
  const [k5, x6, y5, d5] = [Number(k.value.toPrecision(5)), p6(most), Number(start.value.toPrecision(5)), Number(change.value.toPrecision(5))];
  const last = o.readings.at(-1)!;
  if (!h) {
    const t5 = Number((x6 / (k5 + x6)).toPrecision(5));
    out.steps.push(`To check, at ${figure(most)}${u}: \u03b8 = ${f6(x6)} / (${figure(k5, 5)} + ${f6(x6)}) = ${figure(t5, 5)}, so y = ${figure(y5, 5)} ${d5 < 0 ? "\u2212" : "+"} ${figure(Math.abs(d5), 5)} \u00d7 ${figure(t5, 5)} = ${from(y5 + d5 * t5, y5, d5)}. Measured: ${figure(last.y)}.`);
  } else {
    const s = p6(h + most + k5);
    const t5 = Number(bound(most, s - h - most, h).toPrecision(5));
    out.steps.push(`To check, at ${figure(most)}${u}: s = ${f6(s)}${u} and \u03b8 = ${figure(t5, 5)}, so y = ${figure(y5, 5)} ${d5 < 0 ? "\u2212" : "+"} ${figure(Math.abs(d5), 5)} \u00d7 ${figure(t5, 5)} = ${from(y5 + d5 * t5, y5, d5)}. Measured: ${figure(last.y)}.`);
  }
  if (molar) out.steps.push(`K_{a} = 1/K_{d} = 1 / ${figure(Number((k.value * SCALE[o.unit]).toPrecision(5)), 5)} = ${figure(1 / Number((k.value * SCALE[o.unit]).toPrecision(5)))} M^{\u22121}.`);
  out.steps.push(usualDistance(f), RANGE, "This holds if nothing else binds and adding the partner doesn't dilute the sample. Correct for dilution first.");
  if (!h) out.cautions.push("Type the concentration of the partner that stays the same, if you know it. Without it, K_{d} comes out too large when that isn't far below K_{d}.");
  if (atEnd(sought, k.value) || !Number.isFinite(k.range[1]) || k.range[0] <= 0) out.cautions.push(k.range[0] <= 0 && Number.isFinite(k.range[1]) ? "Binding is too strong for these concentrations: only an upper limit for K_{d} can be given. Use a more dilute sample." : "The points don't fix K_{d}, because they are nearly on a straight line. Go to higher concentrations.");
  else if (full < 0.6) out.cautions.push(`Only ${(100 * full).toFixed(0)}% is bound at the last point, so K_{d} and the full change are hard to tell apart. Go to higher concentrations, to 80% or more.`);
  if (h > 10 * k.value) out.cautions.push("The partner is more than ten times as concentrated as K_{d}, so nearly everything added is bound. That shows how many bind, but K_{d} only poorly.");
  // the same curve, but steeper or less steep
  const other = steeper(x, y, f, (m) => ({ sought: [sought], shapes: (q, [c]) => [q.map((v) => boundBy(v, c, h, m)), q.map(() => 1)] }));
  if (other) out.cautions.push(`One-to-one binding misses the points by more than chance would explain (p = ${figure(other.p, 2)}). They rise ${other.m > 1 ? `more steeply, as when several bind together${h ? "" : " or the partner is not dilute enough"}` : "less steeply, as when there are places of different strength"}. K_{d} then means little.`);
  if (f.dof < 3) out.cautions.push(`With ${n} points, the errors are only a rough guide.`);
  strong(o, out);
  out.sources.push(CITE.thordarson);
  out.written = {
    result: `Binding, from ${o.taken.words}: ~{K}_{d} = ${about(k.value, k.error)}${u} (~{n} = ${n}, ${(100 * full).toFixed(0)}% bound at the highest concentration).`,
    method: [{ text: `Dissociation constants were determined by fitting ${o.taken.words} against the added concentration with the equation for 1:1 binding by unweighted least squares${h ? `, with ${figure(h)}${u} of the binding partner in solution and the free concentration corrected for the bound fraction` : ", with the free concentration taken as equal to the added one"}. Uncertainties (\u00b1) are standard errors.`, cites: [CITE.thordarson] }],
  };
  return { ...base, curve: drawn(f, x), curveName: "Fit, 1:1 binding", fitted: f.fit, report: out, found: [k, change, start], caption: `${base.caption}. The line is a fit for 1:1 binding, with ~{K}_{d} = ${figure(k.value, 3)}${u}.` };
}

/* ---------- pKa ---------- */

function pka(o: Asked, base: Answer): Answer | string {
  const [x, y] = [o.readings.map((r) => r.x), o.readings.map((r) => r.y)];
  const n = x.length;
  const sought = { from: Math.min(...x) - 2, to: Math.max(...x) + 2 };
  const share = (ph: number, k: number) => 1 / (1 + 10 ** (k - ph));
  const f = fitCurve(x, y, { sought: [sought], shapes: (q, [k]) => [q.map((v) => 1 - share(v, k)), q.map((v) => share(v, k))] });
  if (!f) return few(n, 4);
  const [k, acid, basic] = [f.v[0], f.scale[0], f.scale[1]];
  const out = empty();
  out.results.push({ name: "pK_{a}", value: withError(k.value, k.error), note: between(k.range) }, { name: "Acid form", value: pm(acid.value, acid.error) }, { name: "Basic form", value: pm(basic.value, basic.error) });
  const last = o.readings.find((r) => r.x >= k.value) ?? o.readings.at(-1)!;
  const [k4, s5] = [Number(k.value.toFixed(4)), Number(share(last.x, Number(k.value.toFixed(4))).toPrecision(5))];
  const [a5, b5] = [Number(acid.value.toPrecision(5)), Number(basic.value.toPrecision(5))];
  out.steps.push(
    `Each pH has a share \u03b1 = 1/(1 + 10^{(pKa \u2212 pH)}) of the basic form (Henderson and Hasselbalch's equation), so y = (1 \u2212 \u03b1)y_{acid} + \u03b1y_{basic}, where y is ${o.taken.words}.`,
    `Best fit: pK_{a} = ${withError(k.value, k.error)}, with y_{acid} = ${pm(acid.value, acid.error)} and y_{basic} = ${pm(basic.value, basic.error)}. All three are fitted together.`,
    `To check, at pH ${figure(last.x)}: \u03b1 = 1 / (1 + 10^{(${figure(k4, 6)} \u2212 ${signed(last.x, 5)})}) = ${figure(s5, 5)}, so y = (1 \u2212 ${figure(s5, 5)}) \u00d7 ${figure(a5, 5)} + ${figure(s5, 5)} \u00d7 ${figure(b5, 5)} = ${from((1 - s5) * a5 + s5 * b5, a5, b5)}. Measured: ${figure(last.y)}.`,
    usualDistance(f), RANGE,
  );
  const [lo, hi] = [share(Math.min(...x), k.value), share(Math.max(...x), k.value)];
  if (lo > 0.1 || hi < 0.9) out.cautions.push(`The readings go from ${(100 * lo).toFixed(0)}% to ${(100 * hi).toFixed(0)}% of the basic form, so the ${lo > 0.1 && hi < 0.9 ? "two ends are" : lo > 0.1 ? "acid end is" : "basic end is"} only guessed. Measure from two pH units below the pK_{a} to two above it.`);
  if (!Number.isFinite(k.range[0]) || !Number.isFinite(k.range[1])) out.cautions.push("The points don't fix the pK_{a}. Its value here is only the best guess.");
  const near = x.filter((v) => Math.abs(v - k.value) < 1).length;
  if (near < 3) out.cautions.push(`Only ${near} reading${near === 1 ? " lies" : "s lie"} within one pH unit of the pK_{a}, where the curve is steepest. Measure more there.`);
  const other = steeper(x, y, f, (m) => ({ sought: [sought], shapes: (q, [c]) => [q.map((v) => 1 - share(m * v, m * c)), q.map((v) => share(m * v, m * c))] }));
  if (other) out.cautions.push(`One proton misses the points by more than chance would explain (p = ${figure(other.p, 2)}). They change ${other.m > 1 ? "more steeply" : "over a wider range of pH, as when two protons come off one after the other"}. The pK_{a} then means little. Fit a part of the range with one step in it.`);
  // with few readings, two steps look like a wide one, and no curve of this kind is better
  const off = f.sd / (Math.max(...y) - Math.min(...y));
  if (!other && off > 0.05) out.cautions.push(`The readings typically lie ${figure(100 * off, 2)}% of the whole change away from this curve. Either they scatter that much, or more than one proton comes off in this range. Measure every half pH unit to see which.`);
  if (f.dof < 3) out.cautions.push(`With ${n} points, the errors are only a rough guide.`);
  strong(o, out);
  out.written = {
    result: `p~{K}_{a} = ${withError(k.value, k.error)}, from ${o.taken.words} at ${n} pH values between ${figure(Math.min(...x), 3)} and ${figure(Math.max(...x), 3)}.`,
    method: [{ text: `The p~{K}_{a} was determined by fitting ${o.taken.words} against pH with the Henderson\u2013Hasselbalch equation for one proton by unweighted least squares, with the values of the acid and base forms as free parameters. It is an apparent p~{K}_{a}, valid for the ionic strength and temperature of these solutions.` }],
  };
  return { ...base, curve: drawn(f, x), curveName: "Fit, one proton", fitted: f.fit, report: out, found: [k, acid, basic], caption: `${base.caption}. The line is a fit with the Henderson\u2013Hasselbalch equation, with p~{K}_{a} = ${k.value.toFixed(2)}.` };
}

/* ---------- activation energy ---------- */

const GAS = 8.314463; // J/(mol K), CODATA 2018

function arrhenius(o: Asked, base: Answer): Answer | string {
  if (o.unit !== "K" && o.unit !== "\u00b0C") return "An activation energy needs the temperatures in \u00b0C or in K. Choose their unit.";
  const kelvin = o.readings.map((r) => (o.unit === "K" ? r.x : r.x + 273.15));
  if (kelvin.some((v) => v <= 0)) return "These temperatures are below absolute zero. Check their unit.";
  if (o.readings.some((r) => !(r.y > 0))) return "An activation energy needs rate constants above zero at each temperature.";
  const [x, y] = [kelvin.map((v) => 1000 / v), o.readings.map((r) => ln(r.y))];
  const n = x.length;
  const f = lineThrough(x, y);
  if (!f) return few(n, 3);
  const energy = times(f.scale[0], -GAS);
  energy.range = [energy.range[1], energy.range[0]];
  energy.error = Math.abs(energy.error);
  const out = empty();
  const cut = f.scale[1];
  out.results.push({ name: "Activation energy", value: `${pm(energy.value, energy.error)} kJ mol^{\u22121}`, note: `95%: ${figure(energy.range[0], 3)} to ${figure(energy.range[1], 3)}` }, { name: "ln A", value: withError(cut.value, cut.error), note: `A = ${figure(Math.exp(cut.value), 2)}, in the unit of k` }, { name: "R^{2}", value: squareOf(f.r2) });
  const slope = Number(f.scale[0].value.toPrecision(5));
  out.steps.push(
    `Arrhenius' equation is k = A e^{\u2212Ea/RT}, so ln k = ln A \u2212 E_{a}/RT is a straight line against 1/T.${o.taken.words === "k" ? "" : ` Here k is ${o.taken.words}.`}`,
    o.unit === "K" ? "The temperatures are in kelvin already." : `Temperatures are turned into kelvin: ${figure(o.readings[0].x, 6)} + 273.15 = ${figure(kelvin[0], 6)} K for the first, so 1000/T = 1000 / ${figure(kelvin[0], 6)} = ${figure(1000 / p6(kelvin[0]), 5)} K^{\u22121}.`,
    `A straight line through ${n} points gives ln k = ${figure(cut.value, 5)} ${slope < 0 ? "\u2212" : "+"} ${figure(Math.abs(slope), 5)} \u00d7 (1000/T).`,
    `E_{a} = \u2212slope \u00d7 R = ${slope < 0 ? "" : "\u2212"}${figure(Math.abs(slope), 5)} \u00d7 ${GAS} = ${figure(-slope * GAS)} kJ mol^{\u22121}, as the slope is for 1000/T and R is in J mol^{\u22121} K^{\u22121}.`,
    usualDistance(f),
  );
  if (energy.value < 0) out.cautions.push("The rate falls as it gets warmer, so the activation energy is negative. Check that the values are rate constants and not lifetimes.");
  if (Math.max(...kelvin) - Math.min(...kelvin) < 20) out.cautions.push(`The temperatures span only ${figure(Math.max(...kelvin) - Math.min(...kelvin), 3)} degrees. An error of one degree then matters a lot. Spread them over 30 or more.`);
  if (f.dof < 3) out.cautions.push(`With ${n} points, the errors are only a rough guide.`);
  const bent = bend(x, y, f);
  if (bent) out.cautions.push(`The points bend away from a straight line, more than chance would explain (p = ${figure(bent.p, 2)}). The way the reaction goes may change with temperature.`);
  out.written = {
    result: `Activation energy of ${pm(energy.value, energy.error)} kJ mol^{\u22121}, from ${n} temperatures between ${figure(Math.min(...o.readings.map((r) => r.x)), 4)} and ${figure(Math.max(...o.readings.map((r) => r.x)), 4)} ${o.unit}.`,
    method: [{ text: "Activation energies were determined from a linear fit of ln ~{k} against 1/~{T} by unweighted least squares (Arrhenius equation). Uncertainties (\u00b1) are standard errors." }],
  };
  return {
    ...base,
    points: o.readings.map((r, i) => placed(r, y[i], 1 / r.y, x[i])),
    curve: drawn(f, x),
    curveName: "Straight line",
    xLabel: "1000/T (K^{\u22121})",
    yLabel: "ln k",
    high: true,
    fitted: f.fit.map(Math.exp),
    report: out,
    found: [energy, cut],
    caption: `Arrhenius plot of [sample] in [solvent], from ${o.taken.words}. The line is a fit with an activation energy of ${figure(energy.value, 3)} kJ mol^{\u22121}.`,
  };
}

/* ---------- where a value crosses zero ---------- */

/** The place where values change their sign, such as the pH at which particles have no zeta potential. */
function crossing(o: Asked, base: Answer): Answer | string {
  const g = repeats(o.readings);
  const iep = o.taken.zeta === true && o.what === "ph";
  const s = symbolOf(o);
  const [unit, w] = [o.unit && ` ${o.unit}`, o.taken.words];
  const many = areMany(w);
  const [is, cross] = many ? ["are", "cross"] : ["is", "crosses"];
  const found: (Fitted & { from: (typeof g)[0]; to: (typeof g)[0] })[] = [];
  for (let i = 1; i < g.length; i++) {
    const [p, q] = [g[i - 1], g[i]];
    // a value of zero is where the line before it ends, and counts once
    if (!(p.y * q.y < 0 || (q.y === 0 && p.y !== 0) || (i === 1 && p.y === 0))) continue;
    const rise = q.y - p.y;
    const at = p.x - (p.y * (q.x - p.x)) / rise;
    const errors = [p, q].map((v) => v.sd / Math.sqrt(v.n));
    const error = ((q.x - p.x) / rise ** 2) * Math.hypot(q.y * errors[0], p.y * errors[1]);
    found.push({ value: at, error, range: [at - 2 * error, at + 2 * error], from: p, to: q });
  }
  if (!found.length) return `${atStart(w)} ${many ? "don\u2019t change their" : "doesn\u2019t change its"} sign, so there is no place where ${many ? "they" : "it"} ${cross} zero. Measure further ${iep && g.every((v) => v.y < 0) ? "down in pH" : iep ? "up in pH" : "out"}.`;
  const out = empty();
  const name = iep ? "Isoelectric point" : "Crosses zero at";
  const said = (v: Fitted) => `${iep ? "pH " : ""}${v.error > 0 ? pm(v.value, v.error) : iep ? v.value.toFixed(1) : figure(v.value, 3)}${unit}`;
  for (const v of found) out.results.push({ name, value: said(v), note: `between ${figure(v.from.x)} and ${figure(v.to.x)}${unit}` });
  out.steps.push(iep ? "At the isoelectric point the zeta potential is zero, and particles don\u2019t move in an electric field." : `This is where a straight line between two neighbouring points crosses zero, where y is ${w}.`);
  for (const v of found) {
    const [p, q] = [v.from, v.to];
    out.steps.push(`${atStart(w)} ${is}${p.n > 1 || q.n > 1 ? " on average" : ""} ${figure(p.y, 3)} at ${s} ${figure(p.x)}${unit} and ${figure(q.y, 3)} at ${s} ${figure(q.x)}${unit}. A straight line between them crosses zero at ${s} = ${figure(p.x)} + ${figure(q.x - p.x)} \u00d7 ${figure(Math.abs(p.y), 3)} / (${figure(Math.abs(p.y), 3)} + ${figure(Math.abs(q.y), 3)}) = ${figure(v.value, 3)}${unit}.`);
  }
  if (found.some((v) => v.error > 0)) out.steps.push("Its standard error comes from the scatter of the repeats on both sides.");
  if (iep) out.steps.push("Ions other than H^{+} and OH^{\u2212} that stick to the surface move the isoelectric point. Only without them is it also the pH at which the surface has no charge.");
  const wide = found.filter((v) => iep && v.to.x - v.from.x > 1.5);
  if (wide.length) out.cautions.push(`The points on both sides are ${figure(wide[0].to.x - wide[0].from.x)} pH units apart, and the curve between them needn\u2019t be straight. Measure once or twice more in between.`);
  if (found.length > 1) out.cautions.push(`${atStart(w)} ${cross} zero ${found.length} times. ${iep ? "Particles near the isoelectric point clump, which makes values there scatter. Measure those again." : "Check the points in between."}`);
  if (iep) out.sources.push(CITE.delgado);
  out.written = {
    result: `${iep ? "Isoelectric point" : `${atStart(w)} ${cross} zero`} at ${list(found.map(said))} (~{n} = ${o.readings.length}).`,
    method: [{ text: `${iep ? "Isoelectric points are the pH at which the zeta potential is zero, found" : `The zero crossing of ${w} was found`} by linear interpolation between the neighbouring points on both sides.`, ...(iep && { cites: [CITE.delgado] }) }],
  };
  return {
    ...base,
    high: true,
    curve: { x: Float64Array.from(g, (v) => v.x), y: Float64Array.from(g, (v) => v.y) },
    curveName: "Lines between the points",
    report: out,
    found: found.map(({ value, error, range }) => ({ value, error, range })),
    caption: `${base.caption}. Lines join neighbouring points, and cross zero at ${list(found.map(said))}.`,
  };
}

/** How far a reading lies from its fit. Two numbers that agree to 12 figures don't differ: what is left is how a computer rounds. */
export const leftBy = (y: number, fit: number): number => (Math.abs(y - fit) < 1e-12 * Math.max(Math.abs(y), Math.abs(fit)) ? 0 : y - fit);

/** Repeats of the same condition as their mean, with the standard deviation where there are several. */
export function repeats(points: Reading[]): (Reading & { sd: number; n: number })[] {
  const groups = new Map<string, Reading[]>();
  for (const p of points) groups.set(`${p.x} ${p.of ?? ""}`, [...(groups.get(`${p.x} ${p.of ?? ""}`) ?? []), p]);
  return [...groups.values()].map((list) => {
    const mean = list.reduce((s, p) => s + p.y, 0) / list.length;
    const sd = list.length > 1 ? Math.sqrt(list.reduce((s, p) => s + (p.y - mean) ** 2, 0) / (list.length - 1)) : 0;
    return { ...list[0], y: mean, sd, n: list.length, name: list.map((p) => p.name).join(", ") };
  });
}

/** Readings as the points of a trace: each with the error that a table gives for it, or, where repeats are merged, their mean with its standard deviation. */
export function pointsOf(readings: Reading[], merge: boolean): Pick<Spectrum, "x" | "y" | "errors" | "given" | "called"> {
  const all = merge ? repeats(readings) : readings.map((q) => ({ ...q, sd: 0, n: 1 }));
  const errors = Float64Array.from(all, (q) => (q.n > 1 ? q.sd : (q.error ?? NaN)));
  const [is, ...others] = new Set<GivenError | "given">(all.flatMap((q) => (q.n > 1 ? ["sd"] : q.error === undefined ? [] : [q.given ?? "given"])));
  return { x: Float64Array.from(all, (q) => q.x), y: Float64Array.from(all, (q) => q.y), ...(errors.some(Number.isFinite) && { errors }), ...(is && is !== "given" && !others.length && { given: is }), called: all.map((q) => q.name) };
}
