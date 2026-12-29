import { describe, expect, test } from "vitest";
import { peaksDown, quiet, runPeaks, type Integration } from "../src/core/chromatogram";
import { renderFigure, type FigureOptions } from "../src/core/figure";
import { forSheet } from "../src/core/labels";
import { relate } from "../src/core/relations";
import { across, drifting, integrated, likeliest, peakNear, peakTable, runReport, runRows, saidDown, sameIn, sharedPeaks } from "../src/core/runs";
import { conditionsFrom, describeTaking } from "../src/core/series";
import type { Spectrum } from "../src/core/types";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { exampleRuns } from "../src/example";
import { noise } from "./make";
import { run, type Peak } from "./make-runs";

const SUIT: Integration = { parting: "suit", least: 1 };
const trace = (p: { x: Float64Array; y: Float64Array }, more: Partial<Spectrum> = {}): Spectrum => ({ ...p, name: "Run", source: "run.cdf", kind: "chrom", xUnit: "min", yUnit: "mAU", warnings: [], ...more });
/** How far `a` is from `b`, in %. */
const off = (a: number, b: number) => (100 * Math.abs(a - b)) / b;

describe("finding the peaks of a run", () => {
  test("a peak alone has the area, time and width that it was made with", () => {
    const [p, ...more] = runPeaks(run([{ t: 4, area: 600, sigma: 0.05 }]), SUIT);
    expect(more).toEqual([]);
    expect(off(p.area, 600)).toBeLessThan(0.5);
    expect(p.t).toBeCloseTo(4, 3);
    expect(off(p.half!, 2 * Math.sqrt(2 * Math.log(2)) * 0.05)).toBeLessThan(1);
    expect(off(p.height, 600 / (60 * 0.05 * Math.sqrt(2 * Math.PI)))).toBeLessThan(0.5);
    expect(p.joined).toEqual([false, false]);
    expect(p.flat).toBe(false);
  });

  test("noise, drift and a step in the signal don't change the areas much", () => {
    const made: Peak[] = [{ t: 2, area: 300, sigma: 0.03 }, { t: 3.5, area: 80, sigma: 0.04 }, { t: 6, area: 900, sigma: 0.07 }];
    for (const [seed, under] of [[1, (t: number) => 5 + 0.9 * t], [2, (t: number) => 3 * Math.sin(t / 4)], [3, (t: number) => (t > 5 ? 2 : 0)]] as const) {
      const found = runPeaks(run(made, { noise: 0.15, under, seed }), SUIT);
      expect(found.map((p) => p.t.toFixed(1))).toEqual(["2.0", "3.5", "6.0"]);
      found.forEach((p, i) => expect(off(p.area, made[i].area)).toBeLessThan(3));
    }
  });

  test("the baseline of a gradient isn't taken for the end of a peak, nor for a neighbour", () => {
    // it climbs by 20 mAU until 15 min, and falls back
    const under = (t: number) => (t < 15 ? 20 * (t / 15) ** 1.6 : 20 * Math.exp(-(((t - 15) / 1.2) ** 2)));
    const peaks = [[3.5, 1500], [6.2, 4000], [8.6, 400], [11.3, 6000], [13.6, 900]].map(([t, area]) => ({ t, area, sigma: 0.05, tail: 0.02 }));
    const found = runPeaks(run(peaks, { to: 20, noise: 0.05, under }), SUIT);
    for (const p of peaks) {
      const q = found.find((f) => Math.abs(f.t - p.t) < 0.1)!;
      expect(Math.abs(q.area / p.area - 1), `at ${p.t}`).toBeLessThan(0.05);
      expect(q.to - q.from).toBeLessThan(1);
    }
  });

  test("a run that is full of peaks loses none, and no area", () => {
    const row = (many: number, first: number, apart: number, sigma: number, tail = 0): Peak[] => Array.from({ length: many }, (_, i) => ({ t: first + apart * i, area: 60 * sigma * Math.sqrt(2 * Math.PI) * [100, 30, 60, 15, 80][i % 5], sigma, tail }));
    // five peaks with a resolution of 6 in 7 min, eight that nearly touch, one that takes up a whole trace, two broad ones as from a GPC, and forty in a GC run
    for (const [peaks, to] of [[row(5, 1.5, 1, 0.08), 7], [row(5, 1.5, 1, 0.08, 0.04), 7], [row(8, 0.3, 0.48, 0.08), 4], [row(1, 1.2, 1, 0.3), 3], [row(2, 5, 3, 0.35), 12], [row(40, 1, 0.46, 0.03, 0.01), 20]] as const) {
      for (const noise of [0, 0.05]) {
        const found = runPeaks(run([...peaks], { to, noise }), SUIT);
        expect(found.map((p) => p.t.toFixed(1)), `${peaks.length} in ${to} min`).toEqual(peaks.map((p) => (p.t + (found[0].t - peaks[0].t)).toFixed(1)));
        found.forEach((p, i) => expect(off(p.area, peaks[i].area)).toBeLessThan(2.5));
      }
    }
  });

  test("waves of the baseline are no peaks, with peaks among them or without", () => {
    const peaks = [3, 5, 8, 11, 12, 16].map((t) => ({ t, area: 100, sigma: 0.05 }));
    for (const period of [0.25, 0.5, 1]) {
      const under = (t: number) => Math.sin((2 * Math.PI * t) / period);
      expect(runPeaks(run(peaks, { to: 20, noise: 0.05, under }), SUIT)).toHaveLength(6);
      expect(runPeaks(run([], { to: 20, noise: 0.05, under }), SUIT)).toEqual([]);
    }
  });

  test("a tail belongs to its peak", () => {
    const [p] = runPeaks(run([{ t: 4, area: 600, sigma: 0.04, tail: 0.08 }], { noise: 0.05 }), SUIT);
    expect(off(p.area, 600)).toBeLessThan(2.5);
    expect((p.low![1] - p.low![0]) / (2 * (p.t - p.low![0]))).toBeGreaterThan(1.4);
  });

  test("peaks of one size that overlap share a line, and are parted where the trace is lowest", () => {
    const [a, b] = runPeaks(run([{ t: 4, area: 600, sigma: 0.05 }, { t: 4.2, area: 600, sigma: 0.05 }]), SUIT);
    expect(a.joined).toEqual([false, true]);
    expect(b.joined).toEqual([true, false]);
    expect(a.to).toBe(b.from);
    expect(a.to).toBeCloseTo(4.1, 2);
    expect(off(a.area + b.area, 1200)).toBeLessThan(0.5);
    expect(off(a.area, 600)).toBeLessThan(0.5);
    // on lines of their own, both lose what is under the valley
    const own = runPeaks(run([{ t: 4, area: 600, sigma: 0.05 }, { t: 4.2, area: 600, sigma: 0.05 }]), { ...SUIT, parting: "valley" });
    expect(own[0].area).toBeLessThan(a.area);
    expect(own[0].base[1]).toBeGreaterThan(5);
  });

  test("a small peak on the tail of a large one gets a line of its own, unless a drop is asked for", () => {
    const made = run([{ t: 3, area: 20000, sigma: 0.04, tail: 0.15 }, { t: 4, area: 200, sigma: 0.04 }]);
    const [large, small] = runPeaks(made, { ...SUIT, least: 0.05 });
    // a straight line over a bent tail takes a little off it
    expect(off(small.area, 200)).toBeLessThan(8);
    const dropped = runPeaks(made, { parting: "drop", least: 0.05 });
    expect(dropped[1].area).toBeGreaterThan(1.2 * 200);
    // nothing is counted twice or lost
    expect(off(large.area + small.area, dropped[0].area + dropped[1].area)).toBeLessThan(1);
  });

  test("a peak that the detector cut off is one peak, also with ripple or a glitch on its top", () => {
    const made = run([{ t: 3, area: 60000, sigma: 0.05, tail: 0.05 }, { t: 6, area: 300, sigma: 0.05 }], { cut: 1000 });
    const rough = { x: made.x, y: made.y.map((v, i) => (v >= 1000 ? v - 0.4 * Math.abs(Math.sin(i / 3)) : v)) };
    const glitch = { x: made.x, y: made.y.map((v, i) => (i === 912 || i === 913 ? 700 : v)) };
    for (const p of [made, rough, glitch]) {
      const found = runPeaks(p, SUIT);
      expect(found.map((q) => q.flat)).toEqual([true, false]);
      expect(found[0].t).toBeGreaterThan(2.95);
      expect(found[0].t).toBeLessThan(3.2);
      expect(off(found[1].area, 300)).toBeLessThan(1);
    }
    // a narrow peak has few readings at its top, but none that are cut
    expect(runPeaks(run([{ t: 3, area: 100, sigma: 0.012 }]), SUIT)[0].flat).toBe(false);
  });

  test("the smallest peak to list is a share of the tallest that is whole, and a range can be set", () => {
    const made = run([{ t: 1, area: 90000, sigma: 0.05 }, { t: 4, area: 1000, sigma: 0.05 }, { t: 6, area: 30, sigma: 0.05 }], { cut: 2000 });
    expect(runPeaks(made, SUIT)).toHaveLength(3);
    expect(runPeaks(made, { ...SUIT, least: 5 })).toHaveLength(2);
    expect(runPeaks(made, { ...SUIT, range: [3, 10] }).map((p) => p.t.toFixed(0))).toEqual(["4", "6"]);
  });

  test("limits set by hand take the place of the peaks between them", () => {
    const made = run([{ t: 4, area: 600, sigma: 0.05 }, { t: 4.2, area: 300, sigma: 0.05 }, { t: 7, area: 100, sigma: 0.05 }]);
    const found = runPeaks(made, { ...SUIT, hand: [[3.7, 4.5]] });
    expect(found.map((p) => p.hand ?? false)).toEqual([true, false]);
    expect(off(found[0].area, 900)).toBeLessThan(0.5);
    // where nothing rises there is no peak
    expect(runPeaks(made, { ...SUIT, hand: [[5, 6]] }).some((p) => p.hand)).toBe(false);
  });

  test("a trace without peaks, or with next to no readings, has none", () => {
    expect(runPeaks({ x: Float64Array.from([1, 2, 3]), y: Float64Array.from([1, 2, 1]) }, SUIT)).toEqual([]);
    expect(runPeaks(run([]), SUIT)).toEqual([]);
    const only = runPeaks(run([], { noise: 1 }), SUIT);
    expect(only.length).toBeLessThan(3);
  });

  test("the noise is read beside the peak, where nothing comes out", () => {
    const made = run([{ t: 4, area: 600, sigma: 0.05 }], { noise: 0.5, under: (t) => 2 * t });
    const [p] = runPeaks(made, SUIT);
    const h = quiet(made)(p)!;
    expect(h.from >= p.to || h.to <= p.from).toBe(true);
    expect(h.to - h.from).toBeCloseTo(20 * p.half!, 1);
    // the drift is taken off, or it would be nearly 5 more
    expect(h.h).toBeGreaterThan(1.5);
    expect(h.h).toBeLessThan(4);
  });

  test("a peak that points down is no noise", () => {
    const peaks = [{ t: 4, area: 600, sigma: 0.05 }, { t: 8, area: 400, sigma: 0.05 }];
    const dips = [{ t: 2.5, area: -300, sigma: 0.07 }, { t: 6, area: -400, sigma: 0.07 }];
    const read = (all: Peak[]) => {
      const made = run(all, { noise: 0.5 });
      return runPeaks(made, SUIT).map((p) => quiet(made)(p)!.h);
    };
    const [plain, beside] = [read(peaks), read([...peaks, ...dips])];
    expect(beside).toHaveLength(2);
    beside.forEach((h, i) => expect(h).toBeLessThan(1.3 * plain[i]));
    // a broad peak needs a longer stretch than these dips leave, so there is no number, and the working says why
    const broad = trace(run([{ t: 1, area: 200, sigma: 0.03 }, { t: 1.6, area: 200, sigma: 0.03 }, { t: 4, area: 2000, sigma: 0.2 }, ...[6, 7.5, 9].map((t) => ({ t, area: -400, sigma: 0.07 }))], { noise: 0.2 }));
    const rows = runRows(broad, SUIT);
    const row = peakNear(rows, 4)!;
    expect(row.noise).toBeUndefined();
    expect(runReport(broad, rows, row, SUIT).steps.join(" ")).toContain("no signal-to-noise ratio, because");
    expect(rows[0].noise!.ratio).toBeGreaterThan(50);
  });

  test("a deep dip neither hides the peaks beside it nor lends them its depth", () => {
    const high = (t: number, height: number, sigma: number): Peak => ({ t, area: 60 * height * sigma * Math.sqrt(2 * Math.PI), sigma });
    // a refractive index detector: the solvent goes forty times deeper than the peaks are high, and comes back slowly
    const peaks = [high(2, 500, 0.06), high(5, 350, 0.08), high(5.6, 900, 0.08), high(7, 480, 0.1)];
    const back = (t: number) => (t > 4 ? -300 * (1 - Math.exp(-(t - 4) / 0.1)) * Math.exp(-(t - 4) / 0.4) : 0);
    const made = run([...peaks, high(4, -4e4, 0.08)], { to: 14, noise: 0.5, under: back });
    const found = runPeaks(made, SUIT);
    expect(found.map((p) => p.t.toFixed(1))).toEqual(["2.0", "5.0", "5.6", "7.0"]);
    // the first one behind it stands on the way back, so its area has a mark
    expect(found.map((p) => Boolean(p.tip))).toEqual([false, true, false, false]);
    found.forEach((p, i) => expect(off(p.area, peaks[i].area)).toBeLessThan(p.tip ? 15 : 1));
    found.forEach((p) => expect(quiet(made)(p)!.h).toBeLessThan(10));

    // a polymer before two dips of the solvent: what lies between them is no peak
    const polymer = high(6.5, 7, 0.35);
    const [own, ...others] = runPeaks(run([polymer, high(10, -3, 0.2), high(11.6, -1.1, 0.3)], { to: 20, noise: 0.003 }), SUIT);
    expect(off(own.area, polymer.area)).toBeLessThan(2);
    others.forEach((p) => expect(p.area).toBeLessThan(0.02 * own.area));

    // one that runs into the dip is measured from the level before it, with a mark
    const [cut] = runPeaks(run([high(3.6, 500, 0.08), high(4, -4e4, 0.08)], { to: 8, noise: 0.5 }), SUIT);
    expect(cut.t).toBeCloseTo(3.6, 1);
    expect(cut.height).toBeLessThan(600);
    expect(cut.tip).toBe(true);

    // a weak peak far from a dip is found just as without it
    const weak = high(6, 8, 0.05);
    const [alone, far] = [[weak], [weak, high(2, -2e4, 0.05)]].map((all) => runPeaks(run(all, { noise: 1 }), SUIT));
    expect(far.map((p) => p.t.toFixed(1))).toEqual(["6.0"]);
    expect(off(far[0].area, alone[0].area)).toBeLessThan(5);

    // where all peaks point down, what lies between them is the baseline
    const down = run([80, 30, 60, 45, 90, 40, 50, 60, 70, 30].map((h, i) => high(2 + 0.4 * i, -h, 0.05)), { to: 8, noise: 0.05 });
    expect(runPeaks(down, SUIT)).toEqual([]);
    expect(peaksDown(down)).toHaveLength(10);
  });
});

