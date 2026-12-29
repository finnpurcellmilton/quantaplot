import { describe, expect, it } from "vitest";
import { toCsv } from "../src/core/csv";
import { renderFigure, type FigureOptions, type Series } from "../src/core/figure";
import { distanceFor, efficiencyAt, FORSTER, transfer, transferReport, type Transfer, type TransferInput } from "../src/core/fret";
import type { Kind, Spectrum } from "../src/core/types";
import { plainReport } from "../src/core/working";
import { readPasted } from "../src/readers";
import { readText } from "../src/readers/text";
import { gauss } from "./make";
import { wrongSums } from "./sums";

const x = Float64Array.from({ length: 401 }, (_, i) => 400 + i);
const spectrum = (name: string, kind: Kind, f: (nm: number) => number, at = x): Spectrum => ({ name, source: "", kind, x: at, y: at.map(f), xUnit: "nm", yUnit: "", warnings: [] });
const DONOR = spectrum("Donor", "emission", (nm) => 5e5 * gauss(nm, 530, 30));
const ACCEPTOR = spectrum("Acceptor", "absorption", (nm) => 0.4 * gauss(nm, 560, 40));
const base: TransferInput = { donor: DONOR, acceptor: ACCEPTOR, epsilon: { value: 80000, at: 560 }, phi: 0.5, n: 1.4, kappa: 2 / 3 };
const solved = (o: TransferInput): Transfer => {
  const t = transfer(o);
  if (typeof t === "string") throw new Error(t);
  return t;
};

describe("energy transfer", () => {
  it("has the constant that follows from Avogadro's number", () => {
    // 9 ln 10 / (128 π⁵ N) with N in mol⁻¹. J in M⁻¹ cm⁻¹ nm⁴ is 10³ cm³/mol · cm⁻¹ · nm⁴ = 10¹⁷ nm² · nm⁴ per mole.
    const six = (9 * Math.LN10 * 1e17) / (128 * Math.PI ** 5 * 6.02214076e23);
    expect(six ** (1 / 6)).toBeCloseTo(FORSTER, 5);
  });

  it("adds up the overlap", () => {
    // for a donor that emits at one wavelength only, J is ε λ⁴ there
    const line = spectrum("Line", "emission", (nm) => gauss(nm, 540, 1), Float64Array.from({ length: 2001 }, (_, i) => 535 + i * 0.005));
    expect(solved({ ...base, donor: line }).j / (80000 * gauss(540, 560, 40) * 540 ** 4)).toBeCloseTo(1, 3);
    // its height doesn't matter, and neither does the way the acceptor's strength is given
    const { j } = solved(base);
    expect(solved({ ...base, donor: { ...DONOR, y: DONOR.y.map((v) => v / 1000) } }).j / j).toBeCloseTo(1, 9);
    expect(solved({ ...base, epsilon: undefined, solution: { concentration: 0.4 / 80000, path: 1 } }).j / j).toBeCloseTo(1, 9);
    expect(solved({ ...base, epsilon: { value: 80000 * gauss(540, 560, 40), at: 540 } }).j / j).toBeCloseTo(1, 9);
    // light that came through gives the same as absorbance
    expect(solved({ ...base, acceptor: { ...ACCEPTOR, kind: "transmittance", y: ACCEPTOR.y.map((a) => 100 * 10 ** -a) } }).j / j).toBeCloseTo(1, 9);
    expect(solved(base).r0).toBeCloseTo(FORSTER * (((2 / 3) * 0.5 * j) / 1.4 ** 4) ** (1 / 6), 12);
  });

  it("takes the shape of a normalised absorption spectrum, but no concentration for it", () => {
    const acceptor = { ...ACCEPTOR, y: ACCEPTOR.y.map((v) => v / 0.4), yTitle: "Normalised absorbance" };
    expect(solved({ ...base, acceptor }).j / solved(base).j).toBeCloseTo(1, 9);
    expect(transfer({ ...base, acceptor, epsilon: undefined, solution: { concentration: 5e-6, path: 1 } })).toBe("Still needed: the absorption coefficient of the acceptor. Its concentration can\u2019t give it, because Acceptor gives \u201cNormalised absorbance\u201d and not an absorbance.");
  });

  it("turns distance into efficiency and back", () => {
    expect(efficiencyAt(5, 5)).toBe(0.5);
    expect(efficiencyAt(10, 5)).toBeCloseTo(1 / 65, 12);
    for (const n of [1, 3]) for (const r of [3, 5, 8]) expect(distanceFor(efficiencyAt(r, 5.2, n), 5.2, n)).toBeCloseTo(r, 9);
    expect(efficiencyAt(5, 5, 4)).toBe(0.8);
  });

  it("writes working that adds up", () => {
    const more: Partial<TransferInput>[] = [{}, { epsilon: undefined, solution: { concentration: 5e-6, path: 1 } }, { efficiency: 0.35, acceptors: 3 }, { lifetimes: { with: 6.2, without: 14.5 }, distance: 7 }, { distance: 4, acceptors: 2, kappa: 0.476 }];
    for (const m of more) {
      const o = { ...base, ...m };
      const text = plainReport("t", transferReport(o, solved(o), "toluene"));
      const v = wrongSums(text);
      expect(v.wrong).toEqual([]);
      expect(v.checked).toBeGreaterThanOrEqual(3);
      expect(text).not.toMatch(/NaN|Infinity|undefined/);
    }
  });

  it("warns when part of the picture is missing", () => {
    const said = (m: Partial<TransferInput>) => transferReport({ ...base, ...m }, solved({ ...base, ...m })).cautions.join(" ");
    expect(said({})).toBe("");
    const part = (from: number, to: number): Spectrum => ({ ...ACCEPTOR, x: x.filter((v) => v >= from && v <= to), y: ACCEPTOR.y.filter((_, i) => x[i] >= from && x[i] <= to) });
    expect(said({ acceptor: part(530, 800) })).toContain("50% of the donor's light lies at shorter wavelengths");
    expect(said({ acceptor: part(400, 548), epsilon: { value: 80000, at: 540 } })).toContain("still absorbs there");
    expect(said({ range: [530, 700] })).toContain("still emits");
    expect(said({ efficiency: 0.99 })).toContain("changes the distance a lot");
    expect(said({ lifetimes: { with: 20, without: 10 } })).toContain("shorter of the two");
    expect(said({ efficiency: 1.2 })).toContain("between 0% and 100%");
  });

  it("says what it still needs", () => {
    expect(transfer({ ...base, epsilon: undefined })).toContain("absorption coefficient");
    expect(transfer({ ...base, phi: NaN })).toContain("quantum yield");
    expect(transfer({ ...base, n: NaN })).toContain("refractive index");
    expect(transfer({ ...base, epsilon: { value: 1, at: 900 } })).toContain("no absorbance at 900 nm");
    expect(transfer({ ...base, acceptor: spectrum("Blue", "absorption", (nm) => gauss(nm, 420, 5) * (nm < 470 ? 1 : 0)), range: [480, 700], epsilon: { value: 1, at: 420 } })).toContain("don't overlap");
  });
});

