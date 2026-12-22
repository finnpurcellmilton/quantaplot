import { describe, expect, it } from "vitest";
import { asMember, average, canPrepare, inShort, prepare, preparation, savitzkyGolay, setPrep, tidyPrep, type Blank, type Preparable } from "../src/core/prepare";
import { usable } from "../src/core/process";
import type { Kind } from "../src/core/types";
import { gauss, noise } from "./make";

const wave = Array.from({ length: 401 }, (_, i) => 400 + i);
const trace = (y: (x: number) => number, kind: Kind = "absorption", name = "Dots"): Preparable & { name: string } => ({ name, kind, xUnit: "nm", yUnit: "", x: Float64Array.from(wave), y: Float64Array.from(wave, y) });
const blank = (y: (x: number) => number, more: Partial<Blank> = {}): Blank => ({ name: "Toluene", kind: "absorption", yUnit: "", times: 1, x: Float64Array.from(wave), y: Float64Array.from(wave, y), ...more });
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

  it("leaves out what the blank doesn't reach, and steps that can't be taken", () => {
    const t = trace(() => 1);
    const short = blank(() => 0.25, { x: Float64Array.from([500, 600.5]), y: Float64Array.of(0.25, 0.25), times: 2 });
    const p = prepare(t, t, { blank: short });
    expect([p.x[0], p.x[p.x.length - 1], p.y[0]]).toEqual([500, 600, 0.5]);
    expect(p.notes[0]).toContain("300 of 401 readings were left out");
    expect(prepare(t, t, { blank: blank(() => 0, { x: Float64Array.of(1, 2), y: Float64Array.of(0, 0) }) }).notes[0]).toContain("nothing was changed");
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
