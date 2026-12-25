import { fitDecay } from "../../src/core/dosy";
import { develop, startWith, steady, type Nmr } from "../../src/core/nmr";
import { rowsOf, suggested, type NmrTrace } from "../../src/core/nmrsignals";
import { normal, random } from "../../src/example";
import { recorded, type Group } from "../../tests/make-nmr";
import { between, covered, errors, found, percent, times, type Row } from "../check";

export const title = "NMR";
export const about = "Proton signals as a spectrometer records them, with noise and at a random phase. Each is turned into a spectrum and listed without any help.";

const KINDS: [name: string, by: (pick: (a: number, b: number) => number) => [number, number][]][] = [
  ["s", () => []],
  ["d", (p) => [[1, p(5, 12)]]],
  ["t", (p) => [[2, p(5, 9)]]],
  ["q", (p) => [[3, p(5, 9)]]],
  ["dd", (p) => [[1, p(9, 14)], [1, p(3, 6)]]],
];

export function run(): Row[] {
  const [pick, noise] = [between(random(1601)), normal(1602)];
  const [shift, coupling, area]: number[][] = [[], [], []];
  let [all, seen, extra, right] = [0, 0, 0, 0];
  times(40, (k) => {
    const truth = times(4, (i) => {
      const [name, by] = KINDS[Math.floor(pick(0, KINDS.length))];
      const pattern = by(pick);
      return { name, J: pattern.map(([, J]) => J), group: { ppm: 1.2 + 2 * i + pick(-0.4, 0.4), n: 1 + Math.floor(pick(0, 3)), by: pattern } satisfies Group };
    });
    const { re, im } = recorded(truth.map((t) => t.group), { points: 16384, phase: pick(-180, 180), noise: 0.01, seed: 1700 + k });
    const fid = { re: steady(Float64Array.from(re)), im: steady(Float64Array.from(im)), width: 6000, centre: 5, delay: 0 };
    const nmr: Nmr = { nucleus: "1H", mhz: 400, fid, how: startWith({ nucleus: "1H", fid }) };
    const t: NmrTrace = { name: "a", ...develop(nmr), nmr };
    const rows = rowsOf(t, suggested(t));
    all += truth.length;
    extra += rows.filter((r) => !truth.some((q) => Math.abs(q.group.ppm - r.at) < 0.05)).length;
    const got = truth.map((q) => rows.find((r) => Math.abs(q.group.ppm - r.at) < 0.05));
    const [sum, n] = [got.reduce((s, r) => s + (r?.area ?? 0), 0), truth.reduce((s, q) => s + q.group.n, 0)];
    truth.forEach((q, i) => {
      const r = got[i];
      if (!r) return;
      seen++;
      shift.push(1000 * (r.at - q.group.ppm));
      area.push(percent(r.area / sum, q.group.n / n));
      if (r.m.name !== q.name) return;
      right++;
      q.J.forEach((J, j) => coupling.push(r.m.J[j] - J));
    });
  });

  /* ---- diffusion ---- */
  const D: number[] = [];
  const inside: boolean[] = [];
  times(200, () => {
    const truth = 10 ** pick(-10, -8.7);
    const b = times(16, (i) => ((i / 15) ** 2 * 3) / truth);
    const f = fitDecay(b, b.map((v) => 5 * Math.exp(-truth * v) + 0.02 * noise()))!.species[0];
    D.push(percent(f.D, truth));
    inside.push(Math.abs(f.D - truth) < 2 * f.error);
  });
  return [
    found("Signals", "40 spectra with four signals each", all, seen, extra, 0.99, 1),
    errors("Shifts", "the same", shift, "ppb", 0.003, 0.01),
    { what: "Patterns (s, d, t, q or dd)", cases: "the same", result: `Right in ${right} of ${all}`, limit: `at least ${Math.ceil(0.96 * all)}`, ok: right >= 0.96 * all },
    errors("Coupling constants", "those with the right pattern", coupling, "Hz", 0.0008, 0.0025),
    errors("Areas", "all of them", area, "%", 0.8, 2),
    errors("Diffusion coefficients", "200 decays over 16 gradients, noise 0.4%", D, "%", 0.8, 2.5),
    covered("Two error bars of the coefficient", "the same", inside, 0.95, 0.88, 0.99),
  ];
}
