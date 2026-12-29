import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Work } from "../src/core/work";
import { createHistory } from "../src/ui/history";
import { createDrawing } from "../src/ui/soon";

/* Drawing while a name is typed. That the page does so with forty traces is tried by lane "typing" of scripts/smoke.mjs. */

describe("drawing while something is typed", () => {
  /** What is in the box, what the figure shows, and how long it takes to draw it, in ms. */
  let [name, cost] = ["", 0];
  let shown: string[] = [];
  let clock = 0;
  let drawing: ReturnType<typeof createDrawing>;
  /** Somebody types, with so many ms between two letters. */
  const type = (letters: string, gap: number) => {
    for (const c of letters) {
      vi.advanceTimersByTime(gap);
      name += c;
      drawing.soon();
    }
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("performance", { now: () => clock });
    [name, shown, clock] = ["", [], 0];
    drawing = createDrawing(() => {
      clock += cost;
      shown.push(name);
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("follows each letter where that is quick", () => {
    cost = 20;
    drawing.now();
    type("CdSe", 250);
    expect(shown).toEqual(["", "C", "Cd", "CdS", "CdSe"]);
  });

  it("waits until the typing rests where it isn't, so that no letter comes late", () => {
    cost = 200;
    drawing.now();
    type("CdSe dots", 250);
    vi.advanceTimersByTime(399);
    expect(shown).toEqual([""]);
    vi.advanceTimersByTime(1);
    expect(shown).toEqual(["", "CdSe dots"]);
    // a figure that is quick to draw again follows each letter again
    cost = 20;
    drawing.now();
    type("!", 250);
    expect(shown.at(-1)).toBe("CdSe dots!");
  });

  it("is done at once when the figure is needed, and not again after that", () => {
    cost = 200;
    drawing.now();
    drawing.finish();
    expect(shown).toEqual([""]);
    type("CdSe", 250);
    drawing.finish();
    expect(shown).toEqual(["", "CdSe"]);
    vi.advanceTimersByTime(5000);
    expect(shown).toHaveLength(2);
    // something else was done before the typing had rested
    type(" dots", 100);
    drawing.now();
    vi.advanceTimersByTime(5000);
    expect(shown).toEqual(["", "CdSe", "CdSe dots"]);
  });

  it("goes into one step for undo, with the caption that is written along with it", async () => {
    cost = 200;
    let can = { undo: false, redo: false };
    const past = createHistory({
      take() {
        drawing.finish();
        return { traces: [{ name }], text: { caption: shown.at(-1) } } as unknown as Work;
      },
      async put(w) {
        name = (w as unknown as { traces: { name: string }[] }).traces[0].name;
        drawing.now();
      },
      told: (c) => (can = c),
      busy: () => false,
    });
    drawing.now();
    past.begin();
    for (const c of "CdSe") {
      type(c, 250);
      past.note();
    }
    vi.advanceTimersByTime(5000);
    expect([name, shown.at(-1), can]).toEqual(["CdSe", "CdSe", { undo: true, redo: false }]);
    await past.undo();
    expect([name, shown.at(-1), can]).toEqual(["", "", { undo: false, redo: true }]);
    await past.redo();
    expect([name, shown.at(-1), can]).toEqual(["CdSe", "CdSe", { undo: true, redo: false }]);
    // and one that is taken back before the typing has rested
    type("!", 250);
    past.note();
    await past.undo();
    expect([name, shown.at(-1)]).toEqual(["CdSe", "CdSe"]);
    await past.redo();
    expect([name, shown.at(-1)]).toEqual(["CdSe!", "CdSe!"]);
  });
});
