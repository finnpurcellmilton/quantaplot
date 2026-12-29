import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { asMember, average, canPrepare, inShort, leftOf, preparation, prepare, rescale, savitzkyGolay, setPrep, tidyPrep, type Blank, type Prep, type Preparable } from "../src/core/prepare";
import { usable } from "../src/core/process";
import type { Kind } from "../src/core/types";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import type { Trace } from "../src/core/trace";
import { sayUnit } from "../src/ui/charges";
import { yieldReport } from "../src/core/working";
import { gauss, noise } from "./make";

const wave = Array.from({ length: 401 }, (_, i) => 400 + i);
const trace = (y: (x: number) => number, kind: Kind = "absorption", name = "Dots"): Preparable & { name: string } => ({ name, kind, xUnit: "nm", yUnit: "", x: Float64Array.from(wave), y: Float64Array.from(wave, y) });
const blank = (y: (x: number) => number, more: Partial<Blank> = {}): Blank => ({ name: "Toluene", kind: "absorption", yUnit: "", times: 1, x: Float64Array.from(wave), y: Float64Array.from(wave, y), ...more });
/** Readings where no trace here has any. */
const FAR = { x: Float64Array.of(1, 2), y: Float64Array.of(1, 1) };
const near = (got: ArrayLike<number>, want: (x: number) => number, x: ArrayLike<number>) => Array.from(got).forEach((v, i) => expect(v).toBeCloseTo(want(x[i]), 9));

describe("smoothing", () => {
  it("agrees with SciPy, at the ends too", () => {
    const r = noise(11);
    const x = Array.from({ length: 121 }, (_, i) => 1.8 + 0.005 * i);
    const y = x.map((v) => 0.02 + 0.8 * gauss(v, 2.05, 0.09) + 0.45 * gauss(v, 2.14, 0.12) + 0.006 * r());
    const s = savitzkyGolay({ x: Float64Array.from(x), y: Float64Array.from(y) }, 11);
    // scipy.signal.savgol_filter(y, 11, 2), version 1.18.1
    const want: [number, number][] = [[0, 0.0118703725], [3, 0.0222764009], [50, 0.91790818], [60, 0.68852365], [118, 0.0170632372], [120, 0.0184989274]];
    for (const [i, v] of want) expect(s[i]).toBeCloseTo(v, 7);
  });

  it("leaves a parabola as it is, and says when it flattens a band", () => {
    const x = Float64Array.from(wave);
    near(savitzkyGolay({ x, y: x.map((v) => 1e-5 * (v - 500) ** 2) }, 21), (v) => 1e-5 * (v - 500) ** 2, x);
    const sharp = trace((v) => gauss(v, 550, 12));
    expect(prepare(sharp, sharp, { smooth: 5 }).notes).toEqual([]);
    expect(prepare(sharp, sharp, { smooth: 31 }).notes[0]).toMatch(/lowers the tallest band by about \d+%/);
    // noise that goes away isn't height that was lost
    const r = noise(3);
    const rough = trace((v) => gauss(v, 550, 100) + 0.05 * r());
    expect(prepare(rough, rough, { smooth: 21 }).notes).toEqual([]);
  });
});

