import { describe, expect, it } from "vitest";
import { toCsv } from "../src/core/csv";
import { heightAt } from "../src/core/grid";
import { layOut, type Asked, type Landscape } from "../src/core/landscape";
import type { Spectrum } from "../src/core/types";
import { caption, methods, type Shown } from "../src/core/writeup";
import { exampleScan } from "../src/example";
import { openFile, readPasted } from "../src/readers/index";

/* Made-up scans in the layouts that the programs of fluorescence spectrometers write. */

const EX = [250, 260, 270, 280, 290, 300];
const EM = Array.from({ length: 41 }, (_, i) => 320 + 5 * i);
const read = (em: number, ex: number) => Number((800 * Math.exp(-(((em - 430) / 35) ** 2)) * Math.exp(-(((ex - 275) / 20) ** 2)) + 2).toFixed(3));
const bytes = (s: string) => new TextEncoder().encode(s);
const tab = (rows: (string | number)[][]) => rows.map((r) => r.join("\t")).join("\r\n");
const readings = (ex = EX) => EM.map((em) => [em, ...ex.map((e) => read(em, e))]);

async function traces(text: string, name = "sample 1.dat"): Promise<Spectrum[]> {
  const got = await openFile(bytes(text), name);
  if (!("traces" in got)) throw new Error(`Not one scan, but ${Object.keys(got).join()}`);
  return got.traces;
}
function check(list: Spectrum[], kind = "emission", fixed = EX, third = read(EM[22], EX[2])): void {
  expect(list.map((s) => s.fixed)).toEqual(fixed);
  expect(new Set(list.map((s) => s.scan)).size).toBe(1);
  expect(list.every((s) => s.kind === kind && s.x.length === EM.length && s.xUnit === "nm")).toBe(true);
  expect(list[2].y[22]).toBe(third);
}

describe("scans from the programs of spectrometers", () => {
  it("reads a table with the excitation wavelengths across the top", async () => {
    check(await traces(tab([["Wavelength", ...EX], ...readings()])));
    // with nothing in the corner, a zero in it, or one number fewer
    check(await traces(tab([["", ...EX], ...readings()])));
    check(await traces(tab([[0, ...EX], ...readings()])));
    check(await traces(tab([[...EX], ...readings()])));
  });

  it("reads one whose wavelengths run from high to low", async () => {
    const list = await traces(tab([["Wavelength", ...[...EX].reverse()], ...readings([...EX].reverse())]));
    expect(list.map((s) => s.fixed)).toEqual([...EX].reverse());
  });

  it("reads HORIBA\u2019s layout, with lines between the wavelengths and the readings", async () => {
    check(await traces(tab([["Wavelength (nm)", ...EX], ["nm", ...EX.map(() => "Counts")], ["", ...EX.map(() => "")], ...readings()])));
  });

  it("reads Hitachi\u2019s, with its settings", async () => {
    const top = ["Sample:\tsample 1", "Instrument", "Model:\tF-7000 FL Spectrophotometer", "Scan speed:\t2400 nm/min", "EM Sampling interval:\t5.0 nm", "EX Slit:\t5.0 nm", "EM Slit:\t2.5 nm", "Response:\t0.5 s", "", "Data points"].join("\r\n");
    const list = await traces(`${top}\r\n${tab([["", ...EX], ...readings()])}`, "sample 1.txt");
    check(list);
    expect(list[0].recorded).toMatchObject({ instrument: "Hitachi F-7000", scan: "2400 nm/min", slits: "5 nm for excitation and 2.5 nm for emission", response: "0.5 s" });
  });

  it("reads the Cary Eclipse\u2019s pairs of columns, with their names", async () => {
    const rows = [EX.map((e) => `stn01_EX_${e}.00,`).join(","), EX.map(() => "Wavelength (nm),Intensity (a.u.)").join(","), ...EM.map((em) => EX.map((e) => `${em},${read(em, e)}`).join(","))];
    const list = await traces(`${rows.join("\r\n")}\r\n\r\nInstrument                              Cary Eclipse\r\nEx. Slit (nm)                           5\r\nEm. Slit (nm)                           5\r\nScan rate (nm/min)                      600.00\r\n`, "sample.csv");
    check(list);
    expect(list[0].scan).toBe("stn01");
    expect(list[0].recorded).toMatchObject({ instrument: "Cary Eclipse", slits: "5 nm", scan: "600 nm/min" });
  });

  it("splits Shimadzu\u2019s spectra, which stand one below the other", async () => {
    const list = await traces(tab([["Wavelength (nm)", "Intensity"], ...EX.flatMap((e) => EM.map((em) => [em, read(em, e)]))]), "stack.txt");
    expect(list).toHaveLength(6);
    expect(list.every((s) => s.scan === "stack" && s.fixed === undefined)).toBe(true);
    expect(list[3].y[22]).toBe(read(EM[22], EX[3]));
    expect(list[0].warnings.join()).toContain("Map and 3D");
  });

  it("reads excitation spectra for many wavelengths of emission", async () => {
    const list = await traces(tab([["Wavelength (nm)", ...EX.map((e) => `em ${e + 300} nm`)], ...readings()]));
    check(list, "excitation", EX.map((e) => e + 300));
  });

  it("reads one that was pasted", () => {
    const got = readPasted(tab([["", ...EX], ...readings()]));
    check("traces" in got ? got.traces : []);
  });

  it("leaves tables alone that hold no scan", async () => {
    const names = await openFile(bytes(tab([["Wavelength (nm)", "Dots A", "Dots B", "Dots C"], ...EM.map((em) => [em, 1, 2, 3])])), "three.txt");
    expect("traces" in names && names.traces.map((s) => [s.name, s.scan])).toEqual([["Dots A", undefined], ["Dots B", undefined], ["Dots C", undefined]]);
    // a scan there and back is not five spectra
    const back = await openFile(bytes(tab([...EM, ...[...EM].reverse()].map((em) => [em, read(em, 270)]))), "back.txt");
    expect("traces" in back && back.traces.every((s) => s.scan === undefined)).toBe(true);
  });
});

