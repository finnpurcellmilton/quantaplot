import { describe, expect, it } from "vitest";
import { averagesOf, criterion, fitDecay, type DecayFit } from "../src/core/decay";
import { lifetime, lifetimeReport, shown, verdict, type LifetimeInput } from "../src/core/lifetime";
import { SHAPES } from "../src/core/spread";
import { plainReport } from "../src/core/working";
import { counts, DECAY, input, PROMPT, PULSE, solved, trace } from "./photons";
import { wrongSums } from "./sums";
import { emitters, glow, STEP } from "./emitters";

const decay = (rates: number[], seed: number, width?: number) => {
  const { mean, pulse } = glow(rates, width);
  return { t: trace("d", counts(mean, seed), STEP), prompt: trace("p", pulse, STEP, "irf") };
};
const said = (o: LifetimeInput) => lifetimeReport(o, solved(o)).cautions.join(" ");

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
