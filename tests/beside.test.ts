import { describe, expect, it } from "vitest";
import { toCsv, type Sheet } from "../src/core/csv";
import { asElectric } from "../src/core/currents";
import { type FigureOptions, renderFigure, type Series } from "../src/core/figure";
import { treated } from "../src/core/infrared";
import { setPrep } from "../src/core/prepare";
import { divide, toUnit, usable } from "../src/core/process";
import { sweepsApart, sweepsIn } from "../src/core/sweeps";
import type { Trace } from "../src/core/trace";
import { openFile, readPasted } from "../src/readers";
import { cellsOf } from "../src/readers/text";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { caption } from "../src/core/writeup";
import { xlsx } from "./make";

/* The errors and the names that a table gives its readings stay beside them, whatever is done to a trace. */

const of = (...v: number[]) => Float64Array.from(v);
const trace = (more: Partial<Trace> = {}): Trace => ({
  id: 1, visible: true, name: "Quenching", source: "a.xlsx", kind: "other", xUnit: "other", yUnit: "", xTitle: "c (mM)", yTitle: "Yield (%)", warnings: [],
  x: of(0, 1, 2, 5, 8, 10), y: of(80, 60, 50, 30, 20, 10), errors: of(4, 3, NaN, 2, 1, 1), called: ["Blank", "S1", "S2", "S3", "S4", "S5"], given: "sd", ...more,
});

describe("errors and names beside the readings", () => {
  it("turn round with the axis, and are rescaled with the light", () => {
    const t = trace({ kind: "emission", xUnit: "nm", x: of(400, 420, 440, 460, 480, 500), errors: of(4, 3, 2, 2, 1, 1) });
    const plain = toUnit(t, "eV", false);
    expect(plain.called).toEqual(["S5", "S4", "S3", "S2", "S1", "Blank"]);
    expect([...plain.errors!]).toEqual([1, 1, 2, 2, 3, 4]);
    const p = toUnit(t, "eV");
    p.y.forEach((v, i) => expect(p.errors![i] / v).toBeCloseTo(plain.errors![i] / plain.y[i], 9));
    expect(p.y[0]).not.toBeCloseTo(plain.y[0], 3);
  });

  it("are scaled with a trace, and never below zero", () => {
    expect([...divide(trace(), -80).errors!].map((v) => Number(v.toFixed(4)))).toEqual([0.05, 0.0375, NaN, 0.025, 0.0125, 0.0125]);
    expect(divide(trace(), 4).called).toEqual(trace().called);
  });

  it("are cut where a spectrum is cut", () => {
    const x = Float64Array.from({ length: 200 }, (_, i) => 200 + i);
    const dark = trace({ kind: "absorption", xUnit: "nm", x, y: x.map((v) => (v < 230 ? 10 : 0.5)), errors: x.map((v) => v / 1000), called: Array.from(x, String) });
    const { trace: t, from } = usable(dark);
    expect(from).toBeGreaterThan(229);
    expect(t.x[0]).toBeGreaterThan(200);
    expect([...t.errors!]).toEqual(Array.from(t.x, (v) => v / 1000));
    expect(t.called).toEqual(Array.from(t.x, String));
  });

  it("follow the steps of Correct and keep, and come back when those are undone", () => {
    const t = trace();
    setPrep(t, { times: 10, keep: [1, 8] });
    expect([...t.y]).toEqual([600, 500, 300, 200]);
    expect([...t.errors!]).toEqual([30, NaN, 20, 10]);
    expect(t.called).toEqual(["S1", "S2", "S3", "S4"]);
    setPrep(t, { times: 2 });
    expect([...t.errors!]).toEqual([8, 6, NaN, 4, 2, 2]);
    setPrep(t, {});
    expect(t).toEqual(trace());
  });

  it("don\u2019t claim an error that no longer holds after smoothing", () => {
    const t = trace();
    const notes = setPrep(t, { smooth: 5 });
    expect(t.errors).toBeUndefined();
    expect(t.called).toHaveLength(6);
    expect(notes.join(" ")).toContain("error bars");
    setPrep(t, {});
    expect([...t.errors!]).toEqual([4, 3, NaN, 2, 1, 1]);
  });

  it("go with each way of a curve that runs back", () => {
    const x = Array.from({ length: 41 }, (_, i) => 20 - Math.abs(20 - i));
    const sweeps = sweepsIn(x, x.map((v, i) => v + (i > 20 ? 1 : 0)))!.map((w) => ({ ...w, errors: Float64Array.from(w.rows!, (i) => i / 10), called: w.rows!.map((i) => `reading ${i + 1}`) }));
    const [up, down] = sweepsApart(trace({ sweeps }));
    expect([up, down].map((w) => [w.x.length, w.errors!.length, w.called!.length])).toEqual([[21, 21, 21], [21, 21, 21]]);
    expect([up.called![0], up.called![20], down.called![0], down.called![20]]).toEqual(["reading 1", "reading 21", "reading 41", "reading 21"]);
    expect([up.errors![0], up.errors![20], down.errors![0], down.errors![20]]).toEqual([0, 2, 4, 2]);
  });

  it("change their unit with the currents, and with light that is turned into absorbance", () => {
    const i = asElectric(trace({ xTitle: "Potential (mV)", yTitle: "Current (\u00b5A)" }));
    expect(i).toMatchObject({ kind: "cv", xUnit: "V", yUnit: "A" });
    expect(i.errors![0]).toBeCloseTo(4e-6, 12);
    const ir = trace({ kind: "transmittance", xUnit: "cm-1", yUnit: "%", x: of(1000, 1100, 1200, 1300, 1400, 1500), errors: of(0.8, 0.6, 0.5, 0.3, 0.2, 0.1) });
    // 1% of any transmittance is 0.00434 in the absorbance
    treated(ir, "absorbance", false).errors!.forEach((e) => expect(e).toBeCloseTo(0.01 / Math.LN10, 6));
  });

  it("are saved with the work, also under a step", () => {
    const t = trace({ samples: true });
    setPrep(t, { times: 10 });
    const work = { pictures: [], controls: {}, view: { group: "other", unit: "other", normalise: "none", normaliseChosen: false }, structures: [], measure: {}, traces: [t, trace()] } as unknown as StoredWork;
    const back = readWork(writeWork(work, "0")).traces;
    for (const [i, one] of [t, trace()].entries()) {
      expect(back[i].errors).toEqual(one.errors);
      expect(back[i].called).toEqual(one.called);
      expect(back[i].given).toBe("sd");
    }
    expect(back[0].raw!.errors).toEqual(trace().errors);
    expect(back.map((b) => b.samples)).toEqual([true, undefined]);
    // a list that doesn't fit isn't used
    const bad = JSON.parse(writeWork(work, "0"));
    bad.traces[1].errors = [1, 2];
    bad.traces[1].called = "S1";
    const [, odd] = readWork(JSON.stringify(bad)).traces;
    expect([odd.errors, odd.called, odd.y.length]).toEqual([undefined, undefined, 6]);
  });
});

