import { describe, expect, it } from "vitest";
import { darkness, lit, litParts } from "../src/core/dark";
import { CURVES, placesIn } from "../src/core/dots";
import { type FigureOptions, renderFigure } from "../src/core/figure";
import { readable } from "../src/core/ownreadings";
import { darkIn, stepsIn, toUnit, usable, valueAt } from "../src/core/process";
import type { Kind, Spectrum } from "../src/core/types";
import { impossible, mainFeature, peakReport, peakRows, suggestFit, taucReport } from "../src/core/working";

/* What a spectrophotometer adds in the near infrared: patches where the solvent takes all the light, and steps where it changes its detector. */

const normal = (seed: number) => {
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
};
const gauss = (nm: number, at: number, width: number, high = 1) => high * Math.exp(-4 * Math.LN2 * ((nm - at) / width) ** 2);
const recorded = (f: (nm: number, noise: () => number) => number, seed = 1, [from, to] = [400, 1800], noise = 0.0005, kind: Kind = "absorption"): Spectrum => {
  const n = normal(seed);
  const x = Float64Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return { name: "s", source: "s", kind, x, y: x.map((nm) => f(nm, n) + noise * n()), xUnit: "nm", yUnit: "", warnings: [] };
};
const inEnergy = (s: Spectrum): Spectrum => ({ ...s, ...toUnit(s, "eV"), xUnit: "eV" });
const seeds = [101, 138, 175, 212, 249, 286];
const main = (s: Spectrum) => mainFeature(s, peakRows(s, false));
const places = (s: Spectrum) => peakRows(s, false).map((r) => r.own.x);
/** Where a curve without noise is highest within 20 nm of a place. */
const top = (f: (nm: number) => number, near: number) => Array.from({ length: 401 }, (_, i) => near - 20 + i / 10).reduce((a, b) => (f(b) > f(a) ? b : a));

/** Lead sulfide dots: one band in the near infrared, and a rise towards the blue. */
const sulfide = (nm: number) => 0.4 * Math.exp((700 - nm) / 180) + gauss(nm, 954, 120, 0.35) + 0.02;
/** Cadmium selenide dots: a band beside the next one. */
const selenide = (nm: number) => gauss(nm, 579, 36, 0.35) + 0.5 / (1 + Math.exp((nm - 535) / 14)) + 0.01;

