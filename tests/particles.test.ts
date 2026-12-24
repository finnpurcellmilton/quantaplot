import { describe, expect, it } from "vitest";
import { exampleMicrographs } from "../src/example-micrographs";
import type { Rect } from "../src/core/micrograph";
import { findParticles, holds, particleAt, SEARCH, typicalSize, type Finding } from "../src/core/particles";
import { bell, columnWidth, histogram, plusMinus, summary } from "../src/core/sizes";
import { sizeReport, sizesOn, pictureFrom } from "../src/core/microscopy";
import { autoLook } from "../src/core/micrograph";
import { noise } from "./make";
import { balls, crowd, rows, type Ball } from "./make-micrographs";

const all = (m: { width: number; height: number }): Rect => ({ x: 0, y: 0, width: m.width, height: m.height });
/** The found size over the real one for each ball, or nothing where a ball was missed. */
const ratios = (list: Ball[], f: Finding) => list.flatMap((b) => f.particles.filter((p) => Math.hypot(p.x - b.x, p.y - b.y) < b.d / 4).map((p) => p.size / b.d));
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

describe("finding particles", () => {
  const list = rows(9, 9, 56, (i) => 24 + (i % 9));
  const m = balls(504, 504, list);

  it("finds each one, with its size to a few percent", () => {
    const f = findParticles(m, all(m), SEARCH);
    expect(f.particles.length).toBe(81);
    const r = ratios(list, f);
    expect(r.length).toBe(81);
    expect(Math.abs(mean(r) - 1)).toBeLessThan(0.03);
    expect(r.every((v) => Math.abs(v - 1) < 0.12)).toBe(true);
    expect(f.particles.every((p) => p.round > 0.8 && p.long >= p.short && p.long / p.short < 1.25)).toBe(true);
  });

  it("tells their usual size at a glance", () => {
    expect(Math.abs(typicalSize(m, all(m), true) / 28 - 1)).toBeLessThan(0.25);
  });

  it("finds bright ones on a dark ground when asked to", () => {
    const top = Math.max(...Array.from({ length: 504 }, (_, y) => Math.max(...m.data.subarray(504 * y, 504 * (y + 1)))));
    const f = findParticles({ ...m, data: Uint16Array.from(m.data, (v) => top - v) }, all(m), { ...SEARCH, dark: false });
    expect(f.particles.length).toBe(81);
    expect(Math.abs(mean(ratios(list, f)) - 1)).toBeLessThan(0.03);
  });

  it("keeps to the sizes that were asked for", () => {
    const f = findParticles(m, all(m), { ...SEARCH, least: 28 });
    expect(f.particles.length).toBeGreaterThan(30);
    expect(f.particles.every((p) => p.size >= 28)).toBe(true);
  });

  it("looks only at the part it is given, and counts those that its edge cuts off", () => {
    const part = { x: 0, y: 0, width: 252, height: 504 };
    const f = findParticles(m, part, SEARCH);
    expect(f.particles.length).toBe(36);
    expect(f.cut).toBe(9);
    expect(f.particles.every((p) => p.x < 252)).toBe(true);
  });

  it("cuts pairs that touch apart, and leaves a heap out", () => {
    const pairs = [100, 200, 300, 400].flatMap((y): Ball[] => [{ x: 100, y, d: 30 }, { x: 129, y, d: 30 }, { x: 260, y, d: 30 }]);
    const heap = Array.from({ length: 12 }, (_, i): Ball => ({ x: 390 + 17 * (i % 4), y: 230 + 17 * Math.floor(i / 4), d: 30 }));
    const w = balls(504, 504, [...pairs, ...heap]);
    const f = findParticles(w, all(w), SEARCH);
    const r = ratios(pairs, f);
    expect(r.length).toBe(12);
    expect(Math.abs(mean(r) - 1)).toBeLessThan(0.05);
    expect(f.particles.filter((p) => p.x > 340).every((p) => p.size < 40)).toBe(true);
  });

  it("finds nothing in noise", () => {
    const empty = balls(400, 400, []);
    expect(findParticles(empty, all(empty), SEARCH).particles.length).toBeLessThan(3);
  });

  it("closes a bright notch in an outline", () => {
    // a crystal that lies just right has a bright line across a part of it
    const one = { x: 150, y: 150, d: 60 };
    const others = [[60, 60], [240, 60], [60, 240], [240, 240]].map(([x, y]): Ball => ({ x, y, d: 60 }));
    const w = balls(300, 300, [one, ...others]);
    const data = Uint16Array.from(w.data, (v, i) => {
      const [x, y] = [i % 300, Math.floor(i / 300)];
      return x > 160 && x < 182 && Math.abs(y - 150) < 6 ? 2000 : v;
    });
    const f = findParticles({ ...w, data }, all(w), SEARCH);
    const [r] = ratios([one], f);
    expect(Math.abs(r - 1)).toBeLessThan(0.05);
  });

  it("reads from the edges whether particles are round or flat", () => {
    for (const flat of [false, true]) {
      const w = balls(504, 504, list, { flat });
      const f = findParticles(w, all(w), SEARCH);
      expect(f.edge.power > 0.25).toBe(!flat);
      expect(Math.abs(mean(ratios(list, f)) - 1)).toBeLessThan(0.025);
    }
  });

  it("says how uncertain small particles in a noisy picture are, and less so when their shape is known", () => {
    const small = rows(20, 20, 32, (i) => 14 + (i % 4));
    for (const flat of [false, true]) {
      const w = balls(640, 640, small, { flat, noisy: 0.22, soft: 1.5 });
      const open = findParticles(w, all(w), SEARCH);
      const told = findParticles(w, all(w), { ...SEARCH, shape: flat ? "flat" : "round" });
      expect(open.edge.doubt).toBeGreaterThan(0.025);
      expect(told.edge.doubt).toBeLessThan(open.edge.doubt);
      expect(Math.abs(mean(ratios(small, told)) - 1)).toBeLessThan(0.08);
      expect(Math.abs(mean(ratios(small, open)) - 1)).toBeLessThan(3 * open.edge.doubt);
      const p = { ...pictureFrom({ ...w, name: "w", source: "w", pixel: 0.3, unit: "nm", recorded: { method: "TEM" }, warnings: [] }, 1, autoLook(w)), particles: open.particles, found: open };
      expect(sizeReport([p], "size", "none")!.cautions.join(" ")).toMatch(/uncertain by about ±\d+%.*choose it under Shape/);
    }
  });

  it("measures one that somebody clicks on", () => {
    const b = list[40];
    const p = particleAt(m, b.x + 4, b.y - 3, 30, true)!;
    expect(Math.abs(p.size / b.d - 1)).toBeLessThan(0.08);
    expect(holds(p, b.x, b.y)).toBe(true);
    expect(holds(p, b.x + b.d, b.y)).toBe(false);
  });

  it("finds the dots of the example, 5.6 ± 0.5 nm", () => {
    const [m] = exampleMicrographs();
    const f = findParticles(m, all(m), SEARCH);
    const s = summary(f.particles.map((p) => p.size * m.pixel!))!;
    expect(s.n).toBeGreaterThan(110);
    expect(Math.abs(s.mean - 5.6)).toBeLessThan(0.15);
    expect(Math.abs(s.sd - 0.5)).toBeLessThan(0.12);
  });
});

