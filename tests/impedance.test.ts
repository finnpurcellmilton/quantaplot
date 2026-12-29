import { describe, expect, test } from "vitest";
import { circuitDrawing } from "../src/core/circuitdraw";
import { acrossSurface, between, compareCircuits, DIFFUSIONS, fitCircuit, hasCable, impedanceAt, impedanceFor, impedanceOf, isSound, LAYOUTS, needsCable, partsOf, phaseOf, sizeOf, smoothly, throughLayer, timeOf, type Circuit, type Impedance, type Part, type Values } from "../src/core/impedance";
import { capacitance, checkReport, circuitReport, circuitText, fitTable, hertz, isLoose, judge, noiseOf, quantity, readings, verdict } from "../src/core/impeded";
import { failing, kramersKronig, passes, soundRange } from "../src/core/kramers";
import { exampleImpedance } from "../src/example-eis";

const circuit = (layout: Circuit["layout"], cpe: boolean, diffusion: Circuit["diffusion"] = "none", cable = false): Circuit => ({ layout, cpe, diffusion, cable });
const down = (from: number, to: number, each = 10) => Float64Array.from({ length: Math.round(Math.log10(from / to) * each) + 1 }, (_, i) => from / 10 ** (i / each));
const WIDE = down(1e5, 0.1);
function random(seed: number): () => number {
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
}
/** Readings that scatter by this share of the impedance. */
function noisy(z: Impedance, share: number, seed = 7): Impedance {
  const g = random(seed);
  const size = sizeOf(z);
  return { f: z.f, re: z.re.map((v, i) => v + share * size[i] * g()), im: z.im.map((v, i) => v + share * size[i] * g()) };
}
const near = (z: readonly number[], re: number, im: number) => {
  expect(z[0]).toBeCloseTo(re, 6);
  expect(z[1]).toBeCloseTo(im, 6);
};

describe("the impedance of a circuit", () => {
  test("an arc has its top where \u03c9RC = 1", () => {
    const at = 1 / (2 * Math.PI * 500 * 2e-5);
    near(impedanceAt(circuit("one", false), { R0: 20, R1: 500, Q1: 2e-5 }, at), 270, -250);
    // the same with a constant phase element is flatter: the top is at (R/2) tan(n\u03c0/4)
    const v = { R0: 20, R1: 500, Q1: 2e-5, n1: 0.8 };
    near(impedanceAt(circuit("one", true), v, 1 / (2 * Math.PI * timeOf(v, 1)!)), 270, -250 * Math.tan(0.2 * Math.PI));
  });

  test("diffusion runs at 45\u00b0, then ends at a resistance or as a capacitor", () => {
    const w = 2 * Math.PI * 3;
    near(impedanceAt(circuit("line", true, "deep"), { R0: 10, s: 100 }, 3), 10 + 100 / Math.sqrt(w), -100 / Math.sqrt(w));
    const v = { R0: 0, Rw: 200, tw: 2 };
    // far from the wall both are the same as without one, with \u03c3 = Rw/\u221a(2\u03c4)
    for (const d of ["open", "closed"] as const) near(impedanceAt(circuit("line", true, d), v, 1000), 200 / Math.sqrt(4000 * Math.PI) / Math.SQRT2, -200 / Math.sqrt(4000 * Math.PI) / Math.SQRT2);
    near(impedanceAt(circuit("line", true, "open"), v, 1e-10), 200, 0);
    // a layer that lets nothing out has a third of the resistance and the capacitance \u03c4/Rw
    const f = 1e-4;
    const [re, im] = impedanceAt(circuit("line", true, "closed"), v, f);
    expect(re).toBeCloseTo(200 / 3, 3);
    expect(im * 2 * Math.PI * f * (2 / 200)).toBeCloseTo(-1, 4);
  });

  test("an arc inside another one, and the inductance of cables", () => {
    const v: Values = { R0: 5, R1: 100, Q1: 1e-6, R2: 400, Q2: 1e-4 };
    const low = impedanceAt(circuit("coat", false), v, 1e-6);
    near(low, 505, low[1]);
    expect(impedanceAt(circuit("two", false), v, 1e-6)[0]).toBeCloseTo(505, 6);
    // from outside, the inner capacitor is behind the first resistance
    const w = 2 * Math.PI * 50;
    const parallel = (a: [number, number], b: [number, number]): [number, number] => {
      const [p, q] = [a, b].map(([x, y]) => [x / (x * x + y * y), -y / (x * x + y * y)]);
      const [x, y] = [p[0] + q[0], p[1] + q[1]];
      return [x / (x * x + y * y), -y / (x * x + y * y)];
    };
    const inner = parallel([400, 0], [0, -1 / (w * 1e-4)]);
    const outer = parallel([100 + inner[0], inner[1]], [0, -1 / (w * 1e-6)]);
    near(impedanceAt(circuit("coat", false), v, 50), 5 + outer[0], outer[1]);
    const cable = impedanceAt({ ...circuit("two", false), cable: true }, { ...v, L: 1e-6 }, 1e5);
    expect(cable[1] - impedanceAt(circuit("two", false), v, 1e5)[1]).toBeCloseTo(2 * Math.PI * 0.1, 9);
  });

  test("its size and phase, a part of it, and frequencies for a smooth line", () => {
    const z = impedanceFor(circuit("one", false), { R0: 0, R1: 100, Q1: 1e-5 }, WIDE);
    expect(sizeOf(z)[0]).toBeCloseTo(Math.hypot(z.re[0], z.im[0]), 9);
    expect(phaseOf(z)[0]).toBeGreaterThan(89);
    expect(phaseOf(z).at(-1)).toBeLessThan(0.1);
    expect([...between(z, 1, 100).f].map((v) => Math.round(v * 100) / 100).filter((_, i, a) => !i || i === a.length - 1)).toEqual([100, 1]);
    const fine = smoothly(z);
    expect([fine[0], fine.at(-1)!]).toEqual([expect.closeTo(1e5, 4), expect.closeTo(0.1, 9)]);
    expect(fine.length).toBeGreaterThan(200);
  });

  test("a trace is one spectrum, from the highest frequency to the lowest", () => {
    const [t] = exampleImpedance();
    const z = impedanceOf(t)!;
    expect([...z.f].every((v, i) => !i || v < z.f[i - 1])).toBe(true);
    expect([z.f.length, z.im[0] < 0]).toEqual([49, true]);
    expect(impedanceOf({ x: t.x, y: t.y })).toBeNull();
  });
});