describe("errors and names on the figure", () => {
  const { x, y, errors, called } = trace();
  const points = (more: Partial<Series> = {}): Series => ({ label: "Quenching", color: "#257de0", dash: "", x, y, marks: "points", spread: errors, shows: "se", names: called, ...more });
  const options: FigureOptions = { widthCm: 8, heightCm: 6, fontPt: 8, linePt: 1, xLabel: "c (mM)", yLabel: "Yield (%)", xUnit: "other", xReverse: false, yLog: false, legend: "auto", strip: false, background: true };

  it("leaves out the bar of a reading without an error", () => {
    const { svg } = renderFigure([points()], options);
    expect(svg).not.toMatch(/NaN|undefined/);
    // up, and an end above and below
    expect(/<path d="([^"]*)" stroke="#257de0"[^>]*fill="none"/.exec(svg)![1].match(/V/g)).toHaveLength(5);
  });

  it("makes room for error bars only where they are drawn", () => {
    const tall = { spread: of(0, 0, 0, 500, 0, 0) };
    expect(renderFigure([points(tall)], options).geometry.yRange![1]).toBeGreaterThan(500);
    expect(renderFigure([points({ ...tall, marks: undefined })], options).geometry.yRange![1]).toBeLessThan(120);
  });

  it("saves them to the right of the readings, and says what the errors are", () => {
    const rows = toCsv({ series: [points(), points({ label: "Other", spread: undefined, names: undefined })], xLabel: "c (mM)", yLabel: "Yield (%)" }).split("\r\n");
    expect(rows.slice(0, 5)).toEqual([
      "Quenching,,,,Other,", "c (mM),Yield (%),Standard error of the mean,Name,c (mM),Yield (%)", "0,80,4,Blank,0,80", "1,60,3,S1,1,60", "2,50,,S2,2,50",
    ]);
    expect(toCsv({ series: [points({ shows: "given" })], xLabel: "c", yLabel: "y" }).split("\r\n")[1]).toBe("c,y,Error,Name");
  });

  it("come back from the saved CSV, with what they are", async () => {
    for (const shows of ["sd", "se", "ci", "given"] as const) {
      const both = toCsv({ series: [points({ shows, names: undefined }), points({ label: "Other", shows, names: undefined })], xLabel: "c (mM)", yLabel: "Yield (%)" });
      const o = await openFile(new TextEncoder().encode(both), "a.csv");
      const kind = shows === "given" ? undefined : shows;
      expect("traces" in o && o.traces.map((t) => [t.name, t.given, [...t.y], [...t.errors!]])).toEqual(["Quenching", "Other"].map((name) => [name, kind, [...y], [...errors!]]));
    }
  });

  it("come back from the saved CSV with their names", async () => {
    const both = toCsv({ series: [points(), points({ label: "Other", names: called!.map((s) => `${s}*`) })], xLabel: "c (mM)", yLabel: "Absorbance" });
    const o = await openFile(new TextEncoder().encode(both), "a.csv");
    expect("traces" in o && o.traces.map((t) => [t.name, t.kind, t.given, [...t.y], [...t.errors!], t.called])).toEqual([["Quenching", "absorption", "se", [...y], [...errors!], called], ["Other", "absorption", "se", [...y], [...errors!], called!.map((s) => `${s}*`)]]);
  });

  it("says in the caption what the bars show, or leaves a gap for it", () => {
    const shown = { traces: [trace()], unit: "other" as const, normalise: "none" as const, rescaled: false, strip: false, labelled: false, structures: [] };
    expect(caption({ ...shown, barred: ["sd"] })).toContain("Error bars show the standard deviation.");
    expect(caption({ ...shown, barred: ["given"] })).toContain("Error bars show [what the error bars are].");
    expect(caption(shown)).not.toContain("rror bars");
  });
});

