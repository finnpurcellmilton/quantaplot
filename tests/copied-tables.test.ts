import { describe, expect, it } from "vitest";
import { toCsv } from "../src/core/csv";
import { copiedTable } from "../src/core/docx";
import { cellText, columnsOf, headOf } from "../src/core/many";
import { csvOf, sheetOf, tabbed, type Table } from "../src/core/tables";
import { openFile } from "../src/readers";
import { fromPage, namedIn } from "../src/readers/named";

/* A table on its way to a spreadsheet: as a file, as plain text, and as the formatted copy that Excel takes first. */

const table: Table = {
  head: ["Sample", "\u03c4_{1}, ns", "Share of the light", "k_{r}, \u03bcs^{\u22121}", "Peak (V)"],
  rows: [
    ["-OH", "13.00 \u00b1 0.02", "45.0%", "(6.01 \u00b1 0.06) \u00d7 10^{\u22126}", "\u22123.20"],
    ["[Ru(bpy)_{3}]Cl_{2}", "\u2014", "7%", "1.679 \u00d7 10^{5}", "440"],
  ],
};

describe("a table for a spreadsheet", () => {
  it("has numbers with all the figures of the page, errors in a column of their own, and nothing for a dash", () => {
    expect(sheetOf(table)).toEqual([
      ["Sample", "\u03c41, ns", "\u00b1 \u03c41, ns", "Share of the light", "kr, \u03bcs\u22121", "\u00b1 kr, \u03bcs\u22121", "Peak (V)"],
      ["-OH", "13.00", "0.02", "45.0%", "6.01e-6", "6e-8", "-3.20"],
      ["[Ru(bpy)3]Cl2", "", "", "7%", "1.679e5", "", "440"],
    ]);
    // what is no single number stays as it is written
    expect(sheetOf({ head: ["Peaks"], rows: [["12.3 \u00b1 2.1 (98%), 45"], ["> 2.1 \u00d7 10^{5}"], ["450.0*"], ["\u2013"], ["(3.0 \u00b1 0.2)"]] }).flat()).toEqual(["Peaks", "12.3 \u00b1 2.1 (98%), 45", "> 2.1 \u00d7 10^5", "450.0*", "", "(3.0 \u00b1 0.2)"]);
  });

  it("has no marks for italics, which only Word gets", () => {
    const t: Table = { head: ["Sample", "Overlap ~{J} (M^{\u22121} cm^{\u22121} nm^{4})", "~{\u03c4}_{1} (ns)"], rows: [["A", "3.1 \u00d7 10^{15}", "12.0 \u00b1 0.1"]] };
    expect(sheetOf(t)[0]).toEqual(["Sample", "Overlap J (M\u22121 cm\u22121 nm4)", "\u03c41 (ns)", "\u00b1 \u03c41 (ns)"]);
    const [forWord, forExcel] = copiedTable(t).split("<![endif]--><![if !supportFields]>");
    expect(forWord).toContain("Overlap <i>J</i> (M<sup>");
    expect(forWord + forExcel).not.toContain("~{");
    expect(forExcel).toContain(">Overlap J (M");
  });

  it("has the numbers of many files as they stand on the page", () => {
    const outcome = (...results: [string, string][]) => ({ results: results.map(([name, value]) => ({ name, value })), doubts: [] });
    const columns = columnsOf([[outcome(["R", "52.10 \u00b1 0.05 \u03a9"], ["Q", "(6.01 \u00b1 0.06) \u00d7 10^{\u22126} S s^{n}"])], [outcome(["R", "54.00 \u03a9"])]]);
    const rows = ["A_{1}", "B, wet"].map((n, i) => [n, ...columns.map((c) => cellText(c.cells[i]) || "\u2014")]);
    const sheet = sheetOf({ head: ["Sample", ...columns.map(headOf)], rows, remarks: ["", 'Look at "it".'] });
    expect(sheet).toEqual([["Sample", "R (\u03a9)", "\u00b1 R (\u03a9)", "Q (S sn)", "\u00b1 Q (S sn)", "Remarks"], ["A1", "52.10", "0.05", "6.01e-6", "6e-8", ""], ["B, wet", "54.00", "", "", "", 'Look at "it".']]);
    expect(csvOf(sheet).split("\r\n")[2]).toBe('"B, wet",54.00,,,,"Look at ""it""."');
    expect(sheetOf({ head: ["Sample"], rows, remarks: ["", ""] })[0]).not.toContain("Remarks");
  });

  it("has what there is to check about all of it below, and what was worked out from the rows not at all", () => {
    const all = sheetOf({ ...table, doubts: ["For all: the end was cut off."], foot: [["Mean", "13.00"]] });
    expect(all.slice(3)).toEqual([[""], ["[Check: For all: the end was cut off.]"]]);
  });

  it("keeps a row together as plain text, whatever is in a name", () => {
    expect(tabbed([["Two\nlines", "a\tb", "1.0"], ["C", "", "2"]])).toBe("Two lines\ta b\t1.0\nC\t\t2");
  });

  it("is copied with numbers for Excel, and as it looks on paper for Word", () => {
    const html = copiedTable({ ...table, doubts: ["For all: the end was cut off."] });
    const [, word, others] = /<!--\[if supportFields\]>(.*)<!\[endif\]--><!\[if !supportFields\]>(.*)<!\[endif\]>/s.exec(html)!;
    expect(html).toContain('xmlns:x="urn:schemas-microsoft-com:office:excel"');
    expect(word).toContain(">13.00 \u00b1 0.02</p>");
    expect(word).toContain("[Ru(bpy)<sub>3</sub>]Cl<sub>2</sub>");
    expect(word).toContain("background:yellow");
    expect(word).not.toContain("x:num");
    const cell = (of: string) => (others.match(/<td[^>]*>[^<]*<\/td>/g) ?? []).find((c) => c.endsWith(`>${of}</td>`))!;
    // seen in Excel 16: 13.00, 45.0%, 1.679E+05, 6E-08 and 440
    expect(cell("13.00")).toMatch(/ x:num="13" style="mso-number-format:'0\.00';/);
    expect(cell("45.0%")).toMatch(/ x:num="0\.45" style="mso-number-format:'0\.0%';/);
    expect(cell("1.679e5")).toMatch(/ x:num="167900" style="mso-number-format:'0\.000E\+00';/);
    expect(cell("6e-8")).toMatch(/ x:num="6E-8" style="mso-number-format:'0E\+00';/);
    expect(cell("-3.20")).toContain(' x:num="-3.2"');
    expect(cell("440")).toContain(' x:num="440"');
    expect(cell("440")).not.toContain("mso-number-format");
    // text stays text, whatever Excel would make of it
    for (const s of ["-OH", "[Ru(bpy)3]Cl2", "Sample", "[Check: For all: the end was cut off.]"]) expect(cell(s)).toContain("mso-number-format:'\\@'");
  });
});

describe("names that a spreadsheet takes for something else", () => {
  const names = ["-OH", "=1+1", "+Cu(II) blank", "@pH 7", "2-1", "10/12", "Dec 12", "Sept-2", "001", "Dots A", "CdSe, 5 min", '=HYPERLINK("x")'];
  /** What Excel 16 makes a formula, an error or a date of. All of it stays text with a space in front. */
  const taken = (cell: string) => /^"?(?:[=+\-@]|\d+[-/:]\d|(?:Dec|Sept)[- ]\d)/.test(cell) && !/^-?[\d.]+(e-?\d+)?$/.test(cell);
  const first = (csv: string) => csv.split("\r\n").map((l) => l.split(",")[0]);
  const open = async (csv: string) => {
    const got = await openFile(new TextEncoder().encode(`\ufeff${csv}`), "figure.csv");
    return "traces" in got ? got.traces : [];
  };

  it("have a space in front, and numbers none", () => {
    expect(csvOf([["-OH", "-0.5", "\u22120.5", "-3.20", "1.679e5", "+0.5", "45.0%", "1-butanol", "2-1", "560.0"]])).toBe(" -OH,-0.5,\u22120.5,-3.20,1.679e5,+0.5,45.0%,1-butanol, 2-1,560.0");
    expect(tabbed([["=1+1", "-0.5"]])).toBe(" =1+1\t-0.5");
    // a month and a number are a date to Excel, and other words that begin alike aren't
    expect(csvOf([["Dec 12", "may 5", "MARCH1", "September/2", "Decane 1", "Mark 2", "May", "Octane"]])).toBe(" Dec 12, may 5, MARCH1, September/2,Decane 1,Mark 2,May,Octane");
  });

  it("are marked as text in what is copied, and have a space where the browser takes the marks out", () => {
    const cells = (cleaned: boolean) => (copiedTable({ head: ["Sample", "Potential (V)"], rows: names.map((n) => [n, "\u22120.50"]) }, cleaned).split("<![if !supportFields]>")[1].match(/<td[^>]*>[^<]*(?=<\/td>)/g) ?? []).slice(2);
    const text = (c: string) => c.replace(/^<td[^>]*>/, "").replaceAll("&quot;", '"');
    expect(cells(false).filter((_, i) => i % 2 === 0).map(text)).toEqual(names);
    for (const c of cells(false).filter((_, i) => i % 2 === 0)) expect(c).toContain("mso-number-format:'\\@'");
    // the table for Word too, or they are lost when somebody pastes the text for a paper into Excel
    const word = copiedTable({ head: ["Sample", "Potential (V)"], rows: names.map((n) => [n, "0.50"]) }).split("<![if !supportFields]>")[0].match(/<td[^>]*>/g)!.slice(2);
    expect(word.map((c) => c.includes("mso-number-format:'\\@'"))).toEqual(names.flatMap(() => [true, false]));
    const cleaned = cells(true).map(text);
    expect(cleaned.filter(taken)).toEqual([]);
    expect(cleaned.filter((_, i) => i % 2 === 0).map((c) => c.replace("&nbsp;", ""))).toEqual(names);
    expect(cleaned.filter((_, i) => i % 2)).toEqual(names.map(() => "-0.50"));
  });

  it("come back from a table with names down the side", async () => {
    const t: Table = { head: ["Sample", "Yield (%)", "Share"], rows: names.map((n, i) => [n, `${10 + ((7 * i) % 10)}.0`, `0.${i}0`]), doubts: ["For all: the end was cut off."] };
    const csv = csvOf(sheetOf(t));
    expect(first(csv).filter(taken)).toEqual([]);
    const traces = await open(csv);
    expect(traces.map((s) => s.name)).toEqual(["Yield (%)", "Share"]);
    for (const s of traces) expect(s.cells!.map((c) => c.name)).toEqual(names);
    expect(Array.from(traces[0].y)).toEqual(names.map((_, i) => 10 + ((7 * i) % 10)));
  });

  it("stay as they are in a bar chart of the table", () => {
    const t = namedIn(fromPage([["Sample", "001", "1.50", "blank", "control", "Dots A"], ["Yield (%)", "10.0", "20.0", "30.0", "40.0", "50.0"], ["\u00b1", "1", "", "2", "2", "3"]]))!;
    expect(t.series[0].cells.map((c) => `${c.name}: ${c.values.join()} (${c.error ?? "no error"})`)).toEqual(["001: 10 (1)", "1.50: 20 (no error)", "blank: 30 (2)", "control: 40 (2)", "Dots A: 50 (3)"]);
  });

  it("come back from the file of a figure, as curves and as bars", async () => {
    const x = Float64Array.from({ length: 30 }, (_, i) => 400 + 10 * i);
    const y = x.map((v) => Math.exp(-(((v - 520) / 40) ** 2)) - 0.5);
    const curves = toCsv({ series: names.map((label) => ({ label, color: "", dash: "", x, y })), xLabel: "Wavelength (nm)", yLabel: "Absorbance" });
    expect(curves.split("\r\n")[0].split(",").filter(taken)).toEqual([]);
    expect(curves.split("\r\n")[2]).toMatch(/^400,-0\.49987659,/);
    expect((await open(curves)).map((s) => s.name)).toEqual(names);
    const bars = toCsv({ series: [], xLabel: "", yLabel: "Potential (V)", named: [{ label: "Dots", cells: names.map((name, i) => ({ name, values: [-0.5 - i] })) }], order: names });
    expect(first(bars).filter(taken)).toEqual([]);
    const [s] = await open(bars);
    expect(s.cells!.map((c) => c.name)).toEqual(names);
    expect(Array.from(s.y)).toEqual(names.map((_, i) => -0.5 - i));
  });
});
