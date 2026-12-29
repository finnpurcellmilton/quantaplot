import { describe, expect, test } from "vitest";
import { scaledTitle } from "../src/core/labels";
import { sweepsApart } from "../src/core/sweeps";
import type { Spectrum } from "../src/core/types";
import { openFile, readPasted, type Opened } from "../src/readers";
import { leavesOf, readBy, startWith } from "../src/readers/byhand";
import { unitOf } from "../src/readers/columns";
import { linesOf } from "../src/readers/text";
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
/** By every way, and with the window "How it was read" as it opens. */
async function ways(rows: Cell[][]): Promise<[string, Spectrum[]][]> {
  const found = await everyWay(rows);
  const again: [string, Spectrum[]][] = [];
  for (const [name, file] of [["a.csv", new TextEncoder().encode(rows.map((r) => r.map((c) => c ?? "").join(",")).join("\n"))], ["a.xlsx", xlsx(rows)]] as [string, Uint8Array][]) {
    const leaves = (await leavesOf(file, name))!;
    const mine = found.find(([how]) => how === name.slice(2))![1];
    again.push([`${name} by hand`, readBy(leaves, startWith(leaves, mine.map((t) => t.at!)), name)]);
  }
  return [...found, ...again];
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

describe("a column of errors", () => {
  const dose = [1, 2, 5, 10, 20, 50];
  const [yields, spread] = [[92, 81, 60, 41, 22, 9], [3, 4, 2.5, 2, 1.5, 0.5]];
  const C = "Concentration (uM)";
  /** What each reading is called, with its errors and their kind. Alike by every way that a table can come in, apart from the name of one that stands alone. */
  const read = async (heads: string[], row: (i: number) => Cell[], over = C, xs = dose) => {
    const ways = await everyWay([[over, ...heads], ...xs.map((v, i): Cell[] => [v, ...row(i)])]);
    const [first, ...rest] = ways.map(([, found]) => found.map((t) => [found.length > 1 ? t.name : "", t.errors && [...t.errors], t.given]));
    for (const r of rest) expect(r).toEqual(first);
    return first;
  };
  const alone = (given?: string, errors: number[] | undefined = spread) => [["", errors, given]];

  test("becomes the errors of the readings on its left", async () => {
    for (const [title, kind] of [["SD", "sd"], ["STDEV", "sd"], ["Standard deviation (%)", "sd"], ["\u00b1 SEM", "se"], ["Std. Error", "se"], ["95% CI", "ci"], ["yerr", undefined], ["Error (%)", undefined], ["\u00b1", undefined], ["Yield error", undefined], ["2 SD", undefined], ["Fehler", undefined]] as const) {
      expect([title, ...(await read(["Yield (%)", title], (i) => [yields[i], spread[i]]))]).toEqual([title, ...alone(kind)]);
    }
  });

  test("finds its readings among several, by its place or by its name", async () => {
    const other = (i: number) => 100 - yields[i];
    const both = [["Conversion (%)", spread, "sd"], ["Selectivity (%)", spread.map((v) => v / 2), "sd"]];
    expect(await read(["Conversion (%)", "SD", "Selectivity (%)", "SD"], (i) => [yields[i], spread[i], other(i), spread[i] / 2])).toEqual(both);
    expect(await read(["Conversion (%)", "Selectivity (%)", "SD", "SD"], (i) => [yields[i], other(i), spread[i], spread[i] / 2])).toEqual(both);
    expect(await read(["Conversion (%)", "Selectivity (%)", "Selectivity SD", "Conversion SD"], (i) => [yields[i], other(i), spread[i] / 2, spread[i]])).toEqual(both);
    expect(await read(["Run 1", "Run 2", "Average", "SD"], (i) => [yields[i] - 1, yields[i] + 1, yields[i], spread[i]])).toEqual([["Run 1", undefined, undefined], ["Run 2", undefined, undefined], ["Average", spread, "sd"]]);
  });

  test("stays a reading where it can belong to several, or isn\u2019t one of errors", async () => {
    const plain = async (heads: string[], row: (i: number) => Cell[], over = C, xs = dose) => expect((await read(heads, row, over, xs)).map((t) => [t[0], t[1]])).toEqual(heads.map((h) => [h, undefined]));
    await plain(["Run 1", "Run 2", "Run 3", "SD"], (i) => [yields[i], yields[i] + 1, yields[i] + 2, spread[i]]);
    await plain(["SA", "SB", "SE", "SD"], (i) => [yields[i], 2 * yields[i], 3 * yields[i], 4 * yields[i]]);
    await plain(["Sample", "Std"], (i) => [yields[i], yields[i] + 7]);
    await plain(["Yield (%)", "Lower 95% CI", "Upper 95% CI"], (i) => [yields[i], yields[i] - 2, yields[i] + 2]);
    await plain(["Yield (%)", "Concentration error (uM)"], (i) => [yields[i], spread[i]]);
    await plain(["Yield (%)", "Error (mg)"], (i) => [yields[i], spread[i]]);
    await plain(["Yield (%)", "Error (%)"], (i) => [yields[i], i - 3]);
  });

  test("says what else was left out beside it", async () => {
    for (const [how, found] of await everyWay([[C, "Mean", "SD", "SEM", "n"], ...dose.map((v, i): Cell[] => [v, yields[i], spread[i], spread[i] / 2, 4])])) {
      expect([how, found.length, found[0].errors![0], found[0].warnings]).toEqual([how, 1, 3, ["The error bars show \u201cSD\u201d, and \u201cSEM\u201d and \u201cn\u201d were left out. You can change that under \u201cHow it was read\u201d."]]);
    }
  });

  test("can stand in the cells of its readings", async () => {
    const cell = (i: number) => `${yields[i]} \u00b1 ${spread[i]}`;
    expect(await read(["Yield (%)"], (i) => [cell(i)])).toEqual(alone());
    expect(await read(["Yield \u00b1 SD (%)"], (i) => [cell(i).replace("\u00b1", "+/-")])).toEqual(alone("sd"));
    expect(await read(["Yield (%)"], (i) => [i === 1 ? yields[i] : cell(i)])).toEqual(alone(undefined, spread.map((v, i) => (i === 1 ? NaN : v))));
    // with decimal commas, and with blanks between the cells
    const [comma] = await text(["Dosis;Ausbeute (%)", ...dose.map((v, i) => `${v};${yields[i]},5 \u00b1 0,${125 + i}`)].join("\n"));
    expect([comma.y[0], comma.errors![0]]).toEqual([92.5, 0.125]);
    const [blanks] = await text(dose.map((v, i) => `${v}  ${cell(i)}`).join("\n"), "a.txt");
    expect([[...blanks.y], [...blanks.errors!]]).toEqual([yields, spread]);
  });

  test("keeps in step with readings that are sorted, and that miss one", async () => {
    const down = [...dose].reverse();
    expect(await read(["Yield (%)", "SD"], (i) => [i === 2 ? null : yields[i], i === 4 ? null : spread[i]], C, down)).toEqual(alone("sd", [0.5, NaN, 2, 4, 3]));
  });

  test("goes with each way of a loop, and with a unit that is turned", async () => {
    const field = [...Array.from({ length: 21 }, (_, i) => 1000 - 100 * i), ...Array.from({ length: 20 }, (_, i) => -900 + 100 * i)];
    const loop = ["Magnetic Field (Oe),Moment (emu),M. Std. Err. (emu)", ...field.map((h, i) => `${h},${Math.tanh((h + (i > 20 ? -200 : 200)) / 300)},${(i + 1) / 1000}`)].join("\n");
    const [m] = await text(loop);
    expect(m.sweeps!.map((w) => [w.x[0], w.errors![0], w.errors!.at(-1)])).toEqual([[-1000, 0.021, 0.001], [-1000, 0.021, 0.041]]);
    const [i] = await text(["Potential (V),Current (mA),SD (mA)", ...Array.from({ length: 30 }, (_, k) => `${k / 10},${k},${k / 100 + 0.01}`)].join("\n"));
    expect([i.yUnit, i.y[29], i.errors![29]]).toEqual(["A", 0.029, 0.0003]);
  });

  test("of a spectrum is told of, as its bars don\u2019t show on a line", async () => {
    const nm = Array.from({ length: 200 }, (_, i) => 400 + i);
    const [s] = await text(["Wavelength (nm),Absorbance,SD", ...nm.map((v) => `${v},${bell(v, 500)},0.01`)].join("\n"));
    expect([s.kind, s.errors!.length, s.warnings]).toEqual(["absorption", 200, ["Each reading has an error. To see them as error bars, choose \u201cPoints\u201d under \u201cDraw as\u201d."]]);
  });
});

describe("results over a time or a dose", () => {
  const minutes = [0, 5, 10, 20, 30, 60];
  /** The title of each result, or the kind of a reading that has none of its own. Alike by every way that a table can come in. */
  const axes = async (heads: string[], xs = minutes, over = "Growth time (min)") => {
    const ways = await everyWay([[over, ...heads], ...xs.map((v, i): Cell[] => [v, ...heads.map((_, k) => 480 + 10 * i + k)])]);
    const [first, ...rest] = ways.map(([, found]) => found.map((t) => (t.kind === "other" ? t.yTitle : t.kind)));
    for (const r of rest) expect(r).toEqual(first);
    return first;
  };

  test("keep their own title, whatever light is in it", async () => {
    const heads = ["Emission maximum (nm)", "PL peak (nm)", "Emission FWHM (nm)", "PL quantum yield (%)", "PL QY (%)", "PL lifetime (ns)", "PL lifetime/ns", "Absorption onset (nm)", "Absorption (nm)", "Emission centre (eV)", "CD maximum (nm)", "PL retained (%)"];
    expect(await axes(heads)).toEqual(heads);
    expect(await axes(["PL lifetime (ns)", "Emission maximum (nm)"], [280, 290, 300, 310, 320, 330], "Temperature (K)")).toEqual(["PL lifetime (ns)", "Emission maximum (nm)"]);
  });

  test("don\u2019t take in the light that was measured", async () => {
    expect(await axes(["PL intensity (a.u.)", "Peak PL intensity (a.u.)", "PL (counts/s)", "PL (cps)", "Max absorbance", "Absorbance at 470 nm", "Abs (slit width 2 nm)", "OD600", "Transmittance at 550 nm (%)"]))
      .toEqual(["emission", "emission", "emission", "emission", "absorption", "absorption", "absorption", "absorption", "transmittance"]);
  });

  test("are known over wavelengths where the title and its unit both say so", async () => {
    const nm = Array.from({ length: 40 }, (_, i) => 350 + 5 * i);
    expect(await axes(["Emission maximum (nm)", "PL lifetime (ns)", "PLQY (%)"], nm, "Excitation wavelength (nm)")).toEqual(["Emission maximum (nm)", "PL lifetime (ns)", "PLQY (%)"]);
    expect(await axes(["Emission (nm)", "PL peak", "Max PL"], nm, "Wavelength (nm)")).toEqual(["emission", "emission", "emission"]);
  });

  test("are known from a title that stands over several samples", async () => {
    const table: Cell[][] = [["Time (min)", "Emission maximum (nm)", null], [null, "Dots A", "Dots B"], ...minutes.map((v, i): Cell[] => [v, 500 + 10 * i, 520 + 9 * i])];
    const [, found] = (await everyWay(table)).find(([how]) => how.includes("xlsx"))!;
    expect(found.map((t) => [t.name, t.kind, t.yTitle])).toEqual([["Dots A", "other", "Emission maximum (nm)"], ["Dots B", "other", "Emission maximum (nm)"]]);
  });
});

describe("the wavelength in the name of an emission or excitation spectrum", () => {
  const from = (a: number, b: number) => Array.from({ length: 50 }, (_, i) => a + ((b - a) * i) / 49);
  const over = (nm: number[], ...heads: string[]): Cell[][] => [[W, ...heads], ...nm.map((v): Cell[] => [v, ...heads.map((_, k) => 500 * bell(v, 440 + 100 * k))])];
  const kinds = async (rows: Cell[][]) => {
    const [first, ...rest] = (await everyWay(rows)).map(([, found]) => found.map((t) => [t.kind, t.fixed]));
    for (const r of rest) expect(r).toEqual(first);
    return first;
  };

  test("says what was scanned, whichever word stands beside it", async () => {
    expect(await kinds(over(from(470, 700), "Excitation 400 nm", "QD1 ex 450"))).toEqual([["emission", 400], ["emission", 450]]);
    expect(await kinds(over(from(300, 545), "Emission 560 nm", "QD1 em620"))).toEqual([["excitation", 560], ["excitation", 620]]);
    expect(await kinds([["Energy (eV)", "Emission 560 nm"], ...from(2.3, 4.1).map((v): Cell[] => [v, 100 * v])])).toEqual([["excitation", 560]]);
  });

  test("changes nothing where it can be that of a band, or of the end of the scan", async () => {
    expect(await kinds(over(from(470, 700), "PL of QD em 560", "Emission (ex 350 nm)"))).toEqual([["emission", undefined], ["emission", 350]]);
    expect(await kinds(over(from(300, 500), "Excitation 300-500 nm", "Excitation (300 to 500 nm)"))).toEqual([["excitation", undefined], ["excitation", undefined]]);
  });

  test("leaves the light of up-conversion emission, though it was excited at a longer wavelength", async () => {
    const visible = from(400, 700);
    expect(await kinds(over(visible, "Emission (ex 980 nm)", "Emission (excitation 808 nm)"))).toEqual([["emission", 980], ["emission", 808]]);
    expect(await kinds(over(visible, "PL ex 980 nm", "Counts (excited at 980 nm)"))).toEqual([["emission", undefined], ["emission", undefined]]);
    expect(await kinds([["UCNP ex 980 nm", null], [W, "Intensity (a.u.)"], ...visible.map((v): Cell[] => [v, 500 * bell(v, 540)])])).toEqual([["emission", undefined]]);
    // a word for each half of the instrument settles it, also where the wavelength lies within the scan
    expect(await kinds(over(visible, "Emission (ex 405 nm)", "Emission (ex 450 nm)"))).toEqual([["emission", 405], ["emission", 450]]);
    expect(await kinds(over(from(300, 600), "Excitation (em 520 nm)", "Excitation 620 nm"))).toEqual([["excitation", 520], ["excitation", undefined]]);
  });

  test("changes nothing where another reading is named, or can be meant", async () => {
    expect(await kinds(over(from(300, 600), "Absorbance of QD em 620", "Anisotropy, em 620"))).toEqual([["absorption", undefined], ["other", undefined]]);
    // dots called by where they emit, with readings that can be their absorbance
    expect(await kinds([[W, "QD em 620"], ...from(300, 600).map((v): Cell[] => [v, bell(v, 420)])])).toEqual([["other", undefined]]);
  });

  test("leaves a scan of many wavelengths one scan, also where some of them lie within it", async () => {
    const at = [300, 350, 400, 450, 500, 550];
    const found = await text(over(from(420, 700), ...at.map((v) => `ex ${v} nm`)).map((r) => r.join(",")).join("\n"));
    expect(found.map((t) => [t.kind, t.fixed, t.scan])).toEqual(at.map((v) => ["emission", v, "a"]));
  });

  test("is not needed where the program of the fluorimeter wrote down what it scanned", async () => {
    const settings = (mode: string, other: string, at: number) => ["dye", "Collection Time: 05/01/2026 10:00:00", "Instrument                        Cary Eclipse", `Scan mode                         ${mode}`, `${other}. Wavelength (nm)               ${at.toFixed(2)}`, ""];
    const [em, ex] = [from(420, 650), from(250, 500)];
    const file = ["dye,,dye,,", `${W},Intensity (a.u.),${W},Intensity (a.u.),`, ...em.map((v, i) => `${v},${500 * bell(v, 520)},${ex[i]},${500 * bell(ex[i], 400)},`), "", ...settings("Emission", "Ex", 400), ...settings("Excitation", "Em", 520)];
    expect((await text(file.join("\r\n"))).map((t) => [t.kind, t.fixed, t.x[0]])).toEqual([["emission", 400, 420], ["excitation", 520, 250]]);
  });
});

describe("a table with the names of its samples", () => {
  const amounts = [0, 10, 20, 40, 60, 80, 100];
  const readings = [0.018, 0.148, 0.284, 0.571, 0.843, 1.136, 1.409];
  const names = amounts.map((_, i) => `Std ${i + 1}`);
  const X = "Concentration (uM)";
  const points = (t: Spectrum) => [t.kind, t.xUnit, t.xTitle, [...t.x], [...t.y], t.called];
  const curve = (kind: string, title = X, called = names) => [kind, "other", title, amounts, readings, called];

  test("is a curve against the amounts, wherever the names stand", async () => {
    const orders: ((n: string, c: number, a: number) => Cell[])[] = [(n, c, a) => [n, c, a], (n, c, a) => [c, n, a], (n, c, a) => [c, a, n]];
    for (const row of orders) {
      const heads = row("Sample", 0, 1).map((v) => (v === 0 ? X : v === 1 ? "Abs 450 nm" : v));
      for (const [how, found] of await everyWay([heads, ...amounts.map((c, i) => row(names[i], c, readings[i]))])) expect([how, ...found.map(points)]).toEqual([how, curve("absorption")]);
    }
  });

  test("is one also over a time or a pH, for each of its signals", async () => {
    const aliquots = amounts.map((_, i) => `aliquot ${i + 1}`);
    for (const [how, found] of await everyWay([["Sample", "Time (min)", "Absorbance", "PL (counts)"], ...amounts.map((c, i): Cell[] => [aliquots[i], c, readings[i], readings[i]])])) {
      expect([how, ...found.map(points)]).toEqual([how, curve("absorption", "Time (min)", aliquots), curve("emission", "Time (min)", aliquots)]);
    }
  });

  test("keeps the names in step with amounts from high to low, and beside several samples", async () => {
    const down = amounts.map((c, i): Cell[] => [names[i], c, readings[i]]).reverse();
    for (const [how, found] of await everyWay([["Sample", X, "Absorbance"], ...down])) expect([how, ...found.map(points)]).toEqual([how, curve("absorption")]);
    const both = down.map((r, i): Cell[] => [...r, `B${7 - i}`, Number(r[1]) * 2, 1]);
    for (const [how, found] of await everyWay([["Sample", X, "Absorbance", "Sample", X, "Absorbance"], ...both.map((r, i) => [...r.slice(0, 5), 0.5 + i / 10])])) {
      expect([how, ...found.map((t) => [t.x[6], t.called![6]])]).toEqual([how, [100, "Std 7"], [200, "B7"]]);
    }
  });

  test("is one of bars where no amount is among its columns, and where it holds results both are there to choose from", async () => {
    const units = async (...heads: string[]) => {
      const [first, ...rest] = (await everyWay([["Sample", ...heads], ...amounts.map((c, i): Cell[] => [names[i], c, readings[i]])])).map(([, found]) => found.map((t) => t.xUnit));
      for (const r of rest) expect(r).toEqual(first);
      return first;
    };
    expect(await units("PLQY (%)", "Lifetime (ns)")).toEqual(["name", "name"]);
    expect(await units("Time (h)", "Yield (%)")).toEqual(["name", "name", "other"]);
  });
});

describe("results of fits for named samples", () => {
  const names = ["Bare", "Bare 2", "Shell 1", "Shell 2", "Shell 3", "Aged 1", "Aged 2", "Aged 3", "In water", "In oil"];
  const fit = (i: number): Cell[] => [1.2 + ((i * 7) % 5) / 10, 0.5 + ((i * 3) % 7) / 100, 5.5 + ((i * 5) % 7) / 2, 0.3 + ((i * 3) % 5) / 100];
  const rows = (...titles: string[]): Cell[][] => [["Average", "Sample", ...titles], ...names.map((n, i): Cell[] => [3 + ((i * 5) % 7) / 10, n, ...fit(i)])];

  test.each([["T1", "Amplitude", "T2", "Amplitude"], ["T1", "Amplitude (A1)", "T2", "Amplitude (A2)"], ["T1 (ns)", "A1", "T2 (ns)", "A2"], ["\u03c41 / ns", "\u03b11", "\u03c42 / ns", "\u03b12"]])("give bars, and no amplitude over a lifetime: %s, %s", async (...titles) => {
    const table = rows(...titles);
    const blank = Array<Cell>(6).fill(null);
    const grouped = [table[0], ...table.slice(1, 4), blank, ...table.slice(4, 8), blank, ...table.slice(8)];
    for (const [form, cells] of [["whole", table], ["in groups", grouped], ["further in", [[], [], ...grouped.map((r) => [null, null, ...r])]]] as [string, Cell[][]][]) {
      // the maker of old workbooks knows no letters beyond those of Western Europe
      for (const [how, found] of (await everyWay(cells)).filter(([how]) => how !== "xls" || !/\u03c4/.test(titles[0]))) {
        expect([form, how, found.map((t) => [t.name, t.cells?.map((c) => [c.name, ...c.values])])]).toEqual([form, how, titles.map((title, k) => [title, names.map((n, i) => [n, fit(i)[k]])])]);
      }
    }
  });
  test("stay points over an amount that was set, whatever the order", async () => {
    const amounts = [["Sample", "Conc. A (mM)", "Abs A", "Conc. B (mM)", "Abs B"], ...names.map((n, i): Cell[] => [n, ...fit(i)])];
    for (const [, found] of await everyWay(amounts)) expect(found.map((t) => [t.kind, t.xTitle, t.x.length, t.called?.includes("Aged 1")])).toEqual([["absorption", "Conc. A (mM)", 10, true], ["absorption", "Conc. B (mM)", 10, undefined]]);
  });
});

describe("ratios of two amounts", () => {
  test.each([
    ["Ratio", ["1:1", "2:1", "3:1", "4:1", "5:1"]], ["Cu:In", ["1:1", "1:2", "1:4", "1:8"]], ["Dilution", ["1:10", "1:20", "1:40", "1:50"]],
    ["DMF:H2O (v/v)", ["1:10", "1:20", "10:30", "20:40"]], ["Sample", ["90:10", "80:20", "70:30", "50:50", "20:80"]],
  ])("under %s are names of samples, and no times of a clock", async (title, names) => {
    for (const [how, found] of await everyWay([[title, "Yield (%)"], ...names.map((n, i): Cell[] => [n, 40 + 7 * i])])) {
      expect([how, found.map((t) => [t.xUnit, t.cells?.map((c) => c.name), t.warnings])]).toEqual([how, [["name", names, []]]]);
    }
  });
  test("name the points of a curve as well", async () => {
    for (const [how, found] of await everyWay([["Conc (mM)", "Abs", "Ratio"], ...["1:1", "2:1", "3:1", "4:1"].map((n, i): Cell[] => [i + 1, (i + 1) / 10, n])])) {
      expect([how, found.map((t) => [t.kind, [...t.x], t.called])]).toEqual([how, [["absorption", [1, 2, 3, 4], ["1:1", "2:1", "3:1", "4:1"]]]]);
    }
  });
  test("aren't seen in the times of a clock", async () => {
    const times = ["9:05", "9:10", "9:20", "9:50"];
    for (const title of ["Time", "Time (h:mm)", "Clock"]) for (const [, [t]] of (await everyWay([[title, "Abs"], ...times.map((n, i): Cell[] => [n, 0.9 - i / 10])])).slice(3)) expect([...t.x]).toEqual([0, 5, 15, 45]);
  });
});

describe("readings without an amount beside them", () => {
  const rows = (gap: boolean): Cell[][] => [["c / \u00b5M", ...(gap ? [null] : []), "Absorbance"], ...[0, 10, 20, 40, 60, 80, 100].map((c, i): Cell[] => [c, ...(gap ? [null] : []), [0.018, 0.148, 0.284, 0.571, 0.843, 1.136, 1.409][i]])];

  test("stop no table from being read, and are told of with their names", async () => {
    for (const gap of [false, true]) for (const named of [false, true]) {
      const under = [0.38, 0.653, 0.854].map((v, i): Cell[] => [named ? `Unknown ${"ABC"[i]}` : null, ...(gap ? [null] : []), v]);
      for (const [how, found] of await everyWay([...rows(gap), ...(named ? [[null, null]] : []), ...under])) {
        const said = named ? "0.38 (Unknown A), 0.653 (Unknown B) and 0.854 (Unknown C)" : "0.38, 0.653 and 0.854";
        expect([how, gap, named, found.map((t) => [t.kind, t.x.length]), found[0].warnings[0]]).toEqual([how, gap, named, [["absorption", 7]], expect.stringContaining(`3 readings have no concentration beside them and were left out: ${said}. `)]);
      }
    }
  });

  test("are not the settings or the mean under a spectrum", async () => {
    for (const [how, found] of await everyWay([[W, Q], ...NM.map((nm): Cell[] => [nm, bell(nm, 500)]), ["Scan rate (nm/min)", 600], ["Mean", 0.31]])) expect([how, found.map((t) => [t.x.length, t.warnings])]).toEqual([how, [[61, []]]]);
  });
});

describe("a formula that was dragged on below the readings", () => {
  const rows = (n: number, zero = 0): Cell[][] => [["Channel", "Time (s)", "Counts"], ...NM.map((_, i): Cell[] => [i + 1, Number(((i + 1) * 5e-10).toExponential(3)), Math.round(900 * Math.exp(-i / 15))]), ...Array.from({ length: n }, (): Cell[] => [null, zero, null])];

  // a hundred rows and more are cut off before anything looks at them, as a sheet can have a million
  test.each([1, 20, 300])("gives %d rows of zeros, of which nothing is told", async (n) => {
    for (const [, [t, ...more]] of await everyWay(rows(n))) expect([t.kind, t.xUnit, t.x.length, more.length, t.warnings]).toEqual(["decay", "ns", 61, 0, []]);
    for (const [, [a, b]] of await everyWay([["Wavelength (nm)", "Abs A", "Abs B"], ...NM.map((nm): Cell[] => [nm, bell(nm, 480), bell(nm, 520)]), ...Array.from({ length: n }, (): Cell[] => [null, null, 0])])) {
      expect([a, b].map((t) => [t.kind, t.x.length, t.warnings])).toEqual(Array(2).fill(["absorption", 61, []]));
    }
  });
  test("tells of other readings there, as those can be meant", async () => {
    for (const [, [, b]] of await everyWay([["Wavelength (nm)", "Abs A", "Abs B"], ...NM.map((nm): Cell[] => [nm, bell(nm, 480), bell(nm, 520)]), ...Array.from({ length: 300 }, (): Cell[] => [null, null, 5])])) {
      expect(b.warnings).toEqual(["300 readings have no X value beside them and were left out: 5, 5, 5 and 297 more."]);
    }
  });
  test.each([1, 2, 20, 300])("gives no reading at 0 nm where the wavelengths are worked out too: %d rows", async (n) => {
    for (const [how, found] of await ways([["Wavelength (nm)", "Abs A", "Abs B"], ...NM.map((nm): Cell[] => [nm, bell(nm, 480), bell(nm, 520)]), ...Array.from({ length: n }, (): Cell[] => [0, 0, 0])])) {
      expect([how, found.flatMap(sweepsApart).map(seen)]).toEqual([how, [480, 520].map((top) => ["absorption", "nm", 61, 400, 700, top])]);
      expect(found[0].warnings).toEqual([expect.stringMatching(/^Rows of nothing but zeros/)]);
    }
  });
  test("a blank at the end of a calibration stays, and so does the end of a run that comes down to zero", async () => {
    const [up, down] = [[2, 4, 6, 8, 10, 0], [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]];
    for (const x of [up, down]) for (const [how, [t]] of await everyWay([["Conc (mM)", "Abs"], ...x.map((c): Cell[] => [c, c / 10])])) expect([how, t.x.length, t.x[0], t.warnings]).toEqual([how, x.length, 0, []]);
  });
  test("leaves only the first of them to look through", () => {
    const csv = ["Channel,Time (s),Counts,,,", ...NM.map((_, i) => `${i + 1},${(i + 1) / 2},${1000 - i},,,`)].join("\n");
    expect(linesOf(`${csv}\n${",0,,,,\n".repeat(200000)}`)).toHaveLength(NM.length + 2);
    for (const row of [",5,,,,\n", "0,0,,,,\n"]) expect(linesOf(`${csv}\n${row.repeat(200)}`)).toHaveLength(NM.length + 202);
  });
});

/* What write.table of R does unless it is told otherwise: the names of the rows first, in quotes, and no title over them. */
describe("a table of R, which has no title over the names of its rows", () => {
  const table = (heads: string[], rows: Cell[][], names: Cell[], sep: string, quotes: boolean) => {
    const of = (v: Cell) => (quotes && typeof v === "string" ? `"${v}"` : String(v));
    return [heads, ...rows.map((r, i) => [names[i], ...r])].map((r) => r.map(of).join(sep)).join("\n") + "\n";
  };
  const counted = (n: number, from = 1) => Array.from({ length: n }, (_, i) => String(i + from));
  const both = [["A", 480], ["B", 520]] as const;
  const spectra = NM.map((nm): Cell[] => [nm, ...both.map(([, top]) => bell(nm, top))]);
  const kinds = [" ", "\t", ",", ";"].flatMap((sep) => [true, false].map((quotes): [string, boolean] => [sep, quotes]));
  const isRight = (found: Spectrum[]) => expect(found.map((t) => [t.name, ...seen(t), t.warnings])).toEqual(both.map(([name, top]) => [name, "other", "nm", 61, 400, 700, top, []]));

  test.each(kinds)("has its titles one column too early: %j between the cells, quotes %s", async (sep, quotes) => {
    const csv = table(["wavelength", "A", "B"], spectra, counted(61), sep, quotes);
    const found = await text(csv, "a.txt");
    isRight(found);
    isRight(all(readPasted(csv)));
    const leaves = (await leavesOf(new TextEncoder().encode(csv), "a.txt"))!;
    isRight(readBy(leaves, startWith(leaves, found.map((r) => r.at!)), "a.txt"));
    const [times] = await text(table(["time", "abs"], spectra.map(([, y], i) => [30 * i, y]), counted(61), sep, quotes));
    expect([times.xTitle, times.kind, times.x[60], times.y[16]]).toEqual(["time", "absorption", 1800, bell(480, 480)]);
    const amounts = await text(table(["conc", "abs"], [0, 1, 2, 5, 10, 20].map((c) => [c, c / 40]), counted(6), sep, quotes));
    expect(amounts.map((t) => [t.xTitle, [...t.x], [...t.y]])).toEqual([["conc", [0, 1, 2, 5, 10, 20], [0, 0.025, 0.05, 0.125, 0.25, 0.5]]]);
    // the rows that are left of a longer table keep their numbers
    isRight(await text(table(["wavelength", "A", "B"], spectra, counted(61, 21), sep, quotes), "a.txt"));
  });
  test("can come in a sheet", async () => {
    const rows = [["wavelength", "A", "B"], ...spectra.map((r, i): Cell[] => [i + 1, ...r])];
    for (const [, found] of await ways(rows)) isRight(found);
  });
  test("can have names of samples down its side", async () => {
    for (const [sep, quotes] of kinds.slice(2)) {
      const found = await text(table(["qy", "lifetime"], [[41, 12.1], [52, 14.8], [61, 17.2]], ["dots A", "dots B", "dots C"], sep, quotes));
      expect(found.map((t) => [t.name, t.cells?.map((c) => [c.name, ...c.values])])).toEqual([["qy", [["dots A", 41], ["dots B", 52], ["dots C", 61]]], ["lifetime", [["dots A", 12.1], ["dots B", 14.8], ["dots C", 17.2]]]]);
    }
  });

  test.each([["R", 1, 1], ["Python", 0, 2]])("can be printed by %s, and copied from there", async (_, first, gap) => {
    const print = (heads: string[], rows: number[][]) => {
      const cells = [["", ...heads], ...rows.map((r, i) => [String(i + first), ...r.map(String)])];
      const wide = cells[0].map((__, c) => Math.max(...cells.map((r) => r[c].length)));
      return cells.map((r) => r.map((s, c) => (c ? s.padStart(wide[c] + gap) : s.padEnd(wide[c]))).join("")).join("\n");
    };
    const rows = NM.map((nm) => [nm, bell(nm, 480), bell(nm, 520)]);
    isRight(all(readPasted(print(["wavelength", "A", "B"], rows))));
    const found = all(readPasted(print(["Wavelength (nm)", "Abs"], rows.map((r) => r.slice(0, 2)))));
    if (gap > 1) expect(found.map(seen)).toEqual([["absorption", "nm", 61, 400, 700, 480]]);
    const [times, ...none] = all(readPasted(print(["time", "abs"], [0, 1, 2, 5, 10, 20].map((v) => [v, 1 - v / 40]))));
    expect([times.xTitle, [...times.x], none]).toEqual(["time", [0, 1, 2, 5, 10, 20], []]);
  });

  const falling = NM.map((_, i) => Math.round(2000 * Math.exp(-i / 15)));
  test.each<[string, string, (i: number) => (number | string)[], number, number]>([
    ["marks at the ends of the rows", "Wavelength (nm),Abs", (i) => [NM[i], bell(NM[i], 480), ""], 1, 400],
    ["such marks after times that count", "time,abs", (i) => [i + 1, 1 + i / 100, ""], 1, 1],
    ["times that count, beside a column without a title", "Time (s),Counts", (i) => [i + 1, falling[i], bell(NM[i], 480)], 2, 1],
    ["the same where the counts are even", "Time (s),Counts", (i) => [i + 1, 100 + 20 * i, bell(NM[i], 480)], 2, 1],
    ["the same with a title without its unit", "time,counts", (i) => [i + 1, falling[i], bell(NM[i], 480)], 2, 1],
    ["channels", "Channel,Counts", (i) => [i + 1, 100 + 20 * i, bell(NM[i], 480)], 2, 1],
  ])("isn't seen in %s", async (_, heads, row, curves, from) => {
    const lines = NM.map((__, i) => row(i));
    const found = [await text([heads, ...lines.map((r) => r.join(","))].join("\n")), all(await openFile(xlsx([heads.split(","), ...lines.map((r) => r.map((v): Cell => (v === "" ? null : v)))]), "a.xlsx", engine))];
    for (const traces of found) expect(traces.map((t) => t.x[0])).toEqual(Array(curves).fill(from));
  });
  test("isn't seen where names have a title", async () => {
    const [first] = await text('"Sample","Abs"\n"dots A",0.1,0.02\n"dots B",0.2,0.02\n"dots C",0.3,0.03\n');
    expect([first.name, first.cells?.map((c) => c.values)]).toEqual(["Abs", [[0.1], [0.2], [0.3]]]);
  });
});

describe("two samples side by side, each with amounts of its own", () => {
  const [amounts, signal] = [[1, 2, 4, 8, 16, 32], [0.05, 0.11, 0.2, 0.41, 0.79, 1.62]];
  const mixed = [3, 0, 5, 1, 4, 2];
  /** The amounts of the second sample are half of those of the first. */
  const table = (heads: string[], gap: boolean, first: boolean, second: boolean) => {
    const at = (i: number, no: boolean) => (no ? mixed[i] : i);
    const row = (a: Cell, b: Cell, c: Cell, d: Cell): Cell[] => (gap ? [a, b, null, c, d] : [a, b, c, d]);
    return [row(heads[0], heads[1], heads[2], heads[3]), ...amounts.map((_, i) => row(amounts[at(i, first)], signal[at(i, first)], amounts[at(i, second)] / 2, signal[at(i, second)] / 4))];
  };
  const both = [[amounts, signal], [amounts.map((v) => v / 2), signal.map((v) => v / 4)]];
  const shown = (found: Spectrum[]) => found.map((t) => [[...t.x], [...t.y]]);

  test.each([
    ["c (mM)", "Absorbance", "c (mM)", "Absorbance"], ["c1 (mM)", "A1", "c2 (mM)", "A2"], ["Conc. dye (uM)", "Abs dye", "Conc. dots (uM)", "Abs dots"],
    ["[dye] / uM", "Signal dye", "[dots] / uM", "Signal dots"], ["Dose A (mM)", "A", "Dose B (mM)", "B"], ["Temperature 1 (\u00b0C)", "Ratio 1", "Temperature 2 (\u00b0C)", "Ratio 2"],
    ["Conc. A (mM)", "Abs A", "Conc. B (uM)", "Abs B"], ["Concentration (mM)", "Absorbance", "Concentration (uM)", "Absorbance"], ["Time (s)", "Signal 1", "Time (min)", "Signal 2"],
  ])("are read apart, in any order: %s, %s, %s, %s", async (...heads) => {
    for (const gap of [false, true]) for (const [first, second] of [[false, false], [true, false], [false, true], [true, true]]) {
      for (const [how, found] of await everyWay(table(heads, gap, first, second))) expect([how, gap, first, second, ...shown(found)]).toEqual([how, gap, first, second, ...both]);
    }
  });

  test("are no more than one where a result has the unit of the amounts", async () => {
    for (const heads of [["Added (uM)", "Abs", "Found (uM)", "Recovery (%)"], ["c0 (mM)", "c product (mM)", "c byproduct (mM)", "Yield (%)"], ["[S] (mM)", "v0 (uM/s)", "[P] (mM)", "Yield (%)"], ["Conc (uM)", "Abs run 1", "Concentration (mg/mL)", "Abs run 2"]]) {
      const rows = amounts.map((c, i): Cell[] => [c, signal[i], c * 0.97, 97 + (i % 3)]);
      for (const [how, found] of await everyWay([heads, ...rows])) expect([how, ...found.map((t) => [...t.x])]).toEqual([how, amounts, amounts, amounts]);
    }
  });
});

describe("a table whose rows are in no order", () => {
  const measured = [612, 540, 580, 655, 530, 601, 570], predicted = [605, 548, 577, 660, 536, 590, 575];
  const names = ["A", "B", "C", "D", "E", "F", "G"].map((s) => `Sample ${s}`);
  const heads = ["Measured (nm)", "Predicted (nm)"];
  const order = measured.map((_, i) => i).sort((a, b) => measured[a] - measured[b]);
  const seenAs = (t: Spectrum) => [t.kind, t.xUnit, t.samples, t.xTitle, t.yTitle, [...t.x], [...t.y], t.called];
  const right = (called?: string[]) => ["other", "other", true, ...heads, order.map((i) => measured[i]), order.map((i) => predicted[i]), called];

  test("is drawn as points: what was measured against what was predicted", async () => {
    for (const rows of [measured.map((_, i) => i), order]) {
      for (const [how, found] of await everyWay([heads, ...rows.map((i): Cell[] => [measured[i], predicted[i]])])) expect([how, ...found.map(seenAs)]).toEqual([how, right()]);
      for (const [how, found] of await everyWay([["Sample", ...heads], ...rows.map((i): Cell[] => [names[i], measured[i], predicted[i]])])) {
        // the names can also be wanted below bars, so both are there to choose from
        expect([how, found.filter((t) => t.xUnit === "name").length, ...found.filter((t) => t.xUnit !== "name").map(seenAs)]).toEqual([how, 2, right(order.map((i) => names[i]))]);
      }
    }
  });

  test("keeps the first of its columns as the amounts of a calibration, and takes no column for them that says nothing", async () => {
    const c = [50, 0, 20, 100, 10, 60, 40], a = [0.71, 0.018, 0.284, 1.409, 0.148, 0.843, 0.571];
    const rising = c.map((_, i) => i).sort((p, q) => c[p] - c[q]);
    for (const [how, found] of await everyWay([["Concentration (uM)", "Absorbance"], ...c.map((v, i): Cell[] => [v, a[i]])])) {
      expect([how, ...found.map((t) => [t.kind, t.xUnit, [...t.x], [...t.y]])]).toEqual([how, ["absorption", "other", rising.map((i) => c[i]), rising.map((i) => a[i])]]);
    }
    const same = xlsx([["Version", "Peak (nm)", "FWHM (nm)"], ...measured.map((v, i): Cell[] => [8.02, v, predicted[i] - 500])]);
    expect(all(await openFile(same, "a.xlsx", engine)).map((t) => t.xTitle)).toEqual(["Peak (nm)"]);
  });

  test("is still a spectrum over wavelengths and a list of peaks over angles", async () => {
    const list = [[28.4, 100], [47.3, 55], [56.1, 30], [69.1, 6], [76.4, 11]];
    for (const [how, found] of await everyWay([["2theta", "Intensity"], ...list])) expect([how, ...found.map((t) => [t.xUnit, t.samples])]).toEqual([how, ["2theta", undefined]]);
    const nm = [500, 420, 610, 455, 580, 530];
    for (const [how, found] of await everyWay([[W, Q], ...nm.map((v): Cell[] => [v, bell(v, 500)])])) expect([how, ...found.map((t) => [t.xUnit, t.samples, [...t.x]])]).toEqual([how, ["nm", undefined, [...nm].sort((p, q) => p - q)]]);
  });
});

describe("titles in several rows", () => {
  const two = NM.map((nm): Cell[] => [nm, bell(nm, 520)]);
  const three = NM.map((nm): Cell[] => [nm, bell(nm, 520), bell(nm, 600)]);
  const minutes = [0, 5, 10, 20, 40, 60, 90];
  const few = minutes.map((v, i): Cell[] => [v, 10 * i + (i % 2)]);
  const more = minutes.map((v, i): Cell[] => [v, 10 * i + (i % 2), 8 * i + 1]);
  const [WAVE, NAMES, HEADS]: Cell[][] = [["Wavelength", Q, Q], [null, "Dots", "Dye"], [W, Q, Q]];
  const UNITS: Cell[] = ["nm", "a.u.", "a.u."];
  const says = (t: Spectrum) => [t.kind, t.xUnit, !t.xUnitGuessed, t.xTitle, t.yTitle];

  test.each<[string, Cell[][]]>([
    ["units under the words", [["Wavelength", Q], ["nm", "a.u."], ...two]],
    ["units in brackets", [["Wavelength", Q], ["(nm)", "[a.u.]"], ...two]],
    ["a line under the titles", [[W, Q], ["--------", "--------"], ...two]],
  ])("%s", async (_, rows) => {
    for (const [how, found] of await ways(rows)) expect([how, ...found.map(says)]).toEqual([how, ["absorption", "nm", true, undefined, undefined]]);
  });

  test.each<[string, Cell[][]]>([
    ["over the titles", [NAMES, HEADS, ...three]],
    ["under the titles", [HEADS, NAMES, ...three]],
    ["over the words and their units", [NAMES, WAVE, UNITS, ...three]],
    ["under the words and their units, as from Origin", [WAVE, UNITS, NAMES, ...three]],
    ["between the words and the units", [[null, Q, null], [null, "Dots", "Dye"], UNITS, ...three]],
    ["under a title that stands over both", [[W, Q, null], NAMES, ...three]],
    ["under a title over the whole table", [["Absorbance (a.u.)"], [W, "Dots", "Dye"], ...three]],
    ["in the row with the wavelengths, over the title", [[W, "Dots", "Dye"], [null, Q, Q], ...three]],
  ])("names of samples stand %s", async (_, rows) => {
    for (const [how, found] of await ways(rows)) {
      expect([how, ...found.map((t) => [t.name, ...says(t)])]).toEqual([how, ["Dots", "absorption", "nm", true, undefined, undefined], ["Dye", "absorption", "nm", true, undefined, undefined]]);
    }
  });

  test("a result keeps its words and its unit", async () => {
    for (const [how, [t]] of await ways([["Time", "Yield"], ["min", "%"], ...few])) expect([how, ...says(t)]).toEqual([how, "other", "other", true, "Time (min)", "Yield (%)"]);
    for (const [how, [t]] of await ways([["Time", "Current"], ["s", "A"], ...few])) expect([how, t.kind, t.xTitle, t.yTitle]).toEqual([how, "other", "Time (s)", "Current (A)"]);
  });

  test("samples called A and B are no absorbance", async () => {
    for (const [how, found] of await ways([["Time", "Yield", "Yield"], ["min", "%", "%"], [null, "A", "B"], ...more])) {
      expect([how, ...found.map((t) => [t.name, t.kind, t.xTitle, t.yTitle])]).toEqual([how, ["A", "other", "Time (min)", "Yield (%)"], ["B", "other", "Time (min)", "Yield (%)"]]);
    }
    for (const [how, found] of await ways([[W, "A", "B"], ...three])) expect([how, ...found.map((t) => [t.name, t.kind])]).toEqual([how, ["A", "other"], ["B", "other"]]);
    // one of them alone is, and so it is beside a reflectance
    for (const [how, [t]] of await ways([[W, "A", "R"], ...three])) expect([how, t.kind]).toEqual([how, "absorption"]);
  });

  test("a voltammogram is known by the word and its unit", async () => {
    const round = Array.from({ length: 81 }, (_, i): Cell[] => [Number((i <= 40 ? i * 0.02 : 1.6 - i * 0.02).toFixed(2)), Number(Math.sin(i / 9).toFixed(4))]);
    for (const [how, [t]] of await ways([["Potential", "Current"], ["V", "mA"], ...round])) expect([how, t.kind, t.xUnit, t.yUnit, t.sweeps?.length]).toEqual([how, "cv", "V", "A", 2]);
  });

  test("a mean and its error stand under the name of the result", async () => {
    const both = minutes.map((v, i): Cell[] => [v, 10 * i + (i % 2), 1 + (i % 2), 100 - 9 * i, 2 + (i % 3)]);
    for (const [how, found] of await ways([["Time (min)", "Yield (%)", null, "Conversion (%)", null], [null, "Mean", "SD", "Mean", "SD"], ...both])) {
      expect([how, ...found.map((t) => [t.yTitle, t.xTitle, t.given, t.errors?.[1]])]).toEqual([how, ["Yield (%)", "Time (min)", "sd", 2], ["Conversion (%)", "Time (min)", "sd", 3]]);
    }
  });

  test("one title over three repeats counts for all of them", async () => {
    const four = NM.map((nm): Cell[] => [nm, bell(nm, 520), bell(nm, 521), bell(nm, 522)]);
    for (const [how, found] of await ways([[W, "Transmittance (%)", null, null], ...four])) {
      expect([how, new Set(found.map((t) => t.name)).size, ...found.map((t) => [t.kind, t.yUnit])]).toEqual([how, 3, ["transmittance", "%"], ["transmittance", "%"], ["transmittance", "%"]]);
    }
    // an empty column ends it, and so does a name that says nothing about the readings
    for (const [how, found] of await ways([[W, Q, null, null, null], ...four.map((r): Cell[] => [r[0], r[1], r[2], null, r[3]])])) expect([how, ...found.map((t) => t.kind)]).toEqual([how, "absorption", "absorption", "other"]);
  });

  test("settings over a table are neither titles nor names", async () => {
    for (const [how, found] of await everyWay([["Slit (nm)", "5.0"], ["Sample name", "Dots"], ...two])) expect([how, found.length, found[0].kind]).toEqual([how, 1, "other"]);
    const [t] = await text([["Integration time", "100", "ms"], ["Wavelength", "Intensity"], ["nm", "counts"], ...two].map((r) => r.join(",")).join("\n"));
    expect([t.name, t.kind, t.xUnit]).toEqual(["a", "emission", "nm"]);
  });

  test("two samples side by side keep the names over or under their titles", async () => {
    const pairs = NM.map((nm): Cell[] => [nm, bell(nm, 520), nm + 100, bell(nm, 600)]);
    const [names, words, units]: Cell[][] = [[null, "Dots", null, "Dye"], ["Wavelength", Q, "Wavelength", Q], ["nm", "a.u.", "nm", "a.u."]];
    for (const rows of [[names, words, units], [words, units, names]]) {
      for (const [how, found] of await ways([...rows, ...pairs])) expect([how, ...found.map((t) => [t.name, t.kind, t.x[0]])]).toEqual([how, ["Dots", "absorption", 400], ["Dye", "absorption", 500]]);
    }
    for (const [how, found] of await ways([[W, "CdSe", W, "InP"], ...pairs])) expect([how, ...found.map((t) => t.name)]).toEqual([how, "CdSe", "InP"]);
  });

  test("a few results typed in beside a spectrum are no curve of it", async () => {
    const results: Cell[][] = [[1, 45], [2, 50], [3, 48], [4, 52]];
    const rows: Cell[][] = [[W, Q, null, "Sample", "QY (%)"], ...two.map((r, i): Cell[] => [...r, null, ...(results[i] ?? [null, null])])];
    for (const [how, found] of await everyWay(rows)) expect([how, ...found.map((t) => t.kind)]).toEqual([how, "absorption"]);
    const [t] = await text(rows.map((r) => r.map((c) => c ?? "").join(",")).join("\n"));
    expect(t.warnings).toEqual(["Another table beside the readings was not read. It has 4 rows and begins in column 4."]);
  });
});

/* Laid out after the header that the manual of the F900 prints. No real export was at hand. */
describe("the properties that programs of Edinburgh Instruments write over the readings", () => {
  const scan = (from: number, to: number, at: number) => Array.from({ length: to - from + 1 }, (_, i): Cell[] => [from + i, Math.round(4000 * bell(from + i, at))]);
  const times = Array.from({ length: 300 }, (_, i): Cell[] => [i / 2, i < 10 ? 3 : Math.round(4000 * Math.exp((10 - i) / 40)) + 3]);
  const head = (label: Cell, type: string, unit: string, fixed: string, axis: string, more: Cell[][] = []): Cell[][] => [["Labels", label], ["Type", type], ["Comment", null], [`start(${unit})`, "0.00"], [`stop(${unit})`, "9.00"], [`step(${unit})`, "1.00"], ["fixed/offset(nm)", fixed], ["Xaxis", axis], ["Yaxis", "Counts"], ...more];

  test("name a spectrum, and say what was scanned and where the other half of the instrument stood", async () => {
    const manual: Cell[][] = [...head("Dye Emission", "Emission Scan", "nm", "357.00", "Wavelength"), ...scan(365, 500, 400)];
    for (const [how, [t, ...more]] of await ways(manual)) expect([how, more.length, t.name, t.kind, t.fixed, t.xUnit, t.xUnitGuessed ?? false, t.x[0], t.y.length]).toEqual([how, 0, "Dye Emission", "emission", 357, "nm", false, 365, 136]);
    const [spaces] = await text(manual.map((r) => r.join(" ")).join("\n"));
    expect([spaces.name, spaces.kind, spaces.fixed]).toEqual(["Dye Emission", "emission", 357]);
    for (const [how, [t]] of await ways([...head("QD1", "Excitation Scan", "nm", "520.00", "Wavelength"), ...scan(300, 500, 400)])) expect([how, t.name, t.kind, t.fixed]).toEqual([how, "QD1", "excitation", 520]);
    // up-conversion is excited at a longer wavelength than it gives off
    for (const [how, [t]] of await ways([...head("NaYF4", "Emission Scan", "nm", "980.00", "Wavelength"), ...scan(400, 700, 540)])) expect([how, t.kind, t.fixed]).toEqual([how, "emission", 980]);
    for (const [how, [t]] of await ways([...head("oil", "Synchronous Scan", "nm", "20.00", "Wavelength"), ...scan(250, 500, 380)])) expect([how, t.kind, t.fixed, t.yTitle]).toEqual([how, "other", undefined, "Signal (both wavelengths scanned together)"]);
  });

  test("name a decay with its time in ns, and the light pulse beside it", async () => {
    for (const [how, [t]] of await ways([...head("CdSe, 8 min", "Decay", "ns", "581.00", "Time"), ...times].map((r) => (r[1] === "CdSe, 8 min" ? ["Labels", "CdSe 8 min"] : r)))) expect([how, t.name, t.kind, t.xUnit, t.x[299]]).toEqual([how, "CdSe 8 min", "decay", "ns", 149.5]);
    expect((await text([...head("CdSe, 8 min", "Decay", "us", "581.00", "Time"), ...times].map((r) => r.join(",")).join("\n"))).map((t) => [t.name, t.kind, t.x[299]])).toEqual([["CdSe, 8 min", "decay", 149500]]);
    const both = head("QD1", "Decay", "ns", "581.00", "Time").map((r): Cell[] => [r[0], r[1], r[0] === "Labels" ? "IRF" : r[1]]);
    for (const [how, found] of await ways([...both, ...times.map((r, i): Cell[] => [...r, i === 10 ? 900 : 0])])) expect([how, ...found.map((t) => [t.name, t.kind])]).toEqual([how, ["QD1", "decay"], ["IRF", "irf"]]);
  });

  test("can have more rows below them, a unit behind the axis, and a mark at the end of each line", async () => {
    const rows: Cell[][] = [...head("QD1", "Decay", "ns", "581.00", "Time").map((r): Cell[] => [String(r[0]).replace(/\(.*/, ""), r[0] === "Xaxis" ? "Time(ns)" : r[1], null]), ["Scan No.", "1", null], ["Source", "EPL-405", null], [null, null, null], ...times.map((r): Cell[] => [...r, null])];
    for (const [how, found] of await ways(rows)) expect([how, ...found.map((t) => [t.name, t.kind, t.xUnit])]).toEqual([how, ["QD1", "decay", "ns"]]);
  });
});

test("the baselines that a Cary spectrometer saves beside the samples stay in the list, but aren't plotted", async () => {
  const pairs = (names: string[]) => [names.flatMap((n) => [n, ""]).join(","), names.map((n) => `${W},${/%T/.test(n) ? "%T" : "Abs"}`).join(","), ...NM.map((nm) => names.map((n, i) => `${nm},${/%T/.test(n) ? 100 + nm / 1e4 : bell(nm, 450 + 20 * i)}`).join(","))];
  const cary = ["", "Dots 1", "Collection Time: 05/01/2026 10:00:00", "Instrument                   Cary 60", "Scan Software Version: 5.0.0.999"];
  const shown = async (names: string[], more: string[] = []) => (await text([...pairs(names), ...more].join("\r\n"))).map((t) => [t.name, t.kind, t.hidden ?? false]);
  expect(await shown(["Baseline 100%T", "Dots 1", "Dots 2"])).toEqual([["Baseline 100%T", "transmittance", true], ["Dots 1", "absorption", false], ["Dots 2", "absorption", false]]);
  expect(await shown(["Baseline", "Dots 1"], cary)).toEqual([["Baseline", "absorption", true], ["Dots 1", "absorption", false]]);
  // one that is all there is can be looked at, and so can what somebody calls so in a table of their own
  expect(await shown(["Baseline 100%T"])).toEqual([["Baseline 100%T", "transmittance", false]]);
  expect(await shown(["Baseline", "Dots 1"])).toEqual([["Baseline", "absorption", false], ["Dots 1", "absorption", false]]);
});

describe("spectra one below the other, under titles that stand there once", () => {
  const scan = (at: number, from = 0, to = 61): Cell[][] => NM.slice(from, to).map((nm): Cell[] => [nm, bell(nm, at)]);
  const TITLES: Cell[] = [W, Q];
  /** What the page lists: each trace with its name, kind, number of readings and top. */
  const listed = (found: Spectrum[]) => found.flatMap(sweepsApart).map((t) => [t.name.replace(/^(a|My data|Pasted|Sheet)\b/, "file"), t.kind, t.xUnit, t.x.length, seen(t)[5]]);
  const each = async (rows: Cell[][], ...expected: unknown[]) => {
    for (const [how, found] of await ways(rows)) expect([how, ...listed(found)]).toEqual([how, ...expected]);
  };
  const [A, B] = [["Dots A", "absorption", "nm", 61, 480], ["Dots B", "absorption", "nm", 61, 560]];

  test("are told apart by the names over them, in either column", async () => {
    await each([TITLES, ["Dots A", null], ...scan(480), ["Dots B", null], ...scan(560)], A, B);
    await each([TITLES, [null, "Dots A"], ...scan(480), [null, "Dots B"], ...scan(560)], A, B);
    await each([TITLES, ["Dots A", null], ...scan(480), [null, null], ["Dots B", null], ...scan(560)], A, B);
    const short = [0, 1, 2, 5, 10, 20, 50, 100].map((c): Cell[] => [c, 0.01 * c]);
    await each([["Concentration (uM)", Q], ["dye 1", null], ...short, ["dye 2", null], ...short], ["dye 1", "absorption", "other", 8, 100], ["dye 2", "absorption", "other", 8, 100]);
  });

  test("keep both of their readings", async () => {
    const both = (at: number) => NM.map((nm): Cell[] => [nm, bell(nm, at), bell(nm, at + 40)]);
    for (const [how, found] of await ways([[W, Q, "Emission"], ["Dots A", null, null], ...both(480), ["Dots B", null, null], ...both(560)])) {
      expect([how, ...found.map((t) => [t.name.slice(0, 6), t.kind, seen(t)[5]])]).toEqual([how, ["Dots A", "absorption", 480], ["Dots A", "emission", 520], ["Dots B", "absorption", 560], ["Dots B", "emission", 600]]);
      expect(new Set(found.map((t) => t.name)).size).toBe(4);
    }
  });

  test("are two without names as well, whatever number of empty rows stands between them", async () => {
    const two = [["file (scan 1)", "absorption", "nm", 61, 480], ["file (scan 2)", "absorption", "nm", 61, 560]];
    await each([TITLES, ...scan(480), ...scan(560)], ...two);
    await each([TITLES, ...scan(480), [null, null], ...scan(560)], ...two);
    await each([TITLES, ...scan(480), [null, null], [null, null], [null, null], ...scan(560)], ["file 1", ...two[0].slice(1)], ["file 2", ...two[1].slice(1)]);
  });

  test("chromatograms too, which were drawn as one curve that jumps between them", async () => {
    const run = (at: number) => Array.from({ length: 101 }, (_, i): Cell[] => [i / 10, Math.round(1000 * Math.exp(-(((i / 10 - at) / 0.3) ** 2)))]);
    await each([["Time (min)", "Signal (mAU)"], ...run(3), ...run(5)], ["file (scan 1)", "chrom", "min", 101, 3], ["file (scan 2)", "chrom", "min", 101, 5]);
  });

  test("a remark in the first column ends no spectrum that goes on behind it", async () => {
    for (const [how, [t, ...more]] of await everyWay([TITLES, ...scan(480, 0, 30), ["lamp changed", null], ...scan(480, 30)])) {
      expect([how, more.length, t.x.length, t.warnings.length]).toEqual([how, 0, 61, 1]);
      expect(t.warnings[0]).toMatch(/^A line between the readings was left out: .lamp changed/);
    }
  });

  test("another table under a spectrum is none of them", async () => {
    const [t, ...more] = await text([TITLES, ...scan(480), ["Peaks", null], ...[3, 9, 1, 7, 2, 8, 4, 6, 5].map((v, i): Cell[] => [i + 1, v])].map((r) => r.join(",")).join("\n"));
    expect([more.length, t.x.length, t.warnings]).toEqual([0, 61, ["Another table in this file was not read. It has 9 rows and begins in line 64."]]);
  });

  test("readings of unknown samples are told of, also with a line of their own over them", async () => {
    const amounts = [0, 1, 2, 5, 10, 20, 50, 100];
    for (const [how, [t]] of await everyWay([["Concentration (uM)", Q], ...amounts.map((c): Cell[] => [c, 0.01 * c]), ["Unknowns", null], [null, 0.33], [null, 0.44]])) expect([how, t.x.length, t.warnings[0]?.split(". ")[0]]).toEqual([how, 8, "2 readings have no concentration beside them and were left out: 0.33 and 0.44"]);
  });
});

describe("a first column that only counts the rows", () => {
  const count = (rows: Cell[][], from = 1): Cell[][] => rows.map((r, i) => [i + from, ...r]);
  const spectrum = NM.map((nm): Cell[] => [nm, bell(nm, 520)]);
  const amounts = [0, 1, 2, 5, 10, 20, 50, 100].map((c): Cell[] => [c, 0.01 * c]);
  const each = async (rows: Cell[][], ...expected: unknown[]) => {
    for (const [how, found] of await ways(rows)) expect([how, ...found.map(seen)]).toEqual([how, ...expected]);
  };

  test.each([["No.", 1], ["Index", 0], ["Data point", 1], ["Unnamed: 0", 0], [null, 0], [null, 101]] as const)("called %s and beginning with %d is no horizontal axis", async (title, from) => {
    await each([[title, W, Q], ...count(spectrum, from)], ["absorption", "nm", 61, 400, 700, 520]);
    await each([[title, "Wavelength", Q], [null, "nm", "a.u."], ...count(spectrum, from)], ["absorption", "nm", 61, 400, 700, 520]);
  });

  test("can number the samples of a calibration, also those that are unknown", async () => {
    for (const [how, [t, ...more]] of await everyWay([["Sample", "Concentration (uM)", Q], ...count(amounts), [9, null, 0.33], [10, null, 0.44]])) {
      expect([how, more.length, ...seen(t), t.xTitle, t.warnings[0]?.split(". ")[0]]).toEqual([how, 0, "absorption", "other", 8, 0, 100, 100, "Concentration (uM)", "2 readings have no concentration beside them and were left out: 0.33 and 0.44"]);
    }
  });

  test("can be written before each of two samples", async () => {
    await each([["No.", W, "dots A", "No.", W, "dots B"], ...NM.map((nm, i): Cell[] => [i + 1, nm, bell(nm, 480), i + 1, nm + 50, bell(nm, 560)])], ["other", "nm", 61, 400, 700, 480], ["other", "nm", 61, 450, 750, 610]);
  });

  test("is one of positions where the titles say so, or where the next is a reading", async () => {
    const at = (nm: number): Cell[] => [bell(nm, 420), bell(nm, 440)];
    const steps = Array.from({ length: 61 }, (_, i) => 400 + i);
    const stays = [["other", "nm", 61, 400, 460, 420], ["other", "nm", 61, 400, 460, 440]];
    await each([[null, "Time 0 s", "Time 10 s"], ...steps.map((nm) => [nm, ...at(nm)])], ...stays);
    await each([[null, "pH 7", "PBS"], ...steps.map((nm) => [nm, ...at(nm)])], ...stays);
    await each([["Time (s)", "Temperature (C)", "Signal"], ...count(steps.map((nm): Cell[] => [nm / 10, bell(nm, 420)]))], ["other", "other", 61, 1, 61, 61], ["other", "other", 61, 1, 61, 21]);
  });
});

test("a reading with no wavelength beside it is told of, and mixes nothing up", async () => {
  for (const [how, found] of await everyWay([[W, "dots A", "dots B"], ...NM.map((nm): Cell[] => [nm === 520 ? null : nm, bell(nm, 480), bell(nm, 560)])])) {
    expect([how, ...found.map((t) => [t.name, ...seen(t).slice(1), ...t.warnings])]).toEqual([how, ...[["dots A", 480], ["dots B", 560]].map(([name, top]) => [name, "nm", 60, 400, 700, top, "One reading has no X value beside it and was left out: 0.189."])]);
  }
});

describe("a table that lies on its side", () => {
  const tops = [460, 500, 540];
  const rows = (name = (k: number): Cell[] => [`QD ${k}`]): Cell[][] => tops.map((at, k) => [...name(k + 1), ...NM.map((nm) => bell(nm, at))]);
  const found = (names: string[], kind = "other") => names.map((name, k) => [name, kind, "nm", 61, 400, 700, tops[k]]);
  const each = async (table: Cell[][], ...expected: unknown[]) => {
    for (const [how, all] of await ways(table)) expect([how, ...all.map((t) => [t.name.replace(/^(a|My data|Pasted|Sheet)\b/, "file"), ...seen(t)])]).toEqual([how, ...expected]);
  };

  test.each([["Sample"], [W], [null], ["Wavel."]])("with %s in its corner is read by its rows, and that is told", async (corner) => {
    await each([[corner, ...NM], ...rows()], ...found(["QD 1", "QD 2", "QD 3"]));
    for (const [how, all] of await everyWay([[corner, ...NM], ...rows()])) expect([how, ...all.map((t) => t.warnings.join())]).toEqual([how, ...tops.map(() => "The X values stand across the top of this table and each sample has a row of its own, so it was read by its rows.")]);
  });

  test("is one also where each number has its unit, and where the rows have a number or several names", async () => {
    await each([["Sample", ...NM.map((nm) => `${nm} nm`)], ...rows()], ...found(["QD 1", "QD 2", "QD 3"]));
    await each([["Sample", ...NM.map((nm) => `X${nm}`)], ...rows()], ...found(["QD 1", "QD 2", "QD 3"]));
    await each([["Sample", ...NM], ...rows((k) => [k])], ...found(["Sample 1", "Sample 2", "Sample 3"]));
    await each([["Well", "Content", ...NM], ...rows((k) => [`A${k}`, "Dots"])], ...found(["A1, Dots", "A2, Dots", "A3, Dots"]));
  });

  test("takes what was measured from its corner, from the line over it or from its names", async () => {
    await each([["Absorbance", ...NM], ...rows()], ...found(["QD 1", "QD 2", "QD 3"], "absorption"));
    await each([["Absorbance"], [W, ...NM], ...rows()], ...found(["QD 1", "QD 2", "QD 3"], "absorption"));
    await each([[W, ...NM], ["Absorbance", ...NM.map((nm) => bell(nm, 520))]], ["file", "absorption", "nm", 61, 400, 700, 520]);
  });

  test("can stand over another one, and each is a sheet of its own in the window", async () => {
    const two = [["Absorbance"], [W, ...NM], ...rows(), [null], ["Emission"], [W, ...NM], ...rows()];
    const [abs, em] = [found(["QD 1", "QD 2", "QD 3"], "absorption"), found(["QD 1", "QD 2", "QD 3"], "emission")];
    for (const [how, all] of await everyWay(two)) expect([how, ...all.map((t) => [t.name, ...seen(t)])]).toEqual([how, ...abs, ...em]);
    const leaves = (await leavesOf(xlsx(two), "a.xlsx"))!;
    expect(leaves.map((l) => l.title)).toEqual(["My data", "My data, turned round from row 2", "My data, turned round from row 8"]);
    const lower = all(await openFile(xlsx(two), "a.xlsx", engine)).slice(3);
    expect(readBy(leaves, startWith(leaves, lower.map((t) => t.at!)), "a.xlsx").map((t) => [t.name, ...seen(t)])).toEqual(em);
  });

  test("can be a calibration or a few results", async () => {
    const amounts = [0, 1, 2, 5, 10, 20, 50];
    await each([["Concentration (uM)", ...amounts], ["Absorbance", ...amounts.map((c) => 0.01 * c)]], ["file", "absorption", "other", 7, 0, 50, 50]);
    await each([["Time (min)", 0, 5, 10, 20], ["Cat A", 0, 12, 25, 41], ["Cat B", 0, 22, 45, 61]], ["Cat A", "other", "other", 4, 0, 20, 20], ["Cat B", "other", "other", 4, 0, 20, 20]);
  });

  test("is none where the numbers across the top count repeats, and where names stand over them", async () => {
    const bars = async (table: Cell[][]) => {
      for (const [how, all] of await everyWay(table)) expect([how, ...all.map((t) => t.xUnit)]).toEqual([how, ...all.map(() => "name")]);
    };
    await bars([["Sample", ...NM.map((_, i) => i + 1)], ...rows()]);
    await bars([["Property", "QD 1", "QD 2", "QD 3"], ["Temperature (C)", 25, 40, 60], ["PLQY (%)", 41, 44, 52]]);
  });
});

describe("a column with few readings", () => {
  const [amounts, abs] = [[1, 2, 5, 10, 20], [0.021, 0.043, 0.104, 0.21, 0.41]];
  const [X, times] = ["Concentration (uM)", Array.from({ length: 20 }, (_, i) => 5 * i)];
  const at = (rows: number[], i: number): Cell => (rows.includes(i) ? 100 + i * i : null);
  const each = async (table: Cell[][], ...expected: unknown[]) => {
    for (const [how, found] of await ways(table)) expect([how, ...found.map((t) => [t.kind, t.x.length, t.x[0], t.x[t.x.length - 1]])]).toEqual([how, ...expected]);
  };
  /** What is told of the first curve, and the names of all. */
  const told = async (table: Cell[][], names: (string | RegExp)[], ...said: string[]) => {
    for (const [how, found] of await everyWay(table)) expect([how, ...found.map((t) => t.name), ...found[0].warnings]).toEqual([how, ...names.map((n) => (typeof n === "string" ? n : expect.stringMatching(n))), ...said.map((s) => expect.stringMatching(new RegExp(`^${s}$`)))]);
  };

  test.each([[0, 4], [1, 2], [3, 4]])("is a curve like any other, with the names of samples and without them (rows %s and %s)", async (...two) => {
    const few = ["emission", 2, amounts[two[0]], amounts[two[1]]];
    const rows = (cells: (i: number, name: string) => Cell[]) => amounts.map((_, i) => cells(i, `QD ${"ABCDE"[i]}`));
    await each([["Sample", X, Q, "Emission"], ...rows((i, name) => [name, amounts[i], abs[i], at(two, i)])], ["absorption", 5, 1, 20], few);
    await each([["Sample", X, "Emission", Q], ...rows((i, name) => [name, amounts[i], at(two, i), abs[i]])], few, ["absorption", 5, 1, 20]);
    await each([[X, Q, "Emission", "Sample"], ...rows((i, name) => [amounts[i], abs[i], at(two, i), name])], ["absorption", 5, 1, 20], few);
    await each([[X, Q, "Emission"], ...rows((i) => [amounts[i], abs[i], at(two, i)])], ["absorption", 5, 1, 20], few);
  });

  test("isn't lost in a table with many rows, and neither is one with an empty cell", async () => {
    await each([["Time (min)", "Dots A", "Dots B", "Dots C"], ...times.map((t, i): Cell[] => [t, 400 - t, at([0, 4, 8, 12, 16], i), 300 + t])], ["other", 20, 0, 95], ["other", 5, 0, 80], ["other", 20, 0, 95]);
    await each([["Time (min)", "Dots A", "Dots B"], ...times.slice(0, 8).map((t, i): Cell[] => [t, 400 - t, i === 3 ? null : 300 + t])], ["other", 8, 0, 35], ["other", 7, 0, 35]);
    // the second sample was measured five times, at times of its own
    await each([["Time (min)", "Dots A", "Time (min)", "Dots B"], ...times.map((t, i): Cell[] => [t, 400 - t, i < 5 ? 2 * t : null, i < 5 ? 300 - i * i : null])], ["other", 20, 0, 95], ["other", 5, 0, 40]);
  });

  test("is told of where it has a single one", async () => {
    await told([["Sample", X, Q, "Emission"], ...amounts.map((c, i): Cell[] => [`QD ${"ABCDE"[i]}`, c, abs[i], at([3], i)])], [/./], "\u201cEmission\u201d has one reading only, which makes no curve, and was left out.");
    await told([["Time (min)", "Dots A", "Slope", "Intercept"], ...times.map((t, i): Cell[] => [t, 400 - t, i ? null : 0.02, i ? null : 0.5])], ["Dots A"], "\u201cSlope\u201d and \u201cIntercept\u201d have one reading only, which makes no curve, and were left out.");
  });

  test("is no curve where a small table was typed in right beside a spectrum", async () => {
    const beside = (one: string, two: string) => [[W, "Dots A", "Dots B", one, two], ...NM.map((nm, i): Cell[] => [nm, bell(nm, 480), bell(nm, 560), [1, 2, 5][i] ?? null, [0.1, 0.2, 0.5][i] ?? null])];
    const said = "Another table beside the readings was not read. It has 3 rows and begins in column (4|D).";
    await told(beside(X, "Abs at 520 nm"), ["Dots A", "Dots B"], said);
    await told(beside("Peak (nm)", "FWHM (nm)"), ["Dots A", "Dots B"], said);
    // over a time, results are readings that end sooner
    await each([["Time (min)", Q, "Yield (%)"], ...times.map((t, i): Cell[] => [t, 400 - t, i < 5 ? 3 * i : null])], ["absorption", 20, 0, 95], ["other", 5, 0, 20]);
  });

  test("where all of them are the same is a setting that is told of, and a control is in a text file only", async () => {
    const same = (...said: string[]) => `${said.join(" and ")} the same in every row and w(as|ere) left out. You can change that under \u201cHow it was read\u201d.`;
    await told([["Emission wavelength (nm)", "Intensity (counts)", "Excitation (nm)", "n"], ...NM.map((nm): Cell[] => [nm, bell(nm, 520), 405, 3])], [/^(a|Pasted|My data|Sheet)$/], same("\u201cExcitation \\(nm\\)\u201d \\(405\\)", "\u201cn\u201d \\(3\\) are"));
    for (const [how, found] of await everyWay([["Time (min)", "Control", "Dots A"], ...times.map((t): Cell[] => [t, 0, 400 - t])])) {
      const sheet = !["csv", "semicolons", "tabs"].includes(how);
      expect([how, ...found.map((t) => [t.name, t.x.length]), ...found[0].warnings]).toEqual([how, ...(sheet ? [] : [["Control", 20]]), ["Dots A", 20], ...(sheet ? ["\u201cControl\u201d (0) is the same in every row and was left out. You can change that under \u201cHow it was read\u201d."] : [])]);
    }
    // programs of instruments write dozens of them
    const [t] = all(await openFile(xlsx([["Time (min)", "Mass (mg)", ...Array.from({ length: 12 }, (_, i) => `Flow ${i + 1} (sccm)`)], ...times.map((t): Cell[] => [t, 400 - t, ...Array.from({ length: 12 }, () => 0)])]), "a.xlsx", engine));
    expect(t.warnings).toEqual(["\u201cFlow 1 (sccm)\u201d (0), \u201cFlow 2 (sccm)\u201d (0), \u201cFlow 3 (sccm)\u201d (0) and 9 more are the same in every row and were left out. You can change that under \u201cHow it was read\u201d."]);
  });
});

describe("positions in another column than the first", () => {
  const rows = (n: number, ...cols: ((i: number) => number)[]) => Array.from({ length: n }, (_, i): Cell[] => cols.map((f) => f(i)));
  const loose = (i: number) => Math.round(40 + 9 * Math.sin(i * 2.3) + 9 * Math.cos(i * 1.1));
  const got = async (heads: string[], body: Cell[][]) => (await everyWay([heads, ...body])).map(([, list]) => list.map((t) => [t.name.replace(/^(a|My data|Pasted|Sheet)$/, "file"), t.kind, t.x[0], t.x[t.x.length - 1]]));

  test("are found where they are the only column that goes one way", async () => {
    const scan = rows(40, loose, (i) => loose(i + 3), (i) => Number((i * 1.2e-8).toPrecision(4)));
    expect(await got(["Iron Ka1", "Copper Ka1", "m"], scan)).toEqual(Array(6).fill([["Iron Ka1", "other", 0, 4.68e-7], ["Copper Ka1", "other", 0, 4.68e-7]]));
    expect(await got(["Counts", "Wavelength (nm)"], rows(40, loose, (i) => 400 + 5 * i))).toEqual(Array(6).fill([["file", "emission", 400, 595]]));
    expect(await got(["QD1", "QD2", "Wavelength (nm)"], rows(40, (i) => bell(400 + 5 * i, 480), (i) => bell(400 + 5 * i, 540), (i) => 400 + 5 * i))).toEqual(Array(6).fill([["QD1", "other", 400, 595], ["QD2", "other", 400, 595]]));
  });
  test("also when the readings go one way as well", async () => {
    expect(await got(["Abs", "Concentration (mM)"], rows(5, (i) => 0.2 * i + 0.01, (i) => i))).toEqual(Array(6).fill([["file", "absorption", 0, 4]]));
    expect((await got(["Yield (%)", "Time (min)"], rows(5, (i) => 60 - 60 / (i + 1), (i) => 5 * i))).map((l) => l.map((q) => q.slice(1)))).toEqual(Array(6).fill([["other", 0, 20]]));
  });
  test("a volume, a field or a size stays where it stands", async () => {
    const up = (i: number) => (i <= 20 ? -10 + i : 30 - i);
    for (const [heads, body, from] of [
      [["Volume (mL)", "pH"], rows(12, (i) => i / 2, (i) => 3 + 0.4 * i), 0], [["Field", "Moment", "Time (s)"], rows(41, up, (i) => Math.tanh(up(i) / 3), (i) => 2 * i), -10],
      [["Diameter", "Eg"], [[3.1, 2.5], [2.2, 2.4], [4.5, 2.3], [2.9, 2.2], [5.2, 2.1]], 2.2], [["Size (nm)", "Energy (eV)"], rows(5, (i) => 2 + i / 5, (i) => 3 - i / 9), 2],
    ] as [string[], Cell[][], number][]) for (const list of await got(heads, body)) expect([heads[0], list[0][2]]).toEqual([heads[0], from]);
  });
  test("gold is no arbitrary unit", async () => {
    for (const heads of [["Distance (um)", "Au (wt%)", "Cu (wt%)"], ["Distance (um)", "Au", "Cu"], ["Distance (um)", "S (at%)", "Y (at%)"]]) {
      expect(await got(heads, rows(40, (i) => i / 20, loose, (i) => loose(i + 3)))).toEqual(Array(6).fill(heads.slice(1).map((s) => [s, "other", 0, 1.95])));
    }
  });
});

describe("tables side by side that aren't equally long", () => {
  const [N, T, A] = ["Name", "Time (h)", "Area (counts)"];
  const down = (i: number) => Number((90 * Math.exp(-i / 5)).toFixed(2));
  test("are both read, with the names of their points, and shown once in the window", async () => {
    const over: Cell[][] = [["Coated dots", null, null, "Bare dots", null, null], [T, A, null, T, A, N]];
    const rows = (few: number, many: number, turned = false) => Array.from({ length: many }, (_, i): Cell[] => {
      const [line, points]: Cell[][] = [[i, down(i), null], i < few ? [2 * i, down(2 * i), `P${i}`] : [null, null, null]];
      return turned ? [...points, ...line.slice(0, 2)] : [...line, ...points];
    });
    const line = ["Coated dots", 40, 39, undefined];
    for (const few of [2, 5, 12]) {
      const points = ["Bare dots", few, 2 * few - 2, Array.from({ length: few }, (_, i) => `P${i}`).join()];
      const said = (list: Spectrum[]) => list.map((t) => [t.name, t.x.length, t.x[t.x.length - 1], t.called?.join()]);
      for (const [how, found] of await ways([...over, ...rows(few, 40)])) expect([how, ...said(found)]).toEqual([how, line, points]);
      for (const [how, found] of await ways([["Bare dots", null, null, "Coated dots", null], [T, A, N, T, A], ...rows(few, 40, true)])) expect([how, ...said(found)]).toEqual([how, points, line]);
    }
  });
  test("keep their names where some points have none", async () => {
    const names = ["Blank", null, "S1", "S2", null, "S3"];
    for (const at of [0, 2]) for (const [how, [t]] of await ways([[T, A], ...names.map((_, i): Cell[] => [i, down(i)])].map((r, i) => [...r.slice(0, at), i ? names[i - 1] : "Sample", ...r.slice(at)]))) {
      expect([how, [...t.x], t.called]).toEqual([how, [0, 1, 2, 3, 4, 5], ["Blank", "", "S1", "S2", "", "S3"]]);
    }
  });
});

describe("a powder pattern of PANalytical's programs", () => {
  const PATTERN = Array.from({ length: 900 }, (_, i): Cell[] => [Number((5 + 0.08 * i).toFixed(4)), Math.round(40 + 900 * Math.exp(-(((0.08 * i - 23.4) / 0.2) ** 2)))]);
  test("is known by its angles, and is called by its file", async () => {
    const over: Cell[][] = [["[Measurement conditions]"], ["Sample identification", "made up"], ["Anode material", "Co"], ["K-Alpha1 wavelength", 1.78901], ["K-Alpha2 wavelength", 1.7929], [null], ["[Scan points]"]];
    for (const [how, list] of await everyWay([...over, ["Angle", "Intensity"], ...PATTERN])) {
      expect([how, ...list.map((t) => [t.name.replace(/^(a|My data|Pasted|Sheet)$/, "file"), t.kind, t.xUnit, t.x.length])]).toEqual([how, ["file", "xrd", "2theta", 900]]);
      if (!["pasted", "xlsx", "xls"].includes(how)) expect(list[0].radiation).toMatchObject({ tube: "Co", second: 1.792835 });
    }
  });
  test("light over a few angles is none", async () => {
    for (const [, [t]] of await everyWay([["Angle (deg)", "Intensity"], ...Array.from({ length: 37 }, (_, i): Cell[] => [5 * i - 90, Math.round(1000 * Math.cos(((5 * i - 90) * Math.PI) / 180))])])) expect([t.kind, t.xUnit]).toEqual(["emission", "other"]);
  });
});

describe("the sizes of particles", () => {
  const over = async (x: string, y: string) => (await everyWay([[x, y], ...Array.from({ length: 18 }, (_, i): Cell[] => [1.75 + i / 4, Math.round(40 * Math.exp(-(((i - 8) / 3) ** 2)))])])).map(([how, [t]]) => [how, t.kind, t.xUnit, t.yTitle]);
  test.each([["Bin Centers", "Counts"], ["Bin", "Count"], ["Diameter (nm)", "Counts"], ["Particle size", "Counts (particles)"]])("a histogram of %s and %s is no light", async (x, y) => {
    for (const [how, ...got] of await over(x, y)) expect([how, ...got]).toEqual([how, "other", "other", y]);
  });
  test("light over them stays light", async () => {
    for (const [how, kind] of await over("Size (nm)", "PL intensity (a.u.)")) expect([how, kind]).toEqual([how, "emission"]);
  });
});

test("RT and HT side by side are samples at two temperatures, and no voltage of a detector", async () => {
  for (const [how, list] of await everyWay([[W, "RT", "HT"], ...NM.map((nm): Cell[] => [nm, bell(nm, 520), bell(nm, 540)])])) expect([how, list.map((t) => [t.name, t.kind])]).toEqual([how, [["RT", "other"], ["HT", "other"]]]);
});

describe("a Q", () => {
  test("in an inverse length is a scattering vector", () => {
    for (const title of ["q (1/A)", "Q [A^-1]", "q (\u00c5\u207b\u00b9)", "q (nm-1)", "q_nm^-1", "Q, 1/nm", "q (Angstrom^{-1})", "Scattering vector"]) expect([title, unitOf(title)]).toEqual([title, "q"]);
  });
  test("in anything else is a charge or an amount", async () => {
    for (const title of ["Q (mA-h/g)", "Q (A-h)", "Q (mAh/g)", "q_e (mg/g)", "Q (nmol/mg)"]) expect([title, unitOf(title)]).toEqual([title, null]);
    const rows = Array.from({ length: 40 }, (_, i): Cell[] => [5 * i, 4.2 - i / 50]);
    for (const [how, list] of await everyWay([["Q (mA-h/g)", "E (V)"], ...rows])) expect([how, list[0].kind, list[0].xUnit, list[0].xTitle]).toEqual([how, "other", "other", "Q (mA-h/g)"]);
  });
});

describe("readings that were divided by one of them", () => {
  const over = async (x: string, y: string) => (await everyWay([[x, y], ...[0, 1, 2, 4, 6, 8, 10].map((v): Cell[] => [v, 1 - v / 20])])).map(([, [t, ...more]]) => [t.kind, t.xUnit, t.yTitle, more.length]);

  test.each(["Normalised absorbance", "Normalized Abs", "Abs (norm.)", "abs_norm", "Rel. absorbance", "Absorbance (rel. units)", "Abs/Abs0", "Abs/Abs_max", "A/A0"])("%s over an amount or a time is called so, and is no absorbance", async (title) => {
    for (const x of ["Concentration (mM)", "Time (min)"]) expect(await over(x, title)).toEqual(Array(6).fill(["other", "other", title, 0]));
  });
  test("an absorption coefficient is no absorbance either", async () => {
    expect(await over("Temperature (K)", "Absorption coefficient (cm-1)")).toEqual(Array(6).fill(["other", "other", "Absorption coefficient (cm-1)", 0]));
  });
  test("a plain absorbance still is one", async () => {
    for (const title of ["Absorbance", "Abs (a.u.)", "Absorbance / a.u.", "Absorbance at normal incidence"]) expect(await over("Concentration (mM)", title)).toEqual(Array(6).fill(["absorption", "other", undefined, 0]));
  });
  test.each(['Divided by Max of "S1c"', "Divided by Max of C1", "Divided by Min of B", 'Normalize to [0, 1] of "Peak 1"', "Normalized Max of C"])("%s is a note of Origin, which says nothing of what was measured", async (note) => {
    const decay = (await everyWay([["Time (ms)", note.replace(/"/g, "")], ...NM.map((_, i): Cell[] => [i / 20, Number(Math.exp(-i / 12).toFixed(4))])])).map(([, [t, ...more]]) => [t.kind, t.xUnit, t.x[20], more.length]);
    expect(decay).toEqual(Array(6).fill(["decay", "ns", 1e6, 0]));
  });
  test("a result stays one, also where it was normalised", async () => {
    for (const title of ["Normalised yield of S1", "Normalised PL lifetime of dots", "Normalised peak area"]) expect(await over("Time (ms)", title)).toEqual(Array(6).fill(["other", "other", title, 0]));
  });
  test("a spectrum stays an absorption spectrum, but gives no amount", async () => {
    for (const [title, says] of [["Norm. abs", "Normalised absorbance"], ["Absorbance", undefined]]) {
      for (const [, [t]] of await everyWay([["Wavelength (nm)", title!], ...NM.map((nm): Cell[] => [nm, bell(nm, 520)])])) expect([t.kind, t.xUnit, scaledTitle(t)]).toEqual(["absorption", "nm", says]);
    }
  });
});

describe("titles in other languages, and those that programs write", () => {
  /** The maker of old workbooks knows no letters beyond those of Western Europe. */
  const found = async (x: string, y: string, f = (i: number) => bell(NM[i], 520), xs = NM) =>
    (await everyWay([[x, y], ...xs.map((v, i): Cell[] => [v, f(i)])])).filter(([how]) => how !== "xls" || /^[ -\u00ff]*$/.test(x + y)).map(([how, [t, ...more]]) => [how, t.kind, t.xUnit, t.x[0], t.name.replace(/^(a|My data|Pasted|Sheet)$/, "file"), more.length]);
  const same = (n: number, ...want: unknown[]) => ["csv", "semicolons", "tabs", "pasted", "xlsx", "xls"].slice(0, n).map((how) => [how, ...want, 0]);

  test.each([
    ["Wellenl\u00e4nge (nm)", "Extinktion"], ["Wellenl\u00e4nge", "Optische Dichte"], ["Longueur d'onde (nm)", "Densit\u00e9 optique"], ["Longitud de onda (nm)", "Densidad \u00f3ptica"],
    ["Lunghezza d\u2019onda (nm)", "Assorbanza"], ["Golflengte (nm)", "Extinctie"], ["D\u0142ugo\u015b\u0107 fali (nm)", "Extinktion"], ["\u6ce2\u957f(nm)", "\u5438\u5149\u5ea6"], ["\u6ce2\u9577", "\u5438\u5149\u5ea6"],
    ["\u0414\u043b\u0438\u043d\u0430 \u0432\u043e\u043b\u043d\u044b (\u043d\u043c)", "\u041e\u043f\u0442\u0438\u0447\u0435\u0441\u043a\u0430\u044f \u043f\u043b\u043e\u0442\u043d\u043e\u0441\u0442\u044c"], ["wl_nm", "norm_abs"],
    ["Comprimento de onda (nm)", "Absorv\u00e2ncia"], ["D\u0142ugo\u015b\u0107 fali (nm)", "G\u0119sto\u015b\u0107 optyczna"],
  ])("%s with %s is an absorption spectrum", async (x, y) => {
    expect(await found(x, y)).toEqual(same(/^[ -\u00ff]*$/.test(x + y) ? 6 : 5, "absorption", "nm", 400, "file"));
  });

  test.each([["Longueur d'onde (nm)", "Intensit\u00e9 d'\u00e9mission (u.a.)"], ["Longitud de onda (nm)", "Emisi\u00f3n (u.a.)"], ["\u6ce2\u957f(nm)", "\u8367\u5149\u5f3a\u5ea6(a.u.)"], ["wavelength_nm", "pl_int"], ["Longueur d\u2019onde (nm)", "\u00c9mission"]])("%s with %s is an emission spectrum", async (x, y) => {
    expect(await found(x, y)).toEqual(same(/^[ -\u00ff]*$/.test(x + y) ? 6 : 5, "emission", "nm", 400, "file"));
  });

  test("HT is a detector voltage by itself, and not in the name of a sample", async () => {
    const kinds = async (...heads: string[]) => (await text([["Wavelength (nm)", ...heads], ...NM.map((nm, i) => [nm, ...heads.map((_, k) => 300 + i + k)])].join("\n"))).map((t) => t.kind);
    expect(await kinds("HT", "HT (V)", "HT [V]", "HT_V", "HT voltage")).toEqual(Array(5).fill("ht"));
    expect(await kinds("ZnO_HT", "ZnO-HT 2", "HT 180")).toEqual(Array(3).fill("other"));
  });

  test("the first line of PerkinElmer's fluorescence files says emission, with all its blanks", async () => {
    expect((await found("Wavelength (nm)", "PE FL       SPECTRUM    ASCII       PEDS        1.60")).map((q) => q.slice(1, 3))).toEqual(Array(6).fill(["emission", "nm"]));
  });

  test("their units count, and lengths and coefficients stay what they are", async () => {
    expect(await found("Wellenl\u00e4nge (\u00b5m)", "Extinktion", undefined, NM.map((nm) => nm / 1000))).toEqual(same(6, "absorption", "nm", 400, "file"));
    expect(await found("Nombre d'onde (cm-1)", "Transmission (%)", (i) => 90 - i, NM.map((nm) => 10 * nm))).toEqual(same(6, "transmittance", "cm-1", 4000, "file"));
    expect((await found("Wellenl\u00e4nge (nm)", "Extinktionskoeffizient (M-1 cm-1)")).map((q) => q[1])).toEqual(Array(6).fill("other"));
    expect((await found("Gr\u00f6\u00dfe d (nm)", "Anzahl", undefined, NM.map((nm) => nm / 100))).map((q) => q.slice(1, 4))).toEqual(Array(6).fill(["other", "other", 4]));
    expect((await found("size_nm", "gap_eV", (i) => 3 - i / 100, NM.map((nm) => nm / 100))).map((q) => q.slice(1, 4))).toEqual(Array(6).fill(["other", "other", 4]));
    expect((await found("time_ns", "counts", (i) => Math.round(1000 * Math.exp(-i / 9)))).map((q) => q.slice(1, 4))).toEqual(Array(6).fill(["decay", "ns", 400]));
  });
});

describe("a table that is too short to be read beside a longer one is told of", () => {
  const long: Cell[][] = [[W, Q], ...NM.map((nm): Cell[] => [nm, bell(nm, 480)])];
  const short: Cell[][] = [["Amount (mM)", "Signal"], [0, 0.01], [1, 0.12], [2, 0.21], [4, 0.44], [8, 0.83]];
  const gap: Cell[][] = [[null, null], [null, null]];
  const said = (found: Spectrum[]) => found.map((t) => [t.x.length, ...t.warnings]);
  const sheets = async (rows: Cell[][], more: Record<string, Cell[][]>, chart?: string) => said(all(await openFile(xlsx(rows, chart, more), "a.xlsx", engine)));

  test.each<[string, Cell[][], string]>([
    ["beside it", long.map((r, i) => [...r, null, ...(short[i] ?? [null, null])]), "Another table beside the readings was not read. It has 5 rows and begins in column D."],
    ["below it", [...long, ...gap, ...short], "Another table in this sheet was not read. It has 5 rows and begins in row 66."],
    ["above it", [...short, ...gap, ...long], "Another table in this sheet was not read. It has 5 rows and begins in row 2."],
    ["two below it", [...long, ...gap, ...short, ...gap, ...short], "2 other tables in this sheet were not read. The first has 5 rows and begins in row 66."],
  ])("%s", async (_, rows, note) => {
    for (const [how, found] of (await everyWay(rows)).slice(3)) expect([how, ...said(found)]).toEqual([how, [61, note]]);
  });

  test("on other sheets, also beside a voltammogram", async () => {
    const one = "Another table on the sheet \u201cFits\u201d was not read. It has 5 rows and begins in row 2.";
    expect(await sheets(long, { Fits: short })).toEqual([[61, one]]);
    expect(await sheets(short, { Spectra: long })).toEqual([[61, one.replace("Fits", "My data")]]);
    expect(await sheets(long, { Fits: short, More: short })).toEqual([[61, "2 tables on other sheets were not read. The first has 5 rows and begins in row 2 of \u201cFits\u201d."]]);
    const loop = NM.map((_, i): Cell[] => [(30 - Math.abs(i - 30)) / 50, Math.sin(i / 9)]);
    expect((await sheets([["Potential (V)", "Current (mA)"], ...loop], { Fits: short })).map(([, ...notes]) => notes)).toEqual([[one]]);
  });

  test("but not where it is read, where a chart shows it, where it holds the results of three samples, or where the numbers below are a mean and the like", async () => {
    const chart = `<c:chartSpace xmlns:c="c"><c:chart><c:plotArea><c:scatterChart><c:ser><c:xVal><c:numRef><c:f>Fits!$A$2:$A$6</c:f></c:numRef></c:xVal><c:yVal><c:numRef><c:f>Fits!$B$2:$B$6</c:f></c:numRef></c:yVal></c:ser></c:scatterChart></c:plotArea></c:chart></c:chartSpace>`;
    expect(await sheets(short, {})).toEqual([[5]]);
    expect(await sheets(long, { Again: long })).toEqual([[61], [61]]);
    expect(await sheets(long, { Results: short.slice(0, 4) })).toEqual([[61]]);
    expect(await sheets(long, { Fits: short }, chart)).toEqual([[5], [61]]);
    expect(await sheets([...long, ["Mean", 0.3], ["SD", 0.1], ["Max", 1.02], ["Min", 0.02]], {})).toEqual([[61]]);
  });
});

describe("numbers that stand for a missing reading", () => {
  /** An absorption spectrum with another number at these places. */
  const withIn = (code: Cell, ...at: number[]): Cell[][] => [[W, Q], ...NM.map((nm, i): Cell[] => [nm, at.includes(i) ? code : bell(nm, 480)])];
  const said = (found: Spectrum[]) => found.map((t) => [t.x.length, Math.max(...t.y.map(Math.abs)), ...t.warnings]);

  test.each([[9.91e37, "9.91E+37"], [9.9e37, "9.9E+37"], [-9.9e37, "-9.9E+37"]])("%s is no reading, as instruments with the SCPI standard send it", async (code, name) => {
    const known = `\u201c${name}\u201d is what many instruments send for a reading that is missing or beyond their range.`;
    for (const [how, found] of await ways(withIn(code, 30, 31, 40))) {
      const as = (s: string) => s.replace("+", "\\+");
      expect([how, ...said(found)]).toEqual([how, [58, 1.02, expect.stringMatching(new RegExp(`^The file has no number in 3 places of this curve, such as \u201c${as(name)}\u201d at 550\\. .* ${as(known)}$`, "i"))]]);
    }
  });

  test("so it is with zeros behind it, with a decimal comma, for a single one, and in a chart", async () => {
    const lines = (code: string, sep: string, mark: string) => withIn(code, 30).map((r) => r.map((c) => (typeof c === "number" ? String(c).replace(".", mark) : c)).join(sep)).join("\n");
    for (const found of [await text(lines("+9.910000E+37", ",", ".")), await text(lines("9,9E+37", ";", ","))]) {
      expect(said(found)).toEqual([[60, 1.02, expect.stringMatching(/^The file has \u201c[^\u201d]+\u201d at 550\. The curve runs straight across .* is what many instruments send /)]]);
    }
    const chart = `<c:chartSpace xmlns:c="c"><c:chart><c:plotArea><c:scatterChart><c:ser><c:xVal><c:numRef><c:f>Fits!$A$2:$A$62</c:f></c:numRef></c:xVal><c:yVal><c:numRef><c:f>Fits!$B$2:$B$62</c:f></c:numRef></c:yVal></c:ser></c:scatterChart></c:plotArea></c:chart></c:chartSpace>`;
    const [drawn] = all(await openFile(xlsx([], chart, { Fits: withIn(9.91e37, 30) }), "a.xlsx", engine));
    expect([drawn.x.length, Math.max(...drawn.y)]).toEqual([60, 1.02]);
  });

  test.each([[-9999, "-9999"], [-999.99, "-999.99"], [99999, "99999"]])("%s far from all others stays, with a remark", async (code, name) => {
    for (const [how, found] of await ways(withIn(code, 30, 31, 40))) expect([how, ...said(found)]).toEqual([how, [61, Math.abs(code), `3 readings of \u201c${name}\u201d lie far from all others and probably stand for missing ones.`]]);
    for (const [how, found] of await ways(withIn(code, 30))) expect([how, ...said(found)]).toEqual([how, [61, Math.abs(code), `One reading of \u201c${name}\u201d lies far from all others and probably stands for a missing one.`]]);
  });

  test("one remark is enough for many curves of a text", async () => {
    const found = await text([[W, ..."ABCDEF"].join(), ...NM.map((nm, i) => [nm, ...Array.from("ABCDEF", (_, k) => (i === 30 || i === 40 ? -9999 : bell(nm, 450 + 10 * k)))].join())].join("\n"));
    expect(found.map((t) => t.warnings)).toEqual(Array(6).fill(["12 readings of \u201c-9999\u201d in these curves lie far from all others and probably stand for missing ones."]));
  });

  test("nothing is said of a detector at its limit, of nines among numbers like them, nor of the highest peak in a list of masses", async () => {
    const of = async (f: (i: number) => number) => (await everyWay([[W, "Counts"], ...NM.map((nm, i): Cell[] => [nm, f(i)])])).flatMap(([, found]) => found.flatMap((t) => t.warnings));
    expect(await of((i) => Math.min(9999, 400 * i))).toEqual([]);
    expect(await of((i) => 990 + (i % 10))).toEqual([]);
    expect(await of((i) => (i === 30 ? 999 : 5 * i))).toEqual([]);
    expect(await of((i) => (i % 2 ? -99 : -60 - i / 2))).toEqual([]);
    for (const highest of [999, 9999]) expect(await of((i) => (i === 30 ? highest : 2 + (i % 7)))).toEqual([]);
  });
});
