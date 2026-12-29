import { describe, expect, test } from "vitest";
import { filterEdge, scatterAt, scatterIn, type Scatter, smoothBaseline, spikesIn, sunk, without } from "../src/core/baseline";
import { average, inShort, preparation, prepare, setPrep, type Prep, type Preparable } from "../src/core/prepare";
import { area, valueAt, type Points } from "../src/core/process";
import { photons, sphereRanges, sphereReport, sphereYield, type SphereInput } from "../src/core/sphere";
import type { Trace } from "../src/core/trace";
import type { Spectrum } from "../src/core/types";
import { HC_EV_NM } from "../src/core/units";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { yieldReport } from "../src/core/working";
import { methods } from "../src/core/writeup";
import { putTogether, takeApart } from "../src/ui/drafts";
import { exampleSphere, random, SPHERE } from "../src/example";

const next = random(18);
const normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
const steps = (from: number, to: number, by: number) => Float64Array.from({ length: Math.round((to - from) / by) + 1 }, (_, i) => from + i * by);
const hill = (v: number, at: number, fwhm: number) => Math.exp(-4 * Math.LN2 * ((v - at) / fwhm) ** 2);
const trace = (o: Partial<Spectrum> & Points, more: Partial<Trace> = {}): Trace => ({ id: 1, visible: true, name: "Dots", source: "", kind: "emission", xUnit: "nm", yUnit: "", warnings: [], ...o, ...more });

describe("a smooth curve under the bands", () => {
  const x = steps(200, 3200, 2);
  const under = x.map((v) => 4000 * Math.exp(-(((v - 1500) / 1400) ** 2)) + 600);
  const bands: [number, number, number][] = [[520, 18, 900], [1001, 9, 2500], [1350, 60, 700], [1602, 25, 1200], [2900, 70, 1500]];
  const real = x.map((v) => bands.reduce((s, [at, w, h]) => s + h * hill(v, at, w), 0));

  test("follows fluorescence and leaves Raman bands", () => {
    const y = x.map((_, i) => under[i] + real[i] + 12 * normal());
    const z = smoothBaseline({ x, y }, 100)!;
    for (const [at, , h] of bands) {
      const i = x.findIndex((v) => v >= at);
      expect(Math.abs(y[i] - z[i] - real[i])).toBeLessThan(0.03 * h + 40);
    }
    expect(Math.max(...z.map((v, i) => Math.abs(v - under[i])))).toBeLessThan(60);
  });

  test("it doesn't sink under a strong background without noise", () => {
    // what a stiff curve misses of the background was once taken for bands, and then ever more of it
    const y = x.map((_, i) => 20 * under[i] + real[i]);
    const z = smoothBaseline({ x, y }, 100)!;
    for (const [at, , h] of bands) expect(Math.abs(20 * under[(at - 200) >> 1] - z[(at - 200) >> 1])).toBeLessThan(0.1 * h + 60);
  });

  test("steps between readings needn't be even, and an empty stretch does no harm", () => {
    const at = [...x.keys()].filter((i) => (i % 3 !== 1 || x[i] > 1500) && !(x[i] > 1900 && x[i] < 2100));
    const p = { x: Float64Array.from(at, (i) => x[i]), y: Float64Array.from(at, (i) => under[i] + real[i]) };
    const z = smoothBaseline(p, 100)!;
    expect(Math.max(...z.map((v, i) => Math.abs(v - under[at[i]])))).toBeLessThan(100);
  });

  test("it follows a background that bends within a few hundred wavenumbers, up to the ends", () => {
    // glass does this, and a curve that judges by itself what a band is gave up here and sank by 2,000
    const glass = x.map((v) => 5000 + 1500 * hill(v, 450, 380) + 1800 * hill(v, 1100, 400) + 2500 * hill(v, 3300, 500));
    const y = x.map((_, i) => glass[i] + real[i] + 40 * normal());
    const z = smoothBaseline({ x, y }, 70)!;
    expect(Math.max(...z.map((v, i) => Math.abs(v - glass[i])))).toBeLessThan(650);
    expect(Math.abs(z[z.length - 1] - glass[glass.length - 1])).toBeLessThan(150);
  });

  test("a straight line and a flat one come out as they are", () => {
    for (const slope of [0, 0.7, -3]) {
      const line = x.map((v) => 50 + slope * v);
      const z = smoothBaseline({ x, y: line }, 100)!;
      expect(Math.max(...z.map((v, i) => Math.abs(v - line[i])))).toBeLessThan(1e-3);
    }
    expect(smoothBaseline({ x: x.slice(0, 10), y: x.slice(0, 10) }, 100)).toBeNull();
    expect(smoothBaseline({ x, y: under }, 0)).toBeNull();
  });
});

