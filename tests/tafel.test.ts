import { describe, expect, test } from "vitest";
import { errorOf, exchangeOf, reached, REACTIONS, riseOf, startsAt, tafelOf, tafelReport, type About, type Rise } from "../src/core/tafel";
import { plainReport, type Report } from "../src/core/working";
import { exampleCatalysts, polarisation, type Catalyst } from "../src/example-cv";
import { tidy } from "../src/core/types";
import { wrongSums } from "./sums";

const OXYGEN: Catalyst = { up: 1, start: 1.229, slope: 0.06, at10: 0.3 };
const HYDROGEN: Catalyst = { up: -1, start: 0, slope: 0.1, at10: 0.25 };
const riseIn = (o: Catalyst): Rise => {
  const { e, i } = polarisation(o);
  return riseOf(tidy(e, i), o.up) as Rise;
};
const ABOUT: About = { name: "NiFe", density: true, measured: true, reaction: "oer", against: "RHE", volts: 1.229, level: 0.01, corrected: true };
const told = (o: Catalyst, a: Partial<About> = {}, range?: [number, number], back?: Rise) => tafelReport(riseIn(o), { ...ABOUT, ...(o.up < 0 && { reaction: "her", volts: 0 }), ...a }, range, back) as Report;
const fitIn = (o: Catalyst) => tafelOf(riseIn(o), undefined, o.start);
const mV = (v: number | undefined) => 1000 * v!;

describe("the Tafel slope", () => {
  test.each([0.03, 0.04, 0.06, 0.12])("of %f V/decade is found in a clean sweep, of either kind", (slope) => {
    expect(mV(fitIn({ ...OXYGEN, slope })!.slope)).toBeCloseTo(1000 * slope, 0);
    const t = fitIn({ ...HYDROGEN, slope, at10: 0.12 + 2 * slope })!;
    expect(Math.abs(t.slope / slope - 1)).toBeLessThan(0.03);
  });

  test("is taken where neither the charging of the electrode nor a resistance sets the current", () => {
    const t = fitIn({ ...OXYGEN, charge: 5e-5, ohms: 0.5 })!;
    expect(Math.abs(mV(t.slope) - 60)).toBeLessThan(5);
    expect(t.from).toBeGreaterThan(1e-4);
    expect(t.to).toBeLessThan(0.02);
  });

  test("leaves out the peak of something else before the reaction, and a wave that only bends the curve", () => {
    const peak = fitIn({ ...OXYGEN, wave: [1.38, 0.004], charge: 1e-5 })!;
    expect(Math.abs(mV(peak.slope) - 60)).toBeLessThan(6);
    // here the current never falls after the wave
    const o: Catalyst = { ...OXYGEN, slope: 0.04, at10: 0.28, wave: [1.45, 0.0004] };
    const bent = fitIn(o)!;
    expect(Math.abs(mV(bent.slope) - 40)).toBeLessThan(5);
    expect(bent.from).toBeGreaterThan(5e-4);
  });

  test("of a few steady currents", () => {
    const e = [1.42, 1.44, 1.46, 1.48, 1.5, 1.52, 1.54];
    const t = tafelOf(riseOf(tidy(e, e.map((v) => 0.01 * 10 ** ((v - 1.529) / 0.06))), 1) as Rise)!;
    expect(mV(t.slope)).toBeCloseTo(60, 3);
    expect(t.points).toBe(7);
  });

  test("is that of the range that was set", () => {
    const t = tafelOf(riseIn({ ...OXYGEN, ohms: 2 }), [0.02, 0.05])!;
    expect(t.from).toBeGreaterThanOrEqual(0.02);
    expect(t.to).toBeLessThanOrEqual(0.05);
    // the resistance adds ln 10 \u00d7 j \u00d7 R to it
    expect(mV(t.slope)).toBeGreaterThan(60 + 2.3 * 20 * 2);
    expect(tafelOf(riseIn(OXYGEN), [0.0499, 0.05])).toBeNull();
  });

  test("has an error that says how much it changes along the range", () => {
    expect(mV(errorOf(fitIn(OXYGEN)!))).toBeLessThan(0.5);
    expect(mV(errorOf(tafelOf(riseIn({ ...OXYGEN, ohms: 2 }), [0.005, 0.05])!))).toBeGreaterThan(50);
  });
});

describe("the overpotential", () => {
  test("is read where the current passes 10 mA/cm\u00b2", () => {
    expect(mV(reached(riseIn(OXYGEN), 0.01)!.e)).toBeCloseTo(1529, 0);
    expect(mV(reached(riseIn(HYDROGEN), 0.01)!.e)).toBeCloseTo(-250, 0);
    expect(reached(riseIn(OXYGEN), 0.2)).toBeUndefined();
  });

  test("is read after a peak that is as high", () => {
    const at = reached(riseIn({ ...OXYGEN, wave: [1.38, 0.015] }), 0.01)!;
    expect(mV(at.e)).toBeCloseTo(1529, 0);
    expect(at.before).toBeLessThan(1.38);
    expect(told({ ...OXYGEN, wave: [1.38, 0.015] }).cautions.join()).toContain("in a peak before the reaction");
  });

  test("with noise", () => {
    let seed = 5;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5;
    const { e, i } = polarisation(OXYGEN);
    const r = riseOf(tidy(e, i.map((v) => v * (1 + 0.1 * random()))), 1) as Rise;
    expect(Math.abs(mV(reached(r, 0.01)!.e) - 1529)).toBeLessThan(1.5);
  });

  test("needs to know where the reaction would begin", () => {
    expect(startsAt("oer", "RHE", undefined)).toBe(1.229);
    expect(startsAt("her", "RHE", 3)).toBe(0);
    expect(startsAt("oer", "SCE", undefined)).toBeUndefined();
    expect(startsAt("ox", "SCE", 0.4)).toBe(0.4);
    const r = told(OXYGEN, { against: "SCE", volts: undefined });
    expect(r.results[0]).toMatchObject({ name: "Potential at 10 mA cm^{\u22122}", value: "1.529 V vs SCE" });
    expect(r.cautions.join()).toContain("choose RHE and type the pH");
  });
});

