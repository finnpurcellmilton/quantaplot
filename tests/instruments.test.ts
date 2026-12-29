import { describe, expect, it } from "vitest";
import type { Spectrum } from "../src/core/types";
import { openFile } from "../src/readers";
import type { Collection } from "../src/readers/sets";
import { engine } from "./engine";
import { gauss } from "./make";
import { cary, eclipse, igor, pepe, type CarySpectrum, type Lamp } from "./make-spectra";

/* Files with made-up readings, laid out as older PerkinElmer, SPEX and Cary instruments write them. */

const enc = (s: string) => new TextEncoder().encode(s);
const open = async (bytes: Uint8Array, name: string) => ((await openFile(bytes, name, engine)) as { traces: Spectrum[] }).traces;

/** `PEDS` as text: the mark, one setting to a line, the grid, the readings. */
function peds(what: "UV" | "FL", settings: string[], units: [string, string], rows: [number, number][]): Uint8Array {
  const grid = ["#HDR", "-1", "-1", "#GR", ...units, "0.00001", "0.0", rows[0][0].toFixed(6), Math.abs(rows[1][0] - rows[0][0]).toFixed(6), String(rows.length), "8", ...[Math.max, Math.min].map((f) => f(...rows.map((r) => r[1])).toFixed(6))];
  return enc([`PE ${what}                   SPECTRUM    ASCII       PEDS        1.60        `, "  -1", ...settings, ...grid, "#DATA", ...rows.map(([x, y]) => `${x.toFixed(6)}\t${y.toFixed(6)}`), ""].join("\r\n"));
}
const lamp = (from: string, to: string, more: string[]) => ["made up.SP", "20/01/02", from, "20/01/02", to, "someone", "", "700.000000", "1", ...Array<string>(9).fill(""), ...more];
const across = (from: number, to: number, step: number, at: number): [number, number][] => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => [from + i * step, 100 * gauss(from + i * step, at, 40)]);

describe("PerkinElmer spectra as text", () => {
  it("open when they were scanned from long to short wavelengths", async () => {
    const rows = across(800, 300, -1, 520);
    const [t, ...rest] = await open(peds("UV", ["made up.SP"], ["NM", "A"], rows), "dye.sp");
    expect(rest).toEqual([]);
    expect(t).toMatchObject({ name: "dye", kind: "absorption", xUnit: "nm", recorded: { instrument: "PerkinElmer [model]" } });
    expect([t.x.length, t.x[0], t.x[500]]).toEqual([501, 300, 800]);
    expect(t.y[220]).toBeCloseTo(100, 3);
    expect((await open(peds("UV", [], ["NM", "%T"], rows), "film.sp"))[0].kind).toBe("transmittance");
  });

  it("give the excitation, the slits and the speed of a fluorescence spectrum", async () => {
    // 200 nm in 60 s
    const settings = lamp("23:59:30.00", "00:00:30.00", ["LS55", "405.00", "3.00", "3.00", "SCAN", "1", "20", "50", "200", "0"]);
    const [t] = await open(peds("FL", settings, ["NM", ""], across(450, 650, 0.5, 540)), "dots.sp");
    expect(t).toMatchObject({ kind: "emission", fixed: 405, recorded: { instrument: "PerkinElmer LS55", slits: "3 nm", scan: "200 nm/min" } });
    const other = lamp("10:00:00.00", "10:09:00.00", ["LS55", "600.00", "5.00", "2.50", "SCAN", "1", "20", "50", "200", "0"]);
    const [u] = await open(peds("FL", other, ["NM", ""], across(350, 550, 0.5, 500)), "dots.sp");
    expect(u).toMatchObject({ kind: "excitation", fixed: 600, recorded: { slits: "5 nm for excitation and 2.5 nm for emission" } });
    expect(u.recorded).not.toHaveProperty("scan");
  });
});

const steps = (from: number, to: number, by = 1): number[] => Array.from({ length: Math.round((to - from) / by) + 1 }, (_, i) => from + i * by);
const band = (x: number[], at: number): number[] => x.map((v) => 100 * gauss(v, at, 40));

