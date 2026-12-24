import { describe, expect, it } from "vitest";
import { inOrder, pairsOf, pairText, pairsReport, pairsText, type PlaneTrace } from "../src/core/crosspeaks";
import { renderFigure } from "../src/core/figure";
import { without, type NmrTrace } from "../src/core/nmrsignals";
import { packSpectrum, unpackSpectrum } from "../src/core/pack";
import { crossPeaks, developPlane, highest, levelAt, levelsFrom, lowest, skyline, startPlane, tellsGroups, usualLevels, type Mode, type Plane, type PlaneFid, type PlaneHow } from "../src/core/plane";
import type { PlaneLayer } from "../src/core/planedraw";
import { keyNames, namesApart, planeCaption } from "../src/core/planetext";
import { bestPlace, ceiling, gridFrom, offsetTo, planeWindow, solventOn } from "../src/core/planeview";
import type { Trace } from "../src/core/trace";
import type { Spectrum } from "../src/core/types";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { methods, type Shown } from "../src/core/writeup";
import { exampleNmr } from "../src/example-nmr";
import { exampleNmr2d, recordedPlane } from "../src/example-nmr2d";
import { openFile, openFolders } from "../src/readers";
import { nmrFolders } from "../src/readers/nmr";
import { editedBy, sortOf } from "../src/readers/nmr2d";
import { letters, loose } from "./make-nmr";
import { altered, brukerPlane, CARBON, GROUPS, hsqc, jcampPlane, jcampSignals, jeolPlane, MHZ, stopped, varianPlane } from "./make-nmr2d";

const planeFrom = (fid: PlaneFid, about: Partial<Plane> = {}, how: Partial<PlaneHow> = {}): Plane => ({ sort: "HSQC", nuclei: ["1H", "13C"], mhz: [MHZ, CARBON], edited: true, fid, ...about, how: { ...startPlane({}), ...how } });
const peaksIn = (p: Plane) => {
  const { sheet } = developPlane(p);
  return crossPeaks(sheet, p, usualLevels(sheet).least);
};
/** The three groups, wherever they were recorded: "7.31/128.4 + , ...", by falling shifts. */
const listed = (p: Plane): string => peaksIn(p).sort((a, b) => b.y - a.y).map((q) => `${q.x.toFixed(2)}/${q.y.toFixed(0)}${q.height > 0 ? "+" : "-"}`).join(" ");
const RIGHT = GROUPS.map((g) => `${g.H.toFixed(2)}/${g.C.toFixed(0)}${g.high > 0 ? "+" : "-"}`).join(" ");
const EXAMPLES = exampleNmr2d();
const [HSQC, COSY, HMBC] = EXAMPLES as (Spectrum & PlaneTrace)[];
const [HYDROGEN, CARBONS] = exampleNmr() as (Spectrum & NmrTrace)[];

