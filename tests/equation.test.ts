import * as OCL from "openchemlib";
import { describe, expect, it } from "vitest";
import { drawEquation, picture } from "../src/core/eqdraw";
import { htmlLine, latex, omml, packages, plainEquation } from "../src/core/eqtext";
import { balance, checkBalance, molarMass, readEquation, speciesOf, spelled, withArrow, type Arrow, type Known } from "../src/core/equation";
import { compose, hill, massOfCounts, SYMBOLS } from "../src/core/formula";
import { readStructure } from "../src/readers/molecule";

const plain = (text: string) => plainEquation(readEquation(text));
const html = (text: string) => htmlLine(readEquation(text).lines[0]);
const formula = (text: string) => {
  const [s] = speciesOf(readEquation(text));
  return s.formula && `${hill(s.formula.counts)}${s.charge ? ` ${s.charge > 0 ? "+" : ""}${s.charge}` : ""}`;
};
const arrow = (text: string) => readEquation(text).lines[0].parts.find((p) => p.kind === "arrow") as Arrow;

describe("formulas", () => {
  it("has the atomic weights of a second table", () => {
    // elements without a stable form have no weight of their own, so only the others are compared
    const unstable = new Set("Tc Pm Po At Rn Fr Ra Ac Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og".split(" "));
    expect(SYMBOLS).toHaveLength(118);
    for (const s of SYMBOLS) {
      const mine = massOfCounts({ counts: new Map([[s, 1]]), unknown: new Set() })!;
      const other = OCL.Molecule.fromSmiles(s === "Al" ? "[Al+3]" : `[${s}]`).getMolecularFormula().relativeWeight;
      if (!unstable.has(s)) expect([s, Math.abs(mine - other) / other < 0.0005]).toEqual([s, true]);
      expect(mine).toBeGreaterThan(1);
    }
  });

  it.each([
    ["H2SO4", "H2O4S", 98.07],
    ["Pd(OAc)2", "C4H6O4Pd", 224.51],
    ["CuSO4.5H2O", "CuH10O9S", 249.68],
    ["[Ru(bpy)3]Cl2", "C30H24Cl2N6Ru", 640.53],
    ["K4[Fe(CN)6]", "C6FeK4N6", 368.35],
    ["C6H5NO2", "C6H5NO2", 123.11],
    ["PhNO2", "C6H5NO2", 123.11],
    ["Cd(OA)2", "C36H66CdO4", 675.32],
    ["Ba(OH)2*8H2O", "BaH18O10", 315.46],
    ["CsPbBr1.5I1.5", "Br1.5CsI1.5Pb", 650.31],
    ["nBuLi", "C4H9Li", 64.06],
  ])("reads %s", (typed, sum, mass) => {
    const [s] = speciesOf(readEquation(typed));
    expect(hill(s.formula!.counts)).toBe(sum);
    expect(Math.abs(molarMass(s)! - mass)).toBeLessThan(0.05);
  });

  it.each([
    // masses of the isotopes from the tables of NIST
    ["^{13}CO2", "CO2", 45.001], ["^{2}H2O", "H2O", 20.027], ["H2^{18}O", "H2O", 20.015], ["^{15}NH4Cl", "ClH4N", 54.48], ["^{13}C6H12O6", "C6H12O6", 186.11], ["(^{13}CH3)2CO", "C3H6O", 60.065], ["CaSO4\u00b72H2^{18}O", "CaH4O6S", 176.17], ["^{13}C^{18}O2", "CO2", 49.002],
    // the number of singlet and triplet states isn't a mass number
    ["^1O2", "O2", 31.998], ["^3O2", "O2", 31.998], ["^{3}[Ru(bpy)3]^{2+}*", "C30H24N6Ru", 569.6],
    ["TMS", "C4H12Si", 88.225], ["TMSCl", "C3H9ClSi", 108.64], ["D2O", "D2O", 20.027],
  ])("weighs the isotopes of %s", (typed, sum, mass) => {
    const [s] = speciesOf(readEquation(typed));
    expect(hill(s.formula!.counts)).toBe(sum);
    expect(Math.abs(molarMass(s)! - mass)).toBeLessThan(0.01 + mass * 5e-5);
  });
  it("gives no mass for an isotope that it doesn't know", () => {
    for (const t of ["^{238}_{92}UF6", "^{99m}TcO4^-", "^{57}Fe2O3"]) expect([t, molarMass(speciesOf(readEquation(t))[0])]).toEqual([t, undefined]);
    // a balance is about elements all the same
    expect(checkBalance(readEquation("^{13}C + O2 -> ^{13}CO2")).state).toBe("balanced");
  });

  it.each([
    ["ZnxCd1-xS", "Zn_xCd_{1-x}S"], ["CdSe1-xSx", "CdSe_{1-x}S_x"], ["AgxIn1-xS2", "Ag_xIn_{1-x}S2"], ["Cu2-xS", "Cu_{2-x}S"], ["CsPbBr3-xIx", "CsPbBr_{3-x}I_x"], ["YBa2Cu3O7-x", "YBa2Cu3O_{7-x}"], ["YBa2Cu3O7-\u03b4", "YBa2Cu3O_{7-\u03b4}"],
    ["Cu(In1-xGax)Se2", "Cu(In_{1-x}Ga_x)Se2"], ["ZnxCd1-xS/ZnS", "Zn_xCd_{1-x}S/ZnS"], ["Cs2AgInxBi1-xCl6", "Cs2AgIn_xBi_{1-x}Cl6"], ["InxGayAl1-x-yN", "In_xGa_yAl_{1-x-y}N"], ["Mn:ZnxCd1-xS", "Mn:Zn_xCd_{1-x}S"], ["NOx", "NO_x"],
  ])("lowers the shares of the alloy %s", (typed, spelt) => {
    const [mine, plain] = [readEquation(typed), readEquation(spelt)];
    expect(html(typed)).toBe(html(spelt));
    expect(mine.notes).toEqual([`${typed} was read as ${spelt}.`]);
    expect(plain.notes).toEqual([]);
    expect(checkBalance(readEquation(`${typed} -> ${typed}`)).state).toBe(checkBalance(readEquation(`${spelt} -> ${spelt}`)).state);
  });
  it("leaves words and symbols alone that only look like alloys", () => {
    for (const t of ["Ox", "Rx", "Dy2O3", "HPy", "Cy", "Bz", "Cox", "CdSe-x", "Xe", "Mo3-", "Ox + n e^- -> Red", "Fmoc-Phe", "Na2S.9H2O"]) expect([t, readEquation(t).notes.filter((n) => /was read as .*_/.test(n))]).toEqual([t, []]);
  });

  it("claims nothing about text that isn't a formula", () => {
    for (const t of ["heat", "quantum dots", "Hello", "CdSe/ZnS", "4-nitrophenol", "Cd_{x}Zn_{1-x}Se"]) expect([t, speciesOf(readEquation(t))[0].formula]).toEqual([t, null]);
    expect(compose("Xy2")).toBeNull();
  });
});

