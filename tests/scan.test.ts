import { describe, expect, it } from "vitest";
import { rings } from "../src/core/contour";
import { renderFigure, type FigureOptions } from "../src/core/figure";
import { crop, extremes, gridOf, heightAt, onAxes, turned, type Grid } from "../src/core/grid";
import { axisTitle, labelOf, landscapeCaption, landscapeReport, layOut, type Asked, type Landscape } from "../src/core/landscape";
import { gapsIn, levelsFor, shareOf } from "../src/core/map";
import { colourAt, SCALES } from "../src/core/scales";
import { savitzkyGolay } from "../src/core/prepare";
import { bridged, ridge, scatterAt, scatterHalf, scatterIn, summits, wavelengthIn, withScans, without } from "../src/core/scan";
import type { Spectrum } from "../src/core/types";
import { plainReport } from "../src/core/working";
import { exampleScan } from "../src/example";
import { noise } from "./make";
import { wrongSums } from "./sums";

const range = (from: number, to: number, step: number) => Float64Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
const bell = (x: number, at: number, sigma: number) => Math.exp(-(((x - at) / sigma) ** 2) / 2);
const gridFrom = (x: Float64Array, y: Float64Array, f: (x: number, y: number) => number): Grid => ({ x, y, z: Float64Array.from({ length: x.length * y.length }, (_, k) => f(x[k % x.length], y[Math.floor(k / x.length)])) });
/** The area inside rings, with holes taken off, in columns times rows. */
const area = (list: number[][]) => Math.abs(list.reduce((sum, r) => {
  let twice = 0;
  for (let k = 0; k < r.length; k += 2) {
    const n = (k + 2) % r.length;
    twice += r[k] * r[n + 1] - r[n] * r[k + 1];
  }
  return sum + twice / 2;
}, 0));

const spectrum = (name: string, more: Partial<Spectrum> = {}): Spectrum => ({ name, source: "scan.csv", kind: "emission", x: range(400, 700, 5), y: range(400, 700, 5).map((v) => bell(v, 550, 30)), xUnit: "nm", yUnit: "", warnings: [], ...more });

/** A scan with one band at 420 nm of excitation and 560 nm of emission, and scattered light 6 nm wide. */
const X = range(400, 700, 2);
const EX = range(380, 480, 10);
const light = (em: number, ex: number) => 1000 * bell(em, 560, 18) * bell(ex, 423, 22);
const scan = (more: Partial<Asked> = {}, f = (em: number, ex: number) => light(em, ex) + 3000 * bell(em, ex, 3)): Asked => ({
  rows: Array.from(EX, (ex) => ({ at: ex, x: X, y: X.map((em) => f(em, ex)) })),
  kind: "emission", own: "nm", what: "excitation", unit: "", shown: "nm", light: "cut", heights: "max", log: false, swap: false, ...more,
});
const laid = (o: Asked): Landscape => {
  const l = layOut(o);
  if (typeof l === "string") throw new Error(l);
  return l;
};
const told = (o: Asked) => landscapeReport(laid(o), o, { name: "Sample", simulated: false })!;

describe("contours", () => {
  const [x, y] = [range(-5, 5, 0.1), range(-4, 4, 0.1)];

  it("encloses the area that a height really has", () => {
    // a round hill of width s is higher than v on a disc with the area 2πs²·ln(1/v)
    const g = gridFrom(x, y, (a, b) => bell(a, 0, 1) * bell(b, 0, 1));
    for (const v of [0.1, 0.3, 0.5, 0.9]) {
      const found = rings(g, x.length, y.length, v);
      expect(found).toHaveLength(1);
      expect(Math.abs((area(found) * 0.01) / (2 * Math.PI * Math.log(1 / v)) - 1)).toBeLessThan(0.02);
    }
  });

  it("leaves a hole where it is lower inside", () => {
    const g = gridFrom(x, y, (a, b) => -Math.abs(Math.hypot(a, b) - 2));
    const found = rings(g, x.length, y.length, -0.5);
    expect(found).toHaveLength(2);
    expect(area(found) * 0.01).toBeCloseTo(Math.PI * (2.5 ** 2 - 1.5 ** 2), 0);
  });

  it("closes along the edge, keeps two hills apart and stays out of what wasn\u2019t recorded", () => {
    const slope = gridFrom(range(0, 10, 1), range(0, 5, 1), (a) => a);
    expect(area(rings(slope, 11, 6, 4.5))).toBeCloseTo(5.5 * 5, 9);
    const two = gridFrom(x, y, (a, b) => bell(a, -2.5, 0.6) * bell(b, 0, 0.6) + bell(a, 2.5, 0.6) * bell(b, 0, 0.6));
    expect(rings(two, x.length, y.length, 0.5)).toHaveLength(2);
    const part = { z: slope.z.map((v, k) => (k % 11 > 7 ? NaN : v)) };
    expect(area(rings(part, 11, 6, 4.5))).toBeCloseTo(2.5 * 5, 9);
    expect(rings(slope, 11, 6, 11)).toEqual([]);
  });
});

