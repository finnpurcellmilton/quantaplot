import { describe, expect, it } from "vitest";
import { renderFigure, type FigureOptions, type Series } from "../src/core/figure";
import { textWidth } from "../src/core/ink";
import { asNmr, baseline, clear, develop, findPhase, frequencyOf, startWith, steady, transformed, type Nmr } from "../src/core/nmr";
import { impurities, integral, misplaced, perProton } from "../src/core/nmrpeaks";
import { amountReport, assigned, linesOf, offsetOf, paperText, referenced, rowsOf, signalReport, suggested, windowOf, without, withPart, type NmrTrace } from "../src/core/nmrsignals";
import { packSpectrum, unpackSpectrum } from "../src/core/pack";
import type { Trace } from "../src/core/trace";
import type { Spectrum } from "../src/core/types";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { caption, methods, type Shown } from "../src/core/writeup";
import { exampleNmr } from "../src/example-nmr";
import { noise } from "./make";
import { recorded, type Group, type Recording } from "./make-nmr";

/** A spectrum of a made-up signal. */
function spectrum(groups: Group[], o: Recording & { nucleus?: string; solvent?: string } = {}, how: Partial<Nmr["how"]> = {}): Spectrum & NmrTrace {
  const { mhz = 400, width = 6000, centre = 5, delay = 0, nucleus = "1H", solvent } = o;
  const { re, im } = recorded(groups, o);
  const fid = { re: steady(Float64Array.from(re)), im: steady(Float64Array.from(im)), width, centre, delay };
  const nmr: Nmr = { nucleus, mhz, solvent, fid, how: { ...startWith({ nucleus, fid }), ...how } };
  const { x, y } = develop(nmr);
  return { name: "made up", source: "", kind: "nmr", x, y, xUnit: "ppm", yUnit: "", nmr, warnings: [] };
}
const said = (t: NmrTrace) => paperText(t, rowsOf(t, suggested(t)));
const ETHYL: Group[] = [{ ppm: 7.05, n: 1 }, { ppm: 3.5, n: 2, by: [[3, 7]] }, { ppm: 1.2, n: 3, by: [[2, 7]] }];

