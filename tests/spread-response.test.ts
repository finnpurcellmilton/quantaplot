import { describe, expect, it } from "vitest";
import { averagesOf } from "../src/core/decay";
import { counts, input, solved, trace } from "./photons";
import { glow, STEP } from "./emitters";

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
