import { describe, expect, it } from "vitest";
import { readFormula, work } from "../src/core/expression";
import { fitOwn, type OwnFit, type OwnInput } from "../src/core/ownfit";
import { sizesIn, unitsIn, unitText } from "../src/core/ownsizes";
import { relate } from "../src/core/relations";
import { noise } from "./make";

const formula = (typed: string) => {
  const f = readFormula(typed);
  if (typeof f === "string") throw new Error(f);
  return { body: f.body, variable: "x", names: f.names.filter((n) => n !== "x") };
};
const steps = (from: number, to: number, n: number) => Float64Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));
/** What a formula gives with these values, and noise. */
function made(typed: string, values: Record<string, number>, x: Float64Array, by = 0, seed = 5): { x: Float64Array; y: Float64Array } {
  const next = noise(seed);
  return { x, y: (work([formula(typed).body], { ...values, x })[0] as Float64Array).map((v) => v + by * next()) };
}
function fit(typed: string, o: Pick<OwnInput, "x" | "y"> & Partial<OwnInput>): OwnFit {
  const f = fitOwn({ ...formula(typed), ...o });
  if (typeof f === "string") throw new Error(f);
  return f;
}
const refused = (typed: string, o: Pick<OwnInput, "x" | "y"> & Partial<OwnInput>) => fitOwn({ ...formula(typed), ...o });

