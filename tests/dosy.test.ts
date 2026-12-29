import { describe, expect, it } from "vitest";
import { byHDO, checkedBy, coefficientText, conditionsOf, decayOf, diffusionReport, doubtOf, inTens, shareText, sizeOf, withError } from "../src/core/diffusion";
import { areasOf, developDosy, dosyMap, dosySignals, expectedD, factorsOf, fitDecay, gammaOf, kindsOf, massFor, ofHDO, ofWater, radiusOf, timeOf, twoKinds, viscosityOf, type Dosy } from "../src/core/dosy";
import { packSpectrum, unpackSpectrum } from "../src/core/pack";
import { planeCaption, planeTreated } from "../src/core/planetext";
import { dosyWindow } from "../src/core/planeview";
import { solventNamed } from "../src/core/shifts";
import type { Trace } from "../src/core/trace";
import type { Spectrum } from "../src/core/types";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { exampleDosy } from "../src/example-nmr2d";
import { openFolders } from "../src/readers";
import { nmrFolders } from "../src/readers/nmr";
import { noise } from "./make";
import { loose } from "./make-nmr";
import { altered, brukerDosy, stopped } from "./make-nmr2d";

const EXAMPLE = exampleDosy() as Spectrum & { dosy: Dosy };
/** The coefficients that the example was made with, in 10^-10 m²/s. */
const [ESTER, POLYMER, SOLVENT] = [16, 2.2, 23];

/** The time in the exponent, from the gradients themselves: the integral of the square of what they have done so far. */
function byIntegral({ pulse, wait, gap, way, shape, lean = 0 }: Pick<Dosy, "pulse" | "wait" | "gap" | "way" | "shape" | "lean">): number {
  const [n, total] = [200000, wait + pulse + gap];
  const h = total / n;
  const lobes = way === "single" ? [[0, pulse, 1], [wait, pulse, -1]] : [[0, pulse / 2, 1 + lean], [pulse / 2 + gap, pulse / 2, 1 - lean], [wait, pulse / 2, -(1 + lean)], [wait + pulse / 2 + gap, pulse / 2, -(1 - lean)]];
  let [q, sum] = [0, 0];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) * h;
    let g = 0;
    // every pulse has a mean of one times its weight
    for (const [a, long, w] of lobes) if (t >= a && t < a + long) g += shape === "sine" ? (w * Math.PI * Math.sin((Math.PI * (t - a)) / long)) / 2 : w;
    q += (g * h) / 2;
    sum += q * q * h;
    q += (g * h) / 2;
  }
  return sum / pulse ** 2;
}

