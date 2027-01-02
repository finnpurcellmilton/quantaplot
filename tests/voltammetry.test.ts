import { describe, expect, test } from "vitest";
import { ampsIn, ANOTHER, asElectric, converted, electrodeOf, ELECTRODES, fittingUnit, givesOf, NERNST, turnedSo, voltsIn, voltsLabel, voltsOf } from "../src/core/currents";
import { toCsv } from "../src/core/csv";
import { cellIn, cellOf, cellReport, efficiency, idealFill } from "../src/core/device";
import { unlike, yLabel } from "../src/core/labels";
import { inShort, preparation, prepare, setPrep, tidyPrep, type Prep, type Preparable } from "../src/core/prepare";
import { backOf, coefficientOf, diffusionOf, rateFit, rateOf, ratePoint, rateReport, redoxOf, redoxReport, type RatePoint } from "../src/core/redox";
import { cyclesIn, sweepsApart } from "../src/core/sweeps";
import type { Spectrum } from "../src/core/types";
import { conventionOf, loopOf, redoxPeaks, type Way } from "../src/core/voltammetry";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { caption, methods, type Shown } from "../src/core/writeup";
import { exampleCv, voltammogram, type Cell } from "../src/example-cv";
import { cellTest } from "../src/example-battery";
import { openFile } from "../src/readers";
import { rateText } from "../src/readers/columns";
import type { Info, OpenFile } from "../src/readers/openreadout";
import { isPotentiostat, readPotentiostat } from "../src/readers/potentiostat";
import { engine } from "./engine";

const CELL: Cell = { half: 0.4, D: 1e-5, c: 1e-6, area: 0.0707, rate: 0.1, turns: [0, 0.8, 0] };
const waysOf = (o: Partial<Cell> = {}, add: (i: number, e: number) => number = () => 0): Way[] => {
  const { e, i } = voltammogram({ ...CELL, ...o });
  return cyclesIn(e, i.map((v, k) => v + add(k, e[k])))!.sweeps;
};
const turned = (ways: Way[]): Way[] => ways.map((w) => ({ ...w, y: w.y.map((v) => -v) }));
/** What Randles and \u0160ev\u010d\u00edk say the peak current is. */
const should = (o: Partial<Cell> = {}) => {
  const { D, c, area, rate } = { ...CELL, ...o };
  return 2.69e5 * area * Math.sqrt(D * rate) * c;
};
const ABOUT = { name: "Ferrocene", density: false, measured: true, scan: "100 mV/s" };

describe("what titles say", () => {
  test("potentials and voltages", () => {
    const say = (t: string) => {
      const v = voltsIn(t);
      return v && [v.kind, v.scale, v.against];
    };
    expect(say("Potential (V)")).toEqual(["cv", 1, undefined]);
    expect(say("Ewe/mV")).toEqual(["cv", 1e-3, undefined]);
    expect(say("E vs. Ag/AgCl (V)")).toEqual(["cv", 1, "Ag/AgCl"]);
    expect(say("Potential (V vs Ag/AgCl (3 M KCl))")).toEqual(["cv", 1, "Ag/AgCl (3 M KCl)"]);
    expect(say("E / V vs. SCE")).toEqual(["cv", 1, "SCE"]);
    expect(say("Vf (V vs. Ref.)")).toEqual(["cv", 1, undefined]);
    expect(say("Voltage (V)")).toEqual(["iv", 1, undefined]);
    expect(say("V")).toBeNull();
    expect(["Energy (eV)", "Time (s)", "Volume (mL)", "Wavelength (nm)", "E (kJ/mol)"].map(say)).toEqual([null, null, null, null, null]);
  });

  test("currents, in A or A/cm\u00b2", () => {
    const say = (t: string) => {
      const v = ampsIn(t);
      return v && [v.per, v.scale && Number(v.scale.toPrecision(6))];
    };
    expect(say("Current (\u00b5A)")).toEqual([false, 1e-6]);
    expect(say("<I>/mA")).toEqual([false, 1e-3]);
    expect(say("J (mA/cm\u00b2)")).toEqual([true, 1e-3]);
    expect(say("Current density (mA cm-2)")).toEqual([true, 1e-3]);
    expect(say("J (A m^-2)")).toEqual([true, 1e-4]);
    expect(say("Current")).toEqual([false, undefined]);
    expect(["Absorbance", "Charge (mA h)", "Power (mW)", "Capacitance (F)", "Time (s)"].map(say)).toEqual([null, null, null, null, null]);
  });

  test("powers of ten beside the unit", () => {
    const micro = ["Current (10^-6 A)", "Current (1e-6 A)", "Current/1e-6A", "Current (x10^-6 A)", "I (\u00d710\u207b\u2076 A)", "Current (10-6 A)", "Current / 10^{\u22126} A", "Current (10**-6 A)", "Current (10^-3 mA)", "WE(1).Current [1E-6 \u00b7 A]", "Current (1 x 10^-6 A)"];
    expect(micro.map((t) => Number(ampsIn(t)?.scale?.toPrecision(6)))).toEqual(micro.map(() => 1e-6));
    expect([ampsIn("Current/1e-5A"), ampsIn("j / 10\u207b\u00b3 A cm\u207b\u00b2"), ampsIn("J (10^-3 A m^-2)")].map((v) => [v!.per, Number(v!.scale!.toPrecision(6))])).toEqual([[false, 1e-5], [true, 1e-3], [true, 1e-7]]);
    expect([voltsIn("Potential (10^-3 V)"), voltsIn("E / 1e-3 V vs. Ag/Ag\u207a")].map((v) => [v!.scale, v!.against])).toEqual([[1e-3, undefined], [1e-3, "Ag/Ag\u207a"]]);
    // these can be read in two ways, so nobody knows the unit
    const odd = ["Current x 10^6 (A)", "Current (A x 10^-6)", "Current (A) x10^-6", "Current (10E-6 A)", "Current \u00d7 1000 (mA)", "1e6*Current (A)", "Current (10^3 A)"];
    expect(odd.map((t) => ampsIn(t))).toEqual(odd.map(() => ({ per: false, odd: true })));
    expect([voltsIn("Potential x 1000 (V)"), ampsIn("10^6 I / A")]).toEqual([null, null]);
    // and these have nothing to do with the unit
    expect(["Current (mA), 10^-3 M Fe", "10 mV/s, current (mA)", "Current (mA) 1e-3 mol/L"].map((t) => ampsIn(t)?.scale)).toEqual([1e-3, 1e-3, 1e-3]);
    const s: Spectrum = { name: "a", source: "a.txt", kind: "other", x: Float64Array.of(0, 1), y: Float64Array.of(2, 3), xUnit: "other", yUnit: "", xTitle: "Potential (V)", yTitle: "Current (10^-6 A)", warnings: [] };
    expect([asElectric(s).yUnit, Number(asElectric(s).y[0].toPrecision(6)), asElectric(s).warnings]).toEqual(["A", 2e-6, []]);
    const two = asElectric({ ...s, yTitle: "Current x 10^6 (A)" });
    expect([two.kind, two.yUnit, two.y[0], two.warnings.join()]).toEqual(["cv", "", 2, "The power of ten in \u201cCurrent x 10^6 (A)\u201d can be read in two ways. Choose the unit of the current in the list, and check how large it is."]);
  });

  test("a table whose titles say something else is left alone", () => {
    const s = (xTitle: string, yTitle: string): Spectrum => ({ name: "a", source: "a.txt", kind: "other", x: Float64Array.of(0, 1), y: Float64Array.of(2, 3), xUnit: "other", yUnit: "", xTitle, yTitle, warnings: [] });
    expect(asElectric(s("Voltage (V)", "Luminance (cd/m2)")).kind).toBe("other");
    expect(asElectric(s("Time (s)", "Current (A)")).kind).toBe("other");
    const iv = asElectric(s("Bias (mV)", "Current (nA)"));
    expect([iv.kind, iv.xUnit, iv.yUnit, iv.x[1], Number(iv.y[0].toPrecision(6)), iv.xTitle]).toEqual(["iv", "V", "A", 1e-3, 2e-9, undefined]);
  });

  test("units that suit the currents, and titles of the axes", () => {
    expect([[3e-6, false], [2e-3, true], [4e-9, false], [6e-5, true], [2e-6, true], [0, false]].map(([v, d]) => fittingUnit(v as number, d as boolean))).toEqual(["\u03bcA", "mA", "nA", "mA", "\u03bcA", "A"]);
    const cv = { kind: "cv" as const, xUnit: "V" as const, yUnit: "A" };
    expect(voltsLabel([{ ...cv, recorded: { reference: "SCE" } }, { ...cv, recorded: { reference: "SCE" } }])).toBe("Potential (V vs SCE)");
    expect(voltsLabel([{ ...cv, recorded: { reference: "SCE" } }, cv])).toBe("Potential (V)");
    expect(voltsLabel([{ ...cv, kind: "iv" }])).toBe("Voltage (V)");
    expect(unlike([cv, { ...cv, yUnit: "A/cm2" }])).toBe(true);
    // divided by its area, the first one is a current density as well
    expect(unlike([{ ...cv, prep: { area: 0.07 } }, { ...cv, yUnit: "A/cm2" }])).toBe(false);
    expect(yLabel(["cv"], "none", false, ["A/cm2"])).toBe("Current density");
  });

  test("scan rates", () => {
    expect(["100 mV/s", "0.1 V/s", "20 mV s-1", "CV_50mVs-1_02", "ferrocene 200 mV s\u207b\u00b9", "5 V", undefined].map(rateOf)).toEqual([0.1, 0.1, 0.02, 0.05, 0.2, undefined, undefined]);
    // with a mark between the thousands, or a decimal comma
    expect(["1,000 mV/s", "CV, 2,500 mV/s", "10'000 mV/s", "1\u202f500 mV/s", "0,1 V/s", "2,5 mV/s", "1.000,5 mV/s", "sample 3, 100 mV/s", "1,250 V/s", "10,20,50 mV/s", "0 mV/s"].map(rateOf)).toEqual([1, 2.5, 10, 1.5, 0.1, 0.0025, 1.0005, 0.1, undefined, undefined, undefined]);
    // from readings, so next to a round number
    expect([0.0997, 0.05012, 0.0167, 0.00123, 42.6].map(rateText)).toEqual(["100 mV/s", "50 mV/s", "16.7 mV/s", "1.23 mV/s", "42600 mV/s"]);
  });
});

