import { numbersIn, readFormula, straight, symbol, work, writeFormula, type Formula } from "./expression";
import { italicNote, italics } from "./ink";
import { list } from "./labels";
import { fitOwn, type OwnFit, type Weigh } from "./ownfit";
import { unitsIn, unitText } from "./ownsizes";
import { CITE } from "./sources";
import { between, pm, RANGE } from "./valued";
import { figure, type Report } from "./working";

/* The fit of a typed formula in words: what was understood, what came out and how. */

/** An axis: "the time" in "ns". */
export interface Side {
  words: string;
  unit: string;
}

/** What the user said about a formula, as it stands in the boxes. */
export interface Typed {
  formula: string;
  /** The name that stands for the horizontal axis, where that isn't x. */
  variable: string;
  start: Record<string, string>;
  held: string[];
  /** Units that the user gave the values. */
  units: Record<string, string>;
  /** Empty for what is usual for such readings. */
  weigh: Weigh | "";
  /** What came out for a sample like this one, to start from and to give the same names to the same parts. */
  near: Record<string, number>;
}
export const untyped = (): Typed => ({ formula: "", variable: "", start: {}, held: [], units: {}, weigh: "", near: {} });

/** The same from saved work, without anything that doesn't belong there. */
export function typedFrom<T extends Typed>(o: T): T {
  const only = <V>(of: Record<string, unknown>, fits: (v: unknown) => v is V): Record<string, V> => Object.fromEntries(Object.entries(of).filter((e): e is [string, V] => fits(e[1])));
  const text = (v: unknown): v is string => typeof v === "string";
  return { ...o, start: only(o.start, text), units: only(o.units, text), near: only(o.near, (v): v is number => typeof v === "number"), held: o.held.filter(text), weigh: ["even", "share", "counts"].includes(o.weigh) ? o.weigh : "" };
}

/** A symbol without what tells one of its values from another: "C" for "C_{0}", "Cmax" and "\u0394C". */
const letter = (s: string): string => s.replace(/_(?:\{[^{}]*\}|[\p{L}\d]+)|[{}()]/gu, "").replace(/(?<=[\p{L}\]])(?:\d+|\u221e|max|min|ref|tot|eq|[eiot])$/u, "").replace(/^\u0394/, "");

/** Titles in which nothing is a unit: "ln(k)", "1/T", "dA/dt" and "C/C0", but not "m/mg" or "V/V". */
function unitless(title: string): boolean {
  if (/^\W*(?:ln|log|lg|exp)(?:_?\{?10\}?)?\s?\((?:[^()]|\([^()]*\))*\)$/i.test(title)) return true;
  const [over, under, more] = title.split("/").map((v) => v.trim());
  if (!over || !under || more !== undefined || /\s|\S\((?![0t]\))/.test(under)) return false;
  return /^\d+$/.test(over) || /^d\S{1,3} d\p{L}/u.test(`${over} ${under}`) || (over !== under && letter(over) === letter(under));
}

/** How the page speaks of a horizontal axis that nobody has named. */
export const UNNAMED = "what was changed";
/** "Wavelength (nm)" as "the wavelength" and "nm". */
export function sideOf(title: string): Side {
  const t = title.trim();
  // in "1/T (K^{-1})" and "Uptake at p/p_{0} = 0.95 (mmol/g)" the unit stands in brackets and not behind the stroke
  const behind = /^(.*?\S)\s*\(((?:[^()]|\([^()]*\))*)\)$/.exec(t);
  const m = unitless(t) ? null : behind && (unitless(behind[1]) || behind[1].includes("p/p_{0} = ")) ? behind : /^(.*?)\s*(?:\(((?:[^()]|\([^()]*\))*)\)|\/\s*([^/\s][^/]*)|\[([^\]]*)\])$/.exec(t);
  const name = m?.[1] || t;
  const unit = (m?.[1] ? (m[2] ?? m[3] ?? m[4] ?? "") : "").trim().replaceAll("^{-1}", "^{\u22121}");
  const bare = name.replace(/[_^]\{([^{}]*)\}/g, "$1");
  // a name in small letters, but not a symbol such as pH, T or CD
  const small = /^[A-Z][a-z]/.test(name) && !/^Z[- ]|^Raman/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name;
  return { words: bare.length < 4 || unitless(name) || /^the /i.test(name) ? name : `the ${small}`, unit };
}

