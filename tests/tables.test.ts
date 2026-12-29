import { describe, expect, test } from "vitest";
import { packPicture, pictureOf, unpackPicture } from "../src/core/pack";
import { fileName, scaledTitle, unlike } from "../src/core/labels";
import type { Picture } from "../src/core/microscopy";
import { sweepsApart } from "../src/core/sweeps";
import type { Spectrum } from "../src/core/types";
import { openFile, readPasted, type Opened } from "../src/readers";
import { readBy, freshWay, leafOfText } from "../src/readers/byhand";
import { isPosition, kindOf, takeTurns, unitOf } from "../src/readers/columns";
import { elapsedIn, marksIn } from "../src/readers/numbers";
import { asShown, shownBy } from "../src/readers/shown";
import { openZip } from "../src/readers/zip";
import { xls, xlsx, zipped, type Cell, type Styled } from "./make";

/* What tables say about themselves: units, times, marks between thousands, and which column belongs to which. */

const all = (o: Opened): Spectrum[] => ("traces" in o ? o.traces : "collection" in o ? o.collection.sets.flatMap((s) => s.offers.map((q) => q.read())) : []);
const engine = async (): Promise<never> => { throw new Error("not needed"); };
const file = async (text: string, name = "a.csv") => all(await openFile(new TextEncoder().encode(text), name, engine));
const book = async (rows: Cell[][]) => all(await openFile(xlsx(rows), "a.xlsx", engine));
const rows = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
const bell = (i: number, at: number, wide: number) => Math.exp(-(((i - at) / wide) ** 2));
const ends = (t: Spectrum) => [t.x[0], t.x[t.x.length - 1]];

