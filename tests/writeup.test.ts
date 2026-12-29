import { describe, expect, it } from "vitest";
import { bracketed, docx, onPage, plainText, runs, wordHtml, type Page } from "../src/core/docx";
import { italicName, italicNote, italics, upright } from "../src/core/ink";
import { crc32 } from "../src/core/png";
import type { Table } from "../src/core/tables";
import type { FirstBand } from "../src/core/firstband";
import type { Spectrum } from "../src/core/types";
import { mainFeature, peakReport, peakRows, plainReport, SHOULDER_PLACED, stokesReport, toCheck, valueRows, yieldReport, type Report, type Written } from "../src/core/working";
import { caption, captionLines, fill, methods, tells, type Shown } from "../src/core/writeup";
import { example } from "../src/example";

const trace = (kind: Spectrum["kind"], recorded?: Spectrum["recorded"], xUnit: Spectrum["xUnit"] = "nm") => ({ name: "s", kind, x: xUnit === "cm-1" ? Float64Array.of(400, 4000) : Float64Array.of(300, 800), xUnit, recorded });
const shown = (traces: Shown["traces"], more: Partial<Shown> = {}): Shown => ({ traces, unit: "nm", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [], ...more });
const text = (m: ReturnType<typeof methods>) => m.methods.join("\n");
const CARY = { instrument: "Agilent Cary 60", scan: "300 nm/min", interval: "0.5 nm", averaging: "0.1 s", baseline: true };
const JASCO = { instrument: "JASCO J-810", scan: "100 nm/min", interval: "1 nm", bandwidth: "1 nm", response: "1 s" };

describe("the caption", () => {
  it("names what is plotted and how it was scaled", () => {
    expect(caption(shown([trace("absorption"), trace("emission")], { normalise: "max", strip: true, structures: ["rhodamine 6G"] }))).toBe(
      "Absorption and emission spectra of [sample] in [solvent]. The spectra are normalised to their maxima in the range shown. Emission was excited at [excitation wavelength] nm. The coloured bar shows the wavelengths of visible light. The structure is rhodamine 6G.",
    );
    expect(caption(shown([trace("absorption"), trace("other")]))).toContain("Absorption spectra of [sample]");
    expect(caption(shown([trace("absorption")], { normalise: "at", at: 400 }))).toBe("Absorption spectrum of [sample] in [solvent]. The spectrum is normalised to 1 at 400 nm.");
    expect(caption(shown([trace("absorption"), trace("emission")], { normalise: "area" }))).toContain("The spectra are normalised to unit area in the range shown.");
    // a CD spectrum can be deepest below zero, and what it was divided by is then no maximum
    expect(caption(shown([trace("cd")], { normalise: "max" }))).toContain("The spectrum is normalised to its largest absolute value in the range shown.");
    expect(caption(shown([trace("cd"), trace("absorption")], { normalise: "max" }))).toContain("The spectra are normalised to their maxima in the range shown (for CD, to the largest absolute value).");
    // a decay and its instrument response are two traces, and each has a maximum
    expect(caption(shown([trace("decay", undefined, "ns"), trace("irf", undefined, "ns")], { unit: "ns", normalise: "max" }))).toContain("The traces are normalised to their maxima in the range shown.");
    // readings where no light came through are out of the figure, and didn't count for its scale
    expect(caption(shown([trace("absorption")], { dark: "below 284 nm" }))).toBe("Absorption spectrum of [sample] in [solvent]. Absorbances below 284 nm, where almost no light was transmitted, are off scale.");
    const scaled = shown([trace("absorption"), trace("absorption")], { dark: "below 278 to 291 nm", normalise: "max" });
    expect(caption(scaled)).toBe("Absorption spectra of [sample] in [solvent]. The spectra are normalised to their maxima in the range shown, not counting absorbances below 278 to 291 nm, where almost no light was transmitted.");
    // the caption has said it, so the methods don't
    expect(text(methods(scaled, scaled.traces, [], "1"))).not.toMatch(/normalised|divided by|transmitted/);
    expect(caption(shown([trace("decay", undefined, "ns"), trace("irf", undefined, "ns")]))).toContain("Photoluminescence decay of [sample] in [solvent], with the instrument response function (IRF).");
  });

  it("says which spectra go by their first bands, and where these are", () => {
    const at = (nm: number, shoulder = false): FirstBand => ({ at: nm, ev: 1239.842 / nm, height: 0.2, shoulder });
    const said = (s: Shown) => [caption(s), text(methods(s, s.traces, [], "1"))] as const;
    const one = shown([trace("absorption"), trace("emission")], { normalise: "band", bands: [at(547.93), undefined] });
    expect(said(one)[0]).toContain("The absorption spectrum is normalised to the first absorption band (547.9 nm), and the emission spectrum to its maximum in the range shown.");
    expect(said(one)[1]).not.toMatch(/normalised|Shoulders/);
    expect(said({ ...one, unit: "eV" })[0]).toContain("(2.263 eV)");
    // readings without light are cut off then, but didn't count for anything
    expect(said({ ...one, dark: "below 284 nm" })[0]).toContain("in the range shown. Absorbances below 284 nm, where almost no light was transmitted, are off scale.");
    const powder = { ...trace("absorption"), name: "CdS powder" };
    const many = shown([trace("absorption"), trace("absorption"), powder, trace("emission"), trace("emission")], { normalise: "band", bands: [at(500), at(522, true)], dark: "below 284 nm" });
    expect(said(many)[0]).toContain("The absorption spectra are normalised to their first absorption bands (500.0 and 522.0 nm, where 522.0 nm is a shoulder), and the emission spectra to their maxima in the range shown. CdS powder has no clear first band, so it is normalised to its maximum in the range shown, not counting absorbances below 284 nm, where almost no light was transmitted.");
    // how a shoulder was placed is said once, also where it was measured
    const measured: Written = { result: "", method: [SHOULDER_PLACED] };
    expect(text(methods(many, many.traces, [measured], "1")).split(SHOULDER_PLACED.text)).toHaveLength(2);
    // without any other kind, and with several
    expect(said(shown([trace("absorption"), powder], { normalise: "band", bands: [at(500)] }))[0]).toContain("(500.0 nm). CdS powder has no clear first band, so it is normalised to its maximum in the range shown.");
    expect(said(shown([trace("absorption"), trace("emission"), trace("excitation")], { normalise: "band", bands: [at(500)] }))[0]).toContain("(500.0 nm), and the other spectra to their maxima in the range shown.");
    // a CD spectrum can be deepest below zero
    expect(said(shown([trace("absorption"), trace("cd")], { normalise: "band", bands: [at(500)] }))[0]).toContain("(500.0 nm), and the CD spectrum to its largest absolute value in the range shown.");
    // where none has such a band, all of them go by their maxima
    expect(said(shown([powder, trace("emission")], { normalise: "band", bands: [] }))[0]).toContain("The spectra are normalised to their maxima in the range shown.");
  });

  it("says that simulated data are simulated, whatever is typed as the sample", () => {
    const said = fill(caption(shown(example().slice(0, 2))), { sample: "CdSe", medium: "toluene" });
    expect(said).toContain("simulated");
    expect(said).not.toContain("CdSe");
  });
});

