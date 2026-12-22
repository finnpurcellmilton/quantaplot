import { describe, expect, it } from "vitest";
import { gAt, gReport, gSpectrum, HT_LIMIT, type GInput } from "../src/core/cd";
import { renderFigure, type FigureOptions } from "../src/core/figure";
import type { Kind, Spectrum } from "../src/core/types";
import { plainReport } from "../src/core/working";
import { exampleCd } from "../src/example";
import { times } from "./photons";
import { wrongSums } from "./sums";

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
