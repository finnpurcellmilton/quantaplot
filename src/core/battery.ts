import { CITE } from "./sources";
import type { Cycling } from "./types";
import { figure, full, minus, type Report } from "./working";

/*
 * Batteries that were charged and discharged again and again: how much charge went in and came out each time. Charge is
 * kept in ampere-hours, as the makers of batteries have it, and times in hours.
 */

type Numbers = ArrayLike<number>;
/** The voltage against the time in h, with the current and the charge at each reading. */
export interface Cycled {
  x: Numbers;
  y: Numbers;
  cycling: Cycling;
}

/* ---------- the charge that passed ---------- */

/** Below this share of the highest current, nothing flows. */
const RESTING = 1e-4;
/** So far may the charge that the instrument counted be from the current times the time, or one of the two has another unit than it says. */
const AGREES = 0.05;

const most = (v: Numbers): number => {
  let m = 0;
  for (let i = 0; i < v.length; i++) if (Math.abs(v[i]) > m) m = Math.abs(v[i]);
  return m;
};

/**
 * The charge in Ah that has passed at each reading, more while the battery is charged and less while it is discharged.
 * Instruments count it many times a second, which is better than a sum over the readings in the file. They begin again at
 * zero with each step, cycle or test, and some count what goes in and what comes out apart, as `given` has it then.
 */
export function passedIn(t: Numbers, amps: Numbers, given: [Numbers] | [charged: Numbers, discharged: Numbers] | [] = []): Pick<Cycling, "passed" | "counted"> {
  const n = t.length;
  const summed = new Float64Array(n);
  for (let i = 1; i < n; i++) summed[i] = summed[i - 1] + ((amps[i] + amps[i - 1]) / 2) * (t[i] - t[i - 1]);
  if (!given.length) return { passed: summed, counted: false };
  const way = (i: number) => Math.sign(amps[i]) || Math.sign(amps[i - 1]);
  const least = given.map((c) => 2e-3 * most(c));
  /** What a column says went through between two readings, or nothing where it began again and doesn't say. */
  const step = (k: number, i: number): number | undefined => {
    const [c, could] = [given[k]!, 1.1 * Math.max(Math.abs(amps[i]), Math.abs(amps[i - 1])) * (t[i] - t[i - 1]) + least[k]];
    const d = c[i] - c[i - 1];
    return Math.abs(d) <= could ? d : Math.abs(c[i]) <= could ? c[i] : undefined;
  };
  // a single column can fall again while the battery is discharged, or count up in each step
  let falls = 0;
  if (given.length === 1) for (let i = 1; i < n; i++) if (way(i) < 0) falls += Math.sign(step(0, i) ?? 0);
  const passed = new Float64Array(n);
  /** The charge that the column tells of, what the current says to the same readings, and to all. */
  let [told, known, flowed] = [0, 0, 0];
  for (let i = 1; i < n; i++) {
    const all = given.map((_, k) => step(k, i));
    const sum = summed[i] - summed[i - 1];
    const said = all.includes(undefined) ? undefined : given.length === 2 ? Math.max(0, all[0]!) - Math.max(0, all[1]!) : falls < 0 ? all[0]! : way(i) * Math.max(0, all[0]!);
    passed[i] = passed[i - 1] + (said ?? sum);
    // where the current was switched, nobody knows when
    if (Math.abs(amps[i] - amps[i - 1]) > 0.1 * Math.abs(amps[i])) continue;
    flowed += Math.abs(sum);
    if (said === undefined) continue;
    told += Math.abs(said);
    known += Math.abs(sum);
  }
  // a column in another unit jumps by more than could have flowed, and so says nothing at most readings
  return Math.abs(told - known) <= AGREES * known && known >= flowed / 2 ? { passed, counted: true } : { passed: summed, counted: false };
}

/* ---------- charges, discharges and cycles ---------- */