describe("from the signal to the spectrum", () => {
  it("puts every line at its shift, with an area that follows the number of nuclei", () => {
    for (const delay of [0, 67.984]) {
      const t = spectrum([{ ppm: 9.5, n: 1 }, { ppm: 5, n: 2 }, { ppm: 0.3, n: 3, width: 3 }], { delay, phase: 35, noise: 0.002 });
      const { peaks } = linesOf(t);
      expect(peaks.map((q) => q.at.toFixed(3))).toEqual(["0.300", "5.000", "9.500"]);
      const [a, b, c] = [0.3, 5, 9.5].map((at) => integral(t, at - 0.2, at + 0.2, 400));
      expect(b / c).toBeCloseTo(2, 1);
      expect(a / c).toBeCloseTo(3, 1);
    }
  });

  it("makes lines wider by what was asked for", () => {
    const wide = (broaden: number) => linesOf(spectrum([{ ppm: 4, n: 1 }], { points: 16384, noise: 0.002 }, { broaden })).peaks[0].width;
    expect(wide(0)).toBeCloseTo(1, 1);
    expect(wide(2)).toBeCloseTo(3, 1);
  });

  it("finds the phase", () => {
    for (const phase of [-150, -40, 0, 75, 170]) {
      const t = spectrum(ETHYL, { phase, delay: 67.984, noise: 0.01 });
      const { zero, first } = t.nmr.fid ? develop(t.nmr).phase! : { zero: 0, first: 0 };
      // turned back by what it was turned
      expect(Math.abs(((((zero + phase + 180) % 360) + 360) % 360) - 180)).toBeLessThan(4);
      expect(Math.abs(first)).toBeLessThan(12);
      expect(Math.min(...t.y)).toBeGreaterThan(-0.03 * Math.max(...t.y));
    }
  });

  it("keeps lines of DEPT spectra that point down", () => {
    const fid = recorded([{ ppm: 60, n: -1 }, { ppm: 30, n: -1.2 }, { ppm: 14, n: 1.5 }], { mhz: 100, width: 20000, centre: 80, points: 16384, phase: 60, noise: 0.01 });
    const s = transformed({ re: Float64Array.from(fid.re), im: Float64Array.from(fid.im), width: 20000, centre: 80, delay: 0 }, 1, 1);
    const p = findPhase(s, 20000, "13C", true);
    const turned = ((p.zero % 180) + 180) % 180;
    expect(Math.min(Math.abs(turned - 120), 180 - Math.abs(turned - 120))).toBeLessThan(6);
  });

  it("finds it as well where lines lie so close that they turn each other", () => {
    for (const phase of [-141, 38, 118]) {
      const t = spectrum([{ ppm: 3.6, n: 2, by: [[1, 8.4], [1, 2.2]], width: 1.4 }, { ppm: 6.6, n: 1, by: [[1, 8.4], [1, 2.2]] }], { phase, noise: 0.01 });
      const p = develop(t.nmr).phase!;
      const there = p.zero + (p.first * (3.6 - p.pivot)) / 15 + phase;
      expect(Math.abs((((there + 180) % 360) + 360) % 360 - 180)).toBeLessThan(5);
    }
  });

  it("takes a slow bend off and leaves the lines alone", () => {
    const n = 8192;
    const next = noise(4);
    const bend = (i: number) => 40 + 30 * Math.sin((2.2 * i) / n);
    const line = (i: number) => 900 / (1 + ((i - 3000) / 4) ** 2);
    const y = Float64Array.from({ length: n }, (_, i) => bend(i) + line(i) + next());
    const free = clear({ re: y, im: new Float64Array(n) }, 6000, 3);
    const under = baseline(y, free);
    for (const i of [300, 3000, 5000, 7900]) expect(Math.abs(under[i] - bend(i))).toBeLessThan(2);
  });

  it("moves, turns round and takes plain lists of numbers", () => {
    const t = spectrum(ETHYL);
    const moved = develop({ ...t.nmr, how: { ...t.nmr.how, moved: 0.25 } });
    expect(moved.x[100] - t.x[100]).toBeCloseTo(0.25, 9);
    const x = Float64Array.from({ length: 500 }, (_, i) => 10 + i * 0.4);
    const n = asNmr(x, x);
    expect(n).toMatchObject({ nucleus: "13C", guessed: true });
    expect(n.mhz).toBeCloseTo(100.6, 0);
    expect(frequencyOf("31P", 400)).toBeCloseTo(161.9, 0);
  });
});

