import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { Micrograph } from "../src/core/micrograph";
import { openFile } from "../src/readers";
import { unpackBits, unpackLzw } from "../src/readers/tiff";
import { dm, dmPicture, emi, mrc, serPicture, serSpectra, tiff, type Extra } from "./make-micrographs";

const enc = (s: string) => new TextEncoder().encode(s);
const picture = async (b: Uint8Array, name: string): Promise<Micrograph> => {
  const o = await openFile(b, name);
  if (!("pictures" in o)) throw new Error(`opened as ${Object.keys(o)}`);
  return o.pictures[0];
};
const nothing = "There is nothing in it.";
const said = (p: Promise<unknown>) => p.then(() => nothing, (e: Error) => `${e.name}: ${e.message}`);

const [W, H] = [5, 4];
/** Every pixel is different, so a row or column out of place shows. */
const ramp = Array.from({ length: W * H }, (_, i) => 10 * i + (i % 3));

describe("DigitalMicrograph files", () => {
  const info = { Voltage: 200000, "Indicated Magnification": 50000, "Illumination Mode": "TEM", Microscope: "Made-up 200" };

  it.each([[3, true], [3, false], [4, true], [4, false]])("reads version %i, little-endian %s", async (version, little) => {
    const m = await picture(dm(dmPicture(W, H, ramp, 0.25, "nm", info), { version, little }), `dots.dm${version}`);
    expect([m.width, m.height, m.name, m.unit, m.scaleFrom]).toEqual([W, H, "dots", "nm", "file"]);
    expect([...m.data]).toEqual(ramp);
    expect(m.pixel).toBeCloseTo(0.25, 6);
    expect(m.recorded).toMatchObject({ method: "TEM", voltage: 200, magnification: 50000, instrument: "Made-up 200" });
  });

  it("knows a diffraction pattern by its scale", async () => {
    const m = await picture(dm(dmPicture(W, H, ramp, 0.02, "1/nm")), "pattern.dm3");
    expect([m.unit, m.pixel!.toFixed(4)]).toEqual(["1/nm", "0.0200"]);
  });

  it("turns micrometres into nanometres, and does without a scale", async () => {
    expect((await picture(dm(dmPicture(W, H, ramp, 0.002, "\u00b5m")), "a.dm3")).pixel).toBeCloseTo(2, 5);
    expect((await picture(dm(dmPicture(W, H, ramp, 1, "")), "a.dm3")).pixel).toBeUndefined();
  });

  it("says when a file is damaged or holds something else", async () => {
    const whole = dm(dmPicture(W, H, ramp, 1, "nm"));
    expect(await said(openFile(whole.slice(0, whole.length - 90), "a.dm3"))).toMatch(/ReadError: .*(damaged|no picture)/);
    expect(await said(openFile(dm(dmPicture(W * H, 1, ramp, 1, "eV")), "a.dm3"))).toMatch(/a spectrum or a profile/);
  });
});

/** Lempel, Ziv and Welch's codes as the TIFF specification has them written, with a bit more one code early. */
function packLzw(b: Uint8Array): Uint8Array {
  const out: number[] = [];
  let [hold, held, bits] = [0, 0, 9];
  const put = (code: number) => {
    hold = (hold << bits) | code;
    for (held += bits; held >= 8; held -= 8) out.push((hold >> (held - 8)) & 255);
    hold &= (1 << held) - 1;
  };
  let table = new Map<string, number>();
  const clear = () => {
    put(256);
    [table, bits] = [new Map(), 9];
  };
  clear();
  let run = "";
  const codeOf = (s: string) => (s.length === 1 ? s.charCodeAt(0) : table.get(s)!);
  for (const v of b) {
    const c = String.fromCharCode(v);
    if (!run || table.has(run + c)) {
      run += c;
      continue;
    }
    put(codeOf(run));
    table.set(run + c, 258 + table.size);
    const next = 258 + table.size;
    if (next === 4095) clear();
    else if (next === 512 || next === 1024 || next === 2048) bits++;
    run = c;
  }
  put(codeOf(run));
  if (258 + table.size + 1 === 1 << bits) bits++;
  put(257);
  if (held) out.push((hold << (8 - held)) & 255);
  return Uint8Array.from(out);
}

