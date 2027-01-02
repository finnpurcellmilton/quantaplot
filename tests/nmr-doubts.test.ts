import { describe, expect, it } from "vitest";
import { develop, startWith, steady, type Nmr } from "../src/core/nmr";
import { findPeaks, misplaced, perProton } from "../src/core/nmrpeaks";
import { amountReport, beyond, doubtsAbout, linesOf, paperText, placeIn, placeText, referenced, referenceName, rowsOf, signalReport, signalText, suggested, tally, windowOf, withPart, without, type NmrTrace, type SignalRow } from "../src/core/nmrsignals";
import { waterAt } from "../src/core/shifts";
import { recorded, type Group, type Recording } from "./make-nmr";

/* What the list of NMR signals leaves out, or can't know, it has to say. */

function spectrum(groups: Group[], o: Recording & { nucleus?: string; solvent?: string; both?: true; late?: number } = {}): NmrTrace & { phase?: { zero: number; first: number; pivot: number } } {
  const { mhz = 400, width = 6000, centre = 5, nucleus = "1H", solvent = "CDCl3", late = 0 } = o;
  const { re, im } = recorded(groups, { points: 16384, noise: 0.01, phase: 30, ...o, mhz, width, centre });
  const fid = { re: steady(Float64Array.from(re.slice(late))), im: steady(Float64Array.from(im.slice(late))), width, centre, delay: 0 };
  const nmr: Nmr = { nucleus, mhz, solvent, fid, ...(o.both && { both: true }), how: startWith({ nucleus, fid }) };
  return { name: "made up", ...develop(nmr), nmr };
}
const CARBON = { nucleus: "13C", mhz: 100.6, width: 24000, centre: 100, points: 32768 };
const listed = (t: NmrTrace) => rowsOf(t, suggested(t));
const counted = (t: NmrTrace) => listed(t).filter((r) => !r.item.skip).map((r) => r.at.toFixed(t.nmr.nucleus === "1H" ? 2 : 1)).sort((a, b) => Number(b) - Number(a));
const asides = (t: NmrTrace) => listed(t).filter((r) => r.item.skip).map((r) => r.at.toFixed(t.nmr.nucleus === "1H" ? 2 : 1)).sort((a, b) => Number(b) - Number(a));
const said = (t: NmrTrace) => doubtsAbout(t, listed(t)).join(" ");
const withRows = (t: NmrTrace): [NmrTrace, SignalRow[]] => [t, listed(t)];
const chloroform: Group = { ppm: 7.26, n: 0.3 };
const three = (at: number, J: number, n: number): Group[] => [-1, 0, 1].map((k) => ({ ppm: at + (k * J) / 100.6, n, width: 2 }));

describe("broad signals of acids, OH and NH", () => {
  const ester: Group[] = [chloroform, { ppm: 7.9, n: 2, by: [[1, 8.7]] }, { ppm: 6.9, n: 2, by: [[1, 8.7]] }, { ppm: 4.3, n: 2, by: [[3, 7.1]] }, { ppm: 1.37, n: 3, by: [[2, 7.1]] }];
  const wide = { centre: 7, width: 10000 };
  const rolling = (t: NmrTrace, high: number): NmrTrace => ({ ...t, y: t.y.map((v, i) => v + high * Math.sin((2 * Math.PI * t.x[i]) / 4)) });

  it("finds a proton that is too broad to stand out, measures it, and says so", () => {
    for (const hz of [150, 300, 600]) {
      const t = spectrum([...ester, { ppm: 11.5, n: 1, width: hz }], wide);
      expect(counted(t)).toEqual(["7.90", "6.90", "4.30", "1.37"]);
      const row = listed(t).find((r) => r.broad)!;
      expect(row.item.skip).toBe(true);
      expect(row.at).toBeCloseTo(11.5, 0);
      expect(Math.abs(row.n - 1)).toBeLessThan(0.15);
      expect(Math.abs(row.m.width / hz - 1)).toBeLessThan(0.15);
      expect(said(t)).toMatch(/There is a broad signal at 11\.[45]\d ppm, about (0\.9|1\.0|1\.1) H and \d+ Hz wide\. It isn\u2019t counted\. An acid, an OH or an NH can look like this\. Tick it if it is from your sample\./);
      // ticked, and marked by hand with other ends
      const ticked = rowsOf(t, suggested(t).map((s) => ({ ...s, skip: s.from < 7.27 && s.to > 7.25 ? true : undefined })));
      expect(paperText(t, ticked)).toMatch(/ 11\.[45]\d \(br s, 1H\), 7\.90 \(d, J = 8\.7 Hz, 2H\)/);
      const [byHand] = rowsOf(t, [{ from: 11.5 - (0.8 * hz) / 400, to: 11.5 + hz / 400 }]);
      expect(Math.abs(byHand.area / row.area - 1)).toBeLessThan(0.1);
      expect(signalReport(t, ticked, ticked.find((r) => r.broad)!).steps.join(" ")).toContain("It is so broad that no line of it stands out.");
    }
  });

  it("doesn\u2019t take noise, a rolling baseline or the tail of a tall line for one", () => {
    const broad = (t: NmrTrace) => listed(t).filter((r) => r.broad).map((r) => r.at);
    const t = spectrum(ester, wide);
    expect(broad(t)).toEqual([]);
    const high = 0.3 * Math.max(...spectrum([{ ppm: 11.5, n: 1, width: 300 }], { ...wide, noise: 0 }).y);
    expect(broad(rolling(t, high))).toEqual([]);
    const tall = spectrum([...ester, { ppm: 10, n: 30 }], wide);
    for (const by of [-3, 3]) {
      const nmr = { ...tall.nmr, how: { ...tall.nmr.how, phase: { zero: tall.phase!.zero + by, first: tall.phase!.first, pivot: tall.phase!.pivot } } };
      expect(broad({ ...tall, ...develop(nmr), nmr })).toEqual([]);
    }
  });

  it("shows what is counted, and says how much more was recorded", () => {
    const t = spectrum([...ester, { ppm: 11.5, n: 1, width: 30 }], wide);
    expect(counted(t)).toContain("11.50");
    expect(windowOf(t)[1]).toBeGreaterThan(11.7);
    const less = spectrum(ester, wide);
    expect(windowOf(less)).toEqual([0.5, 8.5]);
    expect(beyond([less], windowOf(less))).toBe("Recorded from \u22125.5 to 19.5 ppm, shown from 0.5 to 8.5. ");
    expect(beyond([less], [-5.5, 19.5])).toBe("");
  });
});