describe("from the signals to a map", () => {
  it("puts every peak in its place with its sign, however the waits were recorded", () => {
    for (const mode of ["echo", "states", "states-tppi", "tppi"] as Mode[]) {
      for (const [turn, delay] of [[0, 0], [2.1, 67.984]]) expect(`${mode} ${turn} ${listed(planeFrom(hsqc({ mode, turn, delay })))}`).toBe(`${mode} ${turn} ${RIGHT}`);
    }
    // where only sizes can be had, no peak points down
    expect(listed(planeFrom(hsqc({ mode: "size", turn: 1 })))).toBe(RIGHT.replaceAll("-", "+"));
    const [top] = peaksIn(planeFrom(hsqc()));
    expect(top.x).toBeCloseTo(1.14, 2);
    expect(Math.abs(top.y - 18.3)).toBeLessThan(0.15);
  });

  it("puts TPPI the right way up, by what the pulses do and not by its own simulator", () => {
    // each row comes half a wait later, and its first pulse is a quarter of a turn on, which mixes what States records apart
    const fine = hsqc({ mode: "states", rows: 256, width: [4000, 300 * CARBON] });
    const { points } = fine;
    const n = 128;
    const [re, im] = [new Float32Array(n * points), new Float32Array(n * points)];
    for (let r = 0; r < n; r++) {
      const [c, s] = [[1, 0], [0, 1], [-1, 0], [0, -1]][r % 4];
      for (let i = 0; i < points; i++) {
        const [a, b] = [2 * r * points + i, (2 * r + 1) * points + i];
        re[r * points + i] = c * fine.re[a] + s * fine.re[b];
        im[r * points + i] = c * fine.im[a] + s * fine.im[b];
      }
    }
    expect(listed(planeFrom({ ...fine, re, im, mode: "tppi", width: [4000, 150 * CARBON] }))).toBe(RIGHT);
  });

  it("finds the phases, also with few peaks and hardly any noise", () => {
    for (const noise of [0.002, 0.1, 0.6]) for (const turn of [-2.5, -0.4, 1.2, 3]) {
      const { phase, sheet } = developPlane(planeFrom(hsqc({ noise, turn })));
      const off = phase![0].zero + 0.5 * phase![0].first + (turn * 180) / Math.PI;
      expect(Math.abs(((((off + 180) % 360) + 360) % 360) - 180)).toBeLessThan(5);
      // upright peaks have hardly anything of the other sign beside them
      const row = GROUPS.map((g) => [-0.06, 0.06].map((d) => levelAt(sheet, g.H + d, g.C) / levelAt(sheet, g.H, g.C)));
      for (const v of row.flat()) expect(v).toBeGreaterThan(-0.06);
    }
  });

  it("takes phases that were set by hand, and turns signs and axes round", () => {
    const fid = hsqc({ turn: 1 });
    const found = developPlane(planeFrom(fid)).phase!;
    const by = (zero: number) => developPlane(planeFrom(fid, {}, { phase: [{ ...found[0], zero: found[0].zero + zero }, found[1]] })).sheet;
    expect(highest(by(0).z)).toBeCloseTo(highest(developPlane(planeFrom(fid)).sheet.z), 3);
    expect(lowest(by(180).z)).toBeCloseTo(-highest(by(0).z), 0);
    expect(listed(planeFrom(fid, {}, { flip: true }))).toBe(RIGHT.replace(/[+-]/g, (s) => (s === "+" ? "-" : "+")));
    // both axes turned about their middles, 4.5 and 75 ppm
    expect(listed(planeFrom(fid, {}, { mirror: [true, true] }))).toBe("7.86/132+ 5.38/95- 1.69/22+");
    expect(listed(planeFrom(fid, {}, { moved: [0.1, -2] }))).toBe("7.41/126+ 3.72/53- 1.24/16+");
  });

  it("shows sizes along the lower axis of an HMBC spectrum, without long tails", () => {
    const fid = recordedPlane(GROUPS.map((g, k) => ({ x: { ppm: g.H }, y: { ppm: g.C }, high: 2, turn: 2 * k })), { points: 512, rows: 128, mhz: [MHZ, CARBON], width: [4000, 150 * CARBON], centre: [4.5, 75], mode: "echo", noise: 0.02, seed: 6 });
    const p = planeFrom(fid, { sort: "HMBC", edited: undefined });
    expect(listed(p)).toBe(RIGHT.replaceAll("-", "+"));
    const { sheet } = developPlane(p);
    for (const g of GROUPS) expect(levelAt(sheet, g.H + 0.25, g.C)).toBeLessThan(0.01 * levelAt(sheet, g.H, g.C));
    // the same signals as another experiment are worked out again
    expect(lowest(developPlane({ ...p, sort: "HSQC" }).sheet.z)).toBeLessThan(-0.1 * highest(sheet.z));
  });

  it("knows CH2 groups by their sign, but only if peaks have both", () => {
    expect(tellsGroups(planeFrom(hsqc()))).toBe(true);
    expect(tellsGroups(planeFrom(hsqc(), { edited: undefined }))).toBe(false);
    const one = planeFrom(hsqc({ groups: GROUPS.map((g) => ({ ...g, high: 2 })) }));
    expect(tellsGroups(one)).toBe(false);
    const rows = pairsOf({ name: "", plane: one });
    expect(rows.every((r) => r.group === undefined)).toBe(true);
    expect(pairsReport({ name: "", plane: one }, rows).cautions[0]).toContain("All peaks have the same sign");
  });
});

