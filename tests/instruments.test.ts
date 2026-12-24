import { describe, expect, it } from "vitest";
import type { Spectrum } from "../src/core/types";
import { openFile } from "../src/readers";
import { engine } from "./engine";
import { gauss } from "./make";

/* Files with made-up readings, laid out as older PerkinElmer and SPEX instruments write them. */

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

it("says so when a file holds nothing but zeros", async () => {
  await expect(openFile(new Uint8Array(5000), "lost.csv", engine)).rejects.toThrow("nothing but zeros");
  await expect(openFile(new Uint8Array(5000), "lost.sp", engine)).rejects.toThrow("Look for another copy");
});
