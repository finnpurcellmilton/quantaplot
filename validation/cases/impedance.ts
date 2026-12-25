import { compareCircuits, fitCircuit, partsOf, type Circuit, type Impedance, type Part, type Values } from "../../src/core/impedance";
import { capacitance, circuitReport, judge, noiseOf, verdict } from "../../src/core/impeded";
import { normal, random } from "../../src/example";
import { impedanceSpectrum } from "../../src/readers/impedance";
import { between, covered, errors, percent, times, type Row } from "../check";

export const title = "Impedance";
export const about = "Cells put together from resistors, constant phase elements and diffusion, with complex numbers written out here. Diffusion through a layer is a ladder of 600 thin slices, each with its own resistance and capacity.";

type Z = [re: number, im: number];
const add = (a: Z, b: Z): Z => [a[0] + b[0], a[1] + b[1]];
const inverse = ([a, b]: Z): Z => [a / (a * a + b * b), -b / (a * a + b * b)];
const beside = (a: Z, b: Z): Z => inverse(add(inverse(a), inverse(b)));
const store = (Q: number, n: number, w: number): Z => {
  const size = 1 / (Q * w ** n);
  return [size * Math.cos((n * Math.PI) / 2), -size * Math.sin((n * Math.PI) / 2)];
};
/** Fick's law in slices: what enters one is either kept there or goes on to the next. */
function layer(R: number, tau: number, w: number, lets: boolean): Z {
  const n = 600;
  const [half, keeps] = [R / n / 2, tau / R / n];
  let z: Z | null = lets ? [0, 0] : null;
  for (let k = 0; k < n; k++) {
    const kept: Z = [0, -1 / (w * keeps)];
    z = add([half, 0], z ? beside(kept, add([half, 0], z)) : kept);
  }
  return z!;
}

const FREQUENCIES = Array.from({ length: 61 }, (_, i) => 10 ** (5 - i / 10));
type Cell = (w: number) => Z;
const record = (cell: Cell, noise: () => number, loud: number, f = FREQUENCIES): Impedance => {
  const z = f.map((q) => {
    const [re, im] = cell(2 * Math.PI * q);
    const size = Math.hypot(re, im);
    return [re + loud * size * noise(), im + loud * size * noise()];
  });
  return { f: Float64Array.from(f), re: Float64Array.from(z, (q) => q[0]), im: Float64Array.from(z, (q) => q[1]) };
};
const circuit = (layout: Circuit["layout"], diffusion: Circuit["diffusion"]): Circuit => ({ layout, cpe: true, diffusion, cable: false });
const same = (a: Circuit, b: Circuit) => a.layout === b.layout && a.diffusion === b.diffusion;