describe("free ligands beside bound ones", () => {
  const others: Group[] = [chloroform, { ppm: 4.18, n: 10 }, { ppm: 1.35, n: 22, width: 48 }, { ppm: 0.6, n: 3, width: 36 }];
  /** The protons at the double bond of oleate, of which a part moves freely, a little further down. */
  const vinyl = (free: number, width: number): Group[] => [...others, { ppm: 5.45, n: 2 * (1 - free), width }, ...(free ? [{ ppm: 5.35, n: 2 * free, by: [[4, 5]] as [number, number][], width: 1.5 }] : [])];
  const ofVinyl = (t: NmrTrace) => listed(t).filter((r) => r.at > 5.1 && r.at < 5.8);
  /** One ligand for each ferrocene, and 100 for each particle. */
  const amounts = (t: NmrTrace) => {
    const rows = listed(t);
    const sample = ofVinyl(t).reduce((a, b) => (b.area > a.area ? b : a));
    return amountReport(t, { sample: { row: sample, n: 2 }, standard: { row: rows.find((r) => Math.abs(r.at - 4.18) < 0.01)!, n: 10, name: "ferrocene" }, rows, concentration: 1, dots: 10 });
  };
  const each = (t: NmrTrace) => Number(amounts(t).results.find((r) => r.name === "Ligands for each particle")!.value);

  it("counts both together where the spectrum doesn\u2019t come down between them", () => {
    for (const [free, width] of [[0.1, 60], [0.03, 40], [0.3, 60], [0.1, 100]]) {
      const t = spectrum(vinyl(free, width));
      const [row, ...more] = ofVinyl(t);
      expect(more).toEqual([]);
      expect(row.kind).toBe("br");
      expect(row.at).toBeCloseTo(5.45, 1);
      const standard = listed(t).find((r) => Math.abs(r.at - 4.18) < 0.01)!.item;
      const ticked = rowsOf(t, suggested(t).map(({ skip, ...s }) => s), { ...standard, n: 10 });
      expect(paperText(t, ticked)).toMatch(/ 5\.4\d \(br, 2H\), 4\.18 \(s, 10H\)/);
      expect(doubtsAbout(t, ticked).join(" ")).toMatch(/The signal at 5\.4\d ppm is a broad line with narrow ones on the side, as of a ligand that is partly bound and partly free\. The spectrum doesn\u2019t come down between them, so they are counted together\./);
      // the baseline takes a part of very broad ones
      expect(each(t)).toBeGreaterThan(width > 60 ? 75 : 87);
      expect(each(t)).toBeLessThan(103);
      expect(amounts(t).cautions.join(" ")).toContain("The number is that of both together.");
    }
  });

  it("says what both give where a neighbour cuts off a part, or where a broad signal lies under a narrow one", () => {
    const apart = amounts(spectrum(vinyl(0.1, 25)));
    const both = apart.cautions.join(" ").match(/doesn\u2019t come down between this signal and the one at 5\.3\d ppm, so a part of its integral is counted there\. Together they give [\d.]+ molecules for each one of the standard, [\d.]+ mmol\/L, ([\d.]+) for each particle\./);
    expect(Math.abs(Number(both![1]) - 100)).toBeLessThan(6);
    const under = amounts(spectrum([...others, { ppm: 5.45, n: 0.7, width: 50 }, { ppm: 5.44, n: 1.3, by: [[4, 5]], width: 1.5 }]));
    expect(under.cautions.join(" ")).toMatch(/The spectrum hasn\u2019t come down at the end of this signal, at 5\.\d\d and 5\.\d\d ppm, as if a broad one lay under it, such as that of bound ligands\. About 1\d% more than its integral is outside\./);
    const clear = amounts(spectrum([...others, { ppm: 5.35, n: 2, by: [[4, 5]], width: 1.5 }]));
    expect(clear.cautions.join(" ")).not.toMatch(/come down|broad line/);
  });

  it("doesn\u2019t split off the tops that noise makes on a broad signal", () => {
    for (const [seed, noise] of [[2, 0.01], [3, 0.01], [3, 0.02]]) expect(ofVinyl(spectrum(vinyl(0, 60), { seed, noise })).length).toBe(1);
  });

  it("leaves a methyl group beside a broad OH, or beside another signal, as it is", () => {
    const t = spectrum([chloroform, { ppm: 2.25, n: 3 }, { ppm: 2.2, n: 1, width: 40 }, { ppm: 7.1, n: 4 }]);
    expect(listed(t).filter((r) => r.at > 2 && r.at < 2.5).map((r) => r.kind)).not.toContain("br");
    expect(counted(t)).toContain("2.25");
  });
});

