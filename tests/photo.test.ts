import { describe, expect, it } from "vitest";
import { atomsOf, atomsReport, factorsIn, noAtoms, type Atom, type AtomLine } from "../src/core/atoms";
import { coreIn, CORES, nameOf } from "../src/core/levels";
import { coreOf, countIn, foundAt, isSurvey, mainOf, pairOf, parted, regionName, sampleOf, topOf, USUAL } from "../src/core/photo";
import { inShort, preparation, prepare } from "../src/core/prepare";
import { groundOf } from "../src/core/shirley";
import { enough, stateReport, stretchOf } from "../src/core/stated";
import { fitStates, lineAt, overOthers, sizeOf, type StatesFit, type StatesInput } from "../src/core/states";
import { explainSurvey, suggestInSurvey, surveyPeaks, surveyReport } from "../src/core/surveyed";
import type { Trace } from "../src/core/trace";
import type { Spectrum } from "../src/core/types";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { caption, methods, type Shown } from "../src/core/writeup";
import { exampleXps, MADE } from "../src/example-xps";
import { counts } from "./photons";

const grid = (from: number, to: number, step: number) => Float64Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
const plainFit = (o: Partial<StatesInput> & { n?: number }): StatesInput => ({ ground: "shirley", shape: "product", mix: 0.3, pair: null, states: Array.from({ length: o.n ?? 1 }, () => ({ name: "" })), ...o });
const fitted = (r: StatesFit | string): StatesFit => {
  if (typeof r === "string") throw new Error(r);
  return r;
};
const ALL = exampleXps();
const the = (sample: number, region: string) => ALL.find((t) => t.photo!.sample === MADE[sample].sample && t.photo!.region === region)!;
const part = (t: Spectrum, [a, b]: [number, number]) => {
  const i = [...t.x.keys()].filter((k) => t.x[k] >= a && t.x[k] <= b);
  return { x: Float64Array.from(i, (k) => t.x[k]), y: Float64Array.from(i, (k) => t.y[k]), count: countIn(t.y, t.photo?.count) };
};

describe("levels and regions", () => {
  it("knows a line by the ways people write it", () => {
    for (const s of ["Ti 2p", "Ti2p", "Ti 2p3/2", "Ti2p3", "ti 2p", "Ti 2p_{3/2}", "Ti 2p scan"]) expect([s, coreIn(s)?.element, coreIn(s)?.shell]).toEqual([s, "Ti", "2p"]);
    for (const s of ["", "Survey", "Valence", "Cu LMM", "Xx 2p", "C 9s"]) expect(coreIn(s)).toBeNull();
  });
  it("has two lines for every level but s, as far apart as is known", () => {
    // handbook values, in eV
    for (const [line, split] of [["Ti 2p", 5.7], ["Au 4f", 3.67], ["Ag 3d", 6.0], ["Cd 3d", 6.74], ["Pb 4f", 4.86], ["S 2p", 1.18], ["Si 2p", 0.63], ["Cu 2p", 19.8], ["Pt 4f", 3.35]] as const) expect(Math.abs(coreIn(line)!.split - split), line).toBeLessThan(0.15);
    expect([pairOf(coreIn("Ti 2p"))!.ratio, pairOf(coreIn("Cd 3d"))!.ratio, pairOf(coreIn("Au 4f"))!.ratio]).toEqual([1 / 2, 2 / 3, 3 / 4]);
    expect(pairOf(coreIn("C 1s"))).toBeNull();
    // the table has both, unless the X-rays can't reach the second one
    const alone = [...CORES.values()].flat().filter((c) => c.shell[1] !== "s" && !(c.strength.Al[1] > 0.2 * c.strength.Al[0] && c.strength.Al[1] < c.strength.Al[0]));
    expect(alone.map((c) => c.at).every((e) => e > 1350), alone.map(nameOf).join()).toBe(true);
  });
  it("has the cross sections of Scofield", () => {
    // Al K\u03b1, both lines together, from his paper
    for (const [line, sigma] of [["C 1s", 1], ["O 1s", 2.93], ["N 1s", 1.8], ["F 1s", 4.43], ["Si 2p", 0.817], ["Ti 2p", 7.91], ["Cu 2p", 25.1], ["Ag 3d", 18.04], ["Au 4f", 17.12]] as const) {
      const [a, b] = coreIn(line)!.strength.Al;
      expect((a + b) / sigma, line).toBeCloseTo(1, 1.5);
    }
    // for the line that each element is measured by, the areas are as the numbers of electrons in the two levels
    for (const c of USUAL.map((e) => mainOf(e)!)) if (c.split) expect(Math.abs(c.strength.Al[1] / c.strength.Al[0] / pairOf(c)!.ratio - 1), `${c.element} ${c.shell}`).toBeLessThan(0.1);
  });
  it("measures each element by its usual line", () => {
    expect(["C", "Ti", "Au", "Si", "Al", "Mg", "Cd", "Pb", "Cu"].map((e) => mainOf(e)!.shell)).toEqual(["1s", "2p", "4f", "2p", "2p", "1s", "3d", "4f", "2p"]);
    // Mg K\u03b1 has too little energy for Mg 1s
    expect(mainOf("Mg", "Mg")!.shell).toBe("2s");
  });
  it("takes a name apart", () => {
    expect(parted("Sample A_C1s scan")).toEqual({ region: "C 1s", rest: "Sample A" });
    expect(parted("Film 3 Ti 2p3/2")).toEqual({ region: "Ti 2p_{3/2}", rest: "Film 3" });
    expect(parted("XPS survey of film")).toMatchObject({ region: "Survey" });
    expect(parted("Pristine")).toEqual({ rest: "Pristine" });
  });
  it("finds the level of a region without a name", () => {
    const bare = { ...the(1, "C 1s"), name: "Trace", photo: {} };
    expect(coreOf(bare)).toMatchObject({ element: "C", shell: "1s" });
    expect(coreOf({ ...bare, photo: { region: "Valence" } })).toBeNull();
    expect(coreOf(the(0, "Survey"))).toBeNull();
    expect([regionName(the(0, "Survey")), regionName(the(0, "Ti 2p"))]).toEqual(["survey", "Ti 2p"]);
  });
});

