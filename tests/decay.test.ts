import { describe, expect, it } from "vitest";
import { averages, cleanPrompt, early, enough, fitDecay, suggestWindow } from "../src/core/decay";
import { lifetime, lifetimeReport } from "../src/core/lifetime";
import { plainReport } from "../src/core/working";
import { readFile } from "../src/readers";
import { counts, PULSE, light, trace, input, solved, DECAY, PROMPT } from "./photons";

describe("fitting a decay", () => {
  it("recovers exact curves to many figures", () => {
    const y = light([[5, 300], [20, 200]], 0.2).map((v) => v + 7);
    const f = fitDecay(y, { step: 0.2, lo: 50, hi: 680, exponentials: 2, background: "free", prompt: PULSE })!;
    expect(f.components[0].tau).toBeCloseTo(5, 3);
    expect(f.components[1].tau).toBeCloseTo(20, 3);
    expect(f.components[0].amplitude / f.components[1].amplitude).toBeCloseTo(1.5, 3);
    expect(f.background).toBeCloseTo(7, 1);
    expect(f.shift).toBeCloseTo(0, 2);
  });

  it("moves the response by part of a channel to line it up", () => {
    const f = fitDecay(light([[8, 500]], 0.2, 0.6).map((v) => v + 5), { step: 0.2, lo: 45, hi: 680, exponentials: 1, background: "free", prompt: PULSE })!;
    expect(f.shift).toBeCloseTo(0.6, 1);
    expect(f.components[0].tau).toBeCloseTo(8, 1);
  });

  it("finds the best shift, also at the end of its reach and for a pulse one channel wide", () => {
    const spike = Float64Array.from({ length: 700 }, (_, i) => (i === 60 ? 1 : i === 61 ? 0.05 : 0));
    const after = (tau: number, late: number) => spike.map((_, i) => (i < 60 + late ? 0 : 9000 * Math.exp((-(i - 60 - late) * 0.2) / tau)));
    const y = counts(after(4, 0).map((v, i) => v + after(20, 0)[i] + 5), 11);
    for (const [prompt, data] of [[spike, y], [PULSE, counts(light([[4, 500], [20, 300]], 0.2, 6).map((v) => v + 5), 12)]] as const) {
      for (const lo of [56, 62, 70]) {
        const o = { step: 0.2, lo, hi: 680, exponentials: 2, background: "free" as const, prompt };
        const best = Math.min(...[-3, -2, -1, 0, 1, 2, 3].map((shift) => fitDecay(data, { ...o, shift })!.misfit));
        expect(fitDecay(data, o)!.misfit).toBeLessThan(best + 1);
      }
    }
  });

  it("fits a tail, with heights counted from the peak", () => {
    const y = Float64Array.from({ length: 900 }, (_, i) => (i < 100 ? 3 : 4000 * Math.exp((-(i - 100) * 0.1) / 12) + 3));
    const f = fitDecay(y, { step: 0.1, lo: 110, hi: 880, exponentials: 1, background: "free", zero: 100 })!;
    expect(f.components[0].tau).toBeCloseTo(12, 3);
    expect(f.components[0].amplitude).toBeCloseTo(4000, 0);
  });

  it("isn't biased when counts are few, as least squares is", () => {
    const mean = Float64Array.from({ length: 600 }, (_, i) => 40 * Math.exp((-i * 0.1) / 15) + 0.5);
    const average = (weights: "poisson" | "data") => {
      let s = 0;
      for (let k = 0; k < 40; k++) s += fitDecay(counts(mean, 100 + k), { step: 0.1, lo: 0, hi: 599, exponentials: 1, background: 0.5, zero: 0, weights })!.components[0].tau / 40;
      return s;
    };
    expect(Math.abs(average("poisson") - 15)).toBeLessThan(0.25);
    expect(average("data")).toBeLessThan(14.3);
  });

  it("gives error bars that match the real scatter", () => {
    const mean = light([[10, 400]], 0.2).map((v) => v + 2);
    const got = Array.from({ length: 40 }, (_, k) => fitDecay(counts(mean, 500 + k), { step: 0.2, lo: 60, hi: 680, exponentials: 1, background: "free", prompt: PULSE })!.components[0]);
    const m = got.reduce((s, c) => s + c.tau, 0) / got.length;
    const spread = Math.sqrt(got.reduce((s, c) => s + (c.tau - m) ** 2, 0) / (got.length - 1));
    const stated = got.reduce((s, c) => s + c.tauError, 0) / got.length;
    expect(Math.abs(m - 10)).toBeLessThan((3 * spread) / Math.sqrt(got.length));
    expect(stated / spread).toBeGreaterThan(0.7);
    expect(stated / spread).toBeLessThan(1.4);
  });
});

