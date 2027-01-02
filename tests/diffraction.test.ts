import { describe, expect, it } from "vitest";
import { beneath, crystalReport, patternReport, sizeOf, sizeText, xrdPeakReport } from "../src/core/diffracted";
import { renderFigure, type FigureOptions } from "../src/core/figure";
import { toCsv } from "../src/core/csv";
import { KNOWN, planeText, type Crystal } from "../src/core/lattice";
import { calculated, farthest, freeIn, linesOf, polarised, powderLines, RADIATION, radiationFrom, withFree } from "../src/core/powder";
import { fitPattern, type PatternInput } from "../src/core/powderfit";
import { elementsIn, madeOf, matches } from "../src/core/powdermatch";
import { toUnit } from "../src/core/process";
import { xrayFactor } from "../src/core/scattering";
import { CITE } from "../src/core/sources";
import type { Spectrum } from "../src/core/types";
import { toQ, toTwoTheta } from "../src/core/units";
import { caption, methods, type Shown } from "../src/core/writeup";
import { savitzkyGolay } from "../src/core/prepare";
import { asAngles, hidden, scherrer, uncertainty, xrdPeaks } from "../src/core/xrdpeaks";
import { counted, exampleXrd } from "../src/example-xrd";
import { noise } from "./make";
import { counts } from "./photons";

const crystal = (name: string): Crystal => KNOWN.find((c) => c.name === name)!;
const Cu = RADIATION.Cu;
const [ZB, WZ] = [crystal("CdSe, zinc blende"), crystal("CdSe, wurtzite")];
/** Small crystals of one kind, and a mixture of two that have most of their lines in the same places. */
const selenide = (): Spectrum[] => [
  counted("CdSe dots, 3.5 nm", [{ crystal: "CdSe, zinc blende", share: 1, size: 3.5, scale: 0.998 }], 1100, 351),
  counted("CdSe after heating", [{ crystal: "CdSe, wurtzite", share: 0.7, size: 9, scale: 1 }, { crystal: "CdSe, zinc blende", share: 0.3, size: 7, scale: 1 }], 2400, 902),
];
const input = (crystals: Crystal[], more: Partial<PatternInput> = {}): PatternInput => ({ crystals, range: [18, 80], terms: 6, instrument: 0.1, height: false, strain: false, loose: false, ...more });

describe("the lines of a powder", () => {
  it("are where they are for silicon, and about as strong", () => {
    // angles and strengths that the ICDD (27-1402) gives for silicon; strengths measured there are a little lower than those of a perfect powder
    const lines = linesOf(crystal("Si"), Cu, 90).filter((l) => l.height > 0.001);
    const known: [string, number, number][] = [["(111)", 28.44, 100], ["(220)", 47.3, 55], ["(311)", 56.12, 30], ["(400)", 69.13, 6], ["(331)", 76.38, 11], ["(422)", 88.03, 12]];
    expect(lines.map((l) => planeText(l.hkl))).toEqual(known.map((k) => k[0]));
    lines.forEach((l, i) => {
      expect(Math.abs(toTwoTheta(l.q, Cu.first) - known[i][1])).toBeLessThan(0.02);
      expect(Math.abs(100 * l.height - known[i][2])).toBeLessThan(10);
    });
  });

  it("come from atoms in their right places: each in the middle of four others in wurtzite", () => {
    // from one atom to all of the other element, in nm
    const bonds = ({ cell: [a, , c], atoms }: Crystal) => {
      const [metal, other] = [atoms![0].element, atoms!.at(-1)!.element].map((e) => atoms!.filter((q) => q.element === e));
      const at = other[0].at;
      return metal.flatMap((m) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => [-1, 0, 1].map((k) => {
        const [u, v, w] = [m.at[0] - at[0] + i, m.at[1] - at[1] + j, m.at[2] - at[2] + k];
        return Math.hypot(a * Math.sqrt(u * u + v * v - u * v), c * w);
      })))).sort((p, q) => p - q);
    };
    const some = KNOWN.filter((c) => c.name.endsWith(", wurtzite"));
    expect(some.length).toBeGreaterThan(4);
    for (const c of some) {
      const d = bonds(c);
      expect([c.name, d[3] / d[0] < 1.02, d[4] / d[0] > 1.5]).toEqual([c.name, true, true]);
    }
    // molybdenum and tungsten are as large as each other, so their bonds are as long
    for (const other of ["S", "Se"]) expect(Math.abs(bonds(crystal(`Mo${other}_{2}, 2H`))[0] - bonds(crystal(`W${other}_{2}, 2H`))[0])).toBeLessThan(0.001);
    // (002) over (100) of zinc oxide powder, for which NBS Circular 539 (1953, vol. II, p. 26) has 56 and 71
    const [first, second] = linesOf(crystal("ZnO, wurtzite"), Cu, 40);
    expect(Math.abs(second.height / first.height - 56 / 71)).toBeLessThan(0.06);
  });

  it("lie where the National Bureau of Standards measured them, for the cells that are from there", () => {
    // d in \u00e5ngstr\u00f6m, from Monograph 25, section 3, pages 58 and 16, and Circular 539, volume V, page 7 (its axes stand in another order)
    for (const [name, plane, d] of [["ZnTe, zinc blende", "(220)", 2.159], ["Bi_{2}Te_{3}", "(110)", 2.192], ["Sb_{2}S_{3}, stibnite", "(112)", 3.053]] as const) {
      const l = linesOf(crystal(name), Cu, 60).find((q) => planeText(q.hkl) === plane)!;
      expect([name, Math.abs((2 * Math.PI) / l.q - d) < 0.002]).toEqual([name, true]);
    }
  });

  it("follow from the planes, whatever the X-rays", () => {
    const [cu, mo] = [linesOf(WZ, Cu, 60), linesOf(WZ, RADIATION.Mo, 30)];
    expect(cu.slice(0, 3).map((l) => planeText(l.hkl))).toEqual(["(100)", "(002)", "(101)"]);
    expect(mo[0].q).toBeCloseTo(cu[0].q, 6);
    // a cell twice as large has its lines at half the q
    expect(linesOf(WZ, Cu, 60, 2)[0].q).toBeCloseTo(cu[0].q / 2, 6);
  });

  it("keep the symmetry of a cell when it changes", () => {
    expect(freeIn([4.3, 4.3, 7, 90, 90, 120])).toEqual([0, 2]);
    expect(withFree([4.3, 4.3, 7, 90, 90, 120], [4.4, 7.1])).toEqual([4.4, 4.4, 7.1, 90, 90, 120]);
    expect(withFree([5, 6, 7, 90, 100, 90], [5.1, 6.1, 7.1, 101])).toEqual([5.1, 6.1, 7.1, 90, 101, 90]);
  });

  it("know the usual tubes by the wavelength", () => {
    expect(radiationFrom(1.5406)).toMatchObject({ tube: "Cu", second: Cu.second });
    expect(radiationFrom(1.5418)).toMatchObject({ tube: "Cu" });
    expect(radiationFrom(0.7093, "Mo")).toMatchObject({ tube: "Mo" });
    expect(radiationFrom(0.8265)).toEqual({ first: 0.8265 });
    expect(radiationFrom()).toMatchObject({ tube: "Cu", guessed: true });
  });
});

