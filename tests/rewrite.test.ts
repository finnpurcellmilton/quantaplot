import { describe, expect, it } from "vitest";
import { rewritten, type Stretch } from "../src/core/rewrite";

/** Sentences as the program wrote them, `*` in front of those that were changed by hand, `+` in front of text of the user. */
const stands = (...paragraphs: string[][]): (Stretch & { text: string })[][] =>
  paragraphs.map((p) => p.map((s) => ({ text: s, ...(s[0] === "+" ? {} : { from: s.replace(/^\*/, ""), own: s[0] === "*" }) })));
const after = (was: ReturnType<typeof stands>, now: string[][], known = was.flat().flatMap((s) => s.from ?? [])) =>
  rewritten(was, now, new Set(known)).map((p) => p.map((q) => ("comes" in q ? `new ${q.comes}` : `${q.stays.text}${q.old ? " (old)" : ""}`)));

describe("a text of which some was changed by hand", () => {
  it("keeps what was changed, and brings what is new to its place", () => {
    const was = stands(["*recorded on [instrument]", "in water"], ["drawn"]);
    expect(after(was, [["recorded on [instrument]", "in water"], ["smoothed", "peaks", "drawn"]])).toEqual([["*recorded on [instrument]", "in water"], ["new smoothed", "new peaks", "drawn"]]);
  });

  it("follows the data where nothing was changed", () => {
    expect(after(stands(["*A: 612 nm"], ["B: 48%"], ["C: 3 nm"]), [["A: 612 nm"], ["B: 25%"], ["C: 3 nm"]])).toEqual([["*A: 612 nm"], ["new B: 25%"], ["C: 3 nm"]]);
  });

  it("marks what was changed by hand and doesn't hold any more, and says the new one too", () => {
    expect(after(stands(["*A: 48%"], ["B"]), [["A: 25%"], ["B"]])).toEqual([["new A: 25%"], ["*A: 48% (old)"], ["B"]]);
    expect(after(stands(["*A: 48%"], ["B"]), [["B"]])).toEqual([["*A: 48% (old)"], ["B"]]);
  });

  it("doesn't bring back what was taken out by hand, unless it says something new", () => {
    const was = stands(["a", "c"], ["+ my own words"]);
    expect(after(was, [["a", "b", "c"]], ["a", "b", "c"])).toEqual([["a", "c"], ["+ my own words"]]);
    expect(after(was, [["a", "b2", "c"]], ["a", "b", "c"])).toEqual([["a", "new b2", "c"], ["+ my own words"]]);
  });

  it("writes everything where nothing is left", () => {
    expect(after([], [["a", "b"], ["c"]])).toEqual([["new a", "new b"], ["new c"]]);
    expect(after(stands(["a"]), [])).toEqual([]);
  });
});
