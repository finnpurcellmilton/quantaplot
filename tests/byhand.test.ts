import { describe, expect, test } from "vitest";
import type { Spectrum } from "../src/core/types";
import { openFile } from "../src/readers";
import { cellsAt, forLater, freshWay, isCut, keptFrom, leafOfText, leavesOf, readBy, sepOf, startWith, tablesOf, titlesAt, wayFor, type Way } from "../src/readers/byhand";
import { xlsx, type Cell } from "./make";

const bytes = (s: string) => new TextEncoder().encode(s);
const X = Array.from({ length: 41 }, (_, i) => 400 + 10 * i);
const bell = (x: number, at: number) => Math.exp(-(((x - at) / 40) ** 2));
const lines = (rows: (string | number)[][], sep = ",") => rows.map((r) => r.join(sep)).join("\n");
const table = (more: (x: number, i: number) => (string | number)[]) => X.map((x, i) => [x, ...more(x, i)]);

async function auto(text: string, name = "a.csv"): Promise<Spectrum[]> {
  const o = await openFile(bytes(text), name);
  if (!("traces" in o)) throw new Error("no traces");
  return o.traces;
}
/** What the reader does by itself, and the same done by hand. */
async function both(file: Uint8Array, name: string) {
  const o = await openFile(file, name);
  const list = "traces" in o ? o.traces : "collection" in o ? o.collection.sets.flatMap((s) => s.offers.map((q) => q.read())) : [];
  const leaves = (await leavesOf(file, name))!;
  const way = startWith(leaves, list.map((s) => s.at!));
  return { list, leaves, way, again: readBy(leaves, way, name) };
}

describe("where a trace was read", () => {
  test("in a text with titles", async () => {
    const [a, b] = await auto(`Made up\n\n${lines([["Wavelength (nm)", "Dots", "Rods"], ...table((x) => [bell(x, 500), bell(x, 600)])])}`);
    expect(a.at).toEqual({ sep: ",", from: 3, to: 43, titles: 2, x: 0, y: 1 });
    expect(b.at).toMatchObject({ x: 0, y: 2 });
  });

  test("by the columns of the file, where some with words are left out", async () => {
    const [a] = await auto(lines([["Clock", "Wavelength (nm)", "Absorbance"], ...table((x) => [bell(x, 500)]).map((r, i) => [`10:${10 + i}:00`, ...r])]));
    expect(a.at).toMatchObject({ x: 1, y: 2, titles: 0 });
  });

  test("in a sheet of a workbook", async () => {
    const rows: Cell[][] = [["Note"], [], ["Wavelength (nm)", "Absorbance"], ...table((x) => [bell(x, 500)])];
    const o = await openFile(xlsx(rows), "a.xlsx");
    expect("traces" in o && o.traces[0].at).toMatchObject({ from: 3, to: 43, titles: 2, x: 0, y: 1 });
  });
});