describe("finished spectra of other programs", () => {
  const made = (turn = 1) => {
    const { sheet } = developPlane(planeFrom(hsqc()));
    return turn < 0 ? { ...sheet, z: sheet.z.map((v) => -v) } : sheet;
  };
  const finished = (turn: number, how: Partial<PlaneHow> = {}): Plane => ({ ...planeFrom(hsqc()), fid: undefined, made: made(turn), how: { from: "file", moved: [0, 0], ...how } });

  it("tells CH2 groups apart whichever way up somebody left the spectrum", () => {
    for (const turn of [1, -1]) {
      expect(listed(finished(turn))).toBe(RIGHT);
      const rows = inOrder(pairsOf({ name: "A", plane: finished(turn) }), false);
      expect(rows.map((r) => r.group)).toEqual(["CH, CH_{3}", "CH_{2}", "CH, CH_{3}"]);
      expect(pairsReport({ name: "A", plane: finished(turn) }, rows).cautions.join()).toContain("Which sign is that of CH_{2} groups was judged");
      // a person knows better
      expect(listed(finished(turn, { flip: true }))).toBe(RIGHT.replace(/[+-](?= |$)/g, (c) => (c === "+" ? "-" : "+")));
    }
    // what isn't edited stays as it is in the file
    expect(listed({ ...finished(-1), edited: undefined })).toBe(RIGHT.replace(/[+-](?= |$)/g, (c) => (c === "+" ? "-" : "+")));
  });

  it("doesn\u2019t take the two lines of a methyl group on a small magnet for the two hydrogens of a CH2 group", () => {
    const small = 60;
    const carbon = small * 0.25145;
    const lines = [{ at: -3.5, share: 0.5 }, { at: 3.5, share: 0.5 }];
    const spots = [{ x: { ppm: 1.88, lines }, y: { ppm: 17.9 }, high: -3 }, { x: { ppm: 1.28, lines }, y: { ppm: 14.3 }, high: -3 }, { x: { ppm: 4.18, lines }, y: { ppm: 60.1 }, high: 2 }];
    const fid = recordedPlane(spots, { points: 1024, rows: 128, mhz: [small, carbon], width: [1200, 200 * carbon], centre: [5, 75], mode: "states", noise: 0.05, seed: 3 });
    expect(listed(planeFrom(fid, { mhz: [small, carbon] }))).toBe("4.18/60- 1.88/18+ 1.28/14+");
  });

  it("doesn\u2019t list ripples that another program left as CH2 groups", () => {
    const { sheet } = developPlane(planeFrom(hsqc({ noise: 0.02 })));
    const z = sheet.z.slice();
    // a tenth of the strongest peak, upside down, some rows further up in the same column
    const [i, j] = [Math.round(((1.14 - sheet.x[0]) / (sheet.x[1] - sheet.x[0])) * (sheet.nx - 1)), Math.round(((22.5 - sheet.y[0]) / (sheet.y[1] - sheet.y[0])) * (sheet.ny - 1))];
    for (let b = -6; b <= 6; b++) for (let a = -6; a <= 6; a++) z[(j + b) * sheet.nx + i + a] -= 0.09 * highest(sheet.z) * Math.exp(-(a * a + b * b) / 8);
    const p: Plane = { ...finished(1), made: { ...sheet, z } };
    expect(listed(p)).toBe(RIGHT);
    // without knowing how far such ripples reach, it would be a group of its own
    expect(listed({ ...p, made: { ...sheet, z: z.slice(), grain: undefined } }).split(" ")).toHaveLength(4);
  });

  it("shows nothing where the two sides of the diagonal point in opposite directions", () => {
    const n = 32;
    const z = new Float32Array(n * n);
    [z[20 * n + 8], z[8 * n + 20], z[25 * n + 5], z[5 * n + 25]] = [5, -4, 5, 4];
    const p: Plane = { sort: "NOESY", nuclei: ["1H", "1H"], mhz: [400, 400], made: { z, nx: n, ny: n, x: [0, 8], y: [0, 8] }, how: { from: "file", moved: [0, 0], even: true } };
    const { sheet } = developPlane(p);
    expect([sheet.z[20 * n + 8], sheet.z[8 * n + 20]]).toEqual([0, 0]);
    expect(sheet.z[25 * n + 5]).toBeCloseTo(4, 5);
  });
});

describe("cross peaks", () => {
  it("finds the middle of peaks whose lines point up and down in turn", () => {
    // in a COSY spectrum with phases, the lines of one coupling point in opposite directions
    const anti = [{ at: -4, share: -0.5 }, { at: 4, share: 0.5 }];
    const pairs = [[7.3, 2.7], [6.9, 1.2], [5.9, 3.2]];
    const spots = pairs.flatMap(([a, b]) => [[a, b], [b, a]].map(([p, q]) => ({ x: { ppm: p, lines: anti }, y: { ppm: q, lines: anti }, high: 4, turn: 0.4 })));
    const diagonal = pairs.flat().map((v) => ({ x: { ppm: v }, y: { ppm: v }, high: 1, turn: 0.4 + Math.PI / 2 }));
    const fid = recordedPlane([...spots, ...diagonal], { points: 1024, rows: 512, mhz: [MHZ, MHZ], width: [4000, 4000], centre: [4.5, 4.5], mode: "states-tppi", noise: 0.15, seed: 12 });
    const rows = pairsOf({ name: "A", plane: { sort: "COSY", nuclei: ["1H", "1H"], mhz: [MHZ, MHZ], fid, how: { from: "signal", moved: [0, 0], phase: [{ zero: -0.4 * (180 / Math.PI), first: 0 }, { zero: 0, first: 0 }] } } });
    const found = pairs.map(([a, b]) => rows.find((r) => Math.abs(r.x - a) < 0.004 && Math.abs(r.y - b) < 0.004));
    expect(found.every((r) => r?.both)).toBe(true);
  });

  it("lists what belongs together in the example", () => {
    const text = (t: PlaneTrace) => pairsText(t, inOrder(pairsOf(t), t.plane.nuclei[0] === t.plane.nuclei[1]));
    expect(text(HSQC)).toBe("^{1}H,^{13}C HSQC (400 MHz, CDCl_{3}): \u03b4_{H}/\u03b4_{C} 7.86/131.6 (CH or CH_{3}), 6.63/113.8 (CH or CH_{3}), 7.26/77.2 (CH or CH_{3}), 4.31/60.3 (CH_{2}), 1.36/14.4 (CH or CH_{3}).");
    expect(text(COSY)).toBe("^{1}H,^{1}H COSY (400 MHz, CDCl_{3}): \u03b4_{H}\u2013\u03b4_{H} 7.86\u20136.63, 4.31\u20131.36.");
    expect(pairsOf(HMBC).map((r) => `${r.x.toFixed(2)}/${r.y.toFixed(0)}`).sort()).toEqual(["1.36/60", "4.31/14", "4.31/167", "6.63/114", "6.63/120", "7.86/132", "7.86/151", "7.86/167"]);
  });

  it("knows the peak of the solvent, but only where that belongs", () => {
    const solvent = (p: Plane) => pairsOf({ name: "", plane: p }).filter((r) => r.solvent).map((r) => pairText(r, p.nuclei));
    expect(solvent(HSQC.plane)).toEqual(["7.26/77.2"]);
    expect(solvent({ ...HSQC.plane, solvent: "CD3OD" })).toEqual([]);
    expect(solvent({ ...HSQC.plane, solvent: undefined })).toEqual([]);
  });

  it("says when a pair is on one side of the diagonal only", () => {
    const at = (x: number, y: number) => ({ x: { ppm: x }, y: { ppm: y }, high: 1 });
    const fid = recordedPlane([at(7, 7), at(3, 3), at(2, 2), at(7, 3), at(3, 7), at(2, 5)], { points: 512, rows: 128, mhz: [MHZ, MHZ], width: [4000, 4000], centre: [5, 5], mode: "size", noise: 0.02, seed: 8 });
    const plane = planeFrom(fid, { sort: "COSY", nuclei: ["1H", "1H"], mhz: [MHZ, MHZ], edited: undefined });
    const rows = pairsOf({ name: "", plane });
    expect(rows.map((r) => `${r.x.toFixed(2)} ${r.y.toFixed(2)} ${r.both}`).sort()).toEqual(["5.00 2.00 false", "7.00 3.00 true"]);
    expect(pairsReport({ name: "", plane }, rows).cautions[0]).toBe("1 pair was found on one side of the diagonal only, which can be noise.");
    // and can keep only what is on both sides
    const both = { ...plane, how: { ...plane.how, even: true } };
    expect(pairsOf({ name: "", plane: both }).map((r) => r.x.toFixed(2))).toEqual(["7.00"]);
  });
});

