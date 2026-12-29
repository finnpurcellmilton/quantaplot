import { afterEach, describe, expect, it, vi } from "vitest";
import { renderFigure, type FigureOptions } from "../src/core/figure";
import { autoLook, barLength, compact, cropFor, develop, greyOf, lengthText, shades, toNm, type Micrograph, type Pixels } from "../src/core/micrograph";
import { aboutPictures, pictureCaption, pictureFrom, type Picture } from "../src/core/microscopy";
import type { FigureNote } from "../src/core/notes";
import { packPicture, unpackPicture } from "../src/core/pack";
import { squeeze } from "../src/core/packing";
import { renderPlate, type Bar, type Plate } from "../src/core/plate";
import { openWork, readWork, writeWork, type StoredWork } from "../src/core/work";
import { renderPanels } from "../src/core/panels";
import { caption, methods } from "../src/core/writeup";

const [W, H] = [40, 30];
const values = Array.from({ length: W * H }, (_, i) => (i * 37) % 256);
const picture = (more: Partial<Micrograph> = {}): Picture => {
  const m: Micrograph = { name: "dots", source: "dots.dm3", width: W, height: H, data: Uint8Array.from(values), pixel: 0.5, unit: "nm", scaleFrom: "file", recorded: { method: "TEM", instrument: "Made-up 200", voltage: 200 }, warnings: [], ...more };
  return pictureFrom(m, 1, autoLook(m));
};
/** 200 by 150 points. */
const options = { widthCm: (200 * 2.54) / 72, heightCm: (150 * 2.54) / 72, fontPt: 8, linePt: 1 };
const plate = (more: Partial<Plate> = {}): Plate => ({ crop: { x: 0, y: 0, width: W, height: H }, pixel: 0.5, unit: "nm", marks: [], title: "t", ...more });
const attribute = (svg: string, tag: RegExp, name: string) => Number(new RegExp(`${name}="([-\\d.]+)"`).exec(tag.exec(svg)?.[0] ?? "")?.[1]);

