import { describe, expect, test } from "vitest";
import { ofSample, sampleIn } from "../src/core/samples";

describe("which spectra are of one sample", () => {
  test("by names that say what was measured in many ways", () => {
    for (const [a, b] of [
      ["Dots emission", "Dots absorption"],
      ["AIS Ag0.10 a em", "AIS Ag0.10 a abs"],
      ["S3_PL_ex480nm", "S3 UV-Vis"],
      ["qd2 fluorescence spectrum, excited at 480 nm", "QD2_absorbance"],
      ["Sample, dilute: emission (simulated)", "Sample, dilute: absorption (simulated)"],
      ["em4", "abs4"],
      ["Emission of dots, 6 h", "dots 6h uvvis"],
      ["Emission", "Absorption"],
    ]) expect([a, sampleIn(a)]).toEqual([a, sampleIn(b)]);
  });

  test("other samples stay apart", () => {
    for (const [a, b] of [
      ["S1 em", "S2 abs"],
      ["S1 6 h em", "S16 h abs"],
      ["AIS 0.1 em", "AIS 0.10 abs"],
      ["Dots 520 nm em", "Dots 560 nm abs"],
      ["2 h em", "24 h abs"],
      ["Emission", "Dots absorption"],
    ]) expect(sampleIn(a)).not.toBe(sampleIn(b));
  });

  test("the very same name comes first, and two that fit are both given", () => {
    const list = ["S1", "S1 abs", "S2 abs", "S2 UV"].map((name) => ({ name }));
    expect(ofSample("S1", list)).toEqual([{ name: "S1" }]);
    expect(ofSample("S2 em", list)).toEqual([{ name: "S2 abs" }, { name: "S2 UV" }]);
    expect(ofSample("S3 em", list)).toEqual([]);
  });
});
