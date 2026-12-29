import * as OCL from "openchemlib";
import { describe, expect, it } from "vitest";
import { openWork, readWork, writeWork, writtenBy, type StoredWork } from "../src/core/work";
import { openFile, readPasted, type Opened } from "../src/readers";
import type { Engine } from "../src/readers/openreadout";
import { leavesOf, readBy, startWith } from "../src/readers/byhand";
import { readChemDraw } from "../src/readers/chemdraw";
import { openCompound } from "../src/readers/compound";
import { openZip } from "../src/readers/zip";
import { parseMolecule, toStructure } from "../src/readers/molecule";
import { plainText, readOrigin } from "../src/readers/origin";
import { unpackFpc, unpackLz4, unpackRuns } from "../src/readers/packing";
import type { Collection } from "../src/readers/sets";
import { engine } from "./engine";
import { cdx, compound, join, opj, opju, packFpc, runs, xls, xlsx, zipped, type Cell, type Graph, type Sheet } from "./make";
import { mrc, serSpectra, tiff } from "./make-micrographs";
import { C1S, phi, scienta, specs, WIDE } from "./make-photo";

const wave = Array.from({ length: 41 }, (_, i) => 400 + 5 * i);
const band = (at: number, width = 30, high = 1) => wave.map((x) => high * Math.exp(-(((x - at) / width) ** 2)));
const enc = (s: string) => new TextEncoder().encode(s);
const collection = (o: Opened): Collection => ("collection" in o ? o.collection : { sets: [] });
const traces = (o: Opened) => ("traces" in o ? o.traces : []);
const same = (got: ArrayLike<number>, want: number[]) => {
  expect(got.length).toBe(want.length);
  for (let i = 0; i < want.length; i++) expect(got[i]).toBe(want[i]);
};

/** Two samples in one book, in which one cell is empty, and a second book whose headings stand in its cells. */
const SHEETS: Sheet[] = [
  {
    book: "Book1",
    title: "Growth series",
    columns: [
      { name: "A", label: "Wavelength\r\nnm\r\n", role: "X", cells: wave },
      { name: "B", label: "Absorbance\r\n\r\nCuInS\\-(2) 10 min", role: "Y", cells: band(480) },
      { name: "C", label: "Absorbance\r\n\r\nCuInS\\-(2) 40 min", role: "Y", cells: band(520).map((v, i) => (i === 3 ? null : v)) },
    ],
  },
  {
    book: "Import",
    columns: [
      { name: "A", label: "", role: "X", cells: ["Time", "made up", "made up", "made up", ...wave.map((_, i) => i * 0.5)] },
      { name: "B", label: "ns", role: "Y", cells: ["counts", "one", "", "two", ...wave.map((_, i) => Math.round(9000 * Math.exp(-i / 8)))] },
    ],
  },
];
const GRAPHS: Graph[] = [{ name: "Graph1", yTitle: "Absorbance (a.u.)", legend: "\\l(1) %(1)\r\n\\l(2) \\g(a) form", curves: [{ y: 2, x: 1 }, { y: 3, x: 1 }] }];