describe("a micrograph on a figure", () => {
  it("has a scale bar as long as it says", () => {
    const { body } = renderPlate(plate({ bar: { length: 5, at: "br", text: true, color: "white" } }), options);
    // 40 pixels of 0.5 nm are 20 nm, so 5 nm take a quarter of 200 points
    expect(attribute(body, /<rect class="scale"[^>]*>/, "width")).toBeCloseTo(50, 1);
    expect(body).toContain(">5 nm<");
    // zoomed in by two, the same length is twice as long
    const half = renderPlate(plate({ crop: { x: 10, y: 5, width: W / 2, height: H / 2 }, bar: { length: 5, at: "tl", text: false, color: "box" } }), options).body;
    expect(attribute(half, /<rect class="scale"[^>]*>/, "width")).toBeCloseTo(100, 1);
    expect(half).not.toContain("5 nm");
  });

  it("has a round length for its bar by itself", () => {
    expect([20, 100, 740, 3.1].map(barLength)).toEqual([5, 20, 200, 0.5]);
    expect([lengthText(50, "nm"), lengthText(2000, "nm"), lengthText(0.5, "nm"), lengthText(5, "1/nm")]).toEqual(["50 nm", "2 \u03bcm", "5 \u00c5", "5 nm^{-1}"]);
  });

  it("has no bar when the size of a pixel isn't known", () => {
    expect(renderPlate(plate({ pixel: undefined, bar: { at: "br", text: true, color: "white" } }), options).body).not.toContain('class="scale"');
  });

  it("has its bar where least is in the way, and a rim where that is needed", () => {
    /** A bright picture of 200 by 150 pixels, with rows of dark dots along these corners. */
    const dotted = (dots: string[], bar: Partial<Bar> = {}) => {
      const data = Uint8Array.from({ length: 200 * 150 }, (_, i) => {
        const [x, y] = [i % 200, Math.floor(i / 200)];
        return dots.includes(`${y < 75 ? "t" : "b"}${x < 100 ? "l" : "r"}`) && (y < 25 || y > 125) && x % 20 < 10 ? 20 : 200;
      });
      const look = { black: 0, white: 255, gamma: 1, invert: false };
      return plate({ crop: { x: 0, y: 0, width: 200, height: 150 }, shades: (r) => shades({ data, width: 200, height: 150 }, r, look), bar: { text: true, ...bar } });
    };
    const seen = (svg: string) => {
      const strip = (name: string) => attribute(svg, /<rect class="scale"[^>]*>/, name);
      return { at: `${strip("y") < 75 ? "t" : "b"}${strip("x") < 100 ? "l" : "r"}`, rim: svg.includes("stroke-opacity") };
    };
    const drawn = (dots: string[], bar?: Partial<Bar>, more: Partial<typeof options & { notes: FigureNote[] }> = {}) => seen(renderPlate(dotted(dots, bar), { ...options, ...more }).body);
    expect(drawn([])).toMatchObject({ at: "br", rim: false });
    expect(drawn(["br"])).toMatchObject({ at: "bl", rim: false });
    expect(drawn(["br", "bl", "tl"])).toMatchObject({ at: "tr", rim: false });
    // nowhere better: it stays, with a rim
    expect(drawn(["br", "bl", "tr", "tl"])).toMatchObject({ at: "br", rim: true });
    // a corner that somebody chose is kept
    expect(drawn(["br"], { at: "br" })).toMatchObject({ at: "br", rim: true });
    expect(drawn(["br"], { at: "br", color: "box" }).rim).toBe(false);
    // not under a note, a second picture or an inset of the figure
    expect(drawn(["br"], {}, { notes: [{ kind: "text", text: "a note", at: [{ x: 30, y: 140 }], size: 8 }] }).at).toBe("tr");
    expect(seen(renderPlate({ ...dotted(["br"]), inset: { at: "bl", size: 0.3, marks: [], crop: { x: 0, y: 0, width: 9, height: 9 }, unit: "1/nm", bar: false } }, options).body).at).toBe("tr");
    const layout = { widthCm: options.widthCm, ratio: 0.75, columns: 1, letters: "none" as const, fontPt: 8 };
    const own = options as FigureOptions;
    expect(seen(renderPanels([{ series: [], options: own, plate: dotted(["br"]) }, { series: [], options: own, plate: plate(), inset: { size: 0.3, at: [0, 1] } }], layout).svg).at).toBe("tr");
  });

  it("carries marks at their places, and names that don't cover each other", () => {
    const at: [number, number][] = [[20, 15], [21, 15], [20, 16.5]];
    const { body } = renderPlate(plate({ marks: at.map((p, i) => ({ shape: "circle", at: p, r: 0.5, text: `0.3${i}5 nm`, angle: 90 })) }), options);
    expect(body).toContain("M97.5 75a2.5 2.5");
    const places = [...body.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*fill="/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(places.length).toBe(3);
    for (const [i, p] of places.entries()) for (const q of places.slice(0, i)) expect(Math.abs(p[0] - q[0]) > 25 || Math.abs(p[1] - q[1]) > 6).toBe(true);
  });

  it("keeps its shape when a part is chosen", () => {
    const c = cropFor({ x: 30, y: 20, width: 10, height: 2 }, 4 / 3, W, H);
    expect(c.width / c.height).toBeCloseTo(4 / 3, 10);
    expect(c.x >= 0 && c.y >= 0 && c.x + c.width <= W && c.y + c.height <= H).toBe(true);
  });
});

describe("the greys of a picture", () => {
  it("go from the black point to the white one", () => {
    const m = { data: Uint16Array.of(100, 200, 300, 400), width: 4, height: 1 };
    const out = (look: Partial<ReturnType<typeof autoLook>>) => [...develop(m, { x: 0, y: 0, width: 4, height: 1 }, 4, 1, { black: 200, white: 400, gamma: 1, invert: false, ...look })].filter((_, i) => i % 4 === 0);
    const [a, b, c, d] = out({});
    expect([a, b, d]).toEqual([0, 0, 255]);
    expect(Math.abs(c - 127.5)).toBeLessThanOrEqual(1);
    expect(out({ invert: true })[3]).toBe(0);
    expect(out({ gamma: 2 })[2]).toBeGreaterThan(c);
    // four rows of 16 places
    const seen = shades(m, { x: 0, y: 0, width: 4, height: 1 }, { black: 100, white: 400, gamma: 1, invert: false });
    expect([seen.length, seen[0], seen[15]]).toEqual([64, 0, 1]);
    expect(seen.reduce((a, b) => a + b) / 64).toBeCloseTo(0.5, 1);
  });

  it("are the mean of the pixels behind each new one", () => {
    const m = { data: Uint8Array.from({ length: 64 }, (_, i) => (i % 2 ? 200 : 100)), width: 8, height: 8 };
    const out = develop(m, { x: 0, y: 0, width: 8, height: 8 }, 4, 4, { black: 0, white: 255, gamma: 1, invert: false });
    expect(new Set([...out].filter((_, i) => i % 4 === 0))).toEqual(new Set([150]));
  });

  it("take little space, and a grey picture isn't kept in colour", () => {
    expect(compact([1, 2, 60000]).constructor.name).toBe("Uint16Array");
    expect(compact([-1, 2]).constructor.name).toBe("Int16Array");
    expect(compact([0.5, NaN])).toEqual(Float32Array.of(0.5, 0.5));
    expect(greyOf(Uint8ClampedArray.of(9, 9, 9, 255)).colored).toBe(false);
    expect(greyOf(Uint8ClampedArray.of(200, 9, 9, 255)).colored).toBe(true);
  });

  it("come with a scale in any unit that people use", () => {
    expect(["nm", "\u00b5m", "um", "\u00c5", "m", "1/nm", "1/m", "nm\u207b\u00b9"].map((u) => toNm(2, u)).map((v) => v && `${Number(v.value.toPrecision(6))} ${v.unit}`)).toEqual(["2 nm", "2000 nm", "2000 nm", "0.2 nm", "2000000000 nm", "2 1/nm", "2e-9 1/nm", "2 1/nm"]);
    expect([toNm(2, "eV"), toNm(0, "nm"), toNm(NaN, "nm")]).toEqual([null, null, null]);
  });
});

describe("saved work with pictures", () => {
  const work = (pictures: StoredWork["pictures"]): StoredWork => ({ traces: [], pictures, controls: {}, view: { group: "image", unit: "nm", normalise: "none", normaliseChosen: false }, structures: [], measure: undefined, micrograph: { tool: "particles" } });
  const kinds: [string, Pixels][] = [["bytes", Uint8Array.from(values)], ["16-bit numbers", Uint16Array.from(values, (v) => 257 * v)], ["numbers with a sign", Int16Array.from(values, (v) => 100 * v - 9000)], ["decimals", Float32Array.from(values, (v) => v / 7)]];

  it.each(kinds)("brings back %s exactly", async (_, data) => {
    const found = { left: [{ x: 1, y: 2, size: 3, why: "faint" as const }, { x: 4, y: 5, size: 6, why: "clump" as const }], typical: 20, grain: 0.1, edge: { ratio: 1, power: 0, blur: 0, off: 0, doubt: 0.04 } };
    const p = { ...picture({ data }), found, search: { eager: 0, split: true, noClumps: true, shape: "flat" as const }, lines: [{ a: [1, 2] as [number, number], b: [3, 4] as [number, number] }], spots: [{ kx: 2.8, ky: -0.1 }], particles: [{ x: 5, y: 6, area: 20, size: 5, long: 6, short: 4, round: 0.9, full: 1, outline: [1, 2, 3, 4, 5, 6] }] };
    const [back] = readWork(writeWork(work([await packPicture(p)]), "0.8.0")).pictures;
    const q = await unpackPicture(back);
    expect(q.data).toEqual(data);
    const { data: _d, ...rest } = q;
    const { data: _e, ...was } = p;
    expect(JSON.parse(JSON.stringify(rest))).toEqual(JSON.parse(JSON.stringify(was)));
  });

  it("brings back colours", async () => {
    const color = Uint8ClampedArray.from({ length: 4 * W * H }, (_, i) => (i % 4 === 3 ? 255 : (i * 7) % 256));
    const q = await unpackPicture(readWork(writeWork(work([await packPicture(picture({ color }))]), "0.8.0")).pictures[0]);
    expect(q.color).toEqual(color);
  });

  it("says when a picture is damaged, and drops what can't be right", async () => {
    const packed = await packPicture(picture());
    const change = (f: (p: Record<string, unknown>) => void) => {
      const w = JSON.parse(writeWork(work([packed]), "0.8.0"));
      f(w.pictures[0]);
      return JSON.stringify(w);
    };
    const damaged = (name: string) => `The picture ${name} is damaged in this saved work and can't be shown.`;
    await expect(openWork(change((p) => (p.width = -3)))).rejects.toThrow(damaged("dots"));
    await expect(openWork(change((p) => (p.height = 31)))).rejects.toThrow(damaged("dots"));
    await expect(openWork(change((p) => (p.pixels = { type: "u8", zlib: "AAAA" })))).rejects.toThrow(damaged("dots"));
    // the others are opened without it
    const two = writeWork(work([packed, { ...packed, id: 2, name: "rods" }]), "0.35.0");
    const opened = async (text: string) => {
      const { work: w, lost } = await openWork(text);
      return [w.pictures.map((p) => p.name).join(), ...lost];
    };
    expect(await opened(two)).toEqual(["dots,rods"]);
    expect(await opened(two.replace(packed.pixels.zlib.slice(0, 40), "AAAA"))).toEqual(["rods", damaged("dots")]);
    expect((await opened(two.slice(0, two.lastIndexOf('"zlib"') + 30))).slice(0, 2)).toEqual(["dots", damaged("rods")]);
    const odd = readWork(change((p) => Object.assign(p, { particles: [{ x: "a" }, 5], spots: 3, pixel: -1, look: null }))).pictures[0];
    expect([odd.particles, odd.spots, odd.pixel, Number.isFinite(odd.look.white)]).toEqual([[], [], undefined, true]);
  });

  afterEach(() => vi.unstubAllGlobals());
  it("stops unpacking as soon as there is more than the file says", async () => {
    const packed = await packPicture(picture());
    // 22 kB of text that stand for 16 MB
    const zlib = await squeeze(new Uint8Array(2 ** 24));
    const Real = DecompressionStream;
    let seen = 0;
    vi.stubGlobal("DecompressionStream", function (how: CompressionFormat) {
      const { readable, writable } = new Real(how);
      return { writable, readable: readable.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform: (c, to) => ((seen += c.length), to.enqueue(c)) })) };
    });
    await expect(unpackPicture({ ...packed, pixels: { type: "u8", zlib } })).rejects.toThrow("The picture dots is damaged");
    await expect(unpackPicture({ ...packed, colors: zlib })).rejects.toThrow("The picture dots is damaged");
    expect(seen).toBeLessThan(2 ** 20);
  });

  it("opens work from before there were pictures", () => {
    const old = JSON.parse(writeWork(work([]), "0.7.1"));
    delete old.micrograph;
    expect(readWork(JSON.stringify(old)).pictures).toEqual([]);
  });
});

