import { describe, expect, it } from "vitest";
import { toCsv } from "../src/core/csv";
import { renderFigure, type FigureOptions, type Geometry, type Series } from "../src/core/figure";
import { textWidth } from "../src/core/ink";
import { layNotes, type FigureNote, type NoteFrame } from "../src/core/notes";
import { brightness, legible, ordered } from "../src/core/palette";
import { figureHeight, hostsOf, insetFont, placeOf, renderPanels, sizeOfNew, type Layout, type Panel } from "../src/core/panels";
import { atLeastTwo, stepped, uneven } from "../src/core/ticks";
import { packBits, writeTiff } from "../src/core/tiffout";
import type { Kind } from "../src/core/types";
import { convertX } from "../src/core/units";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { caption, methods, type Shown } from "../src/core/writeup";
import { unpackBits } from "../src/readers/tiff";

const x = Float64Array.from({ length: 401 }, (_, i) => 400 + i);
const band = (label: string, at: number, high: number, more: Partial<Series> = {}): Series => ({ label, color: "#257de0", dash: "", x, y: x.map((v) => high * Math.exp(-(((v - at) / 30) ** 2))), ...more });
const options = (more: Partial<FigureOptions> = {}): FigureOptions => ({ widthCm: 8.3, heightCm: 6.3, fontPt: 8, linePt: 1, xLabel: "Wavelength (nm)", yLabel: "Absorbance", xUnit: "nm", xReverse: false, yLog: false, legend: "auto", strip: false, background: true, ...more });
const absorbs = band("absorbs", 500, 0.5);
const glows = band("glows", 620, 40000, { color: "#f4722e", right: true });
const two = (more: Partial<FigureOptions> = {}) => renderFigure([absorbs, glows], options({ right: { label: "PL intensity" }, ...more }));
/** Where the highest point of a line of this colour is drawn. */
function summit(svg: string, color: string): [number, number] {
  const points = [...svg.matchAll(new RegExp(`<path d="([^"]+)" stroke="${color}"`, "g"))].flatMap((m) => [...m[1].matchAll(/([\d.]+) ([\d.]+)/g)].map((p): [number, number] => [Number(p[1]), Number(p[2])]));
  return points.filter((_, i) => i < points.length).sort((a, b) => a[1] - b[1])[0];
}

describe("two vertical axes", () => {
  it("each fit the traces that are measured on them", () => {
    const { geometry: g, svg } = two();
    expect(g.yRange[0]).toBe(0);
    expect(g.yRange[1]).toBeGreaterThan(0.5);
    expect(g.yRange[1]).toBeLessThan(1);
    expect(g.yRight![0]).toBe(0);
    expect(g.yRight![1]).toBeGreaterThan(40000);
    expect(g.yRight![1]).toBeLessThan(80000);
    expect(svg).toContain(">PL intensity<");
    expect(svg).toContain("glows (right)");
    // the summit stands where the axis on the right says it is
    const [px, py] = summit(svg.slice(svg.indexOf("clip-path")), "#f4722e");
    expect(px).toBeCloseTo(g.px(620), 0);
    expect((g.bottom - py) / (g.bottom - g.top)).toBeCloseTo(40000 / g.yRight![1], 2);
  });

  it("need others on the left", () => {
    expect(renderFigure([glows], options({ right: { label: "PL" } })).geometry.yRight).toBeUndefined();
  });

  it("take the parts that are typed in, and the same on a logarithmic scale", () => {
    const g = two({ yRange: [0, 2], right: { label: "PL", range: [0, 50000] } }).geometry;
    expect([g.yRange, g.yRight]).toEqual([[0, 2], [0, 50000]]);
    const log = two({ yLog: true, yRange: [0.001, 1], right: { label: "PL", range: [10, 1e5] } });
    const [, py] = summit(log.svg.slice(log.svg.indexOf("clip-path")), "#f4722e");
    expect((log.geometry.bottom - py) / (log.geometry.bottom - log.geometry.top)).toBeCloseTo((Math.log10(40000) - 1) / 4, 2);
  });

  it("are written in the colours of their traces, dark enough to read", () => {
    const { svg } = two({ right: { label: "PL", tint: true } });
    expect(svg).toContain(`fill="${legible("#f4722e")}"`);
    expect(svg).toContain(`fill="${legible("#257de0")}"`);
    expect(svg).not.toContain("(right)");
    for (const c of ["#f4722e", "#ffff00", "#9be8c0", "#257de0", "#111111"]) expect(1.05 / (brightness(legible(c)) + 0.05)).toBeGreaterThanOrEqual(4.5);
    expect(legible("#111111")).toBe("#111111");
  });

  it("have titles of their own in the table", () => {
    const rows = toCsv({ series: [absorbs, glows], xLabel: "nm", yLabel: "Absorbance", right: { label: "PL intensity" } }).split("\r\n");
    expect(rows[1]).toBe("nm,Absorbance,nm,PL intensity");
    // and the numbers as they were measured, not as they are drawn
    expect(rows[222]).toBe("620,5.62675874e-8,620,40000");
  });
});

