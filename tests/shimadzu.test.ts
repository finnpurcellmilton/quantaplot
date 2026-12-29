import { describe, expect, test } from "vitest";
import { prepare } from "../src/core/prepare";
import type { Spectrum } from "../src/core/types";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { yieldReport, type YieldInput } from "../src/core/working";
import { STANDARDS } from "../src/core/yield";
import { openFile, readFile } from "../src/readers";
import { leafOfText, readBy, startWith } from "../src/readers/byhand";
import { readTables } from "../src/readers/text";
import { bySize, dataSet, downBy } from "../src/readers/shimadzu";
import { engine } from "./engine";
import { compounds } from "./make";

/* Files of Shimadzu's programs, laid out like real ones that others have made public. The readings are made up. */

const bytes = (s: string) => new TextEncoder().encode(s);
const read = (s: string, name = "scan.txt"): Promise<Spectrum[]> => readFile(bytes(s), name, engine);
/** As a dropped file goes, which also finds the scans in it. */
const drop = async (s: string, name = "scan.csv"): Promise<Spectrum[]> => {
  const o = await openFile(bytes(s), name, engine);
  return "traces" in o ? o.traces : [];
};
const comma = (v: number, digits = 3) => v.toFixed(digits).replace(".", ",");
const band = (x: number, at: number, wide: number) => Math.exp(-(((x - at) / wide) ** 2));
const range = (from: number, to: number, step: number) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);

/** An export of LabSolutions RF: settings in quotes and tabs, with decimal commas. */
const fluorescence = ({ type = "Emission", fixed = '"EX Wavelength:"\t"450,0 nm"', set = "QD1 - CorrectionData", slits = ["5,0", "3,0"], sensitivity = "High" } = {}) =>
  [
    '"Summary"', '"[Software Information]"', '"Software Name:"\t"LabSolutions RF"', '"Version:"\t"1,19"', '"[Data Information]"', '"Sample Name"', '"Date/Time:"\t"31/03/2026 10:24:06"',
    '"[Instrument Information]"', '"Instrument Name:"\t"RF6000"', '"Instrument Type:"\t"RF-6000 Series"', '"Model (S/N):"\t"RF-6000 (A00000000000SA)"', "", '"Parameter"', '"[Measurement]"',
    `"Spectrum Type:"\t"${type}"`, fixed, '"Data Interval:"\t"1,0 nm"', '"Scan Speed:"\t"6000 nm/min"', '"[Instrument]"', `"EX Bandwidth:"\t"${slits[0]} nm"`, `"EM Bandwidth:"\t"${slits[1]} nm"`, `"Sensitivity:"\t"${sensitivity}"`, '"Report File:"\t""', "",
    `"${set}"`, '"Wavelength nm."\t"Intensity"', ...range(470, 700, 1).map((x) => `${x}\t${comma(5 + 41234 * band(x, 610, 45))}`),
  ].join("\r\n");

