import { AMPERES, ampsText, fittingUnit, RHE } from "./currents";
import { polyfit } from "./fit";
import type { Points } from "./process";
import { CITE } from "./sources";
import { figure, minus, squareOf, type Report } from "./working";

/*
 * How easily an electrode drives a reaction such as the splitting of water. The current of a catalyst grows tenfold with
 * every step of so many millivolts, its Tafel slope, until something other than the catalyst holds it back.
 */

export type Reaction = "oer" | "her" | "ox" | "red";
/** `up` is 1 for an oxidation. The potentials at which nothing is lost are against RHE, in V at 25 \u00b0C: 237.14 kJ/mol, which water takes by the values of CODATA, over 2F. */
export const REACTIONS: Record<Reaction, { name: string; up: 1 | -1; volts?: number }> = {
  oer: { name: "Oxygen evolution", up: 1, volts: 1.229 },
  her: { name: "Hydrogen evolution", up: -1, volts: 0 },
  ox: { name: "Another oxidation", up: 1 },
  red: { name: "Another reduction", up: -1 },
};

/** One sweep in the direction in which the reaction gets faster, with its current pointing up. */
export interface Rise {
  /** The potentials as recorded, in V. */
  e: Float64Array;
  z: Float64Array;
  /** From this reading on, the current belongs to the reaction. Before it comes the peak of something else, or noise around zero. */
  start: number;
}

/** A later current this much lower than an earlier one is no noise, so the earlier one belongs to a peak. */
const FALLS = 1.3;
/** At the end of the sweep the current has at least this share of its highest value. */
const HIGHEST = 0.7;

/** The sweep of an oxidation (`up` is 1) or a reduction (\u22121), or why it shows none. */
export function riseOf(p: Points, up: 1 | -1): Rise | string {
  const n = p.x.length;
  const order = Array.from({ length: n }, (_, i) => (up > 0 ? i : n - 1 - i));
  const e = Float64Array.from(order, (i) => p.x[i]);
  const last = order.slice(-Math.max(1, Math.min(5, Math.round(n / 50)))).reduce((s, i) => s + p.y[i], 0);
  const z = Float64Array.from(order, (i) => Math.sign(last) * p.y[i]);
  const end = z.slice(-Math.max(2, Math.round(n / 20))).reduce((a, b) => Math.max(a, b), 0);
  if (!(end > 0 && end >= HIGHEST * p.y.reduce((m, v) => Math.max(m, Math.abs(v)), 0))) return `The current isn\u2019t highest at the ${up > 0 ? "high" : "low"} end of the sweep, as that of ${up > 0 ? "an oxidation" : "a reduction"} on a catalyst would be.`;
  const calm = n < 30 ? z : z.map((v, i) => (i && i < n - 1 ? middle(z[i - 1], v, z[i + 1]) : v));
  let [start, low] = [n - 1, Infinity];
  for (let i = n - 1; i >= 0 && calm[i] > 0 && calm[i] <= FALLS * low; i--) if (calm[i] < low) [start, low] = [i, calm[i]];
  return { e, z, start };
}
const middle = (a: number, b: number, c: number): number => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));

export interface Tafel {
  /** In V for a tenfold current, as a size, and the potential where the line meets a current of 1. */
  slope: number;
  at1: number;
  /** The standard error of the slope, and the slopes of parts of the range from its lower end to its upper one. */
  error: number;
  parts: number[];
  r2: number;
  /** The range was chosen here, and below this current the curve has a wave of something else, which was left out. */
  wave?: number;
  /** The currents between which it was fitted, and the readings there. */
  from: number;
  to: number;
  points: number;
}

/** Below this overpotential, in V, the reaction runs back noticeably as well. */
const BACK = 0.05;
/** A straight stretch has to go over this much of a decade. */
const LEAST = 0.5;
/** The slope of each part of a straight stretch is the mean one within this share. The strictest that finds a whole decade is taken, and after that the strictest that finds half of one. */
const STRAIGHT = [0.05, 0.1, 0.2, 0.3];

