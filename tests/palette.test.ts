import { describe, expect, it } from "vitest";
import { dashFor, DISTINCT, isGrey, oldColours, ordered, placesFor, remembered, slot, tidyKey, type Placed } from "../src/core/palette";

const absorption = (...names: string[]): Placed[] => names.map((name) => ({ name, group: "photon", kind: "absorption" }));
const emission = (...names: string[]): Placed[] => names.map((name) => ({ name, group: "photon", kind: "emission" }));
const decays = (...names: string[]): Placed[] => names.map((name) => ({ name, group: "ns", kind: "decay" }));
/** The same traces, once they have their places. */
const placed = (here: Placed[], elsewhere: Placed[] = [], byName = true): Placed[] => placesFor(here, elsewhere, byName).map((slot, i) => ({ ...here[i], slot }));
const slots = (list: Placed[]) => list.map((t) => t.slot);

describe("the colours of samples", () => {
  it("are the same for the absorption and the emission of each", () => {
    expect(placesFor([...absorption("2 min", "8 min", "30 min"), ...emission("8 min", "2 min", "30 min")], [], true)).toEqual([0, 1, 2, 1, 0, 2]);
    // and when the emission is opened later
    const first = placed(absorption("2 min", "8 min"));
    expect(slots(placed([...first, ...emission("8 min", "1 h")]))).toEqual([0, 1, 1, 2]);
  });

  it("are the same in every panel, whatever the order there", () => {
    const a = placed([...absorption("2 min", "8 min", "30 min"), ...emission("2 min", "8 min", "30 min")]);
    // "4 min" is new, and gets a colour that no sample of the figure has
    expect(placesFor(decays("4 min", "30 min", "2 min"), a, true)).toEqual([3, 2, 0]);
  });

  it("tell the traces of one sample apart when it is alone on its plot", () => {
    const alone = placed([...absorption("dots"), ...emission("dots")]);
    expect(slots(alone)).toEqual([0, 1]);
    // until another one joins it
    expect(slots(placed([...alone, ...absorption("dye"), ...emission("dye")]))).toEqual([0, 0, 1, 1]);
    expect(placesFor(decays("dots"), alone, true)).toEqual([0]);
  });

  it("tell two traces of one name and one kind apart", () => {
    expect(placesFor([...absorption("dots", "dots", "dye"), ...emission("dots", "dots")], [], true)).toEqual([0, 1, 2, 0, 1]);
    expect(placesFor(absorption("", ""), [], true)).toEqual([0, 1]);
  });

  it("begin again in another tab once all eight are taken", () => {
    const many = placed(absorption(..."abcdefgh"));
    expect(slots(many)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(placesFor([{ name: "ligand", group: "infrared", kind: "transmittance" }, { name: "c", group: "infrared", kind: "transmittance" }], many, true)).toEqual([0, 2]);
    expect(slots(placed([...many, ...absorption("i")]))[8]).toBe(8);
  });

  it("stay as they were given in work from before, where each trace had one of its own", () => {
    const old = placed([...absorption("2 min", "8 min"), ...emission("2 min", "8 min")], [], false);
    expect(slots(old)).toEqual([0, 1, 2, 3]);
    expect(placesFor(decays("8 min", "2 min"), old, false)).toEqual([0, 1]);
    // nothing is new, so nothing changes, and a new trace leaves the others as they are
    expect(placesFor(old, [], true)).toEqual([0, 1, 2, 3]);
    expect(slots(placed([...old, ...emission("1 h")]))).toEqual([0, 1, 2, 3, 4]);
  });

  it("aren't spent on responses and baselines", () => {
    for (const [name, kind] of [["IRF", "irf"], ["Baseline 100%T", "transmittance"], ["dots (baseline)", "absorption"]]) expect(isGrey({ name, kind })).toBe(true);
    for (const name of ["Baseline-corrected dots", "baseline subtracted", "dots, baseline corrected", "8 min"]) expect(isGrey({ name, kind: "absorption" })).toBe(false);
  });
});

type Row = [number, number, number];
const times = (m: Row[], v: number[]) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const linear = (color: string) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));

/** What is left of a colour for an eye that lacks one kind of cone: Machado, Oliveira and Fernandes, 2009. */
const EYES: Record<string, Row[]> = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  redBlind: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  greenBlind: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  blueBlind: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
/** Oklab, by Ottosson, 2020: distances in it are about as large as they look. One hundredth is hardly seen. */
function oklab(rgb: number[]): number[] {
  const cones = times([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]], rgb.map((v) => Math.min(Math.max(v, 0), 1)));
  return times([[0.2104542553, 0.793617785, -0.0040720468], [1.9779984951, -2.428592205, 0.4505937099], [0.0259040371, 0.7827717662, -0.808675766]], cones.map(Math.cbrt));
}
/** How far apart the two of them are that are the most alike, in hundredths. */
function closest(colors: readonly string[], eye: string): number {
  const seen = colors.map((c) => oklab(times(EYES[eye], linear(c))));
  return 100 * Math.min(...seen.flatMap((a, i) => seen.slice(0, i).map((b) => Math.hypot(...a.map((v, k) => v - b[k])))));
}