describe("a scan that is saved again", () => {
  const asked: Asked = { rows: exampleScan().map((s) => ({ at: s.fixed!, x: s.x, y: s.y })), kind: "emission", own: "nm", what: "excitation", unit: "", shown: "nm", light: "cut", heights: "max", log: false, swap: false };
  const l = layOut(asked) as Landscape;

  it("comes back from its CSV file with the same heights, and gaps where scattered light was", async () => {
    const text = toCsv({ series: [], xLabel: "", yLabel: "", table: { grid: l.open, xLabel: "Emission wavelength (nm)", yLabel: "Excitation wavelength (nm)", label: "Normalised PL intensity" } });
    expect(text.split("\r\n")[1]).toMatch(/^Emission wavelength \(nm\),320,330,/);
    const list = await traces(text, "saved.csv");
    expect(list).toHaveLength(25);
    expect(list.map((s) => s.fixed)).toEqual(exampleScan().map((s) => s.fixed));
    const again = layOut({ ...asked, rows: list.map((s) => ({ at: s.fixed!, x: s.x, y: s.y })) }) as Landscape;
    expect(again.scatter).toEqual([]);
    expect(again.gaps).toBe(true);
    for (const [em, ex] of [[440, 370], [588, 420], [650, 500]]) expect(heightAt(again.grid, em, ex)).toBeCloseTo(heightAt(l.grid, em, ex), 6);
    expect(heightAt(again.open, 440, 440)).toBeNaN();
  });
});

describe("the wavelengths in the text for Word", () => {
  const of = (list: Spectrum[], more: Partial<Shown> = {}): Shown => ({ traces: list, unit: "nm", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [], ...more });
  const some = exampleScan().slice(0, 5).map((s) => ({ ...s, recorded: { instrument: "Hitachi F-7000", slits: "5 nm" } }));

  it("fills in what the file says about excitation and slits", () => {
    expect(caption(of([some[0]]))).toContain("Emission was excited at 320 nm.");
    expect(caption(of(some.slice(0, 2)))).toContain("Emission was excited at 320 and 330 nm.");
    expect(caption(of(some))).toContain("Emission was excited at 320 to 360 nm.");
    expect(caption(of([{ ...some[0], fixed: undefined }]))).toContain("Emission was excited at [excitation wavelength] nm.");
    const said = methods(of([some[0]]), [some[0]], [], "VERSION");
    expect(JSON.stringify(said)).toContain("with excitation at 320 nm and slits of 5 nm");
  });
});
