import { describe, expect, test } from "vitest";
import { amountOf, asLiquid, betIn, betRange, bjh, condenses, covers, gasFrom, GASES, inAmounts, lineThrough, MMOL, takenUpAt, THICKNESS, tPlot } from "../src/core/adsorption";
import { areaOf, betReport, modeOf, moleculeOf, poreCurve, poreReport, poresOf, tReport, uptakeAt, uptakeReport } from "../src/core/adsorbed";
import { KIND_NAME, unlike, yLabel } from "../src/core/labels";
import { canPrepare } from "../src/core/prepare";
import { describeTaking, takeFrom } from "../src/core/series";
import { sweepsApart } from "../src/core/sweeps";
import type { Trace } from "../src/core/trace";
import type { Spectrum } from "../src/core/types";
import type { Report } from "../src/core/working";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { caption, methods, type Shown } from "../src/core/writeup";
import { CARBON, exampleGas, GRAINS, isothermOf, SILICA, takesUp } from "../src/example-gas";
import { openFile, readPasted } from "../src/readers/index";
import { asIsotherm, isQps, isSmp, readQps, readSmp, readSorptionText } from "../src/readers/isotherm";

const asTrace = (s: Partial<Spectrum> & { down?: boolean }, id = 1): Trace => ({ name: "Silica", source: "", kind: "iso", xUnit: "p/p0", yUnit: "cm3/g", gas: { gas: "N2", temperature: 77.3 }, warnings: [], id, color: "#000", visible: true, ...s }) as unknown as Trace;
const off = (a: number, b: number) => Math.abs(a / b - 1);
const steps = (from: number, to: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));
/** What the BET equation itself gives. */
const layers = (x: number, monolayer: number, c: number): number => (monolayer * c * x) / ((1 - x) * (1 + (c - 1) * x));
const exact = (monolayer: number, c: number, x = steps(0.01, 0.5, 50)) => ({ x: Float64Array.from(x), y: Float64Array.from(x, (v) => layers(v, monolayer, c)) });
const report = (r: Report | string): Report => {
  if (typeof r === "string") throw new Error(r);
  return r;
};

describe("gases and amounts", () => {
  test("a gas is known by its name, its formula or a phrase of an instrument", () => {
    for (const [said, gas] of [["Nitrogen @ 77.35 K", "N2"], ["N\u2082", "N2"], ["CO2 273", "CO2"], ["Carbon Dioxide", "CO2"], ["carbon monoxide", "CO"], ["Argon", "Ar"], ["water vapour", "H2O"], ["ethene", "C2H4"], ["hydrogen sulfide", "hydrogen sulfide"], ["p/p0", ""], ["", ""]]) expect(gasFrom(said), said).toBe(gas);
  });
  test("a gas far above its boiling point has no saturation pressure to speak of", () => {
    expect(condenses({ gas: "N2", temperature: 77.3 })).toBe(true);
    expect(condenses({ gas: "Ar", temperature: 87.3 })).toBe(true);
    expect(condenses({ gas: "CO2", temperature: 273.15 })).toBe(false);
    expect(condenses({ gas: "H2O", temperature: 298 })).toBe(true);
    expect(condenses({ gas: "N2" })).toBeUndefined();
  });
  test("amounts change their unit, and stay where there is no mass", () => {
    const t = { y: Float64Array.from([MMOL, 2 * MMOL]), yUnit: "cm3/g" as const, gas: { gas: "CO2" } };
    expect([...inAmounts(t, "mmol/g").y]).toEqual([1, 2]);
    expect(inAmounts(t, "mg/g").y[1]).toBeCloseTo(2 * 44.0095, 9);
    expect(inAmounts({ ...t, gas: { gas: "Freon" } }, "mg/g")).toMatchObject({ yUnit: "cm3/g" });
    expect(inAmounts({ ...t, yUnit: "cm3" }, "mmol/g")).toMatchObject({ yUnit: "cm3" });
    expect(amountOf("mg/g", undefined)).toBeUndefined();
  });
  test("a line has the errors that least squares give", () => {
    // by hand: slope 1.9, intercept 0.3, rest 0.3 over two degrees of freedom
    const f = lineThrough([0, 1, 2, 3], [0.5, 2, 4, 6.1])!;
    expect(f.slope).toBeCloseTo(1.88, 9);
    expect(f.intercept).toBeCloseTo(0.33, 9);
    const rest = [0.5, 2, 4, 6.1].reduce((s, y, x) => s + (y - 0.33 - 1.88 * x) ** 2, 0);
    expect(f.slopeError).toBeCloseTo(Math.sqrt(rest / 2 / 5), 9);
    expect(f.interceptError).toBeCloseTo(Math.sqrt((rest / 2) * (1 / 4 + 1.5 ** 2 / 5)), 9);
    expect(lineThrough([1, 1], [2, 3])).toBeNull();
  });
});

