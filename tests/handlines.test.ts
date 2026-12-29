import { describe, expect, it } from "vitest";
import { heldAgainst } from "../src/core/handlines";
import { pictureFrom, sizeReport, type Picture } from "../src/core/microscopy";
import { autoLook } from "../src/core/micrograph";
import type { Particle } from "../src/core/particles";
import { noise } from "./make";

/** An ellipse `long` by `short`, turned by `turn`. */
function dot(x: number, y: number, long: number, short = long, turn = 0): Particle {
  const outline = Array.from({ length: 60 }, (_, k) => (2 * Math.PI * k) / 60).flatMap((t) => {
    const [u, v] = [(long / 2) * Math.cos(t), (short / 2) * Math.sin(t)];
    return [x + u * Math.cos(turn) - v * Math.sin(turn), y + u * Math.sin(turn) + v * Math.cos(turn)];
  });
  return { x, y, size: Math.sqrt(long * short), long, short, round: 1, full: 1, outline } as Particle;
}
type Line = Picture["lines"][number];
/** A line through a middle, `long` pixels, in the direction `turn`. */
const line = (x: number, y: number, long: number, turn = 0): Line => {
  const [dx, dy] = [(long / 2) * Math.cos(turn), (long / 2) * Math.sin(turn)];
  return { a: [x - dx, y - dy], b: [x + dx, y + dy] };
};
const at = (k: number): [number, number] => [100 + 90 * (k % 8), 100 + 90 * Math.floor(k / 8)];

/** Particles of a real size that varies by `spread`, outlined with an error of `error` and `larger` than they are, and lines across the first few. */
function scene(o: { n?: number; lines?: number; spread?: number; error?: number; larger?: number; singly?: boolean } = {}): Picture {
  const { n = 48, lines = 0, spread = 0.1, error = 0.12, larger = 0, singly = true } = o;
  const [real, off] = [noise(30011), noise(80021)];
  const data = new Float32Array(900 * 900).fill(100);
  const size = Array.from({ length: n }, () => 50 * (1 + spread * real()));
  const m = { data, width: 900, height: 900, name: "w", source: "w", pixel: 0.1, unit: "nm" as const, recorded: { method: "TEM" as const }, warnings: [] };
  return {
    ...pictureFrom(m, 1, autoLook(m)),
    particles: size.map((d, k) => dot(...at(k), d * (1 + larger) * Math.exp(error * off()))),
    lines: size.slice(0, lines).map((d, k) => line(...at(k), d, k)),
    found: { left: [], typical: 50, edge: { shift: 0, doubt: 0 } as never, grain: 0, singly },
  };
}
const told = (p: Picture, of: "size" | "lines" = "size") => {
  const r = sizeReport([p], of, "none")!;
  return { all: r.cautions.join(" "), steps: r.steps.join(" "), method: r.written.method.map((q) => q.text).join(" "), spread: r.results.find((q) => q.name === "Spread") };
};

describe("outlines and lines by hand", () => {
  it("are compared along the line, so that a long particle isn\u2019t blamed for its shape", () => {
    const particles = Array.from({ length: 10 }, (_, k) => dot(...at(k), 80, 40, 0.3 * k));
    // along some, across others, all of them drawn just right
    const lines = particles.map((p, k) => line(p.x, p.y, k % 2 ? 40 : 80, 0.3 * k + (k % 2 ? Math.PI / 2 : 0)));
    const r = heldAgainst([{ particles, lines }])!;
    expect(r.n).toBe(10);
    expect(Math.abs(r.larger)).toBeLessThan(0.005);
    expect(r.scatter).toBeLessThan(0.005);
  });

  it("give how much larger the outlines are, and how far single ones are off", () => {
    const p = scene({ lines: 48, larger: 0.08 });
    const r = heldAgainst([p])!;
    expect(r.n).toBe(48);
    expect(r.larger).toBeGreaterThan(0.08 - 3 * r.se);
    expect(r.larger).toBeLessThan(0.08 + 3 * r.se);
    expect(r.scatter).toBeGreaterThan(0.09);
    expect(r.scatter).toBeLessThan(0.15);
  });

  it("count each particle once, and leave out lines that measure something else", () => {
    const p = scene({ lines: 9 });
    const twice = heldAgainst([{ ...p, lines: [...p.lines, ...p.lines] }])!;
    expect(twice.n).toBe(9);
    // from one particle to the next, across three of them, a lattice fringe, and a line of no length
    const others = [line(145, 100, 90), line(190, 100, 200), line(190, 100, 4), line(190, 100, 0)];
    expect(heldAgainst([{ ...p, lines: [...p.lines, ...others] }])).toEqual(heldAgainst([p]));
    expect(heldAgainst([{ ...p, lines: p.lines.slice(0, 7) }])).toBeNull();
  });

  it("say in the report what the outlines are worth", () => {
    const t = told(scene({ lines: 30, larger: 0.1 }));
    expect(t.steps).toMatch(/^.*30 of the particles also have a line drawn across them by hand\. .* On average the outlines are \d+% larger \(\u00b1\d%\), and beyond that a single one is 1\d% off/);
    expect(t.all).toMatch(/The outlines are \d+% larger than the lines drawn by hand across the same particles, which is more than chance explains/);
    expect(t.all).toMatch(/Single outlines are 1\d% off from the lines drawn by hand, and this makes the spread of \d+% wider than it is/);
    expect(t.all).not.toContain("10 to 15%");
    expect(t.method).toMatch(/Compared with lines drawn manually across 30 of the particles, the outlines were \d+% larger on average, with a standard deviation of 1\d% between single particles, which contributes to the standard deviation of the sizes\./);
    expect(t.spread!.note).toContain("with the errors of the outlines");
  });

  it("have nothing to complain about where they agree", () => {
    const t = told(scene({ lines: 30, error: 0.01, singly: false }));
    expect(t.steps).toContain("30 of the particles also have a line");
    expect(t.all).not.toMatch(/more than chance|drawn by hand/);
    expect(t.spread!.note).toBe("standard deviation over mean");
  });
});

describe("the spread of sizes in a crowded picture", () => {
  it("is given with what the errors of the outlines add to it", () => {
    const t = told(scene({ spread: 0.15 }));
    const [, found, less] = t.all.match(/The (\d+)% found here may be nearer (\d+)%/)!.map(Number);
    expect(less).toBeCloseTo(Math.sqrt(found ** 2 - 12 ** 2), -0.5);
    expect(t.method).toContain("includes the errors of single outlines, which are typically 10 to 15%");
    expect(t.spread!.note).toBe("standard deviation over mean, with the errors of the outlines");
  });

  it("may be nothing but those errors", () => {
    expect(told(scene({ spread: 0.02, error: 0.1 })).all).toContain("hardly more than such errors make by themselves");
  });

  it("isn\u2019t doubted where particles lie apart, or for distances drawn by hand", () => {
    const t = told(scene({ singly: false }));
    expect(t.all + t.method + t.spread!.note).not.toMatch(/10 to 15%|errors of the outlines/);
    const lines = told(scene({ lines: 20 }), "lines");
    expect(lines.all + lines.method + lines.steps + lines.spread!.note).not.toMatch(/10 to 15%|outline/);
  });
});
