import { describe, expect, it } from "vitest";
import { clearestBands } from "../src/core/bands";
import { curvesFor, dots, dotsReport, firstPlace, placesIn } from "../src/core/dots";
import { layOut, landscapeReport, type Asked as MapAsked } from "../src/core/landscape";
import { overlap, overlapReport } from "../src/core/overlap";
import { clearest, findFeatures, flatTop } from "../src/core/peak";
import { usable } from "../src/core/process";
import { relate, type Answer, type Asked } from "../src/core/relations";
import { areaRange, cutIn, describeTaking, takeFrom, type Taking } from "../src/core/series";
import type { Kind, Spectrum, XUnit } from "../src/core/types";
import { HC_EV_NM } from "../src/core/units";
import { mainFeature, peakReport, peakRows, yieldReport } from "../src/core/working";

/* What was once left out, misplaced or left unsaid in measurements of light. */

const random = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const noise = (seed: number) => {
  const r = random(seed);
  return () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
};
const G = (x: number, at: number, fwhm: number, h = 1) => h * Math.exp(-4 * Math.LN2 * ((x - at) / fwhm) ** 2);
const made = (kind: Kind, xUnit: XUnit, [from, to, step]: [number, number, number], f: (x: number) => number, more: Partial<Spectrum> = {}): Spectrum => {
  const x = Float64Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
  return { name: "s", source: "s", kind, x, y: x.map(f), xUnit, yUnit: "", warnings: [], ...more };
};

describe("narrow bands", () => {
  // the bands of polystyrene in ASTM E1840, as an instrument with a resolution of 8 cm-1 shows them
  const BANDS: [number, number, number][] = [[620.9, 6, 22], [795.8, 8, 9], [1001.4, 5, 100], [1031.8, 6, 30], [1155.3, 8, 12], [1450.5, 14, 14], [1583.1, 8, 14], [1602.3, 8, 32], [2852.4, 20, 14], [2904.5, 25, 22], [3054.3, 12, 60]];

  it("are found where they are, however close together and with few readings each", () => {
    for (const step of [1, 2, 3, 4]) {
      const n = noise(5);
      const s = made("other", "raman", [200, 3300, step], (v) => 5 + BANDS.reduce((t, [c, w, h]) => t + G(v, c, Math.hypot(w, 8), h), 0) + 0.1 * n());
      const at = peakRows(s, false).map((r) => r.own.x);
      expect(at, `every ${step} cm-1`).toHaveLength(BANDS.length);
      BANDS.forEach(([c], i) => expect(Math.abs(at[i] - c), `${c}, every ${step} cm-1`).toBeLessThan(0.4));
    }
  });

  it("don't make noise into peaks", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const n = noise(seed * 77);
      const [em, cd] = [made("emission", "nm", [450, 750, 1], (v) => 2000 * G(v, 600, 45) + 20 + Math.sqrt(20 + 2000 * G(v, 600, 45)) * n()), made("cd", "nm", [300, 600, 1], () => n())];
      expect(findFeatures(em), `seed ${seed}`).toHaveLength(1);
      expect(findFeatures(cd).length).toBeLessThan(2);
    }
  });

  it("are all listed, or it is said how many are not", () => {
    const comb = (n: number, kind: Kind, unit: XUnit) => made(kind, unit, [0, 60 * (n + 1), 2], (v) => Array.from({ length: n }, (_, i) => G(v, 60 * (i + 1), 14, 0.2 + 0.01 * (i % 7))).reduce((a, b) => a + b, 0));
    expect(findFeatures(comb(22, "other", "raman"))).toHaveLength(22);
    const many = clearest(comb(75, "other", "raman"));
    expect([many.list.length, many.more]).toEqual([60, 15]);
    const ir = clearestBands(comb(55, "absorption", "cm-1"));
    expect([ir.list.length, ir.more]).toEqual([55, 0]);
    expect(clearestBands(comb(110, "absorption", "cm-1")).more).toBe(10);
  });
});