describe("the size from a pattern of gold with few counts", () => {
  // lines as wide as Scherrer's formula says, spread by an instrument of 0.1 degrees
  const [size, a, instrument] = [20, 4.0782, 0.1];
  const x = Float64Array.from({ length: 1101 }, (_, i) => 30 + i * 0.02);
  const pure = new Float64Array(x.length);
  for (const [n, height] of [[3, 100], [4, 48]]) {
    for (const [wave, part] of [[Cu.first, 1], [Cu.second!, 0.5]]) {
      const half = Math.asin((wave * Math.sqrt(n)) / 2 / a);
      const at = (360 / Math.PI) * half;
      const width = ((180 / Math.PI) * 0.09 * wave) / (size * Math.cos(half));
      const shifts = Array.from({ length: 25 }, (_, i) => (i - 12) / 4);
      const all = shifts.reduce((s, z) => s + Math.exp((-z * z) / 2), 0);
      x.forEach((v, i) => {
        for (const z of shifts) pure[i] += (height * part * Math.exp((-z * z) / 2)) / all / (1 + 4 * ((v - at - (z * instrument) / 2.3548) / width) ** 2) / 100;
      });
    }
  }
  const found = (top: number) => {
    const next = noise(12);
    return Array.from({ length: 24 }, () => {
      const y = pure.map((v) => {
        const mean = 150 + top * v;
        return Math.max(0, Math.round(mean + Math.sqrt(mean) * next()));
      });
      const peak = xrdPeaks({ x, y, xUnit: "2theta", radiation: { ...Cu } }).peaks.filter((p) => Math.abs(p.at - 38.19) < 0.5).sort((b, c) => c.area - b.area)[0];
      return scherrer(peak, Cu.first, instrument, 0.9);
    });
  };

  it("is right on average, and its error covers the truth", () => {
    for (const top of [500, 5000]) {
      const all = found(top);
      const mean = all.reduce((s, v) => s + v.size, 0) / all.length;
      expect(Math.abs(mean / size - 1)).toBeLessThan(0.04);
      const told = all.filter((v) => Number.isFinite(v.error));
      expect(told.length).toBeGreaterThan(20);
      expect(told.filter((v) => Math.abs(v.size - size) < 2 * v.error!).length / told.length).toBeGreaterThan(0.8);
    }
  });
});

describe("angles and q", () => {
  it("turn into each other", () => {
    expect(toQ(28.442, Cu.first)).toBeCloseTo((2 * Math.PI) / 3.1356, 3);
    expect(toTwoTheta(toQ(63.2, 0.7093), 0.7093)).toBeCloseTo(63.2, 9);
  });

  it("bring patterns made with other X-rays together", () => {
    const [a, b] = [RADIATION.Cu, RADIATION.Mo].map((r): Spectrum => ({ ...calculated(crystal("Au"), r, 10, [10, 80]), source: "" }));
    const top = (p: { x: Float64Array; y: Float64Array }) => p.x[p.y.reduce((m, v, i) => (v > p.y[m] ? i : m), 0)];
    expect(top(a) - top(b)).toBeGreaterThan(15);
    const at = (s: Spectrum) => top(toUnit(s, "2theta", false, Cu.first));
    expect(Math.abs(at(a) - at(b))).toBeLessThan(0.1);
    expect(Math.abs(at(a) - 38.18)).toBeLessThan(0.15);
  });
});

