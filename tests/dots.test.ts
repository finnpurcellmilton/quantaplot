import { describe, expect, it } from "vitest";
import { amount, CURVES, curvesFor, dots, dotsReport, firstPlace, materialIn, placesIn, sizeFrom, typedPlace, type Curve, type Dots, type DotsInput } from "../src/core/dots";
import type { Kind, Spectrum } from "../src/core/types";
import { HC_EV_NM } from "../src/core/units";
import { plainReport } from "../src/core/working";
import { exampleDots } from "../src/example";
import { noise } from "./make";
import { wrongSums } from "./sums";

const curve = (id: string): Curve => CURVES.find((c) => c.id === id)!;
const spectrum = (name: string, f: (nm: number) => number, [from, to]: [number, number] = [350, 750], kind: Kind = "absorption"): Spectrum => {
  const x = Float64Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return { name, source: "", kind, x, y: x.map(f), xUnit: "nm", yUnit: "", warnings: [] };
};
const band = (nm: number, at: number, fwhm: number) => Math.exp(-4 * Math.LN2 * ((HC_EV_NM / nm - HC_EV_NM / at) / fwhm) ** 2);
const solved = (o: DotsInput): Dots => {
  const d = dots(o);
  if (typeof d === "string") throw new Error(d);
  return d;
};
const [SAMPLE] = exampleDots();
const at = (id: string, t: Spectrum = SAMPLE, more: Partial<DotsInput> = {}): DotsInput => ({ trace: t, curve: curve(id), place: firstPlace(t, curve(id))!, ...more });

