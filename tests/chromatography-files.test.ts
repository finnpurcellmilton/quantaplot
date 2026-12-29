import { describe, expect, test } from "vitest";
import { runPeaks } from "../src/core/chromatogram";
import { folderOf, runFiles, toldApart } from "../src/readers/chromatography";
import { openFile, type Opened } from "../src/readers";
import type { Engine } from "../src/readers/openreadout";
import type { Spectrum } from "../src/core/types";
import { caption, methods, type Shown } from "../src/core/writeup";
import { engine } from "./engine";
import { andi, chemstation, run } from "./make-runs";
import { xlsx } from "./make";

const bytes = (s: string) => new TextEncoder().encode(s);
const tracesOf = (o: Opened): Spectrum[] => {
  if ("traces" in o) return o.traces;
  if ("collection" in o) return o.collection.sets.flatMap((s) => s.offers.map((q) => q.read()));
  throw new Error("nothing to plot");
};
const made = run([{ t: 2, area: 300, sigma: 0.04 }, { t: 3.5, area: 150, sigma: 0.05 }], { to: 5 });

describe("the exchange format of chromatographs", () => {
  test("a run comes with its time in minutes, its detector and the peaks of the instrument", async () => {
    const peaks = [{ t: 2, from: 1.8, to: 2.25, area: 299, height: 49.8 }, { t: 3.5, from: 3.3, to: 3.8, area: 149, height: 19.9 }];
    const b = andi({ sample: "Blend 3", detector: "DAD1 A, Sig=254,4 Ref=360,100", unit: "mAU", separation: "liquid chromatography", step: 0.2, y: Array.from(made.y), peaks });
    const [s, ...more] = tracesOf(await openFile(b, "SIGNAL01.cdf", engine));
    expect(more).toEqual([]);
    expect(s).toMatchObject({ name: "Blend 3", kind: "chrom", xUnit: "min", yUnit: "mAU", channel: "254 nm", recorded: { separation: "HPLC", detector: "diode array at 254 nm" } });
    expect(s.x.length).toBe(made.x.length);
    expect(s.x.at(-1)).toBeCloseTo(5, 3);
    expect(s.integrated!.map((p) => [p.t, p.from, p.to, p.area].map((v) => Number(v!.toFixed(2))))).toEqual([[2, 1.8, 2.25, 299], [3.5, 3.3, 3.8, 149]]);
  });

  test("volts become microvolts", async () => {
    const b = andi({ sample: "Gas", detector: "FID", unit: "Volts", separation: "gas chromatography", step: 0.2, y: Array.from(made.y, (v) => v / 1e6) });
    const [s] = tracesOf(await openFile(b, "gas.cdf", engine));
    expect([s.yUnit, s.recorded?.separation, s.recorded?.detector]).toEqual(["\u03bcV", "GC", "FID"]);
    expect(Math.max(...s.y)).toBeCloseTo(Math.max(...made.y), 2);
  });
});

describe("files of ChemStation", () => {
  const y = Array.from(made.y, (v) => Math.round(1000 * v));
  const versions = ["30", "81", "130", "179", "181"] as const;

  test("whole files of every version open with their times", async () => {
    for (const version of versions) {
      const [s] = tracesOf(await openFile(chemstation(version, y), "DAD1A.ch", engine));
      expect([version, s.x.length, s.warnings]).toEqual([version, y.length, []]);
      expect(s.x[600]).toBeCloseTo((600 * 200) / 60000, 6);
      expect(s.y[600]).toBeCloseTo(y[600], 6);
    }
    // a detector with steps of its own is no reason for doubt where the file ends as it should
    expect(tracesOf(await openFile(chemstation("130", y, { step: 291.2 }), "DAD1A.ch", engine))[0].warnings).toEqual([]);
  });

  test("the readings of a copy that broke off aren't stretched over the whole run", async () => {
    let told = 0;
    for (const version of versions) for (const part of [0.5, 0.603, 0.7, 0.802, 0.901]) {
      const whole = chemstation(version, y);
      const head = version === "30" || version === "81" ? 1024 : 6144;
      const cut = whole.slice(0, Math.round(head + part * (whole.length - head)));
      const got = await openFile(cut, "DAD1A.ch", engine).then((o) => tracesOf(o)[0].warnings.join(), (e: Error) => e.message);
      // where the end can't be told from a reading, the steps of time are the only sign, and a detector may have odd ones
      if (version !== "30" && version !== "130" && got.startsWith("This file may have been cut off")) told++;
      else expect([version, part, got]).toEqual([version, part, "This file ends too early, so the times of its readings aren\u2019t known. Look for another copy, or for an older version of it in your cloud storage."]);
    }
    expect(told).toBeLessThan(11);
  });
});

