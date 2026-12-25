import { describe, expect, it, test } from "vitest";
import { coreOf, isCounted, sampleOf } from "../src/core/photo";
import type { Spectrum } from "../src/core/types";
import { openFile, type Opened } from "../src/readers";
import { compounds, xlsx, type Cell } from "./make";
import { C1S, casa, lines, O1S, phi, scienta, specs, TI2P, vamas, vgd, WIDE, type Region } from "./make-photo";

/* Every file here is made up. Only the way in which the programs lay out their files is theirs. */

const engine = async (): Promise<never> => { throw new Error("not needed"); };
const bytesOf = (data: string | Uint8Array) => (typeof data === "string" ? new TextEncoder().encode(data) : data);
const opened = (data: string | Uint8Array, name: string) => openFile(bytesOf(data), name, engine);
const tracesOf = (o: Opened): Spectrum[] => ("traces" in o && o.traces ? o.traces : "collection" in o && o.collection ? o.collection.sets.flatMap((s) => s.offers.map((q) => q.read())) : []);
const open = async (data: string | Uint8Array, name: string) => tracesOf(await opened(data, name));
const top = (t: Spectrum) => t.x[t.y.indexOf(Math.max(...t.y))];
/** What is asked of nearly all of them. */
const brief = (t: Spectrum) => [t.name, t.kind, t.xUnit, t.yUnit, t.photo?.region, t.photo?.sample];
const upwards = (t: Spectrum) => t.x.every((v, i) => i === 0 || v > t.x[i - 1]);

