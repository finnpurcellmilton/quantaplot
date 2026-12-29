import * as OCL from "openchemlib";
import { describe, expect, it } from "vitest";
import { renderFigure, type FigureDrawing, type FigureOptions, type Series } from "../src/core/figure";
import { massOfCounts } from "../src/core/formula";
import { drawStructure, looseH } from "../src/core/structure";
import { complete, lacksBond, parseMolecule, readStructure } from "../src/readers/molecule";
import { KNOWN } from "../src/ui/known";

const structure = (text: string) => readStructure(OCL, text);
/** The letters of a drawing, from left to right on each line. */
const letters = (text: string) => [...drawStructure(structure(text), 10).svg.matchAll(/<text [^>]*>([^<]*)</g)].map((m) => m[1]);
/** A molfile from atoms such as "O 1.3 2.25" and bonds such as "2 3 1 4". */
const molfile = (atoms: string[], bonds: string[], more = "") =>
  `\n  test\n\n${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000\n` +
  atoms.map((a) => a.split(" ")).map(([e, x, y]) => `${Number(x).toFixed(4).padStart(10)}${Number(y).toFixed(4).padStart(10)}    0.0000 ${e.padEnd(3)} 0  0  0  0  0  0\n`).join("") +
  bonds.map((b) => b.split(" ").map((v) => v.padStart(3)).join("") + "\n").join("") +
  `${more}M  END\n`;
const CHAIN = ["C 0 0", "C 1.3 0.75", "O 1.3 2.25", "C 2.6 0", "C 3.9 0.75"];

