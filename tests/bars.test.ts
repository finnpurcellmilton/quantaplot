import { describe, expect, it } from "vitest";
import { barCaption, barTexts, cellFrom, cellText, errorKind, errorOf, layBars, namesOf, unitIn, withCells, type BarOptions, type BarTrace, type Cell } from "../src/core/bars";
import { toCsv } from "../src/core/csv";
import { renderFigure, type FigureOptions } from "../src/core/figure";
import { textWidth } from "../src/core/ink";
import { layNames } from "../src/core/names";
import { layNotes, type FigureNote, type NoteFrame } from "../src/core/notes";
import { markOf, partsOf, renderPlate, type Plate } from "../src/core/plate";
import type { Spectrum } from "../src/core/types";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { openFile, readPasted } from "../src/readers/index";
import { gridOf, namedIn, tracesFrom } from "../src/readers/named";
import { xlsx } from "./make";

const cells = (all: Record<string, number | number[]>): Cell[] => Object.entries(all).map(([name, v]) => ({ name, values: [v].flat() }));
const trace = (label: string, all: Cell[], more: Partial<BarTrace> = {}): BarTrace => ({ label, color: "#257de0", cells: all, ...more });
const how = (more: Partial<BarOptions> = {}): BarOptions => ({ as: "group", error: "auto", dots: true, values: false, order: "given", ...more });
const options = (names: string[], more: Partial<FigureOptions> = {}): FigureOptions => ({ widthCm: 8.3, heightCm: 6.3, fontPt: 8, linePt: 1, xLabel: "Solvent", yLabel: "Yield (%)", xUnit: "name", xReverse: false, yLog: false, legend: "auto", strip: false, background: true, names, xRange: [0.5, names.length + 0.5], ...more });
const table = (text: string) => namedIn(gridOf(text, "T"));
const traces = (text: string): Spectrum[] => {
  const got = readPasted(text);
  return "traces" in got ? got.traces : [];
};

describe("the statistics of a bar", () => {
  const three: Cell = { name: "a", values: [62, 65, 60] };
  it("are those of a sample", () => {
    // mean 62.33, squares 0.11 + 7.11 + 5.44 over two
    expect(errorOf(three, "sd")).toBeCloseTo(2.5166, 4);
    expect(errorOf(three, "se")).toBeCloseTo(2.5166 / Math.sqrt(3), 4);
    // Student's t for two degrees of freedom is 4.303
    expect(errorOf(three, "ci")).toBeCloseTo((4.3027 * 2.5166) / Math.sqrt(3), 3);
    expect(errorOf(three, "none")).toBeUndefined();
    expect(errorOf({ name: "a", values: [62] }, "sd")).toBeUndefined();
  });
  it("show the error that came with a mean, and turn it into another kind only where that is possible", () => {
    const given: Cell = { name: "a", values: [50], error: 6, n: 4 };
    expect(errorOf(given, "auto")).toBe(6);
    expect(errorOf(given, "se", "sd")).toBeCloseTo(3);
    expect(errorOf(given, "sd", "se")).toBeCloseTo(12);
    expect(errorOf(given, "ci", "sd")).toBeCloseTo((3.1824 * 6) / 2, 3);
    expect(errorOf({ ...given, n: undefined }, "se", "sd")).toBeUndefined();
    expect(errorOf(given, "se")).toBeUndefined();
    expect(errorKind(given, "auto")).toBe("given");
    expect(errorKind(given, "auto", "sd")).toBe("sd");
    expect(errorKind(three, "auto", "se")).toBe("sd");
    expect(errorKind({ name: "a", values: [1] }, "auto")).toBeUndefined();
  });
  it("are written with the decimals that are needed", () => {
    expect(barTexts([62.3333, 38, 5.25])).toEqual(["62.3", "38.0", "5.3"]);
    expect(barTexts([12, -4, NaN])).toEqual(["12", "\u22124", ""]);
    expect(barTexts([0.5, 0.25])).toEqual(["0.50", "0.25"]);
    expect(barTexts([2.5e8, 0])).toEqual(["2.5\u00d710^{8}", "0"]);
    expect(barTexts([0, 0])).toEqual(["0", "0"]);
  });
});