describe("VAMAS", () => {
  test("kinetic energies become binding energies, and counts become counts per second", async () => {
    const [ti, o] = await open(vamas([{ ...TI2P, sample: "A" }, { ...O1S, sample: "A" }], { lamp: "Al mono" }), "run.vms");
    expect(brief(ti)).toEqual(["Ti 2p", "xps", "BE", "cps", "Ti 2p", "A"]);
    expect(upwards(ti)).toBe(true);
    expect(top(ti)).toBe(458.7);
    // 0.5 s and 4 scans
    expect(Math.max(...ti.y)).toBeCloseTo(5200 / 2, 6);
    expect(ti.photo).toMatchObject({ photon: 1486.6, pass: 20, mono: true, count: 0.5 });
    expect(ti.photo!.guessed).toBeUndefined();
    expect(ti.recorded).toMatchObject({ instrument: "Made-up analyser", scans: 4, interval: "0.1 eV" });
    // only the first region is on the figure at the start
    expect([ti.hidden ?? false, o.hidden ?? false]).toEqual([false, true]);
    expect(sampleOf(ti)).toBe(sampleOf(o));
  });
  test("a time of 1 s and one scan is what programs write that don't know it", async () => {
    const [t] = await open(vamas([C1S], { time: 1, scans: 1 }), "a.vms");
    expect([t.yUnit, t.photo!.count]).toEqual(["", undefined]);
  });
  test("readings that are rates already aren't divided again", async () => {
    const [t] = await open(vamas([C1S], { readings: ["counts per second", "c/s"] }), "a.vms");
    expect([t.yUnit, Math.max(...t.y), t.photo!.count]).toEqual(["cps", 3200, 0.5]);
  });
  test("the transmission of the instrument is kept beside each reading", async () => {
    const [t] = await open(vamas([{ ...C1S, passed: C1S.x.map((v) => 100 + v) }]), "a.vms");
    expect(t.photo!.passed![0]).toBeCloseTo(380, 6);
    expect(t.photo!.passed!.at(-1)).toBeCloseTo(394, 6);
    const [same] = await open(vamas([{ ...C1S, passed: C1S.x.map(() => 1) }]), "a.vms");
    expect(same.photo!.passed).toBeUndefined();
  });
  test("energies may stand beside the readings, and be binding energies", async () => {
    const [a] = await open(vamas([C1S], { irregular: true }), "a.vms");
    const [b] = await open(vamas([C1S], { irregular: true, binding: true }), "a.vms");
    const [c] = await open(vamas([C1S], { binding: true }), "a.vms");
    for (const t of [a, b, c]) {
      expect(top(t)).toBe(285);
      expect(t.x).toHaveLength(C1S.x.length);
    }
  });
  test("what is the same in all spectra may stand in the first one only", async () => {
    const list = await open(vamas([C1S, O1S, TI2P], { once: [1, 2, 3, 8, 9, 12, 14, 15, 16, 22, 34, 35] }), "a.vms");
    expect(list.map((t) => [t.photo!.region, top(t), t.photo!.pass])).toEqual([["C 1s", 285, 20], ["O 1s", 530, 20], ["Ti 2p", 458.7, 20]]);
  });
  test("a series is named by what it was measured at", async () => {
    const list = await open(vamas([0, 30, 60].map((value) => ({ ...C1S, sample: "Film", value })), { variable: ["Etch Time", "s"] }), "a.vms");
    expect(list.map((t) => t.name)).toEqual(["C 1s, 0 s", "C 1s, 30 s", "C 1s, 60 s"]);
    expect(new Set(list.map(sampleOf)).size).toBe(3);
  });
  test("a sample with the same region twice keeps both apart", async () => {
    const list = await open(vamas([C1S, C1S]), "a.vms");
    expect(list.map((t) => t.name)).toEqual(["C 1s", "C 1s (2)"]);
  });
  test("how far CasaXPS moves a spectrum is said, and the readings stay", async () => {
    const [t] = await open(vamas([C1S], { remarks: ["Calib M = 285.6 A = 284.8 BE ADD"] }), "a.vms");
    expect(top(t)).toBe(285);
    expect(t.warnings.join()).toContain("CasaXPS moves this spectrum by \u22120.80 eV");
  });
  test("Auger electrons that no light set free have no binding energy", async () => {
    const [t] = await open(vamas([C1S], { technique: "AES dir" }), "a.vms");
    expect([t.kind, t.xTitle]).toEqual(["other", "Kinetic energy (eV)"]);
    expect(top(t)).toBeCloseTo(1486.6 - 285, 6);
  });
  test("more than a few spectra are offered by sample", async () => {
    const many = ["A", "B", "C", "D", "E"].flatMap((sample) => [C1S, O1S, TI2P, WIDE].map((r): Region => ({ ...r, sample })));
    const o = await opened(vamas(many), "a.vms");
    if (!("collection" in o) || !o.collection) throw new Error("no collection");
    expect(o.collection.sets.map((s) => [s.title, s.offers.length])).toEqual(["A", "B", "C", "D", "E"].map((s) => [s, 4]));
    expect(o.collection.sets.flatMap((s) => s.offers.filter((q) => q.first).map((q) => q.name))).toEqual(["A", "B", "C", "D", "E"].map((s) => `${s}, C 1s`));
  });
  test("a file that breaks off gives the spectra before that", async () => {
    const whole = vamas([C1S, O1S, TI2P]);
    const o = await opened(whole.slice(0, Math.round(whole.length * 0.7)), "a.vms");
    expect(tracesOf(o).map((t) => t.photo!.region)).toEqual(["C 1s", "O 1s"]);
    expect("left" in o ? o.left!.join() : "").toContain("Only 2 of 3 spectra could be read");
    await expect(opened(whole.slice(0, 600), "a.vms")).rejects.toThrow(/VAMAS file couldn.t be read/);
  });
});

