import { describe, expect, test } from "vitest";
import type { Spectrum } from "../src/core/types";
import { dscCurve, tgaCurve } from "../src/example-heat";
import { openFile, readPasted, type Opened } from "../src/readers";
import type { Info, OpenFile } from "../src/readers/openreadout";
import { cannotRead, isThermalFile, readThermal } from "../src/readers/thermal";
import { xlsx } from "./make";

/* Every file here is made up. Only the way in which the programs lay out their exports is theirs. */

const engine = async (): Promise<never> => { throw new Error("not needed"); };
const tracesOf = (o: Opened): Spectrum[] => ("traces" in o && o.traces ? o.traces : (o as unknown as { collection: { sets: { offers: { read(): Spectrum }[] }[] } }).collection.sets.flatMap((s) => s.offers.map((q) => q.read())));
const open = async (text: string, name: string) => tracesOf(await openFile(new TextEncoder().encode(text), name, engine));
/** What is asked of nearly all of them. */
const brief = (s: Spectrum) => [s.name, s.kind, s.xUnit, s.yUnit, !!s.down];

/** A whole run with a reading for every other second: held, heated and cooled at 10 \u00b0C/min, exo up in mW with 5 mg. */
const run = (() => {
  const o = { events: [{ at: 120, heat: -50, wide: [4, 2] as [number, number] }], noise: 0 };
  const [up, down] = [dscCurve({ from: 30, to: 200, rate: 10, ...o }), dscCurve({ from: 200, to: 30, rate: 10, events: [{ at: 90, heat: 48, wide: [4, 3] }], noise: 0 })];
  const all = [...Array.from({ length: 120 }, () => [30, 0]), ...Array.from(up.x, (v, i) => [v, up.y[i]]), ...Array.from({ length: 60 }, () => [200, 0]), ...Array.from(down.x, (v, i) => [v, down.y[i]]).reverse()];
  return all.flatMap(([T, y], i) => (i % 2 ? [] : [{ t: i, T, mW: 5 * y }]));
})();
const mass = (() => {
  const { x, y, clock } = tgaCurve({ from: 30, to: 500, rate: 10, noise: 0, steps: [{ loss: 25, at: 250, energy: 150 }] });
  return Array.from(x, (T, i) => ({ t: clock[i], T, left: y[i] }));
})();
/** The area under the peak near a temperature, in J/g. */
const area = (s: Spectrum, from: number, to: number): number => {
  let [sum, last] = [0, -1];
  const level = (at: number) => s.y[s.x.findIndex((v) => v >= at)];
  const [a, b] = [level(from), level(to)];
  for (let i = 0; i < s.x.length; i++) {
    if (s.x[i] < from || s.x[i] > to) continue;
    if (last >= 0) sum += (s.y[i] - a - ((b - a) * (s.x[i] - from)) / (to - from)) * (s.x[i] - s.x[last]) * 6;
    last = i;
  }
  return sum;
};