describe("sizing curves", () => {
  it("give the sizes worked out by hand from the papers' formulas", () => {
    const table: [string, [number, number][]][] = [
      ["cdse-yu", [[450, 1.9511], [500, 2.345], [550, 3.0403], [600, 4.5831]]],
      ["cdte-yu", [[600, 3.6623], [650, 4.3405], [700, 6.0126]]],
      ["cds-yu", [[350, 2.072], [400, 3.3831], [450, 5.2728]]],
      ["cdse-jasieniak", [[500, 2.4332], [550, 3.1949], [600, 4.6296]]],
      ["cds-aubert", [[400, 2.8125], [420, 3.2643], [440, 3.8775]]],
      ["cdse-aubert", [[520, 3.334], [550, 3.7973], [600, 4.8347]]],
      ["cdse-aubert-w", [[520, 3.08], [550, 3.5279], [600, 4.5607]]],
      ["cdse-aubert-z", [[520, 3.4207], [550, 3.8749], [600, 4.8645]]],
      ["cdte-aubert", [[600, 3.968], [650, 4.8496], [700, 6.1237]]],
      ["pbs-aubert", [[1000, 3.5739], [1300, 5.0494], [1550, 6.5335]]],
      ["pbse-aubert", [[1000, 3.051], [1500, 5.0128], [2000, 7.4715]]],
      ["inp-aubert", [[500, 2.4791], [550, 2.9028], [600, 3.4009]]],
      ["pbs-moreels", [[1000, 3.293], [1300, 4.608], [1550, 5.931]]],
      ["zno-meulenkamp", [[350, 3.719], [363, 5.553], [353.08, 4]]],
      ["znse-toufanian", [[400, 215 / 59]]],
      ["cuins2-xia", [[HC_EV_NM / 1.8177, 4]]],
    ];
    for (const [id, values] of table) for (const [nm, d] of values) expect(Math.abs(curve(id).size(nm) - d), `${id} at ${nm} nm`).toBeLessThan(0.0012);
    expect(new Set(table.map(([id]) => id)).size).toBe(CURVES.length - 1);
    // the edge of a cube with the volume-like size of that sphere
    expect(curve("cspbbr3-aubert").size(500)).toBeCloseTo((Math.sqrt(3) / 2) * 6.3 * Math.log(((x) => (x + 1) / (x - 1))(Math.sqrt(1 + (2 * 7.3 * 6.3 * (HC_EV_NM / 500) * (HC_EV_NM / 500 - 2.38)) / (0.7 * Math.PI ** 2 * 13.606 * 0.053 * 2.38)))), 10);
  });

  it("have absorption coefficients that belong to them", () => {
    const e = (id: string, d: number, nm = 550) => curve(id).epsilon!.of(d, nm);
    expect(e("cdte-yu", 3) / 1.0312e5).toBeCloseTo(1, 4);
    expect(e("cdse-yu", 3) / 1.0766e5).toBeCloseTo(1, 4);
    expect(e("cds-yu", 3) / 2.6949e5).toBeCloseTo(1, 4);
    expect(e("cdse-jasieniak", 0) / 1.91e5).toBeCloseTo(1, 2);
    expect(e("cdse-jasieniak", 0, 532) / 172284).toBeCloseTo(1, 2);
    expect(e("cuins2-xia", 4) / 6.512e5).toBeCloseTo(1, 3);
    expect(e("pbs-moreels", 4.5) / 2.12e6).toBeCloseTo(1, 2);
  });

  it("rise all the way over the wavelengths they are for, and end at the sizes they were made from", () => {
    for (const c of CURVES) {
      const [lo, hi] = c.reach;
      for (let nm = lo; nm < hi; nm++) expect(c.size(nm + 1), `${c.id} at ${nm}`).toBeGreaterThan(c.size(nm));
      // read off a graph for those of Yu, so only about
      const slack = c.source.url.includes("cm034081k") ? 0.12 : c.id === "znse-toufanian" ? 0.07 : 0.03;
      for (const i of [0, 1]) expect(Math.abs(c.size(c.reach[i]) / c.sizes[i] - 1), `${c.id}, end ${i}`).toBeLessThan(slack);
    }
  });

  it("give nothing far outside the sizes they were made from, and say so nearby", () => {
    const yu = curve("cdse-yu");
    expect(sizeFrom(yu, 550)?.inside).toBe(true);
    expect(sizeFrom(yu, 670)).toMatchObject({ inside: false });
    expect(sizeFrom(yu, 720)).toBeNull();
    // the polynomial turns round here and would say 1.1 nm
    expect(yu.size(240)).toBeGreaterThan(1);
    expect(sizeFrom(yu, 240)).toBeNull();
    // beyond the band gap of the solid there are no dots
    for (const [id, nm] of [["cdse-aubert", 760], ["inp-aubert", 950], ["znse-toufanian", 470], ["zno-meulenkamp", 380], ["cuins2-xia", 960]] as const) expect(sizeFrom(curve(id), nm), id).toBeNull();
    expect(dots({ trace: SAMPLE, curve: yu, place: typedPlace(SAMPLE, 720) })).toMatch(/Yu 2003 covers CdSe dots that absorb from about 325 to 660 nm.*can’t give a size for 720\.0 nm/);
    expect(dots({ trace: SAMPLE, curve: curve("pbs-moreels"), place: typedPlace(SAMPLE, 820) })).toContain("Try Aubert 2022.");
    const near = { trace: SAMPLE, curve: curve("pbs-moreels"), place: typedPlace(SAMPLE, 1000) };
    expect(dotsReport(near, solved(near)).cautions[0]).toMatch(/size is a guess\. Aubert 2022 covers this wavelength/);
  });
});

