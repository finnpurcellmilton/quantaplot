import { describe, expect, test } from "vitest";
import { toCsv } from "../src/core/csv";
import { renderFigure, type FigureOptions, type Series } from "../src/core/figure";
import { impedanceOf } from "../src/core/impedance";
import { unitNow } from "../src/core/labels";
import { inShort, preparation, setPrep, type Preparable } from "../src/core/prepare";
import type { Spectrum } from "../src/core/types";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { caption, methods, type Shown } from "../src/core/writeup";
import { exampleImpedance } from "../src/example-eis";
import { openFile, type Opened } from "../src/readers";
import { beginnings, columnOf } from "../src/readers/impedance";
import type { Collection } from "../src/readers/sets";
import { opj, xlsx, type Cell } from "./make";

/* An arc of 100 \u03a9 after 10 \u03a9, from 100 kHz to 0.1 Hz. */
const F = Array.from({ length: 31 }, (_, i) => Number((10 ** (5 - i / 5)).toPrecision(6)));
const at = (f: number, big = 1) => {
  const q = 2 * Math.PI * f * 1e-3;
  return { re: big * (10 + 100 / (1 + q * q)), im: (big * (-100 * q)) / (1 + q * q) };
};
const Z = F.map((f) => ({ f, ...at(f), size: Math.hypot(at(f).re, at(f).im), phase: (Math.atan2(at(f).im, at(f).re) * 180) / Math.PI }));
const e = (v: number) => v.toExponential(5);

const text = (lines: string[]) => new TextEncoder().encode(lines.join("\r\n"));
const all = (o: Opened): Spectrum[] => ("traces" in o ? o.traces : (o as { collection: Collection }).collection.sets.flatMap((s) => s.offers.map((q) => q.read() as Spectrum)));
const open = async (lines: string[], name = "cell.txt") => all(await openFile(text(lines), name));
/** Is it the arc above? */
function same(s: Spectrum, big = 1, digits = 3) {
  expect([s.kind, s.xUnit, s.yUnit]).toEqual(["eis", "ohm", "ohm"]);
  const z = impedanceOf(s)!;
  expect(z.f.length).toBe(31);
  for (let i = 0; i < 31; i++) {
    expect(z.f[i] / F[i]).toBeCloseTo(1, digits);
    expect(z.re[i] / (big * Z[i].re)).toBeCloseTo(1, digits);
    expect(z.im[i] / (big * Z[i].im)).toBeCloseTo(1, digits);
  }
}

describe("what a title says", () => {
  const say = (t: string) => {
    const c = columnOf(t);
    return c && [c.role, c.by, ...(c.dense ? ["cm2"] : [])];
  };
  test.each<[string, (string | number)[] | null]>([
    ["Freq(Hz)", ["f", 1]], ["freq/Hz", ["f", 1]], ["Frequency (kHz)", ["f", 1e3]], ["\u03c9 (rad/s)", ["f", 1 / (2 * Math.PI)]], ["Frequency [Hz]", ["f", 1]],
    ["Z'(a)", ["re", 1]], ["Z''(b)", ["im", 1]], ["Z\u2032 (\u03a9)", ["re", 1]], ["\u2212Z\u2033 (k\u03a9)", ["im", -1e3]], ["-Z'' / ohm", ["im", -1]], ["Zreal", ["re", 1]], ["Zimag", ["im", 1]],
    ["Re(Z)/Ohm", ["re", 1]], ["-Im(Z)/Ohm", ["im", -1]], ["Zre (ohms)", ["re", 1]], ["Zimg", ["im", 1]], ["neg. Z'' [Ohm]", ["im", -1]],
    ["|Z| (\u03a9)", ["size", 1]], ["Zmod", ["size", 1]], ["Zphz", ["phase", 1]], ["Phase/deg", ["phase", 1]], ["\u2212Phase (\u00b0)", ["phase", -1]], ["Phase(Z)/deg", ["phase", 1]],
    ["Z' (Ohm cm2)", ["re", 1, "cm2"]], ["-Z'' (k\u03a9 cm\u00b2)", ["im", -1e3, "cm2"]],
    ["Re(Y)/Ohm-1", null], ["Re(Zce)/Ohm", null], ["Wavelength (nm)", null], ["Time (s)", null], ["R", null], ["Temperature (K)", null], ["Zone", null],
  ])("%s", (title, should) => expect(say(title)).toEqual(should));
});