describe("files with many runs", () => {
  /** As much of OpenReadout as these files need: some traces, and a table of peaks. */
  const fake = (traces: { name: string; unit: string; extra?: object; y?: Float64Array }[], more: { format?: string; table?: { columns: string[]; rows: number[][]; texts?: Record<string, string[]> } } = {}): (() => Promise<Engine>) => async () => ({
    open: async () => ({
      info: async () => ({
        path: "x",
        format: { id: more.format ?? "chromeleon", vendor: "" },
        experiment: { instrument: { vendor: "Thermo" } },
        traces: traces.map((t, index) => ({ index, name: t.name, sample_count: made.y.length, sweep_count: 1, channels: [{ index: 0, name: t.name, unit: t.unit }], extra: { axis: { quantity: "retention_time", unit: "min", first: 0, step: made.x[1] }, ...t.extra } })),
        tables: more.table ? [{ index: 0, name: "vendor_peaks", row_count: more.table.rows.length }] : [],
      }),
      trace: async (i: number) => ({ truncated: false, channels: [{ index: 0, samples: Array.from(traces[i].y ?? made.y) }] }),
      table: async () => more.table!,
      scans: async () => ({ scans: [] }),
      close: () => {},
    }),
  }) as unknown as Engine;
  const cmbx = Uint8Array.from([0x50, 0x4b, 3, 4, 20, 0, 0, 0]);

  test("pressures and temperatures are no chromatograms, and areas in minutes become areas in seconds", async () => {
    const o = await openFile(cmbx, "week.cmbx", fake([{ name: "UV_VIS_1", unit: "mAU", extra: { injection: "Standard 1" } }, { name: "Pump_Pressure", unit: "bar" }], { table: { columns: ["trace", "rt_min", "start_min", "end_min", "area", "height"], rows: [[0, 2, 1.8, 2.2, 5, 49.8]], texts: { signal: ["UV_VIS_1"], component: ["Caffeine"] } } }));
    const [s, ...more] = tracesOf(o);
    expect(more).toEqual([]);
    expect([s.name, s.channel]).toEqual(["Standard 1", "UV VIS 1"]);
    expect(s.integrated).toEqual([{ t: 2, from: 1.8, to: 2.2, area: 300, height: 49.8, name: "Caffeine" }]);
  });

  test("a few runs are plotted at once, and many are offered, the same sample with a number", async () => {
    const some = (n: number) => fake(Array.from({ length: n }, (_, i) => ({ name: "FID", unit: "pA", extra: { injection: `Run ${i % 2}` } })));
    const few = await openFile(cmbx, "few.cmbx", some(4));
    expect("traces" in few && few.traces.map((t) => t.name)).toEqual(["Run 0 (1)", "Run 1 (1)", "Run 0 (2)", "Run 1 (2)"]);
    const many = await openFile(cmbx, "many.cmbx", some(20));
    expect("collection" in many && many.collection.sets.map((s) => s.offers.length)).toEqual([20]);
  });

  test("a diode array whose times aren't even offers its chromatograms and spectra too, at the times of the file", async () => {
    // twice as many readings from 1 min on, and none between the two peaks. The times are the last channel, as in files of ChemStation
    const kept = [...made.x.keys()].filter((i) => (made.x[i] < 1 ? i % 2 === 0 : made.x[i] < 2.5 || made.x[i] > 3));
    const waves = Array.from({ length: 31 }, (_, i) => 210 + 5 * i);
    const share = (w: number) => Math.exp(-(((w - 260) / 25) ** 2));
    const array = async () => ({
      open: async () => ({
        info: async () => ({
          format: { id: "chemstation", name: "" },
          traces: [{ index: 0, name: "DAD1 spectra", sample_count: kept.length, sweep_count: 1, channels: [...waves.map((w, index) => ({ index, name: `${w} nm`, unit: "mAU", extra: { wavelength_nm: w } })), { index: 31, name: "time", unit: "min" }], extra: { axis: { quantity: "retention_time", unit: "min", irregular: true, channel: 31 }, sample_name: "Tea" } }],
        }),
        trace: async () => ({ truncated: false, channels: [...waves.map((w, index) => ({ index, samples: kept.map((i) => share(w) * made.y[i]) })), { index: 31, samples: kept.map((i) => made.x[i]) }] }),
        close: () => {},
      }),
    });
    const o = await openFile(Uint8Array.from([3, 0x31, 0x33, 0x31, 0, 0, 0, 255]), "DAD1.UV", array as unknown as () => Promise<Engine>);
    if (!("collection" in o)) throw new Error("no choice of chromatograms");
    const [runs, spectra] = o.collection.sets;
    // every 10 nm, and the nearest one to 254 nm
    expect(runs.offers.map((q) => parseInt(q.name))).toEqual([210, 220, 230, 240, 250, 255, ...Array.from({ length: 11 }, (_, i) => 260 + 10 * i)]);
    const t = runs.offers[6].read();
    expect(t).toMatchObject({ name: "Tea, 260 nm", kind: "chrom", xUnit: "min", yUnit: "mAU" });
    expect(t.x).toEqual(Float64Array.from(kept, (i) => made.x[i]));
    expect(runPeaks(t, { parting: "suit", least: 1 }).map((p) => [p.t.toFixed(1), Math.round(p.area / 10)])).toEqual([["2.0", 30], ["3.5", 15]]);
    expect(t.warnings.join()).toContain("no readings for 0.51 of the 5.00 min, in 1 gap ");
    expect(spectra.offers.map((q) => q.name)).toEqual(["At 2.00 min", "At 3.50 min"]);
    const s = spectra.offers[1].read();
    expect([s.x[s.y.indexOf(Math.max(...s.y))], Math.max(...s.y)]).toEqual([260, expect.closeTo(Math.max(...made.y.slice(900)) / 1000, 4)]);
  });
});