describe("spectra side by side", () => {
  it("sorts them, averages repeats and brings different steps together", () => {
    const line = (step: number, at: number) => ({ at, x: range(0, 12, step), y: range(0, 12, step).map((v) => at + v) });
    const g = gridOf([line(2, 30), line(2, 10), line(2, 20), { ...line(2, 20), y: line(2, 24).y }]);
    expect([...g.y]).toEqual([10, 20, 30]);
    expect(heightAt(g, 4, 20)).toBeCloseTo(26);
    const mixed = gridOf([line(2, 10), line(3, 20), line(1, 30)]);
    expect(mixed.x).toHaveLength(7);
    for (const at of [10, 20, 30]) for (const v of [2, 5, 11]) expect(heightAt(mixed, v, at)).toBeCloseTo(at + v, 9);
    expect(heightAt(mixed, 5, 15)).toBeCloseTo(20, 9);
  });

  it("keeps the gaps of spectra that somebody cut scattered light out of", () => {
    const x = range(400, 500, 5);
    const cut = [410, 430, 450].map((at) => {
      const keep = [...x].filter((v) => Math.abs(v - at - 10) > 8);
      return { at, x: Float64Array.from(keep), y: Float64Array.from(keep, () => 1) };
    });
    const g = gridOf(cut);
    expect([...g.x]).toEqual([...x]);
    expect([...g.z].filter(Number.isNaN)).toHaveLength(9);
    const areas = gapsIn(g);
    expect(areas).toHaveLength(2);
    expect(areas[0]).toEqual([[410, 410], [430, 430], [450, 430], [430, 410]]);
  });

  it("turns, crops and changes axes without moving a reading", () => {
    const g = gridFrom(range(400, 800, 50), range(300, 360, 20), (a, b) => a + b / 1000);
    expect(heightAt(turned(g), 320, 650)).toBe(650.32);
    const eV = onAxes(g, (v) => 1239.84 / v, (v) => v, (v) => v ** 2);
    expect(eV.x[0]).toBeLessThan(eV.x[1]);
    expect(heightAt(eV, 1239.84 / 650, 320)).toBeCloseTo(650.32 * 650 ** 2, 3);
    const c = crop(g, [500, 700], [320, 340]);
    expect([c.x[0], c.x[c.x.length - 1], c.y[0], c.y[c.y.length - 1]]).toEqual([500, 700, 320, 340]);
    expect(heightAt(c, 600, 340)).toBe(600.34);
  });
});

describe("scales of height", () => {
  it("puts levels inside the range, evenly or in equal ratios", () => {
    expect(levelsFor([0, 1], 10)).toEqual(expect.arrayContaining([0.1, 0.5, 0.9].map((v) => expect.closeTo(v, 9))));
    const log = levelsFor([0.001, 1], 3, true);
    expect(log.map((v) => Math.log10(v))).toEqual([expect.closeTo(-2, 9), expect.closeTo(-1, 9)]);
    expect(shareOf({ range: [0.01, 1], log: true }, 0.1)).toBeCloseTo(0.5, 9);
    expect(shareOf({ range: [0, 4] }, 5)).toBe(1);
  });

  it("goes from dark to light, except where two colours meet in white", () => {
    const bright = (hex: string) => [1, 3, 5].reduce((s, i, k) => s + parseInt(hex.slice(i, i + 2), 16) * [0.2126, 0.7152, 0.0722][k], 0);
    for (const [name] of SCALES) {
      const b = [0, 0.25, 0.5, 0.75, 1].map((v) => bright(colourAt(name, v)));
      if (name === "redblue") expect(b[2]).toBeGreaterThan(Math.max(b[0], b[4]) + 80);
      else if (name !== "turbo") expect([...b].sort((p, q) => p - q).join() === b.join() || [...b].sort((p, q) => q - p).join() === b.join()).toBe(true);
    }
  });
});

