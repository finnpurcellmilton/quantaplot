import { describe, expect, it } from "vitest";
import { lifetimeReport } from "../src/core/lifetime";
import { SHAPES } from "../src/core/spread";
import { plainReport } from "../src/core/working";
import { counts, input, solved, trace } from "./photons";
import { wrongSums } from "./sums";
import { emitters, glow, STEP } from "./emitters";

const decay = (rates: number[], seed: number, width?: number) => {
  const { mean, pulse } = glow(rates, width);
  return { t: trace("d", counts(mean, seed), STEP), prompt: trace("p", pulse, STEP, "irf") };
};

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
});