describe("the methods text", () => {
  it("repeats the settings that a file holds", () => {
    expect(text(methods(shown([]), [trace("absorption", CARY)], [], "1"))).toContain(
      "Absorption spectra were recorded on an Agilent Cary 60 spectrophotometer at 300 nm/min, with a data interval of 0.5 nm, an averaging time of 0.1 s and baseline correction by the instrument.",
    );
    expect(text(methods(shown([]), [trace("absorption", CARY), trace("absorption", { ...CARY, scan: "600 nm/min" })], [], "1"))).toContain("at 300 or 600 nm/min");
  });

  it("calls nothing a spectrum that is followed over time or a quantity of its own", () => {
    const curve = (kind: Spectrum["kind"], xTitle?: string, yTitle?: string, more: Partial<Spectrum> = {}) => ({ ...trace(kind, { instrument: "BioLogic VMP3" }, "other"), xTitle, yTitle, ...more });
    const all = (list: Shown["traces"], unit: Shown["unit"] = "other") => [caption(shown(list, { unit, labelled: true })), text(methods(shown(list, { unit }), list, [], "1"))];
    const [charge, how] = all([curve("other", "Time (s)", "Ewe (V)"), curve("other", "Time (s)", "I (mA)")]);
    expect(charge).toBe("Ewe and I against time for [sample]. Numbers on the curves give the positions of the peaks.");
    expect(how).toMatch(/^Ewe and I against time were recorded on a BioLogic VMP3\. \[Say how the samples were held, and at which temperature\.\]\n/);
    for (const s of [charge, how]) expect(s).not.toMatch(/spectr|solvent|path length/i);
    expect(all([curve("other")])[0]).toMatch(/^\[what was measured\] against \[what it depends on\] for \[sample\]\./);
    // on an axis that has a name here
    expect(all([curve("other", undefined, "Photovoltage (V)", { xUnit: "ms" })], "ms")[0]).toMatch(/^Photovoltage against time for \[sample\]\./);
    // light that is followed at one wavelength still goes through a solution in a cell
    const [rate, run] = all([curve("absorption", "Time (min)")]);
    expect(rate).toMatch(/^Absorbance against time for \[sample\] in \[solvent\]\./);
    expect(run).toMatch(/^Absorbance against time was recorded at \[wavelength\] nm on a BioLogic VMP3 spectrophotometer\. Samples were measured in \[solvent\] at \[temperature\], in cells/);
    // over wavelengths it is a spectrum, of whatever it may be
    expect(all([trace("other")], "nm")).toEqual([expect.stringMatching(/^Spectrum of \[sample\] in \[solvent\]\..* bands\.$/), expect.stringMatching(/^Spectra were recorded on \[instrument\]\. .*path length/)]);
  });

  it("describes CD and absorption from one scan in one sentence", () => {
    const t = text(methods(shown([]), [trace("cd", JASCO), trace("absorption", JASCO), trace("ht", JASCO)], [], "1"));
    expect(t).toContain("Absorption and CD spectra were recorded on a JASCO J-810 CD spectrometer at 100 nm/min, with a bandwidth of 1 nm, a response time of 1 s and a data interval of 1 nm.");
    expect(t.match(/J-810/g)).toHaveLength(1);
  });

  it("makes nothing up: without details there are gaps and no numbers", () => {
    for (const kind of ["absorption", "emission", "excitation", "cd", "g", "transmittance", "reflectance", "decay", "irf", "other"] as const) {
      const t = trace(kind, undefined, kind === "decay" || kind === "irf" ? "ns" : "nm");
      const said = `${caption(shown([t]))} ${text(methods(shown([t]), [t], [], "VERSION"))}`;
      expect(said).toMatch(/\[/);
      expect(said.replace(/\[[^\]]*\]/g, "")).not.toMatch(/\d|undefined|NaN/);
    }
  });

  it("leaves the hyphens in the names of samples alone", () => {
    const [abs, em] = example().map((s, i) => ({ ...s, name: `CdSe-540${i ? " em" : ""}` }));
    const rows = [abs, em].map((s) => mainFeature(s, peakRows(s, false))!.feature);
    const written = [peakReport(abs, rows[0], false)!, peakReport(em, rows[1], false)!, stokesReport(abs, rows[0], em, rows[1])!].map((r) => r.written);
    const { results } = methods(shown([abs, em]), [abs, em], written, "1");
    expect(results).toHaveLength(3);
    for (const r of results) expect(r).toMatch(/^CdSe-540/);
    expect(results.join(" ")).not.toContain("CdSe\u2212540");
  });

  it("says each method once, and numbers its sources in order", () => {
    const [abs, em] = example();
    const rows = [abs, em].map((s) => mainFeature(s, peakRows(s, false))!.feature);
    const written = [peakReport(abs, rows[0], false)!, peakReport(em, rows[1], false)!, stokesReport(abs, rows[0], em, rows[1])!].map((r) => r.written);
    const m = methods(shown([abs, em], { unit: "eV", rescaled: true, normalise: "max" }), [abs, em], written, "1");
    expect(m.results).toHaveLength(3);
    const stokes = /^Emission \(simulated\): Stokes shift of (\d+) meV \((\d+) cm\^\{\u22121\}\), from the absorption peak of Absorption \(simulated\) at ([\d.]+) eV \(562\.7 nm\) to the emission maximum at ([\d.]+) eV on the energy scale \(587\.1 nm on the wavelength scale\)\.$/.exec(m.results[2])!;
    // whoever checks the sentence with a calculator finds the same shift
    const [, shift, wave, from, to] = stokes.map(Number);
    expect(Math.round(1000 * (from - to))).toBe(shift);
    expect(Math.abs((from - to) * 8065.54 - wave)).toBeLessThan(1);
    expect(text(m).match(/Peak positions were taken/g)).toHaveLength(1);
    expect(m.sources).toHaveLength(1);
    expect(text(m)).toContain("on the new axis (Jacobian conversion).^{1}");
    expect(text(m)).not.toMatch(/\^\{[02-9]\}(?!\/)(?=[ .]|$)/);
  });

  it("puts what was typed into the gaps, and leaves the others", () => {
    expect(fill("[sample] in [solvent] at [temperature]", { sample: "CdSe", medium: "  " })).toBe("CdSe in [solvent] at [temperature]");
  });
});