describe("the pattern of a signal", () => {
  const pattern = (by: [number, number][], more: Partial<Group> = {}, noise = 0.004) => {
    const t = spectrum([{ ppm: 3.7, n: 1, by, width: 1.1, ...more }], { noise });
    const rows = rowsOf(t, suggested(t));
    expect(rows.length).toBe(1);
    return { name: rows[0].kind, J: rows[0].m.J, at: rows[0].at };
  };

  it("is named with its couplings, the largest first", () => {
    const cases: [string, [number, number][], number[]][] = [
      ["s", [], []],
      ["d", [[1, 8.2]], [8.2]],
      ["t", [[2, 7.1]], [7.1]],
      ["q", [[3, 6.9]], [6.9]],
      ["quint", [[4, 6.6]], [6.6]],
      ["sept", [[6, 6.8]], [6.8]],
      ["dd", [[1, 2.2], [1, 8.4]], [8.4, 2.2]],
      ["dt", [[1, 15.8], [2, 6.6]], [15.8, 6.6]],
      ["td", [[2, 7.7], [1, 1.7]], [7.7, 1.7]],
      ["qd", [[3, 7.2], [1, 3.4]], [7.2, 3.4]],
      ["ddd", [[1, 8.2], [1, 5], [1, 1.9]], [8.2, 5, 1.9]],
      ["ddt", [[1, 17.1], [1, 10.3], [2, 6.6]], [17.1, 10.3, 6.6]],
    ];
    for (const [name, by, J] of cases) {
      const got = pattern(by);
      expect(got.name).toBe(name);
      got.J.forEach((j, i) => expect(Math.abs(j - J[i])).toBeLessThan(0.1));
      expect(got.at).toBeCloseTo(3.7, 3);
    }
  });

  it("says broad for a broad line, and m where lines can't be told apart", () => {
    expect(pattern([], { width: 18 }).name).toBe("br s");
    expect(pattern([[1, 7], [1, 6.1], [2, 5.2], [1, 3.3], [2, 2.7]]).name).toBe("m");
  });

  it("copes with lines that lean towards each other", () => {
    // the four lines of two protons that couple with 8.6 Hz and lie 60 Hz apart, from the solution for two spins
    const [J, apart] = [8.6, 60];
    const wide = Math.hypot(J, apart);
    const [outer, inner] = [1 - J / wide, 1 + J / wide];
    const lines = [[-(wide + J) / 2, outer], [-(wide - J) / 2, inner], [(wide - J) / 2, inner], [(wide + J) / 2, outer]];
    const t = spectrum(lines.map(([hz, n]) => ({ ppm: 7 + hz / 400, n })), { noise: 0.004 });
    const rows = rowsOf(t, suggested(t));
    expect(rows.map((r) => r.kind)).toEqual(["d", "d"]);
    for (const r of rows) {
      expect(r.m.J[0]).toBeCloseTo(J, 1);
      expect(r.n).toBeCloseTo(1, 1);
    }
  });

  it("can be told by the user", () => {
    const t = spectrum([{ ppm: 3.7, n: 1, by: [[1, 7], [1, 7.3]] }], { noise: 0.004 });
    const [item] = suggested(t);
    expect(rowsOf(t, [item])[0].kind).toBe("t");
    const [r] = rowsOf(t, [{ ...item, kind: "dd" }]);
    expect(r.kind).toBe("dd");
    expect(r.m.J.map((j) => Math.round(j))).toEqual([7, 7]);
  });
});

