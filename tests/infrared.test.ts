import { describe, expect, it } from "vitest";
import { bandList, bandReport, findBands, infraredText, leftOut, widthOf, type Band } from "../src/core/bands";
import { toCsv } from "../src/core/csv";
import { renderFigure, type FigureOptions, type Series } from "../src/core/figure";
import { absorbance, OPAQUE, opaque, rubberBand, treated, trusted } from "../src/core/infrared";
import { yLabel } from "../src/core/labels";
import { measurePeak } from "../src/core/peak";
import { setPrep } from "../src/core/prepare";
import { stackStep, usable } from "../src/core/process";
import type { Kind, Spectrum } from "../src/core/types";
import { groupOf, isInfrared } from "../src/core/units";
import { plainReport } from "../src/core/working";
import { caption, methods, type Shown } from "../src/core/writeup";
import { exampleInfrared } from "../src/example";
import { readFile } from "../src/readers";
import { engine } from "./engine";
import { wrongSums } from "./sums";

/** The same "random" numbers every run. */
const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const normal = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const gauss = (v: number, at: number, fwhm: number) => Math.exp(-4 * Math.LN2 * ((v - at) / fwhm) ** 2);
/** Noise that belongs to every `by`-th reading, with the ones between filled in smoothly, as FTIR software does. */
function filled(n: number, by: number, r: () => number): Float64Array {
  const own = Float64Array.from({ length: Math.ceil(n / by) + 24 }, () => normal(r));
  return Float64Array.from({ length: n }, (_, i) => {
    const t = i / by + 12;
    let s = 0;
    for (let k = Math.ceil(t) - 9; k <= Math.floor(t) + 9; k++) s += own[k] * (t === k ? 1 : (Math.sin(Math.PI * (t - k)) / (Math.PI * (t - k))) * Math.cos((Math.PI * (t - k)) / 20) ** 2);
    return s;
  });
}
type Made = [at: number, fwhm: number, height: number];
/** Known bands on a sloping baseline, with noise in the light as a detector gives it. */
function made(bands: Made[], kind: Kind = "transmittance", noise = 0.15, step = 2): Spectrum {
  const r = random(11);
  const x = Float64Array.from({ length: Math.round(3600 / step) + 1 }, (_, i) => 400 + i * step);
  const light = x.map((v) => 100 * 10 ** -bands.reduce((s, [at, w, h]) => s + h * gauss(v, at, w), 0.03 + (0.05 * (4000 - v)) / 3600) + noise * normal(r));
  const y = kind === "transmittance" ? light : light.map((t) => -Math.log10(Math.max(t, 1e-6) / 100));
  return { name: "film", source: "film", kind, x, y, xUnit: "cm-1", yUnit: kind === "transmittance" ? "%" : "", warnings: [] };
}
const BANDS: Made[] = [[3350, 220, 0.2], [2922, 26, 0.42], [2853, 18, 0.29], [1708, 24, 0.5], [1240, 40, 0.16], [722, 12, 0.05]];

describe("infrared spectra", () => {
  it("are kept apart from UV-visible and Raman ones", () => {
    const s = made(BANDS);
    expect(groupOf(s)).toBe("infrared");
    expect(isInfrared({ ...s, xUnit: "nm" })).toBe(false);
    expect(isInfrared({ ...s, kind: "emission" })).toBe(false);
    expect(groupOf({ ...s, xUnit: "raman", kind: "other" })).toBe("raman");
    // a UV-visible spectrum in wavenumbers, 300 to 900 nm
    expect(groupOf({ ...s, kind: "absorption", x: Float64Array.of(11111, 20000, 33333) })).toBe("photon");
  });

  it("convert between transmittance and absorbance", () => {
    const s = { ...made([]), x: Float64Array.of(1000, 1001, 1002, 1003), y: Float64Array.of(100, 50, 10, 0) };
    const a = absorbance(s);
    [0, 0.30103, 1].forEach((v, i) => expect(a[i]).toBeCloseTo(v, 5));
    expect(a[3]).toBeNaN();
    const one = { ...s, yUnit: "", y: Float64Array.of(1, 0.5, 0.1, 0.01) };
    expect([...absorbance(one)].map((v) => Number(v.toFixed(4)))).toEqual([0, 0.301, 1, 2]);
    const there = treated(made(BANDS), "absorbance", false);
    expect(there).toMatchObject({ kind: "absorption", yUnit: "" });
    const back = treated(there, "transmittance", false);
    expect(back).toMatchObject({ kind: "transmittance", yUnit: "%" });
    made(BANDS).y.forEach((v, i) => expect(back.y[i]).toBeCloseTo(v, 8));
  });

  it("are left as recorded unless asked, and other spectra always", () => {
    const s = made(BANDS);
    expect(treated(s, "recorded", false)).toBe(s);
    const visible = { ...s, xUnit: "nm" as const };
    expect(treated(visible, "absorbance", true)).toBe(visible);
    expect(usable({ ...made(BANDS, "absorption"), y: made(BANDS, "absorption").y.map((v) => v + 4) }).from).toBeUndefined();
  });

  it("lose a sloping baseline and keep their bands", () => {
    const s = treated(made(BANDS, "absorption", 0), "recorded", true);
    const at = (v: number) => s.y[(v - 400) / 2];
    for (const clear of [450, 1000, 2000, 2500, 3900]) expect(Math.abs(at(clear))).toBeLessThan(0.004);
    expect(at(1708)).toBeCloseTo(0.5, 2);
    expect(at(2922)).toBeCloseTo(0.42, 2);
    // the line touches from below, whatever the noise
    const noisy = made(BANDS, "absorption");
    const under = rubberBand(noisy);
    expect(noisy.y.filter((v, i) => v < under[i] - 0.004).length).toBeLessThan(noisy.x.length / 100);
  });
});