describe("what one count is", () => {
  const mean = grid(0, 20, 0.1).map((v) => 400 + 3000 * Math.exp(-(((v - 10) / 1.2) ** 2)));
  it("is seen from the scatter, whatever the unit", () => {
    const y = counts(mean, 5);
    expect(countIn(y)).toBe(1);
    const per = y.map((v) => v / 2.5);
    expect(countIn(per)! / 0.4).toBeGreaterThan(0.7);
    expect(countIn(per)! / 0.4).toBeLessThan(1.4);
  });
  it("isn't more than what the file says, and is unknown for what can't be counts", () => {
    expect(countIn(counts(mean, 5).map((v) => v / 2.5), 0.1)).toBe(0.1);
    expect(countIn(mean.map((v) => v - 1000))).toBeUndefined();
  });
});

describe("backgrounds", () => {
  const x = grid(450, 470, 0.05);
  it("Shirley: finds the step that belongs to the lines", () => {
    // a line and a background that has gone up with its area
    const line = x.map((v) => 1000 * lineAt((v - 460) / 1.3, "product", 0));
    const total = line.reduce((s, v) => s + v, 0);
    let sum = 0;
    const step = line.map((v, i) => 200 + (300 * (sum += (v + (line[i - 1] ?? 0)) / 2)) / total);
    const r = groundOf({ x, y: line.map((v, i) => v + step[i]) }, "shirley");
    expect(r.open).toBeUndefined();
    expect(Math.max(...r.y.map((v, i) => Math.abs(v - step[i])))).toBeLessThan(0.1);
    // a plain line under it would take a third off the readings to the right of the peak
    const straight = groundOf({ x, y: line.map((v, i) => v + step[i]) }, "line");
    expect(straight.y[200]).toBeCloseTo(350, 0);
  });
  it("Tougaard: finds the electrons that lost energy", () => {
    const y0 = x.map((v) => 1000 * lineAt((v - 455) / 1.2, "product", 0));
    const y = Float64Array.from(y0);
    // each reading passes on a share of what is above the line at all higher losses
    const under = x.map((v, i) => { let s = 0; for (let j = 0; j < i; j++) s += (y[j] * 2866 * (v - x[j]) * 0.05) / (1643 + (v - x[j]) ** 2) ** 2; y[i] = y0[i] + s; return s; });
    const r = groundOf({ x, y }, "tougaard");
    expect(Math.max(...r.y.map((v, i) => Math.abs(v - under[i])))).toBeLessThan(0.02 * Math.max(...under));
  });
  it("Shirley: stays between its two ends in noise, and is a straight line where it never settles", () => {
    let open = 0;
    for (let k = 1; k <= 40; k++) {
      const y = counts(x.map((v) => 5000 + 25 * (v - 450)), k);
      const [r, line] = [groundOf({ x, y }, "shirley"), groundOf({ x, y }, "line").y];
      expect(Math.min(...r.y)).toBeGreaterThanOrEqual(Math.min(...line) - 1e-9);
      expect(Math.max(...r.y)).toBeLessThanOrEqual(Math.max(...line) + 1e-9);
      if (!r.open) continue;
      open++;
      expect([r.way, [...r.y]]).toEqual(["line", [...line]]);
    }
    expect(open).toBeGreaterThan(10);
  });
  it("says where a step can't be, and does without one for a flat spectrum", () => {
    const y = x.map((v) => 1000 - 10 * (v - 450) + 500 * lineAt((v - 460) / 1.3, "product", 0));
    expect(groundOf({ x, y }, "shirley").falls).toBe(true);
    expect(groundOf({ x, y: x.map(() => 7) }, "shirley").y.every((v) => v === 7)).toBe(true);
    expect([...groundOf({ x, y }, "none").y].every((v) => v === 0)).toBe(true);
  });
});