describe("the peaks of a voltammogram", () => {
  test("a reversible couple gives the numbers of the textbook", () => {
    const { rows, sign, over } = redoxOf(waysOf());
    expect([rows.length, sign, over]).toEqual([1, 1, false]);
    const { ox, red, couple } = rows[0];
    expect(couple!.half).toBeCloseTo(0.4, 2);
    expect(couple!.apart).toBeGreaterThan(0.056);
    expect(couple!.apart).toBeLessThan(0.062);
    expect(ox!.height / should()).toBeCloseTo(1, 1.7);
    expect(red!.height / ox!.height).toBeCloseTo(1, 1.5);
    expect(backOf(couple!)).toEqual({ value: red!.height / ox!.height, nicholson: false });
    expect([couple!.first, red!.under, Math.abs(ox!.e - ox!.half!) > 0.052, Math.abs(ox!.e - ox!.half!) < 0.062]).toEqual(["ox", "decay", true, true]);
  });

  test("many peaks in one sweep are all measured, and noise is left out and counted", () => {
    const of = (n: number) => {
      const each = Array.from({ length: n }, (_, k) => voltammogram({ ...CELL, half: 0.3 + 0.4 * k, turns: [0, 0.2 + 0.4 * n, 0], step: 0.004 }));
      return redoxOf(cyclesIn(each[0].e, each[0].i.map((_, k) => each.reduce((s, q) => s + q.i[k], 0)))!.sweeps);
    };
    const [ten, more] = [of(10), of(14)];
    expect([ten.rows.length, ten.rows.every((r) => r.couple && Math.abs(r.ox!.height / should() - 1) < 0.06), ten.others]).toEqual([10, true, 0]);
    expect([more.peaks.length, more.others]).toEqual([16, 12]);
    // a hum of 3% of the peak on the current of a single couple
    const hum = redoxOf(waysOf({}, (_, e) => 0.03 * should() * Math.sin((2 * Math.PI * e) / 0.03)));
    expect([hum.rows.length, hum.rows[0].couple !== undefined, hum.others > 16]).toEqual([1, true, true]);
  });

  test("the convention doesn't matter, and is told from the curve", () => {
    const [a, b] = [redoxOf(waysOf()).rows[0], redoxOf(turned(waysOf()))];
    expect([b.sign, b.over]).toEqual([-1, true]);
    expect(b.rows[0].couple!.half).toBeCloseTo(a.couple!.half, 6);
    expect(b.rows[0].ox!.height).toBeCloseTo(a.ox!.height, 12);
    expect(b.rows[0].ox!.top).toBeCloseTo(-a.ox!.top, 12);
    // the same there and back, as for a diode
    const x = Float64Array.from({ length: 50 }, (_, i) => i / 50);
    expect(loopOf([{ x, y: x, down: false }, { x, y: x, down: true }])).toBe(0);
    // one that was settled counts more than what the curve looks like
    expect(redoxOf(waysOf(), { sign: -1 }).over).toBe(true);
  });

  /** A curve there and back from what flows at each potential, in mA. */
  const loop = (from: number, to: number, up: (e: number) => number, back: (e: number) => number): Way[] => {
    const x = Float64Array.from({ length: 251 }, (_, i) => from + ((to - from) * i) / 250);
    return [false, true].map((down) => ({ x, y: x.map((e) => 1e-3 * (down ? back : up)(e)), down }));
  };
  test("oxidation belongs to the high potentials, also where more current flows on the way back", () => {
    const rise = (e: number, at: number) => 1 / (1 + Math.exp((e - at) / 0.03));
    const curves = {
      "oxygen evolution": loop(1.2, 1.7, (e) => 0.05 + 10 ** ((e - 1.6) / 0.06), (e) => -0.05 + 1.2 * 10 ** ((e - 1.6) / 0.06)),
      "oxygen reduction": loop(0.1, 1.05, (e) => 0.05 - 6 * rise(e, 0.88), (e) => -0.05 - 6 * rise(e, 0.85)),
      "hydrogen evolution": loop(-0.35, 0, (e) => 0.05 - 0.04 * 10 ** (-e / 0.12), (e) => -0.05 - 0.03 * 10 ** (-e / 0.12)),
    };
    for (const ways of Object.values(curves)) {
      expect([conventionOf(ways), conventionOf(turned(ways)), ...ways.map((w) => conventionOf([w]))]).toEqual([1, -1, 1, 1]);
    }
    // without a slope, what lies between the two ways tells
    const charged = loop(0, 0.8, (e) => 0.05 + 1e-4 * e, () => -0.05);
    expect([conventionOf(charged), conventionOf(turned(charged))]).toEqual([1, -1]);
  });

  test("a scan that begins with a reduction", () => {
    const { rows } = redoxOf(waysOf({ oxidised: true, half: -0.8, turns: [-0.4, -1.2, -0.4] }));
    expect(rows).toHaveLength(1);
    expect([rows[0].couple!.first, rows[0].couple!.half.toFixed(2)]).toEqual(["red", "-0.80"]);
    expect(rows[0].red!.height / should()).toBeCloseTo(1, 1.7);
    const said = redoxReport(ABOUT, redoxOf(waysOf({ oxidised: true, half: -0.8, turns: [-0.4, -1.2, -0.4] })), rows[0]);
    expect(said.results.map((r) => r.name)).toContain("i_{pa}/i_{pc}");
    expect(said.steps.join()).toContain("reduced is oxidised");
  });

  test("a trace with no name but its scan rate leaves the sample to be filled in", () => {
    const r = redoxOf(waysOf({}));
    const of = (name: string) => redoxReport({ ...ABOUT, name }, r, r.rows[0]).written.result;
    expect(of("Ferrocene")).toMatch(/^Ferrocene shows a redox couple .* at 100 mV\/s\.$/);
    expect(of("100 mV/s")).toMatch(/^At 100 mV\/s, \[sample\] shows a redox couple /);
    expect(of("100 mV/s").match(/100 mV/g)).toHaveLength(1);
  });

  test("the current that charges the electrode, and noise, change little", () => {
    let seed = 5;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
    const { rows } = redoxOf(waysOf({ capacitance: 5e-6 }, () => 6e-7 * random()));
    expect(rows).toHaveLength(1);
    expect(rows[0].couple!.half).toBeCloseTo(0.4, 2);
    expect(Math.abs(rows[0].ox!.height / should() - 1)).toBeLessThan(0.05);
  });

  test("what reacts on doesn't come back", () => {
    const some = redoxOf(waysOf({ decay: 0.1 })).rows[0];
    expect(backOf(some.couple!).value).toBeCloseTo(0.7, 1);
    expect(redoxReport(ABOUT, redoxOf(waysOf({ decay: 0.1 })), some).cautions.join()).toContain("Less comes back than went");
    const none = redoxOf(waysOf({ decay: 100 }));
    expect([none.rows.length, none.rows[0].red, none.rows[0].couple]).toEqual([1, undefined, undefined]);
    const said = redoxReport(ABOUT, none, none.rows[0]);
    expect(said.cautions.join()).toContain("No cathodic peak belongs to this one");
    expect(said.written.result).toContain("without a corresponding cathodic peak");
  });

  test("a slow exchange or a resistance moves the peaks apart, and that is said", () => {
    for (const o of [{ k: 1e-3 }, { resistance: 3000 }]) {
      const r = redoxOf(waysOf(o));
      expect(r.rows[0].couple!.apart).toBeGreaterThan(0.09);
      expect(redoxReport(ABOUT, r, r.rows[0]).cautions.join()).toContain("Ferrocene in the same cell tells which");
    }
    const wide = redoxOf(waysOf({ k: 1e-4, turns: [-0.4, 1.2, -0.4] }));
    expect(redoxReport(ABOUT, wide, wide.rows[0]).written.result).toMatch(/ shows an oxidation at ~\{E\}_\{p\} = [\d.]+ V.* and, on the reverse scan, a reduction at \S+ V, with a peak separation of \d{3} mV\.$/);
  });

  test("two couples stay apart, and each cycle has its own", () => {
    const [a, b] = [voltammogram({ ...CELL, half: 0.2, turns: [-0.2, 1, -0.2] }), voltammogram({ ...CELL, half: 0.65, turns: [-0.2, 1, -0.2] })];
    const two = redoxOf(cyclesIn(a.e, a.i.map((v, k) => v + b.i[k]))!.sweeps);
    expect(two.rows.map((r) => r.couple?.half.toFixed(2))).toEqual(["0.20", "0.65"]);
    const more = redoxOf(waysOf({ turns: [0, 0.8, 0, 0.8, 0] }));
    expect(more.rows.map((r) => [r.cycle, r.couple?.half.toFixed(2)])).toEqual([[1, "0.40"], [2, "0.40"]]);
    // only the second cycle is on the figure
    expect(redoxOf(waysOf({ turns: [0, 0.8, 0, 0.8, 0] }), {}, (w) => w > 1).rows.map((r) => r.cycle)).toEqual([2]);
  });

  test("a level current has no peaks, and spikes are limited", () => {
    const flat = waysOf({ c: 1e-12, capacitance: 1e-6 });
    expect(redoxOf(flat).rows).toEqual([]);
    const x = Float64Array.from({ length: 400 }, (_, i) => i / 400);
    const spiky = [{ x, y: x.map((_, i) => (i % 10 === 0 ? 1 + (i % 37) / 50 : 0)), down: false }];
    expect(redoxPeaks(spiky, 1).length).toBeLessThanOrEqual(8);
  });

  test("a baseline that was dragged is used, and said", () => {
    const o = { typed: [{ e: 0.43, ox: true, range: [0.05, 0.2] as [number, number] }] };
    const r = redoxOf(waysOf(), o);
    expect([r.rows[0].ox!.typed, r.rows[0].ox!.range.map((v) => Number(v.toFixed(3)))]).toEqual([true, [0.05, 0.2]]);
    expect(redoxReport(ABOUT, r, r.rows[0]).steps.join()).toContain("The straight line that you put through the current from 0.050 to 0.200 V");
  });

  test("where the second peak has no level current before it, Nicholson's formula gives the ratio", () => {
    // it turns 60 mV behind the peak, and nothing is level before the reduction
    const near = redoxOf(waysOf({ turns: [0, 0.5, 0] })).rows[0].couple!;
    expect(near.red.short).toBe(true);
    const back = backOf(near);
    expect(back.nicholson).toBe(true);
    expect(back.value).toBeGreaterThan(0.85);
    expect(back.value).toBeLessThan(1.15);
    expect(backOf(redoxOf(waysOf()).rows[0].couple!).nicholson).toBe(false);
  });

  /**
   * How high each peak is found, as a share of what it truly is: the current there, less what would flow if the
   * potential had gone on instead of turning before that peak, both without the current that charges the electrode.
   */
  const found = (o: Partial<Cell>, add?: (i: number, e: number) => number) => {
    const cell = { step: 0.004, ...o };
    const { turns } = { ...CELL, ...cell };
    const pure = { ...CELL, ...cell, capacitance: 0 };
    const all = voltammogram(pure);
    const ends = turns.map((_, t) => Math.round(turns.slice(1, t + 1).reduce((s, v, q) => s + Math.abs(v - turns[q]), 0) / cell.step));
    const true_ = turns.slice(1).map((to, t) => {
      const way = Math.sign(to - turns[t]);
      const leg = Array.from({ length: ends[t + 1] - ends[t] }, (_, q) => ends[t] + q);
      const top = leg.reduce((m, q) => (way * all.i[q] > way * all.i[m] ? q : m));
      const on = t ? voltammogram({ ...pure, turns: [...turns.slice(0, t), turns[t] - way * Math.abs(to - turns[t])] }).i[top] : 0;
      return way * (all.i[top] - on);
    });
    const { rows } = redoxOf(waysOf(cell, add));
    return rows.flatMap((r) => [r.ox, r.red]).map((p, k) => (p ? p.height / true_[k] : 0));
  };

  test("the way back is measured right however soon the scan turns, and with slow electrons", () => {
    for (const o of [{ turns: [0, 0.5, 0] }, { k: 0.005, turns: [0, 0.54, 0] }, { k: 0.002, turns: [0, 0.6, 0] }]) {
      for (const share of found(o)) expect(Math.abs(share - 1)).toBeLessThan(0.03);
    }
    // slow electrons stop to flow the one way long before they flow the other, which isn't a level
    for (const share of found({ k: 5e-4, turns: [0, 0.64, -0.2], capacitance: 1e-5 })) expect(Math.abs(share - 1)).toBeLessThan(0.04);
    // the current that charges the electrode turns with the scan, and an offset doesn't
    for (const share of found({ turns: [0, 0.53, 0], capacitance: 5e-6 }, () => 0.1 * should())) expect(Math.abs(share - 1)).toBeLessThan(0.05);
  });

  test("later cycles stand on the falling current of those before", () => {
    const shares = found({ k: 0.005, turns: [0.05, 0.6, 0.05, 0.6, 0.05] });
    expect(shares).toHaveLength(4);
    for (const share of shares) expect(share).toBeCloseTo(1, 1.5);
  });

  test("a second couple stands on the falling current of the first, and no formula that knows only one is used", () => {
    for (const apart of [0.25, 0.4, 0.55]) {
      const [a, b] = [0.2, 0.2 + apart].map((half) => voltammogram({ ...CELL, half, turns: [-0.1, 1, -0.1], step: 0.004 }));
      const r = redoxOf(cyclesIn(a.e, a.i.map((v, k) => v + b.i[k]))!.sweeps);
      expect(r.rows).toHaveLength(2);
      for (const { ox, red, couple } of r.rows) {
        expect(ox!.height / should()).toBeCloseTo(1, 1.5);
        expect(red!.height / should()).toBeCloseTo(1, 1.5);
        expect(couple!.ratio).toBeUndefined();
      }
      expect(redoxReport(ABOUT, r, r.rows[1]).cautions.join()).not.toContain("Less comes back");
      expect(redoxReport(ABOUT, r, r.rows[1]).written.method.map((m) => m.text)).toEqual([
        "Half-wave potentials were calculated as the mean of the anodic and cathodic peak potentials, ~{E}_{1/2} = (~{E}_{pa} + ~{E}_{pc})/2.",
        "Peak currents were measured from extrapolated baselines: a straight line through the current before the peak or, where another peak came before, the diffusion-controlled decay of the current of that peak.",
      ]);
    }
  });

  test("a scan that starts near its peak shows no level current, and nearly the right height", () => {
    const { ox } = redoxOf(waysOf({ turns: [0.28, 0.8, 0] })).rows[0];
    expect([ox!.short, ox!.stands]).toEqual([true, "first"]);
    expect(Math.abs(ox!.height / should() - 1)).toBeLessThan(0.05);
  });

  test("less comes back only where some is lost: neither slow electrons nor an offset of the current are called that", () => {
    const slow = redoxOf(waysOf({ k: 2e-4, turns: [-0.1, 1, -0.4], step: 0.004 }));
    expect(slow.rows[0].couple!.apart).toBeGreaterThan(0.35);
    const off = redoxOf(waysOf({ turns: [0, 0.5, 0] }, () => 0.1 * should()));
    // an offset would make Nicholson's value 0.8
    expect(off.rows[0].couple!.ratio).toBeUndefined();
    for (const r of [slow, off]) expect(redoxReport(ABOUT, r, r.rows[0]).cautions.join()).not.toContain("Less comes back");
    expect(backOf(off.rows[0].couple!).value).toBeCloseTo(1, 1.3);
  });

  test("energies from the onset, with ferrocene as the scale", () => {
    const r = redoxOf(waysOf());
    const on = r.rows[0].ox!.onset!;
    expect(on).toBeGreaterThan(0.33);
    expect(on).toBeLessThan(0.38);
    const said = redoxReport({ ...ABOUT, energy: { ferrocene: 0.1, below: 4.8 } }, r, r.rows[0]);
    expect(said.results.find((q) => q.name === "E_{HOMO}")!.value).toBe(`\u2212${(on - 0.1 + 4.8).toFixed(2)} eV`);
    expect(said.cautions.join()).toContain("Always say which value was used");
    expect(said.written.result).toContain(`, which gives a HOMO energy of \u2212${(on - 0.1 + 4.8).toFixed(2)} eV.`);
    expect(said.written.method.at(-1)!.text).toBe("The HOMO energy was estimated from the onset potential of the oxidation as ~{E}_{HOMO} = \u2212(~{E}_{onset} \u2212 ~{E}_{1/2}(Fc^{+}/Fc) + 4.8) eV.");
  });
});

