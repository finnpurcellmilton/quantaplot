import { describe, expect, test } from "vitest";
import { eventsIn, glassOf, meltOf, scanOf } from "../src/core/calorimetry";
import { renderFigure, type FigureOptions } from "../src/core/figure";
import { lossOf, lostAt, rateCurve, stagesIn, weighingOf, widthFor, type Weighing } from "../src/core/gravimetry";
import { yLabel } from "../src/core/labels";
import { countedFrom, dryAt, goneAt, leaving, leftAt, lossReport, lossRows, molarMassOf, wholeMass } from "../src/core/losses";
import { average, canBlank, canPrepare, canShift, canSmooth, canSpike, canTurn, canWeigh, canWhole, inShort, preparation, prepare, setPrep, type Preparable } from "../src/core/prepare";
import { exoIn, heatLabel, programmeOf, rateText, rising, stageNames, turnsIn } from "../src/core/thermal";
import { crystalsOf, heatReport, heatRows, WHOLE } from "../src/core/transitions";
import type { Spectrum } from "../src/core/types";
import type { Trace } from "../src/core/trace";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { caption, methods, type Shown } from "../src/core/writeup";
import { dscCurve, exampleDsc, exampleTga, tgaCurve } from "../src/example-heat";

const asTrace = (s: Partial<Spectrum>): Trace => ({ name: "a", source: "", kind: "dsc", xUnit: "C", yUnit: "W/g", warnings: [], id: 1, color: "#000", visible: true, recorded: { scan: "10 \u00b0C/min" }, ...s }) as unknown as Trace;
const RUN = { from: 20, to: 280, rate: 10 };
const MELTS = { at: 180, heat: -60, wide: [5, 2.5] as [number, number] };
const SOFTENS = { at: 90, step: 0.3, wide: [2, 2] as [number, number] };

describe("the programme of an oven", () => {
  // held, heated at 10, held, cooled at 20, held, heated at 5, with a reading for every second
  const plan: [number, number][] = [[60, 0], [600, 10], [120, 0], [240, -20], [120, 0], [900, 5]];
  const T: number[] = [30];
  for (const [s, rate] of plan) for (let i = 0; i < s; i++) T.push(T[T.length - 1] + rate / 60);
  const t = T.map((_, i) => i);

  test("ramps and holds are told apart", () => {
    const { ramps, holds } = programmeOf(t, T);
    expect(ramps.map((r) => [r.down, Math.round(r.rate!), r.even])).toEqual([[false, 10, true], [true, 20, true], [false, 5, true]]);
    ramps.forEach((r, i) => expect(Math.abs(T[r.to] - [130, 50, 125][i])).toBeLessThan(3));
    expect(holds.map((h) => Math.round(h.at))).toEqual([30, 130, 50]);
    expect(stageNames(ramps)).toEqual(["1st heating", "cooling", "2nd heating"]);
    expect(stageNames(ramps.slice(0, 1))).toEqual([""]);
  });
  test("without times, only turning round is seen", () => {
    expect(turnsIn(T).ramps.map((r) => [r.down, Math.round(T[r.from]), Math.round(T[r.to])])).toEqual([[false, 30, 130], [true, 130, 50], [false, 50, 125]]);
  });
  test("a curve against the temperature only ever goes up", () => {
    const { x, at } = rising([50, 49, 49.2, 48, 47], 0, 4, true);
    expect([...x].every((v, i) => !i || v > x[i - 1])).toBe(true);
    expect([...at]).toEqual([4, 3, 2, 1, 0]);
  });
  test("warming the sample takes up heat, which says where exothermic peaks point", () => {
    const flow = T.map((v, i) => (i ? -(v - T[i - 1]) * 60 * 0.2 : 0));
    expect(exoIn(flow, T, programmeOf(t, T))).toEqual({ way: "up", sure: true });
    expect(exoIn(flow.map((v) => -v), T, programmeOf(t, T))).toEqual({ way: "down", sure: true });
    // one heating run in W/g is enough, and one in mW isn't
    const up = T.slice(60, 660);
    const one = { ramps: [{ from: 0, to: 599, down: false, rate: 10, even: true }], holds: [] };
    expect(exoIn(up.map(() => -0.25), up, one, true)).toEqual({ way: "up", sure: true });
    expect(exoIn(up.map(() => -0.25), up, one)).toBeNull();
  });
  test("rates are given as round numbers when they are close to them", () => {
    expect([9.98, 2.5, 0.997, 7.3].map(rateText)).toEqual(["10 \u00b0C/min", "2.5 \u00b0C/min", "1 \u00b0C/min", "7.3 \u00b0C/min"]);
  });
});