describe("lines", () => {
  it("have the area and width that follow from their shape", () => {
    // Gaussian: sqrt(pi/(4 ln2)); Lorentzian: pi/2
    expect(sizeOf("product", 0).area).toBeCloseTo(Math.sqrt(Math.PI / (4 * Math.LN2)), 6);
    expect(sizeOf("sum", 1).area).toBeCloseTo(Math.PI / 2, 6);
    expect(sizeOf("sum", 0.4).area).toBeCloseTo(0.4 * (Math.PI / 2) + 0.6 * Math.sqrt(Math.PI / (4 * Math.LN2)), 6);
    for (const m of [0, 0.3, 1]) expect(sizeOf("sum", m).width).toBeCloseTo(1, 6);
    // a product is a little narrower than its parts
    expect(sizeOf("product", 0.3).width).toBeCloseTo(0.965, 2);
  });
  it("have a tail on the side of high binding energies only", () => {
    expect(lineAt(2, "product", 0.3, 1, 0)).toBeGreaterThan(5 * lineAt(-2, "product", 0.3, 1, 0));
  });
});

describe("fits of states", () => {
  it("find what the simulated samples are made of", () => {
    for (const [k, region] of [[0, "Ti 2p"], [0, "O 1s"], [0, "C 1s"], [1, "Ti 2p"], [1, "O 1s"], [1, "C 1s"]] as const) {
      const t = the(k, region);
      const made = MADE[k].states.filter((s) => s.core === region).sort((a, b) => a.at - b.at);
      const all = made.reduce((s, q) => s + q.share, 0);
      const p = part(t, stretchOf(t, coreOf(t)));
      const tries = [1, 2, 3, 4].map((n) => fitted(fitStates(p, plainFit({ n, pair: pairOf(coreOf(t)) }))));
      const f = tries[enough(tries)];
      expect(f.states, t.name).toHaveLength(made.length);
      f.states.forEach((s, i) => {
        expect(Math.abs(s.x.v - made[i].at - MADE[k].charge), `${t.name} ${made[i].at}`).toBeLessThan(0.05);
        expect(Math.abs(s.share.v - made[i].share / all), `${t.name} ${made[i].at}`).toBeLessThan(0.02);
      });
    }
  });
  const x = grid(80, 95, 0.05);
  const au = { split: 3.67, ratio: 0.75 };
  const pair = (at: number, h: number, w: number, split = 3.67, ratio = 0.75) => x.map((v) => h * lineAt((v - at) / w, "product", 0.2) + h * ratio * lineAt((v - at - split) / w, "product", 0.2));
  it("fit a distance, a ratio, a share of Lorentzian and widths when asked", () => {
    const y = pair(84, 9000, 0.8, 3.72, 0.72).map((v) => v + 50);
    const f = fitted(fitStates({ x, y: counts(y, 3), count: 1 }, plainFit({ ground: "line", pair: au, mix: null, freeSplit: true, freeRatio: true })));
    expect(f.pair!.split.v).toBeCloseTo(3.72, 2);
    expect(f.pair!.ratio.v).toBeCloseTo(0.72, 1.5);
    expect(f.mix.v).toBeCloseTo(0.2, 1);
    expect(f.chi).toBeLessThan(1.3);
    const two = pair(84, 9000, 0.8).map((v, i) => v + pair(85.2, 4000, 1.4)[i] + 50);
    const g = fitted(fitStates({ x, y: counts(two, 4), count: 1 }, plainFit({ n: 2, ground: "line", pair: au, mix: 0.2, freeWidths: true })));
    expect(g.states.map((s) => s.width.v / sizeOf("product", 0.2).width)).toEqual([expect.closeTo(0.8, 1), expect.closeTo(1.4, 1)]);
  });
  it("give errors that hold", () => {
    // so many spectra that differ in their noise only
    const y = pair(84, 800, 1).map((v, i) => v + pair(85.3, 500, 1)[i] + 40);
    const off: number[] = [];
    const shares: number[] = [];
    for (let seed = 1; seed <= 40; seed++) {
      const f = fitted(fitStates({ x, y: counts(y, seed), count: 1 }, plainFit({ ground: "line", pair: au, mix: 0.2, states: [{ name: "a", at: 84 }, { name: "b", at: 85.3 }] })));
      off.push((f.states[1].x.v - 85.3) / f.states[1].x.error);
      shares.push((f.states[1].share.v - 5 / 13) / f.states[1].share.error);
    }
    for (const list of [off, shares]) {
      const spread = Math.sqrt(list.reduce((s, v) => s + v * v, 0) / list.length);
      expect(spread).toBeGreaterThan(0.6);
      expect(spread).toBeLessThan(1.5);
    }
  });
  it("hold a state where it was put, and follow the tail of a metal", () => {
    const y = pair(84, 5000, 0.8).map((v) => v + 50);
    const held = fitted(fitStates({ x, y, count: 1 }, plainFit({ ground: "line", pair: au, mix: 0.2, states: [{ name: "x", at: 84.3, held: true }] })));
    expect([held.states[0].x.v, held.states[0].held]).toEqual([84.3, true]);
    const steep = x.map((v) => 50 + 5000 * (lineAt((v - 84) / 0.8, "product", 0.3, 0.8, 0.2) + 0.75 * lineAt((v - 87.67) / 0.8, "product", 0.3, 0.8, 0.2)));
    const f = fitted(fitStates({ x, y: counts(steep, 6), count: 1 }, plainFit({ ground: "line", pair: au, states: [{ name: "Au", tail: true }] })));
    const without = fitted(fitStates({ x, y: counts(steep, 6), count: 1 }, plainFit({ ground: "line", pair: au })));
    expect(f.states[0].x.v).toBeCloseTo(84, 1);
    expect(f.tail!.steep.v).toBeCloseTo(0.8, 0);
    expect(f.chi).toBeLessThan(0.5 * without.chi);
  });
  it("say why a fit can't be done", () => {
    const p = { x: grid(80, 81, 0.2), y: grid(80, 81, 0.2) };
    expect(fitStates(p, plainFit({}))).toMatch(/too few/);
    expect(fitStates({ x, y: x.map(() => 0) }, plainFit({}))).toMatch(/Nothing stands above/);
    expect(fitStates({ x, y: pair(84, 100, 1) }, plainFit({ states: [{ name: "", at: 200 }] }))).toMatch(/200 eV lies outside/);
    expect(fitStates({ x, y: x }, plainFit({ states: [] }))).toMatch(/Add a state/);
    expect(fitStates({ x, y: x }, plainFit({ n: 11 }))).toMatch(/up to 10/);
  });
  it("are written up with their numbers and doubts", () => {
    const t = the(1, "Ti 2p");
    const core = coreOf(t);
    const range = stretchOf(t, core);
    const o = plainFit({ pair: pairOf(core), states: [{ name: "Ti^{3+}", at: 456.9 }, { name: "Ti^{4+}", at: 458.6 }] });
    const f = fitted(fitStates(part(t, range), o));
    const r = stateReport({ trace: { ...t, recorded: undefined }, core, range, input: o, fit: f, others: overOthers(part(t, range), o, f) });
    expect(r.results.map((q) => q.name)).toEqual(["Ti^{3+}", "Ti^{4+}"]);
    expect(r.results[1].value).toMatch(/^458\.6\d \u00b1 0\.01 eV$/);
    expect(r.written.result).toMatch(/with the components Ti\^\{3\+\} and Ti\^\{4\+\}, with Ti 2p_\{3\/2\} at 456\.9\d \u00b1 0\.0\d and 458\.6\d \u00b1 0\.0\d eV and 28\.\d \u00b1 0\.\d% and 71\.\d \u00b1 0\.\d% of the area, respectively/);
    expect(r.written.method.map((m) => m.text).join(" ")).toContain("Uncertainties (\u00b1) are standard errors of the fit. Binding energies also have the uncertainty of the charge reference, [0.1 eV].");
    expect(r.written.method.map((m) => m.text).join(" ")).toContain("The Ti 2p doublet was constrained to a spin\u2013orbit splitting of 5.75 eV and an area ratio of 2:1.");
    expect(r.written.method[0].text).toBe("XPS peaks were fitted by least squares above a Shirley background with Gaussian\u2013Lorentzian product functions (30% Lorentzian) of the same FWHM in each region.");
    // what was left free isn't said to be bound, and what was bound is said also where the other was free
    const said = (more: Partial<StatesInput>) => {
      const p = plainFit({ pair: pairOf(core), ...more });
      return stateReport({ trace: t, core, range, input: p, fit: fitted(fitStates(part(t, range), p)), others: [] }).written;
    };
    expect(said({ freeSplit: true }).method.at(-1)!.text).toBe("The Ti 2p doublet was constrained to an area ratio of 2:1.");
    expect(said({ freeRatio: true }).method.at(-1)!.text).toBe("The Ti 2p doublet was constrained to a spin\u2013orbit splitting of 5.75 eV.");
    expect(said({ freeSplit: true, freeRatio: true }).method.map((m) => m.text).join(" ")).not.toContain("constrained");
    const one = said({ ground: "line", shape: "sum", mix: null });
    expect(one.result).toMatch(/ eV with one component, with Ti 2p_\{3\/2\} at 45\d\.\d\d \u00b1 0\.\d\d eV \(FWHM \d\.\d\d eV\)\.$/);
    expect(one.method[0].text).toBe("XPS peaks were fitted by least squares above a linear background with Gaussian\u2013Lorentzian sum functions, with the Lorentzian fraction as a free parameter.");
    expect(r.cautions.join(" ")).toContain("If the sample held a charge");
    // and so is the width, which is less than w for a product of the two curves
    const [, ofW, wide] = [...(/half maximum is ([\d.]+) w/.exec(r.steps.join(" ")) ?? []), /^([\d.]+) eV wide/.exec(r.results[0].note ?? "")?.[1]].map(Number);
    expect(ofW).toBeCloseTo(0.958, 2);
    expect(ofW * Number(/w = ([\d.]+) eV\. Area/.exec(r.steps.join(" "))![1])).toBeCloseTo(wide, 1);
    // the area that the working gives is the one it is worked out from
    const [, h, w, area] = /h = ([\d.]+), w = ([\d.]+) eV\. Area = [\d.]+ \u00d7 h \u00d7 w \u00d7 \(1 \+ 0\.5\) = ([\d.]+)/.exec(r.steps.join(" "))!.map(Number);
    expect((h * w * 1.5 * sizeOf("product", 0.3).area) / area).toBeCloseTo(1, 2);
    const many = fitted(fitStates(part(t, range), plainFit({ n: 5, pair: pairOf(core) })));
    expect(stateReport({ trace: t, core, range, input: plainFit({ n: 5, pair: pairOf(core) }), fit: many, others: [] }).cautions.join(" ")).toMatch(/closer together than half|poorly fixed|almost no area/);
  });
});

