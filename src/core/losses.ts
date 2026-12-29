import { compose, massOfCounts } from "./formula";
import { lossOf, lostAt, massAt, stagesIn, weighingOf, widthFor, type Loss, type Stage } from "./gravimetry";
import { list } from "./labels";
import { doneOf, wholeAt } from "./prepare";
import { valueAt } from "./process";
import { CITE } from "./sources";
import { massOf } from "./thermal";
import type { Trace } from "./trace";
import { KELVIN } from "./units";
import { figure, full, type Report } from "./working";

/* What a table of the steps of a TGA curve says, and the working behind each number. */

export interface LossRow {
  stage: Stage;
  /** Its limits were set by hand. */
  hand: boolean;
  /** Where it is fastest, in \u00b0C. It is named and looked for again there. */
  at: number;
  of: Loss;
  name?: string;
  /** Not counted, and not written on the figure. */
  out: boolean;
}

export interface LossOptions {
  /** The smallest change to list, in % of the mass at the beginning. */
  least: number;
  hand?: Stage[];
  names?: { at: number; name: string }[];
  out?: number[];
}

type Mass = Pick<Trace, "name" | "x" | "y" | "xUnit" | "yUnit" | "kind" | "clock" | "raw" | "recorded" | "prep">;

const known = new WeakMap<Float64Array, Map<string, LossRow[]>>();
/** Steps of one kind of sample come within this many \u00b0C of each other. */
const REACH = 15;
export const lossNear = <T extends { at: number }>(rows: T[], at: number, within = REACH): T | undefined => rows.filter((r) => Math.abs(r.at - at) <= within).sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0];

export function lossRows(t: Mass, o: LossOptions): LossRow[] {
  const had = known.get(t.y) ?? known.set(t.y, new Map()).get(t.y)!;
  const key = JSON.stringify([o, t.x[0], t.xUnit]);
  const rows = had.get(key) ?? tabled(t, o);
  if (had.size > 60) had.clear();
  had.set(key, rows);
  return rows;
}

function tabled(t: Mass, o: LossOptions): LossRow[] {
  const w = weighingOf(t);
  const wide = widthFor(w);
  const row = (stage: Stage, hand: boolean): LossRow[] => {
    const of = lossOf(w, stage.from, stage.to, wide);
    return of ? [{ stage, hand, at: of.fastest, of, out: false }] : [];
  };
  const own = (o.hand ?? []).flatMap((s) => row(s, true));
  const found = stagesIn(w, o.least, wide).flatMap((s) => row(s, false)).filter((r) => !own.some((h) => Math.min(h.stage.to, r.stage.to) - Math.max(h.stage.from, r.stage.from) > 0.4 * Math.min(h.stage.to - h.stage.from, r.stage.to - r.stage.from) || (r.at > h.stage.from && r.at < h.stage.to)));
  const rows = [...own, ...found].sort((a, b) => a.at - b.at);
  for (const { at, name } of o.names ?? []) {
    const r = lossNear(rows.filter((q) => !q.name), at);
    if (r) r.name = name;
  }
  for (const at of o.out ?? []) {
    const r = lossNear(rows, at);
    if (r) r.out = true;
  }
  return rows;
}

const degrees = (v: number | undefined, d = 1): string => (v === undefined ? "\u2014" : `${v.toFixed(d).replace("-", "\u2212")} \u00b0C`);
export const share = (v: number): string => `${v.toFixed(Math.abs(v) < 10 ? 2 : 1).replace("-", "\u2212")}%`;

/** The mass in mg that 100% stands for. */
export function wholeMass(t: Mass): number | undefined {
  const m = massOf(t);
  const at = doneOf(t).whole;
  if (m === undefined || at === undefined) return m;
  const part = wholeAt(t.raw ?? t, at);
  return part > 0 ? (m * part) / 100 : m;
}