describe("several scan rates", () => {
  /** With a resistance in ohms that is taken out of the potentials afterwards. */
  const points = (o: Partial<Cell> = {}, ohms = 0): RatePoint[] => [0.02, 0.05, 0.1, 0.2, 0.5].map((rate) => {
    const { e, i } = voltammogram({ ...CELL, ...o, rate });
    const { ox, couple } = redoxOf(cyclesIn(e.map((v, k) => v - ohms * i[k]), i)!.sweeps).rows[0];
    return ratePoint(`${rate}`, rate, ox!, couple, ohms);
  });
  test("the diffusion coefficient comes back", () => {
    const f = rateFit(points())!;
    expect(f.power).toBeCloseTo(0.5, 1.7);
    expect(f.r2).toBeGreaterThan(0.999);
    const D = diffusionOf(f, { density: false, ox: true, n: 1, amount: 1, area: 0.0707 })!;
    expect(D / 1e-5).toBeCloseTo(1, 1);
    expect(diffusionOf(f, { density: false, ox: true, n: 1, amount: 1 })).toBeNull();
    const said = rateReport(points(), { density: false, ox: true, n: 1, amount: 1, area: 0.0707 })!;
    expect(said.results[0].name).toBe("Diffusion coefficient D");
    expect(said.written.method[0].text).toMatch(/^Diffusion coefficients were calculated with the Randles\u2013\u0160ev\u010d\u00edk equation for a reversible couple at 25 \u00b0C from the peak currents at 5 scan rates, for one electron, a concentration of 1 mmol\/L and an electrode area of 0\.0707 cm\^\{2\}\.$/);
    expect(said.written.result).toMatch(/^The anodic peak current increases with the scan rate ~\{v\} as ~\{v\}\^~\{b\}, with ~\{b\} = 0\.\d\d \u00b1 0\.0\d from 20 to 500 mV\/s\. Its slope against ~\{v\}\^\{1\/2\} gives a diffusion coefficient of .* cm\^\{2\}\/s\.$/);
    expect(rateReport(points(), { density: true, ox: true, n: 2, amount: 1 })!.written.method[0].text).toContain("for 2 electrons and a concentration of 1 mmol/L.");
  });
  test("slow electrons and a solution that resists make D too small, so it is given as the least it can be", () => {
    const about = { density: false, ox: true, n: 1, amount: 1, area: 0.0707 };
    const of = (o: Partial<Cell>, ohms?: number, n = 1) => {
      const all = points({ step: 0.004, ...o }, ohms);
      const r = rateReport(all, { ...about, n })!;
      return { D: diffusionOf(rateFit(all)!, about)! / 1e-5, value: r.results[0].value, said: r.cautions[0], steps: r.steps.join(" "), written: r.written };
    };
    const fast = of({});
    expect(fast.value).toMatch(/^\(9\.9\d \u00b1 0\.05\) \u00d7 10\^\{\u22126\} cm\^\{2\}\/s$/);
    expect(fast.said).toBe("This holds for a flat electrode in a still solution.");
    expect(fast.steps).toMatch(/The peaks were recorded 5[89] mV apart, where electrons that are exchanged fast give 59 mV\. So they are fast enough/);
    const slow = of({ k: 0.01 });
    expect(slow.D).toBeCloseTo(0.75, 1.7);
    expect(slow.value).toBe("at least 7.5 \u00d7 10^{\u22126} cm^{2}/s");
    expect(slow.said).toMatch(/^The peaks were recorded 7[12] to 11[3-6] mV apart, .* D with them by up to about 30%/);
    expect(slow.written.result).toMatch(/ gives a lower limit of 7\.5 \u00d7 10\^\{\u22126\} cm\^\{2\}\/s for the diffusion coefficient, because peak separations of up to 11[3-6] mV exceed the 59 mV of a reversible couple\.$/);
    // a resistance that is taken out moves the peaks together again, but the currents stay as small as it made them
    const [resists, after] = [of({ resistance: 1000, turns: [-0.1, 0.9, -0.1] }), of({ resistance: 1000, turns: [-0.1, 0.9, -0.1] }, 1000)];
    expect([resists.D, after.D].map((v) => Math.abs(v - 0.8) < 0.02)).toEqual([true, true]);
    expect([resists.value, after.value].map((v) => v.startsWith("at least"))).toEqual([true, true]);
    // without a partner the way each one rises tells it
    const alone = of({ k: 5e-4, decay: 200, turns: [0, 1.2, 0] });
    expect([alone.D < 0.65, alone.value.startsWith("at least 6"), /^The peaks rise from half their height to the top within (9\d to )?9\d mV/.test(alone.said)]).toEqual([true, true, true]);
    expect(alone.written.result).toMatch(/, because peak and half-peak potentials are up to 9\d mV apart, more than the 57 mV of a reversible couple\.$/);
    expect(of({ decay: 200 }).said).toContain("no partner on the reverse scan");
    // and with the wrong number of electrons nothing fits
    expect(of({ n: 2 }).said).toContain("Check n, as D goes with its third power");
    expect(of({}, 0, 2).said).toContain("Fewer electrons at once than 2");
  });
  test("the errors are one standard error of the line", () => {
    // worked out apart from the program: the slope is 101.0 with an error of 1.54, and the power 0.507 with 0.007
    const all = [[0.01, 9.8], [0.04, 20.4], [0.09, 29.7], [0.16, 40.8], [0.25, 50.1]].map(([rate, i]) => ({ name: "", rate, i: i * 1e-6, e: 0.4, apart: 0.06 }));
    const about = { density: false, ox: true, n: 1, amount: 1, area: 0.1 };
    expect(coefficientOf(rateFit(all)!, about, all)!.value).toBe("(1.41 \u00b1 0.04) \u00d7 10^{\u22125} cm^{2}/s");
    const r = rateReport(all, about)!;
    expect(r.results[1].value).toBe("0.51 \u00b1 0.01");
    expect(r.results.slice(0, 2).map((q) => q.note)).toEqual(["for n = 1, \u00b1 is one standard error", "\u00b1 is one standard error. 0.5 for diffusion, 1 for an adsorbed species"]);
    expect(r.written.method.at(-1)!.text).toBe("Uncertainties (\u00b1) are standard errors of the linear fits.");
  });
  test("what sticks to the electrode grows with the rate itself, and that is said", () => {
    const all = [0.02, 0.05, 0.1, 0.2].map((rate) => ({ name: "", rate, i: 1e-5 * rate, e: 0.4 }));
    expect(rateFit(all)!.power).toBeCloseTo(1, 6);
    expect(rateReport(all, { density: false, ox: true, n: 1 })!.cautions.join()).toContain("is adsorbed on the electrode");
    expect(rateFit(all.slice(0, 2))).toBeNull();
    expect(rateFit([all[0], all[0], all[1]])).toBeNull();
  });
});