describe("reading equations", () => {
  it.each([
    ["2 H2 + O2 -> 2 H2O", "2\u00a0H\u2082 + O\u2082 \u2192 2\u00a0H\u2082O"],
    ["2H2+O2->2H2O", "2\u00a0H\u2082 + O\u2082 \u2192 2\u00a0H\u2082O"],
    ["Fe3+ + SCN- <=> [Fe(SCN)]2+", "Fe\u00b3\u207a + SCN\u207b \u21cc [Fe(SCN)]\u00b2\u207a"],
    ["SO4^2- + Ba^{2+} -> BaSO4 v", "SO\u2084\u00b2\u207b + Ba\u00b2\u207a \u2192 BaSO\u2084\u2193"],
    ["SO42- + Ca 2+ -> CaSO4(s)", "SO\u2084\u00b2\u207b + Ca\u00b2\u207a \u2192 CaSO\u2084(s)"],
    ["Ag+(aq)+Cl-(aq)->AgCl(s)", "Ag\u207a(aq) + Cl\u207b(aq) \u2192 AgCl(s)"],
    ["K_2CO_3", "K\u2082CO\u2083"],
    ["^{14}_{6}C -> ^14_7N + ^0_-1e", "\u00b9\u2074\u2086C \u2192 \u00b9\u2074\u2087N + \u2070\u208b\u2081e"],
    ["OH^. + .CH3", "OH\u2022 + \u2022CH\u2083"],
    ["Hg22+ + I3- + O2- + NH4+", "Hg\u2082\u00b2\u207a + I\u2083\u207b + O\u00b2\u207b + NH\u2084\u207a"],
    ["1/2 O2 + H2 = H2O", "1/2\u00a0O\u2082 + H\u2082 = H\u2082O"],
    ["CH3-CH3 + HC#CH", "CH\u2083\u2013CH\u2083 + HC\u2261CH"],
    ["CaCO3 ->[1000 \u00b0C] CaO + CO2 ^", "CaCO\u2083 \u2014(1000 \u00b0C)\u2192 CaO + CO\u2082\u2191"],
    ["\\alpha-Fe2O3 + 4-nitrophenol + \"CdSe@ZnS\"", "\u03b1-Fe\u2082O\u2083 + 4-nitrophenol + CdSe@ZnS"],
  ])("%s", (typed, shown) => expect(plain(typed)).toBe(shown));

  it("reads what was copied from a paper", () => {
    expect(spelled("SO\u2084\u00b2\u207b")).toBe("SO4^{2-}");
    expect(spelled("Cd\u2093Zn\u2081\u208b\u2093Se, cm\u207b\u00b9")).toBe("Cd_{x}Zn_{1-x}Se, cm^{-1}");
    expect(balance(spelled("H\u2082 + O\u2082 \u2192 H\u2082O"))).toEqual({ text: "2 H2 + O2 \u2192 2 H2O" });
  });

  it("tells charges from numbers of atoms, and says so when it isn't certain", () => {
    expect(["Fe3+", "SO42-", "[Fe(CN)6]4-", "Cr2O72-", "C60-", "H3O+", "Al3+", "N3-", "S2-", "PO43-", "C6H12+", "acac-"].map(formula)).toEqual(["Fe +3", "O4S -2", "C6FeN6 -4", "Cr2O7 -2", "C60 -1", "H3O +1", "Al +3", "N3 -1", "S -2", "O4P -3", "C6H12 +1", "C5H7O2 -1"]);
    expect(readEquation("SO42- + S2- + Fe3+").notes).toHaveLength(2);
    expect(readEquation("SO4^2- + Fe3+").notes).toEqual([]);
  });

  it("sets quantities in italics, but not elements", () => {
    expect(html("A <=>[k1][k_-1] B ; K_eq = k1/k_-1")).toContain("<i>K</i><sub>eq</sub> = <i>k</i><sub>1</sub>/<i>k</i><sub>\u22121</sub>");
    expect(html("A -> B ; \u0394H\u00b0 = -92 kJ mol^-1")).toContain("\u0394<i>H</i>\u00b0 = \u221292 kJ mol<sup>\u22121</sup>");
    expect(html("K + H2O + E -> KOH")).not.toContain("<i>");
    expect(html("K_sp = [Ag+][Cl-]")).toBe("<i>K</i><sub>sp</sub> = [Ag<sup>+</sup>][Cl<sup>\u2212</sup>]");
    expect(html("Cd_xZn_{1-x}Se")).toBe("Cd<sub><i>x</i></sub>Zn<sub>1\u2212</sub><sub><i>x</i></sub>Se");
  });

  it("knows every arrow", () => {
    expect(["->", "<-", "<=>", "<=>>", "<<=>", "<->", "=>", "-/->", "-->", "=", "\u2192", "\u21cc"].map((s) => arrow(`A ${s} B`).type)).toEqual(["right", "left", "both", "forward", "back", "resonance", "retro", "no", "dashed", "equals", "right", "both"]);
  });

  it("takes text over an arrow, but leaves a complex after it alone", () => {
    expect(arrow("A ->[Pd(PPh3)4][THF, 80 \u00b0C] B").typed).toEqual({ over: "Pd(PPh3)4", under: "THF, 80 \u00b0C" });
    expect(arrow("Fe3+ + 6 CN- -> [Fe(CN)6]3-").typed).toEqual({ over: "", under: "" });
    expect(plain("Fe3+ + 6 CN- -> [Fe(CN)6]3-")).toContain("[Fe(CN)\u2086]\u00b3\u207b");
  });

  it("changes an arrow in the text", () => {
    const text = "A ->[H+] B + C";
    expect(withArrow(text, arrow(text), { under: "80 \u00b0C" })).toBe("A ->[H+][80 \u00b0C] B + C");
    expect(withArrow(text, arrow(text), { over: "", type: "both" })).toBe("A <=> B + C");
    // a bracket that doesn't close would swallow the product
    expect(withArrow(text, arrow(text), { over: "[Ru" })).toBe("A ->[Ru] B + C");
  });

  it("never fails, whatever is typed", () => {
    for (const t of ["", " ", "->", "+", "->->", "^", "_", "{", "}", "[", "\"", "2", "2 ->", "^{", "A_{", "\\", ";", "; ;", "((", "^^", "a^{b^{c", "{a", "{}", "1/0 H2 -> H2", "\u2192\u2192", "x".repeat(3000), "->[", "->[a", "->[[]", "H2 +", "+ +", "\n\n", "\ud83d\ude00 -> \ud83d\ude00"]) {
      const e = readEquation(t);
      expect(() => [plainEquation(e), latex(e), e.lines.map((l) => omml(l, "file") + omml(l, "page") + htmlLine(l)), checkBalance(e), balance(t)]).not.toThrow();
      expect(drawEquation(e, { letterPt: 10 }).svg).not.toMatch(/NaN|Infinity|undefined/);
    }
  });
});