describe("infrared bands", () => {
  it.each(["transmittance", "absorption"] as const)("are found and measured in %s", (kind) => {
    for (const step of [0.5, 2, 4]) {
      const found = findBands(made(BANDS, kind, 0.15, step));
      expect(found).toHaveLength(BANDS.length);
      found.forEach((b, i) => {
        const [at, width, height] = BANDS[i];
        expect(Math.abs(b.x - at)).toBeLessThan(i ? 0.6 : 6);
        expect(Math.abs(b.height / height - 1)).toBeLessThan(0.09);
        if (step < 4) expect(Math.abs(b.fwhm! / width - 1)).toBeLessThan(0.1);
      });
      expect(found.map((b) => b.strength).join("")).toBe("msmsww");
    }
  });

  it("are not made up from noise", () => {
    for (const noise of [0.05, 0.5, 2]) for (const step of [1, 2, 4]) expect(findBands(made([], "transmittance", noise, step))).toEqual([]);
    expect(findBands(made([[1708, 24, 0.5]], "transmittance", 0.8))).toHaveLength(1);
  });

  it("are told from what smoothing leaves of the noise", () => {
    for (const [step, by] of [[2, 1], [1, 2]]) for (const over of [9, 25]) {
      const clean = made(BANDS, "transmittance", 0, step);
      const e = filled(clean.x.length, by, random(3));
      const s = { ...clean, id: 1, visible: true, y: clean.y.map((v, i) => v + 0.8 * e[i]) };
      setPrep(s, { smooth: over });
      const found = findBands(s, 0.02).map((b) => b.x);
      for (const at of [2922, 2853, 1708, 1240]) expect(found.some((x) => Math.abs(x - at) < 4), `${at}, ${step}, ${over}`).toBe(true);
      expect(found.filter((x) => !BANDS.some(([at, wide]) => Math.abs(x - at) < Math.max(4, wide / 4))), `${step}, ${over}`).toEqual([]);
    }
  });

  it("are told from noise that runs over several readings", () => {
    for (const noise of [0.1, 0.5]) for (const seed of [1, 2, 3, 4]) {
      const clean = made(BANDS, "transmittance", 0, 0.5);
      const e = filled(clean.x.length, 4, random(seed));
      expect(findBands({ ...clean, y: e.map((v) => 95 + noise * v) })).toEqual([]);
      const found = findBands({ ...clean, y: clean.y.map((v, i) => v + noise * e[i]) }).map((b) => b.x);
      expect(found.length).toBe(noise > 0.2 ? found.length : BANDS.length);
      for (const at of [2922, 2853, 1708, 1240]) expect(found.some((x) => Math.abs(x - at) < 2)).toBe(true);
      for (const x of found) expect(BANDS.some(([at]) => Math.abs(x - at) < 30)).toBe(true);
    }
  });

  it("on the flank of a stronger one are listed, or named as left out", () => {
    // CH2 beside CH3: 40% as high as the strongest band, but the dip between the two is shallow
    const s = made([[2954, 28, 0.3], [2925, 22, 0.18], [2868, 20, 0.15], [1708, 24, 0.5]], "transmittance", 0.05, 1);
    const listed = (least: number) => findBands(s, least).map((b) => b.x.toFixed(0));
    expect(listed(0.02)).toEqual(["2954", "2927", "2868", "1708"]);
    expect(leftOut(s, 0.02)).toBeNull();
    expect(listed(0.03)).toEqual(["2954", "2868", "1708"]);
    expect(leftOut(s, 0.03)).toBe("One less clear band is left out: 2927 cm^{\u22121}. It stands out by less than 3% of the strongest.");
    expect(leftOut(s, 0.35)).toBe("2 less clear bands are left out: 2927, 2868 cm^{\u22121}. They stand out by less than 35% of the strongest.");
    const air = made([[2349, 45, 0.006], [1708, 24, 0.5]], "transmittance", 0.02, 1);
    expect(leftOut(air, 0.02)).toBe("One less clear band is left out: 2349 (carbon dioxide?) cm^{\u22121}. It stands out by less than 2% of the strongest.");
    // a long list of weak ones would hide the few that matter
    const weak = made([[1708, 24, 0.5], ...[800, 950, 1100, 1250, 2500, 2700].map((at): Made => [at, 24, 0.007])], "transmittance", 0.01, 1);
    expect(findBands(weak, 0.02)).toHaveLength(1);
    expect(leftOut(weak, 0.02)).toBe("6 less clear bands are left out. They stand out by less than 2% of the strongest, and some may be noise.");
  });

  it("are placed at their own top when they crowd", () => {
    // a sharp band on the edge of a broad shoulder that is almost as high
    const s = made([[1248, 9, 0.035], [1225, 50, 0.12], [1280, 30, 0.08], [1700, 30, 0.2]], "absorption", 0, 0.5);
    const b = findBands(s).find((q) => Math.abs(q.x - 1246) < 8)!;
    const near = [...s.x.keys()].filter((i) => Math.abs(s.x[i] - 1248) < 6);
    expect(Math.abs(b.x - s.x[near.reduce((p, q) => (s.y[q] > s.y[p] ? q : p))])).toBeLessThan(1.5);
  });

  it("have a width of their own or none", () => {
    // a sharp band on a broad one, and two that share a foot
    const found = findBands(made([[2600, 14, 0.04], [2900, 700, 0.08], [1594, 50, 0.22], [1535, 50, 0.23], [1100, 30, 0.1]], "absorption", 0.05));
    const width = (at: number) => found.find((b) => Math.abs(b.x - at) < 8)!.fwhm;
    expect([width(2600), width(1594), width(1535)]).toEqual([undefined, undefined, undefined]);
    expect(width(1100)).toBeCloseTo(30, -0.5);
    // a small bump on the side of a broad band doesn't matter
    const bump = findBands(made([[3300, 300, 0.3], [3400, 14, 0.032], [1700, 30, 0.3]], "absorption", 0.02));
    expect(bump).toHaveLength(3);
    expect(Math.abs(bump.find((b) => Math.abs(b.x - 3300) < 12)!.fwhm! - 300)).toBeLessThan(20);
  });

  it("show where a thick sample let no light through", () => {
    const s = made([[2922, 60, 6], [1708, 24, 0.5]], "absorption", 0.05);
    const bad = opaque(s);
    expect(bad[(2922 - 400) / 2]).toBe(true);
    expect(bad[(1708 - 400) / 2]).toBe(false);
    const found = findBands(s);
    expect(found).toHaveLength(2);
    expect(found[0]).toMatchObject({ cut: true, strength: "s" });
    expect(found[0].fwhm).toBeUndefined();
    expect(Math.abs(found[0].x - 2922)).toBeLessThan(8);
    expect(found[1]).toMatchObject({ cut: false });
    expect(found[1].x).toBeCloseTo(1708, 0);
    expect(trusted(s)[1]).toBeLessThan(OPAQUE);
    const said = plainReport("film", bandReport(s, found, found[0], found));
    expect(said).toContain("the top of the band is missing");
    expect(said).toContain("Measure a thinner or more dilute one");
  });

  it("from the air are told from those of the sample", () => {
    const found = findBands(made([[3735, 5, 0.06], [2349, 45, 0.1], [1708, 24, 0.5]], "transmittance", 0.05, 0.5));
    expect(found.map((b) => b.stray)).toEqual(["water vapour", "carbon dioxide", undefined]);
    // an O-H band at the same place is much broader
    expect(findBands(made([[3650, 90, 0.2]]))[0].stray).toBeUndefined();
    // lines of vapour that run into each other are broader than one
    const air = findBands(made([[3854, 6, 0.03], [3745, 28, 0.05], [3300, 300, 0.2], [1708, 24, 0.5]], "transmittance", 0.05, 0.5));
    expect(air.map((b) => b.stray)).toEqual(["water vapour", "water vapour", undefined, undefined]);
  });

  describe("where water vapour has its lines too", () => {
    // the larger ones at a resolution of 4 per cm, beside the tallest above 3550, from the lines in HITRAN
    const LINES = [
      [1396, 0.2], [1419, 0.33], [1437, 0.32], [1457, 0.54], [1473, 0.4], [1507, 0.64], [1521, 0.4], [1540, 0.74], [1559, 0.95], [1576, 0.4], [1617, 0.39],
      [1636, 0.43], [1653, 1], [1684, 0.68], [1700, 0.61], [1718, 0.49], [1734, 0.53], [1772, 0.28], [1792, 0.19], [1844, 0.18], [3629, 0.46], [3649, 0.52],
      [3676, 0.55], [3689, 0.49], [3712, 0.34], [3745, 0.82], [3802, 0.48], [3816, 0.39], [3838, 0.53], [3854, 1], [3870, 0.31], [3886, 0.21], [3903, 0.25],
    ];
    const vapour = (most: number): Made[] => LINES.map(([at, size]) => [at, 6, most * size]);
    /** Free acid and carboxylate, and a sharp band of a ring. */
    const SAMPLE: Made[] = [[2925, 40, 0.12], [1712, 22, 0.06], [1603, 9, 0.05], [1550, 60, 0.3], [1405, 50, 0.25], [1225, 40, 0.1]];
    const places = (b: { x: number }[]) => b.map((q) => Math.round(q.x));

    it.each([0.02, -0.02])("they are marked, and the sample's own are not (%s)", (most) => {
      const found = findBands(made([...SAMPLE, ...vapour(most)], "absorption", 0.03, 1));
      const own = found.filter((b) => !b.stray);
      expect(own).toHaveLength(SAMPLE.length);
      expect(found.filter((b) => b.stray === "water vapour" && b.x < 2000).length).toBeGreaterThan(0);
      // they move the top of a broad band, and never further than is said
      own.forEach((b, i) => expect(Math.abs(b.x - SAMPLE[i][0])).toBeLessThan(Math.max(2, b.moved!)));
      // the list for a report has them all, so it is said whichever band is picked
      const said = (band: Band, listed: Band[]) => plainReport("film", bandReport(made([...SAMPLE, ...vapour(most)], "absorption", 0.03, 1), found, band, listed));
      const [first, acid, , broad] = own;
      expect(said(first, own)).toMatch(new RegExp(`these bands, and may have moved their tops: ${acid.x.toFixed(0)} by up to [2-9] and ${broad.x.toFixed(0)} by up to [2-9] cm`));
      expect(said(broad, [broad])).toMatch(new RegExp(`this band, and may have moved its top: ${broad.x.toFixed(0)} by up to [2-9] cm`));
      expect(said(first, [first])).not.toContain("may have moved");
    });

    it("they are told by their places if the file ends before 3770", () => {
      const s = made([...SAMPLE, ...vapour(0.02)], "absorption", 0.03, 1);
      const cut = { ...s, x: s.x.slice(0, 1800), y: s.y.slice(0, 1800) };
      expect(places(findBands(cut).filter((b) => !b.stray))).toHaveLength(SAMPLE.length - 1);
      expect(findBands(cut).filter((b) => b.stray).length).toBeGreaterThan(1);
    });

    it("sharp bands at the same places are left alone without vapour", () => {
      const found = findBands(made([[2925, 40, 0.12], [1734, 9, 0.05], [1653, 9, 0.1], [1603, 9, 0.05], [1507, 8, 0.2], [1457, 9, 0.1], [1375, 9, 0.05]], "absorption", 0.03, 1));
      expect(places(found)).toEqual([2925, 1734, 1653, 1603, 1507, 1457, 1375]);
      expect(found.every((b) => !b.stray && !b.moved)).toBe(true);
    });

    it("the sharp line of carbon dioxide at 668 is marked if its larger band is there too", () => {
      const marks = (...more: Made[]) => findBands(made([[1708, 24, 0.2], ...more], "absorption", 0.03, 1)).map((b) => b.stray);
      const GAS: Made[] = [[2361, 12, 0.06], [2338, 14, 0.05]];
      expect(marks(...GAS, [668, 5, 0.03])).toEqual(["carbon dioxide", "carbon dioxide", undefined, "carbon dioxide"]);
      expect(marks(...GAS, [668, 18, 0.03])).toEqual(["carbon dioxide", "carbon dioxide", undefined, undefined]);
      expect(marks(...GAS, [668, 5, 0.09])).toEqual(["carbon dioxide", "carbon dioxide", undefined, undefined]);
    });

    it("chloroform left in a film is not taken for it, but the reader is told", () => {
      const s = made([[1708, 24, 0.2], [757, 12, 0.15], [669, 6, 0.04]], "absorption", 0.03, 1);
      const found = findBands(s);
      expect(found.map((b) => b.stray)).toEqual([undefined, undefined, undefined]);
      expect(plainReport("film", bandReport(s, found, found[2], found))).toMatch(/Carbon dioxide in the air has a line at 667 .* a larger band at 2349 .* isn't seen here/);
      expect(plainReport("film", bandReport(s, found, found[1], found))).not.toContain("Carbon dioxide");
    });
  });

  it("from the diamond of an ATR accessory are told from a nitrile", () => {
    const s = made([[2250, 20, 0.08], [2110, 40, 0.012], [1980, 30, 0.01], [1708, 24, 0.3]], "transmittance", 0.05, 0.5);
    const found = findBands(s);
    expect(found.map((b) => b.stray)).toEqual([undefined, "diamond", "diamond", undefined]);
    const said = plainReport("film", bandReport(s, found, found[1], found));
    expect(said).toContain("this is probably the diamond");
  });

  it("above 100% light are not cut off", () => {
    const s = made([[1708, 24, 0.3]], "transmittance", 0.05);
    expect(trusted({ ...s, y: s.y.map((v) => v * 1.3) })[1]).toBeGreaterThan(118);
    // but a few wild readings don't stretch the axis
    expect(trusted({ ...s, y: s.y.map((v, i) => (i % 300 ? v : 180)) })[1]).toBe(115);
  });

  it("have working that adds up", () => {
    let sums = 0;
    for (const s of [...exampleInfrared(), made(BANDS), made(BANDS, "absorption", 0.1, 0.5), { ...made(BANDS), y: made(BANDS).y.map((v) => v / 100), yUnit: "" }]) {
      const all = findBands(s);
      expect(all.length).toBeGreaterThan(5);
      for (const b of all) {
        const { checked, wrong } = wrongSums(plainReport(s.name, bandReport(s, all, b, all)));
        expect(wrong).toEqual([]);
        sums += checked;
        if (b.fwhm) expect(plainReport(s.name, bandReport(s, all, b, all))).toContain(`= ${widthOf(b)} cm`);
      }
    }
    expect(sums).toBeGreaterThan(110);
    expect(wrongSums("A = \u2212log_{10}(28.42/100) = 0.546, and 10 000 / 2922 = 3.42").wrong).toEqual([]);
    expect(wrongSums("A = \u2212log_{10}(28.42/100) = 0.556, and 10 000 / 2922 = 3.52").wrong).toHaveLength(2);
  });

  it("are written as in a paper", () => {
    const bands = findBands(made(BANDS));
    expect(bandList(bands.slice(1, 4))).toBe("2922 (s), 2853 (m), 1708 (s) cm^{\u22121}");
    expect(infraredText(bands.slice(1, 4))).toBe("IR ([ATR, KBr or film]) 2922 (s), 2853 (m), 1708 (s) cm^{\u22121}.");
    expect(bandReport(made(BANDS), bands, bands[3], [bands[3]]).written.result).toBe("film: infrared band at 1708 (s) cm^{\u22121}.");
  });

  it("show the ligand binding in the example", () => {
    const [free, bound] = exampleInfrared().map((s) => findBands(s).map((b) => Math.round(b.x)));
    const near = (list: number[], v: number) => list.some((b) => Math.abs(b - v) <= 3);
    expect([near(free, 1708), near(bound, 1708)]).toEqual([true, false]);
    expect([near(free, 1546), near(bound, 1546)]).toEqual([false, true]);
  });

  it("never have a width below zero, however noisy", () => {
    // a spike far above the smooth curve once gave a crossing on the wrong side of the top
    for (let seed = 1; seed < 60; seed++) {
      const r = random(seed);
      const x = Float64Array.from({ length: 160 }, (_, i) => 500 + i);
      const p = { x, y: x.map((v) => gauss(v, 580, 12) + 0.35 * normal(r)) };
      for (const at of [520, 560, 580, 600, 640]) {
        const m = measurePeak(p, at);
        if (m?.fwhm !== undefined) expect(m.fwhm).toBeGreaterThan(0);
      }
    }
  });
});

describe("infrared files", () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  const read = async (b: string | Uint8Array, name: string) => (await readFile(typeof b === "string" ? enc(b) : b, name, engine))[0];
  const table = (s: Spectrum, digits = 4) => [...s.x].map((v, i) => `${v.toFixed(4)},${s.y[i].toFixed(digits)}`).reverse().join("\n");

  it("without titles are recognised by their range and values", async () => {
    expect(await read(table(made(BANDS)), "a.csv")).toMatchObject({ kind: "transmittance", xUnit: "cm-1", xUnitGuessed: true });
    expect(await read(table(made(BANDS, "absorption")), "b.csv")).toMatchObject({ kind: "absorption", xUnit: "cm-1" });
    // part of a spectrum, with readings a laser's wavenumber over a power of two apart
    const x = Float64Array.from({ length: 700 }, (_, i) => 900 + i * (15798 / 8192));
    expect(await read(table({ ...made([]), x, y: x.map((v) => 0.4 * gauss(v, 1650, 30)) }), "c.csv")).toMatchObject({ kind: "absorption", xUnit: "cm-1" });
  });

  it("leave UV-visible files as they were", async () => {
    for (const [from, to, step] of [[300, 800, 1], [200, 1100, 0.5], [350, 750, 2], [900, 2500, 1], [200, 3300, 2]]) {
      const x = Float64Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step);
      expect(await read(table({ ...made([]), x, y: x.map((v) => Math.exp(-(v - from) / 200)) }), "uv.csv")).toMatchObject({ kind: "other", xUnit: "nm" });
    }
  });

  it("with titles say what they are", async () => {
    const s = await read(`Wavenumber (cm-1),%T\n${table(made(BANDS))}`, "t.csv");
    expect(s).toMatchObject({ kind: "transmittance", xUnit: "cm-1", xUnitGuessed: false });
  });

  it("from a JASCO FT/IR carry their settings", async () => {
    const s = await read(`TITLE\tfilm\nSPECTROMETER/DATA SYSTEM\tJASCO FT/IR-4700\nDELTAX\t-1\nXUNITS\t1/CM\nYUNITS\t%T\nXYDATA\n${[4000, 3999, 3998, 3997].map((v) => `${v}\t98.5`).join("\n")}\n\n##### Extended Information\n[Measurement Information]\nAccumulation\t32\nResolution\t4 cm-1\n`, "film.txt");
    expect(s).toMatchObject({ kind: "transmittance", xUnit: "cm-1", recorded: { instrument: "JASCO FT/IR-4700", scans: 32, resolution: "4 cm⁻¹" } });
  });

  /** A Mattson file with made-up readings. */
  function mattson(y: number[], first = 1000, step = 2): Uint8Array {
    const b = new Uint8Array(512 + 4 * y.length + 40);
    const v = new DataView(b.buffer);
    b.set([0xaa, 0xaa, 0x55, 0x55]);
    v.setFloat64(0x06, first, true);
    v.setFloat64(0x0e, first + step * (y.length - 1), true);
    v.setUint16(0x18, 32, true);
    v.setFloat64(0x124, step, true);
    v.setUint32(0x12c, y.length, true);
    y.forEach((q, i) => v.setFloat32(512 + 4 * i, q, true));
    return b;
  }

  it("from a Mattson spectrometer open", async () => {
    const s = await read(mattson([0.5, 0.25, 0.125, 1]), "Film 1.ABS");
    expect(s).toMatchObject({ name: "Film 1", kind: "absorption", xUnit: "cm-1", recorded: { scans: 32 } });
    expect([[...s.x], [...s.y]]).toEqual([[1000, 1002, 1004, 1006], [0.5, 0.25, 0.125, 1]]);
    await expect(read(mattson([1, 2, 3]), "film.ras")).rejects.toThrow("only absorbance files");
    await expect(read(mattson([1, 2, 3, 4]).slice(0, 520), "cut.abs")).rejects.toThrow();
  });

  /** The smallest Thermo file that says what it holds. Made up, because no real one can be shared here. */
  function spa(y: number[], unit: number): Uint8Array {
    const hist = "Collect Sample\r\n\t Number of sample scans: 32\r\n\t Resolution: 4.000 \r\n";
    const b = new Uint8Array(2048 + 4 * y.length + 512);
    const v = new DataView(b.buffer);
    b.set(enc("Spectral Data File\r\n"), 0);
    b.set(enc("polymer film"), 30);
    v.setUint16(294, 3, true);
    v.setUint32(296, 3500000000, true);
    [[2, 1024, 156], [3, 2048, 4 * y.length], [27, 2048 + 4 * y.length, hist.length]].forEach(([key, at, size], i) => {
      v.setUint8(304 + 16 * i, key);
      v.setUint32(306 + 16 * i, at, true);
      v.setUint32(310 + 16 * i, size, true);
    });
    [y.length, 1, unit].forEach((q, i) => v.setUint32(1028 + 4 * i, q, true));
    v.setFloat32(1040, 4000, true);
    v.setFloat32(1044, 400, true);
    v.setUint32(1060, 32, true);
    y.forEach((q, i) => v.setFloat32(2048 + 4 * i, q, true));
    b.set(enc(hist), 2048 + 4 * y.length);
    return b;
  }

  it("from Thermo OMNIC open", async () => {
    const y = [90, 80, 40, 80, 90, 90, 90, 90, 90, 95];
    const s = await read(spa(y, 16), "film.spa");
    expect(s).toMatchObject({ kind: "transmittance", xUnit: "cm-1", yUnit: "%", recorded: { scans: 32, resolution: "4 cm⁻¹" } });
    expect([s.x[0], s.x[9], [...s.y].reverse()]).toEqual([400, 4000, y]);
    expect(await read(spa([0.1, 0.2, 0.3, 0.2, 0.1], 17), "film.spa")).toMatchObject({ kind: "absorption" });
  });

  /** Several spectra that were saved as one group, each with its title. */
  function spg(titles: string[], y: number[]): Uint8Array {
    const each = 1024 + 4 * y.length;
    const b = new Uint8Array(2048 + each * titles.length);
    const v = new DataView(b.buffer);
    b.set(enc("Spectral Data File\r\n"), 0);
    b.set(enc("group"), 30);
    v.setUint16(294, 3 * titles.length, true);
    titles.forEach((title, k) => {
      const at = 2048 + each * k;
      [[2, at, 156], [107, at + 512, 264], [3, at + 1024, 4 * y.length]].forEach(([key, from, size], i) => {
        const line = 304 + 16 * (3 * k + i);
        v.setUint8(line, key);
        v.setUint32(line + 2, from, true);
        v.setUint32(line + 6, size, true);
      });
      [y.length, 1, 17].forEach((q, i) => v.setUint32(at + 4 + 4 * i, q, true));
      v.setFloat32(at + 16, 4000, true);
      v.setFloat32(at + 20, 400, true);
      b.set(enc(title), at + 512);
      v.setUint32(at + 768, 3500000000 + k, true);
      y.forEach((q, i) => v.setFloat32(at + 1024 + 4 * i, q + k, true));
    });
    return b;
  }

  it("from a group of Thermo OMNIC keep their titles", async () => {
    const got = await readFile(spg(["film, dry", "film, wet"], [0.1, 0.2, 0.3, 0.2, 0.1]), "films.spg", engine);
    expect(got.map((t) => [t.name, t.kind, Number(t.y[0].toFixed(3))])).toEqual([["film, dry", "absorption", 0.1], ["film, wet", "absorption", 1.1]]);
  });

  /** The smallest Bruker OPUS file with an absorbance block, and with the light that it was made from if that is given. */
  function opus(y: number[], light?: number[], result = true): Uint8Array {
    const block = (list: [string, number, number | string][]) => {
      const out: number[] = [];
      for (const [name, type, value] of list) {
        const d = type === 0 ? new Uint8Array(Int32Array.of(value as number).buffer) : type === 1 ? new Uint8Array(Float64Array.of(value as number).buffer) : new Uint8Array(2 * Math.ceil((String(value).length + 1) / 2));
        if (type > 1) d.set(enc(String(value)));
        out.push(...enc(name), 0, type, 0, d.length / 2, 0, ...d);
      }
      out.push(...enc("END"), 0, 0, 0, 0, 0);
      while (out.length % 4) out.push(0);
      return Uint8Array.from(out);
    };
    const readings = (type: number, values: number[]): [number, Uint8Array][] => [
      [type, new Uint8Array(Float32Array.from(values).buffer)],
      [type + 16, block([["DPF", 0, 1], ["NPT", 0, values.length], ["FXV", 1, 4000], ["LXV", 1, 400], ["CSF", 1, 1], ["MXY", 1, 1], ["MNY", 1, 0], ["DXU", 3, "WN"]])],
    ];
    const blocks: [number, Uint8Array][] = [
      ...(result ? readings(4111, y) : []),
      ...(light ? readings(1031, light) : []),
      [32, block([["INS", 2, "ALPHA II"]])],
      [48, block([["NSS", 0, 24], ["RES", 1, 4], ["PLF", 3, "AB"]])],
    ];
    const count = blocks.length + 1;
    let at = 24 + 12 * count;
    const b = new Uint8Array(at + blocks.reduce((s, q) => s + q[1].length, 0));
    const v = new DataView(b.buffer);
    b.set([0x0a, 0x0a, 0xfe, 0xfe]);
    v.setFloat64(4, 920622, true);
    [24, 40, count].forEach((q, i) => v.setInt32(12 + 4 * i, q, true));
    [13312, 3 * count, 24].forEach((q, i) => v.setInt32(24 + 4 * i, q, true));
    blocks.forEach(([type, d], i) => {
      [type, d.length / 4, at].forEach((q, k) => v.setInt32(24 + 12 * (i + 1) + 4 * k, q, true));
      b.set(d, at);
      at += d.length;
    });
    return b;
  }

  /** A PerkinElmer file with the members and types that a real one has. Made up, because no real infrared one can be shared here. */
  function pepe(y: number[], first: number, step: number, xLabel: string, yLabel: string): Uint8Array {
    const le = (size: number, put: (v: DataView) => void) => {
      const v = new DataView(new ArrayBuffer(size));
      put(v);
      return [...new Uint8Array(v.buffer)];
    };
    const i16 = (q: number) => le(2, (v) => v.setInt16(0, q, true));
    const i32 = (q: number) => le(4, (v) => v.setInt32(0, q, true));
    const f64 = (q: number) => le(8, (v) => v.setFloat64(0, q, true));
    const text = (t: string) => [...i16(t.length), ...enc(t)];
    const member = (code: number, type: number, data: number[]) => [...i16(code), ...i32(data.length + 2), ...i16(type), ...data];
    const all = [
      ...member(-29827, 0x7523, text("film")),
      ...member(-29838, 0x751d, [...f64(first), ...f64(first + step * (y.length - 1))]),
      ...member(-29837, 0x751d, [...f64(Math.min(...y)), ...f64(Math.max(...y))]),
      ...member(-29836, 0x751b, f64(step)),
      ...member(-29835, 0x752b, i32(y.length)),
      ...member(-29833, 0x7523, text(xLabel)),
      ...member(-29832, 0x7523, text(yLabel)),
      ...member(-29828, 0x7516, [...i32(8 * y.length), ...y.flatMap(f64)]),
    ];
    return Uint8Array.from([...enc("PEPE"), ...new Array<number>(40).fill(0), ...i16(120), ...i32(all.length), ...all]);
  }

  it("from PerkinElmer Spectrum open", async () => {
    const y = [90, 80, 40, 80, 95];
    const s = await read(pepe(y, 4000, -0.5, "cm-1", "%T"), "film.sp");
    expect(s).toMatchObject({ kind: "transmittance", xUnit: "cm-1", yUnit: "%" });
    expect([[...s.x], [...s.y]]).toEqual([[3998, 3998.5, 3999, 3999.5, 4000], [...y].reverse()]);
    expect(groupOf(s)).toBe("infrared");
    expect(await read(pepe(y, 4000, -0.5, "cm-1", "A"), "film.sp")).toMatchObject({ kind: "absorption", xUnit: "cm-1" });
    // the same, exported as text
    const rows = y.map((v, i) => `${(4000 - i / 2).toFixed(6)},${v.toFixed(6)}`).join("\r\n");
    expect(await read(`film\r\ncm-1,%T\r\n${rows}`, "film.csv")).toMatchObject({ kind: "transmittance", xUnit: "cm-1", xUnitGuessed: false });
    expect(await read(`cm-1,A\r\n${rows}`, "film.csv")).toMatchObject({ kind: "absorption", xUnit: "cm-1", xUnitGuessed: false });
  });

  it("from Bruker OPUS open", async () => {
    const s = await read(opus([0.5, 0.25, 0.125, 0.25, 0.5]), "film.0");
    expect(s).toMatchObject({ kind: "absorption", xUnit: "cm-1", recorded: { scans: 24, resolution: "4 cm⁻¹" } });
    expect([[...s.x], [...s.y]]).toEqual([[400, 1300, 2200, 3100, 4000], [0.5, 0.25, 0.125, 0.25, 0.5]]);
  });

  it("from Bruker OPUS show the result at first, and the light that it was made from only if there is none", async () => {
    const shown = async (file: Uint8Array) => (await readFile(file, "film.0", engine)).map((t) => [t.name, !!t.hidden]);
    const light = [5, 6, 7, 6, 5];
    expect(await shown(opus([0.5, 0.25, 0.125, 0.25, 0.5], light))).toEqual([["film (absorbance)", false], ["film (sample single channel)", true]]);
    expect(await shown(opus([], light, false))).toEqual([["film", false]]);
  });
});

