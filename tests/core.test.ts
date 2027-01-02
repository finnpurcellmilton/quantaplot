import { describe, expect, it } from "vitest";
import { highestIn, offLog, renderFigure, type FigureOptions, type Series } from "../src/core/figure";
import { asOffset, markup, textWidth } from "../src/core/ink";
import { headedLabel, saysWhat, unitsApart } from "../src/core/labels";
import { fitNames, layNames, menuNames } from "../src/core/names";
import { setDpi } from "../src/core/png";
import { area, forCurves, normaliser, toUnit, valueAt } from "../src/core/process";
import { ticks } from "../src/core/ticks";
import type { Spectrum } from "../src/core/types";
import { convertX } from "../src/core/units";
import { example } from "../src/example";
import { isMeasured } from "../src/readers/named";

const spectrum = (kind: Spectrum["kind"], f: (nm: number) => number): Spectrum => {
  const x = Float64Array.from({ length: 2001 }, (_, i) => 400 + i * 0.2);
  return { name: "s", source: "s", kind, x, y: x.map(f), xUnit: "nm", yUnit: "", warnings: [] };
};
const gauss = (nm: number) => Math.exp(-(((nm - 600) / 30) ** 2));

describe("units", () => {
  it("converts between nm, eV and wavenumber", () => {
    expect(convertX(500, "nm", "eV")).toBeCloseTo(2.479684, 6);
    expect(convertX(500, "nm", "cm-1")).toBe(20000);
    expect(convertX(convertX(633, "nm", "eV"), "eV", "nm")).toBeCloseTo(633, 9);
    // 1 eV is 8065.544 cm⁻¹
    expect(convertX(1, "eV", "cm-1")).toBeCloseTo(8065.544, 3);
  });

  it("keeps the area of an emission band when it is drawn against energy", () => {
    const s = spectrum("emission", gauss);
    for (const u of ["eV", "cm-1"] as const) expect(area(toUnit(s, u)) / area(s)).toBeCloseTo(1, 4);
  });

  it("moves an emission peak to lower energy but leaves absorbance values alone", () => {
    const top = (p: { x: Float64Array; y: Float64Array }) => p.x[p.y.indexOf(Math.max(...p.y))];
    const e600 = convertX(600, "nm", "eV");
    expect(top(toUnit(spectrum("emission", gauss), "eV"))).toBeLessThan(e600 - 0.004);
    expect(top(toUnit(spectrum("absorption", gauss), "eV"))).toBeCloseTo(e600, 6);
  });
});

describe("normalising", () => {
  const p = { x: Float64Array.of(1, 2, 3, 4), y: Float64Array.of(1, 4, 2, 8) };
  it("uses only what is in view", () => {
    expect(normaliser(p, "absorption", "max")).toBe(8);
    expect(normaliser(p, "absorption", "max", [1, 3])).toBe(4);
  });
  it("interpolates", () => {
    expect(valueAt(p, 1.5)).toBe(2.5);
    expect(valueAt(p, 5)).toBeNaN();
    expect(normaliser(p, "absorption", "at", undefined, 1.5)).toBe(2.5);
    expect(area(p, [1.5, 2])).toBeCloseTo(1.625, 12);
  });
  it("uses the size of a negative CD band", () => {
    expect(normaliser({ x: p.x, y: Float64Array.of(1, -9, 2, 3) }, "cd", "max")).toBe(9);
  });
  it("divides both sweeps of a voltammogram by one number, as it would be torn where it turns", () => {
    expect(forCurves([2, 5, null, 4], ["first", "first", "second", undefined])).toEqual([5, 5, null, 4]);
  });
  it("refuses to divide by nothing or turn a trace upside down", () => {
    const low = { x: p.x, y: Float64Array.of(-1, -2, 0, -1) };
    expect(normaliser(low, "absorption", "max")).toBeNull();
    expect(normaliser(low, "absorption", "at", undefined, 2)).toBeNull();
  });
});

