import { describe, expect, it } from "vitest";
import { prepare } from "../src/core/prepare";
import { fitEdge, onset, suggestRange, tauc, type Transition } from "../src/core/tauc";
import type { Spectrum } from "../src/core/types";
import { HC_EV_NM } from "../src/core/units";
import { plainReport, suggestFit, taucReport, type Report } from "../src/core/working";
import { wrongSums } from "./sums";

/** The same "random" numbers every run. */
const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const normal = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

interface Under {
  scatter?: number;
  flat?: number;
  noise?: number;
}
/** An absorption spectrum from 300 to 800 nm, 1 at its highest, from a function of the energy, on whatever lies under it. */
function sample(f: (e: number) => number, { scatter = 0, flat = 0, noise = 0.0004 }: Under = {}): Spectrum {
  const r = random(3);
  const x = Float64Array.from({ length: 501 }, (_, i) => 300 + i);
  const pure = x.map((nm) => f(HC_EV_NM / nm));
  const top = Math.max(...pure);
  return { name: "s", source: "s", kind: "absorption", x, y: pure.map((v, i) => v / top + scatter * (400 / x[i]) ** 4 + flat + noise * normal(r)), xUnit: "nm", yUnit: "", warnings: [] };
}
/** An edge at `gap` with a tail of 0.05 eV below it. */
const edged = (gap: number, transition: Transition = "direct") => (e: number) => {
  const pure = (v: number) => Math.max(0, v - gap) ** (transition === "direct" ? 0.5 : 2) / v;
  const join = gap + (transition === "direct" ? 0.025 : 0.1);
  return e < join ? pure(join) * Math.exp((e - join) / 0.05) : pure(e);
};
/** Absorption that only gets steeper, with a tail `w` eV long. */
const climbing = (w: number) => (e: number) => Math.exp(e / w);
/** The step of each level smeared out, as for dots of many sizes. */
const levels = (first: number) => (e: number) => [[0, 0.06], [0.35, 0.2], [0.75, 0.45]].reduce((s, [up, high]) => s + high / (1 + Math.exp(-(e - first - up) / 0.07)), 0);
/** A band of dots, with the rest of their absorption above it. */
const banded = (e: number) => 0.15 * Math.exp(-0.5 * ((e - 2.4) / 0.06) ** 2) + 0.9 / (1 + Math.exp(-(e - 2.85) / 0.12));

const report = (s: Spectrum, transition: Transition = "direct", base = false, range = suggestFit(s as never, transition)) => taucReport(s as never, transition, range, base)!;
const gapOf = (r: Report) => parseFloat(r.results[0].value);
const said = (r: Report) => r.cautions.join(" ");
const rowOf = (r: Report, name: string) => r.results.find((q) => q.name === name)?.value;

describe("band gaps where there is no edge", () => {
  it("suggests no range where the plot only gets steeper", () => {
    for (const w of [0.2, 0.3, 0.5]) expect(suggestRange(tauc(sample(climbing(w)), "direct"))).toBeNull();
    // the same trace, cut off elsewhere, had its "steepest place" elsewhere
    const s = sample(climbing(0.4));
    for (const from of [320, 360]) {
      const cut = s.x.findIndex((v) => v >= from);
      expect(suggestRange(tauc({ ...s, x: s.x.slice(cut), y: s.y.slice(cut) }, "direct"))).toBeNull();
    }
  });

  it("gives no band gap for such a trace, but where its absorption begins", () => {
    const r = report(sample(climbing(0.4)));
    expect(r.results.map((q) => q.name)).toEqual(["Band gap", "Absorption onset"]);
    expect(r.results[0].value).toBe("\u2014");
    expect(said(r)).toContain("No straight edge was found in this trace");
    expect(r.steps.join(" ")).toContain("This is no band gap.");
    expect(r.steps.join(" ")).not.toContain("E_{g}");
    expect(r.written.result).toMatch(/no band gap could be determined\. The absorption onset is at \d\.\d\d eV \([\d.]+ nm\)\.$/);
    expect(r.written.method.map((m) => m.text).join(" ")).not.toContain("band gap");
    expect(wrongSums(plainReport("t", r)).wrong).toEqual([]);
  });

  it("gives none for a rise with more absorption below it", () => {
    const s = sample(levels(2.3));
    const p = tauc(s, "direct");
    const steep: [number, number] = [2.95, 3.1];
    expect(fitEdge(p, steep, false)!.gap).toBeGreaterThan(2.7);
    for (const base of [false, true]) {
      const r = report(s, "direct", base, steep);
      expect(r.results[0].value).toBe("\u2014");
      expect(said(r)).toMatch(/the plot still climbs at \d+% of its slope\. An edge would have ended there, so the line gives no band gap/);
      expect(r.steps.join(" ")).not.toContain("E_{g}");
    }
  });

  it("shows that the answer follows the range where the plot bends all the way", () => {
    const s = sample(climbing(0.24));
    const r = report(s, "direct", false, [2.5, 2.7]);
    expect(said(r)).toContain("Along a straight edge the answer would stay the same");
    const up = report(s, "direct", false, [2.7, 2.9]);
    expect(rowOf(r, "The next stretch up gives")).toBe(`${gapOf(up).toFixed(2)} eV (from 2.70 to 2.90 eV)`);
  });

  it("still finds true edges, with tails, noise, scattered light or a level under them, and has no complaint", () => {
    for (const gap of [2.1, 2.5, 2.9]) for (const under of [{}, { noise: 0.003 }, { scatter: 0.05 }, { flat: 0.03 }]) {
      const r = report(sample(edged(gap), under));
      expect(Math.abs(gapOf(r) - gap), `${gap} ${JSON.stringify(under)}`).toBeLessThan(0.03);
      expect(said(r)).not.toMatch(/still climbs|signal below|next stretch|straight edge/);
    }
  });

  it("asks for scattered light to be taken off where it spoils the gap below a band", () => {
    const clean = gapOf(report(sample(banded)));
    const some = report(sample(banded, { scatter: 1 }));
    expect(clean - gapOf(some)).toBeGreaterThan(0.03);
    expect(said(some)).toContain("so something else absorbs or scatters there and this answer is in doubt");
    const cloudy = sample(banded, { scatter: 4 });
    const r = report(cloudy);
    expect(r.results[0].value).toBe("\u2014");
    expect(said(r)).toContain("subtract that first, with \u201cSubtract a baseline\u201d under \u201cPrepare the data\u201d");
    expect(said(r)).toContain("This trace has a band at");
    const { x, y } = prepare(cloudy as never, cloudy, { under: { way: "scatter", range: [700, 800] } });
    expect(Math.abs(gapOf(report({ ...cloudy, x, y })) - clean)).toBeLessThan(0.03);
  });
});