describe("Origin projects", () => {
  for (const [kind, make] of [["opj", opj], ["opju", opju]] as const) {
    it(`reads ${kind}: graphs first, then sheets`, async () => {
      const { sets } = collection(await openFile(make(SHEETS, GRAPHS), `a.${kind}`));
      expect(sets.map((s) => [s.kind, s.title, s.offers.length])).toEqual([["graph", "Graph1", 2], ["sheet", "Growth series", 2], ["sheet", "Import", 1]]);
      expect(sets[0].about).toBe("Absorbance (a.u.)");
      expect(sets[0].offers.map((o) => o.name)).toEqual(["CuInS_{2} 10 min", "α form"]);
      const [first, second] = sets[1].offers.map((o) => o.read());
      same(first.x, wave);
      same(first.y, band(480));
      expect(first).toMatchObject({ name: "CuInS_{2} 10 min", kind: "absorption", xUnit: "nm", source: `a.${kind}` });
      expect(first.xUnitGuessed).toBeFalsy();
      same(second.x, wave.filter((_, i) => i !== 3));
      const decay = sets[2].offers[0].read();
      same(decay.x, wave.map((_, i) => i * 0.5)); // and none of the cells past the last row in use
      expect(decay.y[0]).toBe(9000);
    });
  }

  it("reads numbers of single precision, and X that is only a start and a step", async () => {
    // an imported scan stands to the left of the X column that belongs to others, so that one isn't its own
    const scans: Sheet = {
      book: "Scans",
      columns: [
        { name: "A", label: "excitation 530 nm\r\ncps", role: "Y", cells: band(600, 30, 4321.98).map((v) => Number(v.toFixed(2))), single: true, even: [545, 0.5] },
        { name: "B", label: "excitation 470 nm\r\ncps", role: "Y", cells: band(560), even: [485, 2] },
        { name: "C", label: "Wavelength\r\nnm", role: "X", cells: wave },
        { name: "D", label: "Absorbance", role: "Y", cells: band(480) },
      ],
    };
    const { sets } = collection(await openFile(opj([scans, SHEETS[0]], [{ name: "Graph1", curves: [{ y: 1, x: 0 }] }]), "a.opj"));
    const [first, second, third] = sets[1].offers.map((o) => o.read());
    same(first.x, wave.map((_, i) => 545 + i * 0.5));
    same(first.y, band(600, 30, 4321.98).map((v) => Number(v.toFixed(2))));
    same(second.x, wave.map((_, i) => 485 + 2 * i));
    same(third.x, wave);
    same(sets[0].offers[0].read().x, [...first.x]);
  });

  it("asks the legend of a graph what each curve is, and then the axis", () => {
    const names = ["Absorption", "PL, normalised", "CdSe (PLE)", "Fluorescence, 400 nm excitation", "PL excitation", "A", "Au", "trans", "Excitation 350 nm", "UV excitation", "PL 540 nm", "PL QY 85%", "Abs 0.05", "Abs and PL"];
    const sheet: Sheet = { book: "Book1", columns: [{ name: "A", label: "", role: "X", cells: wave }, ...names.map((_, i) => ({ name: String.fromCharCode(66 + i), label: "", role: "Y" as const, cells: band(480 + 5 * i) }))] };
    const under = (yTitle: string) => {
      const graph: Graph = { name: "Graph1", yTitle, legend: names.map((n, i) => `\\l(${i + 1}) ${n}`).join("\r\n"), curves: names.map((_, i) => ({ y: i + 2, x: 1 })) };
      return readOrigin(opj([sheet], [graph]), "a.opj").sets[0].offers.map((o) => o.read().kind);
    };
    const said = ["absorption", "emission", "excitation", "emission", "excitation"];
    // names of samples and of what they are good for don't say what was measured, but light at 350 nm gives emission from 400 nm on
    const rest = (kind: string) => names.slice(5).map((n) => (n === "Excitation 350 nm" && kind === "other" ? "emission" : kind));
    expect(under("Normalised")).toEqual([...said, ...rest("other")]);
    expect(under("Absorbance")).toEqual([...said, ...rest("absorption")]);
  });

  it("gives all curves on one axis the unit that the title of one of them says", () => {
    const energies = Array.from({ length: 60 }, (_, i) => 280 + 0.3 * i);
    const counts = energies.map((e) => 900 + 4000 * Math.exp(-((e - 285) ** 2)));
    const book = (name: string, label: string): Sheet => ({ book: name, columns: [{ name: "A", label, role: "X", cells: energies }, { name: "B", label: "", role: "Y", cells: counts }] });
    const graph: Graph = { name: "Graph1", yTitle: "Counts", curves: [{ y: 2, x: 1 }, { y: 4, x: 3 }] };
    const units = (...labels: [string, string]) => readOrigin(opj([book("Before", labels[0]), book("After", labels[1])], [graph]), "a.opj").sets[0].offers.map((o) => o.read()).map((t) => [t.kind, t.xUnit, t.xUnitGuessed ?? false]);
    expect(units("Binding energy\r\neV", "")).toEqual([["xps", "BE", false], ["xps", "BE", false]]);
    expect(units("", "Binding energy\r\neV")).toEqual([["xps", "BE", false], ["xps", "BE", false]]);
    // where no title says it, it stays a guess
    expect(units("", "").map((u) => u[2])).toEqual([true, true]);
    expect(units("Wavelength\r\nnm", "\r\n\r\nsecond run").map((u) => u[1])).toEqual(["nm", "nm"]);
    // and a column that names something else isn't given the unit of its neighbour
    expect(units("Wavelength\r\nnm", "Temperature\r\nK").map((u) => u[1])).toEqual(["nm", "other"]);
  });

  it("takes the unit of a column by its size", () => {
    const first = (label: string, cells: number[], y = "Absorbance") => readOrigin(opj([{ book: "Book1", columns: [{ name: "A", label, role: "X", cells }, { name: "B", label: y, role: "Y", cells: band(480) }] }]), "a.opj").sets[0].offers[0].read();
    const [um, kev] = [wave.map((_, i) => 2.5 + 0.1 * i), wave.map((_, i) => 0.5 + 0.2 * i)];
    const at = (s: { xUnit: string; x: ArrayLike<number> }) => [s.xUnit, s.x[0], s.x[40]];
    expect(at(first("Wavelength\r\n\\g(m)m", um))).toEqual(["nm", 2500, 6500]);
    expect(at(first("Wavelength\r\n\u00c5", wave.map((_, i) => 4000 + 50 * i)))).toEqual(["nm", 400, 600]);
    expect(at(first("Energy\r\nmeV", wave.map((_, i) => 1500 + 25 * i)))).toEqual(["eV", 1.5, 2.5]);
    expect(first("Energy\r\nkeV", kev, "Counts")).toMatchObject({ kind: "edx", xUnit: "keV" });
  });

  it("knows the decays that Origin normalised, by their times", () => {
    const ms = wave.map((_, i) => i / 20);
    const notes = ['Divided by Max of "S1c"', "Divided by Max of C1", 'Normalize to [0, 1] of "Peak 1"'];
    const sheet: Sheet = { book: "Decays", columns: [{ name: "A", label: "Time\r\nms", role: "X", cells: ms }, ...notes.map((note, i) => ({ name: "BCD"[i], label: `\r\n\r\n${note}`, role: "Y" as const, cells: ms.map((v) => Math.exp(-v * (i + 1))) }))] };
    const got = readOrigin(opj([sheet]), "a.opj").sets[0].offers.map((o) => o.read());
    expect(got.map((t) => [t.name, t.kind, t.xUnit, t.x[20]])).toEqual(notes.map((note) => [note, "decay", "ns", 1e6]));
  });

  it("names the columns that it can't read", async () => {
    const odd: Sheet = { book: "Odd", columns: [{ name: "A", label: "", role: "X", cells: wave }, { name: "B", label: "", role: "Y", cells: band(500), single: true, type: 0x6002 }] };
    await expect(openFile(opj([odd]), "a.opj")).rejects.toThrow(/^One column is stored in a way that isn't known here and couldn't be read \(Odd B\)/);
    const both = await openFile(opj([odd, ...SHEETS]), "a.opj");
    // the page shows these as they are, as those of a folder begin with the place of each experiment
    expect("left" in both && both.left).toEqual([expect.stringMatching(/^a\.opj: One column is/)]);
    expect(collection(both).sets).toHaveLength(2);
    const fine = await openFile(opj(SHEETS), "a.opj");
    expect("left" in fine).toBe(false);
  });

  it("reads a packed project with a text in the old form", async () => {
    const { sets } = collection(await openFile(opju(SHEETS, [{ ...GRAPHS[0], comment: "Bin size: 2" }]), "a.opju"));
    expect(sets.map((s) => s.offers.length)).toEqual([2, 2, 1]);
  });

  it("leaves out empty graphs, and says when nothing is left", async () => {
    const zeros: Sheet = { book: "Empty", columns: [{ name: "A", label: "", role: "X", cells: wave }, { name: "B", label: "", role: "Y", cells: wave.map(() => 0) }] };
    await expect(openFile(opj([zeros]), "a.opj")).rejects.toThrow("nothing to plot");
    expect(readOrigin(opj([zeros, SHEETS[0]]), "a.opj").sets.length).toBe(1);
  });

  it("says when a project is cut short", async () => {
    const whole = opj(SHEETS, GRAPHS);
    await expect(openFile(whole.slice(0, whole.length >> 1), "a.opj")).rejects.toThrow("damaged");
    const packed = opju(SHEETS, GRAPHS);
    await expect(openFile(packed.slice(0, packed.length >> 1), "a.opju")).rejects.toThrow("damaged");
  });

  it("turns Origin's marks in text into the ones used here", () => {
    expect(plainText("E\\-(g) of Cu\\+(2+), \\i(d) = 3 \\g(m)m")).toBe("E_{g} of Cu^{2+}, d = 3 μm");
    expect(plainText("\\b(PbS (small)) %(1)", (n) => `[${n}]`)).toBe("PbS (small) [1]");
  });
});