describe("a patch in the near infrared where the solvent takes all the light", () => {
  /** The band of the solvent rises on both sides of the patch, and in it there is only noise. */
  const dark = (f: (nm: number) => number, a = 1700, b = 1770, rise = 0.5) => (nm: number, n: () => number) => (nm >= a && nm <= b ? 0.6 * n() ** 2 - 0.1 : f(nm) + gauss(nm, (a + b) / 2, 1.3 * (b - a), rise));

  it("is left out alone, and said", () => {
    for (const seed of seeds) for (const s of [recorded(dark(sulfide), seed), inEnergy(recorded(dark(sulfide), seed))]) {
      const { from, holes } = usable(s);
      expect(from).toBeUndefined();
      expect(holes).toHaveLength(1);
      expect(holes[0][0]).toBeGreaterThan(1685);
      expect(holes[0][0]).toBeLessThan(1712);
      expect(holes[0][1]).toBeGreaterThan(1758);
      expect(holes[0][1]).toBeLessThan(1785);
      expect(Math.abs(main(s)!.own.x - top(sulfide, 954))).toBeLessThan(1);
      expect(places(s).filter((x) => x > 1000)).toEqual([]);
      const r = peakReport(s, main(s)!.feature, false)!;
      expect(r.cautions[0]).toMatch(/^Readings from 1[67]\d\d to 17\d\d nm are left out\. .* No band is listed within 30 nm of the gap/);
      // the patch lies on the side that comes down
      expect(r.steps.join()).not.toMatch(/the part that was left out/);
      expect(readable(s as never, "nm").before.join()).toMatch(/Readings from 1[67]\d\d to 17\d\d nm were left out/);
    }
  });

  it("can lie at the end, and more than one can be there", () => {
    const s = recorded((nm, n) => dark((v) => dark(sulfide, 1720, 1800)(v, n), 1400, 1450)(nm, n), 3);
    expect(usable(s).holes).toHaveLength(2);
    expect(Math.abs(main(s)!.own.x - top(sulfide, 954))).toBeLessThan(1);
    expect(impossible(s)[0]).toMatch(/^Readings from 17\d\d to 1800 nm and from 13\d\d to 14\d\d nm are left out/);
  });

  it("takes the noisy readings on both sides of it along, and no others", () => {
    // also if the zero of the instrument is a little too low
    for (const zero of [0, -0.04]) for (const seed of seeds) {
      const { holes } = usable(recorded((nm, n) => zero + dark(sulfide, 1700, 1770, zero ? 0 : 0.5)(nm, n) + (Math.abs(nm - 1735) < 60 ? 0.04 * n() : 0), seed, [400, 1900]));
      expect(holes).toHaveLength(1);
      expect(holes[0][0]).toBeGreaterThan(1665);
      expect(holes[0][0]).toBeLessThan(1685);
      expect(holes[0][1]).toBeGreaterThan(1785);
      expect(holes[0][1]).toBeLessThan(1800);
    }
  });

  it("isn't a step, also where the two sides of it stand at different heights", () => {
    const s = recorded(dark((nm) => sulfide(nm) + (nm > 1735 ? 0.06 : 0), 1700, 1770, 0));
    expect(usable(s).holes).toHaveLength(1);
    expect(stepsIn(usable(s).trace)).toEqual([]);
    expect(impossible(s)).toHaveLength(1);
  });

  it("gives no width where half of the height lies in it", () => {
    const s = recorded(dark((nm) => gauss(nm, 1610, 200, 0.5) + 0.01, 1700, 1770, 0));
    const r = peakReport(s, main(s)!.feature, false)!;
    expect(r.results.map((q) => q.name)).toEqual(["Peak"]);
    expect(r.steps.join()).toMatch(/or the part that was left out, so no width is given/);
  });

  it("doesn't set the scale of the figure, and is named", () => {
    // such an instrument writes 10 where nothing arrives
    const wall = (a: number, b: number) => recorded((nm, n) => (nm >= a && nm <= b ? 10 : dark(sulfide)(nm, n)), 5, [250, 1800]);
    const [one, both] = [wall(1705, 1765), wall(250, 280)];
    const options: FigureOptions = { widthCm: 8, heightCm: 6, fontPt: 8, linePt: 1, xLabel: "Wavelength (nm)", yLabel: "Absorbance", xUnit: "nm", xReverse: false, yLog: false, legend: "none", strip: false, background: true };
    const top = (s: Spectrum) => renderFigure([{ label: "a", color: "#000", dash: "", x: s.x, y: s.y, counts: litParts(darkIn(s)) }], options).geometry.yRange[1];
    for (const s of [one, inEnergy(one)]) {
      const { from, holes } = darkIn(s);
      expect(from).toBeUndefined();
      expect(holes).toEqual(usable(s).holes);
      expect(darkness([s])).toMatch(/^from 1(69|70)\d to 17[67]\d nm$/);
      // a map shows a blank patch there, not a line across it
      const rest = lit(s);
      expect(rest.x.length).toBe(s.x.length);
      expect(rest.y.filter(Number.isNaN).length).toBeGreaterThan(60);
      expect(Math.max(...rest.y.filter(Number.isFinite))).toBeLessThan(6);
      expect(lit(s).y).toBe(rest.y);
    }
    expect(top(one)).toBeCloseTo(1.06 * Math.max(...one.y.filter((v) => v < 9)), 1);
    // with the end of the light in the ultraviolet as well, both are said
    expect(darkIn(both).from).toBeGreaterThan(279);
    expect(darkIn(both).holes).toHaveLength(1);
    expect(darkness([both])).toMatch(/^from 1(69|70)\d to 17[67]\d nm and below 28\d nm$/);
    expect(top(both)).toBeLessThan(6);
    // the first and the last reading of a hole aren't lit
    expect(litParts({ from: 300, holes: [[1700, 1770], [1400, 1450]] }).map((p) => p.map((v) => Math.round(v * 1e3) / 1e3))).toEqual([[300, 1400], [1450, 1700], [1770, Infinity]]);
    expect(litParts({ holes: [[1700, 1770]] })[0][1]).toBeLessThan(1700);
    expect(litParts({ holes: [] })).toEqual([[0, Infinity]]);
  });

  it("isn't told from the end of the light below 700 nm, or where the light doesn't come back", () => {
    // too strong at 560 nm: from there on the detector sees nothing, and that reads as an even -0.05
    const strong = recorded((nm) => (nm < 560 ? -0.05 : 3.2 * Math.exp((560 - nm) / 30)), 1, [400, 1000]);
    expect(usable(strong)).toMatchObject({ holes: [] });
    expect(usable(strong).from).toBeGreaterThan(560);
    expect(impossible(strong)[0]).toMatch(/type their range at \u201cKeep only\u201d/);
    // beyond 700 nm it can also read as an even 2.2, where stray light is all that arrives, or stay noisy
    for (const blocked of [() => -0.05, () => 2.2, (n: () => number) => 3 + n()]) {
      const never = recorded((nm, n) => (nm < 900 ? blocked(n) : 0.02 + 2.2 * Math.exp(900 - nm)), 1, [400, 1300]);
      expect(usable(never)).toMatchObject({ holes: [] });
      expect(usable(never).from).toBeGreaterThan(899);
    }
    // in the ultraviolet it is usual, and there is nothing to use
    const solvent = recorded((nm) => (nm < 290 ? -4 : gauss(nm, 400, 60, 0.4)), 1, [250, 700]);
    expect(impossible(solvent)[0]).not.toMatch(/Keep only/);
  });
});