describe("surface area", () => {
  test("a cubic centimetre of nitrogen covers 4.35 m\u00b2", () => {
    expect(covers(0.162)).toBeCloseTo(4.3525, 3);
  });
  test("an isotherm made with the equation gives back what it was made with", () => {
    const f = betIn(exact(100, 80), [0.05, 0.3], 0.162)!;
    expect(f.monolayer).toBeCloseTo(100, 8);
    expect(f.c).toBeCloseTo(80, 6);
    expect(f.area).toBeCloseTo(435.25, 1);
    expect(f.error).toBeLessThan(1e-4);
    expect(f.expected).toBeCloseTo(1 / (Math.sqrt(80) + 1), 9);
    expect(off(f.filled, f.expected)).toBeLessThan(0.01);
    expect(f).toMatchObject({ within: true, rising: true });
  });
  test("the usual range is taken for an open surface, and a lower one for narrow pores", () => {
    const [from, to] = betRange(exact(100, 80), 0.162)!;
    expect(from).toBeCloseTo(0.05, 6);
    expect(to).toBeCloseTo(0.3, 6);
    const carbon = isothermOf(CARBON, { low: true, seed: 1, noise: 0 });
    const [low, high] = betRange(carbon.sweeps![0], 0.162)!;
    expect(high).toBeLessThan(0.15);
    const f = betIn(carbon.sweeps![0], [low, high], 0.162)!;
    expect(f).toMatchObject({ within: true, rising: true });
    expect(f.c).toBeGreaterThan(0);
    // the same carbon fitted over the usual range breaks the rules
    expect(betIn(carbon.sweeps![0], [0.05, 0.3], 0.162)).toMatchObject({ rising: false });
  });
  test("there is no range where there are no readings", () => {
    expect(betRange({ x: Float64Array.from([0.5, 0.6, 0.7]), y: Float64Array.from([1, 2, 3]) }, 0.162)).toBeNull();
    expect(areaOf(asTrace({ x: Float64Array.from([0.5, 0.6, 0.7]), y: Float64Array.from([1, 2, 3]) }))).toMatch(/^No range suits/);
    expect(betIn(exact(100, 80), [0.1, 0.105], 0.162)).toBeNull();
  });
  test("grains without pores have the area they were made with", () => {
    const { sweeps } = isothermOf(GRAINS, { seed: 3, noise: 0 });
    const a = areaOf(asTrace(sweeps![0]));
    if (typeof a === "string") throw new Error(a);
    expect(off(a.fit.area, 48)).toBeLessThan(0.05);
  });
  test("a report shows its working and what to watch for", () => {
    const silica = asTrace({ ...isothermOf(SILICA, { seed: 4 }).sweeps![0], gas: { gas: "N2", temperature: 77.3, mass: 0.1 } });
    const r = report(betReport(silica));
    expect(r.results.map((q) => q.name)).toEqual(["BET surface area", "Range of the fit", "Constant C", "Monolayer capacity", "Total pore volume", "Mean pore diameter, 4V/A"]);
    expect(r.cautions).toEqual([]);
    expect(r.steps.join(" ")).toMatch(/BET equation.*A line is fitted.*Checks of Rouquerol.*Gurvich/);
    expect(r.written.result).toMatch(/^Silica: a BET surface area of 4\d\d.* m\^\{2\}\/g \(~\{C\} = \d+, fitted over ~\{p\}\/~\{p\}_\{0\} = 0\.0\d+\u20130\.\d+\) and a total pore volume of 1\.0\d+ cm/);
    expect(r.written.method.map((m) => m.text)).toEqual([
      "Specific surface areas were calculated with the Brunauer\u2013Emmett\u2013Teller (BET) equation and a molecular cross-sectional area of 0.162 nm^{2} for nitrogen, over pressure ranges chosen by the criteria of Rouquerol.",
      "Uncertainties (\u00b1) are standard errors of the fit and do not include the choice of its range.",
      "Total pore volumes were calculated from the amount adsorbed near ~{p}/~{p}_{0} = 0.99, with the density of liquid nitrogen (Gurvich rule).",
    ]);
    const carbon = report(betReport(asTrace({ ...isothermOf(CARBON, { low: true, seed: 5 }).sweeps![0], name: "Carbon" })));
    expect(carbon.written.result).toMatch(/^Carbon: an apparent BET/);
    expect(carbon.cautions.join(" ")).toMatch(/narrower than 2 nm/);
  });
  test("a range is only to end earlier where n(1 \u2212 p/p\u2080) has its top in it", () => {
    const told = (t: Partial<Trace>, range: [number, number]) => report(betReport(asTrace(t as Partial<Spectrum>), {}, range)).cautions.filter((c) => c.startsWith("n(1"));
    // one reading is 1% too low, while the whole still rises
    const p = exact(100, 80);
    const noisy = { x: p.x, y: p.y.map((v, i) => (i === 20 ? 0.99 * v : v)) };
    expect(told(noisy, [0.05, 0.3])).toEqual([expect.stringMatching(/goes up and down within the range, although it is highest beyond it, at p\/p\u2080 0\.500\./)]);
    const [said] = told(isothermOf(SILICA, { seed: 1, noise: 0 }).sweeps![0], [0.05, 0.35]);
    const end = Number(/End it at p\/p\u2080 ([\d.]+) or below/.exec(said)![1]);
    expect(end).toBeGreaterThan(0.2);
    expect(end).toBeLessThan(0.33);
    expect(told(p, [0.05, 0.3])).toEqual([]);
  });
  test("the methods say what the plus-minus is, where there is one", () => {
    const wet = asTrace({ ...isothermOf(SILICA, { seed: 4 }).sweeps![0] });
    for (const r of [report(betReport(wet)), report(tReport(wet, "harkins"))]) {
      expect(r.written.result).toContain("\u00b1");
      expect(r.written.method.map((m) => m.text)).toContain("Uncertainties (\u00b1) are standard errors of the fit and do not include the choice of its range.");
    }
    const sure = report(betReport(asTrace(exact(100, 80))));
    expect(JSON.stringify(sure.written)).not.toContain("\u00b1");
  });
  test("cautions for a bad range, another program, little sample and an unknown gas", () => {
    const t = asTrace({ ...exact(100, 80), gas: { gas: "N2", temperature: 77.3, bet: 500, mass: 0.001 } });
    const all = report(betReport(t)).cautions.join(" ");
    expect(all).toMatch(/13% less than the program/);
    expect(all).toMatch(/only 0\.44 m\u00b2 in the tube/);
    expect(report(betReport(t, {}, [0.05, 0.45])).cautions.join(" ")).toMatch(/few fits go beyond 0\.30/);
    expect(report(betReport(t, {}, [0.2, 0.3])).cautions.join(" ")).toMatch(/Begin the range lower/);
    expect(report(betReport(asTrace({ ...exact(100, 20), gas: undefined }))).cautions.join(" ")).toMatch(/C is 20\..*doesn\u2019t say which gas/);
    expect(report(betReport(asTrace({ ...exact(100, 1.5) }), {}, [0.05, 0.3])).cautions.join(" ")).toMatch(/can\u2019t be used/);
  });
  test("a molecule needs an area, which can be typed", () => {
    const t = asTrace({ ...exact(100, 80), gas: { gas: "CO2", temperature: 195 } });
    expect(moleculeOf(t)).toBeUndefined();
    expect(betReport(t)).toMatch(/no agreed area for a molecule of carbon dioxide/);
    expect(report(betReport(t, { molecule: 0.17 })).results[0].value).toMatch(/^456\.8 /);
    expect(moleculeOf(asTrace({ gas: { gas: "Ar" } }))).toBe(0.142);
  });
  test("a file without a mass or a saturation pressure asks for it", () => {
    const p = exact(100, 80);
    const whole = asTrace({ x: p.x, y: p.y.map((v) => v * 0.25), yUnit: "cm3" });
    expect(betReport(whole)).toMatch(/Type its mass above/);
    expect(report(betReport(whole, { mass: 0.25 })).results[0].value).toMatch(/^435/);
    const kpa = asTrace({ x: p.x.map((v) => v * 100), y: p.y, xUnit: "kPa" });
    expect(report(betReport(kpa, { p0: 100 })).results[0].value).toMatch(/^435/);
    expect(report(betReport(kpa)).cautions.join(" ")).toMatch(/1 atm was taken/);
  });
  test("the volume of all pores is read near saturation", () => {
    const p = isothermOf(SILICA, { seed: 6, noise: 0 }).sweeps![0];
    expect(takenUpAt(p, 0.99)!.x).toBeCloseTo(0.992, 9);
    const a = areaOf(asTrace(p));
    if (typeof a === "string") throw new Error(a);
    // 0.95 in the pores, and a layer on the outside
    expect(a.pores!.volume).toBeCloseTo(0.95 + (40 * THICKNESS.harkins.at(0.992)) / 1000, 3);
    expect(areaOf(asTrace(exact(100, 80)))).not.toHaveProperty("pores");
  });
});