describe("balancing", () => {
  it.each([
    ["H2 + O2 -> H2O", "2 H2 + O2 -> 2 H2O"],
    ["KMnO4 + HCl -> KCl + MnCl2 + H2O + Cl2", "2 KMnO4 + 16 HCl -> 2 KCl + 2 MnCl2 + 8 H2O + 5 Cl2"],
    ["Cr2O7^2- + e- + H+ -> Cr3+ + H2O", "Cr2O7^2- + 6 e- + 14 H+ -> 2 Cr3+ + 7 H2O"],
    ["MnO4- + Fe2+ + H+ -> Mn2+ + Fe3+ + H2O", "MnO4- + 5 Fe2+ + 8 H+ -> Mn2+ + 5 Fe3+ + 4 H2O"],
    ["CuSO4.5H2O ->[\\Delta] CuSO4 + H2O ^", "CuSO4.5H2O ->[\\Delta] CuSO4 + 5 H2O ^"],
    ["7 C6H12O6 -> 3 C2H5OH + CO2 + heat", "C6H12O6 -> 2 C2H5OH + 2 CO2 + heat"],
    ["K4[Fe(CN)6] + H2SO4 + H2O -> K2SO4 + FeSO4 + (NH4)2SO4 + CO", "K4[Fe(CN)6] + 6 H2SO4 + 6 H2O -> 2 K2SO4 + FeSO4 + 3 (NH4)2SO4 + 6 CO"],
    ["PhNO2 + H2 -> PhNH2 + H2O", "PhNO2 + 3 H2 -> PhNH2 + 2 H2O"],
    ["Ln3+ + acac- -> Ln(acac)3", "Ln3+ + 3 acac- -> Ln(acac)3"],
  ])("%s", (typed, done) => {
    expect(balance(typed)).toEqual({ text: done });
    expect(checkBalance(readEquation(done)).state).toBe("balanced");
  });

  it("says why it can't", () => {
    const why = (t: string) => (balance(t) as { why: string }).why;
    expect(why("H2 -> O2")).toContain("H is on one side only");
    expect(why("MnO4- + H+ -> Mn2+ + H2O")).toContain("electrons");
    expect(why("C + O2 -> CO + CO2")).toContain("more than one way");
    expect(why("quantum dots -> CdSe")).toContain("isn\u2019t a formula");
    expect(why("H2O")).toContain("no reaction");
    expect(why("A -> B -> C")).toContain("one at a time");
  });

  it("counts what is there", () => {
    expect(checkBalance(readEquation("Al + HCl -> AlCl3 + H2"))).toEqual({ state: "off", off: [{ what: "H", left: 1, right: 2 }, { what: "Cl", left: 1, right: 3 }] });
    expect(checkBalance(readEquation("Fe2+ -> Fe3+"))).toEqual({ state: "off", off: [{ what: "charge", left: 2, right: 3 }] });
    expect(checkBalance(readEquation("^{238}_{92}U -> ^{234}_{90}Th + ^{4}_{2}He")).state).toBe("balanced");
    expect(checkBalance(readEquation("Cd2+ + 2 e- -> Cd\nSe + 2 e- -> Se2-"))).toEqual({ state: "open", why: "There are several steps." });
    // nothing is said where there is nothing to say
    for (const t of ["A -> B", "E + S <=> ES -> E + P", "K_a = 0.1", "CuSO4.5H2O", "H2O <-> H2O", "H2 -> "]) expect([t, checkBalance(readEquation(t)).state]).toEqual([t, "none"]);
  });

  it("counts drawn structures", () => {
    const known: Known = (name) => {
      const s = { ethanol: "CCO", ethene: "C=C" }[name];
      const made = s && readStructure(OCL, s);
      return made ? { formula: { counts: made.counts!, unknown: new Set() }, charge: made.charge } : undefined;
    };
    expect(checkBalance(readEquation("{ethanol} ->[H+] {ethene} + H2O", known)).state).toBe("balanced");
    expect(balance("{ethanol} + O2 -> CO2 + H2O", known)).toEqual({ text: "{ethanol} + 3 O2 -> 2 CO2 + 3 H2O" });
    expect(balance("{other} -> H2O", known)).toEqual({ why: "The formula of other isn\u2019t known." });
  });
});

