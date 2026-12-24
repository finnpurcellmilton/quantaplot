import { AMPERES, ampsText, fittingUnit } from "./currents";
import { lineFit, parabola } from "./fit";
import { valueAt, type Points } from "./process";
import { CITE } from "./sources";
import { figure, type Report } from "./working";

/* What the current of a solar cell or a photodiode under light says, against the voltage across it. */

export interface Cell {
  /** The open-circuit voltage in V, and the short-circuit current in A or A/cm\u00b2, both as sizes. */
  open: number;
  short: number;
  /** The place of highest power, and that power in W or W/cm\u00b2. */
  best: { v: number; i: number };
  power: number;
  fill: number;
  /** From the slopes at open circuit and at short circuit, in \u03a9 or \u03a9 cm\u00b2. */
  series?: number;
  shunt?: number;
}

/** A device in the dark gives less than this share of its highest current without a voltage. */
const DARK = 1e-3;

/** The answers for one sweep, or why there are none. */
export function cellOf(p: Points): Cell | string {
  const n = p.x.length;
  if (!(p.x[0] <= 0 && p.x[n - 1] >= 0)) return "The sweep doesn\u2019t include 0 V, so it has no short-circuit current.";
  const at0 = valueAt(p, 0);
  const highest = p.y.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  // the light drives a current through the device without any voltage, and the voltage that stops it is the open-circuit one
  const crossings: number[] = [];
  for (let k = 1; k < n; k++) if (p.y[k - 1] !== 0 && Math.sign(p.y[k]) !== Math.sign(p.y[k - 1])) crossings.push(p.x[k - 1] + ((p.x[k] - p.x[k - 1]) * p.y[k - 1]) / (p.y[k - 1] - p.y[k]));
  const open = crossings.sort((a, b) => Math.abs(a) - Math.abs(b))[0];
  if (Math.abs(at0) < DARK * highest || (open !== undefined && Math.abs(open) < 0.005)) return "The current is zero where the voltage is, so this was recorded in the dark. A curve under light is needed.";
  if (open === undefined) return "The current never comes to zero, so the sweep doesn\u2019t reach the open-circuit voltage. Record it up to a higher voltage.";
  const [up, along] = [Math.sign(at0), Math.sign(open)];
  // turned so that the device gives its power at a positive voltage and a positive current
  const order = [...p.x.keys()];
  if (along < 0) order.reverse();
  const x = Float64Array.from(order, (i) => along * p.x[i]);
  const y = Float64Array.from(order, (i) => up * p.y[i]);
  const voc = Math.abs(open);
  let top = -1;
  for (let i = 0; i < n; i++) if (x[i] > 0 && x[i] < voc && (top < 0 || x[i] * y[i] > x[top] * y[top])) top = i;
  if (top < 1) return "There are too few readings between 0 V and the open-circuit voltage.";
  const w = x.map((v, i) => v * y[i]);
  const h = Math.max(x[Math.min(n - 1, top + 2)] - x[top], x[top] - x[Math.max(0, top - 2)]);
  const q = parabola({ x, y: w }, Math.max(0, top - 2), Math.min(n, top + 3), x[top], h);
  const s = q && q[2] < 0 ? Math.max(-1, Math.min(1, -q[1] / (2 * q[2]))) : 0;
  const [v, power] = q && q[2] < 0 ? [x[top] + s * h, q[0] + q[1] * s + q[2] * s * s] : [x[top], w[top]];
  const slope = (from: number, to: number): number | undefined => {
    const l = x.filter((a) => a >= from && a <= to).length >= 3 ? lineFit({ x, y }, from, to) : null;
    return l && l.slope < 0 ? -1 / l.slope : undefined;
  };
  const step = (x[n - 1] - x[0]) / (n - 1);
  const short = Math.abs(at0);
  return { open: voc, short, best: { v, i: power / v }, power, fill: power / (voc * short), series: slope(voc - Math.max(0.02 * voc, 1.5 * step), voc + Math.max(0.02 * voc, 1.5 * step)), shunt: slope(-Math.max(0.1 * voc, 2 * step), Math.max(0.1 * voc, 2 * step)) };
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
    `Without a voltage the current is ${I}_{sc} = ${amps(c.short)}, and it is zero at V_{oc} = ${c.open.toFixed(3)} V. Both are read between the nearest readings.`,
    `The power V \u00d7 ${I} is highest at V_{mp} = ${c.best.v.toFixed(3)} V and ${I}_{mp} = ${amps(c.best.i)}: ${P}_{max} = ${watts(c.power)}.`,
    `Fill factor: FF = ${P}_{max}/(V_{oc}${I}_{sc}) = ${c.best.v.toFixed(3)} \u00d7 ${figure(c.best.i / AMPERES[u])} / (${c.open.toFixed(3)} \u00d7 ${figure(c.short / AMPERES[u])}) = ${(100 * c.fill).toFixed(1)}%.`,
    ...(eta !== undefined ? [`Efficiency: \u03b7 = ${P}_{max}/P_{light} = ${figure(1000 * c.power)}/${figure(a.light)} = ${(100 * eta).toFixed(2)}%.`] : []),
    ...(c.series || c.shunt ? [`Resistances from straight lines through the readings next to these two points, as \u2212dV/d${I}: ${[c.series && `${ohms(c.series)} at V_{oc}`, c.shunt && `${ohms(c.shunt)} at 0 V`].filter(Boolean).join(" and ")}.`] : []),
  ];
  const cautions: string[] = [];
  if (!a.density) cautions.push("The efficiency needs the area of the device. Type it under \u201cPrepare the data\u201d.");
  if (c.fill < 0.3) cautions.push("A fill factor of 25% is what a plain resistance would give, so this device hardly works as a diode. Look for a bad contact or a short circuit.");
  if (other && Math.abs(other.power / c.power - 1) > 0.05) cautions.push(`The other direction of the scan gives ${(100 * Math.abs(other.power / c.power - 1)).toFixed(0)}% ${other.power > c.power ? "more" : "less"} power. Give both, and hold the device at V_{mp} to find what it really delivers.`);
  if (eta !== undefined) cautions.push("The efficiency is only as good as the area and the light. Use a mask of known area, and a reference cell to set the lamp.");
  return {
    results, steps, cautions, sources: [CITE.delft],
    written: {
      result: `${a.name} has ${eta === undefined ? "" : `an efficiency of ${(100 * eta).toFixed(1)}%, `}V_{oc} = ${c.open.toFixed(2)} V, ${I}_{sc} = ${amps(c.short)} and a fill factor of ${(100 * c.fill).toFixed(0)}%${a.way ? `, scanned ${a.way}` : ""}${a.scan ? ` at ${a.scan}` : ""}.`,
      method: [{ text: `${eta === undefined ? "Fill factors" : "Efficiencies and fill factors"} were calculated from the highest power on the current\u2013voltage curve${eta === undefined ? "" : `, for light of ${figure(a.light)} mW cm^{\u22122}`}.` }],
    },
  };
}
