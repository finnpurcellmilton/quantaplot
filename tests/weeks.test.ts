import { describe, expect, test } from "vitest";
import { clearestBands } from "../src/core/bands";
import { quietPart } from "../src/core/baseline";
import { against, cellText, columnsOf, headOf } from "../src/core/many";
import { prepare } from "../src/core/prepare";
import { relate, type Answer, type Asked } from "../src/core/relations";
import { ofSample } from "../src/core/samples";
import { areaRange, conditionsFrom, describeTaking, sortsIn, takeFrom } from "../src/core/series";
import { onset } from "../src/core/tauc";
import type { Trace } from "../src/core/trace";
import type { Report } from "../src/core/working";
import { solutionOf, yieldFrom, yieldInput, type YieldSettings } from "../src/core/yields";
import { readFile } from "../src/readers";
import { engine } from "./engine";
import { CLOUDY, weekFiles, ZINC } from "./make-weeks";
import { textOf, zipped } from "./zipped";

/* The practice files of docs/five-weeks.md. The check "weeks" in scripts/smoke.mjs follows the page of the guide in the browser. */

const guide = textOf("five-weeks.md");
const { expectSame, names, open, text } = zipped("practice-weeks.zip", "Five weeks", weekFiles());
const from = (folder: string) => Promise.all(names.filter((n) => n.startsWith(folder)).map(open));
/** One number or word from a report, as the page prints it. */
const value = (r: Report, name: string) => r.results.find((v) => v.name === name)!.value.replace(/\^\{(.*?)\}/g, (_, q: string) => [...q].map((c) => "\u207b\u2070\u00b9\u00b2\u00b3\u2074"["\u221201234".indexOf(c)]).join(""));
const table = (reports: Report[]) => columnsOf(reports.map((r) => [{ results: r.table ?? r.results, doubts: r.cautions }]));