describe("surveys", () => {
  it.each([0, 1])("show the elements of the simulated sample %i", (k) => {
    const t = the(k, "Survey");
    const peaks = surveyPeaks(t);
    const found = suggestInSurvey(t, peaks);
    expect(found.map((e) => e.element).sort()).toEqual(["C", "O", "Ti"]);
    const e = explainSurvey(t, peaks, ["C", "O", "Ti"]);
    // every peak is one of theirs
    expect(e.peaks.filter((p) => !p.named && !p.why)).toEqual([]);
    expect(e.moved > 1).toBe(k === 0);
    const r = surveyReport(t.name, e);
    expect(r.results[0].value).toBe("C, O and Ti");
    expect(r.cautions.join(" ").includes("so the sample held a charge")).toBe(k === 0);
  });
  it("say when a chosen element has no line there", () => {
    const t = the(0, "Survey");
    const e = explainSurvey(t, surveyPeaks(t), ["C", "Ag"]);
    expect(surveyReport("x", e).cautions.join(" ")).toMatch(/Ag should also show|No clear peak lies at the lines of Ag/);
  });
});

describe("composition", () => {
  const linesOf = (k: number, more: Partial<AtomLine> = {}): AtomLine[] => ["Ti 2p", "O 1s", "C 1s"].map((r) => ({ trace: the(k, r), core: coreIn(r)!, range: stretchOf(the(k, r), coreIn(r)), ground: "shirley" as const, ...more }));
  it.each([0, 1])("is that of the simulated sample %i", (k) => {
    for (const ground of ["shirley", "tougaard"] as const) {
      for (const a of atomsOf(linesOf(k, { ground }), { deeper: 0.75 })) {
        const made = MADE[k].states.filter((s) => s.core.startsWith(`${a.line.core.element} `)).reduce((s, q) => s + q.share, 0);
        expect(Math.abs(a.share.v - made), a.line.core.element).toBeLessThan(0.006);
      }
    }
  });
  it.each([
    ["Ti 2p", 5.22, 2.69], ["Fe 2p", 10.82, 5.6], ["Cd 3d", 11.95, 8.27], ["In 4d", 1.34, 0.935], ["Au 4f", 9.58, 7.54],
    // both lines at one energy in the table
    ["Mn 3p", 0.938, 0.485], ["Fe 3p", 1.1, 0.569], ["Co 3p", 1.27, 0.66], ["Ce 4d", 4.09, 2.84], ["Gd 4d", 6.14, 4.26], ["Er 4d", 7.41, 5.15], ["Au 5d", 1.05, 0.758],
    // the second line was missing
    ["Cd 4d", 1.11, 0.778], ["Cs 5p", 0.332, 0.1697], ["Hg 5d", 1.21, 0.869],
    // 4f shells that aren't full
    ["Sm 4f", 0.477, 0.374], ["Gd 4f", 0.804, 0.63], ["Tb 4f", 1.1, 0.867], ["Dy 4f", 1.39, 1.1], ["Ho 4f", 1.73, 1.37], ["Er 4f", 2.13, 1.69], ["Tm 4f", 2.59, 2.05], ["Yb 4f", 3.11, 2.47],
  ] as const)("counts both lines of %s with their cross sections", (name, first, second) => {
    // two atoms to three of oxygen, with the cross sections for Al K\u03b1 from Scofield's table 2
    const made = (line: string, atoms: number, sigma: readonly number[]): AtomLine => {
      const core = coreIn(line)!;
      const x = grid(core.at - 20, core.at + core.split + 20, 0.05);
      const seen = atoms * ((1486.6 - core.at) / 1000) ** 0.75;
      const y = x.map((v) => 50 + 1e4 * seen * sigma.reduce((s, q, i) => s + q * Math.exp(-0.5 * (v - core.at - i * core.split) ** 2), 0));
      return { trace: { ...the(0, "O 1s"), x, y, raw: undefined, photo: { photon: 1486.6, region: line } }, core, range: [core.at - 9, core.at + core.split + 9], ground: "line" };
    };
    const [metal] = atomsOf([made(name, 2, [first, second]), made("O 1s", 3, [2.93])], { deeper: 0.75 });
    expect(100 * metal.share.v).toBeCloseTo(40, 0);
  });
  const nitrogen = (y: Float64Array, ground: AtomLine["ground"]): AtomLine => {
    const trace = { ...the(0, "O 1s"), x: grid(393, 407, 0.1), y, raw: undefined, photo: { photon: 1486.6, region: "N 1s" } };
    return { trace, core: coreIn("N 1s")!, range: stretchOf(trace, coreIn("N 1s")), ground };
  };
  it.each(["shirley", "tougaard"] as const)("makes no element out of noise over a %s background that rises, and finds one that is there", (ground) => {
    const seen = (high: number) => Array.from({ length: 60 }, (_, k) => {
      const y = counts(grid(393, 407, 0.1).map((v) => 5000 + 36 * (v - 393) + high * Math.exp(-0.5 * ((v - 399.5) / 0.7) ** 2)), k + 1);
      return atomsOf([linesOf(0)[2], nitrogen(y, ground)], { deeper: 0.75 })[1].clear;
    }).filter(Boolean).length;
    expect(seen(0)).toBe(0);
    expect(seen(1500)).toBe(60);
  });
  it.each([[2000, 0.1], [500, 0.3]])("gives areas errors as large as they scatter, over %i counts and a step of %f of the line for each eV", (level, step) => {
    // a line at one side of a wide range, as Fe 2p has it
    const x = grid(393, 423, 0.1);
    const seen = (k: number, to: number): Atom => {
      let sofar = 0;
      const y = counts(x.map((v) => {
        const line = 3000 * Math.exp(-0.5 * ((v - 399.5) / 0.7) ** 2);
        sofar += 0.1 * line;
        return level + line + step * sofar;
      }), k);
      const trace = { ...the(0, "O 1s"), x, y, raw: undefined, photo: { photon: 1486.6, region: "N 1s" } };
      return atomsOf([{ trace, core: coreIn("N 1s")!, range: [393, to], ground: "shirley" }], { deeper: 0.75 })[0];
    };
    for (const to of [406, 423]) {
      const all = Array.from({ length: 60 }, (_, k) => seen(k + 1, to));
      const [area, error] = [all.reduce((s, a) => s + a.area, 0) / 60, all.reduce((s, a) => s + a.error, 0) / 60];
      const scatter = Math.sqrt(all.reduce((s, a) => s + (a.area - area) ** 2, 0) / 59);
      expect(scatter / error, `up to ${to} eV`).toBeGreaterThan(0.6);
      expect(scatter / error, `up to ${to} eV`).toBeLessThan(1.3);
      expect(all.every((a) => a.stands)).toBe(true);
    }
    // a strong line isn't said to be lost in the noise when it is only its area that is uncertain
    const [near, wide] = [406, 423].map((to) => atomsReport("Film", [seen(1, to)], { deeper: 0.75 }).cautions.join(" "));
    expect(near).not.toMatch(/upper limit/);
    if (step > 0.2) expect(wide).toContain("The area of N 1s hangs so much on the readings at the ends of its range that only an upper limit is given.");
  });
  it("says where a straight line took the place of the Shirley background", () => {
    // a line that is small beside the rise of the background, without noise
    const y = grid(393, 407, 0.1).map((v) => 5000 + 200 * (v - 393) + 900 * Math.exp(-0.5 * ((v - 399.5) / 0.7) ** 2));
    const a = atomsOf([linesOf(0)[1], { ...nitrogen(y, "shirley"), range: [394, 406] }], { deeper: 0.75 });
    expect([a[1].under.way, a[1].under.open, a[1].clear]).toEqual(["line", true, true]);
    const r = atomsReport("Film", a, { deeper: 0.75 });
    expect(r.cautions.join(" ")).toContain("The Shirley background under N 1s didn\u2019t settle");
    expect(r.steps.join(" ")).toMatch(/N 1s: area \S+( \u00b1 \S+)? over a straight line \(the Shirley background didn\u2019t settle\)/);
    expect(r.written.method[0].text).toContain("above Shirley and linear backgrounds");
  });
  it("comes out the same from one line of a doublet as from both", () => {
    const [ti, ...rest] = linesOf(0);
    const [half] = atomsOf([{ ...ti, range: [458.3, 463] }, ...rest], { deeper: 0.75 });
    expect(half.both).toBe(false);
    expect(half.share.v).toBeCloseTo(0.22, 1.5);
  });
  it("takes the factors of the instrument, and says what it can't read", () => {
    const { own, unread } = factorsIn("C 1s 0.296, O 1s: 0,711; Ti 2p 2.001, nonsense", coreIn);
    expect([...own]).toEqual([["C 1s", 0.296], ["O 1s", 0.711], ["Ti 2p", 2.001]]);
    expect(unread).toEqual(["nonsense"]);
    const a = atomsOf(linesOf(0), { deeper: 0.75, own });
    expect(a[0].area / a[0].factor / (a[1].area / a[1].factor)).toBeCloseTo((a[0].area / 2.001) / (a[1].area / 0.711), 9);
    expect(atomsReport("x", a, { deeper: 0.75, own }).written.method[0].text).toBe("Atomic percentages were calculated from the peak areas of Ti 2p, O 1s and C 1s above Shirley backgrounds, with the relative sensitivity factors of the instrument.");
    own.delete("O 1s");
    expect(atomsReport("x", atomsOf(linesOf(0), { deeper: 0.75, own }), { deeper: 0.75, own }).written.method[0].text).toMatch(/kinetic energy\)\. For Ti 2p and C 1s, the factors of the instrument were used\.$/);
  });
  it("is written up so that it can be worked out again", () => {
    const a = atomsOf(linesOf(1), { deeper: 0.75 });
    const r = atomsReport("Film", a, { deeper: 0.75 });
    expect(r.written.result).toMatch(/^Film: 3[12]\.\d \u00b1 0\.\d at\.% Ti, 6[12]\.\d \u00b1 0\.\d at\.% O and [56]\.\d \u00b1 0\.\d at\.% C\.$/);
    expect(r.written.method.map((m) => m.text).join(" ")).toContain("Uncertainties (\u00b1) include counting statistics only. The sensitivity factors add an estimated 10 to 20% of each value.");
    const how = "with relative sensitivity factors from the product of photoionisation cross section, analyser transmission and electron escape depth, the latter taken as proportional to ~{E}_{k}^{0.75} (~{E}_{k}: kinetic energy).";
    expect(r.written.method[0].text).toContain(how);
    const sums = [...r.steps.join("\n").matchAll(/([\d.]+)\/([\d.]+) = ([\d.]+)\./g)];
    expect(sums).toHaveLength(3);
    for (const [, area, factor, ratio] of sums) expect(Number(area) / Number(factor) / Number(ratio)).toBeCloseTo(1, 2);
    expect(r.cautions.join(" ")).not.toContain("doesn\u2019t say how many electrons");
    const without = linesOf(1).map((l) => ({ ...l, trace: { ...l.trace, photo: { ...l.trace.photo, passed: undefined } } }));
    expect(atomsReport("Film", atomsOf(without, { deeper: 0.75 }), { deeper: 0.75 }).cautions.join(" ")).toContain("doesn\u2019t say how many electrons the instrument lets through");
    expect(atomsReport("Film", atomsOf(without, { deeper: 0.75 }), { deeper: 0.75 }).written.method[0].text).toContain(`${how.replace(", analyser transmission", "").slice(0, -1)}. The analyser transmission was taken as constant.`);
  });
  it("names the elements that only the survey shows", () => {
    const a = atomsOf(linesOf(1).slice(0, 2), { deeper: 0.75 });
    const said = (missing: string[]) => atomsReport("Film", a, { deeper: 0.75 }, missing);
    expect(said(["C"]).cautions[0]).toBe("The survey also shows C. It has no narrow region here, so it isn\u2019t counted, and the others come out too high. Take the areas from the survey to have all of them.");
    expect(said(["C", "Fe"]).cautions[0]).toMatch(/^The survey also shows C and Fe\. They have no narrow region here, so they aren\u2019t counted/);
    expect(said(["C", "Fe"]).written.method.map((m) => m.text).join(" ")).toContain("C and Fe, which the survey also shows, were not included.");
    expect(JSON.stringify(said([]))).not.toContain("survey also shows");
  });
  it("refuses X-rays without cross sections", () => {
    const silver = linesOf(0).map((l) => ({ ...l, trace: { ...l.trace, photo: { ...l.trace.photo, photon: 2984.3 } } }));
    expect(noAtoms(silver, { deeper: 0.75 })).toMatch(/cross sections|factors/);
    expect(noAtoms(linesOf(0), { deeper: 0.75 })).toBeNull();
  });
});