describe("a solar cell", () => {
  const v = Float64Array.from({ length: 141 }, (_, i) => -0.2 + i / 100);
  /** 20 mA/cm\u00b2 of light and a diode, whose open-circuit voltage is 1 V. */
  const [short, ideal] = [0.02, 0.05];
  const j = (x: number) => short * (1 - (Math.exp(x / ideal) - 1) / (Math.exp(1 / ideal) - 1));
  test("the numbers of a diode under light, whichever way it was plotted", () => {
    let best = 0;
    for (let x = 0; x < 1; x += 1e-5) best = Math.max(best, x * j(x));
    for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const x = sx > 0 ? v : v.map((q) => -q).reverse();
      const c = cellOf({ x, y: x.map((q) => sy * j(sx * q)) });
      if (typeof c === "string") throw new Error(c);
      expect(c.open).toBeCloseTo(1, 3);
      expect(c.short).toBeCloseTo(short, 5);
      expect(c.power / best).toBeCloseTo(1, 3);
      expect(c.fill).toBeCloseTo(best / short, 3);
      expect(efficiency(c, { density: true, light: 100 })).toBeCloseTo(best / 0.1, 4);
      expect(efficiency(c, { density: false, light: 100 })).toBeUndefined();
    }
  });
  test("why there are no numbers", () => {
    const dark = (x: number) => 1e-3 * (Math.exp(x / ideal) - 1) / (Math.exp(1 / ideal) - 1);
    expect(cellOf({ x: v, y: v.map(dark) })).toContain("in the dark");
    expect(cellOf({ x: v.slice(30), y: v.slice(30).map(j) })).toContain("include 0 V");
    expect(cellOf({ x: v.slice(0, 100), y: v.slice(0, 100).map(j) })).toContain("open-circuit voltage");
  });
  const given = (from: number, step: number, to: number, of: (x: number) => number) => {
    const x = Float64Array.from({ length: Math.floor((to - from) / step + 1.001) }, (_, i) => from + i * step);
    return { x, y: x.map(of) };
  };
  const about = { name: "Cell", density: true, light: 100 };
  test("under a title such as V (V), hysteresis makes no voltammogram of a cell", () => {
    const kind = (ways: Way[]) => asElectric({ name: "a", source: "a.txt", kind: "other", x: Float64Array.from(ways[0].x), y: Float64Array.from(ways[0].y), xUnit: "other", yUnit: "", xTitle: "V (V)", yTitle: "J (mA/cm2)", warnings: [], sweeps: ways as Spectrum["sweeps"] }).kind;
    const y = Float64Array.of(20, 19.99, 19.9, 19.5, 19, 18, 16, 12, 8, 4, 0, -10, -20, -40);
    const way = (open: number, ohms: number) => ({ y, x: y.map((q, i) => (i ? ideal * Math.log1p((1 - q / 20) * Math.expm1(open / ideal)) - 1e-3 * ohms * q : -0.2)) });
    const cell = (open: number, ohms: number): Way[] => [{ ...way(1, 2), down: true }, { ...way(open, ohms), down: false }];
    expect([cell(0.995, 2), cell(0.97, 4), cell(0.92, 15)].map((w) => [loopOf(w), kind(w)])).toEqual([[-1, "iv"], [-1, "iv"], [-1, "iv"]]);
    expect([waysOf(), waysOf({ k: 1e-5 }), waysOf({ capacitance: 1e-4 })].map(kind)).toEqual(["cv", "cv", "cv"]);
  });
  test("readings that are far apart give the same power as many", () => {
    // silicon, 36 mA/cm\u00b2 and 0.62 V
    const silicon = (x: number) => 0.036 * (1 - Math.expm1(x / 0.0257) / Math.expm1(0.62 / 0.0257));
    const fine = cellOf(given(-0.1, 0.002, 0.7, silicon));
    if (typeof fine === "string") throw new Error(fine);
    expect([fine.between, fine.fill]).toEqual([false, expect.closeTo(0.832, 3)]);
    for (const from of [-0.1, -0.09, -0.08, -0.07, -0.06]) {
      const c = cellOf(given(from, 0.05, 0.75, silicon));
      if (typeof c === "string") throw new Error(c);
      expect(c.between).toBe(true);
      expect(c.power / fine.power).toBeCloseTo(1, 2.5);
      expect(c.best.i).toBeLessThan(c.short);
      expect(c.fill / fine.fill).toBeCloseTo(1, 2);
    }
    const few = cellOf(given(-0.1, 0.1, 0.7, silicon));
    if (typeof few === "string") throw new Error(few);
    expect(cellReport(few, about).cautions.join()).toContain("Only 6 readings lie between 0 V and V_{oc}");
  });
  test("a sweep that begins a little beside 0 V is carried on to there, and that is said", () => {
    for (const from of [0.0002, 0.015]) {
      const c = cellOf(given(from, 0.02, 1.2, j));
      if (typeof c === "string") throw new Error(c);
      expect([c.from, c.short]).toEqual([from, expect.closeTo(short, 4)]);
      expect(cellReport(c, about).steps[0]).toContain(`comes only to ${1000 * from} mV`);
    }
    expect(cellOf(given(0.05, 0.02, 1.2, j))).toContain("include 0 V");
  });
  test("no cell is better than its diode, and what isn't a cell gets no numbers", () => {
    // Green's formula for an ideal diode, and the best silicon cell (doi 10.1038/s41560-023-01255-2) that lies above it
    for (const open of [0.4, 0.7, 1.1]) {
      const v = open / 0.025693;
      expect(idealFill(open)).toBeCloseTo((v - Math.log(v + 0.72)) / (v + 1), 3);
    }
    expect(idealFill(0.7514)).toBeLessThan(0.8607);
    expect(idealFill(0.7514, 2 / 3)).toBeGreaterThan(0.8659);
    // the current of an electrode, with a wave that makes more power than any diode could
    const wave = given(-1, 0.02, 1, (x) => 1e-3 * (x < -0.45 ? 40 * (x + 0.45) : 1 + 1.5 * Math.exp(-(((x + 0.38) / 0.06) ** 2))));
    expect(cellOf(wave)).toMatch(/^The fill factor would be .* If it is a voltammogram, choose that kind/);
    // a voltammogram with a title that says Voltage
    const way = (down: boolean, of: (x: number) => number) => ({ ...given(-1, 0.01, 0, of), down });
    const [there, back] = [way(true, (x) => 0.004 + 0.008 * x - 0.002 * Math.exp(-(((x + 0.7) / 0.08) ** 2))), way(false, (x) => 0.007 + 0.009 * x + 0.004 * Math.exp(-(((x + 0.5) / 0.1) ** 2)))];
    expect(typeof cellOf(there)).toBe("object");
    expect(cellIn(there, [back])).toContain("The two ways of the scan differ by");
    // 50 mV between the two ways of a perovskite cell are ordinary
    expect(typeof cellIn(given(-0.1, 0.01, 1.2, j), [given(-0.1, 0.01, 1.2, (x) => j(x + 0.05))])).toBe("object");
  });
  test("weak light isn't the dark, but a little current can be the offset of the meter", () => {
    const weak = (light: number) => given(-0.2, 0.02, 1.3, (x) => light - 1e-12 * Math.expm1(x / 0.05));
    const c = cellOf(weak(3e-5));
    if (typeof c === "string") throw new Error(c);
    expect(c.short).toBeCloseTo(3e-5, 9);
    expect(cellReport(c, about).cautions.join()).toContain("it is the offset of the meter");
    expect(cellOf(weak(0))).toContain("in the dark");
  });
  test("the report asks for an area, and says when both ways differ", () => {
    const c = cellOf({ x: v, y: v.map(j) });
    if (typeof c === "string") throw new Error(c);
    const said = cellReport(c, { name: "Device 1", density: false, light: 100 }, { ...c, power: 0.8 * c.power });
    expect(said.cautions.join()).toContain("needs the area of the device");
    expect(said.cautions.join()).toContain("gives 20% less power");
    expect(cellReport(c, { name: "Device 1", density: true, light: 100 }).written.result).toMatch(/^Device 1 has a power conversion efficiency of 16\.\d%, ~\{V\}_\{oc\} = 1\.00 V, ~\{J\}_\{sc\} = 20 mA cm/);
    expect(cellReport(c, { name: "Device 1", density: true, light: 100 }).written.method[0].text).toBe("Power conversion efficiencies and fill factors were calculated from the maximum power point of the current\u2013voltage curve, for an irradiance of 100 mW cm^{\u22122}.");
  });
});