describe("signals where the solvent, water or TMS is", () => {
  it("counts a tert-butyl group close to water, and says so", () => {
    const t = spectrum([chloroform, { ppm: 1.47, n: 9, width: 1.2 }, { ppm: 3.12, n: 2, by: [[3, 6.8]] }, { ppm: 3.62, n: 3 }]);
    expect(counted(t)).toEqual(["3.62", "3.12", "1.47"]);
    expect(said(t)).toMatch(/1\.47 ppm is close to where water is \(1\.56 ppm\), but a little off, and as large as 9\.\d H\. It is counted/);
  });

  it("counts the methyl groups of a silyl ether close to TMS", () => {
    const t = spectrum([chloroform, { ppm: 0.02, n: 6 }, { ppm: 0.88, n: 9 }, { ppm: 3.6, n: 2, by: [[2, 6.5]] }]);
    expect(counted(t)).toEqual(["3.60", "0.88", "0.02"]);
    expect(said(t)).toContain("Untick it if it is TMS");
  });

  it("says how large a signal is that it takes for water", () => {
    const t = spectrum([{ ppm: 2.5, n: 0.4, by: [[4, 1.8]] }, { ppm: 3.33, n: 3 }, { ppm: 7.8, n: 2, by: [[1, 8.8]] }, { ppm: 6.95, n: 2, by: [[1, 8.8]] }, { ppm: 4.42, n: 2 }], { solvent: "DMSO-d6" });
    expect(counted(t)).not.toContain("3.33");
    expect(said(t)).toMatch(/Not counted, because it lies where the solvent, water or the reference is: 3\.33 ppm \(water, as large as \d\.\d H\)/);
  });

  it("doesn't mention the traces of water and chloroform that every spectrum has", () => {
    const t = spectrum([chloroform, { ppm: 1.56, n: 0.2 }, { ppm: 0, n: 0.3 }, { ppm: 2.1, n: 3 }, { ppm: 3.7, n: 3 }, { ppm: 4.2, n: 2 }]);
    expect(counted(t)).toEqual(["4.20", "3.70", "2.10"]);
    expect(said(t)).toBe("");
  });

  /** An ester in DMSO with `n` protons of water at `ppm`. */
  const inDmso = (ppm: number, n: number, more: Group[] = []) =>
    spectrum([{ ppm: 2.5, n: 0.4, by: [[4, 1.8]] }, { ppm, n, width: 5 }, { ppm: 7.96, n: 2, by: [[1, 8.7]] }, { ppm: 7.02, n: 2, by: [[1, 8.7]] }, { ppm: 5.6, n: 1, by: [[1, 6]] }, { ppm: 3.82, n: 3 }, ...more], { solvent: "DMSO-d6", points: 8192 });

  it("doesn't take the water of a wet sample for the compound, however much of it there is", () => {
    for (const [ppm, n] of [[3.57, 40], [3.46, 60], [4.3, 300], [3.35, 300]]) {
      const t = inDmso(ppm, n);
      expect(counted(t)).toEqual(["7.96", "7.02", "5.60", "3.82"]);
      expect(paperText(t, listed(t))).toMatch(/7\.96 \(d, J = 8\.7 Hz, 2H\), 7\.02 \(d, J = 8\.7 Hz, 2H\), 5\.60 \(d, J = 6\.0 Hz, 1H\), 3\.82 \(s, 3H\)\.$/);
      if (ppm > 3.4) expect(said(t)).toContain(`The line at ${ppm.toFixed(2)} ppm is taken for water and not counted`);
      // it doesn't decide how tall the rest is drawn either
      expect(Math.max(...without(t).filter(Number.isFinite))).toBe(Math.max(...t.y.filter((_, i) => Math.abs(t.x[i] - 3.82) < 0.02)));
    }
    // the real water stays out when a polymer is taken for it
    const peg = inDmso(3.33, 5, [{ ppm: 3.51, n: 180, width: 2 }]);
    expect(counted(peg)).toEqual(["7.96", "7.02", "5.60", "3.82"]);
    const ticked = suggested(peg).map((s) => (s.from < 3.51 && s.to > 3.51 ? { ...s, skip: undefined } : s));
    expect(doubtsAbout(peg, rowsOf(peg, ticked)).join(" ")).toContain("The line at 3.51 ppm is counted, but it is so large that it could be water");
  });

  it("finds the signals beside a great deal of water, and takes its foot off them", () => {
    for (const ppm of [3.57, 3.35]) {
      // side bands of water aren't signals
      const t = inDmso(ppm, 1500, [-1, 1].map((k) => ({ ppm: ppm + (k * 62) / 400, n: 9, width: 5 })));
      expect(paperText(t, listed(t))).toMatch(/7\.96 \(d, J = 8\.7 Hz, 2H\), 7\.02 \(d, J = 8\.7 Hz, 2H\), 5\.60 \(d, J = 6\.0 Hz, 1H\), 3\.82 \(s, 3H\)\.$/);
    }
    const sugar = spectrum([{ ppm: 4.79, n: 1500, width: 4 }, { ppm: 7.5, n: 1, by: [[1, 8]] }, { ppm: 5.2, n: 1, by: [[1, 3.8]] }, { ppm: 3.6, n: 2, by: [[2, 6]] }, { ppm: 1.2, n: 3, by: [[2, 7]] }], { solvent: "D2O" });
    const rows = listed(sugar), of = (at: number) => rows.find((r) => Math.abs(r.at - at) < 0.02)!;
    expect((3 * of(5.2).area) / of(1.2).area).toBeCloseTo(1, 1);
    expect((3 * of(3.6).area) / of(1.2).area).toBeCloseTo(2, 1);
    expect(signalReport(sugar, rows, of(5.2)).steps.join(" ")).toMatch(/lies the foot of the line at 4\.79 ppm, which is far larger\. From the readings at both ends of the signal, [56]\d% of the integral belongs to it and is subtracted\./);
    expect(said(sugar)).toContain("Most of what is at 5.20 ppm is the foot of the line at 4.79 ppm, which is far larger. It is subtracted, so the integral of this signal is rough.");
    // nothing is taken off where there is no such line
    expect(listed(inDmso(3.33, 2)).some((r) => r.foot)).toBe(false);
  });

  it("takes off the foot of a line that is wide rather than tall", () => {
    const rest: Group[] = [{ ppm: 7.9, n: 2, by: [[1, 8.5]] }, { ppm: 6.7, n: 2, by: [[1, 8.5]] }, { ppm: 4.35, n: 2, by: [[3, 7.1]] }, { ppm: 1.3, n: 3, by: [[2, 7.1]] }];
    const beside = (n: number, width: number, at: number, o: Partial<Group>) => paperText(...withRows(spectrum([...rest, { ppm: 3.4, n, width }, { ppm: at, n: 3, ...o }], { solvent: "DMSO-d6", noise: 0.004 })));
    // without this, 4 to 5 H for the methyl group, 2 H for the CH, or twice the number for every signal
    for (const [n, width, at] of [[20, 15, 3.48], [100, 8, 3.53], [100, 25, 3.7]]) {
      expect(beside(n, width, at, {})).toMatch(/2H\), 6\.70 \(d, J = 8\.5 Hz, 2H\), 4\.35 \(q, J = 7\.1 Hz, 2H\), 3\.\d\d \(s, 3H\), 1\.30 \(t, J = 7\.1 Hz, 3H\)\.$/);
    }
    expect(beside(20, 15, 3.53, { n: 1, by: [[1, 7.8]] })).toMatch(/3\.53 \(d, J = 7\.8 Hz, 1H\), 1\.30 \(t, J = 7\.1 Hz, 3H\)\.$/);
  });

  it("finds and measures signals on the side of a wide line of water", () => {
    const rest: Group[] = [{ ppm: 7.9, n: 2, by: [[1, 8.5]] }, { ppm: 6.7, n: 2, by: [[1, 8.5]] }, { ppm: 4.35, n: 2, by: [[3, 7.1]] }, { ppm: 1.3, n: 3, by: [[2, 7.1]] }];
    const sizes = (n: number, width: number, ...more: Group[]) => {
      const t = spectrum([...rest, { ppm: 3.4, n, width }, ...more], { solvent: "DMSO-d6", noise: 0.004 });
      const rows = listed(t);
      return { said: doubtsAbout(t, rows).join(" "), n: more.map(({ ppm }) => rows.find((r) => !r.item.skip && Math.abs(r.at - ppm) < 0.015)?.n ?? 0) };
    };
    // a doublet that was missing without a word: nothing that belongs to a wide line is as narrow as this
    const hidden = sizes(100, 8, { ppm: 3.48, n: 1, by: [[1, 7.8]] });
    expect(Math.abs(hidden.n[0] - 1)).toBeLessThan(0.2);
    expect(hidden.said).toContain("Most of what is at 3.4");
    // here the numbers were 16, 11 and 5, and 2.9
    expect(Math.abs(sizes(100, 25, { ppm: 3.48, n: 3 }).n[0] - 3)).toBeLessThan(0.3);
    const two = sizes(100, 25, { ppm: 3.48, n: 2, by: [[2, 6.2]] }, { ppm: 3.57, n: 2, by: [[2, 5]] });
    for (const n of two.n) expect(Math.abs(n - 2)).toBeLessThan(0.4);
    expect(Math.abs(sizes(5, 25, { ppm: 3.48, n: 2, by: [[2, 6.2]] }).n[0] - 2)).toBeLessThan(0.2);
    // under so much water nothing can be seen
    expect(sizes(400, 25).said).toContain("There is so much of it that a signal less than 0.15 ppm away can be hidden.");
    expect(hidden.said).not.toContain("can be hidden");
  });

  it("asks about a line that could be water, and about one inside a signal", () => {
    const some = inDmso(3.45, 4);
    expect(counted(some)).toContain("3.45");
    expect(said(some)).toContain("The single line at 3.45 ppm could be water, which is at 3.33 ppm in dry DMSO-d_{6}, and higher the more of it there is. Untick it if it is.");
    const ring: Group[] = [3.37, 3.32, 3.26].map((at) => ({ ppm: at, n: 1, by: [[1, 9], [1, 7]] }));
    const inside = /The tallest line of the signal from 3\.4\d to 3\.2\d ppm is where water is in DMSO-d_\{6\}\. If it is water, this signal has fewer H than its number says\./;
    expect(said(spectrum([...ring, { ppm: 3.33, n: 1.5, width: 2 }, { ppm: 5.1, n: 1 }, { ppm: 7.1, n: 3 }], { solvent: "DMSO-d6" }))).toMatch(inside);
    expect(said(spectrum([...ring, { ppm: 5.1, n: 1 }, { ppm: 7.1, n: 3 }], { solvent: "DMSO-d6" }))).not.toMatch(inside);
    // the methyl group of an ester isn't asked about where water is seen
    expect(said(inDmso(3.33, 2))).not.toMatch(/could be water/);
  });

  it("counts a doublet in the very place of water", () => {
    const methyl = spectrum([chloroform, { ppm: 1.56, n: 3, by: [[1, 6.8]] }, { ppm: 3.72, n: 1, by: [[3, 6.8]] }, { ppm: 6.9, n: 2 }]);
    expect(counted(methyl)).toEqual(["6.90", "3.72", "1.56"]);
    // water itself is one line
    expect(asides(spectrum([chloroform, { ppm: 1.56, n: 1.2 }, { ppm: 3.72, n: 2 }, { ppm: 6.9, n: 2 }]))).toEqual(["7.26", "1.56"]);
  });

  it("tells a doublet from the single line of chloroform beside it", () => {
    const t = spectrum([{ ppm: 7.285, n: 0.3 }, { ppm: 7.244, n: 2, by: [[1, 8]] }, { ppm: 7.1, n: 2, by: [[1, 8]] }, { ppm: 1.52, n: 3, by: [[1, 7.2]] }, { ppm: 3.72, n: 1, by: [[3, 7.2]] }]);
    expect(counted(t)).toEqual(["7.24", "7.10", "3.72", "1.52"]);
    expect(misplaced(linesOf(t), "1H", 400, "CDCl3")!.at).toBeCloseTo(7.285, 2);
  });
});

