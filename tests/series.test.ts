import { describe, expect, it } from "vitest";
import { conditionOf, conditionsFrom, describeTaking, takeFrom, whereTheyDiffer, type Taken, type What } from "../src/core/series";
import { pm, relate, repeats, type Answer, type Asked, type Relation } from "../src/core/relations";
import { fChance, t95, tChance } from "../src/core/stats";
import type { Kind, Spectrum } from "../src/core/types";
import { plainReport } from "../src/core/working";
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

describe("chance with few points", () => {
  it("agrees with SciPy", () => {
    [[1, 12.706205], [2, 4.3026527], [3, 3.1824463], [5, 2.5705818], [10, 2.2281389], [30, 2.0422725], [200, 1.9718962]].forEach(([dof, t]) => expect(t95(dof)).toBeCloseTo(t, 5));
    expect([fChance(4.2, 1, 6), fChance(10, 2, 5), fChance(0.3, 1, 20), fChance(60, 1, 3)].map((v) => Number(v.toPrecision(6)))).toEqual([0.0863149, 0.0178885, 0.589944, 0.00447488]);
    expect(tChance(0, 5)).toBeCloseTo(1, 12);
    expect(tChance(2, 4)).toBeCloseTo(fChance(4, 1, 4), 12);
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

  it("reads what a column holds from its title", () => {
    expect(["[KI] / mM", "Time (min)", "pH", "Temperature (\u00b0C)", "c (uM)", "Conc", "T (K)", "Voltage (V)"].map((t) => conditionOf(t))).toEqual([
      { what: "concentration", unit: "mM" }, { what: "time", unit: "min" }, { what: "ph", unit: "" }, { what: "temperature", unit: "\u00b0C" }, { what: "concentration", unit: "\u03bcM" }, { what: "concentration", unit: "" }, { what: "temperature", unit: "K" }, null,
    ]);
  });
});