describe("dot size from a spectrum", () => {
  it("finds what the example was made from", () => {
    const o = at("cdse-jasieniak");
    expect(o.place).toMatchObject({ type: "peak" });
    const d = solved(o);
    expect(Math.abs(o.place.nm - 550)).toBeLessThan(1.5);
    expect(d.d).toBeCloseTo(3.19, 1);
    expect(d.c! * 1e6).toBeCloseTo(3, 0);
    expect(Math.abs(d.c! * 1e6 - 3)).toBeLessThan(0.1);
    const text = plainReport("t", dotsReport(o, d));
    expect(text).toMatch(/Diameter: 3\.(1\d|2[01]) nm \(Jasieniak 2009, from electron microscopy\)/);
    expect(text).toMatch(/Yu 2003 \(electron microscopy\) gives 3\.0\d nm; Aubert 2022 \(X-ray scattering\) gives 3\.7\d nm/);
    expect(dotsReport(o, d).cautions).toEqual([]);
  });

  it("shows the concentration by the other coefficient, and doubts that of Yu for small CdSe dots", () => {
    expect(curvesFor("CdSe")[0].id).toBe("cdse-jasieniak");
    const said = (id: string, nm: number) => {
      const t = spectrum("CdSe", (x) => 0.3 * band(x, nm, 0.12) + 0.9 * Math.max(0, HC_EV_NM / x - HC_EV_NM / nm - 0.1) ** 1.6);
      const o = { trace: t, curve: curve(id), place: { ...typedPlace(t, nm), type: "peak" as const } };
      const r = dotsReport(o, solved(o));
      const c = (name: string) => r.results.find((v) => v.name === name)?.value;
      return { own: c("Concentration"), yu: c("Concentration by Yu 2003"), jasieniak: c("Concentration by Jasieniak 2009"), cautions: r.cautions.join(" "), sources: r.sources.map((s) => s.text).join() };
    };
    const [a, b] = [said("cdse-jasieniak", 550), said("cdse-yu", 550)];
    // each shows what the other gives: 1.71 times as many dots by Yu
    expect([a.own, a.yu]).toEqual([b.jasieniak, b.own]);
    expect(parseFloat(a.yu!) / parseFloat(a.own!)).toBeCloseTo(1.71, 1);
    expect(a.cautions).toBe("");
    expect(b.cautions).toContain(`below about 590 nm, other measurements give a larger \u03b5 than Yu 2003, so this concentration is probably too high. By Jasieniak 2009 it is ${b.jasieniak}.`);
    expect(a.sources).toContain("Knauf");
    // for larger dots the two agree
    expect([said("cdse-yu", 610).cautions, said("cdse-jasieniak", 610).cautions]).toEqual(["", ""]);
    // where only one of them has a coefficient, there is still a concentration, or still a doubt
    expect(said("cdse-jasieniak", 640)).toMatchObject({ own: undefined, yu: expect.stringContaining("M") });
    expect(said("cdse-yu", 440).cautions).toMatch(/is probably too high\.$/);
  });

  it("follows the path length, the dilution and the kind of trace", () => {
    const c = solved(at("cdse-jasieniak")).c!;
    expect(solved(at("cdse-jasieniak", SAMPLE, { path: 0.2 })).c! / c).toBeCloseTo(5, 9);
    expect(solved(at("cdse-jasieniak", SAMPLE, { diluted: 30 })).c! / c).toBeCloseTo(30, 9);
    expect(solved(at("cdse-jasieniak", SAMPLE, { path: 0 })).without).toContain("above zero");
    const light: Spectrum = { ...SAMPLE, kind: "transmittance", yUnit: "%", y: SAMPLE.y.map((a) => 100 * 10 ** -a) };
    expect(solved(at("cdse-jasieniak", light)).c! / c).toBeCloseTo(1, 9);
    // against energy the band is the same one
    const ev: Spectrum = { ...SAMPLE, xUnit: "eV", x: SAMPLE.x.map((nm) => HC_EV_NM / nm).reverse(), y: Float64Array.from(SAMPLE.y).reverse() };
    expect(solved(at("cdse-jasieniak", ev)).c! / c).toBeCloseTo(1, 1);
    // a raised baseline adds to it unless it is taken off
    const raised: Spectrum = { ...SAMPLE, y: SAMPLE.y.map((a) => a + 0.1) };
    const o = at("cdse-jasieniak", raised);
    expect(solved(o).c!).toBeGreaterThan(1.1 * c);
    expect(dotsReport(o, solved(o)).cautions.join()).toMatch(/At 750 nm, where these dots don’t absorb, the absorbance is still 0\.1/);
    const off = { ...o, background: true, place: firstPlace(raised, o.curve, true)! };
    expect(solved(off).c! / c).toBeCloseTo(1, 1);
    expect(dotsReport(off, solved(off)).cautions).toEqual([]);
  });

  it("allows for a broad band", () => {
    const wide = spectrum("CdSe", (nm) => 0.3 * band(nm, 550, 0.22) + 1.2 * band(nm, 420, 0.7));
    for (const id of ["cdse-yu", "cdse-jasieniak"]) {
      const o = at(id, wide);
      const nm = id === "cdse-yu" ? 14 : Number((HC_EV_NM / (HC_EV_NM / o.place.nm - 0.06) - o.place.nm).toFixed(1));
      const said = id === "cdse-yu" ? "14 nm" : `0.06 eV, which is ${nm} nm here`;
      expect(o.place.half!).toBeGreaterThan(1.4 * 14);
      expect(dotsReport(o, solved(o)).cautions.join()).toContain(`\u03b5 is for bands of ${said}. That makes the concentration about ${(100 * (1 - nm / o.place.half!)).toFixed(0)}% too low. Turn on the correction`);
      const with_ = solved({ ...o, widen: true });
      expect(with_.c! / solved(o).c!).toBeCloseTo(o.place.half! / nm, 9);
      const r = dotsReport({ ...o, widen: true }, with_);
      expect(r.cautions.join()).not.toContain("Turn on");
      expect(r.written.method.map((m) => m.text).join()).toContain("corrected for the width of the band");
    }
  });

  it("says how much the width of the band matters from 15% on, either way", () => {
    // with 1.00 \u03bcM of dots, a band of 19 nm where 14 nm is meant gives 0.74 \u03bcM
    const o = at("cdse-jasieniak");
    const said = (half: number) => dotsReport({ ...o, place: { ...o.place, half } }, solved(o)).cautions.join();
    const own = HC_EV_NM / (HC_EV_NM / o.place.nm - 0.06) - o.place.nm;
    expect(said(own)).toBe("");
    expect(said(1.13 * own)).toBe("");
    expect(said(1.2 * own)).toContain("about 17% too low");
    expect(said(0.8 * own)).toContain("about 25% too high");
  });

  it("reads a shoulder and says it is less certain", () => {
    const edge = spectrum("CdSe", (nm) => 0.1 * band(nm, 560, 0.14) + 0.8 / (1 + Math.exp(-(HC_EV_NM / nm - 2.42) / 0.09)));
    const o = at("cdse-yu", edge);
    expect(o.place.type).toBe("shoulder");
    expect(Math.abs(o.place.nm - 560)).toBeLessThan(8);
    expect(dotsReport(o, solved(o)).cautions.join()).toContain("a shoulder, not a peak");
  });

  it("takes the half height for ZnO", () => {
    const edge = (nm: number) => 0.6 / (1 + Math.exp((nm - 352) / 4)) + 0.25 * band(nm, 338, 0.2);
    const o = at("zno-meulenkamp", spectrum("ZnO", edge, [280, 500]));
    expect(o.place.type).toBe("half");
    // half of what the band itself absorbs, further to the red
    const [p] = placesIn(o.trace, { ...o.curve, reads: "peak" });
    expect(o.place.nm).toBeGreaterThan(p.nm);
    expect(edge(o.place.nm) / o.place.a).toBeCloseTo(0.5, 1);
    expect(solved(o).without).toContain("sizes only");
    expect(plainReport("t", dotsReport(o, solved(o)))).toContain("has fallen to half");
    expect(dotsReport(o, solved(o)).written.method[0].text).toContain("based on electron microscopy and X-ray diffraction");
  });

  it("finds the bend in a CuInS2 spectrum, with noise", () => {
    const next = noise(42);
    for (const nm of [660, 690, 720]) {
      const o = at("cuins2-xia", spectrum("CuInS2", (x) => 0.12 * band(x, nm, 0.28) + 0.9 * Math.max(0, HC_EV_NM / x - HC_EV_NM / nm - 0.1) ** 1.6 + 0.0004 * next(), [380, 900]));
      expect(o.place.type).toBe("bend");
      expect(Math.abs(o.place.nm - nm), `${nm} nm`).toBeLessThan(14);
      const d = solved(o);
      // by the absorbance at 400 nm
      expect(d.c! * 10175 * d.d ** 3).toBeCloseTo(o.trace.y[20], 1);
    }
    expect(solved(at("cuins2-xia", spectrum("CuInS2", (x) => 0.12 * band(x, 690, 0.28) + 0.9 * Math.max(0, HC_EV_NM / x - 1.9) ** 1.6, [450, 900]))).without).toContain("400 nm");
  });

  it("writes working that adds up, for every curve", () => {
    for (const c of CURVES) {
      const nm = (c.reach[0] + c.reach[1]) / 2 + 0.3;
      const t = spectrum(`${c.material} dots`, (x) => 0.2 * band(x, nm, 0.12) + 0.9 * Math.max(0, HC_EV_NM / x - HC_EV_NM / nm - 0.1) ** 1.6, [300, Math.round(c.reach[1] + 200)]);
      for (const more of [{}, { diluted: 25, path: 0.5, widen: true }]) {
        const place = { ...typedPlace(t, nm), type: "peak" as const, half: 19.4 };
        const o = { trace: t, curve: c, place, ...more };
        const d = solved(o);
        const r = dotsReport(o, d);
        const text = plainReport("t", r);
        const v = wrongSums(text);
        expect(v.wrong, c.id).toEqual([]);
        expect(v.checked, `${c.id}: ${text}`).toBeGreaterThanOrEqual(c.epsilon ? 3 : 1);
        expect(text).not.toMatch(/NaN|Infinity|undefined|--|\u2212\u2212/);
        // the sum comes to the size at the top, and to the same concentration
        expect(c.sum(o.place.nm).steps[c.sum(o.place.nm).steps.length - 1]).toMatch(new RegExp(` ${d.d.toFixed(2)} nm\\.$`));
        if (d.c !== undefined) {
          const [, a, b] = [...text.matchAll(/= ([\d.]+) \u00d7 10\^\u2212(\d+) M\b/g)].pop()!;
          expect((Number(a) * 10 ** -Number(b)) / d.c, c.id).toBeCloseTo(1, 2);
        }
        for (const [, x] of text.matchAll(/ln\(([\d.]+)\) = /g)) expect(Number(x)).toBeGreaterThan(1);
      }
    }
  });

  it("shows the answer in units that suit it", () => {
    expect([2.5e-3, 3.21e-6, 4.56e-9, 7e-13].map(amount)).toEqual(["2.5 mM", "3.21 \u03bcM", "4.56 nM", "0.7 pM"]);
  });
});

