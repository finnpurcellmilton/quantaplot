import { describe, expect, it } from "vitest";
import { averagesOf } from "../src/core/decay";
import { lifetimeReport, verdict, type LifetimeInput } from "../src/core/lifetime";
import { after, gammaOf, SHAPES, spreadAverages, spreadCurve, type Shape } from "../src/core/spread";
import { counts, input, solved, trace } from "./photons";
import { factorial } from "./sums";
import { emitters, glow, STEP } from "./emitters";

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
