import { textWidth, writing, type Box, type FigureOptions } from "./figure";
import { markup } from "./ink";
import { marksFor } from "./map";
import { barLength, lengthText, shadeAt, type Look, type Rect, type ScaleUnit } from "./micrograph";
import { layNotes, type Board, type FigureNote } from "./notes";

/* Draws a micrograph as a panel of a figure: the picture, a scale bar, and what was measured on it. Lengths are in points. */

export type Corner = "br" | "bl" | "tr" | "tl";

export interface Bar {
  /** In nm or 1/nm. Left out, a round length that suits the picture is taken. */
  length?: number;
  /** Left out, the corner where least is in its way. */
  at?: Corner;
  /** Write the length over it. */
  text: boolean;
  /** Left out, white on dark parts and black on bright ones. A box is white, with black on it. */
  color?: "white" | "black" | "box";
}

/** Something drawn over the picture, in pixels of the picture. */
export type Mark =
  | { shape: "outline"; points: number[]; color?: string; dash?: boolean }
  | { shape: "line"; from: [number, number]; to: [number, number]; text?: string; ends?: boolean; color?: string; dash?: boolean; wide?: number }
  | { shape: "circle"; at: [number, number]; r: number; color?: string; dash?: boolean; text?: string; /** Where on the circle its name stands, in degrees, if there is space. */ angle?: number }
  | { shape: "cross"; at: [number, number]; color?: string };

export interface Plate {
  /** The part of the picture that is shown. It has the shape of the frame. */
  crop: Rect;
  /** The pixels of that part as a data URL. Left out where they are drawn behind the figure. */
  href?: string;
  /** Side of a pixel. */
  pixel?: number;
  unit: ScaleUnit;
  bar?: Bar;
  /** How bright the places in a part of the picture look, from 0 for black to 1 for white. */
  shades?: (part: Rect) => number[];
  marks: Mark[];
  /** A second picture in a corner, such as the Fourier transform. */
  inset?: { href?: string; at: Corner; size: number; marks: Mark[]; crop: Rect; pixel?: number; unit: ScaleUnit; bar: boolean };
  /** Where the places of notes are counted from, in pixels, and how many of their units one pixel is. Left out, they are pixels. */
  counted?: { from: [number, number]; step: number };
  /** Which picture this is, and whether the part shown should be marked where a panel shows more of the same one. */
  part?: { of: number; mark: boolean };
  /** What the colours mean, as a bar to the right of the picture. */
  key?: Key;
  /** The width that is kept free for such a bar. */
  room?: number;
  /** For somebody who can't see it. */
  title: string;
}

/** Colours and the values they stand for. */
export interface Key {
  look: Look;
  label: string;
}

export interface PlateGeometry extends Required<Board> {
  crop: Rect;
  inset?: Box;
  room: number;
}

const PT_PER_CM = 72 / 2.54;
const YELLOW = "#ffd23f";
const r2 = (v: number) => String(Math.round(v * 100) / 100);

const keySizes = (f: number) => ({ gap: f * 0.7, thick: f * 1.05, small: f * 0.92, tick: f * 0.3 });
const spanOf = ({ look }: Key): { range: [number, number]; log: false } => ({ range: [look.black, look.white], log: false });
/** How much width a colour bar takes beside a picture of about this height. */
export function keyRoom(key: Key, height: number, f: number): number {
  const s = keySizes(f);
  return s.gap + s.thick + f * 0.55 + Math.max(0, ...marksFor(spanOf(key), height, s.small).text.map(textWidth)) * s.small + (key.label ? f * 1.45 : f * 0.2);
}

