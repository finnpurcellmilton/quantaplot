import { describe, expect, it } from "vitest";
import { lineFit, noise, polyfit, throughOrigin } from "../src/core/fit";
import { findFeatures, flatBackground, flatTop, measurePeak } from "../src/core/peak";
import { darkness, lit } from "../src/core/dark";
import { darkIn, toUnit, usable, valueAt } from "../src/core/process";
import { canTauc, fitEdge, suggestRange, tauc } from "../src/core/tauc";
import type { Kind, Spectrum } from "../src/core/types";
import { HC_EV_NM } from "../src/core/units";
import { mainFeature, peakReport, peakRows, plainReport, stokesReport, suggestFit, taucReport, yieldReport, type Report, type YieldInput } from "../src/core/working";
import { absorbed, emitted, relativeYield, STANDARDS } from "../src/core/yield";
import { example, exampleYield } from "../src/example";
import { wrongSums } from "./sums";

const FWHM = 2 * Math.sqrt(Math.log(2)); // of exp(-u²)
const trace = (kind: Kind, f: (nm: number) => number, from = 400, to = 800, step = 1): Spectrum => {
  const x = Float64Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
  return { name: "s", source: "s", kind, x, y: x.map(f), xUnit: "nm", yUnit: "", warnings: [] };
};
const gauss = (x: number, at: number, w: number) => Math.exp(-(((x - at) / w) ** 2));
/** The same "random" numbers every run. */
const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const normal = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

describe("fitting", () => {
  it("recovers a cubic and a line", () => {
    const x = [-1, -0.5, 0, 0.3, 0.8, 1];
    const c = polyfit(x, x.map((v) => 1 - 2 * v + 3 * v ** 2 + 0.5 * v ** 3), 3)!;
    [1, -2, 3, 0.5].forEach((v, i) => expect(c[i]).toBeCloseTo(v, 10));
    expect(polyfit([1, 1, 1], [1, 2, 3], 1)).toBeNull();
    const p = { x: Float64Array.of(1, 2, 3, 4, 9), y: Float64Array.of(1, 3, 5, 7, 0) };
    expect(lineFit(p, 1, 4)).toMatchObject({ slope: 2, intercept: -1, root: 0.5, points: 4 });
  });
  it("fits a slope through the origin with its error", () => {
    // by hand: slope = 28.3 / 14, residuals 0.021429, -0.057143, 0.035714 (sum of squares 0.005)
    const s = throughOrigin([1, 2, 3], [2, 4.1, 6.0333333333333]);
    expect(s.slope).toBeCloseTo(28.3 / 14, 9);
    expect(s.error).toBeCloseTo(Math.sqrt([2, 4.1, 6.0333333333333].reduce((t, y, i) => t + (y - (28.3 / 14) * (i + 1)) ** 2, 0) / 2 / 14), 9);
    expect(throughOrigin([2], [6])).toEqual({ slope: 3 });
  });
  it("measures noise and ignores slow changes", () => {
    const r = random(1);
    const y = Array.from({ length: 4000 }, (_, i) => 50 * Math.sin(i / 400) + 0.2 * normal(r));
    expect(noise(y)).toBeGreaterThan(0.18);
    expect(noise(y)).toBeLessThan(0.22);
  });
});

