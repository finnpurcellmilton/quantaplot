import { describe, expect, it } from "vitest";
import { canTurn, develop, otherHalf, steady, transformed } from "../src/core/nmr";
import { linesOf, paperText, rowsOf, signalReport, suggested, type NmrTrace } from "../src/core/nmrsignals";
import type { Spectrum } from "../src/core/types";
import { openFile, openFolders } from "../src/readers";
import { squeezed } from "../src/readers/jcampnmr";
import { nmrFolders } from "../src/readers/nmr";
import { bruker, drawn, jeol, letters, loose, recorded, squeeze, varian, type Group } from "./make-nmr";

/*
 * Every file here is made up. They are laid out like real ones of Bruker, Varian and JEOL, on which the reader was tried
 * as well.
 */

const ESTER: Group[] = [
  { ppm: 7.26, n: 0.3 },
  { ppm: 4.12, n: 2, by: [[3, 7.1]] },
  { ppm: 2.05, n: 3 },
  { ppm: 1.26, n: 3, by: [[2, 7.1]] },
];
const WRITTEN = "4.12 (q, J = 7.1 Hz, 2H), 2.05 (s, 3H), 1.26 (t, J = 7.1 Hz, 3H).";
const text = (s: Spectrum) => paperText(s as NmrTrace, rowsOf(s as NmrTrace, suggested(s as NmrTrace)));
const isEster = (s: Spectrum) => {
  expect(s).toMatchObject({ kind: "nmr", xUnit: "ppm", nmr: { nucleus: "1H", solvent: "CDCl3" } });
  expect(s.nmr!.mhz).toBeCloseTo(400, 6);
  expect(text(s)).toBe(`^{1}H NMR (400 MHz, CDCl_{3}) \u03b4 ${WRITTEN}`);
};
const from = async (files: Record<string, Record<string, Uint8Array>>) => {
  const { folders, rest } = nmrFolders(loose(files));
  const got = await openFolders(folders);
  if (!("traces" in got)) throw new Error(`read as ${Object.keys(got)}`);
  return { got, rest, traces: got.traces };
};
const one = async (name: string, b: Uint8Array | string): Promise<Spectrum> => {
  const got = await openFile(typeof b === "string" ? letters(b) : b, name);
  if (!("traces" in got)) throw new Error(`read as ${Object.keys(got)}`);
  expect(got.traces.length).toBe(1);
  return got.traces[0];
};

