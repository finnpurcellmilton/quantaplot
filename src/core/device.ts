import { AMPERES, ampsText, fittingUnit } from "./currents";
import { lineFit, noise, parabola } from "./fit";
import { valueAt, type Points } from "./process";
import { CITE } from "./sources";
import { figure, type Report } from "./working";

/* What the current of a solar cell or a photodiode under light says, against the voltage across it. */

export interface Cell {
  /** The open-circuit voltage in V, and the short-circuit current in A or A/cm\u00b2, both as sizes. */
  open: number;
  short: number;
  /** -1 where it gives its power at negative voltages. */
  along: 1 | -1;
  /** The place of highest power, and that power in W or W/cm\u00b2. */
  best: { v: number; i: number };
  power: number;
  fill: number;
  /** From the slopes at open circuit and at short circuit, in \u03a9 or \u03a9 cm\u00b2. */
  series?: number;
  shunt?: number;
  /** How many readings lie between 0 V and the open-circuit voltage, and whether they are so far apart that the way of a diode is followed between them. */
  readings: number;
  between: boolean;
  /** Where the sweep begins, in V, if it doesn't reach 0 V and the current was carried on to there. */
  from?: number;
  /** The current without a voltage as a share of the highest one, where that is so little that it may be an offset. */
  faint?: number;
}

/** Without a voltage, a device in the dark gives less than this share of its highest current. With light it gives as little only if that is weak. */
const DARK = 1e-3;
/** Readings further apart than this, in V, show too little of the bend around the highest power. A diode's current grows 1.8 times over it. */
const COARSE = 0.015;
/** kT/q at 25 \u00b0C, in V. */
const THERMAL = 0.025693;
/** In the best silicon cells the current of the diode grows faster than in an ideal one, as with this ideality. */
const STEEPEST = 2 / 3;

/** The fill factor of an ideal diode with this open-circuit voltage at 25 \u00b0C, where resistances take nothing. */
export function idealFill(open: number, ideality = 1): number {
  const v = open / (ideality * THERMAL);
  let best = 0;
  for (let k = 0.001; k < 1; k += 0.001) best = Math.max(best, k * (1 - (Math.exp(v * (k - 1)) - Math.exp(-v)) / (1 - Math.exp(-v))));
  return best;
}

/** What to do where a curve is no solar cell's. */
const NOT_ONE = "so this isn\u2019t the curve of one. If it is a voltammogram, choose that kind in the list of traces.";

