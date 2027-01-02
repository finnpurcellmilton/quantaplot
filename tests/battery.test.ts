import { describe, expect, test } from "vitest";
import { batteryReport, curveOf, cyclesFrom, cyclesOf, efficiencyOf, firstOf, halvesIn, keptIn, passedIn, someOf, steadyOnes, unitOf, type Cycled, type First, type Half } from "../src/core/battery";
import type { Spectrum } from "../src/core/types";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { methods } from "../src/core/writeup";
import { plainReport, type Report } from "../src/core/working";
import { cellTest, exampleBattery, type Tested } from "../src/example-battery";
import { openFile } from "../src/readers";
import { columnOf } from "../src/readers/battery";
import type { Collection } from "../src/readers/sets";
import { xlsx } from "./make";
import { wrongSums } from "./sums";

const CELL: Tested = { name: "Cell", mass: 10, holds: 200, fades: 0.01, lost: [0.1, 0.004], currents: [100, 100, 100] };
const tested = (o: Partial<Tested> = {}) => cellTest({ ...CELL, ...o });
const asCell = ({ t, v, amps, passed }: ReturnType<typeof tested>, counted = true): Cycled => {
  const [x, a] = [Float64Array.from(t), Float64Array.from(amps)];
  return { x, y: Float64Array.from(v), cycling: { amps: a, ...passedIn(x, a, counted ? [Float64Array.from(passed)] : []) } };
};
const report = (c: Cycled, a: Partial<Parameters<typeof batteryReport>[2]> = {}) => {
  const found = halvesIn(c);
  return batteryReport(c, found, { name: "Cell", per: "cell", first: firstOf(found.halves).first, ...a }) as Report;
};
const valueOf = (r: Report, name: string) => r.results.find((q) => q.name.startsWith(name))?.value;
/** A recording in which a constant current flows for so many hours each time, above zero while it charges. */
function flow(parts: [amps: number, hours: number][], volts = (q: number, a: number) => 3 + q + 0.1 * a): Cycled {
  const [x, y, amps, passed]: number[][] = [[], [], [], []];
  let [t, q] = [0, 0];
  for (const [a, hours] of parts) {
    for (let k = 0; k <= 20; k++) {
      x.push(t + 1e-6 + (k * hours) / 20);
      amps.push(a);
      passed.push(q + (a * hours * k) / 20);
      y.push(volts(passed[passed.length - 1], a));
    }
    [t, q] = [t + hours + 2e-6, q + a * hours];
  }
  return { x: Float64Array.from(x), y: Float64Array.from(y), cycling: { amps: Float64Array.from(amps), passed: Float64Array.from(passed), counted: true } };
}

