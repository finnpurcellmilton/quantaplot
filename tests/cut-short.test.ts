import { describe, expect, it } from "vitest";
import { atomsOf, atomsReport } from "../src/core/atoms";
import { impedanceFor, compareCircuits, unseenSeries, type Circuit } from "../src/core/impedance";
import { circuitReport, judge } from "../src/core/impeded";
import { coreIn } from "../src/core/levels";
import { lossReport, lossRows } from "../src/core/losses";
import type { Photo } from "../src/core/photo";
import { rateReport, redoxOf, redoxReport, type About } from "../src/core/redox";
import { besides, enough, leftBeside, ownWidths, stateReport, stretchOf, whyEnough } from "../src/core/stated";
import { fitStates, lineAt, type StatesFit, type StatesInput } from "../src/core/states";
import { cyclesIn, sweepsApart } from "../src/core/sweeps";
import type { Trace } from "../src/core/trace";
import { heatReport, heatRows, notListed } from "../src/core/transitions";
import type { Spectrum } from "../src/core/types";
import { voltammogram } from "../src/example-cv";
import { dscCurve, tgaCurve } from "../src/example-heat";
import { curvesOf } from "../src/readers/thermal";
import { noise } from "./make";

/* What a range, a run or a table cuts off belongs to the answer: it has to be taken in, or be told. */

