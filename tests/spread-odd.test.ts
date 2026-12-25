import { describe, expect, it } from "vitest";
import { lifetime, lifetimeReport } from "../src/core/lifetime";
import { SHAPES } from "../src/core/spread";
import { plainReport } from "../src/core/working";
import { input, PULSE, trace } from "./photons";

describe("odd decays, with a spread of rates", () => {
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