describe("particles in a crowd", () => {
  const m = crowd(900, 70);
  const whole = m.list.filter((b) => Math.min(b.x, b.y) > b.d / 2 && Math.max(b.x, b.y) < 900 - b.d / 2);

  it("are found one by one, even where they overlap on a grainy film", () => {
    const f = findParticles(m, all(m), SEARCH);
    const r = ratios(whole, f);
    expect(f.singly).toBe(true);
    expect(r.length).toBeGreaterThan(0.94 * whole.length);
    expect(f.particles.length).toBeLessThan(1.03 * whole.length);
    expect(Math.abs(mean(r) - 1)).toBeLessThan(0.03);
    // taken together, a crowd runs into each other: it was one in five
    expect(r.filter((v) => Math.abs(v - 1) > 0.15).length).toBeLessThan(0.04 * r.length);
    const p = { ...pictureFrom({ ...m, name: "w", source: "w", pixel: 0.05, unit: "nm", recorded: { method: "TEM" }, warnings: [] }, 1, autoLook(m)), particles: f.particles, found: f };
    const told = sizeReport([p], "size", "none")!;
    expect(told.steps.join(" ")).toMatch(/looked for one by one: around every spot/);
    expect(told.steps.join(" ")).not.toContain("waist");
    expect(told.cautions.join(" ")).toContain("spread, which comes out wider than it is");
    expect(told.written.method.map((q) => q.text).join(" ")).toMatch(/^Each particle on the micrographs was outlined by the closed line around it/);
    const loose = { ...p, id: 2, found: { ...f, singly: undefined } };
    expect(sizeReport([p, loose], "size", "none")!.steps.join(" ")).toMatch(/To find them on 1 of the pictures, the background .* On the others the particles are crowded/);
  });

  it("get a clean outline of their own where the level leaves a ragged one", () => {
    const dense = crowd(900, 90, { grain: 0.03, dark: 0.25, seed: 3 });
    const inside = dense.list.filter((b) => Math.min(b.x, b.y) > b.d / 2 && Math.max(b.x, b.y) < 900 - b.d / 2);
    const f = findParticles(dense, all(dense), SEARCH);
    expect(f.singly).toBeUndefined();
    expect(f.mended).toBeGreaterThan(3);
    // two were missed, and some had a piece of the next one
    expect(ratios(inside, f).length).toBe(inside.length);
    expect(f.particles.length).toBeLessThan(inside.length + 3);
    expect(Math.min(...f.particles.map((p) => p.full))).toBeGreaterThan(0.94);
    const p = { ...pictureFrom({ ...dense, name: "w", source: "w", pixel: 0.05, unit: "nm", recorded: { method: "TEM" }, warnings: [] }, 1, autoLook(dense)), particles: f.particles, found: f };
    const told = sizeReport([p], "size", "none")!;
    expect(told.steps.join(" ")).toContain(`That went wrong for ${f.mended}, as it can where particles touch. They were outlined by the closed line`);
    expect(told.written.method.map((q) => q.text).join(" ")).toContain(`where this failed (${f.mended} of them), the closed line around the particle`);
  });

  it("keep to the sizes that were asked for", () => {
    const f = findParticles(m, all(m), { ...SEARCH, least: 70 });
    expect(f.particles.length).toBeGreaterThan(20);
    expect(f.particles.every((p) => p.size >= 70)).toBe(true);
  });

  it("aren\u2019t made up from the grain of an empty film", () => {
    for (const [d, seed] of [[200, 6], [120, 4]]) {
      const film = crowd(900, d, { count: 0, grain: 0.1, seed });
      expect(findParticles(film, all(film), SEARCH).particles.length).toBe(0);
    }
  });

  it("are found when there are only three", () => {
    const few = crowd(700, 70, { count: 3, seed: 7 });
    const f = findParticles(few, all(few), SEARCH);
    expect(f.particles.length).toBe(3);
    expect(ratios(few.list, f).every((v) => Math.abs(v - 1) < 0.05)).toBe(true);
  });

  it("are left to the level when they are long, or lie apart", () => {
    const next = noise(5);
    const rods = Array.from({ length: 36 }, (_, i) => ({ x: 60 + 100 * (i % 6), y: 60 + 100 * Math.floor(i / 6), turn: 3 * next() }));
    const data = Float32Array.from({ length: 620 * 620 }, (_, i) => {
      const inside = rods.some((q) => {
        const [dx, dy] = [(i % 620) - q.x, Math.floor(i / 620) - q.y];
        const along = Math.abs(dx * Math.cos(q.turn) + dy * Math.sin(q.turn));
        return Math.hypot(Math.max(0, along - 30), dx * Math.sin(q.turn) - dy * Math.cos(q.turn)) < 16;
      });
      return (inside ? 1400 : 2000) + 100 * next();
    });
    const w = { data, width: 620, height: 620 };
    const f = findParticles(w, all(w), SEARCH);
    expect(f.singly).toBeUndefined();
    expect(f.particles.length).toBe(36);
    expect(Math.abs(mean(f.particles.map((p) => p.long)) / 92 - 1)).toBeLessThan(0.05);
    const apart = balls(504, 504, rows(6, 6, 84, () => 44));
    expect(findParticles(apart, all(apart), SEARCH).singly).toBeUndefined();
  });
});