describe("pores", () => {
  test("the thickness equations agree with each other in the middle", () => {
    // 0.354 nm is one layer, and all four are near it at the start of the usual range
    for (const t of Object.values(THICKNESS)) expect(t.at(0.2)).toBeGreaterThan(0.38);
    expect(THICKNESS.harkins.at(0.5)).toBeCloseTo(0.1 * Math.sqrt(13.99 / (0.034 + Math.log10(2))), 9);
    expect(THICKNESS.halsey.at(Math.exp(-5))).toBeCloseTo(0.354, 9);
    expect(THICKNESS.black.at(0)).toBeCloseTo(0.298, 9);
  });
  test("a t-plot finds the narrow pores and the area outside of them", () => {
    // pores that are full all the way, and 60 m\u00b2/g outside of them
    const x = Float64Array.from(steps(0.02, 0.8, 40));
    const f = tPlot({ x, y: x.map((v) => (0.42 + (60 * THICKNESS.harkins.at(v)) / 1000) / asLiquid(GASES.N2)!) }, "harkins")!;
    expect(f.external).toBeCloseTo(60, 6);
    expect(f.micro).toBeCloseTo(0.42, 9);
    // in the example they still take up a little, which the slope then holds
    const carbon = tPlot(isothermOf(CARBON, { low: true, seed: 7, noise: 0 }).sweeps![0], "harkins")!;
    expect(off(carbon.micro, 0.42)).toBeLessThan(0.1);
    expect(carbon.external).toBeGreaterThan(60);
    const flat = tPlot(isothermOf(GRAINS, { seed: 7, noise: 0 }).sweeps![0], "harkins")!;
    expect(flat.external).toBeCloseTo(48, 6);
    expect(flat.micro).toBeCloseTo(0, 9);
    expect(tPlot(isothermOf(GRAINS, { seed: 7 }).sweeps![0], "harkins", [0.9, 0.901])).toBeNull();
  });
  test("a t-plot is fitted where narrow pores are full, whichever equation the thickness is from", () => {
    const wet = isothermOf(CARBON, { low: true, seed: 7, noise: 0 }).sweeps![0];
    for (const by of ["harkins", "halsey", "black", "kruk"] as const) {
      // a carbon on whose outside the layer grows as this equation says
      const more = (x: number) => (CARBON.outside * (THICKNESS[by].at(x) - THICKNESS.harkins.at(x))) / 1000 / asLiquid(GASES.N2)!;
      const f = tPlot({ x: wet.x, y: wet.y.map((v, i) => v + more(wet.x[i])) }, by)!;
      expect(off(f.micro, 0.42), by).toBeLessThan(0.08);
      expect(f.external, by).toBeLessThan(2 * CARBON.outside);
    }
    const told = (by: "black" | "kruk" | "harkins", range?: [number, number]) => report(tReport(asTrace(wet), by, {}, range)).cautions.join(" ");
    expect(told("black")).not.toContain("carbon black was made for");
    expect(told("black", [0.35, 0.5])).toContain("The equation for carbon black was made for p/p\u2080 from 0.2 to 0.5, which is t = 0.43 to 0.64 nm.");
    expect(told("kruk", [0.35, 0.5])).toMatch(/The fit begins at p\/p\u2080 0\.00\d+, where pores narrower than 2 nm can still be filling\..*t = 0\.48 nm/);
    for (const by of ["kruk", "harkins"] as const) expect(told(by)).not.toContain("still be filling");
  });
  test("the report of a t-plot says when there are no narrow pores", () => {
    const flat = report(tReport(asTrace({ ...isothermOf(GRAINS, { seed: 8 }).sweeps![0], name: "Grains" }), "harkins"));
    expect(flat.results[0]).toMatchObject({ name: "Micropore volume", value: "none found" });
    expect(flat.written.result).toMatch(/^Grains: no micropores and an external surface area of 4\d.* m\^\{2\}\/g, from a linear fit to the ~\{t\}-plot over ~\{t\} = 0\.\d+\u20130\.\d+ nm\.$/);
    expect(flat.written.method[0].text).toBe("Micropore volumes and external surface areas were obtained by the ~{t}-plot method with the thickness equation of Harkins and Jura.");
    const carbon = report(tReport(asTrace(isothermOf(CARBON, { low: true, seed: 8 }).sweeps![0]), "black"));
    expect(carbon.results.map((q) => q.name)).toEqual(["Micropore volume", "External surface area", "Micropore area"]);
    expect(tReport(asTrace({ ...exact(100, 80), gas: { gas: "Ar", temperature: 87.3 } }), "harkins")).toMatch(/only for nitrogen at 77 K, and this is argon at 87 K/);
  });
  test("pores that were made 8 nm wide come out so on the way down", () => {
    const { sweeps } = isothermOf(SILICA, { seed: 9, noise: 0 });
    const down = bjh(sweeps![1], "harkins")!;
    expect(off(modeOf(down, "log"), 8)).toBeLessThan(0.05);
    expect(off(down.volume, 0.95)).toBeLessThan(0.08);
    // the way up fills them later, by the factor it was made with
    expect(modeOf(bjh(sweeps![0], "harkins")!, "log")).toBeGreaterThan(9);
    for (const q of down.pores) {
      expect(q.from).toBeLessThan(q.width);
      expect(q.width).toBeLessThan(q.to);
    }
    const sum = poreCurve(down, "sum");
    expect(sum.y.at(-1)).toBeCloseTo(down.volume, 9);
    expect(poreCurve(down, "log").x).toHaveLength(down.pores.length);
  });
  test("one step alone is no distribution", () => {
    const x = [0.5, 0.6, 0.7, 0.75, 0.78, 0.8, 0.85, 0.9];
    const p = bjh({ x: Float64Array.from(x), y: Float64Array.from(x, (v) => (v > 0.79 ? 300 : 0) + 1) }, "harkins");
    expect(p).toBeNull();
  });
  test("the report of pore sizes warns of its artefacts", () => {
    const { sweeps } = isothermOf(SILICA, { seed: 10 });
    const r = report(poreReport(asTrace({ ...sweeps![1], down: true }), "harkins", "log"));
    expect(r.results[0]).toMatchObject({ name: "Modal pore diameter" });
    expect(r.results[0].value).toMatch(/^(7\.[5-9]|8\.)\d* nm$/);
    expect(r.cautions.join(" ")).toMatch(/20 to 30% too small/);
    expect(r.written.result).toMatch(/: a modal pore diameter of [78]\.\d* nm \(maximum of d~\{V\}\/dlog ~\{D\}\) and a volume of [\d.]+ cm\^\{3\}\/g for pores between [\d.]+ and [\d.]+ nm, from the desorption branch\.$/);
    // volume spread over all widths, and readings that end too early
    const wide = steps(0.3, 0.97, 40);
    const even = asTrace({ x: Float64Array.from(wide), y: Float64Array.from(wide, (v) => [6, 11, 20, 36].reduce((sum, width) => sum + takesUp({ outside: 10, meso: { volume: 0.1, width, spread: 0.2 } }, v, true), 0)), down: true });
    expect(report(poreReport(even, "harkins", "log")).cautions.join(" ")).toMatch(/no clear peak/);
    expect(poresOf(asTrace(exact(100, 80, [0.05, 0.1, 0.2])), "harkins")).toMatch(/^This branch has too few/);
    // a sudden loss at p/p0 0.45 is the cavitation of nitrogen
    const x = steps(0.3, 0.95, 40);
    const trapped = asTrace({ x: Float64Array.from(x), y: Float64Array.from(x, (v) => takesUp(GRAINS, v) + (v > 0.46 ? 60 : 0)), down: true });
    expect(report(poreReport(trapped, "harkins", "log")).cautions[0]).toMatch(/^A peak near 3\.8 nm/);
  });
});