/** What is left at the end, or at a temperature in \u00b0C. */
export function leftAt(t: Mass, at?: number): { at: number; mass: number } | null {
  const w = weighingOf(t);
  const place = at ?? w.x[w.x.length - 1];
  const near = w.y.filter((_, i) => Math.abs(w.x[i] - place) <= 0.5);
  const mass = near.length > 2 ? near.reduce((s, v) => s + v, 0) / near.length : valueAt(w, place);
  return Number.isFinite(mass) ? { at: place, mass } : null;
}

/** Shares of the mass whose loss is looked for, in %. */
export const GONE = [5, 10, 50];
/** Where these shares are gone, in \u00b0C, counted from the mass at `from`. */
export function goneAt(t: Mass, from = countedFrom(t).at): (number | null)[] {
  const w = weighingOf(t);
  return GONE.map((part) => lostAt(w, part, from));
}

/** A place on the curve, in \u00b0C, and the mass there, in %. */
export interface Counted {
  at: number;
  mass: number;
}
/** What was lost is counted from the start of the curve, or from where 100% was taken. */
export function countedFrom(t: Mass): Counted {
  const w = weighingOf(t);
  const { whole } = doneOf(t);
  const at = whole === undefined ? w.x[0] : t.xUnit === "K" ? whole - KELVIN : whole;
  return { at, mass: massAt(w, at) };
}

/** What leaves fastest below this temperature, in \u00b0C, is often water or a solvent. */
export const WET = 150;
/** The least that has to leave, and the least that has to be there still, in % of the mass. */
const [DAMP, REST] = [0.5, 10];
/** Where a sample is dry that loses something early on, or null where it doesn\u2019t. */
export function dryAt(t: Mass, rows: LossRow[]): Counted | null {
  const start = countedFrom(t);
  const last = rows.findLast((r) => r.of.loss > 0 && r.at < WET && r.stage.to > start.at);
  if (!last) return null;
  const at = Math.ceil(last.stage.to);
  const mass = massAt(weighingOf(t), at);
  const share = (100 * mass) / start.mass;
  return share < 100 - DAMP && share > REST ? { at, mass } : null;
}

/* ---------- what may have left ---------- */

/** Small molecules that solids give off when they are heated. */
const LEAVES = ["H2O", "CO2", "CO", "NH3", "HCl", "SO2", "SO3", "NO2", "O2"];
const scripted = (formula: string) => formula.replace(/\d+/g, (n) => `_{${n}}`);

export interface Left {
  text: string;
  /** In g/mol. */
  mass: number;
}
/** Whole numbers of small molecules with the mass that was lost, to within 3% of it, but at least 0.5 and at most 2 g/mol. The nearest come first. */
export function leaving(lost: number): Left[] {
  const near = Math.min(Math.max(0.03 * lost, 0.5), 2);
  return LEAVES.flatMap((f) => {
    const one = massOfCounts(compose(f)!)!;
    const n = Math.round(lost / one);
    return n > 0 && n <= 12 && Math.abs(n * one - lost) <= near ? [{ text: `${n > 1 ? `${n} ` : ""}${scripted(f)}`, mass: n * one }] : [];
  }).sort((a, b) => Math.abs(a.mass - lost) - Math.abs(b.mass - lost)).slice(0, 3);
}

/** The molar mass that was typed, as a number or as a formula such as CuSO4\u00b75H2O. */
export function molarMassOf(typed: string): number | undefined {
  const s = typed.trim();
  if (!s) return undefined;
  const v = Number(s.replace(",", "."));
  if (Number.isFinite(v)) return v > 0 ? v : undefined;
  // water of crystallisation follows a dot, which many people type as a full stop
  const masses = s.replace(/[\u2080-\u2089]/g, (d) => String(d.charCodeAt(0) - 0x2080)).split(/\s*[\u00b7\u2022\u22c5*]\s*|\.(?=\d*[HD]2O)/).map((part) => {
    const [, times, formula] = /^(\d+(?:\.\d+)?)?(.*)$/.exec(part)!;
    const c = compose(formula.trim());
    return Number(times ?? 1) * ((c && massOfCounts(c)) ?? NaN);
  });
  const sum = masses.reduce((a, b) => a + b, 0);
  return sum > 0 ? sum : undefined;
}

