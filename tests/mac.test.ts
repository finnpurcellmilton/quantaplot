import { expect, test } from "vitest";
import { keysHere } from "../src/ui/mac";

test("keys are called as they are on the computer at hand", () => {
  const said = ["Ctrl+Z", "Redo (Ctrl+Y)", "Shift and drag to move the picture, Ctrl and the wheel to zoom."];
  expect(said.map((s) => keysHere(s, false))).toEqual(said);
  expect(said.map((s) => keysHere(s, true))).toEqual(["\u2318Z", "Redo (\u21e7\u2318Z)", "Shift and drag to move the picture, \u2318 and the wheel to zoom."]);
});