describe("a Raman spectrum recorded across the edge of the laser filter", () => {
  const x = steps(101, 1001, 1.04);
  // glass bends within a few hundred wavenumbers, and the first readings fall away
  const under = x.map((v) => 5000 + 1500 * hill(v, 450, 380) + 1800 * hill(v, 1100, 400));
  const bands = x.map((v) => 9000 * hill(v, 396, 24) + 6000 * hill(v, 639, 30));
  const lets = x.map((v) => (v < 116 ? 1 - 0.4 * ((116 - v) / 15) ** 1.5 : 1));
  const y = x.map((_, i) => (under[i] + bands[i]) * lets[i] + 40 * normal());
  const raman = { kind: "other" as const, xUnit: "raman" as const, yUnit: "" };

  test("the edge is found, and only where there is one", () => {
    const at = filterEdge({ x, y })!;
    expect(at).toBeGreaterThan(106);
    expect(at).toBeLessThan(118);
    // recorded from further inside, where there is no light at all
    const dark = filterEdge({ x, y: y.map((v, i) => (v / lets[i]) * (0.02 + 0.98 / (1 + Math.exp(-(x[i] - 122) / 3)))) })!;
    expect(dark).toBeGreaterThan(122);
    expect(dark).toBeLessThan(138);
    // the side of a band isn't an edge, whether it starts below it or on it
    for (const from of [95, 120, 135, 141]) expect(filterEdge({ x: x.map((v) => v - 101 + from), y: x.map((v, i) => under[i] + 20000 * hill(v - 101 + from, 144, 14) + 40 * normal()) })).toBeNull();
    expect(filterEdge({ x, y: y.map((v, i) => v / lets[i]) })).toBeNull();
    expect(filterEdge({ x: x.map((v) => v + 800), y })).toBeNull();
    expect(filterEdge({ x: x.slice(0, 12), y: y.slice(0, 12) })).toBeNull();
  });

  test("what is cut off doesn't bend the baseline", () => {
    const off = (keep?: [number, number]) => {
      const p = prepare(raman, { x, y }, { under: { way: "smooth", width: 50 }, keep });
      return Math.max(...[...p.x.keys()].filter((i) => p.x[i] > 125 && p.x[i] < 950).map((i) => Math.abs(p.y[i] - 9000 * hill(p.x[i], 396, 24) - 6000 * hill(p.x[i], 639, 30))));
    };
    expect(off([112, 1001])).toBeLessThan(400);
    const p = prepare(raman, { x, y }, { under: { way: "smooth", width: 50 }, keep: [112, 1001] });
    expect(p.x[0]).toBeGreaterThanOrEqual(112);
    expect(p.under!.x).toHaveLength(p.x.length);
    const [text] = preparation([{ name: "Glass", kind: "other", xUnit: "raman", prep: { under: { way: "smooth", width: 50 }, keep: [112, 1001] } }]);
    expect(text.text).toContain("was fitted from 112 to 1001 cm");
  });

  test("a baseline that cuts through the spectrum is pointed out", () => {
    const of = (width: number) => prepare(raman, { x, y }, { under: { way: "smooth", width }, keep: [118, 1001] }).notes.join(" ");
    expect(of(1000)).toMatch(/cuts through the spectrum in places, most of all near \d+ cm/);
    expect(of(50)).toBe("");
    const flat = x.map(() => 700 + 25 * normal());
    expect(sunk(flat, x.map(() => 700))).toBe(0);
  });
});

