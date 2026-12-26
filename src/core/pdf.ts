import { attributes, unescape } from "../readers/xml";
import { through } from "./packing";
import { ellipseOps, num, pathOps } from "./svgpath";
import type { Face } from "./truetype";

/*
 * Writes a drawing as a PDF of one page that has exactly its size (ISO 32000-1, version 1.4 of the format). Lines stay
 * lines and text stays text, with its font inside. It knows the parts of an SVG that the drawings here are made of, and
 * says so if it meets another.
 */

export interface Look {
  bold: boolean;
  italic: boolean;
}

export interface Pixels {
  width: number;
  height: number;
  /** Red, green, blue and opacity of each, from the top left. */
  rgba: ArrayLike<number>;
}

/** Words as dots, for signs that the font hasn't got. Lengths are in sizes of the letters. */
export interface Stencil {
  /** How far the next letter is. */
  advance: number;
  /** Where the dots begin, from the start of the words on their base line. */
  left: number;
  up: number;
  /** The size of all dots together. */
  wide: number;
  high: number;
  columns: number;
  rows: number;
  /** One bit a dot, and each row starts with a new byte. */
  bits: Uint8Array<ArrayBuffer>;
}

/** What only a browser can give. */
export interface PdfHelp {
  face(look: Look): Promise<Face>;
  picture(href: string): Promise<Pixels>;
  /** Words as dots, or only a line around them if `rim` gives its width. */
  stencil(text: string, look: Look, rim: number): Stencil | null;
}

export interface PdfNote {
  /** What made it, with its version. */
  program: string;
  made: Date;
  /** Text that goes along unseen, from which the drawing can be made again. */
  carry?: string;
}

/* ---------- reading the drawing ---------- */

interface Node {
  tag: string;
  attr: Record<string, string>;
  kids: (Node | string)[];
}

function treeOf(svg: string): Node {
  const root: Node = { tag: "", attr: {}, kids: [] };
  const open = [root];
  for (const m of svg.matchAll(/<(\/?)([a-zA-Z][\w:-]*)([^<>]*?)(\/?)>|([^<]+)/g)) {
    const top = open[open.length - 1];
    if (m[5] !== undefined) top.kids.push(unescape(m[5]));
    else if (m[1]) open.pop();
    else {
      const e: Node = { tag: m[2], attr: attributes(m[3]), kids: [] };
      top.kids.push(e);
      if (!m[4]) open.push(e);
    }
  }
  return root;
}

function* inside(n: Node): Generator<Node> {
  yield n;
  for (const k of n.kids) if (typeof k !== "string") yield* inside(k);
}

/** From one set of axes to another: x′ = ax + cy + e, y′ = bx + dy + f. */
type Matrix = [number, number, number, number, number, number];
/** First `m`, then `n`. */
const then = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];

function matrixOf(transform: string): Matrix {
  let all: Matrix = [1, 0, 0, 1, 0, 0];
  for (const [, name, list] of transform.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const v = list.split(/[\s,]+/).filter(Boolean).map(Number);
    const turn = (v[0] * Math.PI) / 180;
    const [x, y] = [v[1] ?? 0, v[2] ?? 0];
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const own: Matrix | null = name === "translate" ? [1, 0, 0, 1, v[0], v[1] ?? 0] : name === "scale" ? [v[0], 0, 0, v[1] ?? v[0], 0, 0] : name === "rotate" ? [c, s, -s, c, x - c * x + s * y, y - s * x - c * y] : name === "matrix" ? (v as Matrix) : null;
    if (!own || own.some((q) => !Number.isFinite(q))) throw new Error(`a PDF can't hold "${name}" here`);
    all = then(own, all);
  }
  return all;
}

type Rgb = [number, number, number];
type Paint = { rgb: Rgb } | { id: string } | null;

interface Style extends Look {
  fill: string;
  stroke: string;
  color: string;
  fillOpacity: number;
  strokeOpacity: number;
  /** Of everything in it. */
  opacity: number;
  width: number;
  cap: number;
  join: number;
  miter: number;
  dash: string;
  evenOdd: boolean;
  strokeFirst: boolean;
  size: number;
  anchor: string;
}

const PLAIN: Style = { fill: "#000000", stroke: "none", color: "#000000", fillOpacity: 1, strokeOpacity: 1, opacity: 1, width: 1, cap: 0, join: 0, miter: 4, dash: "", evenOdd: false, strokeFirst: false, size: 16, anchor: "start", bold: false, italic: false };
const CAPS = ["butt", "round", "square"];
const JOINS = ["miter", "round", "bevel"];