describe("the path length", () => {
  const [a, b] = ["Dye 2 uM", "Dye 4 uM"].map((name): Spectrum => ({ ...trace("absorption"), name, source: "", warnings: [], y: Float64Array.of(0.1, 0.2), yUnit: "" }));
  const line = (from: Spectrum[]): Written => ({ result: "", method: [], path: 0.5, from });
  const said = (measured: Written[]) => /in cells with a path length of (.*?)\.(?=\s|$)/.exec(text(methods(shown([a, b]), [a, b], measured, "1")))?.[1];

  it("isn't asked for again once a measurement took one for all of the samples", () => expect([said([]), said([line([a, b])]), said([line([a])])]).toEqual(["[path length]", "0.5 cm", "[path length]"]));
});

describe("the wavelength of excitation", () => {
  const light = (name: string, more: Partial<Spectrum> = {}): Spectrum => ({ name, source: "", warnings: [], kind: "emission", x: Float64Array.from({ length: 201 }, (_, i) => 500 + i), y: Float64Array.from({ length: 201 }, (_, i) => Math.exp(-(((i - 100) / 25) ** 2))), xUnit: "nm", yUnit: "cps", ...more });
  const yieldOf = (sample: Spectrum, reference: Spectrum, excitation?: number) =>
    yieldReport({ sample: [{ emission: sample, absorbance: 0.05 }], reference: [{ emission: reference, absorbance: 0.05 }], excitation, background: false, n: 1.33, nRef: 1.33, phiRef: 0.5 }).written;
  const [a, b, dye] = [light("A"), light("B"), light("Dye")];
  const all = (list: Spectrum[], measured: ReturnType<typeof yieldOf>[]) => `${captionLines(shown(list), measured).map((l) => l.text).join(" ")}\n${text(methods(shown(list), list, measured, "1"))}`;

  it("isn't asked for again once it was typed for a quantum yield", () => {
    expect(all([a, dye], [])).toContain("Emission was excited at [excitation wavelength] nm.");
    const said = all([a, dye], [yieldOf(a, dye, 480)]);
    expect(said).toContain("Emission was excited at 480 nm.");
    expect(said).toContain("with excitation at 480 nm and slits of");
    expect(said).not.toContain("[excitation wavelength]");
  });

  it("is asked for only of the spectra that nobody has said it of", () => {
    const said = all([a, b, dye], [yieldOf(a, dye, 480)]);
    expect(said).toContain("Emission was excited at 480 nm (B at [excitation wavelength] nm).");
    expect(said).toContain("with excitation at 480 nm (B at [excitation wavelength] nm) and slits of");
  });

  it("is the one in the files where they say it, for the yield too", () => {
    const [x, y] = [light("A", { fixed: 470 }), light("Dye", { fixed: 470 })];
    expect(all([x, y], [yieldOf(x, y)]).match(/excit\w+ at 470 nm/g)).toHaveLength(3);
    expect(all([x, y], [yieldOf(x, y, 480)])).toContain("Emission was excited at 470 nm.");
    expect(yieldOf(x, light("Dye", { fixed: 480 })).method[0].text).toContain("[excitation wavelength]");
  });

  it("goes with that of detection for excitation spectra, which is asked for as well", () => {
    expect(all([light("A", { kind: "excitation", fixed: 610 })], [])).toContain("with detection at 610 nm and slits of [slit widths]");
    expect(all([light("A", { kind: "excitation" })], [])).toContain("with detection at [detection wavelength] nm and slits of [slit widths]");
  });

  it("is doubted where two were typed for one spectrum", () => {
    const doubts = (measured: ReturnType<typeof yieldOf>[]) => methods(shown([]), [], measured, "1").lines.results.map((p) => p[0].doubts);
    expect(doubts([yieldOf(a, dye, 480), yieldOf(b, dye, 480)])).toEqual([undefined, undefined]);
    const [first, second] = doubts([yieldOf(a, dye, 480), yieldOf(b, dye, 500)]);
    expect(first).toEqual(["This takes 480 nm as the excitation of Dye, and another answer in this text takes 500 nm. One of them is wrong."]);
    expect(second![0]).toContain("500 nm as the excitation of Dye, and another answer in this text takes 480 nm");
    const inner = light("A", { prep: { inner: { name: "Dots", path: 1, cell: 1, fixed: 470 } } } as Partial<Spectrum>);
    expect(doubts([yieldOf(inner, dye, 480)])[0]![0]).toContain("its correction for the inner filter effect takes 470 nm");
  });
});