describe("transitions of a DSC curve", () => {
  const made = (events: Parameters<typeof dscCurve>[0]["events"], more: Partial<Parameters<typeof dscCurve>[0]> = {}) => {
    const o = { ...RUN, ...more };
    return scanOf(asTrace({ ...dscCurve({ ...o, events }), down: o.to < o.from }))!;
  };

  test("a glass transition and a melting peak are found and measured", () => {
    const c = made([SOFTENS, MELTS]);
    const found = eventsIn(c);
    expect(found.map((f) => f.kind)).toEqual(["glass", "peak"]);
    const g = glassOf(c, found[0].from, found[0].to)!;
    expect(g.middle).toBeCloseTo(90.8, 0); // what the sensor lags behind is in it
    expect((g.step * 60) / c.rate).toBeCloseTo(0.3, 1);
    expect(g.onset).toBeLessThan(g.middle);
    expect(g.end).toBeGreaterThan(g.middle);
    const m = meltOf(c, found[1].from, found[1].to)!;
    expect(m.exo).toBe(false);
    expect(Math.abs(m.heat - 60)).toBeLessThan(1);
    expect(Math.abs(m.top - 181)).toBeLessThan(1);
    expect(m.onset!).toBeLessThan(m.top);
  });
  test("on cooling, what begins is at the warm end", () => {
    const c = made([{ at: 150, heat: 45, wide: [5, 3] }], { from: 280, to: 20 });
    const [f, ...more] = eventsIn(c);
    expect(more).toEqual([]);
    const m = meltOf(c, f.from, f.to)!;
    expect([m.exo, m.onset! > m.top, m.end! < m.top]).toEqual([true, true, true]);
    expect(Math.abs(m.heat - 45)).toBeLessThan(1);
  });
  test("a level curve has nothing in it, and its start isn't a transition", () => {
    for (const seed of [1, 2, 3, 4]) for (const way of [RUN, { ...RUN, from: 280, to: 20 }]) expect(eventsIn(made([], { ...way, seed }))).toEqual([]);
  });
  test("a kick right after the start isn't a glass transition", () => {
    const { x, y, clock } = dscCurve({ from: 280, to: 20, rate: 10, events: [] });
    const c = scanOf(asTrace({ x, y: y.map((v, i) => v + 0.05 / (1 + Math.exp(-(x[i] - 270) / 1.5))), clock, down: true }))!;
    expect(eventsIn(c).filter((f) => f.kind === "glass")).toEqual([]);
  });
  test("what crystallises after an aged glass has softened keeps its heat", () => {
    // the glass goes past its level and comes back, long before anything crystallises
    const { x, y, clock } = dscCurve({ ...RUN, events: [{ at: 65, step: 0.4, wide: [1, 1] }, { at: 69, heat: -2.4, wide: [2, 2] }, { at: 110, heat: 25, wide: [4, 5] }, { at: 160, heat: -30, wide: [6, 3] }] });
    const c = scanOf(asTrace({ x, y, clock }))!;
    const found = eventsIn(c);
    expect(found.map((f) => f.kind)).toEqual(["glass", "peak", "peak"]);
    expect(found[1].from).toBeGreaterThan(80);
    expect(Math.abs(meltOf(c, found[1].from, found[1].to)!.heat - 25)).toBeLessThan(1);
    const g = glassOf(c, found[0].from, found[0].to)!;
    expect((g.step * 60) / c.rate).toBeCloseTo(0.4, 1);
    expect(g.aged).toBeGreaterThan(0.2);
  });
  test("a jump isn't a glass transition", () => {
    const { x, y, clock } = dscCurve({ ...RUN, events: [] });
    expect(eventsIn(scanOf(asTrace({ x, y: y.map((v, i) => v - (x[i] > 150 ? 0.02 : 0)), clock }))!).filter((f) => f.kind === "glass")).toEqual([]);
    // nor is one after which the curve comes back a little
    expect(eventsIn(scanOf(asTrace({ x, y: y.map((v, i) => v - (x[i] > 150 ? 0.01 + 0.03 * Math.exp(-(x[i] - 150) / 2) : 0)), clock }))!).filter((f) => f.kind === "glass")).toEqual([]);
  });
  test("a glass that aged for long rises steeply, and is still one", () => {
    const { x, y, clock } = dscCurve({ ...RUN, events: [] });
    const soft = y.map((v, i) => v - 0.033 * (0.5 + 0.5 * Math.tanh((x[i] - 62.5) / 1.5)) - 0.09 * Math.exp(-0.5 * ((x[i] - 65.2) / (x[i] < 65.2 ? 1.3 : 2.4)) ** 2));
    const glasses = eventsIn(scanOf(asTrace({ x, y: soft, clock }))!).filter((f) => f.kind === "glass");
    expect(glasses.length).toBe(1);
  });
  test("limits close to the step give the same temperature as wide ones", () => {
    const c = made([SOFTENS]);
    const all = [[60, 120], [75, 105], [80, 102], [65, 98], [75, 100]].map(([a, b]) => glassOf(c, a, b)!);
    for (const g of all) {
      expect(Math.abs(g.middle - all[0].middle)).toBeLessThan(0.3);
      expect(g.step / all[0].step).toBeGreaterThan(0.8);
    }
  });
  test("the slower the heating, the less heat flows, and the area stays the same", () => {
    const heats = [5, 10, 20].map((rate) => meltOf(made([MELTS], { rate }), 150, 200)!.heat);
    for (const h of heats) expect(Math.abs(h - 60)).toBeLessThan(1.2);
  });
  test("kelvins give the same as degrees", () => {
    const s = dscCurve({ ...RUN, events: [MELTS] });
    const [c, k] = [scanOf(asTrace(s))!, scanOf(asTrace({ ...s, x: s.x.map((v) => v + 273.15), xUnit: "K" }))!];
    expect(meltOf(k, 150, 200)!.top).toBeCloseTo(meltOf(c, 150, 200)!.top, 6);
  });
  test("without a rate there is no heat, until it is typed", () => {
    const { x, y } = dscCurve({ ...RUN, events: [MELTS] });
    const t = asTrace({ x, y, recorded: undefined });
    expect(heatRows(t, { least: 2 })).toBeNull();
    const [r] = heatRows(t, { least: 2, rate: 10 })!;
    expect(Math.abs(r.peak!.heat - 60)).toBeLessThan(1);
    expect(heatReport(t, r, { rate: 10 }).steps.join()).toContain("which you typed");
  });
  test("the example gives what was put into it", () => {
    const rows = exampleDsc().map((s, i) => heatRows(asTrace({ ...s, id: i } as Partial<Spectrum>), { least: 2 })!);
    expect(rows.map((l) => l.map((r) => (r.glass ? "glass" : r.peak!.exo ? "exo" : "endo")))).toEqual([["glass", "exo", "endo"], ["glass", "exo"], ["glass", "endo"]]);
    const [glass, cold, melt] = rows[0];
    expect(Math.abs(glass.at - 76)).toBeLessThan(1.5);
    expect(Math.abs(cold.peak!.heat - 31)).toBeLessThan(0.6);
    expect(Math.abs(melt.peak!.heat - 43)).toBeLessThan(0.9);
    // 43 J/g melted, of which 31 J/g had only crystallised on the way
    const x = crystalsOf(rows[0], false, WHOLE.PET.heat, 1)!;
    expect(Math.abs(x.share - (100 * 12) / 140)).toBeLessThan(1);
    expect(crystalsOf(rows[0], false, WHOLE.PET.heat, 0.5)!.share).toBeCloseTo(2 * x.share, 6);
    expect(crystalsOf(rows[1], true, WHOLE.PET.heat, 1)!.formed).toBe(0);
  });
  describe("a crystallinity", () => {
    const of = (events: Parameters<typeof dscCurve>[0]["events"], whole: number, more: { to?: number; out?: number[]; from?: number; name?: string } = {}) => {
      const { out, name = "the polymer", ...run } = more;
      const o = { ...RUN, ...run };
      const t = asTrace({ ...dscCurve({ ...o, events }), down: o.to < o.from });
      const rows = heatRows(t, { least: 2, out })!;
      const x = crystalsOf(rows, o.to < o.from, whole, 1)!;
      const report = heatReport(t, rows.find((r) => r.peak && !r.out)!, { crystals: { of: x, name } });
      return { share: x.share, cautions: report.cautions.join("\n"), steps: report.steps.join("\n"), sources: report.sources.map((s) => s.url) };
    };
    const nylon = { at: 220, heat: -60, wide: [6, 2.6] as [number, number] };
    const water = { at: 105, heat: -45, wide: [17, 14] as [number, number] };

    test("says that the water of a wet sample counts as melting, and what comes out without it", () => {
      const [dry, wet, told] = [of([nylon], 230), of([water, nylon], 230), of([water, nylon], 230, { out: [105] })];
      expect(dry.share).toBeCloseTo((100 * 60) / 230, 0);
      expect(dry.cautions).not.toContain("far apart");
      expect(wet.share).toBeGreaterThan(44);
      expect(wet.cautions).toMatch(/^The peaks at 10\d and 220 \u00b0C count as melting here, although they lie far apart\. Water or a solvent that leaves takes up heat too, and so does another polymer\. Without the peak at 10\d \u00b0C, the crystallinity is 2[56]\.\d%\. /);
      expect(told.share).toBeCloseTo(dry.share, 1);
      expect(told.cautions).not.toContain("far apart");
      // one polymer often melts in two peaks
      expect(of([{ at: 205, heat: -15, wide: [3, 3] }, nylon], 230).cautions).not.toContain("far apart");
    });
    test("doesn't take off what gives off heat after the melting", () => {
      const melts = { at: 250, heat: -45, wide: [6, 2.6] as [number, number] };
      const burnt = of([melts, { at: 312, heat: 20, wide: [7, 9] }], 140, { to: 350 });
      expect(burnt.share).toBeCloseTo((100 * 45) / 140, 0);
      expect(burnt.steps).toMatch(/The exothermic peak at 31\d \u00b0C came after the melting, so it isn\u2019t crystallisation and isn\u2019t subtracted\./);
      // what crystallises between two peaks of melting is taken off, as it melts in the second
      const twice = of([{ at: 148, heat: -20, wide: [2, 2] }, { at: 158, heat: 8, wide: [2, 2] }, { at: 170, heat: -28, wide: [3, 2] }], 93);
      expect(Math.abs(twice.share - (100 * 40) / 93)).toBeLessThan(2);
      expect(twice.steps).not.toContain("came after the melting");
    });
    test("from a small difference of two large heats says how little it is worth", () => {
      const film = (forms: number) => of([{ at: 110, heat: forms, wide: [4, 5] }, { at: 150, heat: -27.6, wide: [5, 3] }], 93, { to: 200 });
      expect(film(25.4).cautions).toContain("This is a small difference between two large heats. If one of them is wrong by 5%, the crystallinity is wrong by about 1.5 percentage points.");
      expect(film(28.5).cautions).toContain("small difference");
      expect(film(12).cautions).not.toContain("small difference");
    });
    test("of PLA says how far apart the heats in the literature are, and where that is from", () => {
      const melts = { at: 170, heat: -40, wide: [5, 3] as [number, number] };
      const [pla, other] = [of([melts], 93, { name: WHOLE.PLA.name }), of([melts], 93)];
      expect(pla.cautions).toContain("for PLA from 82 to 203 J/g");
      expect(pla.sources).toContain("https://doi.org/10.1016/j.eurpolymj.2015.07.024");
      expect(other.cautions + other.sources.join()).not.toMatch(/PLA|eurpolymj/);
    });
    test("on cooling, counts what is set free, and doubts what is set free far away", () => {
      const cooled = of([{ at: 180, heat: 50, wide: [4, 3] }, { at: -20, heat: 30, wide: [3, 3] }], 230, { from: 260, to: -60 });
      expect(cooled.cautions).toMatch(/^The peaks at \u22122\d and 1\d\d \u00b0C count as crystallisation here, although they lie far apart\. Water that freezes gives off heat too/);
    });
  });
  test("what was set by hand takes the place of what was found, and keeps its name", () => {
    const t = asTrace(exampleDsc()[0] as Partial<Spectrum>);
    const rows = heatRows(t, { least: 2, hand: [{ kind: "peak", from: 225, to: 262 }], names: [{ at: 251, name: "crystals" }], out: [131] })!;
    expect(rows.map((r) => [r.hand, r.name, r.out])).toEqual([[false, undefined, false], [false, undefined, true], [true, "crystals", false]]);
    const said = heatReport(t, rows[2]);
    expect(said.steps.join("\n")).toContain("You set where it begins and ends.");
    expect(said.results[0]).toMatchObject({ name: "Peak temperature" });
  });
  test("are described with the terms of ISO 11357 in the text for Word", () => {
    const t = asTrace(exampleDsc()[0] as Partial<Spectrum>);
    const rows = heatRows(t, { least: 2 })!;
    const melts = heatReport(t, rows.find((r) => r.peak && !r.peak.exo)!).written;
    expect(melts.result).toMatch(/: the endothermic peak on heating is at 25\d\.\d \u00b0C, with an extrapolated onset at 2[345]\d\.\d \u00b0C and an enthalpy of [\d.]+ J\/g\.$/);
    expect(melts.method[0].text).toMatch(/^Peak temperatures are those at the largest distance of the DSC curve from a linear baseline .* Extrapolated onset temperatures are where the tangent .* intersects this baseline\. Enthalpies were obtained by integrating /);
    const glass = heatReport(t, rows.find((r) => r.glass)!).written;
    expect(glass.result).toMatch(/~\{T\}_\{g\} = [\d.]+ \u00b0C, with a change in heat capacity \u0394~\{c\}_~\{p\} of 0\.\d+ J g\^\{\u22121\} K\^\{\u22121\}\.$/);
    expect(glass.method[0].text).toMatch(/^Glass transition temperatures are midpoint temperatures \(half-step height\), at which /);
    // without a mass it is the heat of the whole sample, and no enthalpy
    const whole = asTrace({ ...dscCurve({ ...RUN, events: [MELTS] }), yUnit: "mW" });
    const said = heatReport(whole, heatRows(whole, { least: 2 })![0]).written;
    expect(said.result).toMatch(/ and a heat of [\d.]+ mJ\.$/);
    expect(said.method[0].text).toContain(" Heats were obtained by integrating ");
  });
  test("a heat flow without a mass gives mJ and says so", () => {
    const t = asTrace({ ...dscCurve({ ...RUN, events: [MELTS] }), yUnit: "mW" });
    const [r] = heatRows(t, { least: 2 })!;
    const said = heatReport(t, r);
    expect(said.results.find((q) => q.name === "Enthalpy (endothermic)")!.value).toMatch(/ mJ$/);
    expect(said.cautions.join()).toContain("Type the mass");
  });
});

