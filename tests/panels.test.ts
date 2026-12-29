import { describe, expect, it } from "vitest";
import { toCsv } from "../src/core/csv";
import type { FigureOptions, Series } from "../src/core/figure";
import { letterOf, letterOn, panelSize, renderPanels, type Layout, type Panel } from "../src/core/panels";
import { caption, fill, methods, type Shown } from "../src/core/writeup";

const x = Float64Array.from({ length: 101 }, (_, i) => 400 + 4 * i);
const line = (label: string, high: number): Series => ({ label, color: "#257de0", dash: "", x, y: x.map((v) => high * Math.exp(-(((v - 600) / 50) ** 2))) });
const options = (more: Partial<FigureOptions> = {}): FigureOptions => ({ widthCm: 8, heightCm: 6, fontPt: 8, linePt: 1, xLabel: "Wavelength (nm)", yLabel: "Absorbance", xUnit: "nm", xReverse: false, yLog: false, legend: "auto", strip: true, background: true, ...more });
const panel = (high: number, more: Partial<Panel> = {}): Panel => ({ series: [line("one", high), line("two", high / 2)], options: options(), ...more });
const layout: Layout = { widthCm: 17.1, ratio: 0.76, columns: 2, letters: "a", fontPt: 8 };

describe("panels", () => {
  it("fill rows from the left, and a wide one has a row of its own", () => {
    const f = renderPanels([panel(1), panel(1), panel(1, { wide: true }), panel(1), panel(1)], layout);
    const [a, b, c, d, e] = f.boxes;
    expect([a.x, a.y, b.y, c.x]).toEqual([0, 0, 0, 0]);
    expect(b.x + b.width).toBeCloseTo(f.width, 6);
    expect(c.width).toBeCloseTo(f.width, 6);
    expect(new Set([a, b, c, d, e].map((q) => q.height)).size).toBe(1);
    expect(a.y < c.y && c.y < d.y && d.y === e.y).toBe(true);
    expect(f.heightCm).toBeCloseTo((e.y + e.height) / (72 / 2.54), 6);
    expect(panelSize(layout).widthCm).toBeCloseTo(a.width / (72 / 2.54), 6);
    // a wide panel after a single one leaves the rest of that row empty
    const g = renderPanels([panel(1), panel(1, { wide: true })], layout);
    expect(g.boxes[1].y).toBeGreaterThan(g.boxes[0].height);
  });

  it("have frames that line up, however wide their numbers are", () => {
    const f = renderPanels([panel(1), panel(1), panel(12345), panel(0.001)], layout);
    const [a, b, c, d] = f.panels.map((p) => p!.geometry);
    expect(a.left).toBeCloseTo(c.left, 6);
    expect(b.left).toBeCloseTo(d.left, 6);
    expect(a.right).toBeCloseTo(c.right, 6);
    expect([a.top, a.bottom]).toEqual([b.top, b.bottom]);
    // on its own, the first needs less space
    expect(renderPanels([panel(1)], layout).panels[0]!.geometry.left).toBeLessThan(a.left);
  });

  it("share a document without sharing ids", () => {
    const { svg } = renderPanels([panel(1), panel(2), panel(3)], layout);
    const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThanOrEqual(6);
    expect(new Set(ids).size).toBe(ids.length);
    for (const [, id] of svg.matchAll(/url\(#([^)]+)\)/g)) expect(ids).toContain(id);
    expect(svg.match(/<svg/g)).toHaveLength(1);
    expect(svg.match(/<title>/g)).toHaveLength(1);
    expect(svg.match(/fill="#ffffff"/g)).toHaveLength(1);
  });

  it("have letters in the style that is asked for", () => {
    const letters = (l: Layout["letters"]) => [...renderPanels([panel(1), panel(1)], { ...layout, letters: l }).svg.matchAll(/font-weight="bold">([^<]*)</g)].map((m) => m[1]);
    expect(letters("a")).toEqual(["a", "b"]);
    expect(letters("(a)")).toEqual(["(a)", "(b)"]);
    expect(letters("A")).toEqual(["A", "B"]);
    expect(letters("none")).toEqual([]);
    expect([letterOf(1, "none"), letterOn(1, "none")]).toEqual(["b", undefined]);
  });

  it("go side by side into one table", () => {
    const rows = toCsv({ series: [line("one", 1)], xLabel: "nm", yLabel: "A", letter: "a" }, { series: [{ ...line("two", 1), x: x.slice(0, 2), y: x.slice(0, 2) }], xLabel: "ns", yLabel: "Counts", residuals: { x: x.slice(0, 1), y: x.slice(0, 1) }, letter: "b" }).split("\r\n");
    expect(rows[0]).toBe("a: one,,b: two,,b: Residuals,");
    expect(rows[1]).toBe("nm,A,ns,Counts,ns,Residual (\u03c3)");
    expect(rows[3].endsWith(",404,404,,")).toBe(true);
    expect(rows).toHaveLength(104);
  });
});

describe("the text for panels", () => {
  const trace = (kind: "absorption" | "emission" | "decay") => ({ name: kind, kind, x, xUnit: kind === "decay" ? ("ns" as const) : ("nm" as const) });
  const shown = (letter: string, traces: Shown["traces"], more: Partial<Shown> = {}): Shown => ({ letter, traces, unit: "nm", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [], ...more });

  it("has one caption, which says once what holds for several panels", () => {
    const said = caption([shown("a", [trace("absorption")]), shown("b", [trace("emission")], { normalise: "max" }), shown("c", []), shown("d", [trace("emission"), trace("emission")])]);
    expect(said).toBe("(a) Absorption spectrum of [sample] in [solvent]. (b) Emission spectrum of [sample] in [solvent]. The spectrum is normalised to its maximum in the range shown. (d) Emission spectra of [sample] in [solvent]. Emission was excited at [excitation wavelength] nm.");
    expect(caption([shown("a", [trace("absorption")]), shown("b", [])])).toBe("Absorption spectrum of [sample] in [solvent].");
  });

  it("tells the excitation of the decays from that of the spectra, and leaves it in its panel where they differ", () => {
    const at = (kind: "emission" | "decay", fixed?: number) => ({ ...trace(kind), fixed });
    const both = [shown("a", [at("emission")]), shown("b", [at("decay")], { unit: "ns" })];
    expect(caption(both)).toMatch(/\. Emission was excited at \[excitation wavelength\] nm\. The decay was excited at \[excitation wavelength of the decays\] nm\.$/);
    expect(fill(caption(both), { excitation: "480" })).toContain("The decay was excited at [excitation wavelength of the decays] nm.");
    expect(methods(both, both.flatMap((s) => s.traces), [], "1").methods.join(" ")).toContain("with excitation at [excitation wavelength of the decays] nm and detection at");
    expect(caption([shown("a", [at("decay")]), shown("b", [at("decay"), at("decay")])])).toMatch(/in \[solvent\]\. The decays were excited at \[[^\]]*\] nm\.$/);
    expect(caption([shown("a", [at("emission", 400)]), shown("b", [at("emission", 480)])])).toBe("(a) Emission spectrum of [sample] in [solvent]. Emission was excited at 400 nm. (b) Emission spectrum of [sample] in [solvent]. Emission was excited at 480 nm.");
    expect(caption([shown("a", [at("emission", 400)]), shown("b", [at("emission", 400)])])).toBe("(a) Emission spectrum of [sample] in [solvent]. (b) Emission spectrum of [sample] in [solvent]. Emission was excited at 400 nm.");
  });

  it("says which panels something was done in, unless it was all of them", () => {
    const a = shown("a", [trace("absorption")], { unit: "eV" });
    const b = shown("b", [trace("emission")], { unit: "eV", rescaled: true });
    const how = (s: Shown[]) => methods(s, [], [], "1").methods.join(" ");
    expect(how([a, b])).toContain("Wavelengths were converted to photon energies");
    expect(how([a, b])).toContain("In (b), emission intensities were multiplied by ~{\u03bb}^{2}/~{hc}");
    expect(how([a, b, shown("c", [trace("decay")], { unit: "ns" })])).toContain("In (a) and (b), wavelengths were converted");
    expect(how([a, shown("b", [])])).toContain("Wavelengths were converted");
  });
});