function drawKey(key: Key, g: { right: number; top: number; bottom: number }, room: number, f: number): string {
  const s = keySizes(f);
  const [lo, hi] = [key.look.black, key.look.white];
  const at = (v: number) => g.bottom - ((v - lo) / (hi - lo)) * (g.bottom - g.top);
  const [x0, x1] = [g.right + s.gap, g.right + s.gap + s.thick];
  const steps = key.look.gamma === 1 && !key.look.colors ? 64 : 96;
  // from the bottom up, each colour reaches to the top, so that no gaps can show between them
  const blocks = Array.from({ length: steps }, (_, i) => `<path d="M${r2(x0)} ${r2(g.bottom - (i / steps) * (g.bottom - g.top))}H${r2(x1)}V${r2(g.top)}H${r2(x0)}Z" fill="#${shadeAt(key.look, (i + 0.5) / steps).map((c) => c.toString(16).padStart(2, "0")).join("")}"/>`);
  const m = marksFor(spanOf(key), g.bottom - g.top, s.small);
  return [
    ...blocks,
    `<path d="M${r2(x0)} ${r2(g.top)}H${r2(x1)}V${r2(g.bottom)}H${r2(x0)}Z${m.at.map((v) => `M${r2(x1)} ${r2(at(v))}h${r2(s.tick)}`).join("")}" fill="none" stroke="#000000" stroke-width="${r2(Math.max(0.5, f / 12))}"/>`,
    `<g font-size="${r2(s.small)}">${m.at.map((v, i) => `<text x="${r2(x1 + f * 0.5)}" y="${r2(at(v) + s.small * 0.35)}">${markup(m.text[i], s.small)}</text>`).join("")}</g>`,
    key.label ? `<text transform="translate(${r2(g.right + room - f * 0.35)} ${r2((g.top + g.bottom) / 2)}) rotate(-90)" text-anchor="middle" font-size="${r2(f)}">${writing(key.label, f)}</text>` : "",
  ].join("");
}

export const KEY_PAD = 0.45;
/** Where the picture goes in its panel. Alone, it fills the figure, but for the `room` of a colour bar at its right. */
export function plateFrame(o: Pick<FigureOptions, "widthCm" | "heightCm" | "fontPt" | "letter">, room = 0): { width: number; height: number; left: number; right: number; top: number; bottom: number } {
  const [width, height] = [o.widthCm * PT_PER_CM, o.heightCm * PT_PER_CM];
  // the letter stands above the picture, on the same line as those of plots
  // the numbers at the ends of a colour bar reach a little over it
  const pad = room ? o.fontPt * KEY_PAD : 0;
  return o.letter === undefined ? { width, height, left: 0, right: width - room, top: pad, bottom: height - pad } : { width, height, left: o.fontPt * 0.4, right: width - o.fontPt * 0.4 - room, top: o.fontPt * 1.9, bottom: height - o.fontPt * 0.4 };
}

type PlateOptions = Pick<FigureOptions, "widthCm" | "heightCm" | "fontPt" | "linePt" | "letter" | "id" | "notes">;

/** Draws a picture and what is on it. `over` is where other things will cover it, such as insets. */
export function renderPlate(p: Plate, o: PlateOptions, over: Box[] = []): { body: string; geometry: PlateGeometry } {
  const g = plateFrame(o, p.room);
  const [w, h] = [g.right - g.left, g.bottom - g.top];
  const out: string[] = [];
  const id = o.id ?? "";
  out.push(`<defs><clipPath id="${id}window"><rect x="${r2(g.left)}" y="${r2(g.top)}" width="${r2(w)}" height="${r2(h)}"/></clipPath></defs>`);
  if (p.href) out.push(image(p.href, g.left, g.top, w, h));
  out.push(`<g clip-path="url(#${id}window)">`, marks(p.marks, p.crop, { x: g.left, y: g.top, width: w, height: h }, o), `</g>`);

  let inset: Box | undefined;
  if (p.inset) {
    const side = Math.min(w, h) * p.inset.size;
    const gap = o.fontPt * 0.5;
    inset = { x: p.inset.at[1] === "r" ? g.right - gap - side : g.left + gap, y: p.inset.at[0] === "b" ? g.bottom - gap - side : g.top + gap, width: side, height: side };
    const b = inset;
    out.push(`<defs><clipPath id="${id}inset"><rect x="${r2(b.x)}" y="${r2(b.y)}" width="${r2(side)}" height="${r2(side)}"/></clipPath></defs>`);
    if (p.inset.href) out.push(image(p.inset.href, b.x, b.y, side, side));
    out.push(`<g clip-path="url(#${id}inset)">`, marks(p.inset.marks, p.inset.crop, b, { ...o, fontPt: o.fontPt * 0.85 }), `</g>`);
    out.push(`<rect x="${r2(b.x)}" y="${r2(b.y)}" width="${r2(side)}" height="${r2(side)}" fill="none" stroke="#ffffff" stroke-width="${r2(Math.max(0.5, o.fontPt / 14))}"/>`);
    if (p.inset.bar && p.inset.pixel) out.push(scaleBar({ at: "bl", text: true, color: "white" }, p.inset.crop, p.inset.pixel, p.inset.unit, { left: b.x, right: b.x + side, top: b.y, bottom: b.y + side }, o.fontPt * 0.8));
  }
  const { from: [x0, y0], step } = p.counted ?? { from: [0, 0], step: 1 };
  const [kx, ky] = [w / p.crop.width, h / p.crop.height];
  const px = (x: number) => g.left + (x0 + x / step - p.crop.x) * kx;
  const py = (y: number) => g.top + (y0 + y / step - p.crop.y) * ky;
  const noted = layNotes(o.notes ?? [], { ...g, px, py, picture: true }, o.linePt);
  if (p.bar && p.pixel) out.push(scaleBar(p.bar, p.crop, p.pixel, p.unit, g, o.fontPt, { shades: p.shades, inset: inset && { ...inset, at: p.inset!.at }, over: [...over, ...noted.flatMap((n) => n.place.box ?? [])] }));
  out.push(...noted.map((n) => n.under + (n.between ?? "") + n.over));
  if (p.key) out.push(drawKey(p.key, g, p.room ?? 0, o.fontPt));
  if (o.letter) out.push(`<text x="${r2(o.fontPt * 0.4)}" y="${r2(o.fontPt * 1.15)}" font-size="${r2(o.fontPt * 1.15)}" font-weight="bold">${writing(o.letter, o.fontPt)}</text>`);
  return { body: out.join(""), geometry: { ...g, crop: p.crop, inset, room: p.room ?? 0, notes: noted.map((n) => n.place), toX: (v) => (p.crop.x + (v - g.left) / kx - x0) * step, toY: (v) => (p.crop.y + (v - g.top) / ky - y0) * step } };
}

