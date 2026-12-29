import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, test } from "vitest";
import { renderFigure, type FigureOptions, type Series } from "../src/core/figure";
import { KIND_NAME, unlike, yLabel } from "../src/core/labels";
import { canPrepare, type Preparable } from "../src/core/prepare";
import { relate, type Asked } from "../src/core/relations";
import { cumulantReport, opticsOf, sizeFrom, sizesReport, sizeUnder, zetaOf, zetaReport } from "../src/core/scattered";
import type { Report } from "../src/core/working";
import { describeTaking, takeFrom } from "../src/core/series";
import { bySample, cumulants, debyeLength, diameterOf, henry, meanOf, partWith, sampleOf, scattering, sizeBelow, sizePeaks, stepOf, waterPermittivity, waterViscosity, zetaFrom, type Sizing } from "../src/core/sizing";
import { logTicks } from "../src/core/ticks";
import type { Trace } from "../src/core/trace";
import type { Spectrum } from "../src/core/types";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { caption, methods, type Shown } from "../src/core/writeup";
import { normal } from "../src/example";
import { charged, exampleSizes, scattered } from "../src/example-sizes";
import { openFile, readPasted } from "../src/readers/index";
import { asParticles, lessOne } from "../src/readers/particles";
import { litesizerSheet, readRecord, readSizerText, sizerSets } from "../src/readers/sizer";
import type { Collection } from "../src/readers/sets";
import { isSqlite, openSqlite } from "../src/readers/sqlite";
import type { Grid } from "../src/readers/table";

const asTrace = (s: Partial<Spectrum>, id = 1): Trace => ({ name: "Latex", source: "", kind: "psd", xUnit: "size", yUnit: "intensity", warnings: [], id, color: "#000", visible: true, ...s }) as unknown as Trace;
const off = (a: number, b: number) => Math.abs(a / b - 1);

describe("size distributions", () => {
  test("two peaks that touch share the size in the valley", () => {
    const x = [10, 20, 40, 80, 160, 320];
    const [a, b] = sizePeaks({ x: Float64Array.from(x), y: Float64Array.from([10, 20, 5, 30, 20, 0]) });
    // 5 of the shares count twice, so that the areas are for 90 and not for 85
    expect(a).toMatchObject({ mode: 80, from: 40, to: 160 });
    expect(a.area).toBeCloseTo((100 * 55) / 90, 9);
    expect(a.mean).toBeCloseTo((5 * 40 + 30 * 80 + 20 * 160) / 55, 9);
    expect(b.area).toBeCloseTo((100 * 35) / 90, 9);
    expect(b.sd).toBeCloseTo(Math.sqrt((10 * (10 - b.mean) ** 2 + 20 * (20 - b.mean) ** 2 + 5 * (40 - b.mean) ** 2) / 35), 9);
  });
  test("a gap parts peaks, and a shoulder doesn\u2019t", () => {
    const x = Float64Array.from([1, 2, 4, 8, 16, 32, 64, 128]);
    expect(sizePeaks({ x, y: Float64Array.from([0, 5, 0, 0, 1, 1, 6, 2]) }).map((p) => p.mode)).toEqual([64, 2]);
    expect(sizePeaks({ x, y: new Float64Array(8) })).toEqual([]);
  });
  test("the size below which a share lies", () => {
    const { sizes } = scattered({ at: 100, wide: 0.3, seed: 1 });
    // the sum of a bell on a logarithmic axis reaches half at its middle
    expect(off(sizeBelow(sizes, 50), 100)).toBeLessThan(0.005);
    // where a size is the upper end of its class, half a step less
    expect(off(sizeBelow(sizes, 50, true), 100 / stepOf(sizes.x) ** 0.5)).toBeLessThan(0.005);
    const by = (instrument: string) => sizeUnder(asTrace({ ...sizes, recorded: { instrument } }), 50);
    expect([by("Zetasizer Nano ZS"), by("Anton Paar Litesizer 500")]).toEqual([sizeBelow(sizes, 50), sizeBelow(sizes, 50, true)]);
    // a third of the shares in each of three classes, whose middles are 10, 20 and 40
    const three = { x: Float64Array.of(10, 20, 40), y: Float64Array.of(1, 1, 1) };
    expect(sizeBelow(three, 50)).toBeCloseTo(20, 9);
    expect(sizeBelow(three, 100 / 3)).toBeCloseTo(Math.sqrt(200), 9);
    expect(sizeBelow(three, 100 / 3, true)).toBeCloseTo(10, 9);
    expect(sizeBelow(three, 100)).toBeCloseTo(40 * Math.SQRT2, 9);
    const wide = Math.hypot(0.3, 0.14);
    expect(off(sizeBelow(sizes, 90) / sizeBelow(sizes, 10), Math.exp(2 * 1.2816 * wide))).toBeLessThan(0.02);
    expect(sizeBelow({ x: sizes.x, y: new Float64Array(70) }, 50)).toBeNaN();
  });
  test("a report says what was measured, and what was only calculated", () => {
    const { sizes, sizing } = scattered({ at: 100, wide: 0.3, seed: 1 });
    const r = sizesReport(asTrace({ ...sizes, sizing }));
    expect(r.results.map((q) => q.name)).toEqual(["Z-average", "Polydispersity index", "Peak by intensity", "D10, D50 and D90"]);
    expect(r.cautions).toEqual([]);
    expect(r.written.result).toMatch(/^Latex: a Z-average diameter of \d\d\.\d nm and a polydispersity index of 0\.\d{3}, with a peak by intensity at 10\d\.\d nm \(100%\)\.$/);
    expect(r.written.method[0].text).toBe("Peak sizes are intensity-weighted means over the size classes of each peak.");
    expect(sizesReport(asTrace({ ...sizes, sizing, yUnit: "" })).written.method[0].text).toBe("Peak sizes are weighted means over the size classes of each peak.");
    expect(sizesReport(asTrace({ ...sizes, sizing, yUnit: "number" })).cautions[0]).toMatch(/^The distribution by number isn\u2019t measured\..*\(Titanium dioxide\)/);
    expect(sizesReport(asTrace({ ...sizes, sizing: { mean: 900, pdi: 0.8 } })).cautions[0]).toMatch(/too broad for light scattering/);
    const dust = { x: sizes.x, y: sizes.y.map((v, i) => v + (sizes.x[i] > 4000 && sizes.x[i] < 7000 ? 2 : 0)) };
    expect(sizesReport(asTrace({ ...dust })).cautions[0]).toMatch(/There is a peak at 5\d\d\d nm, with \d\.\d% of the distribution\. Dust/);
  });
  test("repeats are given with their scatter", () => {
    const runs = [1, 2, 3].map((i) => asTrace({ ...scattered({ at: 98 + 2 * (i % 3), wide: 0.3, seed: i }).sizes, name: `Latex ${i}`, sizing: { mean: [100, 102, 98][i - 1], pdi: 0.05 } }, i));
    const r = sizesReport(runs[0], runs);
    expect(r.results.find((q) => /3 repeats/.test(q.name))).toEqual({ name: "Z-average of 3 repeats", value: "100 \u00b1 2 nm", note: "mean and standard deviation" });
    expect(r.results.find((q) => /index of 3/.test(q.name))?.value).toBe("0.05");
    // one sentence for all runs, under the name of the sample, with the peak of all and not of the first
    expect(r.written.result).toBe("Latex (means \u00b1 standard deviations, ~{n} = 3): a Z-average diameter of 100 \u00b1 2 nm and a polydispersity index of 0.05, with a peak by intensity at 106 \u00b1 2 nm (100%).");
    expect(r.written.method.at(-1)!.text).toBe("Values are given as mean \u00b1 standard deviation of repeated measurements.");
    const second = (t: Trace, at: number) => ({ ...t, y: t.y.map((v, i) => v + (t.x[i] > at && t.x[i] < 1.5 * at ? 1 : 0)) });
    // a peak that only one of the runs has isn't one of the sample
    expect(sizesReport(runs[0], [second(runs[0], 3000), runs[1], runs[2]]).written.result).toContain("with a peak by intensity at");
    expect(sizesReport(runs[0], [second(runs[0], 3000), second(runs[1], 3000), runs[2]]).written.result).toMatch(/with peaks by intensity at 106 \u00b1 2 nm \(9\d%\) and 3\d\d\d nm \([2-5]%\)\.$/);
  });
  test("names without the number of the run", () => {
    expect(["Latex 1", "Latex n2", "Latex_(3)", "TiO_{2} at pH 3, run 2", "gold rep 4", "pH 7", "sample pH 10", "Latex 100", "SiO2"].map(sampleOf)).toEqual(["Latex", "Latex", "Latex", "TiO_{2} at pH 3", "gold", "pH 7", "sample pH 10", "Latex 100", "SiO2"]);
    expect(bySample(["a 1", "b 1", "a 2"], (s) => s)).toEqual([{ sample: "a", members: ["a 1", "a 2"] }, { sample: "b", members: ["b 1"] }]);
  });
  test("the part of the axis with something on it", () => {
    const [a, b] = partWith([charged(-30, 5, 1), charged(20, 5, 2)])!;
    expect(a).toBeGreaterThan(-90);
    expect(a).toBeLessThan(-46);
    expect(b).toBeGreaterThan(36);
    expect(b).toBeLessThan(80);
    expect(partWith([charged(0, 60, 1)])).toBeUndefined();
    expect(partWith([])).toBeUndefined();
  });
});