describe("peaks", () => {
  it("puts a band at its own top when a neighbour is almost as high", () => {
    // the dip between them is only a tenth of their height deep, so both are above 80% of it
    const f = (nm: number) => gauss(nm, 500, 23) + 0.95 * gauss(nm, 541, 23) + 0.2 * gauss(nm, 400, 60);
    const fine = Array.from({ length: 4001 }, (_, i) => 480 + i / 50);
    const best = (from: number, to: number) => fine.filter((v) => v >= from && v <= to).reduce((a, b) => (f(b) > f(a) ? b : a));
    const r = random(5);
    const s = trace("absorption", (nm) => f(nm) + 0.0005 * normal(r));
    const found = findFeatures(s).filter((q) => q.type === "peak").map((q) => measurePeak(s, q.at)!);
    expect(found).toHaveLength(2);
    expect(Math.abs(found[0].x - best(480, 520))).toBeLessThan(0.5);
    expect(Math.abs(found[1].x - best(521, 560))).toBeLessThan(0.5);
    found.forEach((p) => expect(p.height).toBeCloseTo(f(p.x), 2));
  });

  it("finds the top between readings, and the width", () => {
    for (const step of [0.5, 1, 2]) {
      const s = trace("emission", (nm) => 5000 * gauss(nm, 587.3, 18), 500, 700, step);
      expect(findFeatures(s)).toHaveLength(1);
      const p = measurePeak(s, findFeatures(s)[0].at)!;
      expect(Math.abs(p.x - 587.3)).toBeLessThan(0.05);
      expect(p.fwhm! / (18 * FWHM)).toBeCloseTo(1, 2);
      expect(p.height / 5000).toBeCloseTo(1, 2);
    }
  });

  it("isn't pulled sideways by a lopsided band", () => {
    // log-normal: peak at 600, half height at 600 ± known factors
    const [b, w] = [0.25, 40];
    const f = (nm: number) => (1 + (2 * b * (nm - 600)) / w > 0 ? Math.exp(-Math.LN2 * (Math.log(1 + (2 * b * (nm - 600)) / w) / b) ** 2) : 0);
    const p = measurePeak(trace("emission", f, 450, 850), 600)!;
    expect(Math.abs(p.x - 600)).toBeLessThan(0.15);
    expect(p.low!).toBeCloseTo(600 + (w * (Math.exp(-b) - 1)) / (2 * b), 0);
    expect(p.high!).toBeCloseTo(600 + (w * (Math.exp(b) - 1)) / (2 * b), 0);
  });

  it("stays steady with 2% noise", () => {
    const off: number[] = [];
    const wide: number[] = [];
    const claimed: number[] = [];
    for (let seed = 1; seed <= 40; seed++) {
      const r = random(seed);
      const s = trace("emission", (nm) => gauss(nm, 600, 20) + 0.02 * normal(r), 500, 700);
      const found = findFeatures(s);
      expect(found.length).toBe(1);
      const p = measurePeak(s, found[0].at)!;
      off.push(p.x - 600);
      claimed.push(p.error);
      wide.push(p.fwhm! - 20 * FWHM);
    }
    const mean = (v: number[]) => v.reduce((a, c) => a + c, 0) / v.length;
    expect(Math.abs(mean(off))).toBeLessThan(0.15);
    expect(Math.max(...off.map(Math.abs))).toBeLessThan(1);
    // the stated error is about the real one
    const spread = Math.sqrt(mean(off.map((v) => v * v)));
    expect(mean(claimed) / spread).toBeGreaterThan(0.6);
    expect(mean(claimed) / spread).toBeLessThan(1.6);
    expect(Math.abs(mean(wide))).toBeLessThan(0.3);
    expect(Math.max(...wide.map(Math.abs))).toBeLessThan(1.6);
  });

  it("measures an emission band on an energy axis after rescaling", () => {
    // Gaussian per eV, recorded per nm
    const s = trace("emission", (nm) => gauss(HC_EV_NM / nm, 2, 0.06) / nm ** 2, 500, 780);
    const e = measurePeak(toUnit(s, "eV"), 2)!;
    expect(e.x).toBeCloseTo(2, 4);
    expect(e.fwhm! / (0.06 * FWHM)).toBeCloseTo(1, 2);
    // as recorded, the peak lies at a shorter wavelength than hc/E
    expect(measurePeak(s, 620)!.x).toBeCloseTo(HC_EV_NM / 2 - 0.56, 0.5);
  });

  it("gives only the clear side of a band on an edge", () => {
    const s = trace("absorption", (nm) => 0.3 * gauss(nm, 560, 20) + 1.2 / (1 + Math.exp((nm - 510) / 12)));
    const [f] = findFeatures(s).filter((q) => q.type === "peak");
    const p = measurePeak(s, f.at)!;
    // the edge underneath pulls the maximum of the sum from 560 to 558.9
    expect(Math.abs(p.x - 558.9)).toBeLessThan(0.15);
    expect(p.low).toBeUndefined();
    expect(p.fwhm).toBeUndefined();
    expect(p.high!).toBeCloseTo(560 + (20 * FWHM) / 2, 0);
  });

  it("finds a shoulder that never becomes a maximum", () => {
    const edge = (nm: number) => 0.06 * gauss(HC_EV_NM / nm, 2.2, 0.09) + Math.max(0, HC_EV_NM / nm - 2.05) ** 1.5;
    const found = findFeatures(trace("absorption", edge, 350, 750));
    expect(found.filter((q) => q.type === "peak")).toHaveLength(0);
    expect(found.map((q) => q.type)).toEqual(["shoulder"]);
    expect(HC_EV_NM / found[0].at).toBeCloseTo(2.2, 1);
    // a plain edge has none, with or without noise
    const r = random(3);
    expect(findFeatures(trace("absorption", (nm) => Math.max(0, HC_EV_NM / nm - 2.05) ** 2 + 0.001 * normal(r), 350, 750))).toEqual([]);
  });

  it("takes a CD band of either sign, and nothing from flat noise", () => {
    const s = trace("cd", (nm) => 5 * gauss(nm, 500, 15) - 8 * gauss(nm, 600, 15));
    expect(findFeatures(s).map((f) => [f.type, f.at])).toEqual([["peak", 500], ["trough", 600]]);
    const low = peakReport(s, findFeatures(s)[1], false)!;
    expect(low.steps[0]).toMatch(/^Lowest point: a smooth curve through the \d+ readings around the bottom puts it at 600\.0 nm\./);
    expect(low.written.method[0].text).toContain("fitted to the readings around each extremum");
    const p = measurePeak(s, 600, -1)!;
    expect(p.height).toBeCloseTo(-8, 1);
    expect(p.fwhm! / (15 * FWHM)).toBeCloseTo(1, 2);
    for (let seed = 1; seed <= 20; seed++) {
      const r = random(seed);
      expect(findFeatures(trace("emission", () => 100 + normal(r)))).toEqual([]);
    }
  });

  it("takes off a flat background and notices saturation", () => {
    const s = trace("emission", (nm) => 900 + 3000 * gauss(nm, 600, 20));
    expect(flatBackground(s)).toBeCloseTo(900, 3);
    expect(measurePeak(s, 600, 1, 900)!.fwhm! / (20 * FWHM)).toBeCloseTo(1, 2);
    expect(measurePeak(s, 600)!.fwhm!).toBeGreaterThan(20 * FWHM * 1.1);
    expect(flatTop(s)).toBeUndefined();
    expect(flatTop(trace("emission", (nm) => Math.min(999, 1500 * gauss(nm, 600, 20))))).toEqual([588, 612]);
  });
});