describe("the list of signals", () => {
  it("is what was put into the example", () => {
    const [h, c] = exampleNmr() as (Spectrum & NmrTrace)[];
    expect(said(h)).toBe("^{1}H NMR (400 MHz, CDCl_{3}) \u03b4 7.86 (d, J = 8.7 Hz, 2H), 6.63 (d, J = 8.7 Hz, 2H), 4.31 (q, J = 7.1 Hz, 2H), 4.04 (br s, 2H), 1.36 (t, J = 7.1 Hz, 3H).");
    expect(said(c)).toBe("^{13}C{^{1}H} NMR (101 MHz, CDCl_{3}) \u03b4 166.8, 150.9, 131.6, 120.1, 113.8, 60.3, 14.4.");
    expect(rowsOf(h, suggested(h)).filter((r) => r.item.skip).map((r) => r.known?.name)).toEqual(["TMS", "water", "CHCl_{3}"]);
  });

  it("knows the solvent in a spectrum that is off as a whole", () => {
    const t = spectrum([{ ppm: 6.42, n: 1 }, ...ETHYL.slice(1).map((g) => ({ ...g, ppm: g.ppm + 0.12 })), { ppm: 7.28, n: 0.5 }], { solvent: "C6D6", noise: 0.002 });
    expect(offsetOf(t)).toBeCloseTo(-0.12, 3);
    expect(rowsOf(t, suggested(t)).filter((r) => r.item.skip).map((r) => r.known?.name)).toEqual(["C_{6}D_{5}H"]);
    expect(misplaced(linesOf(t), "1H", 400, "C6D6")).toMatchObject({ name: "C_{6}D_{5}H", should: 7.16 });
    // once somebody has put it right, it stays as it is
    t.nmr = { ...t.nmr, how: { ...t.nmr.how, by: "TMS at 0.00 ppm" } };
    expect(offsetOf(t)).toBe(0);
  });

  it("counts nuclei by one signal that the user is sure of", () => {
    const t = spectrum(ETHYL, { noise: 0.002 });
    const items = suggested(t);
    const own = rowsOf(t, items, { from: items[2].from, to: items[2].to, n: 5 });
    expect(own.map((r) => Math.round(r.n))).toEqual([15, 10, 5]);
    const { steps, written } = signalReport(t, own, own[0], { from: items[2].from, to: items[2].to, n: 5 });
    expect(steps.join(" ")).toMatch(/3\.0\d\d \u00d7 5 = 1[45]\.\d\d/);
    expect(written!.result).toContain("7.05 (s, 5H)");
  });

  it("isn't misled by traces of something else", () => {
    // read from real spectra: what the areas are, and that of one proton
    for (const [areas, one] of [
      [[11.8, 6, 6.1, 6.1, 3, 2, 0.1, 0.07, 4, 0.9, 0.8, 0.3], 1],
      [[9.1, 18.4, 0.95, 0.5, 0.6, 18.8, 38.8, 28], 9.3],
      [[2.95, 22.9, 2.4, 2, 1.1, 1.95, 1, 1.07], 1],
      [[50, 101, 152], 50],
    ] as [number[], number][]) expect(Math.abs(perProton(areas) / one - 1)).toBeLessThan(0.06);
  });

  it("changes where the user drags", () => {
    const list = [{ from: 1, to: 2, note: "a" }, { from: 3, to: 4 }, { from: 5, to: 6 }];
    expect(withPart(list, 2.9, 4.2)).toEqual([list[0], { from: 2.9, to: 4.2 }, list[2]]);
    expect(withPart(list, 1.8, 2.5)).toEqual([{ from: 1, to: 1.8, note: "a" }, { from: 1.8, to: 2.5 }, list[1], list[2]]);
  });

  it("names impurities only when all their peaks are there", () => {
    const peaks = (...at: number[]) => at.map((v) => ({ at: v, height: 1, width: 1 }));
    const names = (...at: number[]) => impurities(peaks(...at), "1H", "CDCl3").map((i) => i.name);
    expect(names(2.17)).toContain("acetone");
    expect(names(2.05)).not.toContain("ethyl acetate");
    expect(names(1.24, 1.26, 1.28, 2.05, 4.09, 4.11, 4.13, 4.15)).toContain("ethyl acetate");
    expect(impurities(peaks(2.17), "1H", undefined)).toEqual([]);
  });

  it("doesn't take the wide signals of a ligand on a dot for water", () => {
    const chain = [{ ppm: 5.4, n: 2, width: 30 }, { ppm: 1.62, n: 4, width: 30 }, { ppm: 1.4, n: 20, width: 30 }, { ppm: 7.26, n: 0.3 }];
    const t = spectrum(chain, { solvent: "CDCl3", noise: 0.002, points: 16384 });
    expect(Math.max(...without(t).filter(Number.isFinite))).toBe(Math.max(...t.y));
    const known = (t: NmrTrace) => rowsOf(t, suggested(t)).filter((r) => r.known).map((r) => r.known!.name);
    expect(known(t)).toEqual(["CHCl_{3}"]);
    // a narrow line there is water, also after all lines were made wider
    const wet = [{ ppm: 5.4, n: 2 }, { ppm: 1.56, n: 1, width: 3 }, { ppm: 7.26, n: 1 }];
    for (const broaden of [0.3, 20]) expect(known(spectrum(wet, { solvent: "CDCl3", noise: 0.002 }, { broaden }))).toEqual(["water", "CHCl_{3}"]);
  });

  it("shows the part with signals, without letting the solvent decide the height", () => {
    const t = spectrum([...ETHYL, { ppm: 7.26, n: 80 }], { solvent: "CDCl3", noise: 0.002 });
    const [a, b] = windowOf(t);
    expect([a, b]).toEqual([0.5, 8]);
    const high = Math.max(...without(t).filter(Number.isFinite));
    expect(high).toBeLessThan(0.1 * Math.max(...t.y));
    expect(high).toBeCloseTo(Math.max(...Array.from(t.y).filter((_, i) => t.x[i] < 3)), 6);
  });
});

