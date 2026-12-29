import { describe, expect, it } from "vitest";
import { isGrey, placesFor, type Placed } from "../src/core/palette";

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