describe("spikes", () => {
  test("a sharp band of three readings stays", () => {
    const sharp = () => steps(0, 60, 1).map((v) => 3000 + 800 * hill(v, 30, 2.2) + 40 * normal());
    // noise alone can make one of them look like a spike now and then
    expect(Array.from({ length: 60 }, () => spikesIn({ x: steps(0, 60, 1), y: sharp() }, 15).length).filter((n) => n).length).toBeLessThan(3);
    const y = sharp();
    // three readings that stand far higher do count
    [y[28], y[29], y[30], y[31], y[32]] = [3010, 4000, 6000, 4300, 2990];
    expect(spikesIn({ x: steps(0, 60, 1), y }, 15)).toEqual([{ from: 29, to: 31 }]);
  });

  const x = steps(300, 1800, 1.5);
  const clean = x.map((v) => 900 + 3000 * hill(v, 1001, 8) + 800 * hill(v, 1450, 40));
  const noisy = clean.map((v) => v + Math.sqrt(v) * normal());

  test("one, two and three readings are found and made level", () => {
    const y = noisy.slice();
    const at = [100, 300, 640, 900];
    y[100] += 2500;
    [y[300], y[301]] = [y[300] + 1800, y[301] + 900];
    [y[640], y[641], y[642]] = [y[640] + 700, y[641] + 4000, y[642] + 1500];
    y[900] += 60000;
    const found = spikesIn({ x, y }, 15);
    expect(found.map((s) => s.from)).toEqual(at);
    const back = without({ x, y }, found);
    expect(Math.max(...back.map((v, i) => Math.abs(v - clean[i]) / Math.sqrt(clean[i])))).toBeLessThan(6);
  });

  test("a sharp band isn't one, nor are noise and steps", () => {
    expect(spikesIn({ x, y: noisy }, 15)).toEqual([]);
    expect(spikesIn({ x, y: x.map((v) => 900 + 5000 * hill(v, 1001, 6.5)) }, 15)).toEqual([]);
    expect(spikesIn({ x, y: x.map((v) => (v > 900 ? 500 : 100) + normal()) }, 15)).toEqual([]);
    expect(spikesIn({ x, y: x.map(() => 7) }, 15)).toEqual([]);
  });

  test("the user is told where they were", () => {
    const y = noisy.slice();
    y[300] += 4000;
    const t = trace({ x, y, kind: "other", xUnit: "raman" });
    expect(setPrep(t, { spikes: 15 })).toEqual(["One spike was removed, at 750 cm\u207b\u00b9. Check that none of them was a band."]);
    expect(t.raw!.y[300]).toBe(y[300]);
    expect(Math.abs(t.y[300] - clean[300])).toBeLessThan(200);
    expect(inShort(t)).toBe("spikes removed");
    const said = methods({ traces: [t], unit: "raman", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [] }, [t], [], "0").methods.join(" ");
    expect(said).toContain("Raman spectra were recorded on [instrument] with a laser at");
    expect(said).not.toMatch(/slits|path length/);
  });
});