describe("wavelengths in names", () => {
  it.each([
    ["EX_250.00", 250, "ex"], ["sample excited at 405 nm", 405, "ex"], ["Dots, em = 620nm", 620, "em"], ["350 nm ex", 350, "ex"], ["420", 420, undefined], ["S1c (400)", 400, undefined], ["\u03bb_{em} = 520 nm", 520, "em"], ["emission 612.5", 612.5, "em"],
  ])("reads %s", (name, at, of) => {
    expect(wavelengthIn(name)).toMatchObject({ at, ...(of && { of }) });
  });

  it.each(["Sample 3", "CdSe 520 batch", "HEX_400b2", "ex 2500 nm", "pH 7", "2024"])("finds none in %s", (name) => {
    expect(wavelengthIn(name)?.of).toBeUndefined();
    expect(wavelengthIn(name)?.at ?? NaN).not.toBe(400);
  });

  it("puts five or more into one scan, and leaves the others alone", () => {
    const list = [...[300, 310, 320, 330, 340].map((v) => spectrum(`Dots EX_${v}`)), spectrum("Blank"), spectrum("Dots EX_900", { kind: "absorption" })];
    const got = withScans(list);
    expect(got.slice(0, 5).map((s) => [s.scan, s.fixed, s.kind])).toEqual([300, 310, 320, 330, 340].map((v) => ["Dots", v, "emission"]));
    expect(got.slice(5).every((s) => s.scan === undefined && s.fixed === undefined)).toBe(true);
    expect(withScans(list.slice(0, 4)).every((s) => s.scan === undefined)).toBe(true);
  });

  it("needs even steps for bare numbers, and tells emission from excitation by where they lie", () => {
    const named = (v: number[], more: Partial<Spectrum> = {}) => withScans(v.map((q) => spectrum(String(q), { kind: "other", ...more })));
    expect(named([300, 310, 320, 330, 340])[0]).toMatchObject({ scan: "scan", fixed: 300, kind: "emission", name: "300 nm" });
    expect(named([600, 610, 620, 630, 640])[0]).toMatchObject({ kind: "excitation", fixed: 600 });
    expect(named([300, 311, 325, 330, 390])[0].scan).toBeUndefined();
  });

  it("starts another scan when the wavelengths come again", () => {
    const got = withScans([...[300, 310, 320, 330, 340], ...[300, 310, 320, 330, 340]].map((v) => spectrum(`ex ${v} nm`)));
    expect(new Set(got.map((s) => s.scan)).size).toBe(2);
    expect(got[5].scan).toBe("scan (2)");
  });
});

describe("scattered light", () => {
  const whole = gridFrom(X, EX, (em, ex) => light(em, ex) + 3000 * bell(em, ex, 3) + 2);

  it("is where the optics say", () => {
    expect(scatterAt({ of: "first" }, 400)).toBe(400);
    expect(scatterAt({ of: "second" }, 350)).toBe(700);
    expect(scatterAt({ of: "third" }, 250)).toBe(750);
    expect(scatterAt({ of: "half" }, 600)).toBe(300);
    // water excited at 350 nm shows its Raman line near 397 nm
    expect(scatterAt({ of: "raman", shift: 3400 }, 350)).toBeCloseTo(397.3, 1);
  });

  it("is measured, and only found where there is some", () => {
    const half = scatterHalf(whole, "first")!;
    // a line with σ = 3 nm is under 2% of its height from 8.4 nm on
    expect(half).toBeGreaterThan(8);
    expect(half).toBeLessThan(14);
    expect(scatterHalf(gridFrom(X, EX, light), "first")).toBeNull();
    expect(scatterHalf(whole, "second")).toBeNull();
    // nor in noise, or in the flank of a band close to the excitation
    const next = noise(8);
    expect(scatterIn(gridFrom(X, EX, () => 10 + 4 * next()))).toEqual([]);
    expect(scatterIn(gridFrom(X, EX, (em, ex) => 1000 * bell(em, 470, 18) * bell(ex, 440, 30)))).toEqual([]);
  });

  it("is as wide in an excitation scan, whose fine steps go the other way", () => {
    const g = gridFrom(range(520, 680, 10), range(400, 660, 2), (em, ex) => 1000 * bell(em, 600, 15) * bell(ex, 450, 40) + 3000 * bell(ex, em, 3) + 2);
    expect(scatterHalf(g, "first")).toBeLessThan(14);
    expect(scatterHalf(g, "first")).toBeGreaterThan(8);
  });

  it("is taken out of a corner that only the second order reaches", () => {
    const f = (em: number, ex: number) => light(em, ex) + 3000 * bell(em, ex, 3) + 2;
    const g = gridFrom(range(400, 760, 2), EX, (em, ex) => f(em, ex) + 4000 * bell(em, 2 * ex, 3));
    expect(scatterIn(g).map((s) => s.of)).toEqual(["first", "second"]);
    expect(scatterIn(gridFrom(range(400, 760, 2), EX, f)).map((s) => s.of)).toEqual(["first"]);
  });

  it("leaves a gap, which a straight line can bridge", () => {
    const g = gridFrom(range(0, 40, 2), range(10, 20, 10), (a) => 3 * a + 1);
    const cut = without(g, [{ of: "first", half: 5 }]);
    expect([...cut.z].filter(Number.isNaN)).toHaveLength(5 + 5);
    const back = bridged(cut, g);
    back.z.forEach((v, k) => expect(v).toBeCloseTo(g.z[k], 9));
    // what was never recorded at the end of a row stays empty
    const short = { ...g, z: g.z.map((v, k) => (k % 21 > 17 ? NaN : v)) };
    expect([...bridged(short, short).z].filter(Number.isNaN)).toHaveLength(6);
  });
});

