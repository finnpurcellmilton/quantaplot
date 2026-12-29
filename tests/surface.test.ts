import { describe, expect, it } from "vitest";
import { exampleAfm } from "../src/example-afm";
import { random } from "../src/example";
import { blur, heightLook, type Micrograph } from "../src/core/micrograph";
import { aboutPictures, areaReport, asMeasured, heightsIn, levellingText, levelNotes, pictureCaption, pictureFrom, relevel, sizeReport, stepReport, type Picture } from "../src/core/microscopy";
import { packPicture, unpackPicture } from "../src/core/pack";
import { findParticles } from "../src/core/particles";
import { lineProfile } from "../src/core/profile";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { advised, heightsOf, levelled, mainLevel, particleHeights, roughness, stepOf, type Levelling } from "../src/core/surface";

const bell = (seed: number) => {
  const next = random(seed);
  return () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
};
const N = 128;
const field = (f: (x: number, y: number) => number, w = N, h = N) => Float32Array.from({ length: w * h }, (_, i) => f(i % w, Math.floor(i / w)));
const rms = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let [sum, two] = [0, 0];
  for (let i = 0; i < a.length; i++) [sum, two] = [sum + a[i] - b[i], two + (a[i] - b[i]) ** 2];
  return Math.sqrt(two / a.length - (sum / a.length) ** 2);
};
/** A flake of 2 nm over a good third of the picture, and a tall grain. */
const shape = (x: number, y: number) => (x > 40 && x < 100 && y > 20 && y < 118 ? 2 : 0) + (Math.hypot(x - 15, y - 60) < 6 ? 30 : 0);

describe("levelling", () => {
  it("takes off a tilt without being pulled by flakes and grains", () => {
    const g = bell(1);
    const truth = field(shape);
    const out = levelled(field((x, y) => shape(x, y) + 0.03 * x - 0.05 * y + 700 + 0.05 * g()), N, N, { surface: "plane", lines: "none" });
    expect(rms(out.data, truth)).toBeLessThan(0.06);
    expect(out.tilt[0]).toBeCloseTo(0.03, 3);
    expect(out.tilt[1]).toBeCloseTo(-0.05, 3);
    // the ground is at zero, and only it counts as ground
    expect(Math.abs(mainLevel(out.data).at)).toBeLessThan(0.02);
    expect(out.ground).toBeGreaterThan(0.5);
    expect(out.ground).toBeLessThan(0.68);
    expect(out.noise).toBeCloseTo(0.05, 1);
  });

  it("takes off a bow, and jumps between the scan lines", () => {
    const g = bell(2);
    const jump = Float64Array.from({ length: N }, () => 0.8 * g());
    const truth = field(shape);
    const raw = field((x, y) => shape(x, y) + 0.03 * x + 0.0006 * (x - 60) ** 2 - 0.0004 * (y - 50) ** 2 + jump[y] + 0.05 * g());
    expect(advised(raw, N, N)).toEqual({ surface: "bow", lines: "level" });
    const out = levelled(raw, N, N, { surface: "bow", lines: "level" });
    expect(rms(out.data, truth)).toBeLessThan(0.08);
    // the plane alone leaves both
    expect(rms(levelled(raw, N, N, { surface: "plane", lines: "none" }).data, truth)).toBeGreaterThan(0.6);
  });

  it("matches each line to the one before", () => {
    const g = bell(3);
    const jump = Float64Array.from({ length: N }, () => 0.8 * g());
    const out = levelled(field((x, y) => shape(x, y) + jump[y] + 0.05 * g()), N, N, { surface: "plane", lines: "match" });
    expect(rms(out.data, field(shape))).toBeLessThan(0.15);
  });

  it("goes by the parts that were marked as flat", () => {
    // a wide terrace is most of the picture, and the ground only a strip at its side
    const g = bell(4);
    const terrace = (x: number) => (x > 30 ? 3 : 0);
    const raw = field((x, y) => terrace(x) + 0.02 * y + 0.05 * g());
    const out = levelled(raw, N, N, { surface: "plane", lines: "none", flat: [{ x: 2, y: 2, width: 25, height: 120 }] });
    expect(mainLevel(out.data.filter((_, i) => i % N < 28)).at).toBeCloseTo(0, 1);
    expect(mainLevel(out.data.filter((_, i) => i % N > 32)).at).toBeCloseTo(3, 1);
  });

  it("advises nothing where a plane is enough, and leaves values alone when asked to", () => {
    const g = bell(5);
    const raw = field((x, y) => shape(x, y) + 0.03 * x + 0.05 * g());
    expect(advised(raw, N, N)).toBeNull();
    expect(levelled(raw, N, N, { surface: "none", lines: "none" }).data).toEqual(raw);
  });

  it("does something sensible with tiny and constant pictures", () => {
    for (const [w, h] of [[1, 1], [2, 1], [3, 3], [40, 2]]) for (const surface of ["plane", "bow", "wave"] as const) for (const lines of ["none", "match", "level", "slope", "bow"] as const) {
      const out = levelled(new Float32Array(w * h).fill(7), w, h, { surface, lines });
      expect([...out.data].every((v) => Math.abs(v) < 1e-3), `${w} by ${h}, ${surface}, ${lines}`).toBe(true);
    }
  });
});