describe("preparing potentials and currents", () => {
  const cv = (more: Partial<Preparable & Spectrum> = {}) => {
    const x = Float64Array.from({ length: 101 }, (_, i) => i / 100);
    const y = x.map((v) => 1e-5 * v);
    return { name: "Fc", kind: "cv" as const, xUnit: "V" as const, yUnit: "A", x, y, recorded: { reference: "Ag/AgCl" }, ...more };
  };
  test("turned over, corrected, moved and divided, in this order", () => {
    const t = cv();
    const p = prepare(t, t, { flip: true, resistance: 1000, against: { from: "SCE", to: "RHE", shift: 0.241 + 7 * NERNST, pH: 7 }, area: 0.5 });
    // at 1 V flowed 10 uA, which is -10 uA turned over, so 10 mV are added
    expect(p.x[100]).toBeCloseTo(1 + 0.01 + 0.241 + 7 * NERNST, 9);
    expect(p.y[100]).toBeCloseTo(-2e-5, 12);
    expect(p.notes ?? []).toEqual([]);
  });
  test("a device has no electrode to give potentials against, and a current without a unit no resistance", () => {
    const iv = cv({ kind: "iv" });
    expect(prepare(iv, iv, { against: { from: "SCE", to: "SHE", shift: 0.241 }, resistance: 1000 }).x[100]).toBe(1);
    const bare = cv({ yUnit: "" });
    const p = prepare(bare, bare, { resistance: 1000, area: 0.5 });
    expect([p.x[100], p.y[100]]).toEqual([1, 1e-5]);
  });
  test("the resistance is taken out the right way, whichever way oxidation points", () => {
    const t = cv();
    const over = cv({ y: t.y.map((v) => -v) });
    const [up, down] = [prepare(t, t, { resistance: 1000 }), prepare(over, over, { resistance: 1000, down: true })];
    expect(up.x[100]).toBeCloseTo(0.99, 9);
    expect([...down.x]).toEqual([...up.x]);
    expect(down.y[100]).toBeCloseTo(-1e-5, 12);
    const s = { ...over, prep: { resistance: 1000, down: true } } as unknown as Spectrum & Preparable;
    expect(preparation([s]).map((q) => q.text).join(" ")).toContain("and ~{I} positive for oxidation, which points down in the figure");
    // the peaks are read from it as well, so it is kept without a resistance
    expect([tidyPrep({ down: true }), tidyPrep({ down: undefined })]).toEqual([{ down: true }, undefined]);
  });
  test("a current density needs the resistance times the area, and every text says so", () => {
    // 0.1 mA through 0.07 cm\u00b2 and 1000 \u03a9 is 0.1 V, whichever way the current is given
    const [amps, dense] = [cv({ y: Float64Array.from({ length: 101 }, () => 1e-4) }), cv({ yUnit: "A/cm2", y: Float64Array.from({ length: 101 }, () => 1e-4 / 0.07) })];
    expect(prepare(amps, amps, { resistance: 1000 }).x[50]).toBeCloseTo(0.4, 9);
    expect(prepare(dense, dense, { resistance: 70 }).x[50]).toBeCloseTo(0.4, 9);
    const t = { ...dense, prep: { resistance: 70 } } as unknown as Spectrum & Preparable;
    expect(inShort(t)).toBe("corrected for 70 \u03a9 cm^{2}");
    expect(preparation([t]).map((s) => s.text).join(" ")).toContain("an uncompensated resistance ~{R} of 70 \u03a9 cm^{2}");
  });
  test("a resistance that is too large is noticed", () => {
    const x = Float64Array.from({ length: 201 }, (_, i) => i / 200);
    const t = cv({ x, y: x.map((v) => 1e-4 * Math.exp(-(((v - 0.5) / 0.05) ** 2))) });
    const p = prepare(t, t, { resistance: 5000 });
    expect(p.notes.join()).toContain("more than the resistance can be");
    expect(Array.from(p.x).every((v, i) => !i || v >= p.x[i - 1])).toBe(true);
  });
  test("a resistance is taken out of E for an oxidation, whichever way it is drawn", () => {
    const x = Float64Array.of(1.4, 1.5, 1.6);
    /** The potential at 10 mA in the end, for a file in which oxidation gives this current. */
    const at = (gives: number, p: Prep) => {
      const t: Preparable = { kind: "cv", x, y: x.map((_, i) => gives * [1e-4, 1e-3, 1e-2][i]), xUnit: "V", yUnit: "A" };
      return Number(prepare(t, t, p).x[2].toFixed(4));
    };
    for (const gives of [1, -1] as const) {
      for (const flip of [false, true]) expect(at(gives, turnedSo(gives, gives, flip, 5))).toBe(1.55);
    }
    // where the curve was misread, what was said counts, and goes on counting when the current is turned over
    const said = turnedSo(1, -1, false, 5);
    expect([said, givesOf(said, -1), at(1, turnedSo(givesOf(said, -1), -1, true, 5))]).toEqual([{ flip: undefined, resistance: 5, down: false }, 1, 1.55]);
    // nothing is kept where nothing hangs on it, and a curve that doesn't show it is taken to point up
    expect([turnedSo(1, 1, false, undefined).down, turnedSo(1, 0, false, undefined).down, givesOf(undefined, 0), givesOf({ flip: true }, 0)]).toEqual([undefined, undefined, 1, -1]);
    // work of 0.34 doesn't hold it, but it was turned over so that oxidation points up
    expect(givesOf({ flip: true, resistance: 5 }, 1)).toBe(-1);
    const t = { kind: "cv", name: "a", x, y: x, xUnit: "V", yUnit: "A" } as unknown as Spectrum & Preparable;
    setPrep(t, turnedSo(1, 1, true, 5));
    expect(preparation([t]).map((s) => s.text).join("\n")).toContain("The sign of the current was inverted in the voltammogram, so that oxidation currents are negative.");
    const saved = writeWork({ pictures: [], controls: {}, view: { group: "V", unit: "V", normalise: "none", normaliseChosen: false }, structures: [], measure: {}, traces: [{ ...t, source: "", warnings: [], id: 1, visible: true, prep: { down: false } }] } as unknown as StoredWork, "0");
    expect(readWork(saved).traces[0].prep).toEqual({ down: false });
  });
  test("each step is in the note on the list and in the methods text", () => {
    const t = { ...cv(), prep: undefined, readings: undefined } as unknown as Spectrum & Preparable;
    setPrep(t, { flip: true, resistance: 25, area: 0.0707, against: { from: "Ag/AgCl (3 M KCl)", to: "RHE", shift: 0.21 + 13 * NERNST, pH: 13, at: 0.21 } });
    expect(inShort(t)).toBe("current inverted, corrected for 25 \u03a9, against RHE, divided by 0.0707 cm^{2}");
    const said = preparation([t]).map((s) => s.text).join("\n");
    expect(said).toContain("so that oxidation currents are positive.");
    expect(said).toContain("corrected for the ohmic drop as ~{E} \u2212 ~{IR}, with an uncompensated resistance ~{R} of 25 \u03a9 [measured");
    expect(said).toContain("measured vs Ag/AgCl (3 M KCl), were converted to the reversible hydrogen electrode (RHE) scale at pH 13 by adding 0.979 V, as ~{E}_{RHE} = ~{E} + 0.210 V + 0.05916 V \u00d7 pH.");
    setPrep(t, { against: { from: "Li^{+}/Li", to: "RHE", shift: -3.04 + 7 * NERNST, pH: 7, at: -3.04 } });
    expect(preparation([t])[0].text).toContain("at pH 7 by subtracting 2.626 V, as ~{E}_{RHE} = ~{E} \u2212 3.040 V + 0.05916 V \u00d7 pH.");
    setPrep(t, { flip: true, resistance: 25, area: 0.0707, against: { from: "Ag/AgCl (3 M KCl)", to: "RHE", shift: 0.21 + 13 * NERNST, pH: 13, at: 0.21 } });
    expect(said).toContain("divided by the area of the electrode, 0.0707 cm^{2}");
    const saved = writeWork({ pictures: [], controls: {}, view: { group: "V", unit: "V", normalise: "none", normaliseChosen: false }, structures: [], measure: {}, traces: [{ ...t, source: "", warnings: [], id: 1, visible: true, cycle: 2, down: true, recorded: { reference: "NCE", referenceAt: "0.28 V" } }] } as unknown as StoredWork, "0");
    const [back] = readWork(saved).traces;
    expect([back.prep, back.cycle, back.down, back.xUnit, back.recorded]).toEqual([t.prep, 2, true, "V", { reference: "NCE", referenceAt: "0.28 V" }]);
  });
  test("the electrodes are in the order that everybody knows", () => {
    const at = Object.fromEntries(ELECTRODES.map((e) => [e.id, e.volts]));
    expect(at.she).toBe(0);
    expect(at.agcl).toBeLessThan(at.agcl3);
    expect(at.agcl3).toBeLessThan(at.sce);
    expect(at.sce).toBeLessThan(at.hg2so4);
  });
  test("Ag/AgCl follows from the chloride in it", () => {
    // 0.2225 V, less 59 mV for each factor of ten in the activity of chloride, which is 0.604 of 1 mol/kg KCl
    expect(voltsOf("Ag/AgCl (1 M KCl)")).toBeCloseTo(0.2225 - NERNST * Math.log10(0.604), 3);
  });
  test("an electrode is known by its parts, however a file writes it", () => {
    const say = (t: string) => {
      const e = electrodeOf(t);
      return e && [e.name, e.volts];
    };
    const sat = ["Ag/AgCl / KCl (sat'd) (0.197 V)", "Ag/AgCl / KCl (sat'd)", "Ag/AgCl (sat. KCl)", "Ag/AgCl, saturated KCl", "Ag/AgCl/KCl(sat) reference electrode", "Ag/AgCl (0.197 V)"];
    expect(sat.map(say)).toEqual(sat.map(() => ["Ag/AgCl (sat. KCl)", undefined]));
    expect(["Ag/AgCl (3M KCl)", "Ag/AgCl / KCl (3.0 M)", "Ag/AgCl, 3 mol/L KCl", "Ag/AgCl 1 M KCl", "Hg/HgO (1M NaOH)", "Hg/Hg2SO4 / H\u2082SO\u2084 (0.5M)"].map((t) => say(t)![0])).toEqual(["Ag/AgCl (3 M KCl)", "Ag/AgCl (3 M KCl)", "Ag/AgCl (3 M KCl)", "Ag/AgCl (1 M KCl)", "Hg/HgO (1 M NaOH)", "Hg/Hg_{2}SO_{4} (0.5 M H_{2}SO_{4})"]);
    expect(ELECTRODES.map((e) => say(e.name))).toEqual(ELECTRODES.map((e) => [e.name, undefined]));
    // these aren't in the list, so what the file says of them is kept
    expect(["Ag/AgCl / KCl (3.5M) (0.205 V)", "Hg/Hg2SO4 / K2SO4 (sat'd) (0.64 V)", "NCE Normal Calomel Electrode (0.280 V)", "SSCE Sodium Saturated Calomel Electrode (0.236 V)", "Ag/AgCl", "Ag/AgCl (0.25 V)"].map(say)).toEqual([
      ["Ag/AgCl (3.5 M KCl)", 0.205], ["Hg/Hg_{2}SO_{4} (sat. K_{2}SO_{4})", 0.64], ["NCE", 0.28], ["SSCE", 0.236], ["Ag/AgCl", undefined], ["Ag/AgCl", 0.25],
    ]);
    expect(["Ag/Ag+", "Ag/Ag+ (0.01 M AgNO3 in MeCN)", "Ag/AgCl (3 M KCl, double junction)", "Ag/AgCl (3 M)", "Pt wire"].map((t) => say(t)![0])).toEqual(["Ag/Ag^{+}", "Ag/Ag+ (0.01 M AgNO3 in MeCN)", "Ag/AgCl (3 M KCl, double junction)", "Ag/AgCl (3 M)", "Pt wire"]);
    expect(["(unspecified)", "", "none"].map(say)).toEqual([undefined, undefined, undefined]);
    const s: Spectrum = { name: "a", source: "a.txt", kind: "other", x: Float64Array.of(0, 1), y: Float64Array.of(2, 3), xUnit: "other", yUnit: "", xTitle: "E (V vs Ag/AgCl (3M KCl))", yTitle: "I (mA)", warnings: [] };
    expect(asElectric(s).recorded).toEqual({ reference: "Ag/AgCl (3 M KCl)" });
  });
  test("a potential that was typed counts before that of the file, and that before the list", () => {
    expect(converted("Ag/AgCl (3 M KCl)", "SHE")).toEqual({ from: "Ag/AgCl (3 M KCl)", to: "SHE", shift: 0.21 });
    expect(converted("Ag/AgCl (3 M KCl)", "SHE", { at: 0.207 })).toEqual({ from: "Ag/AgCl (3 M KCl)", to: "SHE", shift: 0.207, at: 0.207 });
    expect(converted("NCE", "SCE", { file: 0.28 })).toEqual({ from: "NCE", to: "SCE", shift: 0.039 });
    expect(converted("NCE", "SHE", { file: 0.28, at: 0.281 })!.shift).toBe(0.281);
    expect(converted(ANOTHER, "RHE", { at: 0.64, pH: 1 })).toEqual({ from: ANOTHER, to: "RHE", shift: 0.64 + NERNST, pH: 1, at: 0.64 });
    expect([converted("Ag/AgCl", "SHE"), converted("Ag/AgCl", "RHE", { at: 0.2 }), converted("", "")]).toEqual([undefined, undefined, undefined]);
    // one that has no name leaves the axis without it, and a gap in the text
    const t = { kind: "cv" as const, xUnit: "V" as const, yUnit: "A", prep: { against: converted(ANOTHER, "", { at: 0.64 }) } };
    expect(voltsLabel([t])).toBe("Potential (V)");
  });
  test("Hg/HgO follows from the hydroxide in it", () => {
    const at = Object.fromEntries(ELECTRODES.map((e) => [e.id, e.volts]));
    // 0.0983 V, less 59 mV for each factor of ten in the activity of hydroxide, which is 0.677 and 0.748 of the concentration
    expect(at.hgo).toBeCloseTo(0.0983 - NERNST * Math.log10(0.677), 3);
    expect(at.hgokoh).toBeCloseTo(0.0983 - NERNST * Math.log10(0.748), 2);
  });
});

