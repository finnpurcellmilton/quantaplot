import { describe, expect, it } from "vitest";
import { landscapeReport, layOut, type Asked, type Landscape } from "../src/core/landscape";
import { overlap, overlapReport } from "../src/core/overlap";
import { findFeatures } from "../src/core/peak";
import { savitzkyGolay, setPrep, type Prep } from "../src/core/prepare";
import { cutIn } from "../src/core/series";
import type { Kind, Spectrum } from "../src/core/types";
import { HC_EV_NM } from "../src/core/units";
import { mainFeature, measureOn, peakReport, peakRows, stokesReport, yieldReport } from "../src/core/working";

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

describe("the \u00b1 of a peak", () => {
  /** In how many of 60 spectra with this many counts at the top the true place lies within the \u00b1, and the usual \u00b1. */
  const within = (f: (nm: number) => number, truth: number, counts: number): [number, number] => {
    const all = seeds(60).map((seed) => {
      const [s, n] = [recorded(f, 0, 1, [480, 950]), normal(seed)];
      s.y = s.y.map((v) => counts * v + Math.sqrt(counts * v + 10) * n());
      return measureOn(s, mainFeature(s, peakRows(s, false))!.feature, "nm", false)!;
    });
    return [all.filter((p) => Math.abs(p.x - truth) <= p.error).length / 60, all.map((p) => p.error).sort((a, b) => a - b)[30]];
  };

  it("counts in how lopsided a broad band can be", () => {
    // from scatter alone it is 2% and 6%
    for (const [at, width, counts] of [[2.02, 0.3, 10000], [1.75, 0.4, 1000]]) {
      const lopsided = (nm: number) => band(nm, at, width);
      let top = 600;
      for (let nm = 600; nm < 720; nm += 0.01) if (lopsided(nm) > lopsided(top)) top = nm;
      expect(within(lopsided, top, counts)[0], `${width} eV`).toBeGreaterThan(0.2);
    }
  });

  it("stays small for a band that is the same on both sides", () => {
    const [share, error] = within((nm) => Math.exp(-4 * Math.LN2 * ((nm - 600) / 45) ** 2), 600, 10000);
    expect(share).toBeGreaterThan(0.68);
    expect(error).toBeLessThan(0.25);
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

describe("a top that the detector cut off", () => {
  const curve = (f: (nm: number) => number, from: number, to: number) => {
    const x = Float64Array.from({ length: to - from + 1 }, (_, i) => from + i);
    return { x, y: x.map(f) };
  };
  const n = normal(5);
  const STEPS: Record<string, Prep> = {
    "a blank taken off": { blank: { name: "solvent", kind: "emission", ...curve(() => 0.004 + 0.0005 * n(), 480, 950), yUnit: "", times: 1 } },
    "corrected for the detector": { response: { name: "curve", ...curve((nm) => 1 + 0.6 * ((nm - 480) / 300) ** 2, 480, 950), xUnit: "nm", divide: false } },
    "corrected for the inner filter": { inner: { name: "absorbance", ...curve((nm) => 0.1 * Math.exp(-(nm - 400) / 80), 400, 950), xUnit: "nm", fixed: 450, cell: 1, path: 1 } },
    smoothed: { smooth: 9 },
    "cut to its band": { smooth: 9, keep: [560, 800] },
  };
  /** Twice as much light at the top as the detector can count. */
  const full = (limit: number) => ({ ...recorded((nm) => Math.min(limit, band(nm, 1.95, 0.25) * 0.4)), id: 1, visible: true });
  const LIMIT = 0.5;

  for (const [step, prep] of Object.entries(STEPS)) {
    it(`is still noticed when the spectrum was ${step}`, () => {
      const [t, good] = [full(LIMIT), full(Infinity)];
      const [from, to] = [t.x[t.y.indexOf(1)], t.x[t.y.lastIndexOf(1)]];
      expect(to - from).toBeGreaterThan(20);
      for (const s of [t, good]) setPrep(s, prep);
      const report = (s: typeof t) => peakReport(s, mainFeature(s, peakRows(s, false))!.feature, false)!;
      expect(report(t).cautions.join(" ")).toContain("probably saturated");
      expect(report(t).steps.join(" ")).toContain(`As recorded, the top is flat from ${from}.0 to ${to}.0 nm`);
      expect(report(t).results[0].value).toBe(`${((from + to) / 2).toFixed(1)} nm`);
      const ask = (s: typeof t) => yieldReport({ sample: [{ emission: s, absorbance: 0.05 }], reference: [{ emission: s, absorbance: 0.05 }], n: 1.33, nRef: 1.33, phiRef: 0.95, background: false }).cautions.join(" ");
      expect(ask(t)).toContain("probably saturated");
      const asked = { trace: t, shape: "gauss" as const, baseline: "none" as const };
      const fit = overlap(asked);
      if (typeof fit === "string") throw new Error(fit);
      expect(overlapReport(asked, fit).cautions.join(" ")).toContain("probably saturated");
      expect(cutIn(t, { take: "top" })).toBe(true);
      // and nothing is said of the same spectrum with less light
      expect(`${report(good).cautions.join(" ")} ${ask(good)}`).not.toContain("saturated");
      expect(cutIn(good, { take: "top" })).toBe(false);
    });
  }

  it("is still noticed on a map of smoothed spectra", () => {
    // the second and the third are too bright
    const rows = [1, 2, 3].map((at) => ({ at, ...curve((nm) => Math.min(1, at * 0.4 * band(nm, 1.95, 0.25)), 480, 950) }));
    const asked: Asked = { rows, kind: "emission", own: "nm", what: "concentration", unit: "mM", shown: "nm", light: "show", heights: "recorded", log: false, swap: false };
    const told = (o: Asked) => landscapeReport(layOut(o) as Landscape, o, { name: "m", simulated: false })!.cautions.join(" ");
    expect(told(asked)).toContain("the detector was at its limit there");
    const smoothed = { ...asked, rows: rows.map((r) => ({ ...r, y: savitzkyGolay(r, 9) })) };
    expect(told(smoothed)).not.toContain("at its limit");
    expect(told({ ...smoothed, rows: smoothed.rows.map((r, i) => ({ ...r, recorded: rows[i].y })) })).toContain("the detector was at its limit there");
  });

  it("isn't looked for in what was cut away", () => {
    // scattered light too strong for the detector, left of the band
    const s = { ...recorded((nm) => Math.min(LIMIT, 40 * band(nm, 2.5, 0.05) + 0.1 * band(nm, 1.9, 0.2))), id: 1, visible: true };
    expect(cutIn(s, { take: "top" })).toBe(true);
    setPrep(s, { keep: [560, 900] });
    expect(cutIn(s, { take: "top" })).toBe(false);
  });
});

describe("a trace that is highest where it ends", () => {
  const said = (s: Spectrum) => peakReport(s, mainFeature(s, peakRows(s, false))!.feature, false)!.cautions.join(" ");
  const small = (nm: number) => 0.1 * band(nm, 2.4, 0.12);

  it("says so for emission that goes on beyond the range", () => {
    for (const at of [1.5, 1.55, 1.62]) expect(said(recorded((nm) => band(nm, at, 0.3) + small(nm), 0.002, 3, [460, 750]))).toMatch(/This trace is highest where it ends, at 7[34]\d nm\. Its strongest band isn\u2019t all there/);
    const s = recorded((nm) => band(nm, 1.55, 0.3) + small(nm), 0.002, 3, [460, 750]);
    const absorption = { ...recorded((nm) => band(nm, 2.55, 0.15), 0.002, 3, [420, 700]), kind: "absorption" as Kind };
    expect(stokesReport(absorption, findFeatures(absorption)[0], s, findFeatures(s)[0])!.cautions.join(" ")).toContain("is highest where it ends");
  });

  it("takes the start of emission and the end of excitation for scattered light first", () => {
    const lamp = (nm: number, at: number) => 25 * Math.exp(-(((nm - at) / 9) ** 2) / 2);
    expect(said(recorded((nm) => band(nm, 2.1, 0.15) + lamp(nm, 450), 0.002, 3, [460, 750]))).toMatch(/highest where it begins, at 46\d nm\. That is often scattered light from the excitation/);
    expect(said({ ...recorded((nm) => band(nm, 2.6, 0.2) + lamp(nm, 610), 0.002, 3, [400, 600]), kind: "excitation" })).toMatch(/highest where it ends, at 59\d nm\. That is often scattered light, close to the wavelength/);
  });

  it("says nothing where the strongest band is there, also on a background or in much noise", () => {
    for (const noise of [0.001, 0.02, 0.1]) expect(said(recorded((nm) => 0.05 + band(nm, 1.95, 0.25), noise, 3, [480, 850]))).not.toContain("highest where it");
    // absorption always rises to short wavelengths
    expect(said({ ...recorded((nm) => 3 * Math.exp(-(nm - 350) / 40) + band(nm, 2.1, 0.12), 0.002, 3, [350, 750]), kind: "absorption" })).not.toContain("highest where it");
  });
});
