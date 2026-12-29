import { describe, expect, it } from "vitest";
import { toCsv } from "../src/core/csv";
import { readFile } from "../src/readers";
import { HT_AS_ABSORBANCE, MDEG_PER_DELTA_A } from "../src/readers/jasco";
import { readText } from "../src/readers/text";
import { engine } from "./engine";

const enc = (s: string) => new TextEncoder().encode(s);
const read = (text: string | Uint8Array, name = "sample.csv") => readFile(typeof text === "string" ? enc(text) : text, name, engine);

/** A flat JASCO file with made-up values. */
function jws(codes: number[], channels: number[][], first = 300, step = -1): Uint8Array {
  const n = channels[0].length;
  const b = new Uint8Array(0x740 + 4 * n * codes.length);
  const v = new DataView(b.buffer);
  b.set(enc("L~S "), 0);
  b.set(enc("SPECMAN"), 8);
  v.setUint16(0x82, codes.length, true);
  v.setInt32(0x84, n, true);
  [first, first + step * (n - 1), step].forEach((x, i) => v.setFloat64(0x88 + 8 * i, x, true));
  v.setUint32(0xa0, 0x10000103, true);
  codes.forEach((c, i) => v.setUint32(0xa4 + 4 * i, c, true));
  channels.flat().forEach((y, i) => v.setFloat32(0x740 + 4 * i, y, true));
  return b;
}

describe("text files", () => {
  it("reads one sample as Cary software exports it, and ignores the report below", async () => {
    const [s, ...rest] = await read("CdSe in toluene,,\r\nWavelength (nm),Abs,\r\n700,0.01,\r\n600,0.2,\r\n500,0.5,\r\n400,0.9,\r\n\r\nCdSe in toluene\r\nCollection Time: 16/06/2017 14:09:15\r\nScan rate (nm/min) 300\r\n");
    expect(rest).toEqual([]);
    expect(s).toMatchObject({ name: "CdSe in toluene", kind: "absorption", xUnit: "nm", xUnitGuessed: false });
    expect([...s.x]).toEqual([400, 500, 600, 700]);
    expect([...s.y]).toEqual([0.9, 0.5, 0.2, 0.01]);
  });

  it("reads several samples of different length side by side", async () => {
    const s = await read("a,,b,,\nWavelength (nm),Abs,Wavelength (nm),Abs,\n700,1,500,4,\n600,2,450,5,\n550,2.5,400,6,\n500,3,,,\n");
    expect(s.map((t) => t.name)).toEqual(["a", "b"]);
    expect([...s[0].x]).toEqual([500, 550, 600, 700]);
    expect([...s[1].y]).toEqual([6, 5, 4]);
  });

  it("reads one x column shared by several samples", async () => {
    const s = await read("Wavelength (nm)\tQD1\tQD2\n400\t1\t5\n410\t2\t4\n420\t1.5\t6\n");
    expect(s.map((t) => t.name)).toEqual(["QD1", "QD2"]);
    expect([...s[1].y]).toEqual([5, 4, 6]);
  });

  it("reads decimal commas", async () => {
    const [s] = await read("Wavelength (nm);Abs\n400,5;0,125\n401,5;0,25\n402,5;1,5e-1\n");
    expect([...s.x]).toEqual([400.5, 401.5, 402.5]);
    expect([...s.y]).toEqual([0.125, 0.25, 0.15]);
  });

  it("reads UTF-16", async () => {
    const t = "Wavelength (nm)\tAbs\n400\t1\n401\t2\n402\t3\n";
    const b = new Uint8Array(2 + 2 * t.length);
    b.set([0xff, 0xfe]);
    [...t].forEach((c, i) => (b[2 + 2 * i] = c.charCodeAt(0)));
    expect([...(await read(b))[0].y]).toEqual([1, 2, 3]);
  });

  it("says when it had to guess the unit", async () => {
    const [nm] = await read("400 1\n401 2\n402 3\n", "a.txt");
    const [ev] = await read("1.5 1\n1.6 2\n1.7 3\n", "a.txt");
    expect([nm.xUnit, nm.xUnitGuessed, ev.xUnit]).toEqual(["nm", true, "eV"]);
  });

  it("recognises what was measured from the column title", async () => {
    const kind = async (title: string) => (await read(`Wavelength (nm),${title}\n400,1\n401,2\n402,3\n`))[0].kind;
    expect(await kind("Abs")).toBe("absorption");
    expect(await kind("Intensity (a.u.)")).toBe("emission");
    expect(await kind("CD[mdeg]")).toBe("cd");
    expect(await kind("%T")).toBe("transmittance");
  });

  it("reads a photon-counting decay in nanoseconds", async () => {
    const [s] = await read("Time calibration: 2.500000E-01 ns/ch\r\nChan\tDecay\r\n1\t0\r\n2\t10\r\n3\t7\r\n", "decay.txt");
    expect(s).toMatchObject({ kind: "decay", xUnit: "ns" });
    expect([...s.x]).toEqual([0, 0.25, 0.5]);
  });

  it("reads back its own CSV", async () => {
    const x = Float64Array.of(400, 401, 402);
    const csv = toCsv({ series: [{ label: 'CuInS_{2}, "core"', color: "", dash: "", x, y: Float64Array.of(0.1, 0.2, 0.3) }], xLabel: "Wavelength (nm)", yLabel: "Absorbance" });
    const [s] = await read(csv);
    expect(s).toMatchObject({ name: 'CuInS2, "core"', kind: "absorption", xUnit: "nm" });
    expect([...s.y]).toEqual([0.1, 0.2, 0.3]);
  });

  it("reads back a detector voltage, also by the name that it had on the page before", async () => {
    for (const yLabel of ["Detector voltage (V)", "HT voltage (V)"]) {
      const [t] = await read(toCsv({ series: [{ label: "a", color: "", dash: "", x: Float64Array.of(300, 299, 298), y: Float64Array.of(410, 420, 432) }], xLabel: "Wavelength (nm)", yLabel }));
      expect([t.kind, t.xUnit, [...t.y].sort()]).toEqual(["ht", "nm", [410, 420, 432]]);
    }
  });

  it("explains files it can't use", async () => {
    await expect(read("just some notes\n", "notes.txt")).rejects.toThrow("No columns of numbers");
    await expect(read("", "a.csv")).rejects.toThrow("empty");
    await expect(read(new Uint8Array(500), "a.dsw")).rejects.toThrow("know this kind of file");
  });
});