describe("units that a title gives", () => {
  const table = (x: string, y: string, from: number, step: number, n = 200) => file([`${x},${y}`, ...rows(n, (i) => `${(from + i * step).toFixed(4)},${(1 + 50 * bell(i, n / 2, 9)).toFixed(4)}`)].join("\n"));

  test("lengths of waves in \u03bcm and \u00e5ngstr\u00f6m become nm, and energies in meV eV", async () => {
    for (const [title, from, step, unit, first, last] of [
      ["Wavelength (\u00b5m)", 2.5, 0.1, "nm", 2500, 22400],
      ["Wavelength (\u03bcm)", 2.5, 0.1, "nm", 2500, 22400],
      ["Wavelength (\u00c5)", 4000, 10, "nm", 400, 599],
      ["Energy (meV)", 1000, 5, "eV", 1, 1.995],
      ["Energy (eV)", 1, 0.01, "eV", 1, 2.99],
    ] as const) {
      const [t] = await table(title, "Intensity", from, step);
      expect([title, t.xUnit, t.xUnitGuessed === true, ...ends(t).map((v) => Number(v.toFixed(6)))]).toEqual([title, unit, false, first, last]);
    }
  });

  test("counts against keV are X-rays, and an absorption at an edge is one in eV", async () => {
    const [x] = await table("Energy (keV)", "Counts", 0, 0.05);
    expect([x.kind, x.xUnit, ...ends(x)]).toEqual(["edx", "keV", 0, 9.95]);
    const [e] = await table("Energy (keV)", "Absorption", 7, 0.005);
    expect([e.kind, e.xUnit, ...ends(e)]).toEqual(["absorption", "eV", 7000, 7995]);
  });

  test("a chromatogram in seconds is shown in minutes", async () => {
    const [s] = await table("Retention time (s)", "Signal (mAU)", 0, 1, 601);
    expect([s.kind, s.xUnit, ...ends(s)]).toEqual(["chrom", "min", 0, 10]);
    const [m] = await table("Retention time (min)", "Signal (mAU)", 0, 0.01, 601);
    expect([m.kind, ...ends(m)]).toEqual(["chrom", 0, 6]);
  });

  test("ppm is a shift only where the title is one of shifts", () => {
    expect(["ppm", "\u03b4 (ppm)", "Chemical shift (ppm)", "1H (ppm)", "13C / ppm", "f1 (ppm)", "Shift [ppm]", "delta/ppm"].map(unitOf)).toEqual(Array(8).fill("ppm"));
    expect(["Concentration (ppm)", "Cu (ppm)", "Pb [ppm]", "CO2 (ppm)", "Dose (ppm)", "Chemical shift (Hz)"].map(unitOf)).toEqual(Array(6).fill(null));
  });

  test("a calibration in ppm is no NMR spectrum", async () => {
    const text = "Concentration (ppm),Absorbance\n0,0.002\n1,0.051\n2,0.101\n5,0.252\n10,0.498\n20,0.990\n";
    const [t] = await file(text);
    expect([t.kind, t.xUnit, t.xTitle, ...t.x]).toEqual(["absorption", "other", "Concentration (ppm)", 0, 1, 2, 5, 10, 20]);
  });

  test("sizes, and energies in other units, are not positions of light", async () => {
    expect(["Diameter (nm)", "Size (nm)", "Thickness (nm)", "Distance (\u00c5)", "Energy (kJ/mol)", "Energy (kcal/mol)"].map(unitOf)).toEqual(Array(6).fill(null));
    const [t] = await table("Thickness (nm)", "Signal", 200, 2);
    expect([t.xUnit, t.xTitle]).toEqual(["other", "Thickness (nm)"]);
    const [e] = await table("Energy (kJ/mol)", "Absorbance", 150, 3);
    expect([e.xUnit, e.xTitle]).toEqual(["other", "Energy (kJ/mol)"]);
  });

  test("Cd is cadmium, and CD is not", () => {
    expect(["CD", "CD (mdeg)", "cd", "Circular dichroism", "CD (deg cm2 dmol-1)"].map(kindOf)).toEqual(Array(5).fill("cd"));
    expect(["Cd (mg/L)", "Cd", "Luminance (cd/m2)"].map(kindOf)).toEqual(["other", "other", "emission"]);
    expect(["Absorbance", "Abs", "Abs.", "abs_1", "Absorption (a.u.)", "Absoprtion"].map(kindOf)).toEqual(Array(6).fill("absorption"));
    expect(["Absorptance (%)", "Absolute irradiance", "Absolute emission intensity"].map(kindOf)).toEqual(["other", "emission", "emission"]);
  });

  test("\u201cem\u201d beside a sample is its emission, and beside a wavelength where the light was read", () => {
    expect(["Dots A em", "dots_em", "Em", "S1 em 2", "qd_PL"].map(kindOf)).toEqual(Array(5).fill("emission"));
    expect(["em 520", "dots_em_520 nm", "SEM", "stem", "Temp"].map(kindOf)).toEqual(Array(5).fill("other"));
  });

  test("a molar CD and an absorption coefficient keep their own titles", async () => {
    const [cd] = await table("Wavelength (nm)", "CD (deg cm2 dmol-1)", 400, 1);
    const [plain] = await table("Wavelength (nm)", "CD (mdeg)", 400, 1);
    const [eps] = await table("Wavelength (nm)", "Molar absorption coefficient (M-1 cm-1)", 400, 1);
    const [abs] = await table("Wavelength (nm)", "Absorbance", 400, 1);
    expect([cd, plain, eps, abs].map(scaledTitle)).toEqual(["CD (deg cm2 dmol-1)", undefined, "Molar absorption coefficient (M-1 cm-1)", undefined]);
    // they can't share an axis with the others
    expect([unlike([cd, plain]), unlike([eps, abs]), unlike([plain, plain])]).toEqual([true, true, false]);
  });

  test("the absorption of fluorescein or of a plate isn't an absolute emission", async () => {
    const kinds = async (...heads: string[]) => (await Promise.all(heads.map((h) => table("Wavelength (nm)", h, 400, 1)))).map(([t]) => t.kind);
    expect(await kinds("Abs Fluorescein 2 \u00b5M", "Abs. Fluorescein", "Abs plate 1")).toEqual(["absorption", "absorption", "absorption"]);
    expect(await kinds("Abs. fluorescence", "Absolute PL", "Abs fluor.", "Absolute intensity")).toEqual(["emission", "emission", "emission", "emission"]);
  });

  test("how much is dissolved doesn't make an absorbance a molar one", async () => {
    const says = async (head: string) => (await table("Wavelength (nm)", head, 400, 1)).map((t) => [t.kind, scaledTitle(t)])[0];
    for (const head of ["Dye 10 \u00b5mol/L Abs", "Abs 0.1 mol/L", "Abs, 0.1 mol dm-3", "Abs 2 mol\u00b7L\u207b\u00b9", "Abs 10 \u00b5M - day 2"]) expect([head, ...(await says(head))]).toEqual([head, "absorption", undefined]);
    for (const head of ["Abs (L mol-1 cm-1)", "Abs (10^3 L/mol/cm)", "Abs (10^3 mol-1 dm3 cm-1)", "Absorption coefficient (M\u207b\u00b9 cm\u207b\u00b9)", "Abs (M-1)"]) expect([head, ...(await says(head))]).toEqual([head, "absorption", head]);
  });
});