/** One charge or one discharge. */
export interface Half {
  /** The first and the last reading at which the current flowed. */
  from: number;
  to: number;
  up: boolean;
  /** In Ah and Wh, both above zero. */
  amount: number;
  energy: number;
  /** The current in A at which half of it had passed. That is the one that was held, also where the voltage was held at the end. */
  amps: number;
  /** It was broken off: the recording ends before the voltage is where it went to the time before. */
  cut?: number;
}

/** Less than this share of the largest charge is a pulse, and no charge or discharge of its own. */
const PULSE = 0.01;
/** How far from the end of the one before a discharge may end, as a share of all voltages, and how much less may come out. */
const SHORT = 0.02;

interface Run { from: number; to: number; up: boolean; amount: number }

/** Runs without those that are too short to be one, each of which goes to the longer ones around it. */
function longOnes(runs: Run[], least: number): Run[] {
  const size = (r: Run | undefined) => (r ? Math.abs(r.amount) : Infinity);
  const small = runs.map((r, k) => size(r) < least && size(r) <= size(runs[k - 1]) && size(r) <= size(runs[k + 1]));
  if (!small.includes(true)) return runs;
  const out: Run[] = [];
  let between = 0;
  runs.forEach((r, k) => {
    if (small[k]) return void (between += r.amount);
    const last = out.at(-1);
    if (last && last.up === r.up) Object.assign(last, { to: r.to, amount: last.amount + between + r.amount });
    else out.push({ ...r });
    between = 0;
  });
  return longOnes(out, least);
}

/** Every charge and discharge, and how many short pulses are counted with the one around them. */
export function halvesIn({ x, y, cycling: { amps, passed } }: Cycled): { halves: Half[]; pulses: number } {
  const rest = RESTING * most(amps);
  const all: Run[] = [];
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(amps[i]) <= rest) continue;
    const last = all.at(-1);
    if (last && last.up === amps[i] > 0) last.to = i;
    else all.push({ from: i, to: i, up: amps[i] > 0, amount: 0 });
  }
  // what flows on after the last reading of one belongs to it
  let begun = all.length ? passed[Math.max(0, all[0].from - 1)] : 0;
  all.forEach((r, k) => {
    const end = passed[k + 1 < all.length ? all[k + 1].from - 1 : x.length - 1];
    [r.amount, begun] = [end - begun, end];
  });
  const runs = longOnes(all, PULSE * all.reduce((m, r) => Math.max(m, Math.abs(r.amount)), 0));
  const halves = runs.map(({ from, to, up, amount }): Half => {
    let [energy, gone, amp] = [0, 0, Math.abs(amps[from])];
    for (let i = Math.max(1, from); i <= to; i++) {
      const d = passed[i] - passed[i - 1];
      energy += ((y[i] + y[i - 1]) / 2) * d;
      if (Math.abs(gone) < Math.abs(amount) / 2) amp = Math.abs(amps[i]);
      gone += d;
    }
    return { from, to, up, amount: Math.abs(amount), energy: Math.abs(energy), amps: amp };
  }).filter((h) => h.amount > 0);
  const [end, like] = [halves.at(-1), halves.at(-3)];
  if (end && like && end.to === x.length - 1) {
    const all = Array.from(y);
    const wide = all.reduce((a, b) => Math.max(a, b)) - all.reduce((a, b) => Math.min(a, b));
    // where a fixed charge is put in each time, the voltage at its end is another one every time
    if ((end.up ? 1 : -1) * (y[like.to] - y[end.to]) > SHORT * wide && end.amount < (1 - SHORT) * like.amount) end.cut = y[like.to];
  }
  return { halves, pulses: (all.length - runs.length + 1) >> 1 };
}

/** What a cycle begins with. What is put in first and what comes out after it make one. */
export type First = "charge" | "discharge";

export interface Cycle {
  n: number;
  /** What was put in, and what came out of that. */
  into: Half;
  out: Half;
}

const middle = (v: number[]): number => [...v].sort((a, b) => a - b)[v.length >> 1];
/** A charge that is larger than the discharge before it by more than this says that the cell wasn\u2019t full at first. */
const FULLER = 1.02;

