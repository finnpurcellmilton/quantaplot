import { rateCurve, weighingOf, widthFor } from "./core/gravimetry";
import type { Spectrum } from "./core/types";
import { normal } from "./example";

/*
 * Curves of thermal analysis: a polyester that is heated, cooled and heated again in a calorimeter, and a salt that falls
 * apart in three steps on a thermobalance.
 */

const R = 8.314462618;

/** Something that happens in a calorimeter. Heats are in J/g, and those that are set free are above zero. */
interface Event {
  at: number;
  /** For a glass transition: the step in the heat capacity, in J/(g K). */
  step?: number;
  heat?: number;
  /** Width in \u00b0C to both sides of the top. */
  wide: [number, number];
}

/** A curve of a calorimeter in W/g, with heat that is set free pointing up. */
export function dscCurve(o: { from: number; to: number; rate: number; events: Event[]; lag?: number; noise?: number; seed?: number }): { x: Float64Array; y: Float64Array; clock: Float64Array } {
  const { from, to, rate, events, lag = 5, noise = 0.0012, seed = 1 } = o;
  const random = normal(seed);
  const way = Math.sign(to - from);
  const pace = (way * rate) / 60;
  const n = Math.round(Math.abs((to - from) / pace));
  const [x, y, clock] = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
  let seen = 0;
  for (let i = 0; i < n; i++) {
    const T = from + pace * i;
    let cp = 1.05 + 0.0028 * T;
    let free = 0;
    for (const e of events) {
      const s = e.wide[T < e.at ? 0 : 1];
      if (e.step) cp += e.step / (1 + Math.exp(-(T - e.at) / s));
      // two halves of a bell, of which the area is the heat
      else free += ((e.heat! * Math.abs(pace)) / (Math.sqrt(Math.PI / 2) * (e.wide[0] + e.wide[1]))) * Math.exp(-(((T - e.at) / s) ** 2) / 2);
    }
    // heat needs a while to get from the sample to the sensor, and from the oven to the sample when the ramp starts
    seen += (free - cp * pace - seen) * (1 - Math.exp(-1 / lag));
    [x[i], y[i], clock[i]] = [T, seen + noise * random(), i];
  }
  return way > 0 ? { x, y, clock } : { x: x.reverse(), y: y.reverse(), clock: clock.reverse() };
}

/** Polyester that was quenched from the melt, so it crystallises only when it is heated. */
export function exampleDsc(): Spectrum[] {
  const runs: [string, Parameters<typeof dscCurve>[0]][] = [
    ["first heating", { from: 25, to: 285, rate: 10, seed: 3, events: [{ at: 76, step: 0.36, wide: [1.4, 1.4] }, { at: 131, heat: 31, wide: [4.5, 5.5] }, { at: 251, heat: -43, wide: [6.5, 2.6] }] }],
    ["cooling", { from: 285, to: 25, rate: 10, seed: 4, events: [{ at: 74, step: 0.19, wide: [2.4, 2.4] }, { at: 197, heat: 44, wide: [7, 3.8] }] }],
    ["second heating", { from: 25, to: 285, rate: 10, seed: 5, events: [{ at: 79, step: 0.17, wide: [2.3, 2.3] }, { at: 249, heat: -42, wide: [7.5, 2.8] }] }],
  ];
  return runs.map(([name, o]) => ({
    name: `PET, ${name}`, source: "Example", kind: "dsc", ...dscCurve(o), xUnit: "C", yUnit: "W/g", exo: "up", ...(o.to < o.from && { down: true }),
    recorded: { simulated: true, scan: "10 \u00b0C/min", mass: "6.4 mg", gas: "nitrogen" }, warnings: [],
  }));
}

/** A step in which part of the mass leaves at a rate that follows Arrhenius. */
interface Going {
  /** In % of the mass at the beginning. */
  loss: number;
  /** Where it is fastest, in \u00b0C. */
  at: number;
  /** In kJ/mol. */
  energy: number;
}

/** The mass on a thermobalance in %. */
export function tgaCurve(o: { from: number; to: number; rate: number; steps: Going[]; noise?: number; seed?: number }): { x: Float64Array; y: Float64Array; clock: Float64Array } {
  const { from, to, rate, steps, noise = 0.008, seed = 1 } = o;
  const random = normal(seed);
  const pace = rate / 60;
  const EVERY = 3;
  const n = Math.round((to - from) / pace / EVERY);
  const [x, y, clock] = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
  const left = steps.map(() => 1);
  // the rate constant that has its highest rate at this temperature (Kissinger)
  const laws = steps.map(({ at, energy }) => {
    const [T, E] = [at + 273.15, 1000 * energy];
    return (now: number) => ((pace * E) / (R * T * T)) * Math.exp((E / R) * (1 / T - 1 / now));
  });
  for (let i = 0; i < n; i++) {
    const T = from + pace * EVERY * i;
    [x[i], clock[i]] = [T, EVERY * i];
    y[i] = 100 - steps.reduce((s, { loss }, k) => s + loss * (1 - left[k]), 0) + noise * random();
    laws.forEach((k, j) => (left[j] *= Math.exp(-EVERY * k(T + 273.15 + (pace * EVERY) / 2))));
  }
  return { x, y, clock };
}

/** Calcium oxalate monohydrate, which many laboratories check a thermobalance with. It gives off water, then CO and then CO\u2082. */
export function exampleTga(): Spectrum[] {
  const whole = 146.111;
  const curve = tgaCurve({ from: 30, to: 900, rate: 10, seed: 8, steps: [{ loss: (100 * 18.015) / whole, at: 168, energy: 92 }, { loss: (100 * 28.01) / whole, at: 497, energy: 270 }, { loss: (100 * 44.009) / whole, at: 742, energy: 215 }] });
  const mass: Spectrum = { name: "CaC_{2}O_{4}\u00b7H_{2}O", source: "Example", kind: "tga", ...curve, xUnit: "C", yUnit: "%", recorded: { simulated: true, scan: "10 \u00b0C/min", mass: "9.8 mg", gas: "nitrogen" }, warnings: [] };
  const slope = widthFor(weighingOf(mass));
  return [mass, { name: `${mass.name} (DTG)`, source: "Example", kind: "dtg", ...rateCurve(mass, slope), xUnit: "C", yUnit: "%/C", slope, recorded: mass.recorded, warnings: [] }];
}