describe("the highest places", () => {
  it("finds each hill, highest first, between the readings", () => {
    const g = gridFrom(range(400, 700, 2), range(300, 500, 10), (em, ex) => 100 * bell(em, 611.3, 14) * bell(ex, 402.5, 25) + 60 * bell(em, 452.7, 16) * bell(ex, 347, 22));
    const [a, b, ...more] = summits(g);
    expect(more).toEqual([]);
    expect(a.x).toBeCloseTo(611.3, 1);
    expect(Math.abs(a.y - 402.5)).toBeLessThan(0.5);
    expect(b.x).toBeCloseTo(452.7, 1);
    expect(Math.abs(b.y - 347)).toBeLessThan(0.7);
    expect([a.edgeX, a.edgeY]).toEqual([false, false]);
  });

  it("doesn\u2019t take noise for a hill", () => {
    const next = noise(5);
    const g = gridFrom(range(400, 700, 1), range(300, 500, 5), (em, ex) => 1000 * bell(em, 600, 15) * bell(ex, 400, 30) + 12 * next());
    expect(summits(g)).toHaveLength(1);
  });

  it("doesn\u2019t take noise for a hill where one row has much more of it, as where the lamp is weak", () => {
    const next = noise(6);
    const g = gridFrom(range(220, 700, 2), range(200, 500, 10), (em, ex) => 1000 * bell(em, 450, 25) * bell(ex, 330, 40) + 300 * bell(ex, 200, 20) * bell(em, 450, 80) + (ex === 200 ? 90 : 1) * next());
    expect(summits(g).filter((s) => !s.edgeY)).toHaveLength(1);
    expect(summits(g).length).toBeLessThan(3);
  });

  it("says when one lies on the edge, and follows a maximum that moves", () => {
    const g = gridFrom(range(400, 700, 2), range(300, 500, 10), (em, ex) => (600 - ex) * bell(em, 550 + (ex - 300) / 10, 15));
    expect(summits(g)[0]).toMatchObject({ edgeY: true, edgeX: false });
    const r = ridge(g);
    expect(r).toHaveLength(21);
    r.forEach((q) => expect(q.x).toBeCloseTo(550 + (q.y - 300) / 10, 1));
  });
});

