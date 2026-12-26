import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { drawEquation, picture } from "../src/core/eqdraw";
import { readEquation } from "../src/core/equation";
import { renderFigure } from "../src/core/figure";
import { carriedIn, isPdf, writePdf, type Look, type PdfHelp, type Pixels, type Stencil } from "../src/core/pdf";
import type { Pieces } from "../src/core/pieces";
import { ellipseOps, num, pathOps } from "../src/core/svgpath";
import { readFace } from "../src/core/truetype";
import { openFile } from "../src/readers";

const fileOf = (name: string) => new Uint8Array(readFileSync(new URL(`../public/vendor/liberation/LiberationSans-${name}.ttf`, import.meta.url)));
const FACES = Object.fromEntries(["Regular", "Bold", "Italic", "BoldItalic"].map((n) => [n, readFace(fileOf(n))]));
const nameOf = (l: Look) => `${l.bold ? "Bold" : ""}${l.italic ? "Italic" : ""}` || "Regular";
/** One dot for all words, which are half a letter wide each. */
const DOT = (text: string): Stencil => ({ advance: text.length / 2, left: 0, up: 0.7, wide: text.length / 2, high: 0.7, columns: 8, rows: 1, bits: Uint8Array.of(0b10100000) });

const NOTE = { program: "Quantaplot 1.2.3", made: new Date("2026-12-26T09:08:07Z") };
async function made(body: string, more: Partial<PdfHelp> = {}, carry?: string) {
  const asked: string[] = [];
  const help: PdfHelp = { face: async (l) => FACES[nameOf(l)], picture: async () => Promise.reject(new Error("none")), stencil: (t, l, rim) => (asked.push(`${t}|${nameOf(l)}|${rim}`), DOT(t)), ...more };
  const svg = body.startsWith("<svg") ? body : `<svg xmlns="http://www.w3.org/2000/svg" width="8.3cm" height="6cm" viewBox="0 0 235.28 170.08" fill="#191919"><title>A &#60; B, \u03c4</title>${body}</svg>`;
  return { ...read(await writePdf(svg, help, { ...NOTE, carry })), asked };
}

/** Enough of a reader to look at what was written: every object by its number, with its data unpacked. */
function read(bytes: Uint8Array<ArrayBuffer>) {
  const s = Buffer.from(bytes).toString("latin1");
  const table = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(s)![1]);
  expect(s.slice(table, table + 7)).toBe("xref\n0 ");
  const rows = s.slice(table).match(/^\d{10} \d{5} [nf] $/gm)!;
  const objects = rows.slice(1).map((row, i) => {
    const at = Number(row.slice(0, 10));
    expect(s.slice(at, at + `${i + 1} 0 obj\n`.length)).toBe(`${i + 1} 0 obj\n`);
    const text = s.slice(at, s.indexOf("\nendobj\n", at)).replace(/^.*\n/, "");
    const m = /^(<<[^]*?>>)\nstream\n/.exec(text);
    if (!m) return { dict: text, data: Buffer.alloc(0) };
    const size = Number(/\/Length (\d+)/.exec(m[1])![1]);
    const from = at + `${i + 1} 0 obj\n`.length + m[0].length;
    expect(s.slice(from + size, from + size + 10)).toBe("\nendstream");
    const raw = Buffer.from(bytes.subarray(from, from + size));
    return { dict: m[1], data: m[1].includes("/FlateDecode") ? inflateSync(raw) : raw };
  });
  const find = (what: string) => objects.filter((o) => o.dict.includes(what));
  const [page] = find("/Type /Page ");
  const of = (dict: string, key: string) => objects[Number(new RegExp(`/${key} (\\d+) 0 R`).exec(dict)![1]) - 1];
  const content = of(page.dict, "Contents").data.toString("latin1");
  const meanings = new Map(find("/Type0").map((f) => [f, new Map([...of(f.dict, "ToUnicode").data.toString("latin1").matchAll(/^<(\w{4})> <(\w+)>$/gm)].map((m) => [m[1], Buffer.from(m[2], "hex").swap16().toString("utf16le")]))]));
  const resources = of(page.dict, "Resources").dict;
  /** What stands on the page, piece by piece: the words, with their size and place. */
  const texts = [...content.matchAll(/BT \/(F\d) ([\d.]+) Tf 1 0 0 -1 ([-\d.]+) ([-\d.]+) Tm (.*?) T[jJ] ET/g)].map(([, font, size, x, y, shown]) => {
    const f = objects[Number(new RegExp(`/${font} (\\d+) 0 R`).exec(resources)![1]) - 1];
    return { text: [...shown.matchAll(/<(\w*)>/g)].flatMap((m) => m[1].match(/.{4}/g) ?? []).map((c) => meanings.get(f)!.get(c)).join(""), size: Number(size), x: Number(x), y: Number(y), font: /\/BaseFont \/(\S+)/.exec(f.dict)![1], shown };
  });
  return { s, objects, find, of, page: page.dict, content, texts, bytes };
}