describe("what the table of a run says", () => {
  const made: Peak[] = [{ t: 3, area: 300, sigma: 0.04 }, { t: 3.3, area: 500, sigma: 0.045 }, { t: 6, area: 200, sigma: 0.08 }];
  const t = trace(run(made, { noise: 0.02 }));

  test("plates, symmetry, resolution, retention and shares follow the pharmacopoeia", () => {
    const rows = runRows(t, { ...SUIT, dead: 1.5 });
    expect(rows).toHaveLength(3);
    // a Gaussian has (t/\u03c3)\u00b2 plates
    rows.forEach((r, i) => expect(off(r.plates!, (made[i].t / made[i].sigma) ** 2)).toBeLessThan(2.5));
    for (const r of rows) expect(r.tailing!).toBeCloseTo(1, 1);
    const w = (s: number) => 2 * Math.sqrt(2 * Math.log(2)) * s;
    expect(off(rows[1].resolution!, (1.18 * 0.3) / (w(0.04) + w(0.045)))).toBeLessThan(2);
    expect(rows[0].resolution).toBeUndefined();
    expect(rows[2].k).toBeCloseTo(3, 2);
    expect(rows[1].alpha).toBeCloseTo((3.3 - 1.5) / 1.5, 2);
    expect(rows.map((r) => r.share!.toFixed(0))).toEqual(["30", "50", "20"]);
    expect(rows.every((r) => r.noise!.ratio > 100)).toBe(true);
  });

  test("a name goes to the nearest peak, once, and a peak that is left out has no share", () => {
    const rows = runRows(t, { ...SUIT, names: [{ t: 3.01, name: "A" }, { t: 3.29, name: "B" }, { t: 5, name: "nobody" }], out: [6.02] });
    expect(rows.map((r) => r.name)).toEqual(["A", "B", undefined]);
    expect(rows.map((r) => r.out)).toEqual([false, false, true]);
    expect(rows[2].share).toBeUndefined();
    expect(rows[0].share! + rows[1].share!).toBeCloseTo(100, 6);
    // the same name for two times goes to the one that is nearer
    expect(runRows(t, { ...SUIT, names: [{ t: 3.04, name: "A" }, { t: 3.3, name: "A" }] }).map((r) => r.name)).toEqual([undefined, "A", undefined]);
  });

  test("the peaks of the instrument stand beside those found here, and lend them their names", () => {
    const rows = runRows({ ...t, integrated: [{ t: 3.302, area: 480, name: "Caffeine" }, { t: 8, area: 5 }] }, SUIT);
    expect(rows.map((r) => r.maker?.area)).toEqual([undefined, 480, undefined]);
    expect(rows[1].name).toBe("Caffeine");
  });

  test("the working can be followed with a calculator", () => {
    const o = { ...SUIT, dead: 1.5, column: 150 };
    const rows = runRows(t, o);
    const r = runReport(t, rows, rows[1], o);
    const text = r.steps.join("\n");
    const n = /5\.54 \u00d7 \(([\d.]+) \/ ([\d.]+)\)\^\{2\} = ([\d.]+)/.exec(text)!.slice(1).map(Number);
    expect(off(5.54 * (n[0] / n[1]) ** 2, n[2])).toBeLessThan(0.2);
    const h = /H = L\/N = 150 mm \/ ([\d.]+) = ([\d.]+) \u03bcm/.exec(text)!.slice(1).map(Number);
    expect(off(150000 / h[0], h[1])).toBeLessThan(1);
    const s = /1\.18 \u00d7 \(([\d.]+) \u2212 ([\d.]+)\) \/ \(([\d.]+) \+ ([\d.]+)\) = ([\d.]+)\./.exec(text)!.slice(1).map(Number);
    expect(off((1.18 * (s[0] - s[1])) / (s[2] + s[3]), s[4])).toBeLessThan(1);
    expect(r.sources).toHaveLength(2);
    expect(r.written.result).toMatch(/^Run: The peak at 3\.30 min has an area of/);
    expect(r.written.method.map((m) => m.text)).toEqual([
      "Peaks were integrated above straight baselines, drawn between the points where the chromatogram becomes level. Overlapping peaks were separated by a perpendicular drop at the valley, above a common baseline. Small peaks on the tail of a peak more than ten times higher were integrated above a line of their own (tangent skim).",
      "Plate numbers and resolution were calculated from the peak widths at half height, and symmetry factors from the widths at 5% of the peak height.",
    ]);
    const only = (more: object) => runReport(t, rows, { ...rows[1], ...more }, o).written.method[1].text;
    expect(only({ plates: undefined, tailing: undefined })).toBe("Resolution was calculated from the peak widths at half height.");
    expect(only({ resolution: undefined, tailing: undefined })).toBe("Plate numbers were calculated from the peak widths at half height.");
    expect(only({ plates: undefined, resolution: undefined })).toBe("Symmetry factors were calculated from the widths at 5% of the peak height.");
    expect(integrated("drop", false)).toMatch(/a perpendicular drop at the valley, above a common baseline\.$/);
    expect(integrated("valley", true)).toMatch(/ Overlapping peaks were integrated from valley to valley, each above a baseline of its own\. Some integration limits were set by hand\.$/);
    expect(r.cautions).toEqual([]);
  });

  test("it says when an area can't be trusted", () => {
    const say = (p: ReturnType<typeof run>, i = 0, more: Partial<Spectrum> = {}) => {
      const s = trace(p, more);
      const rows = runRows(s, SUIT);
      return runReport(s, rows, rows[i], SUIT).cautions.join(" ");
    };
    expect(say(run([{ t: 3, area: 60000, sigma: 0.05 }], { cut: 1000 }))).toContain("cut off");
    expect(say(run([{ t: 3, area: 600, sigma: 0.05 }, { t: 3.2, area: 600, sigma: 0.05 }]), 1)).toContain("not fully separated");
    expect(say(run([{ t: 3, area: 600, sigma: 0.05 }, { t: 3.15, area: 600, sigma: 0.05 }]), 1)).toContain("A neighbour is in the way");
    expect(say(run([{ t: 3, area: 60, sigma: 0.05 }], { under: (t) => 4 * t }))).toContain("The baseline drifts under this peak");
    expect(say(run([{ t: 3, area: 600, sigma: 0.05 }], { step: 1 / 20 }))).toMatch(/Only \d+ readings/);
    expect(say(run([{ t: 3, area: 600, sigma: 0.05 }]), 0, { integrated: [{ t: 3, area: 400 }] })).toContain("differs by more than 10%");
  });

  test("it says which peaks point down, and takes no valley, drift or wave for one", () => {
    const say = (peaks: Peak[], o: Parameters<typeof run>[1] = {}) => saidDown(trace(run(peaks, { noise: 0.05, to: 12, ...o })), SUIT);
    const up: Peak[] = [{ t: 3, area: 600, sigma: 0.05 }, { t: 9, area: 300, sigma: 0.05 }];
    expect(say([...up, { t: 6, area: -200, sigma: 0.05 }])).toBe("1 peak points down, at 6.00 min, and isn\u2019t in the table. To measure it, multiply the curve by \u22121 under \u201cPrepare the data\u201d.");
    expect(say([{ t: 6, area: -200, sigma: 0.05 }, { t: 3.2, area: -500, sigma: 0.05 }])).toMatch(/^2 peaks point down, at 3\.20 and 6\.00 min, and aren\u2019t in the table\. To measure them/);
    // right behind one that points up
    expect(say([...up, { t: 3.25, area: -300, sigma: 0.05 }])).toContain("at 3.25 min");
    // one that is lower than the smallest peak of the table
    expect(say([...up, { t: 6, area: -3, sigma: 0.05 }])).toBe("");
    expect(say([...up, { t: 3.2, area: 500, sigma: 0.05 }, { t: 9.15, area: 200, sigma: 0.05 }])).toBe("");
    expect(say(up, { under: (t) => 30 * Math.cos(t / 2) })).toBe("");
    expect(say(up, { under: (t) => Math.sin(6 * t) })).toBe("");
    expect(say([])).toBe("");
  });

  test("a peak beside one that points down has its own area, not what lies above the tip of the other", () => {
    const first = (o: Parameters<typeof run>[1], ...dips: Peak[]) => {
      const t = trace(run([{ t: 3, area: 600, sigma: 0.05 }, { t: 9, area: 300, sigma: 0.05 }, ...dips], { noise: 0.05, to: 12, ...o }));
      const rows = runRows(t, SUIT);
      const row = rows.find((r) => Math.abs(r.t - 3) < 0.05)!;
      return { row, off: Math.abs(row.area / 600 - 1), cautions: runReport(t, rows, row, SUIT).cautions.join(" ") };
    };
    for (const share of [0.05, 0.1, 0.3]) for (const at of [2.65, 3.35]) expect(first({}, { t: at, area: -600 * share, sigma: 0.05 }).off).toBeLessThan(0.015);
    // so near that they take something off each other
    const near = first({}, { t: 3.25, area: -60, sigma: 0.05 });
    expect(near.off).toBeLessThan(0.05);
    expect(near.cautions).toContain("This peak runs into one that points down, at 3.25 min.");
    // where it can't be told, it says so
    const both = first({}, { t: 2.7, area: -60, sigma: 0.05 }, { t: 3.3, area: -60, sigma: 0.05 });
    expect(drifting(both.row)).toBe(true);
    expect(both.cautions).toContain("The trace dips at an end of this peak");
    // nothing changes without a dip, on a slope or before a step
    for (const o of [{}, { under: (t: number) => 5 * t }, { under: (t: number) => 5 / (1 + Math.exp(-(t - 4) / 0.05)) }]) expect(first(o).cautions).not.toMatch(/dips|points down/);
  });

  test("weak peaks come out right on average, and not a little too small", () => {
    // so many times higher than the readings scatter: signal-to-noise ratios of about 30, 10 and 5
    for (const [times, tail, most] of [[100, 0.06, 0.01], [30, 0, 0.015], [30, 0.06, 0.015], [15, 0, 0.03]] as const) {
      const clean = run([{ t: 3, area: 100, sigma: 0.05, tail }], { to: 6 });
      const share = Array.from({ length: 25 }, (_, seed) => runPeaks(run([{ t: 3, area: 100, sigma: 0.05, tail }], { to: 6, noise: Math.max(...clean.y) / times, seed: seed + 1 }), SUIT).find((p) => Math.abs(p.t - 3) < 0.1)!.area / 100);
      expect(Math.abs(share.reduce((a, v) => a + v, 0) / share.length - 1)).toBeLessThan(most);
    }
  });

  test("on slow waves the baseline is read at the ends of a weak peak, not further out", () => {
    // the waves are eight widths long, so two widths beside a peak on top of one they have fallen far below it
    const under = (t: number) => 2 * Math.sin(2 * Math.PI * t);
    const small = [7.25, 9.25, 10.25, 11.25, 13.25, 16.25].map((t) => ({ t, area: 830, sigma: 0.052, tail: 0.02 }));
    for (const tall of [[], [{ t: 4.2, area: 25000, sigma: 0.052, tail: 0.02 }]]) {
      const found = runPeaks(run([...tall, ...small], { to: 20, noise: 0.05, under }), SUIT);
      for (const p of small) expect(off(found.find((q) => Math.abs(q.t - p.t) < 0.1)!.area, p.area), `${tall.length} tall, at ${p.t}`).toBeLessThan(3);
    }
  });

  test("weak peaks come out right too where the noise has a memory, as with the response time of a detector", () => {
    // it wanders much further than single readings scatter, as waves do, but it isn't smooth
    const at = [0.9, 1.7, 2.6, 3.4];
    const { x, y } = run(at.map((t) => ({ t, area: 100, sigma: 0.05 })), { to: 4.2 });
    const errors = Array.from({ length: 25 }, (_, seed) => {
      const next = noise(seed + 1);
      let held = 0;
      const found = runPeaks({ x, y: y.map((v) => v + (held = 0.72 * held + 0.69 * (13.3 / 30) * next())) }, SUIT);
      return at.map((t) => (found.find((p) => Math.abs(p.t - t) < 0.1)?.area ?? 0) / 100 - 1);
    }).flat();
    expect(Math.abs(errors.reduce((a, v) => a + v, 0) / errors.length)).toBeLessThan(0.01);
  });

  test("the table can be copied with names, times, areas and shares, as numbers", () => {
    const t = trace(run([{ t: 1, area: 9000, sigma: 0.02 }, { t: 3, area: 167900, sigma: 0.05 }, { t: 6, area: 1700, sigma: 0.05 }]));
    const rows = runRows(t, { ...SUIT, least: 0.1, names: [{ t: 3, name: "Product" }], out: [1] });
    const { head, body } = peakTable(t, rows);
    expect(head.slice(0, 5)).toEqual(["Name", "t_{R} (min)", "Area (mAU\u00b7s)", "Area %", "Height (mAU)"]);
    expect(head).not.toContain("k");
    expect(body.map((r) => [...r.slice(0, 2), r[3], r.at(-1)])).toEqual([["", "1.000", "", "not counted"], ["Product", "3.000", "99.00", ""], ["", "6.000", "1.00", ""]]);
    // 1.679 \u00d7 10\u2075 is no 1.679 \u00d7 105
    expect(Number(forSheet(body[1][2])) / 167900).toBeCloseTo(1, 2);
    const r = runReport(t, rows, rows[1], SUIT);
    expect(r.results.slice(1, 3)).toMatchObject([{ name: "Area" }, { name: "Share of all areas", value: "99.00%", note: "of all 2 peaks that count" }]);
    expect(r.results[1]).not.toHaveProperty("note");
    expect(runReport(t, rows, rows[0], SUIT).results.map((q) => q.name)).not.toContain("Share of all areas");
  });

  test("cells keep their powers of ten and their signs in a spreadsheet", () => {
    expect(["1.679 \u00d7 10^{5}", "\u22122.5 \u00d7 10^{\u22126}", "\u22123.20", "0.440", "(1.2 \u00b1 0.3) \u00d7 10^{\u22125}", "> 2.1 \u00d7 10^{5}", "D, 10^{\u221210} m^{2}/s", "Q_{1}, CO_{2}", ""].map(forSheet)).toEqual(["1.679e5", "-2.5e-6", "-3.20", "0.440", "(1.2 \u00b1 0.3) \u00d7 10^\u22125", "> 2.1 \u00d7 10^5", "D, 10^\u221210 m2/s", "Q1, CO2", ""]);
  });

  test("a height that was cut off has no plates, symmetry or resolution", () => {
    const [a, b] = runRows(trace(run([{ t: 3, area: 60000, sigma: 0.05 }, { t: 5, area: 200, sigma: 0.05 }], { cut: 1000 })), SUIT);
    expect([a.plates, a.tailing, b.resolution]).toEqual([undefined, undefined, undefined]);
    expect(b.plates).toBeGreaterThan(1000);
  });
});