describe("the charge of a sample", () => {
  it("is found from C 1s, in a region or in a survey", () => {
    const own = ALL.filter((t) => sampleOf(t) === sampleOf(the(0, "C 1s")));
    expect(own).toHaveLength(4);
    expect(foundAt("C 1s", own)!.at).toBeCloseTo(284.8 + MADE[0].charge, 1);
    expect(Math.abs(foundAt("C 1s", own.filter(isSurvey))!.at - 286.42)).toBeLessThan(0.6);
    expect(foundAt("Au 4f_{7/2}", own.filter((t) => !isSurvey(t)))).toBeNull();
  });
  it("finds the top of a line between readings", () => {
    const x = grid(280, 290, 0.25);
    expect(topOf({ x, y: x.map((v) => Math.exp(-(((v - 284.87) / 0.8) ** 2))) }, 280, 290)).toBeCloseTo(284.87, 1.5);
    expect(topOf({ x, y: x }, 280, 290)).toBeNull();
  });
  it("moves the energies and nothing else, and is said", () => {
    const t = the(0, "Ti 2p");
    const charge = { line: "C 1s", at: 286.42, to: 284.8 };
    const p = prepare(t, t, { charge });
    expect(p.x[0]).toBeCloseTo(t.x[0] - 1.62, 9);
    expect(p.y).toEqual(t.y);
    expect(inShort({ ...t, prep: { charge } })).toBe("moved by \u22121.62 eV, for C 1s at 284.8 eV");
    const said = preparation([{ ...t, prep: { charge } }]);
    expect(said.map((q) => q.text).join()).toContain("corrected for sample charging by \u22121.62 eV, which sets the C 1s line of adventitious carbon to 284.8 eV");
    expect(said[0].cites).toHaveLength(1);
    // a line that was chosen but not placed yet does nothing
    const none = { charge: { line: "reference", at: 0, to: 0 } };
    expect([inShort({ ...t, prep: none }), preparation([{ ...t, prep: none }])]).toEqual(["", []]);
  });
});