describe("TIFF files", () => {
  it("unpacks long strips, whose codes grow from 9 to 12 bits and begin again", () => {
    let s = 5;
    const b = Uint8Array.from({ length: 30000 }, (_, i) => ((s = (s * 16807) % 2147483647) % (i % 5000 < 2500 ? 4 : 200)));
    expect(Buffer.compare(unpackLzw(packLzw(b), b.length), b)).toBe(0);
  });
  it("refuses a picture that needs more memory than a page has", async () => {
    expect(await said(openFile(tiff(16000, 16000, [0], { 277: [1000] }), "a.tif"))).toMatch(/ReadError: .*too large/);
  });
  const read = (extra: Extra = {}, o?: Parameters<typeof tiff>[4]) => picture(tiff(W, H, ramp, extra, o), "a.tif");

  it.each([[8, true], [8, false], [16, true], [16, false]])("reads %i bits, little-endian %s", async (bits, little) => {
    const m = await read({}, { bits, little });
    expect([...m.data]).toEqual(ramp);
    expect(m.pixel).toBeUndefined();
  });

  it("turns pictures round in which white is zero", async () => {
    expect([...(await read({ 262: [0] })).data]).toEqual(ramp.map((v) => 255 - v));
  });

  it("unpacks what other programs packed", async () => {
    const packed = deflateSync(Uint8Array.from(ramp));
    const b = tiff(packed.length, 1, [...packed], { 259: [8] });
    // the makers of the file give the size of the picture, not of the packed bytes
    const v = new DataView(b.buffer);
    const directory = v.getUint32(4, true);
    v.setUint16(directory + 2 + 8, W, true);
    v.setUint16(directory + 2 + 12 + 8, H, true);
    v.setUint32(directory + 2 + 12 * 7 + 8, H, true);
    expect([...(await picture(b, "a.tif")).data]).toEqual(ramp);
    expect([...unpackBits(Uint8Array.of(2, 7, 8, 9, 0xfd, 5, 0x80, 0, 1), 8)]).toEqual([7, 8, 9, 5, 5, 5, 5, 1]);
    // the example in the TIFF specification: 7 7 7 8 8 7 7 6 6 as codes of nine bits
    const codes = [256, 7, 258, 8, 8, 258, 6, 6, 257].map((c) => c.toString(2).padStart(9, "0")).join("").padEnd(88, "0");
    expect([...unpackLzw(Uint8Array.from(codes.match(/.{8}/g)!, (s) => parseInt(s, 2)), 9)]).toEqual([7, 7, 7, 8, 8, 7, 7, 6, 6]);
  });

  /** Where each maker writes the size of a pixel, and what it comes to in nm. */
  const makers: [string, Extra, number, object][] = [
    ["Zeiss", { 34118: "\r\n0\r\n0\r\n2.0e-009\r\nAP_MAG\r\nMag = 50.00 K X\r\nAP_ACTUALKV\r\nEHT = 5.00 kV\r\nAP_IMAGE_PIXEL_SIZE\r\nImage Pixel Size = 2.0 nm\r\nDP_DETECTOR_CHANNEL\r\nSignal A = InLens\r\n" }, 2, { method: "SEM", voltage: 5, magnification: 50000, detector: "InLens" }],
    ["Tescan", { 50431: "xx[MAIN]\r\nDevice=MADE UP\r\nMagnification=20000\r\n[SEM]\r\nHV=10000.0\r\nPixelSizeX=5e-09\r\nDetector=SE\r\n" }, 5, { method: "SEM", voltage: 10, magnification: 20000 }],
    ["Thermo Fisher", { 34682: "[System]\r\nSystemType=Made Up\r\n[Beam]\r\nHV=15000\r\n[Scan]\r\nPixelWidth=3.5e-009\r\n" }, 3.5, { method: "SEM", voltage: 15, instrument: "Thermo Fisher Made Up" }],
    ["Gatan", { 65003: "nm", 65009: { decimal: 0.31 } }, 0.31, {}],
    ["AMT", { 270: "AMT\rXpixCal=2.5\rYpixCal=2.5\rUnit=nm\r" }, 0.4, { method: "TEM" }],
    ["ImageJ", { 270: "ImageJ=1.53t\nunit=nm\n", 282: { fraction: 4 } }, 0.25, {}],
    ["ImageJ in micrometres", { 270: "ImageJ=1.53t\nunit=\\u00B5m\n", 282: { fraction: 500 } }, 2, {}],
    ["OME", { 270: '<?xml version="1.0"?><OME><Image><Pixels PhysicalSizeX="0.0012" PhysicalSizeXUnit="\u00b5m"/></Image></OME>'.replace("\u00b5", "u") }, 1.2, {}],
    ["others, as a resolution that no printer has", { 282: { fraction: 2e6 }, 296: [3] }, 5, {}],
  ];
  it.each(makers)("finds the scale of %s", async (_, extra, pixel, recorded) => {
    const m = await read(extra);
    expect(m.pixel).toBeCloseTo(pixel, 5);
    expect([m.unit, m.scaleFrom]).toEqual(["nm", "file"]);
    expect(m.recorded).toMatchObject(recorded);
  });

  it("doesn't take the resolution for a printer as a scale", async () => {
    expect((await read({ 282: { fraction: 300 }, 296: [2] })).pixel).toBeUndefined();
  });

  it("says when a file is damaged", async () => {
    expect(await said(openFile(tiff(W, H, ramp).slice(0, 40), "a.tif"))).toMatch(/ReadError: .*damaged/);
  });
});