describe("the map of a scan", () => {
  it("leaves scattered light out, and finds the maximum beside it", () => {
    const l = laid(scan());
    expect(l.scatter.map((s) => s.of)).toEqual(["first"]);
    expect(l.tops).toHaveLength(1);
    expect(l.tops[0].x).toBeCloseTo(560, 0);
    expect(Math.abs(l.tops[0].y - 423)).toBeLessThan(1);
    expect(l.range).toEqual([0, 1]);
    // the white band covers the scattered light for every excitation wavelength
    expect(l.blank[0].length).toBeGreaterThan(100);
    expect(extremes(l.open)[1]).toBeCloseTo(1, 9);
    expect(extremes(laid(scan({ light: "show" })).grid)[1]).toBe(1);
    // where it is shown, it still isn't the maximum
    const shown = scan({ light: "show" });
    expect(laid(shown).tops.map((t) => Math.round(t.x / 10))).toEqual([56]);
    expect(laid(shown).crest.every((c) => Math.abs(c.x - 560) < 2)).toBe(true);
    expect(told(shown).steps.join(" ")).toContain("Scattered light is shown on the map. It isn\u2019t counted as a maximum.");
  });

  describe("over the whole range of the instrument", () => {
    // one dye, a lamp that is weak at 200 nm, and a grating that lets through a half and a third of the wavelength as well
    const [EM, ALL] = [range(200, 800, 2), range(200, 800, 10)];
    const next = noise(4);
    const dye = (em: number, ex: number) => 1000 * bell(em, 420, 22) * (bell(ex, 340, 25) + 1.6 * bell(ex, 190, 20));
    const line = (em: number, at: number, height: number) => height * bell(em, at, 3);
    const whole = Array.from(ALL, (ex) => ({ at: ex, x: EM, y: EM.map((em) => dye(em, ex) + line(em, ex, 4000) + line(em, 2 * ex, 900) + line(em, 3 * ex, 300) + (ex < 480 ? 0 : 0.4 * dye(em, ex / 2) + line(em, ex / 2, 800)) + (ex < 215 ? 100 : 2) * next()) }));

    it("leaves out the scattered light of every order, and what light of half the wavelength excites", () => {
      const l = laid(scan({ rows: whole }));
      expect(l.scatter.map((s) => s.of)).toEqual(["first", "second", "third", "half"]);
      expect(l.tops.filter((t) => !t.edgeY)).toHaveLength(1);
      expect(l.tops.every((t) => Math.abs(t.x - 420) < 12)).toBe(true);
      expect(l.crest.every((c) => c.y < 420)).toBe(true);
    });

    it("speaks of the maximum inside the map, and says that the edge is higher", () => {
      const r = told(scan({ rows: whole }));
      expect(r.results[0].name).toBe("Highest inside the map");
      expect(r.results[0].value).toMatch(/^3(39|40|41)\.\d \/ 4(19|20|21)\.\d nm$/);
      expect(r.cautions.join(" ")).toMatch(/The map is 1\.\d times as high at its edge, at 200\.0 \/ 4\d\d\.\d nm, so its highest maximum can lie outside it\./);
      expect(r.steps.join(" ")).toMatch(/nm of the excitation wavelength, \d+ nm of twice the excitation wavelength, \d+ nm of three times the excitation wavelength and \d+ nm of half the excitation wavelength\./);
      expect(r.written.result).toContain("excitation wavelength of 34");
    });

    it("finds no light of another order where there is none", () => {
      const without = Array.from(ALL, (ex) => ({ at: ex, x: EM, y: EM.map((em) => dye(em, ex) + line(em, ex, 4000) + 2 * next()) }));
      expect(laid(scan({ rows: without })).scatter.map((s) => s.of)).toEqual(["first"]);
    });

    it("lists upconversion, and says what else it can be", () => {
      const rows = Array.from(range(900, 1000, 10), (ex) => ({ at: ex, x: range(450, 750, 2), y: range(450, 750, 2).map((em) => 500 * bell(em, 545, 8) * bell(ex, 978, 12) + next()) }));
      const r = told(scan({ rows }));
      expect(r.results[0].value).toMatch(/^97\d\.\d \/ 545\.\d nm$/);
      expect(r.cautions.join(" ")).toContain("That is real only for upconversion.");
      expect(told(scan()).cautions.join(" ")).not.toContain("upconversion");
    });
  });

  it("gives the same map for excitation spectra of the same sample", () => {
    const em = range(500, 640, 5);
    const ex = range(380, 480, 2);
    const other = laid({ ...scan(), rows: Array.from(em, (m) => ({ at: m, x: ex, y: ex.map((v) => light(m, v)) })), kind: "excitation", what: "emission" });
    expect(other.tops[0].x).toBeCloseTo(560, 0);
    expect(other.tops[0].y).toBeCloseTo(423, 0);
    expect([other.grid.x[0], other.grid.y[0]]).toEqual([500, 380]);
    expect(told({ ...scan(), rows: Array.from(em, (m) => ({ at: m, x: ex, y: ex.map((v) => light(m, v)) })), kind: "excitation", what: "emission" }).written.method[0].text).toBe("The excitation\u2013emission map was assembled from 29 excitation spectra, recorded for emission from 500 to 640 nm in steps of 5 nm.");
  });

  it("converts both axes and the heights, and finds the way back", () => {
    const l = laid(scan({ shown: "eV", heights: "recorded" }));
    expect(l.grid.x[0]).toBeCloseTo(1239.84 / 700, 3);
    expect(l.grid.y[0]).toBeCloseTo(1239.84 / 480, 3);
    const [x, y] = l.place(560, 420);
    expect(heightAt(l.grid, x, y)).toBeCloseTo((light(560, 420) * 560 ** 2) / 1239.84198, 1);
    expect(l.back(x, y)).toEqual([expect.closeTo(560, 6), expect.closeTo(420, 6)]);
    const swapped = laid(scan({ swap: true }));
    expect([swapped.grid.x[0], swapped.grid.y[0]]).toEqual([380, 400]);
    expect(swapped.place(560, 420)).toEqual([420, 560]);
  });

  it("scales each spectrum on its own when asked", () => {
    const l = laid(scan({ heights: "each" }));
    const n = l.open.x.length;
    for (let j = 0; j < l.open.y.length; j++) expect(extremes({ z: l.open.z.subarray(j * n, (j + 1) * n) })[1]).toBeCloseTo(1, 9);
  });

  it("shows only the part that was asked for", () => {
    const l = laid(scan({ along: [500, 620], over: [400, 450] }));
    expect([l.grid.x[0], l.grid.x[l.grid.x.length - 1], l.grid.y[0], l.grid.y[l.grid.y.length - 1]]).toEqual([500, 620, 400, 450]);
  });

  it("says why there is none", () => {
    expect(layOut(scan({ rows: scan().rows.slice(0, 2) }))).toBe("This needs at least three spectra.");
    expect(layOut(scan({ rows: scan().rows.map((r) => ({ ...r, at: 400 })) }))).toContain("have to differ");
    expect(layOut(scan({ half: 900 }))).toContain("Nothing is left");
    expect(layOut(scan({ along: [900, 950] }))).toContain("Nothing was recorded in this part");
  });

  it("bridges gaps that the file already has, and calls them that", () => {
    const rows = scan({}, light).rows.map((r) => {
      const keep = [...r.x.keys()].filter((i) => Math.abs(r.x[i] - r.at) > 12);
      return { at: r.at, x: Float64Array.from(keep, (i) => r.x[i]), y: Float64Array.from(keep, (i) => r.y[i]) };
    });
    const [cut, fill] = [laid(scan({ rows })), laid(scan({ rows, light: "fill" }))];
    expect([cut.scatter, fill.scatter]).toEqual([[], []]);
    expect([cut.gaps, fill.gaps]).toEqual([true, true]);
    expect(cut.blank.length).toBeGreaterThan(fill.blank.length);
    expect(heightAt(fill.grid, 440, 440)).toBeCloseTo(0, 1);
    expect(landscapeCaption(cut, scan({ rows }), "map", false)).toContain("Nothing was recorded in the white areas.");
    expect(landscapeCaption(fill, scan({ rows, light: "fill" }), "surface", false)).toContain("filled by linear interpolation");
  });
});