describe("which column belongs to which", () => {
  const wavy = (i: number, a = 1) => (0.1 + 0.01 * Math.sin(7 * i * a)).toFixed(4);
  const kinetics = rows(30, (i): number[] => [i, Number(wavy(i)), Number((1 - Math.exp(-i / 8)).toFixed(4)), Number(wavy(i, 3))]);
  const names = ["Time (min)", "Control", "Sample A", "Sample B"];

  test("a time and three samples aren't two pairs", async () => {
    for (const found of [await file([names, ...kinetics].map((r) => r.join(",")).join("\n")), await book([names, ...kinetics])]) {
      expect(found.map((t) => [t.name, t.xTitle, t.x.length, t.x[29]])).toEqual(names.slice(1).map((n) => [n, "Time (min)", 30, 29]));
    }
  });

  test("samples with positions of their own still are", async () => {
    const pairs = rows(40, (i): number[] => [400 + i, Number(bell(i, 20, 6).toFixed(4)), 402 + i, Number(bell(i, 25, 6).toFixed(4))]);
    for (const head of [["A", "", "B", ""], ["X1", "Y1", "X2", "Y2"], ["", "", "", ""]]) {
      const text = [...(head[0] ? [head.join(",")] : []), ...pairs.map((r) => r.join(","))].join("\n");
      expect((await file(text)).map((t) => t.x[0])).toEqual([400, 402]);
    }
    expect(takeTurns(["x_a", "y_a", "x_b", "y_b"], [0, 1, 2, 3].map((c) => pairs.map((r) => r[c])))).toBe(true);
    // without titles, steps of another size show that the third column is a reading
    expect(takeTurns(["", "", "", ""], [0, 1, 2, 3].map((c) => kinetics.map((r) => r[c])))).toBe(false);
  });

  test("a reading that only rises stays one, whatever its unit", async () => {
    const head = ["Time (min)", "Peak (nm)", "FWHM (nm)", "Cu (ppm)"];
    const grown = rows(10, (i): number[] => [5 * i, 520 + 4 * i, Number((30 + Math.sin(i)).toFixed(1)), Number((50 - 3 * i).toFixed(1))]);
    for (const found of [await file([head, ...grown].map((r) => r.join(",")).join("\n")), await book([head, ...grown])]) expect(found.map((t) => t.name)).toEqual(head.slice(1));
    expect((await book([["Concentration (mM)", "Peak wavelength (nm)"], ...rows(10, (i): Cell[] => [i, 520 + 2 * i])])).map((t) => t.y[9])).toEqual([538]);
  });

  test("the same positions in another unit are no reading", async () => {
    const nm = rows(60, (i) => 400 + i);
    const [t, ...more] = await file(["Wavelength (nm),Photon energy (eV),Absorbance", ...nm.map((v, i) => `${v},${(1239.84 / v).toFixed(3)},${wavy(i)}`)].join("\n"));
    expect([t.kind, more.length]).toEqual(["absorption", 0]);
    expect(isPosition("Energy (eV)", nm.map((v) => 1239.84 / v), "Wavelength (nm)", nm)).toBe(true);
    // the band of the emission rises with the light that excites it, but isn't it
    expect(isPosition("Emission peak (nm)", nm.map((v) => 500 + v / 10), "Excitation wavelength (nm)", nm)).toBe(false);
    expect(isPosition("d (\u00c5)", nm.map((v) => 100 / v), "2theta", nm)).toBe(false);
    expect(isPosition("No.", nm, "2theta", nm)).toBe(true);
  });

  test("a time that was rounded, or typed twice, is still the first column", async () => {
    const rounded = rows(60, (i): Cell[] => [Math.round((i * 5) / 6) / 10, Number((1 - Math.exp(-i / 15)).toFixed(4)), Number(wavy(i))]);
    const found = await book([["Time (min)", "Product", "Reference"], ...rounded]);
    expect(found.map((t) => [t.name, t.xTitle, t.x.length])).toEqual([["Product", "Time (min)", 60], ["Reference", "Time (min)", 60]]);
  });
});