describe("binary PerkinElmer spectra", () => {
  const scan = (from: number, to: number, at: number, lamps: Lamp[], units: [string, string] = ["nm", ""]) => open(pepe(steps(from, to, 0.5), band(steps(from, to, 0.5), at), units, lamps), "dots.sp");
  const lamp = (fixed: number, slits: [number, number] = [5, 5]): Lamp => ({ model: "LS55", fixed, slits });

  it("from an LS 55 give the excitation and the slits, and so what was scanned", async () => {
    const [t, ...rest] = await scan(500, 650, 560, [lamp(400)]);
    expect(rest).toEqual([]);
    expect(t).toMatchObject({ name: "dots", kind: "emission", xUnit: "nm", fixed: 400, recorded: { instrument: "PerkinElmer LS55", slits: "5 nm" }, warnings: [] });
    expect([t.x.length, t.x[0], t.x[300], t.y[120]]).toEqual([301, 500, 650, 100]);
    expect((await scan(350, 550, 500, [lamp(600, [5, 2.5])]))[0]).toMatchObject({ kind: "excitation", fixed: 600, recorded: { slits: "5 nm for excitation and 2.5 nm for emission" }, warnings: [] });
    // from the very wavelength of excitation on
    expect((await scan(400, 650, 560, [lamp(400)]))[0]).toMatchObject({ kind: "emission", warnings: [] });
  });

  it("say so when they were scanned across the wavelength that stood still", async () => {
    const [t] = await scan(390, 650, 560, [lamp(400)]);
    expect(t).toMatchObject({ kind: "emission", fixed: 400 });
    expect(t.warnings).toEqual(["The file gives one fixed wavelength, 400 nm, and it lies inside the scan. This was taken for emission, because most of the scan lies above it. If it is excitation, choose that in the list."]);
    const [u] = await scan(250, 560, 500, [lamp(540)]);
    expect(u).toMatchObject({ kind: "excitation", fixed: 540 });
    expect(u.warnings[0]).toContain("This was taken for excitation, because most of the scan lies below it. If it is emission,");
  });

  it("stay as they are if they come from another instrument, or if the settings don't agree", async () => {
    expect((await scan(300, 800, 560, [], ["nm", "A"]))[0]).toMatchObject({ kind: "absorption", xUnit: "nm" });
    for (const lamps of [[], [{ ...lamp(400), model: "Lambda 35" }], [{ ...lamp(400), unset: true as const }], [lamp(400), lamp(420)]]) {
      const [t] = await scan(500, 650, 560, lamps);
      expect(t.kind).toBe("other");
      expect(t).not.toHaveProperty("fixed");
    }
    // a time drive, with both wavelengths fixed
    expect((await scan(0, 60, 30, [lamp(400)], ["min", ""]))[0]).toMatchObject({ kind: "other", xUnit: "other" });
  });
});