/** Such words at the start of a sentence. A symbol stays as it is, because K isn't k. */
export const atStart = (words: string): string => words.replace(/^the /, "The ");
/** Do they mean several things, as "the values" do? "The volume of all pores" is one. */
export const areMany = (words: string): boolean => /(?<![isu]|\b(?:ab|ga|bia|len))s$/i.test(words.split(/,| (?:of|at|from|in|within|under|above|below|less|divided|per) /)[0]);

/** Letters that usually stand for an axis, by its unit or by what it is. */
const USUAL: [RegExp, string[]][] = [
  [/^(?:the )?(?:delay )?time|^[nm\u03bc]?s$|^min$|^h$/, ["t", "time"]],
  [/temperature|^K$|\u00b0C/, ["T", "temp"]],
  [/concentration|^[mn\u03bcp]?M$/, ["c", "C", "conc", "Q", "S", "L"]],
  [/^pH/, ["pH"]],
  [/pressure/, ["p", "P"]],
  [/wavelength/, ["lambda", "\u03bb"]],
  [/energy/, ["E", "hv", "h\u03bd"]],
  [/potential|voltage/, ["V", "E", "U"]],
];

/** What a typed formula says, or what is wrong with it. */
export interface Understood {
  formula: Formula;
  variable: string;
  names: string[];
}
export interface Unsure {
  problem: string;
  /** Names of which one has to stand for the horizontal axis. */
  ask?: string[];
}

export function understand(o: Pick<Typed, "formula" | "variable">, x: Side): Understood | Unsure {
  const f = readFormula(o.formula);
  if (typeof f === "string") return { problem: f };
  const { names } = f;
  const guess = USUAL.filter(([of]) => of.test(x.words) || of.test(x.unit)).flatMap(([, l]) => l);
  const variable = [o.variable, f.of, "x", "X", ...guess].find((v) => v && names.includes(v));
  if (!names.length) return { problem: "There is no x in this formula." };
  if (!variable) return { problem: `There is no x in this formula. Which name stands for ${x.words}?`, ask: names };
  if (names.length < 2) return { problem: `There is nothing to find in this formula, only ${symbol(variable)}. Put in names for the values, as in y = a*${variable} + b.` };
  if (names.length > 13) return { problem: "This formula has more than 12 values, which is too many to fit." };
  return { formula: f, variable, names: names.filter((n) => n !== variable) };
}

const number = (v: string | undefined): number | undefined => {
  const s = (v ?? "").trim().replace(",", ".").replace("\u2212", "-");
  return s === "" || !Number.isFinite(Number(s)) ? undefined : Number(s);
};
/** What was typed for some of the names. */
const numbers = (names: string[], of: Record<string, string>) => Object.fromEntries(names.flatMap((n) => { const v = number(of[n]); return v === undefined ? [] : [[n, v]]; }));

export interface Owned extends Understood {
  fit: OwnFit;
  held: Record<string, number>;
  start: Record<string, number>;
}

/** Fit it. `trace` says that the readings are those of a curve and not samples of their own. */
export function fitTyped(o: Typed, u: Understood, x: Float64Array, y: Float64Array, trace: boolean, usual: Weigh = "even"): Owned | string {
  const typed = numbers(u.names, o.start);
  const held = Object.fromEntries(Object.entries(typed).filter(([k]) => o.held.includes(k)));
  const start = Object.fromEntries(Object.entries(typed).filter(([k]) => !o.held.includes(k)));
  if (u.names.every((n) => n in held)) return "All of the values are held, so there is nothing to fit.";
  const fit = fitOwn({ x, y, body: u.formula.body, variable: u.variable, names: u.names, start, held, near: Object.keys(o.near).length ? o.near : undefined, weigh: o.weigh || usual, trace });
  return typeof fit === "string" ? fit : { ...u, fit, held, start };
}

