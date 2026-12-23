import { describe, expect, it } from "vitest";
import { averagesOf, criterion, fitDecay, type DecayFit } from "../src/core/decay";
import { lifetime, lifetimeReport, shown, verdict, type LifetimeInput } from "../src/core/lifetime";
import { after, gammaOf, SHAPES, spreadAverages, spreadCurve, type Shape } from "../src/core/spread";
import { plainReport } from "../src/core/working";
import { counts, DECAY, input, PROMPT, PULSE, solved, trace } from "./photons";
import { factorial, wrongSums } from "./sums";

const STEP = 0.1;
const N = 2000;

/** Rates of 400 emitters, each standing for the same share of the light at time zero. */
function emitters(shape: "lognormal" | "gamma", tau: number, width: number): number[] {
  // the share of emitters below each rate, added up on a fine grid of ln k
  const grid = Array.from({ length: 20001 }, (_, i) => -12 + (i * 18) / 20000);
  const r2 = width ** 2;
  const dense = grid.map((u) => (shape === "lognormal" ? Math.exp(-0.5 * (u / width) ** 2) : Math.exp(u / r2 - Math.exp(u) / r2 + 1 / r2)));
  const all = dense.reduce((a, b) => a + b, 0);
  const out: number[] = [];
  let sum = 0;
  dense.forEach((v, i) => {
    sum += v / all;
    while (out.length < 400 && sum > (out.length + 0.5) / 400) out.push(Math.exp(grid[i]) / tau);
  });
  return out;
}

/** The light of many emitters after a pulse at channel 150, added up one emitter at a time, and the response to go with it. */
function glow(rates: number[], width = 4, move = 0): { mean: Float64Array; pulse: Float64Array } {
  const at = (middle: number) => Float64Array.from({ length: N }, (_, i) => Math.exp(-0.5 * ((i - middle) / width) ** 2));
  const [own, pulse] = [at(150 + move), at(150)];
  const mean = new Float64Array(N);
  for (const k of rates) {
    const e = Math.exp(-k * STEP);
    let v = 0;
    for (let i = 0; i < N; i++) {
      v = e * (v + (i ? own[i - 1] / 2 : 0)) + own[i] / 2;
      mean[i] += v;
    }
  }
  const top = mean.reduce((a, b) => Math.max(a, b));
  return { mean: mean.map((v) => (20000 * v) / top + 4), pulse: pulse.map((v) => Math.round(20000 * v)) };
}
const decay = (rates: number[], seed: number, width?: number) => {
  const { mean, pulse } = glow(rates, width);
  return { t: trace("d", counts(mean, seed), STEP), prompt: trace("p", pulse, STEP, "irf") };
};
const said = (o: LifetimeInput) => lifetimeReport(o, solved(o)).cautions.join(" ");

describe("curves for a spread of rates", () => {
  it("agree with the same spread added up one emitter at a time", () => {
    for (const [shape, width] of [["lognormal", 0.4], ["lognormal", 1.2], ["gamma", 0.5]] as const) {
      const rates = emitters(shape, 20, width);
      const { y } = spreadCurve(shape, 20, width, 0, 0.5, 200);
      for (const i of [0, 1, 10, 40, 100, 199]) expect(Math.abs(y[i] - rates.reduce((s, k) => s + Math.exp(-k * i * 0.5), 0) / 400)).toBeLessThan(0.002);
    }
  });

  it("agree with formulas for special widths", () => {
    const [half, one] = [spreadCurve("stretched", 10, 1, 0, 1, 50).y, spreadCurve("gamma", 10, 1, 0, 1, 50).y];
    for (const t of [0, 1, 7, 49]) {
      expect(half[t]).toBeCloseTo(Math.exp(-Math.sqrt(t / 10)), 12);
      expect(one[t]).toBeCloseTo(1 / (1 + t / 10), 12);
    }
    for (const shape of SHAPES) spreadCurve(shape, 10, 1e-6, 0, 1, 50).y.forEach((v, t) => expect(v).toBeCloseTo(Math.exp(-t / 10), 5));
  });

  it("change with their two numbers as the slopes say", () => {
    for (const shape of SHAPES) {
      for (const width of [0.05, 0.5, 2]) {
        const at = (a: number, b: number) => spreadCurve(shape, 15 * Math.exp(a), width * Math.exp(b), 0.3, 1, 60);
        const h = 1e-4;
        at(0, 0).slopes.forEach((s, k) => {
          const [up, down] = [at(k ? 0 : h, k ? h : 0).y, at(k ? 0 : -h, k ? -h : 0).y];
          s.forEach((v, i) => expect(v).toBeCloseTo((up[i] - down[i]) / (2 * h), 6));
        });
      }
    }
  });

  it("have the averages that belong to their area", () => {
    for (const [shape, width] of [["lognormal", 0.6], ["gamma", 0.4], ["stretched", 0.4]] as [Shape, number][]) {
      const y = spreadCurve(shape, 5, width, 0.005, 0.01, 200000).y;
      const [area, moment] = [y.reduce((s, v) => s + v * 0.01, 0), y.reduce((s, v, i) => s + v * (i + 0.5) * 0.0001, 0)];
      const mean = spreadAverages(shape, 5, width);
      expect(mean.byAmplitude / area).toBeCloseTo(1, 3);
      expect((mean.byLight * area) / moment).toBeCloseTo(1, 3);
      const late = y.subarray(1200).reduce((s, v) => s + v * 0.01, 0) / area;
      expect(after(shape, 5, width, 12)).toBeCloseTo(late, 3);
    }
    expect(spreadAverages("gamma", 5, 1)).toEqual({ byAmplitude: Infinity, byLight: Infinity });
    expect(spreadAverages("gamma", 5, 0.8).byLight).toBe(Infinity);
    for (const x of [0.5, 1, 1.37, 5, 12.2]) expect(gammaOf(x) / factorial(x - 1)).toBeCloseTo(1, 10);
    expect([gammaOf(5), gammaOf(0.5) ** 2].map((v) => v.toFixed(9))).toEqual(["24.000000000", Math.PI.toFixed(9)]);
  });
});

