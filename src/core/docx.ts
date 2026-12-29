import { plain, upright } from "./ink";
import { crc32 } from "./png";
import type { Source } from "./sources";
import { checks, kept, NUMBER, sheetOf, type Table } from "./tables";

/** A stretch of text with one format. */
export interface Run {
  text: string;
  script?: "sub" | "super";
  /** Symbols of quantities are slanted, such as the J of coupling constants. */
  italic?: boolean;
  /** A gap for the author to fill in, highlighted. */
  gap?: boolean;
  /** The bookmark of the table that this names, by which Word keeps its number right. */
  to?: string;
}

/** A figure with its text, ready for a word processor. */
export interface Page {
  png: Uint8Array;
  widthCm: number;
  heightCm: number;
  /** What the figure shows, for people who can't see it. */
  alt: string;
  caption: Run[];
  /** The tables stand under the text that speaks of them, as Table 1, Table 2 and so on. */
  sections: { heading: string; paragraphs: Run[][]; tables?: Table[] }[];
  sources: Source[];
}

/** What stands in square brackets in names, such as [Ru(bpy)3]Cl2 or benzo[a]pyrene. */
export const bracketed = (names: string): Set<string> => new Set(plain(names).match(/\[[^[\]]+\]/g));
/** A direction in a crystal, such as [110], with bars over what is negative. */
const DIRECTION = /^\[[\d\u0305 ]+\]$/;

/** The text in one mark: `_{}`, `^{}` or `~{}`, or `^~{}` for a raised symbol. */
const styled = (mark: string, text: string): Run => ({ text, ...(mark[0] !== "~" && { script: mark[0] === "_" ? "sub" : "super" }), ...(mark.includes("~") && { italic: true }) });

