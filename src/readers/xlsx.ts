import { ReadError, type Spectrum } from "../core/types";
import { kindOf, positionIn, spectrumOf } from "./columns";
import { numberFrom } from "./numbers";
import { distinct, firstName, pointsIn, type Collection, type Offer, type OfferSet } from "./sets";
import { asShown, shownBy, type Shown } from "./shown";
import { blankNote, cellOf, letters, NO_TABLE, offersIn, type Grid } from "./table";
import { attributes, down, every, parseXml, unescape, type Element } from "./xml";
import { isZip, openZip, type Archive } from "./zip";

/* Excel workbooks since 2007 (ECMA-376): the cells of every sheet, and the charts drawn from them. */

export const isWorkbook = (b: Uint8Array, name: string): boolean => isZip(b) && /\.(xlsx|xlsm|xltx|xltm)$/i.test(name);

type Links = Map<string, { path: string; type: string }>;

/** What a part of the file points to, by the id it uses. */
async function linksOf(zip: Archive, part: string): Promise<Links> {
  const folder = part.replace(/[^/]*$/, "");
  const text = await zip.text(`${folder}_rels/${part.slice(folder.length)}.rels`);
  const out: Links = new Map();
  for (const r of every(text ? parseXml(text) : undefined, "Relationship")) {
    const target = r.attr.Target ?? "";
    const path: string[] = [];
    for (const step of (target.startsWith("/") ? target : folder + target).split("/")) {
      if (step === "..") path.pop();
      else if (step && step !== ".") path.push(step);
    }
    out.set(r.attr.Id, { path: path.join("/"), type: (r.attr.Type ?? "").replace(/^.*\//, "") });
  }
  return out;
}

/** The text of an entry, without the reading aids that Japanese text can have. */
const entryText = (s: string) => Array.from(s.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, "").matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)<\//g), (m) => unescape(m[1])).join("");

const ROW = /<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g;
const CELL = /<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g;
const FORMULA = /<(?:\w+:)?f\b/;
const VALUE = /<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)<\//;

/** How the cells of each style show a number. */
function stylesIn(xml: string): Shown[] {
  const codes = new Map(Array.from(xml.matchAll(/<(?:\w+:)?numFmt\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g), (m): [string, string] => {
    const { numFmtId, formatCode } = attributes(m[1]);
    return [numFmtId, formatCode ?? ""];
  }));
  const list = /<(?:\w+:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:\w+:)?cellXfs>/.exec(xml)?.[1] ?? "";
  return Array.from(list.matchAll(/<(?:\w+:)?xf\b([^>]*)>/g), (m) => {
    const id = attributes(m[1]).numFmtId ?? "0";
    return shownBy(Number(id), codes.get(id));
  });
}

function cells(xml: string, shared: string[], styles: Shown[]): Pick<Grid, "columns" | "blank"> {
  const columns: Grid["columns"] = [];
  let blank = 0;
  let row = -1;
  for (const [, about, inside] of xml.matchAll(ROW)) {
    const named = attributes(about).r;
    row = named ? Number(named) - 1 : row + 1;
    let column = -1;
    for (const [, a, content] of (inside ?? "").matchAll(CELL)) {
      const place = /\br\s*=\s*["']([A-Z]+)\d+/.exec(a)?.[1];
      column = place ? columnOf(place) : column + 1;
      if (!content || column > 16383 || row > 1048575) continue;
      const type = /\bt\s*=\s*["'](\w+)/.exec(a)?.[1] ?? "n";
      const v = VALUE.exec(content)?.[1];
      let value: number | string | undefined;
      if (type === "inlineStr") value = cellOf(entryText(content));
      else if (v === undefined || type === "e") {
        if (v === undefined && FORMULA.test(content)) blank++;
        continue;
      }
      else if (type === "s") value = cellOf(shared[Number(v)] ?? "");
      else if (type === "str" || type === "d") value = cellOf(unescape(v));
      else if (type !== "b") value = asShown(Number(v), styles[Number(/\bs\s*=\s*["'](\d+)/.exec(a)?.[1] ?? -1)]);
      if (value === undefined || value === "" || Number.isNaN(value)) continue;
      while (columns.length <= column) columns.push([]);
      columns[column][row] = value;
    }
  }
  return { columns, ...(blank && { blank }) };
}

const columnOf = (s: string): number => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

interface Workbook {
  grids: Grid[];
  charts: { sheet: string; xml: Element }[];
}

export async function openWorkbook(b: Uint8Array): Promise<Workbook> {
  const zip = openZip(b);
  const root = [...(await linksOf(zip, "")).values()].find((l) => l.type === "officeDocument")?.path ?? "xl/workbook.xml";
  const book = await zip.text(root);
  if (!book) throw new ReadError("This doesn't look like an Excel workbook inside.");
  const links = await linksOf(zip, root);
  const strings = [...links.values()].find((l) => l.type === "sharedStrings")?.path;
  const shared = Array.from(((strings && (await zip.text(strings))) || "").matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g), (m) => entryText(m[1] ?? ""));

  const looks = [...links.values()].find((l) => l.type === "styles")?.path;
  const styles = stylesIn((looks && (await zip.text(looks))) || "");
  const [grids, charts]: [Workbook["grids"], Workbook["charts"]] = [[], []];
  for (const s of every(parseXml(book), "sheet")) {
    const link = links.get(s.attr.id);
    const xml = link && (await zip.text(link.path));
    if (!link || !xml) continue;
    const title = s.attr.name ?? "";
    if (link.type === "worksheet") grids.push({ title, ...cells(xml, shared, styles) });
    for (const drawing of (await linksOf(zip, link.path)).values()) {
      if (drawing.type !== "drawing") continue;
      for (const c of (await linksOf(zip, drawing.path)).values()) {
        const chart = c.type === "chart" && (await zip.text(c.path));
        if (chart) charts.push({ sheet: title, xml: parseXml(chart) });
      }
    }
  }
  return { grids, charts };
}

export async function readWorkbook(b: Uint8Array, source: string): Promise<Collection> {
  const { grids, charts } = await openWorkbook(b);
  const sets: OfferSet[] = charts.flatMap(({ sheet, xml }, i) => chartOffers(xml, grids, sheet, charts.length > 1 ? `Chart ${i + 1}` : "Chart", source));
  const charted = [...sets];
  let drawn: Spectrum[] | undefined;
  sets.push(...offersIn(grids, source, () => (drawn ??= charted.flatMap((s) => s.offers.map((o) => o.read())))));
  const blank = grids.reduce((n, g) => n + (g.blank ?? 0), 0);
  if (!sets.length) throw new ReadError(blank ? `No columns to plot were found in this workbook. ${blankNote(blank).replace("of this sheet ", "")}` : NO_TABLE);
  return { sets };
}

/* ---------- charts ---------- */

interface Values {
  numbers: number[];
  /** Where they stand, if in one column of a sheet of this workbook. */
  place?: { grid: Grid; column: number; row: number };
}

/** The values a series was drawn with. The file keeps a copy of them, for when the sheet is elsewhere. */
function valuesOf(e: Element | undefined, grids: Grid[]): Values | null {
  const ref = down(e, "numRef") ?? down(e, "strRef");
  const kept = down(ref, "numCache") ?? down(ref, "strCache") ?? down(e, "numLit");
  const numbers: number[] = [];
  for (const p of kept?.kids ?? []) if (p.tag === "pt") numbers[Number(p.attr.idx)] = numberFrom(down(p, "v")?.text ?? "", ".");
  for (let i = 0; i < numbers.length; i++) numbers[i] ??= NaN;
  const m = /^(?:'((?:[^']|'')+)'|([^'!()[\],]+))!\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)$/.exec(down(ref, "f")?.text.trim() ?? "");
  const grid = m && grids.find((g) => g.title === (m[1]?.replace(/''/g, "'") ?? m[2]));
  if (!m || !grid || m[3] !== m[5]) return numbers.length ? { numbers } : null;
  const [column, row, end] = [columnOf(m[3]), Number(m[4]) - 1, Number(m[6])];
  if (!numbers.length) for (let r = row; r < Math.min(end, grid.columns[column]?.length ?? 0); r++) numbers.push(numberFrom(String(grid.columns[column][r] ?? ""), "."));
  return numbers.length ? { numbers, place: { grid, column, row } } : null;
}