describe("what is written about micrographs", () => {
  it("says what the figure shows and how the pictures were taken", () => {
    const p = picture();
    expect(pictureCaption(p, { shows: "picture", bar: 5, inset: true, outlined: 12 })).toBe("TEM micrograph of [sample]. The 12 particles that were measured are outlined. The inset is the Fourier transform of the picture. Scale bar, 5 nm.");
    const about = aboutPictures([p, p]).map((s) => s.text).join(" ");
    expect(about).toContain("TEM micrographs were recorded on a Made-up 200 microscope at 200 kV.");
    expect(about.match(/were recorded/g)!.length).toBe(1);
    expect(aboutPictures([picture({ recorded: { simulated: true } })])[0].text).toBe("The micrograph is simulated, an example that comes with Quantaplot.");
  });

  it("goes with what is said about spectra", () => {
    const x = Float64Array.of(0, 1, 2);
    const trace = { name: "x", kind: "edx" as const, x, y: x, xUnit: "keV" as const, recorded: { voltage: "200 kV" } };
    const shown = { letter: "b", traces: [trace], unit: "keV" as const, normalise: "none" as const, rescaled: false, strip: false, labelled: true, structures: [], xrays: true };
    expect(caption([{ ...shown, letter: "a", traces: [], own: "TEM micrograph of [sample]." }, shown])).toBe("(a) TEM micrograph of [sample]. (b) Energy-dispersive X-ray (EDX) spectrum of [sample]. Labels on the peaks give the elements.");
    const text = methods(shown, [trace], [], "0.8.0", aboutPictures([picture()])).methods.join("\n");
    expect(text).toContain("Energy-dispersive X-ray (EDX) spectra were recorded on [instrument and detector] at 200 kV.");
    expect(text).toContain("TEM micrographs were recorded");
    expect(text).not.toContain("path length");
  });
});

describe("a histogram", () => {
  it("has columns that stand on zero and side by side", () => {
    const o: FigureOptions = { widthCm: 8, heightCm: 6, fontPt: 8, linePt: 1, xLabel: "Diameter (nm)", yLabel: "Number", xUnit: "other", xReverse: false, yLog: false, legend: "auto", strip: false, background: true };
    const { svg, geometry: g } = renderFigure([{ label: "n = 6", color: "#257de0", dash: "", x: Float64Array.of(4, 5, 6), y: Float64Array.of(1, 3, 2), columns: 1 }], o);
    const tops = [...svg.matchAll(/M([\d.]+) ([\d.]+)V([\d.]+)H([\d.]+)V([\d.]+)Z/g)].map((m) => m.slice(1).map(Number));
    expect(tops.length).toBe(3);
    expect(tops.every((t) => Math.abs(t[1] - g.bottom) < 0.02 && Math.abs(t[4] - g.bottom) < 0.02)).toBe(true);
    expect(tops[0][3]).toBeCloseTo(tops[1][0], 1);
    expect((g.bottom - tops[1][2]) / (g.bottom - tops[0][2])).toBeCloseTo(3, 1);
    expect(svg).toContain("n = 6");
  });
});