/** The unit of each value: what was typed, or what the formula leaves no choice about. */
export function unitsFor(u: Understood, typed: Record<string, string>, x: Side, y: Side): Record<string, string> {
  const known = unitsIn(u.formula.body, u.variable, u.names);
  return Object.fromEntries(u.names.map((n) => [n, typed[n]?.trim() ? raised(typed[n].trim()) : known.has(n) ? unitText(known.get(n)!, x.unit, y.unit) : ""]));
}
/** "kJ mol-1" and "cm^2" as people type them. */
const raised = (s: string) => s.replace(/\^\(?([-\u2212]?\d+)\)?|(?<=[A-Za-z\u03bc\u03a9])([-\u2212]\d)(?!\d)/g, (_, a?: string, b?: string) => `^{${(a ?? b)!.replace("-", "\u2212")}}`);

/** The whole formula as it stands in a paper: "y = a e^{\u2212x/t} + c". */
export const formulaText = (u: Understood): string => `${symbol(u.formula.left)} = ${writeFormula(u.formula.body)}`;

/** One value with its unit: "3.42 \u00b1 0.05 ns". */
function valueText(r: Owned, name: string, unit: string): string {
  const f = r.fit.found[name];
  return `${f ? pm(f.value, f.error) : figure(r.held[name], 6)}${unit && ` ${unit}`}`;
}