describe("states beside the main line of XPS", () => {
  /** Lines over a background that steps up behind each, and counts that scatter as counts do. */
  function region(name: string, from: number, to: number, lines: [at: number, high: number, wide: number][], seed: number): Spectrum & { photo: Photo } {
    const core = coreIn(name)!;
    const g = noise(seed);
    const x = Float64Array.from({ length: Math.round((to - from) / 0.1) + 1 }, (_, i) => Number((from + 0.1 * i).toFixed(2)));
    const ratio = { p: 0.5, d: 2 / 3, f: 0.75 }[core.shell[1]] ?? 0;
    let sum = 0;
    const y = x.map((v) => {
      const pure = lines.reduce((s, [at, high, wide]) => s + high * (lineAt((v - at) / wide, "product", 0.3) + ratio * lineAt((v - at - core.split) / wide, "product", 0.3)), 0);
      sum += 0.1 * pure;
      const mean = 400 + pure + 0.012 * sum;
      return Math.max(0, Math.round(mean + Math.sqrt(mean) * g()));
    });
    return { name, source: "a.vms", kind: "xps", xUnit: "BE", yUnit: "counts", x, y, warnings: [], recorded: {}, photo: { region: name, sample: "A", photon: 1486.6, count: 1 } } as unknown as Spectrum & { photo: Photo };
  }
  const input = (name: string, n: number, freeWidths = false): StatesInput => {
    const core = coreIn(name)!;
    const ratio = { p: 0.5, d: 2 / 3, f: 0.75 }[core.shell[1]];
    return { ground: "shirley", shape: "product", mix: 0.3, pair: ratio ? { split: core.split, ratio } : null, freeWidths, states: Array.from({ length: n }, () => ({ name: "" })) };
  };
  const fitted = (t: Spectrum, n: number, own = false): StatesFit => {
    const [a, b] = stretchOf(t, coreIn(t.name));
    const at = [...t.x.keys()].filter((i) => t.x[i] >= a && t.x[i] <= b);
    const f = fitStates({ x: Float64Array.from(at, (i) => t.x[i]), y: Float64Array.from(at, (i) => t.y[i]), count: 1 }, input(t.name, n, own));
    if (typeof f === "string") throw new Error(f);
    return f;
  };

  it("are in the range that is suggested, on either side", () => {
    const [a, b] = stretchOf(region("Si 2p", 94, 110, [[99.3, 7000, 0.6], [103.4, 1500, 1.2]], 11), coreIn("Si 2p"));
    expect(a).toBeLessThan(98.5);
    expect(b).toBeGreaterThan(105);
    expect(stretchOf(region("Si 2p", 94, 110, [[99.3, 700, 0.7], [103.4, 6000, 1.3]], 15), coreIn("Si 2p"))[0]).toBeLessThan(98.5);
    expect(stretchOf(region("C 1s", 278, 298, [[284.8, 9000, 1.1], [289, 1000, 1.1]], 13), coreIn("C 1s"))[1]).toBeGreaterThan(290);
    // but not another element, nor what is weak and far away
    expect(stretchOf(region("C 1s", 278, 300, [[284.8, 9000, 1.1], [292.9, 3000, 1.1], [295.7, 1500, 1.1]], 13), coreIn("C 1s"))[1]).toBeLessThan(289);
    expect(stretchOf(region("C 1s", 278, 300, [[284.8, 9000, 1.1], [291.3, 400, 1.6]], 13), coreIn("C 1s"))[1]).toBeLessThan(289);
  });
  it("are told where they stay outside", () => {
    const t = region("C 1s", 278, 300, [[284.8, 9000, 1.1], [292.9, 3000, 1.1]], 13);
    expect(leftBeside(t, coreIn("C 1s"), [282.8, 287])).toMatch(/^The spectrum also has a line at 292\.[89] eV \(about 3\d% as high as the main line; K 2p lies near there too\), outside the range that was fitted\./);
    expect(leftBeside(t, coreIn("C 1s"), [282.8, 296])).toBeNull();
    const f = fitted(t, 1);
    expect(stateReport({ trace: t, core: coreIn("C 1s"), range: [282.8, 287], input: input("C 1s", 1), fit: f, others: [] }).cautions.join(" ")).toContain("outside the range that was fitted");
  });
  it("are told for a composition as well", () => {
    const [c, o] = [region("C 1s", 278, 300, [[284.8, 9000, 1.1], [292.9, 3000, 1.1]], 13), region("O 1s", 525, 540, [[532, 9000, 1.4]], 4)];
    const said = (carbon: [number, number]) => atomsReport("A", atomsOf([{ trace: c, core: coreIn("C 1s")!, range: carbon, ground: "shirley" }, { trace: o, core: coreIn("O 1s")!, range: [528, 536], ground: "shirley" }], { deeper: 0.75 }), { deeper: 0.75 }).cautions.join(" ");
    expect(said([282.8, 287])).toMatch(/also has a line at 292\.[89] eV .* outside the range that is counted for C 1s/);
    expect(said([282.8, 297])).not.toContain("outside the range");
  });
  it("aren\u2019t seen in noise", () => {
    for (let seed = 1; seed <= 60; seed++) expect(besides(region("C 1s", 278, 298, [[284.8, 600, 1.1]], seed), [282.8, 287]).filter((q) => q.high > 0.03)).toEqual([]);
  });
  it("get widths of their own where one width for all would need more of them", () => {
    const t = region("Al 2p", 66, 84, [[72.7, 5000, 0.6], [75.6, 2500, 1.4]], 12);
    const shared = [1, 2, 3, 4, 5].map((n) => fitted(t, n));
    expect(enough(shared)).toBeGreaterThan(2);
    expect(ownWidths(shared, (n) => fitted(t, n, true))).toBe(2);
    const f = fitted(t, 2, true);
    expect(f.states[1].share.v).toBeCloseTo(3500 / 6500, 1);
    // lines that lie over one another don\u2019t, as a second width could stand for anything there
    const close = region("C 1s", 278, 298, [[284.8, 9000, 1], [285.6, 5000, 1.9]], 5);
    expect(ownWidths([1, 2, 3].map((n) => fitted(close, n)), (n) => fitted(close, n, true))).toBeNull();
  });
  it("count where they are small but plain", () => {
    const t = region("C 1s", 278, 298, [[284.8, 100000, 1.1], [286.3, 35000, 1.1], [288.9, 3000, 1.1]], 5);
    const all = [1, 2, 3, 4].map((n) => fitted(t, n));
    expect(enough(all)).toBe(2);
    expect(all[2].states[2].share.v).toBeCloseTo(0.022, 2);
  });
  it("are as many as the reason that is given says", () => {
    const like = (chi: number, shares = [0.5, 0.5]) => ({ chi, even: false, states: shares.map((v) => ({ share: { v, error: 0.01 } })) }) as unknown as StatesFit;
    expect(whyEnough([like(1.2, [1]), like(1.1)])).toContain("as close as the scatter of the counts allows");
    expect(whyEnough([like(336, [1]), like(225)])).toBe("because one more would bring \u03c7^{2} per reading only from 336 to 225");
    expect(whyEnough([like(155, [1]), like(725)])).toBe("because one more brings the fit no closer");
    expect(whyEnough([like(100, [1]), like(50, [0.985, 0.015])])).toContain("less than 3% of the area");
    expect(whyEnough([like(100, [1]), like(10)])).toContain("the most that it tries by itself");
    // one missing on each side: the first of them helps little, both a lot
    expect(enough([like(20, [1]), like(14), like(6, [0.1, 0.8, 0.1]), like(5, [0.1, 0.8, 0.05, 0.05])])).toBe(2);
  });
  it("say it when there is hardly anything", () => {
    const of = (high: number, seed: number) => {
      const t = region("Br 3d", 64, 78, [[69, high, 1.1]], seed);
      const range: [number, number] = [66, 74];
      const at = [...t.x.keys()].filter((i) => t.x[i] >= range[0] && t.x[i] <= range[1]);
      const fit = fitStates({ x: Float64Array.from(at, (i) => t.x[i]), y: Float64Array.from(at, (i) => t.y[i]), count: 1 }, input("Br 3d", 1)) as StatesFit;
      return stateReport({ trace: t, core: coreIn("Br 3d"), range, input: input("Br 3d", 1), fit, others: [] }).cautions.join(" ");
    };
    for (let seed = 1; seed <= 8; seed++) {
      expect(of(0, seed), `${seed}`).toMatch(/hardly stands out from the noise|ended at the limit|almost no area/);
      expect(of(100, seed), `${seed}`).not.toContain("hardly stands out");
    }
  });
});