describe("what is shown of a map", () => {
  it("shows the part with peaks", () => {
    const w = planeWindow(developPlane(HSQC.plane).sheet, HSQC.plane);
    expect(w.x[0]).toBeCloseTo(0.9, 1);
    expect(w.x[1]).toBeCloseTo(8.3, 1);
    expect(w.y[0]).toBeLessThan(14);
    expect(w.y[1]).toBeGreaterThan(132);
    const same = planeWindow(developPlane(COSY.plane).sheet, COSY.plane);
    expect(same.x).toEqual(same.y);
  });

  it("finds the spectrum that belongs along an axis, and how far the map is beside it", () => {
    const { sheet } = developPlane(HSQC.plane);
    expect(bestPlace(sheet, "x", HYDROGEN).here).toBeGreaterThan(0.5);
    expect(bestPlace(sheet, "y", CARBONS).here).toBeGreaterThan(0.3);
    const other = { ...HYDROGEN, x: HYDROGEN.x.map((v) => v + 0.6) };
    expect(bestPlace(sheet, "x", other).here).toBeLessThan(0.2);
    const { sheet: off } = developPlane({ ...HSQC.plane, how: { ...HSQC.plane.how, moved: [0.08, -0.9] } });
    expect(offsetTo(off, "x", HYDROGEN)).toBeCloseTo(-0.08, 1);
    expect(Math.abs(offsetTo(off, "y", CARBONS) - 0.9)).toBeLessThan(0.3);
    expect(Math.abs(offsetTo(sheet, "x", HYDROGEN))).toBeLessThan(0.01);
  });

  it("finds the solvent, unless something else is as likely", () => {
    const found = solventOn(developPlane(HSQC.plane).sheet, HSQC.plane)!;
    expect(found).toMatchObject({ name: "CHCl_{3}", should: [7.26, 77.16] });
    expect(found.at[0]).toBeCloseTo(7.26, 2);
    // two aromatic signals on the diagonal, neither of which is the solvent
    const spot = (ppm: number) => ({ x: { ppm }, y: { ppm }, high: 1 });
    const cosy = (at: number[]) => planeFrom(recordedPlane(at.map(spot), { points: 512, rows: 128, mhz: [MHZ, MHZ], width: [4000, 4000], centre: [5, 5], mode: "size", noise: 0.02, seed: 8 }), { sort: "COSY", nuclei: ["1H", "1H"], mhz: [MHZ, MHZ], solvent: "CDCl3", edited: undefined });
    const seen = (p: Plane) => solventOn(developPlane(p).sheet, p);
    expect(seen(cosy([7.13, 7.24, 2.4]))).toBeNull();
    expect(seen(cosy([7.31, 2.4]))!.at[0]).toBeCloseTo(7.31, 2);
  });

  it("cuts off one signal that hides all others along an axis", () => {
    const x = Float64Array.from({ length: 4000 }, (_, i) => i / 400);
    const with_ = (lines: [number, number][]) => x.map((v) => lines.reduce((s, [at, high]) => s + high / (1 + ((v - at) / 0.01) ** 2), 0.001));
    const few: [number, number][] = [[7.2, 1], [6.8, 1.1], [3.6, 2], [1.2, 3]];
    expect(ceiling(x, with_(few), [0, 10])).toBeUndefined();
    const top = ceiling(x, with_([...few, [4.7, 80]]), [0, 10])!;
    expect(top).toBeCloseTo(1.3 * 2, 1);
    expect(ceiling(x, with_([[4.7, 80], [1.2, 1]]), [0, 10])).toBeUndefined();
  });

  it("doesn\u2019t take the middle of a triplet for water", () => {
    // the CH3 group of the example is 0.2 ppm from where water is
    expect(without(HYDROGEN)).toBe(HYDROGEN.y);
  });

  it("gives its numbers as a table that a spreadsheet can take", () => {
    const { sheet } = developPlane(HSQC.plane);
    const all = gridFrom(sheet, { x: sheet.x, y: sheet.y });
    expect(all.x.length).toBeLessThanOrEqual(512);
    expect(all.z.length).toBe(all.x.length * all.y.length);
    expect(all.z.reduce((a, b) => Math.max(a, b))).toBeCloseTo(highest(sheet.z), 3);
    const part = gridFrom(sheet, { x: [6, 8], y: [100, 140] });
    expect(part.x[0]).toBeGreaterThanOrEqual(6);
    expect(part.y[part.y.length - 1]).toBeLessThanOrEqual(140);
  });
});