describe("choosing how to fit", () => {
  it("finds the lifetimes built into the simulated data, and that two are enough", () => {
    const r = solved(input(DECAY, { prompt: PROMPT }));
    expect([r.n, r.enough]).toEqual([2, 2]);
    const [a, b] = r.fits[1]!.components;
    expect(Math.abs(a.tau - 6)).toBeLessThan(3 * a.tauError);
    expect(Math.abs(b.tau - 24)).toBeLessThan(3 * b.tauError);
    const mean = averages(r.fits[1]!.components);
    expect(Math.abs(mean.byAmplitude - (0.45 * 6 + 0.55 * 24))).toBeLessThan(0.4);
    expect(Math.abs(r.fits[1]!.background - 4)).toBeLessThan(3 * r.fits[1]!.backgroundError!);
    expect(r.fits[1]!.chi).toBeGreaterThan(0.9);
    expect(r.fits[1]!.chi).toBeLessThan(1.1);
  });

  it("settles for one lifetime when there is one", () => {
    let more = 0;
    for (let k = 0; k < 20; k++) more += Number(solved(input(trace("one", counts(light([[10, 900]], 0.2).map((v) => v + 3), 900 + k), 0.2), { prompt: trace("irf", PULSE.map((v) => Math.round(9000 * v)), 0.2, "irf") })).enough > 1);
    expect(more).toBeLessThanOrEqual(1);
  });

  it("doesn't choose lifetimes that can't be told apart", () => {
    const fit = (misfit: number, ...tau: [number, number][]) => ({ misfit, fit: new Float64Array(1000), components: tau.map(([t, e]) => ({ tau: t, tauError: e, amplitude: 1 })) }) as never;
    expect(enough([fit(2000, [10, 0.1]), fit(1000, [5, 0.2], [20, 0.3])])).toBe(2);
    expect(enough([fit(2000, [10, 0.1]), fit(1995, [5, 0.2], [20, 0.3])])).toBe(1); // too little gained
    expect(enough([fit(2000, [10, 0.1]), fit(1000, [5, 0.2], [20, 0.3]), fit(900, [0.3, 0.2], [5, 0.2], [20, 0.3])])).toBe(2); // one is unknown to 60%
    expect(enough([fit(2000, [10, 0.1]), fit(1000, [18, 0.2], [20, 0.3])])).toBe(1); // two nearly the same
  });

  it("starts at the peak with a response, and once the pulse is over without one", () => {
    const [w, v] = [suggestWindow(DECAY.y, true)!, suggestWindow(DECAY.y, false)!];
    expect(w.lo).toBe(w.peak);
    expect(v.lo).toBeGreaterThan(v.peak + 5);
    expect(w.before).toBeGreaterThan(3);
    expect(w.before).toBeLessThan(5);
    expect(suggestWindow(new Float64Array(500), true)).toBeNull();
  });

  it("keeps the pulse and a weak second one, but not the noise between them", () => {
    const p = counts(PULSE.map((v, i) => 50000 * v + 40 * Math.exp(-0.5 * ((i - 150) / 4) ** 2) + 0.6), 3);
    const clean = cleanPrompt(p, 900);
    const sum = (a: number, b: number) => clean.subarray(a, b).reduce((s, v) => s + v, 0);
    expect(sum(0, 40)).toBe(0);
    expect(sum(200, 900)).toBe(0);
    expect(sum(40, 80) / (50000 * 3 * Math.sqrt(2 * Math.PI))).toBeCloseTo(1, 2);
    expect(sum(130, 170) / (40 * 4 * Math.sqrt(2 * Math.PI))).toBeCloseTo(1, 0);
    const scaled = cleanPrompt(p.map((v) => v / 50000), 900); // normalised responses work too
    expect(scaled[60] / clean[60]).toBeCloseTo(1 / 50000, 8);
    expect(cleanPrompt(new Float64Array(50), 50).every((v) => v === 0)).toBe(true);
  });

  it("refuses a response from another measurement", () => {
    const late = trace("late", Float64Array.from(PROMPT.y, (_, i) => PROMPT.y[i - 40] ?? 0), 0.11, "irf");
    expect(early(DECAY.y, late.y)).toBeGreaterThan(30);
    expect(early(DECAY.y, PROMPT.y)).toBe(0);
    expect(lifetime(input(DECAY, { prompt: late }))).toContain("don't belong together");
    expect(lifetime(input(DECAY, { prompt: { ...PROMPT, x: PROMPT.x.map((v) => 2 * v) } }))).toContain("different time per channel");
  });
});