describe("reading molecules", () => {
  it("counts the hydrogens on O, N and S, which a proton spectrum can lack", () => {
    const loose = (text: string) => looseH(structure(text));
    expect(["CC(=O)Nc1ccc(O)cc1", "NC(CS)C(=O)O", "COc1ccc(C=O)cc1"].map(loose)).toEqual([2, 4, 0]);
    // drawn as an atom, and in a label
    expect(loose(molfile(["C 0 0", "O 1.3 0.75", "H 2.6 0"], ["1 2 1", "2 3 1"]))).toBe(1);
    const atom = (x: number, symbol: string, custom?: true) => ({ x, y: 0, symbol, custom, h: 0, charge: 0 });
    expect(looseH(complete(OCL, [atom(0, "NH2", true), atom(1, "C"), atom(2, "CO2H", true)], [{ a: 0, b: 1, order: 1 }, { a: 1, b: 2, order: 1 }]))).toBe(3);
  });

  it("knows the formulas of the molecules it offers", () => {
    // from the records of the same compounds in PubChem
    const formulas: Record<string, [string, number]> = {
      "Rhodamine 6G": ["C28H31ClN2O3", 479], Fluorescein: ["C20H12O5", 332.3], Quinine: ["C20H24N2O2", 324.4], "9,10-Diphenylanthracene": ["C26H18", 330.4], "Cresyl violet perchlorate": ["C16H12ClN3O5", 361.7],
      "L-Cysteine": ["C3H7NO2S", 121.16], "D-Cysteine": ["C3H7NO2S", 121.16], "L-Glutathione": ["C10H17N3O6S", 307.33], "3-Mercaptopropionic acid": ["C3H6O2S", 106.15], "Oleic acid": ["C18H34O2", 282.5], Oleylamine: ["C18H37N", 267.5], "Trioctylphosphine oxide": ["C24H51OP", 386.6], "1-Dodecanethiol": ["C12H26S", 202.4],
      "Rhodamine B": ["C28H31ClN2O3", 479], "Coumarin 153": ["C16H14F3NO2", 309.28], "Methylene blue": ["C16H18ClN3S", 319.9], Trioctylphosphine: ["C24H51P", 370.6], "Octadecylphosphonic acid": ["C18H39O3P", 334.5], "Octanoic acid": ["C8H16O2", 144.21], Octylamine: ["C8H19N", 129.24], "N-Acetyl-L-cysteine": ["C5H9NO3S", 163.2],
      "L-Penicillamine": ["C5H11NO2S", 149.21], "D-Penicillamine": ["C5H11NO2S", 149.21], "Dihydrolipoic acid": ["C8H16O2S2", 208.3], "2,2'-Bipyridine": ["C10H8N2", 156.18], Acetone: ["C3H6O", 58.08], Acetonitrile: ["C2H3N", 41.05], Benzene: ["C6H6", 78.11], Dichloromethane: ["CH2Cl2", 84.93], "Dimethyl sulfoxide": ["C2H6OS", 78.14],
      "N,N-Dimethylformamide": ["C3H7NO", 73.09], Ethanol: ["C2H6O", 46.07], "1-Octadecene": ["C18H36", 252.5], Pyridine: ["C5H5N", 79.1], Tetrahydrofuran: ["C4H8O", 72.11], Toluene: ["C7H8", 92.14], "Acetic acid": ["C2H4O2", 60.05], "4-Aminophenol": ["C6H7NO", 109.13], Aniline: ["C6H7N", 93.13], Aspirin: ["C9H8O4", 180.16],
      Benzaldehyde: ["C7H6O", 106.12], "Benzoic acid": ["C7H6O2", 122.12], Biphenyl: ["C12H10", 154.21], Bromobenzene: ["C6H5Br", 157.01], Caffeine: ["C8H10N4O2", 194.19], "N-Hydroxysuccinimide": ["C4H5NO3", 115.09], "4-Nitrophenol": ["C6H5NO3", 139.11], Paracetamol: ["C8H9NO2", 151.16], Phenol: ["C6H6O", 94.11],
      "Phenylboronic acid": ["C6H7BO2", 121.93], "Salicylic acid": ["C7H6O3", 138.12], Styrene: ["C8H8", 104.15], Triethylamine: ["C6H15N", 101.19],
    };
    const known = KNOWN.flatMap(([, list]) => list);
    expect(known.map(([name]) => name).sort()).toEqual(Object.keys(formulas).sort());
    for (const [name, smiles] of known) {
      const s = structure(smiles);
      expect([name, s.formula]).toEqual([name, formulas[name][0]]);
      expect(Math.abs(s.mass! - formulas[name][1])).toBeLessThan(0.1);
    }
  });

  it("tells deuterium from hydrogen, and weighs labelled atoms", () => {
    // masses of the isotopes from the tables of NIST
    for (const [smiles, formula, mass] of [["[2H]C(Cl)(Cl)Cl", "CDCl3", 120.38], ["[2H]C([2H])([2H])S(=O)C([2H])([2H])[2H]", "C2D6OS", 84.17], ["[13CH3]O", "CH4O", 33.034], ["[2H]O[2H]", "D2O", 20.028]] as const) {
      const s = structure(smiles);
      expect([smiles, s.formula]).toEqual([smiles, formula]);
      expect(Math.abs(s.mass! - mass), smiles).toBeLessThan(0.01);
      // the list under an equation gives the same mass as the drawing
      expect(massOfCounts({ counts: s.counts!, unknown: new Set(), mass: s.mass })).toBe(s.mass);
    }
  });

  it("notices SMILES that leave an atom with a bond too few", () => {
    const lacks = (text: string) => lacksBond(text, structure(text));
    // the first letter as a phone writes it: benzene, phenol, pyridine, benzoic acid
    for (const t of ["C1ccccc1", "C1ccc(O)cc1", "C1ccncc1", "C1ccccc1C(=O)O"]) expect([t, lacks(t)]).toEqual([t, true]);
    for (const [, list] of KNOWN) for (const [name, smiles] of list) expect([name, lacks(smiles)]).toEqual([name, false]);
    // a radical that is meant
    expect(lacks("CC1(C)CCCC(C)(C)N1[O]")).toBe(false);
  });

  it("draws mirror images as mirror images", () => {
    const [l, d] = ["C([C@@H](C(=O)O)N)S", "C([C@H](C(=O)O)N)S"].map((v) => structure(v).bonds.map((b) => b.stereo).filter(Boolean));
    expect([l, d].map((v) => v.length)).toEqual([1, 1]);
    expect(l).not.toEqual(d);
  });

  it("leaves a double bond plain when SMILES says nothing about its arrangement", () => {
    expect(structure("CC=CC").bonds.every((b) => !b.stereo)).toBe(true);
  });

  it("does not turn a wavy bond into a wedge", () => {
    const wavy = molfile(CHAIN, ["1 2 1 0", "2 3 1 4", "2 4 1 0", "4 5 1 0"]);
    expect(structure(wavy).bonds.map((b) => b.stereo)).toEqual([undefined, "wavy", undefined, undefined]);
    const wedge = molfile(CHAIN, ["1 2 1 0", "2 3 1 1", "2 4 1 0", "4 5 1 0"]);
    expect(structure(wedge).bonds[1].stereo).toBe("up");
  });

  it("counts the atoms of a label, and claims no formula when it can't", () => {
    const labelled = (label: string) => structure(molfile(CHAIN, ["1 2 1 0", "2 3 1 0", "2 4 1 0", "4 5 1 0"], `A    1\n${label}\n`));
    expect([labelled("CO2H"), labelled("NHBoc"), labelled("OMe")].map((s) => s.formula)).toEqual(["C4H8O3", "C8H17NO3", "C4H10O2"]);
    expect(labelled("CO2H").mass).toBeCloseTo(104.1, 1);
    expect([labelled("R1"), labelled("PEG2000"), labelled("polymer")].map((s) => [s.formula, s.mass, s.counts])).toEqual(Array(3).fill([undefined, undefined, undefined]));
    const any = structure("*CCO");
    expect(any.formula).toBeUndefined();
    expect(any.atoms.map((a) => a.symbol + a.h)).toEqual(["R0", "C2", "C2", "O1"]);
    expect(structure(any.molfile).atoms.map((a) => a.symbol + a.h)).toEqual(["R0", "C2", "C2", "O1"]);
  });

  it("opens its own molfile again", () => {
    const s = structure("C([C@@H](C(=O)O)N)S");
    const again = structure(s.molfile);
    expect(again.formula).toBe(s.formula);
    expect(again.bonds.map((b) => b.stereo)).toEqual(s.bonds.map((b) => b.stereo));
  });

  it("explains text that isn't a molecule", () => {
    for (const bad of ["hello", "C1CC(", "CC)C", "", "C[N"]) expect(() => parseMolecule(OCL, bad)).toThrow("isn't SMILES");
    expect(() => parseMolecule(OCL, "\n\n\n  9  9 V2000\nnothing")).toThrow("molfile could not be read");
  });
});