/** What the page says of a step: how much, and at how many nm. */
const said = (s: Spectrum) => /^The trace jumps by ([\d.]+) at (\d+) nm, from one reading to the next\./.exec(impossible(s)[0])!.slice(1).map(Number);

describe("a step where the instrument changes its detector or lamp", () => {
  const step = (f: (nm: number) => number, at: number, by: number) => (nm: number) => f(nm) + (nm < at ? by : 0);

  it("leaves nothing out, isn't a band, and is said", () => {
    for (const seed of seeds) for (const by of [0.12, -0.12, 0.02]) for (const s of [recorded(step(selenide, 860, by), seed, [400, 1100]), inEnergy(recorded(step(selenide, 860, by), seed, [400, 1100]))]) {
      expect(usable(s)).toEqual({ trace: s, holes: [] });
      expect(stepsIn(s).map((q) => [q.at, Math.sign(q.by)])).toEqual([[expect.closeTo(859.5, 0), s.xUnit === "nm" ? -Math.sign(by) : Math.sign(by)]]);
      expect(Math.abs(main(s)!.own.x - top(selenide, 579))).toBeLessThan(1);
      expect(places(s).filter((x) => x > 600)).toEqual([]);
      expect(said(s)).toEqual([expect.closeTo(Math.abs(by), 2), expect.closeTo(860, -1)]);
      expect(peakReport(s, main(s)!.feature, false)!.cautions).toContain(impossible(s)[0]);
    }
  });

  it("isn't a top in transmittance, nor a shoulder beside the change of the lamp", () => {
    for (const seed of seeds) {
      // a film on glass, whose readings also drift towards the change
      const film = recorded((nm) => 91 + 2 * Math.cos((nm - 700) / 90) + (nm < 860 ? 6 * Math.exp((nm - 860) / 90) : 0), seed, [400, 1100], 0.04, "transmittance");
      expect(places(film).filter((x) => Math.abs(x - 860) < 30)).toEqual([]);
      expect(said(film)).toEqual([expect.closeTo(6, 0), expect.closeTo(860, -1)]);
      const edge = (nm: number) => 0.8 * Math.exp((400 - nm) / 60) + gauss(nm, 540, 40, 0.1);
      const lamp = recorded(step(edge, 372, 0.03), seed, [300, 700]);
      expect(places(lamp).filter((x) => Math.abs(x - 372) < 9)).toEqual([]);
      expect(Math.abs(main(lamp)!.own.x - top(edge, 540))).toBeLessThan(1.5);
      // on one side everything is too high, so the slope changes there too
      const factor = recorded((nm) => edge(nm) * (nm < 372 ? 0.8 : 1), seed, [300, 700]);
      expect(places(factor).filter((x) => Math.abs(x - 372) < 9)).toEqual([]);
    }
  });

  it("keeps heights as they were recorded, on either side of it", () => {
    const f = step((nm) => gauss(nm, 579, 36, 0.35) + gauss(nm, 1000, 60, 0.2), 860, 0.1);
    const rows = peakRows(recorded(f, 5, [400, 1200], 0.0002), false);
    expect(rows.map((r) => [Math.round(r.own.x), r.height])).toEqual([[579, expect.closeTo(0.45, 2)], [1000, expect.closeTo(0.2, 2)]]);
  });

  it("can lie within a band, which is then joined to be measured", () => {
    for (const at of [860, 885]) {
      const s = recorded(step((nm) => gauss(nm, 870, 90, 0.5), at, -0.04), 9, [600, 1200]);
      // one side of it stands too low, which is taken off with the background
      const r = mainFeature(s, peakRows(s, true))!;
      expect(Math.abs(r.own.x - 870)).toBeLessThan(1);
      expect(Math.abs(r.own.fwhm! - 90)).toBeLessThan(1.5);
      expect(peakReport(s, r.feature, false)!.steps.join()).toMatch(/The trace jumps within this band/);
    }
  });

  it("doesn't pass for the edge of a band gap, nor bend its baseline", () => {
    // the part that is too high is the one below the edge
    const [plain, stepped] = [selenide, (nm: number) => selenide(nm) + (nm > 640 ? 0.06 : 0)].map((f) => recorded(f, 7, [400, 1100], 0.0003));
    for (const way of ["direct", "indirect"] as const) {
      const [a, b] = [suggestFit(plain, way)!, suggestFit(stepped, way)!];
      b.forEach((e, i) => expect(Math.abs(e - a[i]), way).toBeLessThan(0.01));
      const r = taucReport(stepped, way, b, true)!;
      const gap = (q: typeof r) => Number(/E_\{g\} = ([\d.]+) eV/.exec(q.steps.join())![1]);
      expect(Math.abs(gap(r) - gap(taucReport(plain, way, a, true)!)), way).toBeLessThan(0.01);
      expect(r.steps.join()).toMatch(/The trace jumps\. Before the plot was made/);
      expect(r.cautions[0]).toBe(impossible(stepped)[0]);
    }
    expect(said(stepped)).toEqual([expect.closeTo(0.06, 2), expect.closeTo(640, -1)]);
  });

  it("doesn't pass for the first bend of copper indium sulfide dots", () => {
    const bend = CURVES.find((c) => c.reads === "bend")!;
    const dots = (nm: number) => 0.8 / (1 + Math.exp((nm - 560) / 25)) + 0.01;
    const [plain, stepped] = [dots, step(dots, 700, 0.03)].map((f) => placesIn(recorded(f, 11, [400, 900], 0.0005), bend).map((p) => p.nm));
    expect(stepped).toHaveLength(plain.length);
    stepped.forEach((nm, i) => expect(Math.abs(nm - plain[i])).toBeLessThan(5));
  });

  it("isn't seen in narrow bands, steep edges or emission", () => {
    for (const width of [3, 5, 8, 14]) for (const high of [0.05, 0.9, 2.2]) expect(stepsIn(recorded((nm) => gauss(nm, 512, width, high) + 0.02, 2, [400, 700]))).toEqual([]);
    expect(stepsIn(recorded((nm) => 2 / (1 + Math.exp((nm - 500) / 2)), 2, [400, 700]))).toEqual([]);
    expect(stepsIn(recorded(step(selenide, 860, 0.12), 2, [400, 1100], 0.0005, "emission"))).toEqual([]);
    expect(valueAt(usable(recorded(selenide)).trace, 579)).toBeCloseTo(0.36, 1);
  });
});