describe("the exchange current density", () => {
  test("is where the line meets the start of the reaction", () => {
    const x = exchangeOf(fitIn(HYDROGEN)!, -1, 0);
    expect(Math.abs(Math.log10(x.current / (0.01 * 10 ** -2.5)))).toBeLessThan(0.05);
    const r = told(HYDROGEN);
    expect(r.results.map((q) => q.name)).toContain("Exchange current density j_{0}");
  });

  test("isn\u2019t given from far away", () => {
    const r = told({ ...OXYGEN, slope: 0.03, charge: 5e-5 });
    expect(r.results.map((q) => q.name)).not.toContain("Exchange current density j_{0}");
    expect(r.steps.join()).toContain("decades");
  });
});

describe("what is said beside it", () => {
  const all = (o: Catalyst, a?: Partial<About>, range?: [number, number], back?: Rise) => told(o, a, range, back).cautions.join(" ");

  test("nothing, where nothing is wrong", () => expect(told(OXYGEN).cautions).toEqual([]));

  test("a resistance that is still in the potentials, with what it does", () => {
    expect(all(OXYGEN, { corrected: false })).toContain("each \u03a9 cm^{2} of the solution adds 10 mV to the overpotential");
  });

  test("a range that isn\u2019t straight, or is short", () => {
    expect(all({ ...OXYGEN, ohms: 2 }, {}, [0.003, 0.05])).toContain("isn\u2019t straight");
    expect(all(OXYGEN, {}, [0.01, 0.03])).toContain("only 0.4 of a decade");
  });

  test("a reaction that also runs back", () => expect(all({ ...HYDROGEN, slope: 0.03, at10: 0.03 })).toContain("below 50 mV"));

  test("a current that differs on the way back, and a fast scan", () => {
    const o = { ...OXYGEN, charge: 0.002 };
    expect(all(o, {}, undefined, riseIn({ ...o, charge: -0.002 }))).toMatch(/On the way back the same current flows at 1\.53\d V, 1\d mV more/);
    expect(all(OXYGEN, { rate: 0.05 })).toContain("recorded at 50 mV/s");
    expect(all(OXYGEN, { rate: 0.005 })).toBe("");
  });

  test("an area or a unit that is missing", () => {
    expect(all(OXYGEN, { density: false })).toContain("needs the area of the electrode");
    expect(all(OXYGEN, { density: false, measured: false })).toContain("needs the unit of the current");
    expect(told(OXYGEN, { density: false, measured: false }).results).toHaveLength(1);
  });

  test("a current that is never reached", () => expect(all(OXYGEN, { level: 0.5 })).toContain("doesn\u2019t reach 500 mA cm^{\u22122}"));
});

test("a curve without such a reaction gets no numbers", () => {
  const x = Float64Array.from({ length: 200 }, (_, i) => i / 200);
  const hill = x.map((v) => 1e-5 * Math.exp(-(((v - 0.5) / 0.05) ** 2)));
  expect(riseOf({ x, y: hill }, 1)).toContain("isn\u2019t highest at the high end");
  expect(riseOf({ x, y: hill.map(() => 0) }, 1)).toContain("isn\u2019t highest");
  expect(tafelReport(riseOf({ x, y: x.map((v) => 1e-3 * (1 + 0.1 * v)) }, 1) as Rise, ABOUT)).toContain("less than half a decade");
});

test("the sums in its working add up", () => {
  for (const [o, a] of [[OXYGEN, {}], [HYDROGEN, {}], [{ ...HYDROGEN, start: -0.11 }, { reaction: "red", volts: -0.11 }], [OXYGEN, { density: false }]] as [Catalyst, Partial<About>][]) {
    const { checked, wrong } = wrongSums(plainReport("x", told(o, a)));
    expect(wrong).toEqual([]);
    if (a.density !== false) expect(checked).toBeGreaterThan(0);
  }
});

test("the simulated catalysts come out as they were made", () => {
  const [nickel, cobalt] = exampleCatalysts().map((t) => riseOf(t, REACTIONS.oer.up) as Rise);
  expect(Math.abs(mV(tafelOf(nickel)!.slope) - 41)).toBeLessThan(4);
  expect(Math.abs(mV(tafelOf(cobalt)!.slope) - 62)).toBeLessThan(4);
  // the resistance takes 1.5 mV at this current
  expect(mV(reached(nickel, 0.01)!.e) - 1229).toBeCloseTo(263.4, 0);
});
