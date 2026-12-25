import { capacity, eventsIn, glassOf, meltOf, scanOf } from "../../src/core/calorimetry";
import { lossOf, stagesIn, weighingOf } from "../../src/core/gravimetry";
import type { Trace } from "../../src/core/trace";
import { random } from "../../src/example";
import { dscCurve, tgaCurve } from "../../src/example-heat";
import { between, errors, found, percent, times, type Row } from "../check";

export const title = "DSC and TGA";
export const about = "Simulated runs of polymers at 10 \u00b0C/min, with a sensor that lags behind, and of compounds that lose mass in steps after Arrhenius.";

const trace = (kind: "dsc" | "tga", p: object, yUnit: string): Trace => ({ name: "a", source: "", kind, xUnit: "C", yUnit, exo: "up", warnings: [], id: 1, color: "#000", visible: true, recorded: { scan: "10 \u00b0C/min" }, ...p }) as unknown as Trace;

/** Where a melting peak has its top once the sensor has smeared it, from the same run without noise, less one without the peak. */
function lowest(m: Parameters<typeof dscCurve>[0]["events"][number], seed: number): number {
  const [a, b] = [[m], []].map((events) => dscCurve({ from: 0, to: 290, rate: 10, events, seed, noise: 0 }));
  return a.x[a.y.reduce((low, v, i) => (v - b.y[i] < a.y[low] - b.y[low] ? i : low), 0)];
}

export function run(): Row[] {
  const pick = between(random(801));
  const [middle, step, melts, heat]: number[][] = [[], [], [], []];
  let [glasses, fused, extra] = [0, 0, 0];
  const lag = 5 / 6; // 5 s at 10 °C/min
  times(100, (k) => {
    const g = { at: pick(50, 110), step: pick(0.2, 0.5), wide: [2, 2] as [number, number] };
    const m = { at: pick(170, 240), heat: -pick(20, 100), wide: [pick(4, 7), pick(2, 3)] as [number, number] };
    const c = scanOf(trace("dsc", dscCurve({ from: 0, to: 290, rate: 10, events: [g, m], seed: 900 + k }), "W/g"))!;
    const events = eventsIn(c);
    const soft = events.filter((e) => e.kind === "glass").map((e) => glassOf(c, e.from, e.to)!).find((q) => q && Math.abs(q.middle - g.at) < 5);
    const melt = events.filter((e) => e.kind === "peak").map((e) => meltOf(c, e.from, e.to)!).find((q) => q && Math.abs(q.top - m.at) < 5);
    if (soft) {
      glasses++;
      middle.push(soft.middle - g.at - lag);
      step.push(percent(capacity(soft.step, 10), g.step));
    }
    if (melt) {
      fused++;
      melts.push(melt.top - lowest(m, k));
      heat.push(percent(melt.heat, -m.heat));
    }
    extra += events.length - Number(Boolean(soft)) - Number(Boolean(melt));
  });

  const [lost, fastest]: number[][] = [[], []];
  let [all, seen, wrong] = [0, 0, 0];
  times(100, (k) => {
    let at = pick(90, 160);
    const steps = times(1 + (k % 3), () => {
      const s = { loss: pick(4, 30), at, energy: pick(110, 220) };
      at += pick(170, 240);
      return s;
    });
    const w = weighingOf(trace("tga", tgaCurve({ from: 30, to: 850, rate: 10, steps, seed: 1100 + k }), "%"))!;
    const got = stagesIn(w).map((s) => lossOf(w, s.from, s.to)!);
    all += steps.length;
    wrong += got.filter((q) => !steps.some((s) => Math.abs(s.at - q.fastest) < 15)).length;
    for (const s of steps) {
      const q = got.find((g) => Math.abs(g.fastest - s.at) < 15);
      if (!q) continue;
      seen++;
      lost.push(q.loss - s.loss);
      fastest.push(q.fastest - s.at);
    }
  });
  return [
    found("Glass transitions and melting", "100 DSC runs with one of each", 200, glasses + fused, extra, 0.98, 2),
    errors("Midpoints of the glass transitions", "the same, less the lag of the sensor", middle, "\u00b0C", 0.4, 1.5),
    errors("Steps in the heat capacity", "the same", step, "%", 8, 20),
    errors("Temperatures of the melting peaks", "the same, against the run without noise", melts, "\u00b0C", 0.1, 0.5),
    errors("Heats of melting", "the same", heat, "%", 1, 2),
    found("Mass losses", "100 TGA runs with one to three steps", all, seen, wrong, 0.99, 1),
    errors("How much is lost", "the same, in % of the sample", lost, "%", 0.2, 0.6),
    errors("Where it is fastest", "the same", fastest, "\u00b0C", 1, 6),
  ];
}