const dsc = (o: Parameters<typeof dscCurve>[0]): Trace => ({ name: "P", source: "", kind: "dsc", xUnit: "C", yUnit: "W/g", exo: "up", ...(o.to < o.from && { down: true }), warnings: [], id: 1, visible: true, recorded: { scan: `${o.rate} \u00b0C/min` }, ...dscCurve(o) }) as unknown as Trace;

describe("runs that end too early", () => {
  const PET = { from: 25, rate: 10, events: [{ at: 79, step: 0.17, wide: [2.3, 2.3] as [number, number] }, { at: 249, heat: -42, wide: [7.5, 2.8] as [number, number] }] };
  it("never turn a melting into heat that is set free", () => {
    for (const past of [-5, -2, 0, 2, 3, 5, 8, 10, 12, 15, 20, 30]) {
      const t = dsc({ ...PET, to: 249 + past, seed: 5 });
      const rows = heatRows(t, { least: 2 })!;
      const peaks = rows.filter((r) => r.peak);
      const { unfinished } = notListed(t, { least: 2 });
      expect(peaks.some((r) => r.peak!.exo), `${past}`).toBe(false);
      // either it is measured, and rightly so, or it is told
      expect([peaks.length, unfinished === null], `${past}`).toEqual(past < 7 ? [0, false] : [1, true]);
      if (unfinished) expect(unfinished.exo).toBe(false);
      else expect(Math.abs(peaks[0].peak!.heat - 42)).toBeLessThan(past < 10 ? 4 : 1.5);
      // the foot of the melting is no glass transition
      expect(rows.filter((r) => r.glass).map((r) => Math.round(r.at)), `${past}`).toEqual([79]);
    }
    // and on the way down, heat that is set free stays that
    const cooled = (to: number) => dsc({ from: 200, to, rate: 10, seed: 2, events: [{ at: 112, heat: 50, wide: [4, 4] }] });
    for (const to of [116, 112, 108, 104]) {
      expect(heatRows(cooled(to), { least: 2 }), `${to}`).toEqual([]);
      expect(notListed(cooled(to), { least: 2 }).unfinished, `${to}`).toMatchObject({ exo: true });
    }
    expect(heatRows(cooled(95), { least: 2 })!.map((r) => [r.peak!.exo, Math.round(r.peak!.heat)])).toEqual([[true, 50]]);
  });
  it("say that a peak right before the end may lack some heat", () => {
    const report = (to: number) => {
      const t = dsc({ ...PET, to, seed: 5 });
      return heatReport(t, heatRows(t, { least: 2 })!.find((r) => r.peak)!).cautions.join(" ");
    };
    expect(report(257)).toContain("The run ends right after this peak");
    expect(report(285)).not.toContain("The run ends right after this peak");
  });
  it("leave a crystallinity without the melting that was cut off", () => {
    const t = dsc({ ...PET, to: 249, seed: 5 });
    const rows = heatRows(t, { least: 2 })!;
    const crystals = { of: { share: 12, melted: 17, formed: 0, whole: 140, part: 1 }, name: "PET" };
    const row = { ...heatRows(dsc({ ...PET, to: 285, seed: 5 }), { least: 2 })!.find((r) => r.peak)! };
    const said = (unfinished: ReturnType<typeof notListed>["unfinished"]) => heatReport(t, row, { crystals, unfinished }).cautions.join(" ");
    expect(rows.some((r) => r.peak)).toBe(false);
    expect(said(notListed(t, { least: 2 }).unfinished)).toContain("The run ended in the middle of an endothermic peak, whose heat isn\u2019t in this. If that is part of the melting, the crystallinity is wrong.");
    expect(said(null)).not.toContain("The run ended in the middle");
  });
  it("have a step near the start, which is told and can be counted", () => {
    const t = dsc({ from: 25, to: 180, rate: 20, seed: 3, events: [{ at: 55, step: 0.5, wide: [1.6, 1.6] }] });
    const { early, settled } = notListed(t, { least: 2 });
    expect(heatRows(t, { least: 2 })).toEqual([]);
    expect(early).toHaveLength(1);
    expect(Math.abs(early[0].at - 56)).toBeLessThan(2);
    expect(settled).toBeCloseTo(25 + 100 / 3, 5);
    const hand = [early[0].span];
    const [row] = heatRows(t, { least: 2, hand })!;
    expect(heatReport(t, row).cautions.join(" ")).toMatch(/only 9\d s after the start/);
    expect(notListed(t, { least: 2, hand }).early).toEqual([]);
  });
  it("give a loss of mass as what it is at least", () => {
    const step = { loss: 30, at: 742, energy: 215 };
    const t = (to: number) => ({ name: "CaCO3", kind: "tga", xUnit: "C", yUnit: "%", recorded: { mass: "10 mg" }, warnings: [], ...tgaCurve({ from: 30, to, rate: 10, seed: 8, steps: [step] }) }) as unknown as Trace;
    const of = (to: number) => {
      const c = t(to);
      const rows = lossRows(c, { least: 1 });
      return { row: rows[0], report: lossReport(c, rows, rows[0], { molar: 146.1 }) };
    };
    const [cut, whole] = [of(745), of(900)];
    expect(cut.row.of.running).toBeGreaterThan(0.5);
    expect(cut.row.of.end).toBeUndefined();
    expect(cut.report.results[0].value).toMatch(/^at least 1\d\.\d%$/);
    expect(cut.report.results[1]).not.toHaveProperty("note");
    expect(cut.report.cautions.join(" ")).toMatch(/The run ended while this step was still going on/);
    expect(cut.report.written.result).toContain("mass loss of at least 1");
    expect(whole.row.of.running).toBeUndefined();
    expect(whole.report.results[0].value).toMatch(/^(29\.9|30\.\d)%$/);
    expect(whole.report.results[1].note).toContain("CO_{2}");
    // the mass after a step that was cut off is not known, so nothing is said about it, nor about what left
    expect(cut.report.steps.join(" ")).toMatch(/The tangent there meets the mass before the step at 6\d\d\.\d \u00b0C, the extrapolated onset\./);
    expect(cut.report.steps.join(" ")).not.toContain("No small number of");
    expect(whole.report.steps.join(" ")).toMatch(/the extrapolated onset, and the mass after it at 7\d\d\.\d \u00b0C\./);
    // drying that was under way before the first reading
    expect(of(900).row.of.begun).toBeUndefined();
    const dry = { ...t(900), ...tgaCurve({ from: 60, to: 400, rate: 10, seed: 8, steps: [{ loss: 20, at: 80, energy: 60 }] }) } as unknown as Trace;
    const rows = lossRows(dry, { least: 1 });
    expect(rows[0].of.begun).toBeGreaterThan(0.25);
    const drying = lossReport(dry, rows, rows[0]);
    expect(drying.cautions.join(" ")).toContain("This step was already going on when the curve begins");
    expect(rows[0].of.onset).toBeUndefined();
    expect(drying.results.map((r) => r.name)).not.toContain("Onset");
    expect(drying.steps.join(" ")).toMatch(/The tangent there meets the mass after the step at \d+\.\d \u00b0C\./);
  });
});

