import { describe, expect, test } from "vitest";
import type { Spectrum } from "../src/core/types";
import { openFile, readPasted, type Opened } from "../src/readers";
import { inNumbers } from "../src/readers/table";
import { isMissing, marksIn, numberFrom } from "../src/readers/numbers";

/* Files as people really have them: with marks between the thousands, readings that are missing, remarks and several tables. */

const NM = Array.from({ length: 301 }, (_, i) => 400 + i);
/** Counts that climb from 50 to 4,050 at 550 nm. */
const counts = (nm: number) => 50 + 4000 * Math.exp(-(((nm - 550) / 30) ** 2));
const HEAD = ["Wavelength (nm)", "Intensity (counts)"];

const all = (o: Opened): Spectrum[] => ("traces" in o ? o.traces : "collection" in o ? o.collection.sets.flatMap((s) => s.offers.map((q) => q.read())) : []);
const file = async (text: string, name = "a.txt") => all(await openFile(new TextEncoder().encode(text), name));
const table = (cell: (nm: number) => string, sep = "\t", x = (nm: number) => String(nm)) => [HEAD.join(sep), ...NM.map((nm) => `${x(nm)}${sep}${cell(nm)}`)].join("\r\n");
/** All 301 readings, with their top where it belongs. */
function whole(found: Spectrum[], points = 301): Spectrum {
  expect(found).toHaveLength(1);
  const [t] = found;
  expect([t.x.length, t.x[0], t.x[t.x.length - 1], t.kind, t.xUnit]).toEqual([points, 400, 700, "emission", "nm"]);
  const top = t.y.reduce((m, v, i) => (v > t.y[m] ? i : m), 0);
  expect([t.x[top], Math.round(t.y[top])]).toEqual([550, 4050]);
  // no reading is a thousand times too small
  t.y.forEach((v, i) => expect(Math.abs(v - counts(t.x[i]))).toBeLessThan(0.6));
  return t;
}

const us = (v: number, d = 0) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const swap = (s: string) => s.replace(/[.,]/g, (c) => (c === "." ? "," : "."));

describe("marks between the thousands", () => {
  const ways: [string, (v: number) => string][] = [
    ["1,234", (v) => us(v)],
    ["1,234.5", (v) => us(v, 1)],
    ["1.234", (v) => swap(us(v))],
    ["1.234,5", (v) => swap(us(v, 1))],
    ["1'234.5", (v) => us(v, 1).replaceAll(",", "'")],
    ["1 234,5", (v) => swap(us(v, 1)).replaceAll(".", "\u202f")],
  ];
  for (const [name, write] of ways) {
    test(`${name} in a file and in the clipboard`, async () => {
      const cell = (nm: number) => write(counts(nm));
      expect(whole(await file(table(cell))).warnings).toEqual([]);
      expect(whole(all(readPasted(table(cell)))).warnings).toEqual([]);
      whole(await file(table(cell, ";"), "a.csv"));
      whole(await file(table((nm) => `"${cell(nm)}"`, ","), "a.csv"));
    });
  }

  test("decimals with three digits stay decimals", async () => {
    const [t] = await file(["Wavelength (nm)\tAbs", ...NM.map((nm) => `${nm}.000\t${(1 + nm / 1000).toFixed(3)}`)].join("\n"));
    expect([t.x[0], t.y[0]]).toEqual([400, 1.4]);
    const [u] = await file(["Wavelength (nm)\tAbs", ...NM.map((nm) => `${nm},000\t${(nm / 1000).toFixed(3).replace(".", ",")}`)].join("\n"));
    expect([u.x[0], u.y[0]]).toEqual([400, 0.4]);
    const [v] = await file(["Wavelength (nm);Abs", ...NM.map((nm) => `${nm};${(1 + nm / 1000).toFixed(3).replace(".", ",")}`)].join("\n"), "a.csv");
    expect(v.y[0]).toBe(1.4);
  });

  test("a dash for a minus sign keeps its row", async () => {
    for (const dash of ["\u2212", "\u2013"]) {
      const [t] = all(readPasted(["Potential (V)\tCurrent (A)", ...[-3, -2, -1, 0, 1, 2, 3].map((v) => `${v < 0 ? dash : ""}${Math.abs(v)}.0\t${v + 5}`)].join("\n")));
      expect([...t.x]).toEqual([-3, -2, -1, 0, 1, 2, 3]);
    }
  });

  test("where both can be meant, it says how the numbers were read", async () => {
    const [t] = await file(table((nm) => us(1000 + counts(nm))));
    expect(t.y[0]).toBeCloseTo(1050, 0);
    expect(t.warnings.join()).toMatch(/Numbers such as 1,050 were read as 1050, with the comma between the thousands/);
  });

  test("single numbers", () => {
    expect(["1,234.5", "1,23", "1'234", "\u22125", "1e3", "1.2D-3", "12,34.5", "abc", ""].map((s) => numberFrom(s, "."))).toEqual([1234.5, NaN, 1234, -5, 1000, 0.0012, NaN, NaN, NaN]);
    // dashes that word processors put in the place of a minus sign
    expect(["\u20135", "\u20141,5", "\u20110.5", "\uff0d2"].map((s) => numberFrom(s, "."))).toEqual([-5, NaN, -0.5, -2]);
    expect(["1.234,5", "1,23", "1.23", "-0,5"].map((s) => numberFrom(s, ","))).toEqual([1234.5, 1.23, NaN, -0.5]);
    expect(marksIn([["400,5", "401,0"], ["1.234", "2.345"]], "\t").decimal).toEqual([",", ","]);
    expect(["nan", "-1.#IND", "#N/A", "OVER", "<0.001", "---", "n.d."].every(isMissing)).toBe(true);
    expect(["Sample A", "nm", "5", "Overview"].some(isMissing)).toBe(false);
  });
});