it("titles an axis with the headings of its columns only where they say what was measured", () => {
  const over = (...heads: string[]) => headedLabel(heads, "none");
  expect(over("Band edge [eV]")).toBe("Band edge [eV]");
  expect(over("Conversion (%)", "Selectivity (%)")).toBe("Conversion, selectivity (%)");
  expect(over("PL QY (%)", "Absorptance (%)", "Yield (%)")).toBe("Value (%)");
  expect(over("Yield (%) run 1", "Yield (%) run 2", "Yield (%) run 3")).toBe("Yield (%)");
  expect(over("CuInS2 in H2O (uM)", "TiO2 in H2O without CO2 (uM)")).toBe("Value (uM)");
  expect(over("Emission maximum (nm)", "PLQY (%)")).toBe("Value (mixed units)");
  expect(over("Conversion (%)", "Activity")).toBe("Value");
  for (const heads of [["Core", "Core/shell"], ["Yield (%)", ""], []]) expect(over(...heads)).toBeUndefined();
  expect(headedLabel(["Zeta potential (mV)"], "max")).toBe("Normalised zeta potential");
  expect(headedLabel(["Conversion (%)", "Selectivity (%)"], "max")).toBe("Normalised conversion, selectivity");
  expect(unitsApart(["Emission maximum (nm)", "PLQY (%)", ""])).toBe(true);
  expect(unitsApart(["Conversion (%)", "Selectivity (%)", "Activity"])).toBe(false);
  const says = (head: string, spectrum = false) => saysWhat(head, spectrum, isMeasured);
  for (const head of ["CdSe 5 min", "Dots", "Sample 3", ""]) expect([head, says(head), says(head, true)]).toEqual([head, false, false]);
  for (const head of ["pH", "A/A0", "ln(C/C0)", "Abs 412 nm", "Temperature"]) expect([head, says(head), says(head, true)]).toEqual([head, true, false]);
  for (const head of ["Conversion", "Intensity", "Rate (1/s)", "Yield 24 h"]) expect([head, says(head), says(head, true)]).toEqual([head, true, true]);
});

it("chooses round ticks", () => {
  expect(ticks(350, 800, 5)).toMatchObject({ major: [400, 500, 600, 700, 800], decimals: 0 });
  expect(ticks(0, 1.06, 6)).toMatchObject({ major: [0, 0.2, 0.4, 0.6, 0.8, 1], decimals: 1 });
  expect(ticks(0, 0.1, 4)).toMatchObject({ major: [0, 0.025, 0.05, 0.075, 0.1], decimals: 3 });
  // things that are counted have no halves
  expect(ticks(0, 18, 8)).toMatchObject({ major: [0, 2.5, 5, 7.5, 10, 12.5, 15, 17.5] });
  expect(ticks(0, 18, 8, true)).toMatchObject({ major: [0, 5, 10, 15], decimals: 0 });
  expect(ticks(0, 3, 7, true)).toMatchObject({ major: [0, 1, 2, 3], minor: [], decimals: 0 });
});

