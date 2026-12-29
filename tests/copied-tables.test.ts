import { describe, expect, it } from "vitest";
import { copiedTable } from "../src/core/docx";
import { cellText, columnsOf, headOf } from "../src/core/many";
import { csvOf, sheetOf, tabbed, type Table } from "../src/core/tables";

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