describe("the fit of a circuit", () => {
  const CASES: [Circuit, Values][] = [
    [circuit("one", false), { R0: 20, R1: 500, Q1: 2e-5 }],
    [circuit("one", true), { R0: 20, R1: 500, Q1: 2e-5, n1: 0.9 }],
    [circuit("one", true, "deep"), { R0: 20, R1: 500, Q1: 2e-5, n1: 0.9, s: 150 }],
    [circuit("one", true, "open"), { R0: 20, R1: 500, Q1: 2e-5, n1: 0.9, Rw: 800, tw: 2 }],
    [circuit("one", true, "closed", true), { R0: 20, R1: 500, Q1: 2e-5, n1: 0.9, Rw: 800, tw: 2, L: 2e-6 }],
    [circuit("two", true), { R0: 5, R1: 100, Q1: 1e-6, n1: 0.95, R2: 400, Q2: 1e-3, n2: 0.85 }],
    [circuit("two", true, "deep"), { R0: 5, R1: 100, Q1: 1e-6, n1: 0.95, R2: 400, Q2: 1e-4, n2: 0.85, s: 60 }],
    [circuit("coat", true), { R0: 50, R1: 3000, Q1: 1e-8, n1: 0.95, R2: 40000, Q2: 1e-5, n2: 0.85 }],
    [circuit("line", true), { R0: 1.2, Q1: 2e-3, n1: 0.93 }],
    [circuit("line", true, "closed"), { R0: 1.2, Rw: 30, tw: 5 }],
  ];

  test.each(CASES.map(([c, v]) => [circuitText(c), c, v] as const))("%s gives back what it was made with", (_, c, v) => {
    const exact = fitCircuit(impedanceFor(c, v, WIDE), c)!;
    for (const k of partsOf(c)) expect(exact.values[k]! / v[k]!, k).toBeCloseTo(1, 5);
    expect(exact.miss).toBeLessThan(1e-6);
    const fit = fitCircuit(noisy(impedanceFor(c, v, WIDE), 0.003), c)!;
    for (const k of partsOf(c)) expect(Math.abs(fit.values[k]! - v[k]!) / fit.errors[k]!, k).toBeLessThan(3.5);
    expect(fit.miss).toBeGreaterThan(0.002);
    expect(fit.miss).toBeLessThan(0.004);
    expect(isSound(fit)).toBe(true);
  });

  test("its errors say how far the values scatter from one recording to the next", () => {
    const c = circuit("one", true);
    const v: Values = { R0: 20, R1: 500, Q1: 2e-5, n1: 0.9 };
    const clean = impedanceFor(c, v, down(1e5, 0.1, 6));
    const fits = Array.from({ length: 60 }, (_, i) => fitCircuit(noisy(clean, 0.005, 100 + 37 * i), c)!);
    for (const k of partsOf(c)) {
      const all = fits.map((f) => f.values[k]!);
      const mean = all.reduce((a, b) => a + b, 0) / all.length;
      const scatter = Math.sqrt(all.reduce((a, b) => a + (b - mean) ** 2, 0) / (all.length - 1));
      const said = fits.reduce((a, f) => a + f.errors[k]!, 0) / fits.length;
      expect(said / scatter, k).toBeGreaterThan(0.7);
      expect(said / scatter, k).toBeLessThan(1.4);
    }
  });

  test("a value that the readings don\u2019t fix has no small error", () => {
    // they end long before the diffusion comes to its wall
    const z = noisy(impedanceFor(circuit("one", true, "deep"), { R0: 20, R1: 500, Q1: 2e-5, n1: 0.9, s: 150 }, WIDE), 0.003);
    const fit = fitCircuit(z, circuit("one", true, "open"))!;
    expect(isLoose(fit, "Rw")).toBe(true);
    expect(isSound(fit)).toBe(false);
    expect(fitCircuit(between(z, 3e4), circuit("two", true))).toBeNull();
  });

  test("readings that scatter more at low frequencies give values errors that hold", () => {
    const c = circuit("one", true);
    const cell = impedanceFor(c, { R0: 50, R1: 1000, Q1: 2e-5, n1: 0.9 }, WIDE);
    /** The errors that are given over the scatter that the values really have. */
    const ratio = (low: number) => {
      const fits = Array.from({ length: 30 }, (_, k) => {
        const [even, loud] = [noisy(cell, 0.002, 101 + 13 * k), noisy(cell, low, 57 + 17 * k)];
        const at = (a: ArrayLike<number>, b: ArrayLike<number>) => cell.f.map((f, i) => (f < 1 ? b[i] : a[i]));
        return fitCircuit({ f: cell.f, re: at(even.re, loud.re), im: at(even.im, loud.im) }, c)!;
      });
      const of = (k: Part) => {
        const v = fits.map((f) => f.values[k]!);
        const mean = v.reduce((a, b) => a + b, 0) / v.length;
        const scatter = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (v.length - 1));
        return fits.map((f) => f.errors[k]!).sort((a, b) => a - b)[15] / scatter;
      };
      return { R0: of("R0"), R1: of("R1") };
    };
    // it was 0.5 for the arc, and 4 for the resistance in series, which the noisy readings don\u2019t touch
    const uneven = ratio(0.03);
    for (const v of [uneven.R0, uneven.R1]) {
      expect(v).toBeGreaterThan(0.7);
      expect(v).toBeLessThan(1.4);
    }
    const same = ratio(0.002);
    for (const v of [same.R0, same.R1]) {
      expect(v).toBeGreaterThan(0.7);
      expect(v).toBeLessThan(1.4);
    }
  });

  test("the usual circuits are compared, and the simplest that comes down to the noise is suggested", () => {
    for (const [c, v] of CASES.filter(([q]) => q.cpe && !q.cable)) {
      const z = noisy(impedanceFor(c, v, WIDE), 0.003);
      const all = compareCircuits(z, noiseOf(z))!;
      expect(all.good.some((f) => f.miss < 0.004), circuitText(c)).toBe(true);
      expect(partsOf(all.best.circuit).length, circuitText(c)).toBeLessThanOrEqual(partsOf(c).length);
    }
    const [bare, film] = exampleImpedance().map((t) => impedanceOf(t)!);
    for (const z of [bare, film]) expect(circuitText(compareCircuits(z, noiseOf(z))!.best.circuit)).toBe("R_{0}\u2013(Q_{1}\u2225(R_{1}\u2013W))");
  });

  test("cables are noticed at the highest frequencies", () => {
    const c = circuit("one", true, "none", true);
    const z = impedanceFor(c, { R0: 2, R1: 50, Q1: 1e-3, n1: 0.9, L: 1e-6 }, WIDE);
    expect(hasCable(z)).toBe(true);
    expect(compareCircuits(z, 0.001)!.best.circuit.cable).toBe(true);
    expect(hasCable(impedanceOf(exampleImpedance()[0])!)).toBe(false);
    // noise puts one or two of them there as well
    const flat = impedanceFor(circuit("line", true), { R0: 1.2, Q1: 2e-3, n1: 0.93 }, WIDE);
    expect(Array.from({ length: 100 }, (_, i) => hasCable(noisy(flat, 0.003, 11 + 29 * i))).filter(Boolean).length).toBeLessThan(3);
  });
});

