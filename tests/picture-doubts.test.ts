import { describe, expect, it } from "vitest";
import { crystalReport, patternReport, sizeText, xrdPeakReport } from "../src/core/diffracted";
import { runs } from "../src/core/docx";
import { recorded, searchSpots, squareOf, transformed } from "../src/core/diffraction";
import { elementsReport, explain } from "../src/core/elements";
import { KNOWN, ringsOf } from "../src/core/lattice";
import { autoLook, type Micrograph, type Rect } from "../src/core/micrograph";
import { latticeReport, nameRings, pictureFrom, ringReport, sizeReport, type Picture } from "../src/core/microscopy";
import { packPicture, pictureOf, unpackPicture } from "../src/core/pack";
import { findParticles, leftFor, SEARCH, type Search } from "../src/core/particles";
import { RADIATION } from "../src/core/powder";
import type { PatternFit } from "../src/core/powderfit";
import { peakWidth, sortedPeaks } from "../src/core/xrays";
import { scherrer } from "../src/core/xrdpeaks";
import { noise } from "./make";
import { balls, rows, type Ball } from "./make-micrographs";

/* What a picture or a pattern can't tell has to be said, and nothing may be left out of a mean without a word. */

const all = (m: { width: number; height: number }): Rect => ({ x: 0, y: 0, width: m.width, height: m.height });
const crystal = (name: string) => KNOWN.find((c) => c.name === name)!;
const picture = (m: Partial<Micrograph> & Pick<Micrograph, "data" | "width" | "height">, id = 1): Picture => {
  const whole: Micrograph = { name: "p", source: "", unit: "nm", pixel: 0.2, recorded: { method: "TEM" }, warnings: [], ...m };
  return pictureFrom(whole, id, autoLook(whole));
};
const searched = (m: Pick<Micrograph, "data" | "width" | "height">, o: Partial<Search> = {}, more: Partial<Micrograph> = {}, id = 1): Picture => {
  const search = { ...SEARCH, ...o };
  const { particles, ...found } = findParticles(m, all(m), search);
  return { ...picture({ ...m, ...more }, id), search, particles, found };
};
const cautions = (p: Picture[]) => sizeReport(p, "size", "none")!.cautions.join(" ");
const steps = (p: Picture[]) => sizeReport(p, "size", "none")!.steps.join(" ");
const method = (p: Picture[]) => sizeReport(p, "size", "none")!.written.method.map((s) => s.text).join(" ");

describe("particles that aren't counted", () => {
  // one in ten is so much darker that the level lies above the others
  const list = rows(9, 9, 60, (i) => (i % 9 === 4 ? 44 : 26));
  const faint = (): Pick<Micrograph, "data" | "width" | "height"> => {
    const [strong, weak] = [list.filter((b) => b.d === 44), list.filter((b) => b.d === 26)];
    const a = balls(540, 540, strong, { contrast: 0.75, noisy: 0.02, slope: 0, flat: true });
    const b = balls(540, 540, weak, { contrast: 0.12, noisy: 0.02, slope: 0, flat: true, seed: 9 });
    const ground = 0.5 * (a.data[0] + b.data[0]);
    return { ...a, data: Float32Array.from(a.data, (v, i) => v + b.data[i] - ground) };
  };

  it("are marked where they lie, with the reason, and the mean says what they would do", () => {
    const m = faint();
    const p = searched(m);
    const missed = list.filter((b) => !p.particles.some((q) => Math.hypot(q.x - b.x, q.y - b.y) < 8));
    expect(missed.length).toBeGreaterThan(50);
    const marks = p.found!.left.filter((l) => l.why === "faint");
    for (const b of missed) expect(marks.some((l) => Math.hypot(l.x - b.x, l.y - b.y) < 4 && Math.abs(l.size / b.d - 1) < 0.25)).toBe(true);
    expect(marks.length).toBe(missed.length);
    expect(steps([p])).toContain(`${missed.length} much fainter than the others`);
    expect(cautions([p])).toContain(`${missed.length} fainter spots weren\u2019t counted. They can be grain or dirt, but if they are particles, the mean is too large.`);
  });

  it("aren't made up where there are none", () => {
    for (const [d, noisy, seed] of [[24, 0.05, 1], [24, 0.6, 2], [40, 0.5, 1]] as const) {
      const p = searched(balls(480, 480, rows(6, 6, 80, () => d), { noisy, contrast: 0.5, seed }));
      expect(p.particles.length).toBeGreaterThanOrEqual(36);
      expect(leftFor(p.found, "faint")).toBe(0);
    }
  });

  it("include those outside a typed limit, which the methods name", () => {
    const p = searched(balls(540, 540, rows(9, 9, 60, (i) => 24 + (i % 9))), { least: 28, most: 31 });
    expect(leftFor(p.found, "small") + leftFor(p.found, "large") + p.particles.length).toBeGreaterThanOrEqual(81);
    expect(p.particles.every((q) => q.size >= 28 && q.size <= 31)).toBe(true);
    expect(steps([p])).toMatch(/Left out: \d+ smaller than 5\.6 nm and \d+ larger than 6\.2 nm\./);
    expect(method([p])).toContain("were excluded, as were particles smaller than 5.6 nm or larger than 6.2 nm.");
    // that was the wish of whoever typed it
    expect(cautions([p])).not.toContain("weren\u2019t counted");
  });
});