/** The answers for one sweep, or why there are none. */
export function cellOf(p: Points): Cell | string {
  const n = p.x.length;
  const highest = p.y.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  // the light drives a current through the device without any voltage, and the voltage that stops it is the open-circuit one
  const crossings: number[] = [];
  for (let k = 1; k < n; k++) if (p.y[k - 1] !== 0 && Math.sign(p.y[k]) !== Math.sign(p.y[k - 1])) crossings.push(p.x[k - 1] + ((p.x[k] - p.x[k - 1]) * p.y[k - 1]) / (p.y[k - 1] - p.y[k]));
  const open = crossings.sort((a, b) => Math.abs(a) - Math.abs(b))[0];
  const near = without(p, Math.abs(open ?? 0));
  if (!near) return "The sweep doesn\u2019t include 0 V, so it has no short-circuit current.";
  const at0 = near.current;
  const share = Math.abs(at0) / highest;
  if ((open === undefined && share < DARK) || (open !== undefined && Math.abs(open) < 0.005) || (share < DARK && !stands(p, at0, open))) return "The current is zero where the voltage is, so this was recorded in the dark. A curve under light is needed.";
  if (open === undefined) return "The current never comes to zero, so the sweep doesn\u2019t reach the open-circuit voltage. Record it up to a higher voltage.";
  const [up, along] = [Math.sign(at0), open > 0 ? 1 : -1] as const;
  // turned so that the device gives its power at a positive voltage and a positive current
  const order = [...p.x.keys()];
  if (along < 0) order.reverse();
  const x = Float64Array.from(order, (i) => along * p.x[i]);
  const y = Float64Array.from(order, (i) => up * p.y[i]);
  const short = Math.abs(at0);
  const inside = order.map((_, i) => i).filter((i) => x[i] > 0 && x[i] < Math.abs(open));
  const top = inside.reduce((m, i) => (m < 0 || x[i] * y[i] > x[m] * y[m] ? i : m), -1);
  if (top < 1) return "There are too few readings between 0 V and the open-circuit voltage.";
  const between = x[top] - x[top - 1] > COARSE;
  const full = 1.002 * inside.reduce((m, i) => Math.max(m, y[i]), short);
  const voc = between ? stopped(x, y, inside[inside.length - 1], full) : Math.abs(open);
  const [v, power] = between ? diodeLike(x, y, top, voc, full) : rounded(x, y, top, voc);
  const fill = power / (voc * short);
  if (fill > idealFill(voc, STEEPEST)) return `The fill factor would be ${(100 * fill).toFixed(0)}%. No solar cell with this open-circuit voltage has more than ${(100 * idealFill(voc, STEEPEST)).toFixed(0)}%, ${NOT_ONE}`;
  if (power / v > 1.03 * short) return `At the highest power more current flows than without a voltage. No solar cell does that, ${NOT_ONE}`;
  const slope = (from: number, to: number): number | undefined => {
    const l = x.filter((a) => a >= from && a <= to).length >= 3 ? lineFit({ x, y }, from, to) : null;
    return l && l.slope < 0 ? -1 / l.slope : undefined;
  };
  const step = (x[n - 1] - x[0]) / (n - 1);
  return {
    open: voc, short, along, best: { v, i: power / v }, power, fill, readings: inside.length, between,
    series: slope(voc - Math.max(0.02 * voc, 1.5 * step), voc + Math.max(0.02 * voc, 1.5 * step)), shunt: slope(-Math.max(0.1 * voc, 2 * step), Math.max(0.1 * voc, 2 * step)),
    ...(near.from !== undefined && { from: near.from }), ...(share < DARK && { faint: share }),
  };
}

/**
 * The current without a voltage. A source meter writes the voltage that it measured, so a sweep from 0 V can begin at
 * 0.0002 V. Where it comes within one step or 2% of the open-circuit voltage, the first readings carry it on.
 */
function without(p: Points, open: number): { current: number; from?: number } | null {
  const n = p.x.length;
  if (p.x[0] <= 0 && p.x[n - 1] >= 0) return { current: valueAt(p, 0) };
  const [a, b, from] = p.x[0] > 0 ? [0, Math.min(2, n - 1), p.x[0]] : [Math.max(0, n - 3), n - 1, p.x[n - 1]];
  const step = Math.abs(p.x[b] - p.x[a]) / (b - a);
  const l = Math.abs(from) <= Math.max(step, 0.02 * open) ? lineFit(p, p.x[a], p.x[b]) : null;
  return l && { current: l.intercept, from };
}

/** Does this little current stand out of the noise all the way to the open-circuit voltage? */
function stands(p: Points, at0: number, open: number): boolean {
  const [a, b] = [Math.min(0, open), Math.max(0, open)];
  const y = Array.from(p.y).filter((_, i) => p.x[i] >= a && p.x[i] <= b);
  return y.length >= 5 && Math.abs(at0) > 5 * noise(y);
}

/** The top of the parabola through the readings around the one with the highest power: its voltage and its power. */
function rounded(x: Float64Array, y: Float64Array, top: number, voc: number): [number, number] {
  let to = Math.min(x.length, top + 3);
  while (x[to - 1] > voc) to--;
  const [from, w] = [Math.max(0, top - 2), x.map((v, i) => v * y[i])];
  const h = Math.max(x[to - 1] - x[top], x[top] - x[from]);
  const q = parabola({ x, y: w }, from, to, x[top], h);
  if (!q || q[2] >= 0) return [x[top], w[top]];
  const s = Math.max(-1, Math.min(1, -q[1] / (2 * q[2])));
  return [x[top] + s * h, q[0] + q[1] * s + q[2] * s * s];
}