describe("a part of the axis that is left out", () => {
  const g = (more: Partial<FigureOptions> = {}): Geometry => renderFigure([absorbs, band("glows", 700, 1)], options({ gap: [560, 640], ...more })).geometry;

  it("takes no space, and places on both sides are read back right", () => {
    for (const xReverse of [false, true]) {
      const q = g({ xReverse });
      expect(q.gone).toEqual([560, 640]);
      expect(Math.abs(q.px(640) - q.px(560))).toBeLessThan(8);
      // one nanometre is as wide on one side as on the other
      expect(Math.abs(q.px(500) - q.px(450))).toBeCloseTo(Math.abs(q.px(750) - q.px(700)), 6);
      for (const v of [400, 480, 559, 641, 700, 800]) expect(q.toX(q.px(v))).toBeCloseTo(v, 6);
    }
  });

  it("has no numbers, lines or points in it, and doesn't count for the heights", () => {
    const high = band("spike", 600, 100);
    const { svg, geometry } = renderFigure([absorbs, high], options({ gap: [500, 700] }));
    expect(geometry.yRange[1]).toBeLessThan(1);
    expect(svg).not.toContain(">600<");
    expect(svg).toContain(">450<");
  });

  it("is ignored where it isn't in view or would leave nothing", () => {
    expect(g({ gap: [900, 950] }).gone).toBeUndefined();
    expect(g({ gap: [300, 900] }).gone).toBeUndefined();
  });
});

describe("numbers on an axis", () => {
  it("stand at the steps that are asked for", () => {
    expect(stepped(400, 800, 100)).toMatchObject({ major: [400, 500, 600, 700, 800], decimals: 0 });
    expect(stepped(0, 1, 0.25)).toMatchObject({ major: [0, 0.25, 0.5, 0.75, 1], decimals: 2 });
    expect(stepped(0, 0.3, 0.1)!.major).toEqual([0, 0.1, 0.2, 0.3]);
    // far too many, none, or nonsense
    for (const s of [0.01, 5000, 0, -1, NaN]) expect(stepped(410, 790, s)).toBeNull();
    const { svg } = renderFigure([absorbs], options({ xStep: 200, yStep: 0.5 }));
    expect([...svg.matchAll(/text-anchor="middle">(\d+)</g)].map((m) => m[1])).toEqual(["400", "600", "800"]);
  });

  it("leave out every other one where they would touch", () => {
    const wide = (t: { step: number }) => t.step >= 300;
    expect(atLeastTwo(400, 800, 2, wide)).toMatchObject({ major: [400, 800], step: 400 });
    expect(atLeastTwo(400, 800, 2, wide).minor).toContain(600);
    // two multiples of the doubled step aren't there, so it's the first and the third
    expect(atLeastTwo(200, 600, 2, wide).major).toEqual([200, 600]);
    expect(atLeastTwo(400, 800, 2, () => true).major).toEqual([400, 600, 800]);
  });

  it("are at least two on a small plot, if they fit", () => {
    const y = x.map((_, i) => i);
    const across = (widthCm: number) => [...renderFigure([{ ...absorbs, x: x.map((v) => 70 + ((v - 400) * 240) / 400), y }], options({ widthCm, heightCm: 2.5, fontPt: 6 })).svg.matchAll(/y="[\d.]+" text-anchor="middle">(\d+)</g)].map((m) => m[1]);
    expect(across(2.6)).toEqual(["100", "200", "300"]);
    expect(across(1.7).length).toBeLessThan(2);
  });

  it("are round on a scale that isn't even, and don't run into each other", () => {
    const place = (v: number) => 400 - (convertX(v, "eV", "nm") - 400) / 2;
    const { major, minor } = uneven(1.55, 3.1, place, (s) => s.length * 5);
    expect(major.length).toBeGreaterThan(4);
    expect(major.map((t) => t.text)).toContain("2.0");
    // one number more isn't worth another decimal on all of them
    expect(major.every((t) => /^\d\.\d$/.test(t.text))).toBe(true);
    const spacing = uneven(1.2, 8.8, (d) => (Math.asin(1.5406 / 2 / d) * 360) / Math.PI * 3, (s) => s.length * 5);
    expect(spacing.major.map((t) => t.text)).toContain("1.5");
    for (const [i, t] of major.entries()) if (i) expect(Math.abs(t.at - major[i - 1].at)).toBeGreaterThanOrEqual(15);
    const all = [...major.map((t) => t.at), ...minor].sort((a, b) => a - b);
    for (const [i, p] of all.entries()) if (i) expect(p - all[i - 1]).toBeGreaterThan(1.7);
  });

  it("give the energy and the spacing d along the top", () => {
    const { svg } = renderFigure([absorbs], options({ above: { unit: "eV", label: "Photon energy (eV)" } }));
    expect(svg).toContain(">Photon energy (eV)<");
    const at = Number(/<text x="([\d.]+)" y="[\d.]+" text-anchor="middle">2\.0</.exec(svg)![1]);
    const g = renderFigure([absorbs], options({ above: { unit: "eV", label: "Photon energy (eV)" } })).geometry;
    expect(g.toX(at)).toBeCloseTo(convertX(2, "eV", "nm"), 0);
    const angles = Float64Array.from({ length: 71 }, (_, i) => 10 + i);
    const d = renderFigure([{ ...absorbs, x: angles, y: angles }], options({ xUnit: "2theta", above: { unit: "d", label: "d", wavelength: 1.5406 } }));
    const two = Number(/<text x="([\d.]+)" y="[\d.]+" text-anchor="middle">2\.0</.exec(d.svg)![1]);
    // Bragg's law
    expect(d.geometry.toX(two)).toBeCloseTo((2 * Math.asin(1.5406 / 4) * 180) / Math.PI, 0);
  });
});