describe("packing", () => {
  it("undoes FPC that was packed by other code", () => {
    const values = [0, -0, 1, 1.5, 1e-9, -3.25, ...wave, ...band(500), Number.MAX_VALUE, 5e-324, 7, 7, 7];
    for (const list of [values, values.slice(1)]) {
      const packed = Uint8Array.from(packFpc(list));
      const out = new Float64Array(list.length);
      expect(unpackFpc(packed, 0, out, 0, list.length)).toBe(packed.length);
      expect([...out].every((v, i) => Object.is(v, list[i]))).toBe(true);
    }
  });
  it("undoes runs, repeats and LZ4", () => {
    const bytes = [1, 2, 0, 0, 0, 0, 0, 3, 0, 0, 4];
    expect([...unpackRuns(Uint8Array.from(runs(bytes)))!]).toEqual(bytes);
    expect([...unpackRuns(Uint8Array.of(0xc1, 9, 0x01, 5))!]).toEqual([9, 9, 9, 9, 5]);
    // "abcd", then eight bytes copied from four back, then "z"
    expect(new TextDecoder().decode(unpackLz4(Uint8Array.of(0x44, 97, 98, 99, 100, 4, 0, 0x10, 122), 13)!)).toBe("abcdabcdabcdz");
    expect(unpackLz4(Uint8Array.of(0x04, 9, 0), 4)).toBeNull();
  });
});

const chart = (y: string) => `<?xml version="1.0"?><c:chartSpace xmlns:c="c" xmlns:a="a"><c:chart><c:title><c:tx><c:rich><a:p><a:r><a:t>Two </a:t></a:r><a:r><a:t>dots</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:scatterChart>
  <c:ser><c:tx><c:strRef><c:f>'My data'!$B$1</c:f><c:strCache><c:pt idx="0"><c:v>Dot A</c:v></c:pt></c:strCache></c:strRef></c:tx><c:xVal><c:numRef><c:f>'My data'!$A$3:$A$43</c:f></c:numRef></c:xVal><c:yVal><c:numRef><c:f>${y}</c:f></c:numRef></c:yVal></c:ser>
  </c:scatterChart><c:valAx><c:axPos val="b"/><c:title><c:tx><c:rich><a:t>Wavelength (nm)</a:t></c:rich></c:tx></c:title></c:valAx><c:valAx><c:axPos val="l"/><c:title><c:tx><c:rich><a:t>PL &amp; more</a:t></c:rich></c:tx></c:title></c:valAx></c:plotArea></c:chart></c:chartSpace>`;
/** Names over the units, as people lay out a sheet. */
const ROWS: Cell[][] = [["", "Dot A", "Dot B & C"].map((s) => s || null), ["Wavelength (nm)", "Abs", "Abs"], ...wave.map((x, i): Cell[] => [x, band(470)[i], band(530)[i]])];

describe("Excel", () => {
  it("reads a sheet of a modern workbook", async () => {
    const [a, b] = traces(await openFile(xlsx(ROWS), "a.xlsx"));
    expect([a.name, b.name, a.kind, a.xUnit]).toEqual(["Dot A", "Dot B & C", "absorption", "nm"]);
    same(a.x, wave);
    same(b.y, band(530));
  });
  it("reads the second sheet where the first is empty or holds only a chart", async () => {
    const got = traces(await openFile(xlsx([], undefined, { UV: ROWS }, "Sheet1"), "a.xlsx"));
    expect(got.map((s) => [s.name, s.kind])).toEqual([["Dot A", "absorption"], ["Dot B & C", "absorption"]]);
    same(got[0].y, band(470));
    const { sets } = collection(await openFile(xlsx([], chart("UV!$B$3:$B$43").replaceAll("'My data'", "UV"), { UV: ROWS }, "Figure"), "a.xlsx"));
    expect(sets.map((s) => [s.kind, s.title])).toEqual([["graph", "Two dots"], ["sheet", "UV"]]);
    for (const nothing of [xlsx([]), xls([])]) await expect(openFile(nothing, "a.xls")).rejects.toThrow("No columns to plot were found in this workbook");
  });
  it("offers a chart before the sheet it was drawn from", async () => {
    const { sets } = collection(await openFile(xlsx(ROWS, chart("'My data'!$B$3:$B$43")), "a.xlsx"));
    expect(sets.map((s) => [s.kind, s.title, s.about])).toEqual([["graph", "Two dots", "PL & more"], ["sheet", "My data", ""]]);
    const s = sets[0].offers[0].read();
    expect([s.name, s.xUnit]).toEqual(["Dot A", "nm"]);
    same(s.y, band(470));
  });
  it("reads a workbook of Excel 97 to 2003", async () => {
    const got = traces(await openFile(xls(ROWS), "a.xls"));
    expect(got.map((s) => s.name)).toEqual(["Dot A", "Dot B & C"]);
    same(got[0].x, wave);
    same(got[1].y, band(530));
  });
  it("reads a text file that only has the ending of a workbook", async () => {
    const got = traces(await openFile(enc(`nm\tAbs\n${wave.map((x, i) => `${x}\t${band(500)[i]}`).join("\n")}`), "export.xls"));
    expect(got.length).toBe(1);
  });
  it("says what is wrong with other archives and locked workbooks", async () => {
    await expect(openFile(zipped({ "ppt/presentation.xml": "<p/>" }), "a.docx")).rejects.toThrow("not a workbook");
    await expect(openFile(compound("EncryptedPackage", new Uint8Array(5000)), "a.xlsx")).rejects.toThrow("password");
    await expect(openFile(xlsx([["only"], ["words"]]), "a.xlsx")).rejects.toThrow("No columns to plot");
    const cut = xlsx(ROWS);
    await expect(openFile(cut.slice(0, cut.length - 40), "a.xlsx")).rejects.toThrow("damaged");
  });
});