describe("programmes of a calorimeter", () => {
  const bell = (x: number, at: number, w: number, h: number) => h * Math.exp(-(((x - at) / w) ** 2) / 2);
  it("tell about a long hold, and show it when asked", () => {
    const g = noise(9);
    const [t, T, q]: number[][] = [[], [], []];
    const ramp = (from: number, to: number, rate: number) => {
      const n = Math.round((Math.abs(to - from) / rate) * 60);
      for (let i = 0; i < n; i++) {
        const x = from + ((to - from) * i) / n;
        t.push(t.length);
        T.push(x + 0.01 * g());
        q.push((-(1 + 0.003 * x) * Math.sign(to - from) * rate) / 60 + 0.001 * g());
      }
    };
    const hold = (at: number, min: number, of = (_: number) => 0) => {
      for (let i = 0; i < 60 * min; i++) {
        t.push(t.length);
        T.push(at + 0.01 * g());
        q.push(of(i) + 0.001 * g());
      }
    };
    ramp(30, 200, 10);
    hold(200, 5);
    ramp(200, 128, 40);
    hold(128, 25, (i) => bell(i, 420, 130, 0.12));
    ramp(128, 200, 10);
    const run = { name: "PP", source: "f.txt", t, T, heat: [{ y: q, unit: "W/g" }], sample: 6, exo: "up" as const, recorded: {} };
    const out = curvesOf(run);
    expect(out.map((s) => [s.name, s.xUnit, !!s.hidden])).toEqual([["PP (1st heating)", "C", false], ["PP (cooling)", "C", false], ["PP (2nd heating)", "C", false], ["PP (whole run, against time)", "mins", true], ["PP (temperature)", "mins", true]]);
    expect(out[0].warnings.join()).toContain("The file also holds 25 min at 128 \u00b0C, which isn\u2019t in these curves. The trace \u201cPP (whole run, against time)\u201d shows the whole run");
    expect(out[1].warnings).toEqual([]);
    // a hold of a few minutes only wipes out what was before
    [t.length, T.length, q.length] = [0, 0, 0];
    ramp(30, 200, 10);
    hold(200, 5);
    ramp(200, 30, 10);
    expect(curvesOf(run).map((s) => [s.xUnit, s.warnings.length])).toEqual([["C", 0], ["C", 0]]);
  });
});