describe("the frame and the lines", () => {
  it("are drawn in the style that is asked for", () => {
    const draw = (more: Partial<FigureOptions>, s: Partial<Series> = {}) => renderFigure([{ ...absorbs, ...s }], options(more)).svg;
    expect(draw({ grid: true }).length).toBeGreaterThan(draw({}).length);
    expect(new Set([draw({}), draw({ frame: "inside" }), draw({ frame: "axes" })]).size).toBe(3);
    expect(draw({}, { width: 2.5 })).toContain('stroke-width="2.5"');
    expect(draw({}, { dash: "4 2" })).toContain("stroke-dasharray");
    expect(draw({}, { shade: true })).toContain("fill-opacity");
    expect(draw({}, { marks: "points", hollow: true })).toContain('fill="#ffffff" stroke="#257de0"');
  });

  it("have smaller points where these would lie on each other", () => {
    /** Half the width of the points, and of that in the key. */
    const sizes = (n: number, more: Partial<FigureOptions> = {}) => {
      const row = { x: Float64Array.from({ length: n }, (_, i) => 400 + (200 * i) / (n - 1)), y: Float64Array.from({ length: n }, () => 0.5), marks: "points" as const, shape: 1 };
      const { svg } = renderFigure([{ ...absorbs, ...row }, { ...absorbs, label: "next", color: "#1d4fae" }], options({ xRange: [400, 700], legend: "tr", ...more }));
      return [...svg.matchAll(/<path d="M([\d.]+) [\d.]+L([\d.]+)[^"]*" fill="#257de0"/g)].map((m) => (Number(m[2]) - Number(m[1])) / 1.78);
    };
    const far = sizes(12);
    const near = sizes(48);
    expect(far.length).toBe(2);
    expect(far[0]).toBeCloseTo(0.28 * 8, 1);
    expect(near[0]).toBeLessThan(0.85 * far[0]);
    // the points of the key are those of the plot
    expect(near[1]).toBeCloseTo(near[0], 1);
    // but not so small that a square looks like a circle
    expect(sizes(50, { xRange: [400, 4000] })[0]).toBeCloseTo(0.6 * far[0], 1);
    expect(sizes(48, { largePoints: true })[0]).toBeCloseTo(far[0], 1);
  });

  it("have colours in order, from the first to the last", () => {
    for (const ramp of ["blue", "heat", "viridis", "grey"] as const) {
      const all = Array.from({ length: 15 }, (_, i) => ordered(i, 15, ramp));
      // no two of a long series are alike
      expect(new Set(all).size).toBe(15);
      for (const c of all) {
        expect(c).toMatch(/^#[\da-f]{6}$/);
        // light ones would be lost on white paper: this is a contrast of 3 to 1
        expect(brightness(c)).toBeLessThan(0.3);
      }
    }
    expect(ordered(0, 1, "grey")).toBe("#111111");
  });

  it("keep a long title on the paper", () => {
    const { svg } = renderFigure([absorbs], options({ heightCm: 2.6, widthCm: 4, yLabel: "Normalised absorbance (a.u.)" }));
    const [, at, size] = /translate\([\d.]+ ([\d.]+)\) rotate\(-90\)" text-anchor="middle" font-size="([\d.]+)"/.exec(svg)!;
    expect(Number(size)).toBeLessThan(8);
    expect(Number(at)).toBeGreaterThan(25);
    expect(Number(at)).toBeLessThan(50);
  });
});

describe("notes", () => {
  const frame: NoteFrame = { left: 50, right: 250, top: 10, bottom: 160, px: (v) => 50 + v * 200, py: (v) => 160 - v * 150, gone: (v) => v > 0.7 && v < 0.8 };
  const note = (kind: FigureNote["kind"], at: FigureNote["at"], more: Partial<FigureNote> = {}): FigureNote => ({ kind, text: "", size: 8, at, ...more });

  it("stand where they were put, inside the frame", () => {
    const [text, arrow] = layNotes([note("text", [{ x: 0.5, y: 0.5 }], { text: "gap" }), note("arrow", [{ x: 0.2, y: 0.8 }, { x: 0.4, y: 0.5 }], { text: "PL" })], frame, 1);
    expect(text.place.ends[0]).toEqual([150, 85]);
    expect(arrow.place.ends).toEqual([[90, 40], [130, 85]]);
    // its words are behind the tail
    expect(arrow.place.box!.x).toBeLessThan(90);
    const [edge] = layNotes([note("text", [{ x: 1, y: 1 }], { text: "at the corner" })], frame, 1);
    expect(edge.place.box!.x + edge.place.box!.width).toBeCloseTo(250, 6);
    expect(edge.place.box!.y).toBeCloseTo(10, 6);
  });

  it("are hidden where their place isn't shown", () => {
    const hidden = (n: FigureNote) => layNotes([n], frame, 1)[0].place.hidden === true;
    expect(hidden(note("text", [{ x: 1.2, y: 0.5 }], { text: "a" }))).toBe(true);
    expect(hidden(note("upright", [{ x: 0.75 }]))).toBe(true);
    expect(hidden(note("arrow", [{ x: 0.2, y: 0.5 }, { x: 0.75, y: 0.5 }]))).toBe(true);
    // an arrow whose tail is out of view still points
    expect(hidden(note("arrow", [{ x: -0.2, y: 0.5 }, { x: 0.3, y: 0.5 }]))).toBe(false);
    expect(hidden(note("part", [{ x: 1.1 }, { x: 1.4 }]))).toBe(true);
    expect(hidden(note("part", [{ x: 0.9 }, { x: 1.4 }]))).toBe(false);
  });

  it("don't write names over one another or over the key", () => {
    const parts = [note("upright", [{ x: 0.3 }], { text: "first line" }), note("upright", [{ x: 0.35 }], { text: "second line" }), note("part", [{ x: 0.3 }, { x: 0.6 }], { text: "part" })];
    const key = { x: 40, y: 12, width: 160, height: 20 };
    const boxes = [key, ...layNotes(parts, frame, 1, [key]).map((n) => n.place.box!)];
    boxes.forEach((a, i) => boxes.slice(0, i).forEach((b) => expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false)));
  });

  it("keep numbers off the names of signals, and both off the key", () => {
    const min = Float64Array.from({ length: 1201 }, (_, i) => i / 20);
    const run = (label: string, late: number): Series => ({ ...absorbs, label, x: min, y: min.map((v) => 100 * Math.exp(-(((v - 57 - late) / 0.3) ** 2)) + 60 * Math.exp(-(((v - 12 - late) / 0.3) ** 2))) });
    const labels = [{ x: 57, y: 100, text: "aspirin", of: 0 }, ...[[56.9, 97], [57.1, 97], [12, 60]].map(([x, y]) => ({ x, y, text: x.toFixed(2), upright: true, of: 0, weight: y }))];
    const boxes = (svg: string) => [...svg.matchAll(/<text transform="translate\(([\d.]+) ([\d.]+)\) rotate\(-90\)">[\d.]+</g)].map((m) => [Number(m[1]), Number(m[2])]);
    for (const legend of ["auto", "tr", "tl"] as const) {
      const { svg, geometry: g } = renderFigure(["a", "b", "c", "d"].map((n, i) => run(`batch ${n}`, i / 10)), options({ labels, legend }));
      const [, x, y] = /<text x="([\d.]+)" y="([\d.]+)">aspirin</.exec(svg)!.map(Number);
      // each number is 5 letters long and stands above the name
      const near = boxes(svg).filter(([u]) => Math.abs(u - x) < 25);
      expect(near).toHaveLength(2);
      for (const [, v] of near) expect(v + 9).toBeLessThan(y - 5);
      const key = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)">batch/g)].map((m) => [Number(m[1]), Number(m[2])]);
      expect(key).toHaveLength(4);
      for (const [u, v] of key) for (const b of g.labels!) expect(u - 15 > b.x + b.width || u + 26 < b.x || v < b.y || v - 6 > b.y + b.height).toBe(true);
    }
  });

  it("are escaped, and have subscripts", () => {
    const { svg } = renderFigure([absorbs], options({ notes: [note("text", [{ x: 600, share: 0.5 }], { text: "<b>\u03bb_{ex}</b>", color: '"/><script>' })] }));
    expect(svg).not.toContain("<b>");
    expect(svg).not.toContain("<script>");
    expect(svg).toMatch(/&#60;b&#62;\u03bb<tspan[^>]*>ex</);
  });

  it("move the key and an inset out of their way", () => {
    const drawn = renderFigure([absorbs, band("more", 520, 0.4)], options({ notes: [note("text", [{ x: 740, share: 0.88 }], { text: "in the corner" })] }));
    const lone = renderFigure([absorbs, band("more", 520, 0.4)], options());
    const key = (svg: string) => /<text x="[\d.]+" y="([\d.]+)"[^>]*>absorbs</.exec(svg)![1];
    expect(Number(key(drawn.svg))).toBeGreaterThan(Number(key(lone.svg)) + 50);
    // with data in every corner, the axis grows until there is space for both
    const flat = (label: string, y: number): Series => ({ ...absorbs, label, y: x.map((_, i) => y + 0.02 * Math.sin(i / 9)) });
    const busy = renderFigure([flat("absorbs", 0.95), flat("more", 0.02)], options({ notes: [note("arrow", [{ x: 740, y: 1.05 }, { x: 700, y: 0.97 }], { text: "here" })] }));
    const words = busy.geometry.notes![0].box!;
    const [, kx, ky] = /<text x="([\d.]+)" y="([\d.]+)"[^>]*>absorbs</.exec(busy.svg)!.map(Number);
    expect(kx + 30 < words.x || kx - 20 > words.x + words.width || ky + 12 < words.y || ky - 8 > words.y + words.height).toBe(true);
  });

  it("stay clear of the key beside two axes, where the plot is narrow", () => {
    const sum = (list: Series[], label: string, more: Partial<Series> = {}): Series => ({ ...list[0], label, y: x.map((_, i) => list.reduce((n, s) => n + s.y[i], 0)), ...more });
    const spectra = [sum([band("", 590, 52000)], "made up (PL intensity)"), sum([band("", 420, 0.5), band("", 520, 0.8)], "made up (Absorbance)", { color: "#f4722e", right: true })];
    const notes = [note("arrow", [{ x: 662, y: 60213 }, { x: 600, y: 53369 }], { text: "PL at 590 nm" }), note("upright", [{ x: 480 }], { text: "laser" })];
    const { svg, geometry: g } = renderFigure(spectra, options({ yLabel: "PL intensity (a.u.)", right: { label: "Absorbance" }, notes }));
    const names = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*>made up/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(names).toHaveLength(2);
    for (const { box } of g.notes!) for (const [u, v] of names) expect(u - 20 > box!.x + box!.width || u + 75 < box!.x || v + 2 < box!.y || v - 7 > box!.y + box!.height).toBe(true);
  });
});

describe("a figure with several panels", () => {
  it("has its letters over the titles of the axes", () => {
    for (const heightCm of [2.6, 3.1, 4]) {
      const { svg } = renderFigure([absorbs], options({ widthCm: 4, heightCm, fontPt: 7, letter: "a", yLabel: "Quantum yield (%)" }));
      const [, y, size] = /translate\([\d.]+ ([\d.]+)\) rotate\(-90\)" text-anchor="middle" font-size="([\d.]+)">Quantum/.exec(svg)!.map(Number);
      const foot = Number(/y="([\d.]+)" font-size="[\d.]+" font-weight="bold">a</.exec(svg)![1]);
      expect(y - (textWidth("Quantum yield (%)") * size) / 2).toBeGreaterThan(foot);
    }
  });

  it("is as high as the page says", () => {
    const one: Panel = { series: [absorbs], options: options() };
    const wide = { ...one, wide: true };
    const inside = { ...one, inset: { size: 0.4 } };
    const l: Layout = { widthCm: 8.3, ratio: 0.76, columns: 1, letters: "a", fontPt: 8 };
    for (const [all, more] of [[[one, one, one, one], {}], [[one, one, one, one], { columns: 2 }], [[one, wide, one, one], { columns: 2 }], [[one, inside], { columns: 2 }], [[one, inside, one], { columns: 3, widthCm: 17.1 }]] as const)
      expect(figureHeight([...all], { ...l, ...more })).toBeCloseTo(renderPanels([...all], { ...l, ...more }).heightCm, 9);
    // four plots one below the other are taller than a page
    expect(figureHeight([one, one, one, one], l)).toBeCloseTo(25.8, 1);
    expect(figureHeight([one, inside], { ...l, columns: 2 })).toBeCloseTo(8.3 * 0.76, 6);
  });
});

describe("a figure in two columns that is one column wide", () => {
  it("leaves some of each panel for the plot, beside two axes and a key", () => {
    const spectra = [{ ...absorbs, label: "made up (Absorbance)", y: x.map((v) => 0.8 + 0.1 * Math.sin(v / 9)) }, { ...glows, label: "made up (PL intensity)" }];
    const panel: Panel = { series: spectra, options: options({ right: { label: "PL intensity (a.u.)" } }) };
    // the words of a note can't drive the key out either
    const noted: Panel = { ...panel, options: { ...panel.options, notes: [{ kind: "text", at: [{ x: 600, share: 0.9 }], text: "laser off", size: 8 }] } };
    for (const p of [panel, noted]) {
      const f = renderPanels([p, p], { widthCm: 8.3, ratio: 0.76, columns: 2, letters: "a", fontPt: 7 });
      f.areas.forEach((a, i) => expect(a.width).toBeGreaterThan(0.3 * f.boxes[i].width));
      expect(f.svg).not.toContain(' width="-');
    }
  });
});

describe("insets", () => {
  const layout: Layout = { widthCm: 17.1, ratio: 0.76, columns: 2, letters: "a", fontPt: 8 };
  const panel = (more: Partial<Panel> = {}): Panel => ({ series: [absorbs], options: options(), ...more });
  const small = panel({ inset: { size: 0.4 } });

  it("belong to the panel before them, which has the letter", () => {
    const all = [panel(), small, small, panel(), small];
    expect(hostsOf(all)).toEqual([-1, 0, 0, -1, 3]);
    expect(all.map((_, i) => placeOf(all, i))).toEqual([0, 0, 0, 1, 1]);
    // the first has nothing to be drawn in
    expect(hostsOf([small, panel()])).toEqual([-1, -1]);
    const { svg } = renderPanels(all, layout);
    expect([...svg.matchAll(/font-weight="bold">([^<]*)</g)].map((m) => m[1])).toEqual(["a", "b"]);
  });

  it("are drawn inside its plot, at the size and place that were chosen", () => {
    const f = renderPanels([panel(), { ...small, inset: { size: 0.4, at: [0.7, 0.4] } }, panel()], layout);
    const [host, inset, next] = f.boxes;
    const area = f.areas[1];
    expect(f.areas[0]).toEqual(area);
    expect(inset.width).toBeCloseTo(0.4 * host.width, 6);
    expect(inset.height).toBeCloseTo(0.4 * host.width * 0.76, 6);
    expect(inset.x + inset.width / 2).toBeCloseTo(area.x + 0.7 * area.width, 4);
    expect(inset.y + inset.height / 2).toBeCloseTo(area.y + 0.4 * area.height, 4);
    expect(next.x).toBeGreaterThan(host.width);
    // one that would run over the edge stays inside
    const edge = renderPanels([panel(), { ...small, inset: { size: 0.4, at: [1, 1] } }], layout);
    expect(edge.boxes[1].x + edge.boxes[1].width).toBeCloseTo(edge.areas[1].x + edge.areas[1].width, 4);
  });

  it("leave a figure with one plot as wide as it was, without a letter", () => {
    const f = renderPanels([panel(), small], layout);
    expect(f.boxes[0].width).toBeCloseTo(f.width, 6);
    expect(f.svg).not.toContain("bold");
    expect(f.svg).toContain("Inset: ");
    // what one plot is cut to must not cut another
    const { svg } = renderPanels([panel(), small, panel(), small, small, panel()], layout);
    const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(6);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("start at a size at which they hide nothing", () => {
    const one: Layout = { ...layout, widthCm: 8.3, columns: 1, letters: "none" };
    // a rise on the left, a narrow band in the middle, and a key over the free place on the right
    const rise: Series = { ...absorbs, label: "Absorption (made up)", y: x.map((v) => Math.exp((400 - v) / 70)) };
    const spectra = [rise, band("Emission (made up)", 590, 1, { color: "#f4722e" })];
    const own = (inset: Panel["inset"], more: Partial<FigureOptions> = {}): Panel[] => [{ series: spectra, options: options(more) }, { series: spectra, options: options({ legend: "none" }), inset }];
    const usual = renderPanels(own({ size: 0.42 }), one);
    expect(usual.boxes[1].hits).toBeGreaterThan(0);
    const size = sizeOfNew(own({ size: 0.42 }), 1, one);
    expect(size).toBeLessThan(0.42);
    expect(size * 8.3).toBeGreaterThan(2.5);
    const f = renderPanels(own({ size }), one);
    expect(f.boxes[1].hits).toBe(0);
    expect(f.panels[0]!.geometry.yRange).toEqual(renderFigure(spectra, options({ heightCm: 8.3 * 0.76 })).geometry.yRange);
    // nothing has to give way where there is space
    expect(sizeOfNew([{ series: [band("low", 420, 0.2)], options: options() }, ...own({ size: 0.42 }).slice(1)], 1, one)).toBe(0.42);
    // one with an axis on both sides needs more of its width for them
    const double = own({ size: 0.42 }).map((p, i): Panel => (i ? { ...p, series: [spectra[0], { ...spectra[1], right: true }], options: { ...p.options, right: { label: "PL intensity (a.u.)" } } } : p));
    const larger: Layout = { ...one, fontPt: 10 };
    const inner = renderPanels([double[0], { ...double[1], inset: { size: sizeOfNew(double, 1, larger) } }], larger).panels[1]!.geometry;
    expect(inner.right - inner.left).toBeGreaterThan(30);
    // one that somebody put over the data, or that has to stand on them, is known to hide them
    expect(renderPanels(own({ size: 0.3, at: [0.5, 0.8] }), one).boxes[1].hits).toBeGreaterThan(0);
    expect(renderPanels(own({ size: 0.3, at: [0.86, 0.5] }), one).boxes[1].hits).toBe(0);
    expect(renderPanels(own({ size: 0.42 }, { yRange: [0, 1] }), one).boxes[1].hits).toBeGreaterThan(0);
  });

  it("get no more space over the data than they need", () => {
    const flat = (label: string, y: number): Series => ({ ...absorbs, label, y: x.map((_, i) => y + 0.03 * Math.sin(i / 9)) });
    const series = [0.9, 0.7, 0.45, 0.2].map((y, i) => flat(`batch ${i + 1}`, y));
    const one: Layout = { ...layout, widthCm: 8.3, columns: 1, letters: "none" };
    const f = renderPanels([{ series, options: options() }, { series, options: options({ legend: "none" }), inset: { size: 0.32 } }], one);
    const g = f.panels[0]!.geometry;
    const [key, inset] = [Number(/<text x="([\d.]+)" y="[\d.]+"[^>]*>batch 1</.exec(f.svg)![1]), f.boxes[1]];
    expect(inset.hits).toBe(0);
    // it stands beside the key, and less than a line of text is left between it and the highest trace
    expect(inset.x + inset.width).toBeLessThan(key);
    expect(g.py(0.93) - inset.y - inset.height).toBeGreaterThan(0);
    expect(g.py(0.93) - inset.y - inset.height).toBeLessThan(18);
  });

  it("have titles that end before each other, however small they are", () => {
    const { svg, geometry: g } = renderFigure([absorbs], options({ widthCm: 2.4, heightCm: 1.8, fontPt: 6.8, legend: "none", xLabel: "Wavenumber (cm^{-1})", yLabel: "Transmittance (%)" }));
    const [, y, size] = /translate\([\d.]+ ([\d.]+)\) rotate\(-90\)" text-anchor="middle" font-size="([\d.]+)">Trans/.exec(svg)!.map(Number);
    const [, low, letters] = /y="([\d.]+)" text-anchor="middle" font-size="([\d.]+)">Wave/.exec(svg)!.map(Number);
    expect(y + (textWidth("Transmittance (%)") * size) / 2).toBeLessThan(low - letters * 0.7);
    expect(y - (textWidth("Transmittance (%)") * size) / 2).toBeGreaterThan(0);
    expect(g.width).toBeCloseTo(68, 0);
  });

  it("have smaller letters, but none too small to read", () => {
    expect(insetFont(10)).toBeCloseTo(8.5, 9);
    expect(insetFont(5.5)).toBe(5);
    expect(insetFont(4)).toBe(4);
  });
});

describe("the text", () => {
  const trace = (kind: Kind) => ({ name: kind, kind, x, xUnit: "nm" as const });
  const shown = (traces: Shown["traces"], more: Partial<Shown> = {}): Shown => ({ traces, unit: "nm", normalise: "none", rescaled: false, strip: false, labelled: false, structures: [], ...more });
  const [abs, em] = [trace("absorption"), trace("emission")];

  it("says what the axes, gaps and shaded parts are", () => {
    const said = caption([shown([abs, em], { right: [em], gone: [560, 600], shaded: 1 })]);
    expect(said).toContain("Right axis: emission.");
    expect(said).toContain("The range from 560 to 600 nm is omitted.");
    expect(said).toContain("The shaded area marks [what it marks].");
    // two of one kind on both axes are told apart by their names
    expect(caption([shown([{ ...abs, name: "Dots" }, { ...abs, name: "Dye" }], { right: [] })])).not.toContain("Right axis");
    const [dots, dye] = ["Dots", "Dye"].map((name) => ({ ...abs, name }));
    expect(caption([shown([dots, dye], { right: [dye] })])).toContain("Right axis: Dye.");
  });

  it("says what an inset shows", () => {
    expect(caption([shown([abs, em]), shown([abs, em], { inset: true, part: [550, 600] })])).toMatch(/The inset shows the range from 550 to 600 nm\./);
    const other = caption([shown([abs], { letter: "a" }), shown([em], { letter: "a", inset: true }), shown([abs], { letter: "b" })]);
    expect(other).toMatch(/^\(a\) Absorption.* Inset: Emission.* \(b\) Absorption/i);
  });

  it("names the inset in the methods", () => {
    const how = methods([shown([abs]), shown([em], { inset: true, unit: "eV", rescaled: true })], [], [], "1").methods.join(" ");
    expect(how).toContain("In the inset, emission intensities were multiplied by");
  });
});

describe("saved work", () => {
  const work = {
    traces: [{ id: 1, name: "one", source: "one.csv", kind: "absorption", x: Float64Array.of(1, 2), y: Float64Array.of(3, 4), xUnit: "nm", yUnit: "", visible: true, warnings: [], style: { line: "dotted", width: 2, marks: "both", shape: 2, hollow: true, shade: true } }],
    pictures: [],
    controls: { frame: "axes", grid: true, above: "eV" },
    view: { group: "photon", unit: "nm", normalise: "none", normaliseChosen: false, heights: { "left|a": [0, 2] }, right: [1], gap: { unit: "nm", part: [500, 520] } },
    notes: [{ on: "photon", kind: "arrow", text: "PL", color: "#aa0000", size: 120, heads: "both", dashed: true, unit: "nm", scale: "a", at: [{ x: 1, y: 2, share: 0.4 }, { x: 2, y: 3, share: 0.5 }] }],
    structures: [],
    panels: [
      { controls: {}, view: { group: "photon", unit: "nm", normalise: "none", normaliseChosen: false }, structures: [], wide: false, visible: [1] },
      { controls: {}, view: { group: "photon", unit: "nm", normalise: "none", normaliseChosen: false }, structures: [], wide: false, visible: [1], inset: { size: 0.5, at: [0.7, 0.3] } },
    ],
    active: 1,
  } as unknown as StoredWork;

  it("keeps styles, axes, notes and insets", () => {
    const back = readWork(writeWork(work, "0"));
    expect(back.traces[0].style).toEqual(work.traces[0].style);
    expect(back.view).toMatchObject({ heights: { "left|a": [0, 2] }, right: [1], gap: { unit: "nm", part: [500, 520] } });
    expect(back.notes).toEqual(work.notes);
    expect(back.panels!.map((p) => p.inset)).toEqual([undefined, { size: 0.5, at: [0.7, 0.3] }]);
  });

  it("takes nothing on trust", () => {
    const change = (f: (w: any) => void) => {
      const w = JSON.parse(writeWork(work, "0"));
      f(w);
      return readWork(JSON.stringify(w));
    };
    expect(change((w) => (w.traces[0].style = { line: "constructor", width: -3, shape: 9 })).traces[0].style).toBeUndefined();
    expect(change((w) => (w.notes[0].at = [{ x: 1 }])).notes).toEqual([]);
    expect(change((w) => (w.notes[0].kind = "toString")).notes).toEqual([]);
    expect(change((w) => (w.notes[0].color = "red;")).notes![0].color).toBeUndefined();
    expect(change((w) => (w.view.gap.part = [2, 1])).view.gap).toBeUndefined();
    expect(change((w) => (w.panels[1].inset = { size: 99, at: ["a", 1] })).panels![1].inset).toEqual({ size: 0.9 });
  });
});

describe("TIFF", () => {
  it("is packed without loss", () => {
    const rows = [[1, 1, 1, 1, 2, 3, 4, 4, 5], Array(300).fill(7), Array.from({ length: 300 }, (_, i) => (i * 37) % 256), [9], [1, 1, 2, 2, 3, 3], Array.from({ length: 1000 }, (_, i) => (i % 40 < 20 ? 0 : i % 256))].map((r) => Uint8Array.from(r));
    for (const r of rows) expect(unpackBits(packBits(r), r.length)).toEqual(r);
    expect(packBits(rows[1]).length).toBeLessThan(8);
  });

  it("has the size, resolution and colours of the picture", async () => {
    const [width, height] = [30, 150];
    const colour = (i: number, c: number) => (c === 3 ? 255 : (i * (c + 1)) % 251);
    const blob = writeTiff(width, height, 600, (from, count) => Uint8ClampedArray.from({ length: 4 * width * count }, (_, k) => colour(from * width + (k >> 2), k % 4)));
    const v = new DataView(await blob.arrayBuffer());
    const tags = new Map(Array.from({ length: v.getUint16(8, true) }, (_, i) => [v.getUint16(10 + 12 * i, true), { type: v.getUint16(12 + 12 * i, true), count: v.getUint32(14 + 12 * i, true), at: 18 + 12 * i }]));
    const value = (tag: number) => (tags.get(tag)!.type === 3 ? v.getUint16(tags.get(tag)!.at, true) : v.getUint32(tags.get(tag)!.at, true));
    expect([256, 257, 277, 278, 262, 296].map(value)).toEqual([30, 150, 3, 64, 2, 2]);
    expect(v.getUint32(value(282), true) / v.getUint32(value(282) + 4, true)).toBe(600);
    const [offsets, sizes] = [273, 279].map((t) => Array.from({ length: tags.get(t)!.count }, (_, i) => v.getUint32(value(t) + 4 * i, true)));
    expect(offsets).toHaveLength(3);
    const all = offsets.flatMap((from, i) => [...unpackBits(new Uint8Array(v.buffer, from, sizes[i]), 3 * width * Math.min(64, height - 64 * i))]);
    expect(all).toEqual(Array.from({ length: 3 * width * height }, (_, k) => colour(Math.floor(k / 3), k % 3)));
    expect(offsets[2] + sizes[2]).toBe(v.byteLength);
  });
});

describe("a logarithmic horizontal axis", () => {
  const aside = { unit: "other", range: undefined, log: false, xlabel: "", ylabel: "", xlog: true };
  const saved = (unit: string, version: string) => readWork(writeWork({ pictures: [], controls: { xlog: true }, view: { group: unit, unit, normalise: "none", normaliseChosen: false, aside, parked: { other: aside } }, structures: [], measure: {}, traces: [] } as unknown as Parameters<typeof writeWork>[0], version));
  it("isn't switched on by a tick from a version where it meant nothing for a table", () => {
    for (const unit of ["other", "ns"]) {
      expect(saved(unit, "0.34.0").controls.xlog).toBe(false);
      expect(saved(unit, "0.35.0").controls.xlog).toBe(true);
    }
    for (const unit of ["size", "lag", "Hz", "p/p0", "kPa"]) expect(saved(unit, "0.34.0").controls.xlog).toBe(true);
    expect([saved("size", "0.34.0").view.aside!.xlog, saved("size", "0.34.0").view.parked!.other.xlog, saved("size", "0.35.0").view.aside!.xlog]).toEqual([false, false, true]);
  });
});