describe("charges and discharges", () => {
  test("each has the charge that truly went in and came out", () => {
    const made = tested();
    const c = asCell(made);
    const cycles = cyclesOf(halvesIn(c).halves, "charge");
    expect(c.cycling.counted).toBe(true);
    expect(cycles).toHaveLength(3);
    cycles.forEach((k, i) => {
      expect(k.into.amount / made.truth[i].into).toBeCloseTo(1, 6);
      expect(k.out.amount / made.truth[i].out).toBeCloseTo(1, 6);
      expect(k.out.amps).toBeCloseTo(0.001, 9);
    });
    expect(100 * efficiencyOf(cycles[1])).toBeCloseTo(99.6, 1);
  });

  test("without a capacity in the file, they are the current times the time, and the page says how far they can be out", () => {
    const made = tested({ every: 600, plain: true });
    const c = asCell(made, false);
    const cycles = cyclesOf(halvesIn(c).halves, "charge");
    const r = report(c);
    const worst = Math.max(...cycles.map((k, i) => Math.abs(k.out.amount / made.truth[i].out - 1)));
    const said = /out by up to ([\d.]+)%/.exec(r.cautions.join(" "));
    expect(worst).toBeGreaterThan(0.002);
    expect(Number(said![1]) / 100).toBeGreaterThan(worst);
    expect(r.steps[0]).toContain("current times the time");
    expect(report(asCell(made)).cautions).toEqual([]);
  });

  test("the instrument\u2019s own count is used, however it counts", () => {
    const { t, amps, passed, truth } = tested();
    const [x, a] = [Float64Array.from(t), Float64Array.from(amps)];
    const whole = passed[passed.length - 1];
    const ends = (got: ReturnType<typeof passedIn>) => [got.counted, Number((got.passed[got.passed.length - 1] / whole).toFixed(4))];
    // what went in and what came out, each all the time
    const into = passed.map(((s) => (q: number, i: number) => (s += i ? Math.max(0, q - passed[i - 1]) : 0))(0));
    const out = passed.map(((s) => (q: number, i: number) => (s += i ? Math.max(0, passed[i - 1] - q) : 0))(0));
    expect(ends(passedIn(x, a, [Float64Array.from(into), Float64Array.from(out)]))).toEqual([true, 1]);
    // from zero in each step, whichever way it goes
    let zero = 0;
    const steps = passed.map((q, i) => {
      if (i && Math.sign(amps[i]) !== Math.sign(amps[i - 1]) && amps[i]) zero = passed[i - 1];
      return Math.abs(q - zero);
    });
    expect(ends(passedIn(x, a, [Float64Array.from(steps)]))).toEqual([true, 1]);
    // in mAh although it says Ah
    for (const by of [1000, 1.2, 0.001]) expect(ends(passedIn(x, a, [Float64Array.from(passed, (q) => by * q)]))[0], String(by)).toBe(false);
    expect(truth[0].into).toBeGreaterThan(truth[0].out);
  });

  test("short pulses are counted with what is around them", () => {
    const c = flow([[1, 1], [-1, 0.5], [1, 0.002], [-1, 0.5], [1, 1], [-1, 1]]);
    const { halves, pulses } = halvesIn(c);
    expect(halves.map((h) => h.up)).toEqual([true, false, true, false]);
    expect(halves[1].amount).toBeCloseTo(0.998, 3);
    expect(pulses).toBe(1);
    expect(report(c).cautions.join(" ")).toContain("A short pulse of less than 1%");
  });

  test("the last one doesn\u2019t count where the recording was stopped in the middle of it", () => {
    const whole = flow([[1, 1], [-1, 1], [1, 1], [-1, 1]]);
    expect(cyclesOf(halvesIn(whole).halves, "charge")).toHaveLength(2);
    const cut = flow([[1, 1], [-1, 1], [1, 1], [-1, 0.6]]);
    expect(cyclesOf(halvesIn(cut).halves, "charge")).toHaveLength(1);
    expect(report(cut).cautions.join(" ")).toContain("ends in the middle of a discharge");
  });

  test("a last one that holds as much as the others isn\u2019t cut off, whatever its voltage", () => {
    // the resistance of this cell grows
    const c = flow([[1, 1], [-1, 1], [1, 1], [-1, 1]]);
    const y = Float64Array.from(c.y, (v, i) => v - (i > 63 ? 0.4 : 0));
    expect(cyclesOf(halvesIn({ ...c, y }).halves, "charge")).toHaveLength(2);
    expect(cyclesOf(halvesIn({ ...c, y: Float64Array.from(c.y, (v, i) => v + (i > 63 ? 0.4 : 0)) }).halves, "charge")).toHaveLength(2);
  });

  test("a recording that ends while the current flows, with nothing to compare it with, is doubted", () => {
    expect(report(flow([[1, 1], [-1, 0.5]])).cautions.join(" ")).toContain("no earlier discharge to tell whether this one was complete");
    // it went on without a current
    expect(report(flow([[1, 1], [-1, 0.5], [0, 0.1]])).cautions).toEqual([]);
  });

  test("the curve of each begins at zero", () => {
    const c = asCell(tested());
    const { halves } = halvesIn(c);
    for (const h of halves) {
      const { x } = curveOf(c, h);
      expect(x[0]).toBeLessThan(0.002 * h.amount);
      expect(x[x.length - 1]).toBeCloseTo(h.amount, 9);
    }
  });
});

describe("what a cycle begins with", () => {
  const first = (amounts: number[], up = false): First => firstOf(amounts.map((amount, k) => ({ up: (k % 2 === 0) === up, amount }) as Half)).first;
  test("is the charge for a cell that was charged first, or that was half empty when it was discharged first", () => {
    expect(first([1, 0.9, 0.95], true)).toBe("charge");
    expect(first([0.6, 4.5, 4.4, 4.4, 4.3])).toBe("charge");
    expect(first([4.4, 4.5, 4.4, 4.43, 4.39])).toBe("charge");
  });
  test("and the discharge for an electrode that takes up more against lithium than it gives back, also while it fades", () => {
    expect(first([3.03, 2.75, 2.55, 2.39, 2.35, 2.23])).toBe("discharge");
    expect(first([3.0, 2.0])).toBe("discharge");
  });
  test("the user can say it, and what comes before the first cycle isn\u2019t lost without a word", () => {
    const c = flow([[-1, 0.3], [1, 1], [-1, 0.95], [1, 1], [-1, 0.95]]);
    const r = report(c);
    expect(valueOf(r, "Discharge capacity, cycle 1")).toBe("950.0 mAh");
    expect(r.cautions.join(" ")).toContain("The first discharge, 300.0 mAh, came before the first charge");
    expect(valueOf(report(c, { first: "discharge" }), "Charge capacity, cycle 1")).toBe("1.000 Ah");
  });
});

