import { describe, expect, test } from "vitest";
import { quietPart } from "../src/core/baseline";
import { cellText, columnsOf, headOf } from "../src/core/many";
import { prepare } from "../src/core/prepare";
import { valueAt } from "../src/core/process";
import type { Trace } from "../src/core/trace";
import type { Spectrum } from "../src/core/types";
import { HC_EV_NM } from "../src/core/units";
import { readWork, writeWork } from "../src/core/work";
import { percent, plainReport, valueRows, yieldReport, type Cuvette, type Report, type YieldInput } from "../src/core/working";
import { lostIn, STANDARDS } from "../src/core/yield";
import { isYield, notSamples, solutionOf, tidy, yieldFrom, yieldInput, yieldOf, type YieldSettings } from "../src/core/yields";
import { normal } from "../src/example";
import { wrongSums } from "./sums";

/* Relative quantum yields of made-up solutions with a known one, 32%, where something is wrong with the spectra. */

const PHI = 0.32;
const range = (from: number, to: number) => Float64Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** A band that is even in energy, as photons per nm. */
const band = (at: number, wide: number) => (nm: number) => Math.exp(-4 * Math.LN2 * ((HC_EV_NM / nm - at) / wide) ** 2) / nm ** 2;
const dye = (nm: number) => band(2.23, 0.14)(nm) + 0.3 * band(2.08, 0.2)(nm);
/** The emission of a solution: the light that it absorbs, times its yield, spread over its band. */
function light(name: string, shape: (nm: number) => number, phi: number, a: number, n: number, x: Float64Array, background = 0): Spectrum {
  const all = range(300, 1500).reduce((s, v) => s + shape(v), 0);
  const top = Math.max(...range(300, 1500).map(shape));
  return { name, source: name, kind: "emission", xUnit: "nm", yUnit: "", x, y: x.map((v) => (3e8 * phi * (1 - 10 ** -a) * (shape(v) + background * top)) / all / n ** 2), warnings: [] };
}
const ask = (sample: Spectrum, more: Partial<YieldInput> = {}): Report =>
  yieldReport({ sample: [{ emission: sample, absorbance: 0.08 }], reference: [{ emission: light("dye", dye, 0.95, 0.05, 1.3614, range(490, 800)), absorbance: 0.05 }], excitation: 470, background: false, n: 1.333, nRef: 1.3614, phiRef: 0.95, standard: STANDARDS[0], ...more });
const dots = (at: number, wide: number, from: number, to: number, background = 0) => light("dots", band(at, wide), PHI, 0.08, 1.333, range(from, to), background);
const value = (r: Report, name = "Quantum yield") => r.results.find((v) => v.name === name)?.value;

