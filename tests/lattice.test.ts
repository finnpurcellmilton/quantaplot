import { describe, expect, it } from "vitest";
import { exampleAfm } from "../src/example-afm";
import { exampleMicrographs, exampleXrays } from "../src/example-micrographs";
import { patternLook, radial, recorded, searchRings, searchSpots, spotFrom, squareOf, transformed } from "../src/core/diffraction";
import { elementsReport, explain, symbolsIn } from "../src/core/elements";
import { patternOf, transform } from "../src/core/fft";
import { angleBetween, identify, identifyRings, KNOWN, planeText, reflections, ringsOf, spacing } from "../src/core/lattice";
import { autoLook, type Micrograph } from "../src/core/micrograph";
import { latticeReport, nameRings, pictureFrom, PLANE, relevel, ringReport } from "../src/core/microscopy";
import { lineProfile, periodOf } from "../src/core/profile";
import { linesOf, suggestElements, xrayPeaks } from "../src/core/xrays";
import { noise } from "./make";

const crystal = (name: string) => KNOWN.find((c) => c.name === name)!;
const picture = (m: Partial<Micrograph> & Pick<Micrograph, "data" | "width" | "height">) => {
  const whole: Micrograph = { name: "p", source: "", unit: "nm", recorded: {}, warnings: [], ...m };
  return pictureFrom(whole, 1, autoLook(whole));
};

describe("the spacing of fringes", () => {
  const [w, h] = [400, 300];
  const next = noise(5);
  const tilt = (20 * Math.PI) / 180;
  const fringes = Uint16Array.from({ length: w * h }, (_, i) => 1000 + 120 * Math.cos((2 * Math.PI * ((i % w) * Math.cos(tilt) + Math.floor(i / w) * Math.sin(tilt))) / 7.3) + 90 * next());
  const m = { data: fringes, width: w, height: h };

  it("is measured along a line across them", () => {
    const [a, b]: [number, number][] = [[120, 100], [120 + 150 * Math.cos(tilt), 100 + 150 * Math.sin(tilt)]];
    const r = periodOf(lineProfile(m, a, b, 20))!;
    expect(Math.abs(r.d / 7.3 - 1)).toBeLessThan(0.01);
    expect(r.fringes).toBeCloseTo(150 / 7.3, 0);
    // along the fringes there is nothing to measure
    expect(periodOf(lineProfile(m, a, [120 - 100 * Math.sin(tilt), 100 + 100 * Math.cos(tilt)], 9))).toBeNull();
  });

  it("isn't found in noise", () => {
    const grey = { ...m, data: Uint16Array.from(fringes, () => 1000 + 90 * next()) };
    const found = [40, 80, 120, 160, 200, 240].filter((y) => periodOf(lineProfile(grey, [20, y], [320, y], 5)));
    expect(found.length).toBeLessThan(2);
  });
});

