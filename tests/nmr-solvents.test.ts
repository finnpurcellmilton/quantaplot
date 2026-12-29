import { describe, expect, it } from "vitest";
import { develop, startWith, steady, type Nmr } from "../src/core/nmr";
import { impurities, withoutList } from "../src/core/nmrpeaks";
import { doubtsAbout, offsetOf, paperText, placeIn, placesOf, placeText, referenced, rowsOf, suggested, type NmrTrace } from "../src/core/nmrsignals";
import { IMPURITIES, LISTED, SOLVENT, solventNamed } from "../src/core/shifts";
import { recorded, type Group } from "./make-nmr";

/* What the program knows about solvents, and about impurities in them. */

function spectrum(solvent: string, groups: Group[], nucleus = "1H"): NmrTrace {
  const H = nucleus === "1H";
  const o = H ? { mhz: 400, width: 8000, centre: 6 } : { mhz: 100.6, width: 24000, centre: 100 };
  const { re, im } = recorded(groups, { points: H ? 16384 : 32768, noise: 0.01, phase: 30, ...o });
  const fid = { re: steady(Float64Array.from(re)), im: steady(Float64Array.from(im)), width: o.width, centre: o.centre, delay: 0 };
  const nmr: Nmr = { nucleus, mhz: o.mhz, solvent, fid, how: startWith({ nucleus, fid }) };
  return { name: "made up", ...develop(nmr), nmr };
}
const counted = (t: NmrTrace) => rowsOf(t, suggested(t)).filter((r) => !r.item.skip).map((r) => r.at.toFixed(1)).sort((a, b) => Number(b) - Number(a));
const names = (solvent: string, at: number[], nucleus = "1H") => impurities(at.map((v) => ({ at: v, height: 1, width: 1 })), nucleus, solvent).map((i) => i.name);
/** The H of a CD2H group. */
const five = (at: number, n: number): Group[] => [1, 2, 3, 2, 1].map((high, i) => ({ ppm: at + ((i - 2) * 1.9) / 400, n: (n * high) / 9 }));
const three = (at: number, J: number, n: number): Group[] => [-1, 0, 1].map((k) => ({ ppm: at + (k * J) / 100.6, n, width: 2 }));

describe("impurities", () => {
  it("has a shift, or a gap, for every solvent of the lists", () => {
    for (const s of LISTED) expect(SOLVENT[s], s).toBeDefined();
    for (const { name, H, C = [] } of IMPURITIES) for (const q of [...H, ...C]) expect(q.at.length, `${name} ${q.of}`).toBe(LISTED.length);
  });

  it("are found in the solvents that are used for dots and complexes, too", () => {
    expect(names("CD2Cl2", [2.12, 1.15, 3.43])).toEqual(expect.arrayContaining(["acetone", "diethyl ether"]));
    expect(names("toluene-d8", [1.57, 4.32])).toEqual(expect.arrayContaining(["acetone", "dichloromethane"]));
    expect(names("THF-d8", [2.05, 5.51])).toEqual(["acetone", "dichloromethane"]);
    expect(names("C6D5Cl", [1.77, 4.77])).toEqual(expect.arrayContaining(["acetone", "dichloromethane"]));
    expect(names("H2O/D2O", [2.22])).toEqual(["acetone"]);
    // the paper has these two in the wrong order
    expect(names("TFE-d3", [214.98, 32.35], "13C")).toEqual(["acetone"]);
    // one of the two peaks of ether isn't enough
    expect(names("CD2Cl2", [2.12, 1.15])).toEqual(["acetone"]);
  });

  it("are named only where there is a list, and it says so where there is none", () => {
    expect(names("DMF-d7", [2.1])).toEqual([]);
    expect(withoutList("1H", "DMF-d7")).toBe("There is no list of common impurities for DMF-d_{7}, so the program can\u2019t say whether there are any.");
    expect(withoutList("13C", undefined)).toBe("Choose the solvent under \u201cProcess the spectrum\u201d, and the program looks for common impurities.");
    for (const [nucleus, solvent] of [["1H", "THF-d8"], ["13C", "CDCl3"], ["1H", "H2O/D2O"], ["19F", "DMF-d7"], ["31P", undefined]] as const) expect(withoutList(nucleus, solvent)).toBeUndefined();
  });
});