describe("fitting a typed formula", () => {
  it("finds the values without being told where to look", () => {
    for (const [typed, values, x] of [
      ["a*exp(-x/t) + c", { a: 1.5, t: 3.4, c: 0.2 }, steps(0, 20, 40)],
      ["a*exp(-x/t) + c", { a: 1.5e-7, t: 3.4e5, c: 2e-8 }, steps(0, 2e6, 40)],
      ["Vmax*x/(Km + x)", { Vmax: 12, Km: 2.2 }, steps(0, 20, 12)],
      ["a + b*x + c*x^2", { a: 1, b: -0.2, c: 0.03 }, steps(-5, 10, 15)],
      ["h*exp(-4*ln(2)*((x - x0)/w)^2) + c", { h: 0.8, x0: 534, w: 28, c: 0.05 }, steps(450, 700, 200)],
      ["a + (b - a)/(1 + exp((x0 - x)/w))", { a: 0.1, b: 1.2, x0: 55, w: 2.2 }, steps(20, 90, 60)],
      ["a*x^n", { a: 2, n: 0.7 }, steps(0, 10, 15)],
      ["A*exp(-Ea/(8.314463*x))", { A: 3e10, Ea: 62000 }, steps(290, 350, 8)],
    ] as [string, Record<string, number>, Float64Array][]) {
      const r = fit(typed, made(typed, values, x));
      for (const [k, v] of Object.entries(values)) expect(Math.abs(r.found[k].value / v - 1), `${k} of ${typed}`).toBeLessThan(1e-5);
      expect(r.r2).toBeCloseTo(1, 9);
      expect(r.loose).toEqual([]);
    }
  });
  it("gives the same values, errors and ranges as the fit for binding", () => {
    const [x, y] = [[0, 0.1, 0.2, 0.4, 0.7, 1, 1.5, 2.5, 5], [0.102, 0.171, 0.236, 0.351, 0.472, 0.549, 0.623, 0.698, 0.749]];
    const known = relate({ readings: x.map((v, i) => ({ name: String(i), x: v, y: y[i] })), relation: "bind", what: "concentration", unit: "mM", taken: { label: "A", words: "A" } });
    if (typeof known === "string") throw new Error(known);
    const r = fit("a + b*x/(K + x)", { x: Float64Array.from(x), y: Float64Array.from(y) }).found.K;
    const k = known.found[0];
    expect(r.value / k.value).toBeCloseTo(1, 5);
    expect(r.error / k.error).toBeCloseTo(1, 3);
    expect(r.range[0] / k.range[0]).toBeCloseTo(1, 3);
    expect(r.range[1] / k.range[1]).toBeCloseTo(1, 3);
  });
  it("gives the errors of a straight line that everybody knows", () => {
    const d = made("a + b*x", { a: 2, b: 0.5 }, steps(1, 9, 9), 0.1);
    const r = fit("a + b*x", d);
    const [mx, my] = [d.x, d.y].map((v) => v.reduce((s, q) => s + q, 0) / 9);
    const sxx = d.x.reduce((s, v) => s + (v - mx) ** 2, 0);
    const b = d.x.reduce((s, v, i) => s + (v - mx) * (d.y[i] - my), 0) / sxx;
    const s = Math.sqrt(d.y.reduce((t, v, i) => t + (v - (my + b * (d.x[i] - mx))) ** 2, 0) / 7);
    expect(r.found.b.value).toBeCloseTo(b, 12);
    expect(r.found.b.error).toBeCloseTo(s / Math.sqrt(sxx), 10);
    expect(r.found.a.error).toBeCloseTo(s * Math.sqrt(1 / 9 + mx ** 2 / sxx), 10);
    // Student's t for 7 beyond the values, 95%
    expect((r.found.b.range[1] - b) / r.found.b.error).toBeCloseTo(2.3646, 2);
    expect(r.dof).toBe(7);
  });
  it("puts parts that are alike in order, and follows another sample", () => {
    const typed = "a1*exp(-x/t1) + a2*exp(-x/t2)";
    const d = made(typed, { a1: 1, t1: 20, a2: 3, t2: 2 }, steps(0, 60, 200), 0.002);
    const r = fit(typed, d);
    expect(r.values.t1).toBeCloseTo(2, 1);
    expect(r.values.a1).toBeCloseTo(3, 1);
    expect(r.values.t2).toBeCloseTo(20, 0);
    // the sample before had the slow part first
    const near = fit(typed, { ...d, near: { a1: 1.1, t1: 25, a2: 2.7, t2: 2.5 } });
    expect(near.values.t1).toBeCloseTo(20, 0);
    expect(near.sum / r.sum).toBeCloseTo(1, 6);
  });
  it("doesn't give a width or an angle the wrong way round", () => {
    const bell = made("h*exp(-((x - x0)/w)^2)", { h: 1, x0: 5, w: -1.2 }, steps(0, 10, 50), 0.001);
    expect(fit("h*exp(-((x - x0)/w)^2)", bell).values.w).toBeCloseTo(1.2, 2);
    const wave = made("a*cos(2*pi*x/p + f)", { a: -2, p: 7, f: 9 }, steps(0, 30, 90), 0.001);
    const { a, p, f } = fit("a*cos(2*pi*x/p + f)", wave).values;
    expect(a).toBeCloseTo(2, 2);
    expect(p).toBeCloseTo(7, 2);
    // 9 less half a turn, and a whole one
    expect(f).toBeCloseTo(9 - 3 * Math.PI, 2);
  });
  it("holds what it is told to hold", () => {
    const d = made("a*exp(-x/t) + c", { a: 1.5, t: 3.4, c: 0.2 }, steps(0, 20, 40), 0.01);
    const r = fit("a*exp(-x/t) + c", { ...d, held: { c: 0.2 } });
    expect(r.names).toEqual(["a", "t"]);
    expect(r.values.c).toBe(0.2);
    expect(r.dof).toBe(38);
    expect(r.found.t.error).toBeLessThan(fit("a*exp(-x/t) + c", d).found.t.error);
  });
  it("says when typed start values lead to a poorer fit", () => {
    const typed = "a*cos(2*pi*x/p)";
    const d = made(typed, { a: 1, p: 6 }, steps(0, 40, 120), 0.02);
    expect(fit(typed, { ...d, start: { p: 6.2 } })).toMatchObject({ missed: undefined });
    const r = fit(typed, { ...d, start: { a: 1, p: 1.3 } });
    expect(r.values.p).not.toBeCloseTo(6, 1);
    expect(r.missed).toBeGreaterThan(100);
  });
  it("finds values that can't be told apart, and those that do nothing", () => {
    const d = made("a*x", { a: 2 }, steps(0, 10, 20), 0.05);
    const both = fit("a*b*x", d);
    expect(both.loose).toEqual([["a", "b"]]);
    expect(both.found.a.error).toBe(Infinity);
    const none = fit("a*x + 0*b", d);
    expect(none.loose).toEqual([["b"]]);
    expect(none.found.a.error).toBeLessThan(0.01);
    // wherever they stand, the others are fitted as if they weren't there
    for (const typed of ["0*b + a*x", "a*x + 0*b", "(b + a*x) - b"]) expect(fit(typed, d).sum / fit("a*x", d).sum, typed).toBeCloseTo(1, 12);
    const three = fit("a*b*c*x", d);
    expect(three.loose.flat()).toEqual(expect.arrayContaining(["a", "b", "c"]));
  });
  it("names another answer that fits as well", () => {
    // twelve even steps can't tell an oscillation from a faster one
    const typed = "a*cos(2*pi*x/p + f)";
    const r = fit(typed, made(typed, { a: 1, p: 9, f: 0.4 }, steps(0, 30, 12), 0.01));
    expect(r.values.p).toBeCloseTo(9, 1);
    expect(r.other).toMatchObject({ even: true });
    expect(r.other!.values.p).toBeLessThan(5);
    expect(fit(typed, made(typed, { a: 1, p: 9, f: 0.4 }, steps(0, 30, 200), 0.01)).other).toBeUndefined();
  });
  it("leaves the end of a range open where the readings don't set it", () => {
    // far below K the curve is a straight line, so K can be as large as you like
    const typed = "a*x/(K + x)";
    const r = fit(typed, made(typed, { a: 100, K: 50 }, steps(0, 3, 12), 0.05));
    expect(r.found.K.range[0]).toBeGreaterThan(0);
    expect(r.found.K.range[1]).toBe(Infinity);
  });
  it("finds uneven ranges that hold the best value", () => {
    const typed = "a*(1 - exp(-k*x))";
    const { k } = fit(typed, made(typed, { a: 10, k: 0.05 }, steps(1, 30, 10), 0.2)).found;
    expect(k.range[0]).toBeLessThan(k.value);
    expect(k.range[1]).toBeGreaterThan(k.value);
    expect(k.range[1] - k.value).toBeGreaterThan(1.02 * (k.value - k.range[0]));
  });
  it("weighs counts by their root, and percent by the value", () => {
    const next = noise(9);
    const x = steps(0, 50, 400);
    const curve = x.map((v) => 5000 * Math.exp(-v / 6) + 20);
    const counts = curve.map((v) => Math.max(0, Math.round(v + Math.sqrt(v) * next())));
    const r = fit("a*exp(-x/t) + c", { x, y: counts, weigh: "counts", trace: true });
    expect(r.sd).toBeGreaterThan(0.9);
    expect(r.sd).toBeLessThan(1.1);
    expect(Math.abs(r.values.t - 6)).toBeLessThan(3 * r.found.t.error);
    // unweighted, the many small counts at the end say too little
    expect(fit("a*exp(-x/t) + c", { x, y: counts }).found.c.error).toBeGreaterThan(2 * r.found.c.error);
    const share = fit("a*x^n", { x: steps(1, 100, 40), y: steps(1, 100, 40).map((v) => 3 * v ** 2 * (1 + 0.05 * next())), weigh: "share" });
    expect(share.sd).toBeGreaterThan(0.035);
    expect(share.sd).toBeLessThan(0.065);
    expect(share.values.n).toBeCloseTo(2, 1);
  });
  it("makes errors longer where neighbours miss alike", () => {
    const d = made("a + b*x", { a: 0, b: 1 }, steps(0, 10, 200));
    const y = d.y.map((v, i) => v + 0.05 * Math.sin(i / 8));
    expect(fit("a + b*x", { ...d, y, trace: true }).wider).toBeGreaterThan(3);
    expect(fit("a + b*x", { ...d, y }).wider).toBe(1);
  });
  it("leaves out readings for which the formula has no value", () => {
    const x = steps(0, 9, 10);
    const r = fit("a + b*ln(x)", { x, y: x.map((v) => (v ? 2 + 3 * Math.log(v) : 0)) });
    expect(r.left).toBe(1);
    expect(r.x[0]).toBe(1);
    expect(r.values.b).toBeCloseTo(3, 9);
  });
  it("says why it can't fit", () => {
    const x = steps(0, 3, 4);
    expect(refused("a + b*x + c*x^2 + d*x^3", { x, y: x })).toBe("There are 4 readings for 4 values. A fit needs more readings than values.");
    expect(refused("a*x", { x: x.subarray(1, 2), y: x.subarray(1, 2) })).toBe("There is one reading for one value. A fit needs more readings than values.");
    expect(refused("a*x", { x, y: x.map((v) => 1e150 * v) })).toBe("The values are too large to be fitted. Use another unit.");
    expect(refused("a*x", { x, y: new Float64Array(4) })).toBe("The values are all zero, so there is nothing to fit.");
    expect(refused("a*x + b", { x, y: x.map((v) => v - 1), weigh: "share" })).toMatch(/^Uncertainties in percent need values/);
    expect(refused("a*sqrt(-1 - x^2)", { x, y: x.map((v) => v + 1) })).toMatch(/^No values were found/);
  });
  it("takes thousands of readings", () => {
    const typed = "a1*exp(-x/t1) + a2*exp(-x/t2) + c";
    const r = fit(typed, { ...made(typed, { a1: 3, t1: 4, a2: 1, t2: 25, c: 0.05 }, steps(0, 150, 8000), 0.02), trace: true });
    expect(r.values.t1).toBeCloseTo(4, 0);
    expect(r.values.t2).toBeCloseTo(25, 0);
    expect(r.exact).toBe(false);
    expect(r.x.length).toBe(8000);
  });
});