/** How the cycles of this cell are to be counted, and why. */
export function firstOf(halves: Half[]): { first: First; why: string } {
  if (!halves.length || halves[0].up) return { first: "charge", why: "it was charged first" };
  // what is emptied first of a cell that is half full, or full, takes more to fill than it gave. An electrode against lithium gives back less than it took
  const more = halves.flatMap((h, k) => (h.up && k && h.cut === undefined ? [h.amount / halves[k - 1].amount] : []));
  return more.length && (more[0] > FULLER || middle(more) > 1) ? { first: "charge", why: "each charge is larger than the discharge before it" } : { first: "discharge", why: "it was discharged first" };
}

export function cyclesOf(halves: Half[], first: First): Cycle[] {
  const begin = halves.findIndex((h) => h.up === (first === "charge"));
  const out: Cycle[] = [];
  if (begin >= 0) for (let k = begin; k + 1 < halves.length; k += 2) if (!halves[k + 1].cut) out.push({ n: out.length + 1, into: halves[k], out: halves[k + 1] });
  return out;
}

/** What comes out of what was put in. */
export const efficiencyOf = (c: Cycle): number => c.out.amount / c.into.amount;
/** The same current, as a share of it. */
const ALIKE = 0.05;
const alike = (a: Cycle, b: Cycle): boolean => Math.abs(a.out.amps / b.out.amps - 1) < ALIKE;
/** The cycle that the last one is compared with: the first with the same current, as the first few are often slower. */
export const referenceOf = (cycles: Cycle[]): Cycle => cycles.find((c) => alike(c, cycles[cycles.length - 1])) ?? cycles[0];

/** The cycles after the first that were charged and discharged at the same currents as the one before them. */
export const steadyOnes = (cycles: Cycle[]): Cycle[] => cycles.filter((c, k) => k > 0 && alike(c, cycles[k - 1]) && Math.abs(c.into.amps / cycles[k - 1].into.amps - 1) < ALIKE);

/** What is left of the capacity between two cycles, or nothing where there aren\u2019t two. */
export function keptIn(cycles: Cycle[], { against, until }: { against?: number; until?: number }): { base: Cycle; end: Cycle; kept?: number } {
  const end = cycles.find((c) => c.n === until) ?? cycles[cycles.length - 1];
  const base = cycles.find((c) => c.n === against) ?? referenceOf(cycles.slice(0, end.n));
  return { base, end, ...(end.n > base.n && { kept: end.out.amount / base.out.amount }) };
}

/* ---------- units ---------- */

export type Per = "cell" | "gram" | "area";
/** What a charge in Ah is multiplied by, and the unit that it is in then. The size is in mg or cm\u00b2. */
export interface Unit {
  by: number;
  unit: string;
  /** The unit of a current that was multiplied by the same. */
  amps: string;
}
export function unitOf(per: Per, size: number | undefined, highest: number): Unit {
  if (per !== "cell" && size) return per === "gram" ? { by: 1e6 / size, unit: "mAh g^{\u22121}", amps: "mA g^{\u22121}" } : { by: 1e3 / size, unit: "mAh cm^{\u22122}", amps: "mA cm^{\u22122}" };
  return highest >= 1 ? { by: 1, unit: "Ah", amps: "A" } : highest >= 1e-4 ? { by: 1e3, unit: "mAh", amps: "mA" } : { by: 1e6, unit: "\u03bcAh", amps: "\u03bcA" };
}

/* ---------- the answer ---------- */

export interface About {
  name: string;
  per: Per;
  /** In mg or cm\u00b2. */
  size?: number;
  first: First;
  /** The cycles to compare for the retention, if the user said so: an early one, and a later one in place of the last. */
  against?: number;
  until?: number;
}

const percent = (v: number, d = 1): string => `${(100 * v).toFixed(d)}%`;
const volts = (v: number): string => minus(v.toFixed(3));
const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
/** What lithium itself holds, in mAh/g: F / 3.6 over its molar mass of 6.94 g/mol. */
const LITHIUM = 3860;
/** Other ways to weigh the steps at which the current was switched change the capacity by more than this share. */
const COARSE = 2e-3;