describe("spectra in water", () => {
  const acetate: Group[] = [{ ppm: 1.9, n: 3 }, { ppm: 3.6, n: 2, by: [[2, 6]] }, { ppm: 1.2, n: 3, by: [[2, 7]] }, { ppm: 5.4, n: 1, by: [[1, 3.8]] }];
  const inWater = (celsius: number | undefined, more: Group[], off = 0, solvent = "D2O"): NmrTrace => ({
    ...spectrum([...acetate, ...more].map((g) => ({ ...g, ppm: g.ppm + off })), { solvent, points: 8192 }),
    recorded: celsius === undefined ? {} : { temperature: `${(celsius + 273.15).toFixed(0)} K` },
  });
  const place = (t: NmrTrace) => ({ by: placeIn(t)!.by, ...placeText(t, placeIn(t)!) });

  it("has the place of water at each temperature from the paper", () => {
    expect([23, 37, 50].map((c) => waterAt(c).toFixed(2))).toEqual(["4.79", "4.64", "4.50"]);
    // the straight line in the same paper is right to 0.01 ppm between 0 and 50 \u00b0C
    for (const c of [0, 12, 25, 37, 50]) expect(Math.abs(waterAt(c) - (5.051 - 0.0111 * c))).toBeLessThan(0.0095);
  });

  it("puts water where it is at the temperature in the file", () => {
    for (const c of [5.85, 24.85, 36.85, 59.85]) {
      const kelvin = `${(c + 273.15).toFixed(0)} K`;
      const right = place(inWater(c, [{ ppm: waterAt(c), n: 20, width: 3 }]));
      expect(Math.abs(right.by)).toBeLessThan(0.004);
      expect(right.text).toBe(`HOD is at ${waterAt(c).toFixed(2)} ppm at ${kelvin}, where it belongs.`);
      const moved = inWater(c, [{ ppm: waterAt(c), n: 20, width: 3 }], 0.1);
      expect(place(moved).by).toBeCloseTo(-0.1, 2);
      expect(place(moved).text).toMatch(new RegExp(`^HOD seems to be at [45]\\.\\d{3} ppm, and belongs at ${waterAt(c).toFixed(2)} ppm at ${kelvin}\\.$`));
      expect(counted(moved)).toEqual(["5.50", "3.70", "2.00", "1.30"]);
    }
    // the place holds for one temperature, and that is said where the file has none
    expect(place(inWater(undefined, [{ ppm: 4.77, n: 20, width: 3 }])).text).toBe("HOD seems to be at 4.770 ppm, and belongs at 4.79 ppm. That is for 23 \u00b0C. Water is 0.01 ppm lower for each degree above it, and the file doesn\u2019t say how warm the sample was.");
  });

  it("goes by DSS or TSP where one of them is there", () => {
    const dss = { ppm: 0, n: 1.5 };
    // acids and salt move water a little, and nobody may have written down how warm it was
    for (const [c, at] of [[25, 4.74], [undefined, 4.64], [undefined, 4.4]] as const) {
      const t = inWater(c, [dss, { ppm: at, n: 60, width: 3 }]);
      expect(place(t)).toMatchObject({ right: true, text: "DSS or TSP is at 0.00 ppm, where it belongs." });
      expect(counted(t)).toEqual(["5.40", "3.60", "1.90", "1.20"]);
    }
    expect(place(inWater(37, [dss, { ppm: 4.65, n: 20, width: 3 }], 0.08))).toMatchObject({ right: false, text: "DSS or TSP seems to be at 0.080 ppm, and belongs at 0.00 ppm." });
    // with water taken out, a doublet of a sugar isn't water
    expect(place(inWater(25, [dss, { ppm: 4.62, n: 1, by: [[1, 7.9]] }], 0.12)).text).toContain("DSS or TSP seems to be at 0.120 ppm");
    // the methyl group of a protein isn't DSS
    expect(place(inWater(25, [{ ppm: 0.12, n: 3, width: 3 }, { ppm: waterAt(25), n: 40, width: 3 }])).text).toContain("HOD is at 4.77 ppm at 298 K");
  });

  it("asks about a single line that can be water", () => {
    const t = inWater(undefined, [{ ppm: 0, n: 1.5 }, { ppm: 4.62, n: 2, width: 3 }]);
    expect(counted(t)).toContain("4.62");
    expect(said(t)).toContain("The single line at 4.62 ppm could be water, which is at 4.79 ppm at 23 \u00b0C, and lower the warmer it is. Untick it if it is.");
  });

  it("names the reference in the methods, with the source of its place", () => {
    const method = (t: NmrTrace, name: string, should: number) => {
      const by = referenceName(t, name, should);
      const { text, cites } = referenced({ ...t.nmr, how: { ...t.nmr.how, by } });
      return [text.replace(/^Chemical shifts are given relative to /, ""), ...(cites ?? []).map((c) => c.text.slice(0, 12))];
    };
    const of = (nucleus: string, solvent: string, temperature?: string): NmrTrace => ({ name: "", x: new Float64Array(2), y: new Float64Array(2), nmr: { nucleus, mhz: 400, solvent, how: { from: "file", moved: 0 } } as unknown as Nmr, recorded: { temperature } });
    expect(method(of("1H", "D2O", "310 K"), "HOD", waterAt(36.85))).toEqual(["residual HOD at 4.64 ppm (310 K).", "H. E. Gottli"]);
    expect(method(of("1H", "D2O"), "HOD", 4.79)).toEqual(["residual HOD at 4.79 ppm.", "H. E. Gottli"]);
    // in water with a tenth of D2O, the solvent isn't a residue
    expect(method(of("1H", "H2O/D2O", "298 K"), "H_{2}O", waterAt(24.85))).toEqual(["H_{2}O at 4.77 ppm (298 K).", "H. E. Gottli"]);
    expect(method(of("1H", "D2O", "298 K"), "DSS or TSP", 0)).toEqual(["[DSS or TSP] at 0.00 ppm."]);
    expect(method(of("1H", "CDCl3"), "TMS", 0)).toEqual(["TMS at 0.00 ppm."]);
    // two places are in use for CDCl3, 77.16 and 77.23, so two decimals are needed
    expect(method(of("13C", "CDCl3"), "CDCl_{3}", 77.16)).toEqual(["CDCl_{3} at 77.16 ppm.", "G. R. Fulmer"]);
    expect(method(of("1H", "toluene-d8"), "toluene-d_{7}", 2.08)).toEqual(["residual toluene-d_{7} at 2.08 ppm.", "G. R. Fulmer"]);
    expect(method(of("1H", "DMF-d7"), "DMF-d_{6}", 2.92)).toEqual(["residual DMF-d_{6} at 2.92 ppm.", "Cambridge Is"]);
    expect(method(of("1H", "CDCl3"), "a known peak", 1.265)).toEqual(["a known peak at 1.26 ppm."]);
  });
});

