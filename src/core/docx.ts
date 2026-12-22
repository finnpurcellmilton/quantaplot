import { crc32 } from "./png";
import type { Source } from "./sources";

/** A stretch of text with one format. */
export interface Run {
  text: string;
  script?: "sub" | "super";
  /** A gap for the author to fill in, highlighted. */
  gap?: boolean;
}

/** A figure with its text, ready for a word processor. */
export interface Page {
  png: Uint8Array;
  widthCm: number;
  heightCm: number;
  /** What the figure shows, for people who can't see it. */
  alt: string;
  caption: Run[];
  sections: { heading: string; paragraphs: Run[][] }[];
  sources: Source[];
}

/** Split text at `_{}`, `^{}` and `[gaps]`. */
export function runs(text: string): Run[] {
  const out: Run[] = [];
  let last = 0;
  for (const m of text.matchAll(/([_^])\{([^{}]*)\}|\[[^[\]]+\]/g)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push(m[1] ? { text: m[2], script: m[1] === "_" ? "sub" : "super" } : { text: m[0], gap: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

// XML forbids most control characters even when escaped
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Text width of an A4 page with the margins used here. */
const MOST_CM = 17.2;
const EMU_PER_CM = 360_000;

/** The size of the figure on the page: as designed, unless it is wider than the text. */
export function onPage(p: Pick<Page, "widthCm" | "heightCm">): { width: number; height: number; shrunk: boolean } {
  const k = Math.min(1, MOST_CM / p.widthCm);
  return { width: p.widthCm * k, height: p.heightCm * k, shrunk: k < 1 };
}

/* ---------- a Word file ---------- */

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";

const word = ({ text, script, gap }: Run) =>
  `<w:r>${script || gap ? `<w:rPr>${gap ? '<w:highlight w:val="yellow"/>' : ""}${script ? `<w:vertAlign w:val="${script}script"/>` : ""}</w:rPr>` : ""}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
const para = (inside: string, style?: string, more = "") => `<w:p>${style || more ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${more}</w:pPr>` : ""}${inside}</w:p>`;

function body(p: Page): string {
  const { width, height } = onPage(p);
  const size = `cx="${Math.round(width * EMU_PER_CM)}" cy="${Math.round(height * EMU_PER_CM)}"`;
  const alt = `id="1" name="Figure" descr="${esc(p.alt)}"`;
  const picture =
    `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ${size}/><wp:docPr ${alt}/>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr ${alt}/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  // a real caption field, so that Word numbers it and can list it in a table of figures
  const number = `<w:r><w:t xml:space="preserve">Figure </w:t></w:r><w:fldSimple w:instr=" SEQ Figure \\* ARABIC "><w:r><w:t>1</w:t></w:r></w:fldSimple>${word({ text: ". " })}`;
  return [
    para(picture, undefined, '<w:keepNext/><w:jc w:val="center"/>'),
    para(number + p.caption.map(word).join(""), "Caption"),
    ...p.sections.flatMap((s) => [para(word({ text: s.heading }), "Heading2"), ...s.paragraphs.map((r) => para(r.map(word).join("")))]),
    ...(p.sources.length ? [para(word({ text: "References" }), "Heading2"), ...p.sources.map((s, i) => para(word({ text: `${i + 1}. ${s.text}. ${s.url}` }), "Reference"))] : []),
  ].join("");
}

const STYLES = `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepLines/><w:spacing w:before="80" w:after="240" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="Reference"><w:name w:val="Reference"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/><w:ind w:left="357" w:hanging="357"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style></w:styles>`;

export function docx(p: Page): Uint8Array<ArrayBuffer> {
  const document =
    `<w:document ${W} xmlns:r="${OFFICE}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body(p)}` +
    `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1077" w:right="1077" w:bottom="1077" w:left="1077" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const relation = (id: number, type: string, target: string) => `<Relationship Id="rId${id}" Type="${OFFICE}/${type}" Target="${target}"/>`;
  const relations = (inside: string) => `<Relationships xmlns="${PACKAGE}/relationships">${inside}</Relationships>`;
  const type = "application/vnd.openxmlformats-officedocument.wordprocessingml";
  const text = (s: string) => new TextEncoder().encode(HEAD + s);
  return zip([
    ["[Content_Types].xml", text(`<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="${type}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${type}.styles+xml"/></Types>`)],
    ["_rels/.rels", text(relations(relation(1, "officeDocument", "word/document.xml")))],
    ["word/document.xml", text(document)],
    ["word/_rels/document.xml.rels", text(relations(relation(1, "styles", "styles.xml") + relation(2, "image", "media/figure.png")))],
    ["word/styles.xml", text(STYLES)],
    ["word/media/figure.png", p.png],
  ]);
}

/** A zip archive without compression. The picture is most of the file, and PNG is compressed already. */
function zip(files: [name: string, data: Uint8Array][]): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let at = 0;
  const header = (signature: number, size: number, fill: (v: DataView) => void) => {
    const v = new DataView(new ArrayBuffer(size));
    v.setUint32(0, signature, true);
    fill(v);
    return new Uint8Array(v.buffer);
  };
  for (const [name, data] of files) {
    const path = new TextEncoder().encode(name);
    /** The fields that both headers share, from "version needed" to "length of the extra field". */
    const common = (v: DataView, o: number) => {
      v.setUint16(o, 20, true);
      v.setUint16(o + 8, 0x21, true); // 1 January 1980: no date is better than a wrong one
      v.setUint32(o + 10, crc32(data), true);
      v.setUint32(o + 14, data.length, true);
      v.setUint32(o + 18, data.length, true);
      v.setUint16(o + 22, path.length, true);
    };
    const start = at;
    const local = header(0x04034b50, 30, (v) => common(v, 4));
    directory.push(
      header(0x02014b50, 46, (v) => {
        v.setUint16(4, 20, true);
        common(v, 6);
        v.setUint32(42, start, true);
      }),
      path,
    );
    parts.push(local, path, data);
    at += local.length + path.length + data.length;
  }
  const size = directory.reduce((n, p) => n + p.length, 0);
  const end = header(0x06054b50, 22, (v) => {
    v.setUint16(8, files.length, true);
    v.setUint16(10, files.length, true);
    v.setUint32(12, size, true);
    v.setUint32(16, at, true);
  });
  const all = [...parts, ...directory, end];
  const out = new Uint8Array(at + size + end.length);
  let o = 0;
  for (const p of all) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/* ---------- the clipboard ---------- */

const html = ({ text, script, gap }: Run) => {
  const s = esc(text);
  return script ? `<${script === "sub" ? "sub" : "sup"}>${s}</${script === "sub" ? "sub" : "sup"}>` : gap ? `<span style="background:yellow;mso-highlight:yellow">${s}</span>` : s;
};

/** Which parts to copy. */
export type Part = "figure" | "results" | "methods";

/** HTML that Word turns into a picture, a numbered caption and styled text. */
export function wordHtml(p: Page, base64: string): string {
  const { width, height } = onPage(p);
  const pt = (cm: number) => Math.round(((cm * 72) / 2.54) * 100) / 100;
  // Word reads the size in points from the style, and other programs the size in pixels
  const px = (cm: number) => Math.round((cm * 96) / 2.54);
  const number = `<!--[if supportFields]><span style='mso-element:field-begin'></span> SEQ Figure \\* ARABIC <span style='mso-element:field-separator'></span><![endif]-->1<!--[if supportFields]><span style='mso-element:field-end'></span><![endif]-->`;
  const out: string[] = [];
  if (p.widthCm) {
    out.push(
      `<p class="MsoNormal" align="center" style="text-align:center;page-break-after:avoid"><img src="data:image/png;base64,${base64}" width="${px(width)}" height="${px(height)}" style="width:${pt(width)}pt;height:${pt(height)}pt" alt="${esc(p.alt)}"></p>`,
      `<p class="MsoCaption">Figure ${number}. ${p.caption.map(html).join("")}</p>`,
    );
  }
  for (const s of p.sections) out.push(`<h2>${esc(s.heading)}</h2>`, ...s.paragraphs.map((r) => `<p class="MsoNormal">${r.map(html).join("")}</p>`));
  if (p.sources.length) out.push("<h2>References</h2>", ...p.sources.map((s, i) => `<p class="MsoNormal">${i + 1}. ${esc(s.text)}. <a href="${esc(s.url)}">${esc(s.url)}</a></p>`));
  // without this, Word sets a caption in Times. A caption style that the document has already comes first.
  const theme = ["ascii", "hansi", "fareast"].map((k) => `mso-${k}-theme-font:minor-latin;`).join("");
  const style = `<style><!-- p.MsoCaption {mso-style-priority:35;mso-style-qformat:yes;mso-style-next:Normal;margin:0cm 0cm 10pt 0cm;font-size:10.0pt;font-family:"Calibri",sans-serif;${theme}} --></style>`;
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8">${style}</head><body>${out.join("\n")}</body></html>`;
}

export function plainText(p: Page): string {
  const flat = (r: Run[]) => r.map((v) => (v.script === "super" ? `^${v.text}` : v.text)).join("");
  return [
    ...(p.widthCm ? [`Figure 1. ${flat(p.caption)}`] : []),
    ...p.sections.flatMap((s) => [s.heading, ...s.paragraphs.map(flat)]),
    ...(p.sources.length ? ["References", ...p.sources.map((s, i) => `${i + 1}. ${s.text}. ${s.url}`)] : []),
  ].join("\n\n");
}