describe("uptake", () => {
  const t = asTrace({ name: "MOF", x: Float64Array.from([10, 50, 100]), y: Float64Array.from([MMOL, 3 * MMOL, 4 * MMOL]), xUnit: "kPa", gas: { gas: "CO2", temperature: 298.15 } });
  test("it is read at a pressure, on a line between the readings", () => {
    expect(uptakeAt(t)!.amount).toBeCloseTo(4 * MMOL, 9);
    expect(uptakeAt(t, 30)!.amount).toBeCloseTo(2 * MMOL, 9);
    expect(uptakeAt(t, 120)).toBeNull();
    const r = report(uptakeReport(t, 30));
    expect(r.results.map((q) => q.value)).toEqual(["2.00 mmol/g", "44.83 cm^{3}(STP)/g", "88.0 mg/g"]);
    expect(r.written.result).toBe("MOF: an uptake of 2.00 mmol/g of carbon dioxide at 30 kPa and 298 K.");
    expect(r.written.method.map((m) => m.text)).toEqual(["Uptakes are excess amounts per gram of dry sample.", "Uptakes at pressures between two readings were interpolated linearly."]);
    expect(report(uptakeReport(t, 50)).written.method).toHaveLength(1);
    expect(report(uptakeReport(asTrace({ ...t, yUnit: "cm3" }), 50)).written.method[0].text).toBe("Uptakes are excess amounts for the whole sample.");
    expect(uptakeReport(t, 120)).toMatch(/lies outside/);
  });
  test("without a mass it is that of the whole sample", () => {
    expect(report(uptakeReport({ ...t, yUnit: "cm3" })).cautions[0]).toMatch(/for all of it/);
  });
});

/* ---------- files ---------- */

const bytes = (s: string) => new TextEncoder().encode(s);
const open = async (s: string | Uint8Array, name: string): Promise<Spectrum[]> => {
  const o = (await openFile(typeof s === "string" ? bytes(s) : s, name, (async () => ({})) as never)) as { traces?: Spectrum[]; collection?: { sets: { offers: { read(): Spectrum }[] }[] } };
  return o.traces ?? o.collection!.sets.flatMap((q) => q.offers.map((r) => r.read()));
};
const UP = [0.01, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.5, 0.7, 0.9, 0.98];
const DOWN = [0.9, 0.7, 0.5, 0.3];
const grains = (x: number, extra = 0) => takesUp(GRAINS, x) + extra;