/** A pattern with peaks of known places and widths on a sloping background, with the scatter of counts. */
function made(peaks: { at: number; width: number; high: number }[], seed = 3): Spectrum {
  const next = noise(seed);
  const x = Float64Array.from({ length: 3001 }, (_, i) => 20 + 0.02 * i);
  const y = x.map((v) => {
    const mean = 200 + 300 * Math.exp(-(v - 20) / 15) + peaks.reduce((sum, p) => {
      const second = toTwoTheta(toQ(p.at, 1) * (Cu.second! / Cu.first), 1);
      const one = (c: number) => 0.7 * Math.exp(-4 * Math.LN2 * ((v - c) / p.width) ** 2) + 0.3 / (1 + 4 * ((v - c) / p.width) ** 2);
      return sum + p.high * (one(p.at) + 0.5 * one(second));
    }, 0);
    return Math.max(0, Math.round(mean + Math.sqrt(mean) * next()));
  });
  return { name: "made", source: "", kind: "xrd", x, y, xUnit: "2theta", yUnit: "counts", radiation: { ...Cu }, warnings: [] };
}

describe("peaks", () => {
  it("are found with their widths, and no others are", () => {
    const real = [{ at: 28.44, width: 0.35, high: 2500 }, { at: 47.3, width: 0.4, high: 1200 }, { at: 56.12, width: 0.45, high: 500 }, { at: 69.1, width: 0.5, high: 90 }];
    const { peaks } = xrdPeaks(made(real));
    expect(peaks).toHaveLength(real.length);
    peaks.forEach((p, i) => {
      expect(Math.abs(p.at - real[i].at)).toBeLessThan(Math.max(0.005, 5 * p.error));
      expect(Math.abs(p.width / real[i].width - 1)).toBeLessThan(i === 3 ? 0.35 : 0.06);
    });
  });

  it("aren't seen in noise", () => {
    for (const seed of [1, 2, 3, 4]) expect(xrdPeaks(made([], seed)).peaks).toHaveLength(0);
  });

  it("are told apart when they are wide and overlap", () => {
    const { peaks } = xrdPeaks(made([{ at: 26, width: 2.6, high: 900 }, { at: 30.1, width: 2.8, high: 800 }, { at: 43.1, width: 3, high: 600 }]));
    expect(peaks.filter((p) => p.share > 0.2).map((p) => Math.round(p.at))).toEqual([26, 30, 43]);
  });

  it("are the same after smoothing, and what is left of the noise isn't among them", () => {
    const { x, y } = calculated(ZB, Cu, 4, [15, 75]);
    const raw = { x, y: counts(y.map((v) => 300 + 20 * v), 2) };
    const found = (y: Float64Array) => xrdPeaks({ x, y, xUnit: "2theta", radiation: Cu } as never).peaks;
    const before = found(raw.y);
    expect(hidden(raw.y, uncertainty(raw))).toBe(1);
    expect(before.length).toBeGreaterThan(4);
    for (const window of [9, 21, 51]) {
      const smooth = savitzkyGolay(raw, window);
      expect(hidden(smooth, uncertainty({ y: smooth }))).toBeGreaterThan(window / 6);
      const after = found(smooth);
      expect([window, after.length]).toEqual([window, before.length]);
      after.forEach((q, i) => {
        expect(Math.abs(q.at - before[i].at)).toBeLessThan(0.1);
        expect(Math.abs(q.width / before[i].width - 1)).toBeLessThan(0.15);
        expect(q.error).toBeLessThan(3 * before[i].error);
      });
    }
  });
  it("are neither lost nor made up where many lines were smoothed elsewhere, over any window and with any of the usual filters", () => {
    // what each filter leaves of a single reading: the mean of 9, and polynomials of order 2 and 4 over 9 (Savitzky and Golay, Anal. Chem. 1964, 36, 1627, tables I and II)
    const FILTERS = [Array(9).fill(1 / 9), [-21, 14, 39, 54, 59, 54, 39, 14, -21].map((v) => v / 231), [15, -55, 30, 135, 179, 135, 30, -55, 15].map((v) => v / 429)];
    for (const [name, size] of [["AgInS_{2}, orthorhombic", 20], ["CsPbBr_{3}, cubic", 12], ["ZnS, wurtzite", 20]] as const) {
      const { x, y } = calculated(crystal(name), Cu, size, [15, 60]);
      const raw = { x, y: counts(y.map((v) => 100 + 20 * v), 4).map((v) => v / 0.37) };
      expect([name, hidden(raw.y, uncertainty(raw))]).toEqual([name, 1]);
      const right = uncertainty(raw);
      for (const f of FILTERS) {
        const smooth = raw.y.map((v, i) => (i < 4 || i > x.length - 5 ? v : f.reduce((s, w, j) => s + w * raw.y[i + j - 4], 0)));
        const seen = uncertainty({ y: smooth });
        const found = hidden(smooth, seen) / right.map((v, i) => v / seen[i]).sort()[x.length >> 1];
        expect(found, name).toBeGreaterThan(0.75);
        expect(found, name).toBeLessThan(1.35);
      }
      // without those that the end of the pattern cuts off
      const at = (y: Float64Array) => xrdPeaks({ x, y, xUnit: "2theta", radiation: Cu } as never).peaks.filter((q) => q.share > 0.03 && q.at < 59).map((q) => q.at.toFixed(0));
      const before = at(raw.y);
      expect(before.length).toBeGreaterThan(4);
      for (const window of [9, 21]) expect([name, window, at(savitzkyGolay(raw, window))]).toEqual([name, window, before]);
    }
  });
  it("aren't mistaken for smoothed noise when there are many of them, or no noise at all", () => {
    for (const [name, size, by] of [["CsPbBr_{3}, orthorhombic", 12, 5], ["CuS, covellite", 12, 5], ["CdSe, wurtzite", 4, 1], ["SiO_{2}, quartz", 4, 1]] as const) {
      const all = calculated(crystal(name), Cu, size, [10, 80]).y.filter((_, i) => i % by === 0);
      // counts per second aren't whole numbers
      for (const y of [all, counts(all.map((v) => 100 + 20 * v), 1).map((v) => v / 0.37)]) expect([name, hidden(y, uncertainty({ y }))]).toEqual([name, 1]);
    }
  });
  it("are told apart where two lines first look like one wide hump", () => {
    // PbS had one peak 4 degrees wide in place of (311) and (222), and haematite one in place of its two strongest
    for (const [name, at] of [["PbS, rock salt", [26, 30, 43, 51, 53]], ["Fe_{2}O_{3}, haematite", [24, 33, 36, 41, 49, 54, 58]], ["CdSe, wurtzite", [24, 25, 27, 35, 42, 46, 49, 50, 51, 56]]] as const) {
      const { x, y } = calculated(crystal(name), Cu, 12, [15, 60]);
      const { peaks } = xrdPeaks({ x, y: counts(y.map((v) => 100 + 20 * v), 4), xUnit: "2theta", radiation: Cu } as never);
      const strong = peaks.filter((q) => q.share > 0.03);
      expect([name, strong.map((q) => Math.round(q.at))]).toEqual([name, at]);
      for (const q of strong) expect([name, q.at, q.width > 0.7 && q.width < 1]).toEqual([name, q.at, true]);
    }
    // four lines of covellite between 56 and 60 degrees come out one after the other, and none is wider than a degree
    const { x, y } = calculated(crystal("CuS, covellite"), Cu, 20, [20, 80]);
    const { peaks } = xrdPeaks({ x, y: counts(y.map((v) => 100 + 20 * v), 4), xUnit: "2theta", radiation: Cu } as never);
    expect(peaks.filter((q) => q.width > 1.2).map((q) => [q.at, q.width])).toEqual([]);
  });
  it("are all found when the first guess at them was poor", () => {
    // the hump at 45 degrees starts as two peaks, but is three. Dropping one by one used to end with none of nine
    const { x, y } = calculated(WZ, Cu, 3, [15, 75]);
    for (const seed of [1, 2, 3]) {
      const { peaks } = xrdPeaks({ x, y: counts(y.map((v) => 300 + 20 * v), seed), xUnit: "2theta", radiation: Cu } as never);
      for (const at of [24.1, 26.8, 35.1, 42, 45.7, 49.6]) expect([seed, at, peaks.some((q) => Math.abs(q.at - at) < 0.3)]).toEqual([seed, at, true]);
    }
  });
  it("give sizes with Scherrer's equation", () => {
    // 0.9 × 0.15406 nm / (1° in radians × cos 15°)
    expect(scherrer({ at: 30, width: 1, widthError: 0.01 }, 1.5406, 0, 0.9).size).toBeCloseTo((0.9 * 0.15406) / ((Math.PI / 180) * Math.cos(Math.PI / 12)), 6);
    expect(scherrer({ at: 30, width: 0.11, widthError: 0.01 }, 1.5406, 0.1, 0.9).limit).toBe(true);
    const t = made([{ at: 40, width: 1, high: 2000 }]);
    const { peaks } = xrdPeaks(t);
    const said = xrdPeakReport("s", peaks[0], peaks, Cu, { K: 0.9, instrument: 0.1, known: true });
    expect(said.results.map((r) => r.name)).toContain("Crystallite size");
    expect(said.steps.join(" ")).toMatch(/Bragg/);
    expect(said.written.result).toMatch(/^The XRD peak of s at 2~\{\u03b8\} = 40\.0\u00b0 \(~\{d\} = 2\.25 \u00c5\) has a width \(FWHM\) of 1\.\d\d\u00b0, which gives a crystallite size of [\d.]+ nm\.$/);
    expect(said.written.method[0].text).toBe("Crystallite sizes were estimated from the widths (FWHM) ~{B} of peaks in the XRD patterns with the Scherrer equation (~{K} = 0.9), corrected for an instrumental broadening ~{b} of 0.1\u00b0 as ~{\u03b2} = ~{B} \u2212 ~{b}^{2}/~{B}.");
  });
});