describe("one peak in several runs", () => {
  const runs = [100, 103, 97].map((area, i) => ({ name: `Run ${i + 1}`, rows: runRows(trace(run([{ t: 4 + 0.01 * i, area, sigma: 0.05 }, { t: 7, area: 50, sigma: 0.05 }])), { ...SUIT, names: [{ t: 4, name: "A" }] }) }));

  test("the mean and the relative standard deviation", () => {
    const a = across(runs, 4, "A")!;
    expect(a.mean.t).toBeCloseTo(4.01, 3);
    expect(a.mean.area).toBeCloseTo(100, 0);
    expect(a.rsd!.area).toBeCloseTo(3, 1);
    expect(across(runs, 9)).toBeNull();
    expect(across(runs.slice(0, 1), 4)!.rsd).toBeUndefined();
  });

  test("peaks are matched by name first, then by time", () => {
    expect(sameIn(runs[0].rows, 7, "A")!.t).toBeCloseTo(4, 2);
    expect(sameIn(runs[0].rows, 7.02)!.t).toBeCloseTo(7, 2);
    expect(peakNear(runs[0].rows, 5.5)).toBeUndefined();
    const shared = sharedPeaks(runs.map((r) => r.rows));
    expect(shared.map((c) => [c.name, c.runs])).toEqual([["A", 3], [undefined, 3]]);
    expect(likeliest(shared, 3)!.name).toBe("A");
    // two peaks of one run are never taken for the same
    const close = runRows(trace(run([{ t: 10, area: 100, sigma: 0.015 }, { t: 10.08, area: 90, sigma: 0.015 }], { to: 14 })), SUIT);
    expect(sharedPeaks([close, close]).map((c) => c.runs)).toEqual([2, 2]);
  });

  test("a calibration from the simulated standards gives back what is in the tea", () => {
    const all = exampleRuns();
    const said = conditionsFrom(all.map((t) => t.name))!;
    expect([said.what, said.unit, ...said.values]).toEqual(["concentration", "mg/L", 10, 25, 50, 75, 100, undefined]);
    const areas = all.map((t) => peakNear(runRows(t, SUIT), 5.4)!.area);
    const taken = describeTaking(all, { take: "peak", at: 5.4, called: "caffeine" });
    expect(taken).toMatchObject({ label: "Area of caffeine (mAU\u00b7s)", words: "the area of caffeine", peak: true });
    const r = relate({ readings: areas.slice(0, 5).map((y, i) => ({ name: all[i].name, x: said.values[i]!, y })), unknown: [{ name: "Tea", y: areas[5], expected: 41.7 }], what: "concentration", unit: "mg/L", taken, relation: "line" });
    if (typeof r === "string") throw new Error(r);
    const tea = r.report!.results.find((q) => q.name === "Tea")!;
    expect(off(parseFloat(tea.value), 41.7)).toBeLessThan(3);
    expect(tea.note).toMatch(/^95%: [\d.]+ to [\d.]+, recovery (9[789]|10[0123])/);
    expect(r.report!.steps.some((s) => s.startsWith("Recovery of Tea: 100 \u00d7 found / added"))).toBe(true);
    expect(r.caption).toBe("Area of caffeine against concentration, with a linear fit.");
    // the slope has the units of both axes, and the intercept that of the area
    const unit = "mAU\u00b7s (mg/L)^{\u22121}";
    expect(r.report!.results.find((q) => q.name === "Slope")!.value).toMatch(new RegExp(` ${unit.replace(/[()^{}]/g, "\\$&")}$`));
    expect(r.report!.results.find((q) => q.name === "Intercept")!.value).toMatch(/ mAU\u00b7s$/);
    expect(r.report!.written.result).toContain("A linear fit of the area of caffeine against concentration has a slope of ");
    expect(r.report!.written.result).toContain(` ${unit} (~{R}^{2} = `);
    expect(describeTaking(all, { take: "tall", at: 5.4, second: { at: 2.88, how: "over", called: "theobromine" } }).label).toBe("Height of the peak at 5.40 min / height of theobromine");
  });
});

