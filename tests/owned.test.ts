import { describe, expect, it } from "vitest";
import { LAWS } from "../src/core/laws";
import { withError } from "../src/core/lifetime";
import { fitTyped, formulaText, ownReport, sideOf, typedFrom, understand, unitsFor, untyped, valuesText, type Side, type Typed, type Understood } from "../src/core/owned";
import { canFit, partOf, readable, usualWeigh } from "../src/core/ownreadings";
import { relate, type Asked } from "../src/core/relations";
import type { Trace } from "../src/core/trace";
import type { Spectrum } from "../src/core/types";
import { between, pm } from "../src/core/valued";
import { plainReport, type Report } from "../src/core/working";
import { work } from "../src/core/expression";
import { textWidth } from "../src/core/ink";
import { renderFigure, type FigureOptions } from "../src/core/figure";
import { noise } from "./make";
import { wrongSums } from "./sums";

const TIME: Side = { words: "the time", unit: "min" };
const ABS: Side = { words: "the absorbance", unit: "" };
const asked = (formula: string, more: Partial<Typed> = {}): Typed => ({ ...untyped(), formula, ...more });
function known(o: Typed, x = TIME): Understood {
  const u = understand(o, x);
  if ("problem" in u) throw new Error(u.problem);
  return u;
}
const steps = (from: number, to: number, n: number) => Float64Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));

/** Everything from a formula and the values behind it to the report. */
function told(o: Typed, values: Record<string, number>, xs: Float64Array, by = 0.01, sides: [Side, Side] = [TIME, ABS], trace = false): { report: Report; text: string; units: Record<string, string>; line: string } {
  const u = known(o, sides[0]);
  const next = noise(3);
  const clean = work([u.formula.body], { ...values, [u.variable]: xs })[0] as Float64Array;
  const tall = Math.max(...clean.map(Math.abs));
  const r = fitTyped(o, u, xs, clean.map((v) => v + by * tall * next()), trace);
  if (typeof r === "string") throw new Error(r);
  const units = unitsFor(u, o.units, ...sides);
  const report = ownReport(r, { x: sides[0], y: sides[1], units, weigh: o.weigh || "even", of: trace ? "readings" : "points" });
  return { report, text: plainReport("Fit", report), units, line: valuesText(r, units) };
}