describe("the equation of diffusion", () => {
  it("uses the right time for each kind of pulses", () => {
    for (const way of ["single", "bipolar"] as const) for (const shape of ["rectangle", "sine"] as const) for (const lean of way === "single" ? [undefined] : [undefined, 0.2]) {
      const d = { pulse: 4e-3, wait: 0.05, gap: way === "single" ? 0 : 3e-4, way, shape, lean };
      expect(Math.abs(timeOf(d) / byIntegral(d) - 1)).toBeLessThan(5e-5);
    }
    // Stejskal and Tanner, for rectangular pulses: the wait less a third of the pulse
    expect(timeOf({ pulse: 3e-3, wait: 0.1, gap: 0, way: "single", shape: "rectangle" })).toBeCloseTo(0.099, 12);
    expect(gammaOf("1H")).toBeCloseTo(2.6752218708e8, -1);
    expect(gammaOf("19F") / gammaOf("1H")).toBeCloseTo(0.9409, 3);
  });

  it("finds one coefficient or two in a decay, with uncertainties that hold", () => {
    const b = Array.from({ length: 16 }, (_, i) => (i / 15) ** 2 * 3e9);
    const one = fitDecay(b, b.map((v) => 5 * Math.exp(-8e-10 * v)))!;
    expect(one.species[0].D).toBeCloseTo(8e-10, 16);
    expect(one.species[0].height).toBeCloseTo(5, 6);
    const two = fitDecay(b, b.map((v) => 3 * Math.exp(-1.2e-9 * v) + Math.exp(-1e-10 * v)), 2)!;
    expect(two.species.map((s) => s.D * 1e10)).toEqual([expect.closeTo(12, 3), expect.closeTo(1, 3)]);
    expect(two.slow!.share).toBeCloseTo(0.25, 5);
    // with noise, about two thirds of all fits lie within one standard deviation
    const next = noise(77);
    const within = Array.from({ length: 200 }, () => fitDecay(b, b.map((v) => Math.exp(-8e-10 * v) + 0.01 * next()))!.species[0]).filter((s) => Math.abs(s.D - 8e-10) < s.error).length / 200;
    expect(within).toBeGreaterThan(0.58);
    expect(within).toBeLessThan(0.8);
    expect(fitDecay([1, 2], [1, 1])).toBeNull();
    expect(fitDecay(b, b.map(() => 0))).toBeNull();
  });

  it("says where two kinds of molecules share a signal, and how much of it is slow", () => {
    const d: Dosy = { ...EXAMPLE.dosy, gradients: Array.from({ length: 16 }, (_, i) => 0.017 + 0.0204 * i), pulse: 4e-3, wait: 0.1 };
    const b = factorsOf(d);
    const next = noise(3);
    const mixed = (free: number, scatter: number) => b.map((v) => free * Math.exp(-7e-10 * v) + (1 - free) * Math.exp(-1e-10 * v) + scatter * next());
    const report = (areas: number[], count: 1 | 2) => diffusionReport(d, { at: 5.35, from: 5.1, to: 5.6 }, { areas, decay: fitDecay(b, areas, count)! }, {});
    // dots with a tenth of free ligand, which one kind makes a D of 1.13 \u00b1 0.02
    const areas = mixed(0.1, 0.002);
    const said = report(areas, 1).cautions[0];
    expect(said).toMatch(/^One kind of molecule doesn\u2019t fit well: the points are 1\.\d% of I_\{0\} off its curve, and 0\.\d+% off that of two kinds\. With two, D is \([67]\.\d+ \u00b1 [\d.]+\) and \((1\.0|0\.9)\d \u00b1 0\.0\d\) \u00d7 10\^\{\u221210\} m\^\{2\}\/s, and \((90|89|91)\.\d \u00b1 0\.\d\)% of the signal belongs to the slower one\. Tick \u201cTwo kinds\u201d to use them\.$/);
    const both = report(areas, 2);
    expect(both.results.at(-1)!.value).toMatch(/^(90|89|91)\.\d \u00b1 0\.\d%$/);
    expect(both.written!.result).toMatch(/, and \((90|89|91)\.\d \u00b1 0\.\d\)% of it belongs to the species that diffuses more slowly\.$/);
    // whoever was told that there are two kinds isn\u2019t told afterwards that one may do as well
    const rough = Array.from({ length: 12 }, () => mixed(0.2, 0.012)).filter((y) => twoKinds(b, y, fitDecay(b, y)) && fitDecay(b, y, 2)!.species.some((q) => q.error > 0.25 * q.D));
    expect(rough.length).toBeGreaterThan(2);
    for (const y of rough) expect(report(y, 2).cautions.join(" ")).not.toContain("One kind may do as well");
    // one kind alone, and one kind in a gradient that is weaker at both ends of the tube
    expect(Array.from({ length: 60 }, () => mixed(0, 0.01)).filter((y) => twoKinds(b, y, fitDecay(b, y)))).toHaveLength(0);
    const along = Array.from({ length: 21 }, (_, i) => 1 - 0.2 * ((i - 10) / 10) ** 2);
    const uneven = b.map((v) => along.reduce((s, g) => s + Math.exp(-2e-10 * v * g * g), 0) + 0.004 * next());
    expect(twoKinds(b, uneven, fitDecay(b, uneven))).toBeUndefined();
    // the share holds the truth within its error in about two of three, also where the two are nearly as fast
    const close = () => b.map((v) => 0.3 * Math.exp(-5e-10 * v) + 0.7 * Math.exp(-2e-10 * v) + 0.002 * next());
    const within = Array.from({ length: 100 }, () => fitDecay(b, close(), 2)!.slow!).filter((q) => Math.abs(q.share - 0.7) < q.error).length / 100;
    expect(within).toBeGreaterThan(0.58);
    expect(within).toBeLessThan(0.8);
    expect([shareText({ share: 0.9012, error: 0.0071 }), shareText({ share: 0.9012, error: 0.031 }), shareText({ share: 0.5, error: 1e-9 })]).toEqual(["90.1 \u00b1 0.7", "90 \u00b1 3", "50.0 \u00b1 0.1"]);
  });

  it("goes from a coefficient to a size and a molar mass", () => {
    // d = kT/(3 pi eta D), worked out by hand for water at 25 °C and D = 1e-10 m²/s
    expect(2 * radiusOf(1e-10, 298.15, 8.9e-4) * 1e9).toBeCloseTo(4.907, 2);
    expect(viscosityOf("CDCl3", 298.15)! * 1e3).toBeCloseTo(0.54, 1);
    expect(viscosityOf("D2O", 298.15)! * 1e3).toBeCloseTo(1.1, 1);
    expect(viscosityOf("something", 298)).toBeUndefined();
    const eta = viscosityOf("CDCl3", 298.15)!;
    for (const mass of [80, 165, 900]) expect(massFor(expectedD(mass, 298.15, eta, 120.38), 298.15, eta, 120.38)).toBeCloseTo(mass, 3);
    const c = conditionsOf(EXAMPLE.dosy, { temperature: "", viscosity: "" });
    expect(c).toMatchObject({ temperature: 298.15, known: true });
    expect(sizeOf(1.6e-9, EXAMPLE.dosy, c).mass!).toBeGreaterThan(140);
    expect(sizeOf(1.6e-9, EXAMPLE.dosy, c).mass!).toBeLessThan(190);
    // a viscosity that was typed is that of a solution, for which the estimate of the mass doesn't hold
    const typed = conditionsOf(EXAMPLE.dosy, { temperature: "300", viscosity: "0.8" });
    expect(typed).toEqual({ temperature: 300, viscosity: 8e-4 });
    expect(sizeOf(1.6e-9, EXAMPLE.dosy, typed).mass).toBeUndefined();
    expect(sizeOf(1e-9, EXAMPLE.dosy, {})).toEqual({});
  });

  it("writes coefficients with their uncertainty", () => {
    expect(coefficientText(8.213e-10, 4e-12)).toBe("(8.21 \u00b1 0.04) \u00d7 10^{\u221210}");
    expect(coefficientText(8.213e-10, 1.3e-12)).toBe("(8.213 \u00b1 0.013) \u00d7 10^{\u221210}");
    expect(coefficientText(1.902e-9)).toBe("1.90 \u00d7 10^{\u22129}");
    expect([1.9e-9, 8.2e-10].map(inTens)).toEqual(["19.0", "8.20"]);
    expect(withError(1.522e-9, 3e-14)).toBe("15.22 \u00b1 0.01");
    expect(withError(1.522e-9, 1.2e-10)).toBe("15.2 \u00b1 1.2");
  });
});