describe("roughness", () => {
  it("agrees with what a wave must have", () => {
    // a sine of amplitude A: Sq = A/sqrt(2), Sa = 2A/pi, Sku = 1.5
    const wave = field((x) => 3 * Math.sin((2 * Math.PI * (x + 0.5)) / 32));
    const r = roughness(wave, N, N);
    expect([r.Sq, r.Sa, r.Sku]).toEqual([expect.closeTo(3 / Math.SQRT2, 3), expect.closeTo((2 * 3) / Math.PI, 1), expect.closeTo(1.5, 3)]);
    expect([r.mean, r.Ssk]).toEqual([expect.closeTo(0, 5), expect.closeTo(0, 5)]);
    expect(r.Sz).toBeCloseTo(6, 1);
  });

  it("finds the area of a slope, and keeps to its box", () => {
    // a rise of 3 over 4 makes the surface 5/4 as large
    const r = roughness(field((x) => 0.75 * x), N, N, undefined, 1);
    expect(r.Sdr).toBeCloseTo(25, 4);
    expect(roughness(field(shape), N, N, { x: 50, y: 30, width: 40, height: 40 })).toMatchObject({ n: 1600, mean: 2, Sq: 0 });
  });

  it("finds the levels of a surface and their share of the area", () => {
    const g = bell(6);
    const h = heightsOf(field((x) => (x < 80 ? 0 : 0.9) + 0.1 * g()), N, N);
    expect(h.levels.map((l) => Math.abs(l.at).toFixed(1))).toEqual(["0.0", "0.9"]);
    expect(h.levels[0].area).toBeCloseTo(62.5, -0.7);
    expect(h.levels[0].area + h.levels[1].area).toBeLessThanOrEqual(100.001);
  });
});

describe("steps along a line", () => {
  const curve = (f: (t: number) => number, n = 160) => ({ at: Array.from({ length: n }, (_, i) => i), value: Array.from({ length: n }, (_, i) => f(i)) }) as unknown as Parameters<typeof stepOf>[0];

  it("reads one off, on a slope as well", () => {
    const g = bell(7);
    const s = stepOf(curve((t) => (t > 70 ? 0.9 : 0) + 0.01 * t + 0.1 * g()))!;
    expect(Math.abs(s.height - 0.9)).toBeLessThan(4 * s.se);
    expect(s.se).toBeLessThan(0.05);
    expect(s.edges.length).toBe(1);
    expect(Math.abs(s.edges[0] - 70.5)).toBeLessThan(3);
    expect(s.slope).toBeCloseTo(0.01, 2);
  });

  it("knows grooves and ridges by their two edges", () => {
    const g = bell(8);
    const s = stepOf(curve((t) => (t > 50 && t < 110 ? -4 : 0) + 0.1 * g()), true)!;
    expect(s.height).toBeCloseTo(-4, 1);
    expect(s.edges.map((e) => Math.round(e / 5) * 5)).toEqual([50, 110]);
  });

  it("sees none in noise or on a plain slope", () => {
    const g = bell(9);
    for (let k = 0; k < 20; k++) expect(stepOf(curve((t) => 0.02 * t + 0.1 * g()))).toBeNull();
  });

  it("is right on average, with an error that fits", () => {
    let [sum, two] = [0, 0];
    for (let k = 0; k < 60; k++) {
      const g = bell(100 + k);
      const s = stepOf(curve((t) => (t > 80 ? 1 : 0) + 0.2 * g()), true)!;
      sum += s.height - 1;
      two += ((s.height - 1) / s.se) ** 2;
    }
    expect(Math.abs(sum / 60)).toBeLessThan(0.02);
    expect(Math.sqrt(two / 60)).toBeGreaterThan(0.6);
    expect(Math.sqrt(two / 60)).toBeLessThan(1.6);
  });
});