describe("files", () => {
  test("an adsorption information file", async () => {
    const loop = (way: string, x: number[]) => `loop_\n_${way}_pressure\n_${way}_p0\n_${way}_amount\n${x.map((v) => `${(v * 101000).toFixed(3)} 101000 ${(grains(v, way === "desorp" ? 1 : 0) / MMOL).toFixed(6)}`).join("\n")}\n`;
    const aif = `data_raw2aif\n_exptl_adsorptive 'Nitrogen'\n_exptl_temperature 77.3\n_exptl_instrument 'Maker Model 1 S/N 99'\n_adsnt_sample_mass 0.125\n_adsnt_material_id 'Test powder'\n_adsnt_degas_temperature 393.15\n_units_temperature K\n_units_pressure Pa\n_units_mass g\n_units_loading mmol/g\n\n${loop("adsorp", UP)}\n${loop("desorp", DOWN)}`;
    const [t] = await open(aif, "test.aif");
    expect(t).toMatchObject({ name: "Test powder", kind: "iso", xUnit: "p/p0", yUnit: "cm3/g", gas: { gas: "N2", temperature: 77.3, p0: 101, mass: 0.125, degas: "120 \u00b0C" }, recorded: { instrument: "Maker Model 1" } });
    expect(t.sweeps!.map((q) => [q.down, q.x.length])).toEqual([[false, 11], [true, 5]]);
    expect(t.sweeps![0].y[2]).toBeCloseTo(grains(0.1), 3);
    expect(t.sweeps![1].y[0]).toBeCloseTo(grains(0.3, 1), 3);
  });
  test("a file of the database of NIST", () => {
    const j = { filename: "x", adsorbent: { name: "Some MOF" }, adsorbates: [{ name: "Carbon Dioxide" }], temperature: 298, adsorptionUnits: "mmol/g", pressureUnits: "bar", isotherm_data: [0.1, 0.4, 1].map((p) => ({ pressure: p, total_adsorption: 2 * p })) };
    const [t] = readSorptionText(JSON.stringify(j), "a.json")!;
    expect(t).toMatchObject({ name: "Some MOF, CO_{2}, 298 K", xUnit: "kPa", gas: { gas: "CO2", temperature: 298 } });
    expect([...t.x]).toEqual([10, 40, 100]);
    expect(t.y[2]).toBeCloseTo(2 * MMOL, 9);
    expect(() => readSorptionText(JSON.stringify({ ...j, adsorptionUnits: "molecules/unitcell" }), "a.json")).toThrow(/molecules\/unitcell/);
  });
  test("text of a Quantachrome program", () => {
    const head = "Quantachrome Instruments NovaWin - Data Acquisition and Reduction\nAnalysis                                Report\nOperator:Someone     Date:2020/01/01     Operator:Someone\nSample ID: Grains A      Filename: a.qps\nSample Weight: 0.2 g      Instrument: Nova Station A\nOutgas Time: 3.0 hrs      Outgas Temp.: 150.0 C\nAnalysis gas: Nitrogen      Bath temp.: 77.3 K\n\n";
    const rows = [...UP, ...DOWN].map((v) => `   ${v.toExponential(5)}     ${grains(v).toFixed(4)}`).join("\n");
    const [t] = readSorptionText(`${head}      Relative Pressure     Volume @ STP\n      P/Po     cc/g\n\n${rows}\n`, "a.txt")!;
    expect(t).toMatchObject({ name: "Grains A", xUnit: "p/p0", yUnit: "cm3/g", gas: { gas: "N2", temperature: 77.3, mass: 0.2, degas: "150 \u00b0C, 3 h" } });
    expect(t.recorded!.instrument).toBe("Quantachrome Nova");
    expect(t.sweeps).toHaveLength(2);
  });
  test("a printed report of Micromeritics", () => {
    const rows = UP.map((v) => `  ${v.toFixed(9)}   ${(v * 760).toFixed(4)}   ${grains(v).toFixed(4)}   01:0${UP.indexOf(v) % 10}`).join("\n");
    const said = `TriStar II 3020 2.00\n\n   Sample: Grains B\n   Operator: Someone\n\n   Started: 1/1/2020      Analysis Adsorptive: N2\n   Completed: 1/1/2020      Analysis Bath Temp.: 77.300 K\n   Sample Mass: 0.2000 g      Cold Free Space: 40 cm\u00b3\n\n   BET Surface Area: 48.1234 m\u00b2/g\n\n      Isotherm Tabular Report\n   Relative      Absolute      Quantity      Elapsed Time\n   Pressure (P/Po)   Pressure (mmHg)   Adsorbed (cm\u00b3/g STP)   (h:min)\n${rows}\n\n   Isotherm Linear Plot\n`;
    const [t] = readSorptionText(said, "b.txt")!;
    expect(t).toMatchObject({ name: "Grains B", xUnit: "p/p0", gas: { gas: "N2", temperature: 77.3, mass: 0.2, bet: 48.1234 }, recorded: { instrument: "Micromeritics TriStar II 3020" } });
    expect(t.x).toHaveLength(UP.length);
    expect(t.gas!.p0).toBeCloseTo(101.325, 2);
  });
  test("cells pasted from a sheet, with commas for the decimals and both ways side by side", () => {
    const comma = (v: number) => v.toFixed(4).replace(".", ",");
    const rows = UP.map((v, i) => [v, grains(v), DOWN[i], DOWN[i] && grains(DOWN[i], 1)].map((q) => (q === undefined ? "" : comma(q))).join("\t"));
    const pasted = ["Adsorption\t\tDesorption\t", "p/p0\tVa/cm3(STP) g-1\tp/p0\tVa/cm3(STP) g-1", ...rows].join("\n");
    const [t, more] = readSorptionText(pasted, "Pasted")!;
    expect(more).toBeUndefined();
    expect(t.sweeps!.map((q) => q.down)).toEqual([false, true]);
    expect(t.sweeps![1].y[0]).toBeCloseTo(grains(0.3, 1), 3);
    const read = readPasted(pasted) as unknown as { traces?: Spectrum[] } | Spectrum[];
    const first = (Array.isArray(read) ? read : (read.traces ?? []))[0];
    expect(first?.kind).toBe("iso");
  });
  test("text of BELSORP, with a table for each way and a row of zeros at the end", () => {
    const line = "====================";
    const table = (title: string, list: number[], extra: number) => [line, ` ${title} data`, line, '"No."\t"Pe/kPa"\t"P0/kPa"\t"Vd/ml"\t"V/ml(STP) g-1"', ...list.map((v, i) => `${i + 1}\t${(101 * v).toExponential(5)}\t101.00\t30.1\t${grains(v, extra).toFixed(4)}`), "0\t0\t0\t0\t0"];
    const said = ['"Instrument S/N:"\t1', '"Vs/ml:"\t27.7', '"Adsorptive:"\tN2', '"Meas. Temp./K:"\t77.00', '"Sample weight/g:"\t0.0500', '"Comment1:"\t"Grains E"'];
    const all = readSorptionText([...said, ...table("Adsorption", UP, 0), ...table("Desorption", DOWN, 1)].join("\n"), "e.dat")!;
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ name: "Grains E", xUnit: "p/p0", gas: { gas: "N2", temperature: 77, mass: 0.05, p0: 101 }, recorded: { instrument: "MicrotracBEL BELSORP" } });
    expect(all[0].sweeps!.map((q) => q.x.length)).toEqual([11, 5]);
  });
  test("several samples side by side are several isotherms", () => {
    const rows = UP.map((v) => [v, grains(v), v, 2 * grains(v)].join(","));
    const all = readSorptionText(["Oxide A,,Oxide B,", "Relative pressure (p/p0),Quantity adsorbed (cm3/g STP),Relative pressure (p/p0),Quantity adsorbed (cm3/g STP)", ...rows].join("\n"), "two.csv")!;
    expect(all.map((t) => t.name)).toEqual(["Oxide A", "Oxide B"]);
    expect(off(all[1].y[3], 2 * all[0].y[3])).toBeLessThan(1e-9);
  });
  test("the same amounts in another unit are not read twice, and nonsense is left out", () => {
    const rows = UP.map((v) => [v, grains(v), grains(v) / MMOL].join(";"));
    const all = readSorptionText(["p/p0;Quantity adsorbed (cm3/g STP);Quantity adsorbed (mmol/g)", "1.7E+14;507,255,185;2.2E+13", ...rows].join("\n"), "x.csv")!;
    expect(all).toHaveLength(1);
    expect(Math.max(...all[0].x)).toBeLessThan(1);
  });
  test("a comma between the thousands is no decimal comma", () => {
    // more gas than 1000 cm\u00b3/g, as active carbons take up
    const [x, y] = [[0.05, 0.1, 0.2, 0.4, 0.8], [850, 950, 1050, 1234, 1400]];
    const text = (p: (v: number) => string, q: (v: number) => string, sep: string) => ["Relative pressure (p/p0)" + sep + "Quantity adsorbed (cm3/g STP)", ...x.map((v, i) => p(v) + sep + q(y[i]))].join("\n");
    const us = (v: number) => v.toLocaleString("en-US");
    const de = (v: number, digits = 2) => v.toLocaleString("de-DE", { minimumFractionDigits: digits });
    for (const s of [text(String, us, "\t"), text(String, (v) => us(v) + ".50", "\t"), text(de, (v) => de(v, 1), ";"), text(de, (v) => de(v, 0), "\t")]) {
      const [t] = readSorptionText(s, "a.txt")!;
      expect([...t.x]).toEqual(x);
      expect([...t.y].map(Math.trunc)).toEqual(y);
    }
    // alone, 1,234 still is a number with a decimal comma
    const [low] = readSorptionText(text(de, (v) => de(v / 1000, 3), ";"), "a.txt")!;
    expect(low.y[3]).toBeCloseTo(1.234, 9);
  });
  test("a table of pyGAPS", () => {
    const rows = UP.map((v) => `${v * 1e5},${grains(v) / MMOL},ads`);
    const [t] = readSorptionText(["material,MCM", "adsorbate,nitrogen", "temperature,77.355", "pressure_mode,absolute", "pressure_unit,Pa", "material_basis,mass", "material_unit,g", "loading_basis,molar", "loading_unit,mmol", "data:[pressure,loading,branch,(otherdata)]", "pressure,loading,branch", ...rows].join("\n"), "m.csv")!;
    expect(t).toMatchObject({ name: "MCM", gas: { gas: "N2", temperature: 77.355 } });
    expect(t.x).toHaveLength(UP.length);
    expect(off(t.y[4], grains(0.2))).toBeLessThan(1e-6);
  });
  test("a JSON file of pyGAPS, and one of NIST that lists each gas", () => {
    const data = UP.map((v) => ({ pressure: v, loading: grains(v) / MMOL })).concat(DOWN.map((v) => ({ pressure: v, loading: grains(v, 1) / MMOL, branch: "des" })) as never);
    const j = { file_version: "3.0", material: "MCM", adsorbate: "nitrogen", temperature: -196, temperature_unit: "\u00b0C", pressure_mode: "relative", loading_basis: "molar", loading_unit: "mmol", material_basis: "mass", material_unit: "g", isotherm_data: data };
    const [t] = readSorptionText(JSON.stringify(j), "m.json")!;
    expect(t).toMatchObject({ name: "MCM", xUnit: "p/p0", yUnit: "cm3/g", gas: { gas: "N2" } });
    expect(t.gas!.temperature).toBeCloseTo(77.15, 9);
    expect(t.sweeps!.map((q) => q.x.length)).toEqual([11, 5]);
    expect(off(t.y[2], grains(0.1))).toBeLessThan(1e-9);
    // an old one, in bar and mmol/g without saying so
    const [old] = readSorptionText(JSON.stringify({ adsorbate: "CO2", temperature: 303, isotherm_data: data.slice(0, 5) }), "old.json")!;
    expect(old).toMatchObject({ name: "old, CO_{2}, 303 K", xUnit: "kPa" });
    expect(() => readSorptionText(JSON.stringify({ ...j, material_unit: "cm3" }), "m.json")).toThrow(/for each gram/);
    const nist = { adsorbent: { name: "MOF" }, adsorbates: [{ name: "Nitrogen" }], temperature: 298, adsorptionUnits: "mmol/g", pressureUnits: "bar", isotherm_data: [0.1, 0.5, 1].map((p) => ({ pressure: p, total_adsorption: null, species_data: [{ adsorption: p / 3 }] })) };
    expect(readSorptionText(JSON.stringify(nist), "n.json")![0].y[2]).toBeCloseTo(MMOL / 3, 9);
  });
  test("pressures of a warm gas that were divided by 1 atm go back to kPa", () => {
    const rows = [0.1, 0.3, 0.6, 0.98].map((v) => `${v}\t${40 * v}`);
    const [t] = readSorptionText(["Analysis Adsorptive:\tCO2", "Analysis Bath Temp.:\t273.15 K", "Sample Mass:\t0.1 g", "", "Relative Pressure (p/p\u00b0)\tQuantity Adsorbed (cm\u00b3/g STP)", ...rows].join("\n"), "warm.txt")!;
    expect(t.xUnit).toBe("kPa");
    expect(t.x[3]).toBeCloseTo(99.3, 1);
    expect(t.warnings[0]).toMatch(/relative to 1 atm/);
    // a real saturation pressure is far above what such an instrument reaches
    const [low] = readSorptionText(["Analysis Adsorptive:\tCO2", "Analysis Bath Temp.:\t273.15 K", "Sample Mass:\t0.1 g", "", "Relative Pressure (p/p\u00b0)\tQuantity Adsorbed (cm\u00b3/g STP)", ...[0.003, 0.01, 0.02, 0.029].map((v) => `${v}\t${900 * v}`)].join("\n"), "low.txt")!;
    expect(low.xUnit).toBe("p/p0");
  });
  test("other text is left alone", () => {
    expect(readSorptionText("Wavelength,Absorbance\n300,0.1\n301,0.2\n302,0.3\n", "a.csv")).toBeNull();
    expect(readSorptionText("Time,Pressure\n1,2\n2,3\n3,4\n", "a.csv")).toBeNull();
    expect(readSorptionText("{}", "a.json")).toBeNull();
  });
  test("numbers that somebody says are an isotherm", () => {
    const [x, y] = [Float64Array.from([0.1, 0.5, 1]), Float64Array.from([1, 2, 3])];
    expect(asIsotherm({ x, y })).toMatchObject({ xUnit: "p/p0", yUnit: "cm3/g", xUnitGuessed: true });
    const t = asIsotherm({ x, y, xTitle: "P (bar)", yTitle: "Uptake (mmol/g)" });
    expect([...t.x]).toEqual([10, 50, 100]);
    expect(t.xUnit).toBe("kPa");
    expect(t.y[0]).toBeCloseTo(MMOL, 9);
  });
});

