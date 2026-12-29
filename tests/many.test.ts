import { describe, expect, it } from "vitest";
import { against, cellText, columnsOf, csvOf, farOff, headOf, limitFor, meanAndSpread, notOfAll, oddOnes, plainTable, shareDoubts, spreadText, valueIn, type Cell, type Column, type Outcome } from "../src/core/many";

const cell = (n: number, step = 0.01, err?: number): Cell => ({ n, step, ...(err !== undefined && { err, errStep: step }) });
const cells = (list: number[], step = 0.01) => list.map((n) => cell(n, step));
const outcome = (...results: [string, string, string?][]): Outcome => ({ results: results.map(([name, value, note]) => ({ name, value, ...(note !== undefined && { note }) })), doubts: [] });
/** Random numbers that are the same in every run. */
function dice(seed: number) {
  let a = seed;
  const even = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { even, normal: () => Math.sqrt(-2 * Math.log(1 - even())) * Math.cos(2 * Math.PI * even()) };
}

describe("reading the numbers of a report", () => {
  it.each([
    ["562.7 nm", { n: 562.7, unit: "nm", step: 0.1 }],
    ["\u221217.0 mV", { n: -17, unit: "mV", step: 0.1 }],
    ["1.00", { n: 1, unit: "", step: 0.01 }],
    ["0.31%", { n: 0.31, unit: "%", step: 0.01 }],
    ["52.13 \u00b1 0.05 \u03a9", { n: 52.13, err: 0.05, unit: "\u03a9", step: 0.01, errStep: 0.01 }],
    ["(6.01 \u00b1 0.06) \u00d7 10^{\u22126} S s^{n}", { n: 6.01e-6, err: 6e-8, unit: "S s^{n}", step: 1e-8, errStep: 1e-8 }],
    ["5.560 \u00d7 10^{\u221212} m^{2}/s", { n: 5.56e-12, unit: "m^{2}/s", step: 1e-15 }],
    ["499.4 \u00b1 0.9 m^{2}/g", { n: 499.4, err: 0.9, unit: "m^{2}/g", step: 0.1, errStep: 0.1 }],
  ])("%s", (text, value) => expect(valueIn(text)).toEqual(value));
  it.each(["passed", "2.69 to 3.42 nm", "3006 (w)", "CdSe 3 nm", "about 5 nm", "1 Hz to 100 kHz", ""])("%s is no number with a unit", (text) => expect(valueIn(text)).toBeNull());
});