/** As the page does it when a picture is opened. */
const opened = (m: Micrograph, id = 1): Picture => asMeasured(pictureFrom(m, id, { black: 0, white: 1, gamma: 1, invert: false }));

describe("pictures of heights", () => {
  const [flakes, balls] = exampleAfm();

  it("lose their tilt when opened, and keep what was recorded", () => {
    const p = opened(flakes);
    expect(p.level).toEqual({ surface: "plane", lines: "none" });
    expect(p.raw).toBe(flakes.data);
    expect(p.look.colors).toBe("gold");
    relevel(p, { surface: "none", lines: "none" });
    expect(p.data).toBe(p.raw);
    // the phase isn't a height, so nothing is taken off
    const phase = opened({ ...flakes, ...flakes.others![0], others: undefined });
    expect(phase.level).toEqual({ surface: "none", lines: "none" });
    expect(phase.data).toBe(phase.raw);
  });

  it("give the height of a flake, and say how", () => {
    const p = opened(flakes);
    expect(advised(p.raw!, p.width, p.height)).toEqual({ surface: "plane", lines: "level" });
    relevel(p, { surface: "plane", lines: "level" });
    p.profile = { a: [180, 90], b: [170, 20], wide: 15 };
    const curve = lineProfile(p, p.profile.a, p.profile.b, p.profile.wide);
    const step = stepOf(curve, true)!;
    expect(Math.abs(Math.abs(step.height) - 0.9)).toBeLessThan(0.06);
    const told = stepReport(p, step, curve);
    expect(told.results[0].value).toMatch(/^0\.\d+ (\u00b1 0\.\d+ )?nm/);
    expect(told.written.result).toMatch(/^The step height is 0\.\d+ nm\.$/);
    expect(told.written.method[0].text).toBe("Step heights were determined from height profiles across the edges, as the distance between two parallel lines fitted to the levels on either side, with the region next to the edge excluded.");
    expect(levelNotes(p).join(" ")).toMatch(/A tilt of 0\.2\d\u00b0 was subtracted\. The background, which is \d+% of the picture, lies at zero/);
    relevel(p, { surface: "plane", lines: "none", flat: [{ x: 5, y: 5, width: 60, height: 60 }] });
    expect(levelNotes(p).join(" ")).toMatch(/The background in the boxes lies at zero/);
  });

  it("give the height of particles, whatever the tip does to their width", () => {
    const p = opened(balls);
    const { particles } = findParticles(p, { x: 0, y: 0, width: p.width, height: p.height }, { ...p.search, dark: false });
    expect(particles.length).toBeGreaterThan(110);
    p.particles = particles;
    const heights = heightsIn(p);
    const mean = heights.reduce((a, b) => a + b, 0) / heights.length;
    expect(Math.abs(mean - 8)).toBeLessThan(0.2);
    expect(particleHeights(p.data, p.width, p.height, particles)).toEqual(heights);
    // the tip makes them look more than twice as wide
    expect(particles.reduce((s, q) => s + q.size, 0) / particles.length * p.pixel!).toBeGreaterThan(12);
    const told = sizeReport([p], "height", "none")!;
    expect(told.results[0].value).toMatch(/^(7\.9|8\.0)\d? \u00b1 0\.\d+ nm/);
    expect(told.cautions.join(" ")).toMatch(/The height scale of an AFM is as good as its last calibration/);
    expect(told.written.method[0].text).toMatch(/^Particles on the images were outlined by their height above the substrate, .*and the height of each was measured from the substrate around it to its highest point\. Particles cut off/);
  });

  it("measure the ground under a height", () => {
    // discs of 5 nm on a ground that isn't at zero
    const g = bell(11);
    const at = [[30, 30], [90, 40], [60, 95]];
    const discs = field((x, y) => (at.some(([a, b]) => Math.hypot(x - a, y - b) < 9) ? 5 : 0));
    const p = opened({ ...balls, width: N, height: N, data: blur(discs, N, N, 1).map((v) => v + 40 + 0.05 * g()) });
    relevel(p, { surface: "none", lines: "none" });
    p.look = heightLook(p);
    p.particles = findParticles(p, { x: 0, y: 0, width: p.width, height: p.height }, { ...p.search, dark: false }).particles;
    // the highest point of a flat top lies a little over it, by chance
    expect(heightsIn(p).map((h) => h > 4.98 && h < 5.12)).toEqual([true, true, true]);
  });

  it("report the roughness of an area with its size", () => {
    const p = opened(flakes);
    p.area = { x: 10, y: 10, width: 50, height: 40 };
    const told = areaReport(p, heightsOf(p.data, p.width, p.height, p.area));
    expect(told.results.map((r) => r.name)).toEqual(expect.arrayContaining(["Sq", "Sa", "Sz"]));
    expect(told.steps[0]).toMatch(/^All 2,000 pixels .*300 (nm )?\u00d7 240 nm/);
  });

  it("are written about as what they are", () => {
    const real = opened({ ...flakes, recorded: { method: "AFM", instrument: "Asylum Research Made-up", mode: "tapping mode", rate: 1 } });
    expect(pictureCaption(real, { shows: "picture", bar: 500, inset: false, key: true, outlined: 0 })).toBe("AFM height image of [sample]. Scale bar, 500 nm.");
    expect(pictureCaption({ ...real, look: { ...real.look, black: -1, white: 3 } }, { shows: "picture", inset: false, outlined: 0 })).toBe("AFM height image of [sample]. The colour scale spans 4 nm.");
    const about = aboutPictures([real]).map((s) => s.text).join(" ");
    expect(about).toMatch(/AFM images were recorded on an Asylum Research Made-up microscope in tapping mode with \[type of probe\], with 512 points per line at a scan rate of 1 Hz\./);
    expect(about).toMatch(/To level the images, /);
    // how pictures were levelled, in the words of AFM
    const way = (how: Partial<Levelling>) => levellingText({ surface: "none", lines: "none", ...how } as Levelling);
    expect(way({ surface: "plane", lines: "level" })).toBe("a plane fitted to the background was subtracted, and the scan lines were aligned to the same height of the background");
    expect(way({ surface: "bow", lines: "slope", flat: [{ x: 0, y: 0, width: 9, height: 9 }] })).toBe("a second-order polynomial surface fitted to the regions marked as flat was subtracted, and a straight line fitted to these regions was subtracted from every scan line");
    expect(way({ lines: "match" })).toBe("the scan lines were aligned by the median of the differences between neighbouring lines");
    expect(way({})).toBe("");
    expect(aboutPictures([opened(flakes)])[0].text).toBe("The AFM image is simulated, an example that comes with Quantaplot.");
  });

  it("come back from saved work as they were, levelled anew", async () => {
    const p = opened({ ...flakes, width: 64, height: 64, data: Float32Array.from(flakes.data.slice(0, 4096)), others: undefined });
    relevel(p, { surface: "bow", lines: "level", flat: [{ x: 1, y: 2, width: 30, height: 40 }] });
    Object.assign(p, { area: { x: 3, y: 4, width: 20, height: 10 }, look: { ...p.look, colors: "viridis" } });
    const work: StoredWork = { traces: [], pictures: [await packPicture(p)], controls: {}, view: { group: "image", unit: "nm", normalise: "none", normaliseChosen: false }, structures: [], measure: undefined, micrograph: { tool: "level" } };
    const q = await unpackPicture(readWork(writeWork(work, "0.27.0")).pictures[0]);
    expect(q.raw).toEqual(p.raw);
    expect(q.data).toEqual(p.data);
    expect([q.level, q.area, q.look.colors, q.zUnit, q.channel, q.recorded.mode]).toEqual([p.level, p.area, "viridis", "nm", "Height", "tapping mode"]);
    expect(q.ground!.tilt).toEqual(p.ground!.tilt);
  });
});