describe("scattered light", () => {
  const x = steps(300, 800, 1);
  const dots = x.map((v) => 0.4 * hill(v, 520, 30) + 0.8 / (1 + Math.exp((v - 480) / 12)));

  test("falls with a power of the wavelength that is found where nothing absorbs", () => {
    const y = x.map((v, i) => dots[i] + 0.08 * (600 / v) ** 3.4 + 0.0002 * normal());
    const s = scatterIn(x, y, [650, 800]) as Scatter;
    expect(s.power).toBeCloseTo(3.4, 1);
    const t = trace({ x, y, kind: "absorption" });
    const notes = setPrep(t, { under: { way: "scatter", range: [650, 800] } });
    expect(Math.max(...t.y.map((v, i) => Math.abs(v - dots[i])))).toBeLessThan(0.02);
    expect(t.prep!.under).toEqual({ way: "scatter", range: [650, 800], power: expect.closeTo(3.4, 1) });
    expect(notes[0]).toMatch(/power 3\.4 of the wavelength.*from 650 to 800 nm/);
    expect(preparation([t])[0]).toMatchObject({ text: "A light-scattering background was fitted from 650 to 800 nm as ~{c\u03bb}^{\u2212}^~{n}, with ~{n} = 3.4, and subtracted from the spectrum.", cites: [{ url: expect.stringContaining("ja01503a008") }] });
  });

  test("is found in electronvolts too", () => {
    const e = steps(1.55, 4.1, 0.005);
    const t = trace({ x: e, y: e.map((v) => 0.05 * (600 / (HC_EV_NM / v)) ** 4), kind: "absorption", xUnit: "eV" });
    setPrep(t, { under: { way: "scatter", range: [1.6, 2] } });
    expect(t.prep!.under).toMatchObject({ power: expect.closeTo(4, 6) });
    expect(Math.max(...t.y.map(Math.abs))).toBeLessThan(1e-4);
  });

  test("is found quickly in a long spectrum too", () => {
    const fine = steps(300, 800, 0.005);
    const y = fine.map((v) => 0.4 * hill(v, 520, 30) + 0.08 * (600 / v) ** 3 + 0.0002 * normal());
    // the time of the processor, so that other work on the computer doesn't count
    const began = process.cpuUsage().user;
    expect((scatterIn(fine, y, [650, 800]) as Scatter).power).toBeCloseTo(3, 1);
    // it took a quarter of a minute when it looked through all readings for each of them
    expect((process.cpuUsage().user - began) / 1e6).toBeLessThan(4);
  }, 60_000);

  test("an offset is told apart from it", () => {
    const t = trace({ x, y: dots.map((v) => v + 0.05), kind: "absorption" });
    expect(setPrep(t, { under: { way: "scatter", range: [650, 800] } })[0]).toContain("much of this is an offset");
    const low = trace({ x, y: dots.map((v) => v - 0.05), kind: "absorption" });
    expect(setPrep(low, { under: { way: "scatter", range: [650, 800] } })[0]).toContain("isn\u2019t above zero");
    expect(low.prep!.under).not.toHaveProperty("power");
    expect(preparation([low])).toEqual([]);
  });

  test("never takes off more than there is, nor with a power that no particle has", () => {
    // noise around zero, a tail that still absorbs, and large particles, whose scattering levels off
    const far = (y: ArrayLike<number>, range: [number, number] = [700, 800]) => {
      const s = scatterIn(x, y, range);
      return typeof s === "string" ? 0 : Math.max(...x.map((v, i) => scatterAt(s, v) - y[i]));
    };
    for (let k = 0; k < 20; k++) expect(far(dots.map((v) => v + 0.001 * normal()))).toBeLessThan(0.05);
    const tail = x.map((v, i) => dots[i] + 0.3 * Math.exp((600 - v) / 25));
    expect(far(tail)).toBeLessThan(0.05);
    const large = x.map((v) => 0.4 / (1 + (v / 600) ** 5) + 0.3 * hill(v, 480, 60));
    expect(far(large)).toBeLessThan(0.05);
    const t = trace({ x, y: large, kind: "absorption" });
    const notes = setPrep(t, { under: { way: "scatter", range: [700, 800] } });
    expect(notes[0]).toMatch(/more than the whole absorbance near \d+ nm.*the most that can be scattering/);
    expect(t.prep!.under).toMatchObject({ held: true });
    expect(preparation([t])[0].text).toContain("the power was kept between 0 and 4");
    expect(setPrep(trace({ x, y: tail, kind: "absorption" }), { under: { way: "scatter", range: [700, 800] } })[0]).toContain("something still absorbs there");
  });

  test("small particles, with the fourth power, are no reason to say that something still absorbs", () => {
    const wrong = [0.0001, 0.0003, 0.001].map((loud) => {
      let said = 0;
      for (let k = 0; k < 20; k++) {
        const notes = setPrep(trace({ x, y: x.map((v, i) => 0.2 * dots[i] + 0.01 * (600 / v) ** 4 + loud * normal()), kind: "absorption" }), { under: { way: "scatter", range: [650, 800] } });
        if (notes[0].includes("faster than scattering can")) said++;
      }
      return said;
    });
    expect(Math.max(...wrong)).toBeLessThan(3);
  });

  test("isn\u2019t held down by readings that were taken without light, or that are cut off", () => {
    const real = x.map((v, i) => dots[i] + 0.1 * (600 / v) ** 3);
    const dark = real.map((v, i) => (x[i] < 340 ? 0.1 + 0.3 * normal() : v));
    expect((scatterIn(x, dark, [650, 800]) as Scatter).power).toBeCloseTo(3, 1);
    // but the page says that they mean nothing any more
    const notes = setPrep(trace({ x, y: dark, kind: "absorption" }), { under: { way: "scatter", range: [650, 800] } }).join(" ");
    expect(Number(/From about (\d+) nm down.*Keep only/.exec(notes)?.[1])).toBeGreaterThan(325);
    expect(setPrep(trace({ x, y: real, kind: "absorption" }), { under: { way: "scatter", range: [650, 800] } }).join(" ")).not.toContain("nm down");
    const below = real.map((v, i) => (x[i] < 330 ? (x[i] - 320) / 10 : v));
    expect((scatterIn(x, below, [650, 800]) as Scatter).power).toBeCloseTo(3, 1);
    const gap = real.map((v, i) => (x[i] < 340 ? 0.2 : v));
    expect((scatterIn(x, gap, [650, 800]) as Scatter).power).toBeLessThan(2);
    expect((scatterIn(x, gap, [650, 800], 345) as Scatter).power).toBeCloseTo(3, 1);
    expect(scatterIn(x, dots, [510, 530])).toMatch(/higher than near \d+ nm/);
    expect(scatterIn(x, x.map(() => 3.5 + 0.5 * normal()), [650, 800])).toMatch(/is 3\.\d\. Hardly any light/);
  });
});

