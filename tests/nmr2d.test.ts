import { describe, expect, it } from "vitest";
import { inOrder, nameFrom, pairsOf, pairText, pairsReport, pairsText, setApart, type PlaneTrace } from "../src/core/crosspeaks";
import { renderFigure } from "../src/core/figure";
import { textWidth } from "../src/core/ink";
import { without, type NmrTrace } from "../src/core/nmrsignals";
import { packSpectrum, unpackSpectrum } from "../src/core/pack";
import { crossPeaks, developPlane, highest, levelAt, levelsFrom, lowest, skyline, startPlane, tellsGroups, usualLevels, type Mode, type Plane, type PlaneFid, type PlaneHow, type Sheet } from "../src/core/plane";
import type { PlaneLayer } from "../src/core/planedraw";
import { keyNames, namesApart, planeCaption, planeTreated } from "../src/core/planetext";
import { bestPlace, ceiling, gridFrom, offsetTo, planeWindow, solventOn } from "../src/core/planeview";
import type { Trace } from "../src/core/trace";
import type { Kind, Spectrum } from "../src/core/types";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { methods, type Shown } from "../src/core/writeup";
import { exampleNmr } from "../src/example-nmr";
import { exampleNmr2d, recordedPlane } from "../src/example-nmr2d";
import { noise } from "./make";
import { CARBON, GROUPS, hsqc, MHZ } from "./make-nmr2d";