describe("the figure of a map", () => {
  const layer = (more: Partial<PlaneLayer> = {}): PlaneLayer => {
    const { sheet } = developPlane(HSQC.plane);
    return { sets: [{ name: HSQC.name, sheet, levels: usualLevels(sheet), color: "#257de0", under: "#ec4647", signs: ["CH, CH_{3}", "CH_{2}"] }], over: { ...skyline(sheet, "x"), color: "#191919" }, beside: { ...skyline(sheet, "y"), color: "#191919" }, spots: [], ...more };
  };
  const draw = (plane: PlaneLayer, more = {}) => renderFigure([], { widthCm: 8.3, heightCm: 7.6, fontPt: 8, linePt: 1, legend: "auto", frame: "box", xLabel: "^{1}H chemical shift (ppm)", yLabel: "^{13}C chemical shift (ppm)", xRange: [8.3, 0.9], yRange: [135, 8], plane, ...more } as never);
  const shown = (svg: string) => [...svg.matchAll(/<text[^>]*>([^]*?)<\/text>/g)].map((m) => m[1].replace(/<[^>]*>|\u200b/g, ""));

  it("draws lines in a colour for each sign, with both spectra beside it", () => {
    const { svg, geometry } = draw(layer());
    expect(svg).toContain('stroke="#257de0"');
    expect(svg).toContain('stroke="#ec4647"');
    expect(svg.match(/class="edge"/g)!.length).toBe(2);
    expect(shown(svg)).toEqual(expect.arrayContaining(["CH, CH3", "CH2", "1H chemical shift (ppm)"]));
    // shifts rise to the left and downwards, and a place on the paper can be read again
    expect(geometry.toX(geometry.left + 1)).toBeGreaterThan(8);
    expect(geometry.toY!(geometry.bottom - 1)).toBeGreaterThan(130);
    const up = draw(layer({ sets: [{ ...layer().sets[0], upOnly: true }] })).svg;
    expect(up).not.toContain("#ec4647");
    expect(shown(up)).not.toContain("CH2");
  });

  it("shortens long names in the key, but not what the colours mean", () => {
    const [s] = layer().sets;
    const { svg } = draw(layer({ sets: [{ ...s, name: "A very long name of a sample that nobody can fit in a key" }, { ...s, name: "Another", signs: undefined }] }));
    const key = shown(svg.slice(svg.indexOf('class="key"')));
    expect(key[0]).toMatch(/^A very.*\u2026, CH, CH3$/);
    expect(key[1]).toMatch(/^A very.*\u2026, CH2$/);
    expect(key[2]).toBe("Another");
  });

  it("writes names beside peaks without covering them, and escapes what was typed", () => {
    const { svg } = draw(layer({ spots: [{ x: 4.31, y: 60.3, text: "C-7 <b>" }] }));
    expect(svg).toContain("C-7 &#60;b&#62;");
    expect(svg).not.toContain("<b>");
  });

  it("puts the name of a line across the map where no peak is", () => {
    // the peak at 1.36 ppm is at the right end of its line, and there is none at 100 ppm
    const at = (y: number) => Number(draw(layer({ marks: [{ y, text: "Ester", color: "#555555" }] })).svg.match(/<text x="([\d.]+)"[^>]*>Ester/)![1]);
    expect(at(14.4)).toBeLessThan(at(100) - 10);
  });

  it("draws fewer lines from a higher level on", () => {
    const [s] = layer().sets;
    const count = (least: number) => draw(layer({ sets: [{ ...s, levels: levelsFrom(s.sheet, least) }] })).svg.length;
    expect(count(s.levels.least * 8)).toBeLessThan(count(s.levels.least));
  });
});