describe("emission at the ends of the range", () => {
  test("nothing is said of a band that is whole, with the straight line or without", () => {
    for (const background of [false, true]) {
      const r = ask(dots(2.0, 0.3, 490, 850), { background });
      expect([value(r), r.cautions, r.results.length]).toEqual(["32%", [], 1]);
    }
  });

  test("a band that is cut off is told with the straight line too, with what the line takes and the yield without it", () => {
    // to the red, to the blue as that of green dots, and with almost half of it missing
    for (const [s, at, plain] of [[dots(1.82, 0.35, 490, 750), "750 nm, where the range ends", "28%"], [dots(2.3, 0.4, 480, 850), "480 nm, where the range begins", "30%"], [dots(1.82, 0.35, 490, 700), "700 nm, where the range ends", "20%"]] as const) {
      const [off, on] = [ask(s), ask(s, { background: true })];
      expect(value(off)).toBe(plain);
      expect(off.cautions).toHaveLength(1);
      expect(off.cautions[0]).toContain(`of its height at ${at}. Emission beyond that isn\u2019t counted, which makes the yield too low.`);
      // the line would only make it worse
      expect(off.cautions[0]).not.toContain("line");
      expect(on.cautions.join(" ")).toMatch(/The straight line subtracts (\d+%|all) of the area of dots, which is still at \d+% of its height at \d+ nm\. That is right only if the solvent alone gives as much light there\./);
      expect(value(on, "Without the straight line")).toBe(plain);
    }
    // by hand: 0.45 / 2 x 260 nm of the height, out of 0.875 x 1.064 x 131 nm
    expect(ask(dots(1.82, 0.35, 490, 750), { background: true }).cautions.join(" ")).toContain("subtracts 49% of the area of dots, which is still at 45% of its height at 750 nm");
    // light that is missing from the dye makes the yield too high
    const short = { reference: [{ emission: light("dye", dye, 0.95, 0.05, 1.3614, range(490, 580)), absorbance: 0.05 }] };
    expect(ask(dots(2.0, 0.3, 490, 850), short).cautions.join(" ")).toMatch(/^dye is still at \d+% .*too high/);
  });

  test("light that is the same at both ends may be the solvent, and the line takes it off", () => {
    const s = dots(2.0, 0.3, 490, 850, 0.08);
    const [off, on] = [ask(s), ask(s, { background: true })];
    expect(Number.parseFloat(value(off)!)).toBeGreaterThan(38);
    expect(off.cautions.join(" ")).toMatch(/^dots is still at \d% of its height at both ends of the range\. If the solvent alone gives as much light, subtract a scan of it under \u201cPrepare the data\u201d, or else the straight line between the ends\. If it is emission, widen the range\.$/);
    expect(value(on)).toBe("32%");
    // by hand: 0.08 x 360 nm, out of that and 1.064 x 93 nm. It is said although it is right, as only a scan of the solvent can tell
    expect(on.cautions.join(" ")).toContain("The straight line subtracts 23% of the area of dots");
  });

  test("no yield is given where no light is left", () => {
    const r = ask(dots(1.82, 0.35, 490, 700), { background: true });
    expect(value(r)).toBe("\u2014");
    expect(r.cautions[0]).toBe("No light is left of dots, so there is no yield. The straight line subtracted more than there was.");
    expect(r.written.result).toBe("dots: no quantum yield could be determined, because no emission remained after the background was subtracted.");
    const s = dots(2.0, 0.3, 490, 850);
    expect(ask({ ...s, y: s.y.map((v) => v - 1e6) }).cautions[0]).toContain("More was subtracted as a blank or background than there was.");
  });
});

