import { describe, expect, it } from "vitest";
import { AREA, areaFactor, fitBands, fitFrom, type Shape } from "../src/core/bandfit";
import { overlap, overlapReport, suggestStretch, toFit, usualShape, type Overlap, type OverlapInput } from "../src/core/overlap";
import type { Kind, Spectrum, XUnit } from "../src/core/types";
import { plainReport } from "../src/core/working";
import { example, exampleCd, exampleInfrared } from "../src/example";
import { gauss, noise } from "./make";
import { wrongSums } from "./sums";

const grid = (from: number, to: number, n: number) => Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));
const spectrum = (kind: Kind, xUnit: XUnit, x: number[], y: number[], more: Partial<Spectrum> = {}): Spectrum => ({ name: "Sample", source: "made up", kind, x: Float64Array.from(x), y: Float64Array.from(y), xUnit, yUnit: "", warnings: [], ...more });
const input = (shape: Shape, more = {}) => ({ shape, baseline: "level" as const, signed: false, seen: [], ...more });

/** Two bands that overlap, with noise. */
const x = grid(1.8, 2.4, 121);
const random = noise(11);
const two = { x: Float64Array.from(x), y: Float64Array.from(x, (v) => 0.02 + 0.8 * gauss(v, 2.05, 0.09) + 0.45 * gauss(v, 2.14, 0.12) + 0.006 * random()) };

describe("fitting bands", () => {
  // worked out with SciPy 1.18.1, optimize.curve_fit
  it.each([
    ["gauss", [2.049503, 0.08916623, 0.7983864, 2.138805, 0.1193439, 0.4561182], [0.00046653, 0.00061704, 0.009965, 0.0013401, 0.0018932, 0.0048179], undefined],
    ["lorentz", [2.052717, 0.08325696, 0.8550352, 2.134969, 0.1281417, 0.4446522], [0.0010826, 0.0034021, 0.028091, 0.0037289, 0.0095058, 0.021839], undefined],
    ["voigt", [2.049661, 0.08908796, 0.8017987, 2.138883, 0.1192423, 0.4553746], [0.00044986, 0.00060784, 0.0095903, 0.0012791, 0.0018321, 0.0046967], [0.03478189, 0.018316]],
  ] as const)("agrees with SciPy: %s", (shape, values, errors, mix) => {
    const f = fitBands(two, input(shape), 2)[1];
    const wider = Math.sqrt((1 + f.alike) / (1 - f.alike));
    const got = f.bands.flatMap((b) => [b.x, b.width, b.height]);
    got.forEach((v, i) => {
      expect(v.v / values[i]).toBeCloseTo(1, 4);
      expect(v.error / wider / errors[i]).toBeCloseTo(1, 2);
    });
    if (!mix) return expect(f.mix).toBeUndefined();
    expect(f.mix!.v).toBeCloseTo(mix[0], 3);
    expect(f.mix!.error / wider / mix[1]).toBeCloseTo(1, 1);
  });

  it("finds bands without being told where they are", () => {
    const r = noise(5);
    const at = [1.9, 2.02, 2.2, 2.5];
    const wave = grid(1.6, 2.9, 400);
    const y = wave.map((v) => at.reduce((s, c, i) => s + [1, 0.6, 0.9, 0.4][i] * gauss(v, c, 0.1 + 0.02 * i), 0.1 * v) + 0.003 * r());
    const f = fitBands({ x: Float64Array.from(wave), y: Float64Array.from(y) }, input("gauss", { baseline: "line" }), 5);
    f[3].bands.forEach((b, i) => {
      expect(b.x.v).toBeCloseTo(at[i], 2);
      expect(Math.abs(b.x.v - at[i])).toBeLessThan(5 * b.x.error);
    });
    // each band makes the fit better, and the fourth takes the waves out of the residuals
    for (let n = 1; n < f.length; n++) expect(f[n].squares).toBeLessThanOrEqual(f[n - 1].squares);
    expect(f[2].alike).toBeGreaterThan(0.8);
    expect(f[3].alike).toBeLessThan(0.3);
  });

  it("fits bands that point down only where that makes sense", () => {
    const y = x.map((v) => 5 * gauss(v, 2.0, 0.08) - 3 * gauss(v, 2.2, 0.08));
    const p = { x: two.x, y: Float64Array.from(y) };
    expect(fitBands(p, input("gauss", { signed: true, baseline: "none" }), 2)[1].bands.map((b) => Math.round(b.height.v))).toEqual([5, -3]);
    expect(fitBands(p, input("gauss", { baseline: "none" }), 2)[1].bands.every((b) => b.height.v >= 0)).toBe(true);
  });

  it("gives areas that agree with adding up the curve", () => {
    for (const shape of ["gauss", "lorentz", "voigt"] as const) {
      const f = fitBands(two, input(shape), 2)[1];
      const [b] = f.bands;
      const wave = grid(b.x.v - 400 * b.width.v, b.x.v + 400 * b.width.v, 400001);
      const z = (v: number) => (v - b.x.v) / b.width.v;
      const mix = shape === "voigt" ? f.mix!.v : shape === "lorentz" ? 1 : 0;
      const sum = wave.reduce((s, v) => s + b.height.v * (mix / (1 + 4 * z(v) ** 2) + (1 - mix) * Math.exp(-4 * Math.LN2 * z(v) ** 2)), 0) * (wave[1] - wave[0]);
      expect(b.area / sum).toBeCloseTo(1, 2);
      expect(f.bands.reduce((s, q) => s + q.share, 0)).toBeCloseTo(1, 12);
    }
    expect(areaFactor("voigt", 0.5)).toBeCloseTo((AREA.gauss + AREA.lorentz) / 2, 12);
  });

  it("starts from typed positions, and refuses what can't be fitted", () => {
    const f = fitFrom(two, input("gauss"), [2.14, 2.05])!;
    expect(f.bands.map((b) => b.x.v.toFixed(2))).toEqual(["2.05", "2.14"]);
    expect(fitFrom(two, input("gauss"), [])).toBeNull();
    expect(fitFrom(two, input("gauss"), new Array(9).fill(2.1))).toBeNull();
    expect(fitBands({ x: two.x.slice(0, 8), y: two.y.slice(0, 8) }, input("gauss"), 2)).toEqual([]);
    expect(fitBands({ x: two.x, y: two.x.map(() => 0) }, input("gauss"), 2)).toEqual([]);
    // eleven readings are enough for one band and no more
    expect(fitBands({ x: two.x.slice(40, 51), y: two.y.slice(40, 51) }, input("gauss"), 3)).toHaveLength(1);
  });
});