describe("what goes into a paper and into a saved file", () => {
  const shown = (traces: Spectrum[]): Shown => ({ traces, unit: "nm", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [] });
  const real = (t: Spectrum, more: Partial<Trace> = {}): Trace => ({ ...t, id: 1, visible: true, recorded: { instrument: "Kratos Axis Ultra", interval: "0.1 eV" }, ...more });
  it("the caption names the region and the samples", () => {
    expect(caption(shown([the(0, "Ti 2p"), the(1, "Ti 2p")]))).toBe("Ti 2p regions of the X-ray photoelectron spectra of simulated TiO_{2} and TiO_{2}, etched.");
    expect(caption(shown([real(the(0, "Survey"))]))).toMatch(/^X-ray photoelectron (survey|spectrum).*TiO_\{2\}/);
  });
  it("the methods say what the file holds, and leave gaps for the rest", () => {
    const some = [real(the(0, "Survey"), { recorded: { instrument: "Kratos Axis Ultra", interval: "1 eV" } }), real(the(0, "Ti 2p"))];
    const text = methods(shown(some), some, [], "1").methods.join("\n");
    expect(text).toContain("X-ray photoelectron (XPS) spectra were recorded on a Kratos Axis Ultra spectrometer with monochromatic Al K\u03b1 radiation (1486.6 eV), at a pass energy of 160 eV for surveys and 20 eV for single regions");
    expect(text).toContain("1 eV for surveys and 0.1 eV for single regions");
    expect(text).toMatch(/\[pressure\]/);
    const lamp = real(the(0, "Ti 2p"), { photo: { photon: 21.22 } });
    expect(methods(shown([lamp]), [lamp], [], "1").methods.join()).toContain("Ultraviolet photoelectron (UPS) spectra were recorded on a Kratos Axis Ultra spectrometer with He I light (21.22 eV)");
    // without a file that says it, nothing is made up
    const bare = real(the(0, "Ti 2p"), { recorded: undefined, photo: { guessed: true } });
    expect(methods(shown([bare]), [bare], [], "1").methods.join()).toMatch(/on \[instrument\] with \[monochromatic Al K\u03b1\] radiation.*\[pass energy\]/);
  });
  it("the methods say what the energies are measured from, or leave a gap for it", () => {
    const [a, b] = [real(the(0, "Survey"), { name: "A" }), real(the(0, "Ti 2p"), { name: "B" })];
    const said = (...some: Trace[]) => methods(shown(some), some, [], "1").methods.join("\n");
    const charge = { charge: { line: "C 1s", at: 286.4, to: 284.8 } };
    expect(said(a, b)).toContain("Binding energies were referenced to [C 1s at 284.8 eV].");
    expect(said(a, { ...b, prep: charge })).toContain("Binding energies of A were referenced to [C 1s at 284.8 eV].");
    expect(said({ ...a, prep: charge }, { ...b, prep: charge })).toMatch(/corrected for sample charging(?!.*referenced)/s);
    expect(said({ ...b, photo: { photon: 21.22 } })).toContain("Binding energies were referenced to [the Fermi edge of a metal].");
  });
  it("a saved file keeps what is known of a spectrum", () => {
    const list = [real(the(0, "Ti 2p"), { raw: the(0, "Ti 2p"), prep: { charge: { line: "C 1s", at: 286.4, to: 284.8 } } }), { ...real(the(1, "Survey")), id: 2, photo: { guessed: true, kinetic: true, at: "60 s", apart: true, part: "sum" as const } }];
    const back = readWork(writeWork({ pictures: [], controls: {}, view: { group: "BE", unit: "nm", normalise: "none", normaliseChosen: false }, structures: [], measure: {}, traces: list } as unknown as StoredWork, "0"));
    expect(back.view.group).toBe("BE");
    expect(back.traces[0].photo).toMatchObject({ photon: 1486.6, mono: true, region: "Ti 2p", sample: "TiO_{2}", pass: 20 });
    expect(back.traces[0].photo!.passed![3]).toBeCloseTo(the(0, "Ti 2p").photo!.passed![3], 6);
    expect(back.traces[0].prep).toEqual({ charge: { line: "C 1s", at: 286.4, to: 284.8 } });
    expect(back.traces[1].photo).toEqual({ guessed: true, kinetic: true, at: "60 s", apart: true, part: "sum" });
    // what a damaged file says is left out
    const bad = JSON.parse(writeWork({ pictures: [], controls: {}, view: { group: "BE", unit: "nm", normalise: "none", normaliseChosen: false }, structures: [], measure: {}, traces: list } as unknown as StoredWork, "0"));
    Object.assign(bad.traces[0].photo, { photon: "x", passed: [1, 2], count: -1, part: "nonsense", region: 7 });
    const mended = readWork(JSON.stringify(bad)).traces[0].photo!;
    expect([mended.photon, mended.passed, mended.count, mended.part, mended.region]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
});