describe("absorbance that isn't absorbed light", () => {
  /** Dots absorb more and more towards the blue, without a band. `under` lies below them. */
  const absorb = (under: (nm: number) => number = () => 0, a = 0.05, from = 300, to = 800, seed = 5): Spectrum => {
    const [x, n] = [range(from, to), normal(seed)];
    const shape = (nm: number) => Math.exp(-(nm - 470) / 60) / (1 + Math.exp((nm - 580) / 14));
    return { name: "dots, absorption", source: "", kind: "absorption", xUnit: "nm", yUnit: "", x, y: x.map((v) => (a * shape(v)) / shape(470) + under(v) + 0.0002 * n()), warnings: [] };
  };
  const dyeAbsorbs = (under = 0, to = 700): Spectrum => ({ ...absorb(), name: "dye, absorption", x: range(350, to), y: range(350, to).map((v) => (0.05 * band(2.34, 0.13)(v)) / band(2.34, 0.13)(470) + under) });
  const cuvette = (emission: Spectrum, from: Spectrum) => ({ emission, absorbance: valueAt(from, 470), from });
  const both = (sample: Spectrum, reference = dyeAbsorbs()) =>
    ask(dots(2, 0.3, 490, 850), { sample: [cuvette(light("dots", band(2, 0.3), PHI, 0.05, 1.333, range(490, 850)), sample)], reference: [cuvette(light("dye", dye, 0.95, 0.05, 1.3614, range(490, 800)), reference)] });
  const without = (r: Report) => Number.parseFloat(value(r, "Without scattered light or offset") ?? "NaN");

  test("nothing is said of a spectrum that comes down to zero, and the working names it", () => {
    const r = both(absorb());
    expect([value(r), r.cautions, r.results.length]).toEqual(["32%", [], 1]);
    expect(r.steps[1]).toMatch(/A = 0\.0\d+ at 470 nm, read from dots, absorption, so f/);
    expect(r.steps[2]).toContain("read from dye, absorption");
    // for a number that was typed, there is no spectrum to name or to look at
    expect(ask(dots(2, 0.3, 490, 850)).steps[1]).toContain("A = 0.08 at 470 nm, so f");
  });

  test("an offset is told, with the yield without it beside the other", () => {
    for (const [lift, plain] of [[0.005, 29], [0.01, 27], [0.02, 23]]) {
      const r = both(absorb(() => lift));
      expect(Math.abs(Number.parseFloat(value(r)!) - plain), `lifted by ${lift}`).toBeLessThanOrEqual(1);
      expect(Math.abs(without(r) - 32), `lifted by ${lift}`).toBeLessThanOrEqual(1);
      expect(r.cautions.join(" ")).toMatch(/^The absorbance of dots, absorption is still 0\.0\d+ at 800 nm\. If nothing is absorbed there, that is scattered light or an offset .* makes the yield too low\. Subtract it under \u201cPrepare the data\u201d/);
    }
    const low = both(absorb(() => -0.008));
    expect(value(low)).toBe("38%");
    expect(without(low)).toBe(32);
    expect(low.cautions.join(" ")).toMatch(/goes down to \u22120\.008\d* at 800 nm\. No sample has one below zero, so .* That makes the yield too high\./);
    expect(wrongSums(plainReport("t", low)).wrong).toEqual([]);
    // the same in the reference does the opposite
    const r = both(absorb(), dyeAbsorbs(0.01));
    expect([value(r), without(r)]).toEqual(["38%", 32]);
    expect(r.cautions.join(" ")).toMatch(/^The absorbance of dye, absorption is still 0\.01 at 700 nm\..* makes the yield too high/);
  });

  test("scattered light is carried on to the excitation as \u201cPrepare the data\u201d does it", () => {
    const cloudy = absorb((nm) => 0.04 * (470 / nm) ** 3);
    const r = both(cloudy);
    // by hand: 32 x (1 - 10^-0.05) / (1 - 10^-0.09)
    expect(value(r)).toBe("19%");
    expect(Math.abs(without(r) - 32)).toBeLessThanOrEqual(1);
    expect(r.steps.join(" ")).toMatch(/from 700 to 800 nm its absorbance falls with the power (2\.9|3\.0|3\.1) of the wavelength, which comes to 0\.0[34]\d* at 470 nm\. That leaves A = /);
    expect(wrongSums(plainReport("t", r)).wrong).toEqual([]);
    const done = { ...cloudy, ...prepare(cloudy, cloudy, { under: { way: "scatter", range: quietPart(300, 800) } }) };
    expect(value(both(done))).toBe(value(r, "Without scattered light or offset"));
    expect(both(done).cautions).toEqual([]);
  });

  test("a sample that still absorbs at the end of its spectrum isn't blamed", () => {
    // dots with a long tail, a dye whose scan stops within its band, and one that goes on too little beyond the light
    const tail = { ...absorb(), y: range(300, 800).map((v) => 0.05 * Math.exp(-(v - 470) / 110)) };
    expect(lostIn(tail, 470)).toBeNull();
    expect(lostIn(dyeAbsorbs(0, 600), 470)).toBeNull();
    expect(lostIn(absorb(() => 0.01, 0.05, 300, 560), 470)).toBeNull();
    // noise alone is no offset either: 200 spectra
    const found = Array.from({ length: 200 }, (_, k) => lostIn(absorb(() => 0, 0.05, 300, 800, k + 1), 470)).filter((l) => l && Math.abs(l.least) > 0.05 * 0.05);
    expect(found).toHaveLength(0);
  });
});

describe("how the spectra were recorded", () => {
  const auto = "The files give the sensitivity of the detector as \u201cAuto\u201d, so they don\u2019t tell which one was used. Measure sample and reference both with High, or both with Low, and it is sure to be the same.";
  const with2 = (a?: string, b?: string) => {
    const [s, r] = [dots(2.0, 0.3, 490, 850), light("dye", dye, 0.95, 0.05, 1.3614, range(490, 800))];
    return ask({ ...s, ...(a && { recorded: { sensitivity: a } }) }, { reference: [{ emission: { ...r, ...(b && { recorded: { sensitivity: b } }) }, absorbance: 0.05 }] }).cautions;
  };

  test("a sensitivity that the instrument chose itself is told, without saying that the yield is wrong", () => {
    expect(with2("Auto", "Auto")).toEqual([auto]);
    expect(with2("Auto")).toEqual([auto]);
    expect(with2("High", "High")).toEqual([]);
    expect(with2()).toEqual([]);
    // two that differ are told as before
    expect(with2("Auto", "High")).toEqual([expect.stringContaining("different sensitivities of the detector: dots with Auto and dye with High")]);
  });

  test("the working says that they have to count photons", () => {
    expect(ask(dots(2.0, 0.3, 490, 850)).steps.at(-1)).toContain("count photons. Spectra in units of power make the yield of a sample too low if it shines at longer wavelengths than the reference, and too high at shorter ones.");
    // by hand: a photon of 620 nm carries 565/620 of the energy of one of 565 nm
    const inPower = (s: Spectrum) => ({ ...s, y: s.y.map((v, i) => v / s.x[i]) });
    expect(value(ask(inPower(dots(2.0, 0.3, 490, 850)), { reference: [{ emission: inPower(light("dye", dye, 0.95, 0.05, 1.3614, range(490, 800))), absorbance: 0.05 }] }))).toBe("29%");
  });

  test("0.5 M sulfuric acid has an index of its own", () => {
    // 4.76% by weight, between 1.33297 for water and 1.34523 at 9.9% (Oca and others 2018, Table 11)
    const by = 1.33297 + ((1.34523 - 1.33297) * 4.76) / 9.9;
    expect(STANDARDS.find((s) => s.name === "Quinine sulfate")!.n).toBeCloseTo(by, 3);
  });
});