/**
 * Which panels show a part of a picture that another one shows more of: pairs of the part and the whole. An inset is
 * compared with the panel around it first.
 */
export function partsOf(panels: (Pick<Plate, "crop" | "part"> | undefined)[], hosts: number[]): [number, number][] {
  const area = (r: Rect) => r.width * r.height;
  return panels.flatMap((p, i): [number, number][] => {
    if (!p?.part?.mark) return [];
    const holds = (k: number) => {
      const q = panels[k];
      if (k === i || !q?.part || q.part.of !== p.part!.of || area(q.crop) < 1.3 * area(p.crop)) return false;
      const over = [Math.min(p.crop.x + p.crop.width, q.crop.x + q.crop.width) - Math.max(p.crop.x, q.crop.x), Math.min(p.crop.y + p.crop.height, q.crop.y + q.crop.height) - Math.max(p.crop.y, q.crop.y)];
      return over[0] > 0 && over[1] > 0 && over[0] * over[1] > 0.5 * area(p.crop);
    };
    const whole = hosts[i] >= 0 && holds(hosts[i]) ? hosts[i] : panels.findIndex((_, k) => hosts[k] < 0 && holds(k));
    return whole < 0 ? [] : [[i, whole]];
  });
}

/** The box that shows where a part comes from. */
export const markOf = (crop: Rect, text: string, size: number): FigureNote => ({ kind: "box", text, at: [{ x: crop.x, y: crop.y }, { x: crop.x + crop.width, y: crop.y + crop.height }], size, dashed: true, light: true });

const image = (href: string, x: number, y: number, w: number, h: number): string => `<image x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" preserveAspectRatio="none" href="${href}"/>`;

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / (v.length || 1);
const spread = (v: number[], middle = mean(v)) => Math.sqrt(mean(v.map((s) => (s - middle) ** 2)));
const meet = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The corner with the least in it. The bottom right is the usual one, and only gives way where more than noise is in it. */
function emptiest(busy: (at: Corner) => number): Corner {
  const all = (["br", "bl", "tr", "tl"] as const).map((at) => ({ at, busy: busy(at) }));
  const enough = Math.max(0.08, Math.min(...all.map((c) => c.busy)) + 0.02);
  return all.find((c) => c.busy <= enough)!.at;
}

/** What is around a scale bar: the picture under it, a second picture in a corner, and what will cover the first one. */
interface Around {
  shades?: Plate["shades"];
  inset?: Box & { at: Corner };
  over?: Box[];
}