describe("LabSolutions RF", () => {
  test("an emission spectrum comes with its wavelength of excitation and its settings", async () => {
    const [s, ...more] = await read(fluorescence());
    expect(more).toEqual([]);
    expect(s).toMatchObject({ name: "QD1", kind: "emission", xUnit: "nm", fixed: 450, recorded: { instrument: "Shimadzu RF-6000", scan: "6000 nm/min", interval: "1 nm", slits: "5 nm for excitation and 3 nm for emission", sensitivity: "High", corrected: true } });
    expect(s.y[140]).toBeCloseTo(41239, 0);
    expect(JSON.stringify(s)).not.toContain("A00000000000SA");
  });

  test("the settings show which mark stands before the decimals of a dim spectrum", async () => {
    const dim = fluorescence().replace(/^(\d+)\t.*$/gm, (_, x) => `${x}\t${comma(5 + band(Number(x), 610, 45))}`);
    const [de] = await read(dim);
    const [en] = await read(dim.replace(/(\d),(\d)/g, "$1.$2"));
    for (const s of [de, en]) {
      expect(Math.max(...s.y)).toBe(6);
      expect(s.warnings).toEqual([]);
    }
    // a comma between the thousands, where the settings have a decimal point, is still told of
    const [odd] = await read(dim.replace(/(\d),(\d+ nm)/g, "$1.$2"));
    expect(odd.warnings.join()).toContain("Numbers such as 5,000 were read as 5000");
    // the number of a version shows nothing
    const [old] = await read(`Software Version 2,10\nWavelength (nm)\tIntensity\n${range(470, 700, 1).map((x) => `${x}\t${comma(5 + band(x, 610, 45))}`).join("\n")}`);
    expect(old.warnings.join()).toContain("Numbers such as 5,000");
  });

  test("an excitation spectrum isn't taken for emission", async () => {
    const [s] = await read(fluorescence({ type: "Excitation", fixed: '"EM Wavelength:"\t"720,0 nm"' }));
    expect(s).toMatchObject({ kind: "excitation", fixed: 720 });
  });

  test("a scan of both wavelengths together is neither", async () => {
    const [s] = await read(fluorescence({ type: "Synchronous", fixed: '"EX Wavelength Start:"\t"450,0 nm"' }));
    expect(s.kind).toBe("other");
    expect(s.yTitle).toContain("both wavelengths");
    expect(s.fixed).toBeUndefined();
  });

  test("raw readings are told from corrected ones, also where a file has both", async () => {
    expect((await read(fluorescence({ set: "QD1 - RawData" })))[0]).toMatchObject({ name: "QD1", recorded: { corrected: false } });
    const table = (set: string) => [`"${set}"`, '"Wavelength nm."\t"Intensity"', ...range(470, 700, 1).map((x) => `${x}\t${comma(900 * band(x, 610, 45))}`)].join("\r\n");
    const two = await read([table("QD1 - RawData"), "", table("QD1 - CorrectionData")].join("\r\n"));
    expect(two.map((s) => [s.name, s.recorded?.corrected])).toEqual([["QD1 (raw)", false], ["QD1", true]]);
  });
});

test("saved work keeps what the instrument said", async () => {
  const [s] = await read(fluorescence());
  const saved = writeWork({ pictures: [], controls: {}, view: { group: "photon", unit: "nm", normalise: "none", normaliseChosen: false }, structures: [], measure: {}, traces: [s] } as unknown as StoredWork, "0");
  const { traces } = readWork(saved) as unknown as { traces: Spectrum[] };
  expect(traces[0]).toMatchObject({ fixed: 450, recorded: s.recorded! });
  const odd = readWork(saved.replace('"corrected":true', '"corrected":"yes"')) as unknown as { traces: Spectrum[] };
  expect(odd.traces[0].recorded!.corrected).toBeUndefined();
});

describe("3D scans", () => {
  const ex = range(300, 500, 10);
  const em = range(300, 600, 4);
  /** Light only comes out at longer wavelengths than it went in, besides what is scattered. */
  const glow = (x: number, m: number) => 0.4 + 900 * band(x, 400, 40) * band(m, 520, 30) * (m > x ? 1 : 0) + 3000 * band(m, x, 5);
  const byExcitation = (corner: string, end = "") => ['"RawData"', [corner, ...em.map((m) => m.toFixed(1))].join(",") + end, ...ex.map((x) => [x.toFixed(1), ...em.map((m) => glow(x, m).toFixed(3))].join(",") + end)].join("\n");
  const byEmission = (corner: string) => [[corner, ...ex.map((x) => x.toFixed(1))].join(","), ...em.map((m) => [m.toFixed(1), ...ex.map((x) => glow(x, m).toFixed(3))].join(","))].join("\n");

  test("the corner says which wavelengths go down, in English, Japanese and Chinese", async () => {
    for (const corner of ['"EX Wavelength/EM Wavelength"', '"\u52b1\u8d77\u6ce2\u9577/\u86cd\u5149\u6ce2\u9577"', '"\u6fc0\u53d1\u6ce2\u957f/\u53d1\u5c04\u6ce2\u957f"']) {
      const list = await drop(byExcitation(corner, ","));
      expect([list.length, list[0].kind, list[0].fixed, list[0].x[0], list[0].x.at(-1), list[0].recorded?.corrected]).toEqual([em.length, "excitation", 300, 300, 500, false]);
    }
    expect(downBy("EM Wavelength/EX Wavelength")).toBe("em");
    expect([downBy("Wavelength nm."), downBy("Ex"), downBy("ex/time"), downBy("12/05/2026")]).toEqual([null, null, null, null]);
  });

  test("the corner is believed where the signal says nothing", () => {
    const flat = [["EX Wavelength/EM Wavelength", ...em].join(","), ...ex.map((x) => [x, ...em.map((_, i) => 1 + 0.1 * (i % 3))].join(","))].join("\n");
    expect(readTables(flat, "a.csv").flat()[0].kind).toBe("excitation");
  });

  test("without one, the side that has the light tells the direction", async () => {
    const [down, across] = [await drop(byExcitation("")), await drop(byEmission(""))];
    expect([down[0].kind, down.length]).toEqual(["excitation", em.length]);
    expect([across[0].kind, across.length]).toEqual(["emission", ex.length]);
  });

  /** A table of a scan whose first column holds the wavelengths `down`, and nothing else says which ones these are. */
  const plain = (down: number[], across: number[], at: (down: number, across: number) => number) => drop([["", ...across.map((v) => v.toFixed(1))].join(","), ...down.map((d) => [d.toFixed(1), ...across.map((c) => at(d, c).toFixed(3))].join(","))].join("\n"));

  test("also where the middle of the two ranges would tell the opposite", async () => {
    // excitation from 420 to 700 nm, each time with the emission from 300 to 700 nm
    const emission = await plain(range(300, 700, 4), range(420, 700, 10), (m, x) => glow(x - 60, m - 60));
    expect([emission[0].kind, emission[0].fixed]).toEqual(["emission", 420]);
    // emission at 380 to 480 nm, each time with the excitation from 300 to 700 nm
    const excitation = await plain(range(300, 700, 4), range(380, 480, 10), (x, m) => 900 * band(x, 390, 20) * band(m, 470, 30) + 3000 * band(m, x, 5));
    expect([excitation[0].kind, excitation[0].fixed]).toEqual(["excitation", 380]);
  });

  test("a few bright readings on a side that was hardly recorded don\u2019t decide it", async () => {
    // only what was excited at 430 nm or more has readings below its own wavelength, and those are stray light
    const list = await plain(range(400, 800, 4), range(350, 450, 10), (m, x) => (m < x - 25 ? 5000 + 400 * (m % 3) * x : glow(x, m)));
    expect([list[0].kind, list[0].fixed]).toEqual(["emission", 350]);
  });
});