describe("impossible absorbances", () => {
  const band = (nm: number) => 0.3 * gauss(nm, 560, 20) + 0.4 * gauss(nm, 400, 60);
  it("are ignored below the solvent's cutoff", () => {
    const s = trace("absorption", (nm) => (nm < 268 ? 10 : nm < 290 ? -4 : band(nm)), 250, 800);
    expect(usable(s).from).toBe(293);
    expect(findFeatures(s).filter((f) => f.type === "peak").map((f) => f.at)).toEqual([400, 560]);
    const e = toUnit(s, "eV");
    expect(usable({ ...s, ...e, xUnit: "eV" }).from).toBeCloseTo(293, 9);
  });
  it("doesn't cut into a steep edge, a strong sample or an emission trace", () => {
    for (const s of [trace("absorption", band), trace("absorption", (nm) => 3 / (1 + Math.exp((nm - 500) / 4))), trace("emission", (nm) => (nm < 450 ? 50 : 5000))]) expect(usable(s).from).toBeUndefined();
    // narrow bands that rise by more than 0.1 from one reading to the next, as nanoplatelets and lanthanides have them
    for (const width of [2.5, 4, 6, 12]) for (const height of [0.9, 1.4, 2.2]) expect(usable(trace("absorption", (nm) => height * gauss(nm, 512, width))).from, `${height} high, width ${width}`).toBeUndefined();
    // the same rise without a way down is still a wall
    expect(usable(trace("absorption", (nm) => (nm < 512 ? 2.2 + 0.4 * Math.sin(nm * 7) : 2.2 * gauss(nm, 512, 4)))).from).toBeDefined();
  });
  it("don't set the scale of the figure, but a strong band does where light comes through again below it", () => {
    const wall = trace("absorption", (nm) => (nm < 284 ? 10 : band(nm)), 200, 800);
    expect(darkIn(wall)).toEqual({ from: usable(wall).from, holes: [] });
    const r = random(3);
    expect(Math.abs(darkIn(trace("absorption", (nm) => (nm < 284 ? 0.4 + 0.4 * normal(r) : band(nm)), 200, 800)).from! - 287)).toBeLessThan(2);
    // a narrow band of too strong a sample, which the tools take for a wall
    const dye = (nm: number) => 3.2 * gauss(nm, 530, 5) + 0.6 * gauss(nm, 370, 22) + 0.03;
    expect(usable(trace("absorption", dye, 250, 800)).from).toBeGreaterThan(530);
    expect(darkIn(trace("absorption", dye, 250, 800)).from).toBeUndefined();
    const both = trace("absorption", (nm) => (nm < 240 ? 10 : dye(nm)), 200, 800);
    expect(darkIn(both)).toEqual({ from: 243, holes: [] });
    expect(darkIn({ ...both, ...toUnit(both, "eV"), xUnit: "eV" }).from).toBeCloseTo(243, 9);
    expect(darkIn(trace("absorption", band))).toEqual({ holes: [] });
    expect(darkIn({ ...wall, kind: "emission" })).toEqual({ holes: [] });
    expect([darkness([wall, both]), darkness([wall]), darkness([trace("absorption", band)])]).toEqual(["below 243 to 287 nm", "below 287 nm", ""]);
    // a map leaves them out, in every unit, and gets the same arrays each time it asks
    const rest = lit(wall);
    expect([rest.x[0], rest.y.length, Math.max(...rest.y) < 1]).toEqual([darkIn(wall).from, wall.y.length - 87, true]);
    expect(lit(wall).y).toBe(rest.y);
    const turned = { ...both, ...toUnit(both, "eV"), xUnit: "eV" as const };
    expect(lit(turned).x.length).toBe(lit(both).x.length);
    expect(1239.84198 / lit(turned).x[lit(turned).x.length - 1]).toBeCloseTo(243, 3);
    expect(lit(trace("emission", band)).y.length).toBe(trace("emission", band).y.length);
  });
  it("passes over a tiny bump in the red tail", () => {
    const s = trace("absorption", (nm) => band(nm) + 0.012 * gauss(nm, 690, 6));
    const rows = peakRows(s, false);
    expect(rows.map((r) => Math.round(r.own.x))).toContain(690);
    expect(mainFeature(s, rows)!.own.x).toBeCloseTo(560, 0);
  });
});