describe("solvents", () => {
  const sample: Group[] = [{ ppm: 6.6, n: 1 }, { ppm: 4.3, n: 2, by: [[3, 7.1]] }, { ppm: 2.5, n: 3 }];

  it("knows their own lines, so that they aren't counted", () => {
    const own: [string, number[]][] = [["cyclohexane-d12", [1.38, 0.8]], ["pyridine-d5", [8.74, 7.58, 7.22, 5]], ["ethanol-d6", [5.25, 3.56, 1.11]], ["dioxane-d8", [3.53]], ["C2D2Cl4", [6]], ["acetic acid-d4", [2.04, 11.55]], ["TFA-d", [11.5]], ["TFE-d3", [3.88, 5.02]], ["C6D5Cl", [6.96, 6.99, 7.14, 1.03]]];
    for (const [solvent, at] of own) expect(counted(spectrum(solvent, [...sample, ...at.map((ppm) => ({ ppm, n: 1.5 }))])), solvent).toEqual(["6.6", "4.3", "2.5"]);
  });

  it("knows the lines of their carbons, also those that deuterium splits", () => {
    const t = spectrum("pyridine-d5", [...three(123.87, 25, 3), ...three(135.91, 24.5, 3), ...three(150.35, 27.5, 3), { ppm: 60.2, n: 1 }, { ppm: 14.3, n: 1 }], "13C");
    expect(counted(t)).toEqual(["60.2", "14.3"]);
    const split = spectrum("TFE-d3", [{ ppm: 60.2, n: 1 }, { ppm: 14.3, n: 1 }], "13C");
    expect(doubtsAbout(split, rowsOf(split, suggested(split))).join(" ")).toContain("Fluorine splits the carbons of TFE-d_{3} at 126.3 and 61.5 ppm into many lines, which the program doesn\u2019t tell from those of your sample. Untick them.");
  });

  it("places no spectrum by an OH, which moves", () => {
    expect(Math.abs(placeIn(spectrum("acetic acid-d4", [...sample, ...five(2.04, 1), { ppm: 11.9, n: 3 }]))!.by)).toBeLessThan(0.004);
    expect(placeIn(spectrum("TFA-d", [...sample, { ppm: 11.3, n: 3 }]))).toBeNull();
  });

  it("doesn't take a line of the sample for that of the solvent", () => {
    const rest: Group[] = [{ ppm: 7.9, n: 2, by: [[1, 8.7]] }, { ppm: 6.7, n: 2, by: [[1, 8.7]] }, { ppm: 4.3, n: 2, by: [[3, 7.1]] }];
    const text = (t: NmrTrace) => paperText(t, rowsOf(t, suggested(t)));
    const near: [string, number, number, Group, string][] = [
      ["DMSO-d6", 2.5, 3.42, { ppm: 2.56, n: 3 }, "2.56 (s, 3H)"],
      ["DMSO-d6", 2.5, 3.42, { ppm: 2.65, n: 3, by: [[2, 7.5]] }, "2.65 (t, J = 7.5 Hz, 3H)"],
      ["CD3OD", 3.31, 4.87, { ppm: 3.4, n: 3 }, "3.40 (s, 3H)"],
      ["CD3CN", 1.94, 2.2, { ppm: 2.05, n: 3 }, "2.05 (s, 3H)"],
      ["acetone-d6", 2.05, 2.9, { ppm: 2.3, n: 3 }, "2.30 (s, 3H)"],
    ];
    for (const [solvent, at, water, line, written] of near) for (const n of [0.1, 2]) {
      const t = spectrum(solvent, [...rest, line, ...five(at, n), { ppm: water, n: 30, width: 3 }]);
      expect(Math.abs(placeIn(t)?.by ?? 0), solvent).toBeLessThan(0.01);
      expect(text(t)).toContain("7.90 (d, J = 8.7 Hz, 2H), 6.70 (d, J = 8.7 Hz, 2H), 4.30 (q, J = 7.1 Hz, 2H)");
      expect(text(t)).toContain(written);
    }
    // where the whole spectrum is off, the five lines are still found beside a line that is in their place
    const off = spectrum("DMSO-d6", [...rest, { ppm: 2.5, n: 3 }, ...five(2.59, 1)]);
    expect(placeIn(off)!.by).toBeCloseTo(-0.09, 2);
    expect(offsetOf(off)).toBeCloseTo(-0.09, 2);
  });

  it("only asks about a line that nothing else confirms", () => {
    const ring: Group[] = [{ ppm: 7.9, n: 2, by: [[1, 8.7]] }, { ppm: 7.36, n: 1 }, { ppm: 4.3, n: 2, by: [[3, 7.1]] }, { ppm: 1.3, n: 3, by: [[2, 7.1]] }];
    const t = spectrum("CDCl3", ring);
    expect(placeText(t, placeIn(t)!).text).toBe("The line at 7.360 ppm could be CHCl_{3}, which belongs at 7.26 ppm. Nothing else in the spectrum confirms it, so check first that it isn\u2019t from your sample.");
    expect([offsetOf(t), counted(t), placesOf([t]).unsure.map((u) => u.t)]).toEqual([0, ["7.9", "7.4", "4.3", "1.3"], [t]]);
    // a little of the solvent in its place settles it, and so does TMS
    expect(placeIn(spectrum("CDCl3", [...ring, { ppm: 7.26, n: 0.1 }]))!.at).toBeCloseTo(7.26, 2);
    expect(placeIn(spectrum("CDCl3", [...ring, { ppm: 0.1, n: 0.5 }]))!.by).toBeCloseTo(-0.1, 2);
    // so does a line that is smaller than any proton of the sample
    expect(offsetOf(spectrum("CDCl3", [...ring.map((g) => (g.ppm === 7.36 ? { ...g, n: 0.4 } : g)), { ppm: 6.8, n: 1 }]))).toBeCloseTo(-0.1, 2);
  });

  it("puts each of several spectra in its own place, and leaves those that somebody placed", () => {
    const moved = (by: number) => spectrum("CDCl3", [...sample, { ppm: 7.26, n: 0.5 }].map((g) => ({ ...g, ppm: g.ppm + by })));
    const [low, right, high, more] = [-0.015, 0, 0.008, 0.021].map(moved);
    const [bare, byHand] = [spectrum("CDCl3", sample), moved(0.01)];
    byHand.nmr = { ...byHand.nmr, how: { ...byHand.nmr.how, moved: 0.01, by: "a known peak at 4.30 ppm" } };
    const all = placesOf([low, right, high, more, bare, byHand]);
    expect(all.move.map(({ t }) => t)).toEqual([low, high, more]);
    all.move.forEach(({ m }, i) => expect(m.by).toBeCloseTo([0.015, -0.008, -0.021][i], 3));
    expect([all.right, all.unknown, all.placed]).toEqual([[right], [bare], [byHand]]);
  });

  it("knows a line in one spectrum of a series from another, where something confirms it", () => {
    const off = (more: Group[]) => spectrum("CDCl3", [...sample, { ppm: 7.36, n: 1 }, ...more]);
    const [alone, same, sure] = [off([]), off([]), off([{ ppm: 0.1, n: 0.5 }])];
    const without = placesOf([alone, same]);
    expect([without.move, without.unknown, without.unsure.map(({ t }) => t)]).toEqual([[], [], [alone, same]]);
    const all = placesOf([alone, sure]);
    expect([all.move.map(({ t }) => t), all.unsure]).toEqual([[alone, sure], []]);
    // a line somewhere else is another one
    const other = spectrum("CDCl3", [...sample, { ppm: 7.45, n: 1 }]);
    expect(placesOf([other, sure]).unsure.map(({ t }) => t)).toEqual([other]);
  });

  it("goes by the name in the file, and by the solvent where something is dissolved in it", () => {
    for (const [name, key] of [["Pyr", "pyridine-d5"], ["EtOD", "ethanol-d6"], ["Acetic", "acetic acid-d4"], ["ACETIC ACID-D4", "acetic acid-d4"], ["C6D12", "cyclohexane-d12"], ["1,1,2,2-Tetrachloroethane-d2", "C2D2Cl4"], ["Cyclohexane-d12 + 0.03% TMS", "cyclohexane-d12"], ["D2O + dioxane", "D2O"], ["CD3CN + 0.1% TFA", "CD3CN"], ["DMSO + pyridine", "DMSO-d6"], ["Acetonitrile", "CD3CN"], ["CDCl3/CD3OD", undefined], ["pyridine/dioxane", undefined]] as const) expect(solventNamed(name), name).toBe(key);
  });

  it("names the table that the shift is from", () => {
    const cited = (solvent: string, by: string) => referenced({ nucleus: "1H", mhz: 400, solvent, how: { by } } as unknown as Nmr).cites![0].text;
    expect(cited("pyridine-d5", "residual pyridine-d_{4} at 7.22 ppm")).toContain("Cambridge Isotope Laboratories");
    expect(cited("THF-d8", "residual THF-d_{7} at 1.72 ppm")).toContain("Fulmer");
  });
});
