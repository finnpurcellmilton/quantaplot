import { areas, flat, lines, rings } from "./contour";
import { filledIn, recordedPart, thinned, type Grid } from "./grid";
import { axisText, INK, logTexts, markup, r2, textWidth } from "./ink";
import { colourAt, type ScaleName } from "./scales";
import { logTicks, ticks } from "./ticks";

/* A map of heights: areas between lines of equal height in the colours of a scale, and the bar that explains them. */

/** Heights and the colours they get. A map and a surface share these. */
export interface Heights {
  /** In the units of the axes. */
  grid: Grid;
  scale: ScaleName;
  /** The heights at the two ends of the scale. */
  range: [number, number];
  log?: boolean;
  /** Title of the colour bar, or of the vertical axis in 3D, and whether somebody typed it. */
  label: string;
  typed?: boolean;
  bar: boolean;
  spots: Spot[];
}

/** A place with a name on it, such as a maximum. */
export interface Spot {
  x: number;
  y: number;
  text: string;
}

export interface MapLayer extends Heights {
  /** Heights at which the colour changes, from low to high. */
  levels: number[];
  /** Draw a line at each of them. */
  lines: boolean;
  /** Areas left white, for scattered light and for what wasn't recorded, as corners in the units of the axes. */
  blank: [number, number][][];
}

/** Round heights at which to change the colour. Many of them look like a smooth change. */
export function levelsFor([lo, hi]: [number, number], steps: number, log = false): number[] {
  const inside = (v: number) => v > lo + 1e-9 * (hi - lo) && v < hi - 1e-9 * (hi - lo);
  if (log) {
    const [a, b] = [Math.log10(lo), Math.log10(hi)];
    return Array.from({ length: steps - 1 }, (_, i) => 10 ** (a + ((i + 1) * (b - a)) / steps));
  }
  if (steps > 30) return Array.from({ length: steps - 1 }, (_, i) => lo + ((i + 1) * (hi - lo)) / steps);
  return ticks(lo, hi, steps).major.filter(inside);
}

/** How far up the scale a height is. */
export function shareOf(h: Pick<Heights, "range" | "log">, v: number): number {
  const [lo, hi] = h.range;
  if (h.log) return v > 0 ? Math.min(Math.max(Math.log(v / lo) / Math.log(hi / lo), 0), 1) : 0;
  return Math.min(Math.max((v - lo) / (hi - lo), 0), 1);
}

/** The colours between the levels, from low to high. */
export const coloursOf = (h: Pick<MapLayer, "scale" | "levels">): string[] => Array.from({ length: h.levels.length + 1 }, (_, i) => colourAt(h.scale, h.levels.length ? i / h.levels.length : 0.5));

/** More columns and rows than this can't be told apart in print. */
const FINEST = 260;

/** Areas and lines of the map, without the frame around it. */
export function drawMap(m: MapLayer, px: (x: number) => number, py: (y: number) => number, size: number): string {
  const whole = thinned(m.grid, FINEST, 200);
  const full = filledIn(whole);
  const [nx, ny] = [whole.x.length, whole.y.length];
  const g: Grid = m.log ? { ...full, z: full.z.map((v) => Math.log(Math.max(v, m.range[0]))) } : full;
  const place = flat(g, px, py);
  const colours = coloursOf(m);
  const [left, right, bottom, top] = [px(whole.x[0]), px(whole.x[nx - 1]), py(whole.y[0]), py(whole.y[ny - 1])];
  const out = [`<path d="M${r2(left)} ${r2(bottom)}H${r2(right)}V${r2(top)}H${r2(left)}Z" fill="${colours[0]}"/>`];
  const found = m.levels.map((v) => rings(g, nx, ny, m.log ? Math.log(v) : v));
  // each colour lies over the one before, with a hair of its own colour around it so that nothing shines through between them
  found.forEach((r, i) => {
    const d = areas(r, place);
    if (d) out.push(`<path d="${d}" fill="${colours[i + 1]}" fill-rule="evenodd" stroke="${colours[i + 1]}" stroke-width="0.2" stroke-linejoin="round"/>`);
  });
  if (m.lines) {
    const d = found.map((r) => lines(r, nx, ny, place)).join("");
    if (d) out.push(`<path d="${d}" fill="none" stroke="${INK}" stroke-opacity="0.55" stroke-width="${r2(size * 0.045)}" stroke-linejoin="round"/>`);
  }
  const area = (corners: [number, number][]) => `M${corners.map(([x, y]) => `${r2(px(x))} ${r2(py(y))}`).join("L")}Z`;
  const white = m.blank.map(area).join("");
  if (white) out.push(`<path d="${white}" fill="#ffffff"/>`);
  return out.join("");
}