describe("dashes", () => {
  it("are for a colour that is on the plot already", () => {
    const nine = Array.from({ length: 9 }, (_, i) => i);
    expect(nine.map((i) => dashFor(i, nine))).toEqual(["", "", "", "", "", "", "", "", "4 2"]);
    // the first eight are in another panel, or have colours that were chosen by hand
    expect(dashFor(8, [undefined, 3, 8])).toBe("");
    expect([0, 8, 16].map((i) => dashFor(i, [0, 8, 16]))).toEqual(["", "4 2", "1.2 1.6"]);
    expect([8, 16].map((i) => dashFor(i, [8, 16]))).toEqual(["", "4 2"]);
    // the absorption and the emission of a sample have one place
    expect(dashFor(8, [8, 8])).toBe("");
  });

  it("stay where they were in work from before", () => {
    oldColours(true);
    expect([7, 8, 16].map((i) => dashFor(i, [i]))).toEqual(["", "4 2", "1.2 1.6"]);
    oldColours(false);
  });
});

describe("a look that is used again", () => {
  const look = [
    { name: "2 h", kind: "absorption", slot: 0, style: { width: 2 } },
    { name: "4 h", kind: "absorption", slot: 1, color: "#aa3377" },
    { name: "2 h", kind: "emission", slot: 0, style: { line: "dashed" as const } },
  ];
  const has = (...traces: [string, string][]) => remembered(traces.map(([name, kind]) => ({ name, kind, style: { hollow: true } })), look);

  it("goes by the names, and not by the order", () => {
    expect(has(["4 h", "absorption"], ["2 h", "emission"], ["2 h", "absorption"])).toEqual([look[1], look[2], look[0]]);
  });

  it("gives other measurements of a sample its colour alone, and nothing to samples that it doesn't know", () => {
    expect(has(["4 h", "decay"], ["8 h", "absorption"])).toEqual([{ ...look[1], style: { hollow: true } }, undefined]);
    // a second spectrum of the same kind has to differ from the first
    expect(has(["4 h", "absorption"], ["4 h", "absorption"])).toEqual([look[1], undefined]);
    expect(remembered([{ name: "2 h", kind: "absorption" }], [{ color: "#aa3377" }])).toEqual([undefined]);
  });
});

describe("the key", () => {
  const drawn = () => [
    { label: "2 min", color: "#257de0" },
    { label: "8 min", color: "#f45600" },
    { label: " ", color: "#006146" },
    { label: "2 min", color: "#257de0" },
    { label: "8 min", color: "#701a62" },
  ];
  const named = (list: { label: string; unnamed?: boolean }[]) => list.flatMap((s, i) => (s.unnamed ? [] : [i]));

  it("names a sample once, and no trace without a name", () => {
    const list = drawn();
    tidyKey(list, true);
    expect(named(list)).toEqual([0, 1, 4]); // the last one has another colour, so it needs its name
  });

  it("names each trace where samples have no colour of their own", () => {
    const list = drawn();
    tidyKey(list, false);
    expect(named(list)).toEqual([0, 1, 3, 4]);
  });

  it("counts only what is in it", () => {
    // the spectra within a scan have no name in the key, and take none from a sample
    const list = [{ label: "2 min", color: "#257de0", unnamed: true }, ...drawn()];
    tidyKey(list, true);
    expect(named(list)).toEqual([1, 2, 5]);
  });
});

describe("the eight colours", () => {
  it("are all seen as thin lines on white", () => {
    // the American Chemical Society asks for a contrast of 3 for lines, as WCAG 1.4.11 does
    for (const c of DISTINCT) {
      const [r, g, b] = linear(c);
      expect(1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05), c).toBeGreaterThan(3);
    }
  });

  it("can be told apart, also by colour-blind people", () => {
    expect(new Set(DISTINCT).size).toBe(8);
    expect(closest(DISTINCT, "normal")).toBeGreaterThan(13);
    expect(closest(DISTINCT, "redBlind")).toBeGreaterThan(10);
    expect(closest(DISTINCT, "greenBlind")).toBeGreaterThan(7);
    expect(closest(DISTINCT, "blueBlind")).toBeGreaterThan(5);
    // most figures have four traces or fewer
    const four = DISTINCT.slice(0, 4);
    expect(closest(four, "normal")).toBeGreaterThan(20);
    for (const eye of ["redBlind", "greenBlind", "blueBlind"]) expect(closest(four, eye), eye).toBeGreaterThan(7.9);
  });

  it("stay as they were in work from before", () => {
    oldColours(true);
    expect(Array.from({ length: 9 }, (_, i) => slot(i).color)).toEqual(["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647", "#257de0"]);
    expect(closest(DISTINCT, "redBlind")).toBeLessThan(4);
    expect([0, 1, 2, 3].map((i) => ordered(i, 4))).toEqual(["#84b9f3", "#338ced", "#1b64be", "#0e3d7e"]);
    expect([ordered(6, 7, "viridis"), ordered(6, 7, "grey"), ordered(0, 1)]).toEqual(["#5ec962", "#a6a6a6", "#257de0"]);
    oldColours(false);
    expect(slot(1).color).toBe("#f45600");
    expect(slot(8)).toEqual({ color: slot(0).color, dash: "4 2" });
  });
});