describe("the bands of a spectrum", () => {
  const solved = (o: OverlapInput): Overlap => {
    const r = overlap(o);
    if (typeof r === "string") throw new Error(r);
    return r;
  };

  it("rescales emission for energy before it fits", () => {
    // a band that is a Gaussian against energy, as counts per nm
    const wave = grid(500, 750, 251);
    const s = spectrum("emission", "nm", wave, wave.map((v) => (1e8 * gauss(1239.841984 / v, 2.05, 0.12)) / (v * v)));
    const o: OverlapInput = { trace: s, shape: "gauss", baseline: "none", n: 1 };
    const [b] = solved(o).fits[0].bands;
    expect(b.x.v).toBeCloseTo(2.05, 6);
    expect(b.width.v).toBeCloseTo(0.12, 6);
    const r = overlapReport(o, solved(o));
    expect(r.steps[0]).toContain("rescaled for energy");
    expect(r.written.method[0].cites).toHaveLength(1);
    // with the errors that the page shows, and what they are
    expect(r.written.result).toContain("one Gaussian band at 2.05000 \u00b1 0.00005 eV, with a full width at half maximum of 120.0 \u00b1 0.5 meV.");
    expect(r.written.method.at(-1)!.text).toContain("(\u00b1) are standard errors of the fit");
    expect(r.cautions).toEqual([]);
  });

  it("takes the baseline of emission as it was recorded, before the rescaling", () => {
    // 70% of the light at 2.3 eV and 30% from traps at 1.8 eV, as counts per nm on a background of a few percent
    const wave = grid(480, 880, 401);
    const random = noise(3);
    const area = (e: number, at: number, w: number) => gauss(e, at, w) / w;
    const light = wave.map((v) => (0.7 * area(1239.841984 / v, 2.3, 0.12) + 0.3 * area(1239.841984 / v, 1.8, 0.4)) / (v * v));
    const top = Math.max(...light);
    const from = (background: (nm: number) => number) => spectrum("emission", "nm", wave, light.map((v, i) => v / top + background(wave[i]) + 0.004 * random()));
    // a level in nm that is fitted as a level in eV, as before 0.35, gives 1.76 eV, 500 meV and 38%
    for (const [baseline, background] of [["level", () => 0.03], ["line", (nm: number) => 0.03 + (0.03 * (nm - 480)) / 400]] as const) {
      const o: OverlapInput = { trace: from(background), shape: "gauss", baseline, n: 2, range: [1.42, 2.55] };
      const [traps] = solved(o).fits[1].bands;
      expect(Math.abs(traps.x.v - 1.8)).toBeLessThan(0.004);
      expect(Math.abs(traps.width.v - 0.4)).toBeLessThan(0.012);
      expect(Math.abs(traps.share - 0.3)).toBeLessThan(0.012);
      const r = overlapReport(o, { ...solved(o), chosen: 1 });
      expect(r.steps[0]).toContain("and so is the baseline");
      expect(r.written.method[0].text).toContain(`and a baseline that is ${baseline === "level" ? "constant" : "straight"} against wavelength, against photon energy`);
    }
    // recorded against energy, nothing is rescaled
    const flat: OverlapInput = { trace: spectrum("emission", "eV", grid(1.5, 2.5, 201), grid(1.5, 2.5, 201).map((e) => 0.1 + gauss(e, 2, 0.1))), shape: "gauss", baseline: "level", n: 1 };
    expect(new Set([...solved(flat).fits[0].under].map((v) => v.toFixed(9))).size).toBe(1);
    expect(overlapReport(flat, solved(flat)).written.method[0].text).toContain("and a constant baseline, against");
  });

  it("does the sums that it writes down", () => {
    const [abs, em] = example();
    const cd = exampleCd().find((s) => s.kind === "cd")!;
    let checked = 0;
    for (const trace of [abs, em, cd, exampleInfrared()[1]])
      for (const [shape, baseline] of [["gauss", "level"], ["lorentz", "none"], ["voigt", "line"]] as const) {
        const o: OverlapInput = { trace, shape, baseline };
        const r = solved(o);
        for (const chosen of [0, 1, 2]) {
          const report = overlapReport(o, { ...r, chosen });
          const sums = wrongSums(plainReport(trace.name, report));
          expect(sums.wrong).toEqual([]);
          checked += sums.checked;
          expect(report.results).toHaveLength(chosen + 1);
        }
      }
    expect(checked).toBeGreaterThan(150);
  });

  it("fits infrared bands as absorbance, near the strongest one", () => {
    const [ligand] = exampleInfrared();
    expect(usualShape(ligand)).toBe("voigt");
    const [lo, hi] = suggestStretch(ligand)!;
    expect(lo).toBeGreaterThan(2700);
    expect(hi).toBeLessThan(3100);
    expect(Math.max(...toFit(ligand).y)).toBeLessThan(1);
    const r = solved({ trace: ligand, shape: "voigt", baseline: "line" });
    expect(r.unit).toBe("cm-1");
    expect(r.fits[1].bands.map((b) => Math.round(b.x.v / 10))).toEqual([285, 292]);
  });

  it("goes to the bands that are typed", () => {
    const [ligand] = exampleInfrared();
    const r = solved({ trace: ligand, shape: "voigt", baseline: "line", at: [1710] });
    expect(r.range).toEqual([1686, 1734]);
    expect(r.fits).toHaveLength(1);
    expect(r.fits[0].bands[0].x.v).toBeCloseTo(1708, 0);
  });

  it("tells a second band of noise from a weak one that is there", () => {
    const say = (weak: number, seed: number) => {
      const random = noise(seed);
      const cm = grid(1500, 1900, 201);
      const o: OverlapInput = { trace: spectrum("absorption", "cm-1", cm, cm.map((v) => 0.5 * gauss(v, 1700, 40) + weak * gauss(v, 1603, 9) + 0.0004 * random())), shape: "gauss", baseline: "level", n: 2, range: [1500, 1900] };
      const r = solved(o);
      expect(Math.min(...r.fits[1].bands.map((b) => b.share))).toBeLessThan(0.01);
      return overlapReport(o, r).cautions.join(" ");
    };
    for (const seed of [1, 2, 3]) {
      expect(say(0, seed)).toContain("holds less than 1% of the area and is hardly higher than the noise");
      expect(say(0.008, seed)).toBe("");
    }
  });

  it("doesn't speak of other bands where there is only one", () => {
    const random = noise(4);
    const o: OverlapInput = { trace: spectrum("absorption", "eV", x, x.map(() => 0.3 + 0.01 * random())), shape: "gauss", baseline: "level", n: 1 };
    const said = overlapReport(o, solved(o)).cautions.join(" ");
    expect(said).toContain("there may be no band here");
    expect(said).not.toMatch(/others|fewer/);
  });

  it("warns when the answer means little", () => {
    const say = (o: OverlapInput) => overlapReport(o, solved(o)).cautions.join(" ");
    const made = (y: (v: number) => number) => spectrum("absorption", "eV", x, x.map(y));
    expect(say({ trace: made((v) => gauss(v, 2.05, 0.1) + gauss(v, 2.2, 0.1)), shape: "gauss", baseline: "none", n: 1 })).toContain("run in waves");
    expect(say({ trace: made((v) => gauss(v, 2.4, 0.3)), shape: "gauss", baseline: "none", n: 1 })).toContain("end of the range");
    expect(say({ trace: made((v) => gauss(v, 2.4, 0.3)), shape: "gauss", baseline: "none", n: 1 })).toContain("keeps rising");
    expect(overlap({ trace: made((v) => gauss(v, 2.1, 0.1)), shape: "gauss", baseline: "none", at: [2.1, 3.4] })).toContain("outside 1.8 to 2.4 eV");
    expect(overlap({ trace: made((v) => gauss(v, 2.1, 0.1)), shape: "gauss", baseline: "none", range: [2.1, 2.11] })).toContain("too few readings");
  });
});