describe("the answer", () => {
  const slow = tested({ currents: [20, 20, 100, 100, 100, 100] });
  const c = asCell(slow);

  test("gives the capacity of the cell, of each gram or of each cm\u00b2", () => {
    const out = slow.truth[0].out;
    expect(valueOf(report(c), "Discharge capacity")).toBe(`${(1000 * out).toFixed(3)} mAh`);
    expect(valueOf(report(c, { per: "gram", size: 10 }), "Discharge capacity")).toBe(`${(1e5 * out).toFixed(1)} mAh g^{\u22121}`);
    expect(valueOf(report(c, { per: "area", size: 1.13 }), "Discharge capacity")).toBe(`${((1000 * out) / 1.13).toFixed(3)} mAh cm^{\u22122}`);
    const missing = report(c, { per: "gram" });
    expect(valueOf(missing, "Discharge capacity")).toContain("mAh");
    expect(missing.cautions[0]).toContain("Type the mass of the active material");
    // a mass in g is a thousand times too small
    expect(report(c, { per: "gram", size: 0.01 }).cautions.join(" ")).toContain("more than lithium itself holds");
    expect(unitOf("cell", undefined, 5e-5).unit).toBe("\u03bcAh");
  });

  test("a cycle in which the current changed isn\u2019t in the mean efficiency, and the last cycle is compared with the first at its current", () => {
    const cycles = cyclesOf(halvesIn(c).halves, "charge");
    expect(steadyOnes(cycles).map((k) => k.n)).toEqual([2, 4, 5, 6]);
    expect(keptIn(cycles, {}).base.n).toBe(3);
    const r = report(c);
    expect(valueOf(r, "Coulombic efficiency, cycles 2 to 6")).toMatch(/^99\.6\d \u00b1 0\.0\d%$/);
    expect(r.results.find((q) => q.name.startsWith("Coulombic efficiency, cycles"))!.note).toContain("without cycle 3");
    const kept = slow.truth[5].out / slow.truth[2].out;
    expect(valueOf(r, "Capacity retention")).toBe(`${(100 * kept).toFixed(1)}%`);
  });

  test("other cycles can be compared, and a doubt says when their currents differ or there is no such cycle", () => {
    const r = report(c, { against: 1, until: 4 });
    expect(r.results.find((q) => q.name === "Capacity retention")!.note).toBe("cycle 4 against cycle 1");
    expect(r.cautions.join(" ")).toContain("Cycle 1 was run at 0.200 mA and cycle 4 at 1.00 mA");
    expect(report(c, { until: 60 }).cautions.join(" ")).toContain("There is no cycle 60");
  });

  test("the sums in its working add up, for every unit", () => {
    for (const a of [{}, { per: "gram", size: 10.37 }, { per: "area", size: 1.131 }] as const) {
      const { checked, wrong } = wrongSums(plainReport("Cell", report(c, a)));
      expect(wrong).toEqual([]);
      expect(checked).toBeGreaterThanOrEqual(3);
    }
  });

  test("the columns of a table have the same names for a cell with more cycles", () => {
    const names = (r: Report) => r.table!.map((q) => q.name);
    expect(names(report(c))).toEqual(names(report(asCell(tested()))));
  });

  test("more out than in is doubted, and one charge alone is no cycle", () => {
    expect(report(flow([[1, 1], [-1, 1.2], [1, 1], [-1, 1.2]])).cautions.join(" ")).toContain("more came out than went in");
    expect(report(flow([[1, 1]]))).toBe("This recording has a charge and nothing after it, so there is no cycle to measure.");
  });

  test("its example finds again what was put in", () => {
    const all = exampleBattery().map((t) => report(t as Cycled, { per: "gram", size: parseFloat(t.recorded!.mass!) }));
    expect(all.map((r) => valueOf(r, "Coulombic efficiency, cycles"))).toEqual(["99.50 \u00b1 0.01%", "99.85 \u00b1 0.02%"]);
    for (const r of all) expect(wrongSums(plainReport("Cell", r)).wrong).toEqual([]);
  });
});

