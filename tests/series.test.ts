import { describe, expect, it } from "vitest";
import { across, unitsAcross, commonTitle, conditionOf, conditionsFrom, describeTaking, doubtOf, hereTwice, howTaken, inOrder, leftOut, listIn, notAllThere, readingsOf, seriesIn, sortsIn, stemOf, takeFrom, typedIn, wanders, whereTheyDiffer, type Taken, type What } from "../src/core/series";
import { astray, bend, bySample, leftBy, lineThrough, offZero, pm, pointsOf, relate, repeats, type Answer, type Asked, type Relation } from "../src/core/relations";
import { runs } from "../src/core/docx";
import { untyped } from "../src/core/owned";
import { fChance, t95, tChance } from "../src/core/stats";
import type { Kind, Spectrum } from "../src/core/types";
import { plainReport } from "../src/core/working";
import { readWork, writeWork } from "../src/core/work";
import { caption, methods } from "../src/core/writeup";
import { exampleInfrared } from "../src/example";
import { gauss, noise } from "./make";
import { wrongSums } from "./sums";

const ABSORBANCE: Taken = { label: "Absorbance at 520 nm", words: "the absorbance at 520 nm", absorbance: true };
const LIGHT: Taken = { label: "Emission at 600 nm (a.u.)", words: "the emission at 600 nm", light: true };
const readings = (x: number[], y: number[]) => x.map((v, i) => ({ name: `Sample ${i + 1}`, x: v, y: y[i] }));
const ask = (relation: Relation, x: number[], y: number[], what: What, unit: string, taken: Taken, more: Partial<Asked> = {}): Asked => ({ readings: readings(x, y), relation, what, unit, taken, ...more });
const solved = (o: Asked): Answer => {
  const r = relate(o);
  if (typeof r === "string") throw new Error(r);
  return r;
};

/** Made-up series, whose fits were worked out with SciPy: the constant, its standard error and the 95% range from the misfit. */
const QUENCHED = [[0, 1, 2, 4, 6, 8, 10], [1000, 870, 772, 618, 522, 447, 398]];
const PARTLY = [[0, 1, 2, 4, 6, 8, 10, 15], [1000, 742, 631, 508, 455, 419, 402, 363]];
const FIRST = [[0, 2, 4, 6, 8, 10, 15, 20, 30], [0.952, 0.783, 0.655, 0.541, 0.459, 0.392, 0.271, 0.196, 0.139]];
const SECOND = [[0, 1, 2, 4, 8, 15, 30, 60], [1.003, 0.838, 0.722, 0.561, 0.392, 0.262, 0.158, 0.089]];
const BOUND = [[0, 0.1, 0.2, 0.4, 0.7, 1, 1.5, 2.5, 5], [0.102, 0.171, 0.236, 0.351, 0.472, 0.549, 0.623, 0.698, 0.749]];
const ACID = [[3, 4, 5, 5.5, 6, 6.5, 7, 7.5, 8, 9, 10], [0.101, 0.104, 0.125, 0.177, 0.289, 0.479, 0.652, 0.741, 0.775, 0.798, 0.801]];
const WARM = [[20, 30, 40, 50, 60], [0.0021, 0.0046, 0.0099, 0.0203, 0.0396]];
const LINE = [[0, 2, 4, 6, 8, 10], [0.002, 0.101, 0.205, 0.301, 0.399, 0.505]];
const RATE: Taken = { label: "k (s^{-1})", words: "k" };

const ALL: [string, Asked][] = [
  ["line", ask("line", LINE[0], LINE[1], "concentration", "\u03bcM", ABSORBANCE, { unknown: [{ name: "River", y: 0.26 }, { name: "Tap", y: 0.61 }] })],
  ["line through zero", ask("line", LINE[0], LINE[1], "concentration", "mg/L", ABSORBANCE, { origin: true, unknown: [{ name: "River", y: 0.26 }] })],
  ["falling line", ask("line", QUENCHED[0], QUENCHED[1], "concentration", "mM", LIGHT, { unknown: [{ name: "River", y: 700 }] })],
  ["quenching", ask("quench", QUENCHED[0], QUENCHED[1], "concentration", "mM", LIGHT, { tau: 14 })],
  ["quenching, two ways", ask("quench", QUENCHED[0], QUENCHED[0].map((c) => 1000 / (1 + 0.1 * c) / (1 + 0.05 * c)), "concentration", "mM", LIGHT, { form: "two" })],
  ["quenching in part", ask("quench", PARTLY[0], PARTLY[1], "concentration", "\u03bcM", LIGHT)],
  ["first order", ask("rate", FIRST[0], FIRST[1], "time", "min", ABSORBANCE)],
  ["first order, straight", ask("rate", FIRST[0], FIRST[1], "time", "min", ABSORBANCE, { straight: true, end: 0.1 })],
  ["second order", ask("rate", SECOND[0], SECOND[1], "time", "h", ABSORBANCE, { amount: 0.02, straight: true })],
  ["zero order", ask("rate", [0, 1, 2, 3, 4], [1, 0.9, 0.81, 0.7, 0.6], "time", "s", ABSORBANCE, { form: "0" })],
  ["binding", ask("bind", BOUND[0], BOUND[1], "concentration", "mM", LIGHT)],
  ["binding, partner known", ask("bind", BOUND[0], BOUND[1], "concentration", "mM", LIGHT, { amount: 0.5 })],
  ["pKa", ask("pka", ACID[0], ACID[1], "ph", "", ABSORBANCE)],
  ["activation", ask("arrhenius", WARM[0], WARM[1], "temperature", "\u00b0C", RATE)],
];

describe("a file that was opened again", () => {
  const spectrum = (name: string, high: number) => ({ name, x: Float64Array.of(500, 510, 520), y: Float64Array.of(0.1, high, 0.2) });
  const all = [spectrum("Dye 2 uM", 0.3), spectrum("Dye 4 uM", 0.6)];

  it("is pointed out, because its copy would count as a repeat", () => {
    expect(hereTwice(all)).toBeUndefined();
    expect(hereTwice([...all, spectrum("Dye 4 uM", 0.6)])).toMatch(/^Dye 4 uM is there twice, with the same readings\. A copy counts as a repeat here/);
    expect(hereTwice([...all, spectrum("Dye 8 uM", 0.6)])).toMatch(/^Dye 8 uM holds the same readings as Dye 4 uM\./);
  });

  it("is no copy if a single reading differs", () => {
    expect(hereTwice([...all, spectrum("Dye 4 uM", 0.6000001)])).toBeUndefined();
  });
});

describe("what is left between a reading and its fit", () => {
  it("is zero where only the rounding of the computer is left", () => {
    expect(0.3 - (0.1 + 0.2)).not.toBe(0);
    expect(leftBy(0.3, 0.1 + 0.2)).toBe(0);
    expect(leftBy(0.172, 0.167)).toBeCloseTo(0.005, 12);
    expect(leftBy(1.3e-4, -3.7e-5)).toBeCloseTo(1.67e-4, 12);
    expect(leftBy(0, 0)).toBe(0);
  });
});

describe("chance with few points", () => {
  it("agrees with SciPy", () => {
    [[1, 12.706205], [2, 4.3026527], [3, 3.1824463], [5, 2.5705818], [10, 2.2281389], [30, 2.0422725], [200, 1.9718962]].forEach(([dof, t]) => expect(t95(dof)).toBeCloseTo(t, 5));
    expect([fChance(4.2, 1, 6), fChance(10, 2, 5), fChance(0.3, 1, 20), fChance(60, 1, 3)].map((v) => Number(v.toPrecision(6)))).toEqual([0.0863149, 0.0178885, 0.589944, 0.00447488]);
    expect(tChance(0, 5)).toBeCloseTo(1, 12);
    expect(tChance(2, 4)).toBeCloseTo(fChance(4, 1, 4), 12);
  });
});

describe("checks of a straight line", () => {
  /** A calibration with a little scatter, of 2344 M^-1 cm^-1. */
  const AT = [0, 50, 100, 150, 200, 250, 300];
  const SCATTER = [0.0013, -0.0021, 0.0008, 0.0002, -0.0015, 0.0024, -0.0009];
  const made = (change: (v: number, i: number) => number = (v) => v) => AT.map((x, i) => change(0.002344 * x, i) + SCATTER[i]);
  const made7 = made;
  const warned = (y: number[], more: Partial<Asked> = {}) => solved({ ...ask("line", AT, y, "concentration", "\u03bcM", ABSORBANCE), ...more }).report!.cautions.join(" ");

  it("find one standard that was made badly", () => {
    expect(warned(made())).toBe("");
    expect(warned(made((v, i) => (i === 3 ? 1.12 * v : v)))).toBe("Sample 4 (0.394) lies 0.042 above the line through the other points, far more than they scatter. Check how it was made. Leave it out only if you find a reason, and say so.");
    expect(warned(made((v, i) => (i === 5 ? 0.93 * v : v)), { origin: true })).toContain("Sample 6 (0.547) lies");
    // how far it lies is measured from the line through the others alone
    const y = made((v, i) => (i === 3 ? 1.12 * v : v));
    const others = lineThrough(AT.filter((_, i) => i !== 3), y.filter((_, i) => i !== 3))!;
    expect(astray(AT, y, lineThrough(AT, y)!)!.above).toBeCloseTo(y[3] - others.at([150])[0], 10);
  });

  it("tell it from a bend", () => {
    // absorbances that level off, so that the last one lies furthest from the line
    const bent = warned(made((v) => v - 0.25 * v ** 3));
    expect(bent).toContain("bend away from a straight line");
    expect(bent).not.toContain("lies");
    const y = made((v) => v - 0.25 * v ** 3);
    expect(bend(AT, y, lineThrough(AT, y)!)).toMatchObject({ levels: true });
    expect(bend(AT, made(), lineThrough(AT, made())!)).toBeNull();
  });

  it("don't call a line bent because each solution was read three times", () => {
    // made up with an error of up to 1.2%, and read to 0.001
    const each = (y: number[]) => y.flatMap((v) => [v - 0.001, v, v + 0.001]);
    const x = [2, 4, 6, 8, 10].flatMap((v) => [v, v, v]);
    const straight = each([0.166, 0.325, 0.498, 0.659, 0.815]);
    expect(bend(x, straight, lineThrough(x, straight)!)).toBeNull();
    const low = each([0.166, 0.318, 0.458, 0.585, 0.7]);
    expect(bend(x, low, lineThrough(x, low)!)).toMatchObject({ levels: true });
    // three standards read twice, the same each time, on a line to 0.001
    const [three, alike] = [[2, 2, 4, 4, 8, 8], [0.164, 0.164, 0.33, 0.33, 0.658, 0.658]];
    expect(bend(three, alike, lineThrough(three, alike)!)).toBeNull();
  });

  it("say that every \u00b1 is too small where each solution was read three times", () => {
    const [made, x] = [[0.166, 0.325, 0.498, 0.659, 0.815], [2, 4, 6, 8, 10].flatMap((v) => [v, v, v])];
    const y = made.flatMap((v) => [v - 0.001, v, v + 0.001]);
    const { report } = solved(ask("line", x, y, "concentration", "\u03bcM", ABSORBANCE));
    // the error of a line through the means of the five
    expect(lineThrough([2, 4, 6, 8, 10], made)!.scale[0].error).toBeCloseTo(7.9e-4, 5);
    expect(report!.steps.at(-1)).toContain("the standard error of the slope is 0.008649 / 10.9545 = 7.90 \u00d7 10^{\u22124}.");
    expect(report!.cautions).toEqual(["Repeated readings agree far better with one another than with the line. If each sample was made once and read several times, every \u00b1 here is too small. With each sample counted once, the molar absorption coefficient is 81600 \u00b1 800 M^{\u22121} cm^{\u22121}."]);
    expect(solved(ask("line", x, y, "time", "h", ABSORBANCE)).report!.cautions.join()).toMatch(/With each sample counted once, the slope is 0\.0816 \u00b1 0\.0008 h\^\{\u22121\}\.$/);
    // solutions that were all made by themselves scatter as the line does
    const apart = y.map((v, i) => v + [0.009, -0.007, 0.002, -0.01, 0.006][i % 5]);
    expect(bySample(x, apart, lineThrough(x, apart)!)).toBeNull();
    // and one standard of seven that was read twice changes next to nothing
    const [once, again] = [[...AT, AT[3]], [...made7(), made7()[3]]];
    expect(bySample(once, again, lineThrough(once, again)!)).toBeNull();
  });

  it("know what makes a line level off, in emission and in any other counts", () => {
    const y = made((v) => v - 0.25 * v ** 3).map((v) => 5e4 * v);
    expect(warned(y, { taken: LIGHT })).toContain("In fluorescence, strong samples absorb much of the light before it reaches the middle of the cell. Keep the absorbance below 0.1 there. Otherwise fit only the straight part.");
  });

  it("find a line that misses zero", () => {
    const y = made((v) => v + 0.05);
    expect(offZero(lineThrough(AT, y)!)!.map((v) => Number(v.toFixed(3)))).toEqual([0.047, 0.053]);
    expect(offZero(lineThrough(AT, made())!)).toBeNull();
    expect(offZero(lineThrough(AT, made(), true)!)).toBeNull();
  });

  it("say nothing of numbers that lie on the line, or of too few", () => {
    for (const n of [3, 4]) expect(astray(AT.slice(0, n), made().slice(0, n), lineThrough(AT.slice(0, n), made().slice(0, n))!)).toBeNull();
    const exact = AT.map((v) => 0.1 + 0.3 * v);
    expect([astray(AT, exact, lineThrough(AT, exact)!), bend(AT, exact, lineThrough(AT, exact)!)]).toEqual([null, null]);
  });
});

