import { passedIn } from "./core/battery";
import { random } from "./example";
import type { Spectrum } from "./core/types";

/*
 * Batteries that are charged and discharged at a constant current between two voltages. The voltage is that of the
 * electrode at the charge that is in its surface, which runs ahead of the rest while a current flows, and the loss over
 * the resistance. A little of each charge goes into the electrolyte and never comes back, and the electrode slowly dies.
 */

export interface Tested {
  name: string;
  /** Active material, in mg. */
  mass: number;
  /** What the electrode can hold, in mAh/g. */
  holds: number;
  /** The share of it that is lost in each cycle. */
  fades: number;
  /** The share of each charge that goes elsewhere, in the first cycle and later. */
  lost: [number, number];
  /** The current of each cycle, in mA/g. */
  currents: number[];
  /** In \u03a9. */
  resistance?: number;
  /** A reading every so many seconds. */
  every?: number;
  /** Only those, and none where the current is switched, which a cycler writes as well. */
  plain?: boolean;
  /** In V. */
  limits?: [number, number];
  noise?: number;
}

/** The voltage of an electrode against lithium with a share `s` of its lithium taken out. */
const voltage = (s: number): number => 3.68 + 0.3 * s + 0.3 * s ** 3 - 0.55 * Math.exp(-28 * s) + 0.12 * Math.exp(-24 * (1 - s)) - 0.015 * Math.tanh((s - 0.42) * 14);
const REST = 300;
const HOUR = 3600;

/** What a cycler writes of it, and the charges in Ah that truly went in and came out. */
export function cellTest(o: Tested): { t: number[]; v: number[]; amps: number[]; passed: number[]; truth: { into: number; out: number }[] } {
  const { mass, holds, fades, lost, currents, resistance = 45, every = 120, plain = false, limits = [2.8, 4.3], noise = 3e-4 } = o;
  const next = random(311);
  const shake = () => noise * 2 * (next() + next() + next() - 1.5);
  const [t, v, amps, passed]: number[][] = [[], [], [], []];
  const truth: { into: number; out: number }[] = [];
  let [now, gone, inside] = [0, 0, 0.004];
  const write = (volts: number, a: number) => {
    t.push(now / HOUR);
    v.push(Number((volts + shake()).toFixed(4)));
    amps.push(a);
    passed.push(gone);
  };
  const step = 2;
  const rest = (from: number) => {
    for (let since = step; since <= REST; since += step) {
      now += step;
      if ((since === step && !plain) || since % 100 === 0) write(voltage(inside) + (from - voltage(inside)) * Math.exp(-since / 50), 0);
    }
  };
  write(voltage(inside), 0);
  currents.forEach((each, n) => {
    const size = (holds * mass * (1 - fades) ** n) / 1e6;
    const a = (each * mass) / 1e6;
    const halves = [1, -1].map((way) => {
      const useful = way > 0 ? 1 - lost[n ? 1 : 0] : 1;
      // the surface is ahead of the rest by more at a higher current
      const ahead = (way * 0.16 * each) / holds;
      const volts = (s: number) => voltage(Math.min(1.02, Math.max(-0.02, s + ahead))) + way * a * resistance;
      const over = (s: number) => (way > 0 ? volts(s) >= limits[1] || s >= 1 : volts(s) <= limits[0] || s + ahead <= -0.02);
      const began = gone;
      let since = 0;
      while (!over(inside)) {
        now += step;
        since += step;
        gone += (way * a * step) / HOUR;
        inside += (way * useful * a * step) / HOUR / size;
        if (since % every === 0 || (!plain && (since === step || over(inside)))) write(volts(inside), way * a);
      }
      rest(volts(inside));
      return Math.abs(gone - began);
    });
    truth.push({ into: halves[0], out: halves[1] });
  });
  return { t, v, amps, passed, truth };
}

/** Two electrodes of a cathode material, one of them with a coating that protects it. */
export function exampleBattery(): Spectrum[] {
  const currents = Array.from({ length: 40 }, (_, n) => (n < 2 ? 20 : 100));
  const make = (o: Omit<Tested, "currents">): Spectrum => {
    const { t, v, amps, passed } = cellTest({ ...o, currents });
    const [x, flows] = [Float64Array.from(t), Float64Array.from(amps)];
    return { name: o.name, source: "Battery example", kind: "bat", x, y: Float64Array.from(v), xUnit: "h", yUnit: "V", cycling: { amps: flows, ...counted(x, flows, passed) }, recorded: { mass: `${o.mass} mg`, simulated: true }, warnings: [] };
  };
  return [
    make({ name: "NMC 811", mass: 10.4, holds: 205, fades: 0.0042, lost: [0.11, 0.005] }),
    make({ name: "NMC 811, coated", mass: 9.8, holds: 201, fades: 0.0011, lost: [0.09, 0.0015] }),
  ];
}
const counted = (x: Float64Array, amps: Float64Array, passed: number[]) => {
  const { passed: all, counted: agrees } = passedIn(x, amps, [Float64Array.from(passed)]);
  return { passed: all, counted: agrees };
};