describe("fitting a spread of rates", () => {
  it("finds the spread that a decay was made with, with and without an instrument response", () => {
    for (const [shape, width] of [["lognormal", 0.5], ["gamma", 0.4]] as const) {
      const { t, prompt } = decay(emitters(shape, 20, width), 7);
      for (const p of [prompt, undefined]) {
        const s = solved(input(t, { prompt: p, shape, only: true })).spreads[shape]!;
        expect(s.chi).toBeLessThan(1.15);
        // without the response, light from after the peak is missed, and with it a little of the fast part
        expect(Math.abs(s.spread!.tau / 20 - 1)).toBeLessThan(p ? 0.015 : 0.04);
        expect(Math.abs(s.spread!.width / width - 1)).toBeLessThan(p ? 0.03 : 0.08);
        expect(s.spread!.tauError).toBeLessThan(0.2);
        expect(s.spread!.widthError).toBeLessThan(0.02);
      }
    }
  });

  it("finds it with a long response too, which is worked out another way", () => {
    const { t, prompt } = decay(emitters("lognormal", 20, 0.5), 3, 30);
    const s = solved(input(t, { prompt, shape: "lognormal", only: true })).spreads.lognormal!.spread!;
    expect(Math.abs(s.tau / 20 - 1)).toBeLessThan(0.03);
    expect(Math.abs(s.width / 0.5 - 1)).toBeLessThan(0.05);
  });

  it("gives error bars that cover the truth, wherever the response should have been", () => {
    for (const width of [4, 9]) {
      const got = Array.from({ length: 16 }, (_, i) => {
        // out of line by up to two channels, as a detector's timing is
        const { mean, pulse } = glow(emitters("lognormal", 20, 0.5), width, (i - 7.5) / 4);
        return solved(input(trace("d", counts(mean, 100 + i), STEP), { prompt: trace("p", pulse, STEP, "irf"), shape: "lognormal", only: true })).spreads.lognormal!.spread!;
      });
      const off = [got.map((v) => (v.tau - 20) / v.tauError), got.map((v) => (v.width - 0.5) / v.widthError)];
      for (const z of off) {
        const typical = Math.sqrt(z.reduce((s, v) => s + v * v, 0) / z.length); // 1 if the error bars are right
        expect(typical).toBeGreaterThan(0.4);
        expect(typical).toBeLessThan(1.5);
      }
    }
  });

  it("comes down to one exponential when the counts are exactly that", () => {
    const t = trace("d", Float64Array.from({ length: 900 }, (_, i) => (i < 60 ? 3 : Math.round(9000 * Math.exp((60 - i) / 160)) + 3)), 0.1);
    for (const shape of SHAPES) expect(averagesOf(solved(input(t, { shape, only: true })).spreads[shape]!).byAmplitude / 16).toBeCloseTo(1, 2);
  });

  it("finds no spread where there is none", () => {
    const { t, prompt } = decay([1 / 20], 5);
    const r = solved(input(t, { prompt }));
    expect(r.enough).toBe(1);
    for (const shape of SHAPES) {
      const f = r.spreads[shape]!;
      expect(verdict(r, f)).toBe("none");
      expect(averagesOf(f).byAmplitude / 20).toBeCloseTo(1, 1);
      expect(said(input(t, { prompt, shape }))).toContain("no spread to measure");
    }
  });
});