describe("files that can't be read", () => {
  const why = (b: Uint8Array, name: string, get?: () => Promise<Engine>) => openFile(b, name, get).then(() => "opened", (e: Error) => `${e.name}: ${e.message}`);
  const odd = Uint8Array.from({ length: 300 }, (_, i) => (i * 37) % 256);
  /** An engine that gives up in one way. */
  const failing = (message: string, code?: string) => async () => ({ open: () => Promise.reject(Object.assign(new Error(message), { code })) }) as unknown as Engine;

  it("are told what is the matter first, and then of zeros at their end", async () => {
    const b = new Uint8Array(6000);
    b.set(odd);
    const zeros = "The last 95% of this file are zeros. Copying or syncing may have broken off, and then its end is missing, or stands here as zeros. Look for another copy";
    // counts whose last channels are empty, of a kind that isn't read here
    expect(await why(b, "a.phu", failing("unrecognized file format: a.phu", "unknown_format"))).toMatch(new RegExp(`^ReadError: Quantaplot doesn\u2019t know this kind of file\\. If it holds a measurement, export that .* and open that\\. ${zeros}`));
    // they are the reason themselves where a file is damaged
    expect(await why(b, "a.spc", failing("galactic-spc: corrupt file: no block", "corrupt_file"))).toMatch(new RegExp(`^ReadError: ${zeros}`));
    // and rows that weren't recorded where an experiment was stopped
    expect(await why(b, "ser")).toMatch(/^ReadError: This is one file of the folder that an NMR spectrometer writes for each experiment\. Drop the whole folder here, [^.]*\.$/);
  });

  it("are told by their own program, and what to save there", async () => {
    // the folder xl/ is also in a workbook of the binary kind, whatever its name
    for (const name of ["a.xlsb", "a.xlsx"]) expect(await why(zipped({ "xl/workbook.bin": "x", "xl/worksheets/sheet1.bin": "x" }), name)).toMatch(/In Excel, save it as an Excel workbook/);
    expect(await why(zipped({ mimetype: "application/vnd.oasis.opendocument.spreadsheet", "content.xml": "<a/>" }), "a.ods")).toMatch(/In LibreOffice, save it as an Excel workbook/);
    expect(await why(odd, "lamp.fs", failing("unrecognized file format: lamp.fs", "unknown_format"))).toMatch(/Edinburgh Instruments.*as text or CSV/);
    expect(await why(enc('{"doc_id":"x"}'), "a.gsheet", failing("", "unknown_format"))).toMatch(/only a link to a Google Sheet/);
  });
  it("can be text that Excel opens, or a page that came in the place of the file", async () => {
    const page = "<!DOCTYPE html><html><body><p>Sign in to go on</p></body></html>";
    const none = failing("", "unknown_format");
    expect(await why(enc(page), "a.xls", none)).toMatch(/Open it in Excel, save it there/);
    expect(await why(enc(page), "a.csv", none)).toMatch(/web page, and not the file itself/);
    expect(await why(enc("Only words\n"), "a.txt", none)).toMatch(/No columns of numbers were found in this file\. Export the curve itself/);
  });
  it("are explained in plain words, with those of the engine behind", async () => {
    expect(await why(odd, "a.dat", failing("unrecognized file format: a.dat", "unknown_format"))).toBe("ReadError: Quantaplot doesn\u2019t know this kind of file. If it holds a measurement, export that as text or CSV from the program that wrote it, and open that.");
    expect(await why(odd, "a.vms", failing("hamamatsu-vms: corrupt file: no section", "corrupt_file"))).toMatch(/^ReadError: This file is damaged, or of a kind that isn\u2019t known here\. .*\(hamamatsu-vms: no section\)$/);
    expect(await why(odd, "a.spc", failing("spc: corrupt file: header shorter than 512 bytes", "corrupt_file"))).toMatch(/^ReadError: This file ends too early.*cloud storage\. \(spc: header shorter/);
    expect(await why(odd, "a.msw", failing("cary: unsupported feature: no spectrum stores", "unsupported_feature"))).toMatch(/written in a way that can\u2019t be read here.*\(cary: no spectrum stores\)/);
    // the connection is to blame only if the engine never came
    expect(await why(odd, "a.xls", failing("unreachable"))).toMatch(/This file is damaged/);
    expect(await why(odd, "a.dsw", () => Promise.reject(new Error("offline")))).toMatch(/did not load. Check your connection/);
    expect(await why(enc("Only words\n"), "a.txt", () => Promise.reject(new Error("offline")))).toMatch(/No columns of numbers/);
  });
  it("say so when there is no curve in them", async () => {
    const head = ["URL\tchrom://pc/data/x", "Injection Information:", "Data Points\t1501", "Raw Data:", "Time (min)\tStep (s)\tValue (mAU)"];
    expect(await why(enc(head.join("\r\n")), "standard.txt")).toMatch(/No curve was found in this file/);
  });
});

describe("text of which a copy broke off", () => {
  const rows = wave.map((x, i) => `${x.toFixed(1)},${(1 + i / 100).toFixed(4)},${(0.5 + i / 50).toExponential(4)}`);
  const text = `Wavelength (nm),one,two\r\n${rows.join("\r\n")}`;
  const read = async (b: Uint8Array | string, name = "a.csv") => {
    const o = await openFile(typeof b === "string" ? enc(b) : b, name);
    return { left: ("left" in o && o.left) || [], curves: traces(o) };
  };
  const n = wave.length;

  it("is read without its last line, whose last number may have lost its end", async () => {
    expect((await read(text)).left).toEqual([]);
    // the end of the last line, of its last number but one, and of its power of ten
    for (const lost of [12, 14, 3]) {
      const { left, curves } = await read(text.slice(0, -lost));
      expect(curves.map((t) => [t.x.length, t.y[n - 2]])).toEqual([[n - 1, 1.39], [n - 1, 1.28]]);
      expect(left).toEqual(["a.csv: This file ends in the middle of a line, so it may have been cut off. That line was left out, and more may be missing."]);
    }
    // two lines of titles stand above a table that is short
    const few = await read(`Sample 4\nWavelength (nm),one\n${rows.slice(0, 8).map((r) => r.slice(0, 12)).join("\n").slice(0, -7)}`);
    expect([few.curves[0].x.length, few.left.length]).toEqual([7, 1]);
    // a whole one has lines that end like the others, or no column that runs on
    expect((await read(rows.map((r, i) => (i ? r : `${r},9`)).join("\n"))).left).toEqual([]);
    expect((await read(rows.map((r, i) => `${r.split(",")[0]}  ${(i % 5 ? 7.5 : 7).toString().replace(".", ",")}`).join("\n"))).left).toEqual([]);
    // or a sample that ends one reading before the others
    const uneven = await read(["Wavelength (nm),one,Wavelength (nm),two", ...rows.map((r, i) => `${r.slice(0, 12)},${i < n - 1 ? r.slice(0, 12) : ","}`)].join("\n"));
    expect([uneven.left, uneven.curves.map((t) => t.x.length)]).toEqual([[], [n, n - 1]]);
    // but a table that has a comma at the end of each line can be torn like any other
    expect((await read(["Wavelength (nm),one,", ...rows.map((r) => `${r.slice(0, 12)},`)].join("\n").slice(0, -4))).left).toHaveLength(1);
    const counts = `_FILEVERSION=2\n_DRIVE='COUPLED'\n_STEPSIZE=0.5\n_START=20\n_COUNTS\n${Array.from({ length: 8 }, (_, i) => Array.from({ length: i < 7 ? 8 : 5 }, (_, k) => 50 + ((i * 7 + k) % 9)).join(" ")).join("\n")}`;
    const pattern = await read(counts, "a.uxd");
    expect([pattern.left, pattern.curves[0].x.length]).toEqual([[], 61]);
  });
  it("is read up to the zeros that stand in place of its end", async () => {
    const b = enc(text);
    b.fill(0, Math.round(b.length / 2) + 9);
    const { left, curves } = await read(b);
    expect(curves[0].x.length).toBeGreaterThan(n / 2 - 5);
    expect(curves[1].y.at(-1)).toBeCloseTo(0.5 + (curves[1].x.length - 1) / 50, 9);
    expect(left).toEqual([expect.stringMatching(/^a\.csv: \d+% of this file are zeros in place of text, so readings are missing at its end\./)]);
    // after a whole line, they can also be there to fill up the file
    expect((await read(`${text}\r\n${"\0".repeat(200)}`)).left).toEqual([expect.stringMatching(/so readings may be missing at its end\./)]);
    // by hand, the same lines are there, and the same remark
    const leaves = (await leavesOf(b, "a.csv"))!;
    expect(leaves[0].lines.filter((l) => /\d/.test(l))).toHaveLength(curves[0].x.length);
    expect(readBy(leaves, startWith(leaves), "a.csv")[0].warnings).toEqual([expect.stringMatching(/^\d+% of this file are zeros/)]);
  });
  it("is refused where zeros stand among its numbers", async () => {
    const [gap, digit, words] = [enc(text), enc(text), enc(text)];
    gap.fill(0, 300, 400);
    digit[300 + text.slice(300).search(/\d\d\d\d/)] = 0;
    words[10] = 0;
    await expect(read(gap)).rejects.toThrow(/\d% of this file are zeros in place of text, so readings are missing\. That happens when copying or syncing breaks off\. Look for another copy/);
    await expect(read(digit)).rejects.toThrow("Some numbers in this file hold zeros in place of digits, so it is damaged. Look for another copy");
    expect(await leavesOf(gap, "a.csv")).toBeNull();
    const { left, curves } = await read(words);
    expect([left, curves[0].x.length, curves[0].xUnit]).toEqual([[], n, "nm"]);
  });
});

describe("files that say how much they hold", () => {
  const open = async (b: Uint8Array | string, name: string) => openFile(typeof b === "string" ? enc(b) : b, name, async () => engine());
  const said = async (b: Uint8Array | string, name: string) => traces(await open(b, name)).flatMap((t) => t.warnings);
  const short = (all: number, there: number, what = "readings") => `The file says that it has ${all} ${what}, and only ${there} could be read. It may have been cut off.`;
  /** The text without its last lines. */
  const without = (text: string, n: number) => `${text.trimEnd().split("\r\n").slice(0, -n || undefined).join("\r\n")}\r\n`;

  it("tell when readings are missing", async () => {
    const all = C1S.x.length;
    const table = scienta([C1S]);
    expect([await said(without(table, 0), "a.txt"), await said(without(table, 20), "a.txt")]).toEqual([[], [short(all, all - 20)]]);

    const scans = specs([C1S], { scans: 3 }).replace(/# Number of Scans:.*/, `$&\r\n# Values/Curve:       ${all}`);
    const mean = (n: number) => `The file keeps ${n} scans apart. This is their mean.`;
    expect(await said(without(scans, 0), "a.xy")).toEqual([mean(3)]);
    expect(await said(without(scans, 20), "a.xy")).toEqual([mean(2), `One scan has ${all - 20} readings and the others ${all}, so it was left out of the mean.`, short(all, all - 20)]);

    const signal = ["LabVIEW Measurement", "Separator\tTab", "***End_of_Header***", "", "Channels\t1", "Samples\t30", "X0\t0", "Delta_X\t0.5", "***End_of_Header***", "X_Value\tLevel\tComment", ...wave.slice(0, 30).map((v) => `\t${v}`)].join("\r\n");
    expect([await said(without(signal, 0), "a.lvm"), await said(without(signal, 9), "a.lvm")]).toEqual([[], [short(30, 21)]]);

    // two lines of titles, and a tab before every reading
    const curve = ["EXPLAIN", "TAG\tCORPOT", "TITLE\tLABEL\tMade up\tTest", "OCVCURVE\tTABLE\t41", "\tPt\tT\tVf\tVm\tAch", "\t#\ts\tV vs. Ref.\tV\tV", ...wave.map((_, i) => `\t${i}\t${i / 2}\t${(0.1 + i / 1000).toFixed(4)}\t0\t0`)].join("\r\n");
    expect([await said(without(curve, 0), "a.dta"), await said(without(curve, 11), "a.dta")]).toEqual([[], [short(41, 30)]]);

    const many = serSpectra(Array.from({ length: 8 }, () => [1, 2, 3]), 10);
    const [sum] = traces(await open(many.subarray(0, many.length - 12), "a.ser"));
    expect([sum.name, [...sum.y], sum.warnings]).toEqual(["a, sum of 5", [5, 10, 15], [short(8, 5, "spectra")]]);
  });

  it("aren't filled up where their end is lost", async () => {
    const old = xls([["nm", "A"], ...wave.map((x, i): Cell[] => [x, i])]);
    expect(traces(await open(old, "a.xls"))[0].x.length).toBe(41);
    await expect(open(old.subarray(0, 0.7 * old.length), "a.xls")).rejects.toThrow(/ends too early.*Look for another copy/);
    // the third part of the sheet lies beyond the end of the file
    const lost = old.slice();
    lost[512 + 4 * 2] = 200;
    await expect(open(lost, "a.xls")).rejects.toThrow(/ends too early.*Look for another copy/);
    const picture = tiff(64, 64, Array.from({ length: 64 * 64 }, (_, i) => 1 + (i % 200)));
    expect("pictures" in (await open(picture, "a.tif"))).toBe(true);
    await expect(open(picture.subarray(0, 0.7 * picture.length), "a.tif")).rejects.toThrow(/cut short or damaged.*Look for another copy/);
  });

  it("say so where zeros stand in place of their end", async () => {
    const whole = phi([WIDE]);
    expect("left" in (await open(whole, "a.spe"))).toBe(false);
    const zeros = whole.slice().fill(0, whole.length - 3000);
    const o = await open(zeros, "a.spe");
    expect("left" in o && o.left).toEqual([expect.stringMatching(/^a\.spe: The last \d+% of this file are zeros\. .* Look for another copy/)]);
    const picture = mrc(64, 64, Array.from({ length: 64 * 64 }, (_, i) => 1 + (i % 200)), 0.5);
    const p = await open(picture.slice().fill(0, picture.length - 2500), "a.mrc");
    expect("pictures" in p && p.pictures[0].warnings).toEqual([expect.stringMatching(/^The last \d+% of this file are zeros/)]);
  });
});

describe("tables", () => {
  const paste = (rows: Cell[][]) => readPasted(rows.map((r) => r.map((v) => v ?? "").join("\t")).join("\r\n"));
  it("pairs columns that take turns", () => {
    const got = traces(paste([["nm", "PL one", "nm", "PL two"], ...wave.map((x, i): Cell[] => [x, band(500)[i], x + 1, band(550)[i]])]));
    expect(got.map((s) => [s.name, s.x[0]])).toEqual([["one", 400], ["two", 401]].map(([n, x]) => [`PL ${n}`, x]));
    expect(got[0].kind).toBe("emission");
  });
  it("gives a block without an X of its own the X of the block before it", () => {
    const got = traces(paste([[null, "Cell 1", null, null, "Cell 2", null], [null, "Dark", "Light", null, "Dark", "Light"], ...wave.map((x, i): Cell[] => [x / 100 - 5, -i, i, null, 2 * i, 3 * i])]));
    expect(got.map((s) => s.name)).toEqual(["Cell 1, Dark", "Cell 1, Light", "Cell 2, Dark", "Cell 2, Light"]);
    expect(got[3].x[0]).toBe(-1);
    expect(got[3].y[2]).toBe(6);
  });
  it("leaves out columns that only count, and keeps the titles of other quantities", () => {
    const got = traces(paste([["Time (s)", "Index", "Current (A)"], ...wave.map((_, i): Cell[] => [i, i + 1, Math.sin(i)])]));
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ kind: "other", xUnit: "other", xTitle: "Time (s)", yTitle: "Current (A)" });
    expect(got[0].x[3]).toBe(3);
  });
  it("finds two tables one above the other", () => {
    const table = (name: string, at: number): Cell[][] => [["nm", name], ...wave.map((x, i): Cell[] => [x, band(at)[i]])];
    const got = traces(paste([...table("top", 450), [null, null], ...table("bottom", 550)]));
    expect(got.map((s) => [s.name, s.x.length])).toEqual([["top", 41], ["bottom", 41]]);
  });
  it("takes text in one column apart, and refuses words", () => {
    expect(traces(readPasted(wave.map((x, i) => `${x},${band(500)[i]}`).join("\n")))[0].x.length).toBe(41);
    expect(() => readPasted("some words\nand more")).toThrow("No columns");
  });
});