describe("spectra from a Cary Eclipse", () => {
  const spectrum = (name: string, scanned: string, from: number, to: number, at: number, light: [string, string][], more?: string[]): CarySpectrum => ({ name, x: steps(from, to), y: band(steps(from, to), at), said: eclipse(scanned, from, to, light), more });
  const emission = (name: string, ex: number, more?: string[]) => spectrum(name, "Emission", 410, 650, 520, [["Ex. Wavelength (nm)", ex.toFixed(2)]], more);
  const excitation = (name: string, em: number) => spectrum(name, "Excitation", 250, 510, 480, [["Em. Wavelength (nm)", em.toFixed(2)]]);

  it("have their kind, their unit and their settings, as in the CSV export", async () => {
    const [t, ...rest] = await open(cary([emission("dye", 400)]), "run 1.FDSW");
    expect(rest).toEqual([]);
    const recorded = { instrument: "Cary Eclipse", slits: "5 nm for excitation and 10 nm for emission", scan: "120 nm/min", interval: "1 nm", averaging: "0.5 s" };
    expect(t).toMatchObject({ name: "run 1", kind: "emission", xUnit: "nm", fixed: 400, recorded });
    expect([t.x.length, t.x[0], t.x[240], t.y[110]]).toEqual([241, 410, 650, 100]);
    const rows = steps(410, 650).map((x) => `${x},${(100 * gauss(x, 520, 40)).toFixed(6)},`);
    const csv = ["dye,", "Wavelength (nm),Intensity (a.u.),", ...rows, "", "dye", ...eclipse("Emission", 410, 650, [["Ex. Wavelength (nm)", "400.00"]]).map(([k, v]) => k.padEnd(34) + v), ""].join("\r\n");
    expect((await open(enc(csv), "run 1.csv"))[0]).toMatchObject({ kind: "emission", xUnit: "nm", recorded });
  });

  it("each have their own, also under one name", async () => {
    const list = await open(cary([emission("dye", 400), excitation("dye", 520), emission("dye", 380), { ...emission("base", 380), baseline: true }]), "a.FBSW");
    // OpenReadout puts those over the same wavelengths together
    expect(list.map((t) => [t.name, t.kind, t.xUnit, t.fixed, t.x[0], t.hidden])).toEqual([
      ["dye", "emission", "nm", 400, 410, false],
      ["dye", "emission", "nm", 380, 410, false],
      ["dye", "excitation", "nm", 520, 250, false],
      ["a (baseline)", "emission", "nm", 380, 410, true],
    ]);
  });

  it("give the excitation of each spectrum of a 3D scan, and not the one with which it began", async () => {
    const at = [250, 270, 290, 310, 330];
    const list = await open(cary(at.map((v) => emission(`dye_EX_${v.toFixed(2)}`, 250, ["3-D Mode                          ON", "Method Log     :", `[Excitation (nm)] , ${v.toFixed(4)}`, ""]))), "eem.FDSW");
    expect(list.map((t) => [t.kind, t.fixed, t.scan])).toEqual(at.map((v) => ["emission", v, "dye"]));
    // where the file has only the first one
    const [t] = await open(cary([emission("dye", 250, ["3-D Mode                          ON", ""])]), "eem.FDSW");
    expect(t.kind).toBe("emission");
    expect(t).not.toHaveProperty("fixed");
  });

  it("are neither emission nor excitation where both wavelengths move", async () => {
    const [t] = await open(cary([spectrum("dye", "Synchronous", 250, 450, 350, [["Delta wavelength (nm)", "50.00"]])]), "dye.FDSW");
    expect(t).toMatchObject({ kind: "other", xUnit: "nm", yTitle: "Intensity (both wavelengths scanned together)" });
    expect(t).not.toHaveProperty("fixed");
  });

  it("change nothing for the other instruments of this range", async () => {
    const uv = (yMode: string): CarySpectrum => ({ name: "dots", x: steps(300, 700).reverse(), y: band(steps(300, 700).reverse(), 520), said: [["Instrument", "Cary 60"], ["X Mode", "Nanometers"], ["Y Mode", yMode], ["UV-Vis Scan Rate (nm/min)", "600.000"]] });
    const recorded = { instrument: "Agilent Cary 60", scan: "600 nm/min" };
    expect((await open(cary([uv("Abs")]), "dots.DSW"))[0]).toMatchObject({ kind: "absorption", xUnit: "nm", recorded });
    expect((await open(cary([uv("%T")]), "dots.DSW"))[0]).toMatchObject({ kind: "transmittance", xUnit: "nm", yUnit: "%", recorded });
  });
});

it("says what a Cary file without a spectrum is", async () => {
  const said = (name: string) => open(cary([], "TMethodStore"), name).catch((e: Error) => e.message);
  expect(await said("Scan.MSW")).toBe("This Cary file holds only a method or a graph, and no spectrum. Open the file of the spectrum itself. It ends in .dsw or .bsw, or in .fdsw or .fbsw from an Eclipse.");
  expect(await said("dots.FGSW")).toBe(await said("Scan.MSW"));
  expect(await said("run.DKN")).toBe("No spectrum was found in this Cary file. In the program of the instrument, save the data as CSV and open that.");
});