/** All values in one line, for a caption. */
export function valuesText(r: Owned, units: Record<string, string>, most = 5): string {
  if (r.names.length > most) return "";
  return list(r.names.map((n) => `${italics(symbol(n))} = ${valueText(r, n, units[n])}`));
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** A sentence, whose full stop can already stand in "a.u.". */
const ended = (t: string) => `${t}${t.endsWith(".") ? "" : "."}`;
const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export interface Told {
  x: Side;
  y: Side;
  units: Record<string, string>;
  weigh: Weigh;
  /** "readings" or "points". */
  of: string;
  /** What else has to be said about the readings before the fit. */
  before?: string[];
}

export function ownReport(r: Owned, o: Told): Report {
  const { fit, names, variable, formula } = r;
  const out: Report = { results: [], steps: [], cautions: [], sources: [CITE.marquardt], written: { result: "", method: [] } };
  const sym = symbol;
  const text = formulaText(r);
  const left = sym(formula.left);
  const n = fit.x.length;
  const xu = o.x.unit && ` ${o.x.unit}`;
  const free = fit.names;
  const heldNames = names.filter((k) => k in r.held);

  for (const k of names) {
    const f = fit.found[k];
    out.results.push({ name: sym(k), value: valueText(r, k, o.units[k]), note: f ? between(f.range) : "held" });
  }
  out.results.push({ name: "R^{2}", value: figure(Math.min(fit.r2, fit.r2 < 1 ? 0.99999 : 1), fit.r2 > 0.999 ? 5 : 4) });

  /* working */
  out.steps.push(...(o.before ?? []));
  const plain = (side: Side) => `${side.words}${side.unit && ` in ${side.unit}`}`;
  out.steps.push(ended(`The formula is ${text}, where ${sym(variable)} is ${plain(o.x)} and ${left} is ${plain(o.y)}`));
  const share = { even: "", share: ", each divided by the value of the formula there. That gives all of them the same uncertainty in percent", counts: ", each divided by the root of the value of the formula there, because counts scatter by the root of their number" }[o.weigh];
  out.steps.push(`It is fitted to ${n} ${o.of} from ${figure(fit.x[0])} to ${figure(fit.x[n - 1])}${xu}. Least squares finds the values that make the sum of the squared differences between ${o.of} and formula as small as it can be${share}.`);
  const worth = (k: string, name = sym(k)) => `${name} = ${valueText(r, k, o.units[k])}`;
  const kept = list(heldNames.map((k) => worth(k)));
  if (kept) out.steps.push(ended(`Held, and not fitted: ${kept}`));
  const lines = straight(formula.body, free);
  const begun = Object.entries(r.start).map(([k, v]) => `${sym(k)} = ${figure(v)}`);
  if (lines.length === free.length) out.steps.push(`The formula is a straight line in ${free.length > 1 ? "each of these values" : "this value"}, so there is only one best fit, and it doesn\u2019t depend on where the search starts.`);
  else if (begun.length) out.steps.push(`The search started from ${list(begun)}, as typed${begun.length < free.length ? ", and from many values for the rest" : ""}.`);
  else out.steps.push(`No start values were typed. ${fit.tried} sets of them were tried, the best were followed down, and ${fit.agreed === fit.followed ? `all of the last ${fit.followed}` : `${fit.agreed} of the last ${fit.followed}`} ended at the values given here.`);
  out.steps.push(ended(`Best fit: ${list(free.map((k) => worth(k)))}`));
  out.steps.push(checkSum(r, o));
  const m = n - fit.dof;
  if (fit.dof > 0) {
    const sum = Number(fit.sum.toPrecision(6));
    const said = { even: `The usual distance of a ${o.of.slice(0, -1)} from the curve is`, share: `The usual distance of a ${o.of.slice(0, -1)} from the curve, as a share of its value, is`, counts: `The usual distance of a ${o.of.slice(0, -1)} from the curve, in units of the root of its value, is` }[o.weigh];
    out.steps.push(`${said} s = (\u03a3d^{2}/(n \u2212 ${m}))^{(1/2)} = (${figure(sum, 6)} / ${fit.dof})^{(1/2)} = ${figure(Math.sqrt(sum / fit.dof))}.${o.weigh === "counts" ? " Pure counting gives 1." : ""}`);
    const wide = fit.wider > 1.02 ? `, and are widened by \u221a((1 + r)/(1 \u2212 r)) for the likeness r = ${fit.alike.toFixed(2)} between neighbouring residuals` : "";
    out.steps.push(`Error bars are one standard error. They come from how fast the misfit grows when a value is changed${wide}. ${fit.exact ? RANGE : "For the range in which the truth lies 95 times in 100 they are multiplied by Student\u2019s t."}`);
  }
  if (fit.pair && Math.abs(fit.pair.r) > 0.5) out.steps.push(`${sym(fit.pair.a)} and ${sym(fit.pair.b)} depend on each other most (correlation ${fit.pair.r.toFixed(Math.abs(fit.pair.r) > 0.99 ? 4 : 2).replace("-", "\u2212")}): a change of one is partly undone by the other.`);

  /* doubts */
  const say = (t: string) => out.cautions.push(t);
  for (const g of fit.loose) {
    if (g.length === 1) say(`${sym(g[0])} makes no difference to the formula at these ${o.of}, so nothing can be said about it. Hold it, or leave it out.`);
    else say(`${list(g.map(sym))} can\u2019t be told apart: a change of one is undone by ${g.length > 2 ? "the others" : "the other"}. Hold ${g.length > 2 ? "all but one of them" : "one of them"}, or write the formula with fewer values.`);
  }
  if (fit.missed) say(`This isn\u2019t the best fit. From other start values the sum of the squared differences gets ${fit.missed > 1e4 ? "more than 10 000" : figure(fit.missed, 2)} times smaller. Clear the start values, and they are looked for.`);
  if (fit.other && !fit.loose.length) say(`Very different values fit ${fit.other.even ? "just" : "nearly"} as well: ${list(free.map((k) => `${sym(k)} = ${figure(fit.other!.values[k], 3)}`))}. The ${o.of} don\u2019t decide between them. Hold a value that you know, or measure more.`);
  const open = free.filter((k) => !fit.loose.some((g) => g.includes(k)) && fit.found[k].range.some((v) => !Number.isFinite(v)));
  if (open.length) say(`The ${o.of} don\u2019t fix ${list(open.map(sym))}. ${open.length > 1 ? "Their values here are" : "Its value here is"} only the best guess.`);
  else if (!fit.loose.length && fit.pair && Math.abs(fit.pair.r) > 0.98 && [fit.pair.a, fit.pair.b].some((k) => fit.found[k].error > 0.3 * Math.abs(fit.found[k].value))) say(`${sym(fit.pair.a)} and ${sym(fit.pair.b)} can hardly be told apart (correlation ${fit.pair.r.toFixed(3).replace("-", "\u2212")}), which makes their errors large. ${capital(o.of)} over a wider range would help, or holding the one that you know.`);
  // the gas constant in J, kJ or cal, and that of Boltzmann in eV or meV
  const constants = numbersIn(formula.body).map(Math.abs);
  if (o.x.unit === "\u00b0C" && constants.some((v) => [8.314463, 8.314463e-3, 1.987204, 8.617333e-5, 0.08617333].some((c) => Math.abs(v / c - 1) < 0.002)) && !constants.some((v) => Math.abs(v - 273.15) < 0.2)) say(`The formula has a gas constant in it, so ${sym(variable)} should be in K, but this axis is in \u00b0C. Write (${sym(variable)} + 273.15) in place of ${sym(variable)}, or change the unit of the axis.`);
  const tall = fit.y.reduce((t, v) => Math.max(t, Math.abs(v)), 0);
  if (fit.alike > 0.8 && fit.sd > (o.weigh === "even" ? 0.004 * tall : 0.004)) say("The residuals run in waves, so the formula misses something.");
  if (fit.dof < 3) say(`With ${s(n, o.of.slice(0, -1))} for ${s(free.length, "value")}, the errors are only a rough guide.`);
  if (fit.left) say(`${s(fit.left, o.of.slice(0, -1))} ${fit.left > 1 ? "were" : "was"} left out, because the formula has no value there.`);

  const how = { even: "unweighted least squares", share: "least squares with the same relative uncertainty for all values", counts: "least squares with weights for counting statistics" }[o.weigh];
  out.written = {
    result: `Fit with ${italics(text)}: ${list(names.map((k) => `${worth(k, italics(sym(k)))}${k in r.held ? " (fixed)" : ""}`))} (~{R}^{2} = ${figure(Math.min(fit.r2, fit.r2 < 1 ? 0.99999 : 1), 4)}, ~{n} = ${n}).`,
    method: [{ text: `${atStart(italicNote(o.y.words))} ${areMany(o.y.words) ? "were" : "was"} fitted against ${o.x.words === UNNAMED ? "[the quantity that was varied]" : italicNote(o.x.words)}, ${italics(sym(variable))}, with ${italics(text)} by ${how} (Levenberg\u2013Marquardt)${kept && `, with ${list(heldNames.map((k) => worth(k, italics(sym(k)))))} fixed`}. Uncertainties (\u00b1) are standard errors.`, cites: [CITE.marquardt] }],
  };
  return out;
}

/** The formula with its numbers put in at one of the readings, so that anybody can check it with a calculator. */
function checkSum(r: Owned, o: Told): string {
  const { fit, formula, variable } = r;
  const n = fit.x.length;
  // a third of the way along something happens in most curves, and the numbers aren't too small there
  let i = Math.floor(n / 3);
  const tall = fit.fit.reduce((t, v) => Math.max(t, Math.abs(v)), 0);
  if (!(Math.abs(fit.fit[i]) > 0.05 * tall)) i = Math.max(0, fit.fit.findLastIndex((v) => Math.abs(v) > 0.3 * tall));
  const short = (v: number, d: number) => Number(v.toPrecision(d));
  const x = short(fit.x[i], 6);
  const at = (d: number) => work([formula.body], { ...Object.fromEntries(Object.entries(fit.values).map(([k, v]) => [k, short(v, d)])), [variable]: x })[0] as number;
  const exact = at(17);
  let digits = 5;
  while (digits < 12 && !(Math.abs(at(digits) - exact) <= 4e-5 * Math.abs(exact))) digits++;
  const put = writeFormula(formula.body, { times: true, name: (k) => figure(k === variable ? x : fit.values[k], k === variable ? 6 : digits) });
  return `To check, at ${symbol(variable)} = ${figure(x, 6)}${o.x.unit && ` ${o.x.unit}`}: ${symbol(formula.left)} = ${put} = ${figure(at(digits))}. Measured: ${figure(fit.y[i])}.`;
}
