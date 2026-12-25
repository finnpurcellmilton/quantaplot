import { readFileSync } from "node:fs";
import { fitBands } from "../../src/core/bandfit";
import { errors as errorsOf, minimise, type Problem } from "../../src/core/leastsq";
import { relate, repeats, type Asked } from "../../src/core/relations";
import type { Row } from "../check";

export const title = "Certified fits of NIST";
export const about = "The [Statistical Reference Datasets](https://www.itl.nist.gov/div898/strd/) of NIST, the American institute of standards, come with answers that were worked out to 11 figures or more. Quantaplot doesn't see the answers. It starts from the poorer of the two guesses that NIST gives.";

export interface Certified {
  x: number[];
  y: number[];
  /** What NIST says, with its standard error, and the two guesses. */
  b: { value: number; error: number; starts: number[] }[];
}

const number = "[-+]?\\d*\\.?\\d+(?:[eE][-+]?\\d+)?";

export function read(name: string): Certified {
  const text = readFileSync(new URL(`../nist/${name}.dat`, import.meta.url), "utf8").replace(/\r/g, "");
  const data = text.slice(text.lastIndexOf("Data:")).split("\n").slice(1).flatMap((l) => {
    const v = l.trim().split(/\s+/).map(Number);
    return l.trim() && v.every(Number.isFinite) ? [v] : [];
  });
  const b = [...text.matchAll(new RegExp(`^\\s*b\\d+ =((?:\\s+${number})+)\\s*$`, "gm"))].map(([, v]) => {
    const n = v.trim().split(/\s+/).map(Number);
    return { value: n[n.length - 2], error: n[n.length - 1], starts: n.slice(0, -2) };
  });
  const linear = [...text.matchAll(new RegExp(`^\\s*B\\d\\s+(${number})\\s+(${number})\\s*$`, "gm"))].map(([, v, e]) => ({ value: Number(v), error: Number(e), starts: [] }));
  return { x: data.map((d) => d[1]), y: data.map((d) => d[0]), b: b.length ? b : linear };
}

/** To how many figures two numbers agree. */
export const figures = (is: number, should: number): number => (is === should ? 15 : Math.min(15, Math.max(0, -Math.log10(Math.abs(is / should - 1)))));

function compare(what: string, cases: string, is: number[], should: number[], errors: number[], known: number[], least: number): Row {
  const [a, b] = [Math.min(...is.map((v, i) => figures(v, should[i]))), Math.min(...errors.map((v, i) => figures(v, known[i])))];
  return { what, cases, result: `Values agree to ${Math.floor(a)} figures or more, and standard errors to ${Math.floor(b)}`, limit: `${least} and 3`, ok: a >= least && b >= 3 };
}

/** A curve whose heights follow from its shape, as Quantaplot fits them. `order` puts its numbers in the order of NIST. */
function nonlinear(name: string, what: string, shapes: number[], curves: (p: number[], x: number) => number[], order: (p: number[], h: number[]) => number[]): Row {
  const d = read(name);
  const y = Float64Array.from(d.y);
  const start = shapes.map((i) => d.b[i].starts[0]);
  const q: Problem = {
    y, weight: new Float64Array(y.length).fill(1), start, limits: start.map(() => [-Infinity, Infinity]), step: start.map((v) => 1e-6 * Math.abs(v)), positive: 0,
    curves: (p) => {
      const rows = d.x.map((x) => curves(p, x));
      return rows[0].map((_, k) => Float64Array.from(rows, (r) => r[k]));
    },
  };
  const s = minimise(q, 500, 1e-15);
  const e = errorsOf({ ...q, step: s.p.map((v) => 1e-4 * Math.abs(v)) }, s);
  const usual = Math.sqrt(s.sum / (y.length - d.b.length));
  return compare(what, `${name}, ${y.length} readings`, order(s.p, s.scale), d.b.map((b) => b.value), order(e.p, e.scale).map((v) => v * usual), d.b.map((b) => b.error), 5);
}