test("cycles to draw are typed as numbers and ranges", () => {
  expect(cyclesFrom("1, 2; 10 - 12 40\u201341")).toEqual({ numbers: [1, 2, 10, 11, 12, 40, 41], wrong: [] });
  expect(cyclesFrom("2, x, 5-3")).toEqual({ numbers: [2], wrong: ["x", "5-3"] });
  const cycles = Array.from({ length: 100 }, (_, k) => ({ n: k + 1 })) as Parameters<typeof someOf>[0];
  expect(someOf(cycles)).toEqual([1, 2, 35, 65, 100]);
  expect(someOf(cycles.slice(0, 3))).toEqual([1, 2, 3]);
});

test("saved work keeps the current and the charge, and one without them is no battery any more", () => {
  const [t] = exampleBattery();
  const saved = writeWork({ pictures: [], controls: {}, view: { group: "h", unit: "h", normalise: "none", normaliseChosen: false }, structures: [], measure: {}, traces: [{ ...t, id: 1, visible: true }] } as unknown as StoredWork, "0");
  const [back] = readWork(saved).traces as unknown as Spectrum[];
  expect([back.kind, back.xUnit, back.cycling!.counted, back.recorded!.mass]).toEqual(["bat", "h", true, "10.4 mg"]);
  expect(report(back as Cycled)).toEqual(report(t as Cycled));
});

test("the methods say between which voltages, and leave gaps for what the file can\u2019t know", () => {
  const all = exampleBattery().map((t) => ({ ...t, recorded: { instrument: "Novonix battery cycler" } }));
  const text = methods({ traces: [], unit: "h", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [] }, all, [], "1").methods.join("\n");
  expect(text).toMatch(/Cells were charged and discharged on a Novonix battery cycler between 2\.(79|80) and 4\.30 V/);
  expect(text).toContain("[current or C-rate]");
});

/* ---------- files ---------- */