describe("infrared figures", () => {
  const options: FigureOptions = { widthCm: 8.3, heightCm: 6.3, fontPt: 8, linePt: 1, xLabel: "Wavenumber (cm^{-1})", yLabel: "Transmittance (%)", xUnit: "cm-1", xReverse: true, yLog: false, legend: "auto", strip: false, background: true };
  const series = (s: Spectrum, shift = 0): Series => ({ label: s.name, color: "#000000", dash: "", x: s.x, y: s.y.map((v) => v + shift), shift });
  const texts = (svg: string) => [...svg.matchAll(/<text([^>]*)>([^<]*)<\/text>/g)].map((m) => ({ at: m[1], text: m[2] }));

  it("name crowded bands upright, without one on another", () => {
    const [s] = exampleInfrared();
    const bands = findBands(s);
    const labels = bands.map((b) => ({ x: b.x, y: s.y[Math.round((b.x - 400) / 2)], text: b.x.toFixed(0), upright: true, below: true, of: 0 }));
    const { svg, geometry } = renderFigure([series(s)], { ...options, labels, yFit: true, yLimits: [0, 100] });
    const names = texts(svg).filter((t) => t.at.includes("rotate(-90") && !t.at.includes("stroke") && /^\d{3,4}$/.test(t.text));
    expect(names.map((t) => t.text).sort()).toEqual(labels.map((l) => l.text).sort());
    const across = names.map((t) => Number(/translate\(([\d.]+)/.exec(t.at)![1])).sort((a, b) => a - b);
    for (let i = 1; i < across.length; i++) expect(across[i] - across[i - 1]).toBeGreaterThan(6);
    expect(across[0]).toBeGreaterThan(geometry.left);
    expect(across.at(-1)).toBeLessThan(geometry.right);
  });

  it("have lines to their bands that cross neither a band, nor a label, nor each other", () => {
    const x = Float64Array.from({ length: 1801 }, (_, i) => 400 + 2 * i);
    const bands = [[1732, 70], [1654, 66], [1600, 40], [1546, 60], [1496, 45], [1466, 52], [1272, 60], [1240, 58], [1176, 63], [1120, 60]];
    const y = x.map((v) => 95 - bands.reduce((n, [at, deep]) => n + deep / (1 + ((v - at) / 9) ** 2), 0));
    for (const below of [true, false]) {
      // the same upside down, as absorbance
      const s: Series = { label: "made up", color: "#000000", dash: "", x, y: below ? y : y.map((v) => 100 - v) };
      const labels = bands.map(([at, weight]) => ({ x: at, y: s.y[(at - 400) / 2], text: String(at), upright: true, below, of: 0, weight }));
      const { svg, geometry: g } = renderFigure([s], { ...options, labels, yFit: true });
      const lines = [...svg.matchAll(/<path d="M([\d.]+) ([\d.]+)V([\d.]+)L([\d.]+) ([\d.]+)" stroke="#8a8a8a"/g)].map((m) => m.slice(1).map(Number)).sort((p, q) => p[0] - q[0]);
      expect(g.labels!.length + g.omitted.length).toBe(bands.length);
      expect(lines.length).toBeGreaterThan(6);
      const way = below ? 1 : -1;
      lines.forEach(([at, tip, knee, to, end], i) => {
        // straight on from the band, then aside behind the last band that is passed, and there the labels begin
        expect(way * (knee - tip)).toBeGreaterThanOrEqual(0);
        const passed = Array.from(x.keys()).filter((k) => g.px(x[k]) >= Math.min(at, to) - 0.5 && g.px(x[k]) <= Math.max(at, to) + 0.5);
        for (const k of passed) expect(way * (knee - g.py(s.y[k]))).toBeGreaterThan(0);
        for (const b of g.labels!) expect(way > 0 ? b.y > end : b.y + b.height < end).toBe(true);
        if (i) expect([knee, end, to > lines[i - 1][3]]).toEqual([lines[0][2], lines[0][4], true]);
      });
    }
  });

  it("leave out the names of the weakest bands where there is no space", () => {
    const s = exampleInfrared()[0];
    const at = Array.from({ length: 40 }, (_, i) => 420 + 14 * i);
    const labels = [...at, 2922].map((x) => ({ x, y: 50, text: String(x), upright: true, below: true, of: 0, weight: x === 700 ? 9 : x / 1e4 }));
    const { svg, geometry } = renderFigure([series(s)], { ...options, labels, yFit: true, yLimits: [0, 100] });
    const names = texts(svg).filter((t) => t.at.includes("rotate(-90") && !t.at.includes("stroke") && /^\d{3,4}$/.test(t.text));
    expect(names.length + geometry.omitted.length).toBe(labels.length);
    expect(geometry.omitted.length).toBeGreaterThan(5);
    expect(names.map((t) => t.text)).toEqual(expect.arrayContaining(["700", "2922", "966"]));
    const across = names.map((t) => Number(/translate\(([\d.]+)/.exec(t.at)![1]));
    expect(Math.min(...across)).toBeGreaterThan(geometry.left);
    expect(Math.max(...across)).toBeLessThan(geometry.right);
    expect(renderFigure([series(s)], { ...options, labels: labels.slice(-1) }).geometry.omitted).toEqual([]);
  });

  it("have no numbers a transmittance can't reach", () => {
    const s = exampleInfrared()[0];
    const { svg } = renderFigure([series(s)], { ...options, yFit: true, yLimits: [0, 100], yRange: [-20, 140] });
    const numbers = texts(svg).map((t) => Number(t.text)).filter((v) => v < 400);
    expect(numbers.length).toBeGreaterThan(2);
    expect(Math.max(...numbers)).toBe(100);
    expect(Math.min(...numbers)).toBe(0);
  });

  it("stay readable when a named band is cut off far above the rest", () => {
    const s = made([[2922, 60, 6], [1708, 24, 0.5]], "absorption", 0.05);
    const y = s.y.map((v, i) => (Math.abs(s.x[i] - 2922) < 20 ? 9 : v));
    const labels = [2922, 1708].map((x) => ({ x, y: y[(x - 400) / 2], text: String(x), upright: true, of: 0 }));
    const { svg, geometry } = renderFigure([{ ...series(s), y }], { ...options, yLabel: "Absorbance", labels, yData: [0, 2.9] });
    expect(geometry.yRange[1]).toBeLessThan(7);
    expect(geometry.yRange[0]).toBeGreaterThan(-1);
    expect(texts(svg).some((t) => t.text === "2922")).toBe(true);
  });

  it("can stack traces without losing their values", () => {
    const list = exampleInfrared().map((s) => treated(s, "absorbance", true));
    const step = stackStep(list);
    list[0].y.forEach((v, i) => expect(v + step).toBeGreaterThan(list[1].y[i]));
    const csv = toCsv({ series: [series(list[0], step), series(list[1])], xLabel: "x", yLabel: "y" }).split("\r\n")[2].split(",").map(Number);
    expect(csv[1]).toBeCloseTo(list[0].y[0], 5);
    expect(csv[3]).toBeCloseTo(list[1].y[0], 5);
    // noise far beyond the values that count doesn't push the traces apart
    const wild = { x: list[1].x, y: list[1].y.map((v, i) => (i % 400 ? v : 8)) };
    expect(stackStep([list[0], wild], undefined, [[0, 0.5], [0, 0.4]])).toBeLessThan(0.6);
  });

  it("say percent only for numbers up to 100", () => {
    expect([yLabel(["transmittance"], "none", true), yLabel(["transmittance"], "none"), yLabel(["absorption"], "none", true)]).toEqual(["Transmittance (%)", "Transmittance", "Absorbance"]);
  });

  it("have a caption and methods of their own", () => {
    const s = { ...made(BANDS), recorded: { instrument: "Bruker ALPHA II", scans: 24, resolution: "4 cm⁻¹" } };
    const shown: Shown = { traces: [s, s], unit: "cm-1", normalise: "none", rescaled: false, strip: false, labelled: true, structures: [], infrared: true, converted: "absorption", flat: true, stacked: true };
    expect(caption(shown)).toBe("Infrared spectra of [sample]. The spectra are offset for clarity. Numbers on the curves give the positions of the bands in cm^{\u22121}.");
    const all = methods(shown, [s, s], [], "0").methods.join(" ");
    expect(all).toContain("Infrared spectra were recorded on a Bruker ALPHA II FTIR spectrometer, as the average of 24 scans at a resolution of 4 cm^{\u22121}. Samples were measured [as solids by ATR, in KBr discs or in solution].");
    expect(all).toContain("Transmittance was converted to absorbance, ~{A} = \u2212log_{10}~{T}.");
    expect(all).toContain("A rubber-band baseline was subtracted from each absorbance spectrum.");
    expect(all).not.toMatch(/path length|solvent/);
  });

  it("have no solvent in the caption of a tool either", () => {
    const s = made(BANDS);
    const own = "spectrum of [sample] in [solvent], fitted with two Gaussian bands.";
    const shown: Shown = { traces: [s], unit: "cm-1", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [], own: `Infrared ${own}` };
    expect(caption(shown)).toBe("Infrared spectrum of [sample], fitted with two Gaussian bands.");
    // light that went through a solution keeps it, and the example isn't of quantum dots
    expect(caption({ ...shown, traces: [{ ...s, kind: "absorption", x: Float64Array.of(300, 800), xUnit: "nm" }], own: `Absorption ${own}` })).toBe(`Absorption ${own}`);
    expect(caption({ ...shown, traces: [{ ...s, recorded: { simulated: true } }] })).toBe("Infrared spectrum of simulated samples, fitted with two Gaussian bands.");
  });
});