describe("average lifetimes", () => {
  it("tells the two averages apart", () => {
    const a = averages([{ tau: 2, amplitude: 3 }, { tau: 10, amplitude: 1 }]);
    expect(a.byAmplitude).toBeCloseTo(4, 12); // (6 + 10) / 4
    expect(a.byLight).toBeCloseTo(7, 12); // (12 + 100) / 16
    expect(a.amplitude).toEqual([0.75, 0.25]);
    expect(a.light).toEqual([0.375, 0.625]);
  });

  it("has the right one for a quantum yield", () => {
    const r = solved(input(DECAY, { prompt: PROMPT }));
    const text = plainReport("t", lifetimeReport(input(DECAY, { prompt: PROMPT, phi: 0.62 }), r));
    const tau = averages(r.fits[1]!.components).byAmplitude;
    const kr = Number(/Radiative rate: ([\d.]+) × 10\^7/.exec(text)![1]);
    expect(kr / (62 / tau)).toBeCloseTo(1, 2);
  });
});

describe("decay files", () => {
  const read = (text: string, name: string) => readFile(new TextEncoder().encode(text), name);

  it("brings any time unit to nanoseconds, and knows an instrument response by its name", async () => {
    const x = async (h: string, name = "a.csv") => (await read(`${h},Counts\n1,5\n2,9\n3,4\n`, name))[0];
    expect((await x("Time (ns)")).x[1]).toBe(2);
    expect((await x("Time (ps)")).x[1]).toBeCloseTo(0.002, 12);
    expect((await x("Time (\u03bcs)")).x[1]).toBe(2000);
    expect((await x("Time (s)")).x[1]).toBe(2e9);
    expect(await x("Time (ns)")).toMatchObject({ kind: "decay", xUnit: "ns" });
    expect(await x("Time (ns)", "IRF_450.csv")).toMatchObject({ kind: "irf" });
  });

  it("reads a saved fit with its report above and its prompt beside it", async () => {
    const text = ["Two exponentials", "T1 = 5 ch", "Time calibration = 1.0E-10 sec/ch", "", "Chan\tPrompt\tDecay\tFit\tResiduals", ...[1, 2, 3, 4].map((c) => `${c}\t${c * 2}\t${c * 10}\t${c * 9}\t0.1`)].join("\r\n");
    const [d, p] = await read(text, "run 7.txt");
    expect(d).toMatchObject({ name: "run 7", kind: "decay" });
    expect([...d.y]).toEqual([10, 20, 30, 40]);
    expect(d.x[1]).toBeCloseTo(0.1, 9);
    expect(p).toMatchObject({ kind: "irf", hidden: true });
    expect([...p.y]).toEqual([2, 4, 6, 8]);
  });

  it.each([[",", "."], [";", ","], ["\t", ","]])("reads one with %j between the cells and %j before the decimals", async (sep, mark) => {
    const line = (...cells: (string | number)[]) => cells.map((c) => (typeof c === "number" ? String(c).replace(".", mark) : c)).join(sep);
    const text = [`Time calibration: 0${mark}05 ns/ch${sep.repeat(3)}`, line("Chan", "Prompt", "Decay", "Fit"), ...[1, 2, 3, 4].map((c) => line(c, c * 2, c * 10, c * 9.5))].join("\r\n");
    const [d, p] = await read(text, "run 8.csv");
    expect([d.kind, ...d.y]).toEqual(["decay", 10, 20, 30, 40]);
    expect(d.x[1]).toBeCloseTo(0.05, 9);
    expect([p.kind, ...p.y]).toEqual(["irf", 2, 4, 6, 8]);
  });

  it("counts channels only where the first column does", async () => {
    const counts = (c: number) => Math.round(900 * Math.exp(-c / 15));
    const time = (c: number) => (c * 5e-10).toExponential(4);
    const file = (head: string, row: (c: number) => string) => read([",,,,,,,,,Time calibration: 0.5 ns/ch", head, ...Array.from({ length: 60 }, (_, i) => row(i + 1))].join("\r\n"), "run 9.csv");
    // times in seconds, which somebody has worked out in a sheet
    for (const [t, ...more] of [await file("Time,Prompt,,,,,,,,", (c) => `${time(c)},${counts(c)},,,,,,,,`), await file(",Time,Prompt,,,,,,,", (c) => `${c},${time(c)},${counts(c)},,,,,,,`)]) {
      expect([t.kind, t.xUnit, t.x.length, t.y[0], more.length]).toEqual(["irf", "ns", 60, counts(1), 0]);
      expect([t.x[0], t.x[59]].map((v) => Number(v.toFixed(6)))).toEqual([0.5, 30]);
    }
    for (const [t] of [await file("Channel,Prompt,Decay,,,,,,,", (c) => `${c},1,${counts(c)},,,,,,,`), await file("", (c) => `${c},${counts(c)},,,,,,,,`)]) {
      expect([t.kind, t.xUnit, t.x.length, t.y[0], t.x[0], t.x[59]]).toEqual(["decay", "ns", 60, counts(1), 0, 29.5]);
    }
  });
});