describe("what is written about a map", () => {
  it("does its sums right, and says what was done", () => {
    for (const o of [scan(), scan({ shown: "eV" }), scan({ light: "fill" }), scan({ half: 9, raman: "water" })]) {
      const r = told(o);
      const { checked, wrong } = wrongSums(plainReport("Map", r));
      expect(wrong).toEqual([]);
      expect(checked).toBeGreaterThan(2);
    }
    const r = told(scan());
    expect(r.results[0]).toMatchObject({ name: "Highest at", note: "excitation / emission" });
    expect(r.written.method.map((m) => m.text).join(" ")).toMatch(/^The excitation\u2013emission map was assembled from 11 emission spectra, recorded for excitation from 380 to 480 nm in steps of 10 nm\. Scattered light \(first-order Rayleigh\) was removed within \u00b1[\d.]+ nm of the excitation wavelength\.$/);
    expect(told(scan({ light: "fill" })).written.method[1].cites?.[0].text).toContain("Bahram");
    expect(told(scan({ shown: "eV" })).written.method.at(-1)!.text).toContain("multiplied by ~{\u03bb}^{2}/~{hc}");
  });

  /** Emission that is a Gaussian in photons per eV, with the noise of so many counts at the top. */
  const counted = (at: (ex: number) => number, width: number, counts: number, seed = 1, step = 2) => {
    const next = noise(seed);
    const x = range(480, 900, step);
    const rows = Array.from(range(320, 450, 10), (ex) => ({ at: ex, x, y: x.map((nm) => {
      const v = counts * (0.25 + 0.75 * bell(ex, 382, 38)) * Math.exp(-4 * Math.LN2 * ((1239.842 / nm - at(ex)) / width) ** 2) * (650 / nm) ** 2;
      return v + Math.sqrt(v + 5) * next();
    }) }));
    return told(scan({ rows }));
  };

  it("gives the difference in energy after the emission is rescaled for it, as for a Stokes shift", () => {
    // 1239.84 / 382 - 1.8 = 1.446 eV. From the wavelength of the maximum it would be 24 meV less
    const r = counted(() => 1.8, 0.35, 1e5);
    const mev = Number(r.results[1].note!.replace(" meV", ""));
    expect(Math.abs(mev - 1446)).toBeLessThan(5);
    expect(Number(r.results[0].value.split(" / ")[1].replace(" nm", ""))).toBeLessThan(682);
    expect(r.steps.join(" ")).toContain("Emission is rescaled for energy first");
  });

  it("doesn\u2019t take noise for more than one kind of emitter, and sees a maximum that really moves", () => {
    const said = (moves: number, counts: number) => [1, 2, 3, 4, 5, 6].filter((seed) => counted((ex) => 2 + (moves * (ex - 385)) / 130, 0.25, counts, seed).steps.join(" ").includes("more than one kind of emitter")).length;
    expect([said(0, 3000), said(0, 1e5)]).toEqual([0, 0]);
    expect([said(0.05, 3000), said(0.05, 1e5)]).toEqual([6, 6]);
    expect(counted(() => 2, 0.25, 3000).steps.join(" ")).toMatch(/and noise alone can make up [\d.]+ nm\. So this doesn\u2019t show that the maximum moves/);
  });

  it("doesn\u2019t take what smoothing leaves of the noise for more maxima, or for a maximum that moves", () => {
    const smoothed = (noisy: number, over: number, seed: number) => {
      const next = noise(seed);
      const x = range(450, 700, 1);
      const rows = Array.from(range(300, 400, 5), (ex) => {
        const y = x.map((nm) => (0.3 + 0.7 * bell(ex, 345, 25)) * bell(nm, 590, 36) + noisy * next());
        return { at: ex, x, y: savitzkyGolay({ x, y }, over), smooth: over };
      });
      return scan({ rows, light: "show" });
    };
    const count = (over: number, seeds: number, wrong: (o: Asked) => boolean) => Array.from({ length: seeds }, (_, i) => smoothed(0.05, over, i + 1)).filter(wrong).length;
    // it was nearly every one, and one in six
    expect(count(5, 12, (o) => laid(o).tops.length > 1)).toBe(0);
    expect(count(9, 40, (o) => told(o).steps.join(" ").includes("more than one kind of emitter"))).toBeLessThan(2);
    // neighbours in an excitation scan come from different spectra, whose noise has nothing to do with each other
    const x = range(300, 400, 1);
    const next = noise(1);
    const rows = Array.from(range(480, 680, 5), (em) => ({ at: em, x, smooth: 9, y: savitzkyGolay({ x, y: x.map((ex) => bell(ex, 345, 25) * (bell(em, 590, 18) + 0.15 * bell(em, 520, 12)) + 0.005 * next()) }, 9) }));
    expect(laid(scan({ rows, what: "emission", light: "show" })).tops).toHaveLength(2);
  });

  it("warns of a maximum at the edge, and of a detector at its limit", () => {
    expect(told(scan({}, (em, ex) => (600 - ex) * bell(em, 560, 15))).cautions.join()).toContain("at the edge of the map, where the excitation is 380.0 nm");
    expect(told(scan({}, (em, ex) => Math.min(500, light(em, ex)))).cautions.join()).toContain("the detector was at its limit");
    expect(told(scan()).cautions).toEqual([]);
  });

  it("writes captions and labels in the units of the figure", () => {
    const at = (o: Asked, style: "map" | "surface" | "lines" = "map") => landscapeCaption(laid(o), o, style, true);
    expect(at(scan())).toBe("Excitation\u2013emission map of [sample] in [solvent]. Heights are normalised to the maximum. White bands: scattered light removed. The label gives the excitation and emission wavelength of the maximum, in nm.");
    expect(at(scan({ shown: "eV", heights: "recorded" }), "surface")).toContain("The label gives the excitation and emission energy of the maximum, in eV.");
    expect(at(scan({ heights: "each" }), "lines")).toContain("Emission spectra of [sample] in [solvent], for excitation from 380 to 480 nm.");
    const top = laid(scan()).tops[0];
    expect(labelOf(top, scan())).toBe("423 / 560 nm");
    expect(labelOf(top, scan({ shown: "eV" }))).toBe("2.93 / 2.21 eV");
    expect(labelOf(top, scan({ shown: "cm-1" }))).toBe("23600 / 17900 cm\u207b\u00b9");
    expect(axisTitle("excitation", "", "eV")).toBe("Excitation energy (eV)");
  });

  it("describes a series over temperature as one", () => {
    const o = scan({ what: "temperature", unit: "K", rows: [80, 140, 200, 260].map((T) => ({ at: T, x: X, y: X.map((em) => (400 - T) * bell(em, 600 + T / 20, 15)) })) });
    const r = told(o);
    expect(plainReport("Map", r)).toContain("The highest point of the 4 spectra is at 604.0 nm, 80 K.");
    expect(wrongSums(plainReport("Map", r)).wrong).toEqual([]);
    expect(landscapeCaption(laid(o), o, "map", false)).toContain("Emission map of [sample] in [solvent], for temperatures from 80 to 260 K.");
    expect(laid(o).scatter).toEqual([]);
  });
});