/**
 * The line through log i between two currents, or over the straight stretch where the slope is lowest. What charges the
 * electrode makes the slope larger at low currents, and resistance and diffusion do at high ones. `volts` is where the
 * reaction would run without a loss. Close to it the reaction also runs back, which makes the slope smaller.
 */
export function tafelOf(r: Rise, range?: [number, number], volts?: number): Tafel | null {
  const at = Array.from(r.z.keys()).filter((i) => i >= r.start && r.z[i] > 0 && (!range || (r.z[i] >= range[0] && r.z[i] <= range[1])));
  const logs = at.map((i) => Math.log10(r.z[i]));
  const sums = running(logs, at.map((i) => r.e[i]));
  const up = at.length && r.e[at[at.length - 1]] < r.e[at[0]] ? -1 : 1;
  const slope = (a: number, b: number) => up * lineIn(sums, a, b).slope;
  const wave = range ? undefined : waveIn(logs, slope);
  const away = volts === undefined ? -1 : at.findIndex((i) => up * (r.e[i] - volts) >= BACK);
  const first = Math.max(wave?.end ?? 0, away > 0 && logs[logs.length - 1] - logs[away] >= 1 ? away : 0);
  const [from, to] = range ? [0, at.length] : (straightest(logs, slope, first) ?? [0, 0]);
  if (to - from < 3) return null;
  const l = lineIn(sums, from, to);
  const z = at.slice(from, to).map((i) => r.z[i]);
  return { slope: up * l.slope, at1: l.at0, error: l.error, parts: partsOf(logs, from, to).map(([a, b]) => slope(a, b)), r2: l.r2, ...(wave?.end && wave.other && { wave: r.z[at[wave.end]] }), from: Math.min(...z), to: Math.max(...z), points: to - from };
}

/** Sums over the first so many readings, from which the line through any stretch follows at once. */
function running(x: number[], y: number[]): Float64Array[] {
  const [mx, my] = [x, y].map((v) => v.reduce((s, q) => s + q, 0) / v.length);
  const all = Array.from({ length: 5 }, () => new Float64Array(x.length + 1));
  x.forEach((v, i) => [v - mx, y[i] - my, (v - mx) ** 2, (y[i] - my) ** 2, (v - mx) * (y[i] - my)].forEach((q, k) => (all[k][i + 1] = all[k][i] + q)));
  return [...all, Float64Array.of(mx, my)];
}
function lineIn(sums: Float64Array[], from: number, to: number): { slope: number; at0: number; error: number; r2: number } {
  const n = to - from;
  const [x, y, xx, yy, xy] = sums.slice(0, 5).map((s) => s[to] - s[from]);
  const [wide, high, both] = [xx - (x * x) / n, yy - (y * y) / n, xy - (x * y) / n];
  const slope = both / wide;
  const left = Math.max(0, high - slope * both);
  return { slope, at0: sums[5][1] + y / n - slope * (sums[5][0] + x / n), error: n > 2 ? Math.sqrt(left / (n - 2) / wide) : NaN, r2: 1 - left / high };
}

/** A stretch in two to four parts of a quarter of a decade or more. */
function partsOf(logs: number[], from: number, to: number): [number, number][] {
  const [a, wide] = [logs[from], logs[to - 1] - logs[from]];
  const n = Math.max(2, Math.min(4, Math.floor(wide / 0.25), Math.floor((to - from) / 2)));
  const ends = [from];
  for (let k = 1; k < n; k++) {
    let i = ends[k - 1];
    while (i < to && logs[i] < a + (wide * k) / n) i++;
    ends.push(i);
  }
  return ends.map((i, k): [number, number] => [i, ends[k + 1] ?? to]);
}

/** Times this, the slope of a part is larger for another reason than the noise. */
const STEEPER = 1.5;
/** How much of a decade a part has to have for that. */
const PART = 0.25;