export function run(): Row[] {
  const [pick, noise] = [between(random(811)), normal(812)];
  const [R1s, Cs, Ds, ks, twos, layers]: number[][] = [[], [], [], [], [], []];
  const inside: boolean[] = [];
  let [cells, right, larger] = [0, 0, 0];
  let [changed, noticed, wrongly] = [0, 0, 0];
  const RT = 8.314462618 * 298.15;
  const FARADAY = 96485.33212;

  /** Fit what it was made of, count how often the error bars hold, and see what is suggested. */
  const check = (z: Impedance, c: Circuit, v: Values) => {
    const fit = fitCircuit(z, c)!;
    for (const k of partsOf(c)) inside.push(Math.abs(fit.values[k]! - v[k]!) < 1.96 * fit.errors[k]!);
    const best = compareCircuits(z, noiseOf(z))!.best.circuit;
    cells++;
    if (same(best, c)) right++;
    if (partsOf(best).length > partsOf(c).length) larger++;
    if (verdict(z, 0.03)!.kind === "bent") wrongly++;
    return fit;
  };

  times(50, () => {
    // electrons that go over to a molecule, which diffuses in and out
    const [A, D, mM] = [0.0707, 10 ** pick(-5.7, -4.7), pick(1, 10)];
    const s = ((RT / (Math.SQRT2 * FARADAY ** 2 * A)) * 2) / (mM * 1e-6 * Math.sqrt(D));
    const [R0, R1, Q1, n1] = [pick(20, 120), s * 10 ** pick(-0.6, 0.6), 10 ** pick(-6, -5), pick(0.85, 1)];
    const z = record((w) => add([R0, 0], beside(store(Q1, n1, w), [R1 + s / Math.sqrt(w), -s / Math.sqrt(w)])), noise, 0.005);
    const c = circuit("one", "deep");
    const fit = check(z, c, { R0, R1, Q1, n1, s });
    R1s.push(percent(fit.values.R1!, R1));
    Cs.push(percent(capacitance(fit, 1).value, (Q1 * (1 / R0 + 1 / R1) ** (n1 - 1)) ** (1 / n1)));
    const t = impedanceSpectrum({ name: "cell", f: z.f, re: z.re, im: z.im.map((v) => -v) }, "cell");
    const said = circuitReport(t, fit, judge(z, fit, 0.03), { area: A, concentration: mM, electrons: 1 }).results;
    const value = (name: string) => {
      const m = /^\(([\d.]+).*\^\{\u2212(\d+)\}/.exec(said.find((r) => r.name === name)!.value)!;
      return Number(m[1]) * 10 ** -Number(m[2]);
    };
    Ds.push(percent(value("Diffusion coefficient D"), D));
    ks.push(percent(value("Rate constant k^{0}"), RT / (FARADAY ** 2 * A * R1 * mM * 1e-6)));
  });

  times(30, () => {
    // two arcs, whose times are at least 30 times apart
    const [R0, R1, R2, n1, n2] = [pick(5, 50), 10 ** pick(1.7, 2.7), 10 ** pick(1.7, 2.7), pick(0.85, 1), pick(0.8, 1)];
    const first = 10 ** pick(-4.3, -3.7);
    const second = first * 10 ** pick(1.7, 2.7);
    const v = { R0, R1, Q1: first ** n1 / R1, n1, R2, Q2: second ** n2 / R2, n2 };
    const fit = check(record((w) => add([R0, 0], add(beside(store(v.Q1, n1, w), [R1, 0]), beside(store(v.Q2, n2, w), [R2, 0]))), noise, 0.005), circuit("two", "none"), v);
    twos.push(percent(fit.values.R1!, R1), percent(fit.values.R2!, R2));
  });

  times(20, (i) => {
    // diffusion through a layer that lets it out at the far side, or doesn't
    const lets = i % 2 === 0;
    const [R0, R1, Q1, n1, Rw, tw] = [pick(5, 50), pick(50, 300), 10 ** pick(-5.5, -4.5), pick(0.85, 1), pick(200, 800), pick(0.3, 3)];
    const fit = check(record((w) => add([R0, 0], beside(store(Q1, n1, w), add([R1, 0], layer(Rw, tw, w, lets)))), noise, 0.005), circuit("one", lets ? "open" : "closed"), { R0, R1, Q1, n1, Rw, tw });
    for (const k of ["Rw", "tw"] as Part[]) layers.push(percent(fit.values[k]!, k === "Rw" ? Rw : tw));
  });

  times(40, () => {
    // a resistance that grows while the slow readings are taken
    const [R0, R1, grows] = [pick(20, 100), 10 ** pick(2.3, 3.3), pick(0.3, 1)];
    const Q1 = 10 ** pick(-2.3, -1.3) / R1;
    let time = 0;
    const z = record((w) => {
      time += (3 * 2 * Math.PI) / w;
      return add([R0, 0], beside(store(Q1, 0.95, w), [R1 * (1 + (grows * time) / 300), 0]));
    }, noise, 0.003);
    changed++;
    if (verdict(z, 0.01)!.kind === "bent") noticed++;
  });

  return [
    errors("Resistance of the charge transfer", "50 cells with diffusion, noise 0.5%", R1s, "%", 0.4, 1.5),
    errors("Capacitance behind the constant phase element, by the equation of Brug", "the same", Cs, "%", 0.8, 3),
    errors("Diffusion coefficient", "the same, with 1 to 10 mM of both forms", Ds, "%", 1, 4),
    errors("Rate constant k\u2070", "the same", ks, "%", 0.4, 1.5),
    errors("Both resistances of two arcs", "30 cells whose arcs overlap, noise 0.5%", twos, "%", 0.6, 3),
    errors("Resistance and time of diffusion through a layer", "20 cells, half with a wall that lets nothing out", layers, "%", 1.5, 6),
    covered("Ranges of 1.96 standard errors", "every value of these 100 cells", inside, 0.95, 0.91, 0.99),
    { what: "The circuit that is suggested", cases: "the same cells", result: `${right} of ${cells} right, ${cells - right - larger} with fewer elements, ${larger || "none"} with more`, limit: "at least 80 right, and at most 3 with more", ok: right >= 80 && larger <= 3 },
    { what: "The check for a cell that changed", cases: "40 cells whose resistance grows while they are measured, and the 100 that don't change", result: `${noticed} of ${changed} noticed, and ${wrongly || "none"} of the 100 blamed`, limit: "at least 36, and at most 2 blamed", ok: noticed >= 36 && wrongly <= 2 },
  ];
}