describe("the capacitance behind a constant phase element", () => {
  test("is the capacitor itself where n is 1", () => {
    const v: Values = { R0: 10, R1: 500, Q1: 2e-5, n1: 1 };
    expect(throughLayer(v, 1)).toBeCloseTo(2e-5, 12);
    expect(acrossSurface(v, 1, 10)).toBeCloseTo(2e-5, 12);
  });
  test("follows the two equations", () => {
    const v: Values = { R0: 10, R1: 500, Q1: 2e-5, n1: 0.85 };
    expect(throughLayer(v, 1)).toBeCloseTo((2e-5) ** (1 / 0.85) * 500 ** (0.15 / 0.85), 12);
    expect(acrossSurface(v, 1, 10)).toBeCloseTo((2e-5) ** (1 / 0.85) * (1 / 10 + 1 / 500) ** (-0.15 / 0.85), 12);
    const fit = fitCircuit(noisy(impedanceFor(circuit("one", true), v, WIDE), 0.002), circuit("one", true))!;
    const c = capacitance(fit, 1);
    expect(Math.abs(c.value - acrossSurface(v, 1, 10)) / c.error).toBeLessThan(3.5);
  });
});

describe("the relations of Kramers and Kronig", () => {
  test("hold for every circuit that doesn\u2019t change", () => {
    const v: Values = { R0: 5, R1: 100, Q1: 1e-5, n1: 0.9, R2: 400, Q2: 1e-3, n2: 0.85, s: 60, Rw: 300, tw: 3, L: 1e-6 };
    for (const layout of LAYOUTS) for (const diffusion of DIFFUSIONS) for (const cable of [false, true]) {
      const z = impedanceFor(circuit(layout, true, diffusion, cable), v, WIDE);
      const c = kramersKronig(z)!;
      expect(c.most, `${layout} ${diffusion} ${cable}`).toBeLessThan(0.005);
      const n = kramersKronig(noisy(z, 0.003))!;
      expect(n.miss, `${layout} ${diffusion} ${cable}, with noise`).toBeLessThan(0.0045);
      expect(n.miss).toBeGreaterThan(0.0018);
    }
  });

  test("don\u2019t hold for a cell that changed, and the part before that is found", () => {
    const [bare, , changing] = exampleImpedance().map((t) => impedanceOf(t)!);
    expect(passes(kramersKronig(bare)!, 0.01)).toBe(true);
    expect(failing(kramersKronig(changing)!, 0.01).length).toBeGreaterThan(10);
    const v = verdict(changing, 0.01)!;
    expect(v.kind).toBe("bent");
    const [lo, hi] = soundRange(changing, 0.01)!;
    expect([lo, hi]).toEqual(v.sound);
    expect(lo).toBeGreaterThan(0.5);
    expect(lo).toBeLessThan(20);
    expect(hi).toBeCloseTo(1e5, 0);
    expect(verdict(bare, 0.01)!.kind).toBe("good");
  });

  test("tell one bad reading and plain noise from that", () => {
    const z = noisy(impedanceOf(exampleImpedance()[0])!, 0);
    const one: Impedance = { f: z.f, re: z.re.map((v, i) => (i === 20 ? 1.06 * v : v)), im: z.im };
    const v = verdict(one, 0.01)!;
    expect(v.off).toContain(20);
    expect(v.off.length).toBeLessThan(4);
    expect(v.wrong).toEqual([20]);
    const loud = impedanceFor(circuit("one", true), { R0: 20, R1: 500, Q1: 2e-5, n1: 0.9 }, WIDE);
    expect(verdict(noisy(loud, 0.03), 0.01)!.kind).toBe("noisy");
    expect(kramersKronig(between(z, 5e4))).toBeNull();
  });
});