describe("the detector", () => {
  const x = steps(500, 800, 1);
  const real = x.map((v) => 1000 * hill(v, 640, 60));
  const response = (v: number) => 1 - (v - 450) / 500;
  const curve = steps(400, 780, 5);
  const seen = { id: 9, name: "Response of the PMT", xUnit: "nm" as const, x: curve, y: curve.map(response) };

  test("its response is divided out, and factors are multiplied by", () => {
    const t = trace({ x, y: real.map((v, i) => v * response(x[i])) });
    const notes = setPrep(t, { response: { ...seen, divide: true } });
    expect(t.x[t.x.length - 1]).toBe(780);
    expect(notes).toEqual(["20 of 301 readings were left out, because Response of the PMT doesn't reach them."]);
    expect(Math.max(...t.y.map((v, i) => Math.abs(v - real[i])))).toBeLessThan(1e-6);
    const u = trace({ x, y: real.map((v, i) => v * response(x[i])) });
    setPrep(u, { response: { ...seen, y: curve.map((v) => 1 / response(v)), divide: false } });
    expect(Math.max(...u.y.map((v, i) => Math.abs(v - real[i]) / 1000))).toBeLessThan(0.001);
    expect(preparation([t]).map((s) => s.text)).toEqual(["The spectrum was corrected for the spectral response of the detector, by dividing by it (Response of the PMT)."]);
  });

  test("a blank gets the same correction, once", () => {
    const water = x.map((v) => 200 * hill(v, 560, 30));
    const as = (y: Float64Array) => y.map((v, i) => v * response(x[i]));
    const t = trace({ x, y: as(real.map((v, i) => v + water[i])) });
    const blank = { id: 3, name: "Water", kind: "emission" as const, yUnit: "", times: 1, x, y: as(water) };
    setPrep(t, { response: { ...seen, divide: true }, blank });
    expect(Math.max(...t.y.map((v, i) => Math.abs(v - real[i])))).toBeLessThan(1e-6);
    const u = trace({ x, y: as(real.map((v, i) => v + water[i])) });
    setPrep(u, { response: { ...seen, divide: true }, blank: { ...blank, y: water, corrected: true } });
    expect(Math.max(...u.y.map((v, i) => Math.abs(v - real[i])))).toBeLessThan(1e-6);
  });

  test("absorption is left alone", () => {
    const t = trace({ x, y: real, kind: "absorption" });
    setPrep(t, { response: { ...seen, divide: true }, inner: { ...seen, path: 1, cell: 1, fixed: 450 } });
    expect([...t.y]).toEqual([...real]);
  });
});