describe("impedance in text files", () => {
  test("ZPlot", async () => {
    const [s, ...more] = await open(["ZPLOT2 ASCII", "ZPlot Version 3.5c", "Experiment Type: Sweep Frequency, Control Voltage", "Open Circuit Potential (V): 0.0033", "  Freq (Hz)    Ampl     Bias   Time(Sec)   Z'(a)    Z''(b)    GD   Err   Range", "End Comments", ...Z.map((z, i) => [e(z.f), "1.0000E-02", "0.0000E+00", e(i), e(z.re), e(z.im), "0.0000E+00", "0", "3"].join("\t"))], "cell.z");
    expect(more).toEqual([]);
    same(s);
    expect([s.name, s.warnings]).toEqual(["cell", []]);
  });

  test("CH Instruments", async () => {
    const [s] = await open(["Dec. 25, 2026   10:00:00", "A.C. Impedance", "Instrument Model:  CHI660E", "Header:", "High Frequency (Hz) = 1e+5", "Low Frequency (Hz) = 0.1", "Freq/Hz, Z'/ohm, Z\"/ohm, Z/ohm, Phase/deg", "", ...Z.map((z) => [z.f, z.re, z.im, z.size, z.phase].map(e).join(", "))]);
    same(s);
    expect(s.recorded?.instrument).toBe("CH Instruments CHI660E");
  });

  test("semicolons with decimal commas, as Autolab and PalmSens write them", async () => {
    const comma = (v: number) => String(Number(v.toPrecision(8))).replace(".", ",");
    same((await open(["Index;Frequency (Hz);Z' (\u03a9);-Z'' (\u03a9);Z (\u03a9);-Phase (\u00b0);Time (s)", ...Z.map((z, i) => [String(i + 1), ...[z.f, z.re, -z.im, z.size, -z.phase, 3 * i].map(comma)].join(";"))]))[0]);
  });

  test("tabs with units in the line below", async () => {
    same((await open(["Freq\tZreal\tZimag\tZmod\tZphz", "Hz\tohm\tohm\tohm\tdeg", ...Z.map((z) => [z.f, z.re, z.im, z.size, z.phase].map(e).join("\t"))]))[0]);
  });

  test("only the size and the phase, in k\u03a9 and with either sign", async () => {
    for (const sign of [1, -1]) same((await open(["Frequency (Hz),|Z| (k\u03a9),Phase (deg)", ...Z.map((z) => [z.f, z.size / 1000, sign * z.phase].map(e).join(","))]))[0]);
  });

  test("an imaginary part whose title forgets its minus sign is taken for what it is, and that is said", async () => {
    const [s] = await open(["f (Hz),Z' (ohm),Z'' (ohm)", ...Z.map((z) => [z.f, z.re, -z.im].map(e).join(","))]);
    same(s);
    expect(s.warnings.join()).toMatch(/taken as \u2212Z\u2033/);
  });

  test("three columns without titles", async () => {
    const [s] = await open(Z.map((z) => [z.f, z.re, z.im].map(e).join(",")), "cell.csv");
    same(s);
    expect(s.warnings.join()).toMatch(/no titles/);
    // something else in three columns stays what it is
    const [other] = await open(F.map((_, i) => [400 + i, 1 + i, 2 + i].join(",")), "scan.csv");
    expect(other.kind).not.toBe("eis");
  });

  test("several spectra one after the other, and beside one another under their names", async () => {
    const rows = (big: number) => Z.map((z) => [z.f, big * z.re, big * z.im].map(e).join(","));
    const after = await open(["Frequency (Hz),Z' (ohm),Z'' (ohm)", ...rows(1), ...rows(2)]);
    expect(after.map((s) => s.name)).toEqual(["cell (1)", "cell (2)"]);
    same(after[0]);
    same(after[1], 2);
    const beside = await open(["Fresh,,,Aged,,", "Frequency (Hz),Z' (ohm),Z'' (ohm),Frequency (Hz),Z' (ohm),Z'' (ohm)", ...Z.map((z) => [z.f, z.re, z.im, z.f, 3 * z.re, 3 * z.im].map(e).join(","))]);
    expect(beside.map((s) => s.name)).toEqual(["Fresh", "Aged"]);
    same(beside[0]);
    same(beside[1], 3);
    // one column of frequencies for both
    const shared = await open(["Frequency (Hz),Z' (ohm),Z'' (ohm),Z' (ohm),Z'' (ohm)", ...Z.map((z) => [z.f, z.re, z.im, 3 * z.re, 3 * z.im].map(e).join(","))]);
    same(shared[0]);
    same(shared[1], 3);
  });

  test("frequencies after the values belong to what stands before them", async () => {
    // the second spectrum has other frequencies
    const other = F.map((f) => f / 2);
    const lines = F.map((f, i) => [Z[i].re, Z[i].im, f, at(other[i]).re, at(other[i]).im, other[i]].map(e).join(","));
    const [a, b] = await open(["Z' (ohm),Z'' (ohm),Freq (Hz),Z' (ohm),Z'' (ohm),Freq (Hz)", ...lines]);
    same(a);
    const z = impedanceOf(b)!;
    for (const i of [0, 12, 30]) expect([z.f[i] / other[i], z.re[i] / at(other[i]).re]).toEqual([expect.closeTo(1, 4), expect.closeTo(1, 4)]);
  });

  test("readings before the first frequency don\u2019t count", async () => {
    // VersaStudio writes those at rest with a frequency of zero
    const rest = Array.from({ length: 40 }, (_, i) => ["3.49", String(i), "0", "0", "0"].join("\t"));
    const [s, ...more] = await open(["Potential (V)\tElapsed Time (s)\tFrequency (Hz)\tZre (ohms)\tZim (ohms)", ...rest, ...Z.map((z, i) => ["3.49", String(40 + i), e(z.f), e(z.re), e(z.im)].join("\t"))]);
    same(s);
    expect(more).toEqual([]);
  });

  test("a new spectrum begins where the frequencies jump back, and not where one is repeated", () => {
    expect(beginnings([...F, ...F])).toEqual([0, 31]);
    expect(beginnings([...F, ...[...F].reverse()])).toHaveLength(2);
    expect(beginnings(F.flatMap((f) => [f, f]))).toEqual([0]);
    expect(beginnings(F.flatMap((f, i) => (i === 10 ? [f, f * 1.01, f] : [f])))).toEqual([0]);
  });

  test("other tables aren\u2019t taken for impedances", async () => {
    const [nmr] = await open(["Frequency (Hz),Intensity,Phase", ...F.map((f, i) => [f, i, 3].join(","))]);
    expect(nmr.kind).not.toBe("eis");
    const [ir] = await open(["Wavenumber (cm-1),Absorbance,Re,Im", ...F.map((_, i) => [4000 - 10 * i, i, i, i].join(","))]);
    expect(ir.kind).not.toBe("eis");
  });
});