describe("a series of dilutions", () => {
  const WEAK = [0.02, 0.04, 0.06, 0.08, 0.1];
  /** Good ones scatter by half a percent. */
  const SCATTER = [1.004, 0.995, 1.003, 0.998, 1.001];
  const dilute = (name: string, shape: (nm: number) => number, phi: number, n: number, change: (i: number) => number = () => 1, strong = WEAK): Cuvette[] =>
    strong.map((absorbance, i) => {
      const e = light(`${name} ${i + 1}`, shape, phi, absorbance, n, range(490, 850));
      return { absorbance, emission: { ...e, y: e.y.map((v) => v * SCATTER[i] * change(i)) } };
    });
  const taken = (a: number) => 1 - 10 ** -a;
  const of = (change?: (i: number) => number, strong?: number[]) => dilute("Dots", band(2.0, 0.3), PHI, 1.333, change, strong);
  const against = (change?: (i: number) => number) => dilute("Dye", dye, 0.95, 1.3614, change);
  const found = (sample: Cuvette[], reference = against()) => yieldFrom({ sample, reference, excitation: 470, background: false, n: 1.333, nRef: 1.3614, phiRef: 0.95, standard: STANDARDS[0] });

  test("nothing is said of good ones, or of too few to tell", () => {
    expect(found(of())).toMatchObject({ cautions: [], results: [{ value: "32%" }] });
    const three = of((i) => (i === 2 ? 0.8 : 1)).slice(0, 3);
    expect(found(three).cautions).toEqual([]);
  });

  test("the text gives the yield and its error as a paper does", () => {
    expect(found(of()).written.result).toMatch(/^Dots 1: photoluminescence quantum yield of \(3[12]\.\d \u00b1 \d\.\d\)%, relative to rhodamine 6G in /i);
  });

  test("a range that begins at the excitation is told once for all", () => {
    const lit = (n: number) => yieldFrom({ sample: of().slice(0, n), reference: against().slice(0, 1), excitation: 488, background: false, n: 1.333, nRef: 1.3614, phiRef: 0.95 }).cautions.filter((c) => c.includes("scattered light from"));
    expect(lit(2)).toEqual(["The range for Dots 1, Dots 2 and Dye 1 starts at 490 nm, so it may count scattered light from excitation at 488 nm. Start it further above."]);
    expect(lit(5)).toEqual([expect.stringMatching(/^The range for 6 of these spectra starts at 490 nm/)]);
  });

  test("one that was made badly is named, with the yield without it", () => {
    const r = found(of((i) => (i === 4 ? 0.8 : 1)));
    expect(value(r)).toBe("29%");
    expect(r.cautions).toEqual(["Dots 5 (A = 0.1) gives 20% less light than the line through the other dilutions says, which is far more than they scatter. Check its absorbance and how it was made. Without it, the yield is 32%. Leave it out only if you find a reason, and say so."]);
    expect(found(of((i) => (i === 1 ? 1.2 : 1))).cautions).toEqual([expect.stringMatching(/^Dots 2 \(A = 0\.04\) gives 19% more light than .* Without it, the yield is 32%\./)]);
  });

  test("one of the reference is told in the same words for each sample of a table", () => {
    const bad = against((i) => (i === 4 ? 0.8 : 1));
    const [a, b] = [found(of(), bad), found(of(() => 0.5), bad)];
    expect([a, b].map((r) => value(r))).toEqual(["35%", "18%"]);
    expect(a.cautions).toEqual([expect.stringContaining("Dye 5 (A = 0.1) gives 20% less light than")]);
    expect(a.cautions[0]).toContain("Without it, the yield is 0.91 times as high.");
    expect(b.cautions).toEqual(a.cautions);
  });

  test("a line that misses zero is told, with the yield of one that may", () => {
    const strongest = taken(0.1);
    // as much light in each as a tenth of that of the strongest
    const r = found(of((i) => 1 + (0.1 * strongest) / taken(WEAK[i])));
    expect(value(r)).toBe("36%");
    expect(r.cautions).toEqual([expect.stringMatching(/^The line through the dilutions of the sample misses zero: where nothing is absorbed, there would still be 9\.1% of the light of the strongest\. The solvent may give light too, or the absorbances may be too low\. .* With a line that may miss zero, the yield is 32%\.$/)]);
    const high = of().map((c) => ({ ...c, absorbance: c.absorbance + 0.01 }));
    expect(found(high).cautions[0]).toMatch(/^The line through the dilutions of the sample misses zero: no light would come until the absorbance is above 0\.0099\. The absorbances may be too high, from scattered light or an offset\. /);
  });

  test("a line that bends is told, with the yield without the strongest", () => {
    const strong = WEAK.map((a) => 4 * a);
    const r = found(of((i) => (Math.LN10 * strong[i] * 10 ** (-strong[i])) / taken(strong[i]), strong));
    expect(r.cautions.filter((c) => c.includes("bend"))).toEqual([expect.stringMatching(/^The dilutions of the sample bend away from a straight line, more than chance would explain \(p = [\d.]+\)\. The stronger ones give too little light for what they absorb, as they do when they take some of it back\. That makes the yield too low\. Without the strongest, it is 2\d%\. Measure weaker ones\.$/)]);
  });
});