describe("drawing molecules", () => {
  it("writes hydrogens, charges and labels as chemists do", () => {
    expect(letters("O").join("")).toBe("H2O");
    expect(letters("[NH4+]").join("")).toBe("NH4+");
    expect(letters("CCO").join("")).toMatch(/^(OH|HO)$/);
    expect(letters("[13CH4]").join("")).toBe("13CH4");
    expect(letters("[O-]C").join("")).toMatch(/^O\u2212$/);
    const labelled = molfile(["C 0 0", "C 1.3 0.75", "C 2.6 0"], ["1 2 1 0", "2 3 1 0"], "A    3\nCO2H\n");
    expect(letters(labelled)).toEqual(["CO", "2", "H"]);
  });

  it("turns a label round where the bond would meet its wrong end", () => {
    const end = (label: string, left: boolean) => letters(molfile(left ? ["C 0 0", "C 1.3 0.75", "C 2.6 0"] : ["C 2.6 0", "C 1.3 0.75", "C 0 0"], ["1 2 1 0", "2 3 1 0"], `A    1\n${label}\n`)).join("");
    const pairs = { CO2H: "HO2C", OMe: "MeO", "NMe3+": "Me3N+", "SO3-": "\u2212O3S", PPh3: "Ph3P", NHBoc: "BocHN", PEG2000: "PEG2000", TOPO: "TOPO", Cys: "Cys", N3: "N3" };
    for (const [label, round] of Object.entries(pairs)) expect([end(label, false), end(label, true)]).toEqual([label.replace("-", "\u2212"), round]);
  });

  it("keeps the proportions of the ACS style at any size", () => {
    const at = (pt: number) => drawStructure(structure("c1ccccc1"), pt);
    // a hexagon with sides of 1.44 letters is twice that from corner to corner, plus the line
    for (const pt of [10, 20]) expect(Math.max(at(pt).width, at(pt).height)).toBeCloseTo(pt * (2 * 1.44 + 0.12), 1);
    expect(at(10).svg).toContain('stroke-width="0.6"');
    expect(at(4).svg).toContain('stroke-width="0.5"'); // thinner would vanish in print
  });

  it("stays inside its box and never writes a number that isn't one", () => {
    for (const smiles of [...KNOWN.flatMap(([, l]) => l.map(([, s]) => s)), "C", "CC#N", "C=C=C", "CC(=O)[O-].CC(=O)[O-].[Zn+2]", "CC1(C)CCCC(C)(C)N1[O]", "[2H]C(Cl)(Cl)Cl"]) {
      const d = drawStructure(structure(smiles), 8);
      expect(d.svg).not.toMatch(/NaN|Infinity|undefined/);
      const [, ox, oy] = d.svg.match(/^<g transform="translate\(([-\d.]+) ([-\d.]+)\)/)!.map(Number);
      for (const m of d.svg.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)) {
        expect(Number(m[1]) + ox).toBeGreaterThanOrEqual(0);
        expect(Number(m[1]) + ox).toBeLessThanOrEqual(d.width);
        expect(Number(m[2]) + oy).toBeGreaterThanOrEqual(0);
        expect(Number(m[2]) + oy).toBeLessThanOrEqual(d.height);
      }
    }
  });

  it("escapes labels", () => {
    const { svg } = drawStructure({ atoms: [{ x: 0, y: 0, symbol: '<img src="x">', custom: true, h: 0, charge: 0 }], bonds: [], rings: [], charge: 0, molfile: "" }, 8);
    expect(svg).not.toContain("<img");
  });
});