function scaleBar(bar: Bar, crop: Rect, pixel: number, unit: ScaleUnit, g: { left: number; right: number; top: number; bottom: number }, f: number, { shades = () => [], inset, over = [] }: Around = {}): string {
  const across = crop.width * pixel;
  const length = bar.length && bar.length > 0 ? bar.length : barLength(across);
  const w = ((g.right - g.left) * length) / across;
  const thick = Math.max(1.2, f * 0.28);
  const gap = f * 0.75;
  const text = lengthText(length, unit);
  const tw = bar.text ? textWidth(text) * f : 0;
  const block = Math.max(w, tw);
  const tall = thick + (bar.text ? f * 1.12 : 0);
  const boxIn = (at: Corner): Box => {
    const x = at[1] === "r" ? g.right - gap - block : g.left + gap;
    // next to a picture in the same corner, not on it
    const aside = inset?.at !== at ? 0 : at[1] === "r" ? inset.x - g.right : inset.x + inset.width - g.left;
    return { x: x + aside, y: at[0] === "b" ? g.bottom - gap - tall : g.top + gap, width: block, height: tall };
  };
  const k = crop.width / (g.right - g.left);
  const pad = f * 0.35;
  /** What lies under a box, and close enough to touch the end of the bar. */
  const under = (b: Box) => shades({ x: crop.x + (b.x - pad - g.left) * k, y: crop.y + (b.y - pad - g.top) * k, width: (b.width + 2 * pad) * k, height: (b.height + 2 * pad) * k });
  const at = bar.at ?? emptiest((c) => (inset?.at === c || over.some((b) => meet(b, boxIn(c))) ? Infinity : spread(under(boxIn(c)))));
  const { x, y } = boxIn(at);
  const [wide, high] = [Math.min(crop.width, length / pixel), crop.height * 0.12];
  const color = bar.color ?? (mean(shades({ x: at[1] === "r" ? crop.x + crop.width - wide : crop.x, y: at[0] === "b" ? crop.y + crop.height - high : crop.y, width: wide, height: high })) > 0.55 ? "black" : "white");
  const [ink, other] = color === "white" ? ["#ffffff", "#000000"] : ["#000000", "#ffffff"];
  // a thin rim, like that of notes, where something nearly as bright or as dark as the letters lies under them
  const lost = color !== "box" && under(boxIn(at)).some((s) => Math.abs(s - (color === "white" ? 1 : 0)) < 0.3);
  const rim = lost ? ` stroke="${other}" stroke-opacity="0.75" stroke-width="${r2(f * 0.22)}" stroke-linejoin="round"` : "";
  const letters = (look: string) => `<text x="${r2(x + block / 2)}" y="${r2(y + f * 0.8)}" text-anchor="middle" font-size="${r2(f)}"${look}>${writing(text, f)}</text>`;
  const strip = (look: string) => `x="${r2(x + (block - w) / 2)}" y="${r2(y + tall - thick)}" width="${r2(w)}" height="${r2(thick)}"${look}/>`;
  return [
    color === "box" ? `<rect x="${r2(x - pad)}" y="${r2(y - pad * 0.6)}" width="${r2(block + 2 * pad)}" height="${r2(tall + 1.4 * pad)}" fill="#ffffff"/>` : "",
    rim && `<rect ${strip(` fill="none"${rim}`)}`,
    bar.text ? (rim && letters(rim)) + letters(` fill="${ink}"`) : "",
    `<rect class="scale" ${strip(` fill="${ink}"`)}`,
  ].join("");
}

