import { describe, expect, it } from "vitest";
import { CURVES, placesIn } from "../src/core/dots";
import { type FigureOptions, renderFigure, type Series } from "../src/core/figure";
import { type FirstBand, bandNotes, bandsAt, ENDS, firstBand, suitsBands } from "../src/core/firstband";
import { toUnit, usable, valueAt } from "../src/core/process";
import type { Kind, Spectrum } from "../src/core/types";
import { HC_EV_NM } from "../src/core/units";
import { mainFeature, peakReport, peakRows, position } from "../src/core/working";

/* Absorption spectra that are 1 at their first bands. All spectra here are made up. */

const normal = (seed: number) => {
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
};
const bell = (v: number, at: number, sigma: number) => Math.exp(-((v - at) ** 2) / (2 * sigma ** 2));
const rise = (v: number, at: number, width: number) => width * Math.log(1 + Math.exp((v - at) / width));
const recorded = (f: (nm: number) => number, kind: Kind = "absorption", [from, to] = [300, 800], noise = 0.0006, seed = 5, name = "s"): Spectrum => {
  const n = normal(seed);
  const x = Float64Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return { name, source: name, kind, x, y: x.map((nm) => f(nm) + noise * n()), xUnit: "nm", yUnit: "", warnings: [] };
};
/** Dots with a first band at `at` nm, a second one, and the rise towards the blue. */
const dots = (at: number, width = 0.05, high = 0.15) => (nm: number) => {
  const [e, first] = [HC_EV_NM / nm, HC_EV_NM / at];
  return high * (bell(e, first, width) + 0.8 * bell(e, first + 0.27, 1.5 * width) + 2.2 * rise(e, first + 0.32, 0.12));
};
const glow = (at: number, sigma = 14) => recorded((nm) => 48000 * bell(nm, at, sigma), "emission", [at - 90, at + 150], 60, 3, "light");
const scattered = (share: number) => (nm: number) => share * (600 / nm) ** 4;
const bands = (...b: [at: number, sigma: number, high: number][]) => (nm: number) => b.reduce((sum, [at, sigma, high]) => sum + high * bell(nm, at, sigma), 0);
/** Dots of many sizes: the first band at 539 nm is only a shoulder. */
const broad = (nm: number) => 0.1 * bell(HC_EV_NM / nm, 2.3, 0.075) + 1.2 * rise(HC_EV_NM / nm, 2.25, 0.12);
/** A solid: an edge, and what it scatters below that. */
const powder = (nm: number) => 0.05 + 0.8 * Math.sqrt(Math.max(0, HC_EV_NM / nm - 2.42));
const seeds = [5, 42, 79, 116, 153];

describe("the first band of an absorption spectrum", () => {
  it("is the one that Peaks and the size of dots name, with the height that Peaks gives", () => {
    const cdse = CURVES.find((c) => c.material === "CdSe" && c.reads === "peak")!;
    for (const at of [500, 545, 590, 615]) for (const s of [recorded(dots(at)), { ...recorded(dots(at)), ...toUnit(recorded(dots(at)), "eV"), xUnit: "eV" as const }]) {
      const [band, main] = [firstBand(s)!, mainFeature(s, peakRows(s, false))!];
      expect([band.at, band.height, band.shoulder]).toEqual([main.own.x, main.height, false]);
      expect(Math.abs(band.at - at)).toBeLessThan(1);
      expect(band.ev).toBeCloseTo(HC_EV_NM / band.at, 2);
      expect(peakReport(s, main.feature, false)!.results[0].value).toContain(position(band.at, "nm"));
      const place = placesIn(s, cdse)[0];
      expect(place.nm).toBeCloseTo(band.at, 1);
      expect(place.a).toBeCloseTo(band.height, 12);
    }
    // the same answer again costs nothing, as a figure asks each time it is drawn
    const s = recorded(dots(545));
    expect(firstBand(s)).toBe(firstBand({ ...s, name: "another name" }));
  });

  it("can be a shoulder, whose height is that of the curve there", () => {
    for (const seed of seeds) {
      const s = recorded(broad, "absorption", undefined, 0.0003, seed);
      const band = firstBand(s)!;
      expect(band.shoulder).toBe(true);
      expect(Math.abs(band.at - 539)).toBeLessThan(2);
      expect(band.height).toBe(valueAt(toUnit(usable(s).trace, "nm"), band.at));
    }
  });

  it("isn't there for solids, blanks and anything else but absorption", () => {
    for (const seed of seeds) {
      expect(firstBand(recorded(powder, "absorption", undefined, 0.0006, seed))).toBeUndefined();
      expect(firstBand(recorded((nm) => 0.8 * Math.max(0, HC_EV_NM / nm - 3.2) ** 2, "absorption", [250, 700], 0.0006, seed))).toBeUndefined();
      expect(firstBand(recorded(() => 0.003, "absorption", undefined, 0.0006, seed))).toBeUndefined();
    }
    for (const kind of ["emission", "excitation", "cd", "transmittance"] as Kind[]) expect(firstBand(recorded(dots(545), kind))).toBeUndefined();
  });

  it("is found with readings of 10 where no light came through, and says what is left beyond it", () => {
    const dark = recorded((nm) => (nm < 280 ? 10 : dots(548)(nm)), "absorption", [200, 800]);
    expect(firstBand(dark)!.at).toBeCloseTo(548, 0);
    expect(Math.abs(firstBand(dark)!.rest!.share)).toBeLessThan(0.02);
    // light that a sample scatters, and a zero that is too low, are in the height
    const [murky, low] = [recorded((nm) => dots(548)(nm) + scattered(0.09)(nm)), recorded((nm) => dots(548)(nm) - 0.02)].map((s) => firstBand(s)!);
    expect(murky.rest!.nm).toBe(800);
    expect(murky.rest!.share).toBeCloseTo(scattered(0.09)(800) / murky.height, 1);
    expect(low.rest!.share).toBeCloseTo(-0.02 / low.height, 1);
    // a trace that ends beside its band doesn't show it
    expect(firstBand(recorded(dots(548), "absorption", [350, 585]))!.rest).toBeUndefined();
  });
});