describe("unknown samples", () => {
  it("are read however they are typed", () => {
    const read = (text: string) => listIn(text).map((q) => (q.name ? [q.name, q.y] : (q.y ?? `${q.text}?`)));
    for (const text of ["0.380 0.653 0.854", "0.380, 0.653, 0.854", "0.380,0.653,0.854", "0.380; 0.653; 0.854", "0,380 0,653 0,854", "0,380, 0,653, 0,854", " 0.380\t0.653\n0.854 ", ", 0.380 , 0.653 ,0.854,"]) expect([text, read(text)]).toEqual([text, [0.38, 0.653, 0.854]]);
    expect(read("River: 0.42, Tap water: 0.57")).toEqual([["River", 0.42], ["Tap water", 0.57]]);
    expect(read("River = 0,42 0,44; Tap 2 = 0,57")).toEqual([["River", 0.42], ["River", 0.44], ["Tap 2", 0.57]]);
    expect(read("0.3, River: 0.42")).toEqual([0.3, ["River", 0.42]]);
    expect(read("\u22120.002 1.2e4 7")).toEqual([-0.002, 12000, 7]);
    // what can't be read is handed back, and nothing is made up
    expect(read("0.42 high 1,2,3")).toEqual([0.42, "high?", "1,2,3?"]);
    expect([read(""), read("River:")]).toEqual([[], []]);
  });

  const X = [0, 50, 100, 150, 200, 250, 300];
  const Y = [0.002, 0.116, 0.236, 0.351, 0.4675, 0.589, 0.702];
  // worked out by hand with the formula that is taught: s/b (1/m + 1/n + (c - mean)^2 / S)^1/2
  const n = X.length;
  const [mx, my] = [X, Y].map((v) => v.reduce((a, b) => a + b, 0) / n);
  const S = X.reduce((a, v) => a + (v - mx) ** 2, 0);
  const b = X.reduce((a, v, i) => a + (v - mx) * (Y[i] - my), 0) / S;
  const s = Math.sqrt(X.reduce((a, v, i) => a + (Y[i] - my - b * (v - mx)) ** 2, 0) / (n - 2));
  const found = (unknown: Asked["unknown"], more: Partial<Asked> = {}) => solved({ ...ask("line", X, Y, "concentration", "\u03bcM", ABSORBANCE), unknown, ...more }).report!;

  it("show the sum behind their error, and a range", () => {
    const r = found([{ name: "River", y: 0.4 }]);
    const c = mx + (0.4 - my) / b;
    const error = (s / b) * Math.sqrt(1 + 1 / n + (c - mx) ** 2 / S);
    expect(r.results.at(-1)).toEqual({ name: "River", value: `${pm(c, error)} \u03bcM`, note: `95%: ${(c - 2.5705818 * error).toFixed(0)} to ${(c + 2.5705818 * error).toFixed(0)}` });
    expect(r.steps.at(-1)).toMatch(/^Its standard error is s\/b times the square root of 1\/m \+ 1\/n \+ \(c \u2212 mean\)\^\{2\}\/\u03a3\(c \u2212 mean\)\^\{2\}: 0\.00\d+ \/ 0\.00\d+ \u00d7 \(1\/1 \+ 1\/7 \+ 0\.00\d+\)\^\{\(1\/2\)\} = 0\.\d+ \u03bcM\. That is the scatter of its one reading and of the line through 7 points\.$/);
    expect(Number(/= ([\d.]+) \u03bcM\. That/.exec(r.steps.at(-1)!)![1])).toBeCloseTo(error, 2);
    expect(wrongSums(plainReport("", r)).wrong).toEqual([]);
  });

  it("are known better from several readings", () => {
    const of = [0.398, 0.401, 0.401];
    const r = found([{ name: "River", y: 0.4, of, expected: 170 }]);
    const c = mx + (0.4 - my) / b;
    expect(r.results.at(-1)!.value).toBe(`${pm(c, (s / b) * Math.sqrt(1 / 3 + 1 / n + (c - mx) ** 2 / S))} \u03bcM`);
    expect(r.steps.join("\n")).toContain("River was read 3 times: (0.398 + 0.401 + 0.401) / 3 = 0.4.");
    expect(r.written.result).toMatch(/River: \S+ \u00b1 \S+ \u03bcM from 3 readings, a recovery of \d+\.\d%/);
    expect(wrongSums(plainReport("", r)).wrong).toEqual([]);
    // and through zero, without the share of the mean
    const zero = found([{ name: "River", y: 0.4 }], { origin: true });
    expect(zero.steps.at(-1)).toContain("the square root of 1/m + c^{2}/\u03a3c^{2}: ");
    expect(wrongSums(plainReport("", zero)).wrong).toEqual([]);
  });

  it("says beside the first number what \u00b1 is", () => {
    for (const [name, o] of ALL) {
      const { results } = solved(o).report!;
      const said = results.filter((v) => v.note?.startsWith("\u00b1 is one standard error"));
      expect([name, said.map((v) => v.name)]).toEqual([name, results.filter((v) => v.value.includes("\u00b1")).slice(0, 1).map((v) => v.name)]);
    }
  });
});

describe("what isn't in the fit", () => {
  it("is named with its value", () => {
    expect(leftOut([{ name: "KMnO4 200 uM", y: 0.4741 }])).toBe("KMnO4 200 uM (0.4741) was excluded from the fit.");
    expect(["mAU\u00b7s", "%", "a.u."].map((unit) => leftOut([{ name: "Tea", y: 196 }], undefined, unit))).toEqual(["Tea (196 mAU\u00b7s) was excluded from the fit.", "Tea (196%) was excluded from the fit.", "Tea (196) was excluded from the fit."]);
    expect(leftOut([{ name: "A", y: 0.1 }, { name: "B", y: NaN }, { name: "C", y: 12 }])).toBe("A (0.1), B (nothing to read there) and C (12) were excluded from the fit.");
    expect(leftOut(Array.from({ length: 30 }, (_, i) => ({ name: `S${i + 1}`, y: i })))).toBe("S1 (0), S2 (1), S3 (2), S4 (3), S5 (4) and 25 more were excluded from the fit.");
    // points of a table, by where they lie
    expect(leftOut([{ name: "200 mM", y: 0.474 }], "above 150 mM")).toBe("The point above 150 mM was excluded from the fit: 200 mM (0.474).");
    expect(leftOut([{ name: "pH 2", y: 1 }, { name: "pH 12", y: 3 }], "outside pH 3 to pH 11")).toBe("The 2 points outside pH 3 to pH 11 were excluded from the fit: pH 2 (1) and pH 12 (3).");
    expect(leftOut(Array.from({ length: 400 }, (_, i) => ({ name: `${i} s`, y: i })), "above 60 s")).toBe("The 400 points above 60 s were excluded from the fit.");
  });

  it("stands in the working and in the text of every fit", () => {
    const left = leftOut([{ name: "Sample 9", y: 0.7 }]);
    for (const [name, asked] of ALL) {
      const r = solved({ ...asked, left }).report!;
      expect([name, r.steps.filter((s) => s === left).length, r.written.method.filter((m) => m.text === left).length]).toEqual([name, 1, 1]);
      expect(JSON.stringify(solved(asked).report)).not.toContain("excluded from the fit");
    }
  });
});