describe("an instrument response that the fit starts after", () => {
  // two lifetimes of 6 and 24 ns, with 45% and 55% of the height, after pulses of 4 to 9 channels
  const after = (width: number, seed: number) => {
    const { mean, pulse } = glow([...Array<number>(9).fill(1 / 6), ...Array<number>(11).fill(1 / 24)], width);
    return input(trace("d", counts(mean, seed), STEP), { prompt: trace("p", pulse.map((v) => (v < 1 ? 0 : v)), STEP, "irf") });
  };

  it("still shows how many lifetimes there are, with their errors", () => {
    for (const width of [1.5, 3, 4]) {
      for (const seed of [1, 2, 3]) {
        const r = solved(after(width, seed));
        expect(r.enough).toBe(2);
        const f = r.fits[1]!;
        f.components.forEach((c, i) => {
          expect(Math.abs(c.tau - [6, 24][i])).toBeLessThan(4 * c.tauError);
          expect(c.tauError / c.tau).toBeLessThan(0.02);
        });
        expect(Math.abs(averagesOf(f).byAmplitude / 15.9 - 1)).toBeLessThan(0.02);
      }
    }
  });

  it("takes the end of a pulse that has no background for what it is", () => {
    for (const range of [undefined, [12, 195]] as const) {
      const c = solved({ ...after(9, 4), range: range && [...range] }).fits[1]!.components;
      expect(c.map((v) => Math.abs(v.tau / [6, 24][c.indexOf(v)] - 1) < 0.03)).toEqual([true, true]);
    }
  });
});

describe("telling a smooth spread from a few lifetimes", () => {
  it("says so when a smooth spread does as well as two lifetimes", () => {
    const { t, prompt } = decay(emitters("lognormal", 20, 0.7), 11);
    const r = solved(input(t, { prompt }));
    expect(r.enough).toBeGreaterThan(1);
    expect(["better", "same"]).toContain(verdict(r, r.spreads.lognormal!));
    const two = said(input(t, { prompt, exponentials: 2 }));
    expect(two).toMatch(/fits these counts (better|as well), with three numbers in place of four .*don't show two separate kinds of emitter/);
    expect(two).toMatch(/The lifetimes depend on the range that is fitted: [\d.]+ and [\d.]+ ns over all of it, but/);
    // the shape it was made with passes both tests
    expect(said(input(t, { prompt, shape: "lognormal" }))).not.toMatch(/depends on the range|clearly better|no spread/);
  });

  it("doesn't when the decay has two lifetimes", () => {
    const r = solved(input(DECAY, { prompt: PROMPT }));
    for (const shape of SHAPES) {
      expect(verdict(r, r.spreads[shape]!)).toBe("worse");
      expect(said(input(DECAY, { prompt: PROMPT, shape }))).toMatch(/Two exponentials fit these counts clearly better/);
    }
    expect(r.shape).toBeUndefined();
    expect(shown(r)).toBe(r.fits[1]);
  });

  it("counts the numbers that a model uses", () => {
    const y = PULSE.map((_, i) => Math.round(5000 * Math.exp(-i / 90)) + 5);
    const [one, two] = [1, 2].map((exponentials) => fitDecay(y, { step: 0.1, lo: 0, hi: 650, exponentials, background: "free", zero: 0 })) as DecayFit[];
    expect(criterion(two) - criterion(one)).toBeCloseTo(two.misfit - one.misfit + 2 * Math.log(651), 9);
  });
});

describe("the working for a spread of rates", () => {
  it("adds up for a reader who checks it", () => {
    for (const [shape, width] of [["lognormal", 0.6], ["gamma", 0.4], ["gamma", 0.8]] as const) {
      const { t, prompt } = decay(emitters(shape, 20, width), 9);
      for (const show of SHAPES) {
        for (const p of [prompt, undefined]) {
          const o = input(t, { prompt: p, shape: show, only: true, phi: 0.62 });
          const v = wrongSums(plainReport("t", lifetimeReport(o, solved(o))));
          expect(v.wrong).toEqual([]);
          expect(v.checked).toBeGreaterThanOrEqual(5);
        }
      }
    }
  });

  it("never writes a number that isn't one", () => {
    const odd = [() => 5, (i: number) => i, (i: number) => 500 - i, (i: number) => (i === 200 ? 9000 : 0), (i: number) => (i === 200 ? 9000 : 3), (i: number) => (i < 200 ? 0 : 1), (i: number) => -i, (i: number) => (i % 7 ? 0 : 60), (i: number) => (i < 200 ? 0 : 9000 / (1 + i - 200)), (i: number) => (i < 200 ? 3 : 9000 - 1000 * Math.log(i - 199))];
    let written = 0;
    for (const f of odd) {
      const strange = trace("odd", Float64Array.from({ length: 500 }, (_, i) => f(i)), 0.1);
      for (const prompt of [undefined, trace("p", PULSE.slice(0, 500), 0.1, "irf"), strange]) {
        const r = lifetime(input(strange, { prompt }));
        if (typeof r === "string") continue;
        for (const shape of SHAPES) {
          if (!r.spreads[shape]) continue;
          const o = input(strange, { prompt, shape, phi: 0.5 });
          expect(plainReport("t", lifetimeReport(o, { ...r, shape }))).not.toMatch(/NaN|Infinity|undefined/);
          written++;
        }
      }
    }
    expect(written).toBeGreaterThan(20);
  });
});