describe("the practice files for five weeks", () => {
  test("are the ones that make-weeks.ts makes", expectSame);

  test("say what they are, and that nobody measured them", async () => {
    for (const name of names) {
      const t = await open(name);
      expect(t.name, name).toBe(name.replace(/^.*\/|( absorption| emission)?\.\w+$/g, ""));
      expect(t.kind, name).toBe(/Infrared/.test(name) ? "transmittance" : /absorption|Calibration/.test(name) ? "absorption" : "emission");
      expect(t.warnings, name).toEqual([]);
      expect(await text(name), name).toContain("Simulated practice data");
    }
  });

  test("the names that the guide advises are read as it says", () => {
    const kinds = (list: string[]) => {
      const { stems, values } = conditionsFrom(list)!;
      return [sortsIn(list, stems, values).length, new Set(stems).size];
    };
    const named = (word: string) => [0, 20].flatMap((p) => ["a", "b"].map((b) => `${word}Dots Zn ${p}% ${b}`));
    // repeats of one sample, also with a word in front
    expect(guide).toContain('"Emission Dots Zn 20% b"');
    expect([named(""), named("Emission ")].map(kinds)).toEqual([[0, 1], [0, 1]]);
    expect(ofSample("Emission Dots Zn 20% b", named("Absorption ").map((name) => ({ name })))).toEqual([{ name: "Absorption Dots Zn 20% b" }]);
    expect(guide).toContain('"Coated 2 h" and "Shell 5 h" are taken for two kinds');
    expect(kinds(["Coated 2 h", "Shell 5 h", "Coated 10 h", "Shell 24 h"])).toEqual([2, 2]);
  });

  test("dots without an edge have an onset that tells the three kinds apart", async () => {
    const at = async (name: string) => onset(await open(`Zinc/${name} absorption.txt`))!.energy.toFixed(2);
    for (const [percent] of ZINC) {
      const all = await Promise.all([..."abc"].map((b) => `Dots Zn ${percent}% ${b}`).filter((n) => n !== CLOUDY).map(at));
      expect(guide).toContain(`${all[0]} eV ${percent ? `with ${percent}%` : "without zinc"}`);
      expect(new Set(all).size, `${percent}%`).toBe(1);
    }
    expect(guide).toContain(`"${CLOUDY}" gives ${await at(CLOUDY)} eV`);
  });

  test("the yields are those in the guide, before and after the scattered light is taken off", async () => {
    const recorded = await from("Zinc/");
    const [light] = recorded.filter((t) => t.name === "Rhodamine 6G" && t.kind === "emission");
    const samples = recorded.filter((t) => t.kind === "emission" && t !== light);
    const measure = (all: Trace[], more: Partial<YieldSettings> = {}) =>
      samples.map((t) => yieldFrom(yieldInput({ excitation: "480", from: "", to: "", background: false, solvent: "Water", n: "1.333", standard: "Rhodamine 6G", phi: "0.95", nRef: "1.3614", sample: [solutionOf(t, all)], reference: [solutionOf(light, all)], ...more }, all) as Exclude<ReturnType<typeof yieldInput>, string>));
    const phi = (r: Report) => Number.parseInt(value(r, "Quantum yield"));
    const at = (name: string) => samples.findIndex((t) => t.name === name);

    const raw = measure(recorded);
    const without = Number.parseInt(value(raw[at(CLOUDY)], "Without scattered light or offset"));
    expect(guide).toContain(`what the yield would be without this light, ${without}%.`);
    expect(guide).toContain(`You should get ${phi(raw[at("Dots Zn 0% a")])}%.`);
    expect(guide).toContain(`too low: ${phi(raw[at(CLOUDY)])}%, when the other two batches have ${phi(raw[at("Dots Zn 20% a")])} and ${phi(raw[at("Dots Zn 20% c")])}%.`);
    // a remark for the cloudy batch and for the green dots, and for no other
    expect(samples.filter((_, i) => raw[i].cautions.length).map((t) => t.name)).toEqual([CLOUDY, ..."abc"].map((b, i) => (i ? `Dots Zn 40% ${b}` : b)));

    const clear = recorded.map((t) => (t.kind === "absorption" && t.name !== "Rhodamine 6G" ? { ...t, ...prepare(t, t, { under: { way: "scatter", range: quietPart(300, 800) } }) } : t));
    const done = measure(clear);
    expect(guide).toContain(`this batch now has ${phi(done[at(CLOUDY)])}%`);
    const column = table(done).find((c) => headOf(c) === "Quantum yield (%)")!;
    const cells = column.cells.map(cellText);
    ZINC.forEach(([percent, , , yields], k) => expect(guide).toContain(`| ${percent}% | ${cells.slice(3 * k, 3 * k + 3).join(", ")}% | ${yields.join(", ")}% |`));

    const lined = measure(clear, { background: true });
    expect(guide).toContain(`${phi(done[at("Dots Zn 40% a")])}% would become ${phi(lined[at("Dots Zn 40% a")])}%`);

    const { by, traces } = against(samples.map((t) => t.name), column)!;
    expect(guide).toContain(`plot it against ${by}`);
    expect([...traces[0].x]).toEqual(ZINC.map(([percent]) => percent));
    const means = [...traces[0].y].map((mean, i) => `${mean.toFixed(1)} \u00b1 ${traces[0].errors![i].toFixed(1)}`);
    expect(guide).toContain(`${means[0]}, ${means[1]} and ${means[2]}%`);
  });

  test("three columns from Excel are points with error bars", async () => {
    const heads = [...guide.matchAll(/`([^`]+)`/g)].map((m) => m[1]).filter((h) => /^(SD|.*\(%\))$/.test(h));
    expect(heads).toEqual(["Zinc (%)", "Quantum yield (%)", "SD"]);
    const [t, ...rest] = await readFile(new TextEncoder().encode(`${heads.join("\t")}\n0\t19.9\t0.9\n20\t34.6\t2.1\n40\t27.8\t1.6\n`), "pasted.txt", engine);
    expect(rest).toEqual([]);
    expect([[...t.x], [...t.y], [...t.errors!], t.xTitle, t.yTitle]).toEqual([[0, 20, 40], [19.9, 34.6, 27.8], [0.9, 2.1, 1.6], heads[0], heads[1]]);
  });

  /** One number from each spectrum against the amount in its name, and what fits. */
  const follow = (list: Trace[], relation: Asked["relation"]) => {
    const { what, unit, values } = conditionsFrom(list.map((t) => t.name))!;
    const taking = { take: "area" as const, range: areaRange(list) };
    const y = list.map((t) => takeFrom(t, taking));
    const fit = relate({ readings: list.map((t, i) => ({ name: t.name, x: values[i]!, y: y[i] })), what, unit, taken: describeTaking(list, taking), relation }) as Answer;
    return { y, report: fit.report! };
  };

  test("two kinds of dots fade at two rates", async () => {
    const all = await from("Stability/");
    const { stems, values } = conditionsFrom(all.map((t) => t.name))!;
    expect(sortsIn(all.map((t) => t.name), stems, values).map((s) => `${s.name} (${s.of.length})`)).toEqual(["Bare (6)", "Coated (6)"]);
    const [bare, coated] = ["Bare", "Coated"].map((kind) => follow(all.filter((t) => t.name.startsWith(kind)), "rate"));
    expect(guide).toContain(`lose half of their light in ${value(bare.report, "Half-life")}.`);
    expect(bare.report.cautions).toEqual([]);
    expect(guide).toContain(`The half-life is ${Number.parseFloat(value(coated.report, "Half-life")).toFixed(0)} h, but`);
    expect(coated.report.cautions).toEqual([expect.stringMatching(/^The reaction was followed for only 0\.\d+ half-lives/)]);
    const left = ({ y }: typeof bare) => `${((100 * y[5]) / y[0]).toFixed(0)}%`;
    expect(guide).toContain(`the bare dots have ${left(bare)} of their light left, and the coated ones ${left(coated)}.`);
  });

  test("the quencher has the constant in the guide", async () => {
    const { report } = follow(await from("Quenching/"), "quench");
    expect(guide).toContain(`is ${Number.parseFloat(value(report, "K_{SV}")).toFixed(0)} M\u207b\u00b9, and half of the light is gone at ${Number.parseFloat(value(report, "Half is quenched at")).toFixed(1)} mM.`);
    expect(report.cautions).toEqual([]);
  });

  test("the river is read from the line", async () => {
    const [line] = await from("Calibration");
    const typed = /`River: ([\d.]+) ([\d.]+)`/.exec(guide)!.slice(1).map(Number);
    const { report: found } = relate({ readings: [...line.x].map((x, i) => ({ name: String(x), x, y: line.y[i] })), unknown: [{ name: "River", y: (typed[0] + typed[1]) / 2, of: typed }], what: "concentration", unit: "\u03bcM", taken: { label: "Absorbance", words: "the absorbance", absorbance: true }, relation: "line", path: 1 }) as Answer;
    const report = found!;
    expect(line.xTitle).toBe("Concentration (uM)");
    expect(guide).toContain(`The river has ${value(report, "River")}.`);
    expect(guide).toContain(`the absorption coefficient, ${value(report, "Molar absorption coefficient")}.`);
    expect(report.cautions).toEqual([]);
  });

  test("the path length stands on the page already, so that nobody types a second 1 behind it", () => {
    expect(guide).toContain("**Path length (cm)** is 1");
    expect(guide).not.toMatch(/Type `1` into \*\*Path length/);
  });

  test("the bands of the ligand are where the guide says", async () => {
    const [bound, free] = await from("Infrared/").then((l) => l.sort((a, b) => a.name.localeCompare(b.name)).map((t) => clearestBands(t).list.map((b) => Number(b.x.toFixed(0)))));
    const rows = [...guide.matchAll(/\| (none|[\d a-z]+ cm\u207b\u00b9) \| (none|[\d a-z]+ cm\u207b\u00b9) \|/g)].map((m) => m.slice(1).map((c) => (c.match(/\d+/g) ?? []).map(Number)));
    expect(rows).toHaveLength(3);
    for (const [one, other] of rows) {
      expect(free).toEqual(expect.arrayContaining(one));
      expect(bound).toEqual(expect.arrayContaining(other));
      // where the table says "none" there is nothing near
      for (const v of one) if (!other.length) expect(bound.filter((b) => Math.abs(b - v) < 40)).toEqual([]);
      for (const v of other) if (!one.length && v > 1500) expect(free.filter((b) => Math.abs(b - v) < 40)).toEqual([]);
    }
  });
});
