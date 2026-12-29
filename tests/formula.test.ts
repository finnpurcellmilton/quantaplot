import { describe, expect, it } from "vitest";
import { erf, namesIn, phases, readFormula, slope, straight, symbol, work, writeFormula, type Formula } from "../src/core/expression";
import { LAWS } from "../src/core/laws";

const read = (typed: string): Formula => {
  const f = readFormula(typed);
  if (typeof f === "string") throw new Error(`${typed}: ${f}`);
  return f;
};
const worth = (typed: string, values: Record<string, number> = {}): number => work([read(typed).body], values)[0] as number;
/** Without small and raised letters. */
const plainText = (s: string): string => s.replace(/_\{([^{}]*)\}/g, "$1").replace(/\^\{([^{}]*)\}/g, (_, t: string) => (/^[\p{L}\d.]+$|^\([^()]*\)$/u.test(t) ? `^${t}` : `^(${t})`));
const written = (typed: string): string => plainText(writeFormula(read(typed).body));

it("writes a formula with many brackets in no time", () => {
  // each bracket used to double the work, so that forty of them never came to an end
  for (const [open, close] of [["x+(", ")"], ["x+(-(", "))"], ["(-(", ")/x)"], ["2^(x+", ")"], ["-(x+", ")*x"]]) {
    const typed = `${open.repeat(40)}x${close.repeat(40)}`;
    expect(writeFormula(read(typed).body).length).toBeGreaterThan(80);
  }
});

describe("reading a typed formula", () => {
  it("follows the rules of arithmetic", () => {
    for (const [typed, value] of [
      ["1 + 2*3", 7], ["(1 + 2)*3", 9], ["12/3/2", 2], ["2 - 3 - 4", -5], ["2^3^2", 512], ["-3^2", -9], ["2^-1", 0.5], ["4^0.5", 2], ["-2*-3", 6], ["+5", 5], ["1.5e3", 1500], [".5", 0.5], ["2*3^2", 18],
    ] as const) expect(worth(typed), typed).toBe(value);
  });
  it("knows the functions", () => {
    const x = 0.37;
    for (const [typed, value] of [
      ["exp(x)", Math.exp(x)], ["ln(x)", Math.log(x)], ["log(x)", Math.log10(x)], ["log10(x)", Math.log10(x)], ["log2(x)", Math.log2(x)], ["sqrt(x)", Math.sqrt(x)], ["abs(-x)", x], ["sin(x)", Math.sin(x)], ["cos(x)", Math.cos(x)], ["tan(x)", Math.tan(x)],
      ["asin(x)", Math.asin(x)], ["arccos(x)", Math.acos(x)], ["arctan(x)", Math.atan(x)], ["sinh(x)", Math.sinh(x)], ["cosh(x)", Math.cosh(x)], ["tanh(x)", Math.tanh(x)], ["min(x, 1, 2)", x], ["max(0, x - 1)", 0], ["pi", Math.PI], ["e^x", Math.exp(x)],
      // Abramowitz and Stegun, table 7.1
      ["erf(0.5)", 0.5204998778], ["erf(1)", 0.8427007929], ["erf(-2)", -0.995322265], ["erfc(1.5)", 0.0338948536],
    ] as const) expect(worth(typed, { x }), typed).toBeCloseTo(value, 9);
    // both ways of working it out meet
    expect(erf(2.4999999)).toBeCloseTo(erf(2.5000001), 7);
    expect(erf(7)).toBe(1);
  });
  it("takes signs from word processors and phones", () => {
    expect(worth("a \u00d7 x\u00b2 \u2212 b\u00b7x \u00f7 2", { a: 3, b: 4, x: 5 })).toBe(65);
    expect(worth("a*x\u207b\u00b9", { a: 3, x: 2 })).toBe(1.5);
    expect(worth("a**2 + [b]", { a: 3, b: 1 })).toBe(10);
    expect(read("A\u2081*exp(\u2212x/\u03c4\u2081)").names).toEqual(["A1", "x", "\u03c41"]);
    // the micro sign and the letter mu are one name
    expect(read("\u00b5*x + \u03bc").names).toEqual(["\u03bc", "x"]);
  });
  it("splits off the left side", () => {
    expect(read("y = a*x")).toMatchObject({ left: "y", names: ["a", "x"] });
    expect(read("a*x")).toMatchObject({ left: "y" });
    expect(read("I(t) = I0*exp(-t/tau)")).toMatchObject({ left: "I", of: "t", names: ["I0", "t", "tau"] });
  });
  it("says what is wrong, and where", () => {
    for (const [typed, said] of [
      ["", "Type a formula."],
      ["y =", "Something is missing after the =."],
      ["y = a*x = 3", "There can only be one = in a formula."],
      ["2y = x", "Only one name can stand on the left of the =. Bring the rest of \u201c2y\u201d to the right."],
      ["y = y*x", "\u201cy\u201d stands on both sides of the =."],
      ["2x", "Put * between \u201c2\u201d and \u201cx\u201d."],
      ["a x", "Put * between \u201ca\u201d and \u201cx\u201d."],
      ["(a)(x)", "Put * between \u201c)\u201d and \u201c(\u201d."],
      ["a(x)", "There is no function called \u201ca\u201d. If it is a value to be multiplied, write a * (\u2026)."],
      ["EXP(x)", "Write exp in small letters."],
      ["exp x", "exp needs brackets: exp(\u2026)."],
      ["a*exp(-x/t", "A closing bracket is missing at the end."],
      ["a*x)", "There is a closing bracket too many."],
      ["a*", "Something is missing at the end."],
      ["a*/x", "Something is missing between \u201c*\u201d and \u201c/\u201d."],
      ["*x", "Something is missing before \u201c*\u201d."],
      ["1,5*x", "Write 1.5 with a point, not with a comma."],
      ["a,x", "A comma only means something between the values of min and max."],
      ["max(x)", "max needs two values with a comma between them: max(a, b)."],
      ["a*x; alert(1)", "\u201c;\u201d can\u2019t be used in a formula."],
      ["a*'x'", "\u201c'\u201d can\u2019t be used in a formula."],
      ["x+".repeat(300), "This formula is longer than 500 characters."],
    ] as const) expect(readFormula(typed), typed).toBe(said);
  });
  it("never runs what was typed", () => {
    for (const typed of ["constructor(x)", "x.constructor", "eval(x)", "`x`", "toString(1)", "constructor*x", "a*__proto__", "valueOf"]) expect(typeof readFormula(typed), typed).toBe("string");
  });
  it("reads all formulas of the menu", () => {
    const names = LAWS.flatMap(([, laws]) => laws.map((l) => l.name));
    expect(new Set(names).size).toBe(names.length);
    for (const [, laws] of LAWS) for (const l of laws) {
      const f = read(l.formula);
      expect(f.names, l.name).toContain("x");
      for (const name of Object.keys(l.units ?? {})) expect(f.names, l.name).toContain(name);
    }
  });
});