/* ---------- binary files, built here ---------- */

/** A sample file of Micromeritics with only the parts that are read. */
function smp({ mass = 0.2, tube = [48, 16.1], measured, readings }: { mass?: number; tube?: number[]; measured?: number[]; readings: [number, number][] }): Uint8Array {
  const out = new Uint8Array(20000);
  const v = new DataView(out.buffer);
  const latin = (s: string, at: number) => [...s].forEach((c, i) => (out[at + i] = c.charCodeAt(0)));
  const wide = (s: string, at: number): number => {
    out.set([0xe0, 1, 0], at);
    v.setUint32(at + 3, 2 * s.length + 2, true);
    [...s].forEach((c, i) => v.setUint16(at + 7 + 2 * i, c.charCodeAt(0), true));
    return at + 9 + 2 * s.length;
  };
  latin("MIC##&&FS", 2);
  latin("SUBSET301", 200);
  const end = wide("Notes", wide("Grains C", 220));
  v.setFloat64(end + 4, mass, true);
  latin("SUBSET303", 1500);
  wide("ASAP 2020", 1520);
  latin("SUBSET320", 1700);
  wide("Nitrogen", 1720);
  latin("SUBSET400", 1900);
  readings.forEach(([x, y], i) => {
    const at = 2000 + 60 * i;
    v.setFloat64(at, x * 760, true);
    v.setFloat64(at + 8, x, true);
    // with the gas that fills the tube, which has a part in the bath
    const p = x * 760;
    const [cold, warm] = measured ?? tube;
    const inBath = (cold - warm) / (1 - 77.3 / 298);
    v.setFloat64(at + 16, y * mass + (tube.length ? x * (cold + inBath * (6.2e-5 * p - 0.003)) : 0), true);
  });
  const after = 2000 + 60 * (readings.length - 1) + 40;
  [760, 761, 77.3].forEach((n, i) => v.setFloat64(after + 8 * i, n, true));
  if (tube.length) [...tube, 6.2e-5, ...(measured ?? [1, 1])].forEach((n, i) => v.setFloat64(after + 100 + 8 * i, n, true));
  return out;
}