describe("typing in a cell", () => {
  it("takes a value, a value with its error, and repeats", () => {
    expect(cellFrom("52")).toEqual({ values: [52] });
    expect(cellFrom(" 52 \u00b1 3 ")).toEqual({ values: [52], error: 3 });
    expect(cellFrom("52 +/- 3")).toEqual({ values: [52], error: 3 });
    expect(cellFrom("52; 55;49")).toEqual({ values: [52, 55, 49] });
    expect(cellFrom("\u22121,5")).toEqual({ values: [-1.5] });
    expect(cellFrom("85 %")).toEqual({ values: [85] });
    expect(cellFrom("1,234", "thousands")).toEqual({ values: [1234] });
    for (const empty of ["", "-", "n/a", "n.d."]) expect(cellFrom(empty)).toEqual({ values: [] });
    for (const word of ["abc", "5 nm", "1.2.3"]) expect(cellFrom(word)).toBeNull();
  });
  it("shows what was typed", () => {
    for (const text of ["52", "52 \u00b1 3", "52; 55; 49", ""]) expect(cellText({ ...cellFrom(text)! })).toBe(text);
  });
});

describe("two series in one table", () => {
  it("keep to their own names, also when a value is typed into one of them", () => {
    const [one, two] = [cells({ Bare: 1, Alloy: 3 }), cells({ Bare: 5, Shelled: 6, Aged: 7 })];
    const names = namesOf([{ cells: one }, { cells: two }]);
    expect(names).toEqual(["Bare", "Alloy", "Shelled", "Aged"]);
    // the first has no empty place for Aged where it is shown alone
    expect(withCells(one, [{ name: "Shelled", values: [2] }], names)).toEqual(cells({ Bare: 1, Alloy: 3, Shelled: 2 }));
    expect(withCells(one, [{ name: "Alloy", values: [4] }], names)).toEqual(cells({ Bare: 1, Alloy: 4 }));
    expect(withCells(one, [], names)).toEqual(one);
  });
});