/** What lies left and right of the recorded part of each row, as corners of areas to leave white. */
export function unrecorded(g: Grid): [number, number][][] {
  const parts = recordedPart(g);
  const [x0, x1] = [g.x[0], g.x[g.x.length - 1]];
  const out: [number, number][][] = [];
  const side = (edge: number, end: 0 | 1) => {
    if (parts.every((p) => p && Math.abs(p[end] - edge) < 1e-9)) return;
    // a row without readings is white from side to side
    const at = parts.map((p): number => p?.[end] ?? (end ? x0 : x1));
    out.push([[edge, g.y[0]], ...at.map((x, j): [number, number] => [x, g.y[j]]), [edge, g.y[g.y.length - 1]]]);
  };
  side(x0, 0);
  side(x1, 1);
  return out;
}

/**
 * Gaps inside the rows, as areas from one row to the next. A gap goes on into the one of the next row that is nearest to
 * it, which can be the end of what was recorded there, and one without a neighbour ends half way there.
 */
export function gapsIn(g: Grid): [number, number][][] {
  const nx = g.x.length;
  // what is missing at the ends of rows is drawn by `unrecorded`, and only counts here where a gap goes on into it
  const ends = new Set<[number, number]>();
  const rows = Array.from(g.y, (_, j) => {
    const found: [number, number][] = [];
    const end = (a: number, b: number) => {
      const gap: [number, number] = [a, b];
      ends.add(gap);
      found.push(gap);
    };
    let last = -1;
    for (let i = 0; i < nx; i++) {
      if (!Number.isFinite(g.z[j * nx + i])) continue;
      if (last >= 0 && i > last + 1) found.push([g.x[last], g.x[i]]);
      if (last < 0 && i > 0) end(g.x[0], g.x[i]);
      last = i;
    }
    if (last >= 0 && last < nx - 1) end(g.x[last], g.x[nx - 1]);
    return found.sort((a, b) => Number(ends.has(a)) - Number(ends.has(b)));
  });
  const out: [number, number][][] = [];
  const middle = ([a, b]: [number, number]) => (a + b) / 2;
  for (let j = 0; j + 1 < rows.length; j++) {
    const [y0, y1] = [g.y[j], g.y[j + 1]];
    // up from this row, and down from the next for those that nothing led to
    const led = new Set<[number, number]>();
    for (const a of rows[j]) {
      const b = rows[j + 1].filter((q) => !led.has(q) && !(ends.has(a) && ends.has(q))).sort((p, q) => Math.abs(middle(p) - middle(a)) - Math.abs(middle(q) - middle(a)))[0];
      if (b && Math.abs(middle(b) - middle(a)) < Math.max(b[1] - b[0], a[1] - a[0]) + 2.5 * (y1 - y0)) {
        led.add(b);
        out.push([[a[0], y0], [b[0], y1], [b[1], y1], [a[1], y0]]);
      } else if (!ends.has(a)) out.push([[a[0], y0], [a[0], (y0 + y1) / 2], [a[1], (y0 + y1) / 2], [a[1], y0]]);
    }
    for (const b of rows[j + 1]) if (!led.has(b) && !ends.has(b)) out.push([[b[0], (y0 + y1) / 2], [b[0], y1], [b[1], y1], [b[1], (y0 + y1) / 2]]);
  }
  return out;
}

