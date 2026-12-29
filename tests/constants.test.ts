import { expect, it } from "vitest";
import { changes, checked, constants } from "./constants";

it("has the constants that somebody has checked", () => {
  const changed = changes(checked(), constants());
  if (changed.length) expect.fail(`These constants aren't the ones that were checked: ${changed.join(", ")}. If you didn't mean to change them, take it back. If you did, compare them with their source once more, name the source beside them, and run "npm run constants".`);
});

it("notices a changed number, and a table that is new or gone", () => {
  const was = new Map([["core/yield.ts SOLVENTS", "13 numbers, a"], ["core/units.ts KELVIN", "273.15"], ["core/old.ts OLD", "6 numbers, b"]]);
  const is = new Map([["core/yield.ts SOLVENTS", "13 numbers, a"], ["core/units.ts KELVIN", "273.16"], ["core/new.ts NEW", "6 numbers, c"]]);
  expect(changes(was, is)).toEqual(["core/units.ts KELVIN", "core/old.ts OLD (is gone)", "core/new.ts NEW (is new)"]);
});