describe("losses of a TGA curve", () => {
  const STEPS = [{ loss: 20, at: 150, energy: 95 }, { loss: 35, at: 420, energy: 220 }];
  const curve = tgaCurve({ from: 30, to: 700, rate: 10, steps: STEPS });
  const t = asTrace({ ...curve, kind: "tga", yUnit: "%", recorded: { mass: "8 mg", scan: "10 \u00b0C/min" } });
  const w = weighingOf(t);

  test("steps are found with their size and where they are fastest", () => {
    const found = stagesIn(w).map((s) => lossOf(w, s.from, s.to)!);
    expect(found.length).toBe(2);
    found.forEach((l, i) => {
      expect(Math.abs(l.loss - STEPS[i].loss)).toBeLessThan(0.2);
      expect(Math.abs(l.fastest - STEPS[i].at)).toBeLessThan(2);
    });
    expect(found[0].onset!).toBeLessThan(found[0].fastest);
    expect(found[0].middle).toBeGreaterThan(found[0].onset!);
  });
  test("the DTG curve has the loss as its area", () => {
    const d = rateCurve(t, widthFor(w));
    let area = 0;
    for (let i = 1; i < d.x.length; i++) area += ((d.y[i] + d.y[i - 1]) / 2) * (d.x[i] - d.x[i - 1]);
    expect(area).toBeCloseTo(55, 0);
    // at 10 \u00b0C/min, a minute is 10 \u00b0C
    const each = rateCurve(t, widthFor(w), "min");
    const top = d.y.indexOf(d.y.reduce((a, b) => Math.max(a, b)));
    expect(each.y[top] / d.y[top]).toBeCloseTo(10, 1);
  });
  test("where a share is gone, and what is left", () => {
    const [five, , half] = goneAt(t);
    expect(five!).toBeLessThan(150);
    expect(half!).toBeGreaterThan(400);
    expect(lostAt(w, 60)).toBeNull();
    expect(leftAt(t)!.mass).toBeCloseTo(45, 1);
    expect(leftAt(t, 300)!.mass).toBeCloseTo(80, 1);
  });
  test("a share is gone where the mass first falls that far, also if it is gained again", () => {
    const x = Float64Array.from({ length: 1201 }, (_, i) => 30 + i / 2);
    const step = (T: number, at: number) => 1 / (1 + Math.exp(-(T - at) / 6));
    const run = (f: (T: number) => number) => lostAt({ x, y: x.map(f) } as Weighing, 5)!;
    const once = run((T) => 100 - 10 * step(T, 250));
    expect(once).toBeCloseTo(250, 0);
    // oxygen taken up, and a second loss later
    expect(run((T) => 100 - 10 * step(T, 250) + 12 * step(T, 500))).toBeCloseTo(once, 1);
    expect(run((T) => 100 - 10 * step(T, 250) + 7 * step(T, 400) - 47 * step(T, 560))).toBeCloseTo(once, 1);
    // nothing was left on the pan to begin with
    expect(lostAt({ x, y: x.map(() => -2) } as Weighing, 5)).toBeNull();
    // a jolt of the balance isn't a loss
    expect(run((T) => 100 - 10 * step(T, 250) - (T > 100 && T < 104 ? 20 : 0))).toBeCloseTo(once, 1);
  });
  test("a wet sample is also counted from where it is dry", () => {
    const falls = (loss: number) => ({ loss, at: 360, energy: 200 });
    const of = (steps: Parameters<typeof tgaCurve>[0]["steps"], more: object = {}) => asTrace({ ...tgaCurve({ from: 30, to: 600, rate: 10, steps }), kind: "tga", yUnit: "%", ...more });
    const rows = (s: Trace) => lossRows(s, { least: 1 });
    const dry = of([falls(95)]);
    expect(dryAt(dry, rows(dry))).toBeNull();
    for (const water of [2, 6, 12]) {
      const wet = of([{ loss: water, at: 80, energy: 45 }, falls((95 * (100 - water)) / 100)]);
      const from = dryAt(wet, rows(wet))!;
      expect(from.at).toBeGreaterThan(110);
      expect(from.at).toBeLessThan(135);
      expect(from.mass).toBeCloseTo(100 - water, 0);
      // as if it had been dry from the start
      goneAt(wet, from.at).forEach((v, i) => expect(Math.abs(v! - goneAt(dry)[i]!)).toBeLessThan(1.5));
      if (water > 5) expect(goneAt(wet)[0]!).toBeLessThan(100);
      // once 100% was taken there by hand, there is nothing more to say
      const set = { ...wet, y: wet.y.map((v) => (100 * v) / from.mass), prep: { whole: from.at } } as Trace;
      expect(dryAt(set, rows(set))).toBeNull();
      expect(countedFrom(set).mass).toBeCloseTo(100, 0);
    }
    // the water of a hydrate leaves later, a gain isn't a loss, and what goes up whole has no dry part
    expect(dryAt(t, rows(t))).toBeNull();
    for (const steps of [[{ loss: -6, at: 100, energy: 60 }], [{ loss: 97, at: 120, energy: 70 }]]) expect(dryAt(of(steps), rows(of(steps)))).toBeNull();
    // in kelvins it is the same place
    const wet = [{ loss: 6, at: 80, energy: 45 }, falls(89)];
    const [c, k] = [of(wet), of(wet)];
    const kelvin = { ...k, x: k.x.map((v) => v + 273.15), xUnit: "K" } as Trace;
    expect(dryAt(kelvin, rows(kelvin))!.at).toBeCloseTo(dryAt(c, rows(c))!.at, 6);
  });
  test("what is lost is counted from the start of the curve, wherever that is", () => {
    const s = asTrace({ ...curve, y: curve.y.map((v) => v * 1.018), kind: "tga", yUnit: "%" });
    expect(countedFrom(s).mass).toBeCloseTo(101.8, 1);
    expect(goneAt(s)[0]!).toBeCloseTo(goneAt(t)[0]!, 6);
  });
  test("a level curve has no steps, and a gain is one of its own", () => {
    expect(stagesIn({ ...tgaCurve({ from: 30, to: 700, rate: 10, steps: [] }) })).toEqual([]);
    const up = lossRows(asTrace({ ...tgaCurve({ from: 30, to: 700, rate: 10, steps: [{ loss: -8, at: 500, energy: 200 }] }), kind: "tga", yUnit: "%" }), { least: 1 });
    expect(up.map((r) => Math.round(r.of.loss))).toEqual([-8]);
    expect(lossReport(t, up, up[0]).cautions.join()).toContain("A gain can be a reaction with the gas");
  });
  test("small molecules with the mass that was lost", () => {
    expect(leaving(18.1)[0].text).toBe("H_{2}O");
    expect(leaving(36.2).map((l) => l.text)).toContain("2 H_{2}O");
    expect(leaving(43.9)[0].text).toBe("CO_{2}");
    expect(leaving(27.8)[0].text).toBe("CO");
    expect(leaving(7)).toEqual([]);
  });
  test("a molar mass is typed as a number or a formula", () => {
    expect(molarMassOf("146.1")).toBe(146.1);
    expect(molarMassOf("146,1")).toBe(146.1);
    for (const f of ["CuSO4\u00b75H2O", "CuSO4.5H2O", "CuSO4*5 H2O", "CuSO\u2084\u00b75H\u2082O"]) expect(molarMassOf(f)).toBeCloseTo(249.68, 1);
    for (const f of ["", "x!", "0", "-3"]) expect(molarMassOf(f)).toBeUndefined();
  });
  test("the example gives off water, CO and CO\u2082", () => {
    const s = asTrace(exampleTga()[0] as Partial<Spectrum>);
    const rows = lossRows(s, { least: 1 });
    const said = rows.map((r) => lossReport(s, rows, r, { molar: molarMassOf("CaC2O4.H2O") }));
    expect(said.map((r) => r.results[1].note)).toEqual([expect.stringContaining("H_{2}O"), expect.stringContaining("CO"), expect.stringContaining("CO_{2}")]);
    expect(said[0].results[0].note).toMatch(/^1\.\d\d mg$/);
    expect(said[0].written.result).toMatch(/: mass losses of 12\.\d+% from \d+ to \d+ \u00b0C \(DTG peak at \d+ \u00b0C\), .*, with a residual mass of 3\d\.\d+% at \d+ \u00b0C\.$/);
    const how = said[0].written.method.map((m) => m.text);
    expect(how[0]).toBe("Mass losses are the differences between the masses before and after each step of the TGA curve, in % of the initial mass. Overlapping steps were separated at the minimum of the rate of mass change (DTG) between them.");
    const dry = asTrace({ ...exampleTga()[0], prep: { whole: 200 } } as Partial<Spectrum>);
    const [first, ...rest] = lossRows(dry, { least: 1 });
    expect(lossReport(dry, [first, ...rest], first).written.method[0].text).toContain("in % of the mass at 200 \u00b0C.");
  });
});