/** A file of Quantachrome: a list of blocks with a type, a length and what they hold. */
function qps(parts: Record<string, Record<string, string | number>>): Uint8Array {
  const strings: string[] = [];
  const index = (s: string) => (strings.includes(s) ? strings.indexOf(s) : strings.push(s) - 1);
  const body: number[] = [];
  const block = (type: number, data: number[]) => body.push(type, data.length & 255, data.length >> 8, ...data);
  const u32 = (n: number) => [...new Uint8Array(Uint32Array.of(n).buffer)];
  const f64 = (n: number) => [...new Uint8Array(Float64Array.of(n).buffer)];
  for (const [name, values] of Object.entries(parts)) {
    block(7, u32(index(name)));
    for (const [k, value] of Object.entries(values)) {
      block(5, u32(index(k)));
      block(6, typeof value === "string" ? [1, ...u32(index(value))] : [2, ...f64(value)]);
    }
  }
  const list = [...body];
  body.length = 0;
  for (const s of strings) block(3, [...s].map((c) => c.charCodeAt(0)));
  return Uint8Array.from([..."QBIN"].map((c) => c.charCodeAt(0)).concat(Array(8).fill(0), body, list));
}

describe("binary files", () => {
  const both = [...UP.map((v): [number, number] => [v, grains(v)]), ...DOWN.map((v): [number, number] => [v, grains(v, 1)])];
  test("a sample file of Micromeritics", async () => {
    const b = smp({ readings: both });
    expect(isSmp(b)).toBe(true);
    const [t] = await open(b, "000-001.SMP");
    expect(t).toMatchObject({ name: "Grains C", kind: "iso", xUnit: "p/p0", yUnit: "cm3/g", gas: { gas: "N2", temperature: 77.3, mass: 0.2 }, recorded: { instrument: "Micromeritics ASAP 2020" } });
    expect(t.sweeps!.map((q) => q.x.length)).toEqual([11, 5]);
    expect(off(t.sweeps![0].y[3], grains(0.15))).toBeLessThan(1e-9);
    expect(t.warnings).toEqual([]);
    expect(() => readSmp(smp({ readings: [] }), "a.smp")).toThrow(/No isotherm was found/);
  });
  test("the gas in the empty tube has to be known", () => {
    expect(() => readSmp(smp({ readings: both, tube: [] }), "a.smp")).toThrow(/how much gas the empty tube holds/);
    const [t] = readSmp(smp({ readings: both, tube: [45, 16] }), "a.smp");
    expect(off(t.sweeps![0].y[3], grains(0.15))).toBeLessThan(1e-9);
    expect(t.warnings[0]).toMatch(/45 and 16 cm\u00b3/);
    const [wrong] = readSmp(smp({ readings: both.map(([x, y]) => [x, y + 100 - 70 * x]) }), "a.smp");
    expect(wrong.warnings[0]).toMatch(/fall where the pressure is highest/);
    // what was measured counts more than what was typed
    const [m] = readSmp(smp({ readings: both, tube: [45, 16], measured: [31, 11.2] }), "a.smp");
    expect(off(m.sweeps![1].y[1], grains(0.5, 1))).toBeLessThan(1e-9);
    expect(m.warnings).toEqual([]);
  });
  test("a file of Quantachrome, with and without a mass", async () => {
    const data = Object.fromEntries([["NPoints", both.length], ...both.flatMap(([x, y], i): [string, string | number][] => {
      const n = String(i).padStart(3, "0");
      return [[`Pt#0#${n}`, x], [`Pt#1#${n}`, 760], [`Pt#2#${n}`, y * 0.2], [`PtFlg${n}`, i < UP.length ? "A" : "D"]];
    })]);
    const admin = { sampleId: "Grains D", sampleWeight: 0.2, instrumentType: "Nova 2000e S/N 7", outgasTemp: 200, outgasTime: 4, bathTemp: 77.35 };
    const b = qps({ adminData: admin, "material.Adsorbate": { name: "Nitrogen" }, Data: data });
    expect(isQps(b)).toBe(true);
    const [t] = await open(b, "d.qps");
    expect(t).toMatchObject({ name: "Grains D", gas: { gas: "N2", temperature: 77.35, mass: 0.2, degas: "200 \u00b0C, 4 h" }, recorded: { instrument: "Quantachrome Nova 2000e" } });
    expect(off(t.sweeps![0].y[3], grains(0.15))).toBeLessThan(1e-9);
    const [whole] = readQps(qps({ adminData: { ...admin, sampleWeight: 0 }, "material.Adsorbate": { name: "Nitrogen" }, Data: data }), "d.qps");
    expect(whole).toMatchObject({ yUnit: "cm3" });
    expect(whole.warnings[0]).toMatch(/doesn\u2019t say how much sample/);
    const [less] = readQps(qps({ adminData: admin, "material.Adsorbate": { name: "Nitrogen" }, Data: { ...data, NPoints: 20 } }), "d.qps");
    expect([t.warnings, less.warnings]).toEqual([[], [`The file says that it has 20 readings, and only ${both.length} could be read. It may have been cut off.`]]);
    expect(() => readQps(qps({ adminData: admin }), "d.qps")).toThrow(/holds no isotherm/);
  });
});