describe("UVProbe and LabSolutions UV-Vis", () => {
  const xs = range(400, 700, 1);
  const curve = (x: number) => 0.8 * band(x, 520, 60);

  test("titles in quotes with spaces between them, after a sign for a remark too", async () => {
    for (const sign of ["", "#"]) {
      const [s] = await read([`${sign}"QD 7 - RawData"`, `${sign}"Wavelength nm." "Abs."`, ...xs.map((x) => `${x.toFixed(2)} ${curve(x).toFixed(3)}`)].join("\r\n"));
      expect(s).toMatchObject({ name: "QD 7", kind: "absorption", xUnit: "nm" });
      expect(s.xUnitGuessed).toBeFalsy();
    }
  });

  test("T% and R% are percentages", async () => {
    for (const [title, kind] of [["T%", "transmittance"], ["R%", "reflectance"]] as const) {
      const [s] = await read(['"film.spc - RawData"', `"Wavelength nm.","${title}"`, ...xs.map((x) => `${x.toFixed(2)},${(100 * 10 ** -curve(x)).toFixed(3)}`)].join("\n"));
      expect(s).toMatchObject({ name: "film", kind, yUnit: "%" });
    }
  });

  test("also where all of them are so low that they could be absorbances", async () => {
    for (const [title, kind] of [["T%", "transmittance"], ["%T", "transmittance"], ["Trans.", "transmittance"], ["R%", "reflectance"], ["Refl.", "reflectance"], ["Ref.", "reflectance"]] as const) {
      const [s] = await read(['"film.spc - RawData"', `"Wavelength nm.","${title}"`, ...xs.map((x) => `${x.toFixed(2)},${(0.02 + 3 * curve(x)).toFixed(3)}`)].join("\n"));
      expect([title, s.kind]).toEqual([title, kind]);
    }
  });

  test("a table that is read by hand keeps the settings", () => {
    const leaves = [leafOfText(fluorescence())];
    const [s] = readBy(leaves, startWith(leaves), "scan.txt");
    expect(s.recorded).toMatchObject({ instrument: "Shimadzu RF-6000", sensitivity: "High" });
  });

  test("a folder isn't part of the name", () => {
    expect(dataSet("RawData - D:\\Somebody\\2023\\SAMPLE E1.spc")).toEqual({ name: "SAMPLE E1", corrected: false });
    expect(dataSet("1/10 dilution - RawData")?.name).toBe("1/10 dilution");
    expect(dataSet("RawData ...")?.name).toBe("");
    expect([dataSet("Raw data"), dataSet("My RawData set"), dataSet("QD1 - smoothed")]).toEqual([null, null, null]);
  });

  test("every other reading can be empty", async () => {
    const [s] = await read(['"film - RawData"', '"Wavelength nm.","Abs."', ...xs.map((x) => `${x.toFixed(2)},${x % 2 ? " " : curve(x).toFixed(3)}`)].join("\n"));
    expect([s.x.length, s.x[0], s.x.at(-1), s.kind]).toEqual([151, 400, 700, "absorption"]);
    expect(s.warnings.join(" ")).toContain("150 places");
  });

  test("the first readings can be empty, and the titles are still found over them", async () => {
    const [s] = await read(['"mirror - RawData"', '"Wavelength nm." "R%"', ...range(300, 399, 1).map((x) => `${x.toFixed(2)}  `), ...xs.map((x) => `${x.toFixed(2)} ${(90 - 40 * curve(x)).toFixed(3)}`)].join("\r\n"));
    expect(s).toMatchObject({ name: "mirror", kind: "reflectance" });
    expect(s.x[0]).toBe(400);
  });

  const several = (top: string[], by: (x: number, k: number) => number) => [...top, ["Wavelength nm.", "RawData ...", "RawData ...", "RawData ..."].join("\t"), ...xs.map((x) => [x.toFixed(2), ...[1, 2, 3].map((k) => comma(by(x, k)))].join("\t"))].join("\r\n");

  test("several samples in one table take the kind from the settings", async () => {
    const list = await read(several(["[Measurement Properties]", "Scan Speed:\tVery Slow", "Sampling Interval:\t0,2", "", "[Instrument Properties]", "Instrument Type:\tUV-2600 Series", "Measuring Mode:\tTransmittance", "Slit Width:\t0,5 nm", ""], (x, k) => 100 * 10 ** (-k * curve(x))), "filters.txt");
    expect(list.map((s) => s.name)).toEqual(["filters 1", "filters 2", "filters 3"]);
    for (const s of list) expect(s).toMatchObject({ kind: "transmittance", yUnit: "%", warnings: [], recorded: { instrument: "Shimadzu UV-2600", interval: "0.2 nm", bandwidth: "0.5 nm" } });
    expect(list[0].recorded!.scan).toBeUndefined();
  });

  test("and without settings from the size of the readings, which is told", async () => {
    const list = await read(several([], (x, k) => k * curve(x)), "water.txt");
    expect(list.map((s) => s.kind)).toEqual(["absorption", "absorption", "absorption"]);
    expect(list.map((s) => s.warnings.length)).toEqual([1, 0, 0]);
    expect(list[0].warnings[0]).toContain("taken for absorbance");
    expect(bySize([{ y: Float64Array.of(20, 80, 99) }])?.kind).toBe("transmittance");
    expect(bySize([{ y: Float64Array.of(20, 800, 9000) }])).toBeNull();
    expect(bySize([{ y: Float64Array.of(0.1, 0.4), yTitle: "R" }])).toEqual({ kind: "reflectance" });
  });

  test("the program's own files hold the readings as streams of numbers", async () => {
    const numbers = (v: number[]) => new Uint8Array(Float64Array.from(v).buffer);
    const file = compounds({ "Data Header.1": new Uint8Array(Uint32Array.of(xs.length, 2).buffer), "X Data.1": numbers([...xs].reverse()), "Y Data.1": numbers([...xs].reverse().map(curve)) });
    const [s] = await readFile(file, "QD 7.vspd", engine);
    expect(s).toMatchObject({ name: "QD 7", kind: "absorption", xUnit: "nm" });
    expect([s.x[0], s.x.length, s.y[120]]).toEqual([400, 301, curve(520)]);
    expect(s.warnings[0]).toContain("taken for absorbance");
    // one that was cut off isn't half a spectrum
    const short = compounds({ "Data Header.1": new Uint8Array(Uint32Array.of(xs.length, 2).buffer), "X Data.1": numbers(xs.slice(9)), "Y Data.1": numbers(xs.map(curve)) });
    await expect(readFile(short, "QD 7.vspd", engine)).rejects.toThrow();
  });
});