function styled(s: Style, a: Record<string, string>): Style {
  const has = (name: string, value: string) => a[name] === undefined ? undefined : a[name] === value;
  const n = (name: string) => (a[name] === undefined ? undefined : Number.parseFloat(a[name]));
  return {
    fill: a.fill ?? s.fill,
    stroke: a.stroke ?? s.stroke,
    color: a.color ?? s.color,
    fillOpacity: n("fill-opacity") ?? s.fillOpacity,
    strokeOpacity: n("stroke-opacity") ?? s.strokeOpacity,
    opacity: s.opacity * (n("opacity") ?? 1),
    width: n("stroke-width") ?? s.width,
    cap: a["stroke-linecap"] === undefined ? s.cap : Math.max(0, CAPS.indexOf(a["stroke-linecap"])),
    join: a["stroke-linejoin"] === undefined ? s.join : Math.max(0, JOINS.indexOf(a["stroke-linejoin"])),
    miter: n("stroke-miterlimit") ?? s.miter,
    dash: a["stroke-dasharray"] === undefined ? s.dash : a["stroke-dasharray"] === "none" ? "" : a["stroke-dasharray"].replace(/,/g, " "),
    evenOdd: has("fill-rule", "evenodd") ?? s.evenOdd,
    strokeFirst: a["paint-order"] === undefined ? s.strokeFirst : a["paint-order"].startsWith("stroke"),
    size: n("font-size") ?? s.size,
    anchor: a["text-anchor"] ?? s.anchor,
    bold: has("font-weight", "bold") ?? s.bold,
    italic: has("font-style", "italic") ?? s.italic,
  };
}

