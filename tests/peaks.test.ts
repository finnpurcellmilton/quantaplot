import { describe, expect, it } from "vitest";
import { landscapeReport, layOut, type Asked, type Landscape } from "../src/core/landscape";
import { overlap, overlapReport } from "../src/core/overlap";
import { findFeatures } from "../src/core/peak";
import { savitzkyGolay, setPrep, type Prep } from "../src/core/prepare";
import { cutIn } from "../src/core/series";
import type { Kind, Spectrum } from "../src/core/types";
import { HC_EV_NM } from "../src/core/units";
import { lastLight, mainFeature, measureOn, peakReport, peakRows, stokesReport, yieldReport } from "../src/core/working";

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

describe("the list of peaks", () => {
  // a band, and a shoulder on the slope of another one. `strong` is higher than any absorbance that wasn't multiplied
  const s = recorded((nm) => band(nm, 1.9, 0.12, 0.4) + band(nm, 2.4, 0.15, 0.25) + band(nm, 2.7, 0.5), 0.001);
  const strong = { ...s, kind: "absorption" as Kind, y: s.y.map((v) => 8 * v) };

  it("is worked out once for the same readings", () => {
    const [list, renamed] = [findFeatures(s), { ...s, name: "another name" }];
    expect(list).toHaveLength(1);
    expect(findFeatures(renamed)).toBe(list);
  });

  it("is worked out again when they stand for something else", () => {
    const others: [string, Spectrum & { prep?: Prep }, Partial<Spectrum> & { prep?: Prep }][] = [
      ["kind", s, { kind: "absorption" }],
      ["unit", { ...s, kind: "absorption" }, { xUnit: "raman" }],
      ["axis", s, { x: s.x.map((v) => v + 100) }],
      ["dilution", strong, { prep: { times: 10 } }],
    ];
    for (const [what, t, change] of others) {
      const [first, then] = [findFeatures(t), findFeatures({ ...t, ...change })];
      expect(then, what).not.toEqual(first);
      // a copy of the readings, for which nothing can have been kept
      expect(then, what).toEqual(findFeatures({ ...t, ...change, y: t.y.slice() }));
      expect(findFeatures(t), what).toEqual(first);
    }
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

describe("a spectrum that was smoothed on the page", () => {
  const smoothed = (s: Spectrum, over: number) => {
    const t = { ...s, id: 1, visible: true };
    setPrep(t, { smooth: over });
    return t;
  };
  const dots = (nm: number) => band(nm, 2.07, 0.2);

  it("has a list without bumps of noise", () => {
    const edge = (nm: number) => 0.7 * Math.exp(-(((nm - 579) / 21) ** 2)) + 1 / (1 + Math.exp((nm - 535) / 14));
    for (const over of [5, 9, 15, 25]) for (const seed of seeds(6)) {
      expect(peakRows(smoothed(recorded(dots, 0.02, seed), over), false), `over ${over}, seed ${seed}`).toHaveLength(1);
      const rows = peakRows(smoothed(recorded(edge, 0.015, seed, [400, 800], "absorption"), over), false).filter((r) => r.feature.type === "peak");
      expect(rows.map((r) => Math.round(r.own.x / 20)), `absorption over ${over}, seed ${seed}`).toEqual([29]);
    }
  });

  it("has no shoulders made of noise, and keeps a real one", () => {
    const shoulders = (f: (eV: number) => number, noise: number, seed: number) => {
      const s = recorded((nm) => f(HC_EV_NM / nm), noise, seed, [400, 850], "absorption");
      return findFeatures(smoothed(s, 25)).filter((q) => q.type === "shoulder").map((q) => HC_EV_NM / q.at);
    };
    const edge = (eV: number) => 0.8 / (1 + Math.exp((2.3 - eV) / 0.12)) + 0.4 * Math.max(0, eV - 2.2) ** 2;
    const bent = (eV: number) => edge(eV) + 0.05 * Math.exp(-(((eV - 2) / 0.08) ** 2));
    for (const seed of seeds(12)) {
      expect(shoulders(edge, 0.02, seed), `seed ${seed}`).toEqual([]);
      const found = shoulders(bent, 0.004, seed);
      expect(found.map((eV) => eV.toFixed(1)), `seed ${seed}`).toEqual(["2.0"]);
    }
  });

  it("keeps its narrow bands", () => {
    const lines = [[540, 6, 0.3], [590, 8, 0.2], [614, 7, 1], [652, 9, 0.12], [700, 12, 0.5]];
    const all = (nm: number) => lines.reduce((sum, [at, wide, high]) => sum + high * Math.exp(-4 * Math.LN2 * ((nm - at) / wide) ** 2), 0.01);
    for (const over of [5, 9]) for (const seed of seeds(6)) {
      const rows = peakRows(smoothed(recorded(all, 0.005, seed, [500, 750]), over), false);
      expect(rows, `over ${over}, seed ${seed}`).toHaveLength(lines.length);
      rows.forEach((r, i) => expect(Math.abs(r.own.x - lines[i][0])).toBeLessThan(0.6));
    }
  });

  it("has a \u00b1 that covers what smoothing leaves of the noise", () => {
    const even = (nm: number) => Math.exp(-4 * Math.LN2 * ((nm - 600) / 45) ** 2);
    for (const over of [5, 21]) {
      const within = seeds(60).filter((seed) => {
        const s = smoothed(recorded(even, 0.01, seed), over);
        const p = measureOn(s, mainFeature(s, peakRows(s, false))!.feature, "nm", false)!;
        return Math.abs(p.x - 600) <= p.error;
      });
      expect(within.length / 60, `over ${over}`).toBeGreaterThan(0.6);
      expect(within.length / 60, `over ${over}`).toBeLessThan(0.95);
    }
  });
});

describe("CD, for which the instrument averages while it scans", () => {
  type Bands = [at: number, wide: number, high: number][];
  /** Each reading is the mean of the light over the last 1.7 nm. The noise of one is `noise`. */
  const scanned = (bands: Bands, noise: number, seed: number, step: number, [from, to]: [number, number]): Spectrum => {
    const n = normal(seed);
    const over = Math.max(1, Math.round(1.7 / step));
    const x = Float64Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
    const own = Array.from({ length: x.length + over }, () => (noise * n()) / Math.sqrt(over));
    const y = x.map((nm, i) => bands.reduce((sum, [at, wide, high]) => sum + high * Math.exp(-4 * Math.LN2 * ((nm - at) / wide) ** 2), 0) + own.slice(i, i + over).reduce((a, b) => a + b, 0));
    return { name: "s", source: "s", kind: "cd", x, y, xUnit: "nm", yUnit: "mdeg", warnings: [] };
  };

  it("has a list without the waves that this makes of noise", () => {
    const bands: Bands = [[225, 22, 5], [262, 24, -8], [292, 26, 10]];
    for (const step of [0.5, 0.2]) for (const seed of seeds(8)) {
      const found = findFeatures(scanned(bands, 0.4, seed, step, [200, 350]));
      expect(found, `step ${step}, seed ${seed}`).toHaveLength(3);
      found.forEach((f, i) => expect(Math.abs(f.at - bands[i][0])).toBeLessThan(4));
    }
  });

  it("keeps the narrow bands of a calculated spectrum", () => {
    const narrow: Bands = [[430, 6, 12], [438, 6, -20], [452, 5, 30], [460, 5, -35], [468, 6, 8]];
    for (const step of [1, 0.5, 0.2]) expect(findFeatures(scanned(narrow, 0, 1, step, [380, 520])), `step ${step}`).toHaveLength(5);
  });

  it("has a \u00b1 that covers them", () => {
    const within = seeds(60).filter((seed) => {
      const s = scanned([[300, 30, 10]], 0.3, seed, 0.2, [230, 370]);
      const p = measureOn(s, mainFeature(s, peakRows(s, false))!.feature, "nm", false)!;
      return Math.abs(p.x - 300) <= p.error;
    });
    expect(within.length / 60).toBeGreaterThan(0.55);
    expect(within.length / 60).toBeLessThan(0.95);
  });
});

describe("an absorption band that is too strong for the instrument", () => {
  /** How the band reads whose true absorbance is this, where 0.1% of the light goes past the sample. */
  const seen = (high: number): Spectrum => {
    const s = recorded((nm) => nm, 0, 1, [400, 700], "absorption");
    const n = normal(3);
    return { ...s, y: s.x.map((nm) => 0.0005 * n() - Math.log10((10 ** (-high * Math.exp(-4 * Math.LN2 * ((nm - 520) / 40) ** 2)) + 0.001) / 1.001)) };
  };
  const said = (s: Spectrum) => peakReport(s, mainFeature(s, peakRows(s, false))!.feature, false)!.cautions.join(" ");

  it("is doubted above an absorbance of 2", () => {
    expect(said(seen(2.6))).toMatch(/^The absorbance at this peak is 2\.4\d\. Above about 2, stray light makes most instruments read too low/);
    expect(said(seen(1.6))).not.toContain("stray light");
  });

  it("is judged by what was recorded, and not by numbers that were multiplied or are no absorbances", () => {
    const weak = seen(0.4);
    const times = (by: number) => ({ ...weak, y: weak.y.map((v) => by * v), raw: { x: weak.x, y: weak.y } });
    expect(said(times(8))).not.toContain("stray light");
    expect(said({ ...times(1e5), yTitle: "Molar absorption coefficient (M^{\u22121} cm^{\u22121})", raw: undefined } as never)).not.toContain("stray light");
    const strong = seen(2.6);
    expect(said({ ...strong, y: strong.y.map((v) => v / 10), raw: { x: strong.x, y: strong.y } } as never)).toContain("The absorbance at this peak is 2.4");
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

describe("where the light of an absorption spectrometer ends", () => {
  const bell = (nm: number, at: number, w: number) => Math.exp(-(((nm - at) / w) ** 2));
  const dots = (nm: number) => 0.004 + 0.09 * bell(nm, 580, 13) + 0.04 * bell(nm, 545, 20) + (0.62 * Math.exp((285 - nm) / 85)) / (1 + Math.exp((nm - 590) / 6));
  interface Setup {
    /** The solvent has an absorbance of 1 here, and ten times as much this many nm further down. */
    at?: number;
    ten?: number;
    stray?: number;
    dark?: number;
    from?: number;
    to?: number;
    step?: number;
    seed?: number;
  }
  /** What a spectrometer shows of a sample, whose solvent takes the light of both beams. */
  const seen = (sample: (nm: number) => number, { at = 286, ten = 11, stray = 3e-3, dark = 7e-4, from = 200, to = 800, step = 0.5, seed = 7 }: Setup = {}): Spectrum => {
    const n = normal(seed);
    const x = Float64Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
    const y = x.map((nm) => {
      const solvent = Math.min(50, 10 ** ((at - nm) / ten));
      const [a, b] = [sample(nm), 0].map((more) => Math.max(1e-6, 10 ** -(solvent + more) + stray + dark * n()));
      return -Math.log10(a / b) + 3e-4 * n();
    });
    return { name: "s", source: "s", kind: "absorption", x, y, xUnit: "nm", yUnit: "", warnings: [] };
  };
  const peaks = (s: Spectrum) => findFeatures(s).filter((f) => f.type === "peak").map((f) => f.at);
  const listed = (s: Spectrum, at: number, within: number) => peaks(s).some((v) => Math.abs(v - at) <= within);
  const cautions = (s: Spectrum) => peakReport(s, mainFeature(s, peakRows(s, false))!.feature, false)!.cautions.join(" ");

  it("lists no peak where the curve turns down, and says why", () => {
    const setups: [string, Setup][] = [
      ["toluene, cut off by its noise", {}],
      ["toluene, with much stray light, so that nothing jumps", { stray: 6e-3, dark: 2e-5 }],
      ["chloroform", { at: 246, ten: 8 }],
      ["a cuvette of glass", { at: 335, ten: 40, dark: 2e-4 }],
      ["readings 2 nm apart", { step: 2 }],
      ["a scan that ends in the fall", { stray: 6e-3, dark: 2e-5, from: 278 }],
    ];
    for (const [name, setup] of setups) {
      for (const seed of [7, 8, 9]) {
        const s = seen(dots, { ...setup, seed });
        expect(peaks(s).filter((v) => v < 500), `${name}, seed ${seed}`).toEqual([]);
        expect(listed(s, 579, 3), name).toBe(true);
        const [, turn] = /The curve turns down at (\d+) nm, where the light seems to end\./.exec(cautions(s)) ?? [];
        // with few readings the noise can begin before the curve is seen to turn
        if (!turn && setup.step === 2) continue;
        const clean = seen(dots, { ...setup, dark: 0 });
        const top = clean.x.reduce((best, x, i) => (x < 500 && clean.y[i] > clean.y[best] ? i : best), 0);
        expect(Math.abs(Number(turn) - clean.x[top]), name).toBeLessThan(12);
      }
    }
  });

  it("knows the end also by its noise, where the absorbance rises to it as fast as it falls", () => {
    for (const seed of [7, 8, 9, 10]) {
      const s = seen((nm) => dots(nm) + 1.5 * Math.exp((286 - nm) / 12), { ten: 25, stray: 1e-3, dark: 1e-4, step: 1, seed });
      expect(peaks(s).filter((v) => v < 500), `seed ${seed}`).toEqual([]);
      expect(cautions(s), `seed ${seed}`).toContain("where the light seems to end");
    }
  });

  it("does the same in eV, and gives no answer where there is no other peak", () => {
    const s = seen(dots, { seed: 8 });
    const e = { ...s, xUnit: "eV" as const, x: s.x.map((v) => HC_EV_NM / v).reverse(), y: s.y.slice().reverse() };
    expect(peaks(e).map((v) => Math.round(HC_EV_NM / v)).filter((v) => v < 500)).toEqual([]);
    expect(cautions(e)).toContain("where the light seems to end");
    const rising = seen((nm) => 0.6 * Math.exp((285 - nm) / 85));
    expect(peakRows(rising, false)).toEqual([]);
    expect(lastLight(rising).join()).toMatch(/turns down at 2[89]\d nm/);
  });

  it("is left out of the usual list alone, whatever was asked for before", () => {
    const s = seen(dots);
    const usual = findFeatures(s);
    const flat = { ...s, raw: { x: s.x, y: s.y.map((v) => Math.min(v, 0.5)) } };
    for (const [what, other] of [["every top", () => findFeatures(s, true)], ["a top that was flat as recorded", () => findFeatures(flat)]] as const) {
      expect(other().length, what).toBeGreaterThan(usual.length);
      expect(findFeatures(s), what).toEqual(usual);
    }
  });

  it("keeps the bands of a sample that lie there", () => {
    const kept: [string, number, Spectrum][] = [
      ["a band on the flank of the solvent", 303, seen((nm) => 0.7 * bell(nm, 303, 11) + 0.4 * bell(nm, 230, 20), { at: 276 })],
      ["a band with a valley before the next one, in which the light ends", 303, seen((nm) => 0.5 * bell(nm, 303, 8) + 1.2 * bell(nm, 262, 14), { at: 268, ten: 7 })],
      ["a lopsided band beside a rise that goes on to the start of the scan", 303, seen((nm) => 0.5 * bell(nm, 303, nm < 303 ? 6 : 80) + 1.5 * Math.exp((230 - nm) / 10), { at: 100, from: 220 })],
      ["a dye without bands down to the solvent", 530, seen((nm) => 0.8 * bell(nm, 530, 22) + 0.3 * bell(nm, 495, 25))],
      ["a scan that begins on the flank of a band", 510, seen((nm) => 0.8 * bell(nm, 510, 20), { at: 100, from: 495, to: 700 })],
      ["a small lopsided band of a film whose edge is far away", 540, seen((nm) => (0.95 + (nm - 540) / 1e4 + 0.05 * bell(nm, 540, nm < 540 ? 6 : 70)) / (1 + Math.exp((250 - nm) / 3)), { at: 100, dark: 5e-5 })],
    ];
    for (const [name, at, s] of kept) {
      expect(listed(s, at, 5), name).toBe(true);
    }
    // like benzene: sharp bands, from the first reading on
    const sharp = [239, 243, 249, 255, 261, 268];
    const s = seen((nm) => sharp.reduce((sum, at, i) => sum + [0.3, 0.5, 0.8, 1, 0.7, 0.4][i] * bell(nm, at, 1.3), 0.05), { at: 100, from: 236, to: 300, step: 0.2 });
    for (const at of sharp) expect(listed(s, at, 0.5), `${at}`).toBe(true);
    const ended = seen((nm) => sharp.reduce((sum, at, i) => sum + [0.3, 0.5, 0.8, 1, 0.7, 0.4][i] * bell(nm, at, 1.3), 0.05), { at: 236, ten: 5, from: 225, to: 300, step: 0.2, dark: 1e-4 });
    for (const at of sharp.slice(2)) expect(listed(ended, at, 0.5), `${at}, beside the end of the light`).toBe(true);
  });

  it("keeps the caution for a sample that is too strong", () => {
    const s = seen((nm) => 6 * bell(nm, 580, 30), { at: 100, from: 450, stray: 1e-4, dark: 0 });
    s.y = s.y.map((v) => Math.min(3, v));
    expect(mainFeature(s, peakRows(s, false))!.own.x).toBeCloseTo(580, 0);
    expect(cautions(s)).toContain("The top is flat");
    expect(cautions(s)).not.toContain("the light seems to end");
    // also where the solvent ends the light beside it
    const both = seen((nm) => 6 * Math.exp((285 - nm) / 60), { at: 270, stray: 1e-4, dark: 0 });
    both.y = both.y.map((v) => Math.min(2.8, v));
    expect(cautions(both)).toContain("The top is flat");
  });

  it("leaves the bands to fit as they were", () => {
    // the curve has to be followed also where it turns, or the band beside that is pulled away from 330 nm
    const s = seen((nm) => 0.5 * bell(nm, 330, 14) + 0.7 * Math.exp((290 - nm) / 25));
    const asked = { trace: s, shape: "gauss" as const, baseline: "none" as const };
    const fit = overlap(asked);
    if (typeof fit === "string") throw new Error(fit);
    const { results } = overlapReport(asked, fit);
    expect(results.length).toBeGreaterThan(1);
    expect(Math.abs(Number(results[0].value.split(" ")[0]) - HC_EV_NM / 330)).toBeLessThan(0.015);
  });
});