describe("the texts for Word", () => {
  const shown = (traces: Shown["traces"], more: Partial<Shown> = {}): Shown => ({ traces, unit: "V", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [], ...more });
  const text = (all: Shown["traces"]) => methods(shown([]), all, [], "1").methods.join("\n");
  const one = (more: Partial<Spectrum> = {}): Spectrum => ({ name: "Fc (forward)", loop: "Fc", cycle: 1, source: "", kind: "cv", x: Float64Array.of(0, 1), y: Float64Array.of(0, 1e-6), xUnit: "V", yUnit: "A", warnings: [], recorded: { scan: "100 mV/s", reference: "SCE", instrument: "BioLogic SP-150", area: "0.0707 cm\u00b2" }, ...more });

  test("a caption names the rates, the electrode and the cycles", () => {
    expect(caption(shown([one(), one({ name: "Fc (back)" })]))).toBe("Cyclic voltammogram of [sample] in [solvent] with [supporting electrolyte] at 100 mV/s. Potentials are given vs SCE.");
    expect(caption(shown([1, 2, 3].map((cycle) => one({ cycle }))))).toContain("Cycles 1, 2 and 3 are shown.");
    expect(caption(shown([one({ cycle: 4 })]))).toContain("Cycle 4 is shown.");
    expect(caption(shown([one({ loop: undefined, name: "a" })]))).toMatch(/^Linear sweep voltammogram/);
    expect(caption(shown([one({ kind: "iv", recorded: undefined })]))).toBe("Current\u2013voltage curve of [device] under [light, or in the dark].");
    const said = caption(shown(exampleCv().flatMap(sweepsApart), { labelled: true }));
    expect(said).toBe("Cyclic voltammograms of a simulated substance at 50 to 400 mV/s. Potentials are given vs Ag/Ag^{+}. Numbers at the peaks give potentials in V.");
  });

  test("the methods name the instrument, the electrodes and what has to be filled in", () => {
    const said = text([one(), one({ name: "Fc (back)" })]);
    expect(said).toContain("Voltammograms were recorded on a BioLogic SP-150 potentiostat at 100 mV/s and [temperature], with a [material] working electrode (0.0707 cm^{2}), a [material] counter electrode and an SCE reference electrode.");
    expect(said).toContain("The solution contained [concentration] of [sample] and [concentration] of [supporting electrolyte] in [solvent], and was deoxygenated with [nitrogen or argon].");
    expect(said).not.toContain("cells");
    expect(text([one({ kind: "iv", recorded: undefined })])).toContain("Current\u2013voltage curves were recorded on [source meter] at [scan rate], under [light");
  });

  test("the electrode has one area, the one that was typed for a measurement", () => {
    const file = one({ recorded: { scan: "100 mV/s", area: "0.071 cm\u00b2" } });
    const points = [0.02, 0.05, 0.1, 0.2, 0.5].map((rate): RatePoint => ({ name: `${rate}`, rate, i: 6e-5 * Math.sqrt(rate), e: 0.4 }));
    const measured = { ...rateReport(points, { density: false, ox: true, n: 1, amount: 1, area: 0.0707 })!.written, from: [file] };
    const areas = (traces: Spectrum[], written = [measured]) => methods(shown([]), traces, written, "1").methods.join("\n").match(/([\d.]+( or [\d.]+)?) cm\^\{2\}|\[area\]/g);
    expect(measured.electrode).toBe(0.0707);
    expect(areas([file])).toEqual(["0.0707 cm^{2}", "0.0707 cm^{2}"]);
    // one that wasn't measured has only what its file says, if it says anything
    expect(areas([file, one({ recorded: { area: "0.071 cm\u00b2" } })])![0]).toBe("0.0707 or 0.071 cm^{2}");
    expect(areas([file, one({ recorded: undefined })])![0]).toBe("[area]");
    expect(areas([file], [])).toEqual(["0.071 cm^{2}"]);
  });
});