describe("the same by hand as by itself", () => {
  const cases: [string, string, string][] = [
    ["titles and two samples", "a.csv", lines([["Wavelength (nm)", "Dots", "Rods"], ...table((x) => [bell(x, 500), bell(x, 600)])])],
    ["semicolons with decimal commas", "a.csv", lines([["Wellenl\u00e4nge (nm)", "Absorbance"], ...table((x) => [bell(x, 500).toFixed(4).replace(".", ",")])], ";")],
    ["blanks and no titles", "a.txt", X.map((x) => `  ${x}   ${bell(x, 500).toFixed(5)}`).join("\n")],
    ["a wavenumber in pairs of columns", "a.txt", lines([["Wavenumber (cm-1)", "Absorbance", "Wavenumber (cm-1)", "Absorbance"], ...table((x) => [bell(x, 500), x + 1, bell(x, 600)])], "\t")],
    ["a remark between the readings", "a.csv", lines([["Wavelength (nm)", "Intensity"], ...table((x) => [bell(x, 500)]).flatMap((r, i): (string | number)[][] => (i === 20 ? [["Lamp changed"], r] : [r]))])],
    ["errors beside the readings", "a.csv", lines([["c (mM)", "Conversion (%)", "SD", "Yield (%)", "Error"], ...Array.from({ length: 6 }, (_, i) => [i, 50 + i, i / 10 + 1, 40 - i, 2])])],
    ["errors in the cells of the readings", "a.csv", lines([["c (mM)", "Yield \u00b1 SD (%)"], ...Array.from({ length: 6 }, (_, i) => [i, `${50 + i} \u00b1 ${i + 1}`])])],
    ["names before the amounts", "a.csv", lines([["Sample", "c (mM)", "Absorbance", "Sample", "c (mM)", "Absorbance"], ...Array.from({ length: 6 }, (_, i) => [`S${i}`, i, 0.1 * i, `T${i}`, 2 * i, 0.3 * i])])],
    ["names behind the readings", "a.csv", lines([["c (mM)", "Absorbance", "Name"], ...Array.from({ length: 6 }, (_, i) => [6 - i, 0.1 * i, `S${i}`])], ";")],
    ["missing readings", "a.csv", lines([["Wavelength (nm)", "Intensity"], ...table((x, i) => [i === 7 ? "NaN" : bell(x, 500)])])],
    ["a voltammogram", "a.csv", lines([["Potential (V)", "Current (mA)"], ...[...X, ...[...X].reverse()].map((x, i) => [x / 1000, (i < 41 ? 1 : -1) * bell(x, 600)])])],
  ];
  test.each(cases)("%s", async (_, name, text) => {
    const { list, again } = await both(bytes(text), name);
    const plain = ({ warnings: _, recorded, ...s }: Spectrum) => ({ ...s, recorded: { ...recorded } });
    expect(again.map(plain)).toEqual(list.map(plain));
    expect(again.map((s) => s.warnings.length > 0)).toEqual(list.map((s) => s.warnings.length > 0));
  });

  test("a sheet with names over groups of columns", async () => {
    const rows: Cell[][] = [["Sample A", null, null, null], ["Wavelength (nm)", "Absorbance", "PL intensity", "Note"], ...table((x) => [bell(x, 500), bell(x, 600)])];
    const { list, again } = await both(xlsx(rows), "a.xlsx");
    expect(again.map((s) => [s.name, s.kind, s.xUnit, [...s.y]])).toEqual(list.map((s) => [s.name, s.kind, s.xUnit, [...s.y]]));
  });
});