describe("a figure that was saved as CSV opens again", () => {
  const named = (n: number, before = "P") => Array.from({ length: n }, (_, i) => `${before}${i}`);
  /** So many points of a decay with these errors and names. */
  const one = (label: string, n: number, more: { errors?: true; names?: string[]; every?: number } = {}): Series => {
    const at = Float64Array.from({ length: n }, (_, i) => (more.every ?? 6) * i);
    return { label, color: "", dash: "", x: at, y: at.map((v) => Number((label.length * Math.exp(-v / 90)).toFixed(4))), ...(more.errors && { spread: at.map((_, i) => (i + 1) / 100) }), ...(more.names && { names: more.names }) };
  };
  const sheet = (...series: Series[]): Sheet => ({ series, xLabel: "Time (h)", yLabel: "PL area (a.u.)" });
  /** As the file, copied from Excel, and as the workbook that Excel makes of it. */
  const expectAgain = async (...sheets: Sheet[]) => {
    const csv = toCsv(...sheets);
    const rows = csv.trimEnd().split("\r\n").map((l) => cellsOf(l, ",").map((c) => (c === "" ? null : Number.isNaN(Number(c)) ? c : Number(c))));
    const all = sheets.flatMap((s) => s.series.map((q) => ({ ...q, label: s.letter ? `${s.letter}: ${q.label}` : q.label, title: s.yLabel })));
    for (const how of ["csv", "pasted", "xlsx"]) {
      const o = how === "csv" ? await openFile(new TextEncoder().encode(`\ufeff${csv}`), "figure.csv") : how === "pasted" ? readPasted(rows.map((r) => r.map((c) => c ?? "").join("\t")).join("\r\n")) : await openFile(xlsx(rows), "figure.xlsx");
      const traces = "traces" in o ? o.traces : [];
      // a workbook with one curve calls it by all that stands over it
      const name = (q: (typeof all)[number]) => (all.length > 1 || how === "csv" ? q.label : `${q.label}, ${q.title}`);
      expect([how, ...traces.map((t) => [t.name, [...t.x], [...t.y], t.errors && [...t.errors], t.called, t.warnings])]).toEqual([how, ...all.map((q) => [name(q), [...q.x], [...q.y], q.spread && [...q.spread], q.names, []])]);
    }
  };

  it.each([[5, 6, 7], [7, 6, 5], [3, 5], [2, 5], [3, 9], [9, 3], [60, 2]])("with errors of %d and %d points", async (...many) => {
    await expectAgain(sheet(...many.filter(Number.isFinite).map((n, i) => one(`Sample ${"I".repeat(i + 1)}`, n, { errors: true }))));
  });

  it("where every trace has something else beside its points, and few of them", async () => {
    await expectAgain(sheet(one("Bare", 3, { errors: true, names: named(3) }), one("Coated", 4, { errors: true }), one("Fitted", 5)));
    await expectAgain(sheet(one("Coated", 5, { names: named(5) }), one("Bare", 6, { names: named(6, "Q") })));
  });

  it("with the names of points beside a longer line", async () => {
    await expectAgain(sheet(one("Bare", 6, { errors: true, names: named(6) }), one("Bare, fit", 60)));
    await expectAgain(sheet(one("Bare, fit", 60), one("Bare", 6, { names: named(6) }), one("Coated", 3, { errors: true, names: named(3), every: 40 })));
  });

  it("with names that are numbers, or that some points don't have", async () => {
    for (const names of [["1", "2", "3", "4", "5", "6"], ["a", "", "c", "", "e", "f"]]) {
      await expectAgain(sheet(one("Bare", 6, { errors: true, names })));
      await expectAgain(sheet(one("Bare", 6, { names }), one("Bare, fit", 60)));
    }
  });

  it("with panels of other quantities", async () => {
    const spectrum: Sheet = { series: [one("Dots", 60)], xLabel: "Wavelength (nm)", yLabel: "Absorbance", letter: "a" };
    await expectAgain(spectrum, { ...sheet(one("Bare", 6, { errors: true, names: named(6) }), one("Bare, fit", 80)), letter: "b" });
    await expectAgain(spectrum, { series: [one("Rates", 60), one("Rates, fit", 40)], xLabel: "Dose", yLabel: "Rate (1/s)", letter: "b" });
  });
});