/**
 * What a ball cut from a crystal scatters, from the distances between its atoms (P. Debye, Ann. Phys. 1915, 351, 809).
 * It knows nothing of planes, cells or widths, so it checks all of those.
 */
function ball(c: Crystal, nm: number): Spectrum {
  const [a, b, d, , , gamma] = c.cell.map((v, i) => (i < 3 ? 10 * v : (v * Math.PI) / 180));
  const n = [a, b, d].map((v) => Math.ceil((10 * nm) / v) + 1);
  const atoms: { e: number; p: number[] }[] = [];
  const kinds = [...new Set(c.atoms!.map((q) => q.element))];
  for (let i = -n[0]; i <= n[0]; i++) for (let j = -n[1]; j <= n[1]; j++) for (let k = -n[2]; k <= n[2]; k++) for (const q of c.atoms!) {
    const [u, v, w] = [i + q.at[0], j + q.at[1], k + q.at[2]];
    const p = [u * a + v * b * Math.cos(gamma), v * b * Math.sin(gamma), w * d];
    if (Math.hypot(...p) < 5 * nm) atoms.push({ e: kinds.indexOf(q.element), p });
  }
  const step = 0.02;
  const far = Math.ceil((10 * nm) / step) + 2;
  const pairs = kinds.flatMap((_, i) => kinds.slice(i).map((__, j) => ({ i, j: i + j, count: new Float64Array(far) })));
  for (let i = 0; i < atoms.length; i++) for (let j = i + 1; j < atoms.length; j++) {
    const [p, q] = [atoms[i], atoms[j]];
    const r = Math.hypot(p.p[0] - q.p[0], p.p[1] - q.p[1], p.p[2] - q.p[2]);
    pairs.find((h) => h.i === Math.min(p.e, q.e) && h.j === Math.max(p.e, q.e))!.count[Math.round(r / step)] += 2;
  }
  const own = kinds.map((_, k) => atoms.filter((q) => q.e === k).length);
  const some = pairs.map((h) => ({ ...h, at: [...h.count.keys()].filter((k) => h.count[k]) }));
  const x = Float64Array.from({ length: 621 }, (_, i) => 18 + 0.1 * i);
  const y = x.map((v) => {
    const q = toQ(v, Cu.first);
    const f = kinds.map((e) => xrayFactor(e, (q / (4 * Math.PI)) ** 2));
    let sum = own.reduce((s, m, k) => s + m * f[k] ** 2, 0);
    for (const h of some) sum += f[h.i] * f[h.j] * h.at.reduce((s, k) => s + (h.count[k] * Math.sin(q * k * step)) / (q * k * step), 0);
    return (sum * polarised((v * Math.PI) / 360) * Math.exp((-0.6 * q * q) / (8 * Math.PI ** 2))) / 1000;
  });
  return { name: "ball", source: "", kind: "xrd", x, y, xUnit: "2theta", yUnit: "", radiation: { tube: "Cu", first: Cu.first }, warnings: [] };
}