describe("files of two-dimensional spectra", () => {
  const from = async (files: Record<string, Record<string, Uint8Array>>) => {
    const got = await openFolders(nmrFolders(loose(files)).folders);
    if (!("traces" in got)) throw new Error("no traces");
    return got.traces;
  };
  const isRight = (s: Spectrum, more: object = {}) => {
    expect(s.plane).toMatchObject({ sort: "HSQC", nuclei: ["1H", "13C"], solvent: "CDCl3", edited: true });
    expect(s.plane!.mhz[0]).toBeCloseTo(MHZ, 4);
    expect(s.plane!.mhz[1]).toBeCloseTo(CARBON, 2);
    expect(listed(s.plane!)).toBe(RIGHT);
    expect(s).toMatchObject({ kind: "nmr", xUnit: "ppm", warnings: [], ...more });
  };

  it("opens the signals of Bruker spectrometers, for each way to record", async () => {
    for (const mode of ["echo", "states", "states-tppi", "tppi"] as Mode[]) {
      const [s] = await from({ "sample/4": brukerPlane(hsqc({ mode, delay: 67.984, turn: 1 }), { title: "Ester" }) });
      isRight(s, { name: "Ester", recorded: { instrument: "Bruker [model]", scans: 4, pulses: "hsqcedetgpsisp2.3", wait: "1.5 s", temperature: "298 K" } });
      expect(s.plane!.fid!.mode).toBe(mode);
    }
  });

  it("shows the finished spectrum of TopSpin where there is one, with every tile in its place", async () => {
    const { sheet } = developPlane(planeFrom(hsqc()));
    const [s] = await from({ "sample/4": brukerPlane(hsqc(), { made: sheet, tile: [256, 64] }) });
    isRight(s);
    expect(s.plane!.how.from).toBe("file");
    expect([s.plane!.made!.nx, s.plane!.made!.ny]).toEqual([sheet.nx, sheet.ny]);
    for (const k of [0, 1]) expect(s.plane!.made!.x[k]).toBeCloseTo(sheet.x[k], 6);
    expect(highest(s.plane!.made!.z)).toBeCloseTo(highest(sheet.z), 0);
    // the signals are there as well, for whoever wants to begin with them
    expect(listed({ ...s.plane!, how: { ...s.plane!.how, from: "signal" } })).toBe(RIGHT);
    // and the finished one does without them
    const alone = brukerPlane(undefined, { made: sheet });
    isRight((await from({ a: alone }))[0]);
  });

  it("opens folders of Varian and Agilent spectrometers", async () => {
    const [s] = await from({ "HSQCAD_01.fid": varianPlane(hsqc({ mode: "states", turn: -1 })) });
    isRight(s, { name: "made up", recorded: { instrument: "Varian [model]", scans: 8, pulses: "HSQCAD", wait: "1 s", temperature: "298 K" } });
  });

  it("opens files of JEOL spectrometers, whose signals turn the other way round", async () => {
    const got = await openFile(jeolPlane(hsqc({ mode: "states", turn: 0.5 }), { title: "Ester" }), "ester.jdf");
    if (!("traces" in got)) throw new Error("no traces");
    isRight(got.traces[0], { name: "Ester" });
    expect(got.traces[0].recorded).toMatchObject({ instrument: "JEOL [model]", scans: 8, wait: "1.5 s" });
  });

  it("opens finished spectra in JCAMP-DX files", async () => {
    const { sheet } = developPlane(planeFrom(hsqc({ points: 256, rows: 64 })));
    const got = await openFile(letters(jcampPlane(sheet)), "ester.dx");
    if (!("traces" in got)) throw new Error("no traces");
    isRight(got.traces[0], { name: "made up" });
    expect(Math.abs(highest(got.traces[0].plane!.made!.z) - highest(sheet.z))).toBeLessThan(0.1);
  });

  it("leaves out rows that were never recorded, and says so", async () => {
    const [s] = await from({ a: stopped(brukerPlane(hsqc({ mode: "states" })), 80, 128) });
    expect(s.plane!.fid!.re.length / s.plane!.fid!.points).toBe(80);
    expect(s.warnings).toEqual(["The experiment was stopped after 80 of 128 increments."]);
    expect(listed(s.plane!)).toBe(RIGHT);
    await expect(from({ a: stopped(brukerPlane(hsqc()), 4, 128) })).rejects.toThrow("stopped before there was enough");
  });

  it("goes by the frequency of the lock where the settings of the processing are left over from another spectrum", async () => {
    const files = { ...brukerPlane(hsqc()), "pdata/1/procs": letters(`##$SF= ${MHZ * (1 + 0.09e-6)}\n##END=\n`) };
    isRight((await from({ a: files }))[0]);
    // but those of a finished spectrum are its own
    const { sheet } = developPlane(planeFrom(hsqc()));
    const [s] = await from({ a: altered(brukerPlane(hsqc(), { made: sheet }), "pdata/1/procs", (q) => q.replace(/SF= [\d.]+/, `SF= ${MHZ * (1 + 0.09e-6)}`)) });
    expect(s.plane!.mhz[0]).toBeCloseTo(MHZ * (1 + 0.09e-6), 8);
  });

  it("names experiments by their pulse programs, and refuses what isn\u2019t a map of shifts", async () => {
    const known: Record<string, string> = { hsqcedetgpsisp23: "HSQC", hsqcdietgpsisp2: "HSQC-TOCSY", hsqcetgpml: "HSQC-TOCSY", HSQCTOXY: "HSQC-TOCSY", "hsqc_dec_club_pn": "HSQC", hmqcgpqf: "HMQC", hmbcgplpndqf: "HMBC", h2bcetgpl3pnd: "H2BC", noesygpphpp: "NOESY", dipsi2etgpsi: "TOCSY", mlevphpp: "TOCSY", cosygpppqf: "COSY", unheard: "2D" };
    for (const [pulses, sort] of Object.entries(known)) expect(`${pulses} ${sortOf(pulses)}`).toBe(`${pulses} ${sort}`);
    // a transfer along the chain gives peaks signs of its own
    expect(editedBy("hsqcedetgpsisp2.3", ["1H", "13C"])).toBe(true);
    expect(editedBy("hsqcdiedetgpsisp2", ["1H", "13C"])).toBe(false);
    const fid = hsqc({ points: 64, rows: 16, mode: "size" });
    const homo = { mhz: [MHZ, MHZ] as [number, number], nuclei: ["1H", "1H"] as [string, string] };
    for (const [pulses, why] of [["jresqf", "J-resolved"], ["stddiffesgp.3", "saturation transfer"], ["cest_pseudo2d", "CEST"], ["zg2d", "series of simple spectra"]]) await expect(from({ a: brukerPlane(fid, { ...homo, pulses }) })).rejects.toThrow(why);
    const [s] = await from({ a: brukerPlane(fid, { ...homo, pulses: "mine_v3" }) });
    expect(s.warnings.join()).toContain("The pulse program mine_v3 isn\u2019t one that this program knows.");
  });

  it("opens signals in JCAMP-DX files with the right width, however their rows are counted", async () => {
    const width = 150 * CARBON;
    for (const [mode, scheme] of [["states", "States"], ["echo", "Echo-Antiecho"], ["tppi", "TPPI"]] as const) for (const each of mode === "tppi" ? [true] : [true, false]) for (const back of [false, true]) {
      const fid = hsqc({ mode, points: 256, rows: 128 });
      const got = await openFile(letters(jcampSignals(fid, { scheme, each, back })), "ester.dx");
      if (!("traces" in got)) throw new Error("no traces");
      const p = got.traces[0].plane!;
      expect(Math.abs(p.fid!.width[1] / width - 1)).toBeLessThan(0.01);
      expect(`${mode} ${each} ${back} ${listed(p)}`).toBe(`${mode} ${each} ${back} ${RIGHT}`);
    }
  });

  it("says why something can\u2019t be opened", async () => {
    const fid = hsqc({ points: 64, rows: 16 });
    const { ser, ...rest } = brukerPlane(fid);
    expect(ser.length).toBe(16 * 1024);
    await expect(from({ a: rest })).rejects.toThrow("neither the signals (ser) nor the spectrum (2rr)");
    await expect(from({ a: { ...brukerPlane(fid, { extra: "##$FnTYPE= 2\n" }) } })).rejects.toThrow("only a part of the waits");
    await expect(from({ a: { ...brukerPlane(fid), acqu3s: letters("##END=\n") } })).rejects.toThrow("more than two dimensions");
    await expect(from({ a: brukerPlane(fid, { pulses: "t1ir" }) })).rejects.toThrow("relaxation times (T1 or T2), which can't be opened yet");
    await expect(openFile(jeolPlane(hsqc({ mode: "states" })).subarray(0, 90000), "cut.jdf")).rejects.toThrow("damaged");
  });
});