describe("the files of battery cyclers", () => {
  const made = tested({ every: 300 });
  const n = made.t.length;
  const rows = (row: (i: number) => (string | number)[], sep = ",") => Array.from({ length: n }, (_, i) => row(i).join(sep));
  const clock = (h: number, days = false) => {
    const s = Math.round(h * 3600);
    const two = (v: number) => String(v).padStart(2, "0");
    const hours = Math.floor(s / 3600);
    return `${days ? `  ${Math.floor(hours / 24)}d ${two(hours % 24)}` : two(hours)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
  };
  const way = (i: number) => Math.sign(made.amps[i]);
  const into = made.passed.map(((s) => (q: number, i: number) => (s += i ? Math.max(0, q - made.passed[i - 1]) : 0))(0));
  const out = made.passed.map(((s) => (q: number, i: number) => (s += i ? Math.max(0, made.passed[i - 1] - q) : 0))(0));
  const inStep = made.passed.map(((zero) => (q: number, i: number) => {
    if (i && way(i) && way(i) !== way(i - 1)) zero = made.passed[i - 1];
    return Math.abs(q - zero);
  })(0));
  const open = async (text: string | Uint8Array, name: string): Promise<Spectrum[]> => {
    const o = await openFile(typeof text === "string" ? new TextEncoder().encode(text) : text, name, () => Promise.reject(new Error("not needed")));
    return "traces" in o ? o.traces : (o as { collection: Collection }).collection.sets.flatMap((s) => s.offers.filter((q) => q.first).map((q) => q.read()));
  };
  function expectCell(all: Spectrum[], { counted = true, near = 1e-3 } = {}): Spectrum {
    expect(all.map((t) => t.kind)).toEqual(["bat"]);
    const [t] = all;
    expect([t.xUnit, t.yUnit, t.cycling!.counted]).toEqual(["h", "V", counted]);
    const cycles = cyclesOf(halvesIn(t as Cycled).halves, "charge");
    expect(cycles).toHaveLength(3);
    cycles.forEach((c, i) => {
      expect(Math.abs(c.into.amount / made.truth[i].into - 1)).toBeLessThan(near);
      expect(Math.abs(c.out.amount / made.truth[i].out - 1)).toBeLessThan(near);
    });
    return t;
  }

  const NEWARE = ["DataPoint,Cycle Index,Step Type,Time,Cumulative Time,Current(A),Voltage(V),Capacity(Ah),Spec. Cap.(mAh/g),Chg. Cap.(Ah),DChg. Cap.(Ah),Energy(Wh)", ...rows((i) => [i + 1, 1, ["CC DChg", "Rest", "CC Chg"][way(i) + 1], clock(made.t[i]), clock(made.t[i]), made.amps[i].toFixed(8), made.v[i], inStep[i].toFixed(8), (inStep[i] * 1e5).toFixed(2), into[i].toFixed(8), out[i].toFixed(8), 0])];

  test("Neware: the capacity for each gram says how many there are", async () => {
    const t = expectCell(await open(NEWARE.join("\n"), "cell 7.csv"));
    expect(parseFloat(t.recorded!.mass!)).toBeCloseTo(10, 1);
    expect(t.name).toBe("cell 7");
    expect(t.warnings).toEqual([]);
  });

  test("one that was cut off in the middle of a line, and one with a gap, open as far as they go", async () => {
    const text = NEWARE.join("\n");
    const [t] = await open(text.slice(0, text.length * 0.6), "cut.csv");
    expect(t.kind).toBe("bat");
    expect(t.x.length).toBeGreaterThan(0.55 * n);
    const holes = NEWARE.map((l, i) => (i % 9 === 5 ? l.replace(/,\d\.\d+,/, ",,") : l));
    expect((await open(holes.join("\n"), "holes.csv"))[0].kind).toBe("bat");
  });

  test("Maccor: the time has days, every current is above zero, and a letter says the way", async () => {
    const top = ["Today's Date:\t1 May 2026\tDate of Test:\t1 May 2026", "Filename:\tcell\tProcedure:\tcell.000", "Rec#\tCyc#\tStep\tTestTime\tStepTime\tAmp-hr\tWatt-hr\tAmps\tVolts\tState"];
    const lines = rows((i) => [i + 1, 1, 1, clock(made.t[i], true), clock(made.t[i], true), inStep[i].toFixed(8), 0, Math.abs(made.amps[i]).toFixed(6), made.v[i], "DRC"[way(i) + 1]], "\t");
    const t = expectCell(await open([...top, ...lines].join("\r\n"), "cell.txt"));
    expect(Math.min(...t.cycling!.amps)).toBeCloseTo(-0.001, 6);
  });

  test("voltages above 1000 under Volts are millivolts, and the page says so", async () => {
    const top = ["Rec#\tTestTime\tAmp-hr\tAmps\tVolts\tState"];
    const lines = rows((i) => [i + 1, clock(made.t[i], true), inStep[i].toFixed(8), Math.abs(made.amps[i]).toFixed(6), (1000 * made.v[i]).toFixed(1), "DRC"[way(i) + 1]], "\t");
    const t = expectCell(await open([...top, ...lines].join("\n"), "cell.txt"));
    expect(Math.max(...t.y)).toBeLessThan(4.5);
    expect(t.warnings.join()).toContain("read as millivolts");
  });

  test("Arbin: two sheets that go on from one another are one recording", async () => {
    const head = ["Data_Point", "Test_Time(s)", "Step_Time(s)", "Cycle_Index", "Current(A)", "Voltage(V)", "Charge_Capacity(Ah)", "Discharge_Capacity(Ah)"];
    const all = Array.from({ length: n }, (_, i) => [i + 1, made.t[i] * 3600, 0, 1, made.amps[i], made.v[i], into[i], out[i]]);
    const half = n >> 1;
    const t = expectCell(await open(xlsx([head, ...all.slice(0, half)], undefined, { "Channel_1-008_2": [head, ...all.slice(half)] }, "Channel_1-008_1"), "cell.xlsx"));
    expect(t.x.length).toBe(n);
  });

  test("BaSyTec, Novonix and PEC: their titles are known", async () => {
    const basytec = ["~Resultfile from Basytec Battery Test System", "~Battery: cell", "~Time[s]\tDataSet\tU[V]\tI[A]\tAh[Ah]\tAh-Step\tState", ...rows((i) => [(made.t[i] * 3600).toFixed(1), i, made.v[i], made.amps[i].toFixed(7), made.passed[i].toFixed(8), 0, 0], "\t")];
    expect(expectCell(await open(basytec.join("\n"), "b.txt")).recorded!.instrument).toBe("BaSyTec battery test system");
    const novonix = ["Novonix UHPC", "[Summary]", "Date and Time,Cycle Number,Step Type,Run Time (h),Step Time (h),Current (A),Potential (V),Capacity (Ah)", ...rows((i) => ["2026-05-01", 1, 0, made.t[i].toFixed(6), 0, made.amps[i].toFixed(7), made.v[i], made.passed[i].toFixed(8)])];
    expect(expectCell(await open(novonix.join("\n"), "n.csv")).recorded!.instrument).toBe("Novonix battery cycler");
    const pec = ["Test:,187", "Step,Cycle,Total Time (Seconds),Voltage (mV),Current (mA),Charge Capacity (mAh),Discharge Capacity (mAh)", ...rows((i) => [1, 1, (made.t[i] * 3600).toFixed(1), (1000 * made.v[i]).toFixed(1), (1000 * made.amps[i]).toFixed(4), (1000 * into[i]).toFixed(5), (1000 * out[i]).toFixed(5)])];
    expectCell(await open(pec.join("\n"), "p.csv"));
  });

  test("a current that is above zero while the battery is discharged is turned, and the page says so", async () => {
    const text = ["Time (h),Current (A),Voltage (V)", ...rows((i) => [made.t[i].toFixed(6), (-made.amps[i]).toFixed(7), made.v[i]])].join("\n");
    const t = expectCell(await open(text, "turned.csv"), { counted: false, near: 0.02 });
    expect(t.warnings.join()).toContain("above zero while the battery is discharged");
  });

  test("capacities that don\u2019t agree with the currents are left alone, and the page says so", async () => {
    const text = ["Time (h),Current (A),Voltage (V),Capacity (Ah)", ...rows((i) => [made.t[i].toFixed(6), made.amps[i].toFixed(7), made.v[i], (1000 * made.passed[i]).toFixed(5)])].join("\n");
    expect(expectCell(await open(text, "units.csv"), { counted: false, near: 0.02 }).warnings.join()).toContain("don\u2019t agree");
  });

  test("a clock that begins again in each step goes on, and one that is put back by seconds stands still", async () => {
    let zero = 0;
    const step = made.t.map((t, i) => (i && way(i) !== way(i - 1) && (zero = made.t[i - 1]), t - zero));
    const text = ["Step Time (h),Current (A),Voltage (V)", ...rows((i) => [step[i].toFixed(6), made.amps[i].toFixed(7), made.v[i]])].join("\n");
    const [t] = await open(text, "steps.csv");
    expect(t.x[t.x.length - 1]).toBeCloseTo(made.t[n - 1], 2);
    const back = ["Time (s),Current (A),Voltage (V)", ...rows((i) => [(made.t[i] * 3600 - (i === 50 ? 302 : 0)).toFixed(1), made.amps[i].toFixed(7), made.v[i]])].join("\n");
    const [u] = await open(back, "back.csv");
    expect(u.x[u.x.length - 1]).toBeCloseTo(made.t[n - 1], 2);
  });

  test("what is no battery stays what it was", async () => {
    const line = (row: (k: number) => (string | number)[]) => Array.from({ length: 200 }, (_, k) => row(k).join(","));
    // a potential that is swept to and fro, with a current that changes all the time
    const swept = ["Time (s),Potential (V),Current (A)", ...line((k) => [k, (k < 100 ? k : 200 - k) / 100, (1e-5 * Math.sin(k / 15)).toExponential(4)])].join("\n");
    expect((await open(swept, "cv.csv")).some((t) => t.kind === "bat")).toBe(false);
    const aged = ["Time (h),Voltage (V),Current (A)", ...line((k) => [k, 0.9 - k / 1e4, 0.02])].join("\n");
    expect((await open(aged, "cell.csv")).some((t) => t.kind === "bat")).toBe(false);
  });
});

test("titles of other quantities aren\u2019t taken for these", () => {
  expect(["Spec. Cap. / mAh/g", "TestTime", "Ewe/V", "Q discharge/mA.h", "I/mA"].map((t) => columnOf(t)?.role)).toEqual(["specific", "time", "volts", "discharge", "amps"]);
  expect(["Energy(Wh)", "dQ/dV (Ah/V)", "Internal Resistance (Ohm)", "T1[\u00b0C]", "Date Time", "Power (W)", "control/V/mA", "Wavelength (nm)"].map(columnOf)).toEqual(Array(8).fill(null));
});