describe("what the user says", () => {
  const text = lines([["Pos", "P", "Q", "Flag"], ...table((x) => [90 - bell(x, 500), 80 - bell(x, 600), 1])]);
  const leaves = [leafOfText(text)];
  const start = (): Way => freshWay(leaves, 0, ",");

  test("it begins with the longest table", () => {
    expect(sepOf(leaves[0])).toBe(",");
    expect(start()).toEqual({ leaf: 0, sep: ",", tables: [{ from: 1, to: 41, titles: 0 }], roles: ["x", "y", "y", "y"], says: {} });
  });

  test("columns that aren\u2019t wanted, and what the others are", () => {
    const traces = readBy(leaves, { ...start(), roles: ["x", "y", "y", ""], says: { 0: "raman", 1: "T" } }, "a.csv");
    expect(traces.map((t) => [t.name, t.xUnit, t.kind, t.xUnitGuessed])).toEqual([["P", "raman", "transmittance", undefined], ["Q", "raman", "other", undefined]]);
    expect(traces[0].yUnit).toBe("%");
    expect(traces[0].x[0]).toBe(400);
  });

  test("a unit changes the numbers as its title would", () => {
    const [t] = readBy(leaves, { ...start(), roles: ["x", "y", "", ""], says: { 0: "mV", 1: "uA" } }, "a.csv");
    expect([t.kind, t.xUnit, t.yUnit]).toEqual(["cv", "V", "A"]);
    expect(t.x[0]).toBeCloseTo(0.4, 12);
    expect(t.y[0]).toBeCloseTo((90 - bell(400, 500)) * 1e-6, 12);
    const [d] = readBy(leaves, { ...start(), roles: ["x", "y", "", ""], says: { 0: "us", 1: "counts" } }, "a.csv");
    expect([d.kind, d.xUnit, d.x[0]]).toEqual(["decay", "ns", 400000]);
  });

  test("something else stays what it is, without a guess", () => {
    const [t] = readBy(leaves, { ...start(), roles: ["x", "y", "", ""], says: { 0: "other" } }, "a.csv");
    expect([t.kind, t.xUnit, t.xTitle, t.yTitle, t.xUnitGuessed]).toEqual(["other", "other", "Pos", "P", undefined]);
  });

  test("a column of errors belongs to the readings on its left, unless its title says otherwise", () => {
    const c = Array.from({ length: 6 }, (_, i) => i + 1);
    const leaf = [leafOfText(lines([["c (mM)", "Yield (%)", "SD", "SEM", "n"], ...c.map((v) => [v, 50 + v, v / 10, v / 20, 3])]))];
    const way = freshWay(leaf, 0, ",");
    expect(way.roles).toEqual(["x", "y", "e", "", ""]);
    const read = (roles: Way["roles"], says: Way["says"] = {}, l = leaf) => readBy(l, { ...way, roles, says }, "a.csv").map((t) => [t.name, t.errors?.[5], t.given, t.at!.errors]);
    expect(read(way.roles)).toEqual([["a", 0.6, "sd", 2]]);
    // the other column of errors, one that is a reading after all, and another kind
    expect(read(["x", "y", "", "e", ""])).toEqual([["a", 0.3, "se", 3]]);
    expect(read(["x", "y", "y", "", ""])).toEqual([["Yield (%)", undefined, undefined, undefined], ["SD", undefined, undefined, undefined]]);
    expect(read(["x", "y", "e", "", ""], { 2: "ci" })).toEqual([["a", 0.6, "ci", 2]]);
    const plain = [leafOfText(lines([["c", "Dots", "Rods", "p", "q"], ...c.map((v) => [v, 50 + v, 60 + v, v / 10, v / 20])]))];
    expect(read(["x", "y", "y", "e", "e"], {}, plain)).toEqual([["Dots", 0.6, undefined, 3], ["Rods", 0.3, undefined, 4]]);
    expect(read(["x", "y", "e", "", ""], {}, plain)).toEqual([["a", 62 + 4, undefined, 2]]);
  });

  test("a column can hold the names of the readings", async () => {
    const sheet = (await leavesOf(xlsx([["c (mM)", "Yield (%)", "Vial"], ...[5, 3, 1].map((c, i): Cell[] => [c, 50 + i, "ABC"[i]])]), "a.xlsx"))!;
    const way: Way = { leaf: 0, sep: "\t", tables: [{ from: 1, to: 3, titles: 0 }], roles: ["x", "y", "n"], says: {} };
    expect(readBy(sheet, way, "a.xlsx").map((t) => [[...t.x], t.called, t.at!.names])).toEqual([[[1, 3, 5], ["C", "B", "A"], 2]]);
    expect(readBy(sheet, { ...way, roles: ["x", "y", ""] }, "a.xlsx")[0].called).toBeUndefined();
  });

  test("a column of positions counts for the readings on its right", () => {
    const pairs = [leafOfText(lines([["a", "b", "c", "d"], ...table((x) => [1 + bell(x, 500), x + 5, 2 + bell(x, 600)])]))];
    const traces = readBy(pairs, { ...freshWay(pairs, 0, ","), roles: ["x", "y", "x", "y"] }, "a.csv");
    expect(traces.map((t) => t.x[0])).toEqual([400, 405]);
  });

  test("a decimal comma that could be a mark between thousands", async () => {
    const unsure = X.map((x, i) => `${x}\t1,${200 + i}`).join("\n");
    const [t] = await auto(unsure, "a.txt");
    expect(t.y[0]).toBe(1200);
    expect(t.warnings[0]).toContain("How it was read");
    const l = [leafOfText(unsure)];
    expect(readBy(l, { ...freshWay(l, 0, "\t"), decimal: "," }, "a.txt")[0].y[0]).toBe(1.2);
  });

  test("only some of the lines", () => {
    const [t] = readBy(leaves, { ...start(), tables: [{ from: 11, to: 20, titles: 0 }], roles: ["x", "y", "", ""] }, "a.csv");
    expect([t.x.length, t.x[0], t.x[9]]).toEqual([10, 500, 590]);
  });

  test("a column of readings alone, with positions that are counted", async () => {
    const one = `Intensity\n${X.map((x) => bell(x, 500).toFixed(4)).join("\n")}`;
    await expect(auto(one, "a.txt")).rejects.toThrow("No columns of numbers");
    const l = (await leavesOf(bytes(one), "a.txt"))!;
    const way = startWith(l);
    expect(way).toMatchObject({ roles: ["y"], even: { first: 1, step: 1 }, tables: [{ from: 1, to: 41, titles: 0 }] });
    const [t] = readBy(l, { ...way, even: { first: 400, step: 10 } }, "a.txt");
    expect([...t.x]).toEqual(X);
    expect(t.kind).toBe("emission");
  });

  test("a column of a sheet that is the same everywhere is only read when it is asked for", async () => {
    const { list, leaves, way, again } = await both(xlsx([["Wavelength (nm)", "Dots", "Blank"], ...table((x) => [bell(x, 500), 1])]), "a.xlsx");
    expect([list, again].map((l) => l.map((s) => s.name))).toEqual([["Dots"], ["Dots"]]);
    expect(way.roles).toEqual(["x", "y", ""]);
    expect(readBy(leaves, { ...way, roles: ["x", "y", "y"] }, "a.xlsx").map((s) => [s.name, s.y[5]])).toEqual([["Dots", bell(450, 500)], ["Blank", 1]]);
  });

  test("a second table that was left out", async () => {
    const two = `${text}\n\nTime;Temperature\n\n${lines([["Pos", "A"], ...table((x) => [bell(x, 700)])])}`;
    const [t] = await auto(two);
    expect(t.warnings.join()).toContain("Another table");
    const l = [leafOfText(two)];
    const tables = tablesOf(l[0], ",");
    expect(tables.map((q) => [q.from, q.to, q.width])).toEqual([[1, 41, 4], [46, 86, 2]]);
    const traces = readBy(l, freshWay(l, 0, ",", tables[1]), "a.csv");
    expect(traces.map((q) => q.y[30])).toEqual([1]);
  });

  test("two tables that are alike give a trace each, with a number", () => {
    const l = [leafOfText(`${text}\n\n${text}`)];
    const tables = tablesOf(l[0], ",");
    const traces = readBy(l, { ...freshWay(l, 0, ","), tables, roles: ["x", "y", "", ""] }, "a.csv");
    expect(traces.map((t) => t.name)).toEqual(["a 1", "a 2"]);
  });

  test("lines without a position are left out, and that is said", () => {
    const l = [leafOfText(lines([["Pos", "A"], ...table((x) => [bell(x, 500)]).flatMap((r, i): (string | number)[][] => (i === 20 ? [["Lamp changed"], r] : [r]))]))];
    const [t] = readBy(l, freshWay(l, 0, ","), "a.csv");
    expect(t.x.length).toBe(41);
    expect(t.warnings.join()).toContain("Lamp changed");
  });

  test("lines that are cut from a table are named, also in the next file like it", () => {
    const standards = [[0, 0.002], [50, 0.121], [100, 0.24], [150, 0.36], [200, 0.474], [300, 0.712]];
    const text = (rows: number[][]) => lines([["Concentration (uM)", "Absorbance"], ...rows]);
    const l = [leafOfText(text(standards))];
    const whole = freshWay(l, 0, ",");
    const cut = (from: number, to: number) => readBy(l, { ...whole, tables: [{ from, to, titles: 0 }] }, "a.csv")[0];
    expect(cut(1, 6).warnings.filter(isCut)).toEqual([]);
    expect(cut(1, 4).x.length).toBe(4);
    expect(cut(1, 4).warnings).toEqual(["The last 2 lines of the table were left out: \u201c200,0.474\u201d and \u201c300,0.712\u201d."]);
    expect(cut(2, 5).warnings).toEqual(["The first line of the table was left out: \u201c0,0.002\u201d.", "The last line of the table was left out: \u201c300,0.712\u201d."]);
    // many lines by the first and the last of them
    const long = [leafOfText(lines([["Time (s)", "Absorbance"], ...X.map((x) => [x, bell(x, 500)])]))];
    const [late] = readBy(long, { ...freshWay(long, 0, ","), tables: [{ from: 21, to: 41, titles: 0 }] }, "b.csv");
    expect(late.warnings[0]).toMatch(/^The first 20 lines of the table were left out, from \u201c400,0\.00\d+\u201d to \u201c590,/);
    // who opens the next file set nothing, and is told
    const kept = keptFrom(l, { ...whole, tables: [{ from: 1, to: 4, titles: 0 }] }, "a.csv")!;
    const next = [leafOfText(text([...standards, [400, 0.95]]))];
    const [way] = wayFor(next, "b.csv", [kept])!;
    expect(readBy(next, way, "b.csv")[0].warnings).toEqual(["The last 2 lines of the table were left out, as in a.csv: \u201c300,0.712\u201d and \u201c400,0.95\u201d."]);
  });

  test("titles with blanks in them, where blanks part the cells", () => {
    const l = leafOfText(`Wavelength (nm) Absorbance\n${X.map((x) => `${x} ${bell(x, 500)}`).join("\n")}`);
    expect(titlesAt(l, 0, " ", 2)).toEqual(["Wavelength (nm)", "Absorbance"]);
    expect(cellsAt(l, 1, " ")).toEqual(["400", String(bell(400, 500))]);
  });
});

