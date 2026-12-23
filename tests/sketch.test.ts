import * as OCL from "openchemlib";
import { describe, expect, it } from "vitest";
import { writeMolfile } from "../src/core/molfile";
import { addAtom, atomAt, beside, bestAngle, bondAt, chain, change, charge, EMPTY, extend, flip, join, merge, move, relabel, remove, ring, rotate, whole, zigzag, type Sketch } from "../src/core/sketch";
import { build, complete, readStructure, tidied } from "../src/readers/molecule";

/** A code that says which molecule it is, with its stereochemistry, whatever way it is drawn. */
const same = (smiles: string) => OCL.Molecule.fromSmiles(smiles).getIDCode();
function code(s: Sketch): string {
  const m = build(OCL, s.atoms, s.bonds);
  s.atoms.forEach((_, i) => m.setAtomMapNo(i, 0, false));
  return m.getIDCode();
}
const from = (text: string): Sketch => readStructure(OCL, text);
const hydrogens = (s: Sketch, i: number) => complete(OCL, s.atoms, s.bonds).atoms[i].h;
const label = (s: Sketch, i: number, text: string) => relabel(s, i, text, hydrogens);
const grow = (s: Sketch, i: number, order: 1 | 2 | 3 = 1) => extend(s, i, bestAngle(s, i, order), { order });
const lengths = (s: Sketch) => s.bonds.map((b) => Math.hypot(s.atoms[b.a].x - s.atoms[b.b].x, s.atoms[b.a].y - s.atoms[b.b].y));