const options: FigureOptions = { widthCm: 8.3, heightCm: 6.3, fontPt: 8, linePt: 1, xLabel: "Concentration (mM)", yLabel: "Absorbance", xUnit: "other", xReverse: false, yLog: false, legend: "auto", strip: false, background: true };
const points = (more: Partial<Series> = {}): Series => ({ label: "Measured", color: "#257de0", dash: "", x: Float64Array.of(0, 1, 2, 5), y: Float64Array.of(0, 0.1, 0.2, 0.5), marks: "points", ...more });

describe("points in figures", () => {
  /** Paths filled with a colour, and those drawn as lines in it. */
  const shapes = (svg: string, color: string) => [...svg.matchAll(/<path d="([^"]*)"([^>]*)>/g)].filter((m) => m[2].includes(color)).map((m) => ({ d: m[1], filled: m[2].includes(`fill="${color}"`) }));

  it("draws each reading once, and lines only where they are asked for", () => {
    const only = shapes(renderFigure([points()], options).svg, "#257de0");
    expect(only.filter((s) => s.filled).map((s) => s.d.match(/Z/g)!.length)).toContain(4);
    expect(only.some((s) => !s.filled)).toBe(false);
    expect(shapes(renderFigure([points({ marks: "both" })], options).svg, "#257de0").some((s) => !s.filled)).toBe(true);
    expect(shapes(renderFigure([points({ marks: undefined })], options).svg, "#257de0").some((s) => s.filled)).toBe(false);
  });

  it("keeps points off the frame, and makes room for error bars", () => {
    const plain = renderFigure([points()], options).geometry;
    expect(plain.px(0)).toBeGreaterThan(plain.left + 3);
    expect(plain.px(5)).toBeLessThan(plain.right - 3);
    const lines = renderFigure([points({ marks: undefined })], options).geometry;
    expect(lines.px(0)).toBeCloseTo(lines.left, 6);
    const barred = renderFigure([points({ spread: Float64Array.of(0, 0, 0, 0.6) })], options);
    expect(barred.svg).not.toMatch(/NaN|Infinity|undefined/);
    expect(barred.svg).not.toBe(renderFigure([points()], options).svg);
  });

  it("gives every series a shape of its own", () => {
    const svg = renderFigure([points(), points({ label: "Second", color: "#f47230" })], options).svg;
    const first = (color: string) => shapes(svg, color).find((s) => s.filled)!.d.replace(/[\d.\-]+/g, "#").split("Z")[0];
    expect(first("#257de0")).not.toBe(first("#f47230"));
  });

  it("fills an area down to zero", () => {
    const area = renderFigure([{ label: "Overlap", color: "#6a4ce2", dash: "", fill: true, x: Float64Array.of(1, 2, 3, 4, 5, 6), y: Float64Array.of(0.1, 0.5, 0.2, NaN, 0.3, 0.1) }], options).svg;
    const [a] = shapes(area, "#6a4ce2").filter((s) => s.filled);
    expect(a.d.match(/M/g)!.length).toBe(2);
    expect(a.d.match(/Z/g)!.length).toBe(2);
    expect(area).not.toMatch(/NaN|undefined/);
  });

  it("saves error bars beside the values", () => {
    const rows = toCsv({ series: [points({ spread: Float64Array.of(0.01, 0.02, 0.03, 0.04) })], xLabel: "c", yLabel: "A" }).split("\r\n");
    expect(rows[0]).toBe("Measured,,");
    expect(rows[1]).toBe("c,A,Standard deviation");
    expect(rows[5]).toBe("5,0.5,0.04");
  });
});

