import { describe, expect, it } from "vitest";
import { spotFrom } from "../src/core/diffraction";
import { autoLook, type Micrograph } from "../src/core/micrograph";
import { latticeReport, periodReport, pictureFrom } from "../src/core/microscopy";
import { plainReport } from "../src/core/working";
import { wrongSums } from "./sums";

/* The check that does the sums of the working again. Every tool in the browser goes through it (lane `kept` of scripts/smoke.mjs), so it has to read them in all the ways in which they are written. */

const RIGHT = [
  "Photon energy: E = hc/\u03bb = 1239.84 / 562.7 = 2.2034 eV.",
  "In wavenumbers: 0.0934 eV \u00d7 8065.5 cm^\u22121/eV = 753 cm^\u22121.",
  "At the band, A = \u2212log10(28.42/100) = 0.546, which is much.",
  "Wavelength: 10 000 / 2922 = 3.42 \u03bcm.",
  "Shares of the area: 6.186 / (6.186 + 18.79) = 0.248.",
  "s = (\u03a3d^2/(n \u2212 2))^(1/2) = (2696.74 / 3)^(1/2) = 29.98.",
  "So i_pc = |\u221216.2 \u2212 4.54| = 20.7 \u03bcA.",
  // the units turn this into nm
  "Diameter: d = k_BT/(3\u03c0\u03b7D) = 1.3806 \u00d7 10^\u221223 \u00d7 298.1/(3\u03c0 \u00d7 0.544 \u00d7 10^\u22123 \u00d7 2.21 \u00d7 10^\u221210) m = 3.64 nm.",
  "d = 1.38065 \u00d7 10^\u221223 J/K \u00d7 298.15 K / (3\u03c0 \u00d7 0.89 mPa\u00b7s \u00d7 5.5599 \u00d7 10^\u221212 m^2/s) = 88.3 nm. It is the size of a ball.",
  "q = (4\u03c0n/\u03bb) sin(\u03b8/2) = (4\u03c0 \u00d7 1.33 / 633 nm) \u00d7 sin(86.5\u00b0) = 2.6354 \u00d7 10^7 m^\u22121.",
  "Mean diameter: 4V/A = 4 \u00d7 1.026 cm^3/g / 499.4 m^2/g = 8.22 nm.",
  // and here the 1000 does
  "The slope is the area outside of them: 301.44 cm^3/(g nm) \u00d7 0.001547 \u00d7 1000 = 466.3 m^2/g.",
  "L = K\u03bb/(\u03b2 cos \u03b8) = 0.9 \u00d7 0.15406/(0.0459 \u00d7 cos 12.65\u00b0) = 3.1 nm.",
  "Its size is K/\u03b2 = 0.9/0.0302 \u00c5 = 2.98 nm.",
  "Factor 7.91 \u00d7 0.9896 \u00d7 1.033^0.75 = 8.02.",
  "The half-life is ln 2 / k = ln 2 / 0.0231 = 30.0 s.",
  "At 5 ns it is still at e^(\u22125 / 20) = 0.779.",
];

describe("the check of written sums", () => {
  it.each(RIGHT)("does this one: %s", (text) => {
    expect(wrongSums(text)).toEqual({ checked: 1, wrong: [] });
    for (const by of [0.9, 1.1]) {
      // the last number after an equals sign, with as many figures as before
      const off = text.replace(/(.*= \u2212?)(\d+(?:\.(\d+))?)/, (_, before: string, v: string, decimals = "") => before + (Number(v) * by).toFixed(decimals.length));
      expect(wrongSums(off).wrong, off).toHaveLength(1);
      expect(wrongSums(off, true).wrong, off).toHaveLength(1);
    }
  });

  it("leaves formulas with letters alone, and numbers that aren't worked out", () => {
    for (const text of [
      "Area = 1.042 \u00d7 h \u00d7 w \u00d7 (1 + 0.5) = 27300.",
      "The equation puts it at 1/(C^(1/2) + 1) = 0.0862.",
      "\u0394\u2032 = \u0394 \u2212 \u03b4/3 \u2212 2/2 = 49.22 ms.",
      "x_0 = 2.2010 \u00b1 0.0018 eV, w = 130 \u00b1 4 meV, h = 0.2323",
      "It is highest at p/p_0 = 0.233, and 40 nm = 0.1577 eV.",
    ])
      expect(wrongSums(text), text).toEqual({ checked: 0, wrong: [] });
  });

  it("finds them in the answers about pictures too, which the lane doesn't open", () => {
    const m: Micrograph = { name: "p", source: "", unit: "nm", recorded: {}, warnings: [], data: new Uint8Array(100), width: 10, height: 10, pixel: 0.0213 };
    const p = { ...pictureFrom(m, 1, autoLook(m)), profile: { a: [0, 0] as [number, number], b: [9, 0] as [number, number], wide: 3 } };
    const period = periodReport(p, { d: 14.73, se: 0.02, fringes: 12, clear: 0.9 });
    const spacing = latticeReport(p, { spots: [spotFrom({ kx: 1 / 0.3512, ky: 0 })] })!;
    for (const r of [period, spacing]) expect(wrongSums(plainReport("", r), true)).toEqual({ checked: 1, wrong: [] });
  });

  it("allows for numbers that were rounded only where it is told to", () => {
    const text = "Plate number: N = 5.54 \u00d7 (2.873 / 0.0918)^2 = 5432.";
    expect(wrongSums(text).wrong).toEqual(["5.54 \u00d7 (2.873 / 0.0918)^2 = 5432 (it is 5426.198216735254)"]);
    expect(wrongSums(text, true).wrong).toEqual([]);
    expect(wrongSums(text.replace("5432", "5450"), true).wrong).toHaveLength(1);
  });
});
