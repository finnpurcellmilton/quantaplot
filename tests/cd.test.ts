import { describe, expect, it } from "vitest";
import { gAt, gReport, gSpectrum, HT_LIMIT, tooDark, voltageOf, type GInput } from "../src/core/cd";
import { renderFigure, type FigureOptions } from "../src/core/figure";
import type { Kind, Spectrum } from "../src/core/types";
import { mainFeature, measureOn, peakReport, peakRows, plainReport } from "../src/core/working";
import { exampleCd } from "../src/example";
import { times } from "./photons";
import { wrongSums } from "./sums";

/** The same "random" numbers every run. */
const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

describe("g-factors", () => {
  const spec = (kind: Kind, f: (nm: number) => number, from = 400, to = 700): Spectrum => {
    const x = Float64Array.from({ length: to - from + 1 }, (_, i) => from + i);
    return { name: kind, source: "s", kind, x, y: x.map(f), xUnit: "nm", yUnit: "", warnings: [] };
  };
  const band = (nm: number) => Math.exp(-(((nm - 550) / 30) ** 2));
  const base = (): GInput => ({ cd: spec("cd", (nm) => 16.49 * band(nm)), absorbance: spec("absorption", (nm) => 0.5 * band(nm)), factor: 1, least: 0.05 });
  const at = (o: GInput, nm = 550) => {
    const s = gSpectrum(o);
    if (typeof s === "string") throw new Error(s);
    return gAt(s, nm)!.g;
  };

  it("divides \u0394A by A", () => {
    // 16.49 mdeg is \u0394A = 5e-4, so g = 1e-3 everywhere
    const s = gSpectrum(base());
    if (typeof s === "string") throw new Error(s);
    for (const v of s.y) expect(v).toBeCloseTo(1e-3, 9);
    expect(Math.min(...s.x)).toBeGreaterThan(500); // where A passes 0.05
    expect(s.weak).toBeGreaterThan(100);
    expect(gReport(base(), s, 550)!.results[0].value).toBe("1.00 \u00d7 10^{\u22123}");
  });

  it("takes off solvent scans and a flat offset", () => {
    const o = base();
    const shifted = { ...o, cd: spec("cd", (nm) => 16.49 * band(nm) + 2), absorbance: spec("absorption", (nm) => 0.5 * band(nm) + 0.1) };
    expect(at(shifted)).not.toBeCloseTo(1e-3, 5);
    expect(at({ ...shifted, zeroAt: 690 })).toBeCloseTo(1e-3, 6);
    expect(at({ ...shifted, cdBlank: spec("cd", () => 2), absorbanceBlank: spec("absorption", () => 0.1) })).toBeCloseTo(1e-3, 9);
    expect(at({ ...o, factor: 10 })).toBeCloseTo(1e-4, 9);
  });

  it("leaves out readings with too little light, and says so", () => {
    const o = { ...base(), ht: spec("ht", (nm) => (nm < 540 ? HT_LIMIT + 50 : 400)) };
    const s = gSpectrum(o);
    if (typeof s === "string") throw new Error(s);
    expect(Math.min(...s.x)).toBe(540);
    expect(gReport(o, s, 550)!.cautions.join(" ")).toContain("detector voltage was 700 V or more");
    expect(gSpectrum({ ...o, ht: spec("ht", () => 900) })).toContain("above 700 V almost everywhere");
  });

  it("explains traces that don't go together", () => {
    expect(gSpectrum({ ...base(), absorbance: spec("absorption", () => 1, 750, 900) })).toContain("don't cover the same wavelengths");
    expect(gSpectrum({ ...base(), absorbance: spec("absorption", () => 0.001) })).toContain("too low almost everywhere");
    expect(gSpectrum({ ...base(), zeroAt: 900 })).toContain("lies outside");
  });

  it("has an error that fits, also where the instrument averaged over neighbouring readings", () => {
    // readings every 0.1 nm, each the mean over 1.7 nm: 2 s at 50 nm/min
    for (const [step, over] of [[0.1, 17], [1, 1]]) {
      const x = Float64Array.from({ length: Math.round(200 / step) + 1 }, (_, i) => 450 + i * step);
      const next = random(5);
      const off: number[] = [];
      const said: number[] = [];
      for (let k = 0; k < 60; k++) {
        const raw = Array.from({ length: x.length + over }, () => next() + next() + next() - 1.5);
        const cd = x.map((nm, i) => 3 * band(nm) + (0.3 * raw.slice(i, i + over).reduce((s, v) => s + v, 0)) / Math.sqrt(over));
        const o: GInput = { cd: { ...spec("cd", () => 0), x, y: cd }, absorbance: { ...spec("absorption", () => 0), x, y: x.map((nm) => 0.5 * band(nm)) }, factor: 1, least: 0.05 };
        const s = gSpectrum(o);
        if (typeof s === "string") throw new Error(s);
        const [v, e] = /~\{g\} = \(([\d.]+) \u00b1 ([\d.]+)\) \u00d7 10\^\{\u22124\}/.exec(gReport(o, s, 550)!.written.result)!.slice(1).map(Number);
        off.push((v - (3 / 32980 / 0.5) * 1e4) ** 2);
        said.push(e);
      }
      const mean = (v: number[]) => v.reduce((s, q) => s + q, 0) / v.length;
      const ratio = mean(said) / Math.sqrt(mean(off));
      expect(ratio).toBeGreaterThan(0.75);
      expect(ratio).toBeLessThan(1.6);
    }
  });

  it("adds up for a reader who checks it, on the simulated data too", () => {
    const [cd, ht, absorbance] = exampleCd();
    for (const o of [base(), { ...base(), factor: 2.5 }, { cd, ht, absorbance, factor: 1, least: 0.05 }]) {
      const s = gSpectrum(o);
      if (typeof s === "string") throw new Error(s);
      for (const nm of [540, 550, 560]) {
        const text = plainReport("t", gReport(o, s, nm)!);
        expect(wrongSums(text).wrong).toEqual([]);
        expect(wrongSums(text).checked).toBeGreaterThanOrEqual(2);
        expect(text).not.toMatch(/NaN|Infinity|undefined/);
      }
    }
  });
});

