import { describe, expect, it } from "vitest";
import { coefficientText, conditionsOf, decayOf, diffusionReport, inTens, sizeOf, slowShare, withError } from "../src/core/diffusion";
import { areasOf, developDosy, dosyMap, dosySignals, expectedD, factorsOf, fitDecay, gammaOf, kindsOf, massFor, radiusOf, timeOf, viscosityOf, type Dosy } from "../src/core/dosy";
import { packSpectrum, unpackSpectrum } from "../src/core/pack";
import { planeCaption, planeTreated } from "../src/core/planetext";
import { dosyWindow } from "../src/core/planeview";
import type { Trace } from "../src/core/trace";
import type { Spectrum } from "../src/core/types";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { exampleDosy } from "../src/example-nmr2d";
import { openFolders } from "../src/readers";
import { nmrFolders } from "../src/readers/nmr";
import { noise } from "./make";
import { loose } from "./make-nmr";
import { brukerDosy } from "./make-nmr2d";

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
    expect(slowShare(two.species)).toBeCloseTo(0.25, 5);
    // with noise, about two thirds of all fits lie within one standard deviation
    const next = noise(77);
    const within = Array.from({ length: 200 }, () => fitDecay(b, b.map((v) => Math.exp(-8e-10 * v) + 0.01 * next()))!.species[0]).filter((s) => Math.abs(s.D - 8e-10) < s.error).length / 200;
    expect(within).toBeGreaterThan(0.58);
    expect(within).toBeLessThan(0.8);
    expect(fitDecay([1, 2], [1, 1])).toBeNull();
    expect(fitDecay(b, b.map(() => 0))).toBeNull();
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

describe("a diffusion experiment", () => {
  const rows = developDosy(EXAMPLE.dosy);

  it("doesn\u2019t make a kind of molecule of a faint peak with an uncertain coefficient", () => {
    const peak = (x: number, D: number, error: number, height: number) => ({ x, D: D * 1e-10, error: error * 1e-10, height });
    const kinds = kindsOf([peak(7.86, 16, 0.02, 100), peak(7.84, 20.9, 3.7, 1.5), peak(4.31, 15.9, 0.05, 60), peak(3.64, 2.2, 0.01, 90), peak(3.66, 1.6, 0.4, 1)]);
    expect(kinds.map((k) => [Math.round(k.D * 1e11) / 10, k.peaks.length])).toEqual([[16, 3], [2.2, 2]]);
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
    expect(planeCaption([EXAMPLE], { sample: "[sample]", medium: "[solvent]" })).toBe("^{1}H DOSY spectrum of Ethyl 4-aminobenzoate and poly(ethylene glycol) in CDCl_{3} (400 MHz, simulated).");
    expect(planeTreated([EXAMPLE]).map((s) => s.text).join(" ")).toContain("to the 16 spectra, with gradients g from 1.0 to 45.7 G/cm (mean over the pulse), \u03b4 = 2 ms and \u0394 = 50 ms.");
  });

  it("is saved with its signals and settings", async () => {
    const s: Spectrum = { ...EXAMPLE, dosy: { ...EXAMPLE.dosy, how: { ...EXAMPLE.dosy.how, strength: 0.95, scaledBy: "HDO", moved: 0.02 } } };
    const work = { pictures: [], controls: {}, view: { group: "dosy 1H", unit: "ppm", normalise: "none", normaliseChosen: false }, structures: [], measure: {} };
    const saved = writeWork({ ...work, traces: [await packSpectrum({ ...s, id: 1, visible: true } as Trace)] } as StoredWork, "0");
    const back = await unpackSpectrum(readWork(saved).traces[0]);
    expect(back.dosy).toEqual(s.dosy);
    const odd = JSON.parse(saved);
    odd.traces[0].dosy.gradients = ["1", 2];
    expect(readWork(JSON.stringify(odd)).traces[0].dosy).toBeUndefined();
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
    expect(s.dosy.guessed).toBe(true);
    expect(s.warnings[0]).toContain("no list of gradients (difflist)");
    // the usual range of a usual probe, which the example was made with
    expect(s.dosy.gradients[0]).toBeCloseTo(0.0241, 3);
    expect(s.dosy.gradients[15]).toBeCloseTo(0.457, 3);
  });
});