describe("naming dots", () => {
  it("knows the material from the name of a trace", () => {
    const names: [string, string | undefined][] = [
      ["CdSe dots", "CdSe"], ["CdSe/ZnS 520", "CdSe"], ["abs_CdS_3", "CdS"], ["CuInS_{2} batch 2", "CuInS2"], ["CIS-4", "CuInS2"], ["CsPbBr3 cubes", "CsPbBr3"], ["PbSe", "PbSe"], ["PbS 950", "PbS"],
      ["ZnO_1", "ZnO"], ["InP@ZnS", "InP"], ["CdSeS alloy", undefined], ["CdS0.5Se0.5", undefined], ["Sample 4", undefined], ["ZnSeTe", undefined], ["precision", undefined],
    ];
    for (const [name, m] of names) expect(materialIn(name), name).toBe(m);
    for (const c of CURVES) expect(curvesFor(c.material)).toContain(c);
  });

  it("says when the name of the trace names another material than the curve", () => {
    const named = (name: string) => dotsReport(at("cdse-yu", { ...SAMPLE, name }), solved(at("cdse-yu", { ...SAMPLE, name }))).cautions.join();
    expect(named("CdTe 3")).toContain("The name of this trace says CdTe, and the curve is for CdSe.");
    for (const name of ["CdSe 3", "Sample 3"]) expect(named(name)).not.toContain("The name of this trace");
  });

  it("warns about a shell", () => {
    const o = at("cdse-yu", { ...SAMPLE, name: "CdSe/ZnS dots" });
    expect(dotsReport(o, solved(o)).cautions.join()).toContain("a core with a shell");
  });
});
