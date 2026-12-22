import { describe, expect, it } from "vitest";
import { gAt, gReport, gSpectrum, HT_LIMIT, type GInput } from "../src/core/cd";
import { averages, cleanPrompt, early, enough, fitDecay, suggestWindow } from "../src/core/decay";
import { renderFigure, type FigureOptions } from "../src/core/figure";
import { lifetime, lifetimeReport, timeUnit, withError, type Lifetime, type LifetimeInput } from "../src/core/lifetime";
import { toUnit } from "../src/core/process";
import type { Kind, Spectrum } from "../src/core/types";
import { convertX } from "../src/core/units";
import { plainReport } from "../src/core/working";
import { exampleCd, exampleDecay } from "../src/example";
import { readFile } from "../src/readers";
import { wrongSums } from "./sums";

/** The same "random" numbers every run. */
const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
/** Photon counts scattered about a mean. */
function counts(mean: ArrayLike<number>, seed: number): Float64Array {
  const r = random(seed);
  return Float64Array.from(mean, (m) => {
    if (m > 60) return Math.max(0, Math.round(m + Math.sqrt(m) * Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r())));
    let [k, p] = [0, r()];
    for (const stop = Math.exp(-m); p > stop; k++) p *= r();
    return k;
  });
}
const times = (n: number, step: number) => Float64Array.from({ length: n }, (_, i) => i * step);
/** A pulse at channel 60, and the light it causes, worked out here by adding up every channel. */
const PULSE = Float64Array.from({ length: 700 }, (_, i) => Math.exp(-0.5 * ((i - 60) / 3) ** 2));
function light(parts: [tau: number, height: number][], step: number, move = 0): Float64Array {
  return PULSE.map((_, i) => {
    let s = 0;
    for (let j = 0; j <= i; j++) {
      const p = Math.exp(-0.5 * ((j - move - 60) / 3) ** 2) * (j === i || j === 0 ? 0.5 : 1);
      for (const [tau, h] of parts) s += p * h * Math.exp((-(i - j) * step) / tau);
    }
    return s;
  });
}
const trace = (name: string, y: Float64Array, step: number, kind: Kind = "decay"): Spectrum => ({ name, source: name, kind, x: times(y.length, step), y, xUnit: "ns", yUnit: "counts", warnings: [] });
const input = (decay: Spectrum, more: Partial<LifetimeInput> = {}): LifetimeInput => ({ decay, background: "free", ...more });
const solved = (o: LifetimeInput): Lifetime => {
  const r = lifetime(o);
  if (typeof r === "string") throw new Error(r);
  return r;
};
const [DECAY, PROMPT] = exampleDecay();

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