describe("times of a clock", () => {
  const clock = (s: number) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  test("they are the positions where nothing else is", async () => {
    const logged = await file(["Time,Temperature (\u00b0C),pH", ...rows(60, (i) => `${clock(36_000 + 30 * i)},${(20 + 0.3 * i).toFixed(1)},${(7 - 0.03 * i).toFixed(2)}`)].join("\n"));
    expect(logged.map((t) => [t.name, t.xTitle, ...ends(t)])).toEqual([["Temperature (\u00b0C)", "Time (min)", 0, 29.5], ["pH", "Time (min)", 0, 29.5]]);
    const [one, ...more] = await file(["Time\tAbsorbance", ...rows(60, (i) => `${clock(30 * i)}\t${(0.5 + 0.01 * (i % 7)).toFixed(2)}`)].join("\n"), "a.txt");
    expect([one.kind, one.xTitle, ...ends(one), more.length]).toEqual(["absorption", "Time (min)", 0, 29.5, 0]);
  });

  test("decimal commas, and a date in a column of its own", async () => {
    const [t] = await file(["Datum;Zeit;Temperatur;Feuchte", ...rows(60, (i) => `04.03.2026;${clock(84_600 + 60 * i).replace(/^24:/, "0:")};${(20 + 0.5 * (i % 9)).toFixed(1).replace(".", ",")};${(50 - 0.1 * i).toFixed(1).replace(".", ",")}`)].join("\n"));
    expect([t.x[30], t.x[59], t.y[1]]).toEqual([30, 59, 20.5]); // past midnight too
  });

  test("a workbook keeps them as parts of a day", async () => {
    const at = (s: number): Styled => ({ v: s / 86_400, as: "clock" });
    const cells = rows(40, (i): Cell[] => [at(5400 * i), 0.1 + 0.01 * (i % 5), 0.2 + 0.02 * i]);
    for (const b of [xlsx([["Time", "A1", "A2"], ...cells]), xls([["Time", "A1", "A2"], ...cells])]) {
      const found = all(await openFile(b, "a.xls", engine));
      expect(found.map((t) => [t.name, t.xTitle, ...ends(t)])).toEqual([["A1", "Time (h)", 0, 58.5], ["A2", "Time (h)", 0, 58.5]]);
    }
    const days = await book([["Date", "Size"], ...rows(10, (i): Cell[] => [{ v: 46_000 + 7 * i, as: "date" }, 100 + 3 * (i % 4)])]);
    expect([days[0].xTitle, ...ends(days[0])]).toEqual(["Time (days)", 0, 63]);
    // but names of samples can look like dates
    const named = await book([["Sample name", "Size"], ...rows(10, (i): Cell[] => [`${1 + i}/3/11`, 100 + 3 * (i % 4)])]);
    expect(named[0].cells?.[1]).toEqual({ name: "2/3/11", values: [103] });
  });

  test("two numbers can be minutes and seconds, and that is told", async () => {
    const text = (head: string) => [`${head},A,B`, ...rows(20, (i) => `${Math.floor(i / 2)}:${i % 2 ? "30" : "00"},${0.5 + 0.1 * (i % 3)},${0.2 + 0.1 * (i % 4)}`)].join("\n");
    const [t] = await file(text("Time"));
    expect([...ends(t), t.xTitle]).toEqual([0, 570, "Time (s)"]);
    expect(t.warnings.join()).toContain("Times such as 0:30 were read as minutes and seconds.");
    const [h] = await file(text("Time (h:mm)"));
    expect([...ends(h), h.xTitle, h.warnings.length]).toEqual([0, 570, "Time (min)", 0]);
  });

  test("single columns", () => {
    expect(elapsedIn(["11:59 pm", "12:01 am", "12:05 am"])).toMatchObject({ since: [0, 120, 360], unit: "s" });
    expect(elapsedIn(["01/02/2026", "02/02/2026", "13/02/2026"])).toMatchObject({ since: [0, 1, 12], unit: "days" });
    expect(elapsedIn(["2026-01-02 10:00", "2026-01-03 09:00", "2026-01-05 10:00"])).toMatchObject({ since: [0, 23, 72], unit: "h" });
    expect(elapsedIn(["a", "b", "10:00"])).toBeNull();
  });

  test("a table read by hand has them too", () => {
    const leaves = [leafOfText(["Time\tpH", ...rows(20, (i) => `${clock(60 * i)}\t${7 + (i % 3)}`)].join("\n"))];
    const [t] = readBy(leaves, freshWay(leaves, 0, "\t"), "a.txt");
    expect([t.xTitle, ...ends(t)]).toEqual(["Time (min)", 0, 19]);
  });
});