describe("tables with names", () => {
  it("become one series where columns or rows are repeats", () => {
    const wide = traces("Solvent\tPLQY 1 (%)\tPLQY 2 (%)\nToluene\t62\t65\nWater\t12\t10");
    expect(wide.map((t) => [t.name, t.yTitle, t.xTitle, t.xUnit])).toEqual([["PLQY (%)", "PLQY (%)", "Solvent", "name"]]);
    expect(wide[0].cells).toEqual(cells({ Toluene: [62, 65], Water: [12, 10] }));
    const long = traces("Sample\tYield (%)\nA\t50\nA\t54\nB\t20\nB\t24\nB\t22");
    expect(long[0].cells).toEqual(cells({ A: [50, 54], B: [20, 24, 22] }));
    const turned = traces("\tCore\tShell\nRun 1\t10\t60\nRun 2\t12\t66\nMean\t11\t63");
    expect(turned).toHaveLength(1);
    expect(turned[0].cells).toEqual(cells({ Core: [10, 12], Shell: [60, 66] }));
  });
  it("can have titles over several columns", () => {
    const two = traces("Solvent\tAs made\t\tWith a shell\t\n\tRun 1\tRun 2\tRun 1\tRun 2\nHexane\t31\t35\t78\t82\nWater\t3\t5\t41\t48");
    expect(two.map((t) => [t.name, t.xTitle])).toEqual([["As made", "Solvent"], ["With a shell", "Solvent"]]);
    expect(two[1].cells).toEqual(cells({ Hexane: [78, 82], Water: [41, 48] }));
  });
  it("keep samples, elements and quantities apart", () => {
    const elements = traces("Ligand\tCd\tZn\tS\tY\nOleic acid\t24\t28\t31\t1\nThiol\t18\t30\t41\t2");
    expect(elements.map((t) => t.name)).toEqual(["Cd", "Zn", "S", "Y"]);
    expect(elements.every((t) => t.yTitle === undefined)).toBe(true);
    expect(traces("Test\tSample 1\tSample 2\nx\t1\t2\ny\t3\t4").map((t) => t.name)).toEqual(["Sample 1", "Sample 2"]);
    // a yield and a lifetime don't belong on one axis, so the program asks
    const both = readPasted("Sample\tYield (%)\tLifetime (ns)\nCore\t12\t24\nShell\t61\t210");
    expect("collection" in both && both.collection.sets.map((s) => [s.bars, s.offers.map((o) => [o.name, o.first === true])])).toEqual([[true, [["Yield (%)", true], ["Lifetime (ns)", false]]]]);
  });
  it("take errors and numbers of measurements from their own columns", () => {
    const [t] = traces("Sample\tQuantum yield (%)\tSD\tn\nCore\t12\t2\t3\nShell\t61\t3\t5");
    expect(t.cells).toEqual([{ name: "Core", values: [12], error: 2, n: 3 }, { name: "Shell", values: [61], error: 3, n: 5 }]);
    expect(t.given).toBe("sd");
    expect(traces("Sample\tYield\tStd. error\nA\t1\t0.1\nB\t2\t0.2")[0].given).toBe("se");
    expect(traces("Sample\tYield\t95% CI\nA\t1\t0.1\nB\t2\t0.2")[0].given).toBe("ci");
    const unsaid = traces("Sample\tYield\tError\nA\t1\t0.1\nB\t2\t0.2")[0];
    expect([unsaid.given, unsaid.cells![0].error]).toEqual([undefined, 0.1]);
    expect(traces("Sample\tYield (%)\tn\nA\t52 \u00b1 3\t3\nB\t60 \u00b1 4\t3")[0].cells![0]).toEqual({ name: "A", values: [52], error: 3, n: 3 });
  });
  it("use the measurements and not the mean where both are there", () => {
    const after = traces("Sample\tRun 1\tRun 2\tRun 3\tMean\tSD\nA\t1\t2\t3\t2\t1\nB\t4\t5\t6\t5\t1");
    expect(after).toHaveLength(1);
    expect(after[0].cells).toEqual(cells({ A: [1, 2, 3], B: [4, 5, 6] }));
    const before = traces("Sample\tMean\tSD\tRun 1\tRun 2\nA\t1.5\t0.7\t1\t2\nB\t4.5\t0.7\t4\t5");
    expect(before).toHaveLength(1);
    expect(before[0].cells).toEqual(cells({ A: [1, 2], B: [4, 5] }));
  });
  it("read decimal commas, thousands and gaps, and say what they left out", () => {
    expect(table("Sample;Value\nA;1,5\nB;2,25")!.series[0].cells).toEqual(cells({ A: 1.5, B: 2.25 }));
    expect(table("Sample\tCounts\nA\t1,500\nB\t12,250")!.series[0].cells).toEqual(cells({ A: 1500, B: 12250 }));
    const t = tracesFrom(table("Sample\tValue\nA\t1\nB\tbroke\nC\tn/a\nD\t4")!, "x");
    expect(t[0].cells!.map((c) => c.values)).toEqual([[1], [], [], [4]]);
    expect(t[0].warnings[0]).toContain("\u201cbroke\u201d");
  });
  it("come out of files too, and spectra still come out as spectra", async () => {
    const names = async (bytes: Uint8Array, name: string) => {
      const got = await openFile(bytes, name);
      return "traces" in got ? got.traces.map((t) => [t.name, t.xUnit]) : got;
    };
    const enc = (s: string) => new TextEncoder().encode(s);
    expect(await names(enc("Solvent,PLQY (%)\nToluene,62\nWater,12"), "solvents.csv")).toEqual([["PLQY (%)", "name"]]);
    expect(await names(xlsx([["Solvent", "PLQY (%)"], ["Toluene", 62], ["Water", 12]]), "solvents.xlsx")).toEqual([["PLQY (%)", "name"]]);
    const wave = Array.from({ length: 30 }, (_, i) => `${400 + i},${(i * i) / 100}`).join("\n");
    expect((await names(enc(`Wavelength (nm),Abs\n${wave}`), "a.csv") as string[][])[0][1]).toBe("nm");
    // the settings before a spectrum are no table
    expect((await names(enc(`Bandwidth,5\nSpeed,200\nSlit,2\n\nWavelength (nm),Abs\n${wave}`), "a.csv") as string[][])[0][1]).toBe("nm");
    expect(traces("Temperature (K)\tArea\n80\t5\n100\t4\n120\t3")[0].xUnit).toBe("other");
  });
  it("ask where an amount stands beside the names and a result", () => {
    const got = readPasted("Vial\tConcentration (mM)\tYield (%)\nA\t1\t5\nB\t2\t9\nC\t3\t14");
    expect("collection" in got && got.collection.sets.map((s) => s.bars === true)).toEqual([true, false]);
  });
});