describe("small yields", () => {
  const dim = (by: number) => {
    const s = dots(2.0, 0.3, 490, 850);
    return { ...s, y: s.y.map((v) => v / by) };
  };

  test("keep two figures, and so do their errors", () => {
    const said = (by: number) => {
      const [r] = ask(dim(by)).results;
      return [r.value, /at least (\S+) percentage points$/.exec(r.note!)?.[1]];
    };
    expect(said(1)).toEqual(["32%", "\u00b10.5"]);
    expect(said(10)).toEqual(["3.2%", "\u00b10.05"]);
    expect(said(100)).toEqual(["0.32%", "\u00b10.005"]);
    expect(said(1000)).toEqual(["0.032%", "\u00b10.0005"]);
    expect(ask(dim(1000)).written.result).toContain("quantum yield of 0.032%, relative to");
    expect([0.0996, 0.0994, 0.02, 0, 2.4e-6, -0.004].map(percent)).toEqual(["10%", "9.9%", "2.0%", "0.0%", "2.4 \u00d7 10^{\u22124}%", "\u22120.40%"]);
  });
});

/** The absorption of a solution with so much absorbance at 470 nm, and none from 700 nm on. */
const dark = (name: string, a: number): Spectrum => {
  const x = range(350, 800);
  const y = x.map((nm) => (a * Math.max(0, 700 - nm) ** 2) / 230 ** 2);
  return { name, source: name, kind: "absorption", xUnit: "nm", yUnit: "", x, y, warnings: [] };
};
const shine = (name: string, phi: number, a: number) => light(name, band(2.0, 0.3), phi, a, 1.333, range(490, 850));
const traces = [shine("S1 em", 0.32, 0.08), dark("S1 abs", 0.08), shine("S2 em", 0.2, 0.05), dark("S2 abs", 0.05), light("dye em", dye, 0.95, 0.05, 1.3614, range(490, 800)), dark("dye abs", 0.05)].map((t, i): Trace => ({ ...t, id: i + 1, visible: true }));
const chosen: YieldSettings = { excitation: "470", from: "", to: "", background: false, solvent: "Water", n: "1.333", standard: "Rhodamine 6G", phi: "0.95", nRef: "1.3614", sample: [{ emission: 1, absorption: 2, typed: "" }], reference: [{ emission: 5, absorption: 6, typed: "" }] };
const get = (more: Partial<YieldSettings> = {}, all = traces): Report | string => {
  const o = yieldInput({ ...chosen, ...more }, all);
  return typeof o === "string" ? o : yieldFrom(o);
};
const phi = (r: Report | string) => (typeof r === "string" ? r : value(r));