/* ---------- the page ---------- */

describe("isotherms among the other spectra", () => {
  test("kinds, labels and what goes together", () => {
    expect(KIND_NAME.iso).toBeTruthy();
    expect(yLabel(["iso"], "none", false, ["cm3/g"])).toMatch(/cm\^\{3\}/);
    expect(yLabel(["iso"], "none", false, ["mmol/g"])).toMatch(/mmol/);
    expect(unlike([{ kind: "iso", yUnit: "cm3/g" }, { kind: "iso", yUnit: "cm3" }])).toBe(true);
    const [n2] = exampleGas();
    expect(canPrepare(asTrace(n2))).toBe(false);
  });
  test("the example has isotherms both ways and two in kPa", () => {
    const all = exampleGas();
    expect(all.map((t) => t.xUnit)).toEqual(["p/p0", "p/p0", "p/p0", "kPa", "kPa"]);
    expect(all.flatMap((t) => sweepsApart(t))).toHaveLength(8);
    const [area] = [all[0]].map((t) => areaOf(asTrace({ ...t, ...t.sweeps![0] })));
    expect(typeof area === "string" ? area : off(area.fit.area, 499)).toBeLessThan(0.01);
  });
  test("a series can be taken from isotherms", () => {
    const [n2] = exampleGas();
    const t = asTrace({ ...n2, ...n2.sweeps![0] });
    expect(off(takeFrom(t, { take: "bet" }), 499)).toBeLessThan(0.01);
    expect(off(takeFrom(t, { take: "volume" }), 1.03)).toBeLessThan(0.01);
    expect(takeFrom(asTrace({ x: Float64Array.from([0.5, 0.6]), y: Float64Array.from([1, 2]) }), { take: "bet" })).toBeNaN();
    expect(describeTaking([t], { take: "bet" }).words).toBe("the BET surface area");
  });
  test("saved work keeps what the file said", () => {
    const list = exampleGas().map((t, i) => asTrace(t, i + 1));
    const saved = writeWork({ pictures: [], controls: { taken: "mmol/g", xlog: true }, view: { group: "gas", unit: "p/p0", normalise: "none", normaliseChosen: false }, structures: [], measure: {}, traces: [list[0], list[3]] } as unknown as StoredWork, "0");
    const { traces, controls } = readWork(saved) as unknown as { traces: Trace[]; controls: object };
    expect(traces[0]).toMatchObject({ kind: "iso", xUnit: "p/p0", yUnit: "cm3/g", gas: { gas: "N2", temperature: 77.3, p0: 101.3, mass: 0.0812 } });
    expect(traces[1]).toMatchObject({ xUnit: "kPa", gas: { gas: "CO2" } });
    expect(controls).toMatchObject({ taken: "mmol/g" });
    const odd = readWork(saved.replace('"p0":101.3', '"p0":"much"').replace('"gas":"CO2"', '"gas":5')) as unknown as { traces: Trace[] };
    expect(odd.traces[0].gas).not.toHaveProperty("p0");
    expect(odd.traces[1].gas).not.toHaveProperty("gas");
  });
  test("the caption and the methods text", () => {
    const traces = exampleGas().slice(0, 1).flatMap((t) => sweepsApart(t)).map((t, i) => asTrace({ ...t, recorded: { instrument: "Maker Model 1" }, gas: { ...t.gas, degas: "120 \u00b0C, 12 h" } }, i + 1));
    const shown: Shown = { traces, unit: "p/p0", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [], gas: { hollow: true } };
    expect(caption(shown)).toMatch(/nitrogen at 77 K on \[sample\]\..*Filled symbols show adsorption and open symbols desorption\./);
    const text = methods(shown, traces, [], "1").methods.join("\n");
    expect(text).toContain("Adsorption and desorption isotherms of nitrogen at 77 K were measured on a Maker Model 1.");
    expect(methods(shown, traces.slice(0, 1), [], "1").methods.join("\n")).toContain("Adsorption isotherms of nitrogen at 77 K were measured");
    expect(text).toContain("Before the measurement, samples were degassed at 120 \u00b0C for 12 h under [vacuum or flowing gas].");
  });
});