describe("readings that are missing", () => {
  for (const bad of ["nan", "inf", "OVER", "#N/A", "-1.#IND", "", "*****", "saturated!"]) {
    test(`"${bad}" at one place is a gap, and is told`, async () => {
      const cell = (nm: number) => (nm === 560 ? bad : counts(nm).toFixed(1));
      for (const found of [await file(table(cell)), await file(table(cell, ","), "a.csv"), all(readPasted(table(cell)))]) {
        expect(whole(found, 300).warnings.join()).toContain(`no number at 560`);
      }
    });
  }

  test("several are counted, and ends without numbers too", async () => {
    const t = whole(await file(table((nm) => ([480, 560, 620].includes(nm) ? "nan" : counts(nm).toFixed(1)))), 298);
    expect(t.warnings).toEqual(["The file has no number in 3 places of this curve, such as \u201cnan\u201d at 480. There are no points there, and the curve runs straight across the gaps."]);
    const [u] = await file(["Wavelength (nm),Absorbance", ...NM.map((nm) => `${nm},${counts(nm) < 60 ? "<0.001" : counts(nm) / 5000}`)].join("\n"), "a.csv");
    expect(u.warnings.join()).toMatch(/no number in \d+ places of this curve, such as \u201c<0.001\u201d at 400\. There are no points there\.$/);
  });

  test("a column that is only shorter than the others has nothing to tell", async () => {
    const found = await file(["Wavelength (nm),A,B", ...NM.map((nm) => `${nm},${counts(nm)},${nm < 500 ? "nan" : counts(nm) / 2}`)].join("\n"), "a.csv");
    expect(found.map((t) => [t.name, t.x.length, t.warnings.length])).toEqual([["a (A)", 301, 0], ["B", 201, 0]]);
  });

  test("a sheet goes on past a word", () => {
    const grid = inNumbers({ title: "S", columns: [["nm", ...NM.map(String)], ["counts", ...NM.map((nm) => us(counts(nm)))]] });
    expect(grid.columns[1][151]).toBe(4050);
    expect(grid.columns[0][0]).toBe("nm");
  });
});