describe("where bars go", () => {
  const a = trace("a", cells({ x: 10, y: 20, z: -5 }));
  const b = trace("b", cells({ x: 30, z: 5, w: 1 }), { color: "#f4722e" });
  it("side by side about the middle of their name, without touching", () => {
    const { names, series } = layBars([a, b], how());
    expect(names).toEqual(["x", "y", "z", "w"]);
    const [p, q] = series;
    expect((p.x[0] + q.x[0]) / 2).toBeCloseTo(1);
    expect(q.x[0] - p.x[0]).toBeGreaterThan(p.bars!.width);
    expect(q.x[0] + q.bars!.width / 2).toBeLessThan(1.5);
    expect([...q.y].map((v) => Number.isNaN(v))).toEqual([false, true, false, false]);
  });
  it("on top of each other, up from zero and down from it", () => {
    const { series: [p, q] } = layBars([a, b], how({ as: "stack" }));
    expect([...p.y].slice(0, 3)).toEqual([10, 20, -5]);
    expect([...q.bars!.base]).toEqual([10, 0, 0, 0]);
    expect([q.y[0], q.y[2], q.y[3]]).toEqual([40, 5, 1]);
    const share = layBars([a, b], how({ as: "share" })).series;
    expect([share[0].y[0], share[1].y[0], share[0].y[1]]).toEqual([25, 100, 100]);
  });
  it("in the order that was asked for", () => {
    expect(layBars([a], how({ order: "high" })).names).toEqual(["y", "x", "z"]);
    expect(layBars([a], how({ order: "low" })).names).toEqual(["z", "x", "y"]);
  });
  it("with repeats on a bar and beside a point", () => {
    const t = trace("a", cells({ x: [1, 2, 3] }));
    const on = layBars([t], how()).series[0];
    expect([...on.dots!.y]).toEqual([1, 2, 3]);
    for (const x of on.dots!.x) expect(Math.abs(x - on.x[0])).toBeLessThan(on.bars!.width / 2);
    const beside = layBars([t], how({ as: "points" })).series[0];
    for (const x of beside.dots!.x) expect(x).toBeLessThan(beside.x[0] - 0.02);
    expect(layBars([t], how({ dots: false })).series[0].dots).toBeUndefined();
  });
});

describe("drawing bars", () => {
  const boxes = (svg: string) => [...svg.matchAll(/<path class="bars" d="([^"]+)" fill="([^"]+)"/g)].flatMap((m) => [...m[1].matchAll(/M([\d.-]+) ([\d.-]+)V([\d.-]+)H([\d.-]+)/g)].map((q) => ({ left: Number(q[1]), foot: Number(q[2]), head: Number(q[3]), right: Number(q[4]), fill: m[2] })));
  const draw = (all: BarTrace[], o: Partial<BarOptions> = {}, f: Partial<FigureOptions> = {}) => {
    const { names, series } = layBars(all, how(o));
    return renderFigure(series, options(names, f));
  };
  it("starts them at zero and ends them at their value", () => {
    const { svg, geometry: g } = draw([trace("a", cells({ x: 10, y: 20, z: -5 }))]);
    const found = boxes(svg);
    expect(found).toHaveLength(3);
    found.forEach((b, i) => {
      expect(b.foot).toBeCloseTo(g.py(0), 1);
      expect(b.head).toBeCloseTo(g.py([10, 20, -5][i]), 1);
      expect((b.left + b.right) / 2).toBeCloseTo(g.px(i + 1), 1);
    });
    expect(g.yRange[0]).toBeLessThan(-5);
    expect(draw([trace("a", cells({ x: 10, y: 20 }))]).geometry.yRange[0]).toBe(0);
  });
  it("leaves space for error bars, single measurements and values, also beside bars that have none", () => {
    const mixed = [{ name: "x", values: [50, 60] }, { name: "y", values: [70] }];
    const { svg, geometry: g } = draw([trace("a", mixed)], { error: "ci", values: true });
    expect(g.yRange[1]).toBeGreaterThan(55 + (12.706 * 7.071) / Math.SQRT2);
    expect(g.yRange[1]).toBeGreaterThan(70);
    expect(svg).toContain(">55<");
    expect(svg).toContain('class="dots"');
    // the one without repeats is the higher bar, and has to fit without an error
    expect(draw([trace("a", mixed)]).geometry.yRange[1]).toBeGreaterThan(70);
  });
  it("fills them as asked", () => {
    const one = trace("a", cells({ x: 10, y: 20 }));
    expect(boxes(draw([one]).svg).every((b) => b.fill === "#257de0")).toBe(true);
    expect(boxes(draw([{ ...one, style: { fill: "open" } }]).svg).every((b) => b.fill === "#ffffff")).toBe(true);
    const striped = draw([{ ...one, style: { fill: "stripes" } }]).svg;
    const id = /<pattern id="([^"]+)"/.exec(striped)![1];
    expect(striped).toContain(`url(#${id})`);
    const each = boxes(draw([one], { colors: (names) => names.map((n) => ({ x: "#111111", y: "#222222" })[n]!) }).svg);
    expect(each.map((b) => b.fill)).toEqual(["#111111", "#222222"]);
  });
  it("lists stacked bars in the order in which they stand", () => {
    const svg = draw([trace("Cd", cells({ x: 40, y: 45 })), trace("Se", cells({ x: 60, y: 55 }))], { as: "stack" }).svg;
    expect(svg.indexOf(">Se<")).toBeGreaterThan(0);
    expect(svg.indexOf(">Se<")).toBeLessThan(svg.indexOf(">Cd<"));
  });
  it("writes the names under them", () => {
    const { svg } = draw([trace("a", cells({ Toluene: 1, "H_{2}O": 2 }))]);
    expect(svg).toContain(">Toluene<");
    expect(svg).toMatch(/H<tspan/);
  });
});