describe("preparing a trace", () => {
  it("takes the steps in one order and can undo them", () => {
    const t = trace((v) => 0.1 * gauss(v, 550, 40) + 0.03 * gauss(v, 400, 80) + 0.02);
    const { x, y } = t;
    const notes = setPrep(t, { keep: [450, 700], times: 10, level: [750, 800], blank: blank((v) => 0.03 * gauss(v, 400, 80)) });
    expect(notes).toEqual([]);
    expect([t.x[0], t.x[t.x.length - 1]]).toEqual([450, 700]);
    near(t.y, (v) => gauss(v, 550, 40), t.x);
    expect(t.raw).toEqual({ x, y });
    expect(inShort(t)).toBe("blank Toluene subtracted, set to zero from 750 to 800 nm, \u00d7 10, cut to 450 to 700 nm");
    // a change starts from the recorded readings, not from the last result
    setPrep(t, { times: 2 });
    near(t.y, (v) => 2 * (0.1 * gauss(v, 550, 40) + 0.03 * gauss(v, 400, 80) + 0.02), t.x);
    setPrep(t, { times: 1, blank: undefined });
    expect([t.x, t.y, t.raw, t.prep]).toEqual([x, y, undefined, undefined]);
  });

  it("divides transmittance by the blank, in percent or not", () => {
    const t = trace((v) => 40 + 0.01 * v, "transmittance");
    const by = blank(() => 80, { kind: "transmittance", yUnit: "%T" });
    near(prepare(t, t, { blank: by }).y, (v) => ((40 + 0.01 * v) / 80) * 100, wave);
    const share = trace(() => 0.4, "transmittance");
    near(prepare(share, share, { blank: by }).y, () => 0.5, wave);
    near(prepare(share, share, { blank: blank(() => 0.8, { kind: "transmittance" }), level: [400, 500], times: 5 }).y, () => 0.5, wave);
  });

  it("takes from each row of a table its own blank, also where two rows stand at one place", () => {
    const x = Float64Array.of(1, 1, 2, 2);
    const t = { kind: "absorption" as const, xUnit: "other" as const, yUnit: "", x, y: Float64Array.of(1.1, 1.2, 2.3, 2.4) };
    near(prepare(t, t, { blank: blank(() => 0, { x, y: Float64Array.of(0.1, 0.2, 0.3, 0.4) }) }).y, (v) => v, x);
  });

  it("leaves out what the blank doesn't reach, and steps that can't be taken", () => {
    const t = trace(() => 1);
    const short = blank(() => 0.25, { x: Float64Array.from([500, 600.5]), y: Float64Array.of(0.25, 0.25), times: 2 });
    const p = prepare(t, t, { blank: short });
    expect([p.x[0], p.x[p.x.length - 1], p.y[0]]).toEqual([500, 600, 0.5]);
    expect(p.notes[0]).toContain("300 of 401 readings were left out");
    expect(prepare(t, t, { blank: blank(() => 0, FAR) }).notes[0]).toContain("so it wasn't used as a blank");
    const none = prepare(t, t, { level: [900, 950], keep: [900, 950] });
    expect(none.y).toEqual(t.y);
    expect(none.notes).toHaveLength(2);
    expect(tidyPrep({ times: 1, smooth: undefined })).toBeUndefined();
    expect(canPrepare({ kind: "decay", xUnit: "ns" })).toBe(false);
  });

  it("still trusts high readings that come from a dilution", () => {
    const t = trace((v) => 0.8 * gauss(v, 550, 60));
    const plain = { ...t, y: t.y.map((v) => 10 * v) };
    expect(usable(plain).from).toBeDefined();
    setPrep(t, { times: 10 });
    expect(usable(t).from).toBeUndefined();
  });

  it("averages repeats where they overlap", () => {
    const a = trace(() => 1);
    const b = { ...trace(() => 2), x: Float64Array.from(wave, (v) => v + 10.5) };
    const m = average([a, b]);
    if (typeof m === "string") throw new Error(m);
    expect([m.x[0], m.x[m.x.length - 1], m.y[5]]).toEqual([411, 800, 1.5]);
    expect(average([a])).toContain("two traces or more");
    expect(average([a, trace(() => 1, "emission")])).toContain("same kind");
    expect(average([a, { ...a, x: a.x.map((v) => v + 1000) }])).toContain("same range");
  });

  it("gives a mean how far its repeats lie apart, and their names where all have the same", () => {
    const run = (y: number[], called = ["A", "B", "C"]) => ({ kind: "other" as const, xUnit: "other" as const, x: Float64Array.of(1, 2, 4), y: Float64Array.from(y), called });
    const mean = (...runs: ReturnType<typeof run>[]) => {
      const m = average(runs);
      if (typeof m === "string") throw new Error(m);
      return [[...m.y], [...m.errors!], m.called];
    };
    // 2, 5 and 4 with n - 1 below: (1 + 0 + 1) / 2 and (4 + 0 + 4) / 2
    expect(mean(run([1, 5, 2]), run([2, 5, 4]), run([3, 5, 6]))).toEqual([[2, 5, 4], [1, 0, 2], ["A", "B", "C"]]);
    expect(mean(run([1, 5, 2]), run([2, 5, 4], ["A", "B", "D"]), run([3, 5, 6]))[2]).toBeUndefined();
    // two rows at one place: each reading goes with those of its own row
    const twice = (y: number[]) => ({ ...run(y), x: Float64Array.of(1, 1, 2) });
    expect(mean(twice([1, 5, 2]), twice([2, 5, 4]), twice([3, 5, 6]))).toEqual([[2, 5, 4], [1, 0, 2], ["A", "B", "C"]]);
    // repeats that are all the same have no spread, not one of 7e-17
    expect(mean(run([0.4, 1, 1]), run([0.4, 2, 2]), run([0.4, 3, 3]))[1]).toEqual([0, 1, 1]);
  });
});