describe("Tauc plots", () => {
  const direct = (nm: number) => Math.sqrt(Math.max(0, HC_EV_NM / nm - 2.42)) / (HC_EV_NM / nm);
  const indirect = (nm: number) => Math.max(0, HC_EV_NM / nm - 2.42) ** 2 / (HC_EV_NM / nm);

  it("recovers a known gap from ideal edges", () => {
    for (const [f, t] of [[direct, "direct"], [indirect, "indirect"]] as const) {
      const p = tauc(trace("absorption", f, 350, 700), t);
      const range = suggestRange(p)!;
      const edge = fitEdge(p, range, false)!;
      expect(edge.gap).toBeCloseTo(2.42, 2);
      expect(edge.spread[1] - edge.spread[0]).toBeLessThan(0.02);
    }
  });

  it("gets the same gap from transmittance and reflectance, in percent or not", () => {
    const kubelka = (f: number) => 1 + f - Math.sqrt(f * f + 2 * f);
    const all: Spectrum[] = [
      trace("transmittance", (nm) => 10 ** -direct(nm), 350, 700),
      { ...trace("transmittance", (nm) => 100 * 10 ** -direct(nm), 350, 700), yUnit: "%T" },
      trace("reflectance", (nm) => kubelka(direct(nm)), 350, 700),
      trace("reflectance", (nm) => 100 * kubelka(direct(nm)), 350, 700),
    ];
    for (const s of all) expect(fitEdge(tauc(s, "direct"), [2.6, 3], false)!.gap).toBeCloseTo(2.42, 4);
  });

  it("allows for signal below the edge", () => {
    // a direct edge on a flat scattering background: (αhν)² of the sum
    const p = tauc(trace("absorption", (nm) => direct(nm), 350, 800), "direct");
    const lifted = { x: p.x, y: p.y.map((v) => v + 0.1) };
    expect(fitEdge(lifted, [2.6, 3], false)!.gap).toBeCloseTo(2.32, 3);
    const edge = fitEdge(lifted, [2.6, 3], true)!;
    expect(edge.gap).toBeCloseTo(2.42, 3);
    expect(edge.base!.range[1]).toBeLessThan(2.42);
  });

  it("doesn't turn negative absorbance into signal", () => {
    expect(tauc(trace("absorption", () => -0.1), "direct").y.every((v) => v < 0)).toBe(true);
    expect(tauc(trace("absorption", () => -0.1), "indirect").y.every((v) => v === 0)).toBe(true);
  });
});