describe("drawing by hand", () => {
  it("builds molecules a click at a time", () => {
    let s = ring(EMPTY, { x: 0, y: 0 }, 6, true);
    expect(code(s)).toBe(same("c1ccccc1"));
    s = grow(s, 0);
    expect(code(label(s, 6, "O"))).toBe(same("Oc1ccccc1"));
    s = grow(grow(s, 6, 2), 6);
    expect(code(label(label(s, 7, "O"), 8, "OH"))).toBe(same("OC(=O)c1ccccc1"));
    for (const v of lengths(s)) expect(v).toBeCloseTo(1, 6);
  });

  it("puts substituents where a chemist would", () => {
    // straight out from a ring, at 120 degrees in a chain, and in line at a triple bond
    const benzene = ring(EMPTY, { x: 0, y: 0 }, 6, true);
    for (const [i, a] of benzene.atoms.entries()) expect(Math.cos(bestAngle(benzene, i) - Math.atan2(a.y, a.x))).toBeCloseTo(1, 6);
    const ethane = extend(addAtom(EMPTY, 0, 0, "C"), 0, 0, { order: 1 });
    expect(Math.cos(bestAngle(ethane, 1) - Math.PI)).toBeCloseTo(-0.5, 6);
    expect(Math.cos(bestAngle(ethane, 1, 3))).toBeCloseTo(1, 6);
  });

  it("joins rings on atoms and bonds", () => {
    const benzene = ring(EMPTY, { x: 0, y: 0 }, 6, true);
    for (let k = 0; k < 6; k++) {
      const two = ring(benzene, { bond: k }, 6, true);
      expect(code(two)).toBe(same("c1ccc2ccccc2c1"));
      expect(two.atoms).toHaveLength(10);
      expect(code(ring(benzene, { bond: k }, 5, false))).toBe(same("C1Cc2ccccc2C1"));
    }
    // on an atom with bonds to spare it takes the place of the atom, and otherwise it is a substituent
    const on = (text: string, symbol: string, aromatic: boolean) => {
      const s = from(text);
      return code(ring(s, { atom: s.atoms.findIndex((a, i) => a.symbol === symbol && (symbol !== "C" || s.bonds.filter((b) => b.a === i || b.b === i).length === 1)) }, 6, aromatic));
    };
    expect(code(ring(benzene, { atom: 2 }, 6, false))).toBe(same("C1CCCCC1c1ccccc1"));
    expect(on("Cc1ccccc1", "C", true)).toBe(same("c1ccc(cc1)c1ccccc1"));
    expect(on("CC", "C", false)).toBe(same("CC1CCCCC1"));
    expect(on("CO", "O", true)).toBe(same("COc1ccccc1"));
    expect(on("CNC", "N", true)).toBe(same("CN(C)c1ccccc1"));
    // on a full carbon atom no fifth bond appears
    const quinone = from("O=C1C=CC(=O)C=C1");
    for (let k = 0; k < quinone.bonds.length; k++) {
      const { atoms } = complete(OCL, ring(quinone, { bond: k }, 6, true).atoms, ring(quinone, { bond: k }, 6, true).bonds);
      expect(atoms.filter((a) => a.crowded && quinone.bonds[k].order === 1).length).toBeLessThanOrEqual(1);
    }
  });

  it("draws a chain towards the pointer", () => {
    const start = addAtom(EMPTY, 0, 0, "C");
    const s = chain(start, 0, zigzag(0, 0, 6.1, 0.2));
    expect(code(s)).toBe(same("CCCCCCCC"));
    for (const v of lengths(s)) expect(v).toBeCloseTo(1, 6);
    expect(Math.abs(s.atoms.at(-1)!.y)).toBeLessThan(1.01);
  });

  it("changes bonds as they are clicked", () => {
    const ethane = extend(addAtom(EMPTY, 0, 0, "C"), 0, 0, { order: 1 });
    const orders = [1, 2, 3].map(() => 0);
    let s = ethane;
    for (const i of orders.keys()) orders[i] = (s = change(s, 0, { order: 1 })).bonds[0].order;
    expect(orders).toEqual([2, 3, 1]);
    const wedge = change(ethane, 0, { order: 1, stereo: "up" });
    expect(change(wedge, 0, { order: 1, stereo: "up" }).bonds[0]).toMatchObject({ a: 1, b: 0, stereo: "up" });
    expect(join(ethane, 1, 0, { order: 2 }).bonds).toHaveLength(1);
  });

  it("takes labels as people type them", () => {
    const s = grow(ring(EMPTY, { x: 0, y: 0 }, 6, true), 0);
    const kind = (text: string) => {
      const a = label(s, 6, text).atoms[6];
      return [a.symbol, a.custom ?? false, a.charge, a.mass];
    };
    expect(kind("n")).toEqual(["n", true, 0, undefined]); // the small letter means something else, so it stays as it is typed
    expect(kind("N")).toEqual(["N", false, 0, undefined]);
    expect(kind("NH2")).toEqual(["N", false, 0, undefined]);
    expect(kind("NH3+")).toEqual(["N", false, 1, undefined]);
    expect(kind("O-")).toEqual(["O", false, -1, undefined]);
    expect(kind("13C")).toEqual(["C", false, 0, 13]);
    expect(kind("CO2H")).toEqual(["CO2H", true, 0, undefined]);
    expect(kind("Ph")).toEqual(["Ph", true, 0, undefined]);
    expect(kind("")).toEqual(["C", false, 0, undefined]);
    const { formula } = complete(OCL, label(s, 6, "CO2H").atoms, label(s, 6, "CO2H").bonds);
    expect(formula).toBe("C7H6O2");
  });

  it("marks an atom with too many bonds", () => {
    const five = from("CC(C)(C)C");
    const crowded = (s: Sketch) => complete(OCL, s.atoms, s.bonds).atoms.filter((a) => a.crowded).length;
    expect(crowded(five)).toBe(0);
    expect(crowded(extend(five, 1, 0.3, { order: 1 }))).toBe(1);
    for (const t of ["C[N+](C)(C)C", "CS(=O)(=O)C", "OP(=O)(O)O", "FS(F)(F)(F)(F)c1ccccc1", "[O-][N+](=O)c1ccccc1", "C[N+]#[C-]", "OB(O)c1ccccc1", "[O-]Cl(=O)(=O)=O", "CI(=O)=O", "[Cl-].[Zn+2].[Cl-]"]) expect([t, crowded(from(t))]).toEqual([t, 0]);
    expect(crowded(charge(from("CN(C)C"), 1, 1))).toBe(0);
  });

  it("rubs out, and leaves no lone carbon behind", () => {
    const s = from("CCO");
    const at = s.bonds.findIndex((b) => [b.a, b.b].every((i) => s.atoms[i].symbol === "C"));
    expect(code(remove(s, new Set(), new Set([at])))).toBe(same("CO"));
    expect(remove(s, new Set(s.atoms.keys())).atoms).toEqual([]);
  });

  it("joins parts that are moved onto each other", () => {
    const two = beside(from("c1ccccc1"), from("CO"));
    const [part, target] = [whole(two, two.atoms.findIndex((a) => a.symbol === "O")), two.atoms[0]];
    expect(part.size).toBe(2);
    const carbon = [...part].find((i) => two.atoms[i].symbol === "C")!;
    const s = merge(move(two, part, target.x - two.atoms[carbon].x, target.y - two.atoms[carbon].y));
    expect(code(s)).toBe(same("Oc1ccccc1"));
  });

  it("finds what is under the pointer", () => {
    const s = extend(addAtom(EMPTY, 0, 0, "C"), 0, 0, { order: 1 });
    expect([atomAt(s, 0.1, 0.1, 0.35), atomAt(s, 0.5, 0, 0.35), bondAt(s, 0.5, 0.1, 0.24), bondAt(s, 0.5, 0.5, 0.24)]).toEqual([0, -1, 0, -1]);
  });
});