describe("a column against what the names say was changed", () => {
  const column = (v: (number | undefined)[], err?: number): Column => ({ of: 0, name: "Peak", unit: "nm", cells: v.map((n) => (n === undefined ? undefined : cell(n, 0.1, err))) });

  it("shows repeats as their mean with the standard deviation", () => {
    const { by, traces: [t, ...more] } = against(["Dots 1 h a", "Dots 1 h b", "Dots 1 h c", "Dots 30 min a", "Dots 30 min b", "Dots 4 h"], column([540, 542, 544, 530, 534, 581]))!;
    expect([by, more, t.name, t.xTitle, t.yTitle, t.given, t.warnings]).toEqual(["time", [], "Peak", "Time (h)", "Peak (nm)", "sd", []]);
    expect([t.x, t.y, t.errors!.map((v) => Number(v.toFixed(6)))]).toEqual([Float64Array.of(0.5, 1, 4), Float64Array.of(532, 542, 581), Float64Array.of(2.828427, 2, NaN)]);
    expect(t.taken).toBe("The peak was taken from Dots 30 min a, Dots 30 min b, Dots 1 h a, Dots 1 h b, Dots 1 h c and Dots 4 h. Points are means of 1 to 3 repeats, with their standard deviation.");
  });

  it("keeps kinds of samples apart, and names what isn\u2019t in it", () => {
    const names = ["Bare 5 mM", "Bare 10 mM", "Bare 20 mM", "Coated 5 mM", "Coated 10 mM", "Coated 20 mM"];
    const { by, traces } = against([...names, "Spare"], column([600, 605, undefined, 610, 611, 612, 555]))!;
    expect([by, traces.map((q) => [q.name, [...q.x].join(), [...q.y].join()])]).toEqual(["concentration", [["Bare, peak", "5,10", "600,605"], ["Coated, peak", "5,10,20", "610,611,612"]]]);
    expect(traces.map((q) => q.warnings)).toEqual([["Bare 20 mM (nothing to read there) and Spare (555) were left out."], []]);
  });

  it("says where the table has remarks on the samples", () => {
    const names = ["Dots 1 h", "Dots 2 h", "Dots 4 h"];
    expect(against(names, column([1, 2, 3]), ["Dots 2 h"])!.traces[0].warnings).toEqual(["The table has remarks on Dots 2 h. Read them before you use these points."]);
    const many = Array.from({ length: 9 }, (_, i) => `Dots ${i + 1} h`);
    expect(against(many, column(many.map((_, i) => i)), many)!.traces[0].warnings[0]).toContain("remarks on 9 of these samples.");
  });

  it("takes the errors of single values along, and none beside means, as they aren\u2019t the same thing", () => {
    const names = ["pH 5", "pH 6", "pH 7"];
    expect(against(names, column([1, 2, 3], 0.2))!.traces[0]).toMatchObject({ errors: Float64Array.of(0.2, 0.2, 0.2), xTitle: "pH" });
    expect(against(names, column([1, 2, 3], 0.2))!.traces[0].given).toBeUndefined();
    expect(against([...names, "pH 7 b"], column([1, 2, 3, 5], 0.2))!.traces[0]).toMatchObject({ errors: Float64Array.of(NaN, NaN, Math.SQRT2), given: "sd" });
  });

  it("isn\u2019t offered where the names tell of nothing", () => {
    expect(against(["Anna", "Ben", "Cara"], column([1, 2, 3]))).toBeNull();
    // numbers without a unit can be amounts, so they are only called what they are
    expect(against(["Ratio 0.5", "Ratio 1", "Ratio 2"], column([1, 2, 3]))).toMatchObject({ by: "the numbers in the names", traces: [{ xTitle: "", y: Float64Array.of(1, 2, 3) }] });
  });
});