/**
 * From high currents to low ones the slope falls to that of the catalyst, and grows again where other currents take over.
 * Where it does, this is the end of them, and `other` says that they are a wave, such as the oxidation of nickel: there the slope falls again.
 */
function waveIn(logs: number[], slope: (from: number, to: number) => number): { end: number; other: boolean } | undefined {
  let [end, low, high] = [logs.length, Infinity, 0];
  let found: number | undefined;
  while (end > 2) {
    let from = end - 3;
    while (from > 0 && logs[end - 1] - logs[from] < PART) from--;
    if (logs[end - 1] - logs[from] < PART) break;
    const s = slope(from, end);
    if (found !== undefined) {
      high = Math.max(high, s);
      if (s < high / STEEPER && s < 3 * low) return { end: found, other: true };
    } else if (s > STEEPER * low && logs[logs.length - 1] - logs[end - 1] >= LEAST) [found, high] = [end - 1, s];
    else if (s > 0) low = Math.min(low, s);
    end = from + 1;
  }
  return found === undefined ? undefined : { end: found, other: false };
}

function straightest(logs: number[], slope: (from: number, to: number) => number, first: number): [number, number] | null {
  const marks: number[] = [];
  for (let i = first; i < logs.length; i++) if (!marks.length || logs[i] >= logs[marks[marks.length - 1]] + 0.05) marks.push(i);
  if (marks[marks.length - 1] < logs.length - 1) marks.push(logs.length - 1);
  const all = marks.flatMap((from, k) => marks.slice(k + 1).flatMap((end) => {
    const wide = logs[end] - logs[from];
    const parts = partsOf(logs, from, end + 1);
    if (wide < LEAST || end - from < 3 || parts.some(([a, b]) => b - a < 2)) return [];
    const mean = slope(from, end + 1);
    return [{ from, to: end + 1, wide, mean, parts: parts.map(([a, b]) => slope(a, b)) }];
  }));
  const like = (q: (typeof all)[number], mean: number, off: number) => q.parts.every((v) => Math.abs(v / mean - 1) <= off);
  const lowest = (off: number, least: number) => all.filter((q) => q.wide >= least && q.wide < least + 0.3 && like(q, q.mean, off)).sort((a, b) => a.mean - b.mean)[0];
  const core = [1, LEAST].flatMap((least) => {
    const found = STRAIGHT.flatMap((off) => lowest(off, least) ?? []);
    // the current that charges the electrode can be straighter than that of the reaction, but it is much steeper
    return found.filter((q) => q.mean < 1.2 * Math.min(...found.map((o) => o.mean)));
  })[0];
  const best = core ? all.filter((q) => q.from <= core.from && q.to >= core.to && (q === core || like(q, core.mean, STRAIGHT[0]))).sort((a, b) => b.wide - a.wide)[0] : all.sort((a, b) => a.mean - b.mean)[0];
  return best ? [best.from, best.to] : null;
}

/* ---------- the potential at a current ---------- */

export interface Reached {
  e: number;
  /** An earlier potential at which the current was this high already, in the peak of something else. */
  before?: number;
}

/** Where the current passes this level for good, or undefined if it never gets there. */
export function reached({ e, z, start }: Rise, level: number): Reached | undefined {
  let last = z.length - 1;
  while (last >= 0 && z[last] >= level) last--;
  if (last < 0 || last === z.length - 1) return undefined;
  const early = z.findIndex((v) => v >= level);
  const before = early < start ? { before: e[early] } : {};
  // the readings around it tell more than the two beside it
  let [from, to] = [last, last + 2];
  while (from > start && z[from - 1] > level / 1.4) from--;
  while (to < z.length && z[to] < 1.4 * level) to++;
  const [x, y] = [Array.from(z.slice(from, to), (v) => Math.log10(v / level)), Array.from(e.slice(from, to), (v) => v - e[last])];
  const curve = to - from >= 5 && x.every(Number.isFinite) ? polyfit(x, y, 2) : null;
  const share = z[last] > 0 ? Math.log(level / z[last]) / Math.log(z[last + 1] / z[last]) : (level - z[last]) / (z[last + 1] - z[last]);
  return { e: e[last] + (curve ? curve[0] : share * (e[last + 1] - e[last])), ...before };
}