describe("ChemDraw", () => {
  // 4-nitrobenzoate with its sodium, and a wedge
  const ring = Array.from({ length: 6 }, (_, i) => ({ id: 10 + i, x: 100 + 14.4 * Math.sin((i * Math.PI) / 3), y: 100 - 14.4 * Math.cos((i * Math.PI) / 3) }));
  const nodes = [...ring, { id: 20, x: 100, y: 71.2 }, { id: 21, x: 87.5, y: 64, element: 8 }, { id: 22, x: 112.5, y: 64, element: 8, charge: -1, h: 0 }, { id: 23, x: 100, y: 128.8, label: "NO2" }];
  const bonds = [...ring.map((n, i) => ({ a: n.id, b: ring[(i + 1) % 6].id, order: i % 2 ? 1 : 2 })), { a: 10, b: 20 }, { a: 20, b: 21, order: 2 }, { a: 20, b: 22 }, { a: 13, b: 23 }];
  const sodium = { nodes: [{ id: 30, x: 130, y: 60, element: 11, charge: 1, h: 0 }], bonds: [] };
  const alanine = { nodes: [{ id: 40, x: 300, y: 100 }, { id: 41, x: 312.5, y: 107.2 }, { id: 42, x: 325, y: 100, element: 7, h: 2 }, { id: 43, x: 312.5, y: 121.6 }, { id: 44, x: 300, y: 128.8, element: 8 }, { id: 45, x: 325, y: 128.8, element: 8, h: 1 }], bonds: [{ a: 40, b: 41 }, { a: 41, b: 42, display: 6 }, { a: 41, b: 43 }, { a: 43, b: 44, order: 2 }, { a: 43, b: 45 }] };

  it("reads atoms, bonds, charges, labels and wedges", () => {
    const { molecules, warnings } = readChemDraw(cdx([{ nodes, bonds }, sodium, alanine], { text: "alanine", x: 305, y: 150 }));
    expect(warnings).toEqual([]);
    expect(molecules.map((m) => m.name)).toEqual(["", "alanine"]);
    const [salt, acid] = molecules.map((m) => toStructure(OCL, parseMolecule(OCL, m.molfile)));
    expect(salt.atoms.length).toBe(11);
    expect(salt.atoms.filter((a) => a.charge).map((a) => [a.symbol, a.charge])).toEqual([["O", -1], ["Na", 1]]);
    expect(salt.atoms.find((a) => a.custom)?.symbol).toBe("NO2");
    expect(acid.formula).toBe("C3H7NO2");
    expect(acid.bonds.filter((b) => b.stereo).map((b) => b.stereo)).toEqual(["up"]);
    // the page of ChemDraw runs downwards, and so does a figure
    expect(acid.atoms.find((a) => a.symbol === "N")!.y).toBeLessThan(acid.atoms.find((a) => a.symbol === "O")!.y);
    const smiles = parseMolecule(OCL, molecules[1].molfile).toIsomericSmiles();
    expect(smiles).toMatch(/@/);
  });

  it("reads the XML form in the same way", () => {
    const n = alanine.nodes.map((a) => `<n id="${a.id}" p="${a.x} ${a.y}"${"element" in a ? ` Element="${a.element}"` : ""}/>`).join("\n");
    const b = alanine.bonds.map((k, i) => `<b id="${90 + i}" B="${k.a}" E="${k.b}"${"order" in k ? ` Order="${k.order}"` : ""}${"display" in k ? ' Display="WedgeBegin"' : ""}/>`).join("");
    const text = `<?xml version="1.0"?>\n<!DOCTYPE CDXML SYSTEM "http://www.cambridgesoft.com/xml/cdxml.dtd" >\n<CDXML><page><fragment id="1">${n}${b}</fragment><t p="305 150"><s font="3">ala</s><s font="3">nine</s></t></page></CDXML>`;
    const got = readChemDraw(enc(text)).molecules;
    const want = readChemDraw(cdx([alanine])).molecules;
    const smiles = (m: string) => parseMolecule(OCL, m).toIsomericSmiles();
    expect(got[0].name).toBe("alanine");
    expect(smiles(got[0].molfile)).toBe(smiles(want[0].molfile));
  });

  it("is recognised by its content, and says when it holds no structure", async () => {
    expect("drawing" in (await openFile(cdx([alanine]), "a.bin"))).toBe(true);
    await expect(openFile(cdx([]), "a.cdx")).rejects.toThrow("No structure");
    await expect(openFile(cdx([alanine]).slice(0, 200), "a.cdx")).rejects.toThrow(/damaged|No structure/);
  });
});