describe("names under an axis", () => {
  const room = { small: 7, wide: 180, left: 30, tall: 74 };
  it("stand side by side, then in lines, then slanting, then upright", () => {
    expect(layNames(["Core", "Shell"], room)).toEqual({ rows: [["Core"], ["Shell"]], turn: 0, height: 7, cut: [], shared: "" });
    const lines = layNames(["Mercaptopropionic acid", "Oleic acid", "Thiol"], { ...room, wide: 195 });
    expect([lines.turn, lines.rows[0]]).toEqual([0, ["Mercaptopropionic", "acid"]]);
    const eight = ["Raney nickel", "Copper powder", "None", "Fe", "Ruthenium", "Platinum", "Cobalt", "Zinc"];
    expect(layNames(eight, room).turn).toBe(45);
    expect(layNames(Array.from({ length: 24 }, (_, i) => `Sample ${i + 1}`), room).turn).toBe(90);
  });
  it("stay on the paper", () => {
    const long = Array.from({ length: 6 }, (_, i) => `${i} a very long name for a sample that never ends`);
    const r = layNames(long, room);
    expect(r.height).toBeLessThanOrEqual(room.tall + room.small);
    for (const [n] of r.rows) expect(n.endsWith("\u2026") && textWidth(n) * 7 * (r.turn === 90 ? 1 : Math.SQRT1_2) <= room.tall + 0.01).toBe(true);
    expect([r.cut, r.shared]).toEqual([[0, 1, 2, 3, 4, 5], ""]);
    // what all of them begin with goes before any of them is cut
    const files = layNames(["pH3", "pH5", "pH7", "pH9"].map((p) => `AH230605_PAC_film_of_the_second_batch_in_buffer_${p}`), room);
    expect(files).toMatchObject({ rows: [["pH3"], ["pH5"], ["pH7"], ["pH9"]], turn: 0, cut: [], shared: "AH230605_PAC_film_of_the_second_batch_in_buffer_" });
    // upright where only the slanting name would be cut
    expect(layNames(["Pd/C 5 wt% on carbon", "a b", "c", "d", "e", "f", "g", "h"], { ...room, left: 10 }).rows[0]).toEqual(["Pd/C 5 wt% on carbon"]);
  });
});

