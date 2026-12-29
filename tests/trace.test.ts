import { describe, expect, it } from "vitest";
import { openedAlike, sameRange, type Trace } from "../src/core/trace";

let id = 0;
/** A trace whose file doesn't say what it holds, from the first of a few files. */
const trace = (more: Partial<Trace> = {}, from = 500, to = 650): Trace => {
  const x = Float64Array.from({ length: 16 }, (_, i) => from + ((to - from) * i) / 15);
  return { id: ++id, visible: true, name: "a", source: "a.sp", kind: "other", x, y: x.map(() => 1), xUnit: "nm", yUnit: "", warnings: [], opened: { file: 1, batch: 1, name: "a" }, ...more };
};
const file = (n: number, batch = 1) => ({ opened: { file: n, batch, name: "a" } });
const cell = (x: number, y: number, sep = ",") => ({ at: { sep, from: 1, to: 16, titles: 0, x, y } });

describe("traces that were opened together", () => {
  it("are alike if their files are of the same making", () => {
    const made = (instrument: string) => ({ recorded: { instrument } });
    expect(openedAlike(trace(made("LS55")), trace({ ...made("LS55"), ...file(2) }))).toBe(true);
    expect(openedAlike(trace(made("LS55")), trace({ ...made("Lambda 35"), ...file(2) }))).toBe(false);
    // opened later, or with work that was saved
    expect(openedAlike(trace(), trace(file(2, 2)))).toBe(false);
    expect(openedAlike(trace({ opened: undefined }), trace({ opened: undefined }))).toBe(false);
  });

  it("are alike if they stand in one table, or in tables of one shape", () => {
    expect(openedAlike(trace(cell(0, 1)), trace(cell(0, 2)))).toBe(true);
    expect(openedAlike(trace(cell(0, 1)), trace(cell(2, 3)))).toBe(true);
    expect(openedAlike(trace(cell(0, 1)), trace({ ...cell(0, 1), ...file(2) }))).toBe(true);
    expect(openedAlike(trace(cell(0, 1)), trace({ ...cell(0, 1, ";"), ...file(2) }))).toBe(false);
    expect(openedAlike(trace(cell(0, 1)), trace({ ...cell(1, 2), ...file(2) }))).toBe(false);
  });

  it("aren't if anything is known that tells them apart", () => {
    for (const more of [{ kind: "emission" }, { xUnit: "eV" }, { yUnit: "mW" }, { xTitle: "Time (s)" }] satisfies Partial<Trace>[]) expect(openedAlike(trace(), trace(more)), Object.keys(more)[0]).toBe(false);
    const titled = (yTitle: string) => trace({ yTitle });
    expect(openedAlike(titled("Weight (mg)"), titled("Derivative (mg/min)"))).toBe(false);
    // names of samples are no quantities
    expect(openedAlike(titled("ZnO"), titled("CdS"))).toBe(true);
    expect(openedAlike(titled("dye (10 mM)"), titled("dye (2.5 mM)"))).toBe(true);
  });

  it("can be the same thing only if they cover about the same range", () => {
    expect(sameRange(trace(), trace({}, 520, 680))).toBe(true);
    expect(sameRange(trace(), trace({}, 650, 500))).toBe(true);
    // an excitation spectrum ends where the emission begins
    expect(sameRange(trace(), trace({}, 300, 520))).toBe(false);
  });
});