describe("saved work", () => {
  const work: StoredWork = {
    pictures: [],
    traces: [{ id: 4, name: "Dots_{1}", source: "a.csv", kind: "emission", x: Float64Array.of(400, 500.1, 600), y: Float64Array.of(0.1, NaN, -1e-9), xUnit: "nm", yUnit: "", warnings: ["careful"], visible: true, slot: 2, color: "#aa00ff", recorded: { instrument: "JASCO V-770", scans: 4 } }],
    controls: { log: true, font: "9" },
    view: { group: "photon", unit: "eV", range: [2, 3], normalise: "max", normaliseChosen: true, parked: { ns: { unit: "us", range: [0, 5], log: true, xlabel: "Delay", ylabel: "", marks: "line", xstep: "2", normalise: "max", normaliseChosen: true, controls: { stack: true, spacing: "120" }, gap: { unit: "us", part: [1, 2] } } } },
    structures: [{ name: "dye", named: true, molfile: "x", size: 80, at: { photon: [0.5, 0.25] } }],
    measure: { tool: "peaks" },
  };
  it("comes back as it was", async () => {
    const text = writeWork(work, "0.6.0");
    const opened = await openFile(enc(text), "a.quantaplot");
    const back = readWork("work" in opened ? opened.work : "");
    expect(back.traces[0]).toEqual(work.traces[0]);
    expect(back.controls).toEqual(work.controls);
    expect(back.view).toEqual(work.view);
    expect(back.structures).toEqual(work.structures);
    expect(back.measure).toEqual(work.measure);
    expect(text.split("\n").filter((l) => l.startsWith('{"id"')).length).toBe(1);
  });
  it("says which version wrote it, and when", () => {
    expect(writtenBy(writeWork({ saved: "2027-02-12T10:30:00.000Z", ...work }, "0.35.0"))).toEqual({ version: "0.35.0", at: new Date("2027-02-12T10:30:00.000Z") });
    // before 0.35, and in a file that somebody has edited
    expect(writtenBy(writeWork(work, "0.6.0"))).toEqual({ version: "0.6.0" });
    expect(writtenBy('{"app":"quantaplot","version":"0.35.0","saved":"soon"}')).toEqual({ version: "0.35.0" });
    expect(writtenBy('{"app":"quantaplot"}')).toBeNull();
  });
  it("keeps panels, prepared readings and averages", () => {
    const { x } = work.traces[0];
    const blank = { id: 9, name: "water", kind: "emission" as const, yUnit: "", times: 0.5, x, y: Float64Array.of(1, 1, 1) };
    const panel = (group: string, visible: number[], wide: boolean) => ({ controls: { log: false }, view: { ...work.view, group, aside: undefined }, structures: [], measure: undefined, visible, wide });
    const more: StoredWork = {
      ...work,
      traces: [
        { ...work.traces[0], y: Float64Array.of(0, 2, 4), raw: { x, y: Float64Array.of(1, 2, 3) }, prep: { blank, level: [400, 450], times: 2, smooth: 5, keep: [400, 600] } },
        { ...work.traces[0], id: 5, averaged: [{ name: "one", prep: { blank: { name: "water", times: 1 }, times: 2 } }, { name: "two" }] },
      ],
      panels: [panel("photon", [4], false), panel("time", [], true)],
      active: 1,
      whole: true,
    };
    const back = readWork(writeWork(more, "0.7.0"));
    expect(back.traces).toEqual(more.traces);
    expect(back.panels).toEqual(more.panels);
    expect([back.active, back.whole]).toEqual([1, true]);
  });

  it("looks as it did before the page scaled dots to their first bands", () => {
    const parked = { photon: { unit: "nm" as const, log: false, xlabel: "", ylabel: "", normalise: "max", normaliseChosen: false, controls: { stack: false } } };
    const scaled = (normalise: string, more = {}) => ({ ...work, view: { ...work.view, normalise, normaliseChosen: false, ...more } });
    const chosen = (w: StoredWork, version: string) => readWork(writeWork(w, version)).view.normaliseChosen;
    // the page took the highest points by itself, and would take the first bands now
    expect([chosen(scaled("max"), "0.34.0"), chosen(scaled("max"), "0.35.0")]).toEqual([true, false]);
    // what it chose for other kinds is still what it would choose
    expect([chosen(scaled("none"), "0.34.0"), chosen(scaled("max", { group: "nmr 1H" }), "0.34.0")]).toEqual([false, false]);
    const back = (version: string) => readWork(writeWork(scaled("none", { group: "ns", parked }), version)).view.parked!.photon.normaliseChosen;
    expect([back("0.34.0"), back("0.35.0")]).toEqual([true, false]);
  });

  it("keeps numbers that are zero or below it", () => {
    const { x, y } = work.traces[0];
    // a strong acid of 1 M has a pH of 0, and one of 2 M less
    for (const pH of [0, -0.3, 7]) {
      const prep = { against: { from: "SCE", to: "RHE", shift: 0.241, pH }, whole: 0, level: [-2, 0] as [number, number], times: -1, keep: [-1, 0] as [number, number] };
      expect(readWork(writeWork({ ...work, traces: [{ ...work.traces[0], raw: { x, y }, prep }] }, "0.35.0")).traces[0].prep).toEqual(prep);
    }
  });

  it("falls back to the recorded readings, and to one panel, when the rest is damaged", () => {
    const prepared: StoredWork = { ...work, traces: [{ ...work.traces[0], y: Float64Array.of(2, 4, 6), raw: { x: work.traces[0].x, y: Float64Array.of(1, 2, 3) }, prep: { times: 2 } }], panels: [{ ...work, wide: false, visible: [4] }, { ...work, wide: true, visible: [4] }], active: 1 };
    const change = (f: (w: ReturnType<typeof JSON.parse>) => void) => {
      const w = JSON.parse(writeWork(prepared, "0.7.0"));
      f(w);
      return readWork(JSON.stringify(w));
    };
    const without = change((w) => (w.traces[0].prep = { times: "2", smooth: 4 }));
    expect([...without.traces[0].y]).toEqual([1, 2, 3]);
    expect(without.traces[0].raw).toBeUndefined();
    expect(change((w) => w.traces[0].raw.y.pop())).toMatchObject({ traces: [], lost: ["Trace 1 (Dots_{1}) is damaged in this saved work and can't be shown."] });
    expect(change((w) => (w.panels = [w.panels[0], "x"])).panels).toBeUndefined();
    expect(change((w) => (w.panels[0].visible = [4, "4", null])).panels![0].visible).toEqual([4]);
    expect(change((w) => (w.active = "1")).active).toBe(0);
  });

  it("doesn't trust what it reads", () => {
    const change = (f: (w: ReturnType<typeof JSON.parse>) => void) => {
      const w = JSON.parse(writeWork(work, "0.6.0"));
      f(w);
      return JSON.stringify(w);
    };
    expect(readWork(change((w) => (w.traces[0].color = '"/><script>'))).traces[0].color).toBeUndefined();
    expect(readWork(change((w) => (w.traces[0].kind = "constructor"))).traces[0].kind).toBe("other");
    expect(readWork(change((w) => (w.view.range = [3, 2]))).view.range).toBeUndefined();
    expect(readWork(change((w) => w.traces[0].x.pop())).traces).toEqual([]);
    expect(() => readWork(change((w) => (w.format = 2)))).toThrow("newer version");
    expect(() => readWork('{"app":"quantaplot",')).toThrow("damaged");
    expect(() => readWork("{}")).toThrow("isn't work");
  });

  it("leaves out what is damaged, says what that was, and takes what is whole from a file that broke off", async () => {
    const three = writeWork({ ...work, traces: ["a", "b", "c"].map((name, i) => ({ ...work.traces[0], id: i + 1, name })) }, "0.35.0");
    const opened = async (text: string) => {
      const { work: w, lost } = await openWork(text);
      return [w.traces.map((t) => t.name).join(), w.controls.font, ...lost];
    };
    const damaged = (n: number, name: string) => `Trace ${n} (${name}) is damaged in this saved work and can't be shown.`;
    const [short, end] = [three.slice(0, three.indexOf('"name":"c"') + 60), "The end of this file is missing, so there may have been more in it. Look for another copy of it."];
    expect(await opened(three)).toEqual(["a,b,c", "9"]);
    expect(await opened(three.replace("500.1", "null"))).toEqual(["b,c", "9", damaged(1, "a")]);
    expect(await opened(three.replace(/("name":"b".*?400),/, "$1"))).toEqual(["a,c", "9", damaged(2, "b")]);
    expect(await opened(short)).toEqual(["a,b", "9", damaged(3, "c"), end]);
    expect(await opened(`\ufeff${short.replaceAll("\n", "\r\n")}`)).toEqual(["a,b", "9", damaged(3, "c"), end]);
    expect(await opened(short.slice(0, short.lastIndexOf("\n")))).toEqual(["a,b", "9", end]);
    // with nothing left, or without its settings, it can't be opened
    await expect(openWork(three.slice(0, three.indexOf('"name":"a"') + 60))).rejects.toThrow(damaged(1, "a"));
    await expect(openWork(three.slice(0, 300))).rejects.toThrow("This saved work is damaged and couldn't be read.");
  });
});