describe("solvents", () => {
  it("knows how viscous heavy water and hot water are", () => {
    const off = (s: string, celsius: number, right: number) => Math.abs((1000 * viscosityOf(s, celsius + 273.15)!) / right - 1);
    // D2O at 0.1 MPa, worked out with the equation of IAPWS R17-20
    for (const [t, eta] of [[5, 1.9807], [10, 1.6691], [25, 1.0928], [40, 0.7836], [60, 0.5498], [80, 0.4132], [100, 0.3262]]) expect(off("D2O", t, eta), `D2O at ${t} \u00b0C`).toBeLessThan(0.002);
    // H2O, from table 7 of Kestin and others (1978)
    const ofLight = (t: number) => 1000 * ofWater(t + 273.15);
    for (const [t, eta] of [[-8, 2.421], [5, 1.5193], [20, 1.002], [40, 0.6527], [60, 0.467], [75, 0.3785], [90, 0.315], [100, 0.2821], [105, 0.2678]]) expect(Math.abs(ofLight(t) / eta - 1), `H2O at ${t} \u00b0C`).toBeLessThan(0.0005);
    // heavy water that is ice or steam has no viscosity here
    expect([250, 450].map((t) => viscosityOf("D2O", t))).toEqual([undefined, undefined]);
  });

  it("cites the viscosity that it took", () => {
    const decay = { species: [{ D: 1e-9, error: 1e-12, height: 1 }], fitted: [], scatter: 0.001 };
    const cited = (solvent: string, viscosity = "") => {
      const d = { ...EXAMPLE.dosy, solvent };
      const r = diffusionReport(d, { at: 3.64, from: 3.6, to: 3.68 }, { areas: [1, 0.5, 0.2], decay }, conditionsOf(d, { temperature: "", viscosity }));
      return { all: r.sources.map((s) => s.text.split(",")[0]).slice(2), written: r.written!.method[1].cites?.map((s) => s.text.split(",")[0]), mass: r.results.some((q) => q.name === "Molar mass") };
    };
    // the estimate of the molar mass has a source of its own
    expect(cited("CDCl3")).toEqual({ all: ["R. Evans"], written: ["R. Evans"], mass: true });
    expect(cited("D2O")).toEqual({ all: ["M. J. Assael", "R. Evans"], written: ["M. J. Assael"], mass: true });
    expect(cited("H2O/D2O")).toEqual({ all: ["J. Kestin", "M. J. Assael", "R. Evans"], written: ["J. Kestin", "M. J. Assael"], mass: true });
    expect(cited("CDCl3", "0.8")).toEqual({ all: [], written: undefined, mass: false });
  });

  it("compares HDO with what it is in pure heavy water", () => {
    // Longsworth, in table I of Mills (1973)
    for (const [t, D] of [[5, 1.034e-9], [25, 1.902e-9], [45, 3.027e-9]]) expect(Math.abs(ofHDO(t + 273.15)! / D - 1), `${t} \u00b0C`).toBeLessThan(0.001);
    expect([270, 350].map(ofHDO)).toEqual([undefined, undefined]);
    const signal = (at: number, D: number, area = 1) => ({ at, from: at - 0.05, to: at + 0.05, areas: [area, area / 2], decay: { species: [{ D: D * 1e-10, error: 1e-12, height: area }], fitted: [], scatter: 0.001 } });
    const d: Dosy = { ...EXAMPLE.dosy, solvent: "D2O" };
    const at = (temperature: string, viscosity = "") => conditionsOf(d, { temperature, viscosity });
    const ethanol = [signal(1.07, 8.2, 3), signal(3.5, 7.1)];
    const slow = checkedBy(d, [...ethanol, signal(4.7, 15.2, 2)], at("298.15"))!;
    expect(doubtOf(d, slow)).toBe("HDO, at 4.70 ppm, has D = 15.2 here, and 19.0 \u00d7 10^{\u221210} m^{2}/s in pure D_{2}O at 25 \u00b0C. Either the gradients are 11% weaker than the file says, or the sample is more viscous than D_{2}O. Both make diameters 25% too large, and molar masses too high. Calibrating with HDO corrects them.");
    expect(doubtOf({ ...d, guessed: "strength" }, slow)).toContain("weaker than the usual ones that were taken, or");
    expect(doubtOf(d, { ...slow, D: 22e-10 })).toContain("Either the gradients are 8% stronger than the file says, which calibrating with HDO corrects, or the liquid moved in the tube (convection), which it doesn\u2019t. Both make diameters 14% too small.");
    // it is faster in a warmer tube, and its signal is elsewhere
    const warm = checkedBy(d, [...ethanol, signal(4.64, 25.2, 2)], at("310.15"))!;
    expect([warm.at, doubtOf(d, warm)]).toEqual([4.64, undefined]);
    // not without a temperature, in another solvent, once it was calibrated, or with the viscosity of the sample itself
    const hdo = [...ethanol, signal(4.7, 15.2, 2)];
    expect(checkedBy({ ...d, temperature: undefined }, hdo, conditionsOf({ ...d, temperature: undefined }, { temperature: "", viscosity: "" }))).toBeUndefined();
    expect(checkedBy({ ...d, solvent: "CDCl3" }, hdo, at("298.15"))).toBeUndefined();
    expect(checkedBy({ ...d, how: { ...d.how, strength: 0.9 } }, hdo, at("298.15"))).toBeUndefined();
    expect(checkedBy(d, hdo, at("298.15", "1.3"))).toBeUndefined();
    // the water was suppressed, and a proton of the sugar stands at its place
    expect(checkedBy(d, [signal(3.5, 5.6, 5), signal(3.8, 5.7, 5), signal(4.65, 5.8)], at("298.15"))).toBeUndefined();

    const report = (checked: typeof slow) => diffusionReport(d, ethanol[0], { areas: ethanol[0].areas, decay: ethanol[0].decay }, at("298.15"), checked);
    expect(report(slow).cautions).toContain(doubtOf(d, slow));
    const right = report({ ...slow, D: 18.6e-10 });
    expect(right.steps).toContain("HDO, at 4.70 ppm, has D = 18.6 \u00d7 10^{\u221210} m^{2}/s in this spectrum. In pure D_{2}O at 25 \u00b0C it is 19.0.");
    expect(right.cautions.join(" ")).not.toMatch(/HDO|as good as the calibration/);
    expect(right.sources.map((s) => s.text)).toContain("R. Mills, J. Phys. Chem., 1973, 77, 685\u2013688");
    // and what it says once HDO has set the gradients
    const set: Dosy = { ...d, how: { ...d.how, strength: 0.895, scaledBy: byHDO(slow) } };
    expect(set.how.scaledBy).toBe("HDO at 4.70 ppm, taken as D = 1.90 \u00d7 10^{\u22129} m^{2}/s at 25 \u00b0C");
    expect(diffusionReport(set, ethanol[0], { areas: ethanol[0].areas, decay: ethanol[0].decay }, at("298.15")).steps).toContain(`The gradients are taken as 89.5% of what the file says, from ${set.how.scaledBy}.`);
    const treated = planeTreated([{ ...EXAMPLE, dosy: set }]).find((s) => s.text.includes("calibrated"))!;
    expect([treated.text, treated.cites?.length]).toEqual([`The gradients were calibrated with ${set.how.scaledBy!.replace("D = ", "~{D} = ")}.`, 1]);
  });

  it("knows water with a tenth of heavy water from heavy water", () => {
    const at = (s: string, t: number) => 1000 * viscosityOf(s, t)!;
    expect(at("D2O", 298.15)).toBeCloseTo(1.093, 2);
    // 0.890 mPa s for H2O at 25 \u00b0C, and 0.653 at 40 \u00b0C
    expect((at("H2O/D2O", 298.15) - 0.1 * at("D2O", 298.15)) / 0.9).toBeCloseTo(0.89, 3);
    expect((at("H2O/D2O", 313.15) - 0.1 * at("D2O", 313.15)) / 0.9).toBeCloseTo(0.653, 3);
    for (const name of ["H2O+D2O", "90% H2O, 10% D2O", "H2O/D2O (9:1)", "Water"]) expect(`${name} ${solventNamed(name)}`).toBe(`${name} H2O/D2O`);
    for (const [name, is] of [["D2O", "D2O"], ["Chloroform-d 90vol%", "CDCl3"], ["CDCl3 + 0.03% TMS", "CDCl3"], ["CDCl3 99.8%", "CDCl3"], ["MeOD", "CD3OD"], ["D2O_salt", "D2O"], ["CDCl3/CD3OD", undefined], ["None", undefined], ["something", undefined]]) expect(`${name} ${solventNamed(name)}`).toBe(`${name} ${is}`);
    const c = conditionsOf({ ...EXAMPLE.dosy, solvent: "H2O/D2O" }, { temperature: "298.15", viscosity: "" });
    const fit = decayOf(EXAMPLE.dosy, developDosy(EXAMPLE.dosy), 3.6, 3.68, 1);
    const report = diffusionReport({ ...EXAMPLE.dosy, solvent: "H2O/D2O" }, { at: 3.64, from: 3.6, to: 3.68 }, { ...fit, decay: fit.decay! }, c);
    expect(report.steps.join(" ")).toContain("that of a mixture of 90% H_{2}O and 10% D_{2}O");
    expect(report.sources.map((s) => s.url)).toContain("https://doi.org/10.1063/1.555581");
  });

  it("writes the corrected time of the sequence Oneshot as it is worked out", () => {
    const d: Dosy = { ...EXAMPLE.dosy, lean: 0.2 };
    const fit = decayOf(d, developDosy(d), 3.6, 3.68, 1);
    const text = diffusionReport(d, { at: 3.64, from: 3.6, to: 3.68 }, { ...fit, decay: fit.decay! }, {}).steps.join(" ");
    expect(text).toContain("\u0394\u2032 = \u0394 \u2212 (2 \u2212 \u03b1^{2})\u03b4/6 \u2212 (1 \u2212 \u03b1^{2})\u03c4/2 = ");
    expect(text).toContain("\u03b1 = 0.2");
  });
});