describe("voltammograms", () => {
  const CELL = { D: 1e-5, c: 1e-6, area: 0.0707, rate: 0.1 };
  const about: About = { name: "Dye", density: false, measured: true, scan: "100 mV/s", against: "Ag/Ag^{+}", energy: { ferrocene: 0.4, below: 4.8 } };
  const search = (e: number[], i: number[]) => {
    const c = cyclesIn(e, i)!;
    const ways = sweepsApart({ name: "a", source: "", kind: "cv", xUnit: "V", yUnit: "A", x: c.sweeps[0].x, y: c.sweeps[0].y, warnings: [], recorded: {}, sweeps: c.sweeps } as unknown as Spectrum);
    return redoxOf(ways);
  };
  it("give a HOMO from the first oxidation only", () => {
    const [a, b] = [voltammogram({ ...CELL, half: 0.4, turns: [0, 1.2, 0] }), voltammogram({ ...CELL, c: 1.6e-6, half: 0.85, turns: [0, 1.2, 0] })];
    const r = search(a.e, a.i.map((v, k) => v + b.i[k]));
    const [first, second] = [0.4, 0.85].map((at) => redoxReport(about, r, r.rows.find((q) => q.couple && Math.abs(q.couple.half - at) < 0.02)!));
    expect(first.results.find((q) => q.name === "E_{HOMO}")!.value).toMatch(/^\u22124\.7\d eV$/);
    expect(second.results.some((q) => q.name === "E_{HOMO}")).toBe(false);
    expect(second.written.result).not.toContain("HOMO");
    expect(second.cautions.join(" ")).toMatch(/Another oxidation comes before this one, at 0\.4[23]\d V\. The HOMO follows from the first oxidation alone/);
  });
  it("don\u2019t call it a couple where a product comes back far away", () => {
    const a = voltammogram({ ...CELL, half: 0.6, turns: [-0.3, 1, -0.3], decay: 50 });
    const r = search(a.e, a.i.map((v, k) => v - (k > a.i.length / 2 ? 7e-6 * Math.exp(-(((a.e[k] - 0.15) / 0.05) ** 2)) : 0)));
    const said = redoxReport({ ...about, energy: undefined }, r, r.rows.find((q) => q.couple)!);
    expect(said.written.result).not.toContain("redox couple");
    expect(said.written.result).toMatch(/shows an oxidation at ~\{E\}_\{p\} = 0\.59 V .* a reduction at 0\.15 V, with a peak separation of 4\d\d mV/);
    expect(said.cautions.join(" ")).toContain("the two peaks can also belong to two reactions");
  });
  it("say it where the heights behind a diffusion coefficient are uncertain", () => {
    const points = [0.05, 0.1, 0.2, 0.4].map((rate) => ({ name: `${rate}`, rate, i: 6e-5 * Math.sqrt(rate), e: 0.43 }));
    const a = { density: false, ox: true, n: 1, amount: 1, area: 0.0707 };
    expect(rateReport(points, a)!.cautions.join(" ")).not.toContain("uncertain");
    expect(rateReport(points.map((p) => ({ ...p, short: true })), a)!.cautions.join(" ")).toContain("little or no level current before these peaks");
    expect(rateReport(points.map((p, i) => ({ ...p, ...(i === 1 && { short: true }) })), a)!.cautions.join(" ")).toContain("before 1 of these 4 peaks");
  });
});