describe("a structure on the figure", () => {
  const options: FigureOptions = {
    widthCm: 8.3, heightCm: 6.3, fontPt: 8, linePt: 1, xLabel: "Wavelength (nm)", yLabel: "Absorbance", xUnit: "nm",
    xReverse: false, yLog: false, legend: "auto", strip: true, background: true,
  };
  const x = Float64Array.from({ length: 900 }, (_, i) => 350 + i / 2);
  const band = (label: string, f: (nm: number) => number): Series => ({ label, color: "#257de0", dash: "", x, y: x.map(f) });
  const gauss = (c: number, w: number) => (nm: number) => Math.exp(-(((nm - c) / w) ** 2));
  const drawing: FigureDrawing = { ...drawStructure(structure(KNOWN[0][1][0][1]), 4.5), name: "Rhodamine 6G" };
  const small: FigureDrawing = drawStructure(structure("C([C@@H](C(=O)O)N)S"), 6);
  const plots: Record<string, Series[]> = {
    "a band on the right": [band("a", gauss(700, 40))],
    "a falling edge": [band("a", (nm) => Math.exp((350 - nm) / 90)), band("b", gauss(590, 15))],
    "a band in the middle": [band("a", gauss(570, 60))],
    "noise everywhere": [band("a", (nm) => Math.sin(nm)), band("b", (nm) => Math.cos(nm * 1.3))],
  };

  it.each(Object.keys(plots))("covers no data when it is placed by itself: %s", (name) => {
    const { geometry: g } = renderFigure(plots[name], { ...options, drawings: name.startsWith("noise") ? [small] : [drawing, small] });
    for (const d of g.drawings) {
      expect([d.x >= g.left, d.x + d.width <= g.right, d.y >= g.top, d.y + d.height <= g.bottom]).toEqual([true, true, true, true]);
      for (const s of plots[name]) for (let i = 0; i < x.length; i++) {
        const [px, py] = [g.px(x[i]), g.py(s.y[i])];
        expect(px > d.x && px < d.x + d.width && py > d.y && py < d.y + d.height).toBe(false);
      }
    }
    const [a, b = { x: -1, y: -1, width: 0, height: 0 }] = g.drawings;
    expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false);
  });

  it("stays where it is put, but inside the plot", () => {
    const at = (p: [number, number]) => {
      const { geometry: g } = renderFigure(plots["a band in the middle"], { ...options, drawings: [{ ...drawing, at: p }] });
      const [d] = g.drawings;
      return { d, g, middle: [(d.x + d.width / 2 - g.left) / (g.right - g.left), (d.y + d.height / 2 - g.top) / (g.bottom - g.top)] };
    };
    expect(at([0.5, 0.5]).middle.map((v) => v.toFixed(6))).toEqual(["0.500000", "0.500000"]);
    const { d, g } = at([1, 0]);
    expect([d.x + d.width, d.y]).toEqual([expect.closeTo(g.right, 6), expect.closeTo(g.top, 6)]);
  });

  it("escapes its name", () => {
    expect(renderFigure(plots["a falling edge"], { ...options, drawings: [{ ...drawing, name: "<script>" }] }).svg).not.toContain("<script");
  });
});