describe("lines that run together", () => {
  const measured = (c: Crystal, size: number) => {
    const { x, y } = calculated(c, Cu, size, [15, 75]);
    const fit = xrdPeaks({ x, y: counts(y.map((v) => 300 + 20 * v), 3), xUnit: "2theta", radiation: Cu } as never);
    return { fit, top: fit.peaks.reduce((a, b) => (b.area > a.area ? b : a)) };
  };
  const o = { K: 0.9, instrument: 0.1, known: false };
  // what K = 0.9 gives for a sphere
  const right = (size: number) => (0.9 / 1.068) * size;

  it("are named for small wurtzite dots, whose size is then only a lower limit", () => {
    const c = crystal("CdS, wurtzite");
    const { fit, top } = measured(c, 2);
    const under = beneath(top, fit.peaks, { crystal: c }, Cu);
    expect(under).toEqual({ crystal: "CdS, wurtzite", planes: ["(100)", "(002)", "(101)"], hump: true });
    const { size } = scherrer(top, Cu.first, 0.1, 0.9);
    expect(size).toBeLessThan(0.8 * right(2));
    expect(sizeText(top, Cu, o, under.hump)).toMatch(/^over 1\.\d$/);
    const r = xrdPeakReport("dots", top, fit.peaks, Cu, o, under);
    expect(r.results.at(-1)!.value).toMatch(/^over 1\.\d nm$/);
    expect(r.cautions.join(" ")).toContain("can be the lines (100), (002) and (101) of CdS, wurtzite together");
    expect(r.written.result).toMatch(/a crystallite size of at least 1\.\d nm\.$/);
    // a line that stands alone gives the size
    const alone = fit.peaks.filter((q) => beneath(q, fit.peaks, { crystal: c }, Cu).planes.length === 1).map((q) => scherrer(q, Cu.first, 0.1, 0.9).size / right(2));
    expect(alone.length).toBeGreaterThan(0);
    for (const v of alone) expect(Math.abs(v - 1)).toBeLessThan(0.25);
  });
  it("aren't seen where a peak is one line, or lines close together", () => {
    for (const [name, size] of [["CdSe, zinc blende", 3], ["PbS, rock salt", 3], ["CdSe, wurtzite", 15], ["CuInS_{2}, chalcopyrite", 8]] as const) {
      const { fit, top } = measured(crystal(name), size);
      const under = beneath(top, fit.peaks, { crystal: crystal(name) }, Cu);
      expect([name, under.planes.length > 0, under.hump]).toEqual([name, true, false]);
      expect(xrdPeakReport("dots", top, fit.peaks, Cu, o, under)).toEqual(xrdPeakReport("dots", top, fit.peaks, Cu, o));
    }
  });
});