it("doesn't call a file broken that holds something else than curves", async () => {
  // a picture of 4 by 4 dots, as scanners in hospitals write them
  const v = new DataView(new ArrayBuffer(352 + 2 * 16));
  [2, 4, 4, 1, 1, 1, 1, 1].forEach((n, i) => v.setInt16(40 + 2 * i, n, true));
  [v.setInt32(0, 348, true), v.setInt16(70, 4, true), v.setInt16(72, 16, true), v.setFloat32(108, 352, true)];
  const b = new Uint8Array(v.buffer);
  b.set(enc("n+1"), 344);
  await expect(open(b, "scan.nii")).rejects.toThrow(/^This kind of file \(NIfTI.*\) can't be plotted here\. If it holds a measurement, export that as text or CSV/);
  await expect(open(igor([{ name: "K0", y: [1] }]), "a.pxp")).rejects.toThrow(/^No curve was found in this file/);
});

/** A `.SPC` file without units: the header, the readings, and what DataMax writes behind them. */
function spc(first: number, last: number, y: number[], settings: string): Uint8Array {
  const b = new Uint8Array(544 + 4 * y.length);
  const v = new DataView(b.buffer);
  [v.setUint8(1, 0x4b), v.setUint8(3, 0x80), v.setUint32(4, y.length, true), v.setFloat64(8, first, true), v.setFloat64(16, last, true), v.setUint32(24, 1, true)];
  b.set(enc("dye\\m520.exp"), 31);
  v.setUint8(512 + 1, 0x80);
  y.forEach((q, i) => v.setFloat32(544 + 4 * i, q, true));
  return Uint8Array.from([...b, ...enc(settings)]);
}
const datamax = (type: number, start: number, end: number, parked: number) =>
  ["", "[Scan Param]", `Type=${type}`, "Comment=left over from another sample", `Start=${start}.0000`, `End=${end}.0000`, "Increment=1.0000", "Integration Time=0.2000", `Position1=${parked}.0000`, "Signals=2", "Signal0=S/R", "SignalUnits0=(cps)", "Signal1=S", "SignalUnits1=(cps)", ...[1, 2, 3, 4].map((i) => `slit${i}=4.0000`), "slit_units=33", "time_units=6", "[MONO1]", "SLIT2=9.9", ""].join("\r\n");

describe("spectra from DataMax", () => {
  const y = Array.from({ length: 201 }, (_, i) => 1000 * gauss(500 + i, 560, 30));

  it("have their settings behind the readings", async () => {
    const [t] = await open(spc(500, 700, y, datamax(0, 500, 700, 450)), "DYE450A.SPC");
    expect(t).toMatchObject({ kind: "emission", xUnit: "nm", fixed: 450, name: "DYE450A (S/R)", yUnit: "S/R", recorded: { instrument: "HORIBA Jobin Yvon [model]", slits: "4 nm", interval: "1 nm", averaging: "0.2 s" } });
    expect([t.x[0], t.x[200], Math.max(...t.y)]).toEqual([500, 700, 1000]);
    expect(t.xUnitGuessed).toBeUndefined();
    expect((await open(spc(500, 700, y, datamax(0, 500, 700, 450)), "DYE450B.SPC"))[0]).toMatchObject({ name: "DYE450B (S)", yUnit: "cps" });
  });

  it("are told apart by where the other wavelength lies, not by a type left over from the last scan", async () => {
    expect((await open(spc(500, 700, y, datamax(0, 500, 700, 730)), "x.SPC"))[0]).toMatchObject({ kind: "excitation", fixed: 730, name: "x" });
    expect((await open(spc(500, 700, y, datamax(1, 500, 700, 450)), "x.SPC"))[0]).toMatchObject({ kind: "emission", fixed: 450 });
  });

  it("don't take the name of a file for an instrument", async () => {
    const [t] = await open(spc(500, 700, y, ""), "x.SPC");
    expect(t.recorded?.instrument).toBeUndefined();
  });
});

describe("Igor experiments", () => {
  const wave = (name: string, at: number) => ({ name, y: Array.from({ length: 61 }, (_, i) => gauss(400 + 5 * i, at, 40)), first: 400, step: 5, unit: "nm" });

  it("keep the names of their waves", async () => {
    const list = await open(igor([wave("dots_abs", 520), wave("dots_em", 545), { name: "W_coef", y: [1, 0.5, 520] }]), "tuesday.pxp");
    expect(list.map((t) => [t.name, t.xUnit, t.x[0], t.x.at(-1)])).toEqual([["dots_abs", "nm", 400, 700], ["dots_em", "nm", 400, 700], ["W_coef", "other", 0, 2]]);
    expect(list[0]).toMatchObject({ source: "tuesday.pxp", kind: "other" });
    // and one that somebody took a baseline from is a curve like any other
    expect((await open(igor([wave("dots", 520), wave("dots_baseline", 520)]), "a.pxp")).map((t) => [t.name, t.hidden])).toEqual([["dots", false], ["dots_baseline", false]]);
    // a file with one is known by its own name
    expect((await open(igor([wave("wave0", 520)]), "tuesday.pxp"))[0].name).toBe("tuesday");
  });

  it("say that the readings of a wave without a scale are only counted", async () => {
    const { y } = wave("dots", 520);
    const list = await open(igor([{ name: "wavelength", y: y.map((_, i) => 400 + 5 * i) }, { name: "dots", y }, { name: "decay", y, step: 0.5 }]), "a.pxp");
    expect(list.map((t) => [t.name, t.xUnit, t.x[60], t.xTitle, t.xUnitGuessed])).toEqual([["wavelength", "other", 60, "Number of the reading", true], ["dots", "other", 60, "Number of the reading", true], ["decay", "other", 30, undefined, true]]);
  });

  const sets = async (bytes: Uint8Array) => ((await openFile(bytes, "a.pxp", engine)) as { collection: Collection }).collection.sets;
  it("offer their waves by the folders they lie in, where there are many", async () => {
    const [all, ...more] = await sets(igor(Array.from({ length: 12 }, (_, i) => wave(`run${i}`, 500 + 5 * i))));
    expect([more.length, all.offers.length, all.offers[11].name, all.offers[11].points]).toEqual([0, 12, "run11", 61]);
    expect(all.offers[11].read()).toMatchObject({ name: "run11", xUnit: "nm" });
    const some = await sets(igor([wave("dots", 520)], { "day 1": [wave("dots", 530), wave("dye", 600)] }));
    expect(some.map((s) => [s.title, s.offers.map((o) => o.name)])).toEqual([["root", ["dots (root)"]], ["root:day 1", ["dots (day 1)", "dye"]]]);
    // folders within two others can have the same name as well
    const deep = await sets(igor([], { "day 1:abs": [wave("dots", 520)], "day 2:abs": [wave("dots", 530)] }));
    expect(deep.flatMap((s) => s.offers.map((o) => o.name))).toEqual(["dots (day 1:abs)", "dots (day 2:abs)"]);
  });

  it("tell the two halves of a complex wave apart", async () => {
    const list = await open(igor([{ name: "W_FFT", y: [1, 2, 3, 4, 5, 6, 7, 8], unit: "Hz", complex: true }, wave("dots", 520)]), "a.pxp");
    expect(list.map((t) => [t.name, t.y[0], t.y[1]])).toEqual([["W_FFT (real)", 1, 3], ["W_FFT (imaginary)", 2, 4], ["dots", list[2].y[0], list[2].y[1]]]);
  });

  it("say which of their waves aren't opened, such as maps", async () => {
    const map = (name: string) => ({ name, y: [...wave("", 500).y, ...wave("", 540).y], first: 400, step: 5, unit: "nm", columns: 2 });
    const o = await openFile(igor([wave("dots", 520), map("scan_A")], { "day 1": [map("scan_B")] }), "a.pxp", engine);
    expect(o).toMatchObject({ traces: [{ name: "a" }], left: [expect.stringMatching(/more than one dimension, such as maps, aren't opened here: scan_A, scan_B\. In Igor, save them/)] });
    await expect(openFile(igor([map("scan_A")]), "a.pxp", engine)).rejects.toThrow(/such as maps, aren't opened here: scan_A\./);
    expect(await openFile(igor([...Array.from({ length: 9 }, (_, i) => map(`m${i}`)), wave("dots", 520), wave("dye", 600)]), "a.pxp", engine)).toMatchObject({ left: [expect.stringContaining("m0, m1, m2, m3, m4, m5 and 3 more.")] });
    expect(await openFile(igor([wave("dots", 520), wave("dye", 600)]), "a.pxp", engine)).not.toHaveProperty("left");
  });
});

describe("the horizontal axis of other files", () => {
  const y = Array.from({ length: 101 }, (_, i) => 100 * gauss(i, 40, 15));
  /** GRAMS files have a number for the unit, and some have titles of their own. */
  const grams = async (type: number, first: number, last: number, titles = "") => {
    const b = spc(first, last, y, "");
    b[28] = type;
    if (titles) [b[0]] = [0x20, b.set(enc(titles), 218)];
    return (await open(b, "a.spc"))[0];
  };
  const jcamp = async (units: string, first: number, type = "UV/VIS SPECTRUM") =>
    (await open(enc(["##TITLE=made up", "##JCAMP-DX=4.24", `##DATA TYPE=${type}`, `##XUNITS=${units}`, "##YUNITS=COUNTS", `##FIRSTX=${first}`, `##LASTX=${first + 4}`, "##NPOINTS=5", "##FIRSTY=1", "##XFACTOR=1", "##YFACTOR=1", "##XYDATA=(X++(Y..Y))", `${first} 1 2 3 4 5`, "##END=", ""].join("\r\n")), "a.jdx"))[0];

  const said = async (t: Promise<Spectrum>) => [(await t).xUnit, (await t).xTitle, (await t).xUnitGuessed];

  it("is a guess that can be changed, where the file doesn't say what it is", async () => {
    expect(await said(grams(0, 400, 700))).toEqual(["nm", undefined, true]);
    expect(await said(grams(255, 0, 100))).toEqual(["other", undefined, true]);
    expect(await said(jcamp("ARBITRARY UNITS", 10))).toEqual(["other", undefined, true]);
    // the numbers say nothing about the kind
    expect((await grams(0, 400, 700)).kind).toBe("other");
  });

  it("keeps the name of a quantity that isn't one of light", async () => {
    expect(await said(grams(4, 0, 100))).toEqual(["other", "Time (s)", undefined]);
    expect(await said(grams(21, 100, 300))).toEqual(["other", "Temperature (K)", undefined]);
    expect(await said(grams(9, 100, 800))).toEqual(["other", "m/z", undefined]);
    expect(await said(grams(0, -1, 1, "Potential (V)\0Current (A)\0"))).toEqual(["other", "Potential (V)", undefined]);
    expect((await grams(0, -1, 1, "Potential (V)\0Current (A)\0")).yTitle).toBe("Current (A)");
    expect(await said(jcamp("SECONDS", 200))).toEqual(["other", "Time (seconds)", undefined]);
    const x = Array.from({ length: 100 }, (_, i) => i / 10);
    const [t] = await open(cary([{ name: "run", x, y: x.map((v) => Math.exp(-v)), said: [["Instrument", "Cary 60"], ["X Mode", "Time (min)"], ["Y Mode", "Abs"]] }]), "run.DKN");
    expect([t.kind, t.xUnit, t.xTitle, t.xUnitGuessed]).toEqual(["absorption", "other", "Time (min)", undefined]);
  });

  it("can be chosen where the page has a unit for it, but doesn't know the words of the file", async () => {
    expect(await said(jcamp("ELECTRON VOLTS", 2))).toEqual(["other", "Electron volts", true]);
    expect(await said(grams(10, 0, 10))).toEqual(["other", "Chemical shift (ppm)", true]);
  });

  it("has its size right in every unit", async () => {
    const at = (t: Spectrum) => [t.xUnit, t.x[0], t.xUnitGuessed];
    expect(at(await jcamp("KEV", 5))).toEqual(["eV", 5000, undefined]);
    expect(at(await jcamp("MICRONS", 5))).toEqual(["nm", 5000, undefined]);
    expect(at(await jcamp("ANGSTROMS", 5000))).toEqual(["nm", 500, undefined]);
    expect(at(await grams(25, 1, 101))).toEqual(["ns", 1, undefined]);
    expect(at(await grams(24, 1, 101))).toEqual(["ns", 1000, undefined]);
    // lengths, such as the path of an interferogram, are no wavelengths
    expect(await said(grams(27, 1, 2))).toEqual(["other", "Length (cm)", undefined]);
  });

  it("isn't a Raman shift only because the file is from a Raman spectrometer", async () => {
    expect((await jcamp("NANOMETERS", 540, "RAMAN SPECTRUM")).xUnit).toBe("nm");
    expect((await jcamp("1/CM", 540, "RAMAN SPECTRUM")).xUnit).toBe("raman");
    expect(await said(jcamp("ARBITRARY UNITS", 540, "RAMAN SPECTRUM"))).toEqual(["raman", undefined, true]);
    expect((await jcamp("KILOJOULES PER MOLE", 540, "ENERGY")).xUnit).toBe("other");
  });
});

it("says so when a file holds nothing but zeros", async () => {
  await expect(openFile(new Uint8Array(5000), "lost.csv", engine)).rejects.toThrow("nothing but zeros");
  await expect(openFile(new Uint8Array(5000), "lost.sp", engine)).rejects.toThrow("Look for another copy");
});