describe("amounts", () => {
  const t = spectrum([{ ppm: 6.09, n: 3 }, { ppm: 3.77, n: 9 }, { ppm: 5.35, n: 2 * 0.4, width: 6 }], { noise: 0.0005, points: 16384 });
  const rows = rowsOf(t, suggested(t));
  const at = (v: number) => rows.find((r) => Math.abs(r.at - v) < 0.02)!;

  it("come from areas and what they stand for", () => {
    const r = amountReport(t, { sample: { row: at(5.35), n: 2 }, standard: { row: at(6.09), n: 3, name: "1,3,5-trimethoxybenzene" }, concentration: 10, dots: 20 });
    const value = (name: string) => Number.parseFloat(r.results.find((q) => q.name === name)!.value);
    // 0.4 molecules for each one of the standard: 4 mmol/L, and 200 for each particle
    expect(Math.abs(value("Molecules for each one of the standard") - 0.4)).toBeLessThan(0.02);
    expect(Math.abs(value("Concentration") - 4)).toBeLessThan(0.2);
    expect(Math.abs(value("Ligands for each particle") - 200)).toBeLessThan(10);
    expect(r.cautions!.join(" ")).toContain("doesn\u2019t say how long");
    expect(r.written!.result).toMatch(/^The \^\{1\}H NMR spectrum of .*, with 1,3,5-trimethoxybenzene as the internal standard, gives a concentration of [34][\d.]* mmol\/L and \d+ ligands per particle\.$/);
    const alone = amountReport(t, { sample: { row: at(5.35), n: 2 }, standard: { row: at(6.09), n: 3, name: "" } });
    expect(alone.written!.result).toMatch(/with \[standard\] as the internal standard, gives a molar ratio of 0\.[34]\d* to the standard\.$/);
  });

  it("give a purity from what was weighed", () => {
    const r = amountReport(t, { sample: { row: at(5.35), n: 2 }, standard: { row: at(3.77), n: 9, name: "" }, weighed: { sample: 10, sampleMass: 200, standard: 16.819, standardMass: 168.19, purity: 99 } });
    // 0.1 mmol of the standard and 0.04 mmol of the sample, which are 8 of its 10 mg
    expect(Math.abs(Number.parseFloat(r.results.at(-1)!.value) - 79.2)).toBeLessThan(3);
  });
});

