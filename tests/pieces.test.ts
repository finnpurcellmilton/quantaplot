import { describe, expect, it } from "vitest";
import { docxOf, htmlOf, type Block } from "../src/core/docx";
import { parsePieces, piecesFrom, piecesInPng, piecesInXml, piecesXml, withPieces, withPiecesSvg, type Pieces } from "../src/core/pieces";
import { crc32 } from "../src/core/png";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { openFile } from "../src/readers";
import { decode } from "../src/readers/text";
import { openZip } from "../src/readers/zip";

const PIECES: Pieces = { pieces: [{ kind: "equation", text: "{1} ->[\u0394] CO2 ^ + \"<b>&\"\nH2", numbered: true }, { kind: "structure", name: "1", under: "1a, 85%", molfile: "\n  x\n\n  0  0 V2000\nM  END\n" }], letterPt: 9, most: 8.3 };
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

describe("pictures that can be opened again", () => {
  it("keeps the pieces in a PNG, with sound checksums", async () => {
    const out = withPieces(PNG, PIECES);
    expect(piecesInPng(PNG)).toBeNull();
    expect(piecesInPng(out)).toEqual(PIECES);
    expect(await openFile(out, "a.png").catch((e: Error) => e.message)).not.toEqual(expect.objectContaining({ traces: expect.anything() }));
    const v = new DataView(out.buffer);
    for (let i = 8; i < out.length; ) {
      const size = v.getUint32(i);
      expect(v.getUint32(i + 8 + size)).toBe(crc32(out.subarray(i + 4, i + 8 + size)));
      i += size + 12;
    }
  });

  it("keeps them in an SVG", async () => {
    const svg = withPiecesSvg('<svg xmlns="http://www.w3.org/2000/svg"><title>x</title><path d="M0 0"/></svg>', PIECES);
    expect(await openFile(new TextEncoder().encode(svg), "a.svg")).toEqual({ pieces: PIECES });
    await expect(openFile(new TextEncoder().encode('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"/>'), "a.svg")).rejects.toThrow("saved work");
    expect(piecesInXml('<path id="quantaplot-####"/>')).toBeNull();
    expect(piecesInXml('<path id="quantaplot-abcd"/>')).toBeNull();
    // Word may write characters in another way
    expect(piecesInXml(piecesXml(PIECES).replace(/"(?=[^<]*<\/)/g, "&quot;").replace(/<(\/?)quantaplot/g, "<$1q:quantaplot"))).toEqual(PIECES);
  });

  it("takes nothing on trust", () => {
    for (const bad of [null, 3, [], {}, { pieces: 3 }, { pieces: [] }, { pieces: [{ kind: "other" }, null, 3] }]) expect(piecesFrom(bad)).toBeNull();
    expect(parsePieces("{")).toBeNull();
    expect(piecesFrom({ pieces: [{ kind: "equation", text: 3, numbered: "yes" }, { kind: "structure", molfile: "m", name: 4 }], letterPt: 900, most: "wide" })).toEqual({ pieces: [{ kind: "equation", text: "", numbered: false }, { kind: "structure", name: "", under: "", molfile: "m" }], letterPt: 10, most: 17.1 });
  });
});

describe("Word files with equations and structures", () => {
  const blocks: Block[] = [
    { omml: "<m:r><m:t>A</m:t></m:r>", html: "A", numbered: false },
    { omml: "<m:r><m:t>B</m:t></m:r>", html: "B", numbered: true },
    { png: withPieces(PNG, { ...PIECES, pieces: PIECES.pieces.slice(1) }), widthCm: 30, heightCm: 3, alt: "a & b", numbered: true },
    { png: PNG, svg: "<svg/>", widthCm: 3, heightCm: 3, alt: "c", numbered: false },
  ];

  it("holds the equations, numbered pictures and the way back", async () => {
    const file = docxOf(blocks, piecesXml(PIECES));
    const { names, read } = openZip(file);
    const text = decode((await read("word/document.xml"))!);
    expect(text.match(/<m:oMath>/g)).toHaveLength(2);
    expect(text.match(/<m:oMathPara>/g)).toHaveLength(1); // a numbered one stands between tabs
    expect([...text.matchAll(/SEQ Equation[^>]*><w:r><w:t>(\d)/g)].map((m) => m[1])).toEqual(["1", "2"]);
    expect(text.match(/r:embed="(\w+)"/g)).toEqual(['r:embed="rId2"', 'r:embed="rId3"', 'r:embed="sId3"']);
    expect(text).toContain('descr="a &amp; b"');
    // a picture wider than the page is made smaller, and keeps its shape
    const [, cx, cy] = text.match(/<wp:extent cx="(\d+)" cy="(\d+)"/)!.map(Number);
    expect([cx / 360000, cx / cy]).toEqual([expect.closeTo(17.2, 2), expect.closeTo(10, 2)]);
    expect(names).toEqual(expect.arrayContaining(["word/media/picture1.png", "word/media/picture2.png", "word/media/picture2.svg", "customXml/item1.xml"]));
    // every part that something points to is there
    const relations = decode((await read("word/_rels/document.xml.rels"))!);
    for (const [, target] of relations.matchAll(/Target="([^"]+)"/g)) expect(names).toContain(target.startsWith("../") ? target.slice(3) : `word/${target}`);
    for (const [, id] of text.matchAll(/r:embed="(\w+)"/g)) expect(relations).toContain(`Id="${id}"`);
    expect(await openFile(file, "equations.docx")).toEqual({ pieces: PIECES });
    await expect(openFile(docxOf(blocks.slice(0, 1), "<other/>"), "a.docx")).rejects.toThrow("changed in Word");
  });

  it("puts Word's own equations on the clipboard, with text for other programs", () => {
    const html = htmlOf(blocks, () => "QUJD");
    expect(html.match(/<!--\[if gte msEquation 12\]><m:oMathPara><m:oMath><m:r>/g)).toHaveLength(2);
    expect(html).toContain("<![if !msEquation]>A<![endif]>");
    expect(html.match(/ SEQ Equation /g)).toHaveLength(2);
    expect(html).toContain('src="data:image/png;base64,QUJD"');
  });
});

describe("saved work with equations", () => {
  const work: StoredWork = { traces: [], pictures: [], controls: {}, view: { group: "photon", unit: "nm", normalise: "none", normaliseChosen: false }, structures: [], chemistry: { ...PIECES, shown: true } };

  it("comes back as it was, without any spectrum", () => {
    expect(readWork(writeWork(work, "0"))).toMatchObject({ traces: [], chemistry: { ...PIECES, shown: true } });
    expect(readWork(writeWork({ ...work, chemistry: undefined }, "0")).chemistry).toBeUndefined();
  });
});