const CHIRAL = ["C[C@H](O)[C@@H](N)C(=O)O", "C[C@@H]1CC[C@H]2[C@@H](C)C(=O)O[C@@H]3O[C@@]4(C)CC[C@@H]1[C@@]23OO4", "O=C1CC[C@@]2(C)C(=C1)CC[C@H]1[C@@H]3CC[C@H](O)[C@@]3(C)CC[C@@H]12", "[H][C@@](F)(Cl)Br", "F/C=C\\F", "C/C=C/C(=O)O", "C[S@](=O)c1ccccc1"];

describe("the molecule stays the same one", () => {
  it.each(CHIRAL)("when it is tidied, turned or turned over: %s", (text) => {
    const s = from(text);
    const all = new Set(s.atoms.keys());
    expect(code(s)).toBe(same(text));
    for (const t of [tidied(OCL, s), rotate(s, all, 1.1), flip(s, all, true), flip(s, all, false)]) expect(code(t)).toBe(same(text));
  });

  it.each([...CHIRAL, "[13CH3]C([2H])O", "C[N+](C)(C)CC(=O)[O-]", "CC1(C)CCCC(C)(C)N1[O]", "[Na+].[Cl-]", "C[P+](C)(C)[S-]", "[CH2]C"])("when it is written to a file: %s", (text) => {
    const s = from(text);
    expect(code(from(writeMolfile(s.atoms, s.bonds)))).toBe(same(text));
  });

  it("with its labels, wavy bonds and open double bonds", () => {
    let s = from("CC(O)C=CC");
    const at = s.bonds.findIndex((b) => [b.a, b.b].some((i) => s.atoms[i].symbol === "O"));
    s = change(s, at, { order: 1, stereo: "wavy" });
    s = change(s, s.bonds.findIndex((b) => b.order === 2), { order: 2 });
    s = label(s, s.atoms.findIndex((_, i) => s.bonds.filter((b) => b.a === i || b.b === i).length === 1 && s.atoms[i].symbol === "C"), "CF3");
    const again = readStructure(OCL, writeMolfile(s.atoms, s.bonds));
    expect(again.atoms.map((a) => [a.symbol, a.custom ?? false])).toEqual(s.atoms.map((a) => [a.symbol, a.custom ?? false]));
    expect(again.bonds.map((b) => b.stereo)).toEqual(s.bonds.map((b) => b.stereo));
    expect(tidied(OCL, s).bonds.map((b) => b.stereo).sort()).toEqual(s.bonds.map((b) => b.stereo).sort());
  });
});