describe("a step that can't be taken", () => {
  const lamp = { name: "Lamp", xUnit: "nm" as const };
  const inner = (x: number[]) => ({ inner: { ...lamp, x: Float64Array.from(x), y: Float64Array.from(x, () => 0.1), path: 1, cell: 1, fixed: 450 } });
  const CANT: [what: string, kind: Kind, step: Prep, why: string][] = [
    ["a detector", "emission", { response: { ...lamp, ...FAR, divide: true } }, "Lamp doesn't cover the range of this trace"],
    ["an absorption that stops before the excitation", "emission", inner([500, 800]), "Lamp doesn't reach 450 nm"],
    ["an absorption that stops before the emission", "emission", inner([449.5, 450.5]), "Lamp doesn't cover the range of this trace"],
    ["a blank", "absorption", { blank: blank(() => 0, FAR) }, "Toluene doesn't cover the range of this trace"],
    ["scattered light", "absorption", { under: { way: "scatter", range: [700, 800] } }, "isn\u2019t above zero"],
    ["a baseline at zero", "absorption", { level: [900, 950] }, "No readings lie in the range to set to zero"],
    ["a part to keep", "absorption", { keep: [900, 950] }, "No readings lie in the range to keep"],
    ["smoothing", "absorption", { smooth: 501 }, "There are only 401 readings"],
  ];
  const make = (kind: Kind) => trace((v) => (v < 690 ? gauss(v, 550, 30) : -0.01), kind);

  it.each(CANT)("is left out, said, and never written about: %s", (_, kind, step, why) => {
    const [t, alone] = [make(kind), make(kind)];
    setPrep(alone, { times: 10 });
    const notes = setPrep(t, { ...step, times: 10 });
    expect(notes.join()).toContain(why);
    expect(leftOf(t)).toEqual([expect.stringContaining(why)]);
    // the others are taken all the same
    expect([t.y, inShort(t), preparation([t])]).toEqual([alone.y, inShort(alone), preparation([alone])]);
    expect([t.averaged, asMember(t)]).toEqual([undefined, asMember(alone)]);
    // it can be put right later
    expect(Object.keys(t.prep!)).toEqual(expect.arrayContaining(Object.keys(step)));
  });

  it("that finds nothing to do isn't written about either", () => {
    const t = make("absorption");
    expect(setPrep(t, { spikes: 15 })).toEqual(["No spikes were found."]);
    expect([leftOf(t), inShort(t), preparation([t])]).toEqual([[], "", []]);
    const w: Preparable & { name: string } = { ...make("tga"), xUnit: "C", yUnit: "%" };
    expect(setPrep(w, { whole: 900 })[0]).toContain("lies outside this curve");
    expect([inShort(w), preparation([w])]).toEqual(["", []]);
  });

  it("leaves a quantum yield with emission that wasn't corrected", () => {
    const emission = make("emission");
    const said = () => yieldReport({ sample: [{ emission, absorbance: 0.05 }], reference: [{ emission, absorbance: 0.05 }], excitation: 420, background: false, n: 1.33, nRef: 1.33, phiRef: 0.5 }).written.method.map((m) => m.text).join();
    setPrep(emission, { response: { ...lamp, ...FAR, divide: true } });
    expect(said()).toContain("[Say whether the emission spectra were corrected");
    setPrep(emission, { response: { ...lamp, x: Float64Array.from(wave), y: Float64Array.from(wave, () => 2), divide: true } });
    expect(said()).not.toContain("[Say whether");
  });

  it("kept the others from being taken before 0.35, which is put right on opening", () => {
    const t = { ...make("absorption"), id: 1, prep: { blank: blank(() => 0, FAR), times: 10 } };
    const work = { pictures: [], controls: {}, view: { group: "photon", unit: "nm", normalise: "none", normaliseChosen: false }, structures: [], measure: {}, traces: [{ ...t, raw: { x: t.x, y: t.y } }] };
    const back = readWork(writeWork(work as never, "0.34.0")).traces[0];
    expect([...back.y]).toEqual([...t.y].map((v) => 10 * v));
  });

  // `prep` is what was asked for, so whatever is said or worked out from it could be wrong
  it("is asked for with doneOf by all but the form", () => {
    const FORM = ["core/prepare.ts", "core/work.ts", "ui/prepare.ts", "ui/charged.ts", "ui/charges.ts"];
    const files = readdirSync("src", { recursive: true }).map((f) => String(f).replaceAll("\\", "/")).filter((f) => f.endsWith(".ts") && !FORM.includes(f));
    expect(files.length).toBeGreaterThan(100);
    // where the excitation stood was typed for a correction, and is right whatever became of that
    const wrong = files.filter((f) => /\bprep\??!?\.(response|inner(?!\?\.fixed)|under|whole|level|smooth|keep)\b/.test(readFileSync(`src/${f}`, "utf8")));
    expect(wrong).toEqual([]);
  });
});