test("a good reading at the edge of the noise isn\u2019t called wrong", () => {
  const cell = impedanceFor(circuit("one", true), { R0: 50, R1: 1000, Q1: 2e-5, n1: 0.9 }, WIDE);
  const t = { ...exampleImpedance()[0], name: "Cell" };
  let past = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const z = noisy(cell, 0.004, seed);
    const v = verdict(z, 0.01)!;
    expect([seed, v.kind, v.wrong]).toEqual([seed, "good", []]);
    if (!v.off.length) continue;
    past++;
    const r = checkReport(t, z, 0.01);
    if (typeof r === "string") throw new Error(r);
    expect(r.results[0]).toMatchObject({ value: "passed", note: expect.stringMatching(/^\d of \d+ readings (is|are) off by more than 1\.0%, but no further than noise goes$/) });
    expect(r.cautions.join(" ")).not.toMatch(/Leave|mains/);
    expect(r.written.result).toMatch(/\d+ of \d+ readings agree/);
  }
  expect(past).toBeGreaterThan(5);
});

describe("what is said about it", () => {
  const example = exampleImpedance();
  const report = (k: number, more: Parameters<typeof circuitReport>[3] = {}, c: Circuit = circuit("one", true, "deep")) => {
    const z = readings(example[k])!;
    const fit = fitCircuit(z, c)!;
    return circuitReport(example[k], fit, judge(z, fit, 0.01), more);
  };
  const value = (r: ReturnType<typeof report>, name: string) => r.results.find((q) => q.name === name)?.value;

  test("the values, and what follows about the cell", () => {
    const r = report(0, { area: 0.0707, concentration: 5, electrons: 1 });
    expect(Number(/^[\d.]+/.exec(value(r, "R_{1}")!)![0])).toBeCloseTo(185, -0.5);
    // it was made with D = 7 \u00d7 10\u207b\u2076 cm\u00b2/s, and R1 gives k\u2070 = RT/(F\u00b2 A R c)
    expect(value(r, "Diffusion coefficient D")).toMatch(/^\((6\.9|7\.0)\d* \u00b1 .*\) \u00d7 10\^\{\u22126\} cm\^\{2\}\/s$/);
    const k = (8.314462618 * 298.15) / (96485.33212 ** 2 * 0.0707 * 185 * 5e-6);
    expect(Number(/^\(([\d.]+)/.exec(value(r, "Rate constant k^{0}")!)![1]) * 1e-3).toBeCloseTo(k, 4);
    expect(r.cautions).toEqual([]);
    expect(r.sources.length).toBeGreaterThan(3);
    expect(r.written!.result).toContain("Bare electrode");
    // square brackets stand for a gap that the user has to fill in
    expect(JSON.stringify(r.written)).not.toContain("[Q");
    expect(JSON.stringify(r)).not.toMatch(/NaN|undefined|Infinity/);
  });

  test("the methods name the elements as papers do", () => {
    const said = (c: Circuit) => report(0, {}, c).written!.method.map((m) => m.text);
    expect(said(circuit("one", true, "deep"))).toEqual([
      "Impedance spectra were fitted with the equivalent circuit ~{R}_{0}\u2013(~{Q}_{1}\u2225(~{R}_{1}\u2013~{W})) by complex nonlinear least squares with modulus weighting (residuals divided by |~{Z}|). ~{Q} is a constant phase element (CPE), ~{Z} = 1/(~{Q}(j~{\u03c9})^~{n}).",
      "~{W} is a Warburg element (semi-infinite diffusion).",
      "Effective capacitances were calculated from the CPE parameters with the equation of Brug.",
      "Uncertainties (\u00b1) are standard errors of the fit and do not include the choice of the circuit.",
    ]);
    // s stands for short and o for open, which is what is behind the layer and not how far one can go into it
    expect(said(circuit("one", true, "open"))[1]).toBe("~{W}_{s} is a Warburg short element (finite-length diffusion, transmissive boundary).");
    expect(said(circuit("one", true, "closed"))[1]).toBe("~{W}_{o} is a Warburg open element (finite-length diffusion, reflective boundary).");
    const check = checkReport(example[0], readings(example[0])!, 0.01);
    expect(typeof check === "string" ? check : check.written.method[0].text).toBe("The consistency of the impedance spectra was checked with the linear Kramers\u2013Kronig test, a fit of RC elements in series with fixed time constants.");
  });

  test("without an area and a concentration there is no diffusion coefficient", () => {
    expect(value(report(0), "Diffusion coefficient D")).toBeUndefined();
  });

  test("a circuit that is too simple, one with too much in it, and a cell that changed", () => {
    expect(report(0, {}, circuit("one", true)).cautions.join(" ")).toMatch(/misses in waves/);
    expect(report(0, {}, circuit("one", true, "open")).cautions.join(" ")).toMatch(/don\u2019t fix .*R_\{W\}/);
    const r = report(2);
    expect(r.cautions.join(" ")).toMatch(/don\u2019t pass the Kramers\u2013Kronig check\. It passes from/);
    expect(r.results.find((q) => q.name === "Typical misfit")!.note).toMatch(/Kramers\u2013Kronig check misses by/);
    const check = checkReport(example[2], readings(example[2])!, 0.01);
    expect(typeof check === "string" ? check : check.results[0].value).toBe("not passed");
  });

  test("the table of several spectra has the errors, and units that suit the values", () => {
    const c = circuit("one", true);
    const cell = (name: string, v: Values) => {
      const z = noisy(impedanceFor(c, v, WIDE), 0.003);
      return { t: { ...example[0], name }, fit: fitCircuit(z, c) };
    };
    const small = [cell("A", { R0: 50, R1: 1000, Q1: 2e-5, n1: 0.9 }), cell("B", { R0: 52, R1: 2500, Q1: 3e-5, n1: 0.85 })];
    const { head, body, mixed } = fitTable([...small, { t: { ...example[0], name: "C" }, fit: null }], c);
    expect(head).toEqual(["Spectrum", "R_{0} (\u03a9)", "R_{1} (k\u03a9)", "Q_{1} (\u03bcS s^{n})", "n_{1}", "Capacitance 1 (\u03bcF)", "Misfit (%)"]);
    expect(body[0]).toEqual(["A", expect.stringMatching(/^(49\.9|50\.0|50\.1)\d* \u00b1 0\.0\d+$/), expect.stringMatching(/^(0\.99|1\.00)\d* \u00b1 0\.00\d+$/), expect.stringMatching(/^(19\.9|20\.[01])\d* \u00b1 0\.\d+$/), expect.stringMatching(/^0\.(899|900|901)\d* \u00b1 0\.000\d+$/), expect.stringMatching(/^\d\.\d+ \u00b1 0\.\d+$/), expect.stringMatching(/^0\.(2|3)\d*$/)]);
    expect(body[2].slice(1).every((q) => q === "\u2014")).toBe(true);
    expect(mixed).toBe(false);
    // a large cell isn\u2019t given in millions of microsiemens
    const large = fitTable([cell("Large", { R0: 0.002, R1: 0.01, Q1: 509.1, n1: 0.9 })], c);
    expect(large.head.slice(1, 4)).toEqual(["R_{0} (m\u03a9)", "R_{1} (m\u03a9)", "Q_{1} (S s^{n})"]);
    expect(large.body[0][3]).toMatch(/^5\d\d(\.\d)? \u00b1 \d+/);
  });

  test("the cables are found where no reading runs ahead, by what the fit lacks without them", () => {
    const with_ = { ...circuit("one", true), cable: true };
    const z = noisy(impedanceFor(with_, { L: 5e-6, R0: 50, R1: 500, Q1: 1e-6, n1: 0.9 }, WIDE), 0.001);
    expect(hasCable(z)).toBe(false);
    expect(needsCable(z, circuit("one", true), noiseOf(z))).toBe(true);
    expect(fitCircuit(z, with_)!.values.L! / 5e-6).toBeCloseTo(1, 1);
    // but not in a cell without any, nor for a circuit that lacks something else
    const bare = noisy(impedanceFor(circuit("one", true), { R0: 50, R1: 500, Q1: 1e-6, n1: 0.9 }, WIDE), 0.001);
    expect(needsCable(bare, circuit("one", true), noiseOf(bare))).toBe(false);
    const deep = impedanceOf(example[0])!;
    expect(needsCable(deep, circuit("one", true), noiseOf(deep))).toBe(false);
  });

  test("it knows when none of the circuits comes down to the scatter of the readings", () => {
    const two = impedanceFor(circuit("two", true), { R0: 20, R1: 100, Q1: 1e-6, n1: 0.95, R2: 300, Q2: 2e-4, n2: 0.9 }, WIDE);
    const third = impedanceFor(circuit("one", true), { R0: 1, R1: 500, Q1: 6e-3, n1: 0.95 }, WIDE);
    const z = noisy({ f: two.f, re: two.re.map((v, i) => v + third.re[i]), im: two.im.map((v, i) => v + third.im[i]) }, 0.001);
    const all = compareCircuits(z, noiseOf(z))!;
    expect(noiseOf(z)).toBeLessThan(0.002);
    expect(all.reached).toBe(false);
    expect(compareCircuits(noisy(two, 0.003), 0.003)!.reached).toBe(true);
  });

  test("only circuits without more values are rivals", () => {
    const c = circuit("two", true);
    const z = noisy(impedanceFor(c, { R0: 5, R1: 100, Q1: 1e-6, n1: 0.95, R2: 400, Q2: 1e-3, n2: 0.85 }, WIDE), 0.003);
    const j = judge(z, fitCircuit(z, c)!, 0.01);
    // two arcs after one another and one inside the other can\u2019t be told apart
    expect(j.others.map(circuitText)).toContain(circuitText(circuit("coat", true)));
    expect(j.others.every((o) => partsOf(o).length <= 7)).toBe(true);
    const bare = readings(example[0])!;
    expect(judge(bare, fitCircuit(bare, circuit("one", true, "deep"))!, 0.01).others).toEqual([]);
  });

  test("a part of the readings, and some left out", () => {
    const z = readings(example[0], { from: 1, to: 1000 })!;
    expect([z.f[0], z.f.at(-1)]).toEqual([1000, 1]);
    const all = readings(example[0])!;
    expect(readings(example[0])).toBe(all);
    const less = readings(example[0], { skip: [all.f[3]] })!;
    expect([less.f.length, [...less.f].includes(all.f[3])]).toEqual([48, false]);
  });

  test("numbers with their units", () => {
    expect([hertz(1e5), hertz(0.1), hertz(0.05), hertz(1), hertz(2.5e6)]).toEqual(["100 kHz", "0.1 Hz", "50 mHz", "1 Hz", "2.5 MHz"]);
    expect(quantity(1381, 11, "\u03a9")).toBe("1.381 \u00b1 0.011 k\u03a9");
    expect(quantity(2.691e-6, 7e-9, "F")).toBe("2.691 \u00b1 0.007 \u03bcF");
  });
});

describe("the drawing of a circuit", () => {
  const texts = (svg: string) => [...svg.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map((m) => m[1].replace(/<[^>]*>/g, "").replace(/\u200b/g, ""));
  test("has every element once, and nothing outside", () => {
    for (const layout of LAYOUTS) for (const diffusion of DIFFUSIONS) for (const cpe of [true, false]) for (const cable of [true, false]) {
      const c = circuit(layout, cpe, diffusion, cable);
      const svg = circuitDrawing(c, "Circuit <1>");
      expect(svg).not.toMatch(/NaN|undefined|Infinity|<1>/);
      const symbol = (k: Part) => (k === "s" || k === "Rw" ? "W" : k[0] === "Q" && !cpe ? `C${k[1]}` : k);
      const should = partsOf(c).filter((k) => k[0] !== "n" && k !== "tw").map(symbol).sort();
      expect(texts(svg).map((t) => (t[0] === "W" ? "W" : t)).sort(), circuitText(c)).toEqual(should);
      const [, w, h] = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)!.map(Number);
      for (const m of svg.matchAll(/ x="(-?[\d.]+)" y="(-?[\d.]+)"/g)) {
        expect(Number(m[1])).toBeGreaterThan(0);
        expect(Number(m[1])).toBeLessThan(w);
        expect(Number(m[2])).toBeGreaterThan(0);
        expect(Number(m[2])).toBeLessThan(h);
      }
    }
  });
});