describe("the inner filter effect", () => {
  const nm = steps(350, 650, 1);
  const a = (v: number) => 0.6 * hill(v, 450, 80) + 0.3 * hill(v, 380, 60);
  const absorption = { id: 5, name: "Absorption", xUnit: "nm" as const, x: nm, y: nm.map(a) };
  const x = steps(460, 750, 1);
  const real = x.map((v) => 1000 * hill(v, 530, 50));

  test("light that was lost on both ways comes back", () => {
    const t = trace({ x, y: real.map((v, i) => v * 10 ** (-(a(450) + (x[i] <= 650 ? a(x[i]) : 0)) / 2)), fixed: 450 });
    const notes = setPrep(t, { inner: { ...absorption, path: 1, cell: 1, fixed: 450 } });
    // the absorption ends at 650 nm, where it is zero, so the emission beyond stays
    expect(t.x.length).toBe(x.length);
    expect(Math.max(...t.y.map((v, i) => Math.abs(v - real[i])))).toBeLessThan(0.01);
    expect(notes[0]).toMatch(/^At most \d\d% of the light was lost, at an absorbance of 1\.\d\d for both/);
    const [s] = preparation([t]);
    expect(s.text).toContain("the antilogarithm of (~{A}_{ex} + ~{A}_{em})/2, where");
    expect(s.text).toContain("The excitation wavelength was 450 nm, and the emission wavelength was scanned.");
    // what stands in square brackets is yellow in Word, as something that is still to be filled in
    expect(s.text).not.toMatch(/[[\]]/);
  });

  test("the paths of both cells count, and too much absorbance is told", () => {
    const y = real.slice();
    const thin = prepare(trace({ x, y }), { x, y }, { inner: { ...absorption, path: 1, cell: 0.2, fixed: 450 } });
    const i = x.findIndex((v) => v === 470);
    expect(thin.y[i] / y[i]).toBeCloseTo(10 ** ((0.2 * (a(450) + a(470))) / 2), 6);
    const deep = prepare(trace({ x, y }), { x, y }, { inner: { ...absorption, path: 0.2, cell: 1, fixed: 450 } });
    expect(deep.notes.join()).toContain("dilute the sample");
    const far = prepare(trace({ x, y }), { x, y }, { inner: { ...absorption, path: 1, cell: 1, fixed: 250 } });
    expect(far.y).toBe(y);
    expect(far.notes[0]).toContain("doesn't reach 250 nm");
  });

  test("a baseline below zero doesn't give light back", () => {
    const y = real.slice();
    const low = { ...absorption, y: nm.map((v) => a(v) - 0.1), path: 1, cell: 1, fixed: 380 };
    const r = prepare(trace({ x, y }), { x, y }, { inner: low });
    r.x.forEach((v, i) => expect(r.y[i]).toBeGreaterThanOrEqual(real[x.indexOf(v)]));
    expect(r.notes.join(" ")).toMatch(/Absorption goes down to -0\.10 there\..*taken as zero/);
  });

  test("a quantum yield from corrected emission counts the absorbance itself", () => {
    // emission seen at the middle of the cell, for an absorbance far too high for the usual equation
    const seen = (A: number, phi: number, n: number) => real.map((v) => (v * phi * Math.LN10 * A * 10 ** (-A / 2)) / n ** 2);
    const at = (A: number) => ({ id: 5, name: "A", xUnit: "nm" as const, x: nm, y: nm.map((v) => A * hill(v, 420, 20)) });
    const cuvette = (A: number, phi: number, n: number, right: boolean) => {
      const t = trace({ x: x.slice(60), y: seen(A, phi, n).slice(60) }, { name: `A = ${A}` });
      if (right) setPrep(t, { inner: { ...at(A), path: 1, cell: 1, fixed: 420 } });
      return { emission: t, absorbance: A };
    };
    const o = (right: boolean) => ({ sample: [cuvette(0.8, 0.4, 1.4, right)], reference: [cuvette(0.05, 0.95, 1.36, right)], excitation: 420, background: false, n: 1.4, nRef: 1.36, phiRef: 0.95 });
    const r = yieldReport(o(true));
    expect(r.results[0].value).toBe("40%");
    expect(r.cautions.join()).not.toContain("inner-filter");
    expect(r.written.method[0].text).toContain("~{f} = 2.303~{A} is the light absorbed");
    expect(yieldReport(o(false)).results[0].value).not.toBe("40%");
  });

  test("a narrow cell counts for both, also where only one was corrected", () => {
    const at = { id: 5, name: "A", xUnit: "nm" as const, x: nm, y: nm.map(() => 0) };
    const cuvette = (cell: number | undefined) => {
      const t = trace({ x, y: real });
      if (cell) setPrep(t, { inner: { ...at, path: 1, cell, fixed: 420 } });
      return { emission: t, absorbance: 0.02 };
    };
    const phi = (a?: number, b?: number) => yieldReport({ sample: [cuvette(a)], reference: [cuvette(b)], excitation: 420, background: false, n: 1.33, nRef: 1.33, phiRef: 0.5 });
    // the same solution twice has the same yield, whatever was corrected
    for (const [a, b] of [[undefined, undefined], [1, undefined], [0.4, undefined], [undefined, 0.4], [0.4, 0.4]]) expect(parseFloat(phi(a, b).results[0].value)).toBeCloseTo(50, -0.5);
    const r = phi(0.4);
    expect(r.cautions.join()).toContain("in the same cell, 0.4 cm wide");
    expect(r.steps.join()).toContain("A = 0.008 at 420 nm for the 0.4 cm of the fluorescence cell, so f = 1");
    expect(r.written.method[0].text).toContain("over the 0.4 cm of the fluorescence cell");
    expect(phi(1).cautions).toEqual([]);
    expect(phi(0.4, 1).cautions.join()).toContain("cells of different widths");
  });
});

describe("the order of the steps", () => {
  test("saved work keeps every step, and distrusts it", () => {
    const x = steps(500, 700, 1);
    const flat = { id: 4, name: "Lamp", xUnit: "nm" as const, x, y: x.map(() => 2) };
    const prep: Prep = { spikes: 15, response: { ...flat, divide: true }, inner: { ...flat, y: x.map(() => 0.1), path: 1, cell: 0.4, fixed: 510 }, under: { way: "smooth", width: 30 }, level: [690, 700], times: 3, smooth: 7, keep: [520, 690] };
    const t = trace({ x, y: x.map((v) => 100 * hill(v, 600, 20) + (v === 640 ? 300 : 5)) });
    setPrep(t, prep);
    const work = { pictures: [], controls: {}, view: { group: "photon", unit: "nm", normalise: "none", normaliseChosen: false }, structures: [], measure: {}, traces: [t] } as unknown as StoredWork;
    const back = readWork(writeWork(work, "0")).traces[0] as Preparable;
    expect(back.prep).toEqual(t.prep);
    expect([...back.y]).toEqual([...t.y]);
    const bad = JSON.parse(writeWork(work, "0"));
    Object.assign(bad.traces[0].prep, { spikes: "many", under: { way: "smooth", width: -3 }, response: { name: "x", x: [2, 1], y: [1, 1] }, inner: { ...bad.traces[0].prep.inner, fixed: null } });
    expect(Object.keys((readWork(JSON.stringify(bad)).traces[0] as Preparable).prep!)).toEqual(["level", "times", "smooth", "keep"]);
    expect(inShort(t)).toBe("spikes removed, corrected for the detector, corrected for the inner filter effect, smooth baseline subtracted, set to zero from 690 to 700 nm, \u00d7 3, smoothed over 7, cut to 520 to 690 nm");
    const texts = preparation([t]).map((s) => s.text.slice(0, 26));
    expect(texts).toEqual(["Cosmic-ray spikes, at most", "The spectrum was corrected", "The spectrum was corrected", "A smooth baseline, stiff e", "The mean from 690 to 700 n", "The spectrum was multiplie", "The spectrum was smoothed "]);
    // a mean knows how its parts were prepared, without their numbers
    const mean = trace({ ...(average([t, t]) as Points) }, { id: 7, name: "Mean", averaged: [{ name: "Dots", prep: { response: { name: "Lamp", divide: true }, inner: { name: "A", path: 1, cell: 1, fixed: 400 } } }] });
    const again = readWork(writeWork({ ...work, traces: [mean] } as unknown as StoredWork, "0")).traces[0] as Preparable;
    expect(again.averaged).toEqual(mean.averaged);
  });
});