const COLOURS: Record<string, string> = { white: "#ffffff", black: "#000000" };
function rgbOf(value: string): Rgb {
  const hex = (COLOURS[value] ?? value).replace(/^#(\w)(\w)(\w)$/, "#$1$1$2$2$3$3");
  if (!/^#[\da-f]{6}$/i.test(hex)) throw new Error(`a PDF can't hold the colour "${value}"`);
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;
}
function paintOf(value: string, color: string): Paint {
  if (value === "none" || value === "transparent") return null;
  const id = /^url\(["']?#([^"')]+)["']?\)/.exec(value)?.[1];
  return id !== undefined ? { id } : { rgb: rgbOf(value === "currentColor" ? color : value) };
}

/* ---------- text ---------- */

/** Raised and lowered signs that Arial has no letters for, from ones that it has: which, how large, and how far up. */
const MADE_OF: Record<string, [string, number, number]> = {
  "\u207b": ["\u2212", 0.6, 0.27],
  "\u207a": ["+", 0.6, 0.27],
  "\u2070": ["0", 0.6, 0.26],
  "\u208b": ["\u2212", 0.6, -0.09],
  "\u208a": ["+", 0.6, -0.09],
  "\u2099": ["n", 0.6, -0.085],
  "\u2011": ["-", 1, 0],
  "\u212b": ["\u00c5", 1, 0],
  "\u2126": ["\u03a9", 1, 0],
  "\u22c5": ["\u00b7", 1, 0],
  "\u2217": ["*", 1, -0.2],
  "\u2010": ["-", 1, 0],
};
/** Signs without any width of their own. */
const UNSEEN = /[\u200b-\u200d\u2060\ufeff\u00ad]/g;
/** Accents that make no sign of their own with their letter are left to the browser. */
const LEFT_TO_BROWSER = /\p{M}/u;
/** So is all of a text with words that run from the right, because its order isn't that of its letters. */
const FROM_RIGHT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

interface Bit {
  text: string;
  style: Style;
  /** How far under the line. */
  down: number;
}

/** The words of a text element, with spaces as SVG has them: never two together, and none at the ends. */
function bitsOf(n: Node, s: Style): Bit[] {
  const out: Bit[] = [];
  let down = 0;
  const walk = (e: Node, style: Style) => {
    for (const k of e.kids) {
      if (typeof k === "string") out.push({ text: k.replace(/[\t\n\r]/g, " "), style, down });
      else if (k.tag === "tspan") {
        if (k.attr.x !== undefined || k.attr.y !== undefined || k.attr.dx !== undefined) throw new Error("a PDF can't hold words that are placed like this");
        down += Number(k.attr.dy ?? 0);
        walk(k, styled(style, k.attr));
      } else if (k.tag !== "title") throw new Error(`a PDF can't hold <${k.tag}> in a text`);
    }
  };
  walk(n, s);
  let after = true;
  for (const b of out) {
    b.text = b.text.replace(/ +/g, (_, i: number) => (i === 0 && after ? "" : " "));
    const seen = b.text.replace(UNSEEN, "");
    if (seen) after = seen.endsWith(" ");
    b.text = seen.normalize("NFC");
  }
  const last = out.findLast((b) => b.text);
  if (last) last.text = last.text.replace(/ $/, "");
  return out.filter((b) => b.text);
}

/* ---------- writing ---------- */

const latin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
/** Text for a reader of the file, such as its title. */
const words = (s: string) => `<FEFF${Array.from({ length: s.length }, (_, i) => s.charCodeAt(i).toString(16).padStart(4, "0")).join("")}>`;
const hex4 = (n: number) => n.toString(16).padStart(4, "0");
const list = (v: number[]) => `[${v.map(num).join(" ")}]`;
const exact = (v: number) => String(Math.round(v * 1e6) / 1e6 || 0);

/** One of the fonts: which glyphs are used, and the numbers that they get. */
interface Used {
  face: Face;
  name: string;
  glyphs: { glyph: number; text: string; advance?: number }[];
  number: Map<string, number>;
}

const saidIn = (n: Node): string => n.kids.map((k) => (typeof k === "string" ? k : saidIn(k))).join("");
const same = (a: Node, b: Node | string | undefined) => typeof b === "object" && b.tag === a.tag && ["x", "y", "transform"].every((k) => a.attr[k] === b.attr[k]) && saidIn(a) === saidIn(b);
/** The corners of a shape that is written for a PDF. Handles of curves count too, so it can be a little too large. */
function boundsOf(ops: string): [number, number, number, number] {
  const out: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const line of ops.split("\n")) {
    const v = line.split(" ").slice(0, -1).map(Number);
    if (line.endsWith("re")) [v[2], v[3]] = [v[0] + v[2], v[1] + v[3]];
    for (let i = 0; i < v.length; i += 2) [out[0], out[1], out[2], out[3]] = [Math.min(out[0], v[i]), Math.min(out[1], v[i + 1]), Math.max(out[2], v[i]), Math.max(out[3], v[i + 1])];
  }
  return out;
}

const numberOf = ({ glyphs, number }: Used, g: Used["glyphs"][number]): number => {
  const key = `${g.glyph}|${g.text}|${g.advance ?? ""}`;
  let id = number.get(key);
  if (id === undefined) number.set(key, (id = glyphs.push(g)));
  return id;
};

const isPainted = (n: Node) => !["defs", "title", "desc", "metadata", "clipPath", "pattern", "linearGradient"].includes(n.tag);
const lookKey = (l: Look) => `${l.bold ? "Bold" : ""}${l.italic ? "Italic" : ""}`;

export async function writePdf(svg: string, help: PdfHelp, note: PdfNote): Promise<Uint8Array<ArrayBuffer>> {
  const root = treeOf(svg).kids.find((k): k is Node => typeof k !== "string" && k.tag === "svg");
  const [wide, high] = ["width", "height"].map((side) => (/^[\d.]+cm$/.test(root?.attr[side] ?? "") ? (Number.parseFloat(root!.attr[side]) * 72) / 2.54 : NaN));
  const view = (root?.attr.viewBox ?? "").split(/[\s,]+/).map(Number);
  if (!root || !(wide > 0 && high > 0) || view.length !== 4 || !(view[2] > 0 && view[3] > 0)) throw new Error("the drawing has no size");

  const byId = new Map<string, Node>();
  const looks = new Map<string, Look>();
  const hrefs = new Set<string>();
  const gather = (n: Node, s: Style) => {
    const own = styled(s, n.attr);
    if (n.attr.id !== undefined) byId.set(n.attr.id, n);
    if (n.tag === "text" || n.tag === "tspan") looks.set(lookKey(own), { bold: own.bold, italic: own.italic });
    if (n.tag === "image" && n.attr.href) hrefs.add(n.attr.href);
    for (const k of n.kids) if (typeof k !== "string") gather(k, own);
  };
  gather(root, PLAIN);
  const fonts = new Map<string, Used>();
  const faces = await Promise.all([...looks].map(async ([key, look]) => [key, await help.face(look)] as const));
  faces.forEach(([key, face], i) => fonts.set(key, { face, name: `F${i + 1}`, glyphs: [], number: new Map() }));

  /* the objects of the file, numbered from 1 */
  const objects: Uint8Array[] = [];
  const reserve = (): number => objects.push(new Uint8Array(0));
  const put = (id: number, body: string) => void (objects[id - 1] = latin(body));
  const add = (body: string): number => {
    const id = reserve();
    put(id, body);
    return id;
  };
  async function stream(dict: string, data: Uint8Array<ArrayBuffer>, packed = true, id = reserve()): Promise<number> {
    const bytes = packed ? await through(data, new CompressionStream("deflate")) : data;
    const [head, tail] = [latin(`<< ${dict}${packed ? " /Filter /FlateDecode" : ""} /Length ${bytes.length} >>\nstream\n`), latin("\nendstream")];
    const all = new Uint8Array(head.length + bytes.length + tail.length);
    all.set(head);
    all.set(bytes, head.length);
    all.set(tail, head.length + bytes.length);
    objects[id - 1] = all;
    return id;
  }
  const later: Promise<unknown>[] = [];

  /** Pictures and the like, by the name that the page calls them by. */
  const things = { XObject: new Map<string, number>(), Shading: new Map<string, number>(), ExtGState: new Map<string, number>() };
  const resources = reserve();
  let clear = false;

  const pictures = new Map<string, string>();
  for (const href of hrefs) {
    const name = `Im${pictures.size + 1}`;
    pictures.set(href, name);
    const { dict, data, veil } = rowsOf(await help.picture(href));
    clear ||= veil !== undefined;
    const mask = veil ? ` /SMask ${await stream(veil.dict, veil.data)} 0 R` : "";
    things.XObject.set(name, await stream(`${dict}${mask}`, data));
  }

  const alpha = (fill: number, stroke: number): string => {
    const name = `G${Math.round(fill * 1000)}x${Math.round(stroke * 1000)}`;
    if (fill < 1 || stroke < 1) clear = true;
    if (!things.ExtGState.has(name)) things.ExtGState.set(name, add(`<< /Type /ExtGState /ca ${num(fill)} /CA ${num(stroke)} >>`));
    return name;
  };

  function shading(n: Node): string {
    const name = `S-${n.attr.id}`.replace(/[^\w-]/g, "_");
    if (things.Shading.has(name)) return name;
    if (n.attr.gradientUnits !== "userSpaceOnUse") throw new Error("a PDF can't hold this gradient");
    const stops = n.kids.filter((k): k is Node => typeof k !== "string" && k.tag === "stop").map((k) => ({ at: Number.parseFloat(k.attr.offset) / (k.attr.offset.endsWith("%") ? 100 : 1), rgb: rgbOf(k.attr["stop-color"]) }));
    const steps = stops.slice(1).map((s, i) => add(`<< /FunctionType 2 /Domain [0 1] /C0 ${list(stops[i].rgb)} /C1 ${list(s.rgb)} /N 1 >>`));
    const blend = add(`<< /FunctionType 3 /Domain [${exact(stops[0].at)} ${exact(stops[stops.length - 1].at)}] /Functions [${steps.map((s) => `${s} 0 R`).join(" ")}] /Bounds [${stops.slice(1, -1).map((s) => exact(s.at)).join(" ")}] /Encode [${steps.map(() => "0 1").join(" ")}] >>`);
    const at = ["x1", "y1", "x2", "y2"].map((k) => Number(n.attr[k] ?? 0));
    // the ends of the function are the ends of the colours, which may lie inside the line
    const [from, to] = [stops[0].at, stops[stops.length - 1].at];
    const place = (t: number) => [at[0] + t * (at[2] - at[0]), at[1] + t * (at[3] - at[1])];
    things.Shading.set(name, add(`<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords ${list([...place(from), ...place(to)])} /Domain [${exact(from)} ${exact(to)}] /Function ${blend} 0 R /Extend [true true] >>`));
    return name;
  }

  /**
   * Stripes over a shape. They are drawn as long bars and not as a repeated tile, because some programs show the joins
   * between tiles. The tile is a coloured ground with upright lines through all of its height.
   */
  function striped(n: Node, ops: string): string[] {
    const [w, h] = [Number(n.attr.width), Number(n.attr.height)];
    const turn = matrixOf(n.attr.patternTransform ?? "");
    const back = 1 / (turn[0] * turn[3] - turn[1] * turn[2]);
    const [x0, y0, x1, y1] = boundsOf(ops);
    const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [((x - turn[4]) * turn[3] - (y - turn[5]) * turn[2]) * back, ((y - turn[5]) * turn[0] - (x - turn[4]) * turn[1]) * back]);
    const [left, right, top, bottom] = [Math.min(...corners.map((c) => c[0])), Math.max(...corners.map((c) => c[0])), Math.min(...corners.map((c) => c[1])), Math.max(...corners.map((c) => c[1]))];
    const out = [`${turn.map(exact).join(" ")} cm`];
    for (const k of n.kids) {
      if (typeof k === "string") continue;
      const line = k.tag === "path" ? /^M(-?[\d.]+) 0V([\d.]+)$/.exec(k.attr.d ?? "") : null;
      if (n.attr.patternUnits !== "userSpaceOnUse" || (line ? Number(line[2]) !== h : k.tag !== "rect")) throw new Error("a PDF can't hold this pattern");
      const half = Number(k.attr["stroke-width"] ?? 1) / 2;
      const [from, to] = line ? [Math.max(0, Number(line[1]) - half), Math.min(w, Number(line[1]) + half)] : [0, w];
      const bars = line ? Array.from({ length: Math.ceil(right / w) - Math.floor(left / w) }, (_, i) => [(Math.floor(left / w) + i) * w + from, to - from]) : [[left, right - left]];
      out.push(`${rgbOf(line ? k.attr.stroke : k.attr.fill).map(num).join(" ")} rg`, ...bars.map(([x, wide]) => `${num(x)} ${num(top)} ${num(wide)} ${num(bottom - top)} re`), "f");
    }
    return out;
  }

  const stencils = new Map<string, { name: string; at: Stencil } | null>();
  function dotted(text: string, s: Style, rim: number): { name: string; at: Stencil } | null {
    const key = `${lookKey(s)}|${rim}|${text}`;
    let had = stencils.get(key);
    if (had === undefined) {
      const at = help.stencil(text, s, rim);
      const name = `W${stencils.size + 1}`;
      if (at && at.columns && at.rows) {
        const id = reserve();
        things.XObject.set(name, id);
        later.push(stream(`/Type /XObject /Subtype /Image /ImageMask true /Decode [1 0] /BitsPerComponent 1 /Width ${at.columns} /Height ${at.rows}`, at.bits, true, id));
      }
      stencils.set(key, (had = at && { name, at }));
    }
    return had;
  }

  /** What is drawn, in the language of a page. The y axis goes down, as in the drawing. */
  function content(kids: (Node | string)[], start: Style): string {
    const out: string[] = [];
    // what the reader of the file has been told last, so that nothing is said twice
    let told: Record<string, string> = { w: "1 w", J: "0 J", j: "0 j", M: "10 M", d: "[] 0 d", rg: "0 g", RG: "0 G", gs: "", Tr: "0 Tr" };
    const kept: (typeof told)[] = [];
    const tell = (what: string, s: string) => {
      if (told[what] !== s) out.push((told[what] = s));
    };
    const aside = (work: () => void) => {
      out.push("q");
      kept.push({ ...told });
      work();
      told = kept.pop()!;
      out.push("Q");
    };
    const fading = (fill: number, stroke: number) => {
      if (fill < 1 || stroke < 1 || told.gs) tell("gs", `/${alpha(fill, stroke)} gs`);
    };
    const inked = (rgb: Rgb) => tell("rg", `${rgb.map(num).join(" ")} rg`);
    const drawn = (s: Style, rgb: Rgb) => {
      tell("RG", `${rgb.map(num).join(" ")} RG`);
      tell("w", `${num(s.width)} w`);
      tell("J", `${s.cap} J`);
      tell("j", `${s.join} j`);
      if (s.join === 0) tell("M", `${num(s.miter)} M`);
      tell("d", `[${s.dash}] 0 d`);
    };

    function shape(n: Node, s: Style) {
      const v = (name: string) => Number(n.attr[name] ?? 0);
      const part = (name: string, of: number) => (n.attr[name]?.endsWith("%") ? (Number.parseFloat(n.attr[name]) / 100) * of : v(name));
      const [w, h] = [part("width", view[2]), part("height", view[3])];
      const ops = n.tag === "path" ? pathOps(n.attr.d ?? "") : n.tag === "rect" ? (w > 0 && h > 0 ? `${num(v("x"))} ${num(v("y"))} ${num(w)} ${num(h)} re` : "") : ellipseOps(v("cx"), v("cy"), n.attr.r === undefined ? v("rx") : v("r"), n.attr.r === undefined ? v("ry") : v("r"));
      if (!ops) return;
      const fill = paintOf(s.fill, s.color);
      const line = s.width > 0 ? paintOf(s.stroke, s.color) : null;
      if (line && "id" in line) throw new Error("a PDF can't hold this line");
      const [fo, so] = [s.fillOpacity * s.opacity, s.strokeOpacity * s.opacity];
      const close = s.evenOdd ? "*" : "";
      const fills = () => {
        if (!fill || !fo) return;
        if ("rgb" in fill) {
          fading(fo, so);
          inked(fill.rgb);
          return void out.push(ops, `f${close}`);
        }
        const from = byId.get(fill.id);
        if (!from) return;
        aside(() => {
          fading(fo, so);
          out.push(ops, `W${close} n`, ...(from.tag === "pattern" ? striped(from, ops) : [`/${shading(from)} sh`]));
        });
      };
      const strokes = () => {
        if (!line || !so) return;
        fading(fo, so);
        drawn(s, line.rgb);
        out.push(ops, "S");
      };
      if (fill && line && "rgb" in fill && fo === 1 && so === 1 && !s.strokeFirst) {
        fading(1, 1);
        inked(fill.rgb);
        drawn(s, line.rgb);
        out.push(ops, `B${close}`);
      } else if (s.strokeFirst) (strokes(), fills());
      else (fills(), strokes());
    }

    function text(n: Node, s: Style) {
      interface Piece {
        style: Style;
        /** From the start of the text. */
        x: number;
        /** Its base line under that of the text. */
        y: number;
        size: number;
        /** Glyphs with the corrections between them, or words that go in as dots. */
        glyphs?: string;
        dots?: string;
      }
      const pieces: Piece[] = [];
      let x = 0;
      for (const b of bitsOf(n, s)) {
        const font = fonts.get(lookKey(b.style))!;
        const { face } = font;
        const known = (c: string) => face.glyph(c.codePointAt(0)!) > 0 && !LEFT_TO_BROWSER.test(c) && !FROM_RIGHT.test(c);
        // a letter with its accents stays whole
        const letters = FROM_RIGHT.test(b.text) ? [b.text] : (b.text.match(/\P{M}\p{M}*|\p{M}+/gu) ?? []);
        let before = 0;
        let row: { piece: Piece; codes: string; scale: number } | null = null;
        const finish = () => {
          if (row) row.piece.glyphs = `[${row.codes ? `<${row.codes}>` : ""}]`.replace(/<>/g, "");
          row = null;
        };
        for (let i = 0; i < letters.length; i++) {
          const c = letters[i];
          const made = known(c) || c.length > 1 ? undefined : MADE_OF[c];
          if (known(c) || made) {
            const [from, scale, up] = made ?? [c, 1, 0];
            const size = b.style.size * scale;
            if (!row || made || row.scale !== scale || row.piece.y !== b.down - up * b.style.size) {
              finish();
              const piece: Piece = { style: b.style, x, y: b.down - up * b.style.size, size };
              pieces.push(piece);
              row = { piece, codes: "", scale };
              before = 0;
            }
            const glyph = face.glyph(from.codePointAt(0)!);
            const id = numberOf(font, { glyph, text: c });
            const near = before ? face.kern(before, glyph) : 0;
            row.codes += `${near ? `> ${num((-near * 1000) / face.em)} <` : ""}${hex4(id)}`;
            x += ((near + face.advance(glyph)) / face.em) * size;
            before = glyph;
          } else {
            finish();
            let all = c;
            // words that belong together stay together, with the spaces between them
            for (let k = i + 1, gap = ""; k < letters.length; k++) {
              if (letters[k] === " ") gap += " ";
              else if (known(letters[k]) || MADE_OF[letters[k]]) break;
              else {
                all += gap + letters[k];
                gap = "";
                i = k;
              }
            }
            pieces.push({ style: b.style, x, y: b.down, size: b.style.size, dots: all });
            x += (dotted(all, b.style, 0)?.at.advance ?? 0) * b.style.size;
          }
        }
        finish();
      }
      if (!pieces.length) return;
      const from = Number(n.attr.x ?? 0) - (s.anchor === "middle" ? x / 2 : s.anchor === "end" ? x : 0);
      const y = Number(n.attr.y ?? 0);
      const show = (p: Piece, mode: 0 | 1 | 2) => {
        const [px, py] = [from + p.x, y + p.y];
        if (p.dots !== undefined) {
          for (const rim of mode === 2 ? [0, p.style.width / p.size] : [mode ? p.style.width / p.size : 0]) {
            const d = dotted(p.dots, p.style, rim);
            const paint = paintOf(rim ? p.style.stroke : p.style.fill, p.style.color);
            if (!d || !d.at.columns || !paint || !("rgb" in paint)) continue;
            aside(() => {
              // dots are filled, also those of a rim
              if (rim) fading(p.style.strokeOpacity * p.style.opacity, p.style.strokeOpacity * p.style.opacity);
              inked(paint.rgb);
              const { left, up, wide: w, high: h } = d.at;
              out.push(`${exact(w * p.size)} 0 0 ${exact(-h * p.size)} ${exact(px + left * p.size)} ${exact(py + (h - up) * p.size)} cm`);
              out.push(`/${d.name} Do`);
            });
            if (rim) continue;
            // for a search, a space for each letter, which together are as wide as the words
            const font = fonts.get(lookKey(p.style))!;
            const unseen = [...p.dots];
            const advance = Math.round((d.at.advance * font.face.em) / unseen.length);
            out.push(`BT /${font.name} ${num(p.size)} Tf 1 0 0 -1 ${num(px)} ${num(py)} Tm <${unseen.map((c) => hex4(numberOf(font, { glyph: font.face.glyph(32), text: c, advance }))).join("")}> Tj ET`);
          }
          return;
        }
        tell("Tr", `${mode} Tr`);
        out.push(`BT /${fonts.get(lookKey(p.style))!.name} ${num(p.size)} Tf 1 0 0 -1 ${num(px)} ${num(py)} Tm ${p.glyphs} TJ ET`);
      };
      for (const p of pieces) {
        const st = p.style;
        const fill = paintOf(st.fill, st.color);
        const line = st.width > 0 ? paintOf(st.stroke, st.color) : null;
        if ((fill && "id" in fill) || (line && "id" in line)) throw new Error("a PDF can't hold letters that are filled like this");
        const [fo, so] = [st.fillOpacity * st.opacity, st.strokeOpacity * st.opacity];
        const fills = () => {
          if (!fill || !fo) return;
          fading(fo, so);
          inked(fill.rgb);
          show(p, 0);
        };
        const strokes = () => {
          if (!line || !so) return;
          // letters that are only a rim, or only fade there, aren't there twice for a search
          fading(fo, so);
          drawn(st, line.rgb);
          show(p, 1);
        };
        if (fill && line && fo === 1 && so === 1 && !st.strokeFirst) {
          fading(1, 1);
          inked(fill.rgb);
          drawn(st, line.rgb);
          show(p, 2);
        } else if (st.strokeFirst) (strokes(), fills());
        else (fills(), strokes());
      }
    }

    function walk(list: (Node | string)[], s: Style) {
      for (const [i, n] of list.entries()) {
        if (typeof n === "string" || !isPainted(n)) continue;
        const own = styled(s, n.attr);
        const turn = n.attr.transform ? matrixOf(n.attr.transform) : null;
        const clip = n.attr["clip-path"] ? byId.get(paintId(n.attr["clip-path"])) : undefined;
        const work = () => {
          if (turn) out.push(`${turn.map(exact).join(" ")} cm`);
          if (clip) {
            const boxes = clip.kids.filter((k): k is Node => typeof k !== "string").map((k) => {
              if (k.tag !== "rect") throw new Error("a PDF can't hold this window");
              return `${["x", "y", "width", "height"].map((q) => num(Number(k.attr[q] ?? 0))).join(" ")} re`;
            });
            out.push(...(boxes.length ? boxes : ["0 0 0 0 re"]), "W n");
          }
          if (n.tag === "g" || n.tag === "svg") walk(n.kids, own);
          else if (n.tag === "path" || n.tag === "rect" || n.tag === "circle" || n.tag === "ellipse") shape(n, own);
          else if (n.tag === "text") {
            // a rim is the same words once more, which a search or a screen reader needn't meet
            const rim = own.stroke !== "none" && same(n, list[i + 1]);
            if (rim) out.push("/Span << /ActualText () >> BDC");
            text(n, own);
            if (rim) out.push("EMC");
          }
          else if (n.tag === "image") {
            const name = pictures.get(n.attr.href);
            const [x, y, w, h] = ["x", "y", "width", "height"].map((k) => Number(n.attr[k] ?? 0));
            if (!name || !(w > 0 && h > 0)) return;
            aside(() => {
              fading(own.opacity, own.opacity);
              out.push(`${num(w)} 0 0 ${num(-h)} ${num(x)} ${num(y + h)} cm`, `/${name} Do`);
            });
          } else throw new Error(`a PDF can't hold <${n.tag}>`);
        };
        if (turn || clip) aside(work);
        else work();
      }
    }
    walk(kids, start);
    return out.join("\n");
  }

  const [kx, ky] = [wide / view[2], high / view[3]];
  const base: Matrix = [kx, 0, 0, -ky, -view[0] * kx, high + view[1] * ky];
  const page = `${base.map(exact).join(" ")} cm\n${content(root.kids, styled(PLAIN, root.attr))}`;
  const drawing = await stream("", latin(page));
  await Promise.all(later);

  const fontIds: string[] = [];
  for (const u of fonts.values()) if (u.glyphs.length) fontIds.push(`/${u.name} ${await fontOf(u)} 0 R`);
  const named = Object.entries(things).filter(([, m]) => m.size).map(([kind, m]) => `/${kind} << ${[...m].map(([name, id]) => `/${name} ${id} 0 R`).join(" ")} >>`);
  put(resources, `<< /ProcSet [/PDF /Text /ImageB /ImageC] ${fontIds.length ? `/Font << ${fontIds.join(" ")} >> ` : ""}${named.join(" ")} >>`);

  async function fontOf({ face, glyphs }: Used): Promise<number> {
    const file = face.subset(glyphs);
    const k = 1000 / face.em;
    // six letters in front say that it is only a part of the font
    let tag = "";
    for (let i = 0, h = glyphs.reduce((t, g) => (t * 31 + g.glyph) % 308915776, 7); i < 6; i++, h = Math.floor(h / 26)) tag += String.fromCharCode(65 + (h % 26));
    const name = `${tag}+${face.name}`;
    const data = await stream(`/Length1 ${file.length}`, file);
    const about = add(`<< /Type /FontDescriptor /FontName /${name} /Flags ${face.slant ? 68 : 4} /FontBBox ${list(face.box.map((v) => Math.round(v * k)))} /ItalicAngle ${num(face.slant)} /Ascent ${Math.round(face.ascent * k)} /Descent ${Math.round(face.descent * k)} /CapHeight ${Math.round(face.capHeight * k)} /StemV ${/Bold/.test(face.name) ? 140 : 80} /FontFile2 ${data} 0 R >>`);
    const letters = add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${about} 0 R /DW 1000 /W [1 [${glyphs.map((g) => num((g.advance ?? face.advance(g.glyph)) * k)).join(" ")}]] /CIDToGIDMap /Identity >>`);
    const pairs = glyphs.map((g, i) => `<${hex4(i + 1)}> <${Array.from({ length: g.text.length }, (_, q) => hex4(g.text.charCodeAt(q))).join("")}>`);
    const blocks: string[] = [];
    for (let i = 0; i < pairs.length; i += 100) blocks.push(`${Math.min(100, pairs.length - i)} beginbfchar\n${pairs.slice(i, i + 100).join("\n")}\nendbfchar`);
    const meaning = await stream("", latin(["/CIDInit /ProcSet findresource begin", "12 dict begin", "begincmap", "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def", "/CMapName /Adobe-Identity-UCS def", "/CMapType 2 def", "1 begincodespacerange", "<0000> <ffff>", "endcodespacerange", ...blocks, "endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end"].join("\n")));
    return add(`<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${letters} 0 R] /ToUnicode ${meaning} 0 R >>`);
  }

  const when = `(D:${note.made.toISOString().replace(/\D/g, "").slice(0, 14)}Z)`;
  const carried = note.carry === undefined ? "" : ` /LastModified ${when} /PieceInfo << /Quantaplot << /LastModified ${when} /Private ${await stream(CARRY, new TextEncoder().encode(note.carry), false)} 0 R >> >>`;
  const pages = reserve();
  const sheet = add(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${num(wide)} ${num(high)}] /Resources ${resources} 0 R /Contents ${drawing} 0 R${clear ? " /Group << /Type /Group /S /Transparency /CS /DeviceRGB >>" : ""}${carried} >>`);
  put(pages, `<< /Type /Pages /Kids [${sheet} 0 R] /Count 1 >>`);
  const catalog = add(`<< /Type /Catalog /Pages ${pages} 0 R /ViewerPreferences << /DisplayDocTitle true >> >>`);
  const title = [...inside(root)].find((n) => n.tag === "title")?.kids.join("").trim() ?? "";
  const info = add(`<< /Title ${words(title)} /Creator ${words(note.program)} /Producer ${words(note.program)} /CreationDate ${when} /ModDate ${when} >>`);
  return fileOf(objects, catalog, info);
}

