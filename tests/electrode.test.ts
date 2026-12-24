import { describe, expect, test } from "vitest";
import { electrodePairs, isEven, isHeld, isSwept, mended } from "../src/readers/electrode";
import { openFile } from "../src/readers";
import type { Spectrum } from "../src/core/types";
import { xlsx } from "./make";

const HEADS = ["Time (s)", "WE(1).Potential (V)", "WE(1).Current (A)", "Corrected time (s)", "Index"];
const n = 1200;
const times = Array.from({ length: n }, (_, i) => 27.3 + 0.1 * i);
/** Held at 0 V, with the trembling that a real one has. */
const held = times.map((_, i) => 1e-4 * Math.sin(i * 1.7));
const swept = times.map((_, i) => -0.2 + (i < n / 2 ? i : n - 1 - i) * (1 / (n / 2)));
const current = times.map((_, i) => 1e-6 * (1 + Math.sin(i / 90)));
const table = (potential: number[], i = current): number[][] => times.map((t, k) => [t, potential[k], i[k], t - times[0], k + 1]);
const text = (heads: string[], rows: number[][], sep = "\t") => [heads.join(sep), ...rows.map((r) => r.join(sep))].join("\r\n");
const utf16 = (s: string) => {
  const b = new Uint8Array(2 + 2 * s.length);
  b.set([0xff, 0xfe]);
  for (let i = 0; i < s.length; i++) b.set([s.charCodeAt(i) & 255, s.charCodeAt(i) >> 8], 2 + 2 * i);
  return b;
};
async function traces(b: Uint8Array, name = "run.txt"): Promise<Spectrum[]> {
  const o = await openFile(b, name);
  if ("traces" in o) return o.traces;
  if ("collection" in o) return o.collection.sets.flatMap((s) => s.offers.map((q) => q.read()));
  throw new Error("nothing to plot");
}