describe("columns", () => {
  it("one result can have two numbers", () => {
    const c = columnsOf([[outcome(["Peak", "562.7 nm", "2.203 eV"], ["Anodic peak", "0.440 V, 20.7 \u03bcA"], ["D10, D50 and D90", "58.5, 92.9 and 147.5 nm"])]]);
    expect(c.map(headOf)).toEqual(["Peak (nm)", "Peak (eV)", "Anodic peak (V)", "Anodic peak (\u03bcA)", "D10 (nm)", "D50 (nm)", "D90 (nm)"]);
    expect(c.map((q) => q.cells[0]!.n)).toEqual([562.7, 2.203, 0.44, 20.7, 58.5, 92.9, 147.5]);
  });
  it("a note that isn\u2019t the same thing in another unit is left out, and so are words and lists of bands", () => {
    const c = columnsOf([[outcome(["Diameter", "2.56 nm", "by 3 others 4"], ["Check", "passed"], ["Bands for a report", "3006 (w), 2922 (s) and 722 (w) cm^{\u22121}"], ["Loss", "2.94 mg", "30.0%"])]]);
    expect(c.map(headOf)).toEqual(["Diameter (nm)", "Loss (mg)"]);
  });
  it("numbers with another prefix go into the unit of the first row", () => {
    const [c] = columnsOf([[outcome(["Lifetime", "6.03 \u00b1 0.06 ns"])], [outcome(["Lifetime", "850 \u00b1 20 ps"])], [outcome(["Lifetime", "1.2 \u03bcs"])]]);
    expect(c.unit).toBe("ns");
    expect(c.cells.map((q) => q!.n)).toEqual([6.03, 0.85, 1200]);
    expect(c.cells.map(cellText)).toEqual(["6.03 \u00b1 0.06", "0.850 \u00b1 0.020", "1200"]);
  });
  it.each([["nH", "\u03bcH", 1e3], ["nM", "\u03bcM", 1e3], ["M\u03a9", "k\u03a9", 1e-3], ["mol", "mmol", 1e-3], ["mM", "M", 1e3], ["Pa", "kPa", 1e3]])("%s and %s go together", (a, b, by) => {
    const [c, ...others] = columnsOf([[outcome(["X", `1 ${a}`])], [outcome(["X", `2 ${b}`])]]);
    expect(others).toEqual([]);
    expect(c.cells[1]!.n).toBeCloseTo(2 * by, 9);
  });
  it("but not where the prefix is part of a power, or the unit is another one", () => {
    const c = columnsOf([[outcome(["Area", "1 cm^{2}"], ["Slope", "3 mV"])], [outcome(["Area", "5 mm^{2}"], ["Slope", "2 min"])]]);
    expect(c.map(headOf).sort()).toEqual(["Area (cm^{2})", "Area (mm^{2})", "Slope (mV)", "Slope (min)"].sort());
  });
  it("a place in the name of a result doesn\u2019t split a column", () => {
    const [c, ...others] = columnsOf([[outcome(["g at 590.3 nm", "0.0012"])], [outcome(["g at 590.1 nm", "0.0015"])]]);
    expect(others).toEqual([]);
    expect(c.name).toBe("g at \u2026 nm");
    expect(columnsOf([[outcome(["g at 590.3 nm", "0.0012"])]])[0].name).toBe("g at 590.3 nm");
  });
  it("what one trace doesn\u2019t have is empty, and a column that comes later stands in its place", () => {
    const c = columnsOf([[outcome(["A", "1"], ["C", "3"])], [undefined], [outcome(["A", "1"], ["B", "2"], ["C", "3"])]]);
    expect(c.map((q) => q.name)).toEqual(["A", "B", "C"]);
    expect(c.map((q) => q.cells.map((v) => v?.n))).toEqual([[1, undefined, 1], [undefined, undefined, 2], [3, undefined, 3]]);
  });
  it("two results of one name keep columns of their own", () => {
    const c = columnsOf([[outcome(["Loss", "10%"], ["Loss", "20%"])], [outcome(["Loss", "11%"], ["Loss", "21%"])]]);
    expect(c.map((q) => q.cells.map((v) => v!.n))).toEqual([[10, 11], [20, 21]]);
  });
  it("each measurement has its own", () => {
    const c = columnsOf([[outcome(["Peak", "1 nm"]), outcome(["Peak", "2 nm"])]]);
    expect(c.map((q) => q.of)).toEqual([0, 1]);
  });
  it("are written with the digits of the report", () => {
    expect(cellText(cell(560, 0.1))).toBe("560.0");
    expect(cellText(cell(-1.5, 0.01))).toBe("\u22121.50");
    expect(cellText({ n: 6.01e-6, step: 1e-8 })).toBe("6.01 \u00d7 10^{\u22126}");
    expect(cellText(columnsOf([[outcome(["Q", "(5.9 \u00b1 0.5) \u00d7 10^{\u22127} S s^{n}"])]])[0].cells[0])).toBe("(5.9 \u00b1 0.5) \u00d7 10^{\u22127}");
    expect(cellText(columnsOf([[outcome(["C", "10.394 \u00b1 0.006 \u03bcF"])], [outcome(["C", "1.13 \u00b1 0.16 F"])]])[0].cells[1])).toBe("(1.13 \u00b1 0.16) \u00d7 10^{6}");
    expect(cellText(undefined)).toBe("");
  });
});