describe("equations for other programs", () => {
  /** Every element that is opened is closed, and in the right order. */
  function wellFormed(xml: string): void {
    const open: string[] = [];
    for (const [, close, name, self] of xml.matchAll(/<(\/?)([\w:]+)(?:\s+[\w:-]+=(?:"[^"<]*"|'[^'<]*'))*\s*(\/?)>/g)) {
      if (self) continue;
      if (close) expect(open.pop()).toBe(name);
      else open.push(name);
    }
    expect(open).toEqual([]);
    expect(xml.replace(/<[^<>]*>/g, "")).not.toMatch(/[<>]/);
  }
  const all = ["2 H2 + O2 ->[Pt, 25 \u00b0C][a < b & c] 2 H2O(l) ; \u0394H\u00b0 = -572 kJ mol^-1", "[Ru(bpy)3]^{2+}* <=>>[k1] ^1O2 + ^{14}_{6}C", "A -/->[x] B => C --> D <- E <<=> F", "Cd_xZn_{1-x}Se + hv -> e- + h+"];

  it("writes well-formed equations for Word", () => {
    for (const t of all) for (const form of ["file", "page"] as const) wellFormed(omml(readEquation(t).lines[0], form));
  });

  it("puts text over an arrow and the arrow on the line", () => {
    const w = omml(readEquation("A ->[H+] B").lines[0], "file");
    expect(w).toContain('<m:groupChr><m:groupChrPr><m:chr m:val="\u2192"/><m:vertJc m:val="bot"/></m:groupChrPr>');
    expect(omml(readEquation("A ->[x][y] B").lines[0], "file")).toContain("<m:limLow>");
  });

  it("writes LaTeX for mhchem", () => {
    const tex = (t: string) => latex(readEquation(t));
    expect(tex("SO4^2- + Ba^2+ -> BaSO4 v")).toBe("\\ce{SO_{4}^{2-} + Ba^{2+} -> BaSO_{4} v}");
    expect(tex("A <=>[k1][k-1] B")).toBe("\\ce{A <=>[$k_{1}$][$k_{-1}$] B}");
    expect(tex("A -> B ; \u0394H\u00b0 = -92 kJ mol^-1")).toBe("\\ce{A -> B} \\qquad \\text{$\\Delta H^\\circ$ = $-$92 kJ mol$^{-1}$}");
    expect(tex("H2 -> 2 H\nO2 -> 2 O")).toBe("\\begin{gather*}\n\\ce{H_{2} -> 2 H} \\\\\n\\ce{O_{2} -> 2 O}\n\\end{gather*}");
    // signs that LaTeX or mhchem would stumble over; each of these was compiled
    expect(tex("CdSe@ZnS + R'OH")).toBe("\\ce{CdSe$@$ZnS + R$'$OH}");
    expect(tex("HC#CH")).toBe("\\ce{HC#CH}");
    expect(tex("A ->[[Pd(PPh3)4]][~50% yield] B")).toBe("\\ce{A ->[{[}Pd(PPh_{3})_{4}{]}][{$\\sim$50$\\%$} {yield}] B}");
    expect(packages(readEquation("A -> B"))).toEqual(["mhchem"]);
    expect(packages(readEquation("A -/-> B"))).toEqual(["mhchem", "amssymb"]);
    for (const t of all) {
      const s = tex(t);
      expect((s.match(/(?<!\\)\$/g) ?? []).length % 2).toBe(0);
      expect((s.match(/\{/g) ?? []).length).toBe((s.match(/\}/g) ?? []).length);
      expect(s).not.toContain("$$");
    }
  });
});

describe("drawing equations", () => {
  const draw = (t: string, most?: number) => drawEquation(readEquation(t), { letterPt: 10, most });

  it("breaks a long line, and lines up the arrows of several", () => {
    const long = "C6H12O6 + 6 O2 + 6 H2O + 38 ADP + 38 H3PO4 -> 6 CO2 + 12 H2O + 38 ATP + 38 H2O";
    expect(draw(long).height).toBeLessThan(20);
    const broken = draw(long, 235);
    expect(broken.width).toBeLessThanOrEqual(237);
    expect(broken.height).toBeGreaterThan(20);
    const heads = [...draw("H2 -> 2 H\nCH3CH2CH2CH3 -> C4H10").svg.matchAll(/<path d="M([\d.]+) [\d.]+L[\d.]+ [\d.]+" fill="none"/g)].map((m) => Number(m[1]));
    expect(heads).toHaveLength(2);
    expect(heads[0]).toBeCloseTo(heads[1], 1);
  });

  it("makes an arrow as long as its text", () => {
    expect(draw("A ->[Pd(OAc)2, PPh3, K2CO3] B").width).toBeGreaterThan(draw("A -> B").width + 40);
  });

  it("keeps the place of a structure that isn't drawn yet, and draws those that are", () => {
    const e = readEquation("{1} -> {2}");
    const found = drawEquation(e, { letterPt: 10 }, (n) => (n === "1" ? { structure: readStructure(OCL, "c1ccccc1O"), under: "1a, 85%" } : undefined));
    expect(found.svg).toContain('class="missing"');
    expect(found.svg).toMatch(/font-weight="bold">1a</);
    // compound numbers in a row are level, however tall what is over them
    const level = drawEquation(e, { letterPt: 10 }, (n) => ({ structure: readStructure(OCL, n === "1" ? "CCO" : "CC(C)(c1ccccc1)c1ccccc1"), under: n }));
    const heights = [...level.svg.matchAll(/<text[^>]* y="([\d.]+)"[^>]*font-weight="bold"/g)].map((m) => m[1]);
    expect(heights).toHaveLength(2);
    expect(heights[0]).toBe(heights[1]);
  });

  it("escapes what is typed", () => {
    expect(draw('"<script>&" + {<b>}').svg).not.toMatch(/<script|<b>/);
    expect(picture(draw("H2"), "<b>&", true).svg).not.toContain("<b>");
  });
});