describe("small tables", () => {
  const opened = (text: string) => {
    const r = readPasted(text);
    return "traces" in r ? r.traces : "collection" in r ? r.collection.sets.flatMap((s) => s.offers.map((o) => o.read())) : [];
  };

  it("reads a calibration of a few samples, repeats and all", () => {
    const [a] = opened("c (mM)\tAbsorbance\r\n0\t0.01\r\n0\t0.02\r\n1\t0.11\r\n2\t0.2\r\n");
    expect(a).toMatchObject({ xUnit: "other", kind: "absorption", xTitle: "c (mM)" });
    expect([...a.x]).toEqual([0, 0, 1, 2]);
  });

  it("doesn't take amounts for wavelengths or energies", () => {
    const unit = (text: string) => readText(text, "a.csv").map((s) => [s.xUnit, s.xTitle]);
    expect(unit("[KI] (mM),Emission\n0.5,900\n1,800\n2,600\n4,400\n")).toEqual([["other", "[KI] (mM)"]]);
    expect(unit("T (K),k\n280,1\n290,2\n300,4\n310,7\n")).toEqual([["other", "T (K)"]]);
    expect(unit("x,y\n1,3\n2,5\n3,8\n4,9\n5,12\n")[0][0]).toBe("other");
    // but a few readings in small, even steps are still a spectrum
    expect(unit("400,1\n401,2\n402,3\n")[0][0]).toBe("nm");
  });

  it("takes absorbance against time for a reaction, not a decay", () => {
    const rows = Array.from({ length: 60 }, (_, i) => `${i * 10},${Math.exp(-i / 20).toFixed(4)}`).join("\n");
    expect(readText(`Time (s),Abs\n${rows}\n`, "run.csv")[0]).toMatchObject({ xUnit: "other", kind: "absorption", xTitle: "Time (s)" });
    expect(readText(`Time (min),Emission\n${rows}\n`, "run.csv")[0]).toMatchObject({ xUnit: "other", kind: "emission", xTitle: "Time (min)" });
    expect(readText(`Time (ns),Counts\n${rows}\n`, "run.csv")[0]).toMatchObject({ xUnit: "ns", kind: "decay" });
  });

  it("tells repeats with the same title apart", () => {
    expect(readText("c (mM),Abs,Abs\n0,0,0\n1,1,2\n2,2,3\n", "cal.csv").map((s) => s.name)).toEqual(["cal (Abs) 1", "cal (Abs) 2"]);
  });
});