describe("exports of the programs", () => {
  test("NETZSCH Proteus", async () => {
    const head = ["#EXPORTTYPE:DATA ALL", "#FORMAT:NETZSCH5", "#DECIMAL:COMMA", "#SEPARATOR:SEMICOLON", "#INSTRUMENT:NETZSCH DSC 214", "#SAMPLE MASS /mg:5", "#TYPE OF CRUCIBLE:Concavus Al", "#EXO:-1", "#SEG. 1:30\u00b0C/10,0(K/min)/200\u00b0C", "", "##Temp./\u00b0C;Time/min;DSC/(mW/mg);Sensit./(uV/mW);Segment"];
    const text = [...head, ...run.map((r) => [r.T, r.t / 60, -r.mW / 5, 3.1, 1].map((v) => v.toFixed(6).replace(".", ",")).join(";"))].join("\r\n");
    const got = await open(text, "film.txt");
    expect(got.map(brief)).toEqual([["film (heating)", "dsc", "C", "W/g", false], ["film (cooling)", "dsc", "C", "W/g", true]]);
    expect(got[0].recorded).toEqual({ instrument: "NETZSCH DSC 214", crucible: "Concavus Al", mass: "5 mg", scan: "10 \u00b0C/min" });
    // it was drawn with exo down, and is kept with exo up
    expect(got[0].exo).toBe("down");
    expect(area(got[0], 100, 140)).toBeCloseTo(-50, 0);
    expect(area(got[1], 70, 115)).toBeCloseTo(48, 0);
    expect(got[0].clock!.length).toBe(got[0].x.length);
    expect(got[0].warnings).toEqual([]);
  });

  test("PerkinElmer Pyris, with its steps one below the other", async () => {
    const row = (r: (typeof run)[number]) => `\t${[r.t / 60, -r.mW, 0, r.T, r.T].map((v) => v.toFixed(6)).join("\t")} `;
    const text = ["Filename:\tC:\\data\\a.ds8d ", "Sample ID:\tfilm ", "Sample Weight:\t5.000 mg ", "Method Steps: ", "Switch the Gas to Nitrogen at 20.0 ml/min  ", "1)\tHold for 2.0 min at 30.00\u00b0C ", " ", "2)\tHeat from 30.00\u00b0C to 200.00\u00b0C at 10.00\u00b0C/min ", " ",
      "1) DSC8000 Isothermal ", "\tTime     \tUnsubtracted\tBaseline     \tProgram     \tSample     ", "\t          \tHeat Flow     \tHeat Flow     \tTemperature\tTemperature", ...run.slice(0, 60).map(row), "", "2) DSC8000 Temperature Scan ", ...run.slice(60, 570).map(row), ""].join("\r\n");
    const [s, ...more] = await open(text, "film.txt");
    expect(more).toEqual([]);
    expect(brief(s)).toEqual(["film", "dsc", "C", "W/g", false]);
    expect(s.recorded).toEqual({ instrument: "PerkinElmer DSC 8000", gas: "nitrogen (20 mL/min)", mass: "5 mg", scan: "10 \u00b0C/min" });
    expect(area(s, 100, 140)).toBeCloseTo(-50, 0);
  });

  test("a mass from Pyris is given in % of the sample", async () => {
    const text = ["Filename:\tC:\\data\\a.tg8d ", "Sample Weight:\t8.000 mg ", "1) TGA Temperature Scan ", "\tTime     \tUnsubtracted\tBaseline     \tProgram     \tSample     ", "\t          \tWeight     \tWeight     \tTemperature\tTemperature", ...mass.map((r) => `\t${[r.t / 60, r.left * 0.08, 0, r.T, r.T].map((v) => v.toFixed(6)).join("\t")} `)].join("\r\n");
    const [s] = await open(text, "salt.txt");
    expect(brief(s)).toEqual(["salt", "tga", "C", "%", false]);
    expect(s.y[0]).toBeCloseTo(100, 1);
    expect(s.y[s.y.length - 1]).toBeCloseTo(75, 1);
    expect(s.recorded!.mass).toBe("8 mg");
  });

  test("TA Universal Analysis", async () => {
    const text = ["Version\t2.0", "Instrument\tDSC Q20 V24.4 Build 116", "Size\t5.0000\tmg", "Xcomment\tPan: Aluminium", "Xcomment\tSample Gas: Nitrogen 50.0 ml/min", "Exotherm\tUp", "Nsig\t3", "Sig1\tTime (min)", "Sig2\tTemperature (\u00b0C)", "Sig3\tHeat Flow (mW)", "OrgMethod\t1: Ramp 10.00 \u00b0C/min to 200.00 \u00b0C", "StartOfData", "-3.000000\t1.000000\t0.0000000", ...run.map((r) => [r.t / 60, r.T, r.mW].map((v) => v.toExponential(6)).join("\t"))].join("\r\n");
    const got = await open(text, "film.txt");
    expect(got.map(brief)).toEqual([["film (heating)", "dsc", "C", "W/g", false], ["film (cooling)", "dsc", "C", "W/g", true]]);
    expect(got[1].recorded).toMatchObject({ instrument: "TA Instruments DSC Q20", gas: "nitrogen (50 mL/min)", crucible: "Aluminium", mass: "5 mg" });
    expect(area(got[0], 100, 140)).toBeCloseTo(-50, 0);
  });

  test("TA TRIOS, with commas in its numbers", async () => {
    const text = ["Ramp 10,00 \u00b0C/min to 200,00 \u00b0C;;", "Time;Temperature;Heat Flow (Normalized)", "min;\u00b0C;W/g", ...run.slice(60, 570).map((r) => [r.t / 60, r.T, r.mW / 5].map((v) => String(Number(v.toFixed(5))).replace(".", ",")).join(";"))].join("\r\n");
    const [s, ...more] = await open(text, "film.csv");
    expect(more).toEqual([]);
    expect(brief(s)).toEqual(["film", "dsc", "C", "W/g", false]);
    expect(s.recorded!.scan).toBe("10 \u00b0C/min");
    expect(area(s, 100, 140)).toBeCloseTo(-50, 0);
  });

  test("TA TRIOS, with steps of different lengths beside one another", async () => {
    const steps = [run.slice(60, 570), run.slice(570)];
    const row = (i: number) => steps.flatMap((s) => (s[i] ? [s[i].t / 60, s[i].T, s[i].mW / 5].map((v) => v.toFixed(5)) : ["", "", ""])).join(",");
    const text = ["Ramp 10.00 \u00b0C/min to 200.00 \u00b0C,,,Ramp 10.00 \u00b0C/min to 30.00 \u00b0C,,", "Time,Temperature,Heat Flow (Normalized),Time,Temperature,Heat Flow (Normalized)", "min,\u00b0C,W/g,min,\u00b0C,W/g", ...Array.from({ length: Math.max(...steps.map((s) => s.length)) }, (_, i) => row(i))].join("\r\n");
    const got = await open(text, "film.csv");
    expect(steps[0].length).not.toBe(steps[1].length);
    expect(got.map(brief)).toEqual([["film (heating)", "dsc", "C", "W/g", false], ["film (cooling)", "dsc", "C", "W/g", true]]);
    expect([area(got[0], 100, 140), area(got[1], 70, 115)].map(Math.round)).toEqual([-50, 48]);
  });

  test("Mettler STARe, with the mass and the heat flow of one run as two curves", async () => {
    const block = (title: string, unit: string, of: (r: (typeof mass)[number]) => number) => ["SampleID:", "  salt, 8.0000 mg", "Results:", "Curve:", `          Index              t             Ts             Tr          ${title}`, `                           [s]           [\u00b0C]           [\u00b0C]           [${unit}]`, ...mass.map((r, i) => `   ${[i, r.t, r.T.toFixed(3), r.T.toFixed(3), of(r).toFixed(6)].join("       ")}`), "LastKeyWD:", "  Alumina 70ul"];
    const text = [...block("Value", "mg", (r) => r.left * 0.08), ...block("Value", "mW", (r) => -0.01 * r.T)].join("\r\n");
    const got = await open(text, "salt.txt");
    expect(got.map(brief)).toEqual([["salt (TGA)", "tga", "C", "%", false], ["salt (DSC)", "dsc", "C", "W/g", false]]);
    expect(got[0].recorded).toMatchObject({ crucible: "Alumina 70ul", mass: "8 mg" });
  });

  test("one curve of STARe, whose titles have spaces", async () => {
    const text = ["         Index             t     Heat Flow            Ts            Tr", "           [#]           [s]          [mW]          [\u00b0C]          [\u00b0C]", ...run.map((r, i) => `   ${[i, r.t, r.mW, r.T, r.T].map((v) => v.toExponential(5)).join("   ")}`)].join("\r\n");
    const got = await open(text, "film.txt");
    expect(got.map(brief)).toEqual([["film (heating)", "dsc", "C", "mW", false], ["film (cooling)", "dsc", "C", "mW", true]]);
    // cooling follows heating, which shows which way exothermic peaks point
    expect(got[0].warnings).toEqual([]);
  });
});