describe("on the figure", () => {
  const options = (more: Partial<FigureOptions> = {}): FigureOptions => ({ widthCm: 8.3, heightCm: 6.3, fontPt: 8, linePt: 1, xLabel: "^{1}H chemical shift (ppm)", yLabel: "", xUnit: "ppm", xReverse: true, yLog: false, yBare: true, frame: "line", legend: "auto", strip: false, background: true, ...more });
  const series = (t: Spectrum, more: Partial<Series> = {}): Series => ({ label: "Ligand", color: "#257de0", dash: "", x: t.x, y: t.y, ...more });
  const t = spectrum(ETHYL, { points: 16384 });

  it("draws a long spectrum with few points, but every line at its full height", () => {
    const f = renderFigure([series(t)], options());
    expect(f.svg.length).toBeLessThan(160_000);
    const tops = [...f.svg.matchAll(/ d="(M[^"]*)"[^>]*stroke="#257de0"/g)].flatMap((m) => [...m[1].matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map((q) => [Number(q[1]), Number(q[2])]));
    const top = Math.min(...tops.map(([, y]) => y));
    expect(top).toBeCloseTo(f.geometry.py(Math.max(...t.y)), 1);
    // the axis runs from high shifts to low ones, and there is no other
    expect(f.geometry.px(1)).toBeGreaterThan(f.geometry.px(7));
    expect(f.svg).not.toMatch(/NaN|Infinity|undefined/);
  });

  it("writes areas under their signals, inside the figure", () => {
    const spans = [{ from: 1.15, to: 1.25, of: 0, text: "3.00" }, { from: 3.45, to: 3.55, of: 0, text: "2.00", curve: true }];
    const f = renderFigure([series(t)], options({ spans }));
    expect(f.svg).toMatch(/class="areas"[^]*>3\.00</);
    expect(f.geometry.py(0)).toBeLessThan(f.geometry.bottom - 10);
    // so close that they would touch: written upwards
    expect(renderFigure([series(t)], options({ spans: [spans[0], { from: 1.26, to: 1.3, of: 0, text: "1.00" }] })).svg).toMatch(/rotate\(-90\)[^>]*>3\.00</);
  });

  it("puts names on spectra that are moved apart, and cuts what would run into the next", () => {
    const high = Math.max(...t.y);
    const two = [series(t, { label: "Before", shift: high, y: t.y.map((v) => v + high) }), series(t, { label: "After", shift: 0, lid: 0.5 * high, color: "#e07025" })];
    const f = renderFigure(two, options({ legend: "along" }));
    const places = ["Before", "After"].map((name) => Number(new RegExp(`y="([-\\d.]+)"[^>]*>${name}<`).exec(f.svg)![1]));
    expect(places[0]).toBeLessThan(places[1]);
    expect(places[1]).toBeLessThan(f.geometry.py(0));
    expect(places[1]).toBeGreaterThan(f.geometry.py(high));
    const ys = [.../ d="(M[^"]*)"[^>]*stroke="#e07025"/.exec(f.svg)![1].matchAll(/[ML][-\d.]+ ([-\d.]+)/g)].map((q) => Number(q[1]));
    expect(Math.min(...ys)).toBeCloseTo(f.geometry.py(0.5 * high), 1);
    // lines on top of each other have a key instead
    expect(renderFigure([series(t), series(t, { label: "Other" })], options({ legend: "along" })).svg).toContain("Other");
  });

  it("puts a name where no band of another trace runs through it", () => {
    // two infrared spectra moved apart: a deep band of the upper one reaches down to where the lower one has space for its name
    const x = Float64Array.from({ length: 901 }, (_, i) => 4000 - 4 * i);
    const dip = (at: number, deep: number, wide = 25) => (v: number) => deep * Math.exp(-(((v - at) / wide) ** 2));
    const trace = (label: string, shift: number, dips: ((v: number) => number)[]): Series => ({ label, color: "#257de0", dash: "", x, shift, y: x.map((v) => shift + 95 - dips.reduce((n, d) => n + d(v), 0)) });
    const drawn = (deep: number[]) => {
      const { svg, geometry: g } = renderFigure([trace("Free ligand", 60, deep.map((at) => dip(at, 85))), trace("On the dots", 0, [dip(3400, 12, 200)])], options({ legend: "along", xLabel: "Wavenumber (cm^{-1})", xUnit: "cm-1", xReverse: true, yFit: true }));
      const [halo, at] = [svg.includes('stroke="#ffffff" stroke-width="2.58"'), Number(/<text x="([\d.]+)" y="[\d.]+" fill="[^"]*">On the dots</.exec(svg)![1])];
      const half = (textWidth("On the dots") * 7.36) / 2;
      return { halo, crossed: deep.some((d) => Math.abs(g.px(d) - at) < half) };
    };
    expect(drawn([3400])).toEqual({ halo: false, crossed: false });
    expect(drawn([3400, 900])).toEqual({ halo: false, crossed: false });
    // with bands everywhere it stands on one, and the line stops around the letters
    expect(drawn([500, 900, 1300, 1700, 2100, 2500, 2900, 3300, 3700])).toEqual({ halo: true, crossed: true });
  });
});