/*
 * Between readings that are far apart, a straight line is wrong. The light drives a steady current, here `full`, and what
 * the diode takes away from it grows by the same factor with every step of the voltage.
 */

/** Where the diode takes all of the current, between this reading and the next. */
function stopped(x: Float64Array, y: Float64Array, last: number, full: number): number {
  const [taken, then] = [full - y[last], full - y[last + 1]];
  return x[last] + ((x[last + 1] - x[last]) * Math.log(full / taken)) / Math.log(then / taken);
}

/** The voltage and the size of the highest power between the readings on both sides of the best one. */
function diodeLike(x: Float64Array, y: Float64Array, top: number, voc: number, full: number): [number, number] {
  let best: [number, number] = [x[top], x[top] * y[top]];
  for (const k of [top - 1, top]) {
    const [b, last] = x[k + 1] < voc ? [x[k + 1], y[k + 1]] : [voc, 0];
    const [taken, then] = [full - Math.min(y[k], full / 1.002), full - last];
    for (let q = 1; q < 200; q++) {
      const v = x[k] + ((b - x[k]) * q) / 200;
      const power = v * (full - taken * (then / taken) ** (q / 200));
      if (power > best[1]) best = [v, power];
    }
  }
  return best;
}

/** The answers for a sweep that has others in the opposite direction beside it. A cell gives nearly the same both ways. */
export function cellIn(p: Points, others: Points[]): Cell | string {
  const c = cellOf(p);
  if (typeof c === "string") return c;
  for (const o of others) {
    const apart = Array.from({ length: 19 }, (_, k) => (c.along * c.open * (k + 1)) / 20).map((v) => Math.abs(valueAt(p, v) - valueAt(o, v))).filter(Number.isFinite);
    const mean = apart.reduce((s, v) => s + v, 0) / apart.length;
    if (mean > 0.5 * c.short) return `The two ways of the scan differ by ${((100 * mean) / c.short).toFixed(0)}% of the current at 0 V. A solar cell gives nearly the same both ways, ${NOT_ONE}`;
  }
  return c;
}

export interface About {
  name: string;
  density: boolean;
  /** The light that falls on it, in mW/cm\u00b2. */
  light: number;
  scan?: string;
  /** "from high to low voltage" */
  way?: string;
}

/** The share of the light's power that comes out, for currents of each square centimetre. */
export const efficiency = (c: Cell, a: Pick<About, "density" | "light">): number | undefined => (a.density && a.light > 0 ? (1000 * c.power) / a.light : undefined);