describe("a resistance in series that is too small to see", () => {
  it("does no harm to the circuit, and is given as a limit", () => {
    const circuit: Circuit = { layout: "one", cpe: true, diffusion: "none", cable: false };
    for (let seed = 1; seed <= 4; seed++) {
      const g = noise(seed);
      const f = Float64Array.from({ length: 57 }, (_, i) => 10 ** (5 - i / 8));
      const pure = impedanceFor(circuit, { R0: 50, R1: 1e8, Q1: 1.2e-10, n1: 0.98 }, f);
      const off = (v: Float64Array) => v.map((q, i) => q + 0.005 * Math.hypot(pure.re[i], pure.im[i]) * g());
      const z = { f, re: off(pure.re), im: off(pure.im) };
      const best = compareCircuits(z, 0.005)!.best;
      expect(best.circuit).toEqual(circuit);
      expect(best.values.R1! / 1e8).toBeCloseTo(1, 1);
      const limit = unseenSeries(best)!;
      expect(limit).toBeGreaterThan(50);
      expect(limit).toBeLessThan(1500);
      const t = { name: "Coating", kind: "eis", recorded: {}, xUnit: "ohm", yUnit: "ohm" } as unknown as Spectrum;
      const r = circuitReport(t, best, judge(z, best, 0.01));
      expect(r.results[0].value).toMatch(/^less than about /);
      expect(r.written.result).toContain("~{R}_{0} < ");
      expect(r.cautions.join(" ")).not.toContain("don\u2019t fix");
      // one that can be seen is given as before
      const seen = impedanceFor(circuit, { R0: 50, R1: 5000, Q1: 1.2e-5, n1: 0.9 }, f);
      expect(unseenSeries(compareCircuits({ f, re: seen.re, im: seen.im }, 0.002)!.best)).toBeNull();
    }
  });
});