describe("JASCO CD files", () => {
  it("reads CD, voltage and absorbance, and plots only CD at first", async () => {
    const s = await read(jws([0x1001, 0x2001, 0x03], [[1, -2, 3], [300, 310, 320], [0.5, 0.25, 0.125]]), "chiral.jws");
    expect(s.map((t) => [t.name, t.kind, !!t.hidden])).toEqual([
      ["chiral", "cd", false],
      ["chiral (detector voltage)", "ht", true],
      ["chiral (absorbance)", "absorption", true],
    ]);
    expect([...s[0].x]).toEqual([298, 299, 300]);
    expect([...s[0].y]).toEqual([3, -2, 1]);
  });

  const cd = [10, -20, 30];
  const g = (by: number[]) => cd.map((v, i) => v / (MDEG_PER_DELTA_A * by[i]));

  it("warns when g was divided by the detector voltage", async () => {
    const volts = [300, 310, 320];
    const s = await read(jws([0x1d, 0x1001, 0x03], [g(volts), cd, volts]), "g.jws");
    expect(s[0].warnings).toEqual([HT_AS_ABSORBANCE]);
    expect(s[2]).toMatchObject({ kind: "ht", name: "g (detector voltage)" });
  });

  it("does not warn when g was divided by absorbance", async () => {
    const abs = [0.5, 0.6, 0.7];
    const s = await read(jws([0x1d, 0x1001, 0x03], [g(abs), cd, abs]), "g.jws");
    expect(s[0].warnings).toEqual([]);
    expect(s[2].kind).toBe("absorption");
  });

  it("gives the same warning for the text export", async () => {
    const volts = [300, 310, 320];
    const rows = cd.map((v, i) => `${300 - i}\t${g(volts)[i]}\t${v}\t${volts[i]}`);
    const s = await read(["TITLE\tx", "ORIGIN\tJASCO", "XUNITS\tNANOMETERS", "YUNITS\tG Value", "Y2UNITS\tCD[mdeg]", "Y3UNITS\tABSORBANCE", "XYDATA", ...rows].join("\r\n"), "g.txt");
    expect(s.map((t) => t.kind)).toEqual(["g", "cd", "ht"]);
    expect(s[0].warnings).toEqual([HT_AS_ABSORBANCE]);
  });

  it("passes on the instrument and settings that the file names, and only those", async () => {
    const bytes = jws([0x1001], [[1, -2, 3]]);
    const [bare] = await read(bytes, "a.jws");
    expect(bare.recorded).toEqual({ interval: "1 nm" });
    for (const [at, text] of [[0x140, "J-810"], [0x354, "1 nm"], [0x384, "1 sec"], [0x3a4, "100 nm/min"]] as const) bytes.set(enc(text), at);
    expect((await read(bytes, "a.jws"))[0].recorded).toEqual({ instrument: "JASCO J-810", bandwidth: "1 nm", response: "1 s", scan: "100 nm/min", interval: "1 nm" });
    bytes.fill(0x7e, 0x140, 0x400);
    expect((await read(bytes, "a.jws"))[0].recorded).toEqual({ interval: "1 nm" });
    const melt = await read(["TITLE\tx", "ORIGIN\tJASCO", "XUNITS\tTemperature [C]", "YUNITS\tCD[mdeg]", "XYDATA", "20\t-9", "25\t-8", "30\t-4", "35\t-1"].join("\r\n"), "melt.txt");
    expect(melt[0]).toMatchObject({ kind: "cd", xUnit: "other", xTitle: "Temperature [C]" });
    const slow = await read(["TITLE\tx", "ORIGIN\tJASCO", "XUNITS\tTime [sec]", "YUNITS\tINTENSITY", "XYDATA", "0\t9", "1\t8", "2\t7", "3\t6"].join("\r\n"), "slow.txt");
    expect([slow[0].xUnit, slow[0].xTitle, slow[0].x[3]]).toEqual(["other", "Time [sec]", 3]);
    const exported = (more: string[]) => read(["TITLE\tx", "ORIGIN\tJASCO", ...more, "XUNITS\tNANOMETERS", "YUNITS\tCD[mdeg]", "XYDATA", "402\t1", "401\t2", "400\t3"].join("\r\n"), "a.txt");
    expect((await exported(["SPECTROMETER/DATA SYSTEM\tJASCO Corp., J-810, Rev. 1.00", "DELTAX\t-1"]))[0].recorded).toEqual({ instrument: "JASCO J-810", interval: "1 nm" });
    expect((await exported([]))[0].recorded?.instrument).toBe("JASCO [model]");
    expect((await read("Wavelength (nm),Abs\n400,1\n401,2\n402,3\n"))[0].recorded).toBeUndefined();
  });

  it("refuses a file that is cut short", async () => {
    await expect(read(jws([0x1001], [[1, 2, 3, 4]]).slice(0, -4), "a.jws")).rejects.toThrow("cut short");
  });
});