describe("which files can be read by hand", () => {
  test("texts and workbooks, and nothing else", async () => {
    expect(await leavesOf(bytes("1 2\n2 3\n3 4\n"), "a.txt")).toHaveLength(1);
    expect(await leavesOf(xlsx([["a", "b"], [1, 2], [2, 3], [3, 4]] as Cell[][]), "a.xlsx")).toHaveLength(1);
    expect(await leavesOf(bytes("no numbers here"), "a.txt")).toBeNull();
    expect(await leavesOf(bytes('{"app":"quantaplot","traces":[\n1,\n2,\n3]}'), "a.quantaplot")).toBeNull();
    expect(await leavesOf(bytes("<svg>\n1 2\n2 3\n3 4\n</svg>"), "a.svg")).toBeNull();
    expect(await leavesOf(Uint8Array.of(1, 0, 2, 0, 0, 0, 9), "a.bin")).toBeNull();
  });
});

describe("the next file like it", () => {
  const file = (names: string[], from = 400, head = 1) => `${"Made up\n".repeat(head)}${lines([["Pos", ...names, "Flag"], ...X.map((_, i) => [from + 10 * i, ...names.map((_, k) => 90 - bell(400 + 10 * i, 500 + 50 * k)), 1])])}`;
  const first = [leafOfText(file(["A 1", "B 1"]))];
  const said: Way = { ...freshWay(first, 0, ","), roles: ["x", "y", "y", ""], says: { 0: "raman" } };
  const kept = keptFrom(first, said, "first.csv")!;

  test("is known by its titles, wherever they stand and whatever the samples are called", () => {
    const next = [leafOfText(file(["C 7", "Something"], 900, 6))];
    const [way] = wayFor(next, "next.txt", [kept])!;
    expect(way).toMatchObject({ roles: ["x", "y", "y", ""], says: { 0: "raman" }, tables: [{ from: 7, to: 47, titles: 6 }] });
    expect(readBy(next, way, "next.txt").map((t) => [t.name, t.xUnit])).toEqual([["C 7", "raman"], ["Something", "raman"]]);
  });

  test("other titles or another number of columns are another kind of file", () => {
    expect(wayFor([leafOfText(file(["A 1"]))], "next.csv", [kept])).toBeNull();
    expect(wayFor([leafOfText(file(["A 1", "B 1"]).replace("Pos", "Wavelength (nm)"))], "next.csv", [kept])).toBeNull();
    expect(wayFor([leafOfText(file(["A 1", "B 1"]).replace("Flag", "Temperature"))], "next.csv", [kept])).toBeNull();
  });

  test("without titles it takes the ending and about the same positions", () => {
    const bare = (from: number) => [leafOfText(X.map((_, i) => `${from + 10 * i} ${bell(400 + 10 * i, 500)}`).join("\n"))];
    const k = keptFrom(bare(1200), { ...freshWay(bare(1200), 0, " "), says: { 0: "raman" } }, "a.txt")!;
    expect(k.range).toEqual([1200, 1600]);
    expect(wayFor(bare(1250), "b.txt", [k])).toHaveLength(1);
    expect(wayFor(bare(1250), "b.csv", [k])).toBeNull();
    expect(wayFor(bare(400), "b.txt", [k])).toBeNull();
  });

  test("lines that were left out are left out again, and that is said", () => {
    const [t] = said.tables;
    const next = [leafOfText(file(["C", "D"], 400, 3))];
    const like = (from: number, to: number, later = false) => {
      const k = keptFrom(first, { ...said, tables: [{ ...t, from: t.from + from, to: t.to - to }] }, "a.csv")!;
      const [way] = wayFor(next, "b.csv", [later ? forLater(k) : k])!;
      // which lines they are is tested above
      return [way.tables, readBy(next, way, "b.csv")[1].warnings.map((w) => w.replace(/:.*/, ""))];
    };
    expect(like(2, 3)).toEqual([[{ from: 6, to: 41, titles: 3 }], ["The first 2 lines of the table were left out, as in a.csv", "The last 3 lines of the table were left out, as in a.csv"]]);
    expect(like(0, 1)).toEqual([[{ from: 4, to: 43, titles: 3 }], ["The last line of the table was left out, as in a.csv"]]);
    expect(like(0, 0)).toEqual([[{ from: 4, to: 44, titles: 3 }], []]);
    // those at the end belong to the readings of one file, and the next one has others there
    expect(like(2, 3, true)).toEqual([[{ from: 6, to: 44, titles: 3 }], ["The first 2 lines of the table were left out, as in a.csv"]]);
  });

  test("the newest counts, and one that was kept as text can be used", () => {
    const other = { ...kept, says: { 0: "eV" } };
    const both = JSON.parse(JSON.stringify([kept, other])) as (typeof kept)[];
    expect(wayFor(first, "a.csv", both)![0].says).toEqual({ 0: "eV" });
  });

  test("a workbook with another table in it is left to the reader", async () => {
    const rows: Cell[][] = [["Pos", "A", "Flag"], ...table((x) => [bell(x, 500), 1])];
    const one = (await leavesOf(xlsx(rows), "a.xlsx"))!;
    const k = keptFrom(one, { ...freshWay(one, 0, "\t"), roles: ["x", "y", ""] }, "a.xlsx")!;
    expect(wayFor(one, "b.xlsx", [k])).toHaveLength(1);
    const strange = { title: "Other", lines: lines(table((x) => [x * 2]), "\t").split("\n") };
    expect(wayFor([...one, strange], "b.xlsx", [k])).toBeNull();
  });

  test("one column of numbers is known by its title", () => {
    const one = [leafOfText(`Intensity\n${X.join("\n")}`)];
    const k = keptFrom(one, { ...startWith(one), even: { first: 300, step: 2 } }, "a.txt")!;
    expect(wayFor([leafOfText(`x\nIntensity\n${X.join("\n")}`)], "b.txt", [k])![0]).toMatchObject({ even: { first: 300, step: 2 }, tables: [{ from: 2, to: 42, titles: 1 }] });
    expect(wayFor([leafOfText(`Mass\n${X.join("\n")}`)], "b.txt", [k])).toBeNull();
  });
});