describe("from the choices in the panel to a yield", () => {
  test("each sample with its own absorbance", () => {
    expect([phi(get()), phi(get({ sample: [{ emission: 3, absorption: 4, typed: "" }] }))]).toEqual(["32%", "20%"]);
    expect((get() as Report).cautions).toEqual([]);
  });

  test("the absorbance of another sample is told", () => {
    const r = get({ sample: [{ emission: 3, absorption: 2, typed: "" }] }) as Report;
    expect(value(r)).toBe("13%");
    expect(r.cautions).toEqual(["The absorbance of S2 em was read from S1 abs. If these aren\u2019t the same sample, the yield is wrong."]);
  });

  test("a trace that is set to something else afterwards gives no absorbance and no emission", () => {
    const turned = (id: number, kind: Trace["kind"]) => get({}, traces.map((t) => (t.id === id ? { ...t, kind } : t)));
    expect(turned(2, "transmittance")).toBe("Still needed: the absorbance of S1 em, because no absorption spectrum has the name of this sample.");
    expect(turned(1, "excitation")).toBe("Still needed: an emission trace for the sample.");
  });

  test("limits the wrong way round are put in order, and equal ones or those beside the spectrum are asked for again", () => {
    const right = get({ from: "560", to: "640" }) as Report;
    expect(value(right)).not.toBe("32%");
    expect(get({ from: "640", to: "560" })).toEqual(right);
    expect(get({ from: "600", to: "600" })).toBe("Still needed: two different limits for the range.");
    expect(get({ from: "860" })).toBe("Still needed: a range that S1 em covers; a range that dye em covers.");
    // one limit is enough
    expect(phi(get({ from: "495" }))).toBe("32%");
  });

  test("one trace can't be two solutions", () => {
    const both = "Still needed: another emission trace, because dye em is chosen twice.";
    expect(get({ sample: [{ emission: 5, absorption: 6, typed: "" }] })).toBe(both);
    expect(get({ reference: [...chosen.reference, { emission: 5, absorption: 2, typed: "" }] })).toBe(both);
  });

  test("what is missing is said with the reason", () => {
    const low = traces.map((t) => (t.id === 2 ? { ...t, y: t.y.map((v) => v - 0.1) } : t));
    expect(get({}, low)).toBe("Still needed: an absorbance above zero for the sample (that of S1 abs is \u22120.02 at 470 nm).");
    const again = [...traces, { ...traces[1], id: 7, name: "S1 UV-Vis" }];
    expect(get({ sample: [{ emission: 1, typed: "" }] }, again)).toBe("Still needed: the absorbance of S1 em, because several absorption spectra have the name of this sample.");
    expect(get({ sample: [{ emission: 1, typed: "" }] })).toBe("Still needed: an absorbance above zero for the sample.");
    expect(phi(get({ sample: [{ emission: 1, typed: "0.08" }] }))).toBe("32%");
  });
});

test("a normalised or molar absorption spectrum gives no absorbance", () => {
  for (const [yTitle, says] of [["Abs (norm.)", "Normalised absorbance"], ["Molar absorption coefficient (M-1 cm-1)", "Molar absorption coefficient (M-1 cm-1)"]]) {
    const scaled = traces.map((t) => (t.id === 2 ? { ...t, yTitle } : t));
    const why = `Still needed: a typed absorbance for the sample, because S1 abs gives \u201c${says}\u201d and not an absorbance.`;
    expect([get({}, scaled), get({ sample: [solutionOf(scaled[0], scaled)] }, scaled), get({ excitation: "" }, scaled)]).toEqual([why, why, why.replace(/\.$/, "; the excitation wavelength.")]);
    expect(phi(get({ sample: [{ emission: 1, typed: "0.08" }] }, scaled))).toBe("32%");
    // the spectrum as it was recorded is taken where a file holds both
    const both = [...scaled, { ...traces[1], id: 7, name: "S1 abs" }];
    expect(solutionOf(both[0], both).absorption).toBe(7);
  }
  expect(phi(get({}, traces.map((t) => (t.id === 2 ? { ...t, yTitle: "Absorbance relative to blank" } : t))))).toBe("32%");
});