describe("saving and writing about maps", () => {
  const trace = (s: Spectrum) => ({ ...s, id: 1, visible: true }) as Trace;
  const stored = async (s: Spectrum) => writeWork({ pictures: [], controls: {}, view: { group: "2d 1H 13C", unit: "ppm", normalise: "none", normaliseChosen: false }, structures: [], measure: {}, traces: [await packSpectrum(trace(s))] } as StoredWork, "0");

  it("saves the signals and the finished spectrum with what was set", async () => {
    const { sheet } = developPlane(planeFrom(hsqc()));
    const how: PlaneHow = { from: "signal", moved: [0.02, -0.4], by: "a known peak", mirror: [false, true], phase: [{ zero: 10, first: -4 }, { zero: 1, first: 2 }] };
    const s: Spectrum = { ...HSQC, plane: { ...planeFrom(hsqc()), made: sheet, how } };
    const back = await unpackSpectrum(readWork(await stored(s)).traces[0]);
    expect(back.plane!.how).toEqual(how);
    expect(back.plane!.fid!.re).toEqual(s.plane!.fid!.re);
    expect(back.plane!.made!.z).toEqual(sheet.z);
    expect(developPlane(back.plane!).sheet.z).toEqual(developPlane(s.plane!).sheet.z);
  });

  it("keeps an outline of damaged signals, and trusts nothing in a file", async () => {
    const saved = JSON.parse(await stored(HSQC));
    saved.traces[0].plane.fid.zlib = "AAAA";
    const still = await unpackSpectrum(readWork(JSON.stringify(saved)).traces[0]);
    expect(still.plane).toBeUndefined();
    expect(still.x.length).toBeGreaterThan(100);
    expect(still.warnings.join()).toContain("damaged");
    const odd = JSON.parse(await stored(HSQC));
    Object.assign(odd.traces[0].plane, { sort: "<img>", solvent: 7, how: { from: "file", moved: ["a", 2], phase: [1, 2], flip: "yes" } });
    const plane = readWork(JSON.stringify(odd)).traces[0].plane!;
    expect(plane).toMatchObject({ sort: "2D", how: { from: "signal", moved: [0, 0] } });
    expect(plane.solvent).toBeUndefined();
    expect(plane.how.flip).toBeUndefined();
    odd.traces[0].plane.fid.points = 1e12;
    expect(readWork(JSON.stringify(odd)).traces[0].plane).toBeUndefined();
  });

  it("turns signs round once where an older version needed that by hand", async () => {
    const { sheet } = developPlane(planeFrom(hsqc()));
    const s: Spectrum = { ...HSQC, plane: { ...planeFrom(hsqc()), fid: undefined, made: { ...sheet, z: sheet.z.map((v) => -v) }, how: { from: "file", flip: true, moved: [0, 0] } } };
    const saved = await stored(s);
    const older = saved.replace('"version": "0"', '"version": "0.17.0"');
    expect(older).not.toBe(saved);
    expect(listed((await unpackSpectrum(readWork(older).traces[0])).plane!)).toBe(RIGHT);
    // and one that is upside down now was turned on purpose
    expect(listed((await unpackSpectrum(readWork(saved).traces[0])).plane!)).not.toBe(RIGHT);
  });

  it("says so when a map in saved work can\u2019t be read at all", async () => {
    const saved = JSON.parse(await stored(HSQC));
    saved.traces[0].plane.mhz = "fast";
    expect(readWork(JSON.stringify(saved)).traces[0].warnings.join()).toContain("only an outline of it is left");
  });

  it("tells spectra of one name apart", () => {
    expect(namesApart([HSQC, HMBC, { ...HSQC, name: "Other" }])).toEqual([`${HSQC.name}, HSQC`, `${HSQC.name}, HMBC`, "Other"]);
    expect(keyNames([HSQC, HMBC])).toEqual(["HSQC", "HMBC"]);
    expect(keyNames([HSQC])).toEqual([HSQC.name]);
  });

  it("writes the caption and the methods", () => {
    const gaps = { sample: "[sample]", medium: "[solvent]" };
    expect(planeCaption([HSQC], gaps)).toBe("^{1}H,^{13}C HSQC spectrum of Ethyl 4-aminobenzoate in CDCl_{3} (400 MHz, simulated).");
    const s: Spectrum = { ...HSQC, name: "A", plane: { ...HSQC.plane, solvent: undefined }, recorded: { instrument: "Bruker [model]", scans: 4, pulses: "hsqcedetgpsisp2.3", wait: "1.5 s", temperature: "298 K" } };
    expect(planeCaption([s], gaps)).toBe("^{1}H,^{13}C HSQC spectrum of [sample] in [solvent] (400 MHz).");
    const shown: Shown = { traces: [trace(s)], unit: "ppm", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [], own: planeCaption([s], gaps) };
    const text = methods(shown, [trace(s)], [], "1").methods.join(" ");
    expect(text).toContain("^{1}H,^{13}C HSQC spectra were recorded at 400 MHz and 298 K on a Bruker [model] in");
    expect(text).toContain("with 4 scans for each of the 256 increments, the pulse program hsqcedetgpsisp2.3 and 1.5 s between scans.");
    expect(text).toContain("The recorded signals were multiplied by a squared cosine along both axes, filled up with zeros and Fourier transformed twice, and corrected for their phases.");
    expect(text).toContain("Chemical shifts are given in ppm relative to [reference].");
    // of a finished spectrum, the file says which program made it, and how much of it was recorded
    const { sheet } = developPlane(HSQC.plane);
    const done: Spectrum = { ...s, plane: { ...s.plane!, fid: undefined, made: sheet, how: { from: "file", moved: [0, 0] } }, recorded: { ...s.recorded, increments: 64, sampled: 25, software: "TopSpin 4.1.4" } };
    const more = methods(shown, [trace(done), trace({ ...HYDROGEN, recorded: undefined, nmr: { ...HYDROGEN.nmr, how: { ...HYDROGEN.nmr.how, by: undefined } } })], [], "1").methods.join(" ");
    expect(more).toContain("with 4 scans for each of the 64 increments, non-uniform sampling of 25% of all increments, the pulse program");
    expect(more).toContain("The signals were processed with TopSpin 4.1.4.");
    expect(more.match(/Chemical shifts are given/g)).toHaveLength(1);
    const unsaid = methods(shown, [trace({ ...done, plane: { ...done.plane!, fid: undefined }, recorded: { scans: 2 } })], [], "1").methods.join(" ");
    expect(unsaid).toContain("with 2 scans for each increment.");
    expect(unsaid).toContain("processed with [software].");
  });
});