describe("weak signals", () => {
  const ester: Group[] = [...three(77.16, 32.1, 1.5), { ppm: 29.71, n: 8, width: 2 }, { ppm: 31.9, n: 1, width: 2 }, { ppm: 14.1, n: 1, width: 2 }, { ppm: 66.1, n: 1, width: 2 }, { ppm: 130.6, n: 2, width: 2 }, { ppm: 123.5, n: 2, width: 2 }, { ppm: 135.9, n: 0.2, width: 2 }, { ppm: 150.5, n: 0.15, width: 2 }, { ppm: 164.7, n: 0.2, width: 2 }];

  it("lists carbons without hydrogen beside tall lines, and leaves them to the user", () => {
    const t = spectrum(ester, { ...CARBON, noise: 0.005 });
    expect(counted(t)).toEqual(["130.6", "123.5", "66.1", "31.9", "29.7", "14.1"]);
    expect(asides(t)).toEqual(["164.7", "150.5", "135.9", "77.2"]);
    expect(said(t)).toMatch(/3 weaker lines are in the list but not counted: 164\.7, 150\.5 and 135\.9 ppm\. Carbons without hydrogen are often this weak/);
  });

  it("counts a broad proton that is low but as large as the others", () => {
    const t = spectrum([chloroform, { ppm: 1.3, n: 9, width: 0.8 }, { ppm: 0.98, n: 9, width: 0.8 }, { ppm: 5.42, n: 1, width: 18 }, { ppm: 3.27, n: 2, by: [[1, 6.3]] }, { ppm: 7.7, n: 2, by: [[1, 8.5]] }]);
    expect(counted(t)).toEqual(["7.70", "5.42", "3.27", "1.30", "0.98"]);
    expect(listed(t).filter((r) => !r.item.skip).map((r) => r.n.toFixed(0))).toEqual(["9", "9", "2", "1", "2"]);
  });

  it("doesn't take the lines of carbon-13 on both sides of a tall one for signals", () => {
    const t = spectrum([chloroform, { ppm: 3.7, n: 9 }, { ppm: 3.7 + 72 / 400, n: 0.05 }, { ppm: 3.7 - 72 / 400, n: 0.05 }, { ppm: 6.2, n: 3 }], { noise: 0.002 });
    expect(listed(t).map((r) => r.at.toFixed(2)).sort()).toEqual(["3.70", "6.20", "7.26"]);
  });
});