describe("the Fourier transform", () => {
  it("is the sum that defines it", () => {
    const n = 8;
    const next = noise(9);
    const v = Float32Array.from({ length: n * n }, () => next());
    const { re, im } = transform(v.slice(), n);
    for (const [u, w] of [[0, 0], [1, 0], [3, 5], [7, 2]]) {
      let [a, b] = [0, 0];
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const t = (-2 * Math.PI * (u * x + w * y)) / n;
        a += v[y * n + x] * Math.cos(t);
        b += v[y * n + x] * Math.sin(t);
      }
      expect(re[w * n + u]).toBeCloseTo(a, 4);
      expect(im[w * n + u]).toBeCloseTo(b, 4);
    }
  });

  it("gives the planes of the example, and their crystal comes first", () => {
    const [, m] = exampleMicrographs();
    const f = transformed(m, { x: 0, y: 0, width: 512, height: 512 });
    expect(f.pixel).toBeCloseTo(1 / (512 * 0.0215), 8);
    const spots = searchSpots(f).map(spotFrom);
    expect(spots.length).toBe(4);
    const cdse = crystal("CdSe, zinc blende");
    const d111 = spacing(cdse.cell, [1, 1, 1]);
    expect(spots.filter((s) => Math.abs(s.d / d111 - 1) < 0.01).length).toBe(2);
    const best = identify(KNOWN, spots);
    expect([best[0].crystal.name, best[0].hits]).toEqual(["CdSe, zinc blende", 4]);
    expect(best[0].offAngle).toBeLessThan(1);
    expect(patternLook(f).white).toBeGreaterThan(patternLook(f).black);
    // the steps of the pattern say little about how far off a spacing can be, as the scale of the picture can be off by more
    const r = latticeReport(picture(m), { spots, step: f.step })!;
    expect(r.results.map((q) => q.note).join()).not.toContain("\u00b1");
    expect(r.steps.join(" ")).toContain("if that is 2%, it makes \u00b10.007 nm.");
  });

  it("can be read as rings, as for many small crystals", () => {
    const [, m] = exampleMicrographs();
    const ds = searchRings(transformed(m, { x: 0, y: 0, width: 512, height: 512 })).map((k) => 1 / k);
    // the spots of the other planes are lost in the mean of a whole circle
    expect(ds.length).toBe(1);
    expect(Math.abs(ds[0] / 0.3509 - 1)).toBeLessThan(0.01);
  });

  it("shows no spots where there is no lattice", () => {
    const n = 256;
    const found = (make: (next: () => number) => (x: number, y: number) => number, seed: number) => {
      const next = noise(seed);
      const at = make(next);
      const data = Float32Array.from({ length: n * n }, (_, i) => at(i % n, Math.floor(i / n)) + next());
      return searchSpots(transformed({ data, width: n, height: n, pixel: 1 }, { x: 0, y: 0, width: n, height: n })).length;
    };
    const list = (next: () => number) => Float32Array.from({ length: n }, next);
    const seeds = [1, 2, 3, 4];
    const plain = () => () => 0;
    // each line of a scan lies a little higher or lower than the one before, and so do the rows and columns of a camera
    const scanned = (next: () => number) => { const l = list(next); return (_: number, y: number) => 2 * l[y]; };
    const camera = (next: () => number) => { const [c, r] = [list(next), list(next)]; return (x: number, y: number) => 0.6 * (c[x] + r[y]); };
    for (const make of [plain, scanned, camera]) expect(seeds.map((k) => found(make, k))).toEqual([0, 0, 0, 0]);
    // fringes are found under the same noise, also where they lie along the lines
    const fringes = (next: () => number) => { const l = list(next); return (x: number, y: number) => l[y] + 0.5 * Math.cos((2 * Math.PI * (x + 0.3 * y)) / 7) + Math.cos((2 * Math.PI * y) / 9); };
    for (const k of seeds) expect(found(fringes, k)).toBe(2);
  });

  it("shows no spots in the examples that have no lattice", () => {
    for (const m of [exampleMicrographs()[0], ...exampleAfm()]) {
      const p = picture(m);
      if (p.zUnit) relevel(p, PLANE);
      const f = transformed(p, squareOf(p, { x: 0, y: 0, width: p.width, height: p.height }));
      expect(searchSpots(f).map((q) => q.d.toFixed(2)), m.name).toEqual([]);
    }
  });

  it("has steps that a larger square makes finer", () => {
    const [, m] = exampleMicrographs();
    expect(patternOf(m, { x: 0, y: 0, width: 256, height: 256 }).step).toBeCloseTo(2 * patternOf(m, { x: 0, y: 0, width: 512, height: 512 }).step, 10);
  });
});

describe("crystals", () => {
  it("have the right spacings, angles and absences", () => {
    const gold = crystal("Au");
    expect(spacing(gold.cell, [1, 1, 1])).toBeCloseTo(gold.cell[0] / Math.sqrt(3), 10);
    expect(gold.cell[0]).toBeCloseTo(0.408, 3);
    expect(angleBetween(gold.cell, [1, 1, 1], [1, 1, -1])).toBeCloseTo((Math.acos(1 / 3) * 180) / Math.PI, 8);
    // planes with odd and even numbers mixed are dark in a face-centred lattice
    const planes = reflections(gold).map((p) => p.hkl.map(Math.abs).sort().join(""));
    expect(planes.includes("111") && planes.includes("002")).toBe(true);
    expect(planes.includes("001") || planes.includes("011")).toBe(false);
    // a hexagonal cell: d of (100) is a√3/2
    const wurtzite = crystal("CdSe, wurtzite");
    expect(spacing(wurtzite.cell, [1, 0, 0])).toBeCloseTo((wurtzite.cell[0] * Math.sqrt(3)) / 2, 10);
    expect(planeText([1, -1, 0], "[]")).toMatch(/^\[11?.?.*0\]$/);
  });

  it("are recognised by their rings", () => {
    const ds = ringsOf(crystal("Au")).slice(0, 5).map((r) => r.d);
    expect(ds.map((d) => d.toFixed(3))).toEqual(["0.235", "0.204", "0.144", "0.123", "0.118"]);
    // silver has nearly the same cell, so it can't be told apart
    const names = identifyRings(KNOWN, ds.map((d) => d * 1.003)).slice(0, 3).map((r) => r.crystal.name);
    expect(names).toContain("Au");
    expect(names).toContain("Ag");
  });
});