describe("quantum yield", () => {
  const cuvette = (name: string, phi: number, a: number, n: number) => ({ name, absorbance: a, area: (1e6 * phi * absorbed(a)) / n ** 2 });

  it("recovers a known yield at any absorbance", () => {
    for (const [a, b] of [[0.05, 0.05], [0.33, 0.034]]) {
      const y = relativeYield([cuvette("s", 0.62, a, 1.4969)], [cuvette("r", 0.95, b, 1.3614)], 1.4969, 1.3614, 0.95);
      expect(y.phi).toBeCloseTo(0.62, 10);
      expect(y.error).toBeUndefined();
    }
  });

  it("matches the textbook ratio when absorbances are equal, and shows the gap when not", () => {
    const equal = relativeYield([{ name: "s", absorbance: 0.05, area: 300 }], [{ name: "r", absorbance: 0.05, area: 600 }], 1.5, 1.2, 0.8);
    expect(equal.phi).toBeCloseTo(0.8 * 0.5 * (1.5 / 1.2) ** 2, 12);
    expect(equal.withAbsorbance).toBeCloseTo(equal.phi, 12);
    const apart = relativeYield([cuvette("s", 0.62, 0.33, 1.4)], [cuvette("r", 0.95, 0.034, 1.4)], 1.4, 1.4, 0.95);
    expect(apart.withAbsorbance).toBeLessThan(0.5);
  });

  it("uses the slope through several dilutions", () => {
    const s = [0.02, 0.05, 0.09].map((a) => cuvette("s", 0.4, a, 1.4));
    const r = [0.03, 0.06].map((a) => cuvette("r", 0.95, a, 1.4));
    expect(relativeYield(s, r, 1.4, 1.4, 0.95)).toMatchObject({ phi: expect.closeTo(0.4, 10), error: expect.closeTo(0, 10) });
    s[2].area *= 1.1;
    expect(relativeYield(s, r, 1.4, 1.4, 0.95).error).toBeGreaterThan(0.005);
  });

  it("integrates photons whatever axis the file used", () => {
    const s = trace("emission", (nm) => 1000 * gauss(nm, 600, 20), 480, 720, 0.5);
    const whole = 1000 * 20 * Math.sqrt(Math.PI);
    expect(emitted(s, undefined, false).area / whole).toBeCloseTo(1, 6);
    const e = toUnit(s, "eV");
    expect(emitted({ ...s, ...e, xUnit: "eV" }, undefined, false).area / whole).toBeCloseTo(1, 4);
    const sloping = { ...s, y: s.y.map((v, i) => v + 50 + 0.2 * i) };
    expect(emitted(sloping, undefined, true).area / whole).toBeCloseTo(1, 2);
    expect(emitted(s, [600, 900], false)).toMatchObject({ area: expect.closeTo(whole / 2, 0), range: [600, 720], cut: expect.closeTo(1, 1) });
  });
});