it("reads nothing past the end of damaged files", async () => {
  // whatever is cut off, there is an answer or a message, and never another kind of error
  for (const [whole, name] of [[opj(SHEETS, GRAPHS), "a.opj"], [opju(SHEETS, GRAPHS), "a.opju"], [xls(ROWS), "a.xls"], [xlsx(ROWS), "a.xlsx"], [cdx([{ nodes: [{ id: 1, x: 0, y: 0 }, { id: 2, x: 9, y: 9 }], bonds: [{ a: 1, b: 2 }] }]), "a.cdx"]] as const) {
    for (let k = 1; k < 30; k++) {
      const broken = join(whole.slice(0, Math.floor((whole.length * k) / 30)));
      const error = await openFile(broken, name, () => Promise.reject(new Error("no engine here"))).then(() => null, (e: Error) => e);
      // an error that nobody foresaw is the cause of the one with plain words
      expect(error === null || (error.name === "ReadError" && !error.cause), `${name} cut at ${k}/30: ${error?.stack} ${error?.cause}`).toBe(true);
    }
  }
});

describe("damaged files", () => {
  const u16 = (v: number) => [v & 255, v >> 8];
  it("says so for objects nested thousands deep in a ChemDraw file", () => {
    const deep = 9000;
    const b = Uint8Array.from([...enc("VjCD0100"), 4, 3, 2, 1, ...new Array(16).fill(0), ...Array.from({ length: deep }, () => [...u16(0x8002), 1, 0, 0, 0]).flat(), ...new Array(2 * deep + 2).fill(0)]);
    expect(() => readChemDraw(b)).toThrow("This ChemDraw file is damaged");
  });
  it("notices a file in an archive that stops too early", async () => {
    const [name, size] = [enc("a.txt"), [...u16(500), 0, 0]];
    const local = [0x50, 0x4b, 3, 4, 20, 0, ...new Array(12).fill(0), ...size, ...size, 5, 0, 0, 0, ...name, 65, 65, 65];
    const central = [0x50, 0x4b, 1, 2, 20, 0, 20, 0, ...new Array(12).fill(0), ...size, ...size, 5, 0, ...new Array(16).fill(0), ...name];
    const end = [0x50, 0x4b, 5, 6, 0, 0, 0, 0, 1, 0, 1, 0, ...u16(central.length), 0, 0, ...u16(local.length), 0, 0, 0, 0];
    await expect(openZip(Uint8Array.from([...local, ...central, ...end])).read("a.txt")).rejects.toThrow("damaged");
  });
  it("notices that something in an archive was changed", async () => {
    const whole = zipped({ "a.txt": "first", "b.txt": "0.51 0.62" });
    const text = (b: Uint8Array) => openZip(b).text("b.txt");
    expect(await text(whole)).toBe("0.51 0.62");
    const wrong = whole.slice();
    wrong[Buffer.from(whole).indexOf("0.51") + 2] = "7".charCodeAt(0);
    await expect(text(wrong)).rejects.toThrow("damaged");
    // some programs write a zero in place of the checksum
    const sum = Buffer.from(whole).lastIndexOf("b.txt") - 46 + 16;
    expect(await text(wrong.fill(0, sum, sum + 4))).toBe("0.71 0.62");
  });
  it("leaves a loop in the table of an old Office file", () => {
    const b = new Uint8Array(3072);
    const v = new DataView(b.buffer);
    b.set([0xd0, 0xcf, 0x11, 0xe0]);
    v.setUint16(30, 9, true);
    v.setUint16(32, 6, true);
    for (const [at, to] of [[48, 0xfffffffe], [68, 1], [72, 0xfffffff0], [1024 + 508, 1]]) v.setUint32(at, to, true);
    const began = performance.now();
    openCompound(b);
    expect(performance.now() - began).toBeLessThan(200);
  });
});
