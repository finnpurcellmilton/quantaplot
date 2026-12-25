import { relate, type Asked } from "../../src/core/relations";
import { normal, random } from "../../src/example";
import { between, covered, errors, percent, times, type Row } from "../check";

export const title = "Series of samples";
export const about = "Made-up series that follow a known law, with noise. A 95% range that is honest holds the true constant in 95 of 100 series.";

type Way = [name: string, unit: string, x: number[], law: (x: number, k: number, top: number) => number, k: [number, number], more: Partial<Asked> & Pick<Asked, "relation" | "what">, read?: (v: number) => number];

const ALL: Way[] = [
  ["Slope of a calibration line", "\u03bcM", [0, 2, 4, 6, 8, 10, 12, 14], (c, k) => 0.02 + k * c, [0.02, 0.08], { relation: "line", what: "concentration" }],
  ["Stern\u2013Volmer constant", "mM", [0, 1, 2, 4, 6, 8, 10], (c, k, top) => top / (1 + k * c), [0.05, 0.4], { relation: "quench", what: "concentration" }],
  ["Rate constant, first order", "min", [0, 2, 4, 6, 8, 10, 15, 20, 30, 45], (t, k, top) => 0.1 + (top - 0.1) * Math.exp(-k * t), [0.06, 0.2], { relation: "rate", what: "time", form: "1" }],
  ["Dissociation constant of a complex", "mM", [0, 0.1, 0.2, 0.4, 0.7, 1, 1.5, 2.5, 5, 8], (c, k, top) => 0.1 + (top * c) / (k + c), [0.3, 1.5], { relation: "bind", what: "concentration" }],
  ["pK\u2090", "", [3, 4, 5, 5.5, 6, 6.5, 7, 7.5, 8, 9, 10], (h, k, top) => 0.1 + top / (1 + 10 ** (k - h)), [5.5, 7.5], { relation: "pka", what: "ph" }],
];

export function run(): Row[] {
  const rows: Row[] = [];
  for (const [j, [name, unit, x, law, range, more]] of ALL.entries()) {
    const [pick, noise] = [between(random(201 + j)), normal(301 + j)];
    const off: number[] = [];
    const held: boolean[] = [];
    times(100, () => {
      const [k, top] = [pick(...range), pick(0.6, 1)];
      const a = relate({ readings: x.map((v, i) => ({ name: String(i), x: v, y: law(v, k, top) + 0.005 * noise() })), unit, taken: { label: "A", words: "the absorbance", absorbance: more.relation !== "quench", light: more.relation === "quench" }, ...more });
      if (typeof a === "string") throw new Error(`${name}: ${a}`);
      const v = a.found[0];
      // quenching is given per mole, and the series is in millimoles
      const by = [1, 1000].find((q) => Math.abs(Math.log(v.value / q / k)) < 1) ?? 1;
      off.push(more.relation === "pka" ? 100 * (v.value - k) : percent(v.value / by, k));
      held.push(v.range[0] / by <= k && k <= v.range[1] / by);
    });
    const those = `100 series of ${x.length} points, noise 0.005 where the largest value is about 0.8`;
    rows.push(more.relation === "pka" ? errors(name, those, off.map((v) => v / 100), "", 0.02, 0.06) : errors(name, those, off, "%", 3, 12));
    rows.push(covered("Its 95% range", "the same", held, 0.95, 0.88, 1));
  }
  return rows;
}
