import { describe, expect, test } from "vitest";
import type { Spectrum } from "../src/core/types";
import { openFile, readPasted, type Opened } from "../src/readers";
import { unitOf } from "../src/readers/columns";
import { xls, xlsx, type Cell } from "./make";

/* The same table laid out in the ways that people lay it out, as CSV, as text, as a workbook and from the clipboard. */

const all = (o: Opened): Spectrum[] => ("traces" in o ? o.traces : "collection" in o ? o.collection.sets.flatMap((s) => s.offers.map((q) => q.read())) : []);
const engine = async (): Promise<never> => { throw new Error("not needed"); };
const text = async (s: string, name = "a.csv") => all(await openFile(new TextEncoder().encode(s), name, engine));
const NM = Array.from({ length: 61 }, (_, i) => 400 + 5 * i);
const bell = (nm: number, at: number) => Number((0.02 + Math.exp(-(((nm - at) / 30) ** 2))).toFixed(4));
/** By every way that a table can come in. The clipboard has tabs between its cells, and a workbook has none where nothing stands. */
async function everyWay(rows: Cell[][]): Promise<[string, Spectrum[]][]> {
  const by = (sep: string) => rows.map((r) => r.map((c) => (c === null ? "" : String(c))).join(sep)).join("\r\n");
  return [
    ["csv", await text(by(","))], ["semicolons", await text(by(";"))], ["tabs", await text(by("\t"), "a.txt")], ["pasted", all(readPasted(by("\t")))],
    ["xlsx", all(await openFile(xlsx(rows), "a.xlsx", engine))], ["xls", all(await openFile(xls(rows), "a.xls", engine))],
  ];
}
/** Where a trace has its top, and how far it reaches. */
const seen = (t: Spectrum) => [t.kind, t.xUnit, t.x.length, t.x[0], t.x[t.x.length - 1], t.x[t.y.indexOf(Math.max(...t.y))]];
const [W, Q] = ["Wavelength (nm)", "Absorbance"];

describe("an empty column", () => {
  const own = NM.map((nm) => 500 + (nm - 400) / 2);

  test("between two samples keeps them apart", async () => {
    for (const [how, found] of await everyWay([[W, Q, null, W, Q], ...NM.map((nm, i): Cell[] => [nm, bell(nm, 450), null, own[i], bell(own[i], 600)])])) {
      expect([how, ...found.map(seen)]).toEqual([how, ["absorption", "nm", 61, 400, 700, 450], ["absorption", "nm", 61, 500, 650, 600]]);
    }
  });

  test("also where each has two readings, and where the first column is the empty one", async () => {
    const PL = "PL (counts)";
    for (const [how, found] of await everyWay([[null, W, Q, PL, null, W, Q, PL], ...NM.map((nm, i): Cell[] => [null, nm, bell(nm, 450), bell(nm, 460), null, own[i], bell(own[i], 600), bell(own[i], 620)])])) {
      expect([how, ...found.map((t) => [t.kind, t.x[0], seen(t)[5]])]).toEqual([how, ["absorption", 400, 450], ["emission", 400, 460], ["absorption", 500, 600], ["emission", 500, 620]]);
    }
  });

  test("changes nothing where the samples share their positions", async () => {
    for (const [how, found] of await everyWay([[W, "A1", null, "B1"], ...NM.map((nm, i): Cell[] => [nm, bell(nm, 450), null, i / 100])])) {
      expect([how, ...found.map((t) => [t.name, t.x[0], t.x[60]])]).toEqual([how, ["A1", 400, 700], ["B1", 400, 700]]);
    }
  });

  test("a second pair with the titles of the first is one of its own, also where its positions go back a little", async () => {
    const [P, q] = ["P (MPa)", "q (mmol/g)"];
    const mine = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.75, 0.9];
    const theirs = [0.01, 0.02, 0.05, 0.1, 0.09, 0.15, 0.2, 0.22, 0.3, 0.35];
    const found = await text([[P, q, P, q].join(";"), ...mine.map((v, i) => [v, i + 1, theirs[i], 2 * i + 1].join(";"))].join("\n"));
    expect(found.map((t) => [Math.max(...t.x), Math.max(...t.y)])).toEqual([[0.9, 10], [0.35, 19]]);
  });

  test("a table with the name of each sample before its first reading only is not read without that reading", async () => {
    const rows = (name: string, k: number) => Array.from({ length: 12 }, (_, i) => [i ? "" : name, i, k * i].join(","));
    await expect(text(["Sample,Time (min),Absorbance", ...rows("A", 1), ...rows("B", 2)].join("\n"))).rejects.toThrow("No columns of numbers");
  });

  test("and the names over them stay", async () => {
    for (const [how, found] of await everyWay([["QD 1", null, null, "QD 2", null], [W, Q, null, W, Q], ...NM.map((nm, i): Cell[] => [nm, bell(nm, 450), null, own[i], bell(own[i], 600)])])) {
      expect([how, ...found.map((t) => [t.name, t.x[0]])]).toEqual([how, ["QD 1", 400], ["QD 2", 500]]);
    }
  });
});

describe("a wavelength in a title", () => {
  test("behind its number names one place in the spectrum, and no column of wavelengths", () => {
    expect(["Abs 412 nm", "Absorbance at 400 nm", "A(412 nm)", "PL (\u03bbex = 365 nm)", "\u03bb = 412 nm", "Emission at excitation wavelength 365 nm", "Band at 1650 cm-1", "PL at 2.1 eV"].map(unitOf)).toEqual(Array(8).fill(null));
    expect(["Wavelength (nm)", "Wavelength (1 nm steps)", "Wavelength 2 (nm)", "\u03bb2 (nm)", "Wavelength/nm (Ex 350 nm)", "Raman shift (532 nm laser)", "10^3 cm-1", "Time (ns) at 620 nm"].map(unitOf)).toEqual(["nm", "nm", "nm", "nm", "nm", "raman", "cm-1", "ns"]);
  });

  test("leaves the readings beside times of a clock what they are", async () => {
    const clock = (i: number) => `11:${String(45 + (i >> 1)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`;
    for (const [how, found] of await everyWay([["Time", "Absorbance at 400 nm"], ...Array.from({ length: 12 }, (_, i): Cell[] => [clock(i), Number((1 - Math.exp(-(i + 1) / 4)).toFixed(4))])])) {
      expect([how, ...found.map(seen)]).toEqual([how, ["absorption", "other", 12, 0, 330, 330]]);
    }
  });
});
