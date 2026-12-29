import { describe, expect, test } from "vitest";
import type { Spectrum } from "../src/core/types";
import { HC_EV_NM } from "../src/core/units";
import { yieldReport, type Report, type YieldInput } from "../src/core/working";
import { STANDARDS } from "../src/core/yield";

/* Relative quantum yields of made-up solutions with a known one, 32%, where something is wrong with the spectra. */

const PHI = 0.32;
const range = (from: number, to: number) => Float64Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** A band that is even in energy, as photons per nm. */
const band = (at: number, wide: number) => (nm: number) => Math.exp(-4 * Math.LN2 * ((HC_EV_NM / nm - at) / wide) ** 2) / nm ** 2;
const dye = (nm: number) => band(2.23, 0.14)(nm) + 0.3 * band(2.08, 0.2)(nm);
/** The emission of a solution: the light that it absorbs, times its yield, spread over its band. */
function light(name: string, shape: (nm: number) => number, phi: number, a: number, n: number, x: Float64Array, background = 0): Spectrum {
  const all = range(300, 1500).reduce((s, v) => s + shape(v), 0);
  const top = Math.max(...range(300, 1500).map(shape));
  return { name, source: name, kind: "emission", xUnit: "nm", yUnit: "", x, y: x.map((v) => (3e8 * phi * (1 - 10 ** -a) * (shape(v) + background * top)) / all / n ** 2), warnings: [] };
}
const ask = (sample: Spectrum, more: Partial<YieldInput> = {}): Report =>
  yieldReport({ sample: [{ emission: sample, absorbance: 0.08 }], reference: [{ emission: light("dye", dye, 0.95, 0.05, 1.3614, range(490, 800)), absorbance: 0.05 }], excitation: 470, background: false, n: 1.333, nRef: 1.3614, phiRef: 0.95, standard: STANDARDS[0], ...more });
const dots = (at: number, wide: number, from: number, to: number, background = 0) => light("dots", band(at, wide), PHI, 0.08, 1.333, range(from, to), background);
const value = (r: Report, name = "Quantum yield") => r.results.find((v) => v.name === name)?.value;

describe("emission at the ends of the range", () => {
  test("nothing is said of a band that is whole, with the straight line or without", () => {
    for (const background of [false, true]) {
      const r = ask(dots(2.0, 0.3, 490, 850), { background });
      expect([value(r), r.cautions, r.results.length]).toEqual(["32%", [], 1]);
    }
  });

  test("a band that is cut off is told with the straight line too, with what the line takes and the yield without it", () => {
    // to the red, to the blue as that of green dots, and with almost half of it missing
    for (const [s, at, plain] of [[dots(1.82, 0.35, 490, 750), "750 nm, where the range ends", "28%"], [dots(2.3, 0.4, 480, 850), "480 nm, where the range begins", "30%"], [dots(1.82, 0.35, 490, 700), "700 nm, where the range ends", "20%"]] as const) {
      const [off, on] = [ask(s), ask(s, { background: true })];
      expect(value(off)).toBe(plain);
      expect(off.cautions).toHaveLength(1);
      expect(off.cautions[0]).toContain(`of its height at ${at}. Emission beyond that isn\u2019t counted, which makes the yield too low.`);
      // the line would only make it worse
      expect(off.cautions[0]).not.toContain("line");
      expect(on.cautions.join(" ")).toMatch(/The straight line takes off (\d+%|all) of the area of dots, which is still at \d+% of its height at \d+ nm\. That is right only if the solvent alone gives as much light there\./);
      expect(value(on, "Without the straight line")).toBe(plain);
    }
    // by hand: 0.45 / 2 x 260 nm of the height, out of 0.875 x 1.064 x 131 nm
    expect(ask(dots(1.82, 0.35, 490, 750), { background: true }).cautions.join(" ")).toContain("takes off 49% of the area of dots, which is still at 45% of its height at 750 nm");
    // light that is missing from the dye makes the yield too high
    const short = { reference: [{ emission: light("dye", dye, 0.95, 0.05, 1.3614, range(490, 580)), absorbance: 0.05 }] };
    expect(ask(dots(2.0, 0.3, 490, 850), short).cautions.join(" ")).toMatch(/^dye is still at \d+% .*too high/);
  });

  test("light that is the same at both ends may be the solvent, and the line takes it off", () => {
    const s = dots(2.0, 0.3, 490, 850, 0.08);
    const [off, on] = [ask(s), ask(s, { background: true })];
    expect(Number.parseFloat(value(off)!)).toBeGreaterThan(38);
    expect(off.cautions.join(" ")).toMatch(/^dots is still at \d% of its height at both ends of the range\. If the solvent alone gives as much light, take off a scan of it under \u201cPrepare the data\u201d, or else the straight line between the ends\. If it is emission, widen the range\.$/);
    expect(value(on)).toBe("32%");
    // by hand: 0.08 x 360 nm, out of that and 1.064 x 93 nm. It is said although it is right, as only a scan of the solvent can tell
    expect(on.cautions.join(" ")).toContain("The straight line takes off 23% of the area of dots");
  });

  test("no yield is given where no light is left", () => {
    const r = ask(dots(1.82, 0.35, 490, 700), { background: true });
    expect(value(r)).toBe("\u2014");
    expect(r.cautions[0]).toBe("No light is left of dots, so there is no yield. The straight line took off more than there was.");
    expect(r.written.result).toBe("dots: no quantum yield was found, because no light was left after the background was taken off.");
    const s = dots(2.0, 0.3, 490, 850);
    expect(ask({ ...s, y: s.y.map((v) => v - 1e6) }).cautions[0]).toContain("More was taken off as a blank or background than there was.");
  });
});