/* ---------- the working ---------- */

export interface LossExtra {
  /** In g/mol. */
  molar?: number;
  /** The temperature in \u00b0C at which the rest is read, where it isn't the end. */
  end?: number;
}

export function lossReport(t: Mass, rows: LossRow[], r: LossRow, more: LossExtra = {}): Report {
  const { of: l } = r;
  const gain = l.loss < 0;
  const mg = wholeMass(t);
  const hundred = doneOf(t).whole;
  const lost = Math.abs(l.loss);
  const what = gain ? "gain" : "loss";
  const wide = widthFor(weighingOf(t));
  const molar = more.molar && (lost / 100) * more.molar;
  const whole = l.running === undefined && l.begun === undefined;
  const fits = molar && !gain && whole ? leaving(molar) : [];
  const results: Report["results"] = [
    { name: gain ? "Mass gained" : "Mass lost", value: `${whole ? "" : "at least "}${share(lost)}`, ...(mg && { note: `${full((lost * mg) / 100)} mg` }) },
    ...(molar ? [{ name: gain ? "Gained by one mole" : "Lost by one mole", value: `${whole ? "" : "at least "}${molar.toFixed(1)} g/mol`, ...(fits.length && { note: `as much as ${list(fits.map((f) => f.text)).replace(/ and ([^ ]*(?: [^ ]*)?)$/, " or $1")}` }) }] : []),
    { name: "DTG peak", value: degrees(l.fastest), note: `where the mass changes fastest, by ${figure(Math.abs(l.rate), 3)}% for each \u00b0C` },
    ...(l.onset === undefined ? [] : [{ name: "Onset", value: degrees(l.onset), note: "extrapolated" }]),
    { name: `Half of the ${what} by`, value: degrees(l.middle) },
  ];
  const steps = [
    `${r.hand ? "You set where it begins and ends. " : ""}The mass is ${share(l.before)} at ${degrees(l.from)} and ${share(l.after)} at ${degrees(l.to)}, each the mean of the readings close by.`,
    gain ? `Gain: ${share(l.after)} \u2212 ${share(l.before)} = ${share(lost)} of the mass at the beginning.` : `Loss: ${share(l.before)} \u2212 ${share(l.after)} = ${share(lost)} of the mass at the beginning.`,
    ...(mg ? [`In mg: ${figure(lost)}% \u00d7 ${figure(mg)} mg = ${full((lost * mg) / 100)} mg.${hundred !== undefined ? ` 100% is the mass at ${figure(hundred)} ${t.xUnit === "K" ? "K" : "\u00b0C"}, ${figure(mg)} mg, of the ${figure(massOf(t)!)} mg that were weighed in.` : ""}`] : []),
    `The mass changes fastest at ${degrees(l.fastest)}, by ${figure(Math.abs(l.rate), 3)}% for each \u00b0C. This slope is that of parabolas fitted to ${figure(wide)} \u00b0C of the curve at a time.`,
    ...(l.onset !== undefined || l.end !== undefined ? [`The tangent there meets the mass ${[l.onset !== undefined && `before the step at ${degrees(l.onset)}, the extrapolated onset`, l.end !== undefined && `after ${l.onset === undefined ? "the step" : "it"} at ${degrees(l.end)}`].filter(Boolean).join(", and the mass ")}.`] : []),
  ];
  if (molar) steps.push(`One mole of ${hundred === undefined ? "the compound" : `what was there at ${figure(hundred)} ${t.xUnit === "K" ? "K" : "\u00b0C"}`} weighs ${figure(more.molar!, 5)} g, and ${figure(lost)}% of that is ${molar.toFixed(1)} g.${fits.length ? ` ${fits.map((f) => `${f.text} ${/^\d/.test(f.text) ? "weigh" : "weighs"} ${f.mass.toFixed(1)} g`).join(", ")}.` : gain || !whole ? "" : " No small number of water, CO_{2}, CO or other common small molecules has this mass."}`);
  const cautions: string[] = [];
  for (const q of rows.filter((v) => v === r || !v.out)) {
    const which = q === r ? "this step" : `the step at ${degrees(q.at, 0)}`;
    if (q.of.running !== undefined) cautions.push(`The run ended while ${which} was still going on: the mass changed at ${figure(100 * q.of.running, 2)}% of the fastest rate there. Its ${q.of.loss < 0 ? "gain" : "loss"} is only what came until then. Let the next run go on until the mass is level.`);
    if (q.of.begun !== undefined) cautions.push(`${which.charAt(0).toUpperCase()}${which.slice(1)} was already going on when the curve begins, at ${figure(100 * q.of.begun, 2)}% of the fastest rate. What ${q.of.loss < 0 ? "came" : "left"} before that isn\u2019t in its ${q.of.loss < 0 ? "gain" : "loss"}.`);
  }
  if (fits.length) cautions.push("A balance says how much left, and not what. Other molecules can weigh the same, such as N_{2}, C_{2}H_{4} and CO, so check it with infrared or mass spectra of the gas, or with what is left.");
  const next = rows.filter((q) => q !== r).find((q) => Math.abs(q.stage.from - r.stage.to) < 0.5 || Math.abs(q.stage.to - r.stage.from) < 0.5);
  if (next) cautions.push(`This step runs into the ${next.at > r.at ? "next" : "last"} one. They are separated where the mass changes most slowly between them, so a part of each belongs to the other. A slower heating rate separates them better.`);
  if (gain) cautions.push("A gain can be a reaction with the gas, such as oxidation. A small one also comes from the lift of the gas around the pan, which becomes less as it gets warmer. Subtract a run with an empty pan on the instrument.");
  if (l.to - l.from > 5 && Math.abs(l.before) > 110) cautions.push("The mass is above 100% here. Check the mass that was typed in at the instrument.");
  const counted = rows.filter((q) => !q.out);
  const left = leftAt(t, more.end);
  if (left && left.mass < -0.3) cautions.push(`The mass goes below zero, to ${share(left.mass)}. The zero of the balance has moved, or a run with an empty pan wasn\u2019t subtracted, so the losses can be off by as much.`);
  const said = counted.map((q) => `${q.of.running !== undefined || q.of.begun !== undefined ? "at least " : ""}${share(Math.abs(q.of.loss))}${q.name ? ` (${q.name})` : ""} ${q.of.loss < 0 ? "gained " : ""}from ${figure(q.stage.from, 3)} to ${figure(q.stage.to, 3)} \u00b0C (DTG peak at ${figure(q.at, 3)} \u00b0C)`);
  const losses = counted.length > 0 && counted.every((q) => q.of.loss > 0);
  return {
    results,
    steps,
    cautions,
    sources: [CITE.iso4, CITE.ictac],
    written: {
      result: `${t.name}: ${said.length ? `${losses ? (said.length > 1 ? "mass losses of " : "a mass loss of ") : "changes in mass of "}${list(said)}` : "no change in mass"}${left ? `, with a residual mass of ${share(left.mass)} at ${left.at.toFixed(0)} \u00b0C` : ""}.`,
      method: [
        { text: `Mass losses are the differences between the masses before and after each step of the TGA curve, in % of the ${hundred !== undefined ? `mass at ${figure(hundred)} ${t.xUnit === "K" ? "K" : "\u00b0C"}` : "initial mass"}. Overlapping steps were separated at the minimum of the rate of mass change (DTG) between them.`, cites: [CITE.iso4] },
        { text: "Step temperatures are the peak temperatures of the first derivative of the mass (DTG)." },
      ],
    },
  };
}
