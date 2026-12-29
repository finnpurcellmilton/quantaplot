import { expect, test } from "vitest";
import { pacer } from "../src/ui/pace";

test("while many files are read, drawing takes a small part of the time", () => {
  /** So many files, when each takes so many ms to read, and a drawing so many for each file that is there. */
  const opened = (files: number, reading: number, each: number) => {
    let [time, drawing, there] = [0, 0, 0];
    const at: number[] = [];
    const draw = pacer(() => {
      at.push(there);
      time += each * there;
      drawing += each * there;
    }, () => time);
    for (there = 1; there <= files; there++) {
      time += reading;
      draw();
    }
    return { at, share: drawing / time, time };
  };
  // a slow computer
  const slow = opened(64, 30, 20);
  expect(slow.at[0]).toBe(1);
  expect(slow.share).toBeLessThan(0.2);
  expect(slow.time).toBeLessThan(2500);
  // a fast one, on which many files still come one after the other
  const fast = opened(400, 10, 0.1);
  expect(fast.at.length).toBeGreaterThan(5);
  expect(fast.share).toBeLessThan(0.1);
});