describe("the figure", () => {
  const options: FigureOptions = {
    widthCm: 8.3, heightCm: 6.3, fontPt: 8, linePt: 1, xLabel: "Wavelength (nm)", yLabel: "Absorbance", xUnit: "nm",
    xReverse: false, yLog: false, legend: "auto", strip: false, background: true,
  };
  const series = (label: string, y: number[]): Series => ({ label, color: "#257de0", dash: "", x: Float64Array.from(y, (_, i) => i), y: Float64Array.from(y) });

  it("has the printed size", () => {
    expect(renderFigure([series("a", [1, 2])], options).svg).toMatch(/^<svg [^>]*width="8.3cm" height="6.3cm"/);
  });

  it("escapes names", () => {
    const { svg } = renderFigure([series(`<script>"&'\u0000`, [1, 2]), series("b", [1, 2])], options);
    expect(svg).not.toContain("<script");
    expect(svg).not.toContain("\u0000");
  });

  it("sets subscripts and leaves underscores in file names", () => {
    const { svg } = renderFigure([series("CuInS_{2}", [1, 2]), series("run_2_b", [1, 2])], options);
    expect(svg).toMatch(/CuInS<tspan [^>]*>2<\/tspan>/);
    expect(svg).toContain("run_2_b");
  });

  it("never writes a number that isn't one", () => {
    const odd = [series("empty", []), series("flat", [3, 3, 3]), series("zero", [0, 0]), series("negative", [-5, -4]), series("gap", [1, NaN, 2])];
    for (const s of odd) {
      for (const yLog of [false, true]) expect(renderFigure([s], { ...options, yLog, strip: true }).svg).not.toMatch(/NaN|Infinity|undefined/);
    }
    expect(renderFigure([], options).svg).not.toMatch(/NaN|Infinity|undefined/);
  });

  it("the zero line stops where a label stands on it", () => {
    const lines = (low: number) => {
      const s = series("a", Array.from({ length: 200 }, (_, i) => (i < 150 ? low : 5)));
      const { svg, geometry: g } = renderFigure([s], { ...options, labels: [{ x: s.x[60], y: low, text: "548 nm" }] });
      const y = Number(/<text [^>]*y="([\d.]+)"[^>]*>548 nm/.exec(svg)![1]);
      return { over: y - g.py(0), pieces: /d="([^"]*)" stroke="#b5b5b5"/.exec(svg)![1].split("M").length - 1 };
    };
    // the foot of the letters lies a little under the line, and then far below it
    const [on, off] = [lines(-0.35), lines(-5)];
    expect(on.over).toBeGreaterThan(1);
    expect(on.over).toBeLessThan(5);
    expect([on.pieces, off.pieces]).toEqual([2, 1]);
  });

  it("keeps the name of a negative band inside the frame", () => {
    const cd = series("CD", Array.from({ length: 200 }, (_, i) => Math.sin(i / 20)));
    const at = Array.from(cd.y).indexOf(Math.min(...cd.y));
    const { svg, geometry: g } = renderFigure([cd], { ...options, labels: [{ x: cd.x[at], y: cd.y[at], text: "548 nm", below: true }] });
    const y = Number(/<text [^>]*y="([\d.]+)"[^>]*>548 nm/.exec(svg)![1]);
    expect(y).toBeGreaterThan(g.py(cd.y[at]));
    expect(y).toBeLessThan(g.bottom);
  });

  it("a label with a subscript keeps clear of the one under it", () => {
    const s = series("a", Array.from({ length: 200 }, () => 1));
    const apart = (name: string) => {
      const [a, b] = renderFigure([s], { ...options, labels: [{ x: s.x[100], y: 1, text: `${name} 79.3` }, { x: s.x[100], y: 1, text: `${name} 77.0` }] }).geometry.labels!;
      return Math.abs(a.y - b.y) / a.height;
    };
    expect(apart("T")).toBeCloseTo(1, 1);
    expect(apart("T_{g}")).toBeGreaterThan(1.15);
  });

  it("never puts the key over the data", () => {
    const wave = (n: number) => Array.from({ length: n }, (_, k) => series(`sample ${k}`, Array.from({ length: 200 }, (_, i) => Math.sin(i / 5 + k))));
    const place = (n: number) => {
      const { svg, geometry: g } = renderFigure(wave(n), options);
      const at = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)">sample/g)].map((m) => [Number(m[1]), Number(m[2])]);
      expect(at).toHaveLength(n);
      return { at, g };
    };
    const few = place(2); // room is made above the data
    for (const [, y] of few.at) expect(y).toBeLessThan(few.g.py(1));
    const many = place(9); // too many for that, so outside
    for (const [x] of many.at) expect(x).toBeGreaterThan(many.g.right);
  });

  it("nor over what lies between two readings: the inside of a column, or a steep line", () => {
    const place = (list: Series[], xRange: [number, number]) => {
      const { svg, geometry: g } = renderFigure(list, { ...options, xRange });
      const [, x, foot] = /<text x="([\d.]+)" y="([\d.]+)">sizes/.exec(svg)!.map(Number);
      return { left: x - 20, right: x + 7 * textWidth(list[0].label), foot, g };
    };
    // the name is too long for the space on either side of the highest column, and all of them are higher than it is at the bottom
    const columns = { ...series("sizes of all 120 particles", [8, 9, 23, 24, 33, 17, 9, 8]), x: Float64Array.from({ length: 8 }, (_, i) => 6 + i / 2), columns: 0.5 };
    const { left, right, foot, g } = place([columns], [6, 10]);
    columns.y.forEach((v, i) => expect(right < g.px(columns.x[i]) || left > g.px(columns.x[i] + 0.5) || foot < g.py(v), `column ${i}`).toBe(true));
    // a line that comes to its end in the corner on the right
    const line = place([{ ...series("sizes", [0, 100]), x: Float64Array.of(5, 10) }, { ...series("b", [2, 2]), x: Float64Array.of(0, 10) }], [0, 10]);
    expect(line.right).toBeLessThan(line.g.px(5));
  });

  it("makes superscripts large enough for the journals", () => {
    const size = (fontPt: number, share = 1) => Number(/font-size="([\d.]+)"/.exec(markup("10^{4}", fontPt * share))![1]);
    // numbers on an axis are 0.92 of the letters: 7 pt at Nature, which allows 5, and 8 pt at Elsevier, which asks for 6
    expect(size(7, 0.92)).toBeGreaterThan(5.2);
    expect(size(8, 0.92)).toBeGreaterThanOrEqual(6);
    expect(size(8)).toBeGreaterThanOrEqual(6);
    // on a slide they are as before
    expect(size(18)).toBeCloseTo(12.96, 2);
  });

  it("breaks a long name into lines, and shortens it only where that isn't enough", () => {
    const acid = ["7.4", "10.0"].map((p) => `CdTe dots with mercaptopropionic acid, pH ${p}`);
    expect(fitNames(acid, 15, 2)).toEqual({ rows: acid.map((n) => ["CdTe dots with", n.slice(15)]), shared: "", cut: [] });
    // without what all begin with, but never without the word before a number
    expect(fitNames(acid, 8, 2)).toMatchObject({ rows: [["pH 7.4"], ["pH 10.0"]], shared: "CdTe dots with mercaptopropionic acid, " });
    expect(fitNames(["film_on_glass_A_washed", "film_on_glass_B_dried"], 4, 2)).toMatchObject({ rows: [["A_", "washed"], ["B_dried"]], shared: "film_on_glass_" });
    // cut, but neither inside a number nor between a letter and what stands under it
    for (let room = 3; room < 16; room += 0.25) {
      const { rows, cut } = fitNames(["Dye 1250.75 mM", "CuInS_{2}/ZnO_{0.5}Te_{0.5}, 10^{-6} M", "\u22125.5 V"], room, 1);
      const [a, b] = rows.map((r) => r.join(""));
      expect(a).toMatch(/^Dye( 1250\.75( m?M?)?)?\u2026$|^Dye 1250\.75 mM$|^Dy?\u2026$/);
      expect(b.replace(/[_^]\{[^{}]*\}/g, "")).not.toMatch(/[{}]/);
      expect(b).not.toMatch(/[SOe]\u2026|10\u2026/);
      for (const i of cut) expect(rows[i][0].endsWith("\u2026")).toBe(true);
      for (const r of rows) expect(textWidth(r[0]) <= room || r[0].length < 7).toBe(true);
    }
    // the same file twice, no name at all, and a minus that belongs to a number
    expect(fitNames(["", ""], 5, 2)).toEqual({ rows: [[""], [""]], shared: "", cut: [] });
    for (let room = 5; room < 12; room += 0.25) expect(fitNames(["at a potential of -0.55 V"], room, 3).rows[0].join("|")).toContain("-0.55");
    for (let room = 8; room < 24; room += 0.5) expect(fitNames(["Nickel catalyst (44 \u00b1 1 mV/decade)"], room, 3).rows[0].join("|")).toContain("(44 \u00b1 1");
  });

  it("cuts names around the place where they differ, wherever that is", () => {
    const told = (names: string[], rows: string[][]) => expect(new Set(rows.map((r) => r.join(" "))).size, rows.join(" | ")).toBe(new Set(names).size);
    const alike = ["01", "02"].map((n) => `CadmiumSelenideSample${n}DissolvedInTolueneStoredColdForThreeDays`);
    const shell = ["280", "310"].map((t) => `CdSe dots with a shell of zinc sulfide made at ${t} C and washed three times with ethanol`);
    // three that part at different places, and more than any figure should have
    const days = ["AlphaMeasuredInTolueneAtRoomTemperatureOnMondayMorning", "AlphaMeasuredInTolueneAtRoomTemperatureOnMondayEvening", "BetaMeasuredInTolueneAtRoomTemperatureOnMondayMorning"].map((n) => `Sample${n}`);
    const many = Array.from({ length: 60 }, (_, i) => `${i % 7 ? shell[0].slice(0, 39) : "Film on glass "} ${200 + i} C, washed three times with ethanol`);
    for (const names of [alike, [...alike, "Rhodamine 6G"], [...shell, "Buffer"], days, many])
      for (let room = 6; room < 20; room += 1.5) {
        for (const lines of [1, 2]) told(names, fitNames(names, room, lines).rows);
        if (names !== many) told(names, layNames(names, { small: 8, wide: 14 * room, left: 40, tall: 70 }).rows);
      }
    expect(fitNames([...alike, "Rhodamine 6G"], 8, 2).rows).toEqual([["\u2026Sample01Di\u2026"], ["\u2026Sample02Di\u2026"], ["Rhodamine 6G"]]);
    // a number keeps the word before it, and the mark for what is left out never has a line of its own
    expect(fitNames([...shell, "Buffer"], 8, 2).rows).toEqual([["\u2026at 280 C and", "washed three ti\u2026"], ["\u2026at 310 C and", "washed three ti\u2026"], ["Buffer"]]);
    expect(menuNames([...shell, "Buffer"])[1]).toMatch(/^\u2026at 310 C and washed/);
    // two batches with two runs each: both have to be seen
    const four = ["A", "B"].flatMap((b) => ["01", "02"].map((r) => `Batch${b}CadmiumSelenideSampleWithZincSulfideShellRun${r}DissolvedInTolueneStoredColdForThreeDays`));
    const dots = ["CdSe", "InP"].flatMap((m) => ["250", "280"].flatMap((t) => ["5", "10"].map((d) => `Quantum dots of ${m} made in octadecene at ${t} C for ${d} min and washed three times with ethanol before use`)));
    for (const names of [four, dots, [...four, ...dots, "Buffer"]])
      for (let room = 8; room < 20; room += 1.5) {
        for (const lines of [1, 2]) if (room * lines > 13) told(names, fitNames(names, room, lines).rows);
        told(names, layNames(names, { small: 8, wide: 24 * room, left: 60, tall: 100 }).rows);
        told(names, menuNames(names).map((n) => [n]));
      }
    expect(menuNames(four)).toEqual(["A", "B"].flatMap((b) => ["01", "02"].map((r) => `Batch${b}Cadmium\u2026Run${r}DissolvedIn\u2026`)));
    expect(menuNames(dots)[2]).toMatch(/CdSe\u2026at 280 C for 5 min/);
    // the same file twice can't be told apart by its name
    expect(new Set(fitNames([alike[0], alike[0], "Rhodamine 6G"], 8, 2).rows.map(String)).size).toBe(2);
  });

  it("shows in a menu where long names differ, because a closed menu cuts their end off", () => {
    // names with room, and long ones that differ from the first letters on, stay as they are
    for (const names of [["CdSe 5 min", "CdSe 10 min"], ["CdSe_ZnS_core_shell_batch_2026-11-14_after_purification", "Rhodamine 6G in ethanol, absorbance below 0.05"], ["one"], ["", ""], []]) expect(menuNames(names)).toEqual(names);
    expect(menuNames(["01", "02"].map((n) => `CdSe_ZnS_core_shell_purified_twice_in_toluene_2027_01_25_run_no_${n}`))).toEqual(["\u2026no_01", "\u2026no_02"]);
    expect(menuNames(["survey spectrum", "Ti 2p region"].map((n) => `TiO_{2}, etched for ten minutes, ${n}`))).toEqual(["\u2026survey spectrum", "\u2026Ti 2p region"]);
    // where what tells them apart takes more room than there is, they stay whole, as a menu that is open has room for them
    let seed = 7;
    const any = <T>(of: T[]): T => of[(seed = (seed * 16807) % 2147483647) % of.length];
    for (let k = 0; k < 300; k++) {
      const sep = any(["", " ", "_", "-", ", "]);
      const word = () => any(["Cadmium", "zinc", "A", "B", "01", "2", "250 C", "run", "Run", "TiO_{2}", "10 min", "washed", "toluene", "x", "CdSe", "2026-11-14"]);
      const names = [...new Set(Array.from({ length: 6 }, () => Array.from({ length: 12 }, word).join(sep)))];
      const frame = Array.from({ length: 12 }, word);
      const near = [...new Set(Array.from({ length: 6 }, () => frame.map((w, i) => (i % 4 === 1 ? word() : w)).join(sep)))];
      for (const list of [names, near]) expect(new Set(menuNames(list)).size, menuNames(list).join(" | ")).toBe(list.length);
    }
    // without a gap to leave words out at, the middle is cut
    const middle = menuNames(["01", "02"].map((n) => `${"abcdefghijklmnopqrstuvwxyz".repeat(2)}${n}`));
    expect(middle[0]).toMatch(/^abc\w+\u2026\w+01$/);
    expect(middle[1]).toMatch(/^abc\w+\u2026\w+02$/);
  });

  it("gives long names more of the width where that hides nothing", () => {
    const at = (c: number, names: string[], more: Partial<FigureOptions> = {}) => renderFigure(names.map((n, k) => series(n, Array.from({ length: 200 }, (_, i) => Math.exp(-(((i - c - 9 * k) / 20) ** 2))))), { ...options, ...more });
    const names = ["Rhodamine 6G absorption", "Rhodamine 6G emission"];
    const words = (svg: string) => [...svg.matchAll(/<text x="[\d.]+" y="[\d.]+">([^<]+)/g)].map((m) => m[1]).filter((t) => /[a-z]{3}/.test(t));
    expect(words(at(20, names).svg)).toEqual(names);
    // data on both sides leave less room, and a corner that was asked for is kept
    const key = words(at(100, names, { legend: "tr" }).svg);
    expect(key.join(" ")).toBe(names.join(" "));
    const files = Array.from({ length: 3 }, (_, i) => `2024-05-12_a-sample-from-the-second-batch-that-was-annealed-for-an-hour_${100 + 50 * i} C`);
    const { svg, geometry } = at(100, files);
    expect(words(svg)).toEqual(["hour_100 C", "hour_150 C", "hour_200 C"]);
    expect(geometry.names).toMatchObject([{ shared: "2024-05-12_a-sample-from-the-second-batch-that-was-annealed-for-an-", cut: [] }]);
  });

  it("counts the readings that a logarithmic axis can't show", () => {
    const colonies: Series[] = [series("a", [900, 40, 0, 0]), series("b", [700, NaN, -1, 5])];
    expect(offLog(colonies, { xLog: false, yLog: false })).toBe(0);
    expect(offLog(colonies, { xLog: false, yLog: true })).toBe(3);
    expect(offLog(colonies, { xLog: true, yLog: false })).toBe(2);
    // one reading that is missing on both axes is one, and what lies outside the part in view isn't missed
    expect(offLog([series("a", [0, 5])], { xLog: true, yLog: true })).toBe(1);
    expect(offLog(colonies, { xLog: false, yLog: true, xRange: [0, 2.5] })).toBe(2);
  });

  it("has enough numbers on a logarithmic axis, all written in the same way", () => {
    const axis = (y: number[], more: Partial<FigureOptions> = {}) => {
      const { svg, geometry: g } = renderFigure([series("a", y)], { ...options, yLog: true, ...more });
      const written = [...svg.matchAll(/text-anchor="end">(.*?)<\/text>/g)].map((m) => m[1].replace(/<tspan dy="-[^>]*>([^<]*)<\/tspan>/g, "^$1").replace(/<[^>]*>|\u200b/g, ""));
      return { written, range: g.yRange };
    };
    // a dye that bleaches from 1 to 0.3: one number doesn't say what the scale is
    const bleached = axis([1, 0.81, 0.62, 0.45, 0.3]);
    expect(bleached.written).toEqual(["0.5", "1"]);
    expect(bleached.range).toEqual([expect.closeTo(0.24, 9), expect.closeTo(1.2, 9)]);
    expect(axis([2.2, 3.1, 4.4]).written).toEqual(["2", "5"]);
    expect(axis([2.7, 3.1, 4.4]).written).toEqual(["3", "4", "5"]);
    expect(axis([11000, 30000, 72000]).written).toEqual(["10^4", "2\u00d710^4", "5\u00d710^4"]);
    // several powers of ten: as before, but as soon as one is written as a power all are
    expect(axis([1, 12, 150, 1800])).toEqual({ written: ["1", "10", "100", "1000"], range: [0.8, 2700] });
    expect(axis([1, 12, 150, 9800]).written).toEqual(["10^0", "10^1", "10^2", "10^3", "10^4"]);
    expect(axis([0.0005, 0.03, 0.4, 0.9]).written).toEqual(["10^\u22123", "10^\u22122", "10^\u22121", "10^0"]);
    expect(axis([0.02, 0.03, 0.4, 0.9]).written).toEqual(["0.1", "1"]);
  });

  it("writes one power of ten for a whole axis, into its title unless somebody typed that", () => {
    const read = (s: string) => s.replace(/<tspan dy="-[^>]*>([^<]*)<\/tspan>/g, "^$1").replace(/<[^>]*>|\u200b/g, "");
    const axis = (y: number[], yLabel: string, more: Partial<FigureOptions> = {}) => {
      const { svg } = renderFigure([series("a", y)], { ...options, yLabel, ...more });
      return { title: read(/rotate\(-90\)"[^>]*>(.*?)<\/text>/.exec(svg)![1]), numbers: [...svg.matchAll(/text-anchor="end">(.*?)<\/text>/g)].map((m) => read(m[1])) };
    };
    expect(axis([0, 90000, 210000], "Intensity (counts)")).toEqual({ title: "Intensity (10^5 counts)", numbers: ["0", "0.5", "1.0", "1.5", "2.0"] });
    expect(axis([0, 8e-7, 2.1e-6], "Current (A)")).toEqual({ title: "Current (10^\u22126 A)", numbers: ["0", "0.5", "1.0", "1.5", "2.0"] });
    expect(axis([-3e-7, 2e-7], "Current (A)").numbers).toEqual(["\u22123", "\u22122", "\u22121", "0", "1", "2"]);
    expect(axis([0, 250000], "Counts").title).toBe("Counts (10^5)");
    expect(axis([0, 250000], "Quantity (cm^{3}(STP) g^{-1})").title).toBe("Quantity (10^5 cm^3(STP) g^\u22121)");
    // a title that somebody typed, or without a place for it, stays, and then every number has the power
    const own = ["0", "0.5\u00d710^5", "1.0\u00d710^5", "1.5\u00d710^5", "2.0\u00d710^5"];
    expect(axis([0, 210000], "Intensity (counts)", { typed: { x: false, y: true, right: false } })).toEqual({ title: "Intensity (counts)", numbers: own });
    for (const title of ["Value (mixed units)", "Yield (10^{3} s)"]) expect(axis([0, 210000], title)).toEqual({ title: read(title.replace(/\^\{3\}/, "^3")), numbers: own });
    // the title of traces that are moved apart has one pair of brackets, with or without a power
    expect(asOffset("Absorbance")).toBe("Absorbance (offset)");
    expect(axis([0, 80000], asOffset("Intensity (a.u.)")).title).toBe("Intensity (a.u., offset)");
    expect(axis([0, 210000], asOffset("Intensity (a.u.)")).title).toBe("Intensity (10^5 a.u., offset)");
    expect(axis([0, 210000], asOffset("Value (mixed units)"))).toEqual({ title: "Value (mixed units, offset)", numbers: own });
    // ordinary numbers stay as they were
    expect(axis([0, 80000], "Counts")).toEqual({ title: "Counts", numbers: ["0", "20000", "40000", "60000", "80000"] });
    expect(axis([0, 0.0008], "Absorbance").numbers.at(-1)).toBe("0.0008");
    // so close together that each number needs five decimals
    expect(axis([1, 1.00004], "Mass (g)", { yRange: [1, 1.00004] }).numbers.slice(0, 2)).toEqual(["1.00000", "1.00001"]);
    const long = renderFigure([{ ...series("a", [1, 2, 3]), x: Float64Array.of(0, 2e6, 4e6), marks: "points" }], { ...options, xLabel: "Time (s)" }).svg;
    expect(read(long)).toContain("Time (10^6 s)");
  });

  it("puts many names into columns, and counts those without a place", () => {
    const peaks = (n: number, more: Partial<FigureOptions> = {}, step = 60 / n) => {
      const { svg, geometry: g } = renderFigure(Array.from({ length: n }, (_, k) => series(`${k} min`, Array.from({ length: 200 }, (_, i) => Math.exp(-(((i - 20 - step * k) / 8) ** 2))))), { ...options, ...more });
      const at = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)">\d+ min/g)].map((m) => [Number(m[1]), Number(m[2])]);
      return { at, g, columns: new Set(at.map(([x]) => x)).size, missing: g.names![0].missing };
    };
    // as before, where one column fits
    expect(peaks(12)).toMatchObject({ columns: 1, missing: 0 });
    // taller than the plot: two columns, not a key that runs through the frame
    for (const legend of ["auto", "tr"] as const) {
      const { at, g, columns, missing } = peaks(15, { legend });
      expect([at.length, columns, missing]).toEqual([15, 2, 0]);
      for (const [x, y] of at) expect(x > g.left && x < g.right && y - 5 > g.top && y < g.bottom).toBe(true);
    }
    // more than the paper holds
    for (const legend of ["auto", "tr", "out"] as const) {
      const { at, g, missing } = peaks(90, { legend });
      expect(at.length + missing!).toBe(90);
      expect(missing).toBeGreaterThan(20);
      expect(at.length).toBeGreaterThan(30);
      for (const [x, y] of at) expect(x < g.width - 25 && y < g.height && y - 5 > g.top).toBe(true);
    }
  });

  it("doesn't let the axis run far beyond the data to make room for the key", () => {
    const wave = (n: number, label = (k: number) => `sample ${k}`) => renderFigure(Array.from({ length: n }, (_, k) => series(label(k), Array.from({ length: 200 }, (_, i) => Math.abs(Math.sin(i / 5 + k))))), options);
    // two names in one column, as always, and four of them two by two
    for (const n of [2, 3, 4]) {
      const { svg, geometry: g } = wave(n);
      const at = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)">sample/g)].map((m) => [Number(m[1]), Number(m[2])]);
      expect(new Set(at.map(([x]) => x)).size).toBe(n > 2 ? 2 : 1);
      for (const [, y] of at) expect(y).toBeLessThan(g.py(1));
      expect(g.yRange[1]).toBeLessThan(1.36);
    }
    // names too long to stand side by side
    expect(wave(3, (k) => `sample ${k} of the second batch, washed`).geometry.yRange[1]).toBeGreaterThan(1.36);
  });

  it("keeps the key on the paper, also beside an axis on the right", () => {
    const wave = (label: string, k: number, right: boolean) => ({ ...series(label, Array.from({ length: 200 }, (_, i) => 5 * k + Math.sin(i / 5 + k))), right });
    for (const [widthCm, more] of [[8.5, ""], [8.5, " from the second batch"], [17, " from the second batch"]] as [number, string][])
      for (const right of [undefined, { label: "Heat flow (W/g)" }]) {
        const { svg, geometry } = renderFigure([0, 1, 2, 3].map((k) => wave(`wood ${k}${more}`, k, k > 1)), { ...options, widthCm, legend: "out", right });
        const words = [...svg.matchAll(/<text x="([\d.]+)" y="[\d.]+">([^<]*[a-z]{3}[^<]*)</g)].filter((m) => Number(m[1]) > geometry.right);
        expect(words.length).toBeGreaterThanOrEqual(4);
        for (const [, x, text] of words) expect(Number(x) + textWidth(text) * 7).toBeLessThan(geometry.width - 2.5);
      }
  });

  it("fits its axis to points that lie far from zero, but not to bars, lines or the readings of a spectrum", () => {
    const range = (y: number[], as: Partial<Series> = { marks: "points" }, more: Partial<FigureOptions> = {}) => renderFigure([{ ...series("a", y), ...as }], { ...options, ...more }).geometry.yRange;
    const near = (a: number, b: number) => [expect.closeTo(a, 9), expect.closeTo(b, 9)];
    expect(range([548, 562, 580])).toEqual(near(545.44, 582.56));
    expect(range([-31, -36, -27], { marks: "both" })).toEqual(near(-36.72, -26.28));
    // error bars take their space too
    expect(range([2, 2.1], { marks: "points", spread: Float64Array.of(0.1, 0.1) })).toEqual(near(1.876, 2.224));
    expect(range([20, 61, 70])[0]).toBe(0);
    for (const [as, more] of [[{}, {}], [{ marks: "points" }, { yZero: true }], [{ marks: "points", bars: { width: 0.5, base: new Float64Array(3), fill: "solid", stacked: false } }, {}]] as [Partial<Series>, Partial<FigureOptions>][]) expect(range([548, 562, 580], as, more)[0]).toBe(0);
    const right = renderFigure([series("b", [1, 2, 1]), { ...series("a", [548, 562, 580]), marks: "points", right: true }], { ...options, right: { label: "nm" } }).geometry.yRight!;
    expect(right[0]).toBeGreaterThan(500);
  });

  it("fits its axes to the readings that count, and lets the others run out of the frame", () => {
    const wall = (label: string, right = false): Series => ({ ...series(label, [10, 10, 0.4, 0.6, 0.1]), counts: [[2, Infinity]], ...(right && { right }) });
    const top = (list: Series[], more: Partial<FigureOptions> = {}) => renderFigure(list, { ...options, ...more }).geometry;
    expect(top([wall("a")]).yRange).toEqual([0, expect.closeTo(0.636, 9)]);
    expect(top([{ ...wall("a"), counts: undefined }]).yRange[1]).toBeCloseTo(10.6, 9);
    expect(top([wall("a")], { yLog: true }).yRange).toEqual([expect.closeTo(0.08, 9), expect.closeTo(0.72, 9)]);
    expect(top([series("b", [1, 2, 3, 2, 1]), wall("a", true)], { right: { label: "Absorbance" } }).yRight![1]).toBeLessThan(1);
    // they are drawn all the same, over the frame
    const { svg, geometry: g } = renderFigure([wall("a")], options);
    const heights = [.../<path d="([^"]+)"[^>]*stroke="#257de0"/.exec(svg)![1].matchAll(/[ML][-\d.]+ ([-\d.]+)/g)].map((m) => Number(m[1]));
    expect(heights).toHaveLength(5);
    expect(heights[0]).toBeLessThan(g.top);
  });

  it("keeps a label with its curve on either axis, and lets one go with a reading that runs out of the frame", () => {
    const list = [series("a", [0.1, 0.5, 0.1]), { ...series("b", [100, 90000, 100]), right: true }];
    const drawn = (y: number, of?: number, more: Partial<FigureOptions> = {}) => renderFigure(list, { ...options, right: { label: "PL" }, labels: [{ x: 2, y, text: "560 nm", ...(of !== undefined && { of }) }], ...more }).geometry;
    const [left, right] = [drawn(0.5, 0), drawn(90000, 1)];
    expect(right.labels).toHaveLength(1);
    expect(right.labels![0].y).toBeCloseTo(left.labels![0].y, 6);
    expect([left, right].map((g) => g.beyond)).toEqual([[], []]);
    // the axis isn't stretched for a label far above it, which would press the curves flat
    const gone = drawn(90000);
    expect([gone.labels, gone.beyond, gone.omitted]).toEqual([[], ["560 nm"], []]);
    expect(gone.yRange).toEqual(renderFigure(list, { ...options, right: { label: "PL" } }).geometry.yRange);
    expect(drawn(-3).beyond).toEqual(["560 nm"]);
    // nor does it count where it isn't in view at all
    expect(drawn(90000, undefined, { xRange: [1, 1.5] }).beyond).toEqual([]);
  });

  it("finds a place inside the frame for a new arrow, also where a curve runs out of it", () => {
    const [low, tall] = [series("a", [0.1, 0.5, 0.2]), series("b", [9, 0.3, 0.7, 0.1])];
    const place = (list: Series[], more: Partial<FigureOptions> = {}) => {
      const { geometry: g } = renderFigure(list, { ...options, yRange: [0, 1], ...more });
      const at = highestIn(list, g);
      return at && [g.toX(at[0]), g.toY!(at[1])].map((v) => Number(v.toFixed(6)));
    };
    expect(place([low, tall])).toEqual([1, 0.5]);
    // where a curve leaves the frame is no top, so one that stays inside is better
    expect(place([tall, low])).toEqual([1, 0.5]);
    expect(place([tall])).toEqual([2, 0.7]);
    expect(place([tall], { xRange: [2.5, 3.5] })).toEqual([3, 0.1]);
    // one on the axis on the right has other heights
    expect(place([{ ...low, right: true }, tall], { right: { label: "PL" } })).toEqual([2, 0.7]);
    expect(place([series("c", [5, 6, NaN])])).toBeNull();
  });

  it("maps the pointer back to the axis, also when reversed", () => {
    for (const xReverse of [false, true]) {
      const { geometry: g } = renderFigure([series("a", [1, 5, 2])], { ...options, xReverse });
      expect(g.toX(g.px(1.25))).toBeCloseTo(1.25, 9);
    }
  });
});

it("the example has no gaps", () => {
  for (const s of example()) expect(s.y.every(Number.isFinite)).toBe(true);
});

it("writes the resolution into a PNG once", () => {
  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  const once = setDpi(png, 600);
  const twice = setDpi(once, 300);
  expect(once.length).toBe(png.length + 21);
  expect(twice.length).toBe(once.length);
  expect(new DataView(twice.buffer).getUint32(33 + 8)).toBe(11811);
  expect([...once.subarray(33 + 21)]).toEqual([...png.subarray(33)]);
});