describe("points that are kept as a trace", () => {
  const names = ["S 0 h", "S 1 h", "S 2 h"];
  const said = howTaken(ABSORBANCE, names, leftOut([{ name: "S 4 h", y: 0.2 }]));
  const kept: Spectrum = { name: "Absorbance at 520 nm", source: "Series", kind: "other", x: Float64Array.of(0, 1, 2), y: Float64Array.of(0.5, 0.4, 0.3), xUnit: "other", yUnit: "", xTitle: "Time (h)", yTitle: ABSORBANCE.label, taken: said, warnings: ["The top of S 0 h is flat."] };

  it("know from what they were taken, and what was left out", () => {
    expect(said).toBe("The absorbance at 520 nm was taken from S 0 h, S 1 h and S 2 h. S 4 h (0.2) was excluded.");
    expect(howTaken(LIGHT, Array.from({ length: 30 }, (_, i) => `Run ${i + 1}`))).toBe("The emission at 600 nm was taken from 30 traces, Run 1 to Run 30.");
  });

  it("say it in good English, and leave symbols as they are", () => {
    const of = (words: string) => howTaken({ words }, ["A", "B"]);
    expect(of("the total pore volume")).toBe("The total pore volume was taken from A and B.");
    expect(of("the integrated emission, above a linear baseline")).toMatch(/ linear baseline was taken /);
    expect([of("the counts"), of("the positions of the band")].every((v) => v.includes(" were taken "))).toBe(true);
    expect([of("k"), of("\u03c4")]).toEqual(["k was taken from A and B.", "\u03c4 was taken from A and B."]);
    const said = (words: string, relation: Relation, y: number[]) => {
      const r = relate(ask(relation, [1, 2, 3, 4, 5], y, "concentration", "mM", { label: "", words }));
      return typeof r === "string" ? r : `${r.report!.written.result} ${r.report!.written.method[0].text} ${r.report!.steps.join(" ")}`;
    };
    expect(said("k", "line", [1, 2.1, 2.9, 4, 5.1])).toMatch(/^A linear fit of k against concentration has a slope of .* k was fitted against concentration/);
    expect(said("the values", "line", [1, 2.1, 2.9, 4, 5.1])).toMatch(/^A linear fit of the values against concentration has a slope of .* The values were fitted against concentration/);
    expect(said("the values", "zero", [1, 2, 3, 4, 5])).toMatch(/^The values don\u2019t change their sign, so there is no place where they cross zero/);
    expect(said("the values", "zero", [-2, -1, 1, 2, 3])).toMatch(/^The values cross zero at 2.5 mM .* The zero crossing of the values was found by linear interpolation between .* The values are \u22121 at c 2 mM/);
    expect(said("the signal", "zero", [-2, -1, 1, 2, 3])).toMatch(/^The signal crosses zero at 2.5 mM .* The zero crossing of the signal was found by linear interpolation between .* The signal is \u22121 at c 2 mM/);
  });

  it("are named with the terms of papers in the text for Word", () => {
    const x = [0, 1, 2, 3, 4, 6, 8];
    const text = (o: Asked) => {
      const r = solved(o);
      return [r.report!.written.result, ...r.report!.written.method.map((m) => m.text), r.caption];
    };
    const falling = ask("rate", x, x.map((t) => 0.1 + 0.8 * Math.exp(-0.4 * t) + 1e-3 * Math.sin(9 * t)), "time", "min", ABSORBANCE, { form: "1", sample: "Dots" });
    const [fall, how, plot] = text(falling);
    expect(fall).toMatch(/^For Dots, a first-order fit of the absorbance at 520 nm against time gives ~\{k\} = \S+ \u00b1 \S+ min\^\{\u22121\} and a half-life of 1\.7\d min \(~\{R\}\^\{2\} = /);
    // the page and the text give the same square of R, and a fit that leaves something over isn't perfect
    for (const o of [falling, ask("line", x, x.map((t) => 0.1 + 0.2 * t + 1e-3 * Math.sin(9 * t)), "concentration", "mM", ABSORBANCE)]) {
      const { report } = solved(o);
      const r2 = report!.results.find((r) => r.name === "R^{2}")!.value;
      expect(r2).toMatch(/^0\.9999\d$/);
      expect(report!.written.result).toContain(`~{R}^{2} = ${r2}, `);
    }
    expect(how).toMatch(/^Rate constants were determined by fitting .* first-order reaction by unweighted least squares, with the final value as a free parameter\. Uncertainties \(\u00b1\) are standard errors\.$/);
    expect(plot).toBe("Absorbance at 520 nm of [sample] in [solvent] against time, with a first-order fit.");
    expect(solved({ ...falling, straight: true }).caption).toBe("First-order kinetic plot of [sample] in [solvent], from the absorbance at 520 nm, with the final value from the fit. The line is the fit.");
    const ph = [4, 5, 6, 6.5, 7, 7.5, 8, 9];
    const [pka, by, curve] = text(ask("pka", ph, ph.map((v) => 0.2 + 0.6 / (1 + 10 ** (7 - v)) + 1e-3 * Math.sin(9 * v)), "ph", "", ABSORBANCE));
    expect(pka).toMatch(/^p~\{K\}_\{a\} = (?:7\.0|6\.99)\d* \u00b1 \S+, from the absorbance at 520 nm at 8 pH values between 4 and 9\.$/);
    expect(by).toContain("It is an apparent p~{K}_{a}, valid for the ionic strength and temperature of these solutions.");
    expect(curve).toContain("against pH. The line is a fit with the Henderson\u2013Hasselbalch equation, with p~{K}_{a} = 7.0");
    // square brackets are gaps to fill in for Word, so no equation has them
    for (const form of ["one", "two", "part"] as const) {
      const [, law] = text(ask("quench", QUENCHED[0], QUENCHED[1], "concentration", "mM", LIGHT, { form }));
      expect(law).toContain({ one: ", ~{F}_{0}/~{F} = 1 + ~{K}_{SV}~{c}_{Q}, where", two: ", ~{F}_{0}/~{F} = (1 + ~{K}_{1}~{c}_{Q})(1 + ~{K}_{2}~{c}_{Q}), where", part: ", ~{F}/~{F}_{0} = 1 \u2212 ~{a} + ~{a}/(1 + ~{K}_{SV}~{c}_{Q}), where" }[form]);
      expect(runs(law).filter((q) => q.gap)).toEqual([]);
    }
    const second = ask("rate", SECOND[0], SECOND[1], "time", "min", ABSORBANCE, { form: "2" });
    expect(text(second)[0]).toMatch(/ gives ~\{kc\}_\{0\} = \S+ \u00b1 \S+ min\^\{\u22121\}, the product of the rate constant and the initial concentration, and a first half-life of /);
    expect(text({ ...second, amount: 0.002 })[0]).toMatch(/ min\^\{\u22121\}, and thus a rate constant ~\{k\} = \S+ \u00b1 \S+ M\^\{\u22121\} min\^\{\u22121\} for an initial concentration ~\{c\}_\{0\} = 0\.002 M, and a first half-life of /);
    // what nobody has named is to be filled in, and isn't called "what was changed"
    const other = ask("line", x, x.map((v) => 1 + v + 0.01 * Math.sin(9 * v)), "other", "", ABSORBANCE);
    expect(text(other).join(" ").match(/against \[the quantity that was varied\]/g)).toHaveLength(3);
    expect(text({ ...other, relation: "own", own: { ...untyped(), formula: "a*x + b" } }).join(" ").match(/against \[the quantity that was varied\]/g)).toHaveLength(2);
  });

  it("from isotherms, are of a powder in no solvent, and their pressure is no unit", () => {
    const iso: Spectrum = { name: "MOF", source: "", kind: "iso", x: Float64Array.of(0.1, 0.9), y: Float64Array.of(1, 2), xUnit: "p/p0", yUnit: "cm3/g", warnings: [] };
    const warm = [280, 290, 300, 310];
    const told = (o: Parameters<typeof describeTaking>[1]) => solved(ask("line", warm, warm.map((v) => 1 + v + Math.sin(9 * v)), "temperature", "K", describeTaking([iso as never], o)));
    const uptake = told({ take: "at", at: 0.95 });
    expect(uptake.report!.written.result).toMatch(/^A linear fit of the uptake at ~\{p\}\/~\{p\}_\{0\} = 0\.95 against temperature has a slope of \S+ \u00b1 \S+ cm\^\{3\}\(STP\) g\^\{\u22121\} K\^\{\u22121\} \(~\{R\}/);
    expect(uptake.report!.written.method[0].text).toMatch(/^The uptake at ~\{p\}\/~\{p\}_\{0\} = 0\.95 was fitted against temperature /);
    // the working on the page stays as it was
    expect(uptake.report!.steps.join(" ")).not.toContain("~{");
    const under = (r: Answer) => caption({ traces: [iso as never], unit: "p/p0", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [], own: r.caption });
    expect(under(uptake)).toBe("Uptake at ~{p}/~{p}_{0} = 0.95 of [sample] against temperature, with a linear fit.");
    expect(under(told({ take: "bet" }))).toBe("BET surface area of [sample] against temperature, with a linear fit.");
    expect(under(told({ take: "volume" }))).toBe("Pore volume of [sample] against temperature, with a linear fit.");
    expect(methods([], [{ ...kept, taken: howTaken({ words: "the uptake at p/p_{0} = 0.95" }, ["A", "B"]) }], [], "1").methods.join(" ")).toContain("The uptake at ~{p}/~{p}_{0} = 0.95 was taken from A and B.");
  });

  it("say so in the methods, where nothing claims that they were recorded", () => {
    const text = methods([], [kept], [], "1").methods.join(" ");
    expect(text).toContain(said);
    expect(text).not.toMatch(/recorded|path length/);
    expect(methods([], [kept, spectrum("S 0 h", "absorption", () => 1)], [], "1").methods.join(" ")).toMatch(/Absorption spectra were recorded .*The absorbance at 520 nm was taken from S 0 h/);
    // and it is still known when a saved project is opened
    const [back] = readWork(writeWork({ pictures: [], controls: {}, view: { group: "other", unit: "other", normalise: "none", normaliseChosen: false }, structures: [], traces: [{ ...kept, id: 1, visible: true }] }, "0")).traces;
    expect([back.taken, back.warnings]).toEqual([said, kept.warnings]);
    // version 0.34 kept points without a word about where they were from, and then said that they had been recorded
    const [older] = readWork(writeWork({ pictures: [], controls: {}, view: { group: "other", unit: "other", normalise: "none", normaliseChosen: false }, structures: [], traces: [{ ...kept, taken: undefined, id: 1, visible: true }] }, "0")).traces;
    const old = methods([], [{ ...kept, taken: older.taken }], [], "1").methods.join(" ");
    expect(old).toContain("The points of \u201cAbsorbance at 520 nm\u201d were taken from [which samples].");
    expect(old).not.toMatch(/recorded|path length/);
    // made-up data stay made up
    expect(methods([], [{ ...kept, recorded: { simulated: true } }], [], "1").methods.join(" ")).toMatch(/simulated examples.*was taken from S 0 h/);
  });

  it("keep their names, and repeats as means their standard deviations", () => {
    const list = [["A1", 0, 5], ["B1", 2, 7], ["B2", 2, 9], ["B3", 2, 11], ["C1", 4, 12]].map(([name, x, y]) => ({ name, x, y }) as Asked["readings"][0]);
    expect(pointsOf(list, true)).toEqual({ x: Float64Array.of(0, 2, 4), y: Float64Array.of(5, 9, 12), errors: Float64Array.of(NaN, 2, NaN), given: "sd", called: ["A1", "B1, B2, B3", "C1"] });
    expect(pointsOf(list, false)).toEqual({ x: Float64Array.of(0, 2, 2, 2, 4), y: Float64Array.of(5, 7, 9, 11, 12), called: ["A1", "B1", "B2", "B3", "C1"] });
    // a single reading keeps the error that a table gives for it, and a mean has that of its repeats
    const barred = (given?: "sd" | "se") => pointsOf(list.map((q) => ({ ...q, error: 0.4, given })), true);
    expect(barred("sd").errors).toEqual(Float64Array.of(0.4, 2, 0.4));
    // and what they are is only said where all are the same
    expect([barred("sd").given, barred("se").given, barred().given]).toEqual(["sd", undefined, undefined]);
    const mixed = pointsOf([...list.slice(1, 3), { ...list[4], error: 0.4 }], true);
    expect([mixed.errors, mixed.given]).toEqual([Float64Array.of(Math.SQRT2, 0.4), undefined]);
    expect(pointsOf(list.map((q) => ({ ...q, error: 0.4, given: "se" as const })), false).given).toBe("se");
    expect(howTaken(LIGHT, ["S 1", "S 2", "S 3"], "", [3])).toBe("The emission at 600 nm was taken from S 1, S 2 and S 3. Points are means of 3 repeats, with their standard deviation.");
    expect(howTaken(LIGHT, ["S 1", "S 2", "S 3"], "", [1, 2, 4, 2])).toContain("Points are means of 1 to 4 repeats, with their standard deviation.");
  });
});

describe("the errors that a table gives", () => {
  /** The same series with an error of 1% for each reading. */
  const barred = (o: Asked): Asked => ({ ...o, readings: o.readings.map((q) => ({ ...q, error: 0.01 * q.y })) });

  it("are turned with the readings into those of the plot", () => {
    // all readings 1% higher or lower move a point of ln k by 0.01
    expect(solved(barred(ask("arrhenius", WARM[0], WARM[1], "temperature", "\u00b0C", RATE))).points.map((q) => q.error!.toFixed(6))).toEqual(WARM[1].map(() => "0.010000"));
    // F0/F has the same share of error as F, and so has a table of F0/F itself
    for (const more of [{}, { ratio: true }]) {
      const o = ask("quench", QUENCHED[0], more.ratio ? QUENCHED[1].map((v) => 1000 / v) : QUENCHED[1], "concentration", "mM", LIGHT, more);
      for (const q of solved(barred(o)).points) expect(q.error! / q.y).toBeCloseTo(0.01, 9);
    }
    // on the straight plots of a reaction the end value counts too
    const first = solved(barred(ask("rate", FIRST[0], FIRST[1], "time", "min", ABSORBANCE, { form: "1", straight: true, end: 0.1 })));
    first.points.forEach((q, i) => expect(q.error).toBeCloseTo((0.01 * FIRST[1][i]) / (FIRST[1][i] - 0.1), 9));
    const second = solved(barred(ask("rate", SECOND[0], SECOND[1], "time", "h", ABSORBANCE, { form: "2", straight: true, end: 0 })));
    second.points.forEach((q) => expect(q.error! / q.y).toBeCloseTo(0.01, 9));
    // and elsewhere they are those of the table
    for (const [name, o] of ALL.filter(([, q]) => !q.straight && q.relation !== "quench" && q.relation !== "arrhenius")) expect([name, solved(barred(o)).points.map((q) => q.error)]).toEqual([name, solved(o).points.map((q) => 0.01 * q.y)]);
  });

  it("don\u2019t go into the fit, which the working says", () => {
    for (const [name, o] of ALL) {
      const [plain, with_] = [solved(o), solved(barred(o))];
      expect([name, with_.found, with_.report!.results]).toEqual([name, plain.found, plain.report!.results]);
      expect([name, with_.report!.steps.filter((s) => s.includes("errors of the table")).length, plain.report!.steps.filter((s) => s.includes("errors of the table")).length]).toEqual([name, 1, 0]);
    }
  });
});

describe("several tables as repeats", () => {
  const at = (name: string, xTitle: string | undefined, x: number[]) => ({ name, xTitle, x: Float64Array.from(x) });
  const both = (...tables: ReturnType<typeof at>[]) => (chosen: { what?: What; unit?: string } = {}) => across(tables, { what: "", unit: "", title: "", ...chosen });
  const [small, large] = [[0, 1e-6, 2e-6, 5e-6], [0, 1, 2, 5]];
  const same = both(at("tiny", "Concentration (M)", small), at("big", "Concentration (\u00b5M)", large));

  it("are brought into one unit first", () => {
    const a = same();
    expect([a.unit, a.x[0], a.x[1], a.clash]).toEqual(["M", small, small, undefined]);
    const y = [0.002, 0.081, 0.163, 0.401];
    const line = (x: number[][]) => solved({ readings: readings(x.flat(), x.flatMap(() => y)), what: a.what, unit: a.unit, title: a.title, taken: ABSORBANCE, relation: "line" }).report!.results[0].value;
    expect(line(a.x)).toBe("79860 \u00b1 170 M^{\u22121} cm^{\u22121}");
    expect(a.steps).toEqual(["The numbers of \u201cbig\u201d are in \u03bcM, and the axis is in M: 1 / 1.000 \u00d7 10^{6} = 1.000 \u00d7 10^{\u22126} M for the first above zero."]);
    // also where the unit that was chosen is another one, can't be reached, or there is none on the axis
    expect(same({ unit: "nM" }).x).toEqual([[0, 1000, 2000, 5000], [0, 1000, 2000, 5000]]);
    for (const chosen of [{ unit: "mg/L" }, { what: "other" as What }]) expect(same(chosen).x).toEqual([small, small]);
    expect(same({ unit: "mg/L" }).doubts.join()).toContain("can\u2019t be turned into mg/L");
  });

  it("aren't put together where the axes don't fit", () => {
    const clash = (...t: [string, string][]) => both(...t.map(([name, title]) => at(name, title, large)))().clash;
    expect(clash(["a", "Concentration (mM)"], ["b", "Concentration (mg/L)"])).toBe("These tables can\u2019t be taken as repeats of each other: \u201ca\u201d has concentrations in mM, and \u201cb\u201d concentrations in mg/L. Choose one of them under \u201cTrace\u201d.");
    expect(clash(["a", "Concentration (mM)"], ["b", "Time (min)"])).toContain("\u201ca\u201d has concentrations in mM, and \u201cb\u201d times in min");
    expect(clash(["a", "pH"], ["b", "Temperature (\u00b0C)"])).toContain("\u201ca\u201d has values of pH, and \u201cb\u201d temperatures in \u00b0C");
    expect(clash(["a", "Conc"], ["b", "c / mM"], ["c", "c / mg L-1"])).toContain("\u201cb\u201d has concentrations in mM, and \u201cc\u201d concentrations in mg/L");
    for (const fits of [["Time (h)", "Time (min)", "t / s"], ["Conc. (mM)", "Conc. (mM)"], ["pH", "pH"], ["x", "x"]]) expect(clash(...fits.map((q, i): [string, string] => [String(i), q]))).toBeUndefined();
  });

  it("say so where one of them gives no unit", () => {
    for (const title of ["Concentration", "Concentration (?M)", undefined]) {
      const a = both(at("a", "Concentration (mM)", large), at("b", title, large))({ unit: "\u03bcM" });
      expect([a.x[1], a.doubts]).toEqual([[0, 1000, 2000, 5000], ["The title of \u201cb\u201d gives no unit that is known here. Its numbers are taken to be in mM, like those of \u201ca\u201d."]]);
    }
    // the first of them too
    expect(both(at("a", undefined, large), at("b", "Time (min)", large))()).toMatchObject({ what: "time", unit: "min", doubts: ["The title of \u201ca\u201d gives no unit that is known here. Its numbers are taken to be in min, like those of \u201cb\u201d."] });
  });

  it("need the same readings", () => {
    const read = (...t: [string, Kind, string?][]) => readingsOf(t.map(([name, kind, yTitle]) => ({ name, kind, yTitle })));
    expect(read(["a", "absorption"], ["b", "emission"]).clash).toContain("\u201ca\u201d holds the absorbance, and \u201cb\u201d the emission");
    expect(read(["a", "other", "Size (nm)"], ["b", "other", "Zeta potential (mV)"]).clash).toContain("\u201ca\u201d holds \u201cSize (nm)\u201d, and \u201cb\u201d \u201cZeta potential (mV)\u201d");
    expect(read(["a", "other", "Size (nm)"], ["b", "other", "PDI"])).toEqual({ doubt: "By their titles, \u201ca\u201d holds \u201cSize (nm)\u201d, and \u201cb\u201d \u201cPDI\u201d. They are averaged all the same, so check that they are the same thing." });
    for (const fits of [["Run 1", "Run 2", "Run 3"], ["Size (nm)", "size (nm)"], ["Counts 1", "Counts 2"], [undefined, undefined]]) expect(read(...fits.map((q, i): [string, Kind, string?] => [String(i), "other", q]))).toEqual({});
    expect(read(["a", "absorption"], ["b", "absorption"])).toEqual({});
  });
});

describe("what a series follows", () => {
  it.each<[string, Asked, value: number, error: number, range: [number, number]]>([
    ["quenching", ask("quench", QUENCHED[0], QUENCHED[1], "concentration", "M", LIGHT), 0.15345372, 0.00156525, [0.149463, 0.15751]],
    ["quenching in part", ask("quench", PARTLY[0], PARTLY[1], "concentration", "M", LIGHT, { form: "part" }), 0.54842723, 0.0184326, [0.502468, 0.597824]],
    ["first order", ask("rate", FIRST[0], FIRST[1], "time", "min", ABSORBANCE, { form: "1" }), 0.10913231, 0.00129414, [0.105991, 0.112319]],
    ["second order", ask("rate", SECOND[0], SECOND[1], "time", "min", ABSORBANCE, { form: "2" }), 0.20136762, 0.00187296, [0.196605, 0.206228]],
    ["binding", ask("bind", BOUND[0], BOUND[1], "concentration", "mM", LIGHT), 0.72890372, 0.070968, [0.58294, 0.916184]],
    ["binding, with the partner's share taken off", ask("bind", BOUND[0], BOUND[1], "concentration", "mM", LIGHT, { amount: 0.5 }), 0.39617175, 0.0111843, [0.369685, 0.42427]],
    ["a pKa", ask("pka", ACID[0], ACID[1], "ph", "", ABSORBANCE), 6.4279295, 0.00577715, [6.4146, 6.44126]],
    ["an activation energy", ask("arrhenius", WARM[0], WARM[1], "temperature", "\u00b0C", RATE), 59.774343, 0.279255, [58.8856, 60.6631]],
    ["a straight line", ask("line", LINE[0], LINE[1], "concentration", "mM", ABSORBANCE), 0.05007142857, 0.000318905441, [0.05007142857 - 2.7764451 * 0.000318905441, 0.05007142857 + 2.7764451 * 0.000318905441]],
  ])("%s, as SciPy finds it", (_, o, value, error, range) => {
    const [k] = solved(o).found;
    expect(k.value / value).toBeCloseTo(1, 5);
    expect(k.error / error).toBeCloseTo(1, 3);
    expect(k.range[0] / range[0]).toBeCloseTo(1, 3);
    expect(k.range[1] / range[1]).toBeCloseTo(1, 3);
  });

  it("writes working that adds up", () => {
    for (const [name, o] of ALL) {
      const text = plainReport("t", solved(o).report!);
      const v = wrongSums(text);
      expect([name, v.wrong]).toEqual([name, []]);
      expect([name, v.checked >= 1]).toEqual([name, true]);
      expect(text).not.toMatch(/NaN|Infinity|undefined|null/);
    }
  });

  it("tells one form from another", () => {
    const form = (name: string) => solved(ALL.find(([n]) => n === name)![1]).form;
    expect([form("quenching"), form("quenching in part"), form("first order"), form("second order")]).toEqual(["one", "part", "1", "2"]);
    const two = solved(ask("quench", QUENCHED[0], QUENCHED[0].map((c, i) => (1000 * [1, 1.004, 0.997, 1.002, 0.998, 1.003, 0.999][i]) / (1 + 0.2 * c) / (1 + 0.15 * c)), "concentration", "M", LIGHT));
    expect([two.form, two.choices.find((c) => c.form === "two")!.verdict]).toEqual(["two", "Fits best"]);
    expect(two.choices.find((c) => c.form === "one")!.verdict).toBe("Too simple");
  });

  it("reads unknown samples off the line, with the error of the line and of the reading", () => {
    const r = solved(ALL[0][1]).report!;
    // (0.26 − a)/b, and s/b (1 + 1/n + (x − mean)²/Sxx)^½, done by hand
    expect(r.results.find((v) => v.name === "River")!.value).toBe("5.16 \u00b1 0.06 \u03bcM");
    expect(r.cautions.join()).toContain("Tap lies outside the range");
    expect(r.results[0]).toMatchObject({ name: "Molar absorption coefficient", value: "50100 \u00b1 300 M^{\u22121} cm^{\u22121}" });
  });

  it("warns when the answer rests on little", () => {
    const said = (o: Asked) => solved(o).report!.cautions.join(" ");
    expect(said(ask("rate", FIRST[0].slice(0, 5), FIRST[1].slice(0, 5), "time", "min", ABSORBANCE))).toContain("half-lives");
    expect(said(ask("bind", BOUND[0].slice(0, 5), BOUND[1].slice(0, 5), "concentration", "mM", LIGHT))).toMatch(/is bound at the last point|nearly on a straight line/);
    expect(said(ask("pka", ACID[0].slice(0, 6), ACID[1].slice(0, 6), "ph", "", ABSORBANCE))).toContain("basic end is only guessed");
    expect(said(ask("line", [0, 1, 2, 3, 4, 5], [0, 0.9, 1.7, 2.3, 2.7, 2.9], "concentration", "mM", ABSORBANCE))).toMatch(/bend away.*stray light.*highest absorbance is 2.9/);
    expect(said(ask("line", QUENCHED[0], QUENCHED[1], "concentration", "mM", LIGHT))).toContain("Try the fit for quenching");
    expect(said(ask("quench", QUENCHED[0], QUENCHED[1], "concentration", "mM", LIGHT, { tau: 5 }))).toContain("static quenching");
    expect(said(ask("arrhenius", [20, 25, 30], [1, 1.5, 2.1], "temperature", "K", RATE))).toContain("only 10 degrees");
  });

  it("explains what it can't do", () => {
    expect(relate(ask("line", [1], [1], "concentration", "mM", ABSORBANCE))).toContain("at least two samples");
    expect(relate(ask("line", [1, 1, 1], [1, 2, 3], "concentration", "mM", ABSORBANCE))).toContain("the same");
    expect(relate(ask("quench", [0, 1, 2, 3], [5, 3, 0, 1], "concentration", "mM", LIGHT))).toContain("above zero");
    expect(relate(ask("bind", [-1, 1, 2, 3], [5, 3, 2, 1], "concentration", "mM", LIGHT))).toContain("below zero");
    expect(relate(ask("rate", [0, 1, 2], [3, 2, 1], "time", "s", LIGHT))).toContain("at least 4 samples");
    expect(relate(ask("arrhenius", [-300, 1, 2], [3, 2, 1], "temperature", "\u00b0C", RATE))).toContain("absolute zero");
  });

  it("never writes a number that isn't one", () => {
    const next = noise(5);
    const odd = [() => 1, (i: number) => i, (i: number) => 10 - i, (i: number) => (i === 3 ? 1e6 : 1), (i: number) => 1e-9 * (i + 1), (i: number) => 1e9 * (i + 1), () => next() + 0.01, (i: number) => (i % 2 ? 2 : 1), (i: number) => (i < 3 ? 1 : 2), (i: number) => i ** 6 + 1];
    const kinds: [Relation, What, string, Taken, string[]][] = [["line", "concentration", "mM", ABSORBANCE, [""]], ["quench", "concentration", "mM", LIGHT, ["", "one", "two", "part"]], ["rate", "time", "s", ABSORBANCE, ["", "0", "1", "2"]], ["bind", "concentration", "nM", LIGHT, [""]], ["pka", "ph", "", ABSORBANCE, [""]], ["arrhenius", "temperature", "\u00b0C", RATE, [""]]];
    for (const [relation, what, unit, taken, forms] of kinds) {
      for (const [k, f] of odd.entries()) {
        for (const form of forms) {
          for (const n of [3, 4, 7]) {
            const x = Array.from({ length: n }, (_, i) => i);
            const r = relate(ask(relation, x, x.map(f), what, unit, taken, { form, tau: 10, amount: relation === "bind" ? 2 : undefined, straight: true, unknown: [{ name: "u", y: 0.5 }] }));
            if (typeof r === "string") continue;
            expect([relation, form, k, n, /NaN|Infinity|undefined/.exec(plainReport("t", r.report!) + r.caption + JSON.stringify(r.choices))?.[0]]).toEqual([relation, form, k, n, undefined]);
            expect(r.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
          }
        }
      }
    }
  });

  it("draws the curve where the points are", () => {
    for (const [name, o] of ALL) {
      const r = solved(o);
      for (const p of r.points) {
        const c = r.curve!;
        const near = c.x.reduce((best, x, i) => (Math.abs(x - p.x) < Math.abs(c.x[best] - p.x) ? i : best), 0);
        const size = Math.max(...r.points.map((q) => Math.abs(q.y)));
        expect([name, Math.abs(c.y[near] - p.y) < (name === "falling line" ? 0.2 : 0.09) * size]).toEqual([name, true]);
      }
    }
  });

  it("writes values as well as they are known", () => {
    expect([pm(84213, 512), pm(1.234, 0.0567), pm(2.345e6, 3.1e4), pm(-60000, 11000), pm(4.2e-5, 3e-6)]).toEqual(["84200 \u00b1 500", "1.23 \u00b1 0.06", "(2.35 \u00b1 0.03) \u00d7 10^{6}", "\u221260000 \u00b1 11000", "(4.2 \u00b1 0.3) \u00d7 10^{\u22125}"]);
    // an error larger than the constant says that only its size is known
    const r = solved(ask("quench", [0, 1, 2, 3, 4], [100, 97, 101, 96, 99], "concentration", "mM", LIGHT)).report!;
    expect(r.results[0].value).toMatch(/^about/);
  });

  it("brings repeats together", () => {
    expect(repeats(readings([0, 1, 1, 1, 2], [5, 1, 2, 3, 7])).map((r) => [r.x, r.y, r.sd, r.n])).toEqual([[0, 5, 0, 1], [1, 2, 1, 3], [2, 7, 0, 1]]);
  });
});

const x = Float64Array.from({ length: 301 }, (_, i) => 400 + i);
const spectrum = (name: string, kind: Kind, f: (nm: number) => number): Spectrum => ({ name, source: "", kind, x, y: x.map(f), xUnit: "nm", yUnit: "", warnings: [] });

describe("which form is taken by itself", () => {
  const forms = (r: Answer) => Object.fromEntries(r.choices.map((c) => [c.form, c.verdict]));

  it("adds a second constant for quenching only if chance would seldom make it look better", () => {
    // one constant of 100 per M, with 2% of noise that by chance bends upwards
    const [x, y] = [[0, 2, 4, 6, 8, 10], [971.7, 827.1, 723.9, 638.3, 553.1, 491.8]];
    const r = solved(ask("quench", x, y, "concentration", "mM", LIGHT));
    expect(r.form).toBe("one");
    const [k] = r.found;
    expect([Math.abs(k.value - 100) < 5, k.range[0] < 100 && k.range[1] > 100]).toEqual([true, true]);
    expect(forms(r)).toEqual({ one: "Enough", two: "A little better", part: "No real gain" });
    expect(r.report!.cautions.join(" ")).not.toContain("more than chance");
    expect(solved(ask("quench", x, y, "concentration", "mM", LIGHT, { form: "two" })).report!.cautions.join(" ")).toContain("A second constant isn't clearly supported by the points (p = 0.034). Use the simple equation.");
    // where a part is really out of reach, it is still found
    expect(solved(ask("quench", PARTLY[0], PARTLY[1], "concentration", "mM", LIGHT)).form).toBe("part");
  });

  it("says when pH readings lie far from the curve of one proton", () => {
    const x = [3, 4, 5, 6, 7, 8, 9, 10];
    const share = (ph: number, k: number) => 1 / (1 + 10 ** (k - ph));
    const told = (y: number[]) => solved(ask("pka", x, y, "ph", "", ABSORBANCE)).report!.cautions.join(" ");
    // two protons, at pH 5 and 8, with one reading for each unit, and one proton with 2% of noise
    expect(told(x.map((p) => 0.1 + 0.4 * share(p, 5) + 0.4 * share(p, 8)))).toContain("The readings typically lie 15% of the whole change away from this curve. Either they scatter that much, or more than one proton comes off in this range. Measure every half pH unit to see which.");
    expect(told(x.map((p, i) => 0.1 + 0.8 * (share(p, 6.4) + (i % 2 ? 0.02 : -0.02))))).not.toContain("away from this curve");
  });

  it("stays with first order unless second order is clearly better", () => {
    // first order with 0.12 per minute and 1% of noise that by chance looks more like second order
    const [x, y] = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 10], [1.004, 0.883, 0.797, 0.723, 0.649, 0.593, 0.539, 0.502, 0.446, 0.363]];
    const r = solved(ask("rate", x, y, "time", "min", ABSORBANCE));
    expect([r.form, forms(r)]).toEqual(["1", { 0: "Clearly worse", 1: "Fits a little less well", 2: "Fits best" }]);
    expect(r.found[0].range[0] < 0.12 && r.found[0].range[1] > 0.12).toBe(true);
    expect(r.report!.cautions.join(" ")).toContain("Second order fits these points a little better, but not clearly. Follow the reaction for longer to tell them apart.");
    expect(solved(ask("rate", x, y, "time", "min", ABSORBANCE, { form: "2" })).report!.cautions.join(" ")).not.toContain("order fits these points");
    // a reaction that is of second order is still found, and so is one that goes evenly
    expect(solved(ask("rate", SECOND[0], SECOND[1], "time", "h", ABSORBANCE)).form).toBe("2");
    const even = Array.from({ length: 10 }, (_, i) => 1 - 0.05 * i + (i % 2 ? 0.004 : -0.004));
    expect(solved(ask("rate", even.map((_, i) => i), even, "time", "s", ABSORBANCE)).form).toBe("0");
  });
});

describe("numbers from spectra", () => {
  const series = [0, 1, 2, 4].map((c) => spectrum(`${c} mM`, "absorption", (nm) => 0.02 + c * 0.1 * gauss(nm, 520, 40) + 0.5 * gauss(nm, 430, 20)));

  it("finds the band that changes", () => {
    expect(whereTheyDiffer(series)).toBe(520);
  });

  it("finds it in light that came through, and in infrared spectra", () => {
    const light = series.map((t): Spectrum => ({ ...t, kind: "transmittance", yUnit: "%", y: t.y.map((v) => 100 * 10 ** -v) }));
    expect(whereTheyDiffer(light)).toBe(520);
    expect(takeFrom(light[3], { take: "place", range: [480, 600] })).toBeCloseTo(520, 0);
    // the band of the acid goes when it binds; between the bands the spectra differ less
    const pair = exampleInfrared();
    expect(Math.abs(whereTheyDiffer(pair)! - 1708)).toBeLessThan(1.5);
    expect(Math.abs(takeFrom(pair[1], { take: "place", range: [1500, 1600] }) - 1546)).toBeLessThan(3);
    expect(Math.abs(takeFrom(pair[0], { take: "place" }) - 2922)).toBeLessThan(3);
  });

  it("takes a value, a mean, a difference, a ratio, an area or a position", () => {
    const s = series[3];
    expect(takeFrom(s, { take: "at", at: 520 })).toBeCloseTo(0.42, 6);
    expect(takeFrom(s, { take: "at", at: 520, around: 5 })).toBeCloseTo(0.42 - 0.4 * (1 - [...Array(11).keys()].reduce((t, i) => t + gauss(515 + i, 520, 40), 0) / 11), 6);
    expect(takeFrom(s, { take: "at", at: 520, second: { at: 650, how: "minus" } })).toBeCloseTo(0.4, 6);
    expect(takeFrom(s, { take: "at", at: 520, second: { at: 430, how: "over" } })).toBeCloseTo(0.42 / 0.52, 3);
    expect(takeFrom(s, { take: "top", range: [480, 600] })).toBeCloseTo(0.42, 6);
    expect(takeFrom(s, { take: "area", range: [460, 590], background: true })).toBeCloseTo(0.4 * 40 * Math.sqrt(Math.PI / (4 * Math.LN2)), 0);
    expect(takeFrom(s, { take: "place", range: [480, 600] })).toBeCloseTo(520, 1);
    expect(takeFrom(s, { take: "at", at: 900 })).toBeNaN();
    // light that came through is turned into absorbance
    expect(takeFrom(spectrum("T", "transmittance", () => 10), { take: "at", at: 500 })).toBeCloseTo(1, 12);
  });

  it("says so where the strongest band isn\u2019t all there and the place of another one is taken", () => {
    const glow = (name: string, at: number) => spectrum(name, "emission", (nm) => gauss(nm, at, 60) + 0.1 * gauss(nm, 500, 30));
    const [whole, ...cut] = [glow("A", 600), glow("B", 730), glow("C", 725), glow("D", 735)];
    expect(notAllThere([whole], { take: "place" })).toBeUndefined();
    expect(notAllThere([whole, cut[0]], { take: "place" })).toMatch(/^B is highest where it ends, at \d+ nm\. Its strongest band isn\u2019t all there/);
    expect(notAllThere([whole, ...cut], { take: "place" })).toMatch(/^3 of these spectra are highest where they begin or end\./);
    // somebody who typed a range knows which band is meant, and a height is read where it stands
    expect(notAllThere(cut, { take: "place", range: [450, 550] })).toBeUndefined();
    expect(notAllThere(cut, { take: "at", at: 500 })).toBeUndefined();
  });

  it("notices a band that moves away from the place where it is read", () => {
    // a dye that fades over two hours while its band moves from 554 to 531 nm, or stays
    const random = noise(11);
    const fading = (nm: (i: number) => number, wide = 32, up = 0.002) => [0, 10, 20, 30, 45, 60, 90, 120].map((min, i) => {
      const s = spectrum(`${min} min`, "absorption", (x) => 0.02 + Math.exp(-0.0185 * min) * gauss(x, nm(i), wide));
      return { ...s, y: s.y.map((v) => v + up * random()) };
    });
    const moved = wanders(fading((i) => 554 - 3.3 * i), 554)!;
    expect(moved.map(Math.round)[1]).toBe(554);
    expect(moved[0]).toBeLessThan(542);
    expect(wanders(fading(() => 554), 554)).toBeNull();
    // on the side of a band, or where a small move hardly changes a broad one
    expect(wanders(fading((i) => 554 - 3.3 * i), 565)).not.toBeNull();
    expect(wanders(fading((i) => 554 - i, 120, 0), 554)).toBeNull();
    // further than its own width, step by step
    expect(wanders([0, 1, 2, 3, 4].map((i) => spectrum(`${i} min`, "absorption", (x) => gauss(x, 520 + 15 * i, 25))), 520)!.map(Math.round)).toEqual([520, 580]);
    // the other band of these spectra is none of its business
    expect(wanders(series, 520)).toBeNull();
    expect(wanders(fading((i) => 554 - 3.3 * i), 700)).toBeNull();
  });

  it("says what was taken", () => {
    expect(describeTaking(series, { take: "at", at: 520, around: 2 })).toEqual({ label: "Absorbance at 520 nm", words: "the absorbance at 520 nm, as the mean of the readings within 2 nm", absorbance: true, light: false });
    expect(describeTaking([spectrum("a", "emission", () => 1)], { take: "area", range: [500, 600] })).toMatchObject({ label: "Integrated emission (a.u.)", words: "the integrated emission from 500 to 600 nm", light: true });
  });

  it("reads what was changed from the names", () => {
    const read = (...names: string[]) => {
      const c = conditionsFrom(names);
      return c && [c.what, c.unit, ...c.values];
    };
    expect(read("dye 0.5 uM", "dye 1 uM", "dye 2uM")).toEqual(["concentration", "\u03bcM", 0.5, 1, 2]);
    expect(read("blank", "KI 500 \u00b5M", "KI 1 mM", "KI 2 mM")).toEqual(["concentration", "mM", 0, 0.5, 1, 2]);
    expect(read("batch3 t=0 min", "batch3 t=5 min", "batch3 t=1 h")).toEqual(["time", "min", 0, 5, 60]);
    expect(read("pH 4.5", "pH7", "ph_9.2")).toEqual(["ph", "", 4.5, 7, 9.2]);
    expect(read("20 \u00b0C", "40 \u00b0C")).toEqual(["temperature", "\u00b0C", 20, 40]);
    expect(read("red", "green")).toBeNull();
  });

  it("tells a series from separate samples", () => {
    const what = (...names: string[]) => seriesIn([names])?.what ?? null;
    expect(what("1 min", "2 min", "5 min", "10 min", "20 min", "40 min", "1 h", "90 min")).toBe("time");
    expect(what("CdSe_1min", "CdSe_5min", "CdSe_10min", "CdSe_30min")).toBe("time");
    expect(what("0 mM KI", "5 mM KI", "10 mM KI", "20 mM KI")).toBe("concentration");
    expect(what("80 K", "120 K", "160 K", "200 K")).toBe("temperature");
    expect(what("pH 5", "pH 7", "pH 9", "pH 10")).toBe("ph");
    // three can be told apart by any colours
    expect(what("1 min", "2 min", "5 min")).toBeNull();
    expect(what("10 min", "2 min", "60 min", "5 min")).toBeNull();
    expect(what("1 min", "2 min", "5 min", "10 min", "reference")).toBeNull();
    for (const samples of [["Sample 1", "Sample 2", "Sample 3", "Sample 4"], ["FP-101", "FP-102", "FP-103", "FP-104"], ["CdSe", "CdSe/ZnS", "InP/ZnS", "CuInS2/ZnS"], ["Oleic acid", "Oleylamine", "MPA", "GSH", "TGA"], ["Rhodamine 6G", "Rhodamine 101", "Fluorescein", "Quinine"]]) expect(what(...samples)).toBeNull();
    // the same runs twice are two series
    expect(what("1 min", "2 min", "5 min", "10 min", "1 min", "2 min", "5 min", "10 min")).toBeNull();
  });

  it("puts a series in the order of its amounts, over all panels", () => {
    expect(seriesIn([["300 K", "250 K", "120 K", "80 K"]])?.names).toEqual(["80 K", "120 K", "250 K", "300 K"]);
    expect(seriesIn([["1 min", "5 min", "20 min"], ["20 min", "10 min", "1 min"]])?.names).toEqual(["1 min", "5 min", "10 min", "20 min"]);
    expect(seriesIn([["1 min", "5 min", "20 min", "1 h"], ["20 min", "1 min", "10 min"]])).toBeNull();
  });

  it("puts names in order", () => {
    const put = (...names: string[]) => inOrder(names).map((i) => names[i]);
    // the order in which Windows hands them over
    expect(put("1h", "2h", "4h", "8h", "10min", "30min")).toEqual(["10min", "30min", "1h", "2h", "4h", "8h"]);
    expect(put("CdTe, 1 h", "blank", "CdTe/MPA 30 min")).toEqual(["CdTe/MPA 30 min", "CdTe, 1 h", "blank"]);
    expect(put("5 mM KI", "20 mM KI", "blank", "500 \u00b5M KI")).toEqual(["blank", "500 \u00b5M KI", "5 mM KI", "20 mM KI"]);
    expect(put("Sample 10", "Sample 2", "CdSe", "sample 1")).toEqual(["CdSe", "sample 1", "Sample 2", "Sample 10"]);
    // two temperatures with three times each stay together
    expect(put("280C 5min", "250C 10min", "280C 10min", "250C 5min")).toEqual(["250C 5min", "250C 10min", "280C 5min", "280C 10min"]);
  });

  it("does so unasked only for a series", () => {
    expect(inOrder(["1h", "2h", "10min"], true)).toEqual([2, 0, 1]);
    for (const names of [["Sample 2", "Sample 1"], ["1h", "10min", "blank"], ["1h", "1h", "10min"], ["1h"]]) expect(inOrder(names, true)).toBeNull();
  });

  it("reads what a column holds from its title", () => {
    expect(["[KI] / mM", "Time (min)", "pH", "Temperature (\u00b0C)", "c (uM)", "Conc", "T (K)", "Voltage (V)"].map((t) => conditionOf(t)).map((c) => c && [c.what, c.unit, c.name])).toEqual([
      ["concentration", "mM", "[KI]"], ["time", "min", "Time"], ["ph", "", "pH"], ["temperature", "\u00b0C", "Temperature"], ["concentration", "\u03bcM", "c"], ["concentration", "", "Conc"], ["temperature", "K", "T"], null,
    ]);
  });

  it("finds one title for samples that each call their amounts after themselves", () => {
    expect(commonTitle(["Conc. dye (uM)", "Conc. dots (\u00b5M)"])).toBe("Conc. (\u03bcM)");
    expect(commonTitle(["c1 (mM)", "c2 (mM)", "c3 (mM)"])).toBe("c (mM)");
    expect(commonTitle(["CO2 dose 1 (mM)", "CO2 dose 2 (mM)"])).toBe("CO2 dose (mM)");
    expect(commonTitle(["[KI] / mM", "[KBr] / mM"])).toBe("Concentration (mM)");
    expect(commonTitle(["Time / min", "t (min)"])).toBe("Time (min)");
    expect([["dye mM", "dots mM"], ["c_1 (mM)", "c_{2} (mM)"], ["Conc. dye uM", "Conc. dots uM"]].map(commonTitle)).toEqual(["Concentration (mM)", "c (mM)", "Conc. (\u03bcM)"]);
    // a power of ten and a unit that isn't known belong to the numbers on the axis
    expect([["Conc. dye (10^-4 M)", "Conc. dots (10^-4 M)"], ["Conc. dye (mol/kg)", "Conc. dots (mol/kg)"]].map(commonTitle)).toEqual(["Conc. (10^{\u22124} M)", "Conc. (mol/kg)"]);
    expect([["c (mM)", "Time (min)"], ["c (mM)", ""], ["c (mM)", "Concentration"], ["Voltage 1 (V)", "Voltage 2 (V)"], []].map(commonTitle)).toEqual(["", "", "", "", ""]);
    // numbers in two units have no axis in common, and its title says so
    expect([["c (mM)", "c (uM)"], ["Conc. dye (10^-4 M)", "Conc. dots (10^-5 M)"], ["Conc. dye (mol/kg)", "Conc. dots (mmol/g)"], ["[KI] / mM", "Conc. of KBr (uM)"], ["Time / min", "t (s)"]].map(commonTitle)).toEqual(["c (mixed units)", "Conc. (mixed units)", "Conc. (mixed units)", "Concentration (mixed units)", "Time (mixed units)"]);
    expect([["c (mM)", "c (uM)", "c (mM)"], ["pH", "pH"], ["c (mM)", "Time (min)"]].map(unitsAcross)).toEqual([["mM", "\u03bcM"], [""], []]);
  });
});

/** Titles of columns, and the unit that stands in each. Undefined where the title names a unit that isn't known, or none, which the page has to ask for. */
const TITLES: [title: string, unit: string | undefined, by?: number][] = [
  // mol per litre, as in textbooks, journals and lab sheets
  ["Concentration / mol dm-3", "M"], ["Concentration (mol dm\u207b\u00b3)", "M"], ["Concentration (mol dm^-3)", "M"], ["Concentration (mol dm^{-3})", "M"], ["Concentration (mol dm\u22123)", "M"], ["Concentration (mol/dm3)", "M"], ["Concentration (mol/dm\u00b3)", "M"], ["c / (mol dm-3)", "M"],
  ["Concentration (mol L-1)", "M"], ["Concentration (mol\u00b7L\u207b\u00b9)", "M"], ["Conc. [mol.L-1]", "M"], ["Concentration (molL-1)", "M"], ["Concentration (mol L^(-1))", "M"], ["Concentration / mol/L", "M"], ["CONC (MOL/L)", "M"], ["Concentration (moles per litre)", "M"], ["Concentration (mol/dm-3)", "M"], ["Concentration (Molar)", "M"], ["KMnO4 (M)", "M"], ["c/M", "M"],
  ["Concentration (mmol/L)", "mM"], ["Concentration (mmol dm-3)", "mM"], ["Concentration (mol m-3)", "mM"], ["Concentration (mol/m\u00b3)", "mM"], ["Concentration (\u00b5mol/mL)", "mM"], ["Concentration (millimolar)", "mM"], ["CONC (MMOL/L)", "mM"], ["Concentration in mM", "mM"], ["[KI], mM", "mM"], ["KI mM", "mM"], ["c_mM", "mM"], ["mM KI", "mM"], ["Concentration (mM) of KI", "mM"], ["Concentration (mM) (corrected)", "mM"],
  ["Concentration (\u00b5mol/L)", "\u03bcM"], ["Concentration (\u03bcmol/L)", "\u03bcM"], ["Concentration (\u00b5M)", "\u03bcM"], ["[Q] (\u03bcM)", "\u03bcM"], ["Concentration (umol/l)", "\u03bcM"], ["Concentration / umol dm-3", "\u03bcM"], ["Concentration (nmol/mL)", "\u03bcM"], ["Concentration (micromolar)", "\u03bcM"], ["Concentration (micromol L-1)", "\u03bcM"],
  ["Concentration (nmol/L)", "nM"], ["Concentration / nmol dm-3", "nM"], ["Concentration (nM)", "nM"], ["Concentration (pM)", "pM"], ["Concentration (pmol/L)", "pM"],
  // each number counts a power of ten
  ["Concentration (10^-4 M)", "M", 1e-4], ["Concentration / 10-5 mol dm-3", "M", 1e-5], ["c / 10\u207b\u00b3 mol dm\u207b\u00b3", "M", 1e-3], ["[KI] (x10^-6 M)", "M", 1e-6], ["Concentration (1e-4 mol/L)", "M", 1e-4],
  // by weight
  ["Concentration (g/L)", "g/L"], ["Concentration (g dm-3)", "g/L"], ["Conc. (mg L-1)", "mg/L"], ["Conc. (mg/dm3)", "mg/L"], ["Conc. (mg/mL)", "mg/mL"], ["Conc. (mg cm-3)", "mg/mL"], ["Conc. (\u00b5g/mL)", "\u03bcg/mL"], ["Conc. (\u00b5g/L)", "\u03bcg/L"], ["Conc. (ng/mL)", "\u03bcg/L"], ["Cu (ppm)", "ppm"], ["Pb (ppb)", "ppb"], ["PVP (wt%)", "%"], ["Conc. (% w/v)", "%"], ["Ligand (equiv.)", "equivalents"],
  // times and temperatures
  ["Time / s", "s"], ["Time (seconds)", "s"], ["TIME (MIN)", "min"], ["Time in h", "h"], ["Time (hrs)", "h"], ["Time (ms)", "ms"], ["Delay time (\u00b5s)", "\u03bcs"], ["Time (weeks)", "weeks"], ["T / K", "K"], ["Temp. / \u2103", "\u00b0C"], ["Temperature (oC)", "\u00b0C"], ["T (C)", "\u00b0C"],
  // no unit, or one that can't be turned into another by its name alone: these are asked for
  ["Concentration", undefined], ["Conc.", undefined], ["[KI]", undefined], ["[M]", undefined], ["Concentration (nominal)", undefined], ["Concentration (mol/kg)", undefined], ["Concentration / mol kg-1", undefined], ["Concentration (mmol)", undefined], ["Concentration (mol/mL)", undefined], ["Concentration (ng/L)", undefined], ["Concentration (g/100 mL)", undefined], ["Concentration (mg/dL)", undefined], ["Concentration (N)", undefined], ["Concentration (MM)", undefined],
  // letters that a file lost
  ["Concentration (?mol/L)", undefined], ["Concentration (?M)", undefined], ["Concentration (\ufffdM)", undefined], ["Concentration (\u00c2\u00b5M)", undefined],
  // powers of ten that can be read both ways, and logarithms
  ["Concentration x 10^4 (M)", undefined], ["10^3 c / M", undefined], ["Concentration (10^4 M)", undefined], ["Concentration (M x 10^-4)", undefined], ["Concentration \u00d7 1000 (M)", undefined],
  ["Time", undefined], ["Time (a.u.)", undefined], ["Time (months)", undefined], ["Temperature", undefined], ["Temperature (\u00b0F)", undefined],
];
/** Titles that say nothing about an amount, a time or a temperature. */
const OTHERS = ["Position (m)", "Length / m", "Conductance (S)", "Charge (C)", "Q (C)", "Dipole moment (D)", "Mass (g)", "Volume (mL)", "Volume of 0.1 M NaOH (mL)", "KI added / mL of 5 mM", "Energy (kJ/mol)", "Uptake (mmol/g)", "Density (g/cm3)", "Molar mass (g/mol)", "Voltage (mV)", "Wavelength (nm)", "Size (um)", "Sample M", "Compound C", "Scan rate / mV s-1", "[L]/[M]", "log c (M)", "ln t (s)", "1/c (M-1)", "Rate (\u03bcM/min)", "Gel %", "C", "M", ""];

describe("units as people write them", () => {
  it.each(TITLES)("%s", (title, unit, by = 1) => {
    const c = conditionOf(title)!;
    expect([title, c.unit, c.by]).toEqual([title, unit ?? "", by]);
    // whatever stood there is kept, so that the page can name it
    if (unit === undefined && /[(/]/.test(title)) expect(c.odd).toBeTruthy();
    if (unit !== undefined) expect(c.name).not.toMatch(/[(/,]\s*$|\bin$/);
  });

  it("aren't found where there are none", () => {
    expect(OTHERS.filter((t) => conditionOf(t) !== null)).toEqual([]);
  });

  it("are read from the names of samples and files", () => {
    const read = (...names: string[]) => {
      const c = conditionsFrom(names);
      return c && [c.what, c.unit, ...c.values];
    };
    for (const [unit, values, ...names] of [
      ["M", [0.1, 0.2], "KMnO4 0.1 mol dm-3", "KMnO4 0.2 mol dm\u207b\u00b3"],
      ["M", [0.1, 0.2], "0,1 M", "0,2 mol/L"],
      ["M", [1e-4, 5e-5], "dye 1x10-4 M", "dye 5 \u00d7 10\u207b\u2075 mol dm\u207b\u00b3"],
      ["M", [1e-4, 1e-5, 1e-6], "dye 10-4 M", "dye_10-5M", "dye 10^-6 M"],
      ["M", [1e-4, 2.5e-4], "dye 1e-4 M", "dye 2.5e-4M"],
      ["mM", [5, 10], "5mM-KI", "10mM-KI"],
      ["mM", [4, 8], "QD10-4mM", "QD10-8mM"],
      ["mM", [5, 10], "compound 2e-5 mM", "compound 2e-10 mM"],
      ["\u03bcM", [5, 10, 20], "dye 5 \u00b5mol/L", "dye 10 umol L-1", "dye_20_umol_L-1"],
      ["\u03bcM", [5, 10], "dye 5 \u03bcmol dm\u22123", "dye 10 micromolar"],
      ["nM", [5, 10], "dye 5 nmol/L", "dye 10 nM"],
      ["mg/L", [5, 10, 20], "Cu 5 mg-L", "Cu 10 mgL-1", "Cu 20 mg per L"],
      ["\u03bcg/mL", [5, 10], "BSA 5 ug mL-1", "BSA 10 \u00b5g/mL"],
      ["%", [5, 10], "5%PVP", "10 wt% PVP"],
    ] as [string, number[], ...string[]][]) expect([names, read(...names)]).toEqual([names, ["concentration", unit, ...values]]);
    expect(read("AIS 24H", "AIS 2 days", "AIS 48 h")).toEqual(["time", "h", 24, 48, 48]);
    // an amount and not a concentration, a unit that isn't known, and an amino acid
    for (const names of [["Zn 5 mmol", "Zn 10 mmol"], ["KI 5 mol kg-1", "KI 10 mol kg-1"], ["5 mg L-cysteine", "10 mg L-cysteine"], ["dye 5 ?M", "dye 10 ?M"]]) expect([names, read(...names)]).toEqual([names, ["other", "", 5, 10]]);
  });
});

describe("samples of different kinds", () => {
  /** The kinds in a list of names, with how many samples each has. The amounts are read from the names, or given. */
  function sorts(names: string[], x?: (number | undefined)[]): string[] {
    const said = conditionsFrom(names);
    return sortsIn(names, x || !said ? names.map((n) => stemOf(n)) : said.stems, x ?? said!.values).map((s) => `${s.name} ${s.of.length}`);
  }
  const each = (kinds: string[], amounts: string[]) => kinds.flatMap((k) => amounts.map((a) => k.replace("*", a)));
  const HOURS = ["0 h", "1 h", "24 h", "72 h"];
  const AMOUNTS = ["0 mM", "0.5 mM", "1 mM", "5 mM"];

  it("are told by their names", () => {
    expect(sorts(each(["AIS bare *", "AIS-ZnS *"], HOURS))).toEqual(["AIS bare 4", "AIS-ZnS 4"]);
    expect(sorts(each(["D-dots D-Trp *", "D-dots L-Trp *", "L-dots D-Trp *", "L-dots L-Trp *"], AMOUNTS))).toEqual(["D-dots D-Trp 4", "D-dots L-Trp 4", "L-dots D-Trp 4", "L-dots L-Trp 4"]);
    expect(sorts(each(["*_bare_dots", "*_coated_dots"], ["0h", "24h", "48h"]))).toEqual(["bare dots 3", "coated dots 3"]);
    expect(sorts(each(["Dots (*) 25 \u00b0C", "Dots (*) 40 \u00b0C"], AMOUNTS))).toEqual(["Dots 25 \u00b0C 4", "Dots 40 \u00b0C 4"]);
    // two things were changed, and neither may be averaged away
    expect(sorts(each(["Dots * day 1", "Dots * day 2"], AMOUNTS))).toEqual(["Dots day 1 4", "Dots day 2 4"]);
    expect(sorts(each(["AIS * pH 7", "AIS * pH 8", "AIS * pH 9"], AMOUNTS))).toEqual(["AIS pH 7 4", "AIS pH 8 4", "AIS pH 9 4"]);
    // a letter that says more than which repeat it was
    expect(sorts(each(["Dots * a film", "Dots * b film"], HOURS))).toEqual(["Dots a film 4", "Dots b film 4"]);
    // names with markup stay as they are
    expect(sorts(each(["H_{2}O_{2} *", "KMnO_{4} *"], AMOUNTS))).toEqual(["H_{2}O_{2} 4", "KMnO_{4} 4"]);
    // a sample of another kind at an amount that the series has too
    expect(sorts(["RhB 0 min", "RhB 60 min", "RhB 120 min", "AIS bare 2 h", "AIS-ZnS 2 h"])).toEqual(["RhB 3", "AIS bare 1", "AIS-ZnS 1"]);
    // amounts that were typed
    expect(sorts(["bare 1", "bare 2", "bare 3", "coated 1", "coated 2", "coated 3"], [0, 5, 10, 0, 5, 10])).toEqual(["bare 3", "coated 3"]);
  });

  it("aren't seen in repeats, blanks and single samples", () => {
    for (const names of [
      each(["Dots * a", "Dots * b", "Dots *c"], HOURS), each(["Dots * 1", "Dots * 2", "Dots * (3)", "Dots *"], HOURS), each(["Dots * run 2", "Dots run 3 *", "Dots rep_b *", "Dots * replicate 1", "dots *"], HOURS),
      each(["Dots_*_01", "Dots_*_02"], ["0h", "24h"]), each(["Dots * a emission", "Dots * b emission"], HOURS), each(["Dots_*_1_em_corr", "Dots_*_2_em_corr"], HOURS), each(["Dots * (1) PL", "Dots * (2) PL"], HOURS), each(["Dots *", "Dots * - Copy", "Dots * - Copy (2)"], HOURS), each(["* AIS", "* AIS #2"], AMOUNTS), each(["pH * dye", "ph_* dye rep 2"], ["4.5", "7", "9.2"]),
      ["blank", "no KI", "KI 0 mM", "KI 5 mM", "KI 10 mM", "KI 5 mM b"], ["0 mM", "5 mM", "10 mM"], ["Std 1 uM", "Std 2 uM", "Std 4 uM", "Stock 8 uM"],
      // every sample with a mark of its own: the marks say nothing about kinds
      ["S1 5 mM", "S2 5 mM", "S3 10 mM", "S4 10 mM"], ["dye 5 mM 10-31-22", "dye 5 mM 10-35-10", "dye 10 mM 10-41-07"],
    ]) expect([names, sorts(names)]).toEqual([names, []]);
    expect(sorts(["Dots, 0 mM quencher (simulated)", "Dots, 0.5 mM quencher (simulated)", "Dots, 5 mM quencher (simulated)"])).toEqual([]);
    expect(sorts(["Blank", "A1", "A2", "A3"], [0, 1, 1, 2])).toEqual([]);
    expect(sorts(["red", "green", "blue", "River"], [1, 2, 1, undefined])).toEqual([]);
  });

  it("aren't averaged as repeats", () => {
    const list = [["bare", 0, 5], ["bare", 1, 3], ["coated", 0, 9], ["coated", 1, 8], ["bare", 1, 5]].map(([of, x, y]) => ({ name: "", of: of as string, x: x as number, y: y as number }));
    expect(repeats(list).map((r) => [r.of, r.x, r.y, r.n])).toEqual([["bare", 0, 5, 1], ["bare", 1, 4, 2], ["coated", 0, 9, 1], ["coated", 1, 8, 1]]);
  });
});

describe("amounts that were typed", () => {
  it("go along with a new unit", () => {
    expect([["2.5", "\u03bcM", "mM"], ["? 2.5", "\u03bcM", "mM"], ["?2,5", "\u03bcM", "nM"], ["0", "mM", "M"], ["25", "\u00b0C", "K"], ["90", "min", "h"], ["\u22125", "\u00b0C", "K"]].map(([v, from, to]) => typedIn(v, from, to))).toEqual(["0.0025", "? 0.0025", "?2500", "0", "298.15", "1.5", "268.15"]);
    // there and back again
    expect(typedIn(typedIn("? 0.3", "mM", "\u03bcM"), "\u03bcM", "mM")).toBe("? 0.3");
    // nothing to turn, or no way to
    expect([["", "mM", "M"], ["?", "mM", "M"], ["about 5", "mM", "M"], ["5", "mM", "mg/L"], ["5", "", "mM"]].map(([v, from, to]) => typedIn(v, from, to))).toEqual(["", "?", "about 5", "5", "5"]);
  });
});

describe("the unit of a table", () => {
  /** A calibration of permanganate, with 2450 M^-1 cm^-1 when the numbers are in M. */
  const AMOUNTS = [0, 1e-4, 2e-4, 3e-4, 4e-4, 5e-4];
  const READ = [0.001, 0.246, 0.489, 0.736, 0.981, 1.224];
  const table = (xTitle: string, x = AMOUNTS) => ({ name: "KMnO4", x: Float64Array.from(x), xTitle });
  function calibrated(xTitle: string, chosen: { what?: What; unit?: string } = {}, x = AMOUNTS) {
    const a = across([table(xTitle, x)], { what: "", unit: "", title: "", ...chosen });
    const r = solved({ readings: readings(a.x[0], READ), what: a.what, unit: a.unit, title: a.title, taken: ABSORBANCE, relation: "line", before: a.steps, doubts: a.doubts });
    return { ...a, r, report: r.report!, coefficient: r.report!.results.find((q) => q.name === "Molar absorption coefficient")?.value };
  }

  it("gives the same absorption coefficient however it is written", () => {
    const M = "2448 \u00b1 3 M^{\u22121} cm^{\u22121}";
    for (const [title, x] of [["Concentration (M)", AMOUNTS], ["Concentration (mol dm-3)", AMOUNTS], ["c / mol L\u207b\u00b9", AMOUNTS], ["[KMnO4] (mol/dm\u00b3)", AMOUNTS], ["Concentration (mmol dm^-3)", AMOUNTS.map((v) => v * 1e3)], ["Concentration (\u00b5mol/L)", AMOUNTS.map((v) => v * 1e6)], ["Concentration (10^-4 M)", AMOUNTS.map((v) => v * 1e4)]] as [string, number[]][]) {
      const c = calibrated(title, {}, x);
      expect([title, c.coefficient, c.doubts]).toEqual([title, M, []]);
    }
    // and in another unit the numbers are turned into it, and not only called by it
    const c = calibrated("Concentration (mol dm-3)", { unit: "mM" });
    expect([c.coefficient, c.x[0][2], c.r.xLabel]).toEqual([M, 0.2, "Concentration (mM)"]);
    expect(c.report.steps[0]).toBe("The numbers of the table are in M, and the axis is in mM: 1.000 \u00d7 10^{\u22124} \u00d7 1000 = 0.1 mM for the first above zero.");
    expect(calibrated("Concentration (10^-4 M)", { unit: "mM" }, AMOUNTS.map((v) => v * 1e4)).report.steps[0]).toBe("Each number of the table stands for 10^{\u22124} M, and the axis is in mM: 1 / 10 = 0.1 mM for the first above zero.");
    expect(across([table("T (\u00b0C)", [20, 30])], { what: "", unit: "K", title: "" })).toMatchObject({ x: [[293.15, 303.15]], steps: ["The numbers of the table are in \u00b0C, and the axis is in K: 20 + 273.15 = 293.15 K for the first above zero."] });
  });

  it("is asked for where the title has none that is known", () => {
    for (const [title, said] of [["Concentration", "Nothing says in which unit these concentrations are"], ["Concentration (mol/kg)", "\u201cmol/kg\u201d in the title of the table isn\u2019t a unit that is known here"], ["Concentration (?mol/L)", "\u201c?mol/L\u201d in the title"], ["Concentration \u00d7 10^4 (M)", "\u201cConcentration \u00d7 10^4 (M)\u201d in the title"]]) {
      const c = calibrated(title);
      expect([title, c.unit, c.coefficient, c.r.xLabel]).toEqual([title, "", undefined, title]);
      expect(c.report.cautions[0]).toContain(said);
      expect(JSON.stringify([c.report.results, c.report.steps, c.report.written])).not.toMatch(/ {2}| [,.;:)]|undefined|\bm?M\b/);
    }
    // once it is chosen, the coefficient is there, and what couldn't be read is still said
    expect([calibrated("Concentration", { unit: "M" }).coefficient, calibrated("Concentration", { unit: "M" }).doubts]).toEqual(["2448 \u00b1 3 M^{\u22121} cm^{\u22121}", []]);
    expect(calibrated("Concentration (mol/kg)", { unit: "M" }).doubts).toEqual(["\u201cmol/kg\u201d in the title of the table isn\u2019t a unit that is known here. The concentrations are taken to be in M, as chosen."]);
    expect(calibrated("Concentration (nominal)", { unit: "M" })).toMatchObject({ doubts: [], steps: [expect.stringContaining("nominal")] });
    expect(calibrated("Concentration (mg/L)", { unit: "mM" })).toMatchObject({ x: [AMOUNTS], doubts: ["The title of the table gives mg/L, which can\u2019t be turned into mM here. The concentrations are taken as if they were in mM already."] });
    expect(doubtOf("concentration", "mM", "the names", "mg/L")).toContain("The names give mg/L");
    expect(relate(ask("arrhenius", WARM[0], WARM[1], "temperature", "", RATE))).toBe("An activation energy needs the temperatures in \u00b0C or in K. Choose their unit.");
  });

  it("leaves no gap in the text where there is none", () => {
    for (const [name, o] of ALL.filter(([, q]) => q.relation !== "arrhenius")) {
      const r = solved({ ...o, unit: "" });
      expect([name, / {2}| [,.;:)](?!\d)|undefined|NaN/.exec(plainReport("t", r.report!) + r.caption + r.heads.join())?.[0]]).toEqual([name, undefined]);
    }
  });
});