describe("a recorded pattern", () => {
  const size = 512;
  const middle = [262.4, 249.7];
  const pixel = 0.035;
  const gold = ringsOf(crystal("Au")).slice(0, 4);
  const next = noise(21);
  const data = Uint16Array.from({ length: size * size }, (_, i) => {
    const [x, y] = [(i % size) + 0.5 - middle[0], Math.floor(i / size) + 0.5 - middle[1]];
    // a bar holds the direct beam back
    if (Math.abs(x) < 9 && y < 14) return 20;
    const r = Math.hypot(x, y);
    const rings = gold.reduce((s, g) => s + 900 * g.strength * Math.exp(-0.5 * ((r - 1 / g.d / pixel) / 2.2) ** 2), 0);
    const v = 9000 * Math.exp(-r / 14) + 1500 * Math.exp(-r / 90) + rings + 100;
    return Math.max(0, v + Math.sqrt(v) * next());
  });
  const p = picture({ data, width: size, height: size, pixel, unit: "1/nm" });

  it("has its middle found, although a bar hides the beam", () => {
    const f = recorded(p);
    expect(Math.hypot(f.centre[0] - middle[0], f.centre[1] - middle[1])).toBeLessThan(0.7);
    expect(p.centreBy).toBe("found");
  });

  it("gives the spacings of its rings", () => {
    const f = recorded(p);
    const ds = searchRings(f).map((k) => 1 / k);
    expect(ds.length).toBeGreaterThanOrEqual(3);
    for (const g of gold.filter((q) => q.strength > 0.15)) expect(ds.some((d) => Math.abs(d / g.d - 1) < 0.01)).toBe(true);
    expect(radial(f).at.length).toBe(radial(f).value.length);
    const named = nameRings(ds, ringsOf(crystal("Au")));
    expect(named.filter((r) => r.plane).length).toBe(ds.length);
    const report = ringReport(p, named, crystal("Au"), false)!;
    expect(report.results[0]).toMatchObject({ name: "Ring 1", note: "(111)" });
    expect(report.results[0].value).toMatch(/^0\.23[4-6] nm$/);
    expect(report.sources.length).toBeGreaterThan(0);
  });
});

describe("a report on spots", () => {
  it("keeps the last zeros and doesn't count a plane twice", () => {
    const p = picture({ data: new Uint8Array(100), width: 10, height: 10, pixel: 0.02 });
    const spots = [{ kx: 1 / 0.35, ky: 0 }, { kx: 2 / 0.35, ky: 0 }, { kx: 0, ky: 1 / 0.215 }];
    const r = latticeReport(p, { spots: spots.map(spotFrom), step: 0.1, transform: true } as unknown as Parameters<typeof latticeReport>[1])!;
    expect(r.results.map((q) => q.value)).toEqual(["0.350 nm", "0.215 nm", "90.0\u00b0"]);
  });
});

describe("X-ray spectra", () => {
  const [s] = exampleXrays();
  const peaks = xrayPeaks(s.x, s.y);

  it("show the elements that are in the example", () => {
    const found = suggestElements(peaks, 20).map((g) => g.element);
    expect(found.sort()).toEqual(["C", "Cd", "Cu", "O", "Se"]);
    const cu = peaks.find((p) => Math.abs(p.at - 8.04) < 0.02)!;
    expect(Math.abs(cu.net / 5200 - 1)).toBeLessThan(0.2);
  });

  it("have lines that a detector can't separate named as one", () => {
    const e = explain(peaks, ["Cd", "Cu", "Se"], 20);
    expect(e.elements.map((q) => q.found.map((f) => f.line.name).join())).toEqual(["L\u03b1,L\u03b2", "L,K\u03b1,K\u03b2", "L,K\u03b1,K\u03b2"]);
    expect(e.peaks.filter((p) => !p.named).map((p) => p.peak.at.toFixed(1))).toContain("0.3");
    expect(linesOf("Cu", 7, 9).map((l) => l.at)).toEqual([8.04, 8.903]);
  });

  it("are reported with reasons for doubt", () => {
    const r = elementsReport("the dots", explain(peaks, ["Cd", "Se", "Pb"], 20));
    expect(r.results[0].value).toBe("Cd and Se");
    expect(r.written.result).toContain("Cd (L\u03b1 3.13, L\u03b2 3.31 keV)");
    expect(r.cautions.join(" ")).toMatch(/No clear peak lies at the lines of Pb\..*aren\u2019t accounted for/);
  });

  it("take elements as people type them", () => {
    expect(symbolsIn("cd, SE; Xx zn")).toEqual({ known: ["Cd", "Se", "Zn"], unknown: ["Xx"] });
  });

  it("show nothing where there is only noise", () => {
    const next = noise(77);
    const flat = s.x.map(() => Math.max(0, Math.round(30 + Math.sqrt(30) * next())));
    expect(xrayPeaks(s.x, flat).length).toBeLessThan(2);
  });
});