describe("infrared spectra as text", () => {
  const xs = range(400, 4000, 2);
  const rows = xs.map((x) => `${comma(x, 6)}  \t${comma(95 - 60 * band(x, 1080, 60), 6)} `);

  test("pairs of numbers under the first lines of a JCAMP-DX file", async () => {
    const [s] = await read(["##TITLE=No Description", "##DATA TYPE=INFRARED SPECTRUM", "##XUNITS=1/CM", "##YUNITS=%T", ...rows].join("\r\n"), "silica.txt");
    expect(s).toMatchObject({ name: "silica", kind: "transmittance", yUnit: "%", xUnit: "cm-1" });
    expect([s.x.length, s.x[0], Math.min(...s.y)]).toEqual([xs.length, 400, 35]);
    expect((await read(["##TITLE=Silica on dots", "##XUNITS=1/CM", "##YUNITS=ABS", ...rows].join("\n")))[0]).toMatchObject({ name: "Silica on dots", kind: "absorption" });
  });

  test("a real JCAMP-DX file still goes its own way", async () => {
    const [s] = await read(["##TITLE=Film", "##JCAMP-DX=4.24", "##DATA TYPE=INFRARED SPECTRUM", "##XUNITS=1/CM", "##YUNITS=TRANSMITTANCE", "##FIRSTX=400", "##LASTX=418", "##NPOINTS=10", "##FIRSTY=0.5", "##XFACTOR=1", "##YFACTOR=0.01", "##DELTAX=2", "##XYDATA=(X++(Y..Y))", "400 50 51 52 53 54", "410 55 56 57 58 59", "##END="].join("\n"), "film.jdx");
    expect(s).toMatchObject({ name: "film", kind: "transmittance" });
    expect(s.y[0]).toBeCloseTo(0.5, 6);
  });
});