describe("what there is to doubt", () => {
  const DOUBT = "The band is cut off at 610 nm.";
  const report: Report = { results: [{ name: "Quantum yield", value: "66%" }], steps: ["\u03a6 = 0.66"], cautions: [DOUBT], sources: [], written: { result: "s: quantum yield of 66%.", method: [] } };

  it("stands with its number in the text, and once for each result", () => {
    const { lines } = methods(shown([]), [], [{ ...report.written, doubts: [DOUBT, DOUBT] }, report.written], "1");
    expect(lines.results).toEqual([[{ text: "s: quantum yield of 66%.", doubts: [DOUBT] }], [{ text: "s: quantum yield of 66%." }]]);
  });

  it("is numbered with the table that a sentence speaks of, and those that were measured one by one share a table", () => {
    const table = { title: "Results for 2 samples (peaks).", head: ["Sample", "Peak (nm)"], rows: [["A", "560.0"], ["B", "\u2014"]] };
    const many: Written = { result: "The results for 2 samples (peaks) are listed in Table [number].", table, method: [] };
    const single = (name: string): Written => ({ ...report.written, result: `${name}: quantum yield of 66%.`, values: valueRows(name, report) });
    const told = (measured: Written[]) => methods(shown([]), [], measured, "1");
    // one result has its sentence, and needs no table
    expect(told([single("A")])).toMatchObject({ tables: [], results: ["A: quantum yield of 66%."] });
    expect(told([many])).toMatchObject({ tables: [table], results: ["The results for 2 samples (peaks) are listed in Table 1."] });
    const all = told([single("A"), single("B"), many, { ...many, table: { ...table, title: "Another." } }]);
    expect(all.tables.map((t) => t.title)).toEqual(["Results for 2 samples (peaks).", "Another.", "Measured values."]);
    expect(all.tables[2]).toMatchObject({ head: ["Sample", "Quantity", "Value"], rows: [["A", "Quantum yield", "66%"], ["B", "Quantum yield", "66%"]] });
    expect(all.results.slice(2)).toEqual(["The results for 2 samples (peaks) are listed in Table 1.", "The results for 2 samples (peaks) are listed in Table 2.", "The measured values are listed in Table 3."]);
    // a value keeps its remark
    expect(valueRows("A", { ...report, results: [{ name: "Peak", value: "562.7 nm", note: "2.203 eV" }] })).toEqual([["A", "Peak", "562.7 nm (2.203 eV)"]]);
    // and says of what it is, where the page has that beside it
    const rows = (...results: Report["results"]) => valueRows("A", { ...report, results }).map((r) => r.slice(1).join(": "));
    expect(rows({ name: "Stokes shift", value: "93 meV" }, { name: "In wavelength", value: "24.4 nm" }, { name: "Intercept", value: "2" })).toEqual(["Stokes shift: 93 meV", "Stokes shift, in wavelength: 24.4 nm", "Intercept: 2"]);
    expect(rows({ name: "Diameter", value: "4.12 nm" }, { name: "By another curve", value: "4.3 nm", note: "see the working" })).toEqual(["Diameter: 4.12 nm", "Diameter, by another curve: 4.3 nm"]);
  });

  it("goes with a caption that tells the number, and with no other", () => {
    const own = "Tauc plot of s, with a band gap of 2.413 eV (E_{g}^{2}).";
    expect(tells(own, ["2.41 \u00b1 0.01 eV"])).toBe(true);
    expect(tells(own, ["2.52 eV", "2"])).toBe(false);
    expect(captionLines(shown([], { own, doubts: [DOUBT] }))[0]).toEqual({ text: own, doubts: [DOUBT] });
    const two = captionLines([shown([], { letter: "a", own, doubts: [DOUBT] }), shown([trace("absorption")], { letter: "b" })]);
    expect(two.map((l) => [l.text.slice(0, 4), l.doubts])).toEqual([["(a) ", [DOUBT]], ["(b) ", undefined]]);
  });

  it("stands behind the result when its working is copied, and before the steps", () => {
    expect(plainReport("s", report).split("\n")).toEqual(["s", "Quantum yield: 66%", toCheck(DOUBT), "", "1. \u03a6 = 0.66"]);
  });
});