describe("values far from the others", () => {
  const far = (list: number[], step = 0.01) => [...farOff(cells(list, step))];
  it("one that lies apart is found, on either side", () => {
    expect(far([2.28, 2.29, 2.3, 2.29, 2.28, 1.74, 2.3, 2.29])).toEqual([5]);
    expect(far([5, 5.1, 4.9, 5.05, 60, 4.95, 5, 0.1], 0.05)).toEqual([4, 7]);
  });
  it("a series that rises evenly has none, nor one that doubles each time", () => {
    expect(far(Array.from({ length: 12 }, (_, i) => 10 * (i + 1)))).toEqual([]);
    expect(far(Array.from({ length: 12 }, (_, i) => 2 ** i))).toEqual([]);
    expect(far(Array.from({ length: 8 }, (_, i) => 1e-6 * 10 ** i), 1e-7)).toEqual([]);
  });
  it("two groups of samples have none", () => expect(far([88.4, 89.2, 86.6, 696.6, 682.5, 694], 0.1)).toEqual([]));
  it("the last digit of a number doesn\u2019t make one", () => {
    expect(far([1, 1, 1, 1, 1, 1, 1, 1.01])).toEqual([]);
    expect(far([1, 1, 1, 1, 1, 1, 1, 2])).toEqual([7]);
  });
  it("nor one that agrees within the errors", () => {
    const wide = [10, 10.01, 10, 10.01, 10, 10.01, 10, 10.6].map((n) => cell(n, 0.01, 0.4));
    expect([...farOff(wide)]).toEqual([]);
    expect([...farOff(wide.map((c) => ({ ...c, err: 0.01 })))]).toEqual([7]);
  });
  it("with fewer than five there is no telling", () => {
    expect(far([1, 1.01, 0.99, 50])).toEqual([]);
    expect(limitFor(4)).toBe(Infinity);
  });
  it("empty cells are passed over", () => expect([...farOff([undefined, ...cells([1, 1.1, 0.9, 1, 1.05, 9])])]).toEqual([6]));
  it("the limit falls with their number", () => {
    const all = Array.from({ length: 150 }, (_, i) => limitFor(i + 5));
    expect(all.every((v, i) => i === 0 || v <= all[i - 1])).toBe(true);
  });
  it.each([5, 6, 7, 9, 13, 24, 60])("among %i readings that only scatter, about one column in a hundred has one", (n) => {
    const { normal } = dice(n);
    const runs = 6000;
    let hits = 0;
    // numbers around zero, where only the ordinary scale counts
    for (let k = 0; k < runs; k++) hits += farOff(Array.from({ length: n }, () => cell(normal(), 1e-9))).size > 0 ? 1 : 0;
    expect(hits / runs).toBeGreaterThan(0.004);
    expect(hits / runs).toBeLessThan(0.017);
  });
});

describe("remarks", () => {
  it("what holds for most is said once, with the numbers of one", () => {
    const all = [["This trace has a band at 562.7 nm.", "Wide."], ["This trace has a band at 560.1 nm."], ["This trace has a band at 559 nm."], ["This trace has a band at 561.3 nm."], ["Short."]];
    const { shared, own } = shareDoubts(all);
    expect(shared).toEqual([{ text: "This trace has a band at 562.7 nm.", n: 4, from: 0 }]);
    expect(own).toEqual([["Wide."], [], [], [], ["Short."]]);
  });
  it("without the name of a trace where the words are the same for all", () => expect(shareDoubts([["Same."], ["Same."], ["Same."], ["Same."]]).shared).toEqual([{ text: "Same.", n: 4 }]));
  it("among three, each has its own", () => expect(shareDoubts([["Same."], ["Same."], ["Same."]])).toEqual({ shared: [], own: [["Same."], ["Same."], ["Same."]] }));
  it("one that is there twice, or is cut short, is named", () => {
    const x = Array.from({ length: 101 }, (_, i) => 400 + 4 * i);
    const trace = (name: string, k: number, xs = x) => ({ name, x: xs, y: xs.map((v) => Math.sin(v + k)) });
    const odd = oddOnes([trace("a", 1), trace("b", 2), trace("c", 1), trace("d", 3, x.slice(30)), trace("e", 4), trace("f", 5, [...x].reverse())], "nm");
    expect(odd).toEqual([[], [], ["Holds the same readings as a."], ["Covers only 520 to 800 nm, where most cover 400 to 800."], [], []]);
    expect(oddOnes([trace("a", 1), trace("b", 2, x.slice(50))], "nm")).toEqual([[], []]);
    // where all are different, there is no usual range
    expect(oddOnes([0, 10, 20, 30, 40].map((k) => trace(`${k}`, k, x.slice(k, k + 40))), "nm").flat()).toEqual([]);
  });
  it("impedances are compared by their frequencies", () => {
    const spectrum = (name: string, k: number, ends: [number, number]) => ({ name, x: [k, 2 * k, 3 * k], y: [k, k, 0], ends });
    const odd = oddOnes([spectrum("a", 1, [1e6, 0.1]), spectrum("b", 50, [1e6, 0.1]), spectrum("c", 900, [1e6, 0.12]), spectrum("d", 3, [1e6, 100]), spectrum("e", 4, [5e5, 0.1])], "Hz");
    expect(odd).toEqual([[], [], [], ["Covers only 100 to 1000000 Hz, where most cover 0.1 to 1000000."], []]);
  });
});

