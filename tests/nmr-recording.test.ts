import { describe, expect, it } from "vitest";
import { develop, startWith, steady, type Nmr } from "../src/core/nmr";
import { unsplit, type Multiplet } from "../src/core/multiplet";
import { doubtsAbout, paperText, rowsOf, signalReport, suggested, type NmrTrace } from "../src/core/nmrsignals";
import { recorded, type Group } from "./make-nmr";

/* What a bad recording does to a spectrum: shims that are off, and a window that is too narrow. */

function spectrum(groups: Group[], o: { nucleus?: string; centre?: number; width?: number; solvent?: string; pulses?: string } = {}): NmrTrace {
  const { nucleus = "1H", solvent = "CDCl3", pulses } = o;
  const at = nucleus === "1H" ? { mhz: 400, width: 8000, centre: 6 } : { mhz: 100.6, width: 240 * 100.6, centre: o.centre ?? 100 };
  const { re, im } = recorded(groups, { points: nucleus === "1H" ? 16384 : 32768, noise: 0.01, phase: 30, ...at });
  const fid = { re: steady(Float64Array.from(re)), im: steady(Float64Array.from(im)), width: at.width, centre: at.centre, delay: 0 };
  const nmr: Nmr = { nucleus, mhz: at.mhz, solvent, fid, how: startWith({ nucleus, fid }) };
  return { name: "made up", ...develop(nmr), nmr, ...(pulses && { recorded: { pulses } }) };
}
const rows = (t: NmrTrace) => rowsOf(t, suggested(t));
const text = (t: NmrTrace) => paperText(t, rows(t));
const said = (t: NmrTrace) => doubtsAbout(t, rows(t)).join(" ");
/** Every line twice, as by a magnet whose shims are off by so many Hz. */
const twice = (groups: Group[], hz: number, mhz = 400): Group[] => groups.flatMap((g) => [{ ...g, n: 0.55 * g.n }, { ...g, n: 0.45 * g.n, ppm: g.ppm + hz / mhz }]);

describe("a magnet whose shims are off", () => {
  const sample: Group[] = [{ ppm: 7.86, n: 2, by: [[1, 8.5]] }, { ppm: 6.63, n: 2, by: [[1, 8.5]] }, { ppm: 4.31, n: 2, by: [[3, 7.1]] }, { ppm: 3.75, n: 3 }, { ppm: 1.36, n: 3, by: [[2, 7.1]] }].map((g) => ({ ...g, width: 0.8 }) as Group);
  const others: Group[] = [{ ppm: 7.26, n: 0.6, width: 0.8 }, { ppm: 0, n: 1, width: 0.8 }];
  const clean = "^{1}H NMR (400 MHz, CDCl_{3}) \u03b4 7.86 (d, J = 8.5 Hz, 2H), 6.63 (d, J = 8.5 Hz, 2H), 4.31 (q, J = 7.1 Hz, 2H), 3.75 (s, 3H), 1.36 (t, J = 7.1 Hz, 3H).";

  it("splits every line, which is no coupling, and CHCl3 and TMS stay out of the list", () => {
    expect(text(spectrum([...sample, ...others]))).toBe(clean);
    const t = spectrum(twice([...sample, ...others], 2.5));
    expect(text(t)).toBe(clean);
    expect(rows(t).filter((r) => r.item.skip).map((r) => r.known!.name)).toEqual(["TMS", "CHCl_{3}"]);
    expect(doubtsAbout(t, rows(t))[0]).toBe("Every line is split by the same 2.5 Hz, that of CHCl_{3} too. This comes from the magnet (the shims are off) and not from your sample, so the list leaves this splitting out. Shim again and record the spectrum once more if you can.");
    const report = signalReport(t, rows(t), rows(t).find((r) => r.kind === "q")!);
    expect(report.steps.join(" ")).toMatch(/multiplet \u201cq\u201d with J = 7\.1 Hz and lines \d\.\d Hz wide, each split by another 2\.5 Hz, was fitted/);
    // a pattern that somebody typed stays
    const typed = rowsOf(t, suggested(t).map((s) => (s.from < 4.31 && s.to > 4.31 ? { ...s, kind: "qd" } : s)));
    expect(paperText(t, typed)).toContain("4.31 (qd, J = 7.1, 2.5 Hz, 2H)");
  });

  it("isn't blamed for couplings of the sample", () => {
    // three protons of a ring with the same small coupling, one of them at the place of CHCl3
    const ring: Group[] = [{ ppm: 7.26, n: 1, by: [[1, 2.4]] }, { ppm: 7.05, n: 1, by: [[1, 2.4]] }, { ppm: 6.4, n: 1, by: [[1, 2.4], [1, 2.4]] }];
    for (const more of [[], [{ ppm: 7.262, n: 0.2 }], [{ ppm: 3.8, n: 3 }]]) {
      const t = spectrum([...ring, ...more]);
      expect(said(t)).not.toContain("Every line is split");
      expect(text(t)).toContain("7.05 (d, J = 2.4 Hz, 1H), 6.40 (t, J = 2.4 Hz, 1H)");
    }
  });

  it("makes no second carbon of one", () => {
    const carbons: Group[] = [...[-1, 0, 1].map((k) => ({ ppm: 77.16 + (k * 32) / 100.6, n: 2, width: 1 })), ...[166.7, 131.6, 113.8, 60.3, 14.4].map((ppm) => ({ ppm, n: 1, width: 1 }))];
    const t = spectrum(twice(carbons, 2.5, 100.6), { nucleus: "13C" });
    expect(text(t)).toBe("^{13}C{^{1}H} NMR (101 MHz, CDCl_{3}) \u03b4 166.7, 131.6, 113.8, 60.3, 14.4.");
    expect(said(t)).toContain("so each pair is listed as one carbon");
  });

  it("is taken out of a pattern once", () => {
    const m = (name: string, J: number[]): Multiplet => ({ name, J, at: 0, width: 1, off: 0 });
    for (const [name, J, left, rest] of [["dd", [8.5, 2.5], "d", [8.5]], ["qd", [7.1, 2.4], "q", [7.1]], ["d", [2.6], "s", []], ["dt", [8.5, 2.5], "dd", [8.5, 2.5]], ["ddd", [8.5, 2.5, 1.2], "dd", [8.5, 1.2]], ["d", [8.5], "d", [8.5]], ["m", [], "m", []]] as [string, number[], string, number[]][]) expect(unsplit(m(name, J), 2.5)).toMatchObject({ name: left, J: rest });
  });
});