describe("signals of less than half an H", () => {
  const ethyl: Group[] = [chloroform, { ppm: 7.9, n: 2, by: [[1, 8.7]] }, { ppm: 6.9, n: 2, by: [[1, 8.7]] }, { ppm: 4.3, n: 2, by: [[3, 7.1]] }, { ppm: 1.37, n: 3, by: [[2, 7.1]] }];
  const grease: Group[] = [{ ppm: 3.67, n: 0.41 }, { ppm: 1.26, n: 0.3 }];
  const right = /7\.90 \(d, J = 8\.7 Hz, 2H\), 6\.90 \(d, J = 8\.7 Hz, 2H\), 4\.30 \(q, J = 7\.1 Hz, 2H\), 1\.37 \(t, J = 7\.1 Hz, 3H\)\.$/;
  const tick = (t: NmrTrace, ppm: number) => suggested(t).map((s) => (s.from < ppm && s.to > ppm ? { ...s, skip: undefined } : s));

  it("stay out of the line for a paper, however tall they are, and are named", () => {
    const t = spectrum([...ethyl, ...grease]);
    expect(Math.max(...linesOf(t).peaks.filter((q) => q.at > 3.6 && q.at < 3.7).map((q) => q.height))).toBeGreaterThan(0.2 * Math.max(...t.y));
    expect(paperText(t, listed(t))).toMatch(right);
    expect(asides(t)).toEqual(["7.26", "3.67", "1.26"]);
    expect(said(t)).toContain("2 signals of less than half an H each, as of impurities, are in the list but not counted: 3.67 and 1.26 ppm. Tick one if it is from your sample.");
    expect(said(spectrum([...ethyl, grease[0]]))).toContain("The signal at 3.67 ppm is less than half an H, as of an impurity, and isn\u2019t counted. Tick it if it is from your sample.");
    // ticked, it is there as it was, and the others keep their numbers
    expect(paperText(t, rowsOf(t, tick(t, 3.67)))).toMatch(/4\.30 \(q, J = 7\.1 Hz, 2H\), 3\.67 \(s, 0\.4H\), 1\.37 \(t, J = 7\.1 Hz, 3H\)\.$/);
  });

  it("follow a number that was typed, and the formula", () => {
    const t = spectrum([...ethyl, ...grease]);
    const { from, to } = suggested(t).find((s) => s.from < 1.26 && s.to > 1.26)!;
    const counts = (list: ReturnType<typeof suggested>) => list.filter((s) => !s.skip).length;
    expect(counts(suggested(t))).toBe(4);
    expect(counts(suggested(t, { from, to, n: 3 }))).toBe(6);
    expect(counts(suggested(t, undefined, { formula: "C9H9FO2", H: 9, loose: 0 }))).toBe(4);
    // a list that somebody changed stays as it is, and what is left out by it is said
    const broad = spectrum([...ethyl, { ppm: 1.05, n: 9, width: 0.8 }, { ppm: 5.6, n: 0.3, width: 12 }]);
    const row = listed(broad).find((r) => Math.abs(r.at - 5.6) < 0.05)!;
    expect([row.weak, row.item.skip]).toEqual([true, true]);
    const typed = rowsOf(broad, suggested(broad), { from: row.from, to: row.to, n: 1 });
    expect(doubtsAbout(broad, typed).join(" ")).toMatch(/The weak signal at 5\.[56]\d ppm stands for half an H or more and isn\u2019t counted\. Tick it if it is from your sample\./);
  });

  it("aren't those of a small part of a large molecule", () => {
    const chain = (units: number) => spectrum([chloroform, { ppm: 3.64, n: 4 * units, width: 2 }, { ppm: 3.38, n: 3 }, { ppm: 4.22, n: 2, by: [[2, 4.8]] }]);
    expect(counted(chain(20))).toEqual(["4.22", "3.64", "3.38"]);
    // the ends of a longer one are as small as impurities, until somebody says how many H one of them is
    const long = chain(45);
    expect(said(long)).toContain("2 signals of less than half an H each");
    const { from, to } = suggested(long).find((s) => s.from < 3.38 && s.to > 3.38)!;
    const typed = { from, to, n: 3 };
    const n = rowsOf(long, suggested(long, typed), typed).filter((r) => !r.item.skip).map((r) => r.n);
    [3, 180, 2].forEach((v, i) => expect(Math.abs(n[i] / v - 1)).toBeLessThan(0.05));
  });
});