describe("units and sizes from a formula", () => {
  const units = (typed: string, x: string, y: string) => {
    const f = formula(typed);
    const of = unitsIn(f.body, "x", f.names);
    return Object.fromEntries(f.names.map((n) => [n, of.has(n) ? unitText(of.get(n)!, x, y) : undefined]));
  };
  it("follow from where a value stands", () => {
    expect(units("a*exp(-x/t) + c", "ns", "a.u.")).toEqual({ a: "a.u.", t: "ns", c: "a.u." });
    expect(units("a*exp(-k*x) + c", "min", "")).toEqual({ a: "", k: "min^{\u22121}", c: "" });
    expect(units("Vmax*x/(Km + x)", "mM", "\u03bcM/min")).toEqual({ Vmax: "\u03bcM/min", Km: "mM" });
    expect(units("a + b*x + c*x^2", "s", "mM")).toEqual({ a: "mM", b: "mM s^{\u22121}", c: "mM s^{\u22122}" });
    expect(units("a + b*sqrt(x)", "s", "cm")).toEqual({ a: "cm", b: "cm s^{\u2212(1/2)}" });
    expect(units("h/(1 + 4*((x - x0)/w)^2)", "nm", "a.u.")).toEqual({ h: "a.u.", x0: "nm", w: "nm" });
    // something raised to a power that is to be found
    expect(units("a*exp(-(x/t)^b)", "\u03bcs", "V")).toEqual({ a: "V", t: "\u03bcs", b: "" });
  });
  it("are left open where the formula doesn't say", () => {
    // the gas constant has a unit of its own, and K of a power law depends on n
    expect(units("A*exp(-Ea/(8.314463*x))", "K", "s^{\u22121}")).toEqual({ A: "s^{\u22121}", Ea: undefined });
    expect(units("K*x^(1/n)", "mg/L", "mg/g").K).toBeUndefined();
    expect(units("a*b*x", "s", "m")).toEqual({ a: undefined, b: undefined });
    // ln of a time contradicts itself
    expect(units("a + b*ln(x)", "s", "V")).toEqual({ a: undefined, b: undefined });
  });
  it("multiply out", () => {
    expect(unitText([-1, 1], "min", "mM/s")).toBe("mM s^{\u22121} min^{\u22121}");
    expect(unitText([-1, 1], "s", "mM/s")).toBe("mM s^{\u22122}");
    expect(unitText([1, 0], "nm", "a.u.")).toBe("nm");
    expect(unitText([-1, 1], "m^{2}", "J")).toBe("J m^{\u22122}");
    expect(unitText([0, 0], "nm", "V")).toBe("");
  });
  it("say about how large a value is", () => {
    const f = formula("a*exp(-x/t) + c*(x - x0)");
    const { size, place, power } = sizesIn(f.body, "x", f.names, { usual: 1e-6, span: 2e-6 }, 500);
    expect(size.get("t")).toBeCloseTo(Math.log(1e-6), 0);
    expect(size.get("a")).toBeCloseTo(Math.log(500), 0);
    expect([...place]).toEqual([["x0", 1]]);
    expect(power.size).toBe(0);
    const g = formula("a*(x/K)^n");
    expect([...sizesIn(g.body, "x", g.names, { usual: 1, span: 1 }, 1).power]).toEqual(["n"]);
  });
});