describe("folders of Bruker spectrometers", () => {
  it("makes the spectrum from the signal, whatever the digital filter did to it", async () => {
    for (const old of [false, true]) {
      const { traces } = await from({ "ethyl acetate/10": bruker(ESTER, { old, little: !old, phase: 50, noise: 0.004 }) });
      expect(traces.length).toBe(1);
      isEster(traces[0]);
      expect(traces[0]).toMatchObject({ name: "ethyl acetate 10", recorded: { instrument: "Bruker [model]", scans: 16, pulses: "zg30", wait: "2 s", temperature: "298 K" } });
    }
  });

  it("shows the spectrum in the folder where there is one, with every point in its place", async () => {
    const [n, width, centre] = [16384, 6000, 5];
    const x = Array.from({ length: n }, (_, i) => centre + width / 400 / 2 - ((n - 1 - i) * width) / 400 / n);
    const spectrum = drawn(ESTER, x);
    const { traces: [s] } = await from({ a: bruker(ESTER, { spectrum, title: "Ethyl acetate, dried" }) });
    expect(s.name).toBe("Ethyl acetate, dried");
    expect(s.nmr!.how.from).toBe("file");
    expect(s.x.length).toBe(n);
    for (const i of [0, 1000, n - 1]) expect(s.x[i]).toBeCloseTo(x[i], 9);
    for (const i of [5000, 8123]) expect(s.y[i]).toBeCloseTo(spectrum[i], 2);
    isEster(s);
    // without its other half, the phase of a finished spectrum can't be turned
    expect(canTurn(s.nmr!)).toBe(false);
    expect(s.nmr!.fid).toBeDefined();
    // the settings say how long the signal was recorded, also where it isn't in the folder
    const { fid, ...others } = bruker(ESTER, { spectrum });
    const { traces: [alone] } = await from({ a: others });
    expect([alone.nmr!.fid, alone.recorded!.wait, alone.recorded!.recording]).toEqual([undefined, "2 s", `${Number((s.nmr!.fid!.re.length / 6000).toPrecision(3))} s`]);
    const passed = (q: Spectrum) => signalReport(q as NmrTrace, rowsOf(q as NmrTrace, suggested(q as NmrTrace)), rowsOf(q as NmrTrace, suggested(q as NmrTrace))[1]).cautions.find((c) => c.startsWith("Only"));
    expect(passed(alone)).toMatch(/^Only 3\.\d s passed from one pulse to the next\./);
    expect(passed(alone)).toBe(passed(s));
    // nothing is said where only the pause is known, as in work saved by older versions
    expect(passed({ ...alone, recorded: { ...alone.recorded!, recording: undefined } })).toBeUndefined();
  });

  it("takes a bend off a finished spectrum without touching its lines", async () => {
    const n = 16384;
    const [re, im] = Object.values(recorded(ESTER, { points: n / 2, noise: 0.004 })).map((half) => Float64Array.from(half));
    const s = transformed({ re, im, width: 6000, centre: 5, delay: 0 }, 0.5, 1);
    const [spectrum, other] = [s.re, s.im].map((half) => Array.from(half));
    const { traces: [t] } = await from({ a: bruker(ESTER, { spectrum: spectrum.map((v, i) => v + 600 * Math.sin((4 * i) / n)), other }) });
    expect(canTurn(t.nmr!)).toBe(true);
    const flat = develop({ ...t.nmr!, how: { ...t.nmr!.how, flat: true } });
    // the ends are bent by the filter of a real spectrometer, and aren't looked at
    const off = Array.from(flat.y).slice(500, -500).reduce((m, v, i) => Math.max(m, Math.abs(v - spectrum[i + 500])), 0);
    expect(off).toBeLessThan(10);
    // a turn to and fro leaves everything in its place
    const turned = develop({ ...t.nmr!, how: { ...t.nmr!.how, phase: { zero: 90, first: 0, pivot: 5 } } });
    expect(Math.max(...Array.from(turned.y, (v, i) => Math.abs(v + other[i])))).toBeLessThan(0.01);
    // files of other makers can have the other sign
    const [y, half] = [s.re, s.im].map(steady);
    expect(otherHalf(y, half)).toBe(half);
    expect(otherHalf(y, half.map((v) => -v))).toEqual(half);
  });

  it("sorts many experiments, and tells those of the same name apart", async () => {
    const small = { points: 2048 };
    const { got, rest } = await from({
      "x/ligand/10": bruker(ESTER, { ...small, title: "Ligand" }),
      "x/ligand/2": bruker(ESTER, { ...small, title: "Ligand" }),
      "x/ligand/11": bruker([{ ppm: 60, n: 1 }], { ...small, nucleus: "13C", mhz: 100.6, width: 24000, centre: 100, title: "Ligand" }),
      "x/other/1": bruker(ESTER, { ...small, title: "PROTON.tu CDCl3 {C:\\Bruker} group 3" }),
      "x/flat/1": { acqus: letters("##$NUC1= <1H>\n"), acqu2s: letters("##END=\n"), ser: new Uint8Array(64) },
      x: { "notes.docx": new Uint8Array(3) },
    });
    expect(got.traces.map((t) => t.name)).toEqual(["Ligand (ligand 2)", "Ligand (ligand 10)", "Ligand", "other 1"]);
    expect(rest.map((f) => f.path)).toEqual(["x/notes.docx"]);
    expect(got.left).toEqual(["flat 1: The settings of this spectrum are missing. Open the whole folder of the experiment, with its files acqus and acqu2s."]);
  });

  it("says what is missing", async () => {
    const files = bruker(ESTER, { points: 2048 });
    await expect(from({ a: { fid: files.fid } })).rejects.toThrow("Open the whole folder of the experiment");
    await expect(from({ a: { acqus: files.acqus } })).rejects.toThrow("no signal (fid) and no spectrum (1r)");
    await expect(openFile(files.fid, "fid")).rejects.toThrow("Drop the whole folder here");
    await expect(openFile(new Uint8Array(40), "ester.mnova")).rejects.toThrow("save the spectrum as JCAMP-DX");
  });
});

describe("other spectrometers", () => {
  it("opens folders of Varian and Agilent spectrometers", async () => {
    for (const float of [true, false]) {
      const { traces: [s] } = await from({ "ester.fid": varian(ESTER, { float, phase: -70, noise: 0.004 }) });
      isEster(s);
      expect(s.recorded).toMatchObject({ instrument: "Varian [model]", scans: 32, wait: "3 s", pulses: "s2pul", temperature: "298 K" });
      expect(s.warnings).toEqual([]);
    }
    const { traces: [s] } = await from({ "ester.fid": varian(ESTER, { reference: false }) });
    expect(s.warnings[0]).toContain("where 0 ppm is");
  });

  it("opens files of JEOL spectrometers", async () => {
    for (const [float, little] of [[false, true], [true, false]]) {
      const s = await one("ester-1.jdf", jeol(ESTER, { float, little, phase: 30, noise: 0.004, points: 8192 }));
      isEster(s);
      expect(s).toMatchObject({ name: "made up", recorded: { instrument: "JEOL [model]", scans: 8, wait: "4 s", pulses: "proton" } });
      expect(s.nmr!.fid!.delay).toBeCloseTo(8.625, 9);
    }
    await expect(openFile(jeol(ESTER).subarray(0, 9000), "cut.jdf")).rejects.toThrow("damaged");
  });
});