export function run(): Row[] {
  const rows: Row[] = [];
  const asked = (d: Certified, more: Partial<Asked>): Asked => ({ readings: d.x.map((x, i) => ({ name: String(i), x, y: d.y[i] })), what: "concentration", unit: "", taken: { label: "y", words: "y" }, relation: "line", ...more });

  const norris = read("Norris");
  const line = relate(asked(norris, {}));
  if (typeof line === "string") throw new Error(line);
  const lineOf = (a: typeof line) => [a.found[0].value, a.found[1]?.value];
  rows.push(compare("A calibration line", `Norris, ${norris.x.length} readings`, lineOf(line).reverse(), norris.b.map((b) => b.value), line.found.slice(0, 2).map((f) => f.error).reverse(), norris.b.map((b) => b.error), 8));

  const zero = read("NoInt1");
  const through = relate(asked(zero, { origin: true }));
  if (typeof through === "string") throw new Error(through);
  rows.push(compare("A line through zero", `NoInt1, ${zero.x.length} readings`, [through.found[0].value], [zero.b[0].value], [through.found[0].error], [zero.b[0].error], 8));

  const light = readFileSync(new URL("../nist/Michelso.dat", import.meta.url), "utf8");
  const speeds = light.slice(light.lastIndexOf("----------") + 10).trim().split(/\s+/).map(Number);
  const [mean] = repeats(speeds.map((y) => ({ name: "Light", x: 1, y })));
  rows.push(compare("Mean and standard deviation of repeats", `Michelso, ${mean.n} readings`, [mean.y], [299.8524], [mean.sd], [0.0790105478190518], 12));

  // a band as Quantaplot fits it on the page: from the readings alone, without a guess
  const e = read("Eckerle4");
  const wide = 2 * Math.sqrt(2 * Math.LN2);
  const f = fitBands({ x: Float64Array.from(e.x), y: Float64Array.from(e.y) }, { shape: "gauss", baseline: "none", signed: false, seen: [] }, 1)[0];
  const [band] = f.bands;
  // the page makes error bars longer where neighbouring readings miss alike, which NIST doesn't
  const longer = Math.sqrt((1 + f.alike) / (1 - f.alike));
  rows.push(compare("One Gaussian band, found without a guess", `Eckerle4, ${e.x.length} readings`, [band.width.v / wide, band.x.v], [e.b[1].value, e.b[2].value], [band.width.error / wide / longer, band.x.error / longer], [e.b[1].error, e.b[2].error], 4));

  const bell = (x: number, at: number, w: number) => Math.exp(-(((x - at) / w) ** 2));
  for (const [name, what] of [["Gauss1", "Two bands apart, on a falling background"], ["Gauss2", "Two bands that touch"], ["Gauss3", "Two bands that overlap strongly"]]) {
    rows.push(nonlinear(name, what, [1, 3, 4, 6, 7], (p, x) => [Math.exp(-p[0] * x), bell(x, p[1], p[2]), bell(x, p[3], p[4])], (p, h) => [h[0], p[0], h[1], p[1], p[2], h[2], p[3], p[4]]));
  }
  rows.push(nonlinear("Lanczos3", "Three lifetimes in one decay", [1, 3, 5], (p, x) => p.map((k) => Math.exp(-k * x)), (p, h) => p.flatMap((k, i) => [h[i], k])));
  rows.push(nonlinear("Misra1a", "Growth to a limit (first order)", [1], (p, x) => [1 - Math.exp(-p[0] * x)], (p, h) => [h[0], p[0]]));
  rows.push(nonlinear("BoxBOD", "The same, with six readings", [1], (p, x) => [1 - Math.exp(-p[0] * x)], (p, h) => [h[0], p[0]]));
  rows.push(nonlinear("DanWood", "A power of the temperature", [1], (p, x) => [x ** p[0]], (p, h) => [h[0], p[0]]));
  return rows;
}
