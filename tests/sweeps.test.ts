import { describe, expect, test } from "vitest";
import { curveName, sweepsApart, sweepsIn } from "../src/core/sweeps";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import type { Trace } from "../src/core/trace";
import { openFile, readPasted, type Opened } from "../src/readers";
import { xlsx } from "./make";

const tracesOf = (o: Opened) => {
  if (!("traces" in o)) throw new Error("no traces");
  return o.traces;
};
const bytes = (s: string) => new TextEncoder().encode(s);
/** Potentials from `lo` to `hi` and back, `cycles` times. */
const there = (n: number, lo: number, hi: number, cycles = 1): number[] =>
  Array.from({ length: 2 * n * cycles + 1 }, (_, i) => Number((lo + ((hi - lo) * (i % (2 * n) <= n ? i % (2 * n) : 2 * n - (i % (2 * n)))) / n).toFixed(6)));
const peak = (v: number, at: number) => Math.exp(-(((v - at) / 0.06) ** 2));
/** A reversible couple: oxidised on the way up, reduced on the way down. */
const current = (vs: number[]) => vs.map((v, i) => (i && vs[i] < vs[i - 1] ? -4 * peak(v, 0.49) - 1 : 5 * peak(v, 0.55) + 1));
const rows = (heads: string[], vs: number[], sep = "\t") => [heads.join(sep), ...vs.map((v, i) => `${v}${sep}${current(vs)[i].toFixed(4)}`)].join("\n");
const highest = (x: ArrayLike<number>, y: ArrayLike<number>, sign = 1) => x[Array.from(y).reduce((b, v, i) => (sign * v > sign * y[b] ? i : b), 0)];

describe("curves that run back", () => {
  test("a voltammogram has a way there and a way back", () => {
    const x = there(100, -0.2, 0.8);
    const all = sweepsIn(x, current(x))!;
    expect(all.map((s) => s.down)).toEqual([false, true]);
    for (const s of all) {
      expect(s.x.every((v, i) => i === 0 || v >= s.x[i - 1])).toBe(true);
      expect([s.x[0], s.x.at(-1), s.x.length]).toEqual([-0.2, 0.8, 101]);
    }
    expect(highest(all[0].x, all[0].y)).toBeCloseTo(0.55, 2);
    expect(highest(all[1].x, all[1].y, -1)).toBeCloseTo(0.49, 2);
  });

  test("every cycle counts, also one that begins in the middle", () => {
    const x = there(100, 0, 1, 3);
    expect(sweepsIn(x, current(x))).toHaveLength(6);
    // from 0.5 up to 1, down to 0, and up again until it was stopped
    const middle = x.slice(50, 250);
    expect(sweepsIn(middle, current(middle))!.map((s) => [s.x[0], s.x.at(-1), s.down])).toEqual([[0.5, 1, false], [0, 1, true], [0, 0.49, false]]);
  });

  test("scans one below the other all go the same way", () => {
    const one = Array.from({ length: 50 }, (_, i) => 400 + i);
    const all = sweepsIn([...one, ...one, ...one], Array.from({ length: 150 }, (_, i) => i))!;
    expect(all.map((s) => [s.down, s.x.length, s.y[0]])).toEqual([[false, 50, 0], [false, 50, 50], [false, 50, 100]]);
  });

  test("what goes one way, scatters, or is in no order stays whole", () => {
    const up = Array.from({ length: 100 }, (_, i) => i / 100);
    expect(sweepsIn(up, up)).toBeNull();
    expect(sweepsIn([...up].reverse(), up)).toBeNull();
    // the positions were measured, and tremble a little
    const trembling = up.map((v, i) => v + (i % 2 ? 0.012 : 0));
    expect(sweepsIn(trembling, up)).toBeNull();
    // a calibration that was typed in as it was measured
    expect(sweepsIn([5, 1, 3, 2, 4, 9, 7, 8, 6, 10, 0, 12], up)).toBeNull();
    expect(sweepsIn(up.map((_, i) => (i * 37) % 100), up)).toBeNull();
    expect(sweepsIn([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], up)).toBeNull();
    expect(sweepsIn([], [])).toBeNull();
  });

  test("scatter doesn't hide where a curve turns", () => {
    const x = there(200, 0, 1).map((v, i) => v + 0.004 * Math.sin(i * 12.9));
    const all = sweepsIn(x, x)!;
    expect(all.map((s) => s.down)).toEqual([false, true]);
    expect(all.every((s) => s.x.every((v, i) => i === 0 || v >= s.x[i - 1]))).toBe(true);
  });

  test("the ways share the name of their curve", async () => {
    const [cv] = tracesOf(await openFile(bytes(rows(["E (V)", "I (mA)"], there(100, 0, 1))), "ferrocene.txt"));
    const parts = sweepsApart(cv);
    expect(parts.map((s) => [s.name, s.loop, curveName(s.name)])).toEqual([["ferrocene (forward)", "ferrocene", "ferrocene"], ["ferrocene (back)", "ferrocene", "ferrocene"]]);
    expect(parts.every((s) => !("sweeps" in s))).toBe(true);
    expect(curveName("CdSe (back in air)")).toBe("CdSe (back in air)");
    const saved = writeWork({ pictures: [], controls: {}, view: { group: "other", unit: "other", normalise: "none", normaliseChosen: false }, structures: [], measure: {}, traces: parts.map((s, i): Trace => ({ ...s, id: i + 1, visible: true })) } as StoredWork, "0");
    expect(readWork(saved).traces.map((t) => t.loop)).toEqual(["ferrocene", "ferrocene"]);
  });
});