describe("folders with a run each", () => {
  test("only the files of the detectors are read", () => {
    const { wanted, empty } = runFiles(["Caffeine 1.D/DAD1A.ch", "Caffeine 1.D/Report.TXT", "Caffeine 1.D/DAD1.UV", "Caffeine 1.D/acq.M/x.reg", "notes.txt"]);
    expect([...wanted].sort()).toEqual(["Caffeine 1.D/DAD1.UV", "Caffeine 1.D/DAD1A.ch", "Caffeine 1.D/acq.M/x.reg", "notes.txt"]);
    expect(empty).toEqual([]);
  });

  test("of several runs the chromatograms are read and not every spectrum", () => {
    const of = (n: number) => [`set/Run ${n}.D/DAD1A.ch`, `set/Run ${n}.D/DAD1.UV`, `set/Run ${n}.D/RESULTS.CSV`];
    expect([...runFiles([...of(1), ...of(2)]).wanted]).toEqual(["set/Run 1.D/DAD1A.ch", "set/Run 2.D/DAD1A.ch"]);
    // where there is nothing but spectra they are what is wanted
    expect([...runFiles(["Run 1.D/DAD1.UV", "Run 2.D/DAD1.UV"]).wanted]).toHaveLength(2);
    expect(runFiles(["Run 1.d/AcqMethod.xml"]).empty).toEqual(["Run 1.d"]);
  });

  test("runs of one name are told apart by their folder or detector", () => {
    const t = (name: string, channel = "") => ({ name, channel, kind: "chrom" as const });
    const [a, b, c, d, e] = [t("Std"), t("Std"), t("Mix", "254 nm"), t("Mix", "280 nm"), t("Alone")];
    const names = toldApart([{ t: a, folder: "Run 1" }, { t: b, folder: "Run 2" }, { t: c, folder: "Run 3" }, { t: d, folder: "Run 3" }, { t: e, folder: "Run 4" }]);
    expect([a, b, c, d, e].map((q) => names.get(q))).toEqual(["Std, Run 1", "Std, Run 2", "Mix, 254 nm", "Mix, 280 nm", undefined]);
    expect(folderOf("set/Caffeine 1.D/DAD1A.ch")).toBe("Caffeine 1");
    expect(folderOf("DAD1A.ch")).toBeUndefined();
  });
});