describe("what is said about a bar chart", () => {
  const three = trace("Dots", cells({ a: [1, 2, 3], b: [4, 5, 6] }));
  const titles = { across: "Solvent", up: "Quantum yield (%)" };
  it("names the means and the error bars", () => {
    expect(barCaption([three], how(), titles)).toBe("Quantum yield for each solvent. The bars are means of three measurements, and the error bars show the standard deviation. Small circles show the individual measurements.");
    expect(barCaption([three], how({ as: "points", error: "ci", dots: false }), titles)).toBe("Quantum yield for each solvent. The points are means of three measurements, and the error bars show the 95% confidence interval of the mean.");
    expect(barCaption([three], how({ error: "none", dots: false }), titles)).toBe("Quantum yield for each solvent. The bars are means of three measurements.");
  });
  it("leaves gaps for what the table doesn't say", () => {
    const given = trace("Dots", [{ name: "a", values: [1], error: 0.1 }]);
    expect(barCaption([given], how(), { across: "", up: "" })).toBe("[What was measured] of [samples]. Error bars show [what the error bars are] (~{n} = [number of measurements]).");
    expect(barCaption([{ ...given, given: "se" }, three], how({ dots: false }), titles)).toContain("means of [number of] measurements, and the error bars show the standard error of the mean and the standard deviation");
    expect(barCaption([three], how({ as: "share", dots: false, error: "none" }), titles)).toContain("Shares of the quantum yield for each solvent.");
  });
});

describe("keeping a bar chart", () => {
  const [t] = tracesFrom(table("Solvent\tPLQY (%)\tSD\tn\nToluene\t62\t3\t4\nWater\t12\t2\t4")!, "a.csv");
  it("as a table that can be read again", () => {
    const runs = tracesFrom(table("Solvent\tRun 1\tRun 2\nToluene\t62\t66\nWater\t12\t10\nHexane\t50 \u00b1 4\t")!, "b.csv")[0];
    const csv = toCsv({ series: [], xLabel: "Solvent", yLabel: "PLQY (%)", named: [{ label: "First", cells: runs.cells! }, { label: "Second", cells: t.cells!, given: "sd" }], order: ["Toluene", "Water", "Hexane"] });
    const back = table(csv)!;
    expect(back.across).toBe("Solvent");
    expect(back.series.map((s) => [s.name, s.yTitle, s.given])).toEqual([["First", "PLQY (%)", undefined], ["Second", "PLQY (%)", "sd"]]);
    expect(back.series[0].cells).toEqual(runs.cells);
    expect(back.series[1].cells.slice(0, 2)).toEqual(t.cells);
  });
  it("in saved work", () => {
    const work: StoredWork = { pictures: [], traces: [{ ...t, seriesTitle: "Batch", nmr: undefined, plane: undefined, dosy: undefined, id: 1, visible: true, slot: 0, style: { fill: "tint" } }], controls: { "bars-as": "points" }, view: { group: "name", unit: "nm", normalise: "none", normaliseChosen: false }, structures: [], measure: {} };
    const back = readWork(writeWork(work, "0"));
    expect(back.traces[0].cells).toEqual(t.cells);
    expect(back.traces[0].given).toBe("sd");
    // for when rows and columns are swapped
    expect(back.traces[0].seriesTitle).toBe("Batch");
    expect(back.traces[0].style).toEqual({ fill: "tint" });
    expect(back.controls["bars-as"]).toBe("points");
    const bad = JSON.parse(writeWork(work, "0"));
    bad.traces[0].cells = [{ name: 5, values: ["x"] }, "y"];
    expect(() => readWork(JSON.stringify(bad))).not.toThrow(TypeError);
  });
});

describe("boxes and circles", () => {
  const frame: NoteFrame = { left: 50, right: 250, top: 10, bottom: 160, px: (v) => 50 + v * 200, py: (v) => 160 - v * 150 };
  const note = (kind: "box" | "ring", at: [number, number][], text = ""): FigureNote => ({ kind, text, at: at.map(([x, y]) => ({ x, y })), size: 8 });
  it("have their corners where they were put, with the name over them", () => {
    const [n] = layNotes([note("box", [[0.2, 0.4], [0.6, 0.8]], "core")], frame, 1);
    expect(n.place.ends).toEqual([[90, 100], [170, 40]]);
    expect(n.place.box!.y + n.place.box!.height).toBeLessThan(40);
    expect(n.place.box!.x + n.place.box!.width / 2).toBeCloseTo(130);
    expect(n.over).toContain(">core<");
  });
  it("write the name below or inside where there is no space over them", () => {
    const [below] = layNotes([note("ring", [[0.2, 0.5], [0.6, 1]], "core")], frame, 1);
    expect(below.place.box!.y).toBeGreaterThan(85);
    const [inside] = layNotes([note("box", [[0, 0], [1, 1]], "all")], frame, 1);
    expect(inside.place.box!.y).toBeGreaterThan(10);
    expect(inside.place.box!.y + inside.place.box!.height).toBeLessThan(160);
  });
  it("stop at the frame", () => {
    for (const kind of ["box", "ring"] as const) {
      const [n] = layNotes([note(kind, [[0.5, 0.5], [1.6, 0.9]])], frame, 1);
      const xs = [...n.over.matchAll(/ d="([^"]+)"/g)].flatMap((m) => [...m[1].matchAll(/[ML]([\d.-]+) /g)].map((q) => Number(q[1])));
      expect(xs.length).toBeGreaterThan(0);
      expect(Math.max(...xs)).toBeLessThanOrEqual(250.01);
    }
  });
});