it("hands other formats to OpenReadout", async () => {
  const jdx = (type: string, y: string) =>
    `##TITLE=polystyrene\n##JCAMP-DX=4.24\n##DATA TYPE=${type}\n##XUNITS=1/CM\n##YUNITS=${y}\n##FIRSTX=400\n##LASTX=403\n##NPOINTS=4\n##XFACTOR=1\n##YFACTOR=0.5\n##FIRSTY=1\n##XYDATA=(X++(Y..Y))\n400 2 4 6 8\n##END=\n`;
  const [s] = await read(jdx("INFRARED SPECTRUM", "ABSORBANCE"), "ps.jdx");
  expect(s).toMatchObject({ kind: "absorption", xUnit: "cm-1" });
  expect([...s.y]).toEqual([1, 2, 3, 4]);
  expect((await read(jdx("INFRARED SPECTRUM", "TRANSMITTANCE"), "ps.jdx"))[0].kind).toBe("transmittance");
  expect((await read(jdx("RAMAN SPECTRUM", "COUNTS"), "ps.jdx"))[0].xUnit).toBe("raman");
  // counts of scattered light are no emission
  expect(readText("Raman shift (cm-1)\tCounts\n100\t5\n102\t6\n104\t5\n106\t4", "r.txt")[0]).toMatchObject({ xUnit: "raman", kind: "other" });
});