describe("texts with more than one table", () => {
  const part = (f: (nm: number) => number, xs = NM) => xs.map((nm) => `${nm}\t${f(nm).toFixed(4)}`).join("\n");
  const at = (c: number) => (nm: number) => Math.exp(-(((nm - c) / 30) ** 2));

  test("every spectrum is read, under its own name", async () => {
    const found = await file(["A", "B", "C"].map((n, i) => `Sample ${n}\nWavelength (nm)\tAbsorbance\n${part(at(500 + 40 * i), i === 1 ? NM.slice(20) : NM)}\n`).join("\n"));
    expect(found.map((t) => [t.name, t.x.length, t.kind])).toEqual([["Sample A", 301, "absorption"], ["Sample B", 281, "absorption"], ["Sample C", 301, "absorption"]]);
    expect(found.flatMap((t) => t.warnings)).toEqual([]);
  });

  test("a remark, empty lines or titles on every page don't end a table", async () => {
    const [a, b] = [NM.slice(0, 141), NM.slice(141)];
    const top = "Wavelength (nm)\tAbsorbance\n";
    for (const [between, told] of [["\n\n\n", false], ["\n# lamp change\n", true], [`\n${top}`, false]] as const) {
      const [t, ...more] = await file(`${top}${part(at(550), a)}${between}${part(at(550), b)}\n`);
      expect([t.x.length, more.length]).toEqual([301, 0]);
      expect(t.warnings.join().includes("A line between the readings was left out: \u201c# lamp change\u201d")).toBe(told);
    }
  });

  test("a table of something else isn't read, and that is told", async () => {
    const peaks = Array.from({ length: 9 }, (_, i) => `${i + 1}\t${450 + 20 * i}\t0.5\t12`).join("\n");
    const found = await file(`Wavelength (nm)\tAbsorbance\n${part(at(550))}\n\nNo.\tPeak\tHeight\tWidth\n${peaks}\n`);
    expect(found).toHaveLength(1);
    expect(found[0].warnings).toEqual(["Another table in this file was not read. It has 9 rows and begins in line 305."]);
  });

  test("many tables are offered to choose from", async () => {
    const text = Array.from({ length: 12 }, (_, i) => `Sample ${i + 1}\nWavelength (nm)\tAbsorbance\n${part(at(450 + 15 * i))}\n`).join("\n");
    const o = await openFile(new TextEncoder().encode(text), "a.txt");
    if (!("collection" in o)) throw new Error("not offered");
    const [set] = o.collection.sets;
    expect([set.title, set.offers.length, set.offers[11].name, set.offers[11].detail]).toEqual(["12 tables in this file", 12, "Sample 12", "table 12"]);
  });

  test("words beside every reading are left out", async () => {
    const flags = await file(["Wavelength (nm),Absorbance,Flag", ...NM.map((nm) => `${nm},${at(550)(nm).toFixed(4)},OK`)].join("\n"), "a.csv");
    const clock = await file(["Time,Wavelength (nm),Absorbance", ...NM.map((nm, i) => `12:0${Math.floor(i / 60)}:${String(i % 60).padStart(2, "0")},${nm},${at(550)(nm).toFixed(4)}`)].join("\n"), "a.csv");
    for (const [t, ...more] of [flags, clock]) expect([t.x.length, t.x[0], t.xUnit, t.kind, more.length]).toEqual([301, 400, "nm", "absorption", 0]);
  });
});

test("a text with very many rows opens", async () => {
  const [t] = await file(["Time (s)\tSignal", ...Array.from({ length: 150_000 }, (_, i) => `${i}\t${i % 100}`)].join("\n"));
  expect(t.x.length).toBe(150_000);
});

test("UTF-16 without a mark at its beginning is text", async () => {
  const text = table((nm) => counts(nm).toFixed(1));
  const bytes = new Uint8Array(2 * text.length);
  for (let i = 0; i < text.length; i++) bytes[2 * i] = text.charCodeAt(i);
  whole(all(await openFile(bytes, "a.txt")));
});

test("percentages are known by the heading, and otherwise by most of the readings", async () => {
  const { isPercent } = await import("../src/core/tauc");
  const dark = (head: string, f: (nm: number) => number) => file([`Wavelength (nm)\t${head}`, ...NM.map((nm) => `${nm}\t${f(nm)}`)].join("\n"));
  const weak = await dark("%T", (nm) => 0.5 + nm / 1000);
  expect([weak[0].kind, weak[0].yUnit, isPercent(weak[0])]).toEqual(["transmittance", "%", true]);
  // two wild readings at the edge of the lamp don't make percentages of a fraction
  const wild = await dark("Transmittance", (nm) => (nm < 402 ? 7 : 0.5));
  expect(isPercent(wild[0])).toBe(false);
  expect(isPercent((await dark("Transmittance", (nm) => nm / 10))[0])).toBe(true);
});
