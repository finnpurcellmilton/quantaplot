import { describe, expect, it } from "vitest";
import { findFeatures } from "../src/core/peak";
import type { Kind, Spectrum } from "../src/core/types";
import { HC_EV_NM } from "../src/core/units";
import { mainFeature, measureOn, peakReport, peakRows, stokesReport } from "../src/core/working";

/* Where a peak is and how wide it is, in nm and in eV, also with noise, beside another band, and at the end of a trace. */

const normal = (seed: number) => {
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
};
/** What a band that is a Gaussian in photons per eV gives in counts per nm. */
const band = (nm: number, at: number, width: number, high = 1) => high * Math.exp(-4 * Math.LN2 * ((HC_EV_NM / nm - at) / width) ** 2) * (1000 / nm) ** 2;
/** The tallest reading is 1 without noise. */
const recorded = (f: (nm: number) => number, noise = 0, seed = 1, [from, to] = [480, 950], kind: Kind = "emission"): Spectrum => {
  const x = Float64Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const [clean, n] = [x.map(f), normal(seed)];
  const top = Math.max(...clean);
  return { name: "s", source: "s", kind, x, y: clean.map((v) => v / top + noise * n()), xUnit: "nm", yUnit: "", warnings: [] };
};
const seeds = (n: number) => Array.from({ length: n }, (_, i) => 101 + 37 * i);

describe("broad emission", () => {
  const dots = (nm: number) => band(nm, 1.8, 0.35);

  it("has its peak in eV read as well as that in nm, whatever the noise", () => {
    // rescaling moves the top by 24 meV, and the search for it used to end at the first wiggle on the way
    for (const [noise, most] of [[0.003, 2], [0.01, 3], [0.03, 7]]) {
      const off = seeds(30).map((seed) => {
        const s = recorded(dots, noise, seed);
        const main = mainFeature(s, peakRows(s, false))!;
        expect(measureOn(s, main.feature, "eV", false)!.fitted, `seed ${seed}`).toBeGreaterThan(50);
        expect(Math.abs(main.energy!.fwhm! / 0.35 - 1), `width, seed ${seed}`).toBeLessThan(0.05);
        return 1000 * (main.energy!.x - 1.8);
      });
      expect(Math.max(...off.map(Math.abs)), `noise ${noise}`).toBeLessThan(most);
      expect(Math.abs(off.reduce((a, b) => a + b, 0) / off.length), `noise ${noise}`).toBeLessThan(most / 5);
    }
  });

  it("keeps its width with much noise", () => {
    // the smooth curve is then higher than the peak itself, which used to pass for a taller band beside it
    for (const seed of seeds(40)) {
      const s = recorded(dots, 0.05, seed);
      const main = mainFeature(s, peakRows(s, false))!;
      expect([main.own.fwhm, main.energy!.fwhm], `seed ${seed}`).not.toContain(undefined);
    }
  });
});

describe("a small band beside a taller one", () => {
  it("keeps its own place in eV where noise could hide the dip between them", () => {
    let listed = 0;
    for (const seed of seeds(40)) {
      const s = recorded((nm) => band(nm, 2.51, 0.26, 0.41) + band(nm, 2.9, 0.098, 0.05), 0.029, seed, [400, 700]);
      const small = peakRows(s, false).find((r) => Math.abs(HC_EV_NM / r.own.x - 2.9) < 0.05);
      if (!small) continue;
      listed++;
      expect(Math.abs(small.energy!.x - 2.9), `seed ${seed}`).toBeLessThan(0.05);
    }
    expect(listed).toBeGreaterThan(20);
  });

  it("gets no energy where it has no highest point left after rescaling", () => {
    // two clear peaks in nm. Per eV the red one is so much taller that the other is only a shoulder on it
    const s = recorded((nm) => band(nm, 1.7, 0.15) + band(nm, 1.9, 0.3, 0.6), 0.0005);
    const [small, tall] = peakRows(s, false);
    expect([small.own.x, tall.own.x].map(Math.round)).toEqual([649, 723]);
    expect(small.energy).toBeUndefined();
    expect(tall.energy!.x).toBeCloseTo(1.7, 1);
    expect(peakReport(s, small.feature, false)!.steps.join(" ")).toContain("no highest point of its own");
    const absorption = recorded((nm) => band(nm, 2.1, 0.2), 0, 1, [480, 950], "absorption");
    expect(stokesReport(absorption, findFeatures(absorption)[0], s, small.feature)).toBeNull();
    expect(stokesReport(absorption, findFeatures(absorption)[0], s, tall.feature)).not.toBeNull();
  });
});