describe("a top that is missing", () => {
  const n = noise(9);
  const cut = (most: number) => made("emission", "nm", [460, 740, 1], (v) => {
    const y = 4000 + G(v, 571, 40, 1.3e6);
    return Math.min(most, y + Math.sqrt(y) * n());
  });

  it("is seen through noise, and the position is the middle of what is left", () => {
    const s = cut(1e6);
    const m = mainFeature(s, peakRows(s, false))!;
    const r = peakReport(s, m.feature, false)!;
    expect(r.cautions[0]).toMatch(/flat, with several readings of the same value, so the detector was probably saturated/);
    expect(Math.abs(m.own.x - 571)).toBeLessThan(1.5);
    expect(r.steps.join(" ")).toMatch(/The top is flat from 5\d\d\.0 to 5\d\d\.0 nm/);
    expect(flatTop(cut(Infinity))).toBeUndefined();
  });

  it("isn't confused with readings that have few decimals", () => {
    for (const step of [0.1, 0.2, 0.5, 1]) for (const digits of [2, 3, 4]) for (const width of [20, 60, 120]) {
      const s = made("absorption", "nm", [400, 700, step], (v) => Number(G(v, 551.3, width, 0.4837).toFixed(digits)));
      expect(flatTop(s), `${digits} decimals every ${step} nm, ${width} nm wide`).toBeUndefined();
    }
    // the same band, cut off at 0.45
    expect(flatTop(made("absorption", "nm", [400, 700, 1], (v) => Number(Math.min(0.4, G(v, 551.3, 40, 0.4837)).toFixed(3))))).toBeDefined();
  });

  it("is told for a yield, for fitted bands, for a series and for a map", () => {
    const [good, bad] = [cut(Infinity), { ...cut(1e6), name: "dye" }];
    const ask = (sample: Spectrum, reference: Spectrum) => yieldReport({ sample: [{ emission: sample, absorbance: 0.05 }], reference: [{ emission: reference, absorbance: 0.05 }], excitation: 440, background: false, n: 1.36, nRef: 1.36, phiRef: 0.95 }).cautions.join(" ");
    expect(ask(good, good)).not.toContain("flat");
    expect(ask(bad, good)).toMatch(/top of dye is flat from 5\d\d to 5\d\d nm.*makes the yield too low/);
    expect(ask(good, bad)).toMatch(/makes the yield too high/);
    const o = { trace: bad, shape: "gauss" as const, baseline: "level" as const };
    const fit = overlap(o);
    if (typeof fit === "string") throw new Error(fit);
    expect(overlapReport(o, fit).cautions.join(" ")).toMatch(/detector was probably saturated\. The bands are then too low and too wide/);
    expect([cutIn(bad, { take: "area" }), cutIn(bad, { take: "at", at: 571 }), cutIn(bad, { take: "at", at: 640 }), cutIn(good, { take: "area" })]).toEqual([true, true, false, false]);
    const map: MapAsked = { kind: "emission", own: "nm", what: "concentration", unit: "mM", shown: "nm", light: "show", heights: "recorded", log: false, swap: false, rows: [0, 1, 2].map((at) => ({ at, x: bad.x, y: bad.y.map((v) => v / (1 + at)) })) };
    const l = layOut(map);
    if (typeof l === "string") throw new Error(l);
    expect(landscapeReport(l, map, { name: "m", simulated: false })!.cautions.join(" ")).toContain("so the detector was at its limit there");
  });
});