function marks(list: Mark[], crop: Rect, b: Box, o: PlateOptions): string {
  const [kx, ky] = [b.width / crop.width, b.height / crop.height];
  const at = ([x, y]: [number, number]): [number, number] => [b.x + (x - crop.x) * kx, b.y + (y - crop.y) * ky];
  const line = Math.max(0.5, o.linePt * 0.8);
  const small = o.fontPt * 0.88;
  const dash = (on?: boolean) => (on ? ` stroke-dasharray="${r2(line * 3)} ${r2(line * 2.5)}"` : "");
  const label = (x: number, y: number, text: string, color: string, anchor = "middle") => {
    const a = `x="${r2(x)}" y="${r2(y)}" text-anchor="${anchor}" font-size="${r2(small)}"`;
    // a dark rim keeps the letters readable on any grey
    return `<text ${a} stroke="#000000" stroke-width="${r2(small * 0.22)}" stroke-linejoin="round" stroke-opacity="0.75">${writing(text, small)}</text><text ${a} fill="${color}">${writing(text, small)}</text>`;
  };
  // hundreds of outlines of one colour go into one path
  const paths = new Map<string, string>();
  const add = (color: string, dashed: boolean | undefined, d: string) => {
    const key = `stroke="${color}"${dash(dashed)}`;
    paths.set(key, (paths.get(key) ?? "") + d);
  };
  const over: string[] = [];
  /** Where names already stand, and the circles that they shouldn't cover. */
  const taken: Box[] = list.flatMap((m): Box[] => {
    if (m.shape !== "circle" || m.r * kx > small * 1.5) return [];
    const [[x, y], r] = [at(m.at), m.r * kx];
    return [{ x: x - r, y: y - r, width: 2 * r, height: 2 * r }];
  });
  for (const m of list) {
    const color = m.color ?? YELLOW;
    if (m.shape === "outline") {
      let d = "";
      for (let i = 0; i < m.points.length; i += 2) {
        const [x, y] = at([m.points[i], m.points[i + 1]]);
        d += `${i ? "L" : "M"}${r2(x)} ${r2(y)}`;
      }
      add(color, m.dash, `${d}Z`);
    } else if (m.shape === "line") {
      const [[x1, y1], [x2, y2]] = [at(m.from), at(m.to)];
      const l = Math.hypot(x2 - x1, y2 - y1) || 1;
      const [nx, ny] = [-(y2 - y1) / l, (x2 - x1) / l];
      let d = `M${r2(x1)} ${r2(y1)}L${r2(x2)} ${r2(y2)}`;
      if (m.ends) for (const [x, y] of [[x1, y1], [x2, y2]]) d += `M${r2(x - nx * small * 0.3)} ${r2(y - ny * small * 0.3)}L${r2(x + nx * small * 0.3)} ${r2(y + ny * small * 0.3)}`;
      if (m.wide) {
        // the strip that is averaged
        const half = (m.wide * kx) / 2;
        d += `M${r2(x1 + nx * half)} ${r2(y1 + ny * half)}L${r2(x2 + nx * half)} ${r2(y2 + ny * half)}M${r2(x1 - nx * half)} ${r2(y1 - ny * half)}L${r2(x2 - nx * half)} ${r2(y2 - ny * half)}`;
      }
      add(color, m.dash, d);
      if (m.text) {
        // on the upper side of the line, clear of it by half the width of the text where the line is steep
        const up = ny < 0 || (ny === 0 && nx > 0) ? 1 : -1;
        const off = small * 0.35 + (Math.abs(nx) * textWidth(m.text) * small) / 2 + (Math.abs(ny) * small) / 2;
        over.push(label((x1 + x2) / 2 + nx * up * off, (y1 + y2) / 2 + ny * up * off + small * 0.35, m.text, color));
      }
    } else if (m.shape === "circle") {
      const [x, y] = at(m.at);
      const r = m.r * kx;
      add(color, m.dash, `M${r2(x - r)} ${r2(y)}a${r2(r)} ${r2(r)} 0 1 0 ${r2(2 * r)} 0a${r2(r)} ${r2(r)} 0 1 0 ${r2(-2 * r)} 0Z`);
      if (m.text) {
        const w = textWidth(m.text) * small;
        const first = m.angle ?? 90;
        const spots = [first, 90, 270, 0, 180, 60, 120, 240, 300].map((degrees) => {
          const a = (degrees * Math.PI) / 180;
          const far = r + small * 0.55 + (Math.abs(Math.cos(a)) * w) / 2;
          const [cx, cy] = [x + far * Math.cos(a), y - far * Math.sin(a)];
          const box = { x: cx - w / 2, y: cy - small * 0.45, width: w, height: small * 0.9 };
          const outside = box.x < b.x || box.y < b.y || box.x + w > b.x + b.width || box.y + box.height > b.y + b.height;
          return { cx, cy, box, hits: (outside ? 2 : 0) + taken.filter((t) => t.x < box.x + box.width && t.x + t.width > box.x && t.y < box.y + box.height && t.y + t.height > box.y).length };
        });
        const best = spots.reduce((p, q) => (q.hits < p.hits ? q : p));
        taken.push(best.box);
        over.push(label(best.cx, best.cy + small * 0.35, m.text, color));
      }
    } else {
      const [x, y] = at(m.at);
      const s = small * 0.55;
      add(color, false, `M${r2(x - s)} ${r2(y)}H${r2(x + s)}M${r2(x)} ${r2(y - s)}V${r2(y + s)}`);
    }
  }
  return `${[...paths].map(([key, d]) => `<path d="${d}" fill="none" ${key} stroke-width="${r2(line)}" stroke-linejoin="round"/>`).join("")}${over.join("")}`;
}