describe("the line for a paper", () => {
  it("writes ranges of negative shifts with \u201cto\u201d, and one number where both ends are the same", () => {
    const written = (from: number, to: number, nucleus: string) => signalText({ item: { from, to }, from, to, at: (from + to) / 2, kind: "m", n: 3, area: 3, m: { name: "m", J: [], at: 0, width: 1, off: 0 } }, nucleus);
    expect(written(-53.4, -53.3, "19F")).toBe("\u221253.3 to \u221253.4 (m, 3F)");
    expect(written(-56.64, -56.61, "19F")).toBe("\u221256.6 (m, 3F)");
    expect(written(-0.03, 0.12, "1H")).toBe("0.12 to \u22120.03 (m, 3H)");
    expect(written(7.18, 7.36, "1H")).toBe("7.36\u20137.18 (m, 3H)");
  });


  it("keeps what a signal is assigned to when it gets other limits", () => {
    const list = [{ from: 1.2, to: 1.4, note: "CH3", kind: "t" }, { from: 4.2, to: 4.4, note: "OCH2" }, { from: 4.5, to: 4.6 }];
    expect(withPart(list, 1.15, 1.45)[0]).toEqual({ from: 1.15, to: 1.45, note: "CH3", kind: "t" });
    // two signals that become one keep the names of both
    expect(withPart(list, 4.1, 4.7)[1]).toEqual({ from: 4.1, to: 4.7, note: "OCH2" });
    expect(withPart(list, 1, 4.45)[0]).toEqual({ from: 1, to: 4.45, note: "CH3, OCH2" });
    // a part of a signal is a new one
    expect(withPart(list, 1.2, 1.25)).toEqual([{ from: 1.2, to: 1.25 }, { from: 1.25, to: 1.4, note: "CH3", kind: "t" }, list[1], list[2]]);
  });

  it("says from which part the numbers follow when the signal with the typed one got other limits", () => {
    const t = spectrum([chloroform, { ppm: 7.9, n: 2 }, { ppm: 3.88, n: 3 }]);
    const { from, to } = suggested(t).find((s) => s.from < 3.88 && s.to > 3.88)!;
    const typed = { from, to, n: 6 };
    const rows = rowsOf(t, withPart(suggested(t, typed), from - 0.02, to + 0.02), typed);
    expect(rows.filter((r) => !r.item.skip).map((r) => r.n.toFixed(0))).toEqual(["6", "4"]);
    expect(signalReport(t, rows, rows[1], typed).steps.join(" ")).toMatch(/The part from 3\.\d{3} to 3\.\d{3} ppm was set to 6 H, and all integrals follow from it\./);
  });
});

describe("the scale of a list that somebody changes", () => {
  const anisaldehyde: Group[] = [chloroform, { ppm: 9.88, n: 1 }, { ppm: 7.83, n: 2, by: [[1, 8.7]] }, { ppm: 7, n: 2, by: [[1, 8.7]] }, { ppm: 3.88, n: 3 }];
  const usual = ["9.9 1H", "7.8 2H", "7.0 2H", "3.9 3H"];
  const twice = ["9.9 2H", "7.8 4H", "7.0 4H", "3.9 6H"];
  const numbers = (rows: SignalRow[]) => rows.filter((r) => !r.item.skip && r.at > 3).sort((a, b) => b.at - a.at).map((r) => `${r.at.toFixed(1)} ${r.n.toFixed(0)}H`);
  const guess = (rows: SignalRow[]) => perProton(rows.filter((r) => !r.item.skip).map((r) => r.area));

  it("stays as it was when a signal is marked or ticked", () => {
    const t = spectrum([...anisaldehyde, { ppm: 2.1, n: 0.47, width: 40 }]);
    expect(numbers(listed(t))).toEqual(usual);
    expect(asides(t)).toContain("2.10");
    const ticked = rowsOf(t, suggested(t).map((s) => (s.from < 2.1 && s.to > 2.1 ? { ...s, skip: undefined } : s)));
    expect(ticked.some((r) => !r.item.skip && r.at < 3)).toBe(true);
    // with the new one in the guess, all numbers would be twice as large
    expect(guess(ticked) / guess(listed(t))).toBeCloseTo(0.5, 1);
    expect(numbers(ticked)).toEqual(usual);
    expect(numbers(rowsOf(t, withPart(suggested(t), 1.9, 2.3)))).toEqual(usual);
    // other limits for a signal make it no other signal
    const methoxy = suggested(t).find((s) => s.from < 3.88 && s.to > 3.88)!;
    expect(numbers(rowsOf(t, withPart(suggested(t), methoxy.from - 0.02, methoxy.to + 0.02)))).toEqual(usual);
    // nothing that the program knew of is left
    expect(rowsOf(t, [{ from: 1.8, to: 2.4 }])[0].n).toBeCloseTo(1, 1);
  });

  it("follows the formula of the structure on the figure", () => {
    const t = spectrum([...anisaldehyde, { ppm: 2.17, n: 0.5 }]);
    const own = { formula: "C8H8O2", H: 8, loose: 0 };
    expect(numbers(listed(t))).toEqual(twice);
    const rows = rowsOf(t, suggested(t), undefined, own);
    expect(numbers(rows)).toEqual(usual);
    const without = (...ppm: number[]) => rowsOf(t, suggested(t).map((s) => (ppm.some((v) => s.from < v && s.to > v) ? { ...s, skip: true as const } : s)), undefined, own);
    expect(tally(without(2.17), own)).toBe("Counted: all 8 H of C_{8}H_{8}O_{2}, the structure on the figure.");
    expect(tally(without(2.17, 9.88), own)).toBe("Counted: 7 of the 8 H of C_{8}H_{8}O_{2}, the structure on the figure. A signal can lie under that of the solvent, or be too broad to see.");
    expect(tally(without(2.17), { formula: "C8H9NO", H: 9, loose: 1 })).toBe("Counted: 8 of the 9 H of C_{8}H_{9}NO, the structure on the figure. H on O, N or S gives broad signals, or none in D_{2}O and methanol.");
    expect(tally(without(2.17), { formula: "C6H6", H: 6, loose: 0 })).toBe("Counted: 8 H, and C_{6}H_{6}, the structure on the figure, has 6. A signal can be from an impurity or a solvent, or there is one under it.");
    // a structure of something else changes nothing
    const plain = spectrum(anisaldehyde);
    expect(numbers(rowsOf(plain, suggested(plain), undefined, { formula: "C54H86O3", H: 86, loose: 1 }))).toEqual(usual);
    expect(signalReport(t, rows, rows[0], undefined, own).steps.join(" ")).toContain("Of the scales at which most integrals are near whole numbers, the program chose the one that suits the 8 H of C_{8}H_{8}O_{2}, the structure on the figure, best.");
  });
});

