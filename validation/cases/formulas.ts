import { readFormula } from "../../src/core/expression";
import { fitOwn, type OwnFit } from "../../src/core/ownfit";
import type { Row } from "../check";
import { figures, read } from "./nist";

export const title = "Typed formulas, on the certified fits of NIST";
export const about = "All sets for nonlinear fits with one variable, 26 of 27. The formula is typed as NIST prints it, and no start values are given, so Quantaplot has to find them. NIST says how hard each set is.";

const SUM = (n: number) => Array.from({ length: n }, (_, i) => `b${2 * i + 1}*exp(-b${2 * i + 2}*x)`).join(" + ");
const BANDS = "b1*exp( -b2*x ) + b3*exp( -(x-b4)**2 / b5**2 ) + b6*exp( -(x-b7)**2 / b8**2 )";
type Level = "lower" | "average" | "higher";
/** Parts that are alike can come out in any order. */
const THREE = [[1, 2], [3, 4], [5, 6]];
const TWO = [[3, 4, 5], [6, 7, 8]];
const SETS: Record<string, [Level, formula: string, alike?: number[][]]> = {
  Misra1a: ["lower", "b1*(1-exp(-b2*x))"],
  Chwirut2: ["lower", "exp(-b1*x)/(b2+b3*x)"],
  Chwirut1: ["lower", "exp(-b1*x)/(b2+b3*x)"],
  Lanczos3: ["lower", SUM(3), THREE],
  Gauss1: ["lower", BANDS, TWO],
  Gauss2: ["lower", BANDS, TWO],
  DanWood: ["lower", "b1*x**b2"],
  Misra1b: ["lower", "b1 * (1-(1+b2*x/2)**(-2))"],
  Kirby2: ["average", "(b1 + b2*x + b3*x**2) / (1 + b4*x + b5*x**2)"],
  Hahn1: ["average", "(b1+b2*x+b3*x**2+b4*x**3) / (1+b5*x+b6*x**2+b7*x**3)"],
  MGH17: ["average", "b1 + b2*exp(-x*b4) + b3*exp(-x*b5)", [[2, 4], [3, 5]]],
  Lanczos1: ["average", SUM(3), THREE],
  Lanczos2: ["average", SUM(3), THREE],
  Gauss3: ["average", BANDS, TWO],
  Misra1c: ["average", "b1 * (1-(1+2*b2*x)**(-.5))"],
  Misra1d: ["average", "b1*b2*x*((1+b2*x)**(-1))"],
  Roszman1: ["average", "b1 - b2*x - arctan(b3/(x-b4))/pi"],
  ENSO: ["average", "b1 + b2*cos( 2*pi*x/12 ) + b3*sin( 2*pi*x/12 ) + b5*cos( 2*pi*x/b4 ) + b6*sin( 2*pi*x/b4 ) + b8*cos( 2*pi*x/b7 ) + b9*sin( 2*pi*x/b7 )", [[4, 5, 6], [7, 8, 9]]],
  MGH09: ["higher", "b1*(x**2+x*b2) / (x**2+x*b3+b4)"],
  Thurber: ["higher", "(b1 + b2*x + b3*x**2 + b4*x**3) / (1 + b5*x + b6*x**2 + b7*x**3)"],
  BoxBOD: ["higher", "b1*(1-exp(-b2*x))"],
  Rat42: ["higher", "b1 / (1+exp(b2-b3*x))"],
  MGH10: ["higher", "b1 * exp(b2/(x+b3))"],
  Eckerle4: ["higher", "(b1/b2) * exp(-0.5*((x-b3)/b2)**2)"],
  Rat43: ["higher", "b1 / ((1+exp(b2-b3*x))**(1/b4))"],
  Bennett5: ["higher", "b1 * (b2+x)**(-1/b3)"],
};

const orders = (n: number): number[][] => (n < 2 ? [[0]] : orders(n - 1).flatMap((o) => Array.from({ length: n }, (_, i) => [...o.slice(0, i), n - 1, ...o.slice(i)])));

/** To how many figures the values and their errors agree with those of NIST. */
function agreement(name: string, r: OwnFit): { values: number; errors: number } {
  const { b } = read(name);
  const alike = SETS[name][2] ?? [];
  const all = (alike.length ? orders(alike.length) : [[]]).map((o) => {
    // where value number i of NIST is found here
    const at = b.map((_, i) => `b${i + 1}`);
    o.forEach((from, to) => alike[to].forEach((k, j) => (at[k - 1] = `b${alike[from][j]}`)));
    return { values: Math.min(...b.map((c, i) => figures(r.found[at[i]].value, c.value))), errors: Math.min(...b.map((c, i) => figures(r.found[at[i]].error, c.error))) };
  });
  return all.sort((p, q) => q.values - p.values)[0];
}

function fit(name: string, start?: Record<string, number>): OwnFit | string {
  const d = read(name);
  const f = readFormula(SETS[name][1]);
  if (typeof f === "string") throw new Error(`${name}: ${f}`);
  const order = [...d.x.keys()].sort((i, j) => d.x[i] - d.x[j]);
  return fitOwn({ x: Float64Array.from(order, (i) => d.x[i]), y: Float64Array.from(order, (i) => d.y[i]), body: f.body, variable: "x", names: f.names.filter((n) => n !== "x"), start });
}

export function run(): Row[] {
  const rows: Row[] = [];
  // Lanczos1 was made without noise, so that its errors are those of rounding in the computer
  const EXACT = "Lanczos1";
  for (const level of ["lower", "average", "higher"] as const) {
    const names = Object.keys(SETS).filter((n) => SETS[n][0] === level && n !== EXACT);
    const all = names.map((n) => { const r = fit(n); return typeof r === "string" ? { values: 0, errors: 0 } : agreement(n, r); });
    const [a, b] = [Math.min(...all.map((v) => v.values)), Math.min(...all.map((v) => v.errors))];
    rows.push({ what: `Sets of ${level} difficulty, without start values`, cases: `${names.length} sets: ${names.join(", ")}`, result: `Values agree to ${Math.floor(a)} figures or more, and standard errors to ${Math.floor(b)}`, limit: "5 and 4", ok: a >= 5 && b >= 4 });
  }
  const exact = fit(EXACT);
  const a = typeof exact === "string" ? 0 : agreement(EXACT, exact).values;
  rows.push({ what: "Readings without noise, without start values", cases: `${EXACT}, average difficulty`, result: `Values agree to ${Math.floor(a)} figures or more`, limit: "5", ok: a >= 5 });

  // a search from one place can end in the wrong hollow, and has to say so
  let [reached, said] = [0, 0];
  for (const name of Object.keys(SETS)) {
    const r = fit(name, Object.fromEntries(read(name).b.map((b, i) => [`b${i + 1}`, b.starts[0]])));
    if (typeof r === "string") continue;
    if (agreement(name, r).values >= 5) reached++;
    else if (r.missed) said++;
  }
  rows.push({ what: "Start values typed: the poorer of the two guesses that NIST gives", cases: "All 26 sets", result: `${reached} end at the certified values, and ${said} with the warning that there is a better fit`, limit: "26 together, and at least 20 at the values", ok: reached + said === 26 && reached >= 20 });
  return rows;
}