const paintId = (value: string) => /#([^"')]+)/.exec(value)?.[1] ?? "";

/** The objects one after another, and the table that says where each begins. */
function fileOf(objects: Uint8Array[], catalog: number, info: number): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [latin("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n")];
  let at = parts[0].length;
  const push = (b: Uint8Array) => {
    parts.push(b);
    at += b.length;
  };
  const places = objects.map((o, i) => {
    const place = at;
    push(latin(`${i + 1} 0 obj\n`));
    push(o);
    push(latin("\nendobj\n"));
    return place;
  });
  const table = at;
  push(latin(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${table}\n%%EOF\n`));
  const out = new Uint8Array(at);
  let to = 0;
  for (const p of parts) {
    out.set(p, to);
    to += p.length;
  }
  return out;
}

/* ---------- pictures ---------- */

interface Rows {
  dict: string;
  data: Uint8Array<ArrayBuffer>;
}

/** The dots of a picture, in shades of grey where that is all there is, and its opacity by itself. */
function rowsOf({ width, height, rgba }: Pixels): Rows & { veil?: Rows } {
  let [grey, solid] = [true, true];
  for (let i = 0; i < 4 * width * height && (grey || solid); i += 4) {
    if (rgba[i] !== rgba[i + 1] || rgba[i] !== rgba[i + 2]) grey = false;
    if (rgba[i + 3] !== 255) solid = false;
  }
  const rows = (channels: number[]): Rows => ({
    dict: `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /BitsPerComponent 8 /ColorSpace /${channels.length === 1 ? "DeviceGray" : "DeviceRGB"} /Interpolate true /DecodeParms << /Predictor 15 /Colors ${channels.length} /BitsPerComponent 8 /Columns ${width} >>`,
    data: compared(width, height, rgba, channels),
  });
  return { ...rows(grey ? [0] : [0, 1, 2]), veil: solid ? undefined : rows([3]) };
}

/** Each dot as its difference from the one at its left or above it, as in a PNG, because small numbers pack better. */
function compared(width: number, height: number, rgba: ArrayLike<number>, channels: number[]): Uint8Array<ArrayBuffer> {
  const n = channels.length;
  const long = width * n;
  const out = new Uint8Array((long + 1) * height);
  let [above, row] = [new Uint8Array(long), new Uint8Array(long)];
  for (let y = 0; y < height; y++) {
    for (let x = 0, k = 4 * width * y, i = 0; x < width; x++, k += 4) for (let c = 0; c < n; c++) row[i++] = rgba[k + channels[c]];
    let [left, up] = [0, 0];
    for (let i = 0; i < long; i++) {
      left += Math.abs(((row[i] - (i < n ? 0 : row[i - n])) << 24) >> 24);
      up += Math.abs(((row[i] - above[i]) << 24) >> 24);
    }
    const at = (long + 1) * y;
    const from = left < up ? 1 : 2;
    out[at] = from;
    for (let i = 0; i < long; i++) out[at + 1 + i] = row[i] - (from === 2 ? above[i] : i < n ? 0 : row[i - n]);
    [above, row] = [row, above];
  }
  return out;
}

/* ---------- opening it again ---------- */

const CARRY = "/Type /QuantaplotPieces";
export const isPdf = (b: Uint8Array): boolean => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;

/** The text that a PDF from here carries unseen, or null if there is none. */
export function carriedIn(b: Uint8Array): string | null {
  const s = new TextDecoder("latin1").decode(b);
  const at = s.lastIndexOf(CARRY);
  const m = at < 0 ? null : /\/Length (\d+) >>\nstream\n/y.exec(s.slice(at + CARRY.length + 1, at + CARRY.length + 60));
  if (!m) return null;
  const from = at + CARRY.length + 1 + m[0].length;
  return new TextDecoder().decode(b.subarray(from, from + Number(m[1])));
}