describe("the working for lifetimes", () => {
  it("adds up for a reader who checks it", () => {
    for (const prompt of [PROMPT, undefined]) {
      for (const n of [1, 2, 3]) {
        const o = input(DECAY, { prompt, exponentials: n, phi: 0.62 });
        const v = wrongSums(plainReport("t", lifetimeReport(o, solved(o))));
        expect(v.wrong).toEqual([]);
        expect(v.checked).toBeGreaterThanOrEqual(n === 1 ? 3 : 8);
      }
    }
  });

  it("says what makes a lifetime doubtful", () => {
    const said = (o: LifetimeInput) => lifetimeReport(o, solved(o)).cautions.join(" ");
    const good = input(DECAY, { prompt: PROMPT });
    expect(said(good)).toBe("");
    expect(said({ ...good, exponentials: 1 })).toMatch(/Reduced.*misses the data.*improves this fit/);
    expect(said({ ...good, exponentials: 3 })).toContain("isn't supported by the data");
    expect(said(input(DECAY))).toContain("averages come out too long");
    expect(said(input({ ...DECAY, y: DECAY.y.map((v) => v / 15000) }, { prompt: PROMPT }))).toContain("not whole counts");
    expect(said({ ...good, range: [17.5, 50] })).toContain("Record for longer");
    expect(said(input(trace("weak", counts(DECAY.y.map((v) => v / 10), 5), 0.11), { prompt: PROMPT, exponentials: 2 }))).toContain("usually takes 10,000");
  });

  it("explains what it can't fit", () => {
    expect(lifetime(input(trace("short", new Float64Array(12), 1)))).toContain("too few");
    expect(lifetime(input(trace("zero", new Float64Array(500), 1)))).toContain("No decay was found");
    expect(lifetime(input({ ...DECAY, x: DECAY.x.map((v) => v ** 2) }))).toContain("not evenly spaced");
    expect(lifetime(input(DECAY, { range: [10, 100] }))).toContain("Start the range after the peak");
  });

  it("never writes a number that isn't one", () => {
    const odd = [() => 5, (i: number) => i, (i: number) => 500 - i, (i: number) => (i === 200 ? 9000 : 0), (i: number) => (i === 200 ? 9000 : 3), (i: number) => (i < 200 ? 0 : 1), (i: number) => -i, (i: number) => (i % 7 ? 0 : 60), (i: number) => (i > 480 ? 1e6 : 0)];
    for (const f of odd) {
      const decay = trace("odd", Float64Array.from({ length: 500 }, (_, i) => f(i)), 0.1);
      for (const prompt of [undefined, trace("p", PULSE.slice(0, 500), 0.1, "irf"), decay]) {
        for (const exponentials of [1, 2, 3]) {
          const o = input(decay, { prompt, exponentials, phi: 0.5 });
          const r = lifetime(o);
          if (typeof r !== "string") expect(plainReport("t", lifetimeReport(o, r))).not.toMatch(/NaN|Infinity|undefined/);
        }
      }
    }
  });

  it("writes errors to the figure they allow", () => {
    expect(withError(24.0432, 0.0421)).toBe("24.04 \u00b1 0.04");
    expect(withError(6.0145, 0.0163)).toBe("6.014 \u00b1 0.016");
    expect(withError(1234, 56)).toBe("1234 \u00b1 56");
  });

  it("chooses and converts time units", () => {
    expect([timeUnit(20).name, timeUnit(5000).name, timeUnit(3e6).name]).toEqual(["ns", "\u03bcs", "ms"]);
    expect(convertX(2500, "ns", "us")).toBeCloseTo(2.5, 12);
    expect(convertX(2.5, "ms", "ns")).toBeCloseTo(2.5e6, 6);
    expect(toUnit(DECAY, "us").y).toEqual(DECAY.y); // counts per channel don't change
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
});

describe("g-factors", () => {
  const spec = (kind: Kind, f: (nm: number) => number, from = 400, to = 700): Spectrum => {
    const x = Float64Array.from({ length: to - from + 1 }, (_, i) => from + i);
    return { name: kind, source: "s", kind, x, y: x.map(f), xUnit: "nm", yUnit: "", warnings: [] };
  };
  const band = (nm: number) => Math.exp(-(((nm - 550) / 30) ** 2));
  const base = (): GInput => ({ cd: spec("cd", (nm) => 16.49 * band(nm)), absorbance: spec("absorption", (nm) => 0.5 * band(nm)), factor: 1, least: 0.05 });
  const at = (o: GInput, nm = 550) => {
    const s = gSpectrum(o);
    if (typeof s === "string") throw new Error(s);
    return gAt(s, nm)!.g;
  };

  it("divides \u0394A by A", () => {
    // 16.49 mdeg is \u0394A = 5e-4, so g = 1e-3 everywhere
    const s = gSpectrum(base());
    if (typeof s === "string") throw new Error(s);
    for (const v of s.y) expect(v).toBeCloseTo(1e-3, 9);
    expect(Math.min(...s.x)).toBeGreaterThan(500); // where A passes 0.05
    expect(s.weak).toBeGreaterThan(100);
    expect(gReport(base(), s, 550)!.results[0].value).toBe("1.00 \u00d7 10^{\u22123}");
  });

  it("takes off solvent scans and a flat offset", () => {
    const o = base();
    const shifted = { ...o, cd: spec("cd", (nm) => 16.49 * band(nm) + 2), absorbance: spec("absorption", (nm) => 0.5 * band(nm) + 0.1) };
    expect(at(shifted)).not.toBeCloseTo(1e-3, 5);
    expect(at({ ...shifted, zeroAt: 690 })).toBeCloseTo(1e-3, 6);
    expect(at({ ...shifted, cdBlank: spec("cd", () => 2), absorbanceBlank: spec("absorption", () => 0.1) })).toBeCloseTo(1e-3, 9);
    expect(at({ ...o, factor: 10 })).toBeCloseTo(1e-4, 9);
  });

  it("leaves out readings with too little light, and says so", () => {
    const o = { ...base(), ht: spec("ht", (nm) => (nm < 540 ? HT_LIMIT + 50 : 400)) };
    const s = gSpectrum(o);
    if (typeof s === "string") throw new Error(s);
    expect(Math.min(...s.x)).toBe(540);
    expect(gReport(o, s, 550)!.cautions.join(" ")).toContain("detector voltage was 700 V or more");
    expect(gSpectrum({ ...o, ht: spec("ht", () => 900) })).toContain("above 700 V almost everywhere");
  });

  it("explains traces that don't go together", () => {
    expect(gSpectrum({ ...base(), absorbance: spec("absorption", () => 1, 750, 900) })).toContain("don't cover the same wavelengths");
    expect(gSpectrum({ ...base(), absorbance: spec("absorption", () => 0.001) })).toContain("too low almost everywhere");
    expect(gSpectrum({ ...base(), zeroAt: 900 })).toContain("lies outside");
  });

  it("adds up for a reader who checks it, on the simulated data too", () => {
    const [cd, ht, absorbance] = exampleCd();
    for (const o of [base(), { ...base(), factor: 2.5 }, { cd, ht, absorbance, factor: 1, least: 0.05 }]) {
      const s = gSpectrum(o);
      if (typeof s === "string") throw new Error(s);
      for (const nm of [540, 550, 560]) {
        const text = plainReport("t", gReport(o, s, nm)!);
        expect(wrongSums(text).wrong).toEqual([]);
        expect(wrongSums(text).checked).toBeGreaterThanOrEqual(2);
        expect(text).not.toMatch(/NaN|Infinity|undefined/);
      }
    }
  });
});

it("draws residuals under the plot, on the same axis", () => {
  const o: FigureOptions = { widthCm: 8.3, heightCm: 6.3, fontPt: 8, linePt: 1, xLabel: "Time (ns)", yLabel: "Counts", xUnit: "ns", xReverse: false, yLog: true, legend: "auto", strip: false, background: true };
  const line = { label: "a", color: "#257de0", dash: "", x: times(50, 1), y: Float64Array.from({ length: 50 }, (_, i) => 100 - i) };
  const plain = renderFigure([line], o);
  const with_ = renderFigure([line], { ...o, residuals: { x: line.x, y: line.y.map((_, i) => (i % 2 ? 1 : -1)) } });
  expect(with_.svg).toContain("Res. (");
  expect(plain.svg).not.toContain("Res. (");
  expect(with_.geometry.bottom).toBeLessThan(plain.geometry.bottom);
  expect(with_.geometry.px(25)).toBeCloseTo(plain.geometry.px(25), 0);
  expect(renderFigure([line], { ...o, residuals: { x: new Float64Array(0), y: new Float64Array(0) } }).svg).not.toMatch(/NaN|Infinity|undefined/);
  expect(renderFigure([line], { ...o, residuals: { x: line.x, y: line.x.map(() => NaN) } }).svg).not.toMatch(/NaN|Infinity|undefined/);
});