describe("large single particles among small ones", () => {
  const list: Ball[] = rows(9, 9, 80, (i) => (i % 11 === 5 ? 66 : 24));
  const m = balls(720, 720, list, { flat: true });
  it("aren't taken for clumps", () => {
    const f = findParticles(m, all(m), SEARCH);
    expect(f.particles.length).toBe(81);
    expect(f.particles.filter((p) => p.size > 55).length).toBe(list.filter((b) => b.d === 66).length);
    expect(leftFor(f, "clump")).toBe(0);
  });
  it("but heaps still are", () => {
    // seven as close as they go have the roundest outline of all heaps
    const heap: Ball[] = [{ x: 360, y: 360, d: 26 }, ...[0, 1, 2, 3, 4, 5].map((i) => ({ x: 360 + 24 * Math.cos((i * Math.PI) / 3), y: 360 + 24 * Math.sin((i * Math.PI) / 3), d: 26 }))];
    const h = balls(720, 720, [...rows(9, 9, 80, () => 26).filter((b) => Math.hypot(b.x - 360, b.y - 360) > 70), ...heap], { flat: true });
    const f = findParticles(h, all(h), SEARCH);
    expect(f.particles.some((p) => p.size > 40)).toBe(false);
    expect(leftFor(f, "clump")).toBe(1);
  });
  it("and what may be either is left out with a warning", () => {
    const block: Ball[] = Array.from({ length: 12 }, (_, i) => ({ x: 330 + 17 * (i % 4), y: 340 + 17 * Math.floor(i / 4), d: 30 }));
    const h = balls(720, 720, [...rows(9, 9, 80, () => 30).filter((b) => Math.hypot(b.x - 356, b.y - 357) > 90), ...block]);
    const p = searched(h);
    expect(p.particles.some((q) => q.size > 45)).toBe(false);
    expect(leftFor(p.found, "large")).toBe(1);
    expect(cautions([p])).toContain("1 large spot was left out, more than 2.5 times as wide as most particles. If it is a single one and not a heap, the mean is too small.");
  });
});

describe("the text about sizes", () => {
  const m = balls(400, 400, rows(5, 5, 80, () => 30));
  it("follows the choices that were made", () => {
    const plain = searched(m, { split: false, noClumps: false });
    expect(steps([plain])).toContain("Those that touch weren\u2019t cut apart.");
    expect(steps([plain])).toContain("What looks like several particles in one was measured as one.");
    expect(method([plain])).toBe("Particles on the micrographs were outlined by their contrast with the background, and the area-equivalent circular diameter was taken as the diameter of each. Particles cut off by the edge of the image were excluded.");
    expect(method([searched(m)])).toMatch(/touching particles were separated at the necks between them.* and aggregates were excluded\.$/);
  });

  it("counts only pictures that have a scale", () => {
    const [a, b] = [searched(m), searched(m, {}, { pixel: undefined }, 2)];
    expect(steps([a, b])).toContain("25 particles were outlined on a TEM micrograph");
  });

  it("says what is lost in the grain of a noisy picture", () => {
    const of = (noisy: number) => cautions([searched(balls(480, 480, rows(6, 6, 80, () => 40), { noisy, contrast: 0.5, seed: 1 }))]);
    expect(of(0.9)).toMatch(/The picture is noisy\. What is less than \d\d% as strong as most particles is lost in the grain, and so are round particles that are smaller/);
    expect(of(0.05)).not.toContain("noisy");
  });

  it("warns that close-packed particles come out too small", () => {
    const hex = (gap: number): Ball[] => Array.from({ length: 11 * 12 }, (_, i) => ({ x: (0.3 + (i % 11) + (Math.floor(i / 11) % 2) / 2) * gap * 40, y: (Math.floor(i / 11) + 0.6) * gap * 40 * 0.866, d: 40 * (1 + ((i * 7) % 5) / 75) }));
    const told = (gap: number) => cautions([searched(balls(440, 440, hex(gap), { noisy: 0.08, contrast: 0.6, slope: 0.05 }))]).includes("too small.");
    expect(told(1.05)).toBe(true);
    expect(told(1.35)).toBe(false);
  });
});