describe("plain tables", () => {
  const rows = (f: (r: (typeof mass)[number]) => (number | string)[], sep = ",") => mass.map((r) => f(r).map((v) => (typeof v === "number" ? v.toFixed(4) : v)).join(sep));
  const heat = (r: { T: number }) => -0.2 - 0.0004 * r.T;

  test("titles with their units", async () => {
    const [m, h, ...more] = await open(["Temperature (\u00b0C),Time (min),Mass (%),Heat flow (mW)", ...rows((r) => [r.T, r.t / 60, r.left, heat(r)])].join("\n"), "both.csv");
    expect(more).toEqual([]);
    expect([brief(m), brief(h)]).toEqual([["both (TGA)", "tga", "C", "%", false], ["both (DSC)", "dsc", "C", "mW", false]]);
    expect(m.recorded!.scan).toBe("10 \u00b0C/min");
    expect(h.warnings.join()).toContain("this is a guess");
  });
  test("units in a line of their own, kelvins, and weights in mg", async () => {
    const [a] = await open(["Temperature\tHeat flow", "\u00b0C\tW/g", ...rows((r) => [r.T, heat(r)], "\t")].join("\n"), "a.txt");
    expect(brief(a)).toEqual(["a", "dsc", "C", "W/g", false]);
    const [k] = await open(["T (K),Weight (mg)", ...rows((r) => [r.T + 273.15, r.left * 0.08])].join("\n"), "k.csv");
    expect(brief(k)).toEqual(["k", "tga", "C", "%", false]);
    expect(k.x[0]).toBeCloseTo(30, 1);
    expect(k.recorded!.mass).toBe("8 mg");
  });
  test("German titles, decimal commas and columns that spaces part", async () => {
    const [a] = await open(["Temperatur;Masse", "\u00b0C;%", ...rows((r) => [r.T, r.left], ";").map((l) => l.replace(/\./g, ","))].join("\n"), "salz.csv");
    expect(brief(a)).toEqual(["salz", "tga", "C", "%", false]);
    const [b] = await open(["Temperature (\u00b0C) Heat Flow Endo Up (mW)", ...rows((r) => [r.T, 5], "  ")].join("\n").replace(/5\.0000$/, "5.1\n"), "b.txt");
    expect(b.y[0]).toBe(-5);
  });
  test("a title says which way heat that is set free points", async () => {
    for (const [title, sign] of [["Heat Flow (W/g) Exo Up", 1], ["Heat Flow (W/g), exo down", -1], ["Heat Flow Endo Up (W/g)", -1], ["Heat Flow (Endo Down) (W/g)", 1], ["exo \u2191 heat flow (W/g)", 1]] as const) {
      const [s] = await open([`Temperature (\u00b0C)\t${title}`, ...rows((r) => [r.T, heat(r)], "\t")].join("\n"), "a.txt");
      expect([title, Math.sign(s.y[9]), s.warnings.length]).toEqual([title, -sign, 0]);
    }
  });
  test("samples beside one another, with a temperature each or for all", async () => {
    const pairs = await open(["PET 1\t\tPET 2\t", "Temperature (\u00b0C)\tHeat Flow (W/g)\tTemperature (\u00b0C)\tHeat Flow (W/g)", ...rows((r) => [r.T, heat(r), r.T + 1, 2 * heat(r)], "\t")].join("\n"), "all.txt");
    expect(pairs.map((s) => s.name)).toEqual(["PET 1", "PET 2"]);
    expect(pairs[1].x[0]).toBeCloseTo(31, 1);
    const shared = await open(["Temperature (\u00b0C),steel mass (%),brass mass (%)", ...rows((r) => [r.T, r.left, 100 - r.T / 100])].join("\n"), "all.csv");
    expect(shared.map((s) => [s.name, s.kind])).toEqual([["steel", "tga"], ["brass", "tga"]]);
  });
  test("lines above the table say more", async () => {
    const [s] = await open(["Sample: salt", "Sample mass (mg): 8.2", "", "Time (s),Temperature (\u00b0C),Weight (mg)", ...rows((r) => [r.t, r.T, r.left * 0.08])].join("\n"), "salt.csv");
    expect([s.recorded!.mass, s.recorded!.scan]).toEqual(["8.2 mg", "10 \u00b0C/min"]);
  });
  test("cells copied from a spreadsheet, and a workbook", async () => {
    const [p] = tracesOf(readPasted(["Temperature (\u00b0C)\tHeat flow (W/g)", ...rows((r) => [r.T, heat(r)], "\t")].join("\n")));
    expect(brief(p)).toEqual(["Pasted", "dsc", "C", "W/g", false]);
    const [w] = tracesOf(await openFile(xlsx([["Temp. (\u00b0C)", "Weight (%)"], ...mass.map((r) => [r.T, r.left])]), "salt.xlsx", engine));
    expect([w.kind, w.yUnit, w.x.length]).toEqual(["tga", "%", mass.length]);
  });
  test("a table of something else isn't one of these", async () => {
    // a solubility at a few temperatures
    const few = ["Temperature (\u00b0C),Mass dissolved (g)", ...[10, 20, 30, 40, 50, 60, 70, 80, 90].map((T) => `${T},${T / 2}`)].join("\n");
    expect(tracesOf(await openFile(new TextEncoder().encode(few), "s.csv", engine)).some((s) => s.kind === "tga")).toBe(false);
    const [a] = await open(["Temperature (\u00b0C),Absorbance", ...rows((r) => [r.T, 1 - r.T / 1000])].join("\n"), "melt.csv");
    expect(a.kind).toBe("absorption");
    const [m] = await open(["Temperature (K),Moment (emu),Mass (mg)", ...rows((r) => [r.T, 1e-4, 5 + r.T / 1000])].join("\n"), "squid.csv");
    expect(["tga", "dsc"]).not.toContain(m.kind);
  });
});