describe("impedance in sheets", () => {
  test("with the names of the samples over the columns", async () => {
    const rows: Cell[][] = [["Fresh", null, null, "Aged", null, null], ["Frequency (Hz)", "Z' (\u03a9)", "-Z'' (\u03a9)", "Frequency (Hz)", "Z' (\u03a9)", "-Z'' (\u03a9)"], ...Z.map((z): Cell[] => [z.f, z.re, -z.im, z.f, 2 * z.re, -2 * z.im])];
    const got = all(await openFile(xlsx(rows), "cells.xlsx"));
    expect(got.map((s) => [s.name, s.kind])).toEqual([["Fresh", "eis"], ["Aged", "eis"]]);
    same(got[0]);
    same(got[1], 2);
  });
  test("in a project of Origin", async () => {
    const column = (name: string, label: string, role: "X" | "Y", cells: number[]) => ({ name, label, role, cells });
    const [s] = all(await openFile(opj([{ book: "Book1", title: "Cell", columns: [column("A", "Freq\r\nHz\r\n", "X", F), column("B", "Z'\r\n\u03a9\r\n", "Y", Z.map((z) => z.re)), column("C", "-Z''\r\n\u03a9\r\n", "Y", Z.map((z) => -z.im))] }]), "cell.opj"));
    same(s);
  });
});