describe("a diffusion experiment", () => {
  const rows = developDosy(EXAMPLE.dosy);

  it("doesn\u2019t make a kind of molecule of a faint peak with an uncertain coefficient", () => {
    const peak = (x: number, D: number, error: number, height: number) => ({ x, D: D * 1e-10, error: error * 1e-10, height });
    const kinds = kindsOf([peak(7.86, 16, 0.02, 100), peak(7.84, 20.9, 3.7, 1.5), peak(4.31, 15.9, 0.05, 60), peak(3.64, 2.2, 0.01, 90), peak(3.66, 1.6, 0.4, 1)]);
    expect(kinds.map((k) => [Math.round(k.D * 1e11) / 10, k.peaks.length])).toEqual([[16, 3], [2.2, 2]]);
  });

  it("counts the lines of one multiplet as one kind, and kinds that scatter over each other as one", () => {
    const peak = (x: number, D: number, error: number, height: number) => ({ x, D: D * 1e-10, error: error * 1e-10, height });
    // 7 Hz apart at 400 MHz, with a neighbour under one of them
    const lines = [peak(1.2, 6, 0.02, 10), peak(1.2175, 6.45, 0.02, 20), peak(1.235, 6.1, 0.02, 10)];
    expect(kindsOf(lines, 400)).toHaveLength(1);
    expect(kindsOf([lines[0], { ...lines[1], x: 3 }], 400)).toHaveLength(2);
    // far apart in speed is another molecule, however near its signal is
    expect(kindsOf([peak(1.2, 6, 0.02, 10), peak(1.21, 12, 0.02, 9)], 400)).toHaveLength(2);
  });

  it("isn\u2019t blind to a sample beside a solvent that is hundreds of times taller", () => {
    const n = 4000;
    const x = Float64Array.from({ length: n }, (_, k) => (10 * k) / n);
    const line = (at: number, high: number) => (v: number) => high / (1 + ((v - at) / 0.004) ** 2);
    const row = (d: number) => x.map((v) => line(4.78, 1000 * d ** 4)(v) + line(2.1, 6 * d)(v));
    const d: Dosy = { ...EXAMPLE.dosy, solvent: "D2O", gradients: [0.05, 0.1, 0.2, 0.3] };
    const rows = { x, y: [1, 0.98, 0.93, 0.85].map(row), phase: { zero: 0, first: 0 }, noise: 0.01 };
    expect(dosySignals(d, rows).some((s) => Math.abs(s.at - 2.1) < 0.01)).toBe(true);
    expect(dosyMap(d, rows).peaks.some((p) => Math.abs(p.x - 2.1) < 0.01)).toBe(true);
    // both sides of a signal end at the same height
    const s = dosySignals(d, rows).find((q) => Math.abs(q.at - 2.1) < 0.01)!;
    expect(Math.abs(s.at - s.from - (s.to - s.at))).toBeLessThan(0.006);
  });

  it("finds the coefficients that the example was made with", () => {
    const map = dosyMap(EXAMPLE.dosy, rows);
    const kinds = kindsOf(map.peaks).map((k) => k.D * 1e10);
    expect(kinds.length).toBe(3);
    [SOLVENT, ESTER, POLYMER].forEach((D, i) => expect(Math.abs(kinds[i] / D - 1)).toBeLessThan(0.01));
    const signals = dosySignals(EXAMPLE.dosy, rows);
    const at = (ppm: number) => signals.find((s) => ppm > s.from && ppm < s.to)!;
    for (const [ppm, D] of [[7.86, ESTER], [6.63, ESTER], [3.64, POLYMER], [1.36, ESTER], [7.26, SOLVENT]]) expect(Math.abs(at(ppm).decay!.species[0].D * 1e10 - D)).toBeLessThan(0.02 * D);
    const w = dosyWindow(EXAMPLE.dosy, rows, map);
    expect(w.x[0]).toBeGreaterThan(0.5);
    expect(w.y[0]).toBeLessThan(Math.log10(2.2e-10));
    expect(w.y[1]).toBeGreaterThan(Math.log10(2.3e-9));
    expect(map.sheet.y).toEqual(w.y);
  });

  it("measures the areas in every spectrum", () => {
    const areas = areasOf(rows, 3.5, 3.8);
    const b = factorsOf(EXAMPLE.dosy);
    expect(areas.length).toBe(16);
    expect(Math.abs(areas[15] / areas[0] / Math.exp(-2.2e-10 * (b[15] - b[0])) - 1)).toBeLessThan(0.02);
  });

  it("gives other coefficients after a calibration", () => {
    const d: Dosy = { ...EXAMPLE.dosy, how: { ...EXAMPLE.dosy.how, strength: 0.9 } };
    const { decay } = decayOf(d, developDosy(d), 3.5, 3.8, 1);
    expect(decay!.species[0].D * 1e10 * 0.81).toBeCloseTo(POLYMER, 1);
  });

  it("writes the working, a caption and the methods", () => {
    const [from, to] = [7.7, 8];
    const fit = decayOf(EXAMPLE.dosy, rows, from, to, 1);
    const r = diffusionReport(EXAMPLE.dosy, { at: 7.86, from, to }, { areas: fit.areas, decay: fit.decay! }, conditionsOf(EXAMPLE.dosy, { temperature: "", viscosity: "" }));
    const text = r.steps.join(" ");
    expect(text).toContain("The signal at 7.86 ppm was integrated from 8.00 to 7.70 ppm in each of the 16 spectra.");
    expect(text).toContain("\u0394 = 50 ms, \u03b4 = 2 ms");
    expect(r.results.map((v) => v.name)).toEqual(["D", "Diameter", "Molar mass"]);
    expect(r.cautions.join(" ")).toContain("Convection");
    expect(r.sources.length).toBe(3);
    expect(planeCaption([EXAMPLE], { sample: "[sample]", medium: "[solvent]" })).toBe("^{1}H DOSY spectrum of ethyl 4-aminobenzoate and poly(ethylene glycol) in CDCl_{3} (400 MHz, simulated).");
    const treated = planeTreated([EXAMPLE]).map((s) => s.text).join(" ");
    expect(treated).toContain("The FIDs were multiplied by an exponential window function (line broadening 1 Hz) and Fourier transformed. The spectra were phase-corrected with the same phase, and a polynomial baseline was subtracted from each.");
    expect(treated).toContain("the Stejskal\u2013Tanner equation, ~{I} = ~{I}_{0} exp(\u2212~{D}(~{\u03b3g\u03b4})^{2}~{\u0394}\u2032), to the 16 spectra, with gradient strengths ~{g} from 1.0 to 45.7 G/cm (mean over the pulse), a total gradient pulse length ~{\u03b4} of 2 ms and a diffusion time ~{\u0394} of 50 ms. ~{\u0394}\u2032 is ~{\u0394} corrected for the finite length of bipolar pairs of rectangular gradient pulses.");
    const single: Spectrum = { ...EXAMPLE, dosy: { ...EXAMPLE.dosy, way: "single", shape: "sine" } };
    expect(planeTreated([single]).map((s) => s.text).join(" ")).toContain("a gradient pulse length ~{\u03b4} of 2 ms and a diffusion time ~{\u0394} of 50 ms. ~{\u0394}\u2032 is ~{\u0394} corrected for the finite length of single half-sine gradient pulses.");
  });

  it("is saved with its signals and settings", async () => {
    const s: Spectrum = { ...EXAMPLE, dosy: { ...EXAMPLE.dosy, how: { ...EXAMPLE.dosy.how, strength: 0.95, scaledBy: "HDO", moved: 0.02 } } };
    const work = { pictures: [], controls: {}, view: { group: "dosy 1H", unit: "ppm", normalise: "none", normaliseChosen: false }, structures: [], measure: {} };
    const saved = writeWork({ ...work, traces: [await packSpectrum({ ...s, id: 1, visible: true } as Trace)] } as StoredWork, "0");
    const back = await unpackSpectrum(readWork(saved).traces[0]);
    expect(back.dosy).toEqual(s.dosy);
    const odd = JSON.parse(saved);
    // times that nobody knows don't take the rest with them
    Object.assign(odd.traces[0].dosy, { pulse: 0, guessed: true });
    expect(readWork(JSON.stringify(odd)).traces[0].dosy).toMatchObject({ unknown: ["pulse"], pulse: 2e-3, guessed: "steps" });
    odd.traces[0].dosy.gradients = ["1", 2];
    expect(readWork(JSON.stringify(odd)).traces[0].dosy).toBeUndefined();
    expect(readWork(JSON.stringify(odd)).traces[0].warnings.join()).toContain("only an outline");
  });
});