describe("scaling to first bands without being asked", () => {
  const suits = (...all: Spectrum[]) => suitsBands(all);
  const dye = recorded(bands([530, 13, 0.5], [498, 20, 0.2], [348, 16, 0.03]), "absorption", [320, 700]);
  it("is for absorption with a clear band beside its emission", () => {
    expect(suits(recorded(dots(548)), glow(562))).toBe(true);
    expect(suits(...[500, 545, 590].flatMap((v) => [recorded(dots(v)), glow(v + 13)]))).toBe(true);
    expect(suits(recorded((nm) => dots(548)(nm) + bands([215, 12, 0.7])(nm), "absorption", [200, 800]), glow(562))).toBe(true);
    expect(suits(recorded((nm) => dots(548, 0.06)(nm) + scattered(0.09)(nm)), glow(562))).toBe(true);
    // also with a dye among them, whose first band is its highest
    expect(suits(recorded(dots(548)), glow(562), dye, glow(556))).toBe(true);
    expect(suits(recorded(broad, "absorption", undefined, 0.0003), glow(575, 25))).toBe(true);
    // one of them without a clear band
    expect(suits(recorded(dots(548)), recorded(powder), glow(562))).toBe(true);
  });

  it("isn't where it would hide a band, where the first band isn't sure, or where it changes nothing", () => {
    expect(firstBand(dye)!.at).toBeCloseTo(530, -1);
    expect(suits(dye, glow(556))).toBe(false);
    // the strongest band of a porphyrin would leave the figure, and so would that of a ruthenium complex
    expect(suits(recorded(bands([418, 7, 1], [515, 10, 0.045], [550, 10, 0.02], [590, 9, 0.013], [647, 8, 0.011])), glow(652, 9))).toBe(false);
    expect(suits(recorded(bands([452, 24, 0.15], [420, 20, 0.08], [286, 7, 0.9], [244, 12, 0.3]), "absorption", [220, 700]), glow(610, 32))).toBe(false);
    // a core in a thick shell, whose first band is next to nothing
    expect(suits(recorded((nm) => 0.02 * bell(HC_EV_NM / nm, 2, 0.035) + 0.55 * rise(HC_EV_NM / nm, 2.43, 0.05), "absorption", undefined, 0.0002), glow(632, 13))).toBe(false);
    // a shoulder on the side of a top, which isn't always found
    const flank = recorded((nm) => 0.1 * (bell(HC_EV_NM / nm, 2.34, 0.1) + 1.1 * bell(HC_EV_NM / nm, 2.54, 0.1) + 1.6 * rise(HC_EV_NM / nm, 2.64, 0.12)), "absorption", undefined, 0.0003);
    expect([firstBand(flank)!.shoulder, suits(flank, glow(560, 25))]).toEqual([true, false]);
    // waves of interference in a film, far below its emission
    expect(suits(recorded((nm) => 0.9 * Math.sqrt(Math.max(0, HC_EV_NM / nm - 1.6)) + 0.05 + 0.02 * Math.cos((2 * Math.PI * 2 * 2.3 * 450) / nm), "absorption", [400, 1200]), glow(772, 18))).toBe(false);
    expect(suits(recorded(powder), glow(516, 10))).toBe(false);
    expect(suits(recorded(dots(548)))).toBe(false);
    expect(suits(recorded(dots(548)), glow(562), recorded(dots(548), "excitation"))).toBe(false);
  });
});

