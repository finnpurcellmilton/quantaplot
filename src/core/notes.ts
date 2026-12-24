import type { Box } from "./figure";
import { esc, INK, markup, r2, textWidth } from "./ink";

/* Things that the user writes and draws on a figure: text, arrows, boxes, circles, shaded parts and lines across. */

export type NoteKind = "text" | "arrow" | "box" | "ring" | "part" | "upright" | "level";

/**
 * A place on the plot: a value on the horizontal axis, and one on the vertical axis or a share of the plot's height.
 * On a picture both are counted in its pixels, from the top left corner.
 */
export interface Spot {
  x: number;
  y?: number;
  share?: number;
}

/** A note as it is drawn. A text and a line across have one place, and the others two. */
export interface FigureNote {
  kind: NoteKind;
  text: string;
  at: Spot[];
  color?: string;
  /** Size of the letters, in points. */
  size: number;
  /** Where an arrow has a point. */
  heads?: "end" | "both" | "none";
  dashed?: boolean;
  /** Light letters and lines with a dark rim, for a picture. */
  light?: boolean;
}

/** Where notes can be moved on the paper: a plot or a picture in a figure that was drawn. */
export interface Board {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  toX(p: number): number;
  toY?(p: number): number;
  notes?: NotePlace[];
}

/** Where a note went on the paper. */
export interface NotePlace {
  ends: [number, number][];
  /** Around its text. */
  box?: Box;
  hidden?: boolean;
}

export interface NoteFrame {
  left: number;
  right: number;
  top: number;
  bottom: number;
  px(x: number): number;
  py(y: number): number;
  /** Is this place on the horizontal axis left out? */
  gone?(x: number): boolean;
  /** On a picture, a place above or below the frame is as much out of view as one beside it. */
  picture?: boolean;
}

export interface LaidNote {
  place: NotePlace;
  /** Drawn under the traces, over them but under an inset, and over everything. */
  under: string;
  between?: string;
  over: string;
}

const LINE = 1.22;
const linesOf = (text: string) => text.split("\n");
/** The space that a text takes. */
export const textSize = (text: string, size: number): { width: number; height: number } => ({ width: Math.max(...linesOf(text).map(textWidth)) * size, height: (1 + (linesOf(text).length - 1) * LINE) * size });

/** Letters in a box, with a rim in the colour of what is behind them, so that a line can't cross them out. */
function write(text: string, b: Box, size: number, color: string, light: boolean, turned = false): string {
  const middle = b.x + b.width / 2;
  const lines = linesOf(text).map((line, i) => ({ line, y: b.y + size * (0.8 + i * LINE) }));
  const put = (more: string) =>
    turned
      ? `<text transform="translate(${r2(middle + size * 0.33)} ${r2(b.y + b.height / 2)}) rotate(-90)"${more}>${markup(text.replace(/\n/g, " "), size)}</text>`
      : lines.map(({ line, y }) => `<text x="${r2(middle)}" y="${r2(y)}"${more}>${markup(line, size)}</text>`).join("");
  return `<g font-size="${r2(size)}" text-anchor="middle">${put(light ? ` stroke="#000000" stroke-opacity="0.75" stroke-width="${r2(size * 0.22)}" stroke-linejoin="round"` : ` stroke="#ffffff" stroke-width="${r2(size * 0.32)}" stroke-linejoin="round"`)}${put(` fill="${esc(color)}"`)}</g>`;
}

const clamp = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.min(Math.max(v, lo), hi));

type Frame = Pick<NoteFrame, "left" | "right" | "top" | "bottom">;

/** The part of a line from a to b that is inside the frame, or null. */
function cut([ax, ay]: [number, number], [bx, by]: [number, number], f: Frame): [[number, number], [number, number]] | null {
  let [from, to] = [0, 1];
  const [dx, dy] = [bx - ax, by - ay];
  for (const [d, room] of [[-dx, ax - f.left], [dx, f.right - ax], [-dy, ay - f.top], [dy, f.bottom - ay]]) {
    if (d === 0) {
      if (room < 0) return null;
    } else if (d < 0) from = Math.max(from, room / d);
    else to = Math.min(to, room / d);
  }
  return from < to ? [[ax + from * dx, ay + from * dy], [ax + to * dx, ay + to * dy]] : null;
}