describe("what is written about it", () => {
  const prep = { blank: blank(() => 0), level: [750, 800] as [number, number], smooth: 11 };
  const [a, b] = [{ ...trace(() => 1), name: "A", prep }, { ...trace(() => 1), name: "B", prep }];

  it("says what was done to all spectra, or to which ones", () => {
    expect(preparation([a, b]).map((s) => s.text)).toEqual([
      "The spectrum of a blank (Toluene) was subtracted from all spectra.",
      "The mean from 750 to 800 nm was subtracted from all spectra, to set the baseline to zero.",
      "All spectra were smoothed with a Savitzky\u2013Golay filter of second order over 11 readings.",
    ]);
    expect(preparation([a, b])[2].cites).toHaveLength(1);
    const c = { ...trace(() => 1), name: "C" };
    expect(preparation([a, b, c])[0].text).toBe("The spectrum of a blank (Toluene) was subtracted from the spectra of A and B.");
    expect(preparation([{ ...c, prep: { times: 10 } }, a])[2].text).toBe("The spectrum of C was multiplied by 10 [to correct for dilution].");
    expect(preparation([c])).toEqual([]);
  });

  it("calls each trace what it is", () => {
    const said = (kind: Kind, xUnit: Preparable["xUnit"]) => {
      const t = { ...trace((v) => v, kind), xUnit };
      setPrep(t, { times: 2 });
      return preparation([t])[0].text;
    };
    expect(said("absorption", "nm")).toMatch(/^The spectrum was multiplied by 2/);
    expect(said("chrom", "min")).toMatch(/^The chromatogram was/);
    expect(said("xrd", "2theta")).toMatch(/^The diffraction pattern was/);
    expect(said("other", "other")).toMatch(/^The curve was/);
    expect(said("other", "nm")).toMatch(/^The spectrum was/);
  });

  it("follows a mean back to what it was made from", () => {
    const mean = { ...trace(() => 1), name: "Mean", averaged: [a, b].map(asMember) };
    expect(JSON.stringify(mean.averaged)).not.toContain('"y"');
    const said = preparation([mean]).map((s) => s.text);
    expect(said[0]).toBe("The spectrum of a blank (Toluene) was subtracted from all spectra.");
    expect(said.at(-1)).toBe("Mean is the mean of the spectra of A and B.");
    expect(preparation([{ ...mean, prep: { smooth: 7 } }]).at(-1)!.text).toContain("The spectrum of Mean was smoothed");
    expect(inShort(mean)).toBe("mean of 2");
  });
});