it("draws residuals under the plot, on the same axis", () => {
  const o: FigureOptions = { widthCm: 8.3, heightCm: 6.3, fontPt: 8, linePt: 1, xLabel: "Time (ns)", yLabel: "Counts", xUnit: "ns", xReverse: false, yLog: true, legend: "auto", strip: false, background: true };
  const line = { label: "a", color: "#257de0", dash: "", x: times(50, 1), y: Float64Array.from({ length: 50 }, (_, i) => 100 - i) };
  const plain = renderFigure([line], o);
  const with_ = renderFigure([line], { ...o, residuals: { x: line.x, y: line.y.map((_, i) => (i % 2 ? 1 : -1)) } });
  expect(with_.svg).toContain("Res. (");
  expect(plain.svg).not.toContain("Res. (");
  expect(with_.geometry.bottom).toBeLessThan(plain.geometry.bottom);
  expect(with_.geometry.px(25)).toBeCloseTo(plain.geometry.px(25), 0);
  expect(renderFigure([line], { ...o, residuals: { x: new Float64Array(0), y: new Float64Array(0) } }).svg).not.toMatch(/NaN|Infinity|undefined/);
  expect(renderFigure([line], { ...o, residuals: { x: line.x, y: line.x.map(() => NaN) } }).svg).not.toMatch(/NaN|Infinity|undefined/);
});

describe("a CD band", () => {
  const x = Float64Array.from({ length: 201 }, (_, i) => 200 + i);
  const cd = (y: (nm: number, i: number) => number, source = "file"): Spectrum => ({ name: "CD", source, kind: "cd", x, y: x.map(y), xUnit: "nm", yUnit: "mdeg", warnings: [] });
  const ht = (source = "file", most = 985): Spectrum => ({ name: "HT", source, kind: "ht", x, y: x.map((nm) => Math.min(most, 310 + 675 * Math.exp(-(((nm - 200) / 28) ** 2)))), xUnit: "nm", yUnit: "V", warnings: [] });
  const wave = (i: number) => 0.12 * Math.sin(2.1 * i) + 0.08 * Math.cos(5.3 * i);
  const deep = (nm: number) => -320 * Math.exp(-(((nm - 226) / 9) ** 2));
  const main = (s: Spectrum) => mainFeature(s, peakRows(s, false))!.feature;

  it("is doubted where the detector got too little light", () => {
    expect(tooDark(ht(), 215, "trough")).toEqual(["At 215 nm the detector voltage was 817 V. Above 700 V too little light arrives, so this trough may not be real."]);
    expect(tooDark(ht(), 300, "peak")).toEqual([]);
    expect(tooDark(undefined, 215, "trough")).toEqual([]);
  });

  it("is judged by the voltage that was recorded with it", () => {
    const [a, b, va, vb, other] = [cd(deep), cd(deep), ht(), ht("file", 400), ht("another file")];
    expect(voltageOf(a, [other, a, va])).toBe(va);
    expect([a, b].map((s) => voltageOf(s, [a, va, b, vb, other]))).toEqual([va, vb]);
    // one voltage for two traces could belong to either
    expect(voltageOf(b, [a, va, b])).toBeUndefined();
  });

  it("that goes over the end of the scale is said to be cut off, although its readings scatter", () => {
    const s = cd((nm, i) => Math.max(deep(nm), -200.3) + wave(i));
    const { flat, x: at } = measureOn(s, main(s), "nm", false)!;
    expect(flat!.map(Math.round)).toEqual([220, 232]);
    expect(at).toBeCloseTo(226, 0);
    const r = peakReport(s, main(s), false)!;
    expect(r.steps[0]).toContain("The bottom is flat from 220.0 to 232.0 nm");
    expect(r.cautions.join(" ")).toContain("The bottom is flat, so it went over the end of the scale that the instrument was set to. The true one is deeper");
    // the same scatter on a band that is all there, however broad
    for (const wide of [9, 20, 45]) {
      const whole = cd((nm, i) => 200 * Math.exp(-(((nm - 290) / wide) ** 2)) + wave(i));
      expect(measureOn(whole, main(whole), "nm", false)!.flat, `${wide} nm`).toBeUndefined();
    }
  });
});