/** The outline of a box, or of the ellipse that fills it, without what would lie outside the frame. */
function outline(b: Box, round: boolean, f: Frame): string {
  const [rx, ry] = [b.width / 2, b.height / 2];
  if (b.x >= f.left - 0.01 && b.y >= f.top - 0.01 && b.x + b.width <= f.right + 0.01 && b.y + b.height <= f.bottom + 0.01) {
    return round ? `M${r2(b.x)} ${r2(b.y + ry)}a${r2(rx)} ${r2(ry)} 0 1 0 ${r2(b.width)} 0a${r2(rx)} ${r2(ry)} 0 1 0 ${r2(-b.width)} 0Z` : `M${r2(b.x)} ${r2(b.y)}h${r2(b.width)}v${r2(b.height)}h${r2(-b.width)}Z`;
  }
  const points = round
    ? Array.from({ length: 121 }, (_, i): [number, number] => [b.x + rx + rx * Math.cos((Math.PI * i) / 60), b.y + ry + ry * Math.sin((Math.PI * i) / 60)])
    : ([[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]] as const).map(([i, j]): [number, number] => [b.x + i * b.width, b.y + j * b.height]);
  let d = "";
  let last: [number, number] | null = null;
  for (let i = 1; i < points.length; i++) {
    const part = cut(points[i - 1], points[i], f);
    if (!part) {
      last = null;
      continue;
    }
    const [a, z] = part;
    // one line for as long as it stays inside, so that dashes run on around it
    d += `${last && Math.hypot(a[0] - last[0], a[1] - last[1]) < 0.01 ? "" : `M${r2(a[0])} ${r2(a[1])}`}L${r2(z[0])} ${r2(z[1])}`;
    last = z;
  }
  return d;
}

/**
 * Work out where notes go and draw them. Those outside the part of the axis that is shown are hidden. The names of lines
 * and shaded parts keep clear of what is `taken`.
 */