describe("runs on the figure and in saved work", () => {
  test("the lines under the peaks are drawn in the colour of their trace, and stay in the plot", () => {
    const p = run([{ t: 4, area: 600, sigma: 0.05 }]);
    const o = { widthCm: 8, heightCm: 6, fontPt: 8, linePt: 1, xLabel: "t", yLabel: "y", xUnit: "min", xReverse: false, yLog: false, legend: "none", strip: false, background: true } as FigureOptions;
    const series = [{ label: "A", color: "#123456", dash: "", ...p }];
    const drawn = renderFigure(series, { ...o, unders: [{ of: 0, paths: [[[3.8, 0], [4.2, 0]], [[4.2, 5], [4.2, NaN]]] }] }).svg;
    const line = /<path class="unders" d="([^"]*)" stroke="#123456"/.exec(drawn)!;
    expect(line[1].match(/M/g)).toHaveLength(1);
    expect(renderFigure(series, o).svg).not.toContain("unders");
  });

  test("a run keeps its detector and the peaks of the instrument", () => {
    const t = { ...trace(run([{ t: 4, area: 600, sigma: 0.05 }], { step: 1 / 60 })), channel: "254 nm", integrated: [{ t: 4, from: 3.8, to: 4.3, area: 590, height: 80, name: "A" }], recorded: { separation: "HPLC" as const, detector: "UV at 254 nm" }, id: 1, visible: true };
    const work = { pictures: [], controls: {}, view: { group: "min", unit: "min", normalise: "none", normaliseChosen: false }, structures: [], measure: {}, traces: [t] } as unknown as StoredWork;
    const [back] = readWork(writeWork(work, "0")).traces;
    expect(back).toMatchObject({ kind: "chrom", xUnit: "min", channel: "254 nm", integrated: t.integrated, recorded: t.recorded });
  });
});
