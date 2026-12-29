import { describe, expect, it } from "vitest";
import { bandAt, lineOf } from "../src/ui/panel";

/* Results in the text for Word are measured again from what was chosen. That every tool keeps to this is tried on the page: lane "kept" of scripts/smoke.mjs. */

describe("a measurement that is made again", () => {
  const near = (at: number | undefined, reach = 5) => bandAt([{ x: 450 }, { x: 460 }, { x: 520 }], at, (q) => q.x, reach)?.x;

  it("finds the band that was chosen, a little beside where it was", () => {
    expect([near(450), near(454), near(456), near(523)]).toEqual([450, 450, 460, 520]);
  });

  it("takes no other band where it is gone, and none where none was chosen", () => {
    expect([near(490), near(undefined)]).toEqual([undefined, undefined]);
    expect([near(450, 0), near(450.1, 0)]).toEqual([450, undefined]);
  });

  it("is made anew for other readings, and not for the same ones", () => {
    const y = Float64Array.of(1, 2, 3);
    const line = (t: object) => lineOf(["peaks", { at: 450 }, [t]]);
    expect(line({ id: 1, y })).toBe(line({ id: 1, y }));
    // the same numbers in another list are another preparation, which is only known by looking at them
    for (const other of [{ id: 1, y: y.slice() }, { id: 1, y, name: "Dots" }, { id: 2, y }]) expect(line(other)).not.toBe(line({ id: 1, y }));
  });
});