describe("cells that show something else than they hold", () => {
  test("85 % is 85 in a chart and in a curve", async () => {
    const pct = (v: number): Styled => ({ v, as: "percent" });
    const table: Cell[][] = [["Sample", "PLQY (%)"], ["A", pct(0.85)], ["B", pct(0.42)], ["C", pct(0.61)]];
    for (const b of [xlsx(table), xls(table)]) expect(all(await openFile(b, "a.xls", engine))[0].cells?.map((c) => c.values[0])).toEqual([85, 42, 61]);
    const [t] = await book([["Wavelength (nm)", "Transmittance (%)"], ...rows(50, (i): Cell[] => [400 + i, pct(Number((0.9 - 0.6 * bell(i, 25, 5)).toFixed(4)))])]);
    expect([t.yUnit, t.y[0], t.y[25]]).toEqual(["%", 90, 30]);
  });

  test("and in a text", async () => {
    const [t] = await file(["Time (min),Conversion (%)", ...rows(12, (i) => `${5 * i},${(100 * (1 - Math.exp(-i / 4))).toFixed(2)}%`)].join("\n"));
    expect([t.yTitle, t.x.length, t.y[4]]).toEqual(["Conversion (%)", 12, 63.21]);
    // titles keep theirs, as they are names
    expect((await file(["Time (min),5%,10%,20%", ...rows(12, (i) => `${i},${i % 3},${i % 4},${i % 5}`)].join("\n"))).map((s) => s.name)).toEqual(["5%", "10%", "20%"]);
  });

  test("formats", () => {
    expect([shownBy(10), shownBy(21), shownBy(14), shownBy(22), shownBy(2)]).toEqual(["percent", "clock", "date", "both", undefined]);
    expect(["0.0%", "[h]:mm:ss", "dd/mm/yyyy", "yyyy-mm-dd hh:mm", '0.00" s"', "General", "0.00E+00", "#,##0", "[Red]0.0"].map((c) => shownBy(170, c))).toEqual(["percent", "clock", "date", "both", undefined, undefined, undefined, undefined, undefined]);
    expect([asShown(1.5, "clock"), asShown(46_000.25, "both"), asShown(0.0000115741, "clock"), asShown(0.5, undefined)]).toEqual(["36:00:00", "2025-12-09 6:00:00", "0:00:01", 0.5]);
  });
});