describe("a list of sizes", () => {
  it("has a mean, a spread and a mean by volume", () => {
    const s = summary([4, 5, 6])!;
    expect([s.n, s.mean, s.sd, s.median, s.min, s.max]).toEqual([3, 5, 1, 5, 4, 6]);
    expect(s.byVolume).toBeCloseTo((256 + 625 + 1296) / (64 + 125 + 216), 12);
    expect(s.gm).toBeCloseTo(Math.cbrt(120), 12);
    expect(summary([])).toBeNull();
  });

  it("goes into columns, a size on the border into the one above it", () => {
    const h = histogram([0.3, 0.35, 0.6, 0.61], 0.1);
    expect(h.bins.map((b) => [Number(b.from.toFixed(2)), b.count])).toEqual([[0.3, 2], [0.4, 0], [0.5, 0], [0.6, 2]]);
    // Scott's rule gives 0.752 here
    expect(columnWidth({ ...summary([1, 2])!, sd: 1, n: 100 })).toBeCloseTo(1, 12);
    expect(columnWidth({ ...summary([1, 2])!, sd: 0.3, n: 200 })).toBeCloseTo(0.2, 12);
  });

  it("has curves that hold as many particles as there are", () => {
    const s = summary([4, 4.5, 5, 5, 5.5, 6, 7])!;
    for (const kind of ["normal", "lognormal"] as const) {
      let sum = 0;
      for (let d = 0.005; d < 20; d += 0.01) sum += bell(kind, s, 0.01, d);
      expect(sum).toBeCloseTo(7, 1);
    }
  });

  it("is written with as many digits as the spread allows", () => {
    expect([plusMinus(8.234, 1.31), plusMinus(8.234, 0.42), plusMinus(123.4, 23), plusMinus(0.3521, 0.0123)]).toEqual(["8.2 \u00b1 1.3", "8.2 \u00b1 0.4", "123 \u00b1 23", "0.352 \u00b1 0.012"]);
  });

  it("comes with its working, over several pictures and scales", () => {
    const small = rows(4, 4, 60, () => 24);
    const large = rows(4, 4, 60, () => 24).map((b) => ({ ...b, d: 30 }));
    const [a, b] = [small, large].map((l, i) => {
      const q = { ...balls(240, 240, l), name: "ab"[i], source: "", unit: "nm" as const, pixel: [0.25, 0.2][i], scaleFrom: "file" as const, recorded: { method: "TEM" as const }, warnings: [] };
      const p = pictureFrom(q, i + 1, autoLook(q));
      p.particles = findParticles(q, all(q), SEARCH).particles;
      return p;
    });
    expect([a.particles.length, b.particles.length]).toEqual([16, 16]);
    // all are 6 nm, whichever the picture
    const sizes = sizesOn([a, b], "size");
    expect(Math.abs(mean(sizes) - 6)).toBeLessThan(0.2);
    const r = sizeReport([a, b], "size", "lognormal")!;
    expect(r.results[0].value).toMatch(/^[56]\.\d+ \u00b1 0\.\d+ nm$/);
    expect(r.steps.join(" ")).toContain("2 TEM micrographs");
    expect(r.written.result).toMatch(/mean diameter of .* \(mean \u00b1 standard deviation, n = 32\)/);
    // without a scale there is nothing to say in nm
    expect(sizesOn([{ ...a, pixel: undefined }], "size")).toEqual([]);
  });
});