/** How much of a charge isn't known, where the current was switched between two readings. */
function unsure({ x, cycling: { amps, counted } }: Cycled, h: Half): number {
  if (counted) return 0;
  const gap = (i: number, j: number) => (i < 0 || j >= x.length ? 0 : (Math.abs(amps[j] - amps[i]) / 2) * (x[j] - x[i]));
  return (gap(h.from - 1, h.from) + gap(h.to, h.to + 1)) / h.amount;
}

export function batteryReport(c: Cycled, { halves, pulses }: { halves: Half[]; pulses: number }, a: About): Report | string {
  const cycles = cyclesOf(halves, a.first);
  if (!cycles.length) return halves.length < 2 ? `This recording has ${halves.length ? `a ${halves[0].up ? "charge" : "discharge"} and nothing after it` : "no current"}, so there is no cycle to measure.` : `No ${a.first} is followed by a whole ${a.first === "charge" ? "discharge" : "charge"}, so there is no cycle to measure. Choose that a cycle begins with ${a.first === "charge" ? "a discharge" : "a charge"} if that is what you need.`;
  const [went, came] = a.first === "charge" ? ["charge", "discharge"] : ["discharge", "charge"];
  const Came = came === "charge" ? "Charge" : "Discharge";
  const [one, last] = [cycles[0], cycles[cycles.length - 1]];
  const u = unitOf(a.per, a.size, cycles.reduce((m, q) => Math.max(m, q.out.amount), 0));
  const cell = unitOf("cell", undefined, one.out.amount);
  const q = (h: Half) => full(h.amount * u.by, 4);
  // with a digit more, as a coulombic efficiency is told from another one by its last digits
  const bare = (h: Half) => full(h.amount * cell.by, 5);
  const at = (k: Cycle) => `${full(k.out.amps * u.by, 3)} ${u.amps}`;
  const results: Report["results"] = [];
  const steps: string[] = [];
  const cautions: string[] = [];

  results.push({ name: `${Came} capacity, cycle 1`, value: `${q(one.out)} ${u.unit}`, note: `${q(one.into)} ${u.unit} went in, at ${at(one)}` });
  results.push({ name: "Coulombic efficiency, cycle 1", value: percent(efficiencyOf(one)) });
  steps.push(`${c.cycling.counted ? "The charge was counted by the instrument." : "The charge is the current times the time, added up over the readings."} A cycle is a ${went} and the ${came} after it. There ${cycles.length === 1 ? "is one cycle" : `are ${cycles.length} cycles`}.`);
  steps.push(`Cycle 1: ${bare(one.into)} ${cell.unit} went in and ${bare(one.out)} ${cell.unit} came out. Coulombic efficiency: ${bare(one.out)} / ${bare(one.into)} = ${percent(Number(bare(one.out)) / Number(bare(one.into)), 2)}.`);
  if (a.per !== "cell" && a.size) steps.push(a.per === "gram" ? `For each gram of active material: ${full(one.out.amount * 1e3, 5)} mAh / ${figure(a.size / 1000)} g = ${q(one.out)} ${u.unit}.` : `For each cm^{2} of the electrode: ${full(one.out.amount * 1e3, 5)} mAh / ${figure(a.size)} cm^{2} = ${q(one.out)} ${u.unit}.`);
  const steady = steadyOnes(cycles);
  const later = steady.map(efficiencyOf);
  const changed = cycles.slice(1).filter((k) => !steady.includes(k));
  if (later.length > 1) {
    const sd = Math.sqrt(later.reduce((s, v) => s + (v - mean(later)) ** 2, 0) / (later.length - 1));
    const d = sd < 9.5e-4 ? 2 : 1;
    results.push({ name: `Coulombic efficiency, cycles 2 to ${last.n}`, value: `${(100 * mean(later)).toFixed(d)} \u00b1 ${Math.max(100 * sd, 10 ** -d).toFixed(d)}%`, note: `mean \u00b1 standard deviation${changed.length ? `, without ${changed.length === 1 ? `cycle ${changed[0].n}` : `${changed.length} cycles`}, in which the current changed` : ""}` });
    if (changed.length) steps.push(`Where the current isn\u2019t that of the cycle before, the battery isn\u2019t emptied to the same point as the last time. The coulombic efficiency of such a cycle says nothing about side reactions, so ${changed.length === 1 ? `cycle ${changed[0].n} doesn\u2019t` : `${changed.length} such cycles don\u2019t`} count towards the mean.`);
  }
  const { base, end: late, kept } = keptIn(cycles, a);
  if (kept !== undefined) {
    results.push({ name: "Capacity retention", value: percent(kept), note: `cycle ${late.n} against cycle ${base.n}${alike(base, late) ? `, both at ${at(late)}` : ""}` });
    steps.push(`Capacity retention: the ${came} capacity of cycle ${late.n} over that of cycle ${base.n}, ${bare(late.out)} ${cell.unit} / ${bare(base.out)} ${cell.unit} = ${percent(Number(bare(late.out)) / Number(bare(base.out)), 2)}.`);
  }
  const level = base.out.energy / base.out.amount;
  results.push({ name: `Mean ${came} voltage, cycle ${base.n}`, value: `${volts(level)} V` });
  steps.push(`Mean ${came} voltage of cycle ${base.n}: its energy over its charge, ${full(base.out.energy * cell.by, 5)} ${cell.unit.replace("Ah", "Wh")} / ${bare(base.out)} ${cell.unit} = ${volts(Number(full(base.out.energy * cell.by, 5)) / Number(bare(base.out)))} V.`);

  if (a.per !== "cell" && !a.size) cautions.push(`Type the ${a.per === "gram" ? "mass of the active material" : "area of the electrode"} for a capacity ${a.per === "gram" ? "in mAh g^{\u22121}" : "in mAh cm^{\u22122}"}. Until then it is that of the whole cell.`);
  if (a.per === "gram" && a.size && one.out.amount * u.by > LITHIUM) cautions.push(`This is more than lithium itself holds, which is ${LITHIUM} mAh g^{\u22121}. Check the mass above. It has to be in milligrams.`);
  for (const [n, what] of [[a.against, "compare with"], [a.until, "compare"]] as const) if (n !== undefined && !cycles.some((k) => k.n === n)) cautions.push(`There is no cycle ${n} to ${what}. The last one is cycle ${last.n}.`);
  if (kept !== undefined && !alike(base, late)) cautions.push(`Cycle ${base.n} was run at ${at(base)} and cycle ${late.n} at ${at(late)}. A battery gives less at a higher current, so the retention says little about its ageing.`);
  const over = cycles.filter((k) => efficiencyOf(k) > 1.001);
  if (over.length) cautions.push(`In ${over.length === 1 ? `cycle ${over[0].n}` : `${over.length} of the cycles`} more came out than went in. The cell may have held charge from before or have been ${came}d at a lower current than usual, or the cycles begin with a ${came}. You can change that above.`);
  const begun = halves.findIndex((h) => h.up === (a.first === "charge"));
  if (begun > 0) cautions.push(`The first ${came}, ${q(halves[0])} ${u.unit}, came before the first ${went} and isn\u2019t counted as part of a cycle.`);
  const end = halves[halves.length - 1];
  if (end.cut !== undefined) cautions.push(`The recording ends in the middle of a ${end.up ? "charge" : "discharge"}, at ${volts(c.y[end.to])} V. The one before went to ${volts(end.cut)} V. So the last cycle isn\u2019t counted.`);
  else if (end.to === c.x.length - 1 && !halves[halves.length - 3]) cautions.push(`The recording ends while the current still flows, and there is no earlier ${end.up ? "charge" : "discharge"} to tell whether this one was complete. If it was stopped before its end, the capacity and the efficiency are too low.`);
  if (pulses) cautions.push(`${pulses === 1 ? "A short pulse" : `${pulses} short pulses`} of less than 1% of the capacity ${pulses === 1 ? "is" : "are"} counted with the charge or discharge around ${pulses === 1 ? "it" : "them"}.`);
  const loose = Math.max(...cycles.flatMap((k) => [unsure(c, k.into), unsure(c, k.out)]));
  if (loose > COARSE) cautions.push(`The file has no capacities, so they were calculated from the readings. These are too far apart where the current was switched, and a capacity can be out by up to ${percent(loose)}. If your program can write the capacity too, export it along with the rest.`);

  return {
    results, steps, cautions,
    // the same names for every cell, however many cycles it had
    table: [
      ...results.slice(0, 2),
      ...(later.length ? [{ name: "Coulombic efficiency after cycle 1", value: results.find((r) => r.name.startsWith("Coulombic efficiency, cycles"))?.value ?? percent(later[0]) }] : []),
      ...(kept === undefined ? [] : [{ name: "Capacity retention", value: percent(kept, 2) }]),
      { name: `Mean ${came} voltage`, value: `${volts(level)} V` },
      { name: "Cycles", value: String(last.n) },
    ],
    sources: [CITE.xiao],
    written: {
      result: `${a.name} has a ${came} capacity of ${q(one.out)} ${u.unit} in the first cycle${a.per === "gram" && a.size ? ` at ${at(one)}` : ""}, with a coulombic efficiency of ${percent(efficiencyOf(one))}${kept === undefined ? "" : `, and keeps ${percent(kept)} of its capacity from cycle ${base.n} to cycle ${late.n}${alike(base, late) && !(a.per === "gram" && a.size && alike(one, late)) ? ` at ${at(late)}` : ""}`}.`,
      method: [
        { text: `The coulombic efficiency is the ${came} capacity divided by the ${went} capacity before it.`, cites: [CITE.xiao] },
        ...(a.per === "gram" && a.size ? [{ text: "Capacities are given per mass of the active material." }] : a.per === "area" && a.size ? [{ text: "Capacities are given per area of the electrode." }] : []),
        ...(c.cycling.counted ? [] : [{ text: "Capacities were calculated from the current and the time." }]),
      ],
    },
  };
}