describe("how much is one proton", () => {
  it("follows the formula, also where a signal is hidden or an impurity is counted", () => {
    const molecules = [[2, 1, 2, 2, 3], [1, 2, 2, 3], [2, 2, 2, 3, 3], [2, 2, 1, 2, 1, 3, 6], [2, 2, 3, 12], [1, 1, 1, 1, 3, 3], [2, 2, 9, 6]];
    for (const all of molecules) {
      const H = all.reduce((sum, n) => sum + n, 0);
      const one = (areas: number[]) => perProton(areas, { least: H, most: H });
      expect(Math.abs(one([...all, 0.4]) - 1)).toBeLessThan(0.1);
      // one of up to 3 H lies under water
      all.forEach((n, i) => n <= 3 && expect(Math.abs(one(all.filter((_, k) => k !== i)) - 1)).toBeLessThan(0.1));
      // the structure of something much larger
      expect(perProton(all, { least: 6 * H, most: 6 * H })).toBe(perProton(all));
    }
  });

  it("is what makes most sense, also where there are few signals", () => {
    const of = (areas: number[]) => areas.map((a) => (a / perProton(areas)).toFixed(1));
    for (const areas of [[9, 2], [9, 1], [6, 6, 1], [12, 1], [9, 2, 2], [3, 9, 1]]) expect(of(areas.map((a) => 37 * a))).toEqual(areas.map((a) => a.toFixed(1)));
  });
});

describe("carbon spectra", () => {
  it("lists lines that point down in a DEPT-135, also where the file doesn't say that it is one", () => {
    const groups = [{ ppm: 128.3, n: 2 }, { ppm: 127.9, n: 2 }, { ppm: 125.6, n: 1 }, { ppm: 60.3, n: -1 }, { ppm: 28.9, n: -1 }, { ppm: 14.3, n: 1 }].map((g) => ({ ...g, width: 2 }));
    for (const both of [true, undefined] as const) {
      const t = spectrum(groups, { ...CARBON, both });
      expect(paperText(t, listed(t))).toContain("128.3, 127.9, 125.6, 60.3 (negative), 28.9 (negative), 14.3");
    }
  });

  it("finds a carbon between the lines of the solvent", () => {
    const t = spectrum([...three(77.16, 32.1, 3), { ppm: 77.75, n: 1, width: 2 }, { ppm: 75.6, n: 1, width: 2 }, { ppm: 55.5, n: 1, width: 2 }], CARBON);
    expect(counted(t)).toEqual(["77.8", "75.6", "55.5"]);
    // also right between two of them, where each keeps a place of its own
    const amid = spectrum([...three(77.16, 32.1, 3), { ppm: 77.32, n: 1, width: 2 }, { ppm: 55.5, n: 1, width: 2 }], CARBON);
    expect(counted(amid)).toEqual(["77.3", "55.5"]);
    const [one, solvent] = [listed(amid).find((r) => Math.abs(r.at - 77.32) < 0.02)!, listed(amid).find((r) => r.item.skip)!];
    expect([one.from > 77.2, one.to < 77.44, solvent.from < 76.8, solvent.to > 77.52, solvent.at.toFixed(1)]).toEqual([true, true, true, true, "77.2"]);
  });

  it("knows the noise of a spectrum whose lines point both ways", () => {
    const t = spectrum([{ ppm: 128.3, n: 2, width: 2 }, { ppm: 60.3, n: -1, width: 2 }], { ...CARBON, both: true });
    const [up, both] = [false, true].map((b) => findPeaks(t, 100.6, 0.01, undefined, b));
    expect(both.noise).toBe(up.noise);
  });

  it("goes by the middle line of a split solvent", () => {
    const lines = [1, 3, 6, 7, 6, 3, 1].map((n, i) => ({ ppm: 38.2 + ((i - 3) * 21) / 100.6, n: n / 2, width: 2 }));
    const t = spectrum([...lines, { ppm: 128, n: 2, width: 2 }, { ppm: 60, n: 1, width: 2 }], { ...CARBON, solvent: "DMSO-d6" });
    expect(misplaced(linesOf(t), "13C", 100.6, "DMSO-d6")!.at).toBeCloseTo(38.2, 1);
  });

  it("finds the phase of a recording that began some points late", () => {
    const groups = [14.1, 22.7, 31.9, 55.2, 60.4, 72.8, 101.3, 114.2, 121.6, 128.4, 131.9, 143.8, 155.6, 170.2].map((ppm) => ({ ppm, n: 1, width: 2 }));
    const t = spectrum(groups, { ...CARBON, noise: 0.002, late: 3 });
    expect(counted(t)).toEqual([...groups].reverse().map((g) => g.ppm.toFixed(1)));
    expect(paperText(t, listed(t))).not.toContain("negative");
  });
});

describe("what isn't in the list", () => {
  it("names lines that point down in a proton spectrum", () => {
    const t = spectrum([chloroform, { ppm: 1.2, n: 3 }, { ppm: 3.7, n: 3 }, { ppm: 4.6, n: -2 }], { both: undefined });
    t.nmr.both = undefined;
    expect(said(t)).toMatch(/A line points down, at 4\.60 ppm, and isn\u2019t in the list/);
  });

  it("names lines at the very end of the spectrum", () => {
    const t = spectrum([chloroform, { ppm: 1.2, n: 3 }, { ppm: 3.7, n: 3 }, { ppm: 12.4, n: 1, width: 3 }]);
    expect(said(t)).toMatch(/line at the very end of the spectrum, at 12\.40 ppm/);
  });

  it("says that a doublet without a partner can be two singlets", () => {
    const lone = spectrum([chloroform, { ppm: 3.88, n: 3 }, { ppm: 3.86, n: 3 }, { ppm: 6.8, n: 3 }]);
    expect(said(lone)).toMatch(/doublet at 3\.87 ppm has a coupling constant that no other signal shows\. It can also be two singlets/);
    const pair = spectrum([chloroform, { ppm: 7.8, n: 2, by: [[1, 8.8]] }, { ppm: 6.9, n: 2, by: [[1, 8.8]] }, { ppm: 3.8, n: 3 }]);
    expect(said(pair)).toBe("");
  });

  it("puts all this first among the cautions of a signal", () => {
    const t = spectrum([chloroform, { ppm: 1.47, n: 9 }, { ppm: 3.62, n: 3 }]);
    const rows = listed(t);
    expect(signalReport(t, rows, rows[1]).cautions[0]).toBe(doubtsAbout(t, rows)[0]);
  });
});