describe("the fit of a correlogram", () => {
  test("Stokes and Einstein\u2019s equation, by hand", () => {
    // 100 nm in water at 25 \u00b0C: D = kT/(3 pi eta d) = 4.11643e-21 / (3 pi 0.89e-3 1e-7)
    expect(off(diameterOf(4.90745e-12, 25, 0.89), 100)).toBeLessThan(1e-4);
    expect(off(scattering(1.33, 632.8, 173), 2.63625e7)).toBeLessThan(1e-4);
    expect(waterViscosity(25)).toBeCloseTo(0.8902, 3);
  });
  test("sizes that all are the same come back exactly", () => {
    const [q, d] = [scattering(1.33, 633, 173), 60];
    const rate = (diameterOf(1, 25, 0.89) / d) * q * q * 1e-6;
    const x = Float64Array.from({ length: 120 }, (_, i) => 0.5 * 1.12 ** i);
    const t = asTrace({ kind: "acf", xUnit: "lag", yUnit: "", x, y: x.map((v) => 0.9 * Math.exp(-2 * rate * v)), sizing: { temperature: 25, viscosity: 0.89, index: 1.33, angle: 173, wavelength: 633 } });
    const f = sizeFrom(t)!;
    expect(f.diameter).toBeCloseTo(60, 6);
    expect(f.pdi).toBeCloseTo(0, 6);
    expect(f.intercept).toBeCloseTo(0.9, 6);
  });
  test("the mean and the width of a sample with noise, for sizes that no test was tuned on", () => {
    const errors: number[] = [];
    for (let k = 0; k < 60; k++) {
      const [at, wide] = [20 * 40 ** (k / 59), 0.1 + 0.2 * ((k * 7) % 10) / 10];
      const { correlogram, sizing } = scattered({ at, wide, seed: 500 + k });
      const f = sizeFrom(asTrace({ kind: "acf", ...correlogram, sizing }))!;
      // the mean of the light by the inverse of the size
      const truth = at * Math.exp(-(wide ** 2) / 2);
      errors.push(off(f.diameter!, truth));
    }
    errors.sort((a, b) => a - b);
    expect(errors[30]).toBeLessThan(0.01);
    expect(errors[59]).toBeLessThan(0.05);
  });
  test("the fit ends where the parabola would turn round, or where it is told to", () => {
    const { correlogram } = scattered({ at: 100, wide: 0.7, seed: 3 });
    const f = cumulants(correlogram)!;
    expect(2 * (f.pdi / 2) * (f.rate * 1e-6) * f.to).toBeLessThanOrEqual(1);
    expect(cumulants(correlogram, 100)!.to).toBeLessThanOrEqual(100);
    expect(cumulants({ x: correlogram.x, y: correlogram.y.map(() => -1) })).toBeNull();
  });
  test("a report has the working, and asks for what is missing", () => {
    const { correlogram, sizing } = scattered({ at: 100, wide: 0.3, seed: 1 });
    const t = asTrace({ kind: "acf", xUnit: "lag", yUnit: "", ...correlogram, sizing });
    const r = cumulantReport(t)!;
    expect(r.results[0]).toMatchObject({ name: "Hydrodynamic diameter", note: expect.stringMatching(/^the program gives 9\d\.\d nm$/) });
    expect(r.steps.some((s) => /^Stokes\u2013Einstein equation: d = k_\{B\}T/.test(s))).toBe(true);
    expect(r.written.result).toMatch(/: a hydrodynamic diameter \(Z-average\) of 9\d\.\d nm with a polydispersity index of 0\.\d+, from a cumulant analysis of the correlogram\.$/);
    expect(r.written.method.map((m) => m.text)).toEqual([
      "Hydrodynamic diameters (Z-average) and polydispersity indices were obtained by the method of cumulants, from a second-order polynomial fitted to the logarithm of the field correlation function ~{g}_{1} with weights of (~{g}_{2} \u2212 1)^{2}, truncated where ~{g}_{1} had decayed to a tenth of its initial value or earlier.",
      "Diffusion coefficients were converted to hydrodynamic diameters with the Stokes\u2013Einstein equation.",
    ]);
    const bare = cumulantReport({ ...t, sizing: undefined })!;
    // without a temperature there is no diameter, and nothing is said of one
    expect(JSON.stringify(bare.written)).toMatch(/a mean decay rate of.*"Mean decay rates and polydispersity indices were obtained/);
    expect(JSON.stringify(bare.written)).not.toMatch(/diameter|Einstein/);
    expect(bare.cautions[0]).toBe("The file doesn\u2019t say the temperature, the viscosity of the liquid, the scattering angle and the wavelength of the laser, so there is no size yet. Type them above.");
    // water at another temperature has another viscosity
    const typed = { temperature: 25, angle: 173, wavelength: 633 };
    expect(opticsOf({ ...t, sizing: undefined }, typed)).toMatchObject({ water: true, index: 1.33 });
    expect(sizeFrom({ ...t, sizing: undefined }, typed)!.diameter).toBeCloseTo(sizeFrom(t)!.diameter!, 0);
    expect(opticsOf(t, { temperature: 40 }).viscosity).toBeCloseTo(0.653, 2);
    expect(opticsOf({ ...t, sizing: { ...sizing, liquid: "Toluene" } }, { temperature: 40 })).toMatchObject({ water: false, viscosity: 0.89 });
    expect(cumulantReport({ ...t, y: t.y.map((v) => v + 0.1) })!.cautions.join(" ")).toContain("The curve ends at 0.1 and not at zero. About 3");
  });
  test("dust is noticed, and a broad sample isn\u2019t taken for dust", () => {
    const x = Float64Array.from({ length: 170 }, (_, i) => 0.5 * 1.1 ** i);
    const noise = normal(77);
    // particles whose rates scatter by `wide` (as a factor e^wide), and dust that moves 300 times more slowly
    const slowly = (dust: number, wide = 0.1) => {
      const parts = Array.from({ length: 81 }, (_, i) => (i - 40) / 10);
      const all = parts.reduce((s, u) => s + Math.exp((-u * u) / 2), 0);
      const field = (t: number) => parts.reduce((s, u) => s + (Math.exp((-u * u) / 2) / all) * Math.exp(-0.01 * Math.exp(wide * u) * t), 0);
      const y = x.map((t) => 0.9 * ((1 - dust) * field(t) + dust * Math.exp((-0.01 / 300) * t)) ** 2 + 0.0015 * noise());
      const r = cumulantReport(asTrace({ kind: "acf", xUnit: "lag", yUnit: "", x, y, sizing: { temperature: 25, viscosity: 0.89, index: 1.33, angle: 173, wavelength: 633 } }))!;
      return { size: Number(/[\d.]+/.exec(r.results[0].value)![0]), pdi: Number(r.results[1].value), dust: r.cautions.find((c) => c.includes("much more slowly")) };
    };
    const [clean, tenth] = [slowly(0), slowly(0.1)];
    expect(clean.dust).toBeUndefined();
    expect(clean.pdi).toBeLessThan(0.03);
    expect(tenth.dust).toMatch(/^About (9|10)% of the light comes from something that moves much more slowly than the rest/);
    // as much as the caution says: 8% more for a tenth of the light
    expect(tenth.size / clean.size).toBeGreaterThan(1.06);
    expect(tenth.size / clean.size).toBeLessThan(1.12);
    const broad = slowly(0, 0.5);
    expect(broad.pdi).toBeGreaterThan(0.15);
    expect(broad.dust).toBeUndefined();
  });
});

describe("zeta potentials", () => {
  const curve = charged(-30, 6, 4);
  const said: Sizing = { zeta: -30, spread: 6, mobility: -2.34, temperature: 25, viscosity: 0.89, liquid: "Water" };
  const t = asTrace({ kind: "zeta", xUnit: "mV", yUnit: "counts", ...curve, sizing: said });

  test("the constants, by hand", () => {
    expect(waterPermittivity(25)).toBeCloseTo(78.3, 1);
    expect(debyeLength(10, 25)).toBeCloseTo(3.04, 2);
    expect(debyeLength(100, 25)).toBeCloseTo(0.961, 2);
    // Henry\u2019s function runs from 1 for the smallest particles to 1.5 for the largest
    expect(henry(0.01)).toBeCloseTo(1, 4);
    // Ohshima\u2019s formula stays within 1% of Henry\u2019s own values
    for (const [ka, exact] of [[1, 1.027], [10, 1.263], [100, 1.46]]) expect(off(henry(ka), exact)).toBeLessThan(0.012);
    expect(henry(1e4)).toBeCloseTo(1.5, 2);
    // eta mu / eps: 0.89e-3 x 1e-8 / (78.3 x 8.854e-12) = 12.84 mV
    expect(zetaFrom(1, 0.89, 78.3)).toBeCloseTo(12.84, 2);
  });
  test("the value of the program, or one from the mobility", () => {
    expect(meanOf(t).mean).toBeCloseTo(-30, 0);
    expect(zetaOf(t, { model: "file" })).toMatchObject({ zeta: -30, sd: 6, from: "file" });
    const s = zetaOf(t, { model: "smoluchowski" }) as { zeta: number };
    expect(s.zeta).toBeCloseTo(-30.04, 1);
    expect((zetaOf(t, { model: "huckel" }) as { zeta: number }).zeta).toBeCloseTo(1.5 * s.zeta, 9);
    const h = zetaOf(t, { model: "henry", diameter: 20, salt: 1 }) as { zeta: number; ka: number };
    expect(h.ka).toBeCloseTo(10 / 9.61, 2);
    expect(h.zeta).toBeCloseTo((1.5 / henry(h.ka)) * s.zeta, 9);
    expect(zetaOf(t, { model: "henry" })).toMatch(/needs the diameter/);
    expect(zetaOf({ ...t, sizing: { ...said, liquid: "Toluene" } }, { model: "huckel" })).toBe("Type the relative permittivity of Toluene.");
    expect(zetaOf({ ...t, sizing: {} }, { model: "file" })).toMatchObject({ from: "curve" });
  });
  test("another temperature brings the viscosity of water along", () => {
    const s = (o: object) => zetaOf(t, { model: "smoluchowski", ...o }) as { zeta: number; viscosity: number };
    // \u03b6 goes with the viscosity over the permittivity: 0.653 / 73.15 at 40 \u00b0C
    expect(s({ temperature: 40 }).viscosity).toBeCloseTo(0.653, 2);
    expect(s({ temperature: 40 }).zeta / s({}).zeta).toBeCloseTo((waterViscosity(40) / waterPermittivity(40)) / (said.viscosity! / waterPermittivity(said.temperature!)), 6);
    // the temperature of the file, and a viscosity that was typed, stay as they are
    expect(s({ temperature: said.temperature }).viscosity).toBe(said.viscosity);
    expect(s({ temperature: 40, viscosity: 1.2 }).viscosity).toBe(1.2);
    const steps = zetaReport(t, { model: "smoluchowski", temperature: 40 });
    expect(typeof steps !== "string" && steps.steps.join()).toContain("in the file belong to");
    const oil = zetaReport({ ...t, sizing: { ...said, liquid: "Ethanol" } }, { model: "smoluchowski", temperature: 40, permittivity: 22 });
    expect(typeof oil !== "string" && oil.cautions.join()).toContain("Type that of Ethanol at 40 \u00b0C");
  });
  test("a report", () => {
    const r = zetaReport(t, { model: "henry", diameter: 20, salt: 1 });
    if (typeof r === "string") throw new Error(r);
    expect(r.results[0]).toMatchObject({ name: "Zeta potential", note: "with Henry\u2019s equation" });
    expect(r.written.method[0].text).toMatch(/^Zeta potentials were calculated from the electrophoretic mobility with Henry\u2019s equation, with ~\{f\}\(~\{\u03baa\}\) = 1\.04 for a diameter of 20 nm and an ionic strength of 1 mM\.$/);
    // the program used Smoluchowski\u2019s equation, as its value and the mobility show. 0.4 mS/cm is about 3 mM, where charges reach
    // 5.5 nm, so that \u03baa is 0.45, 4.5 and 45 and Henry\u2019s function 1.01, 1.14 and 1.43
    const file = zetaReport({ ...t, name: "Dots, run 2", sizing: { ...said, conductivity: 0.4 } }, { model: "file" });
    if (typeof file === "string") throw new Error(file);
    expect(file.cautions).toEqual(["Smoluchowski\u2019s equation is for particles much larger than the reach of the charges around them, which is about 6 nm here, going by the conductivity. For diameters of 5, 50 and 500 nm, the true value is about 1.5, 1.3 and 1.1 times this one. Henry\u2019s equation calculates it from the diameter and the salt."]);
    expect(file.steps.join()).toContain("turned that into \u03b6 with Smoluchowski\u2019s equation");
    expect(file.written.method[0].text).toBe("Zeta potentials were calculated by the instrument software from the electrophoretic mobility with the Smoluchowski equation.");
    // with H\u00fcckel\u2019s factor in the file, or Henry\u2019s equation here, there is nothing of the kind to say
    for (const [sizing, asked] of [[{ ...said, zeta: -45 }, { model: "file" }], [said, { model: "henry", diameter: 20, salt: 1 }]] as const) expect((zetaReport({ ...t, sizing }, asked) as { cautions: string[] }).cautions).toEqual([]);
    const both = zetaReport({ ...t, name: "Dots, run 1" }, { model: "file" }, [t, { ...t, sizing: { ...said, zeta: -32 } }]);
    expect(typeof both !== "string" && both.written.result).toBe("Dots: a zeta potential of \u221231.0 \u00b1 1.4 mV (~{n} = 2).");
    const cut = zetaReport(asTrace({ kind: "zeta", ...charged(-148, 6, 1) }), { model: "file" });
    expect(typeof cut !== "string" && cut.cautions[0]).toMatch(/runs out of the range/);
  });
  test("where the zeta potential is zero", () => {
    const asked = (readings: Asked["readings"], what: Asked["what"] = "ph"): Asked => ({ readings, what, unit: "", relation: "zero", taken: describeTaking([t], { take: "zeta" }) });
    const at = (x: number, y: number) => ({ name: "", x, y });
    const one = relate(asked([at(4, 30), at(6, 10), at(7, -30), at(9, -40)]));
    if (typeof one === "string") throw new Error(one);
    expect(one.found[0].value).toBeCloseTo(6.25, 9);
    expect(one.report!.results[0]).toEqual({ name: "Isoelectric point", value: "pH 6.3", note: "between 6 and 7" });
    // repeats on both sides give an error: 1/40^2 (30 x 1/sqrt 2, 10 x 1/sqrt 2)
    const two = relate(asked([at(6, 9), at(6, 11), at(7, -29), at(7, -31)]));
    if (typeof two === "string") throw new Error(two);
    const se = Math.SQRT2 / Math.SQRT2;
    expect(two.found[0].error).toBeCloseTo((1 / 1600) * Math.hypot(30 * se, 10 * se), 9);
    expect(relate(asked([at(4, 30), at(6, 10)]))).toBe("The zeta potential doesn\u2019t change its sign, so there is no place where it crosses zero. Measure further up in pH.");
    const wide = relate(asked([at(3, 30), at(9, -30)]));
    expect(typeof wide !== "string" && wide.report!.cautions[0]).toMatch(/6 pH units apart/);
    const twice = relate(asked([at(3, 30), at(4, -1), at(5, 2), at(6, -30)]));
    expect(typeof twice !== "string" && [twice.found.length, twice.report!.cautions[0]]).toEqual([3, expect.stringContaining("crosses zero 3 times")]);
  });
  test("numbers for a series", () => {
    expect(takeFrom(t, { take: "zeta" })).toBe(-30);
    expect(takeFrom({ ...t, sizing: undefined }, { take: "zeta" })).toBeCloseTo(-30, 0);
    expect(takeFrom(asTrace({ sizing: { mean: 120, pdi: 0.1 }, ...curve }), { take: "mean" })).toBe(120);
    expect(takeFrom(asTrace({ ...curve }), { take: "pdi" })).toBeNaN();
    expect(describeTaking([asTrace({})], { take: "main" }).label).toBe("Diameter of the main peak by intensity (nm)");
  });
});

describe("a logarithmic horizontal axis", () => {
  const options: FigureOptions = { widthCm: 8.3, heightCm: 6.3, fontPt: 8, linePt: 1, xLabel: "Diameter (nm)", yLabel: "Intensity (%)", xUnit: "size", xReverse: false, xLog: true, yLog: false, legend: "auto", strip: false, background: true };
  const { sizes } = scattered({ at: 100, wide: 0.3, seed: 1 });
  const series = (x: ArrayLike<number>, y: ArrayLike<number>): Series => ({ label: "a", color: "#000", dash: "", x: Float64Array.from(x), y: Float64Array.from(y) });
  const numbers = (svg: string) => [...svg.matchAll(/<text x="[\d.]+" y="[\d.]+" text-anchor="middle"[^>]*>(.*?)<\/text>/g)].map((m) => m[1].replace(/<[^>]+>/g, ""));

  test("steps of ten are equally long, and places turn back into sizes", () => {
    const { svg, geometry: g } = renderFigure([series(sizes.x, sizes.y)], options);
    expect(g.px(100) - g.px(10)).toBeCloseTo(g.px(1000) - g.px(100), 6);
    for (const v of [0.5, 3, 77, 5000]) expect(g.toX(g.px(v))).toBeCloseTo(v, 6);
    for (const n of ["1", "10", "100", "1000", "10000"]) expect(svg).toContain(`>${n}<`);
  });
  test("many powers of ten are written as such", () => {
    const x = Array.from({ length: 50 }, (_, i) => 0.5 * 1.35 ** i);
    const { svg } = renderFigure([series(x, x.map((_, i) => 1 / (1 + i)))], { ...options, xUnit: "lag" });
    expect(numbers(svg).join(" ")).toMatch(/10.?0 10.?1 10.?2/);
  });
  test("with less than two powers of ten there are numbers in between", () => {
    expect(logTicks(30, 300, true).major).toEqual([50, 100, 200]);
    expect(logTicks(30, 300).major).toEqual([100]);
    expect(logTicks(110, 190, true).major.length).toBeGreaterThan(2);
    expect(logTicks(5, 2000, true).major).toEqual([10, 100, 1000]);
  });
  test("zero has no place, a part can be left out, and what is typed holds", () => {
    const { geometry: a } = renderFigure([series([0, 1, 10, 100], [5, 4, 3, 2])], options);
    expect(a.toX(a.left)).toBeCloseTo(1, 6);
    const { geometry: b } = renderFigure([series(sizes.x, sizes.y)], { ...options, xRange: [0, 1000] });
    expect(b.toX(b.left)).toBeCloseTo(sizes.x[0], 6);
    expect(b.toX(b.right)).toBeCloseTo(1000, 4);
    const { geometry: c } = renderFigure([series(sizes.x, sizes.y)], { ...options, gap: [2, 20] });
    for (const v of [0.5, 1.5, 30, 5000]) expect(c.toX(c.px(v))).toBeCloseTo(v, 6);
    expect(c.px(20) - c.px(2)).toBeLessThan(c.px(200) - c.px(20));
  });
  test("a long curve looks the same with fewer points", () => {
    const x = Array.from({ length: 60000 }, (_, i) => 0.1 * 10 ** ((6 * i) / 59999));
    const { svg } = renderFigure([series(x, x.map((v) => Math.exp(-v / 100)))], options);
    expect(svg.length).toBeLessThan(200000);
  });
});

/* ---------- files ---------- */

const tab = (rows: (string | number)[][]) => rows.map((r) => r.join("\t")).join("\r\n");
const [bySize, byShare] = [[50, 60, 72, 86, 104, 125], [0, 10, 40, 35, 15, 0]];
const gridOf = (rows: (string | number | undefined)[][], title = "Sheet1"): Grid => ({ title, columns: Array.from({ length: Math.max(...rows.map((r) => r.length)) }, (_, c) => rows.map((r) => (r[c] === "" ? undefined : r[c]))) });

describe("tables exported from the program of the Zetasizer", () => {
  const heads = ["Record", "Type", "Sample Name", "S/W Version", "Temperature (\u00b0C)", "Z-Average (d.nm)", "PdI", "Dispersant Name", "Dispersant RI", "Viscosity (cP)"];
  const points = (name: string, unit: string) => bySize.map((_, i) => `${name}[${i + 1}] (${unit})`);
  const row = (n: number, name: string, mean: number) => [n, "Size", name, "7.13", 25, mean, 0.12, "Water", 1.33, 0.8872, ...bySize, ...byShare, ...byShare.map((v) => v / 2 + 1)];

  test("each row is a measurement with its curves", () => {
    const text = tab([[...heads, ...points("Sizes", "d.nm"), ...points("Intensities", "Percent"), ...points("Volumes", "Percent")], row(1, "Latex 1", 80), row(2, "Latex 2", 82)]);
    const list = readSizerText(text, "export.txt") as Spectrum[];
    expect(list.map((t) => [t.name, t.kind, t.xUnit, t.yUnit, !!t.hidden])).toEqual([["Latex 1", "psd", "size", "intensity", false], ["Latex 1 (by volume)", "psd", "size", "volume", true], ["Latex 2", "psd", "size", "intensity", false], ["Latex 2 (by volume)", "psd", "size", "volume", true]]);
    expect(list[0].sizing).toEqual({ temperature: 25, mean: 80, pdi: 0.12, liquid: "Water", index: 1.33, viscosity: 0.8872 });
    expect(list[0].recorded).toEqual({ instrument: "Malvern Zetasizer Nano", software: "Zetasizer Software 7.13" });
    expect([...list[0].x]).toEqual(bySize);
    // radii become diameters
    const radii = readSizerText(text.replaceAll("d.nm", "r.nm"), "a.txt") as Spectrum[];
    expect([radii[0].x[0], radii[0].sizing!.mean]).toEqual([100, 160]);
  });
  test("many of them are offered in sets", () => {
    const names = ["Latex", "Silica", "Gold", "Clay", "Soap"];
    const text = tab([[...heads, ...points("Sizes", "d.nm"), ...points("Intensities", "Percent")], ...names.flatMap((s, k) => [1, 2].map((n) => row(2 * k + n, `${s} ${n}`, 80 + k)))]);
    const { sets } = readSizerText(text, "export.txt") as Collection;
    expect(sets.map((s) => [s.title, s.offers.length])).toEqual([["Sizes by intensity", 10], ["Mean size of each sample, as bars", 1], ["Polydispersity of each sample, as bars", 1]]);
    expect(sets[1].offers[0].read()).toMatchObject({ xUnit: "name", cells: names.map((name, k) => ({ name, values: [80 + k, 80 + k] })) });
  });
  test("in a workbook the units have a row of their own", () => {
    const grid = gridOf([["Sample Name", ...bySize.map((_, i) => `Zeta Potentials[${i + 1}]`), ...bySize.map((_, i) => `Intensities[${i + 1}]`), "ZP", "Mob"], ["", ...bySize.map(() => "mV"), ...bySize.map(() => "kcps"), "mV", "\u00b5mcm/Vs"], ["Silica", -60, -50, -40, -30, -20, -10, ...byShare, -38, -3]]);
    const { sets, taken } = sizerSets([grid, gridOf([["a", "b"], [1, 2]])], "a.xlsx");
    expect(taken).toEqual(new Set([grid]));
    expect(sets[0].offers[0].read()).toMatchObject({ kind: "zeta", xUnit: "mV", yUnit: "counts", sizing: { zeta: -38, mobility: -3 } });
  });
  test("a second table in the same file adds the curves to the numbers", () => {
    const plain = ["Record", "Sample Name", "Z-Ave (d.nm)", "PdI"];
    const curves = ["Type", "Sample Name", ...points("Sizes", "d.nm"), ...points("Intensities", "Percent"), "S/W Version"];
    const list = readSizerText(tab([[...plain, "", ""], [4, "Latex 1", 80, 0.1], [5, "Latex 2", 82, 0.12], [6, "Latex 1", 90, 0.3], curves, ["Size", "Latex 1", ...bySize, ...byShare, "7.13"], ["Size", "Latex 2", ...bySize, ...byShare, "7.13"]]), "both.txt") as Spectrum[];
    expect(list.map((t) => [t.name, t.sizing!.mean, t.sizing!.pdi, t.y[2]])).toEqual([["Latex 1", 80, 0.1, 40], ["Latex 2", 82, 0.12, 40]]);
  });
  test("other tables are left alone", () => {
    expect(readSizerText("Sample Name\tAbsorbance\nA\t1", "a.txt")).toBeNull();
    expect(readSizerText("Wavelength\tA\n400\t1\n410\t2", "a.txt")).toBeNull();
  });
});

describe("two columns copied from the program", () => {
  const two = (x: string, y: string, comma = false) => tab([[x, y], ...bySize.map((v, i) => [v + 0.5, byShare[i] + 0.25].map((q) => (comma ? String(q).replace(".", ",") : String(q))))]);
  const first = async (text: string): Promise<Spectrum> => {
    const o = await openFile(new TextEncoder().encode(text), "copy.txt");
    if (!("traces" in o)) throw new Error("a choice");
    return o.traces[0];
  };
  test("sizes with shares, also with decimal commas", async () => {
    for (const comma of [false, true]) expect(await first(two("Size (d.nm) - Latex [Steady state]", "Number (Percent) - Latex [Steady state]", comma))).toMatchObject({ name: "Latex", kind: "psd", xUnit: "size", yUnit: "number" });
    expect([...(await first(two("Size (r.nm)", "Intensity (%)"))).x][0]).toBe(101);
    expect(await first(two("Diameter (nm)", "Count"))).toMatchObject({ kind: "other" });
    const pasted = readPasted(two("Size (d.nm)", "Volume (Percent)"));
    expect("traces" in pasted && pasted.traces[0]).toMatchObject({ kind: "psd", yUnit: "volume" });
  });
  test("a correlogram, less one where it falls to one", async () => {
    const { correlogram: c } = scattered({ at: 100, wide: 0.2, seed: 5 });
    const rows = (x: string, y: string, by: number, up: number) => tab([[x, y], ...Array.from(c.x, (v, i) => [String(v / by), String(c.y[i] + up)])]);
    const a = await first(rows("Delay time (ms)", "g2(t)", 1000, 1));
    expect(a).toMatchObject({ kind: "acf", xUnit: "lag" });
    expect(a.x[10]).toBeCloseTo(c.x[10], 9);
    expect(a.y[0]).toBeCloseTo(c.y[0], 9);
    expect((await first(rows("Lag time (\u00b5s)", "Correlation coefficient", 1, 0))).y[0]).toBeCloseTo(c.y[0], 9);
    expect(lessOne(Float64Array.from([0.9, 0.5, 0.1, 0]))).toEqual(Float64Array.from([0.9, 0.5, 0.1, 0]));
    // one that was cut off before it fell stays as it is, for g2 never begins below 1
    expect(lessOne(Float64Array.from([0.95, 0.94, 0.9, 0.86, 0.85, 0.84]))[0]).toBe(0.95);
    expect(lessOne(Float64Array.from([1.95, 1.5, 1.1, 1.01, 1, 0.99]))[0]).toBeCloseTo(0.95, 9);
  });
  test("what the user says holds, with the units in the titles", () => {
    const t = { x: Float64Array.from([1, 2]), y: Float64Array.from([3, 4]), yUnit: "", xTitle: "Time (ns)", yTitle: "c" };
    expect(asParticles(t, "acf")).toMatchObject({ x: Float64Array.from([0.001, 0.002]), xUnit: "lag" });
    expect(asParticles({ ...t, xTitle: "Size (\u00b5m)", yTitle: "Volume density (%)" }, "psd")).toMatchObject({ x: Float64Array.from([1000, 2000]), xUnit: "size", yUnit: "volume" });
    expect(asParticles({ ...t, xTitle: "Potential (V)", yTitle: "Frequency (%)" }, "zeta")).toMatchObject({ x: Float64Array.from([1000, 2000]), xUnit: "mV", yUnit: "%" });
  });
});

describe("workbooks of the Litesizer", () => {
  const pad = (row: (string | number)[], n: number) => [...row, ...Array.from({ length: n - row.length }, () => "")];
  const left = [["Workbook name", "C:\\a"], ["Measurement name", "Latex n1"], ["Measurement mode", "Particle size"], [], ["Comment"], ["Expert advices"], ["Results", "Hydrodynamic diameter", 252, "nm"], ["", "Polydispersity index", 25.8, "%"], ["Input parameters", "General"], ["", "Angle used", "Back Scatter"], ["", "Target temperature", 77, "\u00b0F"], ["", "Solvent"], ["", "Name", "Water"], ["", "Refractive index", 1.33], ["", "Viscosity", 0.00089, "Pa.s"]] as (string | number)[][];
  const right = [[], [], [], [], ["Particle diameter", "Relative frequency", "Relative frequency", "Undersize", "Delay time", "g2"], ["", "Intensity weighted", "Volume weighted", "Intensity weighted"], ["[nm]", "[%]", "[%]", "[%]", "[s]", ""], ...bySize.map((v, i) => [v, byShare[i], byShare[i] / 2, 50, 1e-6 * 2 ** i, 1.8 - 0.1 * i])] as (string | number)[][];
  const rows = Array.from({ length: 15 }, (_, r) => [...pad(left[r] ?? [], 5), ...(right[r] ?? [])]);
  test("the numbers and the curves", () => {
    const m = litesizerSheet(gridOf(rows, "Measurement 0"))!;
    expect(m.name).toBe("Latex n1");
    expect(m.sizing).toMatchObject({ mean: 252, liquid: "Water", index: 1.33, angle: 175, wavelength: 658 });
    expect(m.sizing.temperature).toBeCloseTo(25, 9);
    expect(m.sizing.viscosity).toBeCloseTo(0.89, 9);
    expect(Array.from(m.sizes!.x).slice(0, 6)).toEqual(bySize);
    expect(Array.from(m.sizes!.by.volume!).slice(0, 3)).toEqual([0, 5, 20]);
    expect(m.correlogram!.x[1]).toBeCloseTo(2, 9);
    expect(m.correlogram!.y[0]).toBeCloseTo(0.8, 9);
  });
  test("other sheets are left alone", () => expect(litesizerSheet(gridOf([["a", "b", "c", "d"], [1, 2, 3, 4]]))).toBeNull());
});

describe("measurement files", () => {
  /** Arrays as the Zetasizer Nano writes them. */
  const bytes = (...parts: (number[] | { string: string } | { f32: number[] } | { f64: number[] } | { array: ArrayLike<number> })[]) => {
    const out: number[] = [];
    const push = (n: number, put: (v: DataView) => void) => {
      const b = new Uint8Array(n);
      put(new DataView(b.buffer));
      out.push(...b);
    };
    for (const p of parts) {
      if (Array.isArray(p)) out.push(...p);
      else if ("string" in p) {
        push(4, (v) => v.setUint32(0, 2 * p.string.length + 2, true));
        out.push(1);
        for (const c of `${p.string}\0`) push(2, (v) => v.setUint16(0, c.charCodeAt(0), true));
      } else if ("f32" in p) for (const q of p.f32) push(4, (v) => v.setFloat32(0, q, true));
      else if ("f64" in p) for (const q of p.f64) push(8, (v) => v.setFloat64(0, q, true));
      else {
        push(4, (v) => v.setUint32(0, p.array.length, true));
        for (const q of Array.from(p.array)) push(4, (v) => v.setFloat32(0, q, true));
      }
    }
    return Uint8Array.from(out);
  };
  const start = [new Array(16).fill(9), { string: "7.13" }, new Array(8).fill(3), { string: "MAL1" }, [1, 0, 0, 0], { f32: [0.8872, 24.9] }] as Parameters<typeof bytes>;
  const liquid = [{ string: "Water" }, { f32: [632.8] }, [0xff, 0xff, 0x7f, 0x7f], new Array(10).fill(0), { f32: [1.33] }] as Parameters<typeof bytes>;
  const optics = [new Array(7).fill(5), { f64: [173, Math.fround(632.8)] }] as Parameters<typeof bytes>;

  test("a record with sizes", () => {
    const { correlogram, sizes } = scattered({ at: 100, wide: 0.2, seed: 2 });
    const pad = (v: ArrayLike<number>) => Array.from({ length: 192 }, (_, i) => v[i] ?? 0);
    const used = Array.from(correlogram.x.slice(0, 60));
    const b = bytes(...start, ...liquid, ...optics, new Array(9).fill(7), { array: pad(correlogram.y) }, { array: pad(correlogram.x) }, { array: used.map(() => 0.5) }, { array: used }, { array: sizes.y.map((v) => v / 3) }, { array: sizes.y }, { array: sizes.x }, { array: sizes.y.map((v) => v / 2) }, new Array(50).fill(0), { array: used.slice(0, 40).map(() => 1) }, { array: used.slice(0, 40).map(() => 1) }, { array: used.slice(0, 40) });
    const r = readRecord(b, "size");
    expect(r.sizing).toMatchObject({ liquid: "Water", angle: 173, wavelength: 632.8, index: expect.closeTo(1.33, 5), viscosity: expect.closeTo(0.8872, 5), temperature: expect.closeTo(24.9, 4), until: expect.closeTo(used[39], 2) });
    expect(r.correlogram!.x.length).toBe(correlogram.x.length);
    expect(r.sizes!.by.intensity![40]).toBeCloseTo(sizes.y[40], 4);
    expect(r.sizes!.by.number![40]).toBeCloseTo(sizes.y[40] / 3, 4);
    // a measurement that was stopped has only the correlogram
    const early = readRecord(bytes(...start, { array: pad(correlogram.y) }, { array: pad(correlogram.x) }, new Array(40).fill(0)), "size");
    expect([early.sizes, early.correlogram!.x.length]).toEqual([undefined, correlogram.x.length]);
  });
  test("a record with a zeta potential", () => {
    const { x, y } = charged(-30, 6, 2);
    const b = bytes(...start, new Array(30).fill(2), { array: Array.from({ length: 151 }, () => 3) }, { array: x }, { array: x.map((v) => v / 12.8) }, { array: Array.from({ length: 151 }, (_, i) => i * 1.5) }, { array: y }, [1, 2, 3, 4]);
    const r = readRecord(b, "zeta");
    expect([r.zetas!.x[0], r.zetas!.unit, Array.from(r.zetas!.y)]).toEqual([-150, "counts", Array.from(y)]);
    expect(readRecord(bytes(...start), "zeta").zetas).toBeUndefined();
  });

  /** A database with the tree of names that ZS Xplorer writes. */
  function database(fill: (db: DatabaseSync) => void): Uint8Array {
    const dir = mkdtempSync(join(tmpdir(), "quantaplot-"));
    try {
      const db = new DatabaseSync(join(dir, "a.zmes"));
      fill(db);
      db.close();
      return new Uint8Array(readFileSync(join(dir, "a.zmes")));
    } finally {
      rmSync(dir, { recursive: true });
    }
  }
  test("tables of a database, with long cells and many pages", () => {
    const long = Uint8Array.from({ length: 30000 }, (_, i) => i % 251);
    const b = database((db) => {
      db.exec("CREATE TABLE t (Id INTEGER PRIMARY KEY, a REAL, b TEXT, c BLOB); CREATE INDEX i ON t (a); CREATE TABLE empty (x)");
      const put = db.prepare("INSERT INTO t (a, b, c) VALUES (?, ?, ?)");
      db.exec("BEGIN");
      for (let i = 0; i < 3000; i++) put.run(i % 7 ? i / 4 : -i, i % 5 ? `row ${i} \u00b5` : null, i === 1234 ? long : Uint8Array.from([i % 256]));
      db.exec("COMMIT");
    });
    expect(isSqlite(b)).toBe(true);
    const tables = openSqlite(b);
    expect([...tables.keys()]).toEqual(["t", "empty"]);
    const rows = tables.get("t")!();
    expect(rows).toHaveLength(3000);
    expect(rows[1234]).toMatchObject({ Id: 1235, a: 308.5, b: "row 1234 \u00b5" });
    expect(rows[1234].c).toEqual(long);
    expect(rows[700]).toMatchObject({ a: -700, b: null });
    expect(tables.get("empty")!()).toEqual([]);
    expect(() => openSqlite(b.slice(0, 5000)).get("t")!()).toThrow(/damaged or incomplete/);
  });
  test("a file of ZS Xplorer", async () => {
    const { correlogram, sizes } = scattered({ at: 100, wide: 0.2, seed: 2 });
    const boxed = (v: ArrayLike<number>) => {
      const b = new Uint8Array(20 + 14 * v.length);
      const view = new DataView(b.buffer);
      Array.from(v).forEach((q, i) => {
        b.set([6, 1, 1, 1, 2, 1], 20 + 14 * i);
        view.setFloat64(26 + 14 * i, q, true);
      });
      return b;
    };
    const b = database((db) => {
      db.exec("CREATE TABLE RecordParameterTypes (Id INTEGER PRIMARY KEY, FriendlyName TEXT); CREATE TABLE RecordParameterTreeNodes (Id INTEGER PRIMARY KEY, ParentNodeId INTEGER, ParameterTypeId INTEGER); CREATE TABLE RecordParameterData (Id INTEGER PRIMARY KEY, RecordId INTEGER, ParameterTreeNodeId INTEGER, Data_Blob BLOB, Data_Double REAL, Data_Single REAL, Data_Text TEXT, Data_Int32 INTEGER, Data_Int64 INTEGER, Data_Boolean INTEGER)");
      const ids = new Map<string, number>();
      const node = (path: string): number => {
        const had = ids.get(path);
        if (had) return had;
        const cut = path.lastIndexOf("/");
        const parent = cut < 0 ? null : node(path.slice(0, cut));
        const id = ids.size + 1;
        ids.set(path, id);
        db.prepare("INSERT INTO RecordParameterTypes VALUES (?, ?)").run(id, path.slice(cut + 1));
        db.prepare("INSERT INTO RecordParameterTreeNodes VALUES (?, ?, ?)").run(id, parent, id);
        return id;
      };
      const put = (path: string, column: string, v: number | string | Uint8Array) => db.prepare(`INSERT INTO RecordParameterData (RecordId, ParameterTreeNodeId, ${column}) VALUES (1, ?, ?)`).run(node(path), v);
      put("Size/Sample Settings/Sample Name", "Data_Text", "Latex");
      put("Size/Size Analysis Result/Z-Average (nm)", "Data_Double", 98);
      put("Size/Size Analysis Result/Sizes", "Data_Blob", boxed(sizes.x));
      put("Size/Size Analysis Result/Particle Size Intensity Distribution", "Data_Blob", boxed(sizes.y));
      put("Size/Size Analysis Result/Times", "Data_Blob", boxed(correlogram.x));
      put("Size/Size Analysis Result/g2-1 correlation coefficients", "Data_Blob", boxed(correlogram.y));
      put("Size/Material Settings/Name", "Data_Text", "Polystyrene");
    });
    const o = await openFile(b, "a.zmes");
    if (!("traces" in o)) throw new Error("a choice");
    expect(o.traces.map((t) => [t.name, t.kind, t.x.length])).toEqual([["Latex", "psd", 70], ["Latex", "acf", 150]]);
    expect(o.traces[0].sizing).toEqual({ mean: 98, material: "Polystyrene" });
    await expect(openFile(database((db) => db.exec("CREATE TABLE a (b)")), "x.db")).rejects.toThrow(/isn\u2019t a file of measurements/);
    // that one ends in an empty page, and here the last page is lost
    await expect(openFile(b.slice().fill(0, b.length - 4096), "a.zmes")).rejects.toThrow(/^The last \d+% of this file are zeros/);
  });
});

describe("on the page", () => {
  const all = exampleSizes().map((t, i) => asTrace(t, i + 1));
  const [sizes, curves, zetas] = (["psd", "acf", "zeta"] as const).map((k) => all.filter((t) => t.kind === k));
  const shown = (traces: Trace[], more: Partial<Shown> = {}): Shown => ({ traces, unit: "size", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [], ...more });
  const real = (list: Trace[]) => list.map((t) => ({ ...t, recorded: { instrument: "Malvern Zetasizer Nano" } }));

  test("the example clumps where its zeta potential is zero", () => {
    expect([sizes.length, curves.length, zetas.length]).toEqual([6, 6, 8]);
    expect(sizes[3].sizing!.mean! / sizes[0].sizing!.mean!).toBeGreaterThan(5);
    const at = relate({ readings: zetas.map((t, i) => ({ name: t.name, x: i + 3, y: takeFrom(t, { take: "zeta" }) })), what: "ph", unit: "", relation: "zero", taken: describeTaking(zetas, { take: "zeta" }) });
    expect(typeof at !== "string" && Math.abs(at.found[0].value - 6.1)).toBeLessThan(0.15);
  });
  test("titles of the axes", () => {
    expect(yLabel(["psd", "psd"], "none", false, ["intensity", "intensity"])).toBe("Intensity (%)");
    expect(yLabel(["psd", "psd"], "none", false, ["intensity", "number"])).toBe("Share (%)");
    expect(yLabel(["psd"], "max", false, ["number"])).toBe("Normalised number");
    expect(yLabel(["zeta"], "none", false, ["%"])).toBe("Relative frequency (%)");
    expect(KIND_NAME.acf).toBe("Correlogram (DLS)");
    expect(unlike([{ kind: "zeta", yUnit: "%" }, { kind: "zeta", yUnit: "counts" }])).toBe(true);
    expect(canPrepare(sizes[0] as unknown as Preparable)).toBe(false);
  });
  test("captions", () => {
    expect(caption(shown(sizes, { particles: { labels: "the mean diameters of the peaks" } }))).toBe("Size distributions by intensity of simulated particles in water at 25 \u00b0C, from dynamic light scattering. Labels give the mean diameters of the peaks.");
    expect(caption(shown(real(curves.slice(0, 1)), { unit: "lag" }))).toBe("Correlogram of [sample] in water at 25 \u00b0C, from dynamic light scattering.");
    expect(caption(shown(real(zetas), { unit: "mV", normalise: "max" }))).toBe("Zeta potential distributions of [sample] in water at 25 \u00b0C. The distributions are normalised to their maxima in the range shown.");
  });
  test("the caption of a fit keeps the liquid", () => {
    const own = "Correlogram of [sample] in [solvent] from dynamic light scattering.";
    expect(caption(shown(curves.slice(0, 1), { unit: "lag", own }))).toBe("Correlogram of simulated particles in water from dynamic light scattering.");
    expect(caption(shown(real(curves.slice(0, 1)), { unit: "lag", own }))).toBe(own.replace("[solvent]", "water"));
  });
  test("methods", () => {
    const text = (list: Trace[]) => methods(shown([]), real(list), [], "1").methods.join("\n");
    expect(text(sizes)).toMatch(/Dynamic light scattering \(DLS\) was measured on a Malvern Zetasizer Nano at 25 \u00b0C, with a laser at 633 nm and a scattering angle of 173\u00b0/);
    expect(text(sizes)).not.toContain("Mie theory");
    expect(text(sizes)).not.toContain("path length");
    expect(text(sizes)).toMatch(/Samples were dispersed in water \(viscosity [\d.]+ mPa s, refractive index 1\.33\) at \[concentration\] and \[filtered through a membrane of pore size\]\./);
    expect(text([{ ...sizes[0], yUnit: "volume" }])).toMatch(/Distributions by volume were calculated by the instrument software from those by intensity with Mie theory, .* for titanium dioxide\./);
    expect(text(zetas)).toMatch(/Zeta potentials were measured by electrophoretic light scattering on a Malvern Zetasizer Nano at 25 \u00b0C in \[type of cell\].* at pH \[pH\]\. Zeta potentials were calculated by the instrument software from the electrophoretic mobility with the Smoluchowski equation\./);
    // the equation is told once, and it is the one behind the values
    const told = (o: Parameters<typeof zetaReport>[1]) => methods(shown([]), real(zetas), [(zetaReport(zetas[0], o) as Report).written], "1").methods.join("\n").match(/Zeta potentials were calculated [^.]*/g);
    expect(told({ model: "file" })).toEqual(["Zeta potentials were calculated by the instrument software from the electrophoretic mobility with the Smoluchowski equation"]);
    expect(told({ model: "huckel" })).toEqual(["Zeta potentials were calculated from the electrophoretic mobility with H\u00fcckel\u2019s equation"]);
  });
  test("saved work keeps what the instrument said", () => {
    const saved = writeWork({ pictures: [], controls: {}, view: { group: "size", unit: "size", normalise: "none", normaliseChosen: false }, structures: [], measure: {}, traces: [sizes[0], zetas[0]] } as unknown as StoredWork, "0");
    const { traces } = readWork(saved) as unknown as { traces: Trace[] };
    expect(traces[0].sizing).toEqual(sizes[0].sizing);
    expect(traces[1]).toMatchObject({ kind: "zeta", xUnit: "mV", yUnit: "counts", sizing: zetas[0].sizing });
    const odd = readWork(saved.replace('"liquid":"Water"', '"liquid":5').replace(/"pdi":[\d.e-]+/, '"pdi":"much"')) as unknown as { traces: Trace[] };
    expect(odd.traces[0].sizing).not.toHaveProperty("liquid");
    expect(odd.traces[0].sizing).not.toHaveProperty("pdi");
  });
});
