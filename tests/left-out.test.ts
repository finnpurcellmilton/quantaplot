import { describe, expect, it } from "vitest";
import { developDosy, dosyMap, type Dosy } from "../src/core/dosy";
import { lifetime, lifetimeReport, type LifetimeInput } from "../src/core/lifetime";
import { leftOut, runReport, runRows, type RunOptions } from "../src/core/runs";
import type { Trace } from "../src/core/trace";
import { exampleDosy } from "../src/example-nmr2d";
import { noise } from "./make";
import { run } from "./make-runs";

/* What decays, chromatograms and diffusion experiments leave out of an answer, or swap for something else, they have to say. */

describe("chromatograms", () => {
  const SUIT: RunOptions = { parting: "suit", least: 1 };
  const of = (peaks: Parameters<typeof run>[0]): Trace => ({ name: "HPLC run", yUnit: "mAU", ...run(peaks, { noise: 0.05 }) }) as unknown as Trace;
  const cautions = (t: Trace, at: number, o = SUIT) => {
    const rows = runRows(t, o);
    const row = rows.reduce((a, b) => (Math.abs(b.t - at) < Math.abs(a.t - at) ? b : a));
    return runReport(t, rows, row, o).cautions.join(" ");
  };
  const main = { t: 4, area: 1000, sigma: 0.04 };

  it("say that small peaks aren\u2019t in the table, and what they do to a purity", () => {
    const t = of([main, ...[1.5, 2.2, 2.9, 5.2, 6.1, 7.3].map((at) => ({ t: at, area: 8, sigma: 0.04 }))]);
    expect(runRows(t, SUIT)).toHaveLength(1);
    expect(leftOut(t, SUIT).many).toBe(6);
    expect(leftOut(t, SUIT).share).toBeCloseTo(4.6, 0);
    expect(cautions(t, 4)).toMatch(/6 smaller peaks are not in the table, as they are less than 1% as high as the tallest\. With them, this peak has 95\.\d+% of all areas/);
    expect(cautions(t, 4, { ...SUIT, least: 0 })).toBe("");
    expect(leftOut(of([main, { t: 6, area: 300, sigma: 0.04 }]), SUIT)).toEqual({ many: 0, share: 0 });
  });

  it("warn on both peaks where one hides the other so far that there is no resolution", () => {
    const t = of([main, { t: 4.13, area: 300, sigma: 0.04 }]);
    expect(cautions(t, 4)).toContain("This peak and the one after it overlap so much that no resolution can be given, so where one area ends");
    expect(cautions(t, 4.13)).toContain("This peak and the one before it overlap so much that no resolution can be given");
    // a resolution that is known is told as before
    expect(cautions(of([main, { t: 4.17, area: 150, sigma: 0.04 }]), 4)).toContain("the one after it are not fully separated (R_{s} is below 1.5)");
  });

  it("say that a second substance can hide at the foot of a peak that isn\u2019t symmetrical", () => {
    const t = of([main, { t: 4.13, area: 150, sigma: 0.04 }]);
    expect(runRows(t, SUIT)).toHaveLength(1);
    expect(cautions(t, 4)).toMatch(/isn\u2019t symmetrical \(A_\{s\} = 1\.4\d\)\. The column can do that, or a second substance hidden at its foot/);
    expect(cautions(of([main]), 4)).toBe("");
  });
});

describe("decays", () => {
  const next = noise(5);
  /** 100 channels in which nothing was counted, and then the decay. */
  const decay = (tau: number) => {
    const y = Float64Array.from({ length: 1000 }, (_, i) => {
      const mean = i < 100 ? 0 : 5000 * Math.exp((-(i - 100) * 0.1) / tau);
      return Math.max(0, Math.round(mean + Math.sqrt(mean) * next()));
    });
    return { name: "decay", source: "", kind: "decay", x: y.map((_, i) => i * 0.1), y, xUnit: "ns", yUnit: "counts", warnings: [] } as unknown as LifetimeInput["decay"];
  };
  const report = (tau: number, background: LifetimeInput["background"]) => {
    const o: LifetimeInput = { decay: decay(tau), background, exponentials: 1 };
    return lifetimeReport(o, lifetime(o) as Exclude<ReturnType<typeof lifetime>, string>);
  };

  it("say that the background was fitted where there is no level before the pulse", () => {
    const { steps, cautions } = report(80, "before");
    expect(steps.join(" ")).toContain("so there is no level to take the background from. It was fitted with the decay.");
    expect(steps.join(" ")).toContain("The fitted background is A =");
    expect(steps.join(" ")).not.toContain("is held at");
    expect(cautions.join(" ")).toMatch(/There are no counts before the pulse to take the background from, so it was fitted\..* Only .* ns were recorded after the peak/);
    // over soon enough for the background to be plain to see
    expect(report(10, "before").cautions.join(" ")).not.toContain("so it was fitted");
    expect(report(80, "zero").steps.join(" ")).toContain("The background is held at A = 0 counts");
  });
});

describe("diffusion", () => {
  it("names peaks whose coefficient is too uncertain for the map", () => {
    const d = exampleDosy().dosy as Dosy;
    const rows = developDosy(d);
    expect(dosyMap(d, rows).vague).toEqual([]);
    // the same experiment with gradients that hardly move the slow molecules
    const weak: Dosy = { ...d, gradients: d.gradients.map((g) => g / 12) };
    const map = dosyMap(weak, { ...rows, y: rows.y.map(() => rows.y[0].map((v, i) => v + 3 * rows.noise * Math.sin(i * 7.3))) });
    expect(map.vague.length).toBeGreaterThan(0);
    expect(map.peaks.every((p) => !map.vague.includes(p.x))).toBe(true);
  });
});