describe("signal below an indirect edge", () => {
  it("is taken off the absorbance first, not off the plot", () => {
    for (const flat of [0.02, 0.05, 0.1]) {
      const s = sample(edged(2.4, "indirect"), { flat });
      const [zero, base] = [report(s, "indirect"), report(s, "indirect", true)];
      // both ways of drawing the line are far off, one on each side
      expect(gapOf(zero)).toBeLessThan(2.33);
      expect(gapOf(base)).toBeGreaterThan(2.43);
      for (const r of [zero, base]) {
        const better = /With its mean subtracted from \u03b1 before the plot is made, the line meets zero at ([\d.]+) eV/.exec(said(r));
        expect(Math.abs(Number(better![1]) - 2.4), `${flat}: ${said(r)}`).toBeLessThan(0.05);
        expect(said(r)).not.toContain("Meeting the baseline instead of zero");
      }
      expect(said(zero)).toContain("which makes this answer too low");
      expect(said(base)).toContain("this answer is too high");
    }
  });

  it("is told apart from noise, which the root of the plot turns into signal", () => {
    for (const noise of [0.0004, 0.001]) expect(said(report(sample(edged(2.4, "indirect"), { noise }), "indirect"))).not.toContain("signal below the edge");
  });

  it("isn't missed where the line is pulled down to the start of the trace", () => {
    const s = sample(edged(1.95, "indirect"), { flat: 0.08 });
    const r = report(s, "indirect", false, [2.3, 2.6]);
    expect(gapOf(r) - 0.15).toBeLessThan(HC_EV_NM / 800 + 0.02);
    expect(said(r)).toContain("signal below the edge");
  });

  it("is called scattered light where it grows with the energy", () => {
    expect(said(report(sample(edged(2.4, "indirect"), { scatter: 0.05 }), "indirect"))).toContain("It grows with the energy, as scattered light does");
  });

  it("doesn't stop anyone from taking a smooth curve for an indirect edge, but says so", () => {
    expect(said(report(sample(climbing(0.4)), "indirect", false, [2.6, 3]))).toContain("The plot for direct gaps has no straight edge here");
    expect(said(report(sample(edged(2.5)), "indirect"))).not.toContain("The plot for direct gaps has no straight edge");
  });
});

describe("the absorption onset", () => {
  it("is where the absorbance reaches a twentieth of that at 350 nm, whatever level lies under it", () => {
    // exp(e / w) falls to a twentieth w ln 20 below 350 nm, but for the little that is left at 750 to 800 nm
    const w = 0.35;
    for (const flat of [0, 0.02]) {
      const o = onset(sample(climbing(w), { flat, noise: 0 }))!;
      const at = (nm: number) => Math.exp(HC_EV_NM / nm / w);
      const left = Array.from({ length: 51 }, (_, i) => at(750 + i)).reduce((a, b) => a + b, 0) / 51;
      expect(o.energy).toBeCloseTo(w * Math.log(left + 0.05 * (at(350) - left)), 2);
    }
  });

  it("isn't given for a trace that is too short, or for other kinds", () => {
    const s = sample(climbing(0.4));
    const part = (from: number, to: number) => ({ ...s, x: s.x.slice(from - 300, to - 299), y: s.y.slice(from - 300, to - 299) });
    expect(onset(s)).not.toBeNull();
    expect(onset(part(360, 800))).toBeNull();
    expect(onset(part(300, 740))).toBeNull();
    expect(onset({ ...s, kind: "reflectance" })).toBeNull();
    expect(report(part(300, 740)).results).toHaveLength(1);
  });
});