describe("formulas that were never worked out", () => {
  const blank = async (from: number) => {
    const zip = openZip(xlsx([["Wavelength (nm)", "Raw", "Corrected"], ...rows(60, (i): Cell[] => [400 + i, 1 + i / 7, 2 + i / 7])]));
    const parts: Record<string, string> = {};
    for (const name of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/worksheets/sheet1.xml", "xl/sharedStrings.xml", "xl/styles.xml"]) parts[name] = (await zip.text(name))!;
    parts["xl/worksheets/sheet1.xml"] = parts["xl/worksheets/sheet1.xml"].replace(/<c r="([A-C])(\d+)" s="1"><v>[^<]*<\/v><\/c>/g, (m, c, r) => ("ABC".indexOf(c) >= from ? `<c r="${c}${r}"><f>B${r}+1</f></c>` : m));
    return openFile(zipped(parts), "a.xlsx", engine);
  };
  test("are told", async () => {
    const [t, ...more] = all(await blank(2));
    expect([t.name, more.length]).toEqual(["Raw", 0]);
    expect(t.warnings).toEqual(["60 cells of this sheet have formulas without a result, so they were left out. Open the workbook in Excel or LibreOffice and save it there, which calculates them."]);
  });
  test("also where nothing else is left", async () => {
    await expect(blank(0)).rejects.toThrow(/No columns to plot were found in this workbook\. 180 cells have formulas without a result/);
  });
});

describe("thousands", () => {
  test("small whole numbers beside them show where the mark stands", () => {
    expect(marksIn([["987", "1,234", "12,345"]], "\t")).toEqual({ decimal: ["."], unsure: { text: "1,234", as: "." } });
    expect(marksIn([["987", "12", "5", "1,234", "12,345"]], "\t")).toEqual({ decimal: ["."] });
    // whole numbers of four digits have no mark, so it stands before decimals
    expect(marksIn([["1234", "1,234", "2,345"]], ";").decimal).toEqual([","]);
  });

  test("whole numbers as large as the others lost the zeros at their end", async () => {
    const many: [string[], number[]][] = [[["6", "5.613", "5.251", "4.912", "4.596"], [6, 5.613, 5.251, 4.912, 4.596]], [["100", "99.123", "98.456", "97", "96.012", "95"], [100, 99.123, 98.456, 97, 96.012, 95]]];
    for (const [cells, numbers] of many) {
      const table = (sep: string, mark = ".") => ["Time (h)" + sep + "Mass (%)", ...cells.map((c, i) => 6 * i + sep + c.replace(".", mark))].join("\n");
      for (const [how, traces] of [["commas", await file(table(","), "a.csv")], ["tabs", await file(table("\t"))], ["semicolons", await file(table(";", ","), "a.csv")], ["copied", all(readPasted(table("\t")))]] as const) {
        expect([how, ...traces.map((t) => [...t.y])]).toEqual([how, numbers]);
        // only where commas part the cells there is no doubt
        expect([how, /Numbers such as/.test(traces[0].warnings.join())]).toEqual([how, how !== "commas"]);
      }
    }
    // counts on both sides of the first thousand
    expect(marksIn([["230", "870", "1.520", "45.600", "250.120", "912", "88"]], ",")).toEqual({ decimal: [","] });
  });

  test("what is copied from Excel is read as this computer writes it, and that is told", () => {
    const [t] = all(readPasted("Sample\tCounts\r\nBlank\t987\r\nA\t1,234\r\nB\t12,345\r\n"));
    expect(t.cells?.map((c) => c.values[0])).toEqual([987, 1234, 12345]);
    const [c] = all(readPasted(["Molar mass (g/mol)\tArea", ...[1050, 2300, 5400, 9900, 21_300, 52_000, 98_000, 210_000].map((v) => `${v.toLocaleString("en-IE")}\t${(2 * v).toLocaleString("en-IE")}`)].join("\r\n")));
    expect([...c.x, c.y[7]]).toEqual([1050, 2300, 5400, 9900, 21_300, 52_000, 98_000, 210_000, 420_000]);
    expect(c.warnings.join()).toContain("Numbers such as 1,050 were read as 1050, with the comma between the thousands. If it is a decimal comma");
    expect(marksIn([["1,050", "2,300"]], "\t", ",")).toEqual({ decimal: [","], unsure: { text: "1,050", as: "," } });
  });

  test("a run goes on past its first thousand", async () => {
    const y = (i: number) => 1500 * bell(i, 700, 20) + 300 * bell(i, 300, 10);
    for (const lang of ["en-US", "de-DE"]) {
      const n = (v: number) => v.toLocaleString(lang, { minimumFractionDigits: 6, maximumFractionDigits: 6 });
      const [t] = await file(`URL\tchrom://x\nInjection Information:\nName\tS\nVolume (\u00b5l)\t10\nSignal Unit\tmAU\nRaw Data:\nTime (min)\tStep (s)\tValue (mAU)\n${rows(1200, (i) => `${n(i * 0.01)}\tn.a.\t${n(y(i))}`).join("\n")}`, "run.txt");
      expect([t.kind, t.x.length, Math.max(...t.y)]).toEqual(["chrom", 1200, 1500]);
    }
  });
});

describe("what the titles don\u2019t settle", () => {
  test("commas inside the numbers and between them are told", async () => {
    const [t] = await file(`Wavelength (nm),Absorbance\n${rows(50, (i) => `${300 + i},5,0,${100 + i}`).join("\n")}`);
    expect(t.warnings.join()).toContain("There are 2 titles over 4 columns of whole numbers. If commas stand inside the numbers as well as between them, the columns are wrong.");
    const [u] = await file(`Wavelength (nm),Absorbance\n${rows(50, (i) => `${300 + i},${100 + i}`).join("\n")}`);
    expect(u.warnings.join()).not.toContain("titles over");
  });
  test.each([
    ["decimal commas in the readings alone", "Wavelength (nm),Absorbance", (i: number) => `${300 + i},0,${String(500 + i).padStart(4, "0")}`, "There are 2 titles over 3 columns of whole numbers."],
    ["thousands", "Wavelength (nm),Intensity", (i: number) => `${300 + i},${i < 20 ? 900 + i : `1,0${30 + i}`}`, "There are 2 titles over 3 columns of whole numbers."],
    ["thousands with decimals", "Wavelength (nm),Intensity", (i: number) => `${300 + i},1,0${30 + i}.5`, "\u201c030.5\u201d looks like the end of a number."],
    ["no titles", "", (i: number) => `${300 + i},0,0,${String(500 + i).padStart(4, "0")}`, "\u201c0500\u201d looks like the end of a number."],
  ])("also with %s", async (_, titles, row, sign) => {
    const [t] = await file(`${titles && `${titles}\n`}${rows(50, row).join("\n")}`);
    expect(t.warnings.join()).toContain(`${sign} If commas stand inside the numbers as well as between them, the columns are wrong.`);
  });
  test("three samples, and dates in columns, raise no doubt", async () => {
    for (const text of [`Wavelength (nm),A,B\n${rows(50, (i) => `${300 + i},5,0${100 + i}`).join("\n")}`, rows(50, (i) => `${i},03,05,${100 + i}`).join("\n")]) {
      expect((await file(text)).flatMap((t) => t.warnings).join()).not.toContain("commas stand inside");
    }
  });

  test("a temperature without a unit that begins at 298 may be in kelvin", async () => {
    const run = (title: string, from: number) => file(`${title},Weight (%)\n${rows(200, (i) => `${from + 4 * i},${(100 - 40 / (1 + Math.exp((100 - i) / 5))).toFixed(2)}`).join("\n")}`);
    const [t] = await run("Temperature", 298);
    expect([t.kind, t.x[0], t.warnings.length]).toEqual(["tga", 298, 1]);
    expect(t.warnings[0]).toContain("It begins at 298, which would be room temperature in kelvin.");
    expect((await run("Temperature", 25))[0].warnings).toEqual([]);
    const [k] = await run("Temperature (K)", 298);
    expect([Math.round(k.x[0]), k.warnings.length]).toEqual([25, 0]);
  });
});

describe("what stands below or beside", () => {
  const scan = (k: number, n = 300) => rows(n, (i) => `${200 + 5 * i},${(k * (50 + 100 * bell(i, 100, 6))).toFixed(1)}`).join("\n");

  test("a short table under a long one is told", async () => {
    const [t] = await file(`Wavelength (nm),Absorbance\n${scan(1, 100)}\n\nConc (mM),Abs\n${rows(6, (i) => `${i},${0.1 * i}`).join("\n")}`);
    expect(t.warnings).toEqual(["Another table in this file was not read. It has 6 rows and begins in line 104."]);
    const o = all(readPasted("Sample\tPLQY (%)\nA\t85\nB\t42\nC\t61\n\n\n\nSample\tLifetime (ns)\nA\t20\nB\t12\n"));
    expect(o[0].warnings.join()).toContain("Another table with names was not read. It is at row 9.");
  });

  test("scans one below the other aren't sorted into one", async () => {
    for (const [head, unit] of [["Raman shift (cm-1)", "raman"], ["Wavelength (nm)", "nm"]]) {
      const [t] = await file(`${head},Intensity\n${[1, 1.05, 0.97].map((k) => scan(k)).join("\n")}`);
      expect([t.xUnit, t.sweeps?.length, t.sweeps?.[1].x.length]).toEqual([unit, 3, 300]);
      // each is a trace of its own
      expect(sweepsApart(t).map((s) => [s.name, s.loop, s.x.length, Math.round(Math.max(...s.y))])).toEqual([["a (scan 1)", undefined, 300, 150], ["a (scan 2)", undefined, 300, 158], ["a (scan 3)", undefined, 300, 146]]);
    }
    const [d] = await file(`Time (us),Counts\n${[1, 2].map((k) => rows(400, (i) => `${(0.1 * i).toFixed(1)},${Math.round(1000 * k * Math.exp(-i / 80))}`).join("\n")).join("\n")}`);
    expect([d.kind, d.sweeps?.length, d.sweeps?.[1].x[1]]).toEqual(["decay", 2, 100]);
  });

  test("one row without a position is left out, and not half of the table", async () => {
    const [t, ...more] = await file(["Wavelength (nm),Absorbance", ...rows(100, (i) => `${i === 40 ? "" : 400 + i},${(1 + bell(i, 40, 2)).toFixed(4)}`)].join("\n"));
    expect([t.x.length, t.kind, more.length]).toEqual([99, "absorption", 0]);
    expect(t.warnings.join()).toContain("left out: \u201c,2.0000\u201d");
  });

  test("every run of a balance is read, with the names over them", async () => {
    const loss = (n: number, at: number) => rows(n, (i): number[] => [30 + 2 * i, Number((100 - 95 / (1 + Math.exp(-(i - at) / 6))).toFixed(4))]);
    const head = ["Temperature (\u00b0C)", "Weight (%)"];
    const text = [["PLA"], head, ...loss(300, 160), [""], ["PLA + clay"], head, ...loss(250, 180)].map((r) => r.join(",")).join("\n");
    expect((await file(text)).map((t) => [t.name, t.kind, t.x.length, t.x[0]])).toEqual([["PLA", "tga", 300, 30], ["PLA + clay", "tga", 250, 30]]);
    const found = await book([head, ...loss(200, 100), [], head, ...loss(200, 130)] as Cell[][]);
    expect(found.map((t) => [t.name, t.x.length, Math.round(t.y[115])])).toEqual([["a 1", 200, 12], ["a 2", 200, 93]]);
  });

  test("a remark between the rows of a balance is told, and so is a mark that could be meant both ways", async () => {
    const curve = rows(100, (i) => `${30 + 5 * i}\t${(9.876 - 8 / (1 + Math.exp(-(i - 50) / 6))).toFixed(3).replace(".", ",")}`);
    const [t] = await file(["Temperature (\u00b0C)\tWeight (mg)", ...curve.slice(0, 50), "gas switched to air", ...curve.slice(50)].join("\n"), "a.txt");
    expect(t.warnings.join()).toMatch(/Numbers such as 9,8\d\d were read as 98\d\d, with the comma between the thousands/);
    expect(t.warnings.join()).toContain("left out: \u201cgas switched to air\u201d");
  });
});

test("saved work keeps the other channels of a scan", async () => {
  const data = Float32Array.from({ length: 64 }, (_, i) => i);
  const p = { id: 1, name: "a", source: "a.spm", width: 8, height: 8, data, unit: "nm", pixel: 1, recorded: { method: "AFM" }, warnings: [], look: { black: 0, white: 63, gamma: 1, invert: false }, search: { eager: 0, split: true, noClumps: true }, particles: [], lines: [], spots: [], zUnit: "nm", channel: "Height", others: [{ channel: "Phase", zUnit: "\u00b0", width: 8, height: 8, data: data.map((v) => -v) }] } as unknown as Picture;
  const packed = JSON.parse(JSON.stringify(await packPicture(p)));
  const back = await unpackPicture(pictureOf(packed, 0));
  expect(back.others?.map((l) => [l.channel, l.zUnit, l.data.length, l.data[63]])).toEqual([["Phase", "\u00b0", 64, -63]]);
  packed.others[0].zlib = packed.others[0].zlib.slice(0, 12);
  const hurt = await unpackPicture(pictureOf(packed, 0));
  expect([hurt.others, hurt.warnings]).toEqual([undefined, ["Another channel of this picture is damaged in the saved work, and was left out."]]);
});

describe("the name of a file", () => {
  test("keeps what a name says, without what a computer refuses", () => {
    expect(["Spectra CdSe/ZnS, 10 mg/L", "XPS Ti^{3+} in TiO_{2}", "Decays QD_1.5h*?", "Infrared a:\\b\u0001.", "\u0394E 5\u00b0C"].map(fileName)).toEqual(["Spectra CdSe-ZnS, 10 mg-L", "XPS Ti3+ in TiO2", "Decays QD_1.5h", "Infrared a-b", "\u0394E 5\u00b0C"]);
    expect(fileName(`Spectra ${"long ".repeat(40)}`).length).toBeLessThanOrEqual(60);
  });
});