export function cellReport(c: Cell, a: About, other?: Cell): Report {
  const u = fittingUnit(c.short, a.density);
  const unit = ampsText(u, a.density);
  const amps = (v: number) => `${figure(v / AMPERES[u])} ${unit}`;
  const watts = (v: number) => (a.density ? `${figure(1000 * v)} mW cm^{\u22122}` : `${figure(1000 * v)} mW`);
  const ohms = (v: number) => `${figure(v, 3)} ${a.density ? "\u03a9 cm^{2}" : "\u03a9"}`;
  const [I, P] = a.density ? ["J", "P"] : ["I", "P"];
  const eta = efficiency(c, a);
  const results: Report["results"] = [
    ...(eta !== undefined ? [{ name: "Efficiency", value: `${(100 * eta).toFixed(2)}%`, note: `at ${figure(a.light)} mW cm^{\u22122}` }] : []),
    { name: "Open-circuit voltage V_{oc}", value: `${c.open.toFixed(3)} V` },
    { name: `Short-circuit current ${I}_{sc}`, value: amps(c.short) },
    { name: "Fill factor", value: `${(100 * c.fill).toFixed(1)}%` },
    ...(c.series ? [{ name: "Slope at V_{oc}", value: ohms(c.series), note: "at most this much series resistance" }] : []),
    ...(c.shunt ? [{ name: "Slope at 0 V", value: ohms(c.shunt), note: "the shunt resistance" }] : []),
  ];
  const steps = [
    `Without a voltage the current is ${I}_{sc} = ${amps(c.short)}, and it is zero at V_{oc} = ${c.open.toFixed(3)} V. Both are read between the nearest readings${c.between ? ", where the current is taken to fall as that of a diode does" : ""}.${c.from === undefined ? "" : ` The sweep comes only to ${figure(1000 * c.from, 2).replace("-", "\u2212")} mV, so the straight line through the three readings next to that carried the current on to 0 V.`}`,
    `The power V \u00d7 ${I} is highest at V_{mp} = ${c.best.v.toFixed(3)} V and ${I}_{mp} = ${amps(c.best.i)}: ${P}_{max} = ${watts(c.power)}. ${c.between ? "This is looked for in the same way between the readings next to it." : "This is the top of a parabola through the readings around it."}`,
    `Fill factor: FF = ${P}_{max}/(V_{oc}${I}_{sc}) = ${c.best.v.toFixed(3)} \u00d7 ${figure(c.best.i / AMPERES[u])} / (${c.open.toFixed(3)} \u00d7 ${figure(c.short / AMPERES[u])}) = ${(100 * c.fill).toFixed(1)}%.`,
    ...(eta !== undefined ? [`Efficiency: \u03b7 = ${P}_{max}/P_{light} = ${figure(1000 * c.power)}/${figure(a.light)} = ${(100 * eta).toFixed(2)}%.`] : []),
    ...(c.series || c.shunt ? [`Resistances from straight lines through the readings next to these two points, as \u2212dV/d${I}: ${[c.series && `${ohms(c.series)} at V_{oc}`, c.shunt && `${ohms(c.shunt)} at 0 V`].filter(Boolean).join(" and ")}.`] : []),
  ];
  const cautions: string[] = [];
  if (!a.density) cautions.push("The efficiency needs the area of the device. Type it under \u201cPrepare the data\u201d.");
  if (c.faint !== undefined) cautions.push(`Without a voltage the current is only ${figure(100 * c.faint, 1)}% of the highest one. That can be so in weak light. If the light was off, it is the offset of the meter, and these numbers mean nothing.`);
  if (c.readings < 10) cautions.push(`Only ${c.readings} readings lie between 0 V and V_{oc}, so the highest power can be off by a few per cent. Take steps of 10 to 20 mV.`);
  const ideal = idealFill(c.open);
  if (c.fill > ideal) cautions.push(`The fill factor is above the ${(100 * ideal).toFixed(1)}% of an ideal diode with this open-circuit voltage at 25 \u00b0C. Only the best silicon cells come higher. Check the readings around the highest power, and whether this is a solar cell.`);
  if (c.fill < 0.3) cautions.push("A fill factor of 25% is what a plain resistance would give, so this device hardly works as a diode. Look for a bad contact or a short circuit.");
  if (other && Math.abs(other.power / c.power - 1) > 0.05) cautions.push(`The other direction of the scan gives ${(100 * Math.abs(other.power / c.power - 1)).toFixed(0)}% ${other.power > c.power ? "more" : "less"} power. Give both, and hold the device at V_{mp} to find what it really delivers.`);
  if (eta !== undefined) cautions.push("The efficiency is only as good as the area and the light. Use a mask of known area, and a reference cell to set the lamp.");
  return {
    results, steps, cautions, sources: [CITE.delft, ...(c.fill > ideal ? [CITE.green, CITE.lin] : [])],
    written: {
      result: `${a.name} has ${eta === undefined ? "" : `a power conversion efficiency of ${(100 * eta).toFixed(1)}%, `}~{V}_{oc} = ${c.open.toFixed(2)} V, ~{${I}}_{sc} = ${amps(c.short)} and a fill factor of ${(100 * c.fill).toFixed(0)}%${a.way ? `, scanned ${a.way}` : ""}${a.scan ? ` at ${a.scan}` : ""}.`,
      method: [{ text: `${eta === undefined ? "Fill factors" : "Power conversion efficiencies and fill factors"} were calculated from the maximum power point of the current\u2013voltage curve${eta === undefined ? "" : `, for an irradiance of ${figure(a.light)} mW cm^{\u22122}`}.` }],
    },
  };
}
