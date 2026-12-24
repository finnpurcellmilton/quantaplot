import { describe, expect, it } from "vitest";
import type { Rect } from "../src/core/micrograph";
import { findParticles, SEARCH, type Finding } from "../src/core/particles";
import { sizeReport, pictureFrom } from "../src/core/microscopy";
import { autoLook } from "../src/core/micrograph";
import { noise } from "./make";
import { balls, crowd, rows, type Ball } from "./make-micrographs";

const all = (m: { width: number; height: number }): Rect => ({ x: 0, y: 0, width: m.width, height: m.height });
/** The found size over the real one for each ball, or nothing where a ball was missed. */
const ratios = (list: Ball[], f: Finding) => list.flatMap((b) => f.particles.filter((p) => Math.hypot(p.x - b.x, p.y - b.y) < b.d / 4).map((p) => p.size / b.d));
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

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