/** Split text at `_{}`, `^{}`, `~{}` and `[gaps]`. What is known to be part of a name is no gap, and neither is a direction. */
export function runs(text: string, named?: Set<string>): Run[] {
  const out: Run[] = [];
  let last = 0;
  for (const m of text.matchAll(/([_^~]~?)\{([^{}]*)\}|\[[^[\]]+\]|\bJ(?= = )/g)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    if (m[1]) out.push(styled(m[1], m[2]));
    else if (m[0] === "J") out.push({ text: "J", italic: true });
    else if (DIRECTION.test(m[0])) out.push({ text: m[0] });
    else if (named?.has(plain(m[0]))) out.push({ text: "[" }, ...runs(m[0].slice(1, -1)), { text: "]" });
    else out.push({ text: m[0], gap: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** Text in which only `_{}`, `^{}` and `~{}` mean something. */
const scripts = (text: string): Run[] => text.split(/([_^~]~?\{[^{}]*\})/).filter(Boolean).map((s) => (/^[_^~]~?\{/.test(s) ? styled(s.slice(0, s.indexOf("{")), s.slice(s.indexOf("{") + 1, -1)) : { text: s }));

/** The name of a table inside Word. It is made of what the table holds, so that tables from two figures don't get mixed up in one document. */
const markOf = ({ title, head, rows }: Table): string => `_Ref${crc32(new TextEncoder().encode(JSON.stringify([title, head, rows])))}`;

/** Where the text names a table that stands under it, Word is told which one, and gives it another number when other tables come before it. */
const referring = (text: Run[], tables: Table[] = []): Run[] =>
  text.flatMap((r) => r.text.split(/\b(Table \d+)\b/).filter(Boolean).map((part) => {
    const t = tables[Number(/^Table (\d+)$/.exec(part)?.[1]) - 1];
    return { ...r, text: part, ...(t && { to: markOf(t) }) };
  }));

const inYellow = (t: Table): Run[][] => checks(t).map((d) => scripts(d).map((r) => ({ ...r, gap: true })));

// XML forbids most control characters even when escaped
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Text width of an A4 page with the margins used here. */
const MOST_CM = 17.2;
/** The same with the margins that Word begins with, where a copied figure goes. */
export const USUAL_CM = 15.9;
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

const word = ({ text, script, italic, gap, to }: Run): string => {
  const r = `<w:r>${script || italic || gap ? `<w:rPr>${italic ? "<w:i/>" : ""}${gap ? '<w:highlight w:val="yellow"/>' : ""}${script ? `<w:vertAlign w:val="${script}script"/>` : ""}</w:rPr>` : ""}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
  return to ? `<w:fldSimple w:instr=" REF ${to} \\h ">${r}</w:fldSimple>` : r;
};
const para = (inside: string, style?: string, more = "") => `<w:p>${style || more ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${more}</w:pPr>` : ""}${inside}</w:p>`;

/** A picture in the text. The first one is called rId2, after the styles, and its drawing sId2. */
function inline(p: Pick<Page, "widthCm" | "heightCm" | "alt">, nth: number, name: string, drawn = false): string {
  const { width, height } = onPage(p);
  const size = `cx="${Math.round(width * EMU_PER_CM)}" cy="${Math.round(height * EMU_PER_CM)}"`;
  const alt = `id="${nth + 1}" name="${name}" descr="${esc(p.alt)}"`;
  return (
    `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ${size}/><wp:docPr ${alt}/>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr ${alt}/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="rId${nth + 2}"${drawn ? `><a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="sId${nth + 2}"/></a:ext></a:extLst></a:blip>` : "/>"}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  );
}

/** What the text on a page has room for, in twentieths of a point. */
const ROOM = Math.floor((MOST_CM / 2.54) * 1440);

/** How wide the columns have to be for their longest cells, in letters of this size. */
const widthsAt = ({ head, rows, foot = [] }: Table, pt: number): number[] => head.map((h, i) => 260 + 11 * pt * [...rows, ...foot].reduce((most, r) => Math.max(most, plain(upright(r[i] ?? "")).length), plain(upright(h)).length));

/** Where they need more than there is, the widest give way first, as their text can go on in the next line. */
function fitted(need: number[]): number[] {
  let [left, many] = [ROOM, need.length];
  for (const w of [...need].sort((a, b) => a - b)) {
    if (w * many > left) return need.map((v) => Math.min(v, Math.floor(left / many)));
    left -= w;
    many--;
  }
  return need;
}

/** A table as journals set it, with lines above, below and under its head, which stands on each page again. The order of the parts is the one that Word asks for. */
function tableOf(t: Table, i: number): string {
  const small = widthsAt(t, 10).reduce((a, b) => a + b, 0) > ROOM;
  const widths = fitted(widthsAt(t, small ? 8 : 10));
  const line = (side: "top" | "bottom", size: number) => `<w:${side} w:val="single" w:sz="${size}" w:space="0" w:color="auto"/>`;
  const row = (cells: string[], top = false, under = false) =>
    `<w:tr><w:trPr><w:cantSplit/>${top ? "<w:tblHeader/>" : ""}</w:trPr>${widths.map((w, c) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${top || under ? `<w:tcBorders>${line(top ? "bottom" : "top", 4)}</w:tcBorders>` : ""}${top ? '<w:vAlign w:val="bottom"/>' : ""}</w:tcPr>${para(scripts(cells[c] ?? "").map(word).join(""), small ? "TableTextSmall" : "TableText", top ? "<w:keepNext/>" : "")}</w:tc>`).join("")}</w:tr>`;
  const number = `<w:bookmarkStart w:id="${i + 1}" w:name="${markOf(t)}"/>${word({ text: "Table " })}${field("SEQ Table \\* ARABIC", String(i + 1))}<w:bookmarkEnd w:id="${i + 1}"/>`;
  return (
    para(number + [{ text: ". " }, ...scripts(t.title ?? "")].map(word).join(""), "Caption", '<w:keepNext/><w:spacing w:before="240" w:after="80"/>') +
    `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${line("top", 8)}${line("bottom", 8)}</w:tblBorders></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${row(t.head, true)}${t.rows.map((r) => row(r)).join("")}${(t.foot ?? []).map((r, k) => row(r, false, !k)).join("")}</w:tbl>` +
    inYellow(t).map((d) => para(d.map(word).join(""), "Caption")).join("")
  );
}

function body(p: Page): string {
  const picture = inline(p, 0, "Figure");
  // a real caption field, so that Word numbers it and can list it in a table of figures
  const number = `<w:r><w:t xml:space="preserve">Figure </w:t></w:r><w:fldSimple w:instr=" SEQ Figure \\* ARABIC "><w:r><w:t>1</w:t></w:r></w:fldSimple>${word({ text: ". " })}`;
  return [
    para(picture, undefined, '<w:keepNext/><w:jc w:val="center"/>'),
    para(number + p.caption.map(word).join(""), "Caption"),
    ...p.sections.flatMap((s) => [para(word({ text: s.heading }), "Heading2"), ...s.paragraphs.map((r) => para(referring(r, s.tables).map(word).join(""))), ...(s.tables ?? []).map(tableOf)]),
    ...(p.sources.length ? [para(word({ text: "References" }), "Heading2"), ...p.sources.map((s, i) => para(word({ text: `${i + 1}. ${s.text}. ${s.url}` }), "Reference"))] : []),
  ].join("").replace(/<\/w:tbl>$/, "</w:tbl><w:p/>"); // a table can't be the last thing in a file
}

const STYLES = `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepLines/><w:spacing w:before="80" w:after="240" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="TableText"><w:name w:val="Table Text"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="20" w:after="20" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="TableTextSmall"><w:name w:val="Table Text Small"/><w:basedOn w:val="TableText"/><w:rPr><w:sz w:val="16"/></w:rPr></w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="Reference"><w:name w:val="Reference"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/><w:ind w:left="357" w:hanging="357"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style></w:styles>`;

export const docx = (p: Page, made = new Date()): Uint8Array<ArrayBuffer> => pack(body(p), [{ png: p.png }], made);

/** Something on a page of equations and structures. */
export type Block =
  /** One of Word's own equations, and the same as text for programs that have none. */
  | { omml: string; html: string; numbered: boolean }
  | { png: Uint8Array; /** The same as lines and letters, which newer versions of Word show. */ svg?: string; widthCm: number; heightCm: number; alt: string; numbered?: boolean };

const M = "http://schemas.openxmlformats.org/officeDocument/2006/math";
const field = (instruction: string, shown: string) => `<w:fldSimple w:instr=" ${instruction} "><w:r><w:t>${shown}</w:t></w:r></w:fldSimple>`;

/** A Word file with equations and structures, one under the other. `source` goes with it, to open it again here. */
export function docxOf(blocks: Block[], source: string, made = new Date()): Uint8Array<ArrayBuffer> {
  const pictures: { png: Uint8Array; svg?: string }[] = [];
  let number = 0;
  // the equation in the middle and its number at the right edge, as journals set it
  const tabs = `<w:tabs><w:tab w:val="center" w:pos="${Math.round((MOST_CM / 2 / 2.54) * 1440)}"/><w:tab w:val="right" w:pos="${Math.round((MOST_CM / 2.54) * 1440)}"/></w:tabs>`;
  const tab = "<w:r><w:tab/></w:r>";
  const content = blocks
    .map((b) => {
      const picture = "png" in b;
      const inside = picture ? inline(b, pictures.push(b) - 1, "Structure", !!b.svg) : `<m:oMath>${b.omml}</m:oMath>`;
      if (b.numbered) return para(`${tab}${inside}${tab}${word({ text: "(" })}${field("SEQ Equation \\* ARABIC", String(++number))}${word({ text: ")" })}`, undefined, `${tabs}${picture ? '<w:textAlignment w:val="center"/>' : ""}`);
      return picture ? para(inside, undefined, '<w:jc w:val="center"/>') : para(`<m:oMathPara><m:oMathParaPr><m:jc m:val="center"/></m:oMathParaPr>${inside}</m:oMathPara>`);
    })
    .join("");
  return pack(content, pictures, made, source);
}

/** Without a mode, Word opens the file as one from 2007. Its pictures stay as sharp as they are. */
const SETTINGS = `<w:settings ${W}><w:doNotAutoCompressPictures/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;

/** The day stands in Word under File, Info. In the text it would be another one each time that the text is written. */
const properties = (made: Date) => `<cp:coreProperties xmlns:cp="${PACKAGE}/metadata/core-properties" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dcterms:created xsi:type="dcterms:W3CDTF">${made.toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`;

function pack(content: string, pictures: { png: Uint8Array; svg?: string }[], made: Date, source?: string): Uint8Array<ArrayBuffer> {
  const document =
    `<w:document ${W} xmlns:m="${M}" xmlns:r="${OFFICE}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${content}` +
    `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1077" w:right="1077" w:bottom="1077" w:left="1077" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const relation = (id: number, type: string, target: string, letter = "r") => `<Relationship Id="${letter}Id${id}" Type="${OFFICE}/${type}" Target="${target}"/>`;
  const relations = (inside: string) => `<Relationships xmlns="${PACKAGE}/relationships">${inside}</Relationships>`;
  const name = (i: number, kind = "png") => `media/${pictures.length > 1 ? `picture${i + 1}` : "figure"}.${kind}`;
  const type = "application/vnd.openxmlformats-officedocument.wordprocessingml";
  const text = (s: string) => new TextEncoder().encode(HEAD + s);
  return zip([
    ["[Content_Types].xml", text(`<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="svg" ContentType="image/svg+xml"/><Override PartName="/word/document.xml" ContentType="${type}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${type}.styles+xml"/><Override PartName="/word/settings.xml" ContentType="${type}.settings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`)],
    ["_rels/.rels", text(relations(`${relation(1, "officeDocument", "word/document.xml")}<Relationship Id="rId2" Type="${PACKAGE}/relationships/metadata/core-properties" Target="docProps/core.xml"/>`))],
    ["docProps/core.xml", text(properties(made))],
    ["word/document.xml", text(document)],
    ["word/_rels/document.xml.rels", text(relations(relation(1, "styles", "styles.xml") + relation(1, "settings", "settings.xml", "s") + pictures.map(({ svg }, i) => relation(i + 2, "image", name(i)) + (svg ? relation(i + 2, "image", name(i, "svg"), "s") : "")).join("") + (source ? relation(pictures.length + 2, "customXml", "../customXml/item1.xml") : "")))],
    ["word/styles.xml", text(STYLES)],
    ["word/settings.xml", text(SETTINGS)],
    ...(source ? [["customXml/item1.xml", text(source)] as [string, Uint8Array]] : []),
    ...pictures.flatMap(({ png, svg }, i): [string, Uint8Array][] => [[`word/${name(i)}`, png], ...(svg ? [[`word/${name(i, "svg")}`, text(svg)] as [string, Uint8Array]] : [])]),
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

/** The style of gaps and doubts. Word needs a word of its own for it. */
export const YELLOW = "background:yellow;mso-highlight:yellow";

const counted = (code: string, shown: string) => `<!--[if supportFields]><span style='mso-element:field-begin'></span> ${code} <span style='mso-element:field-separator'></span><![endif]-->${shown}<!--[if supportFields]><span style='mso-element:field-end'></span><![endif]-->`;
const counter = (name: string, n = 1) => counted(`SEQ ${name} \\* ARABIC`, String(n));

const html = ({ text, script, italic, gap, to }: Run) => {
  const t = italic ? `<i>${esc(text)}</i>` : esc(text);
  const s = script ? (script === "sub" ? `<sub>${t}</sub>` : `<sup>${t}</sup>`) : t;
  return gap ? `<span style="${YELLOW}">${s}</span>` : to ? counted(`REF ${to} \\h`, s) : s;
};

/** What tells Excel that a cell holds text, or it makes formulas and dates of names such as =1+1 and 2-1. Word doesn't mind it. */
const AS_TEXT = "mso-number-format:'\\@';";

/** The same table for pasting into Word. */
function tableHtml(t: Table, i?: number): string {
  const row = (cells: string[], line = "", at = "top") => `<tr style="page-break-inside:avoid">${t.head.map((_, c) => `<td valign="${at}" style="${line}${NUMBER.test(cells[c] ?? "") ? "" : AS_TEXT}padding:0cm 5.4pt 0cm 5.4pt"><p class="MsoNormal" style="margin:1.0pt 0cm 1.0pt 0cm;line-height:normal;font-size:10.0pt">${scripts(cells[c] ?? "").map(html).join("")}</p></td>`).join("")}</tr>`;
  return [
    ...(i === undefined ? [] : [`<p class="MsoCaption" style="page-break-after:avoid"><a name="${markOf(t)}">Table ${counter("Table", i + 1)}</a>. ${scripts(t.title ?? "").map(html).join("")}</p>`]),
    `<table class="MsoNormalTable" border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border-top:solid windowtext 1.0pt;border-bottom:solid windowtext 1.0pt"><thead>${row(t.head, "border-top:solid windowtext 1.0pt;border-bottom:solid windowtext .5pt;", "bottom")}</thead><tbody>${t.rows.map((r) => row(r)).join("")}${(t.foot ?? []).map((r, k) => row(r, k ? "" : "border-top:solid windowtext .5pt;")).join("")}</tbody></table>`,
    ...inYellow(t).map((d) => `<p class="MsoNormal">${d.map(html).join("")}</p>`),
  ].join("\n");
}

/**
 * The same for a spreadsheet. Excel shows each number with the figures that it is given here, and takes no name for a formula or a date.
 * Where the browser takes these formats out, such names have a space in front, as they do in a file.
 */
function sheetHtml(t: Table, cleaned: boolean): string {
  const cell = (s: string) => {
    const [, v, places, power, percent] = NUMBER.exec(s) ?? [];
    if (v === undefined) return s ? `<td style="${AS_TEXT}white-space:nowrap">${cleaned ? esc(kept(s)).replace(/^ /, "&nbsp;") : esc(s)}</td>` : "<td></td>";
    const format = `0${places ? `.${"0".repeat(places.length - 1)}` : ""}${power ? "E+00" : ""}${percent ?? ""}`;
    return `<td x:num="${String(Number(v) / (percent ? 100 : 1)).toUpperCase()}" style="${format === "0" ? "" : `mso-number-format:'${format}';`}white-space:nowrap">${s}</td>`;
  };
  return `<table>${sheetOf(t).map((r) => `<tr>${r.map(cell).join("")}</tr>`).join("")}</table>`;
}

/** A table for the clipboard. Word takes the one that looks like it does on paper, and Excel and all other programs the one to count with. `cleaned` is for Safari, from which all get the second one. */
export const copiedTable = (t: Table, cleaned = false): string => page("", `<!--[if supportFields]>${tableHtml(t)}<![endif]--><![if !supportFields]>${sheetHtml(t, cleaned)}<![endif]>`);

const page = (style: string, content: string) => `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns:m="http://schemas.microsoft.com/office/2004/12/omml"><head><meta charset="utf-8">${style}</head><body>${content}</body></html>`;
const pt = (cm: number) => Math.round(((cm * 72) / 2.54) * 100) / 100;
/** Word reads the size in points from the style, and other programs the size in pixels. */
function image(p: Pick<Page, "widthCm" | "heightCm" | "alt">, base64: string): string {
  const { width, height } = onPage(p);
  const px = (cm: number) => Math.round((cm * 96) / 2.54);
  return `<img src="data:image/png;base64,${base64}" width="${px(width)}" height="${px(height)}" style="width:${pt(width)}pt;height:${pt(height)}pt" alt="${esc(p.alt)}">`;
}

/** HTML that Word turns into equations of its own, or pictures. `code` gives a picture as base64. */
export function htmlOf(blocks: Block[], code: (png: Uint8Array) => string): string {
  const cell = (width: number, align: string, inside: string) => `<td width="${width}%" valign="middle" style="width:${width}.0%;padding:0"><p class="MsoNormal" align="${align}" style="text-align:${align}">${inside}</p></td>`;
  return page(
    "",
    blocks
      .map((b) => {
        const inside =
          "png" in b
            ? image(b, code(b.png))
            : `<!--[if gte msEquation 12]><m:oMathPara><m:oMath>${b.omml}</m:oMath></m:oMathPara><![endif]--><![if !msEquation]>${b.html}<![endif]>`;
        if (!b.numbered) return `<p class="MsoNormal" align="center" style="text-align:center">${inside}</p>`;
        // a table without lines is as wide as the text, whatever the page it is pasted on
        return `<table border="0" cellspacing="0" cellpadding="0" width="100%" style="width:100.0%;border-collapse:collapse"><tr>${cell(8, "left", "&nbsp;")}${cell(84, "center", inside)}${cell(8, "right", `(${counter("Equation")})`)}</tr></table>`;
      })
      .join("\n"),
  );
}

/** Which parts to copy. */
export type Part = "figure" | "results" | "methods";

/** HTML that Word turns into a picture, a numbered caption and styled text. */
export function wordHtml(p: Page, base64: string): string {
  const out: string[] = [];
  if (p.widthCm) {
    out.push(
      `<p class="MsoNormal" align="center" style="text-align:center;page-break-after:avoid">${image(p, base64)}</p>`,
      `<p class="MsoCaption">Figure ${counter("Figure")}. ${p.caption.map(html).join("")}</p>`,
    );
  }
  for (const s of p.sections) out.push(`<h2>${esc(s.heading)}</h2>`, ...s.paragraphs.map((r) => `<p class="MsoNormal">${referring(r, s.tables).map(html).join("")}</p>`), ...(s.tables ?? []).map(tableHtml));
  if (p.sources.length) out.push("<h2>References</h2>", ...p.sources.map((s, i) => `<p class="MsoNormal">${i + 1}. ${esc(s.text)}. <a href="${esc(s.url)}">${esc(s.url)}</a></p>`));
  // without this, Word sets a caption in Times. A caption style that the document has already comes first.
  const theme = ["ascii", "hansi", "fareast"].map((k) => `mso-${k}-theme-font:minor-latin;`).join("");
  const style = `<style><!-- p.MsoCaption {mso-style-priority:35;mso-style-qformat:yes;mso-style-next:Normal;margin:0cm 0cm 10pt 0cm;font-size:10.0pt;font-family:"Calibri",sans-serif;${theme}} --></style>`;
  return page(style, out.join("\n"));
}

export function plainText(p: Page): string {
  const flat = (r: Run[]) => r.map((v, i) => (v.script === "super" && r[i - 1]?.script !== "super" ? `^${v.text}` : v.text)).join("");
  return [
    ...(p.widthCm ? [`Figure 1. ${flat(p.caption)}`] : []),
    ...p.sections.flatMap((s) => [s.heading, ...s.paragraphs.map(flat), ...(s.tables ?? []).map((t, i) => [`Table ${i + 1}. ${flat(scripts(t.title ?? ""))}`, ...[t.head, ...t.rows, ...(t.foot ?? [])].map((r) => r.map((c) => flat(scripts(c))).join("\t")), ...inYellow(t).map(flat)].join("\n"))]),
    ...(p.sources.length ? ["References", ...p.sources.map((s, i) => `${i + 1}. ${s.text}. ${s.url}`)] : []),
  ].join("\n\n");
}