describe("a carbon spectrum", () => {
  const ketone: Group[] = [[219.3, 0.25], [57.7, 0.5], [46.8, 0.5], [29.9, 1], [19.8, 1], [76.84, 2], [77.16, 2], [77.48, 2]].map(([ppm, n]) => ({ ppm, n, width: 1 }));

  it("lists a C=O at the very end of the window, and says so", () => {
    const t = spectrum(ketone, { nucleus: "13C" });
    expect(text(t)).toContain("\u03b4 219.3, 57.7, 46.8, 29.9, 19.8.");
    expect(said(t)).toContain("The line at 219.3 ppm is in the list, but at the very end of the spectrum. Record it once more with a wider window to be sure.");
  });

  it("doesn't list one that comes in at the other end, but says where it can be from", () => {
    const t = spectrum(ketone, { nucleus: "13C", centre: 98.9 });
    expect(text(t)).toContain("\u03b4 57.7, 46.8, 29.9, 19.8.");
    expect(said(t)).toContain("There is a line at the very end of the spectrum, at \u221220.7 ppm, which isn\u2019t in the list. The filter of the spectrometer changes heights there. A line at 219.3 ppm would appear there, too.");
  });

  it("is called decoupled unless the pulse program says that it isn't", () => {
    const t = spectrum(ketone.slice(1, 3), { nucleus: "13C" });
    const start = (nucleus: string, pulses?: string) => paperText({ ...t, nmr: { ...t.nmr, nucleus }, ...(pulses && { recorded: { pulses } }) }, []).split(" ")[0];
    for (const pulses of [undefined, "zgpg30", "zgig30", "zgdc", "dept135", "s2pul", "carbon.jxp"]) expect(start("13C", pulses), pulses).toBe("^{13}C{^{1}H}");
    for (const pulses of ["zg", "zg30", "zggd30", "deptnd", "ZG30"]) expect(start("13C", pulses), pulses).toBe("^{13}C");
    expect(start("31P", "zgpg30")).toBe("^{31}P{^{1}H}");
    expect(start("31P", "zg30")).toBe("^{31}P");
    expect(start("1H", "zg30")).toBe("^{1}H");
  });
});