describe("files from TIA", () => {
  it("reads a picture the right way up, and a pattern", async () => {
    const m = await picture(serPicture(W, H, ramp, 1.5e-10), "a_1.ser");
    expect([...m.data]).toEqual(ramp);
    expect([m.unit, m.pixel!.toFixed(4)]).toEqual(["nm", "0.1500"]);
    const p = await picture(serPicture(W, H, ramp, 2.5e7), "b_1.ser");
    expect([p.unit, p.pixel!.toFixed(4)]).toEqual(["1/nm", "0.0250"]);
  });

  it("offers X-ray spectra from many places, and their sum first", async () => {
    const some = await openFile(serSpectra([[1, 2, 3], [10, 20, 30]], 10), "line_1.ser");
    if (!("traces" in some)) throw new Error("no traces");
    const [sum, ...each] = some.traces;
    expect([sum.name, sum.kind, sum.xUnit, [...sum.x], [...sum.y]]).toEqual(["line_1, sum of 2", "edx", "keV", [0, 0.01, 0.02], [11, 22, 33]]);
    expect(each.map((t) => [t.name, t.hidden])).toEqual([["line_1, 1", true], ["line_1, 2", true]]);
    const many = await openFile(serSpectra(Array.from({ length: 20 }, () => [1, 2, 3]), 10), "line_1.ser");
    expect("collection" in many && many.collection.sets[0].offers.filter((q) => q.first).map((q) => q.name)).toEqual(["All added up"]);
  });

  it("reads the settings beside a picture", async () => {
    const o = await openFile(emi({ "High tension": "300", Magnification: "120000", Mode: "TEM Bright-Field", Microscope: "Microscope Made Up 300 kV" }), "a.emi");
    expect(o).toMatchObject({ about: { recorded: { method: "TEM", voltage: 300, magnification: 120000, instrument: "FEI Made Up" } } });
  });
});