describe("the figure of spectra that go by their first bands", () => {
  const options: FigureOptions = { widthCm: 8, heightCm: 6, fontPt: 8, linePt: 1, xLabel: "", yLabel: "", xUnit: "nm", xReverse: false, yLog: false, legend: "none", strip: false, background: true };
  const s = recorded(dots(548), "absorption", undefined, 0);
  const high = firstBand(s)!.height;
  const drawn = (more: Partial<Series> = {}, o: Partial<FigureOptions> = {}) => renderFigure([{ label: "a", color: "#257de0", dash: "", x: s.x, y: s.y.map((v) => v / high), upTo: ENDS, ...more }], { ...options, ...o });

  it("ends a little above them, and what rises higher runs out of the frame", () => {
    const { svg, geometry: g } = drawn();
    expect(g.yRange).toEqual([0, expect.closeTo(1.06 * ENDS, 9)]);
    const heights = [.../<path d="([^"]+)"[^>]*stroke="#257de0"/.exec(svg)![1].matchAll(/[ML][-\d.]+ ([-\d.]+)/g)].map((m) => Number(m[1]));
    expect(Math.min(...heights)).toBeLessThan(g.top - 10);
    expect(drawn({ upTo: undefined }).geometry.yRange[1]).toBeGreaterThan(3);
    // nothing is cut where nothing is higher, or where somebody set the axis
    expect(drawn({}, { xRange: [530, 700] }).geometry.yRange[1]).toBeCloseTo(1.06, 1);
    expect(drawn({}, { yRange: [0, 4] }).geometry.yRange).toEqual([0, 4]);
    // a logarithmic axis has space for all of it
    expect(drawn({}, { yLog: true }).geometry.yRange).toEqual(drawn({ upTo: undefined }, { yLog: true }).geometry.yRange);
  });

  it("isn't stretched for the name of a band that ran out of it", () => {
    const g = drawn({}, { labels: [{ x: 548, y: 1, text: "548 nm", of: 0 }, { x: 330, y: 3.4, text: "330 nm", of: 0 }] }).geometry;
    expect(g.yRange).toEqual(drawn().geometry.yRange);
    expect([g.labels!.length, g.beyond]).toEqual([1, ["330 nm"]]);
  });
});

describe("what is said of it", () => {
  const band = (at: number, more: Partial<FirstBand> = {}): FirstBand => ({ at, ev: HC_EV_NM / at, height: 0.2, shoulder: false, ...more });
  const abs = (name: string) => ({ name, kind: "absorption" as Kind });

  it("gives the places as Peaks writes them", () => {
    expect(bandsAt([band(547.93)], "nm")).toBe("547.9 nm");
    expect(bandsAt([band(547.93)], "eV")).toBe("2.263 eV");
    expect(bandsAt([band(544, { shoulder: true })], "nm")).toBe("544.0 nm, a shoulder");
    expect(bandsAt([band(520.1), band(544, { shoulder: true }), band(566.2)], "nm")).toBe("520.1, 544.0 and 566.2 nm, where 544.0 nm is a shoulder");
    expect(bandsAt([612, 480.2, 520, 530, 540, 550, 560, 570, 620.5].map((v) => band(v)), "nm")).toBe("480.2 to 620.5 nm");
  });

  it("names the spectra without a clear band", () => {
    expect(bandNotes([abs("A"), { name: "A", kind: "emission" }], [band(548), undefined])).toEqual([]);
    expect(bandNotes([abs("A"), abs("CdS powder")], [band(548), undefined])).toEqual(["\u201cCdS powder\u201d has no clear first band, so it goes by its highest reading."]);
    expect(bandNotes([abs("A"), abs("B")], [undefined, undefined])).toEqual(["\u201cA\u201d and \u201cB\u201d have no clear first band, so they go by their highest readings."]);
    const many = Array.from({ length: 9 }, (_, i) => abs(`${i}`));
    expect(bandNotes(many, [])).toEqual(["9 absorption spectra have no clear first band, so they go by their highest readings."]);
  });

  it("says where scattered light or a baseline is part of the height", () => {
    const rest = (share: number) => band(548, { rest: { share, nm: 800 } });
    expect(bandNotes([abs("A")], [rest(0.04)])).toEqual([]);
    expect(bandNotes([abs("Murky")], [rest(0.17)])).toEqual(["\u201cMurky\u201d is still at 17% of its first band at 800 nm. That is scattered light or an offset of the baseline, and it counts in the height that was divided by. Subtract it under \u201cPrepare the data\u201d, with \u201cSubtract a baseline\u201d."]);
    const [low] = bandNotes([abs("Low")], [rest(-0.25)]);
    expect(low).toMatch(/^\u201cLow\u201d is at \u221225% of its first band at 800 nm\. No sample absorbs less than nothing, so the baseline is too low there/);
    expect(bandNotes([abs("A"), abs("B"), abs("C"), abs("D")], [0.1, 0.2, 0.3, 0.4].map(rest))[0]).toMatch(/^4 absorption spectra are still well above zero beyond their first bands\. That is scattered light/);
  });
});