export function layNotes(notes: FigureNote[], f: NoteFrame, linePt: number, taken: Box[] = []): LaidNote[] {
  const inView = (p: number) => p >= f.left - 0.5 && p <= f.right + 0.5;
  /** Its height on the paper, also above or below the frame. */
  const levelOf = (s: Spot) => (s.y !== undefined && Number.isFinite(f.py(s.y)) ? f.py(s.y) : f.bottom - (s.share ?? 0.5) * (f.bottom - f.top));
  const heightOf = (s: Spot) => clamp(levelOf(s), f.top, f.bottom);
  const above = (s: Spot) => f.picture === true && (levelOf(s) < f.top - 0.5 || levelOf(s) > f.bottom + 0.5);
  const hidden: LaidNote = { place: { ends: [], hidden: true }, under: "", over: "" };
  /** The names of shaded parts and lines stand side by side at the top, or one below the other. */
  const heads: Box[] = [...taken];
  const clear = (b: Box): Box => {
    const hit = () => heads.find((t) => t.x < b.x + b.width && t.x + t.width > b.x && t.y < b.y + b.height && t.y + t.height > b.y);
    for (let t = hit(); t && b.y < f.bottom; t = hit()) b.y = t.y + t.height + 0.5;
    heads.push(b);
    return b;
  };
  return notes.map((n): LaidNote => {
    const { size, text } = n;
    const color = n.color ?? (n.light ? "#ffffff" : INK);
    const light = n.light === true;
    const wide = Math.max(0.6, linePt * 0.9);
    const dash = n.dashed ? ` stroke-dasharray="${r2(wide * 3.4)} ${r2(wide * 2.4)}"` : "";
    const rim = (d: string) => (light ? `<path d="${d}" fill="none" stroke="#000000" stroke-opacity="0.55" stroke-width="${r2(wide * 2.4)}"/>` : "");
    const box = textSize(text, size);
    const gap = size * 0.4;

    if (n.kind === "text") {
      const [s] = n.at;
      const x = f.px(s.x);
      if (!text.trim() || !inView(x) || above(s) || f.gone?.(s.x)) return hidden;
      const b = { ...box, x: clamp(x - box.width / 2, f.left, f.right - box.width), y: clamp(heightOf(s) - box.height / 2, f.top, f.bottom - box.height) };
      return { place: { ends: [[b.x + b.width / 2, b.y + b.height / 2]], box: b }, under: "", over: write(text, b, size, color, light) };
    }

    if (n.kind === "arrow") {
      const [from, to] = n.at.map((s): [number, number] => [f.px(s.x), heightOf(s)]);
      // the point says what is meant, so without it the arrow means nothing
      if (!inView(to[0]) || above(n.at[1]) || f.gone?.(n.at[1].x)) return hidden;
      from[0] = clamp(from[0], f.left, f.right);
      const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const [ux, uy] = long > 0 ? [(to[0] - from[0]) / long, (to[1] - from[1]) / long] : [0, 1];
      const heads = n.heads ?? "end";
      const tip = Math.min(Math.max(size * 0.62, wide * 4), Math.max(long * (heads === "both" ? 0.48 : 0.9), 0.1));
      const point = ([x, y]: [number, number], s: number) => `M${r2(x)} ${r2(y)}L${r2(x - s * ux * tip - uy * tip * 0.38)} ${r2(y - s * uy * tip + ux * tip * 0.38)}L${r2(x - s * ux * tip + uy * tip * 0.38)} ${r2(y - s * uy * tip - ux * tip * 0.38)}Z`;
      // the line stops inside the points, which would otherwise be blunt
      const [a, b] = [heads === "both" ? tip * 0.7 : 0, heads === "none" ? 0 : tip * 0.7];
      const d = `M${r2(from[0] + ux * a)} ${r2(from[1] + uy * a)}L${r2(to[0] - ux * b)} ${r2(to[1] - uy * b)}`;
      const points = `${heads === "none" ? "" : point(to, 1)}${heads === "both" ? point(from, -1) : ""}`;
      let over = `${rim(d)}<path d="${d}" fill="none" stroke="${esc(color)}" stroke-width="${r2(wide)}"${dash}/>${points ? `<path d="${points}" fill="${esc(color)}"${light ? ` stroke="#000000" stroke-opacity="0.55" stroke-width="${r2(wide * 0.6)}" paint-order="stroke"` : ""}/>` : ""}`;
      let words: Box | undefined;
      if (text.trim()) {
        // behind the tail, in the direction that the arrow comes from
        const reach = gap * 0.6 + (Math.abs(ux) * box.width + Math.abs(uy) * box.height) / 2;
        words = { ...box, x: clamp(from[0] - ux * reach - box.width / 2, f.left, f.right - box.width), y: clamp(from[1] - uy * reach - box.height / 2, f.top, f.bottom - box.height) };
        over += write(text, words, size, color, light);
      }
      return { place: { ends: [from, to], box: words }, under: "", over };
    }

    if (n.kind === "box" || n.kind === "ring") {
      const ends = n.at.map((s): [number, number] => [f.px(s.x), levelOf(s)]);
      const [[ax, ay], [bx, by]] = ends;
      const b = { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay) };
      const d = outline(b, n.kind === "ring", f);
      if (!d) return hidden;
      let over = `${rim(d)}<path d="${d}" fill="none" stroke="${esc(color)}" stroke-width="${r2(wide)}"${dash}/>`;
      if (!text.trim()) return { place: { ends }, under: "", over };
      // over it, or else under it, or in it where it fills the height
      const words = { ...box, x: clamp(b.x + (b.width - box.width) / 2, f.left, f.right - box.width), y: b.y - gap - box.height };
      if (words.y < f.top) words.y = b.y + b.height + gap;
      if (words.y + box.height > f.bottom) words.y = Math.max(b.y, f.top) + gap;
      over += write(text, words, size, color, light);
      return { place: { ends, box: words }, under: "", over };
    }

    if (n.kind === "level") {
      const y = heightOf(n.at[0]);
      const d = `M${r2(f.left)} ${r2(y)}H${r2(f.right)}`;
      const b = { ...box, x: f.right - gap - box.width, y: y - gap * 0.5 - box.height };
      if (b.y < f.top) b.y = y + gap * 0.5;
      const between = `${rim(d)}<path d="${d}" fill="none" stroke="${esc(color)}" stroke-width="${r2(wide)}"${dash}/>`;
      return { place: { ends: [[(f.left + f.right) / 2, y]], ...(text.trim() && { box: b }) }, under: "", between, over: text.trim() ? write(text, b, size, color, light) : "" };
    }

    if (n.kind === "upright") {
      const x = f.px(n.at[0].x);
      if (!inView(x) || f.gone?.(n.at[0].x)) return hidden;
      const d = `M${r2(x)} ${r2(f.top)}V${r2(f.bottom)}`;
      const over = `${rim(d)}<path d="${d}" fill="none" stroke="${esc(color)}" stroke-width="${r2(wide)}"${dash}/>`;
      if (!text.trim()) return { place: { ends: [[x, (f.top + f.bottom) / 2]] }, under: over, over: "" };
      const right = x + gap + box.width <= f.right;
      const b = clear({ ...box, x: right ? x + gap : x - gap - box.width, y: f.top + gap });
      return { place: { ends: [[x, (f.top + f.bottom) / 2]], box: b }, under: over, over: write(text, b, size, color, light) };
    }

    const [a, b] = n.at.map((s) => f.px(s.x));
    const [lo, hi] = [Math.max(Math.min(a, b), f.left), Math.min(Math.max(a, b), f.right)];
    if (hi - lo < 0.2) return hidden;
    const under = `<rect x="${r2(lo)}" y="${r2(f.top)}" width="${r2(hi - lo)}" height="${r2(f.bottom - f.top)}" fill="${esc(n.color ?? "#5b7fa8")}" fill-opacity="${n.light ? 0.3 : 0.16}"/>`;
    const ends: [number, number][] = [a, b].map((x) => [clamp(x, f.left, f.right), (f.top + f.bottom) / 2]);
    if (!text.trim()) return { place: { ends }, under, over: "" };
    // a narrow part has its name written upwards
    const turned = box.width + gap > hi - lo && linesOf(text).length === 1;
    const words = clear(turned ? { width: size * 1.1, height: box.width, x: (lo + hi) / 2 - size * 0.55, y: f.top + gap } : { ...box, x: clamp((lo + hi - box.width) / 2, f.left, f.right - box.width), y: f.top + gap });
    return { place: { ends, box: words }, under, over: write(text, words, size, light ? "#ffffff" : INK, light, turned) };
  });
}
