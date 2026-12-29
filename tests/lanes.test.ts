import { expect, it } from "vitest";
import { lane, sideBySide } from "../scripts/lanes";

const soon = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

it("lets the other lanes go on when one stops, never ends or doesn't exist", async () => {
  const said: string[] = [];
  const lanes = {
    broken: async () => {
      await soon(5);
      throw new Error("made up");
    },
    stuck: () => new Promise<void>(() => {}),
    good: async () => {
      await soon(20);
      said.push("good");
    },
    last: async () => void said.push("last"),
  };
  await sideBySide(lanes, ["broken", "stuck", "none", "good", "last"], 2, ({ name }, stopped) => said.push(`${name}: ${stopped?.message ?? "done"}`), 60);
  expect(said.sort()).toEqual(["broken: made up", "good", "good: done", "last", "last: done", expect.stringMatching(/^none: .*not a function/), "stuck: not done after 0.06 s"]);
});

it("keeps the errors and the pages of lanes that run at the same time apart", async () => {
  const seen: Record<string, string[]> = {};
  const open = () => lane()!.errors.push(`from ${lane()!.name}`);
  const work = async (errors: string[]) => {
    await soon(5);
    open();
    await soon(5);
    seen[lane()!.name] = [...errors];
  };
  const ends: string[] = [];
  await sideBySide({ one: work, two: work, three: async () => {} }, ["one", "two", "three"], 3, ({ name, errors }) => ends.push(`${name} ${errors.length}`));
  expect(seen).toEqual({ one: ["from one"], two: ["from two"] });
  expect(ends.sort()).toEqual(["one 1", "three 0", "two 1"]);
});