/** Do the sum of "To check" as a reader with a calculator would, by what stands on the page alone. */
function checked(report: Report): { is: number; said: number } {
  const step = report.steps.find((s) => s.startsWith("To check"))!;
  const [, sum, said] = /: [^=]* = (.*) = ([^=]*?)\. Measured/.exec(step)!;
  const plain = (s: string) => s
    .replace(/ \u00d7 10\^\{([^}]*)\}/g, "e$1").replace(/\u2212/g, "-")
    .replace(/(?<=\d) (?=\d{3}\b)/g, "")
    .replace(/(?<![a-z])e\^\{([^}]*)\}/g, "exp($1)").replace(/\^\{([^}]*)\}/g, "**($1)").replace(/\^\(/g, "**(")
    .replace(/log_\{10\}/g, "log10").replace(/\bln\b/g, "log").replace(/\u221a(?=\()/g, "sqrt").replace(/\|([^|]*)\|/g, "abs($1)")
    .replace(/\u03c0/g, "PI").replace(/\u00d7/g, "*").replace(/(\d|PI|\)) (?=[\d(]|PI|exp|log|cos|sin|max)/g, "$1 * ").replace(/(\d)(?=\(|PI)/g, (d, _, at: number, all: string) => (/log(?:10|2)$/.test(all.slice(0, at + 1)) ? d : `${d}*`))
    // JavaScript asks for brackets in -(a)^b, which everybody else reads in one way
    .replace(/(^|\()-(?=\()/g, "$1-1 * ");
  const names = ["exp", "log", "log10", "log2", "sqrt", "abs", "cos", "sin", "max", "min", "PI"] as const;
  return { is: Function(...names, `"use strict"; return (${plain(sum)});`)(...names.map((n) => Math[n])) as number, said: Number(plain(said)) };
}

/** What stands behind every formula of the menu here, and where it is measured. */
const TRUE: Record<string, [Record<string, number>, [number, number], string, string]> = {
  "Straight line": [{ a: 1, b: 0.2 }, [0, 10], "Time (min)", "Absorbance"],
  Parabola: [{ a: 1, b: 0.2, c: -0.03 }, [0, 10], "Time (min)", "Rate (mM/s)"],
  "Power law": [{ a: 2, n: 0.7 }, [0, 10], "Concentration (mM)", "Absorbance"],
  "Two lines that meet": [{ a: 72, b: -8, c: 7.7, x0: 5 }, [0, 12], "Concentration (mM)", "Surface tension (mN/m)"],
  "Exponential decay": [{ a: 1.5, t: 3.4, c: 0.2 }, [0, 20], "Time (ns)", "PL intensity (a.u.)"],
  "Two exponential decays": [{ a1: 1.5, t1: 1.2, a2: 0.6, t2: 9, c: 0.02 }, [0, 40], "Time (ns)", "Counts"],
  "Stretched exponential": [{ a: 1, t: 3.4, b: 0.6, c: 0.05 }, [0, 40], "Time (\u03bcs)", "g_{2} \u2212 1"],
  "Growth to a limit": [{ a: 0.8, k: 0.11, c: 0.05 }, [0, 40], "Time (min)", "Absorbance"],
  "Damped oscillation": [{ a: 1, t: 12, p: 3.1, f: 0.4, c: 0.1 }, [0, 30], "Time (ps)", "Signal"],
  "Michaelis\u2013Menten": [{ Vmax: 12, Km: 2.2 }, [0, 20], "[S] / mM", "Rate (\u03bcM/min)"],
  Hill: [{ a: 1, K: 5, n: 2.6 }, [0, 20], "Concentration (\u03bcM)", "Fraction bound"],
  "Dose\u2013response (4PL)": [{ a: 0.05, d: 1.8, c: 7, b: 1.4 }, [0, 100], "Dose (ng/mL)", "Absorbance"],
  "Langmuir isotherm": [{ qmax: 210, K: 0.3 }, [0, 60], "Concentration (mg/L)", "Uptake (mg/g)"],
  "Freundlich isotherm": [{ K: 12, n: 2.4 }, [0, 60], "Concentration (mg/L)", "Uptake (mg/g)"],
  Arrhenius: [{ A: 3e10, Ea: 62000 }, [290, 350], "Temperature (K)", "Rate constant (s^{\u22121})"],
  "Thermal quenching": [{ I0: 1, A: 180, Ea: 85 }, [80, 400], "Temperature (K)", "PL intensity (a.u.)"],
  "Band gap (Varshni)": [{ E0: 1.52, a: 5.4e-4, b: 204 }, [5, 900], "Temperature (K)", "Band gap (eV)"],
  "Vogel\u2013Fulcher\u2013Tammann": [{ y0: 0.02, B: 700, T0: 180 }, [230, 330], "Temperature (K)", "Viscosity (mPa s)"],
  "Gaussian band": [{ h: 0.8, x0: 534, w: 28, c: 0.05 }, [450, 700], "Wavelength (nm)", "PL intensity (a.u.)"],
  "Lorentzian band": [{ h: 0.8, x0: 534, w: 16, c: 0.05 }, [450, 700], "Wavelength (nm)", "PL intensity (a.u.)"],
  "Step (sigmoid)": [{ a: 0.1, b: 1.2, x0: 55, w: 2.2 }, [20, 90], "Temperature (\u00b0C)", "CD (mdeg)"],
};

describe("the formulas of the menu", () => {
  for (const [, laws] of LAWS) for (const l of laws) {
    it(l.name, () => {
      const [values, [lo, hi], x, y] = TRUE[l.name];
      const { report, text, units } = told(asked(l.formula, { units: { ...l.units } }), values, steps(lo, hi, 80), 0.003, [sideOf(x), sideOf(y)], true);
      // what is said is right
      const names = Object.keys(values);
      expect(report.results).toHaveLength(names.length + 1);
      const { is, said } = checked(report);
      expect(Math.abs(is / said - 1), `${report.steps.find((s) => s.startsWith("To check"))} It is ${is}.`).toBeLessThan(2e-3);
      const sums = wrongSums(text.replace(/^\d+\. To check.*$/m, ""));
      expect(sums.wrong).toEqual([]);
      expect(sums.checked).toBeGreaterThan(0);
      // nothing half written, and no full stop too many
      expect(text).not.toMatch(/undefined|NaN|\[object|\.\.(?!\/)| {2}|\u2212\u2212|\( | \)/);
      for (const k of Object.keys(l.units ?? {})) expect(units[k]).not.toBe("");
    });
  }
});

describe("what is said about a fit", () => {
  const typed = "y = a*exp(-x/t) + c";
  it("has the formula in the results, the methods and the caption", () => {
    const { report, line } = told(asked(typed), { a: 1.5, t: 3.4, c: 0.2 }, steps(0, 20, 30));
    expect(report.results.map((r) => r.name)).toEqual(["a", "t", "c", "R^{2}"]);
    expect(report.results[1].value).toMatch(/^3\.\d+ \u00b1 0\.\d+ min$/);
    expect(report.results[1].note).toMatch(/^95%: 3\.\d+ to 3\.\d+$/);
    expect(report.written.result).toMatch(/^Fit with ~\{y\} = ~\{a\} e\^\{\u2212\}\^~\{x\}\^\{\/\}\^~\{t\} \+ ~\{c\}: ~\{a\} = .* and ~\{c\} = .* \(~\{R\}\^\{2\} = 0\.99\d+, ~\{n\} = 30\)\.$/);
    expect(report.written.method[0].text).toMatch(/^The absorbance was fitted against the time, ~\{x\}, with ~\{y\} = ~\{a\} e\^\{\u2212\}\^~\{x\}\^\{\/\}\^~\{t\} \+ ~\{c\} by unweighted least squares/);
    expect(report.sources).toHaveLength(1);
    expect(line).toMatch(/^~\{a\} = .*, ~\{t\} = 3\.\d+ \u00b1 0\.\d+ min and ~\{c\} = /);
    expect(report.steps[0]).toBe("The formula is y = a e^{\u2212x/t} + c, where x is the time in min and y is the absorbance.");
    expect(report.steps.join(" ")).toContain("No start values were typed.");
    expect(report.cautions).toEqual([]);
  });
  it("says what was typed and what was held", () => {
    const { report } = told(asked(typed, { start: { a: "1", c: "0,2" }, held: ["c"], units: { a: "AU cm-1" } }), { a: 1.5, t: 3.4, c: 0.2 }, steps(0, 20, 30));
    expect(report.results.map((r) => [r.name, r.note === "held"])).toEqual([["a", false], ["t", false], ["c", true], ["R^{2}", false]]);
    expect(report.results[0].value).toMatch(/AU cm\^\{\u22121\}$/);
    const steps_ = report.steps.join(" ");
    expect(steps_).toContain("Held, and not fitted: c = 0.2.");
    expect(steps_).toContain("The search started from a = 1, as typed, and from many values for the rest.");
    expect(report.written.result).toContain("~{c} = 0.2 (fixed)");
    expect(report.written.method[0].text).toContain("(Levenberg\u2013Marquardt), with ~{c} = 0.2 fixed.");
  });
  it("needs something to fit", () => {
    const o = asked("a*x", { start: { a: "2" }, held: ["a"] });
    expect(fitTyped(o, known(o), steps(0, 1, 5), steps(0, 2, 5), false)).toBe("All of the values are held, so there is nothing to fit.");
    // a box that is held but empty has no value to hold
    const empty = asked("a*x", { held: ["a"] });
    expect(fitTyped(empty, known(empty), steps(0, 1, 5), steps(0, 2, 5), false)).toMatchObject({ held: {} });
  });
  it("warns where a fit doesn't say much", () => {
    const of = (o: Typed, values: Record<string, number>, x: Float64Array, by?: number, sides?: [Side, Side]) => told(o, values, x, by, sides).report.cautions.join(" ");
    expect(of(asked("a*b*x"), { a: 1, b: 2 }, steps(0, 10, 12))).toContain("a and b can\u2019t be told apart: a change of one is undone by the other. Hold one of them");
    expect(of(asked("a*x + 0*b"), { a: 1, b: 2 }, steps(0, 10, 12))).toContain("b makes no difference to the formula at these points");
    expect(of(asked("a*x/(K + x)"), { a: 100, K: 50 }, steps(0, 3, 12), 0.05)).toMatch(/The points don\u2019t fix (?:a and )?K\./);
    expect(of(asked("a + b*x"), { a: 1, b: 2 }, steps(0, 3, 4))).toContain("With 4 points for 2 values, the errors are only a rough guide.");
    expect(of(asked("a*cos(2*pi*x/p)", { start: { p: "1.3" } }), { a: 1, p: 6 }, steps(0, 40, 120))).toContain("This isn\u2019t the best fit.");
    expect(of(asked("a*cos(2*pi*x/p + f)"), { a: 1, p: 9, f: 0.4 }, steps(0, 30, 12))).toContain("Very different values fit just as well: a = ");
  });
  it("warns about a gas constant with a temperature in \u00b0C", () => {
    const law = "k = A*exp(-Ea/(8.314463*x))";
    const rates: Side = { words: "k", unit: "s^{\u22121}" };
    const warm = (unit: string, formula = law) => told(asked(formula), { A: 3e10, Ea: 62000 }, unit === "K" ? steps(290, 350, 20) : steps(17, 77, 20), 0.001, [{ words: "the temperature", unit }, rates]).report.cautions.join(" ");
    expect(warm("\u00b0C")).toContain("x should be in K, but this axis is in \u00b0C. Write (x + 273.15) in place of x");
    expect(warm("K")).not.toContain("273.15");
    expect(warm("\u00b0C", "k = A*exp(-Ea/(8.314463*(x + 273.15)))")).not.toContain("273.15");
  });
  it("finds the name on the horizontal axis", () => {
    const of = (formula: string, x: Side, variable = "") => understand({ formula, variable }, x);
    expect(of("a*exp(-t/tau)", TIME)).toMatchObject({ variable: "t", names: ["a", "tau"] });
    expect(of("A*exp(-Ea/(R*T))", { words: "the temperature", unit: "K" })).toMatchObject({ variable: "T" });
    expect(of("I(q) = a*exp(-q*b)", TIME)).toMatchObject({ variable: "q" });
    expect(of("a*exp(-t*x)", TIME)).toMatchObject({ variable: "x" });
    expect(of("a*exp(-t*x)", TIME, "t")).toMatchObject({ variable: "t", names: ["a", "x"] });
    expect(of("a*q", TIME)).toEqual({ problem: "There is no x in this formula. Which name stands for the time?", ask: ["a", "q"] });
    expect(of("3 + 2", TIME)).toEqual({ problem: "There is no x in this formula." });
    expect(of("2*x", TIME)).toMatchObject({ problem: "There is nothing to find in this formula, only x. Put in names for the values, as in y = a*x + b." });
    expect(of(Array.from({ length: 13 }, (_, i) => `a${i}*x^${i}`).join(" + "), TIME)).toEqual({ problem: "This formula has more than 12 values, which is too many to fit." });
  });
  it("splits a title into words and a unit", () => {
    for (const [title, words, unit] of [["Wavelength (nm)", "the wavelength", "nm"], ["[S] / mM", "[S]", "mM"], ["pH", "pH", ""], ["Rate (\u03bcM/min)", "the rate", "\u03bcM/min"], ["PL intensity (a.u.)", "the PL intensity", "a.u."], ["Raman shift (cm^{-1})", "the Raman shift", "cm^{\u22121}"], ["m/mg", "m", "mg"], ["V/V", "V", "V"], ["T/K", "T", "K"], ["d/dm", "d", "dm"], ["Absorbance/a.u.", "the absorbance", "a.u."], ["1/T (K^{-1})", "1/T", "K^{\u22121}"], ["C/C0 (%)", "C/C0", "%"], ["ln(k) (s^{-1})", "ln(k)", "s^{\u22121}"], ["dA/dt (min^{-1})", "dA/dt", "min^{\u22121}"], ["Uptake at p/p_{0} = 0.95 (cm^{3}(STP) g^{\u22121})", "the uptake at p/p_{0} = 0.95", "cm^{3}(STP) g^{\u22121}"]]) expect(sideOf(title), title).toEqual({ words, unit });
  });
  it("takes no unit from a ratio, a reciprocal, a derivative or a logarithm", () => {
    for (const title of ["C/C0", "C / C_{0}", "C/Co", "C(t)/C(0)", "F0/F", "I_{373}/I_{384}", "\u0394R/R0", "qt/qe", "[A]_{t}/[A]_{0}", "V/V_{oc}", "A/Amax", "ln(C/C0)", "-ln(A/A0)", "log(k)", "1/T", "1000/T", "dA/dt", "d[A]/dt"]) expect(sideOf(title), title).toEqual({ words: title, unit: "" });
  });
  it("reads saved work, whatever is in it", () => {
    const o = typedFrom({ formula: "a*x", variable: "", start: { a: "1", b: 3 }, held: ["a", 7], units: { a: null }, weigh: "heavy", near: { a: 2, b: "x" } } as unknown as Typed);
    expect(o).toEqual({ formula: "a*x", variable: "", start: { a: "1" }, held: ["a"], units: {}, weigh: "", near: { a: 2 } });
  });
  it("writes values without a minus in front of zero, and narrow ranges with enough figures", () => {
    expect(withError(-0.02, 7)).toBe("0 \u00b1 7");
    expect(pm(-3.2, 0.4)).toBe("\u22123.2 \u00b1 0.4");
    expect(between([12.001, 12.003])).toBe("95%: 12.001 to 12.003");
    expect(between([3, Infinity], "mM")).toBe("95%: above 3 mM");
  });
});

/* ---------- traces ---------- */

const trace = (s: Partial<Spectrum> & Pick<Spectrum, "x" | "y" | "kind" | "xUnit">): Trace => ({ id: 1, visible: true, name: "A", source: "", yUnit: "", warnings: [], ...s });

describe("the readings of a trace", () => {
  const nm = steps(450, 700, 251);
  const emission = trace({ kind: "emission", xUnit: "nm", x: nm, y: nm.map((v) => 900 * Math.exp(-(((v - 540) / 17) ** 2))) });
  it("come in the unit of the figure", () => {
    expect(readable(emission, "nm")).toMatchObject({ xSide: { words: "the wavelength", unit: "nm" }, ySide: { unit: "a.u." }, before: [], apart: false });
    const r = readable(emission, "eV");
    expect(r.xSide).toEqual({ words: "the photon energy", unit: "eV" });
    expect(r.x[0]).toBeLessThan(r.x[1]);
    expect(r.before[0]).toMatch(/^The emission was recorded for equal steps in wavelength, so each reading was multiplied by \|d\u03bb\/dE\|/);
    // worked out once
    expect(readable(emission, "eV")).toBe(r);
  });
  it("of an infrared spectrum are absorbances", () => {
    const x = steps(1000, 2000, 101);
    const r = readable(trace({ kind: "transmittance", xUnit: "cm-1", x, y: x.map(() => 10), yUnit: "%" }), "cm-1");
    expect(r.yLabel).toBe("Absorbance");
    expect(r.y[50]).toBeCloseTo(1, 9);
    expect(r.before[0]).toContain("Transmittance was turned into absorbance first");
  });
  it("can be cut to a range, and time counted from its start", () => {
    const x = steps(0, 100, 201);
    const t = trace({ kind: "decay", xUnit: "ns", x, y: x.map((v) => (v < 10 ? 2 : Math.round(8000 * Math.exp(-(v - 10) / 12)) + 3)) });
    const r = readable(t, "ns");
    const p = partOf(t, r, [20, 60], true);
    if (typeof p === "string") throw new Error(p);
    expect(p).toMatchObject({ range: [20, 60], zero: 20, xSide: { words: "the time from the start of the range", unit: "ns" } });
    expect([p.x[0], p.x[p.x.length - 1], p.y[0]]).toEqual([0, 40, r.y[40]]);
    expect(p.before.at(-1)).toBe("The time is counted from 20 ns, where the range starts.");
    expect(partOf(t, r, [20, 60], false)).toMatchObject({ zero: 0, xSide: { words: "the time" } });
    // without a range, a decay starts behind its pulse
    const own = partOf(t, r, undefined, true);
    expect(typeof own === "string" ? own : own.range[0]).toBeGreaterThanOrEqual(10);
    expect(partOf(t, r, [200, 300], true)).toBe("There are no readings in this range.");
    expect(usualWeigh(t)).toBe("counts");
    expect(usualWeigh(emission)).toBe("even");
  });
  it("go one way, and leave out what isn't a number", () => {
    const r = readable(trace({ kind: "other", xUnit: "other", x: Float64Array.of(3, 1, 2, 4), y: Float64Array.of(30, 10, 20, NaN), xTitle: "Dose (mg)", yTitle: "Count" }), "other");
    expect([[...r.x], [...r.y]]).toEqual([[1, 2, 3], [10, 20, 30]]);
    expect(r).toMatchObject({ apart: true, xSide: { words: "the dose", unit: "mg" }, what: "Count of [sample] against the dose" });
  });
  it("are offered where a formula can be against the axis", () => {
    const like = (kind: string, xUnit: string) => canFit(trace({ kind, xUnit, x: nm, y: nm } as unknown as Spectrum));
    expect([like("emission", "nm"), like("decay", "ns"), like("cv", "V"), like("other", "other")]).toEqual([true, true, true, true]);
    expect([like("impedance", "ohm"), like("xrd", "2theta"), like("nmr", "ppm")]).toEqual([false, false, false]);
  });
});

/* ---------- series ---------- */

describe("a formula of one's own for a series", () => {
  const x = [0, 0.1, 0.2, 0.4, 0.7, 1, 1.5, 2.5, 5];
  const y = [0.102, 0.171, 0.236, 0.351, 0.472, 0.549, 0.623, 0.698, 0.749];
  const ask = (own?: Typed, more: Partial<Asked> = {}): Asked => ({ readings: x.map((v, i) => ({ name: `S${i}`, x: v, y: y[i] })).reverse(), relation: "own", what: "concentration", unit: "mM", taken: { label: "Absorbance at 520 nm", words: "the absorbance at 520 nm" }, own, ...more });
  it("gives values, a curve and a caption", () => {
    const a = relate(ask(asked("a + b*x/(K + x)")));
    if (typeof a === "string") throw new Error(a);
    expect(a.found).toHaveLength(3);
    expect(a.own!.fit.values.K).toBeCloseTo(0.729, 3);
    expect(a.report!.results[2]).toMatchObject({ name: "K" });
    expect(a.report!.results[2].value).toMatch(/ mM$/);
    expect(a.fitted).toHaveLength(9);
    expect(a.points[0].x).toBe(0);
    expect(a.caption).toMatch(/\. The line is a fit with ~\{y\} = ~\{a\} \+ ~\{b\} ~\{x\}\/\(~\{K\} \+ ~\{x\}\), where ~\{a\} = .* and ~\{K\} = .* mM\.$/);
    expect(formulaText(a.own!)).toBe("y = a + b x/(K + x)");
    expect(wrongSums(plainReport("Fit", a.report!).replace(/^\d+\. To check.*$/m, "")).wrong).toEqual([]);
  });
  it("says what is missing", () => {
    expect(relate(ask())).toBe("Type a formula.");
    expect(relate(ask(asked("a + b*x/(K + x")))).toBe("A closing bracket is missing at the end.");
    expect(relate(ask(asked("a + b*q")))).toBe("There is no x in this formula. Which name stands for the concentration?");
    // c is a concentration, so nothing has to be asked
    expect(relate(ask(asked("a + b*c/(K + c)")))).toMatchObject({ own: { variable: "c" } });
  });
  it("uses the title of an axis that is typed", () => {
    const a = relate(ask(asked("a + b*x/(K + x)"), { what: "other", unit: "", title: "Dose (mg)" }));
    if (typeof a === "string") throw new Error(a);
    expect(a.report!.steps[0]).toContain("where x is the dose in mg");
  });
});

describe("the strip of residuals", () => {
  it("has a line down to zero for a few points", () => {
    const o: FigureOptions = { widthCm: 8.3, heightCm: 6.3, fontPt: 8, linePt: 1, xLabel: "Dose (mg)", yLabel: "Count", xUnit: "other", xReverse: false, yLog: false, legend: "auto", strip: false, background: true };
    const line = { label: "a", color: "#257de0", dash: "", x: Float64Array.of(1, 2, 3), y: Float64Array.of(1, 2, 3), marks: "points" as const };
    const drawn = (sticks: boolean) => renderFigure([line], { ...o, residuals: { x: line.x, y: Float64Array.of(0.5, -1, NaN), sticks } }).svg;
    const circles = (svg: string) => svg.split("<circle").length;
    // one more for each point that has a number
    expect(circles(drawn(true)) - circles(drawn(false))).toBe(2);
    expect(drawn(true)).not.toMatch(/NaN|undefined/);
  });

  it("leaves the larger part of the height to the plot, also in a low panel", () => {
    const x = Float64Array.from({ length: 200 }, (_, i) => i / 2);
    const decay = { label: "Decay", color: "#257de0", dash: "", x, y: x.map((t) => 9000 * Math.exp(-t / 18) + 20) };
    const rows = ["CdSe", "ZnS", "ZnO", "Quartz"].map((name, i) => ({ name, color: "#8e44ad", lines: [{ x: 20 + 10 * i, height: 1, text: "111" }] }));
    const o: FigureOptions = { widthCm: 4.5, heightCm: 2.475, fontPt: 8.5, linePt: 1, xLabel: "Time (ns)", yLabel: "Counts", xUnit: "ns", xReverse: false, yLog: true, legend: "auto", strip: false, background: true, letter: "a" };
    const draw = (more: Partial<FigureOptions>) => renderFigure([decay, { ...decay, label: "Fit", color: "#191919" }], { ...o, ...more });
    const residuals = { x, y: x.map((_, i) => 3 * Math.sin(7 * i)) };
    // four panels in a row, 18 cm wide together, and other heights, with and without the lines of crystals
    for (const heightCm of [1.9, 2.475, 3.3, 5, 8]) for (const n of [0, 1, 4]) for (const yLabel of heightCm < 2 ? ["Counts"] : ["Counts", "Intensity (a.u.)"]) {
      const bare = draw({ heightCm, yLabel }).geometry;
      const { svg, geometry: g } = draw({ heightCm, yLabel, residuals, references: rows.slice(0, n) });
      const what = `${heightCm} cm high, ${n} rows, ${yLabel}`;
      expect((g.bottom - g.top) / (bare.bottom - bare.top), what).toBeGreaterThan(0.5);
      expect(svg, what).not.toMatch(/(width|height)="-/);
      // no number stands on another, and neither do the two titles at the side
      const numbers = [...svg.matchAll(/y="([\d.]+)" text-anchor="end"/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
      expect(Math.min(...numbers.slice(1).map((y, i) => y - numbers[i])), what).toBeGreaterThan(0.7 * 0.92 * 8.5);
      const [counts, res] = [yLabel, svg.includes(">Res. (\u03c3)<") ? "Res. (\u03c3)" : "Res."].map((title) => {
        const [, y, size] = svg.match(new RegExp(`translate\\([\\d.]+ ([\\d.]+)\\) rotate\\(-90\\)" text-anchor="middle" font-size="([\\d.]+)">${title.replace(/[.()]/g, "\\$&")}<`))!;
        return { y: Number(y), half: (textWidth(title) * Number(size)) / 2 };
      });
      expect(res.y - res.half - counts.y - counts.half, what).toBeGreaterThan(0);
    }
    // one number alone doesn't say what the scale is
    for (const lifetime of [9, 14, 18, 30]) {
      const { svg, geometry: g } = renderFigure([{ ...decay, y: x.map((t) => 9000 * Math.exp(-t / lifetime) + 20) }], { ...o, residuals });
      const beside = [...svg.matchAll(/y="([\d.]+)" text-anchor="end"/g)].filter((m) => Number(m[1]) - 0.35 * 0.92 * 8.5 < g.bottom + 0.1);
      expect(beside.length, `${lifetime} ns`).toBeGreaterThan(1);
    }
    // four in a row in a figure of 8.3 cm have no space for their letters, but the plot still isn't turned upside down
    const { px, py, bottom, top } = draw({ widthCm: 1.85, heightCm: 1.39, fontPt: 8, yLabel: "Intensity (a.u.)", residuals }).geometry;
    expect([bottom > top, py(100) > py(1000), px(50) > px(10)]).toEqual([true, true, true]);
    // a figure of the usual size is as before: the strip has three letters, or a fifth of the height
    const usual = { widthCm: 8.3, heightCm: 6.3, fontPt: 8, letter: undefined };
    const [bare, with_] = [draw(usual).geometry, draw({ ...usual, residuals }).geometry];
    expect(bare.bottom - with_.bottom).toBeCloseTo(0.2 * (bare.bottom - bare.top) + 0.6 * 8, 6);
  });
});