describe("Word", () => {
  const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  const page: Page = {
    png: PNG, widthCm: 8.3, heightCm: 6.3, alt: 'A "plot" & more',
    caption: runs("Spectra of CuInS_{2} <dots> in [solvent]\u0000."),
    sections: [{ heading: "Results", paragraphs: [runs("757 cm^{\u22121} & \u03bb^{2}/hc, J = 8.1 Hz")] }],
    sources: [{ text: "A. Author, J. Test, 2020, 1, 2", url: "https://doi.org/10.1000/a?b=1&c=2" }],
  };

  /** Unpack a zip archive that was not compressed, checking every length and checksum. */
  function unzip(b: Uint8Array): Map<string, Uint8Array> {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const end = b.length - 22;
    expect(v.getUint32(end, true)).toBe(0x06054b50);
    const out = new Map<string, Uint8Array>();
    let at = v.getUint32(end + 16, true);
    for (let i = 0; i < v.getUint16(end + 10, true); i++) {
      expect(v.getUint32(at, true)).toBe(0x02014b50);
      const [crc, size, name, local] = [v.getUint32(at + 16, true), v.getUint32(at + 24, true), v.getUint16(at + 28, true), v.getUint32(at + 42, true)];
      const path = new TextDecoder().decode(b.subarray(at + 46, at + 46 + name));
      expect(v.getUint32(local, true)).toBe(0x04034b50);
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const data = b.subarray(start, start + size);
      expect(crc32(data)).toBe(crc);
      out.set(path, data);
      at += 46 + name;
    }
    expect(at).toBe(end);
    return out;
  }

  /** Tags that are left open or closed twice. */
  function unbalanced(xml: string): string[] {
    const open: string[] = [];
    for (const [, close, name, self] of xml.matchAll(/<(\/?)([\w:]+)(?:\s+[\w:]+="[^"<]*")*\s*(\/?)>/g)) {
      if (self) continue;
      if (!close) open.push(name);
      else if (open.pop() !== name) return [name];
    }
    return open;
  }

  it("splits text into runs", () => {
    expect(runs("a_{2}b^{\u22121} [gap] c")).toEqual([{ text: "a" }, { text: "2", script: "sub" }, { text: "b" }, { text: "\u22121", script: "super" }, { text: " " }, { text: "[gap]", gap: true }, { text: " c" }]);
    // the J of a coupling constant is slanted, and no other
    expect(runs("(d, J = 8.1 Hz) J. Chem.").filter((r) => r.italic)).toEqual([{ text: "J", italic: true }]);
    // brackets that belong to a name are no gap
    const named = bracketed('"[Ru(bpy)_{3}]Cl_{2} em","benzo[a]pyrene"');
    expect(runs("[Ru(bpy)_{3}]Cl_{2} and benzo[a]pyrene in [solvent]", named).filter((r) => r.gap || r.script)).toEqual([{ text: "3", script: "sub" }, { text: "2", script: "sub" }, { text: "[solvent]", gap: true }]);
  });

  it("slants the symbols of quantities, and neither units, labels, numbers nor functions", () => {
    const formulas: [string, string][] = [
      ["E_{1/2} = (E_{pa} + E_{pc})/2", "~{E}_{1/2} = (~{E}_{pa} + ~{E}_{pc})/2"],
      ["f = 1 \u2212 10^{\u2212A}", "~{f} = 1 \u2212 10^{\u2212}^~{A}"],
      ["v^{b}", "~{v}^~{b}"],
      ["q = 4\u03c0 sin \u03b8/\u03bb", "~{q} = 4\u03c0 sin ~{\u03b8}/~{\u03bb}"],
      ["\u03a3B\u03c4^{2}/\u03a3B\u03c4", "\u03a3~{B\u03c4}^{2}/\u03a3~{B\u03c4}"],
      ["\u03c4\u0393(2/\u03b2)/\u0393(1/\u03b2)", "~{\u03c4}\u0393(2/~{\u03b2})/\u0393(1/~{\u03b2})"],
      ["\u03c4_{m}e^{3\u03c3\u00b2/2}", "~{\u03c4}_{m}e^{3}^~{\u03c3}^{\u00b2/2}"],
      ["A = \u2212log_{10}T", "~{A} = \u2212log_{10}~{T}"],
    ];
    for (const [formula, marked] of formulas) {
      expect(italics(formula)).toBe(marked);
      // what is marked already stays as it is, and without the marks it is the same formula as before
      expect(italics(marked)).toBe(marked);
      expect(upright(marked).replace("^{\u2212}^{A}", "^{\u2212A}").replace("^{3}^{\u03c3}^{\u00b2/2}", "^{3\u03c3\u00b2/2}")).toBe(formula);
    }
    expect(runs("~{E}_{1/2} at ~{v}^~{b}")).toEqual([
      { text: "E", italic: true }, { text: "1/2", script: "sub" }, { text: " at " }, { text: "v", italic: true }, { text: "b", script: "super", italic: true },
    ]);
  });

  it("slants the symbol in the name of a value for a table", () => {
    const names = ["Overlap ~{J}", "Overlap integral ~{J}", "Constant ~{C}", "Diffusion coefficient ~{D}", "Fast molecules, ~{D}", "Spread of ln ~{k}", "Slope against \u221a~{v}", "ln ~{A}", "~{g} at 450 nm", "2~{\u03b8}", "~{d}",
      "~{\u03c4}_{1}", "Reduced ~{\u03c7}^{2}", "~{R}^{2}", "Half-wave potential ~{E}_{1/2}", "|~{E}_{p} \u2212 ~{E}_{p/2}|", "Peak separation \u0394~{E}_{p}", "p~{K}_{a}", "~{K}_{d}", "Rate constant ~{k}^{0}", "~{R}_{0}", "~{n}_{1}", "Capacitance behind ~{Q}_{2}",
      "Uptake at ~{p}/~{p}_{0} = 0.950", "Mean pore diameter, 4~{V}/~{A}"];
    for (const name of names) expect(italicName(upright(name))).toBe(name);
    // chemical elements, compounds, labels and words are none
    for (const name of ["C", "O", "K", "C 1s", "O 1s, oxide", "N_{2}", "D_{2}O", "C_{60}", "C_{3}N_{4}", "CO_{2}", "MoS_{x}", "\u03b1-Fe_{2}O_{3}", "Cu K\u03b1", "\u03c0\u2013\u03c0* satellite", "Width of a line", "Sample A", "Component 1", "As a mass"]) expect(italicName(name)).toBe(name);
    expect(italicNote("0.91 (n_{1} = 0.93, R^{2} = 0.999)")).toBe("0.91 (~{n}_{1} = 0.93, ~{R}^{2} = 0.999)");
    // these stand for a singlet and for square metres
    for (const value of ["s", "12 m^{2}/g", "3 \u00d7 10^{\u22125} cm^{2}/s"]) expect(italicNote(value)).toBe(value);
  });

  it("writes a file with a picture, a numbered caption and marked gaps", () => {
    const files = unzip(docx(page, new Date("2027-02-12T10:30:00.000Z")));
    expect([...files.keys()][0]).toBe("[Content_Types].xml");
    expect(files.get("word/media/figure.png")).toEqual(PNG);
    const xml = Object.fromEntries([...files].filter(([n]) => /xml|rels/.test(n)).map(([n, d]) => [n, new TextDecoder().decode(d)]));
    for (const x of Object.values(xml)) {
      expect(unbalanced(x)).toEqual([]);
      expect(x.replace(/<[^<>]*>/g, "")).not.toMatch(/[<>\u0000]|&(?!amp;|lt;|gt;|quot;)/);
    }
    expect(xml["docProps/core.xml"]).toContain(">2027-02-12T10:30:00Z</dcterms:created>");
    const doc = xml["word/document.xml"];
    expect(doc).toContain('w:instr=" SEQ Figure \\* ARABIC "');
    expect(doc).toContain('cx="2988000" cy="2268000"'); // 8.3 by 6.3 cm, at 360,000 to the cm
    expect(doc).toContain('<w:highlight w:val="yellow"/></w:rPr><w:t xml:space="preserve">[solvent]');
    expect(doc).toContain('<w:vertAlign w:val="subscript"/></w:rPr><w:t xml:space="preserve">2<');
    expect(doc).toContain('<w:rPr><w:i/></w:rPr><w:t xml:space="preserve">J<');
    expect(wordHtml(page, "")).toContain("/hc, <i>J</i> = 8.1 Hz");
    // italics and a script at once
    const law = { ...page, caption: runs("~{i}_{pa} rises as ~{v}^~{b}, and ~{f} = 1 \u2212 10^{\u2212}^~{A}") };
    const inFile = new TextDecoder().decode(unzip(docx(law)).get("word/document.xml"));
    expect(inFile).toContain('<w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">i</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="subscript"/></w:rPr><w:t xml:space="preserve">pa<');
    expect(inFile).toContain('<w:r><w:rPr><w:i/><w:vertAlign w:val="superscript"/></w:rPr><w:t xml:space="preserve">b<');
    expect(wordHtml(law, "")).toContain("<i>i</i><sub>pa</sub> rises as <i>v</i><sup><i>b</i></sup>, and <i>f</i> = 1 \u2212 10<sup>\u2212</sup><sup><i>A</i></sup>");
    expect(plainText(law)).toContain("Figure 1. ipa rises as v^b, and f = 1 \u2212 10^\u2212A");
    for (const id of doc.matchAll(/r:embed="(\w+)"/g)) expect(xml["word/_rels/document.xml.rels"]).toContain(`Id="${id[1]}"`);
    for (const style of doc.matchAll(/<w:pStyle w:val="(\w+)"/g)) expect(xml["word/styles.xml"]).toContain(`w:styleId="${style[1]}"`);
  });

  it("copies the same as HTML and as plain text", () => {
    const html = wordHtml(page, "QUJD");
    expect(html).toContain('style="width:235.28pt;height:178.58pt"');
    expect(html).toContain("SEQ Figure");
    expect(html).toContain("CuInS<sub>2</sub> &lt;dots&gt;");
    expect(wordHtml({ ...page, caption: [{ text: "[Check: E" }, { text: "g", script: "sub", gap: true }] }, "")).toMatch(/<span style="background:yellow;mso-highlight:yellow"><sub>g<\/sub><\/span>/);
    expect(plainText(page)).toContain("Figure 1. Spectra of CuInS2 <dots> in [solvent]");
    expect(plainText(page)).toContain("757 cm^\u22121");
    const words = wordHtml({ ...page, widthCm: 0, heightCm: 0, caption: [] }, "");
    expect(words).not.toMatch(/<img|Figure/);
  });

  describe("a table under the results", () => {
    const table: Table = {
      title: "Results for 2 samples (lifetime).", head: ["Sample", "~{\u03c4}_{1} (ns)", "~{k}_{r} (\u03bcs^{\u22121})"],
      rows: [["[Ru(bpy)_{3}]Cl_{2} & <dye>", "13.00 \u00b1 0.02", "1.679 \u00d7 10^{5}"], ["B", "\u2014"]],
      doubts: ["For all: the end was cut off."], remarks: ["", "Far from the others: \u03c4_{1}."],
    };
    const text = runs("The results are listed in Table 1, not in Table 2.");
    const listed = (more: Partial<Table> = {}): Page => ({ ...page, sections: [{ heading: "Results", paragraphs: [text], tables: [{ ...table, ...more }] }], sources: [] });
    const inside = (p: Page) => new TextDecoder().decode(unzip(docx(p)).get("word/document.xml"));
    const words = (x: string) => x.replace(/<[^>]*>/g, "");

    it("is a real one in the file, with its parts in the order that Word asks for", () => {
      const doc = inside(listed());
      expect(unbalanced(doc)).toEqual([]);
      const [tbl] = /<w:tbl>.*<\/w:tbl>/s.exec(doc)!;
      expect(tbl).toMatch(/^<w:tbl><w:tblPr><w:tblW [^>]*\/><w:tblBorders><w:top [^>]*\/><w:bottom [^>]*\/><\/w:tblBorders><\/w:tblPr><w:tblGrid>(<w:gridCol [^>]*\/>){3}<\/w:tblGrid><w:tr>/);
      const rows = [...tbl.matchAll(/<w:tr>.*?<\/w:tr>/gs)].map(([r]) => [...r.matchAll(/<w:tc>.*?<\/w:tc>/gs)].map(([c]) => c));
      expect(rows.map((r) => r.length)).toEqual([3, 3, 3]);
      // a cell has its width first, then its lines and how it stands, and ends with a paragraph
      for (const c of rows.flat()) expect(c).toMatch(/^<w:tc><w:tcPr><w:tcW [^>]*\/>(<w:tcBorders>.*<\/w:tcBorders><w:vAlign [^>]*\/>)?<\/w:tcPr><w:p>.*<\/w:p><\/w:tc>$/s);
      expect(rows.map((r) => r.map(words))).toEqual([["Sample", "\u03c41 (ns)", "kr (\u03bcs\u22121)"], ["[Ru(bpy)3]Cl2 &amp; &lt;dye&gt;", "13.00 \u00b1 0.02", "1.679 \u00d7 105"], ["B", "\u2014", ""]]);
      expect(rows[1][2]).toContain('<w:vertAlign w:val="superscript"/></w:rPr><w:t xml:space="preserve">5<');
      // the brackets of a name are no gap, and what there is to check is yellow
      expect(tbl).not.toContain("w:highlight");
      const notes = doc.slice(doc.indexOf("</w:tbl>"));
      expect(words(notes)).toBe("[Check: For all: the end was cut off.][Check: B: Far from the others: \u03c41.]");
      expect(notes.match(/<w:r><w:rPr><w:highlight w:val="yellow"\/>/g)).toHaveLength(notes.match(/<w:r>/g)!.length);
      // nothing follows a table that ends the file but a paragraph, which Word can't do without
      expect(inside(listed({ doubts: [], remarks: [] }))).toMatch(/<\/w:tbl><w:p\/><w:sectPr>/);
    });

    it("is the one that the text names, whatever number Word gives it", () => {
      const doc = inside(listed());
      const [, mark] = /<w:bookmarkStart w:id="1" w:name="(_Ref\d+)"\/>/.exec(doc)!;
      expect(doc).toContain(`<w:fldSimple w:instr=" REF ${mark} \\h "><w:r><w:t xml:space="preserve">Table 1<`);
      expect(doc).toContain('w:instr=" SEQ Table \\* ARABIC "');
      expect(doc.match(/ REF /g)).toHaveLength(1);
      expect(words(doc)).toContain("listed in Table 1, not in Table 2.");
      const html = wordHtml(listed(), "");
      expect(html).toContain(`<a name="${mark}">Table `);
      expect(html).toContain(` REF ${mark} \\h `);
      // tables from two figures don't get mixed up when both are pasted into one document
      expect(inside(listed({ rows: [["C", "1.0", "2"], ["B"]] }))).not.toContain(mark);
    });

    it("fits on the page, and the widest column gives way first", () => {
      const widths = (t: Partial<Table>) => [...inside(listed({ ...t, remarks: [] })).matchAll(/<w:gridCol w:w="(\d+)"/g)].map((m) => Number(m[1]));
      const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
      expect(sum(widths({}))).toBeLessThan(9751);
      const [name, long] = widths({ head: ["Sample", "Value"], rows: [["Dots 2 h", "word ".repeat(80)]] });
      expect(name).toBe(260 + 88 * 8);
      expect(sum([name, long])).toBeLessThanOrEqual(9751);
      const wide = { head: Array.from({ length: 14 }, (_, i) => `Column ${i}`), rows: [Array.from({ length: 14 }, () => "13.00 \u00b1 0.02")] };
      expect(sum(widths(wide))).toBeLessThanOrEqual(9751);
      expect(inside(listed({ ...wide, remarks: [] }))).toContain('w:pStyle w:val="TableTextSmall"');
    });

    it("goes along when the results are copied, for Word and as plain text", () => {
      const html = wordHtml(listed(), "");
      expect(html.match(/<table/g)).toHaveLength(1);
      expect(html).toContain("1.679 \u00d7 10<sup>5</sup>");
      expect(html).toContain("[Ru(bpy)<sub>3</sub>]Cl<sub>2</sub> &amp; &lt;dye&gt;</p>");
      expect(html).toContain('<span style="background:yellow;mso-highlight:yellow">[Check: For all: the end was cut off.]</span>');
      expect(plainText(listed())).toContain("Table 1. Results for 2 samples (lifetime).\nSample\t\u03c41 (ns)\tkr (\u03bcs^\u22121)\n[Ru(bpy)3]Cl2 & <dye>\t13.00 \u00b1 0.02\t1.679 \u00d7 10^5\nB\t\u2014\n[Check: For all");
    });
  });

  it("makes a figure that is wider than the page fit, and says so", () => {
    expect(onPage({ widthCm: 8.3, heightCm: 6.3 })).toEqual({ width: 8.3, height: 6.3, shrunk: false });
    const wide = onPage({ widthCm: 34.4, heightCm: 10 });
    expect([wide.width, wide.height, wide.shrunk]).toEqual([expect.closeTo(17.2), expect.closeTo(5), true]);
  });
});