describe("a part of a picture in another panel", () => {
  const crop = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
  const shows = (of: number, c: ReturnType<typeof crop>, mark = true) => ({ crop: c, part: { of, mark } });
  it("is found where another panel shows more of the same picture", () => {
    const whole = shows(1, crop(0, 0, 100, 80));
    expect(partsOf([whole, shows(1, crop(20, 20, 30, 24))], [-1, -1])).toEqual([[1, 0]]);
    expect(partsOf([shows(1, crop(20, 20, 30, 24)), whole], [-1, -1])).toEqual([[0, 1]]);
    expect(partsOf([whole, shows(2, crop(20, 20, 30, 24))], [-1, -1])).toEqual([]);
    expect(partsOf([whole, shows(1, crop(20, 20, 30, 24), false)], [-1, -1])).toEqual([]);
    expect(partsOf([whole, undefined, shows(1, crop(20, 20, 30, 24))], [-1, -1, 0])).toEqual([[2, 0]]);
    // nearly as large, or another place altogether
    expect(partsOf([whole, shows(1, crop(2, 2, 95, 76))], [-1, -1])).toEqual([]);
    expect(partsOf([shows(1, crop(0, 0, 50, 40)), shows(1, crop(60, 50, 20, 16))], [-1, -1])).toEqual([]);
  });
  it("is outlined there, and other notes on a picture stay with what they mark", () => {
    const plate: Plate = { crop: crop(0, 0, 100, 75), pixel: 0.5, unit: "nm", marks: [], title: "t" };
    const o = { widthCm: (200 * 2.54) / 72, heightCm: (150 * 2.54) / 72, fontPt: 8, linePt: 1 };
    const { geometry: g, body } = renderPlate(plate, { ...o, notes: [markOf(crop(20, 30, 40, 30), "b", 8)] });
    const [[x1, y1], [x2, y2]] = g.notes[0].ends;
    expect([x1 - g.left, y1 - g.top, x2 - g.left, y2 - g.top].map((v) => Math.round(v))).toEqual([40, 60, 120, 120]);
    expect(body).toContain("stroke-dasharray");
    const near = renderPlate({ ...plate, crop: crop(20, 30, 40, 30) }, { ...o, notes: [{ kind: "text", text: "here", at: [{ x: 40, y: 45 }], size: 8 }] }).geometry;
    expect(near.notes[0].ends[0][0]).toBeCloseTo((near.left + near.right) / 2, 0);
  });
});

describe("the unit in a title", () => {
  it("is read from the brackets at its end", () => {
    const units = ["Z-average diameter (nm)", "Zeta potential (mV)", "Quantum yield (%)", "Loading [wt %]", "Rate (\u00b5mol g^{\u22121} h^{\u22121})", "Dose (mg/mL)", "Area (mAU\u00b7s)", "Onset (\u00b0C)", "TOF (h\u207b\u00b9)"].map(unitIn);
    expect(units).toEqual(["nm", "mV", "%", "wt %", "\u03bcmol g^{\u22121} h^{\u22121}", "mg/mL", "mAU\u00b7s", "\u00b0C", "h\u207b\u00b9"]);
  });
  it("is none for an index, and not known where the brackets hold something else", () => {
    expect([unitIn("Polydispersity index"), unitIn("After (day 2)"), unitIn("Toluene (dry)"), unitIn("Yield"), unitIn(undefined)]).toEqual(["", undefined, undefined, undefined, undefined]);
  });
});