describe("other programs", () => {
  test("CasaXPS: readings, and the curves of its fit", async () => {
    const list = await open(casa([TI2P]), "fit.txt");
    expect(list.map((t) => [t.photo!.part, t.name])).toEqual([[undefined, "Ti 2p"], ["line", "Ti4+ at 458.7 eV"], ["background", "background"], ["sum", "sum of the fit"]]);
    expect(list.filter(isCounted)).toHaveLength(1);
    expect([list[0].yUnit, list[0].photo!.count, top(list[0]), upwards(list[0])]).toEqual(["cps", 0.5, 458.7, true]);
    expect(Math.max(...list[0].y)).toBe(2600);
    expect((await open(casa([C1S, O1S], false), "two.txt")).map((t) => t.name)).toEqual(["C 1s", "O 1s"]);
  });
  test("SPECS: scans are averaged, and cycles kept apart", async () => {
    const [t] = await open(specs([{ ...C1S, passed: C1S.x.map((v) => 2 - v / 1000) }], { scans: 3 }), "a.xy");
    expect(brief(t)).toEqual(["C 1s", "xps", "BE", "cps", "C 1s", "Made up"]);
    expect(Math.max(...t.y)).toBeCloseTo(3200, 6);
    expect(t.warnings.join()).toContain("3 scans apart");
    expect(t.photo!.count).toBeCloseTo(1 / 0.3, 6);
    expect(t.photo!.passed![0]).toBeCloseTo(1.72, 6);
    expect(t.photo).toMatchObject({ mono: true, pass: 20 });
    expect((await open(specs([C1S], { cycles: 2 }), "a.xy")).map((q) => [q.name, Math.max(...q.y)])).toEqual([["C 1s, cycle 1", 3200], ["C 1s, cycle 2", 3300]]);
    const [b] = await open(specs([C1S], { kinetic: false }), "a.xy");
    expect(top(b)).toBe(285);
  });
  test("Scienta: columns of one spectrum are added up", async () => {
    const list = await open(scienta([{ ...C1S, sample: "Film" }, O1S], { columns: 4 }), "a.txt");
    expect(list.map((t) => [t.name, top(t), Math.max(...t.y)])).toEqual([["Film, C 1s", 285, 3200], ["O 1s", 530, 6202]]);
    expect(list[0].photo).toMatchObject({ photon: 1486.6, pass: 50 });
    expect(list[0].recorded).toMatchObject({ instrument: "Scienta R4000", scans: 2 });
    expect(top((await open(scienta([C1S], { kinetic: false }), "a.txt"))[0])).toBe(285);
  });
  test("PHI: spectra and depth profiles", async () => {
    const list = await open(phi([WIDE, C1S]), "a.spe");
    expect(list.map((t) => [t.name, top(t), t.yUnit])).toEqual([["Survey", 530, "cps"], ["C 1s", 285, "cps"]]);
    expect(list[1].photo).toMatchObject({ mono: true, flood: true, pass: 23.5, sample: "made up", count: 20 });
    expect(list[1].recorded!.instrument).toBe("PHI 5000 VersaProbe");
    const deep = await open(phi([C1S, O1S], { cycles: [0, 12, 24] }), "a.pro");
    expect(deep.filter((t) => t.photo!.region === "O 1s").map((t) => [t.photo!.at, Math.max(...t.y)])).toEqual([["0 s", 6202], ["12 s", 6212], ["24 s", 6222]]);
  });
  test("PHI: a file whose ends of lines were changed, or that breaks off, says what to do", async () => {
    const whole = phi([C1S]);
    await expect(opened(whole.subarray(0, whole.length - 200), "a.spe")).rejects.toThrow(/ends too early.*VAMAS/);
    await expect(opened(new TextEncoder().encode(new TextDecoder("latin1").decode(whole).replace(/EOFH/, "eofh")), "a.spe")).rejects.toThrow(/end of its header is missing/);
  });
  test("Thermo: a region, and one at each time of etching", async () => {
    const [t] = await open(vgd(C1S), "C1s Scan.vgd");
    expect(brief(t)).toEqual(["C 1s", "xps", "BE", "cps", "C 1s", "Made up"]);
    expect(top(t)).toBeCloseTo(285.08, 6);
    expect(Math.max(...t.y)).toBeCloseTo(3200 / 0.2, 6);
    expect(t.photo).toMatchObject({ photon: 1486.68, pass: 50, apart: true });
    expect(t.recorded).toMatchObject({ instrument: "Thermo Scientific K-Alpha", scans: 4 });
    const [o] = await open(vgd(O1S), "O1s Scan.vgd");
    // files of one folder belong to one sample
    expect(sampleOf(o)).toBe(sampleOf(t));
    const deep = await open(vgd(C1S, [0, 30, 60]), "C1s Scan.vgd");
    expect(deep.map((q) => q.photo!.at)).toEqual(["0 s", "30 s", "60 s"]);
    await expect(opened(vgd(C1S, [], { kind: 3 }), "a.vgd")).rejects.toThrow(/picture of its camera/);
    await expect(opened(compounds({ VGData: new Uint8Array(80), VGSpaceAxes: new Uint8Array(4) }), "a.vgd")).rejects.toThrow(/Avantage/);
  });
});