describe("numbers from a series", () => {
  const ask = (x: number[], y: number[], more: Partial<Asked>): Answer => {
    const r = relate({ readings: x.map((v, i) => ({ name: String(v), x: v, y: y[i] })), what: "concentration", unit: "\u03bcM", taken: { label: "Absorbance", words: "the absorbance", absorbance: true }, relation: "none", ...more });
    if (typeof r === "string") throw new Error(r);
    return r;
  };
  const times = [0, 5, 10, 15, 20, 30, 40, 50, 60];

  it("warn of an absorbance above 2, whatever they are fitted with", () => {
    const strong = /The highest absorbance is 2\.\d+\. Above about 2, stray light/;
    expect(ask(times, times.map((t) => 2.6 * Math.exp(-t / 20)), { what: "time", unit: "min", relation: "rate" }).report!.cautions.join()).toMatch(strong);
    expect(ask(times, times.map((t) => 0.2 + (2.4 * t) / (t + 12)), { relation: "bind" }).report!.cautions.join()).toMatch(strong);
    const ph = [2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(ask(ph, ph.map((v) => 0.1 + 2.3 / (1 + 10 ** (6 - v))), { what: "ph", unit: "", relation: "pka" }).report!.cautions.join()).toMatch(strong);
    expect(ask(times, times.map((t) => 1.6 * Math.exp(-t / 20)), { what: "time", unit: "min", relation: "rate" }).report!.cautions.join()).not.toMatch(strong);
  });

  it("have no half-life where a value rises evenly, and have one where it falls", () => {
    const n = noise(3);
    const up = ask(times, times.map((t) => 0.05 + 0.015 * t + 0.001 * n()), { what: "time", unit: "min", relation: "rate" });
    expect(up.form).toBe("0");
    expect(up.choices[0].cells[1]).toBe("\u2014");
    expect(up.report!.written.result).not.toContain("half-life");
    const down = ask(times, times.map((t) => 1.2 - 0.015 * t + 0.001 * n()), { what: "time", unit: "min", relation: "rate", form: "0" });
    expect(down.report!.written.result).toMatch(/a half-life of 40\.?\d* min/);
    expect(down.report!.steps.join(" ")).toMatch(/if the value goes on falling to zero/);
    // it does rise to somewhere if that is given
    expect(ask(times, times.map((t) => 0.05 + 0.015 * t + 0.001 * n()), { what: "time", unit: "min", relation: "rate", form: "0", end: 1.25 }).report!.written.result).toMatch(/a half-life of (39|40)\.?\d* min/);
  });

  it("say when one step or one partner isn't enough, and rarely when it is", () => {
    const n = noise(21);
    const ph = Array.from({ length: 15 }, (_, i) => 2 + 0.6 * i);
    const acid = (k: number[]) => ph.map((v) => 0.1 + k.reduce((t, q) => t + (0.8 / k.length) / (1 + 10 ** (q - v)), 0) + 0.004 * n());
    const why = (r: Answer) => r.report!.cautions.filter((c) => /more than chance would explain/.test(c)).length;
    expect(why(ask(ph, acid([4, 6.5]), { what: "ph", unit: "", relation: "pka" }))).toBe(1);
    const c = [0, 2, 5, 10, 15, 20, 30, 45, 70, 110];
    const bound = (m: number, h: number) => c.map((x) => {
      let [lo, hi] = [0, x];
      for (let i = 0; i < 60; i++) if ((lo + hi) / 2 + (h * (lo + hi) ** m) / ((lo + hi) ** m + 40 ** m) > x) hi = (lo + hi) / 2; else lo = (lo + hi) / 2;
      return 0.1 + 0.8 * (hi > 0 ? 1 / (1 + (20 / hi) ** m) : 0) + 0.004 * n();
    });
    for (const h of [0, 10]) expect(why(ask(c, bound(2, h), { relation: "bind", amount: h })), `steep, partner ${h}`).toBe(1);
    let wrong = 0;
    for (let k = 0; k < 60; k++) wrong += why(ask(ph, acid([6]), { what: "ph", unit: "", relation: "pka" })) + why(ask(c, bound(1, 10), { relation: "bind", amount: 10 }));
    expect(wrong).toBeLessThan(6);
  });

  it("leave out an area over less than the others have", () => {
    const x = (h: number, to = 700) => made("emission", "nm", [500, to, 1], (v) => h * G(v, 560, 40));
    const list = [x(1000), x(800, 570), x(600)];
    const o: Taking = { take: "area", range: [500, 700] };
    expect(list.map((t) => Number.isFinite(takeFrom(t, o)))).toEqual([true, false, true]);
    // without a range, the part that all of them cover, and it is named
    const range = areaRange(list)!;
    expect(range).toEqual([500, 570]);
    const areas = list.map((t) => takeFrom(t, { take: "area", range }));
    expect(areas[1] / areas[0]).toBeCloseTo(0.8, 6);
    expect(describeTaking(list, { take: "area", range }).words).toContain("from 500 to 570 nm");
    expect(areaRange([x(1), x(2)])).toBeUndefined();
    // a range typed too wide still counts as the whole spectrum
    expect(areaRange([x(1), x(2)], [300, 900])).toEqual([500, 700]);
  });
});

describe("dots too large for the curve", () => {
  const absorbs = (first: number) => made("absorption", "nm", [300, 800, 1], (v) => {
    const e = HC_EV_NM / v;
    const at = (d: number, w: number, h: number) => h * Math.exp(-(((e - HC_EV_NM / first - d) / w) ** 2) / 2);
    return at(0, 0.03, 0.2) + at(0.11, 0.04, 0.16) + 1.1 / (1 + Math.exp((HC_EV_NM / first + 0.55 - e) / 0.09));
  });
  it("don't get the size of their second band", () => {
    for (const c of curvesFor("CdSe").filter((q) => q.reads === "peak")) {
      const near = absorbs(600);
      expect(Math.abs(firstPlace(near, c)!.nm - 600), c.id).toBeLessThan(2);
      const far = absorbs(720);
      const place = firstPlace(far, c)!;
      expect(Math.abs(place.nm - 720), c.id).toBeLessThan(2);
      expect(dots({ trace: far, curve: c, place }), c.id).toMatch(/can\u2019t give a size for 7\d\d\.\d nm/);
      const second = placesIn(near, c).find((q) => q.nm < 590)!;
      const o = { trace: near, curve: c, place: second };
      const d = dots(o);
      if (typeof d !== "string") expect(dotsReport(o, d).cautions.join(" ")).toMatch(/There is also a band at (599|600)\.\d nm/);
    }
  });
});

describe("an absorption coefficient in place of an absorbance", () => {
  const title = "\u03b5 (M^{\u22121} cm^{\u22121})";
  const s = made("absorption", "nm", [400, 700, 1], (v) => 116000 * (G(v, 560, 30) + 0.8 * G(v, 420, 160)), { yTitle: title });
  it("gives the size of dots, and not how many there are", () => {
    const c = curvesFor("CdSe").find((q) => q.reads === "peak" && q.epsilon)!;
    const o = { trace: s, curve: c, place: firstPlace(s, c)! };
    const d = dots(o);
    if (typeof d === "string") throw new Error(d);
    expect([d.d > 2, d.c]).toEqual([true, undefined]);
    const r = dotsReport(o, d);
    expect(r.steps.join(" ")).toContain("and not an absorbance, so it can\u2019t tell how many dots there are");
    expect(r.cautions.join(" ")).not.toContain("stray light");
    expect(dots({ ...o, trace: { ...s, yTitle: "Absorbance", y: s.y.map((v) => v / 1e6) } as Spectrum })).toHaveProperty("c");
  });
  it("keeps its name in a series", () => {
    const t = { ...s, id: 1, visible: true } as unknown as Parameters<typeof describeTaking>[0][number];
    expect(describeTaking([t], { take: "at", at: 560 })).toMatchObject({ label: `${title} at 560 nm`, absorbance: false });
    expect(describeTaking([{ ...t, yTitle: "Absorbance" } as typeof t], { take: "at", at: 560 })).toMatchObject({ label: "Absorbance at 560 nm", absorbance: true });
  });
});

describe("where no light came through", () => {
  it("the fit of infrared bands says what is missing", () => {
    const film = made("absorption", "cm-1", [1550, 1850, 1], (v) => 0.02 + G(v, 1640, 30, 0.8) + G(v, 1735, 24, 3.6));
    const o = { trace: film, shape: "gauss" as const, baseline: "level" as const, range: [1550, 1850] as [number, number], at: [1640, 1735] };
    const r = overlap(o);
    if (typeof r === "string") throw new Error(r);
    const c = overlapReport(o, r).cautions.join(" ");
    expect(c).toMatch(/Almost no light came through from 17\d\d to 17\d\d cm.*The top of band 2 is missing/);
    expect(c).not.toContain("another band cancels it");
  });

  it("readings are kept if they can't be absorbances", () => {
    const e = made("absorption", "nm", [400, 700, 1], (v) => 116000 * G(v, 530, 32));
    expect(usable(e).from).toBeUndefined();
    expect(peakRows(e, false).map((r) => Math.round(r.own.x))).toEqual([530]);
    // a solvent that the instrument gives as 10 is still cut off
    expect(usable(made("absorption", "nm", [250, 700, 1], (v) => (v < 290 ? 10 : G(v, 530, 32, 0.6)))).from).toBeGreaterThan(289);
  });

  it("a width on a background is questioned for every kind of spectrum", () => {
    for (const kind of ["excitation", "other", "absorption", "emission"] as const) {
      const s = made(kind, kind === "other" ? "raman" : "nm", [400, 700, 1], (v) => 0.4 + G(v, 550, 40));
      const say = (bg: boolean) => peakReport(s, peakRows(s, bg)[0].feature, bg)!.cautions.join(" ");
      expect(say(false), kind).toMatch(/lower end of this trace is at 29% of the peak/);
      expect(say(true), kind).not.toContain("lower end");
    }
  });
});