describe("the paths of a drawing", () => {
  it("moves, draws lines and closes, also from where it is", () => {
    expect(pathOps("M1 2L3 4H5V6Z").split("\n")).toEqual(["1 2 m", "3 4 l", "5 4 l", "5 6 l", "h"]);
    expect(pathOps("m1 2 2 2h2v2zl1 0").split("\n")).toEqual(["1 2 m", "3 4 l", "5 4 l", "5 6 l", "h", "2 2 l"]);
    expect(pathOps("M1.5-2.25.5.75").split("\n")).toEqual(["1.5 -2.25 m", "0.5 0.75 l"]);
    expect(pathOps("")).toBe("");
  });
  it("turns every curve into the one kind that a PDF has", () => {
    expect(pathOps("M0 0C1 1 2 1 3 0S5 -1 6 0").split("\n")).toEqual(["0 0 m", "1 1 2 1 3 0 c", "4 -1 5 -1 6 0 c"]);
    expect(pathOps("M0 0Q3 3 6 0T12 0").split("\n")).toEqual(["0 0 m", "2 2 4 2 6 0 c", "8 -2 10 -2 12 0 c"]);
    expect(pathOps("M0 0c1 1 2 1 3 0s2 -1 3 0")).toBe(pathOps("M0 0C1 1 2 1 3 0S5 -1 6 0"));
  });
  it("draws arcs as round as they are", () => {
    for (const [d, cx, cy, r, turn] of [["M10 0A10 10 0 1 1 -10 0A10 10 0 0 1 10 0", 0, 0, 10, 2 * Math.PI], ["M0 5A5 5 0 0 0 5 0", 0, 0, 5, -Math.PI / 2], ["M0 5a5 5 0 1 1 5 -5", 0, 0, 5, 1.5 * Math.PI]] as const) {
      let [x, y] = [0, 0];
      let went = 0;
      for (const line of pathOps(d).split("\n")) {
        const v = line.split(" ").slice(0, -1).map(Number);
        if (line.endsWith("c")) {
          let last = Math.atan2(y - cy, x - cx);
          for (let t = 0.05; t < 1.001; t += 0.05) {
            const at = (a: number, b: number, c: number, e: number) => (1 - t) ** 3 * a + 3 * t * (1 - t) ** 2 * b + 3 * t * t * (1 - t) * c + t ** 3 * e;
            const [px, py] = [at(x, v[0], v[2], v[4]), at(y, v[1], v[3], v[5])];
            expect(Math.hypot(px - cx, py - cy) / r).toBeCloseTo(1, 3);
            const now = Math.atan2(py - cy, px - cx);
            went += ((now - last + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
            last = now;
          }
        }
        [x, y] = v.slice(-2);
      }
      expect(went).toBeCloseTo(turn, 2);
    }
    // with a radius of nothing it is a line, and one that is too small grows
    expect(pathOps("M0 0A0 5 0 0 1 4 0").split("\n")).toEqual(["0 0 m", "4 0 l"]);
    expect(pathOps("M0 0A1 1 0 0 1 4 0")).toBe(pathOps("M0 0A2 2 0 0 1 4 0"));
    expect(ellipseOps(0, 0, 0, 3)).toBe("");
  });
  it("writes numbers that a PDF can read", () => {
    expect([1e-9, -1e-9, 1234567.8912, -0.5, 1e6].map(num)).toEqual(["0", "0", "1234567.891", "-0.5", "1000000"]);
  });
});

describe("the font", () => {
  const face = FACES.Regular;
  const id = (c: string) => face.glyph(c.codePointAt(0)!);
  const sum = (b: Uint8Array) => {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let t = 0;
    for (let i = 0; i < b.length; i += 4) t = (t + v.getUint32(i)) >>> 0;
    return t;
  };
  it("is as wide as Arial", () => {
    // from the metrics that Adobe publishes for Helvetica, which Arial shares
    for (const [c, w] of [["A", 667], ["W", 944], ["i", 222], ["1", 556], [" ", 278], ["m", 833], ["\u2212", 584], ["(", 333]] as const) expect(Math.round((face.advance(id(c)) * 1000) / face.em)).toBe(w);
    expect(Math.round((FACES.Bold.advance(FACES.Bold.glyph(97)) * 1000) / 2048)).toBe(556);
    expect(face.kern(id("A"), id("V"))).toBeLessThan(-100);
    expect(face.kern(id("n"), id("m"))).toBe(0);
    expect([id("\u207b"), id("\u91cf"), face.glyph(0x1f9ea)]).toEqual([0, 0, 0]);
    expect([face.name, FACES.BoldItalic.name, face.slant, FACES.Italic.slant]).toEqual(["LiberationSans", "LiberationSans-BoldItalic", 0, -12]);
  });
  it("is cut down to the letters that are used, with the parts of those that have parts", () => {
    const file = face.subset([{ glyph: id("a") }, { glyph: id("\u00e9") }, { glyph: id("a") }, { glyph: id(" "), advance: 5000 }]);
    expect(file.length).toBeLessThan(12_000);
    expect(sum(file)).toBe(0xb1b0afba);
    const v = new DataView(file.buffer);
    const at = (name: string) => {
      for (let i = 0; i < v.getUint16(4); i++) if (String.fromCharCode(...file.subarray(12 + 16 * i, 16 + 16 * i)) === name) return { from: v.getUint32(20 + 16 * i), size: v.getUint32(24 + 16 * i), sum: v.getUint32(16 + 16 * i) };
      throw new Error(name);
    };
    const [maxp, hmtx, loca, glyf] = ["maxp", "hmtx", "loca", "glyf"].map(at);
    for (const t of [maxp, hmtx, loca, glyf]) expect(sum(file.slice(t.from, t.from + t.size + (-t.size & 3)))).toBe(t.sum);
    // four letters, the empty one that every font starts with, and the e and the accent of the é
    expect(v.getUint16(maxp.from + 4)).toBe(7);
    const width = (g: number) => v.getUint16(hmtx.from + 4 * g);
    expect([1, 2, 3, 4].map(width)).toEqual([face.advance(id("a")), face.advance(id("e")), face.advance(id("a")), 5000]);
    const place = (g: number) => v.getUint32(loca.from + 4 * g);
    const e = glyf.from + place(2);
    expect(v.getInt16(e)).toBe(-1);
    expect([v.getUint16(e + 12), place(5) > place(4), place(7) > place(6), place(5) - place(4)]).toEqual([5, false, true, 0]);
  });
  it("says so when it is damaged", () => {
    expect(() => readFace(new Uint8Array(50))).toThrow("the font for the PDF is damaged");
  });
});

describe("a drawing as a PDF", () => {
  it("is one page of its size, with a title and what made it", async () => {
    const p = await made(`<rect width="235.28" height="170.08" fill="#fff"/>`);
    expect(isPdf(p.bytes)).toBe(true);
    expect(p.find("/Type /Page ").length).toBe(1);
    expect(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(p.page)!.slice(1).map((v) => (Number(v) * 2.54) / 72)).toEqual([expect.closeTo(8.3, 4), expect.closeTo(6, 4)]);
    const [info] = p.find("/Creator");
    const said = (key: string) => Buffer.from(new RegExp(`/${key} <FEFF(\\w+)>`).exec(info.dict)![1], "hex").swap16().toString("utf16le");
    expect([said("Title"), said("Creator")]).toEqual(["A < B, \u03c4", "Quantaplot 1.2.3"]);
    expect(info.dict).toContain("/CreationDate (D:20261226090807Z)");
    // the y axis goes down, as in the drawing
    expect(p.content.split("\n").slice(0, 4)).toEqual([expect.stringMatching(/^0\.99\d+ 0 0 -0\.99\d+ 0 170\.0787\d* cm$|^1(\.0+\d+)? 0 0 -[\d.]+ 0 170\.07\d+ cm$/), "1 1 1 rg", "0 0 235.28 170.08 re", "f"]);
    await expect(made(`<svg viewBox="0 0 10 10"></svg>`)).rejects.toThrow("the drawing has no size");
  });

  it("keeps text as text, where it stood", async () => {
    const width = (s: string, size: number, face = FACES.Regular) => [...s].reduce((t, c, i) => t + face.advance(face.glyph(c.codePointAt(0)!)) + (i ? face.kern(face.glyph(s.codePointAt(i - 1)!), face.glyph(c.codePointAt(0)!)) : 0), 0) * (size / face.em);
    const p = await made(`<g font-size="8"><text x="100" y="20" text-anchor="middle">Tauc plot</text><text x="100" y="30" text-anchor="end" font-weight="bold">AV</text><text x="5" y="40">  two   spaces&#10; <tspan font-style="italic">x</tspan>\u200b </text></g><text transform="translate(9 80) rotate(-90)" y="3" font-size="10">e\u0301 &#38; \u03bb</text>`);
    expect(p.texts.map((t) => t.text)).toEqual(["Tauc plot", "AV", "two spaces ", "x", "\u00e9 & \u03bb"]);
    expect(p.texts[0].x).toBeCloseTo(100 - width("Tauc plot", 8) / 2, 2);
    expect(p.texts[1].x).toBeCloseTo(100 - width("AV", 8, FACES.Bold), 2);
    // the A and the V stand closer than they are wide
    expect(p.texts[1].shown).toMatch(/^\[<0001> 7\d(\.\d+)? <0002>\]$/);
    expect(p.texts[3].x).toBeCloseTo(5 + width("two spaces ", 8), 2);
    expect(p.texts.map((t) => t.font.replace(/^[A-Z]{6}\+/, ""))).toEqual(["LiberationSans", "LiberationSans-Bold", "LiberationSans", "LiberationSans-Italic", "LiberationSans"]);
    expect(p.content).toMatch(/q\n0 -1 1 0 9 80 cm\n(.*\n)?BT/);
    // the fonts are inside, and only as much of them as is used
    expect(p.find("/FontFile2").length).toBe(3);
    expect(p.find("/Length1").every((f) => f.data.length < 15_000 && f.data.readUInt32BE(0) === 0x00010000)).toBe(true);
  });

  it("raises and lowers", async () => {
    const p = await made(`<text x="10" y="50" font-size="10">cm<tspan dy="-3.6" font-size="7.2">\u22121</tspan><tspan dy="3.6">\u200b</tspan>, CO<tspan dy="2.2" font-size="7.2">2</tspan></text>`);
    expect(p.texts.map((t) => [t.text, t.size, t.y])).toEqual([["cm", 10, 50], ["\u22121", 7.2, 46.4], [", CO", 10, 50], ["2", 7.2, 52.2]]);
    // signs that Arial lacks are made from ones that it has, and stay what they are for a search
    const q = await made(`<text x="0" y="50" font-size="10">s\u207b\u00b9 a\u22c5b</text>`);
    expect(q.texts.map((t) => [t.text, t.size, t.y])).toEqual([["s", 10, 50], ["\u207b", 6, 47.3], ["\u00b9 a", 10, 50], ["\u22c5b", 10, 50]]);
    expect(q.asked).toEqual([]);
  });

  it("leaves signs that the font lacks to the browser, and can still find them", async () => {
    const p = await made(`<text x="10" y="50" font-size="10" text-anchor="end">\u91cf\u5b50 \u30c9 520 nm, x\u0304</text>`);
    expect(p.asked).toEqual(["\u91cf\u5b50 \u30c9|Regular|0", "x\u0304|Regular|0"]);
    expect(p.texts.map((t) => t.text)).toEqual(["\u91cf\u5b50 \u30c9", " 520 nm, ", "x\u0304"]);
    expect(p.find("/ImageMask true").map((o) => o.data[0])).toEqual([0b10100000, 0b10100000]);
    // the words behind start where the dots end
    expect(p.texts[1].x - p.texts[0].x).toBeCloseTo(20, 2);
    // the order of words from the right is known only to the browser
    expect((await made(`<text x="10" y="50" font-size="10">\u05d3 12 and</text>`)).asked).toEqual(["\u05d3 12 and|Regular|0"]);
    // without anything to draw it still goes on
    expect((await made(`<text x="1" y="5" font-size="10">\u91cf a</text>`, { stencil: () => null })).texts.map((t) => t.text)).toEqual([" a"]);
  });

  it("draws rims round letters, and has the words once", async () => {
    const p = await made(`<text x="10" y="50" font-size="10" stroke="#ffffff" stroke-width="3" stroke-linejoin="round">520</text><text x="10" y="50" font-size="10">520</text><text x="9" y="9" font-size="10" stroke="#000000" stroke-opacity="0.75">a\u91cf</text>`);
    expect(p.content).toContain("/Span << /ActualText () >> BDC\n0.098 0.098 0.098 rg\n1 1 1 RG\n3 w\n1 j\n2 Tr\nBT");
    expect(p.content.match(/BDC/g)!.length).toBe(1);
    // a rim that fades goes on after the letters
    expect(p.content).toMatch(/\/G1000x750 gs\nBT[^]*1 Tr\nBT/);
    // dots have no line of their own, so their rim fades as something filled
    expect(p.content).toMatch(/q\n\/G750x750 gs\n0 0 0 rg\n5 0 0 -7 [\d.]+ 9 cm\n\/W2 Do\nQ$/);
    expect(p.asked).toEqual(["\u91cf|Regular|0", "\u91cf|Regular|0.1"]);
  });

  it("fills and draws lines as an SVG does", async () => {
    const p = await made(`<g fill="none" stroke-linejoin="round"><path d="M0 0L9 9" stroke="#ff0000" stroke-width="1.5" stroke-dasharray="3 2"/><path d="M0 0L9 9" stroke="#ff0000" stroke-width="1.5"/></g><path d="M0 0H9V9Z" fill="#00f" fill-rule="evenodd" stroke="currentColor" color="#00ff00"/><circle cx="5" cy="5" r="2" fill="white" stroke="none"/>`);
    expect(p.content.split("\n").slice(1)).toEqual(["1 0 0 RG", "1.5 w", "1 j", "[3 2] 0 d", "0 0 m", "9 9 l", "S", "[] 0 d", "0 0 m", "9 9 l", "S", "0 0 1 rg", "0 1 0 RG", "1 w", "0 j", "4 M", "0 0 m", "9 0 l", "9 9 l", "h", "B*", "1 1 1 rg", ...ellipseOps(5, 5, 2, 2).split("\n"), "f"]);
    expect(p.page).not.toContain("/Group");
  });

  it("lets things shine through", async () => {
    const p = await made(`<path d="M0 0H9V9Z" fill="#ff0000" fill-opacity="0.35" stroke="#000000"/><path d="M0 0H9V9" fill="#ff0000" stroke="#000000"/><path d="M0 0H9V9Z" fill="#ff0000" stroke="#000000" stroke-opacity="0.55" paint-order="stroke"/>`);
    // the line goes over the half of it that is filled, so the two are drawn one after the other
    expect(p.content.match(/^(\/G.* gs|f|S|B)$/gm)).toEqual(["/G350x1000 gs", "f", "S", "/G1000x1000 gs", "B", "/G1000x550 gs", "S", "f"]);
    expect(p.find("/ExtGState").map((o) => o.dict)).toContain("<< /Type /ExtGState /ca 0.35 /CA 1 >>");
    expect(p.page).toContain("/Group << /Type /Group /S /Transparency /CS /DeviceRGB >>");
  });

  it("cuts off what is outside a window, and only there", async () => {
    const p = await made(`<defs><clipPath id="plot"><rect x="1" y="2" width="30" height="40"/><rect x="50" y="2" width="30" height="40"/></clipPath></defs><g clip-path="url(#plot)" fill="none" stroke="#000000"><path d="M0 0L99 99"/></g><path d="M0 0L99 99" fill="none" stroke="#000000"/>`);
    const lines = p.content.split("\n").slice(1);
    expect(lines.slice(0, 4)).toEqual(["q", "1 2 30 40 re", "50 2 30 40 re", "W n"]);
    // after the window the colour has to be said again
    expect(lines.slice(lines.indexOf("Q")).join(" ")).toMatch(/^Q (0 0 0 RG )?.*0 0 m 99 99 l S$/);
  });

  it("blends colours along a line, and stripes what is striped", async () => {
    const p = await made(`<defs><linearGradient id="v" gradientUnits="userSpaceOnUse" x1="10" x2="110" y1="0" y2="0"><stop offset="0%" stop-color="#000000"/><stop offset="25%" stop-color="#ff0000"/><stop offset="100%" stop-color="#ffffff"/></linearGradient></defs><rect x="10" y="5" width="100" height="4" fill="url(#v)"/>`);
    expect(p.content.split("\n").slice(1)).toEqual(["q", "10 5 100 4 re", "W n", "/S-v sh", "Q"]);
    expect(p.find("/ShadingType 2")[0].dict).toContain("/Coords [10 0 110 0] /Domain [0 1]");
    expect(p.find("/FunctionType 3")[0].dict).toContain("/Bounds [0.25] /Encode [0 1 0 1]");
    const q = await made(`<defs><pattern id="s" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(45)"><rect width="4" height="4" fill="#ffffff"/><path d="M0 0V4" stroke="#0000ff" stroke-width="3.6"/></pattern></defs><path d="M10 10H30V50H10Z" fill="url(#s)" stroke="#0000ff"/>`);
    const bars = [...q.content.matchAll(/^([-\d.]+) ([-\d.]+) 1\.8 ([-\d.]+) re$/gm)].map((m) => m.slice(1).map(Number));
    // turned by 45 degrees, the box is 60 / √2 across, and every bar goes all the way
    expect(bars.length).toBeGreaterThanOrEqual(Math.floor(60 / Math.SQRT2 / 4));
    expect(bars.every(([x, y, h]) => Math.abs(x / 4 - Math.round(x / 4)) < 1e-9 && h > 59 / Math.SQRT2 && y <= -14)).toBe(true);
    expect(q.content.trim().endsWith("S")).toBe(true);
    await expect(made(`<defs><pattern id="s" patternUnits="userSpaceOnUse" width="4" height="4"><circle cx="1" cy="1" r="1"/></pattern></defs><rect width="9" height="9" fill="url(#s)"/>`)).rejects.toThrow("a PDF can't hold this pattern");
  });

  it("keeps every dot of a picture, and leaves out colours that aren't there", async () => {
    const [width, height] = [23, 11];
    const pixels = (at: (i: number) => number[]): Pixels => ({ width, height, rgba: Uint8ClampedArray.from({ length: 4 * width * height }, (_, i) => at(i >> 2)[i % 4]) });
    const undo = (data: Buffer, n: number) => {
      const long = width * n;
      const out: number[] = [];
      for (let y = 0; y < height; y++) for (let i = 0; i < long; i++) out.push((data[y * (long + 1) + 1 + i] + (data[y * (long + 1)] === 1 ? (i < n ? 0 : out[y * long + i - n]) : y ? out[(y - 1) * long + i] : 0)) & 255);
      return out;
    };
    const image = `<image x="10" y="20" width="46" height="22" preserveAspectRatio="none" href="data:image/png;base64,AA=="/>`;
    const grey = await made(image + image, { picture: async () => pixels((i) => [(i * 7) % 256, (i * 7) % 256, (i * 7) % 256, 255]) });
    expect(grey.find("/Subtype /Image").length).toBe(1);
    expect(grey.find("/Subtype /Image")[0].dict).toMatch(/\/Width 23 \/Height 11 .*\/DeviceGray .*\/Colors 1 /);
    expect(undo(grey.find("/Subtype /Image")[0].data, 1)).toEqual(Array.from({ length: width * height }, (_, i) => (i * 7) % 256));
    expect(grey.content).toContain("46 0 0 -22 10 42 cm\n/Im1 Do");
    const look = (i: number) => [i % 256, (i * i) % 256, 255 - (i % 256), i % 3 ? 255 : 90];
    const colours = await made(image, { picture: async () => pixels(look) });
    const [veil, dots] = [colours.find("/DeviceGray")[0], colours.find("/DeviceRGB /Interpolate")[0]];
    expect(undo(dots.data, 3)).toEqual(Array.from({ length: width * height }, (_, i) => look(i).slice(0, 3)).flat());
    expect(undo(veil.data, 1)).toEqual(Array.from({ length: width * height }, (_, i) => look(i)[3]));
    expect(dots.dict).toContain("/SMask");
  });

  it("says what it can't hold, instead of leaving it out", async () => {
    await expect(made(`<foreignObject width="5" height="5"/>`)).rejects.toThrow("a PDF can't hold <foreignObject>");
    await expect(made(`<rect width="5" height="5" fill="salmon"/>`)).rejects.toThrow(`a PDF can't hold the colour "salmon"`);
    await expect(made(`<g transform="skewX(5)"/>`)).rejects.toThrow(`a PDF can't hold "skewX" here`);
  });

  it("holds a real figure and a real equation", async () => {
    const x = Float64Array.from({ length: 200 }, (_, i) => 400 + i);
    const { svg } = renderFigure([{ x, y: x.map((v) => Math.exp(-(((v - 500) / 20) ** 2))), color: "#1f77b4", label: "CuInS_{2} & more" }, { x, y: x.map((v) => v / 1000), color: "#ff7f0e", label: "Other" }] as unknown as Parameters<typeof renderFigure>[0], { widthCm: 8.3, heightCm: 6.2, fontPt: 8, linePt: 1.25, xLabel: "Wavelength (nm)", yLabel: "\u03b5 (M^{-1} cm^{-1})", frame: "box", legend: "tr", background: true, letter: "a" } as unknown as Parameters<typeof renderFigure>[1]);
    const p = await made(svg);
    const words = p.texts.map((t) => t.text).join("|");
    for (const w of ["Wavelength (nm)", "CuInS", " & more", "500", "\u22121", "a"]) expect(words).toContain(w);
    const e = await made(picture(drawEquation(readEquation("2 H2 + O2 -> 2 H2O", () => undefined), { letterPt: 10 }, () => undefined), "Water", false).svg);
    expect(e.texts.map((t) => t.text).join("")).toBe("2H2+O22H2O");
  });

  it("can be opened again if it is an equation or a structure", async () => {
    const pieces: Pieces = { pieces: [{ kind: "equation", text: "{1} ->[\u0394] CO2 >>\nendstream", numbered: true }], letterPt: 9, most: 8.3 };
    const p = await made(`<text x="1" y="9">CO</text>`, {}, JSON.stringify(pieces));
    expect(JSON.parse(carriedIn(p.bytes)!)).toEqual(pieces);
    expect(p.page).toContain("/PieceInfo << /Quantaplot <<");
    expect(await openFile(p.bytes, "scheme.pdf")).toEqual({ pieces });
    const plain = await made(`<text x="1" y="9">CO</text>`);
    expect(carriedIn(plain.bytes)).toBeNull();
    await expect(openFile(plain.bytes, "figure.pdf")).rejects.toThrow("Only PDFs of equations and structures that were saved here can be opened again.");
  });
});