describe("slopes of a formula", () => {
  it("agree with small steps", () => {
    const values = { a: 1.3, b: 0.7, c: 2.1, x: 1.9 };
    for (const typed of [
      "a*x + b", "a/x - b/a", "a^b", "x^a", "(a + b*x)^(c - a)", "-a^2*x", "exp(-a*x)/b", "ln(a*x + b)", "log(a)*log2(b*x)", "sqrt(a^2 + b^2)", "abs(b - a*x)", "sin(a*x)*cos(b*x)", "tan(a*b/3)", "asin(b/2) + acos(a/3) + atan(a*b)", "sinh(a) + cosh(b) + tanh(a*b)",
      "erf((x - a)/b)", "erfc(a*b)", "min(a, b*x)", "max(a, b, c*x)", "max(a*x, b)^2", "a*(1 - exp(-(x/b)^c))",
      ...LAWS.flatMap(([, laws]) => laws.map((l) => l.formula)),
    ]) {
      const f = read(typed);
      const at: Record<string, number> = { ...Object.fromEntries(f.names.map((n, i) => [n, 0.6 + 0.35 * i])), ...values };
      for (const by of f.names) {
        const d = 1e-6 * at[by];
        const [up, down] = [d, -d].map((s) => work([f.body], { ...at, [by]: at[by] + s })[0] as number);
        const is = work([slope(f.body, by)], at)[0] as number;
        const should = (up - down) / (2 * d);
        expect(Math.abs(is - should), `${typed} by ${by}: ${is} and ${should}`).toBeLessThan(1e-6 * (1 + Math.abs(should)));
      }
    }
  });
  it("have a value where a power starts from zero", () => {
    const by = slope(read("a*x^n").body, "n");
    expect([...(work([by], { a: 2, n: 0.5, x: Float64Array.of(0, 1, 4) })[0] as Float64Array)]).toEqual([0, 0, 2 * 2 * Math.log(4)]);
  });
  it("show which names the formula is a straight line in", () => {
    const of = (typed: string) => { const f = read(typed); return straight(f.body, f.names.filter((n) => n !== "x")); };
    expect(of("a*exp(-x/t) + c")).toEqual(["a", "c"]);
    expect(of("a + b*x + c*x^2")).toEqual(["a", "b", "c"]);
    // one of two that are multiplied
    expect(of("a*b*x")).toEqual(["a"]);
    expect(of("qmax*K*x/(1 + K*x)")).toEqual(["qmax"]);
  });
  it("and which are angles", () => {
    expect(phases(read("a*cos(2*pi*x/p + f) + c").body)).toEqual(["f"]);
    expect(phases(read("a*sin(x/p - f)*exp(-(x + g))").body)).toEqual(["f"]);
  });
});