describe("a transform of a large picture", () => {
  it("is of the square that is drawn", () => {
    const n = 2600;
    const next = noise(2);
    // one crystal, away from the corner that used to be looked at
    const data = Float32Array.from({ length: n * n }, (_, i) => {
      const [x, y] = [i % n, Math.floor(i / n)];
      return 1000 + 40 * next() + (Math.hypot(x - 1900, y - 1900) < 260 ? 80 * Math.cos((2 * Math.PI * x * 0.02) / 0.35) : 0);
    });
    const p = picture({ data, width: n, height: n, pixel: 0.02 });
    const whole = squareOf(p, all(p));
    expect(whole).toEqual({ x: 276, y: 276, width: 2048, height: 2048 });
    const moved = { ...p, square: squareOf({ ...p, square: { x: 480, y: 480, width: 2100, height: 2100 } }, all(p)) };
    expect(moved.square.width).toBe(2048);
    const f = transformed(p, moved.square);
    expect(1 / f.step! / 0.02).toBeCloseTo(2048, 6);
    expect(searchSpots(f).some((s) => Math.abs(s.d / 0.35 - 1) < 0.02)).toBe(true);
  }, 20_000);
});

describe("a crystal that explains only some of what is there", () => {
  const p = picture({ data: new Uint8Array(100), width: 10, height: 10, pixel: 0.02, unit: "1/nm" });
  it("isn't said to be as expected for rings", () => {
    const ds = ringsOf(crystal("Au")).slice(0, 5).map((r) => r.d);
    const wrong = ringReport(p, nameRings(ds, ringsOf(crystal("CdSe, zinc blende"))), crystal("CdSe, zinc blende"), false)!;
    expect(wrong.written.result).toContain("2 of the 5 rings match CdSe, zinc blende.");
    expect(wrong.written.result).not.toContain("as expected");
    expect(wrong.cautions[0]).toContain("3 of the 5 rings don\u2019t fit CdSe, zinc blende.");
    const right = ringReport(p, nameRings(ds, ringsOf(crystal("Au"))), crystal("Au"), false)!;
    expect(right.written.result).toMatch(/^The electron diffraction pattern shows rings for lattice spacings of 0\.235 nm \(111\), .*, as expected for Au\.$/);
    expect(right.written.method.map((q) => q.text)).toEqual(["Lattice spacings were determined from the maxima in the rotational average of the diffraction pattern.", expect.stringMatching(/^Rings were indexed with the crystal structure of Au \(/)]);
    expect(right.cautions.join(" ")).not.toContain("don\u2019t fit");
  });

  it("isn't said to be as expected for spots", () => {
    const spot = (d: number, angle: number) => ({ d, angle, kx: Math.cos((angle * Math.PI) / 180) / d, ky: Math.sin((angle * Math.PI) / 180) / d, ratio: 9 });
    const spots = [spot(0.235, 0), spot(0.235, 70.5), spot(0.31, 20)];
    const solution = { crystal: crystal("Au"), zone: [1, -1, 0] as [number, number, number], planes: [[1, 1, 1], [1, 1, -1], null] as ([number, number, number] | null)[], hits: 2, offD: 0.2, offAngle: 0.1, scale: 1, worth: 3 };
    const read = { spots: spots.map((s, i) => ({ ...s, plane: solution.planes[i] })), solution, step: 0.02 };
    const r = latticeReport(p, read as unknown as Parameters<typeof latticeReport>[1])!;
    expect(r.written.result).toMatch(/2 of the 3 spots match Au along the \[1.*\] zone axis\.$/);
    // in Word, a direction isn't something to fill in
    expect(runs(r.written.result).filter((q) => q.gap)).toEqual([]);
    expect(runs("along [1\u03050 12] of [sample]").filter((q) => q.gap)).toEqual([{ text: "[sample]", gap: true }]);
    expect(r.cautions[0]).toContain("1 of the 3 spots doesn\u2019t fit Au.");
  });
});

describe("the middle of a faint pattern", () => {
  it("is said to come from the glow when it does", async () => {
    const n = 512;
    const next = noise(4);
    const data = Float32Array.from({ length: n * n }, (_, i) => {
      const v = 80 + 3000 * Math.exp(-Math.hypot((i % n) + 0.5 - 270, Math.floor(i / n) + 0.5 - 250) / 40);
      return Math.max(0, v + Math.sqrt(v) * next());
    });
    const p = picture({ data, width: n, height: n, pixel: 0.02, unit: "1/nm" });
    recorded(p);
    expect(p.centreBy).toBe("glow");
    const r = ringReport(p, [{ d: 0.35 }], null, false)!;
    expect(r.steps[0]).toContain("taken from the glow around the beam");
    expect(r.cautions[0]).toContain("too faint to find the middle");
    const spot = { kx: 2.9, ky: 0, d: 1 / 2.9, angle: 0, clear: 9 } as unknown as Parameters<typeof latticeReport>[1]["spots"][number];
    expect(latticeReport(p, { spots: [spot] })!.steps[0]).toBe("The middle of the diffraction pattern was taken from the glow around the beam.");
    // also after the work was saved and opened again
    expect((await unpackPicture(pictureOf(JSON.parse(JSON.stringify(await packPicture(p))), 0))).centreBy).toBe("glow");
  });
});

describe("a small peak on a high background of X-rays", () => {
  const x = Float64Array.from({ length: 2000 }, (_, i) => 0.01 * i);
  const made = (small: number, seed: number) => {
    const next = noise(seed);
    const bump = (e: number, at: number, high: number) => high * Math.exp(-4 * Math.LN2 * ((e - at) / peakWidth(at)) ** 2);
    return x.map((e) => {
      const v = (e < 0.1 ? 0 : 20000 * Math.exp(-e / 6) * (1 - Math.exp(-2 * e))) + bump(e, 8.63, 4e5) + bump(e, 5.897, small);
      return Math.max(0, Math.round(v + Math.sqrt(v) * next()));
    });
  };
  it("is told, although it isn't counted", () => {
    const { clear, shallow } = sortedPeaks(x, made(600, 1));
    expect(clear.map((p) => p.at.toFixed(1))).toEqual(["8.6"]);
    expect(shallow.map((p) => p.at.toFixed(1))).toEqual(["5.9"]);
    const r = elementsReport("s", explain(clear, ["Zn", "Mn"], 20, shallow));
    expect(r.cautions.join(" ")).toMatch(/The counts also rise a little at 5\.\d\d keV \(\d+ counts, \d+ times their uncertainty\)/);
    expect(r.steps[0]).toContain("by a tenth of the background or more");
  });
  it("isn't seen in a smooth background", () => {
    for (const seed of [1, 2, 3, 4]) expect(sortedPeaks(x, made(0, seed)).shallow).toHaveLength(0);
  });
});

describe("the size of crystals from narrow lines", () => {
  const Cu = RADIATION.Cu;
  const o = { K: 0.9, instrument: 0.1, known: false };
  const line = (width: number) => ({ at: 38, width, widthError: 0.001, error: 0.001, d: 2.36, mix: 0.5, share: 1, area: 1, height: 1 }) as unknown as Parameters<typeof xrdPeakReport>[1];

  it("is a limit that holds whatever the diffractometer adds", () => {
    // all of the width from small crystals: 0.9 x 0.154 nm / (0.11 degrees x cos 19)
    for (const width of [0.08, 0.1, 0.101, 0.11, 0.139]) {
      const most = (0.9 * 0.15406) / (((width * Math.PI) / 180) * Math.cos((19 * Math.PI) / 180));
      expect(scherrer(line(width), 1.5406, 0.1, 0.9)).toMatchObject({ limit: true });
      expect(scherrer(line(width), 1.5406, 0.1, 0.9).size).toBeCloseTo(most, 6);
      const said = Number(sizeText(line(width), Cu, o).replace("over ", ""));
      expect(said).toBeLessThanOrEqual(most);
      expect(said).toBeGreaterThan(0.88 * most);
    }
    const r = xrdPeakReport("gold", line(0.1), [], Cu, o);
    expect(r.written.result).toContain("a crystallite size of at least 84 nm");
    expect(r.written.method[0].text).toMatch(/with the Scherrer equation \(~\{K\} = 0\.9\)\. Where ~\{B\} is hardly larger than the instrumental broadening of 0\.1\u00b0, the size is a lower limit, calculated without a correction for it\.$/);
    expect(r.steps.join(" ")).toContain("The crystals are larger than that");
    expect(r.cautions.join(" ")).toMatch(/only a lower limit.*typical and not measured/);
  });

  it("tells how much it leans on the width typed for the diffractometer", () => {
    const known = { ...o, known: true };
    const all = (width: number) => xrdPeakReport("gold", line(width), [], Cu, known).cautions.join(" ");
    expect(all(0.15)).toContain("If the width typed for it is wrong by 10%, the size changes by about 16%.");
    expect(all(0.5)).toBe("");
  });

  it("comes with what was taken for the X-rays", () => {
    const guess = (first: number) => ({ first, guessed: true });
    const said = (first: number) => [xrdPeakReport("gold", line(0.5), [], guess(first), o), crystalReport("gold", [{ crystal: crystal("Au") }], [line(0.5)], [], guess(first), [30, 80])].map((r) => r.cautions.join(" "));
    for (const c of said(Cu.first)) expect(c).toContain("so copper was assumed");
    for (const c of said(0.5214)) expect(c).toMatch(/a wavelength of 0\.5214 \u00c5 was made up to turn q into angles/);
    expect(xrdPeakReport("gold", line(0.1), [], Cu, o).results.find((r) => r.name === "Crystallite size")!.value).toBe("over 84 nm");
  });

  it("goes for the fit of a whole pattern as well", () => {
    const known = (v: number, error: number) => ({ v, error });
    const fit: PatternFit = {
      x: Float64Array.of(30, 80), y: Float64Array.of(1, 1), total: Float64Array.of(1, 1), under: Float64Array.of(0, 0), residuals: Float64Array.of(0, 0),
      phases: [{ crystal: crystal("Au"), cell: [4.078, 4.078, 4.078, 90, 90, 90], cellErrors: [0.001, 0, 0, 0, 0, 0], width: known(0, 0.0001), limit: 0.00108, instrument: 0.00108, share: known(1, 0), part: Float64Array.of(1, 1), lines: [] }],
      B: known(0.5, 0), rwp: 0.05, expected: 0.05, alike: 0, radiation: { first: 0.5214, guessed: true },
    };
    const r = patternReport("gold", fit, { crystals: [crystal("Au")], range: [30, 80], terms: 4, instrument: 0.1, height: false, strain: false, loose: true }, o);
    const text = JSON.stringify(r);
    expect(r.written.result).toContain("a crystallite size of over 83 nm");
    expect(text).not.toMatch(/Infinity|NaN/);
    // free strengths take the place of the motion of the atoms, which is held then
    expect(text).toContain("was held at B = 0.5");
    expect(text).not.toContain("one overall displacement parameter");
    // with intensities that are free it is no Rietveld refinement
    expect(text).not.toContain("Rietveld");
    expect(r.written.result).toMatch(/^A Pawley fit of the XRD pattern of gold \(/);
    expect(r.written.method.map((m) => m.text).slice(0, 2)).toEqual([
      expect.stringMatching(/^XRD patterns were fitted by the Pawley method, with freely refined reflection intensities and peak positions from the unit cell \(Au: .*\), over a polynomial background\.$/),
      expect.stringMatching(/^The unit cell and the peak widths were refined\. Thompson/),
    ]);
    // so that it stands at an edge says nothing
    const edge = (loose: boolean) => patternReport("gold", { ...fit, B: known(6, 0) }, { crystals: [crystal("Au")], range: [30, 80], terms: 4, instrument: 0.1, height: false, strain: false, loose }, o).cautions.join(" ");
    expect([true, false].map((loose) => edge(loose).includes("at the edge of what is possible"))).toEqual([false, true]);
    // copper can't reach that far
    expect(text).toContain("a wavelength of 0.5214 \u00c5 was made up");
    expect(text).not.toContain("copper was assumed");
  });
});