describe("what a potentiostat writes", () => {
  test("a current at a held potential is plotted against time, and nothing else is", async () => {
    const found = await traces(utf16(text(HEADS, table(held))));
    expect(found.map((s) => [s.kind, s.xUnit, s.xTitle, s.yTitle, s.x.length])).toEqual([["other", "other", "Time (s)", "WE(1).Current (A)", n]]);
    expect(found[0].name).toBe("run");
  });

  test("a voltammogram is the current against the potential, with its way back", async () => {
    const [s, ...more] = await traces(utf16(text(HEADS, table(swept))));
    expect(more).toEqual([]);
    expect([s.kind, s.xUnit, s.yUnit, s.sweeps?.map((w) => w.down)]).toEqual(["cv", "V", "A", [false, true]]);
    // 1 V in 600 readings of 0.1 s
    expect(s.recorded?.scan).toBe("16.7 mV/s");
  });

  test("the same table in a workbook gives the same", async () => {
    const rows = [HEADS, ...table(swept).slice(0, 400)];
    const [s, ...more] = await traces(xlsx(rows), "run.xlsx");
    expect(more).toEqual([]);
    expect([s.kind, s.xUnit, s.yUnit]).toEqual(["cv", "V", "A"]);
    const [still] = await traces(xlsx([HEADS, ...table(held).slice(0, 400)]), "run.xlsx");
    expect(still.xTitle).toBe("Time (s)");
  });

  test("titles that were cut at their blanks are put together", async () => {
    const cut = "Time\t(s)\tWE(1).Potential\t(V)\tWE(1).Current\t(A)\tCorrected\ttime\t(s)\tIndex".split("\t");
    expect(mended(cut, 5)).toEqual(HEADS);
    expect(mended(["Time (s)", "Current (A)"], 2)).toEqual(["Time (s)", "Current (A)"]);
    // where that doesn't give one for each column, they stay as they are
    expect(mended(cut, 6)).toBe(cut);
    const rows = table(held).map((r) => [...r, "", "", "", "", ""].join("\t"));
    const found = await traces(utf16([cut.join("\t"), ...rows].join("\r\n")));
    expect(found.map((s) => [s.xTitle, s.yTitle])).toEqual([["Time (s)", "WE(1).Current (A)"]]);
  });

  test("the columns of other makers", () => {
    const go = (heads: string[], columns: number[][]) => electrodePairs(heads, columns)?.map(({ x, y }) => ({ x, y }));
    const count = times.map((_, i) => i);
    expect(go(["Pt", "T (s)", "Vf (V vs. Ref.)", "Im (A)"], [count, times, swept, current])).toEqual([{ x: 2, y: 3 }]);
    expect(go(["time/s", "Ewe/V", "<I>/mA", "cycle number"], [times, swept, current, count])).toEqual([{ x: 1, y: 2 }]);
    // what was asked for is smoother than what was measured
    expect(go(["Potential applied (V)", "Time (s)", "WE(1).Current (A)", "WE(1).Potential (V)", "Scan", "Index"], [swept, times, current, swept, count, count])).toEqual([{ x: 0, y: 2 }]);
    // a ring and a disk
    expect(go(["Time (s)", "Potential (V)", "WE(1).Current (A)", "WE(2).Current (A)"], [times, swept, current, current])).toEqual([{ x: 1, y: 2 }, { x: 1, y: 3 }]);
    expect(go(["Time (s)", "E vs. SCE (V)", "I (mA)"], [times, swept, current])).toEqual([{ x: 1, y: 2 }]);
    // a held current
    expect(go(["Time (s)", "Potential (V)", "Current (A)"], [times, swept, times.map(() => 1e-3)])).toEqual([{ x: 0, y: 1 }]);
  });

  test("tables that say enough by themselves are left alone", () => {
    expect(electrodePairs(["Potential (V)", "Current (A)"], [swept, current])).toBeNull();
    expect(electrodePairs(["Time (s)", "Current (A)"], [times, current])).toBeNull();
    expect(electrodePairs(["Time (s)", "Potential (V)", "Current (A)", "Absorbance"], [times, swept, current, current])).toBeNull();
    expect(electrodePairs(["Potential (V)", "Current (A)", "Potential (V)", "Current (A)", "Index"], [swept, current, swept, current, times])).toBeNull();
    expect(electrodePairs(["", "", ""], [times, swept, current])).toBeNull();
  });

  test("the scan rate is in V/s, whatever the columns are in", () => {
    const [volts, millivolts, minutes] = [electrodePairs(["t (s)", "E (V)", "I (A)"], [times, swept, current]), electrodePairs(["t (s)", "E (mV)", "I (A)"], [times, swept.map((v) => 1000 * v), current]), electrodePairs(["Time (min)", "E (V)", "I (A)"], [times.map((t) => t / 60), swept, current])];
    for (const found of [volts, millivolts, minutes]) expect(found?.[0].rate).toBeCloseTo(1 / 60, 3);
  });

  test("what is swept changes evenly, and what is held doesn't change", () => {
    expect([swept, held, current].map((v) => isEven(times, v))).toEqual([true, false, false]);
    // the potential of a battery that is charged
    expect(isEven(times, times.map((_, i) => 3 + 0.2 * Math.log(1 + i)))).toBe(false);
    expect([isHeld(held, 0, 0.005), isHeld(swept, 0, 0.005), isHeld(times.map((_, i) => 1e-3 * (1 + 0.004 * Math.sin(i))), 0.01), isHeld([1], 1)]).toEqual([true, false, true, false]);
  });

  test("a step isn't a sweep, and neither is noise", () => {
    expect(isSwept(swept, 0.01)).toBe(true);
    expect(isSwept(held, 0.01)).toBe(false);
    expect(isSwept(held.map((v, i) => v + (i > 300 ? 0.6 : 0)), 0.01)).toBe(false);
    expect(isSwept([1, 2], 0.01)).toBe(false);
  });
});