/** Titles are written in runs, and can also come from a cell. */
const titleOf = (e: Element | undefined): string => {
  const title = down(e, "title", "tx");
  const runs = every(down(title, "rich"), "t").map((t) => t.text).join("");
  return (runs || (down(title, "strRef", "strCache", "pt", "v")?.text ?? "")).replace(/\s+/g, " ").trim();
};

/** What stands over the values in the sheet, nearest first. */
function over(v: Values): string[] {
  if (!v.place) return [];
  const { grid, column, row } = v.place;
  const out: string[] = [];
  for (let r = row - 1; r >= 0 && r >= row - 4; r--) {
    const c = grid.columns[column]?.[r];
    if (typeof c === "string") out.push(c.trim());
  }
  return out;
}

function chartOffers(xml: Element, grids: Grid[], sheet: string, title: string, source: string): OfferSet[] {
  const chart = down(xml, "chartSpace", "chart");
  const area = down(chart, "plotArea");
  if (!area) return [];
  const axes = area.kids.filter((k) => /Ax$/.test(k.tag));
  const axis = (sides: RegExp) => axes.filter((a) => sides.test(down(a, "axPos")?.attr.val ?? "")).map(titleOf).find(Boolean) ?? "";
  const [xTitle, yTitle] = [axis(/^[bt]$/), axis(/^[lr]$/)];
  const offers: Offer[] = [];
  for (const kind of area.kids) {
    if (!/^(scatter|line|area)Chart$/.test(kind.tag)) continue;
    for (const s of kind.kids.filter((k) => k.tag === "ser")) {
      const [x, y] = [valuesOf(down(s, "xVal") ?? down(s, "cat"), grids), valuesOf(down(s, "yVal") ?? down(s, "val"), grids)];
      if (!x || !y) continue;
      const points = pointsIn(x.numbers, y.numbers);
      if (points < 3) continue;
      const said = (down(s, "tx", "strRef", "strCache", "pt", "v") ?? down(s, "tx", "v"))?.text.trim() ?? "";
      const name = firstName([said, ...over(y), ...over(x)]) || said || (y.place ? `${y.place.grid.title} ${letters(y.place.column)}` : title);
      offers.push({
        name,
        detail: y.place ? `${y.place.grid.title} ${letters(y.place.column)}` : `series ${offers.length + 1}`,
        points,
        read: () =>
          spectrumOf({
            x: x.numbers,
            y: y.numbers,
            xHead: positionIn([...over(x), xTitle]),
            yHead: [said, ...over(y), yTitle].find((t) => kindOf(t) !== "other") ?? "",
            xTitle: xTitle || over(x)[0],
            yTitle: yTitle || over(y)[0],
            name,
            source,
          }),
      });
    }
  }
  const named = titleOf(chart);
  return offers.length ? [{ kind: "graph", title: named || `${title} on ${sheet}`, about: yTitle, offers: distinct(offers) }] : [];
}