describe("other files from microscopes", () => {
  it.each([1, 2, 6] as const)("reads MRC files of mode %i the right way up", async (mode) => {
    const m = await picture(mrc(W, H, ramp, 0.107, mode), "a.mrc");
    expect([...m.data]).toEqual(ramp);
    expect(m.pixel).toBeCloseTo(0.107, 6);
  });

  it("reads the text that Hitachi and JEOL write beside a picture", async () => {
    const hitachi = await openFile(enc("[SemImageFile]\r\nInstructName=SU0000\r\nImageName=a.tif\r\nAcceleratingVoltage=5000 Volt\r\nMagnification=100000\r\nPixelSize=0.9921875\r\n"), "a.txt");
    expect(hitachi).toMatchObject({ about: { pixel: 0.9921875, recorded: { method: "SEM", voltage: 5, instrument: "Hitachi SU0000" } } });
    const jeol = await openFile(enc("$CM_FORMAT 1.0\r\n$CM_INSTRUMENT JSM-0000\r\n$CM_ACCEL_VOLT 15.00\r\n$CM_MAG 30000\r\n$$SM_MICRON_BAR 100\r\n$$SM_MICRON_MARKER 1um\r\n"), "b.txt");
    expect(jeol).toMatchObject({ about: { pixel: 10, recorded: { method: "SEM", voltage: 15, instrument: "JEOL JSM-0000" } } });
  });

  it("reads X-ray spectra in the EMSA format, in eV and keV and as pairs", async () => {
    const head = "#FORMAT      : EMSA/MAS Spectral Data File\r\n#VERSION     : 1.0\r\n#TITLE       : made up\r\n#BEAMKV   -kV: 200.0\r\n#SIGNALTYPE  : EDS\r\n";
    const read = async (text: string) => {
      const o = await openFile(enc(text), "a.msa");
      if (!("traces" in o)) throw new Error("no traces");
      return o.traces[0];
    };
    const y = await read(`${head}#XUNITS      : eV\r\n#DATATYPE    : Y\r\n#XPERCHAN    : 10\r\n#OFFSET      : -20\r\n#SPECTRUM    : data\r\n5, 6, 7,\r\n8, 9\r\n#ENDOFDATA   :\r\n`);
    expect([y.name, y.kind, y.xUnit, y.recorded?.voltage]).toEqual(["made up", "edx", "keV", "200 kV"]);
    expect([...y.x].map((v) => v.toFixed(3))).toEqual(["-0.020", "-0.010", "0.000", "0.010", "0.020"]);
    expect([...y.y]).toEqual([5, 6, 7, 8, 9]);
    const xy = await read(`${head}#XUNITS      : keV\r\n#DATATYPE    : XY\r\n#SPECTRUM    : data\r\n0.5, 3\r\n0.6, 4\r\n#ENDOFDATA   :\r\n`);
    expect([[...xy.x], [...xy.y]]).toEqual([[0.5, 0.6], [3, 4]]);
    const said = async (n: number) => (await read(`${head}#NPOINTS     : ${n}.\r\n#XUNITS      : keV\r\n#DATATYPE    : XY\r\n#SPECTRUM    : data\r\n0.5, 3\r\n0.6, 4\r\n0.7, 5\r\n`)).warnings;
    expect([await said(3), await said(6), await said(9)]).toEqual([[], [], ["The file says that it has 9 readings, and only 3 could be read. It may have been cut off."]]);
  });

  it("knows the text that TIA exports from an X-ray spectrum", async () => {
    const o = await openFile(enc(Array.from({ length: 1000 }, (_, i) => `${-200 + 10 * i}\t${i % 7}`).join("\r\n")), "x.txt");
    expect("traces" in o && [o.traces[0].kind, o.traces[0].xUnit, o.traces[0].x[20]]).toEqual(["edx", "keV", 0]);
  });
});