describe("the working", () => {
  const text = (r: Report | null) => (r ? plainReport("t", r) : "");
  const cuvettes = () => {
    const [a, e, ar, er] = exampleYield();
    const at = (s: Spectrum) => valueAt(s, 480);
    return { sample: [{ emission: e, absorbance: at(a) }], reference: [{ emission: er, absorbance: at(ar) }], excitation: 480, background: false, n: 1.4969, nRef: 1.3614, phiRef: 0.95, standard: STANDARDS[0] };
  };

  it("adds up for a reader who checks it", () => {
    const [abs, em] = example();
    const reports = [
      ...[abs, em].flatMap((s) => peakRows(s, false).map((r) => peakReport(s, r.feature, false))),
      stokesReport(abs, mainFeature(abs, peakRows(abs, false))!.feature, em, peakRows(em, false)[0].feature),
      taucReport(abs, "direct", suggestFit(abs, "direct")!, false),
      yieldReport(cuvettes()),
    ];
    const sums = reports.map((r) => wrongSums(text(r)));
    expect(sums.flatMap((v) => v.wrong)).toEqual([]);
    expect(sums.map((v) => v.checked)).toEqual([1, 1, 3, 4, 4, 1, 5]);
    expect(wrongSums("E = 1239.84 / 562.6 = 2.202 eV").wrong).toHaveLength(1);
  });

  it("gives the yield built into the simulated data, without complaints", () => {
    const r = yieldReport(cuvettes());
    expect(r.results[0].value).toBe("62%");
    expect(r.cautions).toEqual([]);
  });

  it("counts the error of the reference in that of the yield", () => {
    const o = cuvettes();
    // half and twice as much dye, with areas that are 2% off the line
    const more = (c: (typeof o.sample)[0]) => [c, ...[[0.5, 1.02], [0.75, 0.98]].map(([k, off]) => ({ absorbance: Number((-Math.log10(1 - k * (1 - 10 ** -c.absorbance))).toFixed(3)), emission: { ...c.emission, y: c.emission.y.map((v) => v * k * off) } }))];
    const one = yieldReport(o);
    expect(one.results[0].note).toBe("against Rhodamine 6G in ethanol, whose own error makes this at least \u00b11.0 percentage points");
    const series = { ...o, sample: more(o.sample[0]), reference: more(o.reference[0]) };
    const [known, typed] = [yieldReport(series), yieldReport({ ...series, standard: undefined })];
    const size = (r: Report) => Number(/^\u00b1([\d.]+) percentage points from the scatter/.exec(r.results[0].note!)![1]);
    expect(size(known)).toBeGreaterThan(size(typed));
    expect(size(known)).toBeCloseTo(Math.hypot(size(typed), (62 * 0.015) / 0.95), 0);
    expect(known.results[0].note).toContain("and the error of the reference");
    expect(typed.results[0].note).toContain("The error of the reference is not in it");
    expect(known.written.method.map((m) => m.text).join(" ")).toContain("together with that of the reference (\u00b10.015)");
    expect(wrongSums(text(known)).wrong).toEqual([]);
  });

  it("warns about what makes a yield doubtful", () => {
    const o = cuvettes();
    const said = (change: Partial<YieldInput>) => yieldReport({ ...o, ...change }).cautions.join(" ");
    expect(said({ sample: [{ ...o.sample[0], absorbance: 0.33 }] })).toContain("below about 0.1");
    expect(said({ sample: [{ ...o.sample[0], absorbance: 0.004 }] })).toContain("by 25%");
    expect(said({ excitation: 530 })).toMatch(/scattered light.*470 to 510 nm/);
    expect(said({ range: [495, 590] })).toContain("where the range ends");
    expect(said({ phiRef: 3, standard: undefined })).toContain("above 100%");
    expect(yieldReport({ ...o, sample: [{ ...o.sample[0], absorbance: 0.33 }] }).steps.join(" ")).toContain("common shortcut");
  });

  it("never writes a number that isn't one", () => {
    const odd = [
      trace("absorption", () => 0), trace("absorption", () => 10), trace("absorption", () => -5), trace("emission", () => 5), trace("emission", (nm) => nm), trace("reflectance", () => 0),
      trace("transmittance", () => 1), trace("cd", (nm) => gauss(nm, 600, 9) - 1), trace("absorption", (nm) => gauss(nm, 600, 1)), trace("emission", (nm) => gauss(nm, 401, 9)), trace("absorption", (nm) => nm, 400, 403), trace("other", (nm) => gauss(nm, 600, 30)),
    ];
    for (const s of odd) {
      for (const background of [false, true]) for (const r of peakRows(s, background)) expect(text(peakReport(s, r.feature, background))).not.toMatch(/NaN|Infinity|undefined/);
      for (const t of ["direct", "indirect"] as const) {
        const range = canTauc(s) ? suggestFit(s, t) : null;
        for (const base of [false, true]) if (range) expect(text(taucReport(s, t, range, base))).not.toMatch(/NaN|Infinity|undefined/);
      }
    }
  });

  it("gives no band gap for a line that isn't on an edge", () => {
    // a strong band, with a slow rise beyond it
    const over = trace("absorption", (nm) => {
      const e = HC_EV_NM / nm;
      return Math.sqrt(Math.max(0, e < 2.4 ? 3 * (e - 1.2) : 3.6 + 0.8 * (e - 2.4))) / e;
    }, 300, 1000);
    for (const base of [false, true]) {
      const r = taucReport(over, "direct", [2.5, 3.2], base)!;
      expect(r.results[0].value).toBe("\u2014");
      expect(r.results).toHaveLength(1);
      expect(r.cautions.join()).toContain("below 0 eV");
      expect(r.written.result).toContain("no band gap could be determined");
    }
    // a line that leaves the trace before it meets zero
    const cut = trace("absorption", (nm) => Math.sqrt(Math.max(0, HC_EV_NM / nm - 1.6)) / (HC_EV_NM / nm), 300, 600);
    expect(taucReport(cut, "direct", [2.2, 2.6], false)!.cautions.join()).toContain("the trace only begins at 2.07 eV");
    // a band under the edge is no baseline
    const dye = trace("absorption", (nm) => Math.exp(-0.5 * ((HC_EV_NM / nm - 2.2) / 0.08) ** 2) + 0.05 * Math.sqrt(Math.max(0, HC_EV_NM / nm - 2.5)), 300, 1100);
    const r = taucReport(dye, "direct", [2.7, 3.3], true)!;
    expect(r.cautions.join()).toContain("it is no baseline");
    expect(parseFloat(r.results[0].value)).toBeGreaterThan(2.4);
  });
  it("says when a Tauc line has been fitted above the first band", () => {
    const [abs] = example();
    expect(taucReport(abs, "direct", suggestFit(abs, "direct")!, false)!.cautions.join(" ")).not.toContain("above the first band");
    expect(taucReport(abs, "direct", [2.36, 2.41], false)!.cautions.join(" ")).toContain("above the first band of this trace, at 562.7 nm");
  });

  it("writes superscripts so that they survive as plain text", () => {
    expect(text(yieldReport(cuvettes()))).toContain("f = 1 \u2212 10^\u2212A");
  });
});