const planeFrom = (fid: PlaneFid, about: Partial<Plane> = {}, how: Partial<PlaneHow> = {}): Plane => ({ sort: "HSQC", nuclei: ["1H", "13C"], mhz: [MHZ, CARBON], edited: true, fid, ...about, how: { ...startPlane({}), ...how } });
const peaksIn = (p: Plane) => {
  const { sheet } = developPlane(p);
  return crossPeaks(sheet, p, usualLevels(sheet).least).filter((q) => !q.ripple);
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

  it("marks ripples in a COSY as well, and doesn\u2019t widen the window for them", () => {
    const n = 256;
    const z = new Float32Array(n * n);
    const next = noise(3);
    for (let i = 0; i < z.length; i++) z[i] = 0.2 * next();
    const put = (x: number, y: number, h: number) => {
      const [i, j] = [x, y].map((v) => Math.round((v / 8) * (n - 1)));
      for (let b = -8; b <= 8; b++) for (let a = -8; a <= 8; a++) z[(j + b) * n + i + a] += h * Math.exp(-(a * a + b * b) / 8);
    };
    // two groups that couple, what the end of the recording leaves on both sides of their peak, and three others
    for (const [x, y, h] of [[5, 5, 900], [3, 3, 900], [5, 3, 900], [5, 3.6, 34], [5, 2.4, 34], [6, 6, 300], [6.5, 6.5, 300], [7, 7, 300], [6.5, 6, 300], [7, 6, 300], [7, 6.5, 300]]) for (const [a, b] of x === y ? [[x, y]] : [[x, y], [y, x]]) put(a, b, h);
    const p: Plane = { sort: "COSY", nuclei: ["1H", "1H"], mhz: [400, 400], made: { z, nx: n, ny: n, x: [0, 8], y: [0, 8], grain: [4, 4] }, how: { from: "file", moved: [0, 0] } };
    const rows = pairsOf({ name: "a", plane: p }, 5);
    expect(rows.map((r) => `${r.x.toFixed(1)}/${r.y.toFixed(1)}${r.ripple ? " ripple" : ""}`).sort()).toEqual(["5.0/2.4 ripple", "5.0/3.0", "5.0/3.6 ripple", "6.5/6.0", "7.0/6.0", "7.0/6.5"]);
    const w = planeWindow(developPlane(p).sheet, p);
    expect([w.x[0] > 2.6, w.x[1] < 7.5]).toEqual([true, true]);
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

  it("lists weak peaks although the noise of strong ones fills their columns", () => {
    const [nx, ny, step] = [1024, 1024, 3];
    const [some, up] = [noise(3), noise(4)];
    const z = Float32Array.from({ length: nx * ny }, () => 0.0008 * some());
    const put = (i0: number, j0: number, high: number) => {
      for (let j = Math.max(0, j0 - 9); j <= Math.min(ny - 1, j0 + 9); j++) for (let i = i0 - 6; i <= i0 + 6; i++) z[j * nx + i] += high * Math.exp(-0.5 * (((i - i0) / 1.5) ** 2 + ((j - j0) / step) ** 2));
    };
    // six methyl groups, whose noise of 3% is higher than the peaks that are looked for
    for (let k = 0; k < 6; k++) {
      put(100 + 40 * k, 150 + 60 * k, 1);
      for (let j = 0; j < ny; j += step) put(100 + 40 * k, j, 0.03 * up());
    }
    const weak = Array.from({ length: 12 }, (_, k) => [620 + 25 * k, 200 + 60 * k]);
    for (const [i, j] of weak) put(i, j, 0.015);
    const sheet: Sheet = { z, nx, ny, x: [0, 10], y: [0, 200], grain: [2, step] };
    const found = crossPeaks(sheet, { nuclei: ["1H", "13C"], mhz: [400, 100.6], sort: "HMBC" }, usualLevels(sheet).least);
    const away = found.filter((q) => q.x > 4).map((q) => [(q.x / 10) * (nx - 1), (q.y / 200) * (ny - 1)]);
    expect(away).toHaveLength(weak.length);
    expect(weak.filter(([i, j]) => !away.some(([a, b]) => Math.abs(a - i) < 1 && Math.abs(b - j) < 2))).toEqual([]);
  });

  it("sets halves of pairs over one bond apart in an HMBC spectrum, where the HSQC spectrum has the pair", () => {
    // at 400 MHz: a CH_{3} group with 128 Hz, an aromatic CH group with 160 Hz, and chloroform with 209 Hz
    const halves = [[1.34, 18], [1.66, 18], [7, 127], [7.4, 127]];
    const solvent = [[7, 77.2], [7.52, 77.2]];
    // two at a carbon without a hydrogen, and two of which one is five times as high as the other
    const real = [[1.5, 45], [3.7, 18], [3.54, 60], [3.86, 60], [2, 30, 1], [2.32, 30, 0.2]];
    const traceOf = (sort: Plane["sort"], spots: number[][], solvent = "CDCl3"): PlaneTrace => {
      const [nx, ny] = [1024, 512];
      const z = new Float32Array(nx * ny);
      for (const [x, y, high = 0.5] of spots) {
        const [i0, j0] = [(x / 10) * (nx - 1), (y / 200) * (ny - 1)];
        for (let j = Math.floor(j0) - 8; j <= j0 + 8; j++) for (let i = Math.floor(i0) - 8; i <= i0 + 8; i++) z[j * nx + i] += high * Math.exp(-0.5 * (((i - i0) / 1.5) ** 2 + ((j - j0) / 1.5) ** 2));
      }
      return { name: sort, plane: { sort, nuclei: ["1H", "13C"], mhz: [400, 100.6], solvent, made: { z, nx, ny, x: [0, 10], y: [0, 200] }, how: { from: "file", moved: [0, 0] } } };
    };
    const t = traceOf("HMBC", [...halves, ...solvent, ...real]);
    const single = [[1.5, 18], [7.2, 127], [3.7, 45], [2.16, 30]];
    const rows = inOrder(pairsOf(t, undefined, undefined, [t, traceOf("HSQC", single)]), false);
    const text = (some: typeof rows) => some.map((r) => pairText(r, t.plane.nuclei)).sort().join(" ");
    expect(text(rows.filter((r) => r.half))).toBe("1.34/18.0 1.66/18.0 7.00/127.0 7.40/127.0");
    expect(text(rows.filter((r) => r.solvent))).toBe("7.00/77.2 7.52/77.2");
    expect(rows.filter((r) => !setApart(r))).toHaveLength(real.length);
    const { cautions } = pairsReport(t, rows.filter((r) => !setApart(r)), undefined, rows.filter((r) => r.half));
    expect(cautions[0]).toMatch(/^4 peaks that can be halves of pairs over one bond aren\u2019t reported: 7\..0\/127\.0, .*The HSQC spectrum has a pair in the middle/);
    // without that spectrum, or with that of another sample, only what is known of the solvent helps
    const alone = pairsOf(t, undefined, undefined, [t, traceOf("HSQC", single, "DMSO-d6")]);
    expect(alone.filter((r) => r.half)).toEqual([]);
    expect(alone.filter(setApart)).toHaveLength(2);
    expect(pairsReport(t, alone).cautions.at(-1)).toContain("only if the HSQC spectrum of the sample is on the same tab");
  });

  it("doesn\u2019t call the foot of a strong peak a CH2 group", () => {
    // an aromatic CH, a CH3 and a CH2 group, which tell the signs apart
    const known = [{ H: 7.9, C: 125, high: 9 }, { H: 1.1, C: 18.3, high: 9 }, { H: 2.6, C: 35, high: -6 }];
    const rows = (more: typeof GROUPS) => {
      const t = { name: "", plane: planeFrom(hsqc({ groups: [...known, ...more], rows: 256, noise: 0.02 })) };
      const found = inOrder(pairsOf(t), false);
      return { found, says: found.filter((r) => (r.y > 40 && r.y < 100) || r.y > 130).map((r) => `${pairText(r, t.plane.nuclei)} ${r.group ?? "?"}`).sort(), text: pairsText(t, found), cautions: pairsReport(t, found).cautions.join() };
    };
    // in its row, 25 Hz off, as in a real spectrum of a zinc complex
    const row = rows([{ H: 7.25, C: 132.7, high: 10 }, { H: 7.187, C: 132.7, high: -2 }]);
    expect(row.says).toEqual(["7.18/132.7 ?", "7.25/132.7 CH, CH_{3}"]);
    expect(row.found.filter((r) => r.unclear)).toHaveLength(1);
    expect(row.text).toMatch(/7\.18\/132\.7, .*2\.60\/35\.0 \(CH_\{2\}\), /);
    expect(row.cautions).toContain("1 weak peak has no group: 7.18/132.7.");
    // in its column, where the end of the recording leaves ripples, on both kinds of peaks
    const step = 150 / 128;
    expect(rows([{ H: 3.8, C: 60, high: 10 }, { H: 3.8, C: 60 + 1.3 * step, high: -1 }]).says.map((v) => v.split(" ").slice(1).join(" "))).toEqual(["CH, CH_{3}", "?"]);
    expect(rows([{ H: 3.8, C: 60, high: -10 }, { H: 3.8, C: 60 + 1.3 * step, high: 1 }]).says.map((v) => v.split(" ").slice(1).join(" "))).toEqual(["CH_{2}", "?"]);
    // somebody who names such a peak knows what it is
    const t = { name: "", plane: planeFrom(hsqc({ groups: [...known, { H: 7.25, C: 132.7, high: 10 }, { H: 7.187, C: 132.7, high: -2 }], rows: 256, noise: 0.02 })) };
    expect(pairsReport(t, pairsOf(t), (r) => (r.unclear ? "C-4" : "")).cautions.join()).not.toContain("no group");
    // but real groups keep their names: one that isn't much lower, and low ones that are further off
    for (const more of [
      [{ H: 3.8, C: 60, high: 6 }, { H: 3.737, C: 60, high: -2 }],
      [{ H: 3.8, C: 60, high: 10 }, { H: 3.65, C: 60, high: -1 }],
      [{ H: 3.8, C: 60, high: 10 }, { H: 3.737, C: 62.5, high: -1 }],
      [{ H: 3.8, C: 60, high: 10 }, { H: 3.8, C: 64, high: -1 }],
      // beside it, but on another carbon, whose shift is hardly different
      [{ H: 3.8, C: 60, high: 10 }, { H: 3.73, C: 60.25, high: -2 }],
    ]) {
      const { found, says, cautions } = rows(more);
      expect(says.filter((v) => v.endsWith(" CH_{2}"))).toHaveLength(1);
      expect(says).toHaveLength(2);
      expect(found.some((r) => r.unclear)).toBe(false);
      expect(cautions).not.toContain("no group");
    }
  });

  describe("beside a much higher peak", () => {
    const [methoxy, near] = [{ H: 3.8, C: 55.4, high: 8 }, { H: 3.79, C: 59.4, high: -0.26 }];
    const at = (rows: ReturnType<typeof pairsOf>, x: number, y: number) => rows.filter((r) => Math.abs(r.x - x) < 0.04 && Math.abs(r.y - y) < 0.5);

    it("lists a group that is weak because its hydrogen is split a lot", () => {
      const t = { name: "", plane: planeFrom(hsqc({ rows: 256, noise: 0.005, groups: [methoxy, near, { H: 1.2, C: 14.5, high: 5 }, { H: 3.65, C: 30, high: -5 }] })) };
      const rows = pairsOf(t, usualLevels(developPlane(t.plane).sheet).least / 2);
      expect(at(rows, near.H, near.C)).toMatchObject([{ group: "CH_{2}" }]);
      expect(at(rows, near.H, near.C)[0].ripple).toBeUndefined();
    });

    it("marks what is there on both sides, and says so", () => {
      const { sheet } = developPlane(planeFrom(hsqc({ rows: 256, noise: 0.005, groups: [methoxy, { H: 1.2, C: 14.5, high: 5 }, { H: 3.65, C: 30, high: -5 }] })));
      const z = sheet.z.slice();
      const place = (v: number, [a, b]: [number, number], n: number) => Math.round(((v - a) / (b - a)) * (n - 1));
      for (const y of [51.4, 59.4]) {
        const [i, j] = [place(3.8, sheet.x, sheet.nx), place(y, sheet.y, sheet.ny)];
        for (let b = -6; b <= 6; b++) for (let a = -6; a <= 6; a++) z[(j + b) * sheet.nx + i + a] += 0.03 * highest(sheet.z) * Math.exp(-(a * a + b * b) / 8);
      }
      const t = { name: "", plane: { ...planeFrom(hsqc()), fid: undefined, made: { ...sheet, z }, how: { from: "file" as const, moved: [0, 0] as [number, number] } } };
      const rows = pairsOf(t, 0.01 * highest(sheet.z));
      expect([51.4, 59.4].map((y) => at(rows, 3.8, y)[0].ripple)).toEqual([true, true]);
      expect(rows.filter(setApart).every((r) => r.ripple)).toBe(true);
      const { cautions, steps } = pairsReport(t, rows.filter((r) => !setApart(r)), undefined, rows.filter(setApart));
      expect(cautions.join()).toMatch(/weak peaks that can be ripples of a much higher peak aren\u2019t reported: .*Tick what is real/);
      expect(steps.join()).toContain("less than 1/25 as high as another one near it");
    });

    it("lists pairs of a NOESY spectrum near the diagonal, which is much higher", () => {
      const H = [7.85, 7.45, 4.35, 3.85, 3.62, 1.3];
      const of = (ppm: number, width: number) => ({ ppm, width });
      const close = [[0, 1], [3, 4], [2, 5]];
      const spots = [...H.map((v) => ({ x: of(v, 1.5), y: of(v, 4), high: 100 })), ...close.flatMap(([a, b]) => [[a, b], [b, a]].map(([i, j]) => ({ x: of(H[i], 1.5), y: of(H[j], 4), high: -2.5 })))];
      const fid = recordedPlane(spots, { points: 1024, rows: 256, mhz: [400, 400], width: [4000, 4000], centre: [4.5, 4.5], mode: "states-tppi", noise: 0.05, seed: 3 });
      const t = { name: "", plane: { ...planeFrom(fid, { sort: "NOESY", nuclei: ["1H", "1H"], mhz: [400, 400], edited: undefined }) } };
      const rows = pairsOf(t, usualLevels(developPlane(t.plane).sheet).least / 10).filter((r) => r.both && !setApart(r));
      for (const [a, b] of close) expect(rows.some((r) => Math.abs(r.x - H[a]) < 0.04 && Math.abs(r.y - H[b]) < 0.04)).toBe(true);
    });
  });

  describe("near the ends of the carbon axis", () => {
    /** Hydrogens without a carbon signal don't change with the waits, but can be a little stronger or weaker from row to row. */
    const edged = (o: Parameters<typeof hsqc>[0], steady: [number, number], not = 0): PlaneFid => {
      const f = hsqc({ mode: "states-tppi", rows: 256, noise: 0.02, ...o });
      const [re, im, rows] = [f.re.slice(), f.im.slice(), f.re.length / f.points];
      const long = f.mode === "tppi" ? rows : rows / 2;
      for (let r = 0; r < rows; r++) {
        const t = f.mode === "tppi" ? r : r >> 1;
        let by = f.mode === "tppi" ? steady[0] : steady[r % 2];
        for (let k = 3; k < 14; k++) by += not * Math.cos((2 * Math.PI * k * t) / long + 2.4 * k * k + (r % 2) * 1.7 * k);
        for (let i = 0; i < f.points; i++) {
          re[r * f.points + i] += by * f.re[i];
          im[r * f.points + i] += by * f.im[i];
        }
      }
      return { ...f, re, im };
    };
    const name = (q: { x: number; y: number }) => `${q.x.toFixed(2)}/${q.y.toFixed(0)}`;
    /** All peaks, highest shifts first, with a question mark on those that can be something else. */
    const seen = (p: Plane) => peaksIn(p).sort((a, b) => b.y - a.y || b.x - a.x).map((q) => `${name(q)}${q.edge ? "?" : ""}`);
    const known = [{ H: 7.31, C: 128.4, high: 3 }, { H: 3.62, C: 55.2, high: -3 }, { H: 1.14, C: 18.3, high: 3 }];
    const three = known.map((g) => name({ x: g.H, y: g.C }));

    it("marks signals of no carbon and the noise beside them, but never removes a peak", () => {
      const p = planeFrom(edged({ groups: known }, [0.4, 0.4], 0.1));
      const all = seen(p);
      expect(all.filter((q) => !q.endsWith("?"))).toEqual(three);
      // both kinds are there: right at the edge, and further in
      expect(all.filter((q) => /\/(0|1|149|150)\?$/.test(q)).length).toBeGreaterThan(2);
      expect(all.filter((q) => q.endsWith("?") && !/\/(0|1|149|150)\?$/.test(q)).length).toBeGreaterThan(2);
      const { sheet } = developPlane(p);
      const { least } = usualLevels(sheet);
      expect(crossPeaks(sheet, p, least).map(name)).toEqual(crossPeaks(sheet, { ...p, sort: "2D" }, least).map(name));
      // hydrogens on no carbon at all, as those of water, have nothing else in their column
      expect(seen(planeFrom(hsqc({ rows: 256, noise: 0.02, groups: [...known, { H: 4.8, C: 0.4, high: 2 }] })))).toEqual([...three, "4.80/0?"]);
    });

    it("leaves real groups alone where nothing is at the edge", () => {
      // few steps, so that one of them is 2.6 or 5.2 ppm wide, and higher peaks in the same columns
      for (const [rows, high, low] of [[128, 162, 3], [64, 158, 7]]) {
        const fid = hsqc({ rows, noise: 0.02, width: [4000, 165 * CARBON], centre: [4.5, 82.5], groups: [...known, { H: 7.31, C: high, high: 2.5 }, { H: 1.14, C: low, high: 2.5 }] });
        const found = seen(planeFrom(fid)).filter((q) => /^(7\.31|1\.14)\/(1[56]\d|[2-7])\??$/.test(q));
        // where steps are that wide, the ripples of a peak near one end come in at the other, which only gives marked ones
        expect(found.filter((q) => !q.endsWith("?"))).toHaveLength(2);
      }
      // silicone grease, and an aromatic CH group from beyond the upper end that comes in at the lower one
      expect(seen(planeFrom(hsqc({ rows: 256, noise: 0.02, groups: [...known, { H: 0.07, C: 1.1, high: 1 }, { H: 7.31, C: 151.2, high: 2 }] })))).toEqual([...three, "7.31/1", "0.07/1"]);
      // a finished spectrum of which another program kept only a part
      const { sheet: full } = developPlane(planeFrom(hsqc({ rows: 256, noise: 0.02, groups: [...known, { H: 7.31, C: 143.5, high: 2 }, { H: 1.14, C: 11.5, high: 2 }] })));
      const [from, to] = [10, 145].map((v) => Math.round((v / 150) * full.ny));
      const at = (j: number) => full.y[0] + (j * (full.y[1] - full.y[0])) / (full.ny - 1);
      const made = { ...full, ny: to - from, z: full.z.slice(from * full.nx, to * full.nx), y: [at(from), at(to - 1)] as [number, number] };
      expect(seen({ ...planeFrom(hsqc()), fid: undefined, made, how: { from: "file", moved: [0, 0] } })).toEqual(["7.31/143", ...three, "1.14/11"].map((q) => (q === "7.31/143" ? expect.stringMatching(/^7\.31\/14[34]$/) : q === "1.14/11" ? expect.stringMatching(/^1\.14\/1[12]$/) : q)));
    });

    it("tells real groups from the noise beside a higher signal at the edge", () => {
      const real = { H: 1.14, C: 10, high: 0.65 };
      const strong = [{ H: 7.31, C: 128.4, high: 5 }, { H: 3.62, C: 55.2, high: -5 }, { H: 1.14, C: 18.3, high: 5 }, real];
      const says = (fid: PlaneFid, at = "1.14/10") => seen(planeFrom(fid)).filter((q) => q.startsWith(at));
      // a steady signal has a long smooth tail if it has a phase of its own, but no noise
      for (const angle of [0, 45, 90]) {
        const steady: [number, number] = [0.35 * Math.cos((angle * Math.PI) / 180), 0.35 * Math.sin((angle * Math.PI) / 180)];
        const p = planeFrom(edged({ groups: strong }, steady));
        const { sheet } = developPlane(p);
        expect(Math.max(...[0, 1, 2, 3, 4].map((j) => Math.abs(sheet.z[j * sheet.nx + Math.round(((1.14 - sheet.x[0]) / (sheet.x[1] - sheet.x[0])) * (sheet.nx - 1))])))).toBeGreaterThan(1.3 * Math.abs(levelAt(sheet, 1.14, 10)));
        expect(says(p.fid!)).toEqual(["1.14/10"]);
      }
      // the same group is marked where the signal is as unsteady as that
      expect(says(edged({ groups: strong }, [0.35, 0.35], 0.05))).toEqual(["1.14/10?"]);
      // with TPPI such signals are at the upper end only, and say nothing about the lower one
      const tppi = edged({ mode: "tppi", groups: [{ H: 7.31, C: 128.4, high: 4 }, { H: 3.62, C: 55.2, high: -4 }, { H: 1.14, C: 50, high: 4 }, { H: 1.14, C: 5, high: 0.8 }] }, [0.8, 0], 0.16);
      expect(says(tppi, "1.14/5").filter((q) => /\/5\??$/.test(q))).toEqual(["1.14/5"]);
      expect(seen(planeFrom(tppi)).filter((q) => q.endsWith("?")).length).toBeGreaterThan(2);
      expect(seen(planeFrom(tppi)).filter((q) => q.endsWith("?")).every((q) => Number(q.split("/")[1].slice(0, -1)) > 130)).toBe(true);
    });

    it("says which peaks aren\u2019t reported, and reports them on demand", () => {
      const t = { name: "", plane: planeFrom(edged({ groups: known }, [0.4, 0.4], 0.1)) };
      const rows = inOrder(pairsOf(t), false);
      const [apart, sure] = [rows.filter((r) => r.edge), rows.filter((r) => !setApart(r))];
      expect(sure.map(name)).toEqual(three);
      expect(Math.max(...sure.map((r) => Math.abs(r.share)))).toBe(1);
      // heights are given as shares of the highest peak that is reported, even if the signal at the edge is higher
      const giant = pairsOf({ name: "", plane: planeFrom(hsqc({ rows: 256, noise: 0.02, groups: [...known, { H: 4.8, C: 0.4, high: 9 }] })) });
      expect(giant.find((r) => r.edge)!.share).toBeGreaterThan(2);
      expect(Math.max(...giant.filter((r) => !r.edge).map((r) => Math.abs(r.share)))).toBe(1);
      const { cautions, steps, written } = pairsReport(t, sure, undefined, apart);
      expect(cautions.join()).toContain(`${apart.length} peaks near the ends of the vertical axis aren\u2019t reported: ${pairText(apart[0], t.plane.nuclei)}, `);
      expect(cautions.join()).toContain(`and ${apart.length - 12} more. They can be noise, or belong to hydrogens that aren\u2019t on a carbon.`);
      expect(steps.join()).toContain("can leave signals at the ends of the vertical axis");
      expect(written!.result).not.toContain(pairText(apart[0], t.plane.nuclei));
      const ticked = pairsReport(t, [apart[0], ...sure], undefined, apart.slice(1));
      expect(ticked.written!.result).toContain(`${pairText(apart[0], t.plane.nuclei)} (CH`);
      // nothing is said about it where there is no such peak, and another nucleus has its own name
      expect(JSON.stringify(pairsReport(t, sure))).not.toContain("ends of the vertical axis");
      expect(pairsReport({ ...t, plane: { ...t.plane, nuclei: ["1H", "15N"] } }, sure, undefined, [apart[0]]).cautions.join()).toContain("1 peak near the ends of the vertical axis isn\u2019t reported: ");
      expect(pairsReport({ ...t, plane: { ...t.plane, nuclei: ["1H", "15N"] } }, sure, undefined, [apart[0]]).cautions.join()).toContain("It can be noise, or belong to hydrogens that aren\u2019t on a nitrogen.");
    });
  });

  it("names pairs by the names of the signals at their shifts, unless it isn\u2019t sure", () => {
    const signal = (from: number, to: number, text: string) => ({ from, to, text });
    const H = [signal(1.3, 1.42, "CH3"), signal(4.25, 4.37, "H-1"), signal(6.6, 6.66, "H-3"), signal(6.65, 6.7, ""), signal(7.82, 7.9, "H-2")];
    const C = [signal(14.3, 14.5, "CH3"), signal(60.2, 60.4, "C-1"), signal(113.7, 113.9, ""), signal(166, 167, "C=O")];
    const [HSQC_, COSY_, HMBC_] = [HSQC, COSY, HMBC].map((t) => t.plane);
    const at = (x: number, y: number, more = {}) => ({ x, y, share: 1, ...more });
    const name = (r: ReturnType<typeof at>, p: Plane, signals: Parameters<typeof nameFrom>[3] = [H, C], others: ReturnType<typeof at>[] = []) => nameFrom(r, [r, ...others], p, signals);
    expect(name(at(1.36, 14.4), HSQC_)).toBe("CH3");
    expect(name(at(4.31, 60.6), HSQC_)).toBe("H-1/C-1");
    expect(name(at(4.31, 166.7), HMBC_)).toBe("H-1/C=O");
    expect(name(at(7.86, 6.62), COSY_, [H, H])).toBe("H-2/H-3");
    // one name will do for a pair over one bond, which a hydrogen has only once, but not for others
    expect(name(at(6.62, 113.8), HSQC_)).toBe("H-3");
    expect(name(at(6.62, 113.8), HSQC_, [H, C], [at(6.62, 131.6, { share: 0.2 })])).toBe("H-3");
    expect(name(at(6.62, 131.6, { share: 0.2 }), HSQC_, [H, C], [at(6.62, 113.8)])).toBe("");
    expect(name(at(6.62, 113.8), HMBC_)).toBe("");
    // where two signals meet, beside all of them, and for what can be a ripple
    expect(name(at(6.655, 113.8), HSQC_)).toBe("");
    expect(name(at(1.46, 14.4), HSQC_, [H, []])).toBe("");
    expect(name(at(1.36, 14.4, { ripple: true }), HSQC_)).toBe("");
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

  it("is drawn the right way round in a panel without space for its letters", () => {
    for (const [widthCm, heightCm] of [[2.57, 1.41], [1.85, 1.02]]) {
      const { svg, geometry: g } = draw(layer(), { widthCm, heightCm, letter: "a" });
      expect([g.right > g.left, g.bottom > g.top, /(width|height)="-/.test(svg)]).toEqual([true, true, false]);
    }
  });

  it("has the letter of a panel over a title on the left", () => {
    const { svg } = draw(layer({ beside: undefined }), { widthCm: 4, heightCm: 2.9, fontPt: 7, letter: "b" });
    const [, y, size] = /translate\([\d.]+ ([\d.]+)\) rotate\(-90\)" text-anchor="middle" font-size="([\d.]+)">/.exec(svg)!.map(Number);
    const foot = Number(/y="([\d.]+)" font-size="[\d.]+" font-weight="bold">b</.exec(svg)![1]);
    expect(y - (textWidth("^{13}C chemical shift (ppm)") * size) / 2).toBeGreaterThan(foot);
  });

  it("shortens long names in the key, but not what the colours mean", () => {
    const [s] = layer().sets;
    const { svg } = draw(layer({ sets: [{ ...s, name: "A very long name of a sample that nobody can fit in a key" }, { ...s, name: "Another", signs: undefined }] }));
    const key = shown(svg.slice(svg.indexOf('class="key"')));
    expect(key[0]).toMatch(/^A very.*\u2026, CH, CH3$/);
    expect(key[1]).toMatch(/^A very.*\u2026, CH2$/);
    expect(key[2]).toBe("Another");
    // and a number is left whole or left out
    const cut = shown(draw(layer({ sets: [{ ...s, name: "Dots at 1250.75 mM and more" }, { ...s, name: "Another" }] })).svg);
    expect(cut.find((t) => t.startsWith("Dots"))).toBe("Dots at\u2026, CH, CH3");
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
    // and what was measured, where that differs
    const dots = (kind: Kind, name = "2 min") => ({ name, kind });
    expect(namesApart([dots("absorption"), dots("emission"), dots("absorption", "8 min"), dots("cd")])).toEqual(["2 min, absorption", "2 min, emission", "8 min", "2 min, CD"]);
    expect(namesApart([dots("absorption"), dots("absorption")])).toEqual(["2 min", "2 min"]);
    expect(keyNames([HSQC, HMBC])).toEqual(["HSQC", "HMBC"]);
    expect(keyNames([HSQC])).toEqual([HSQC.name]);
  });

  it("writes the caption and the methods", () => {
    const gaps = { sample: "[sample]", medium: "[solvent]" };
    expect(planeCaption([HSQC], gaps)).toBe("^{1}H,^{13}C HSQC spectrum of ethyl 4-aminobenzoate in CDCl_{3} (400 MHz, simulated).");
    const s: Spectrum = { ...HSQC, name: "A", plane: { ...HSQC.plane, solvent: undefined }, recorded: { instrument: "Bruker [model]", scans: 4, pulses: "hsqcedetgpsisp2.3", wait: "1.5 s", temperature: "298 K" } };
    expect(planeCaption([s], gaps)).toBe("^{1}H,^{13}C HSQC spectrum of [sample] in [solvent] (400 MHz).");
    const shown: Shown = { traces: [trace(s)], unit: "ppm", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [], own: planeCaption([s], gaps) };
    const text = methods(shown, [trace(s)], [], "1").methods.join(" ");
    expect(text).toContain("^{1}H,^{13}C HSQC spectra were recorded at 400 MHz and 298 K on a Bruker [model] in");
    expect(text).toContain("with 4 scans for each of the 256 increments, the pulse program hsqcedetgpsisp2.3 and 1.5 s between scans.");
    expect(text).toContain("The data were multiplied by a squared-cosine window function in both dimensions, zero-filled, Fourier transformed and phase-corrected.");
    // the experiments that aren't phase-sensitive in every dimension
    const treated = (plane: Partial<Plane>) => planeTreated([{ ...s, plane: { ...s.plane!, ...plane } }])[0].text;
    expect(treated({ sort: "HMBC" })).toBe("The data were multiplied by a squared-sine window function in the direct dimension and a squared-cosine window function in the indirect dimension, zero-filled and Fourier transformed. The spectrum was phase-corrected in the indirect dimension and is shown in magnitude mode in the direct dimension.");
    expect(treated({ fid: { ...s.plane!.fid!, mode: "size" } })).toBe("The data were multiplied by a squared-sine window function in both dimensions, zero-filled and Fourier transformed. The spectrum is shown in magnitude mode.");
    expect(planeTreated([{ ...s, plane: { ...s.plane!, how: { ...s.plane!.how, even: true } } }])[1].text).toBe("The spectrum was symmetrised about its diagonal by keeping the smaller of each two mirrored values.");
    expect(text).toContain("Chemical shifts are given in ppm relative to [reference].");
    // of a finished spectrum, the file says which program made it, and how much of it was recorded
    const { sheet } = developPlane(HSQC.plane);
    const done: Spectrum = { ...s, plane: { ...s.plane!, fid: undefined, made: sheet, how: { from: "file", moved: [0, 0] } }, recorded: { ...s.recorded, increments: 64, sampled: 25, software: "TopSpin 4.1.4" } };
    const more = methods(shown, [trace(done), trace({ ...HYDROGEN, recorded: undefined, nmr: { ...HYDROGEN.nmr, how: { ...HYDROGEN.nmr.how, by: undefined } } })], [], "1").methods.join(" ");
    expect(more).toContain("with 4 scans for each of the 64 increments, non-uniform sampling of 25% of all increments, the pulse program");
    expect(more).toContain("The data were processed with TopSpin 4.1.4.");
    expect(more.match(/Chemical shifts are given/g)).toHaveLength(1);
    const unsaid = methods(shown, [trace({ ...done, plane: { ...done.plane!, fid: undefined }, recorded: { scans: 2 } })], [], "1").methods.join(" ");
    expect(unsaid).toContain("with 2 scans for each increment.");
    expect(unsaid).toContain("processed with [software].");
  });
});