describe("taking it away", () => {
  const columns = columnsOf([[outcome(["R", "52.13 \u00b1 0.05 \u03a9"], ["Q", "(6.01 \u00b1 0.06) \u00d7 10^{\u22126} S s^{n}"])], [outcome(["R", "54.03 \u03a9"])]]);
  it("errors stand in columns of their own", () => {
    const rows = plainTable(["A_{1}", "B, wet"], columns, ["", "Look at \"it\"."]);
    expect(rows).toEqual([["Sample", "R (\u03a9)", "\u00b1 R (\u03a9)", "Q (S sn)", "\u00b1 Q (S sn)", "Remarks"], ["A1", "52.13", "0.05", "0.00000601", "6e-8", ""], ["B, wet", "54.03", "", "", "", "Look at \"it\"."]]);
    expect(csvOf(rows).split("\r\n")[2]).toBe("\"B, wet\",54.03,,,,\"Look at \"\"it\"\".\"");
  });
  it("without remarks there is no column for them", () => expect(plainTable(["A", "B"], columns, ["", ""])[0]).not.toContain("Remarks"));
  it("a mean has the decimals of its standard deviation", () => {
    // by hand: the mean of 2, 4, 4, 4, 5, 5, 7, 9 is 5, and the squares of the differences add up to 32
    const m = meanAndSpread(cells([2, 4, 4, 4, 5, 5, 7, 9], 1))!;
    expect(m.mean).toBe(5);
    expect(m.sd).toBeCloseTo(Math.sqrt(32 / 7), 12);
    expect(spreadText(m)).toBe("5.0 \u00b1 2.1");
    expect(spreadText({ mean: 560.1234, sd: 0.0999, step: 0.1 })).toBe("560.12 \u00b1 0.10");
    expect(spreadText({ mean: -5, sd: 0.31, step: 0.1 })).toBe("\u22125.00 \u00b1 0.31");
    expect(spreadText({ mean: 1234.5, sd: 120, step: 1 })).toBe("1230 \u00b1 120");
    expect(spreadText({ mean: 126856, sd: 21144, step: 1000 })).toBe("127000 \u00b1 21000");
    expect(spreadText({ mean: 126856, sd: 11, step: 1 })).toBe("126856 \u00b1 11");
    expect(spreadText({ mean: 6.01e-6, sd: 2.2e-8, step: 1e-8 })).toContain("10^{\u22126}");
  });
  it("numbers that are all the same have no spread", () => expect(spreadText(meanAndSpread(cells([2.883, 2.883, 2.883], 0.001))!)).toBe("2.883 \u00b1 0"));
  it("one number has none either", () => expect(meanAndSpread([cell(1), undefined])).toBeNull());
});

describe("doubts about the others in a table", () => {
  it("are those that don\u2019t hold for every one", () => {
    const [level, flat] = [(v: string) => `The lower end is at ${v}% of the peak.`, "The top is flat."];
    expect(notOfAll([[level("5")], [level("12.1"), flat], [level("7"), "Only 3 readings."]])).toEqual([[], [flat], ["Only 3 readings."]]);
    expect(notOfAll([[], [flat]])).toEqual([[], [flat]]);
  });
});