describe("NMR spectra in text files", () => {
  const [n, mhz] = [8192, 400];
  const [first, last] = [10, -1];
  const down = Array.from({ length: n }, (_, i) => first + ((last - first) * i) / (n - 1));
  const heights = drawn(ESTER, down).map((v) => Math.round(v * 5000));
  const head = (type: string) => `##TITLE= ester\r\n##JCAMP-DX= 5.00 $$ made up\r\n##DATA TYPE= ${type}\r\n##ORIGIN= Bruker\r\n##.OBSERVE FREQUENCY= ${mhz}\r\n##.OBSERVE NUCLEUS= ^1H\r\n##.SOLVENT NAME= CDCL3\r\n`;

  it("undoes the squeezing of JCAMP-DX", () => {
    // from the description of the format: the same numbers in three ways
    const values = [2, 4, 4, 5, 5, 7, 5, 4, 4, 5, 6, 7, 7, 7, 8, 8, 8, 7, -5, -300, 0, 0, 0];
    expect(squeezed("0+2+4+4+5+5+7+5+4+4+5+6+7\n12 7 7 8 8 8 7 -5 -300 0 0 0")).toEqual(values);
    expect(squeezed("0BDDEEGEDDEFG\n12GGHHHGec00@@@")).toEqual(values);
    expect(squeezed(squeeze(values, 7))).toEqual(values);
    expect(squeezed("0A1U\n4B")).toEqual([11, 11, 11, 2]);
    // a letter E stands for a digit here, and only with a sign for a power of ten
    expect(squeezed("120E5F6")).toEqual([55, 66]);
    expect(squeezed("0 1.5E+02 -2E-01")).toEqual([150, -0.2]);
    expect(squeezed(squeeze(heights))).toEqual(heights);
  });

  it("opens spectra in JCAMP-DX files, in Hz or in ppm", async () => {
    const table = `##YFACTOR= 0.001\r\n##NPOINTS= ${n}\r\n##XYDATA= (X++(Y..Y))\r\n${squeeze(heights)}\r\n##END=\r\n`;
    for (const [unit, k] of [["HZ", mhz], ["PPM", 1]] as const) {
      const s = await one("ester.jdx", `${head("NMR SPECTRUM")}##XUNITS= ${unit}\r\n##YUNITS= ARBITRARY UNITS\r\n##FIRSTX= ${first * k}\r\n##LASTX= ${last * k}\r\n${table}`);
      isEster(s);
      expect(s.name).toBe("ester");
      expect(s.x[0]).toBeCloseTo(-1, 9);
      expect(s.y[n - 1]).toBeCloseTo(heights[0] / 1000, 9);
      expect(s.recorded!.instrument).toBe("Bruker [model]");
    }
    // counted from one end instead of from 0 ppm, with a note of where a point belongs
    const s = await one("ester.dx", `${head("NMR SPECTRUM")}##.SHIFT REFERENCE= INTERNAL, CDCL3, 1, ${first}\r\n##XUNITS= HZ\r\n##FIRSTX= ${(first - last) * mhz}\r\n##LASTX= 0\r\n${table}`);
    isEster(s);
  });

  it("opens the signal in a JCAMP-DX file", async () => {
    const { re, im } = recorded(ESTER, { points: 8192, centre: 5, noise: 0.004 });
    const whole = (v: number[]) => squeeze(v.map((q) => Math.round(q * 1e4)));
    const file = `${head("NMR FID")}##$SFO1= ${mhz + (5 * mhz) / 1e6}\r\n##$SF= ${mhz}\r\n##NTUPLES= NMR FID\r\n##VAR_NAME= TIME, FID/REAL, FID/IMAG, PAGE NUMBER\r\n##SYMBOL= X, R, I, N\r\n##UNITS= SECONDS, ARBITRARY UNITS, ARBITRARY UNITS,\r\n##FACTOR= 1, 0.0001, 0.0001, 1\r\n##FIRST= 0, 0, 0, 1\r\n##LAST= ${8191 / 6000}, 0, 0, 2\r\n##PAGE= N=1\r\n##DATA TABLE= (X++(R..R)), XYDATA\r\n${whole(re)}\r\n##PAGE= N=2\r\n##DATA TABLE= (X++(I..I)), XYDATA\r\n${whole(im)}\r\n##END NTUPLES= NMR FID\r\n##END=\r\n`;
    const s = await one("fid.jdx", file);
    isEster(s);
    expect(s.nmr!.fid!.width).toBeCloseTo(6000, 6);
    // of a copy that broke off, what both channels have is as good as before
    const cut = await one("fid.jdx", file.slice(0, -6000));
    expect(cut.nmr!.fid!.re.length).toBeLessThan(8192);
    expect(cut.nmr!.fid!.width).toBeCloseTo(6000, 6);
    expect(cut.warnings[0]).toContain("The file says that it has 8192 readings");
    const made = await one("ester.jdx", file.replace("NMR FID", "NMR SPECTRUM").replace("SECONDS", "PPM").slice(0, -6000));
    expect(made.x).toHaveLength(8192);
    expect(made.warnings).toEqual([expect.stringContaining("its phase can\u2019t be turned")]);
    await expect(one("fid.jdx", file.slice(0, file.indexOf("(I..I)")))).rejects.toThrow("ends too early, and one channel of its signal is missing. Look for another copy");
  });

  it("leaves the readings of a copy that broke off in their places", async () => {
    const table = (v: number[]) => `##YFACTOR= 0.001\r\n##NPOINTS= ${n}\r\n##XYDATA= (X++(Y..Y))\r\n${squeeze(v)}\r\n`;
    const axes: [string, number[]][] = [
      [`##XUNITS= PPM\r\n##FIRSTX= ${first}\r\n##LASTX= ${last}\r\n`, heights],
      [`##XUNITS= HZ\r\n##FIRSTX= ${last * mhz}\r\n##LASTX= ${first * mhz}\r\n`, heights.slice().reverse()],
      [`##.SHIFT REFERENCE= INTERNAL, CDCL3, ${n}, ${last}\r\n##XUNITS= HZ\r\n##FIRSTX= ${(first - last) * mhz}\r\n##LASTX= 0\r\n`, heights],
      [`##$OFFSET= ${first}\r\n##$SWP= ${(first - last) * mhz}\r\n##XUNITS= HZ\r\n##FIRSTX= 0\r\n##LASTX= ${(first - last) * mhz}\r\n`, heights.slice().reverse()],
    ];
    for (const [axis, v] of axes) {
      const file = `${head("NMR SPECTRUM")}${axis}${table(v)}`;
      const whole = await one("ester.jdx", `${file}##END=\r\n`);
      isEster(whole);
      expect(whole.warnings).toEqual([]);
      const part = await one("ester.jdx", file.slice(0, 0.7 * file.length));
      const m = part.x.length;
      expect(m).toBeGreaterThan(n / 4);
      expect(m).toBeLessThan(n);
      const from = v === heights ? n - m : 0;
      for (const i of [0, 1, m >> 1, m - 1]) {
        expect(part.x[i]).toBeCloseTo(whole.x[from + i], 9);
        expect(part.y[i]).toBe(whole.y[from + i]);
      }
      expect(part.warnings).toEqual([`The file says that it has ${n} readings, and only ${m} could be read. It may have been cut off.`]);
      // where nothing says how many there were, their places aren't known
      await expect(one("ester.jdx", file.slice(0, 0.7 * file.length).replace(/##NPOINTS[^\n]*\n/, ""))).rejects.toThrow("doesn\u2019t say how many readings it had, so their places aren\u2019t known. Look for another copy");
    }
  });

  it("opens what TopSpin writes as text, and guesses the nucleus", async () => {
    const s = await one("ester.txt", `# File created = today\n#\n# LEFT = ${first} ppm. RIGHT = ${last} ppm.\n#\n# SIZE = ${n} ( = number of points)\n#\n${heights.join("\n")}\n`);
    expect(s.nmr).toMatchObject({ nucleus: "1H", mhz: 400, guessed: true });
    expect(linesOf(s as NmrTrace).peaks.map((q) => q.at.toFixed(2))).toEqual(["1.24", "1.26", "1.28", "2.05", "4.09", "4.11", "4.13", "4.15", "7.26"]);
  });

  it("takes two columns with a heading in ppm for an NMR spectrum", async () => {
    const s = await one("ester.csv", `ppm,Intensity\n${down.map((x, i) => `${x.toFixed(5)},${heights[i]}`).join("\n")}`);
    expect(s).toMatchObject({ kind: "nmr", xUnit: "ppm", nmr: { nucleus: "1H", guessed: true } });
  });
});