describe("files of potentiostats", () => {
  /** A file as OpenReadout gives it, with these channels. */
  const file = (method: string, channels: Record<string, [string, number[]]>, more: { name?: string; parameters?: Record<string, { value: unknown }> } = {}): [OpenFile, Info] => {
    const names = Object.keys(channels);
    const info = {
      format: { name: "BioLogic MPR" }, experiment: { method: { name: method, parameters: more.parameters ?? {} } },
      traces: [{ index: 0, name: more.name ?? "Data", sample_count: channels[names[0]][1].length, sweep_count: 1, extra: { kind: "electrochemistry" }, channels: names.map((name, index) => ({ index, name, unit: channels[name][0] })) }],
    } as unknown as Info;
    return [{ trace: async () => ({ truncated: false, channels: names.map((name, index) => ({ index, samples: channels[name][1] })) }) } as unknown as OpenFile, info];
  };
  const read = async (...[method, channels, more]: Parameters<typeof file>) => {
    const [f, info] = file(method, channels, more);
    expect(isPotentiostat(info)).toBe(true);
    return readPotentiostat(f, info, "run.mpr", undefined);
  };
  const { e, i } = voltammogram({ ...CELL, turns: [0, 0.8, 0, 0.8, 0] });
  const time = e.map((_, k) => 500 + 0.02 * k);

  test("a voltammogram with its cycles, rate, area and electrode", async () => {
    const [s, ...more] = await read("Cyclic Voltammetry", { time: ["s", time], ewe: ["V", e], current: ["mA", i.map((v) => 1000 * v)] }, { parameters: { electrode_area: { value: 0.071 }, reference_electrode: { value: "SCE Saturated Calomel Electrode (0.241 V)" } } });
    expect(more).toEqual([]);
    expect([s.name, s.kind, s.xUnit, s.yUnit, s.recorded]).toEqual(["run", "cv", "V", "A", { scan: "100 mV/s", area: "0.071 cm\u00b2", reference: "SCE" }]);
    expect(s.sweeps!.map((w) => [w.cycle, w.down])).toEqual([[1, false], [1, true], [2, false], [2, true]]);
    expect(redoxOf(s.sweeps!).rows[0].ox!.height / should()).toBeCloseTo(1, 1.7);
  });

  test("an area and an electrode that nobody typed aren't repeated", async () => {
    const [s] = await read("Cyclic Voltammetry", { time: ["s", time], ewe: ["V", e], current: ["mA", i] }, { parameters: { electrode_area: { value: 0.001 }, reference_electrode: { value: "(unspecified)" } } });
    expect(s.recorded).toEqual({ scan: "100 mV/s" });
    const said = async (value: string) => (await read("Cyclic Voltammetry", { time: ["s", time], ewe: ["V", e], current: ["mA", i] }, { parameters: { reference_electrode: { value } } }))[0].recorded;
    expect(await said("Ag/AgCl / KCl (sat'd) (0.197 V)")).toEqual({ scan: "100 mV/s", reference: "Ag/AgCl (sat. KCl)" });
    expect(await said("Ag/AgCl / KCl (3.5M) (0.205 V)")).toEqual({ scan: "100 mV/s", reference: "Ag/AgCl (3.5 M KCl)", referenceAt: "0.205 V" });
  });

  test("the scan rate at the top of a text file of EC-Lab counts before the one of the readings", async () => {
    const opened = async (...top: string[]) => {
      const rows = e.map((v, k) => [2, 1, 0, (0.024 * k).toExponential(6), v.toExponential(6), (1000 * i[k]).toExponential(6)].join("\t"));
      const text = ["EC-Lab ASCII FILE", `Nb header lines : ${top.length + 6}`, "", "Cyclic Voltammetry", ...top, "", "mode\tox/red\terror\ttime/s\tEwe/V\t<I>/mA", ...rows, ""].join("\r\n");
      const { traces } = (await openFile(new TextEncoder().encode(text), "run.mpt", engine)) as { traces: Spectrum[] };
      return traces.map((s) => [s.kind, s.recorded?.scan]);
    };
    // the clock of these readings runs a fifth slow
    expect(await opened()).toEqual([["cv", "83.3 mV/s"]]);
    expect(await opened("dE/dt               100.000             ", "dE/dt unit          mV/s                ")).toEqual([["cv", "100 mV/s"]]);
    expect(await opened("dE/dt               0,100               0,100               ", "dE/dt unit          V/s                 V/s                 ")).toEqual([["cv", "100 mV/s"]]);
    expect(await opened("dE/dt               100.000             20.000              ", "dE/dt unit          mV/s                mV/s                ")).toEqual([["cv", "83.3 mV/s"]]);
  });

  test("one sweep, a held potential, a held current and an open circuit", async () => {
    const up = Array.from({ length: 300 }, (_, k) => k / 300);
    const t = up.map((_, k) => k);
    const [sweep] = await read("Linear Sweep Voltammetry", { time: ["s", t], ewe: ["V", [...up].reverse()], current: ["mA", up] });
    expect([sweep.kind, sweep.down, sweep.sweeps, sweep.recorded!.scan]).toEqual(["cv", true, undefined, "3.33 mV/s"]);
    const decays = up.map((v) => Math.exp(-5 * v));
    const as = async (...a: Parameters<typeof read>) => (await read(...a)).map((s) => [s.kind, s.xTitle, s.yTitle]);
    expect(await as("Chronoamperometry", { time: ["s", t], ewe: ["V", up.map(() => 0.5)], current: ["mA", decays] })).toEqual([["other", "Time (s)", "Current (mA)"]]);
    expect(await as("Galvanostatic Cycling", { time: ["s", t], ewe: ["V", up], current: ["mA", up.map(() => 1)] })).toEqual([["other", "Time (s)", "Potential (V)"]]);
    expect(await as("Open Circuit Voltage", { time: ["s", t], ewe: ["V", decays] })).toEqual([["other", "Time (s)", "Potential (V)"]]);
    // without a name, the readings say what was held
    expect(await as("", { time: ["s", t], ewe: ["V", up.map(() => 0.5)], current: ["mA", decays] })).toEqual([["other", "Time (s)", "Current (mA)"]]);
    expect(await as("", { time: ["s", t], ewe: ["V", decays], current: ["mA", up.map(() => 1)] })).toEqual([["other", "Time (s)", "Potential (V)"]]);
  });

  test("a battery that was charged and discharged keeps its current and its charge, which some files only have for each reading", async () => {
    const { t, v, amps, passed } = cellTest({ name: "Cell", mass: 10, holds: 200, fades: 0, lost: [0.1, 0.004], currents: [100, 100] });
    const mAh = passed.map((q) => 1000 * q);
    const channels = { time: ["s", t.map((h) => 3600 * h)], ewe: ["V", v] } as Record<string, [string, number[]]>;
    for (const more of [{ current: ["mA", amps.map((a) => 1000 * a)], charge: ["mA\u00b7h", mAh] }, { dq: ["mA\u00b7h", mAh.map((q, k) => q - (mAh[k - 1] ?? 0))] }] as Record<string, [string, number[]]>[]) {
      const [s, ...others] = await read("Galvanostatic Cycling with Potential Limitation", { ...channels, ...more });
      expect([others.length, s.kind, s.xUnit, s.yUnit]).toEqual([0, "bat", "h", "V"]);
      const q = s.cycling!.passed;
      expect(q[q.length - 1] / passed[passed.length - 1]).toBeCloseTo(1, 2);
    }
    // a current that is held for another reason, and a sweep, are no batteries
    expect((await read("Chronopotentiometry", { time: ["s", time], ewe: ["V", e.map((_, k) => 0.5 + k / 1e5)], current: ["mA", e.map(() => 1)] }))[0].kind).toBe("other");
    expect((await read("Cyclic Voltammetry", { ...channels, current: ["mA", amps.map((a) => 1000 * a)] }))[0].kind).toBe("cv");
  });

  test("a long recording is read in parts", async () => {
    const n = 2500;
    const t = Array.from({ length: n }, (_, k) => k);
    const [, info] = file("Chronopotentiometry", { time: ["s", t], ewe: ["V", t.map((k) => 3 + 0.2 * Math.sqrt(k / n))], current: ["mA", t.map(() => 1)] });
    const all = [t, t.map((k) => 3 + 0.2 * Math.sqrt(k / n)), t.map(() => 1)];
    // no more than a thousand readings at a time
    const trace = async (_: number, { firstSample = 0 }: { firstSample?: number }) => ({ truncated: n - firstSample > 1000, channels: all.map((v, index) => ({ index, samples: v.slice(firstSample, firstSample + 1000) })) });
    const [s] = await readPotentiostat({ trace } as unknown as OpenFile, info, "run.mpr", undefined);
    expect([s.x.length, s.x[2499], s.y[2499]]).toEqual([n, 2499, 3 + 0.2 * Math.sqrt(2499 / n)]);
    const broken = async () => ({ truncated: true, channels: all.map((_, index) => ({ index, samples: [] })) });
    await expect(readPotentiostat({ trace: broken } as unknown as OpenFile, info, "run.mpr", undefined)).rejects.toThrow("whole recording could not be read");
  });

  test("an impedance keeps its frequencies, and a file without readings says so", async () => {
    const frequency = Array.from({ length: 40 }, (_, k) => 1e5 / 1.3 ** k);
    const w = frequency.map((f) => 2 * Math.PI * f * 1e-4);
    const [z] = await read("Potentio Electrochemical Impedance Spectroscopy", { frequency: ["Hz", frequency], z_real: ["Ohm", w.map((q) => 10 + 100 / (1 + q * q))], z_imag_neg: ["Ohm", w.map((q) => (100 * q) / (1 + q * q))] });
    expect([z.kind, z.xUnit, z.hertz!.length, Math.max(...z.hertz!), Math.max(...z.y) > 45]).toEqual(["eis", "ohm", 40, 1e5, true]);
    await expect(read("Pause", { flags: ["", [1, 2, 3]] })).rejects.toThrow("no potential or current in it to plot");
  });
});