describe("files of instruments", () => {
  type Channels = Record<string, [unit: string, samples: number[]]>;
  const file = (format: string, kind: string, steps: { channels: Channels; run?: string }[], vendor: object, parameters: object = {}, model = ""): [OpenFile, Info] => {
    const info = {
      format: { id: format, name: format }, experiment: { instrument: { model }, method: { parameters } },
      traces: steps.map(({ channels, run }, index) => ({ index, name: `${index}`, sample_count: Object.values(channels)[0][1].length, sweep_count: 1, extra: { kind, ...(run && { run }) }, channels: Object.keys(channels).map((name, i) => ({ index: i, name, unit: channels[name][0] })) })),
    } as unknown as Info;
    const trace = async (i: number) => ({ truncated: false, channels: Object.values(steps[i].channels).map(([, samples], index) => ({ index, samples })) });
    return [{ trace, info: async () => ({ ...info, vendor }) } as unknown as OpenFile, info];
  };
  const read = async ([f, info]: [OpenFile, Info], name: string) => {
    expect(isThermalFile(info)).toBe(true);
    return (await readThermal(f, info, name, new Uint8Array(4))) as Spectrum[];
  };

  test("TA Universal Analysis", async () => {
    const channels: Channels = { time: ["s", run.map((r) => r.t)], temperature: ["\u00b0C", run.map((r) => r.T)], heat_flow: ["mW", run.map((r) => r.mW)] };
    const got = await read(file("ta", "thermal_analysis", [{ channels }], { ta: { Instrument: "DSC Q200 V24.4 Build 116", Size: "5.0", Exotherm: "Up", Xcomment: ["Pan: Tzero"] } }), "film.001");
    expect(got.map((s) => [s.kind, s.yUnit, !!s.down])).toEqual([["dsc", "W/g", false], ["dsc", "W/g", true]]);
    expect(got[0].recorded).toMatchObject({ instrument: "TA Instruments DSC Q200", crucible: "Tzero", mass: "5 mg", scan: "10 \u00b0C/min" });
    expect(area(got[0], 100, 140)).toBeCloseTo(-50, 0);
  });

  test("TRIOS, whose steps are joined and whose units are those of the SI", async () => {
    const part = (a: number, b: number): Channels => ({ time: ["s", run.slice(a, b).map((r) => r.t)], temperature: ["\u00b0C", run.slice(a, b).map((r) => r.T)], heat_flow: ["W", run.slice(a, b).map((r) => r.mW / 1000)] });
    const got = await read(file("trios", "trios_step", [{ channels: part(0, 60) }, { channels: part(60, 570) }, { channels: part(570, run.length) }], { trios: { samplesize: "5e-6", pantype: "Tzero Aluminum" } }, {}, "DSC2500"), "film.tri");
    expect(got.map((s) => [s.name, s.yUnit, !!s.down])).toEqual([["film (heating)", "W/g", false], ["film (cooling)", "W/g", true]]);
    expect(got[0].recorded).toMatchObject({ instrument: "TA Instruments DSC 2500", crucible: "Tzero Aluminum", mass: "5 mg" });
    expect(area(got[0], 100, 140)).toBeCloseTo(-50, 0);
  });

  test("a thermobalance of NETZSCH, less the run with an empty crucible", async () => {
    const drift = (r: { T: number }) => 0.0001 * r.T;
    const sample: Channels = { time: ["s", mass.map((r) => r.t)], sample_temperature: ["\u00b0C", mass.map((r) => r.T)], mass: ["mg", mass.map((r) => (r.left - 100) * 0.08 + drift(r))], dsc_signal: ["\u00b5V", mass.map((r) => 1 + 0.001 * r.T)] };
    const empty: Channels = { time: ["s", mass.map((r) => r.t)], sample_temperature: ["\u00b0C", mass.map((r) => r.T)], mass: ["mg", mass.map(drift)], dsc_signal: ["\u00b5V", mass.map(() => 1)] };
    const got = await read(file("netzsch-ngb", "thermal_analysis", [{ channels: sample, run: "sample" }, { channels: empty, run: "correction" }], { crucible: "Al2O3" }, { sample_mass: { value: 8 } }, "NETZSCH STA 449 F3 Jupiter"), "salt.ngb-ss3");
    expect(got.map((s) => [s.name, s.kind, s.yUnit])).toEqual([["salt (TGA)", "tga", "%"], ["salt (DSC)", "dsc", "\u03bcV"]]);
    expect(got[0].y[0]).toBeCloseTo(100, 6);
    expect(got[0].y[got[0].y.length - 1]).toBeCloseTo(75, 1);
    expect(got[0].recorded).toMatchObject({ instrument: "NETZSCH STA 449 F3 Jupiter", crucible: "Al2O3", mass: "8 mg" });
  });

  test("what to do with files that can't be read", async () => {
    const old = new Uint8Array(64);
    old.set(new TextEncoder().encode("Netzsch TA file"), 1);
    expect(cannotRead(old, "")).toMatch(/older format of NETZSCH.*Export the run from Proteus/);
    expect(cannotRead(new Uint8Array(64), "TRIOS file generation 12 is not supported")).toMatch(/older version of TRIOS.*Export the run from TRIOS/);
    expect(cannotRead(new Uint8Array(64), "not a known format")).toBeUndefined();
    // with a modulated temperature, TRIOS numbers its signals and gives no names
    const channels: Channels = { time: ["s", [1, 2, 3]], temperature: ["\u00b0C", [1, 2, 3]], signal_12ab34cd: ["", [1, 2, 3]] };
    for (const model of ["DSC2500", "Discovery DSC", "TGA 550"]) expect(() => isThermalFile(file("trios", "trios_step", [{ channels }], {}, {}, model)[1])).toThrow("which of the signals");
    expect(isThermalFile(file("trios", "trios_step", [{ channels }], {}, {}, "DHR-2")[1])).toBe(false);
  });

  test("a run that can't be read whole isn't shown in part", async () => {
    const [f, info] = file("ta", "thermal_analysis", [{ channels: { time: ["s", [1, 2, 3]], temperature: ["\u00b0C", [1, 2, 3]], heat_flow: ["mW", [1, 2, 3]] } }], {});
    const broken = { ...f, trace: async () => ({ truncated: true, channels: [] }) } as unknown as OpenFile;
    await expect(readThermal(broken, info, "a.001", new Uint8Array(4))).rejects.toThrow("whole run could not be read");
  });
});
