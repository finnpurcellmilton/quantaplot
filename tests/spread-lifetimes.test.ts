import { describe, expect, it } from "vitest";
import { criterion, fitDecay, type DecayFit } from "../src/core/decay";
import { lifetimeReport, shown, verdict, type LifetimeInput } from "../src/core/lifetime";
import { SHAPES } from "../src/core/spread";
import { counts, DECAY, input, PROMPT, PULSE, solved, trace } from "./photons";
import { emitters, glow, STEP } from "./emitters";

const decay = (rates: number[], seed: number, width?: number) => {
  const { mean, pulse } = glow(rates, width);
  return { t: trace("d", counts(mean, seed), STEP), prompt: trace("p", pulse, STEP, "irf") };
};
const said = (o: LifetimeInput) => lifetimeReport(o, solved(o)).cautions.join(" ");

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