describe("preparing curves of thermal analysis", () => {
  const heat = (): Preparable & Spectrum => ({ ...asTrace({ ...dscCurve({ ...RUN, events: [MELTS] }), yUnit: "mW", exo: "up" }), readings: undefined }) as unknown as Preparable & Spectrum;
  const mass = (): Preparable & Spectrum => ({ ...asTrace({ ...tgaCurve({ from: 30, to: 700, rate: 10, steps: [{ loss: 20, at: 100, energy: 95 }, { loss: 40, at: 420, energy: 220 }] }), kind: "tga", yUnit: "%", recorded: { mass: "10 mg" } }) }) as unknown as Preparable & Spectrum;

  test("what can be done to each", () => {
    const can = (t: Spectrum) => [canPrepare, canShift, canBlank, canTurn, canWeigh, canWhole, canSpike, canSmooth].map((f) => (f as (t: Spectrum) => boolean)(t));
    expect(can(heat())).toEqual([true, true, true, true, true, false, false, false]);
    expect(can(mass())).toEqual([true, false, false, false, true, true, false, false]);
    expect(can({ ...mass(), kind: "temp", xUnit: "mins" })[0]).toBe(false);
  });
  test("a heat flow is turned over and divided by the mass", () => {
    const t = heat();
    const was = t.y[500];
    setPrep(t, { flip: true, mass: 4 });
    expect(t.y[500]).toBeCloseTo(-was / 4, 10);
    expect(inShort(t)).toMatch(/inverted.*4 mg/);
    const said = preparation([t]).map((s) => s.text).join("\n");
    expect(said).toContain("The sign of the heat flow was inverted in the DSC curve, because the file gives exothermic heat flow as negative.");
    expect(said).toContain("divided by the mass of the sample, 4 mg");
  });
  test("a mass that was typed wrong is put right in W/g", () => {
    const t = { ...heat(), yUnit: "W/g", recorded: { mass: "5 mg" } } as Preparable & Spectrum;
    const was = t.y[500];
    setPrep(t, { mass: 10 });
    expect(t.y[500]).toBeCloseTo(was / 2, 10);
  });
  test("the mass at a temperature is taken as 100%", () => {
    const t = mass();
    setPrep(t, { whole: 200 });
    expect(leftAt(t as unknown as Trace, 200)!.mass).toBeCloseTo(100, 1);
    expect(leftAt(t as unknown as Trace)!.mass).toBeCloseTo(50, 0);
    // 8 mg of the 10 mg were left there
    expect(wholeMass(t as unknown as Trace)).toBeCloseTo(8, 1);
    expect(preparation([t]).map((s) => s.text).join()).toContain("in % of that at 200 \u00b0C");
  });
  test("an empty pan is taken off", () => {
    const [t, b] = [heat(), heat()];
    const p = prepare(t, { x: t.x, y: t.y }, { blank: { name: "empty", x: b.x, y: b.y, times: 1, kind: "dsc", yUnit: "mW" } } as never);
    expect(Math.max(...p.y.map(Math.abs))).toBeLessThan(1e-9);
  });
  test("runs with other readings are averaged where all have them", () => {
    const [a, b] = [heat(), heat()];
    const p = average([a, { ...b, x: b.x.subarray(100), y: b.y.subarray(100) }]);
    expect(typeof p === "string" ? p : p.x[0]).toBeGreaterThanOrEqual(b.x[100]);
  });
});