/* ---------- the report ---------- */

export interface About {
  name: string;
  /** Currents are for each square centimetre, and the file says how large they are. */
  density: boolean;
  measured: boolean;
  reaction: Reaction;
  /** What the potentials are against, and the potential at which nothing is lost on the same scale. */
  against?: string;
  volts?: number;
  /** The current at which the overpotential is given, in A/cm\u00b2. */
  level: number;
  /** The potentials were corrected for a resistance here. */
  corrected: boolean;
  /** In V/s. */
  rate?: number;
}

/** The potential at which nothing is lost, if the potentials are on a scale on which it is known. */
export const startsAt = (reaction: Reaction, against: string | undefined, typed: number | undefined): number | undefined => REACTIONS[reaction].volts === undefined ? typed : against === RHE ? REACTIONS[reaction].volts : undefined;

/** An exchange current further away than this, in decades, would say more about the line than about the catalyst. */
const FAR = 3;
/** Faster than this, in V/s, the charging of the electrode counts. */
const FAST = 0.01;

const mV = (v: number, d = 0): string => minus((1000 * v).toFixed(d));
const volt = (v: number): string => minus(v.toFixed(3));
const decades = (v: number): string => `${v.toFixed(1)} decade${v.toFixed(1) === "1.0" ? "" : "s"}`;
/** How well the slope is known: what its parts differ by, or what the readings scatter. */
export const errorOf = (t: Tafel): number => Math.max(t.error || 0, (Math.max(...t.parts) - Math.min(...t.parts)) / 2);
/** "41 \u00b1 1", in mV */
export const slopeText = (t: Tafel): string => {
  const d = errorOf(t) < 0.00095 ? 1 : 0;
  return `${mV(t.slope, d)} \u00b1 ${mV(Math.max(errorOf(t), 10 ** -d / 1000), d)}`;
};

/** The current at which nothing would be lost, from the line, and how many decades below the readings it lies. */
export function exchangeOf(t: Tafel, up: 1 | -1, volts: number): { current: number; factor: number; far: number } {
  const log = (up * (volts - t.at1)) / t.slope;
  const far = Math.log10(t.from) - log;
  return { current: 10 ** log, factor: 10 ** (Math.max(0, far) * (errorOf(t) / t.slope)), far };
}