describe("writing a formula as in a paper", () => {
  it("leaves out signs that aren't needed, and keeps the brackets that are", () => {
    for (const [typed, text] of [
      ["a*exp(-x/t) + c", "a e^(\u2212x/t) + c"],
      ["a1*exp(-x/t1)", "a1 exp(\u2212x/t1)"],
      ["h*exp(-4*ln(2)*((x-x0)/w)^2)", "h exp(\u22124 ln(2) ((x \u2212 x0)/w)^2)"],
      ["2*pi*x/p", "2\u03c0 x/p"],
      ["a/(b*x)", "a/(b x)"],
      ["(a/b)*x", "(a/b) x"],
      ["a - (b - x)", "a \u2212 (b \u2212 x)"],
      ["a - b + x", "a \u2212 b + x"],
      ["(a + b)*x", "(a + b) x"],
      ["-(a + b)", "\u2212(a + b)"],
      ["(-x)^2", "(\u2212x)^2"],
      ["-x^2", "\u2212x^2"],
      ["a*2", "a \u00d7 2"],
      ["sqrt(x)", "\u221ax"],
      ["sqrt(x + a)", "\u221a(x + a)"],
      ["abs(x - a)", "|x \u2212 a|"],
      ["sin(x)^2", "(sin(x))^2"],
      ["log(x)", "log10(x)"],
      ["1e-3*x", "1 \u00d7 10^(\u22123) x"],
      ["x^(1/n)", "x^(1/n)"],
    ] as const) expect(written(typed), typed).toBe(text);
  });
  it("means the same when it is read again", () => {
    // what is written with all multiplication signs is a formula that can be read
    const at = { a: 1.31, b: 0.72, c: 2.17, x: 1.93 };
    for (const typed of ["a/(b*x)", "a/b*x", "a/(b/x)", "-(a - b)*x", "-a/b/x", "(-a)^2", "a^-b", "a^(b^c)", "(a^b)^c", "a*(b - x)^2/(c - 1)", "-(-(a*x))", "a - -b", "a*-b", "exp(-(x/a)^b)*-c", "(a*x)/(b*c)", "a/(-b)", "1/(1 + exp(-(x - a)/b))", "sqrt(a)^2*x", "abs(a - b)*x"]) {
      const body = read(typed).body;
      const text = plainText(writeFormula(body, { name: (n) => n, times: true })).replace(/\|([^|]*)\|/g, "abs($1)").replace(/\u221a\(/g, "sqrt(").replace(/\u221a(\w+)/g, "sqrt($1)");
      expect(work([read(text).body], at)[0], `${typed} became ${text}`).toBeCloseTo(work([body], at)[0] as number, 10);
    }
  });
  it("writes names with small letters and Greek", () => {
    for (const [name, text] of [["tau1", "\u03c4_{1}"], ["x0", "x_{0}"], ["Vmax", "V_{max}"], ["Km", "K_{m}"], ["Ea", "E_{a}"], ["A_inf", "A_{\u221e}"], ["k_obs", "k_{obs}"], ["K", "K"], ["Delta", "\u0394"], ["max_1", "max_{1}"]] as const) expect(symbol(name), name).toBe(text);
    expect(namesIn(read("a*x + a").body)).toEqual(["a", "x"]);
  });
});