describe("saved work and the text for a paper", () => {
  const trace = (s: Spectrum): Trace => ({ ...s, id: 1, visible: true, slot: 0 });

  it("keeps the recorded signal, so that every step can be changed later", async () => {
    const s = spectrum(ETHYL, { delay: 67.984, phase: 50, noise: 0.01, solvent: "CDCl3" }, { moved: -0.03, by: "residual CHCl_{3} at 7.26 ppm" });
    const work: Omit<StoredWork, "traces"> = { pictures: [], controls: {}, view: { group: "nmr 1H", unit: "ppm", normalise: "none", normaliseChosen: false }, structures: [], measure: {} };
    const saved = writeWork({ ...work, traces: [await packSpectrum(trace(s))] }, "0");
    const back = await unpackSpectrum(readWork(saved).traces[0]);
    expect(back.nmr!.how).toEqual(s.nmr.how);
    expect(back.nmr!.fid!.delay).toBe(67.984);
    expect(back.x.length).toBe(s.x.length);
    const high = Math.max(...s.y);
    for (const i of [0, 4000, 9000, 16000]) expect(Math.abs(back.y[i] - s.y[i])).toBeLessThan(1e-4 * high);
    expect(said(back as unknown as NmrTrace)).toBe(said(s));
    // a damaged signal leaves the numbers that were saved beside it
    const bad = JSON.parse(saved);
    bad.traces[0].nmr.fid.zlib = "AAAA";
    const still = await unpackSpectrum(readWork(JSON.stringify(bad)).traces[0]);
    expect(still.x.length).toBeGreaterThan(1000);
  });

  it("opens work of earlier versions as it was left, although they kept half of a finished spectrum upside down", async () => {
    const s = spectrum(ETHYL, { noise: 0.01 });
    const { re, im } = transformed(s.nmr.fid!, 0.3, 1);
    const phase = { zero: -35, first: 60, pivot: 3.5 };
    const made = { x: s.x, y: steady(re), im: steady(im) };
    const how = { ...startWith({ nucleus: "1H", made }), phase };
    const now = develop({ nucleus: "1H", mhz: 400, made, how }).y;
    const before: Nmr = { nucleus: "1H", mhz: 400, made: { ...made, im: made.im.map((v) => -v) }, how: { ...how, phase: { ...phase, zero: 35, first: -60 } } };
    const back = await unpackSpectrum(await packSpectrum(trace({ ...s, nmr: before })));
    expect(back.nmr!.how.phase).toEqual(phase);
    expect(Math.max(...back.y.map((v, i) => Math.abs(v - now[i])))).toBeLessThan(1e-3 * Math.max(...now));
    // what this version saves stays as it is
    expect((await unpackSpectrum(await packSpectrum(back))).nmr!.how.phase).toEqual(phase);
  });

  it("says how a spectrum was recorded and what was done to it", () => {
    const s = { ...spectrum(ETHYL, { solvent: "CDCl3" }, { moved: -0.03, by: "residual CHCl_{3} at 7.26 ppm" }), recorded: { instrument: "Bruker [model]", scans: 16, pulses: "zg30", wait: "2 s", temperature: "298 K" } };
    const shown: Shown = { traces: [s], unit: "ppm", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [], nmr: { areas: true, shifts: false } };
    expect(caption(shown)).toBe("^{1}H NMR spectrum of [sample] in CDCl_{3} (400 MHz). Numbers under the signals are integrals (H).");
    const text = methods(shown, [trace(s)], [], "1").methods.join(" ");
    expect(text).toContain("^{1}H NMR spectra were recorded at 400 MHz and 298 K on a Bruker [model] in CDCl_{3}, with 16 scans, the pulse program zg30 and 2 s between scans.");
    expect(text).toContain("The FID was multiplied by an exponential window function (line broadening 0.3 Hz), zero-filled and Fourier transformed. The spectrum was phase-corrected, and a polynomial baseline was subtracted.");
    expect(text).toContain("Chemical shifts are given relative to residual CHCl_{3} at 7.26 ppm.");
    // with another spectrum that nobody has set yet, it is said which is which
    const other = { ...s, name: "Second", nmr: { ...s.nmr, how: { ...s.nmr.how, by: undefined } } };
    const two = methods({ ...shown, traces: [s, other] }, [trace(s), trace(other)], [], "1").methods.join(" ");
    expect(two).toContain("Each FID was multiplied by an exponential window function (line broadening 0.3 Hz), zero-filled and Fourier transformed. Each spectrum was phase-corrected, and a polynomial baseline was subtracted.");
    expect(two).toContain(`relative to residual CHCl_{3} at 7.26 ppm for ${s.name} (^{1}H); relative to [reference] for Second (^{1}H).`);
    const carbon = { ...other, nmr: { ...other.nmr, nucleus: "13C" } };
    expect(methods({ ...shown, traces: [s, carbon] }, [trace(s), trace(carbon)], [], "1").methods.join(" ")).toContain("ppm for ^{1}H NMR spectra; relative to [reference] for ^{13}C NMR spectra.");
    // the signals that were added from each bring that along, which isn't told again
    const added = [s, carbon].map((t) => ({ result: "^{1}H NMR", method: [referenced(t.nmr)] }));
    expect(methods({ ...shown, traces: [s, carbon] }, [trace(s), trace(carbon)], added, "1").methods.join(" ").match(/Chemical shifts are/g)).toHaveLength(1);
  });

  it("says only the steps that were taken, and of which spectrum", () => {
    const s = spectrum(ETHYL, { solvent: "CDCl3" });
    const shown: Shown = { traces: [], unit: "ppm", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [] };
    const said = (...all: Partial<NmrTrace["nmr"]["how"]>[]) => methods(shown, all.map((how, i) => trace({ ...s, name: `S${i + 1}`, nmr: { ...s.nmr, how: { ...s.nmr.how, ...how } } })), [], "1").methods.join(" ");
    expect(said({ broaden: 0, fill: 0, flat: false })).toContain(" The FID was Fourier transformed. The spectrum was phase-corrected. ");
    expect(said({ from: "file", flat: true })).toContain(" A polynomial baseline was subtracted from the spectrum. ");
    expect(said({ from: "file", flat: false, phase: { zero: 5, first: 0, pivot: 0 } })).toContain(" The spectrum was phase-corrected. ");
    expect(said({ from: "file", flat: false })).not.toMatch(/FID|phase|baseline/);
    expect(said({ from: "file", flat: true }, { from: "file", flat: true }, { broaden: 1 })).toMatch(/ For S1 \(\^\{1\}H\) and S2 \(\^\{1\}H\), a polynomial baseline was subtracted from each spectrum\. .*For S3 \(\^\{1\}H\), the FID was multiplied by .*\(line broadening 1 Hz\)/);
  });

  it("sets the numbers of a formula lower in what a signal is assigned to", () => {
    const now = (s: string) => assigned(s).replace(/_\{(\d+)\}/g, "[$1]");
    expect(["CH3", "OCH2CH3", "N(CH3)2", "ArNH2", "C6H5", "CF3", "SiH4", "CHCO2H", "CHMe2", "SiMe3", "ArNO2"].map(now)).toEqual(["CH[3]", "OCH[2]CH[3]", "N(CH[3])[2]", "ArNH[2]", "C[6]H[5]", "CF[3]", "SiH[4]", "CHCO[2]H", "CHMe[2]", "SiMe[3]", "ArNO[2]"]);
    // the place of an atom in a molecule, and what already has its subscripts
    for (const same of ["H2", "C3", "Me2", "Ph2", "H2, H6", "H-3", "H3\u2032", "NH", "aromatic", "CH_{3}"]) expect(assigned(same)).toBe(same);
  });
});
