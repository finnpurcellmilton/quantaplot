import { LAWS } from "../../src/core/laws";
import { fitTyped, understand, untyped } from "../../src/core/owned";
import type { Weigh } from "../../src/core/ownfit";
import { normal, random } from "../../src/example";
import { between, covered, errors, percent, steps, times, type Row } from "../check";

export const title = "Typed formulas, on simulated data";
export const about = "Curves that follow a formula of the menu, with values drawn at random and noise. No start values are given. The curves are written apart from the formulas that are fitted. A 95% range that is honest holds the true value in 95 of 100 fits.";

interface Way {
  name: string;
  /** What is looked at, and how the row calls it. */
  key: string;
  what: string;
  x: Float64Array;
  /** Where each value is drawn from. */
  from: Record<string, [number, number]>;
  curve(x: number, v: Record<string, number>): number;
  /** The standard deviation of a reading. */
  noise(y: number, tall: number): number;
  said: string;
  weigh?: Weigh;
  half: number;
  most: number;
}
const even = (share: number) => (_: number, tall: number) => share * tall;
const doses = Float64Array.from({ length: 12 }, (_, i) => 0.03 * 10 ** (i / 2.75));

const WAYS: Way[] = [
  { name: "Exponential decay", key: "t", what: "Time of an exponential decay", x: steps(0, 30, 40), from: { a: [0.5, 2], t: [2, 10], c: [0, 0.3] }, curve: (x, v) => v.a * Math.exp(-x / v.t) + v.c, noise: even(0.02), said: "40 readings, noise 2%", half: 5, most: 15 },
  { name: "Two exponential decays", key: "t2", what: "The longer of two times", x: steps(0, 150, 600), from: { a1: [2000, 8000], t1: [2, 6], a2: [1000, 4000], t2: [18, 35], c: [5, 30] }, curve: (x, v) => v.a1 * Math.exp(-x / v.t1) + v.a2 * Math.exp(-x / v.t2) + v.c, noise: (y) => Math.sqrt(y), said: "600 readings, noise of counting", weigh: "counts", half: 1, most: 3 },
  { name: "Stretched exponential", key: "b", what: "Power of a stretched exponential", x: steps(0, 40, 80), from: { a: [0.5, 2], t: [2, 8], b: [0.5, 0.95], c: [0, 0.2] }, curve: (x, v) => v.a * Math.exp(-((x / v.t) ** v.b)) + v.c, noise: even(0.01), said: "80 readings, noise 1%", half: 2, most: 7 },
  { name: "Oscillation that dies away", key: "p", what: "Time of one oscillation", x: steps(0, 30, 150), from: { a: [0.5, 2], t: [6, 20], p: [2, 8], f: [-1.5, 1.5], c: [-0.2, 0.2] }, curve: (x, v) => v.a * Math.exp(-x / v.t) * Math.cos((2 * Math.PI * x) / v.p + v.f) + v.c, noise: even(0.05), said: "150 readings, noise 5%", half: 0.3, most: 1.5 },
  { name: "Michaelis\u2013Menten", key: "Km", what: "Michaelis constant", x: Float64Array.of(0.2, 0.5, 1, 1.5, 2, 3, 5, 8, 12, 20), from: { Vmax: [5, 20], Km: [1, 5] }, curve: (x, v) => (v.Vmax * x) / (v.Km + x), noise: even(0.02), said: "10 points, noise 2%", half: 7, most: 18 },
  { name: "Hill", key: "n", what: "Hill's power", x: steps(0.5, 20, 14), from: { a: [0.5, 2], K: [3, 9], n: [1.2, 4] }, curve: (x, v) => v.a / (1 + (v.K / x) ** v.n), noise: even(0.02), said: "14 points, noise 2%", half: 8, most: 25 },
  { name: "Dose and response, four values", key: "c", what: "Dose half-way", x: doses, from: { a: [0, 0.2], d: [1, 2], c: [1, 20], b: [0.8, 2] }, curve: (x, v) => v.d + (v.a - v.d) / (1 + (x / v.c) ** v.b), noise: even(0.02), said: "12 doses over four powers of ten, noise 2%", half: 7, most: 25 },
  { name: "Langmuir isotherm", key: "K", what: "Constant of a Langmuir isotherm", x: Float64Array.of(1, 2, 4, 7, 11, 16, 25, 40, 60), from: { qmax: [50, 300], K: [0.05, 0.5] }, curve: (x, v) => v.qmax / (1 + 1 / (v.K * x)), noise: even(0.015), said: "9 points, noise 1.5%", half: 7, most: 15 },
  { name: "Arrhenius", key: "Ea", what: "Activation energy", x: Float64Array.of(290, 298, 306, 314, 322, 330, 340, 350), from: { A: [1e9, 1e12], Ea: [45000, 80000] }, curve: (x, v) => v.A * Math.exp(-v.Ea / 8.314463 / x), noise: (y) => 0.04 * y, said: "8 temperatures from 290 to 350 K, noise 4% of each value", weigh: "share", half: 1.5, most: 5 },
  { name: "Two straight lines that meet", key: "x0", what: "Where two straight lines meet", x: steps(0, 12, 16), from: { a: [60, 72], b: [-10, -5], c: [4, 9], x0: [3, 9] }, curve: (x, v) => (x < v.x0 ? v.a + v.b * x : v.a + v.b * v.x0 + (v.b + v.c) * (x - v.x0)), noise: () => 0.4, said: "16 points, noise 0.4 mN/m where the surface tension is about 50", half: 2, most: 10 },
  { name: "Lorentzian band", key: "w", what: "Width of a Lorentzian band", x: steps(480, 600, 121), from: { h: [0.5, 2], x0: [510, 570], w: [6, 25], c: [0, 0.1] }, curve: (x, v) => v.h * v.w ** 2 / (v.w ** 2 + 4 * (x - v.x0) ** 2) + v.c, noise: even(0.02), said: "121 readings, noise 2%", half: 2, most: 7 },
  { name: "Step (sigmoid)", key: "x0", what: "Middle of a step", x: steps(20, 90, 50), from: { a: [-30, -10], b: [-8, 0], x0: [40, 70], w: [1.5, 6] }, curve: (x, v) => (v.a + v.b) / 2 + ((v.b - v.a) / 2) * Math.tanh((x - v.x0) / (2 * v.w)), noise: even(0.02), said: "50 readings, noise 2%", half: 0.4, most: 1.6 },
];