describe("the fit of a whole pattern", () => {
  for (const [name, c, nm] of [["zinc blende", ZB, 3.5], ["wurtzite", WZ, 4]] as const) {
    it(`gives the size of a ball of ${name} atoms`, () => {
      const t = ball(c, nm);
      const p = asAngles(t);
      expect(matches(p, p.radiation, KNOWN, xrdPeaks(t)).slice(0, 6).map((m) => m.crystal.name)).toContain(c.name);
      const fit = fitPattern(p, p.radiation, input([c], { instrument: 0 }))!;
      expect(Math.abs(sizeOf(fit.phases[0], 1.068).v / nm - 1)).toBeLessThan(0.05);
      expect(Math.abs(fit.phases[0].cell[0] / (10 * c.cell[0]) - 1)).toBeLessThan(0.003);
    });
  }

  it("finds the sizes, cells and shares that the examples on the page were made with", () => {
    const [anatase, rutile] = [crystal("TiO_{2}, anatase"), crystal("TiO_{2}, rutile")];
    const [cold, hot] = exampleXrd().map(asAngles);
    const a = fitPattern(cold, cold.radiation, input([anatase]))!;
    expect(Math.abs(sizeOf(a.phases[0], 1.068).v - 6)).toBeLessThan(0.15);
    expect(Math.abs(a.phases[0].cell[0] / (10 * anatase.cell[0]) - 1.001)).toBeLessThan(0.0005);
    const b = fitPattern(hot, hot.radiation, input([rutile, anatase]))!;
    // the hump of a glass holder moves the shares by up to 2%, as the guide says
    expect(Math.abs(b.phases[0].share.v - 0.7)).toBeLessThan(0.025);
    expect(b.phases.map((p) => Math.round(sizeOf(p, 1.068).v))).toEqual([16, 11]);
    expect(b.rwp).toBeLessThan(1.15 * b.expected);
    const said = patternReport("s", b, input([rutile, anatase]), { K: 0.9, instrument: 0.1, known: false });
    expect(said.cautions).toEqual(["The shares are of what is crystalline. Ligands, solvent and anything without order aren\u2019t counted."]);
  });

  it("finds them where the lines of two crystals lie in the same places", () => {
    const [cold, hot] = selenide().map((t) => ({ t, p: asAngles(t) }));
    const a = fitPattern(cold.p, cold.p.radiation, input([ZB]))!;
    expect(Math.abs(sizeOf(a.phases[0], 1.068).v - 3.5)).toBeLessThan(0.12);
    expect(Math.abs(a.phases[0].cell[0] / (10 * ZB.cell[0]) - 0.998)).toBeLessThan(0.001);
    const b = fitPattern(hot.p, hot.p.radiation, input([WZ, ZB]))!;
    expect(Math.abs(b.phases[0].share.v - 0.7)).toBeLessThan(0.03);
    expect(b.phases[0].share.v + b.phases[1].share.v).toBeCloseTo(1, 9);
    expect(Math.abs(sizeOf(b.phases[0], 1.068).v - 9)).toBeLessThan(0.3);
    expect(b.rwp).toBeLessThan(1.15 * b.expected);
    const said = patternReport("s", b, input([WZ, ZB]), { K: 0.9, instrument: 0.1, known: false });
    expect(said.results.some((r) => /share by weight/.test(r.name))).toBe(true);
    expect(said.sources!.length).toBeGreaterThan(2);
    // where the atoms are from belongs into the methods, and the database only where it was used
    expect(said.written.method[0].text).toBe(`XRD patterns were fitted by Rietveld refinement of crystal structures (CdSe, wurtzite: ${WZ.source}; CdSe, zinc blende: ${ZB.source}) over a polynomial background.`);
    expect(said.written.method.at(-1)!.text).toBe("Weight fractions were calculated from the scale factors and the masses and volumes of the unit cells.");
    expect(said.written.result).toMatch(/^A Rietveld refinement of the XRD pattern of s \(/);
    const oxide = patternReport("s", { ...a, phases: [{ ...a.phases[0], crystal: crystal("ZnO, wurtzite") }] }, input([crystal("ZnO, wurtzite")]), { K: 0.9, instrument: 0.1, known: false });
    expect(oxide.written.method[0].text).toContain("Kisi, E. H.");
    expect(oxide.sources).not.toContain(CITE.cod);
  });

  it("says how much the cell depends on the height of the sample, where the pattern shows it", () => {
    const { x, y } = calculated(ZB, Cu, 6, [18, 80]);
    const said = (low: number, more: Partial<PatternInput> = {}) => {
      // a sample that lies too low has its lines at lower angles
      const p = { x: x.map((v) => v - low * Math.cos((v * Math.PI) / 360)), y: counts(y.map((v) => 200 + 20 * v), 3) };
      const [fit, free] = [more, { height: true }].map((m) => fitPattern(p, Cu, input([ZB], { ...m }))!);
      return patternReport("s", fit, input([ZB], more), { K: 0.9, instrument: 0.1, known: false }, free);
    };
    const [right, low, ticked] = [said(0), said(0.1), said(0.1, { height: true })];
    expect(low.cautions[0]).toMatch(/^If the sample lies too high or too low, a is 6\.07\d+ \u00b1 0\.00\d+ \u00c5 and not 6\.08\d+ \u00b1/);
    // and the layers aren't blamed for it
    expect(low.cautions.join(" ")).not.toContain("layers in another order");
    for (const r of [right, ticked]) expect(r.cautions.join(" ")).not.toContain("If the sample lies");
    expect(ticked.written.method.map((m) => m.text).join(" ")).toContain("The unit cell, the peak widths, the sample height displacement and one overall displacement parameter ~{B} were refined, and the atomic positions were kept fixed. Thompson\u2013Cox\u2013Hastings pseudo-Voigt functions were used for the peak shape.");
  });

  it("refuses what it can't fit", () => {
    const { x, y, radiation } = asAngles(selenide()[0]);
    expect(fitPattern({ x, y }, radiation, input([ZB], { range: [30, 30.1] }))).toBeNull();
  });
});

describe("finding the crystal", () => {
  const [cold, hot] = selenide();

  it("finds both forms of titania in the examples on the page, one after the other", () => {
    const [anatase, rutile] = [crystal("TiO_{2}, anatase"), crystal("TiO_{2}, rutile")];
    const [made, heated] = exampleXrd().map((t) => ({ p: asAngles(t), fit: xrdPeaks(t) }));
    const first = ({ p, fit }: typeof made, known: Crystal[] = []) => matches(p, p.radiation, KNOWN, fit, { known })[0].crystal;
    expect([first(made), first(heated), first(heated, [rutile])].map((c) => c.name)).toEqual([anatase.name, rutile.name, anatase.name]);
  });

  it("puts the right one first, and says which others look the same", () => {
    const p = asAngles(cold);
    const list = matches(p, p.radiation, KNOWN, xrdPeaks(cold));
    expect(list[0].crystal).toBe(ZB);
    expect(Math.abs(list[0].scale - 0.998)).toBeLessThan(0.002);
    const said = crystalReport("s", [{ crystal: ZB, match: list[0] }], xrdPeaks(cold).peaks, list.slice(1), p.radiation, [10, 80]);
    expect(said.cautions!.join(" ")).toMatch(/InAs, zinc blende.*nearly the same pattern/);
    expect(said.cautions!.join(" ")).toMatch(/wide hump at 1\d\.\d\u00b0 can come from something without order/);
    expect(said.steps.join(" ")).toMatch(/25\.3\u00b0 \(111\), 42\.0\u00b0 \(220\)/);
  });

  it("finds a second one in what the first leaves over", () => {
    const p = asAngles(hot);
    const fit = xrdPeaks(hot);
    expect(matches(p, p.radiation, KNOWN, fit)[0].crystal).toBe(WZ);
    expect(matches(p, p.radiation, KNOWN, fit, { known: [WZ] }).slice(0, 4).map((m) => m.crystal)).toContain(ZB);
  });

  it("comes to the same crystal with a rough look at wide lines", () => {
    for (const name of ["CdS, wurtzite", "ZnS, wurtzite", "ZnO, wurtzite", "PbS, rock salt"]) {
      const { x, y } = calculated(crystal(name), Cu, 3, [15, 75]);
      const p = { x, y: counts(y.map((v) => 300 + 20 * v), 5) };
      const fit = xrdPeaks({ ...p, xUnit: "2theta", radiation: Cu } as never);
      const [near] = matches(p, Cu, KNOWN, fit, { rough: true });
      expect(near.crystal.name).toBe(name);
      expect(Math.abs(near.scale - 1)).toBeLessThan(0.015);
      expect(near.alike).toBeGreaterThan(0.7);
    }
  });

  it("doesn't look at what lies beyond the reach of copper X-rays, and says so", () => {
    // against q out to 25, as for a pair distribution function. What lies beyond 8.2 is from nothing here
    const x = Float64Array.from({ length: 2400 }, (_, i) => 1 + 0.01 * i);
    const lines = linesOf(ZB, Cu, 170);
    const made = (end: number) => {
      const y = x.map((q) => 50 + (q < 8.2 ? lines.reduce((a, l) => a + 900 * l.height * Math.exp(-2.77 * ((q - l.q) / 0.12) ** 2), 0) : 400 * Math.exp(-2.77 * ((q - 15) / 0.12) ** 2)));
      const p = asAngles({ x: x.filter((q) => q < end), y: y.filter((_, i) => x[i] < end), xUnit: "q", radiation: { first: 0.35 } });
      return matches(p, p.radiation, [ZB, WZ, crystal("Si")], { peaks: [], under: p.y.map(() => 50) } as never);
    };
    const [all, near] = [made(30), made(8.2)];
    expect(all[0].crystal).toBe(ZB);
    // the noise is judged from all of the pattern, so they aren't the same to the last figure
    all.forEach((m, i) => expect(Math.abs(m.alike - near[i].alike)).toBeLessThan(0.05));
    const said = (to: number) => crystalReport("s", [{ crystal: ZB, match: all[0] }], [], [], { first: 0.35 }, [5, to]).cautions.join(" ");
    expect(said(80)).toContain("Only the part below 2\u03b8 = 26.4\u00b0 was compared, which is q = 8.2 \u00c5^{\u22121}");
    expect(said(26)).not.toContain("Only the part below");
    // copper itself is never cut, and nobody waits for a million planes
    expect(farthest(Cu)).toBe(180);
    expect(powderLines(crystal("Si"), 100).at(-1)!.s).toBeLessThan(3.2);
  });

  it("says which forms large crystals only have when they are warm", () => {
    const said = (name: string) => crystalReport("s", [{ crystal: crystal(name) }], [], [], Cu, [15, 75]).cautions.join(" ");
    expect(said("CsPbBr_{3}, cubic")).toContain("CsPbBr_{3}, cubic: large crystals have this form only above 130 \u00b0C.");
    expect(said("CsPbCl_{3}, cubic")).toContain("only above 47 \u00b0C");
    expect(said("CsPbBr_{3}, orthorhombic")).not.toContain("only above");
  });

  it("can keep to some elements", () => {
    expect(elementsIn("CdSe, Zn S")).toEqual(["Cd", "Se", "Zn", "S"]);
    expect(KNOWN.filter((c) => madeOf(c, ["Cd", "Se"])).every((c) => /Cd|Se/.test(c.name))).toBe(true);
    expect(madeOf(ZB, ["Cd", "S"])).toBe(false);
    expect(madeOf(ZB, [])).toBe(true);
  });
});

describe("a figure of a pattern", () => {
  const t = selenide()[0];
  const lines = linesOf(ZB, Cu, 80).map((l) => ({ x: toTwoTheta(l.q, Cu.first), height: l.height, text: planeText(l.hkl) }));
  const reference = { name: "CdSe, zinc blende", color: "#00b894", lines };
  const options: FigureOptions = { widthCm: 8.3, heightCm: 6.3, fontPt: 8, linePt: 1, xLabel: "2\u03b8 (\u00b0)", yLabel: "Intensity (a.u.)", xUnit: "2theta", xReverse: false, yLog: false, legend: "auto", strip: false, background: true };
  const series = [{ label: t.name, color: "#257de0", dash: "", x: t.x, y: t.y }];

  it("has a row of lines for each crystal, under the plot", () => {
    const plain = renderFigure(series, options);
    const { svg, geometry } = renderFigure(series, { ...options, references: [reference, { ...reference, name: "Fe_{3}O_{4}" }] });
    expect(geometry.bottom).toBeLessThan(plain.geometry.bottom - 20);
    const sticks = /<path d="((?:M[\d.]+ [\d.]+V[\d.]+)+)" stroke="#00b894"/.exec(svg)![1].match(/M[\d.]+/g)!;
    expect(sticks).toHaveLength(lines.filter((l) => l.x >= 10).length);
    expect(Math.abs(Number(sticks[0].slice(1)) - geometry.px(lines[0].x))).toBeLessThan(0.02);
    expect(svg).toContain("zinc blende");
    expect(svg).not.toMatch(/NaN|undefined/);
  });

  it("keeps labels of different patterns off each other", () => {
    const two = [series[0], { ...series[0], label: "b", y: series[0].y.map((v) => v + 60) }];
    const label = (of: number) => lines.filter((l) => l.height > 0.1).map((l) => ({ x: l.x, y: two[of].y[Math.round((l.x - 10) / 0.02)], text: l.text!, upright: true, of }));
    const { svg } = renderFigure(two, { ...options, labels: [...label(0), ...label(1)] });
    // each is written twice, the first time as a white edge
    const at = [...new Set([...svg.matchAll(/transform="translate\(([\d.]+ [\d.]+)\) rotate\(-90\)"/g)].map((m) => m[1]))].map((q) => q.split(" ").map(Number));
    expect(at.length).toBeGreaterThan(5);
    const near = at.flatMap((p, i) => at.slice(i + 1).filter((q) => Math.abs(p[0] - q[0]) < 6 && Math.abs(p[1] - q[1]) < 17));
    expect(near).toEqual([]);
  });

  it("saves the lines with the numbers", () => {
    const csv = toCsv({ series, xLabel: "2\u03b8 (\u00b0)", yLabel: "Intensity (a.u.)", references: [reference] });
    const [names, , first] = csv.split("\r\n");
    expect(names).toContain("CdSe, zinc blende, lines");
    expect(Number(first.split(",")[2])).toBeCloseTo(lines[0].x, 3);
  });

  it("is described for a paper", () => {
    const shown = (traces: Spectrum[]): Shown => ({ traces, unit: "2theta", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [], powder: { references: [ZB], wavelength: Cu.first } });
    const real: Spectrum = { ...t, name: "a", recorded: { instrument: "Bruker D8", interval: "0.02\u00b0", averaging: "1 s" } };
    expect(caption(shown([real]))).toMatch(/^X-ray diffraction pattern of \[sample\]\..*Bars below the pattern mark the reflections of CdSe, zinc blende \(/);
    expect(caption({ ...shown([real, { ...real, name: "b" }]), labelled: true })).toMatch(/Bars below the patterns mark the reflections of .* Labels above the peaks give their positions or Miller indices\./);
    const said = methods(shown([real]), [real], [], "1").methods.join(" ");
    expect(said).toMatch(/Bruker D8/);
    expect(said).toMatch(/Cu K\u03b1 radiation \(~\{\u03bb\} = 1\.5406 \u00c5\)/);
    // copper that was only assumed stays a gap
    expect(methods(shown([real]), [{ ...real, radiation: { ...Cu, guessed: true } }], [], "1").methods.join(" ")).toContain("[Cu K\u03b1]");
    const worked: Spectrum = { ...calculated(ZB, Cu, 5), source: "" };
    expect(caption(shown([worked]))).toContain("calculated from");
  });
});