describe("the table of numbers", () => {
  test("each cycle is one curve in the order of recording, and is read back as it was", async () => {
    const { e, i } = voltammogram({ ...CELL, turns: [0.2, 0.8, 0, 0.8, 0, 0.2] });
    const ways = cyclesIn(e, i)!.sweeps;
    expect(ways.map((w) => w.cycle)).toEqual([1, 1, 1, 2, 2, 2]);
    const series = ways.map((w) => ({ label: `Cycle ${w.cycle}`, color: "", dash: "", x: w.x, y: w.y, way: { of: 1, down: w.down, cycle: w.cycle } }));
    const csv = toCsv({ series, xLabel: "Potential (V vs SCE)", yLabel: "Current (A)" });
    const rows = csv.split("\r\n");
    expect(rows.slice(0, 2)).toEqual(["Cycle 1,,Cycle 2,", "Potential (V vs SCE),Current (A),Potential (V vs SCE),Current (A)"]);
    const first = rows.slice(2).map((r) => Number(r.split(",")[0]));
    expect(first[0]).toBeCloseTo(e[0], 6);
    expect(first[100]).toBeCloseTo(e[100], 2);
    const back = await openFile(new TextEncoder().encode(csv), "figure.csv");
    if (!("traces" in back)) throw new Error("no traces");
    expect(back.traces.map((t) => [t.name, t.kind, t.recorded?.reference, t.sweeps!.map((w) => w.down)])).toEqual([["Cycle 1", "cv", "SCE", [false, true, false]], ["Cycle 2", "cv", "SCE", [false, true, false]]]);
    // two curves of several cycles have the cycle in their names
    const named = toCsv({ series: series.map((s) => ({ ...s, label: "Fc" })), xLabel: "x", yLabel: "y" });
    expect(named.split("\r\n")[0]).toBe('"Fc, cycle 1",,"Fc, cycle 2",');
  });
});