const RUNS = 40;

export function run(): Row[] {
  const rows: Row[] = [];
  const every = LAWS.flatMap(([, laws]) => laws);
  const inside: boolean[] = [];
  let [fits, best] = [0, 0];
  for (const [j, w] of WAYS.entries()) {
    const o = { ...untyped(), formula: every.find((l) => l.name === w.name)!.formula, weigh: w.weigh ?? ("" as const) };
    const u = understand(o, { words: "x", unit: "" });
    if ("problem" in u) throw new Error(u.problem);
    const [pick, noise] = [between(random(701 + j)), normal(801 + j)];
    const off: number[] = [];
    times(RUNS, () => {
      const v = Object.fromEntries(Object.entries(w.from).map(([k, [a, b]]) => [k, k === "A" ? a * (b / a) ** pick(0, 1) : pick(a, b)]));
      const clean = w.x.map((x) => w.curve(x, v));
      const tall = clean.reduce((m, y) => Math.max(m, Math.abs(y)), 0);
      const y = clean.map((q) => (w.weigh === "counts" ? Math.max(0, Math.round(q + w.noise(q, tall) * noise())) : q + w.noise(q, tall) * noise()));
      const r = fitTyped(o, u, w.x, y, false);
      if (typeof r === "string") throw new Error(`${w.name}: ${r}`);
      off.push(percent(r.fit.values[w.key], v[w.key]));
      for (const k of u.names) inside.push(r.fit.found[k].range[0] <= v[k] && v[k] <= r.fit.found[k].range[1]);
      // the best fit is never further from the readings than the truth is
      fits++;
      const far = (f: ArrayLike<number>) => y.reduce((s, q, i) => s + ((q - f[i]) / (w.weigh === "share" ? r.fit.fit[i] : w.weigh === "counts" ? Math.sqrt(Math.max(r.fit.fit[i], 0.25)) : 1)) ** 2, 0);
      if (far(r.fit.fit) <= far(clean) * (1 + 1e-9)) best++;
    });
    rows.push(errors(w.what, `${RUNS} curves, ${w.said}`, off, "%", w.half, w.most));
  }
  rows.push(covered("The 95% ranges of all their values", `the same ${fits} fits, ${inside.length} values`, inside, 0.95, 0.92, 0.98));
  rows.push({ what: "Fits that are at least as close to the readings as the true curve is", cases: "the same", result: `${best} of ${fits}`, limit: "99%", ok: best >= 0.99 * fits });
  return rows;
}
