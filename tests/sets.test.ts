import { describe, expect, it } from "vitest";
import { choiceOf, chosenAgain, type Collection, type Offer } from "../src/readers/sets";

const offer = (name: string, first?: boolean): Offer => ({ name, detail: "", points: 9, ...(first && { first }), read: () => { throw new Error("not needed"); } });
const file = (sets: Record<string, Offer[]>): Collection => ({ sets: Object.entries(sets).map(([title, offers]) => ({ kind: "part" as const, title, about: "", offers })) });
const again = (from: Collection, chosen: string[], to: Collection) => {
  const offers = new Set(from.sets.flatMap((s) => s.offers).filter((o) => chosen.includes(o.name)));
  return chosenAgain(to, choiceOf("a", from, offers))?.map((o) => o.name) ?? null;
};

describe("the same choice in the next file", () => {
  it("what is ticked at first is so in the next file too, however many there are", () => {
    const a = file({ intensity: [offer("A 1", true), offer("A 2", true)], volume: [offer("A 1 (by volume)"), offer("A 2 (by volume)")] });
    const b = file({ intensity: [offer("B 1", true), offer("B 2", true), offer("B 3", true)], volume: [offer("B 1 (by volume)")] });
    expect(again(a, ["A 1", "A 2"], b)).toEqual(["B 1", "B 2", "B 3"]);
    expect(again(a, ["A 1", "A 2"], file({ other: [offer("x")] }))).toBeNull();
    expect(again(a, ["A 1 (by volume)", "A 2 (by volume)"], b)).toEqual(["B 1 (by volume)"]);
  });
  it("goes by the names", () => {
    const a = file({ runs: [offer("210 nm"), offer("254 nm"), offer("280 nm")] });
    expect(again(a, ["254 nm"], file({ runs: [offer("254 nm"), offer("280 nm")] }))).toEqual(["254 nm"]);
  });
  it("and by the places where names are those of samples, but only if there are as many", () => {
    const a = file({ Sizes: [offer("a, small"), offer("a, large")], Notes: [offer("n")] });
    expect(again(a, ["a, large"], file({ Notes: [offer("m")], Sizes: [offer("b, small"), offer("b, large")] }))).toEqual(["b, large"]);
    expect(again(a, ["a, large"], file({ Sizes: [offer("b, small")] }))).toBeNull();
  });
  it("a sheet with another title is found by its place", () => {
    const a = file({ "Run 1": [offer("x"), offer("y")], "Run 1 blank": [offer("z")] });
    expect(again(a, ["y"], file({ "Run 2": [offer("x"), offer("y")], "Run 2 blank": [offer("z")] }))).toEqual(["y"]);
    expect(again(a, ["z"], file({ "Run 2": [offer("x")] }))).toBeNull();
  });
});