describe("work that is kept in the browser", () => {
  test("lists of numbers are kept apart, and only once as long as they stay the same", () => {
    const whole = Float64Array.from([1, 2, 3, 4]);
    const work = { traces: [{ x: whole, y: whole.subarray(1, 3), name: "A", nmr: { re: Float32Array.of(5) } }, { x: whole, y: Float64Array.of(9, 8), name: "B" }], group: "photon" } as never;
    const known = new WeakMap<object, number>();
    let last = 0;
    const numberOf = (v: object) => known.get(v) ?? (known.set(v, ++last), last);
    const a = takeApart(work, numberOf);
    expect(a.lists.size).toBe(4);
    expect(a.text).not.toMatch(/"0":/);
    expect(putTogether(a.text, a.lists)).toEqual(work);
    // the same lists have the same numbers the next time, so that they aren't written again
    expect(takeApart(work, numberOf).text).toBe(a.text);
    a.lists.delete(2);
    expect(() => putTogether(a.text, a.lists)).toThrow("missing");
  });
});

describe("an integrating sphere", () => {
  const x = steps(380, 750, 0.5);
  const shape = (at: number, w: number) => {
    const y = x.map((v) => hill(v, at, w));
    const all = area({ x, y });
    return y.map((v) => v / all);
  };
  const [laser, glow] = [shape(405, 3), shape(600, 40)];
  /** Photons after the beam lost `beam` in the sample, and the scattered light `around`. */
  const state = (name: string, line: number, band: number, by = (v: number) => v) => trace({ x, y: laser.map((v, i) => by((1e6 * (line * v + band * glow[i])))) }, { name });
  const states = (phi: number, beam: number, around: number) => ({
    blank: state("Empty", 1, 0),
    beside: state("Beside", 1 - around, phi * around),
    sample: state("In", (1 - beam) * (1 - around), phi * (beam + (1 - beam) * around)),
  });
  const both = (t: Trace) => ({ line: t, band: t });
  const input = (s: ReturnType<typeof states>, three: boolean, more: Partial<SphereInput> = {}): SphereInput => ({ blank: both(s.blank), sample: both(s.sample), ...(three && { beside: both(s.beside) }), line: [395, 415], band: [500, 740], weaker: 1, power: false, background: true, ...more });

  test.each([[0.9, 0.5, 0.2], [0.05, 0.3, 0.05], [0.62, 0.04, 0.3]])("both ways find a yield of %d", (phi, beam, around) => {
    const s = states(phi, beam, around);
    const [two, three] = [sphereYield(input(s, false)), sphereYield(input(s, true))];
    if (typeof two === "string" || typeof three === "string") throw new Error("no answer");
    expect(two.phi).toBeCloseTo(phi, 3);
    expect(three.phi).toBeCloseTo(phi, 3);
    expect(three.absorbed).toBeCloseTo(beam, 3);
    expect(two.absorbed).toBeCloseTo(1 - (1 - beam) * (1 - around), 3);
  });

  test("power, and a line that was recorded with a filter", () => {
    const s = states(0.6, 0.4, 0.1);
    const watts = Object.fromEntries(Object.entries(s).map(([k, t]) => [k, { ...t, y: t.y.map((v, i) => (v * 3e-4) / x[i]) }])) as typeof s;
    const p = sphereYield(input(watts, false, { power: true }));
    expect((p as { phi: number }).phi).toBeCloseTo(0.6, 3);
    expect((sphereYield(input(watts, false)) as { phi: number }).phi).toBeLessThan(0.45);
    const dim = (t: Trace) => ({ line: { ...t, y: t.y.map((v) => v / 100) }, band: t });
    const f = sphereYield({ ...input(s, false), blank: dim(s.blank), sample: dim(s.sample), weaker: 100 });
    expect((f as { phi: number }).phi).toBeCloseTo(0.6, 3);
  });

  test("emission that is absorbed again is corrected for", () => {
    // the blue side loses more, and each photon that is absorbed again has the same chance to come out
    const phi = 0.7;
    const share = x.map((v) => 0.8 / (1 + Math.exp((v - 590) / 8)));
    const lost = area({ x, y: glow.map((v, i) => v * share[i]) });
    const out = glow.map((v, i) => (phi * v * (1 - share[i])) / (1 - phi * lost));
    const s = { blank: state("Empty", 1, 0), sample: trace({ x, y: laser.map((v, i) => 1e6 * (0.5 * v + 0.5 * out[i])) }, { name: "In" }) };
    const thin = trace({ x, y: glow.map((v) => 40 * v) }, { name: "Dilute" });
    const o: SphereInput = { ...input(states(1, 0.5, 0), false), blank: both(s.blank), sample: both(s.sample), thin: { trace: thin, from: 650 } };
    const r = sphereYield(o);
    if (typeof r === "string") throw new Error(r);
    expect(r.phi).toBeLessThan(0.65);
    expect(r.again).toBeCloseTo(lost, 2);
    expect(r.inner).toBeCloseTo(phi, 2);
    const text = sphereReport(o, r);
    expect(text.results[0]).toMatchObject({ value: "70%", note: expect.stringContaining("corrected for light absorbed again") });
    expect(text.written.method.map((m) => m.cites?.[0].url.slice(-12))).toHaveLength(3);
    expect(text.sources.at(-1)!.url).toContain("1.2768926");
  });

  test("the example comes out as it was made", () => {
    const [blank, beside, sample] = exampleSphere().map((s, i) => trace(s, { id: i }));
    const ranges = sphereRanges(both(blank));
    expect(ranges.line[0]).toBeGreaterThan(395);
    expect(ranges.line[1]).toBeLessThan(415);
    const o: SphereInput = { blank: both(blank), beside: both(beside), sample: both(sample), ...ranges, weaker: 1, power: false, background: true };
    const r = sphereYield(o);
    if (typeof r === "string") throw new Error(r);
    expect(r.phi).toBeCloseTo(SPHERE.phi, 2);
    expect(r.absorbed).toBeCloseTo(SPHERE.beam, 2);
    const text = sphereReport(o, r);
    expect(text.results.map((v) => v.value)).toEqual(["71%", "38%"]);
    expect(text.cautions).toEqual([]);
    expect(text.written.method[0].text).toContain("with the sample beside the beam (b) and in the beam (c)");
    expect(text.written.method.at(-1)!.text).toMatch(/^\[Say whether/);
    expect(sphereReport(o, r, true).written.method).toHaveLength(1);
  });

  test("what can't be right is told", () => {
    const s = states(0.6, 0.4, 0.1);
    expect(sphereYield({ ...input(s, false), blank: both(s.sample), sample: both(s.blank) })).toContain("isn\u2019t weaker");
    expect(sphereYield(input(s, false, { band: [410, 700] }))).toContain("overlap");
    expect(sphereYield(input(s, false, { line: [300, 320] }))).toContain("doesn\u2019t reach");
    const cut = { ...s.blank, y: s.blank.y.map((v) => Math.min(v, 1.2e5)) };
    const o = { ...input(s, false), blank: both(cut) };
    const r = sphereYield(o);
    if (typeof r === "string") throw new Error(r);
    expect(sphereReport(o, r).cautions.join()).toContain("cut off at its top");
    // a flat top is found in readings of power too
    const watts = { ...o, power: true };
    expect(sphereReport(watts, sphereYield(watts) as never).cautions.join()).toContain("cut off at its top");
    const weak = input(states(0.6, 0.03, 0), false);
    expect(sphereReport(weak, sphereYield(weak) as never).cautions.join()).toContain("absorbed only 3.0%");
  });

  test("scans in electronvolts count photons per nm", () => {
    const e = steps(1.6, 3.3, 0.002);
    const y = e.map((v) => hill(v, 2.1, 0.1));
    const p = photons(trace({ x: e, y, xUnit: "eV" }), false);
    expect(Math.abs(area(p))).toBeCloseTo(area({ x: e, y }), 3);
    expect(valueAt(p, HC_EV_NM / 2.1)).toBeGreaterThan(0);
  });
});