describe("the figure, the texts and saved work", () => {
  const shown = (traces: Trace[], more: Partial<Shown> = {}): Shown => ({ traces, unit: "C", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [], ...more });
  const heats = () => exampleDsc().map((s, id) => asTrace({ ...s, id } as Partial<Spectrum>));
  const text = (all: Trace[]) => methods(shown([]), all, [], "1").methods.join("\n");

  test("axes say what they hold", () => {
    expect(heatLabel("W/g", "down")).toBe("Heat flow (W g^{\u22121}), exo down");
    expect(yLabel(["tga"], "none")).toContain("Mass (%)");
  });
  test("a caption names the runs, the gas and the direction", () => {
    const said = caption(shown(heats(), { thermal: { exo: "up" } }));
    expect(said).toContain("DSC curves");
    expect(said).toContain("10 \u00b0C/min");
    expect(said).toContain("nitrogen");
    expect(said).toContain("Exothermic heat flow points up.");
  });
  test("the methods have the instrument, the pan and the rates, and gaps for the rest", () => {
    const real = heats().map((t) => ({ ...t, recorded: { scan: "10 \u00b0C/min", mass: "6.4 mg", instrument: "NETZSCH DSC 204 F1", crucible: "Concavus Al" } }) as unknown as Trace);
    const said = text(real);
    expect(said).toContain("Differential scanning calorimetry (DSC) was carried out on a NETZSCH DSC 204 F1");
    expect(said).toContain("6.4 mg");
    expect(said).toContain("Concavus Al");
    expect(said).toContain("heated and cooled at 10 \u00b0C/min between 25 and 285 \u00b0C");
    expect(said).toContain("[gas and flow rate]");
    expect(text(heats())).toContain("simulated");
  });
  test("DTG curves say over what their slope was taken", () => {
    const both = exampleTga().map((s, id) => asTrace({ ...s, id, recorded: { scan: "10 \u00b0C/min", mass: "9.8 mg" } } as Partial<Spectrum>));
    expect(text(both)).toMatch(/DTG curves \(rate of mass loss\) are negative first derivatives of the TGA curves, from second-order polynomials fitted over [\d.]+ \u00b0C around each point\./);
  });
  test("saved work keeps the direction, the times and the steps", () => {
    const [heat] = heats();
    const [mass, slope] = exampleTga().map((s, i) => asTrace({ ...s, id: 5 + i } as Partial<Spectrum>));
    const saved = writeWork({ pictures: [], controls: {}, view: { group: "heat", unit: "C", normalise: "none", normaliseChosen: false }, structures: [], measure: {}, traces: [{ ...heat, exo: "down", prep: { flip: true, mass: 3 }, raw: { x: heat.x, y: heat.y } }, { ...mass, prep: { whole: 200 }, raw: { x: mass.x, y: mass.y } }, slope] } as unknown as StoredWork, "0");
    const [a, b, c] = readWork(saved).traces;
    expect([a.exo, a.prep, a.clock!.length, a.kind, a.xUnit]).toEqual(["down", { flip: true, mass: 3 }, heat.x.length, "dsc", "C"]);
    expect(b.prep).toEqual({ whole: 200 });
    expect([c.kind, c.slope]).toEqual(["dtg", (slope as unknown as Spectrum).slope]);
  });
  test("names that are cut in the key keep what tells them apart", () => {
    const key = (names: string[]) => {
      const { svg, geometry } = renderFigure(names.map((label) => ({ x: Float64Array.of(0, 1), y: Float64Array.of(0, 1), color: "#000", dash: "", label })), { widthCm: 6, heightCm: 5, fontPt: 8, linePt: 1, xLabel: "x", yLabel: "y", legend: "tr" } as unknown as FigureOptions);
      return { texts: [...svg.matchAll(/<text x="[\d.]+" y="[\d.]+">([^<]*)/g)].map((m) => m[1]).filter((t) => /[a-zTD]/.test(t)), names: geometry.names![0] };
    };
    const long = "a-very-long-name-of-a-file-from-an-instrument-in-another-room-of-the-same-building";
    // one file: what both begin with is left out, and that is told
    expect(key(["TGA", "DSC"].map((k) => `${long} (${k})`))).toMatchObject({ texts: ["TGA", "DSC"], names: { shared: `${long} `, cut: [] } });
    // two files: cut before what stands in brackets
    const two = key([`${long} (TGA)`, `not-${long} (DSC)`]);
    expect(two.texts.join(" ")).toMatch(/^a-very.*\u2026 \(TGA\) not-.*\u2026 \(DSC\)$/);
    expect(two.names).toMatchObject({ shared: "", cut: [0, 1] });
  });
});