describe("many samples against one reference", () => {
  const row = (id: number, q = chosen, all = traces) => yieldOf(q, all.find((t) => t.id === id)!, all);
  const table = (reports: Report[]) => columnsOf(reports.map((r) => [{ results: r.table!, doubts: r.cautions }])).map((c) => [headOf(c), ...c.cells.map(cellText)]);

  test("one by one, in the table, and after saving and opening: the same numbers", () => {
    const alone = [get(), get({ sample: [{ emission: 3, absorption: 4, typed: "" }] })] as Report[];
    const inTable = [1, 3].map((id) => get(row(id)) as Report);
    expect(inTable).toEqual(alone);
    expect(table(inTable)).toEqual([["Absorbance at 470 nm", "0.0800", "0.0500"], ["Area", "9.089 \u00d7 10^{6}", "3.672 \u00d7 10^{6}"], ["Quantum yield (%)", "32.0", "20.0"]]);
    expect(alone.map(phi)).toEqual(["32%", "20%"]);

    const saved = readWork(writeWork({ traces, pictures: [], controls: {}, view: { group: "nm", unit: "nm", normalise: "none", normaliseChosen: false }, structures: [], measure: { state: { yield: chosen } } }, "0.0.0"));
    const [again, open] = [(saved.measure as { state: { yield: YieldSettings } }).state.yield, saved.traces as Trace[]];
    expect([1, 3].map((id) => get(row(id, again, open), open))).toEqual(alone);
  });

  test("a digit more than in the answer, so that repeats have a spread", () => {
    const [a, b] = [0.316, 0.322].map((q) => get({}, traces.map((t) => (t.id === 1 ? { ...t, y: shine("S1 em", q, 0.08).y } : t))) as Report);
    expect([a, b].map(phi)).toEqual(["32%", "32%"]);
    expect(table([a, b]).at(-1)).toEqual(["Quantum yield (%)", "31.6", "32.2"]);
  });

  test("numbers without something doubtful have columns of their own", () => {
    const cloudy = traces.map((t) => (t.id === 2 ? { ...t, y: t.y.map((v) => v + 0.02) } : t));
    const columns = table([1, 3].map((id) => get(row(id), cloudy) as Report));
    expect(columns.map(([head]) => head)).toEqual(["Absorbance at 470 nm", "Area", "Quantum yield (%)", "Without scattered light or offset (%)"]);
    // an offset of 0.02 under 0.08: 32% x (1 - 10^-0.08) / (1 - 10^-0.1)
    expect(columns.slice(2).map((c) => c.slice(1))).toEqual([["26.2", "20.0"], ["32.0", ""]]);
  });

  test("a series of dilutions has no single absorbance, and its yield an error", () => {
    const list = [{ emission: 1, absorption: 2, typed: "" }, { emission: 3, absorption: 4, typed: "" }];
    const r = get({ sample: list }) as Report;
    expect(table([r])).toEqual([["Quantum yield (%)", expect.stringMatching(/^2\d\.\d \u00b1 \d+\.\d$/)]]);
    // a table of kept results has it with the figures of the sentence, where papers put brackets around them
    expect(r.written.result).toContain(`quantum yield of (${valueRows("S1", r)[0][2].replace("%", "")})%, relative`);
    expect(notSamples({ ...chosen, sample: list })).toEqual([5, 3]);
  });

  test("a pair that was chosen by hand stays, and a name that fits none is asked for", () => {
    const byHand = { ...chosen, sample: [{ emission: 3, absorption: 2, typed: "" }] };
    expect(row(3, byHand)).toBe(byHand);
    expect(row(1, byHand).sample).toEqual([{ emission: 1, absorption: 2, typed: "" }]);
    const lost = traces.map((t) => (t.id === 4 ? { ...t, name: "S9 abs" } : t));
    expect(get(row(3, chosen, lost), lost)).toBe("Still needed: the absorbance of S2 em, because no absorption spectrum has the name of this sample.");
  });

  test("settings are known again whatever was typed before, and broken ones are not taken", () => {
    const typed = { ...chosen, sample: [{ typed: "0.3", emission: 1, absorption: 2 }] };
    expect(JSON.stringify(tidy(typed))).toBe(JSON.stringify(tidy(row(1))));
    expect([chosen, { ...chosen, sample: [] }, { ...chosen, reference: [null] }, {}].map(isYield)).toEqual([true, false, false, false]);
  });
});