describe("a blank in another unit", () => {
  const x = Float64Array.from({ length: 101 }, (_, i) => i / 10);
  const run = (height: number, yUnit: string, kind: Kind = "chrom") => ({ kind, xUnit: "min" as const, yUnit, x, y: x.map((t) => height * gauss(t, 5, 1)) });
  const less = (t: ReturnType<typeof run>, b: ReturnType<typeof run>) => prepare(t, t, { blank: { name: "Blank", times: 1, ...b } });
  const top = (y: Float64Array) => Math.max(...y);

  it("is converted where that can be done", () => {
    expect(top(less(run(1200, "mAU"), run(0.6, "AU")).y)).toBeCloseTo(600, 6);
    expect(top(less(run(1.2, "AU"), run(600, "mAU")).y)).toBeCloseTo(0.6, 9);
    expect(top(less(run(5, "mV"), run(2000, "\u03bcV")).y)).toBeCloseTo(3, 9);
    expect(top(less(run(1200, "mAU"), run(600, "mAU")).y)).toBeCloseTo(600, 9);
    expect(top(less(run(12, ""), run(6, "")).y)).toBeCloseTo(6, 9);
  });

  it("isn't subtracted where it can't be, and the page says so", () => {
    const [t, current] = [run(1200, "mAU"), run(2e-6, "A", "cv")];
    for (const unit of ["pA", "counts", ""]) expect(less(t, run(600, unit)).y).toEqual(t.y);
    expect(less(t, run(600, "pA")).notes).toEqual(["Blank gives signal (pA) and this trace absorbance (mAU), so it wasn't used as a blank."]);
    for (const unit of ["A/cm2", ""]) expect(less(current, run(1e-6, unit, "cv")).y).toEqual(current.y);
    expect(top(less(current, run(1e-6, "A", "cv")).y)).toBeCloseTo(1e-6, 12);
  });

  it("gets the unit that the currents of its trace are said to have", () => {
    const t = { id: 1, name: "CV", source: "", warnings: [], visible: true, ...run(2, "", "cv") } as Trace;
    setPrep(t, { blank: { name: "Blank", times: 1, ...run(0.5, "", "cv") } });
    sayUnit(t, "\u03bcA");
    expect(top(t.y)).toBeCloseTo(1.5e-6, 12);
    sayUnit(t, "mA/cm\u00b2");
    expect(top(t.y)).toBeCloseTo(1.5e-3, 9);
    sayUnit(t, "");
    expect(top(t.y)).toBeCloseTo(1.5, 9);
  });

  it("is put right in work that was saved before this was known", () => {
    const saved = (blank: ReturnType<typeof run>, version: string) => {
      const t = { id: 1, name: "Run", source: "", warnings: [], visible: true, ...run(1200, "mAU") };
      const wrong = t.y.map((v, i) => v - blank.y[i]);
      const work = { pictures: [], controls: {}, view: { group: "min", unit: "min", normalise: "none", normaliseChosen: false }, structures: [], measure: {}, traces: [{ ...t, y: wrong, raw: { x, y: t.y }, prep: { times: 2, blank: { name: "Blank", times: 1, ...blank } } }] } as unknown as StoredWork;
      return readWork(writeWork(work, version)).traces[0];
    };
    const converted = saved(run(0.6, "AU"), "0.34.0");
    expect(top(converted.y)).toBeCloseTo(1200, 6);
    expect(converted.warnings[0]).toContain("It was converted and subtracted anew");
    const refused = saved(run(600, "pA"), "0.34.0");
    expect(top(refused.y)).toBeCloseTo(2400, 6);
    expect(refused.prep).toEqual({ times: 2 });
    expect(refused.warnings[0]).toContain("It isn't subtracted any more");
    expect(saved(run(600, "mAU"), "0.34.0").warnings).toEqual([]);
    expect(saved(run(0.6, "AU"), "0.35.0").warnings).toEqual([]);
  });
});

describe("a trace in other units", () => {
  it("keeps what was done to it", () => {
    const seconds = Float64Array.from({ length: 301 }, (_, i) => i);
    const run = () => ({ ...trace((v) => 2 * gauss(v, 120, 30) + 0.5), xUnit: "other" as const, kind: "other" as const, x: seconds, y: seconds.map((v) => 2 * gauss(v, 120, 30) + 0.5) });
    const off = { name: "Blank", kind: "other" as const, yUnit: "", times: 1, x: seconds, y: seconds.map((v) => 0.1 + v / 1000) };
    const t: Preparable = run();
    setPrep(t, { blank: off, level: [240, 300], keep: [60, 240], smooth: 5 });
    const was = { x: t.x, y: t.y };
    rescale(t, 1 / 60, 1000);
    expect([t.x[0], t.x.at(-1), t.raw!.x.at(-1)]).toEqual([1, 4, 5]);
    expect(t.prep).toMatchObject({ level: [4, 5], keep: [1, 4] });
    // the steps can be taken again, with the same result
    setPrep(t, t.prep!);
    expect(t.x).toHaveLength(was.x.length);
    t.y.forEach((v, i) => expect(v).toBeCloseTo(1000 * was.y[i], 6));
  });

  it("comes in new arrays, since what is known about readings hangs on theirs", () => {
    const t = trace((v) => v) as Preparable;
    const y = t.y;
    rescale(t, 2);
    expect(t.y).toEqual(y);
    expect(t.y).not.toBe(y);
  });
});