describe("runs that were saved as text", () => {
  const rows = (sep: string, comma = false) => Array.from(made.x, (t, i) => [t.toFixed(5), made.y[i].toFixed(3)].map((v) => (comma ? v.replace(".", ",") : v)).join(sep));

  test("LabSolutions, with its peaks and decimal commas", async () => {
    const text = ["[Header]", "Application Name\tLabSolutions", "", "[Sample Information]", "Sample Name\tTea", "Injection Volume\t10", "", "[Peak Table(PDA-Ch1)]", "# of Peaks\t1", "Peak#\tR.Time\tI.Time\tF.Time\tArea\tHeight\tName", "1\t2,000\t1,800\t2,200\t299000\t49800\tCaffeine", "", "[LC Chromatogram(PDA-Ch1)]", "Interval(msec)\t200", `# of Points\t${made.x.length}`, "Intensity Units\tmAU", "Intensity Multiplier\t0,001", "Wavelength(nm)\t272", "R.Time (min)\tIntensity", ...Array.from(made.x, (t, i) => `${t.toFixed(5)}\t${Math.round(1000 * made.y[i])}`.replace(".", ","))].join("\r\n");
    const [s, ...more] = tracesOf(await openFile(bytes(text), "tea.txt", engine));
    expect(more).toEqual([]);
    expect(s).toMatchObject({ name: "Tea", kind: "chrom", yUnit: "mAU", channel: "272 nm", recorded: { separation: "HPLC", injection: "10 \u03bcL" } });
    expect(Math.max(...s.y)).toBeCloseTo(Math.max(...made.y), 2);
    expect(s.integrated).toEqual([{ t: 2, from: 1.8, to: 2.2, area: 299, height: expect.closeTo(49.8, 6), name: "Caffeine" }]);
  });

  test("Chromeleon, under either of its headings", async () => {
    for (const heading of ["Raw Data:", "Chromatogram Data:"]) {
      const text = ["URL\tchrom://pc/data/x", "", "Injection Information:", "Injection Name\tStandard 2", "", "Signal Parameter Information:", "Signal\tUV_VIS_1", "", heading, "Time (min)\tStep (s)\tValue (mAU)", ...Array.from(made.x, (t, i) => `${t.toFixed(5)}\t0.2\t${made.y[i].toFixed(3)}`)].join("\r\n");
      const [s, ...more] = tracesOf(await openFile(bytes(text), "standard.txt", engine));
      expect(more).toEqual([]);
      expect([s.name, s.kind, s.yUnit, s.x.length]).toEqual(["Standard 2", "chrom", "mAU", made.x.length]);
    }
  });

  test("what is missing, damaged or flat is said, and not left out", async () => {
    const chromeleon = (lines: string[]) => ["URL\tchrom://pc/data/x", "Injection Information:", "Injection Name\tStandard", `Data Points\t${made.x.length}`, "Raw Data:", "Time (min)\tStep (s)\tValue (mAU)", ...lines].join("\r\n");
    const lines = Array.from(made.x, (t, i) => `${t.toFixed(5)}\t0.2\t${made.y[i].toFixed(3)}`);
    const read = async (l: string[]) => tracesOf(await openFile(bytes(chromeleon(l)), "a.txt", engine));
    const [cut] = await read(lines.slice(0, 7));
    expect([cut.x.length, cut.warnings]).toEqual([7, [`The file says that it has ${made.x.length} readings, and only 7 could be read. It may have been cut off.`]]);
    // one bad line near the top doesn't end the run
    const [bad] = await read([...lines.slice(0, 5), `${made.x[5].toFixed(5)}\t0.2\tn.a.`, ...lines.slice(6)]);
    expect(bad.x.length).toBe(made.x.length - 1);
    expect(bad.warnings).toEqual([expect.stringMatching(/^The file has \u201cn\.a\.\u201d and no number at /)]);
    const [blank] = await read(lines.map((l) => l.replace(/[^\t]+$/, "0")));
    expect([blank.x.length, blank.hidden, blank.warnings]).toEqual([made.x.length, undefined, []]);
    // a second detector that recorded nothing is in the list, but not drawn
    const channel = (name: string, y: ArrayLike<number>) => [`[LC Chromatogram(${name})]`, `# of Points\t${made.x.length}`, "R.Time (min)\tIntensity", ...Array.from(made.x, (t, i) => `${t.toFixed(5)}\t${y[i].toFixed(3)}`), ""];
    const two = tracesOf(await openFile(bytes(["[Header]", "", ...channel("Detector A-Ch1", made.y), ...channel("AD1", new Float64Array(made.x.length))].join("\r\n")), "b.txt", engine));
    expect(two.map((s) => [s.name, s.hidden, s.x.length])).toEqual([["b, A-Ch1", undefined, made.x.length], ["b, AD1", true, made.x.length]]);
  });

  test("a plain table is a run by its titles", async () => {
    for (const [head, unit] of [["Time (min)\tDetector A (mAU)", "mAU"], ["Retention time (min)\tIntensity", ""], ["RT (min)\tFID (pA)", "pA"]]) {
      const [s] = tracesOf(await openFile(bytes([head, ...rows("\t")].join("\n")), "run.txt", engine));
      expect([head, s.kind, s.xUnit, s.yUnit]).toEqual([head, "chrom", "min", unit]);
    }
    const [sheet] = tracesOf(await openFile(xlsx([["Time (min)", "mAU"], ...Array.from(made.x, (t, i) => [t, made.y[i]])]), "run.xlsx", engine));
    expect([sheet.kind, sheet.xUnit]).toEqual(["chrom", "min"]);
    // a reaction that was followed in a cuvette isn't one
    const [kinetics] = tracesOf(await openFile(bytes(["Time (min)\tAbsorbance", ...rows("\t")].join("\n")), "rate.txt", engine));
    expect(kinetics.kind).not.toBe("chrom");
  });
});

test("the methods text says how the runs were made, and leaves gaps for what the files don't say", () => {
  const t = { name: "A", source: "a.cdf", kind: "chrom", x: made.x, y: made.y, xUnit: "min", yUnit: "mAU", warnings: [], recorded: { instrument: "Agilent 1260", separation: "HPLC", detector: "UV at 254 nm", injection: "10 \u03bcL" } } as Spectrum;
  const shown = { traces: [t], unit: "min", normalise: "none", rescaled: false, strip: false, labelled: true, structures: [] } as unknown as Shown;
  const text = methods(shown, [t as never], [], "1").methods.join(" ");
  expect(text).toContain("high-performance liquid chromatography (HPLC)");
  expect(text).toContain("Agilent 1260");
  expect(text).toContain("10 \u03bcL");
  expect(text).toContain("254 nm");
  expect(text).toMatch(/\[[^\]]*column[^\]]*\]/);
  expect(caption(shown)).toContain("hromatogram");
});