export function tafelReport(r: Rise, a: About, range?: [number, number], back?: Rise): Report | string {
  const t = tafelOf(r, range, a.volts);
  const { up } = REACTIONS[a.reaction];
  const top = r.z.reduce((m, v) => Math.max(m, v), 0);
  const u = fittingUnit(a.density ? Math.max(a.level, t?.to ?? 0) : top, a.density);
  const by = a.measured ? AMPERES[u] : 1;
  const unit = a.measured ? ampsText(u, a.density) : "";
  const amps = (v: number, d = 3) => `${figure(v / by, d)}${unit && ` ${unit}`}`;
  const [J, E] = [a.density ? "j" : "i", a.against ? `V vs ${a.against}` : "V"];
  const at = a.density ? reached(r, a.level) : undefined;
  const over = (e: number) => up * (e - a.volts!);
  const results: Report["results"] = [];
  const steps: string[] = [];
  const cautions: string[] = [];

  if (at) {
    const E0 = a.volts === undefined ? "" : up > 0 ? `\u03b7 = E \u2212 E\u00b0 = ${volt(at.e)} \u2212 ${a.volts < 0 ? `(${volt(a.volts)})` : volt(a.volts)} = ${volt(over(at.e))} V` : `\u03b7 = E\u00b0 \u2212 E = ${volt(a.volts)} \u2212 ${at.e < 0 ? `(${volt(at.e)})` : volt(at.e)} = ${volt(over(at.e))} V`;
    results.push(a.volts === undefined ? { name: `Potential at ${amps(a.level)}`, value: `${volt(at.e)} ${E}` } : { name: `Overpotential \u03b7 at ${amps(a.level)}`, value: `${mV(over(at.e))} mV`, note: `${volt(at.e)} ${E}` });
    steps.push(`The current passes ${amps(a.level)} at E = ${volt(at.e)} ${E}, read from the readings around it.${E0 && ` Overpotential: ${E0}.`}`);
  } else if (a.density) cautions.push(`The current doesn\u2019t reach ${amps(a.level)}. The highest is ${amps(top)}, so there is no overpotential for that current.`);

  if (t) {
    const wide = Math.log10(t.to / t.from);
    const line = `E = ${volt(t.at1 + up * t.slope * Math.log10(by))} ${up > 0 ? "+" : "\u2212"} ${(t.slope).toFixed(4)} log ${J}`;
    results.push({ name: "Tafel slope b", value: `${slopeText(t)} mV/decade`, note: `from ${amps(t.from, 2)} to ${amps(t.to, 2)}` });
    steps.push(
      `Tafel slope: the straight line of least squares through the potential against log ${J}, from ${amps(t.from)} to ${amps(t.to)} (${decades(wide)}, ${t.points} readings), is ${line}, with E in V${unit ? ` and ${J} in ${unit}` : ""}, and R^{2} = ${squareOf(t.r2)}. So the current grows tenfold every ${mV(t.slope, 1)} mV.`,
      `In ${["two", "three", "four"][t.parts.length - 2]} equal parts of this range, from low to high currents, the slope is ${t.parts.map((v) => mV(v, 1)).join(", ").replace(/, ([^,]*)$/, " and $1")} mV/decade. Half of what they differ by is the error given.`,
    );
    if (a.volts !== undefined && a.density) {
      const x = exchangeOf(t, up, a.volts);
      const log = Math.log10(x.current / by);
      if (x.far <= FAR) {
        results.push({ name: "Exchange current density j_{0}", value: amps(x.current, 2), note: x.factor > 1.05 ? `between ${amps(x.current / x.factor, 2)} and ${amps(x.current * x.factor, 2)}` : undefined });
        steps.push(`Exchange current density: the line meets E\u00b0 = ${volt(a.volts)} V at log j_{0} = ${minus(log.toFixed(2))}, so j_{0} = ${amps(x.current, 2)}.`);
      } else steps.push(`The exchange current density isn\u2019t given, because the line would have to be carried on over ${x.far.toFixed(0)} decades.`);
    }
    const off = Math.max(...t.parts.map((v) => Math.abs(v / t.slope - 1)));
    if (off > 0.15) cautions.push(`This stretch isn\u2019t straight: its slope goes from ${mV(t.parts[0])} to ${mV(t.parts[t.parts.length - 1])} mV/decade. Then something else than the catalyst sets the current, such as the charging of the electrode at low currents, or resistance, bubbles and diffusion at high ones.`);
    if (t.wave !== undefined) cautions.push(`Below ${amps(t.wave, 2)} the curve has another wave, such as the oxidation of nickel, which was left out. If that is the reaction you mean, set the range yourself.`);
    if (wide < 0.95) cautions.push(`The line covers only ${wide.toFixed(1)} of a decade. A Tafel slope should hold over one decade of current or more.`);
    if (a.volts !== undefined && a.reaction !== "oer" && Math.min(over(t.at1 + up * t.slope * Math.log10(t.from)), 1) < BACK) cautions.push("The line begins at an overpotential below 50 mV, where the reaction also runs back. That makes the Tafel slope too small, by up to about 20%.");
    if (t.slope > 0.15) cautions.push("A first electron that is slow to cross gives 120 mV/decade. Much more than that mostly comes from resistance, from diffusion or from a current that isn\u2019t of the reaction.");
  } else cautions.push(range ? "There are too few readings between these currents for a line." : "The current of the reaction covers less than half a decade, so there is no Tafel slope.");
  if (!results.length) return cautions.join(" ");

  if (!a.density) cautions.push(`The overpotential at ${figure(1000 * a.level)} mA cm^{\u22122} needs ${a.measured ? "the area of the electrode. Type it under \u201cPrepare the data\u201d" : "the unit of the current, which the file doesn\u2019t say. Choose it in the list of traces"}. The Tafel slope doesn\u2019t depend on it.`);
  if (a.volts === undefined) cautions.push(REACTIONS[a.reaction].volts === undefined ? "For the overpotential, type the potential at which the reaction would run without any loss, on the scale of this curve." : "Overpotentials need the potentials against RHE. Under \u201cPrepare the data\u201d, say what they were measured against, choose RHE and type the pH.");
  if (!a.corrected && a.measured) {
    const [most, ohm] = [Math.max(at ? a.level : 0, t?.to ?? 0), a.density ? "\u03a9 cm^{2}" : "\u03a9"];
    cautions.push(`These potentials aren\u2019t corrected here for the resistance of the solution (iR correction). Unless the instrument did so, each ${ohm} of the solution ${at ? `adds ${mV(a.level, 0)} mV to the overpotential${t ? ` and up to ${mV(2.303 * t.to, 0)} mV to the Tafel slope` : ""}` : `adds up to ${figure(2303 * most, 2)} mV to the Tafel slope`}. Type it under \u201cPrepare the data\u201d.`);
  }
  if (at?.before !== undefined) cautions.push(`The current was this high already at ${volt(at.before)} V, in a peak before the reaction, such as that of nickel hydroxide. The overpotential is read after that peak.`);
  const other = back && at ? reached(back, a.level) : undefined;
  if (at && other && Math.abs(other.e - at.e) > 0.01) cautions.push(`On the way back the same current flows at ${volt(other.e)} V, ${mV(Math.abs(other.e - at.e))} mV ${up * (other.e - at.e) < 0 ? "less" : "more"}. Either part of the current charges the electrode, or its surface changed. Scan more slowly, or use currents that have become steady.`);
  if (a.rate !== undefined && a.rate > FAST) cautions.push(`This was recorded at ${figure(1000 * a.rate, 3)} mV/s. Scan at 5 mV/s or less, or use currents that have become steady, as the charging of the electrode adds to the current.`);
  const said = [at && (a.volts === undefined ? `reaches ${amps(a.level)} at ${volt(at.e)} ${E}` : `needs an overpotential of ${mV(over(at.e))} mV for ${amps(a.level)}`), t && `has a Tafel slope of ${slopeText(t)} mV/decade between ${amps(t.from, 2)} and ${amps(t.to, 2)}`].filter(Boolean).join(" and ");
  return {
    results, steps, cautions,
    sources: [CITE.heijden, CITE.anantharaj, CITE.shinagawa, ...(at && (a.reaction === "oer" || a.reaction === "her") ? [CITE.mccrory] : [])],
    written: {
      result: `${a.name} ${said}.`,
      method: [
        ...(at && a.volts !== undefined ? [{ text: `Overpotentials are the distance from the equilibrium potential of ${volt(a.volts)} ${E}${a.reaction === "oer" ? " for the evolution of oxygen" : a.reaction === "her" ? " for the evolution of hydrogen" : ""}.` }] : []),
        ...(t ? [{ text: `Tafel slopes are from linear fits of the potential against the logarithm of the current${a.density ? " density" : ""}. Their uncertainty (\u00b1) is half the spread of the slopes in equal parts of the fitted range.`, cites: [CITE.heijden] }] : []),
      ],
    },
  };
}
