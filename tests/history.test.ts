import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Work } from "../src/core/work";
import { createHistory } from "../src/ui/history";

/** A page with one trace, two panels and a text, which is all that the history has to know. */
const start = () => ({ name: "Dots", grid: false, methods: "", active: 0 });

describe("undo", () => {
  let page = start();
  let can = { undo: false, redo: false };
  let past: ReturnType<typeof createHistory>;
  const make = () => createHistory({
    take: () => ({ traces: [{ name: page.name }], grid: page.grid, text: { methods: page.methods }, active: page.active }) as unknown as Work,
    async put(w) {
      const { traces, grid, text, active } = w as unknown as { traces: { name: string }[]; grid: boolean; text: { methods: string }; active: number };
      page = { name: traces[0].name, grid, methods: text.methods, active };
    },
    told: (c) => (can = c),
    busy: () => false,
  });
  /** Something is changed on the page, and some time passes. */
  const change = (what: Partial<typeof page>, ms = 1000) => {
    Object.assign(page, what);
    past.note();
    vi.advanceTimersByTime(ms);
  };
  const open = (active: number) => past.showing(() => void (page.active = active));

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    page = start();
    past = make();
    past.begin();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("takes back the last thing that was done, and not what was typed before it", async () => {
    change({ methods: "The slits were 5 nm wide." }, 10_000);
    change({ grid: true });
    await past.undo();
    expect(page).toMatchObject({ grid: false, methods: "The slits were 5 nm wide." });
    await past.undo();
    expect(page.methods).toBe("");
    await past.redo();
    expect(page).toMatchObject({ grid: false, methods: "The slits were 5 nm wide." });
  });

  it("keeps what was typed apart from a change that follows at once", async () => {
    change({ methods: "Typed" }, 50);
    // the keyboard leaves the text
    past.settle();
    change({ grid: true });
    await past.undo();
    expect(page).toMatchObject({ grid: false, methods: "Typed" });
  });

  it("makes one step of a paragraph, and another of what is typed after a rest", async () => {
    change({ grid: true });
    for (const methods of ["The", "The slits", "The slits were 5 nm wide."]) change({ methods });
    vi.advanceTimersByTime(20_000);
    change({ methods: "The slits were 5 nm wide. Later." });
    await past.undo();
    expect(page.methods).toBe("The slits were 5 nm wide.");
    await past.undo();
    expect(page).toMatchObject({ grid: true, methods: "" });
  });

  it("doesn't count what is only looked at", async () => {
    change({ name: "Renamed" });
    open(1);
    open(0);
    open(1);
    vi.advanceTimersByTime(1000);
    past.note();
    vi.advanceTimersByTime(1000);
    await past.undo();
    expect(page.name).toBe("Dots");
    expect(can).toEqual({ undo: false, redo: true });
    // a look at another panel leaves what can be done again
    open(1);
    expect(can.redo).toBe(true);
    await past.redo();
    expect(page.name).toBe("Renamed");
  });

  it("goes to the panel where something was changed", async () => {
    change({ name: "Renamed" });
    open(1);
    change({ grid: true });
    open(0);
    await past.undo();
    expect(page).toEqual({ name: "Renamed", grid: false, methods: "", active: 1 });
    await past.undo();
    expect(page).toEqual({ name: "Dots", grid: false, methods: "", active: 0 });
    await past.redo();
    expect(page).toEqual({ name: "Renamed", grid: false, methods: "", active: 0 });
    await past.redo();
    expect(page).toEqual({ name: "Renamed", grid: true, methods: "", active: 1 });
  });

  it("doesn't lose a change that was made just before looking at something else", async () => {
    change({ name: "Renamed" }, 50);
    open(1);
    vi.advanceTimersByTime(1000);
    await past.undo();
    expect(page.name).toBe("Dots");
  });
});