describe("a quantum yield from two of these files", () => {
  const make = (name: string, more: Partial<Spectrum> = {}): Spectrum => ({ name, source: name, kind: "emission", xUnit: "nm", yUnit: "", x: Float64Array.from(range(500, 750, 1)), y: Float64Array.from(range(500, 750, 1), (x) => 1000 * band(x, 600, 30)), warnings: [], fixed: 480, recorded: { slits: "5 nm", sensitivity: "High", corrected: true }, ...more });
  const report = (sample: Spectrum, excitation: number | undefined = 480) => {
    const o: YieldInput = { sample: [{ emission: sample, absorbance: 0.05 }], reference: [{ emission: make("R6G"), absorbance: 0.05 }], excitation, background: false, n: 1.333, nRef: 1.3614, phiRef: 0.95, standard: STANDARDS[0] };
    return yieldReport(o);
  };

  test("nothing is said when both were recorded in the same way", () => {
    const r = report(make("QD"));
    expect(r.cautions).toEqual([]);
    expect(r.written.method.map((s) => s.text).join(" ")).toContain("corrected for the spectral response of the instrument by its software");
  });

  test("and what differs is named", () => {
    const said = (more: Partial<Spectrum>, excitation?: number) => report(make("QD", more), excitation).cautions.join(" ");
    expect(said({ fixed: 450 })).toContain("QD with 450 nm and R6G with 480 nm");
    expect(said({}, 470)).toContain("excited at 480 nm, and not at 470 nm");
    expect(said({ recorded: { slits: "3 nm", sensitivity: "High", corrected: true } })).toContain("different slits: QD with 3 nm and R6G with 5 nm");
    expect(said({ recorded: { slits: "5 nm", sensitivity: "Low", corrected: true } })).toContain("different sensitivities");
    expect(said({ recorded: { slits: "5 nm", sensitivity: "High", corrected: false } })).toContain("but not QD");
    expect(report(make("QD", { recorded: { corrected: false } })).written.method.map((s) => s.text).join(" ")).toContain("[Say whether");
  });

  test("raw readings of both are told as well", () => {
    const raw = { recorded: { corrected: false } };
    const r = yieldReport({ sample: [{ emission: make("QD", raw), absorbance: 0.05 }], reference: [{ emission: make("R6G", raw), absorbance: 0.05 }], excitation: 480, background: false, n: 1.333, nRef: 1.3614, phiRef: 0.95 });
    expect(r.cautions.join(" ")).toContain("QD, R6G hold raw readings");
  });

  test("a spectrum that the instrument corrected isn't quietly corrected again", () => {
    const response = { name: "Response", x: Float64Array.of(400, 800), y: Float64Array.of(1, 1), xUnit: "nm" as const, divide: false };
    expect(prepare(make("QD"), make("QD"), { response }).notes.join(" ")).toContain("corrected twice");
    expect(prepare(make("QD", { recorded: { corrected: false } }), make("QD"), { response }).notes.join(" ")).not.toContain("twice");
  });
});