describe("where they come from", () => {
  const cv = there(80, 0.2, 1);
  const ways = (all: ReturnType<typeof sweepsApart>) => all.map((s) => [s.name, s.kind, s.xUnit, s.xTitle, s.yTitle]);

  test.each([["Potential (V)", "Current (uA)"], ["Ewe/V", "<I>/mA"], ["E vs. Ag/AgCl (V)", "I (A)"]])("text, pasted cells and workbooks with %s", async (x, y) => {
    const text = rows([x, y], cv);
    const cells = text.split("\n").map((l, i) => l.split("\t").map((c) => (i ? Number(c) : c)));
    for (const [o, name] of [[await openFile(bytes(text), "cv.txt"), "cv"], [await openFile(bytes(rows([x, y], cv, ",")), "cv.csv"), "cv"], [readPasted(text), "Pasted"], [await openFile(xlsx(cells), "cv.xlsx"), "My data"]] as const) {
      expect(ways(tracesOf(o).flatMap(sweepsApart))).toEqual([[`${name} (forward)`, "other", "other", x, y], [`${name} (back)`, "other", "other", x, y]]);
    }
  });

  test("several, each with its own potential", async () => {
    const text = rows(["E (V)", "I (A)"], cv).split("\n").map((l) => `${l}\t${l}`).join("\n");
    for (const o of [await openFile(bytes(text), "cv.txt"), readPasted(text)]) {
      const all = tracesOf(o).flatMap(sweepsApart);
      expect(all).toHaveLength(4);
      expect(all.every((s) => s.xTitle === "E (V)" && s.yTitle === "I (A)")).toBe(true);
      expect(new Set(all.map((s) => curveName(s.name))).size).toBe(2);
    }
  });

  test("a potential that goes one way, from 0.2 to 1 V, isn't an energy", async () => {
    const [s] = tracesOf(await openFile(bytes(rows(["Potential (V)", "Current (A)"], cv.slice(0, 80))), "lsv.txt"));
    expect([s.xUnit, s.kind, s.sweeps]).toEqual(["other", "other", undefined]);
  });

  test("with the time in the first column, the current is still against the potential", () => {
    const text = ["Time (s)\tPotential (V)\tCurrent (A)", ...cv.map((v, i) => `${i / 10}\t${v}\t${current(cv)[i]}`)].join("\n");
    expect(tracesOf(readPasted(text)).map((s) => [s.xTitle, s.yTitle, s.sweeps?.map((w) => w.down)])).toEqual([["Potential (V)", "Current (A)", [false, true]]]);
  });

  test("shifts of a spectrum never run back", () => {
    const wave = Array.from({ length: 200 }, (_, i) => 700 - i);
    const [s] = tracesOf(readPasted(["Wavelength (nm)\tAbs", ...wave.map((v) => `${v}\t${peak(v / 100, 5.5)}`)].join("\n")));
    expect([s.sweeps, s.x[0]]).toEqual([undefined, 501]);
  });
});