describe("tables", () => {
  const csv = (head: string, rows: (number | string)[][]) => [head, ...rows.map((r) => r.join(","))].join("\n");
  const pairs = (r: Region) => r.x.map((v, i) => [v, r.y[i]]);
  test("the name of a column or of the file says which region it is", async () => {
    const [a] = await open(csv("Binding Energy (eV),Counts", pairs(C1S)), "Sample1_C1s.csv");
    expect([a.kind, a.xUnit, coreOf(a)!.element, a.photo!.sample]).toEqual(["xps", "BE", "C", "Sample1"]);
    const [b] = await open(csv("BE (eV),CPS", pairs(O1S)), "Sample1_O1s.csv");
    expect([b.yUnit, coreOf(b)!.element]).toEqual(["cps", "O"]);
    expect(sampleOf(a)).toBe(sampleOf(b));
    // energies alone, in a file that bears the name of a line
    const [c] = await open(pairs(C1S).map((r) => r.join("\t")).join("\n"), "C1s.txt");
    expect([c.kind, c.photo!.region]).toEqual(["xps", "C 1s"]);
  });
  test("a second column can be another sample", async () => {
    const list = await open(csv("B.E.,Pristine,Annealed", C1S.x.map((v, i) => [v, C1S.y[i], C1S.y[i] + 50])), "C 1s.csv");
    expect(list.map((t) => [t.photo!.sample, t.photo!.region])).toEqual([["Pristine", "C 1s"], ["Annealed", "C 1s"]]);
  });
  test("kinetic energies are taken from those of Al K\u03b1, as a guess", async () => {
    const [t] = await open(csv("Kinetic Energy (eV),Intensity", C1S.x.map((v, i) => [Number((1486.6 - v).toFixed(3)), C1S.y[i]])), "a.csv");
    expect([t.xUnit, t.photo!.guessed, t.photo!.kinetic, top(t)]).toEqual(["BE", true, true, 285]);
  });
  test("beryllium isn't a binding energy", async () => {
    const [t] = await open(csv("Wavelength (nm),Be", [400, 410, 420, 430, 440, 450].map((v, i) => [v, i])), "a.csv");
    expect(t.kind).not.toBe("xps");
  });
  test("workbooks of Avantage have a sheet for each region", async () => {
    const sheet = (r: Region, title: string): Cell[][] => [[title], [], ["Binding Energy (E)", "", "Counts / s", "Counts / s"], ["eV", "", "Residuals \u00d7 1", "Counts / s"], ...pairs(r).reverse().map(([v, y]) => [v, "", 0, y])];
    const list = await open(xlsx(sheet(C1S, "C1s Scan"), undefined, { "O1s Scan": sheet(O1S, "O1s Scan"), Survey: sheet(WIDE, "Survey") }, "C1s Scan"), "Film.xlsx");
    const real = list.filter((t) => Math.max(...t.y) > 0);
    expect(real.map((t) => [t.kind, t.photo?.region])).toEqual([["xps", "C 1s"], ["xps", "O 1s"], ["xps", "Survey"]]);
    expect(new Set(real.map(sampleOf)).size).toBe(1);
  });
});

/** Damaged copies must be refused in words, or opened in part, and never end in an error of the program. */
describe("damaged files", () => {
  const files: [string, Uint8Array][] = ([
    ["a.vms", vamas([C1S, { ...lines(525, 540, [[530, 900]], 0.5), region: "O 1s" }], { variable: ["Etch Time", "s"] })],
    ["a.txt", casa([{ ...lines(280, 292, [[285, 900]], 0.5), region: "C 1s" }])],
    ["a.xy", specs([C1S], { scans: 2 })],
    ["b.txt", scienta([C1S, O1S])],
    ["a.pro", phi([C1S, O1S], { cycles: [0, 5] })],
    ["a.vgd", vgd(C1S, [0, 5])],
  ] as [string, string | Uint8Array][]).map(([n, d]) => [n, bytesOf(d)]);
  it.each(files)("%s", async (name, whole) => {
    let seed = 7;
    const next = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let k = 0; k < 60; k++) {
      const copy = k % 3 === 0 ? whole.slice(0, next(whole.length)) : whole.slice();
      if (k % 3 === 1) for (let i = 0; i < 6; i++) copy[next(Math.min(copy.length, 3000))] = next(256);
      if (k % 3 === 2) copy.copyWithin(next(copy.length), next(copy.length), next(copy.length));
      try {
        for (const t of await open(copy, name)) expect(t.x).toHaveLength(t.y.length);
      } catch (e) {
        expect(`${(e as Error).name} ${(e as Error).message}`).toMatch(/^ReadError/);
      }
    }
  });
});
