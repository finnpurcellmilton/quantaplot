import { describe, expect, it } from "vitest";
import { develop, startWith, steady, type Nmr } from "../src/core/nmr";
import { impurities, withoutList } from "../src/core/nmrpeaks";
import { doubtsAbout, placeIn, placesOf, referenced, rowsOf, suggested, type NmrTrace } from "../src/core/nmrsignals";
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
    expect(withoutList("13C", undefined)).toBe("Choose the solvent under \u201cFrom signal to spectrum\u201d, and the program looks for common impurities.");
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
    const [methyl, oh] = [{ ppm: 2.04, n: 1 }, { ppm: 11.9, n: 3 }];
    expect(Math.abs(placeIn(spectrum("acetic acid-d4", [...sample, methyl, oh]))!.by)).toBeLessThan(0.004);
    expect(placeIn(spectrum("TFA-d", [...sample, { ppm: 11.3, n: 3 }]))).toBeNull();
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

  it("goes by the name in the file, and by the solvent where something is dissolved in it", () => {
    for (const [name, key] of [["Pyr", "pyridine-d5"], ["EtOD", "ethanol-d6"], ["Acetic", "acetic acid-d4"], ["ACETIC ACID-D4", "acetic acid-d4"], ["C6D12", "cyclohexane-d12"], ["1,1,2,2-Tetrachloroethane-d2", "C2D2Cl4"], ["Cyclohexane-d12 + 0.03% TMS", "cyclohexane-d12"], ["D2O + dioxane", "D2O"], ["CD3CN + 0.1% TFA", "CD3CN"], ["DMSO + pyridine", "DMSO-d6"], ["Acetonitrile", "CD3CN"], ["CDCl3/CD3OD", undefined], ["pyridine/dioxane", undefined]] as const) expect(solventNamed(name), name).toBe(key);
  });

  it("names the table that the shift is from", () => {
    const cited = (solvent: string, by: string) => referenced({ nucleus: "1H", mhz: 400, solvent, how: { by } } as unknown as Nmr).cites![0].text;
    expect(cited("pyridine-d5", "residual pyridine-d_{4} at 7.22 ppm")).toContain("Cambridge Isotope Laboratories");
    expect(cited("THF-d8", "residual THF-d_{7} at 1.72 ppm")).toContain("Fulmer");
  });
});