/* ---------- curves ---------- */

/** The voltage against the charge that has passed since the beginning of a charge or a discharge, in Ah. */
export function curveOf({ y, cycling: { passed } }: Cycled, h: Half): { x: Float64Array; y: Float64Array } {
  const way = h.up ? 1 : -1;
  const zero = passed[Math.max(0, h.from - 1)];
  const x = Float64Array.from({ length: h.to - h.from + 1 }, (_, i) => Math.max(0, way * (passed[h.from + i] - zero)));
  return { x, y: Float64Array.from({ length: x.length }, (_, i) => y[h.from + i]) };
}

/** The cycles in "1, 2, 10-12", and what of that isn\u2019t a number. */
export function cyclesFrom(typed: string): { numbers: number[]; wrong: string[] } {
  const numbers = new Set<number>();
  const wrong: string[] = [];
  for (const part of typed.replace(/\s*[-\u2013]\s*/g, "-").split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d{1,6})(?:-(\d{1,6}))?$/.exec(part);
    if (!m || Number(m[2] ?? m[1]) < Number(m[1])) wrong.push(part);
    else for (let n = Number(m[1]); n <= Math.min(Number(m[2] ?? m[1]), Number(m[1]) + 999); n++) numbers.add(n);
  }
  return { numbers: [...numbers].sort((a, b) => a - b), wrong };
}

/** A few cycles that show how a cell changes: the first two, the last, and some between them. */
export function someOf(cycles: Cycle[], most = 5): number[] {
  const n = cycles.length;
  if (n <= most) return cycles.map((c) => c.n);
  const round = (v: number) => (v < 10 ? Math.round(v) : Math.round(v / 5) * 5);
  const between = Array.from({ length: most - 3 }, (_, k) => round(2 + ((n - 2) * (k + 1)) / (most - 2)));
  return [...new Set([1, 2, ...between, n])].filter((v) => v <= n).sort((a, b) => a - b);
}
