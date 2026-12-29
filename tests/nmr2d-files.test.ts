import { describe, expect, it } from "vitest";
import { crossPeaks, developPlane, highest, startPlane, usualLevels, type Mode, type Plane, type PlaneFid, type PlaneHow } from "../src/core/plane";
import type { Spectrum } from "../src/core/types";
import { openFile, openFolders } from "../src/readers";
import { nmrFolders } from "../src/readers/nmr";
import { editedBy, sortOf } from "../src/readers/nmr2d";
import { letters, loose } from "./make-nmr";
import { altered, brukerPlane, CARBON, GROUPS, hsqc, jcampPlane, jcampSignals, jeolPlane, MHZ, stopped, varianPlane } from "./make-nmr2d";

const planeFrom = (fid: PlaneFid, about: Partial<Plane> = {}, how: Partial<PlaneHow> = {}): Plane => ({ sort: "HSQC", nuclei: ["1H", "13C"], mhz: [MHZ, CARBON], edited: true, fid, ...about, how: { ...startPlane({}), ...how } });
const peaksIn = (p: Plane) => {
  const { sheet } = developPlane(p);
  return crossPeaks(sheet, p, usualLevels(sheet).least).filter((q) => !q.ripple);
};
/** The three groups, wherever they were recorded: "7.31/128.4 + , ...", by falling shifts. */
const listed = (p: Plane): string => peaksIn(p).sort((a, b) => b.y - a.y).map((q) => `${q.x.toFixed(2)}/${q.y.toFixed(0)}${q.height > 0 ? "+" : "-"}`).join(" ");
const RIGHT = GROUPS.map((g) => `${g.H.toFixed(2)}/${g.C.toFixed(0)}${g.high > 0 ? "+" : "-"}`).join(" ");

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

  it("leaves the rows of a copy that broke off in their places", async () => {
    const opened = async (text: string) => {
      const got = await openFile(letters(text), "ester.dx");
      if (!("traces" in got)) throw new Error("no traces");
      return got.traces[0];
    };
    const { sheet } = developPlane(planeFrom(hsqc({ points: 256, rows: 64 })));
    const text = jcampPlane(sheet);
    const [whole, part] = [await opened(text), await opened(text.slice(0, 0.7 * text.length))];
    const [a, b] = [whole.plane!.made!, part.plane!.made!];
    expect(b.ny).toBeLessThan(a.ny);
    // the highest shifts come first in the file
    expect(b.y[1]).toBeCloseTo(a.y[1], 9);
    expect((b.y[1] - b.y[0]) / (b.ny - 1)).toBeCloseTo((a.y[1] - a.y[0]) / (a.ny - 1), 9);
    expect(b.z).toEqual(a.z.slice((a.ny - b.ny) * a.nx));
    expect(whole.warnings).toEqual([]);
    expect(part.warnings).toEqual([`The file says that it has ${a.ny} rows, and only ${b.ny} could be read. It may have been cut off.`]);
    const signals = jcampSignals(hsqc({ mode: "states", points: 256, rows: 128 }), { scheme: "States", each: false, back: false }).replace(/PAGE= T1= \S+/g, "PAGE= T1=");
    const cut = await opened(signals.slice(0, 0.7 * signals.length));
    expect(cut.plane!.fid!.width[1] / (await opened(signals)).plane!.fid!.width[1]).toBeCloseTo(1, 9);
    expect(cut.warnings.join()).toContain("The file says that it has 128 rows");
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
    await expect(from({ a: { ...brukerPlane(fid, { extra: "##$FnTYPE= 2\n" }) } })).rejects.toThrow("non-uniform sampling (NUS), and the folder has no finished spectrum");
    await expect(from({ a: { ...brukerPlane(fid), acqu3s: letters("##END=\n") } })).rejects.toThrow("more than two dimensions");
    await expect(from({ a: brukerPlane(fid, { pulses: "t1ir" }) })).rejects.toThrow("relaxation times (T1 or T2), which can't be opened yet");
    await expect(openFile(jeolPlane(hsqc({ mode: "states" })).subarray(0, 90000), "cut.jdf")).rejects.toThrow("damaged");
  });
});