describe("the figure of impedances", () => {
  const base: FigureOptions = { widthCm: 8.3, heightCm: 6.3, fontPt: 8, linePt: 1, xLabel: "Z\u2032 (k\u03a9)", yLabel: "\u2212Z\u2033 (k\u03a9)", xUnit: "ohm", xReverse: false, yLog: false, legend: "none", strip: false, background: true };
  const arc: Series = { label: "cell", color: "#257de0", dash: "", marks: "points", x: Float64Array.from(Z, (z) => 1000 * z.re), y: Float64Array.from(Z, (z) => -1000 * z.im) };
  const ticks = (svg: string) => [...svg.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map((m) => m[1].replace(/<[^>]*>/g, "").replace(/\u200b/g, ""));
  const long = (g: ReturnType<typeof renderFigure>["geometry"]) => [(g.px(5e4) - g.px(1e4)) / (g.py(1e4) - g.py(5e4))];

  test("one \u03a9 is as long on both axes, whatever part is shown", () => {
    for (const more of [{}, { xRange: [0, 2e5] as [number, number] }, { yRange: [0, 2e5] as [number, number] }, { widthCm: 17 }, { heightCm: 12 }]) {
      const { geometry, svg } = renderFigure([arc], { ...base, ...more, equal: "end" });
      expect(long(geometry)[0], JSON.stringify(more)).toBeCloseTo(1, 1);
      expect(svg).not.toMatch(/NaN|Infinity|undefined/);
    }
    // a part that was chosen stays in the middle
    const { geometry: g } = renderFigure([arc], { ...base, xRange: [4e4, 8e4], yRange: [3e4, 5e4], equal: "both" });
    expect(long(g)[0]).toBeCloseTo(1, 1);
    expect((g.xRange[0] + g.xRange[1]) / 2).toBeCloseTo(6e4, -2);
    expect(g.xRange[0]).toBeLessThanOrEqual(4e4 + 1);
  });

  test("numbers in k\u03a9 for values in \u03a9", () => {
    const { svg, geometry } = renderFigure([arc], { ...base, per: 1000 });
    expect(ticks(svg)).toContain("50");
    expect(ticks(svg)).not.toContain("50000");
    expect(geometry.xRange[1]).toBeGreaterThan(1e5);
  });

  test("a phase beside a logarithmic size, with numbers in one way on both logarithmic axes", () => {
    const f = Float64Array.from(F).reverse();
    const by = (y: (z: (typeof Z)[number]) => number) => Float64Array.from([...Z].reverse(), y);
    const series: Series[] = [{ ...arc, x: f, y: by((z) => 1000 * z.size) }, { ...arc, label: "phase", hollow: true, right: true, x: f, y: by((z) => -z.phase) }];
    const { svg, geometry } = renderFigure(series, { ...base, xUnit: "Hz", xLabel: "Frequency (Hz)", yLabel: "|Z| (\u03a9)", xLog: true, yLog: true, right: { label: "\u2212Phase (\u00b0)", log: false } });
    expect(geometry.logs).toEqual([true, false]);
    const said = ticks(svg);
    expect(said).toContain("105");
    expect(said).not.toContain("100000");
    expect(said).toContain("40");
    // within less than a power of ten there are numbers as well
    const near = renderFigure([{ ...series[0], y: by((z) => 25 + z.size / 4) }], { ...base, xUnit: "Hz", xLabel: "Frequency (Hz)", yLabel: "|Z| (\u03a9)", xLog: true, yLog: true });
    expect(ticks(near.svg).filter((t) => /^(\d0|100)$/.test(t)).length).toBeGreaterThan(1);
  });

  test("labels go to a free side of their points, or are left out", () => {
    const label = (i: number, text: string) => ({ x: arc.x[i], y: arc.y[i], text, around: true });
    const said = ticks(renderFigure([arc], { ...base, labels: [label(14, "158 Hz"), label(30, "0.1 Hz"), label(30, "again"), label(30, "again"), label(30, "again"), label(30, "again")] }).svg);
    expect(said).toContain("158 Hz");
    expect(said).toContain("0.1 Hz");
    expect(said.filter((t) => t === "again").length).toBeLessThan(4);
  });
});

describe("what goes with an impedance", () => {
  /** From the lowest frequency to the highest, as they are drawn. */
  const inOrder = (t: Spectrum): Spectrum => {
    const i = [...t.hertz!.keys()].sort((a, b) => t.hertz![a] - t.hertz![b]);
    const take = (v: Float64Array) => Float64Array.from(i, (k) => v[k]);
    return { ...t, x: take(t.x), y: take(t.y), hertz: take(t.hertz!) };
  };
  const [bare, film] = exampleImpedance().map(inOrder);
  const shown = (traces: Shown["traces"], more: Partial<Shown> = {}): Shown => ({ traces, unit: "ohm", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [], ...more });

  test("the area makes \u03a9 cm\u00b2 of \u03a9, and nothing else can be done to it", () => {
    const t = structuredClone(bare) as Spectrum & Preparable;
    setPrep(t, { area: 0.0707, smooth: 5, keep: [0, 100] });
    expect(t.x[10] / bare.x[10]).toBeCloseTo(0.0707, 9);
    expect(t.y[10] / bare.y[10]).toBeCloseTo(0.0707, 9);
    expect(t.x.length).toBe(bare.x.length);
    expect(unitNow(t)).toBe("ohm cm2");
    expect(inShort(t)).toBe("times 0.0707 cm^{2}");
    expect(preparation([t]).map((s) => s.text).join(" ")).toMatch(/area/);
  });

  test("frequencies are kept in saved work, and work with bad ones opens without them", () => {
    const work = { pictures: [], controls: { ohms: "k", equal: true, decades: false }, view: { group: "ohm", unit: "Hz", normalise: "none", normaliseChosen: false }, structures: [], measure: {}, traces: [{ ...structuredClone(exampleImpedance()[0]), id: 1, visible: true }] } as unknown as StoredWork;
    const back = readWork(writeWork(work, "0"));
    expect([back.traces[0].kind, back.view.unit]).toEqual(["eis", "Hz"]);
    expect([...back.traces[0].hertz!]).toEqual([...exampleImpedance()[0].hertz!]);
    const bad = JSON.parse(writeWork(work, "0"));
    bad.traces[0].hertz = "no";
    let read: { hertz?: Float64Array } | undefined;
    try { read = readWork(JSON.stringify(bad)).traces[0]; } catch { /* that is fine as well */ }
    if (read) expect(read.hertz).toBeUndefined();
  });

  test("a table that was saved opens as the same spectra, in the unit of the axes", async () => {
    const line = (t: Spectrum): Series => ({ label: t.name, color: "", dash: "", x: t.x, y: t.y, beside: { name: "frequency", title: "Frequency (Hz)", values: t.hertz! } });
    const fit: Series = { label: "Fit", color: "", dash: "", x: Float64Array.from({ length: 200 }, (_, i) => i), y: Float64Array.from({ length: 200 }, (_, i) => i) };
    const csv = toCsv({ series: [line(bare), line(film), fit], xLabel: "Z\u2032 (k\u03a9)", yLabel: "\u2212Z\u2033 (k\u03a9)", per: 1000 });
    expect(csv.split("\r\n")[2].split(",")[0]).toBe(String(Number((bare.x[0] / 1000).toPrecision(9))));
    const back = all(await openFile(new TextEncoder().encode(csv), "figure.csv"));
    expect(back.map((t) => t.name)).toEqual([bare.name, film.name]);
    for (const [k, t] of [bare, film].entries()) for (const i of [0, 20, 48]) {
      const got = inOrder(back[k]);
      expect(got.hertz![i]).toBeCloseTo(t.hertz![i], 3);
      expect(got.y[i] / t.y[i]).toBeCloseTo(1, 6);
    }
    // the size and the phase stand in pairs that repeat the frequencies
    const z = impedanceOf(bare)!;
    const pair = (label: string, y: number[], right = false): Series => ({ label, color: "", dash: "", x: z.f, y: Float64Array.from(y), right });
    const bode = toCsv({ series: [pair("Bare", [...z.re].map((v, i) => Math.hypot(v, z.im[i]))), pair("Bare, \u2212phase", [...z.re].map((v, i) => (-180 / Math.PI) * Math.atan2(z.im[i], v)), true)], xLabel: "Frequency (Hz)", yLabel: "|Z| (\u03a9)", right: { label: "\u2212Phase (\u00b0)" } });
    const [again] = all(await openFile(new TextEncoder().encode(bode), "bode.csv"));
    expect([again.name, again.kind]).toEqual(["Bare", "eis"]);
    expect(impedanceOf(again)!.re[20] / z.re[20]).toBeCloseTo(1, 6);
  });

  test("the caption and the methods", () => {
    const own = "Nyquist plot of the impedance of [sample], from 0.1 Hz to 100 kHz.";
    expect(caption(shown([bare], { own }))).toBe("Nyquist plot of the impedance of a simulated electrode, from 0.1 Hz to 100 kHz.");
    const real = { ...bare, recorded: { instrument: "Gamry Interface 1010E", area: "0.0707 cm\u00b2" } };
    expect(caption(shown([real], { own }))).toBe(own);
    const said = methods(shown([]), [real], [], "1").methods.join("\n");
    expect(said).toContain("Impedance spectra were recorded on a Gamry Interface 1010E potentiostat from 100 kHz to 0.1 Hz, with an AC amplitude of [amplitude] at [DC potential, such as the open-circuit potential] and [temperature].");
    expect(said).toContain("working electrode (0.0707 cm^{2})");
    expect(said).not.toMatch(/path length|spectra were recorded on \[instrument\]/);
  });
});