describe("the drawing", () => {
  const o: FigureOptions = { widthCm: 8.3, heightCm: 6.6, fontPt: 8, linePt: 1, xLabel: "Emission wavelength (nm)", yLabel: "Excitation wavelength (nm)", xUnit: "nm", xReverse: false, yLog: false, legend: "auto", strip: false, background: true };
  const list = exampleScan();
  const asked: Asked = { ...scan(), rows: list.map((s) => ({ at: s.fixed!, x: s.x, y: s.y })) };
  const l = laid(asked);
  const spots = l.tops.map((t) => ({ x: t.x, y: t.y, text: labelOf(t, asked) }));
  const heights = { grid: l.grid, scale: "viridis" as const, range: l.range, label: "Normalised PL intensity", bar: true, spots };
  const clean = (svg: string) => {
    expect(svg).not.toMatch(/NaN|undefined|Infinity/);
    return svg;
  };

  it("shows the bands that were put into the example", () => {
    expect(l.tops.map((t) => labelOf(t, asked))).toEqual(["320 / 587 nm", "365 / 440 nm", "560 / 587 nm"]);
    expect(l.tops[0].height).toBe(1);
  });

  it("draws a map with its axes and a scale of colours", () => {
    const { svg, geometry } = renderFigure([], { ...o, xRange: [320, 720], yRange: [320, 560], map: { ...heights, levels: levelsFor(l.range, 20), lines: true, blank: l.blank } });
    clean(svg);
    for (const text of ["Emission wavelength (nm)", "Excitation wavelength (nm)", "Normalised PL intensity", "365 / 440 nm"]) expect(svg).toContain(text);
    expect(geometry.solid).toBeFalsy();
  });

  const written = (svg: string) => [...clean(svg).matchAll(/<text[^>]*>(.*?)<\/text>/g)].map((m) => m[1].replace(/<tspan dy="-[^>]*>([^<\u200b]+)<\/tspan>/g, "^$1").replace(/<[^>]+>|\u200b/g, ""));
  /** The numbers and the title of the colour bar, which are drawn last. */
  const barOf = (range: [number, number], more = {}) => {
    const all = written(renderFigure([], { ...o, xRange: [320, 720], yRange: [320, 560], map: { ...heights, spots: [], range, ...more, levels: levelsFor(range, 20), lines: false, blank: [] } }).svg);
    return all.slice(all.findIndex((t) => t.startsWith("Excitation")) + 1);
  };

  it("writes long numbers of the heights with one power of ten in the title, as the axes do", () => {
    expect(barOf([0, 640000], { label: "PL intensity (counts)" })).toEqual(["0", "1", "2", "3", "4", "5", "6", "PL intensity (10^5 counts)"]);
    expect(barOf([0, 640000], { label: "Counts", typed: true })).toEqual(["0", ...[1, 2, 3, 4, 5, 6].map((n) => `${n}\u00d710^5`), "Counts"]);
    expect(barOf([0, 800], { label: "PL intensity (counts)" }).at(-1)).toBe("PL intensity (counts)");
    const solid = written(renderFigure([], { ...o, scene: { ...heights, range: [0, 640000], label: "PL intensity (counts)", spots: [], bar: false, style: "surface", turn: 35, tilt: 32, tall: 0.6, mesh: true } }).svg);
    // the upright axis has it in two lines
    expect(solid.join(" ")).toContain("PL intensity (10^5 counts)");
    expect(solid.filter((t) => /\d\u00d710/.test(t))).toEqual([]);
  });
  it("writes logarithmic heights in one way, and never one number alone", () => {
    expect(barOf([1, 20000], { log: true }).slice(0, -1)).toEqual(["10^0", "10^1", "10^2", "10^3", "10^4"]);
    expect(barOf([3, 60], { log: true }).slice(0, -1)).toEqual(["5", "10", "20", "50"]);
  });

  it.each([[35, 32], [-60, 5], [120, 85], [180, 45], [0, 20], [90, 60]])("draws a surface turned by %i\u00b0 and tilted by %i\u00b0", (turn, tilt) => {
    for (const style of ["surface", "lines"] as const) {
      const { svg, geometry } = renderFigure([], { ...o, scene: { ...heights, bar: false, style, turn, tilt, tall: 0.6, mesh: true, ...(style === "surface" && { under: { levels: levelsFor(l.range, 20), blank: [] } }) } });
      clean(svg);
      expect(geometry.solid).toBe(true);
      expect(svg).toContain("Emission wavelength (nm)");
      // nothing sticks out of the paper
      const [width, height] = [(8.3 / 2.54) * 72, (6.6 / 2.54) * 72];
      for (const m of svg.matchAll(/translate\(([\d.-]+) ([\d.-]+)\)/g)) {
        expect(Number(m[1])).toBeGreaterThan(0);
        expect(Number(m[1])).toBeLessThan(width);
        expect(Number(m[2])).toBeGreaterThan(0);
        expect(Number(m[2])).toBeLessThan(height);
      }
    }
  });
});