/** Crosses with their names beside them, in ink with a white edge that shows on any colour. */
export function drawSpots(spots: { x: number; y: number; text: string }[], size: number, room: { left: number; right: number; top: number; bottom: number }): string {
  const arm = size * 0.32;
  const taken: { x: number; y: number; width: number; height: number }[] = [];
  return spots
    .map((s) => {
      const width = textWidth(s.text) * size;
      const height = size * 1.1;
      const free = (x: number, y: number) => x >= room.left + 1 && x + width <= room.right - 1 && y >= room.top + 1 && y + height <= room.bottom - 1 && !taken.some((t) => x < t.x + t.width && x + width > t.x && y < t.y + t.height && y + height > t.y);
      const [near, half] = [size * 0.5, height / 2];
      // a long name beside the edge of the map goes above or below, as far in as it has to
      const inside = Math.max(Math.min(s.x - width / 2, room.right - 2 - width), room.left + 2);
      const places: [number, number][] = [[s.x + near, s.y - half], [s.x - near - width, s.y - half], [s.x - width / 2, s.y - near - height], [s.x - width / 2, s.y + near], [s.x + near, s.y - height - near * 0.4], [s.x + near, s.y + near * 0.4], [s.x - near - width, s.y - height - near * 0.4], [s.x - near - width, s.y + near * 0.4], [inside, s.y - near - height], [inside, s.y + near], [inside, s.y - near - 2 * height], [inside, s.y + near + height]];
      const [x, y] = places.find((p) => free(...p)) ?? places[0];
      taken.push({ x, y, width, height }, { x: s.x - arm, y: s.y - arm, width: 2 * arm, height: 2 * arm });
      const cross = `<path d="M${r2(s.x - arm)} ${r2(s.y)}h${r2(2 * arm)}M${r2(s.x)} ${r2(s.y - arm)}v${r2(2 * arm)}" fill="none" stroke-linecap="round" `;
      const text = (more: string) => `<text x="${r2(x)}" y="${r2(y + size * 0.82)}" font-size="${r2(size)}"${more}>${markup(s.text, size)}</text>`;
      return `${cross}stroke="#ffffff" stroke-width="${r2(size * 0.28)}"/>${cross}stroke="${INK}" stroke-width="${r2(size * 0.12)}"/>${text(` stroke="#ffffff" stroke-width="${r2(size * 0.3)}" stroke-linejoin="round"`)}${text("")}`;
    })
    .join("");
}

/* ---------- the colour bar ---------- */

interface Marks {
  at: number[];
  text: string[];
  /** With the power of ten that long numbers share. */
  title: string;
}

/** Values for an axis that shows heights. */
export function marksFor(h: Pick<Heights, "range" | "log" | "label" | "typed">, length: number, size: number): Marks {
  const [lo, hi] = h.range;
  if (h.log) {
    const { major } = logTicks(lo, hi, true);
    return { at: major, text: logTexts(major, major.some((v) => v < 0.01 || v >= 1e4)), title: h.label };
  }
  const t = ticks(lo, hi, Math.max(2, length / (size * 2.6)));
  return { at: t.major, ...axisText(t.major, t, h.label, h.typed) };
}

/** Everything about the bar but its place. */
export interface Bar extends Marks {
  /** All of it, with the space before it. */
  width: number;
  gap: number;
  thick: number;
}

export function measureBar(h: Heights, length: number, f: number, small: number): Bar {
  const m = marksFor(h, length, small);
  const [gap, thick] = [f * 1.1, f * 1.05];
  return { ...m, gap, thick, width: gap + thick + f * 0.55 + Math.max(0, ...m.text.map(textWidth)) * small + (h.label ? f * 1.45 : 0) };
}

/** The bar to the right of `x`, from `top` to `bottom`. Without levels it changes smoothly. */
export function drawBar(h: Heights & { levels?: number[] }, bar: Bar, x: number, top: number, bottom: number, f: number, small: number): string {
  const at = (v: number) => bottom - shareOf(h, v) * (bottom - top);
  const [x0, x1] = [x + bar.gap, x + bar.gap + bar.thick];
  const levels = h.levels ?? Array.from({ length: 63 }, (_, i) => (h.log ? h.range[0] * (h.range[1] / h.range[0]) ** ((i + 1) / 64) : h.range[0] + ((i + 1) * (h.range[1] - h.range[0])) / 64));
  const ends = [h.range[0], ...levels, h.range[1]];
  // from the bottom up, each colour reaches to the top, so that no gaps can show between them
  const blocks = coloursOf({ scale: h.scale, levels }).map((c, i) => `<path d="M${r2(x0)} ${r2(at(ends[i]))}H${r2(x1)}V${r2(top)}H${r2(x0)}Z" fill="${c}"/>`);
  const lw = Math.max(0.5, f / 12);
  const tick = f * 0.3;
  return [
    ...blocks,
    `<path d="M${r2(x0)} ${r2(top)}H${r2(x1)}V${r2(bottom)}H${r2(x0)}Z${bar.at.map((v) => `M${r2(x1)} ${r2(at(v))}h${r2(tick)}`).join("")}" fill="none" stroke="${INK}" stroke-width="${r2(lw)}"/>`,
    `<g font-size="${r2(small)}">${bar.at.map((v, i) => `<text x="${r2(x1 + f * 0.5)}" y="${r2(at(v) + small * 0.35)}">${markup(bar.text[i], small)}</text>`).join("")}</g>`,
    h.label ? `<text transform="translate(${r2(x + bar.width - f * 0.35)} ${r2((top + bottom) / 2)}) rotate(-90)" text-anchor="middle" font-size="${f}">${markup(bar.title, f)}</text>` : "",
  ].join("");
}