describe("folders of diffusion experiments", () => {
  const open = async (files: Record<string, Uint8Array>) => {
    const got = await openFolders(nmrFolders(loose({ "mix/7": files })).folders);
    if (!("traces" in got)) throw new Error("no traces");
    return got.traces[0] as Spectrum & { dosy: Dosy };
  };

  it("takes the pulses and the list of gradients from the settings", async () => {
    const s = await open(brukerDosy(EXAMPLE.dosy));
    const { fid, how, ...about } = EXAMPLE.dosy;
    expect(how.flat).toBe(true);
    expect(s.dosy).toMatchObject({ ...about, gradients: about.gradients.map((g) => expect.closeTo(g, 7)), gap: expect.closeTo(about.gap, 9) });
    expect(s.dosy.fid.points).toBe(fid.points);
    expect(s.warnings).toEqual([]);
    const kinds = kindsOf(dosyMap(s.dosy, developDosy(s.dosy)).peaks).map((k) => k.D * 1e10);
    [SOLVENT, ESTER, POLYMER].forEach((D, i) => expect(Math.abs(kinds[i] / D - 1)).toBeLessThan(0.01));
    expect((await open(brukerDosy(EXAMPLE.dosy, { sine: true }))).dosy.shape).toBe("sine");
  });

  it("says when the strengths of the gradients are only guessed", async () => {
    const s = await open(brukerDosy(EXAMPLE.dosy, { list: false }));
    expect(s.dosy.guessed).toBe("steps");
    expect(s.warnings[0]).toContain("no list of gradients (difflist)");
    // the usual range of a usual probe, which the example was made with
    expect(s.dosy.gradients[0]).toBeCloseTo(0.0241, 3);
    expect(s.dosy.gradients[15]).toBeCloseTo(0.457, 3);
    // the methods don't give them as if they had been read, until something known was measured
    const said = (d: Dosy) => planeTreated([{ ...s, dosy: d }]).map((q) => q.text).join(" ");
    expect(said(s.dosy)).toContain("with gradient strengths ~{g} from [weakest] to [strongest] G/cm");
    expect(said({ ...s.dosy, how: { ...s.dosy.how, strength: 1.1, scaledBy: "HDO" } })).toContain("with gradient strengths ~{g} from 2.6 to 50.3 G/cm");
  });

  it("takes the steps of the gradients from TopSpin\u2019s ramp", async () => {
    const steps = Array.from({ length: 16 }, (_, i) => Math.sqrt(0.01 + (0.63 * i) / 15));
    const ramp = new TextEncoder().encode(`##TITLE= Difframp\n##NPOINTS= 16\n##XYDATA= (X++(Y..Y))\n${steps.map((v) => v.toFixed(6)).join("\n")}\n##END=\n`);
    const s = await open({ ...brukerDosy(EXAMPLE.dosy, { list: false }), Difframp: ramp });
    expect(s.dosy.guessed).toBe("strength");
    expect(s.dosy.gradients).toHaveLength(16);
    for (const [i, g] of s.dosy.gradients.entries()) expect(g / s.dosy.gradients[0]).toBeCloseTo(steps[i] / steps[0], 4);
    expect(s.warnings.join()).toContain("not how strong the probe makes them");
  });

  it("fits only what was recorded before an experiment was stopped", async () => {
    const s = await open(stopped(brukerDosy(EXAMPLE.dosy), 11, 16));
    expect(s.dosy.gradients).toHaveLength(11);
    expect(s.warnings.join()).toContain("stopped after 11 of 16 gradient strengths");
    const kinds = kindsOf(dosyMap(s.dosy, developDosy(s.dosy)).peaks, 400).map((k) => k.D * 1e10);
    [SOLVENT, ESTER, POLYMER].forEach((D, i) => expect(Math.abs(kinds[i] / D - 1)).toBeLessThan(0.02));
    await expect(open(stopped(brukerDosy(EXAMPLE.dosy), 2, 16))).rejects.toThrow("has only 2 spectra in it, and a fit needs three");
  });

  it("opens an experiment whose times aren\u2019t in the settings, and leaves gaps for them", async () => {
    const zero = (files: Record<string, Uint8Array>, key: string, at: number) => altered(files, "acqus", (q) => q.replace(new RegExp(`(##\\$${key}= \\(0\\.\\.63\\)\\n)([^\\n]*)`), (_, head: string, list: string) => head + list.split(" ").map((v, i) => (i === at ? "0" : v)).join(" ")));
    const s = await open(zero(zero(brukerDosy(EXAMPLE.dosy), "P", 30), "D", 20));
    expect(s.dosy.unknown).toEqual(["pulse", "wait"]);
    expect(s.warnings.join()).toContain("how long the gradient pulses are (P30) and how long the molecules had to move (D20), so usual values were taken");
    expect(planeTreated([s]).map((q) => q.text).join(" ")).toContain("gradient pulse length ~{\u03b4} of [pulse length] and a diffusion time ~{\u0394} of [diffusion time]");
    expect(timeOf(s.dosy)).toBeGreaterThan(0);
  });

  it("reads the shape of the pulses from the settings of older versions, and knows more names of programs", async () => {
    const old = altered(brukerDosy(EXAMPLE.dosy), "acqus", (q) => q.replace(/##\$GPNAM= \(0\.\.31\)\n[^\n]*/, "##$GPNAM6= <sine.100>"));
    expect((await open(old)).dosy.shape).toBe("sine");
    for (const pulses of ["stegs1s", "stebpgp1s", "ledgp2s", "ledbpgs2s", "dstebpgp3s", "diffSte"]) expect((await open(altered(brukerDosy(EXAMPLE.dosy, { list: false }), "acqus", (q) => q.replace("ledbpgp2s", pulses)))).dosy).toBeDefined();
  });
});
