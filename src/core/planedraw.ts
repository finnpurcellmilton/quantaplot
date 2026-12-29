import type { Box, Drawn, FigureOptions } from "./figure";
import { esc, INK, markup, plain, r2, textWidth, tickText } from "./ink";
import { layNotes } from "./notes";
import { columnAt, contoursOf, rowAt, type Contour, type Levels, type Sheet } from "./plane";
import type { Points } from "./process";
import { roomiest } from "./space";
import { atLeastTwo, stepped } from "./ticks";

/* Two-dimensional NMR spectra as lines of equal height, with a spectrum along each of the two axes. */

/** One spectrum of a figure. Several can lie over each other. */
export interface PlaneSet {
  name: string;
  sheet: Sheet;
  levels: Levels;
  /** For peaks that point up, and for those that point down. */
  color: string;
  under: string;
  /** Leave out the peaks that point down. */
  upOnly?: boolean;
  /** What the two signs mean, as in "CH, CH_{3}" and "CH_{2}". */
  signs?: [string, string];
}

/** A spectrum along an axis. */
export interface Edge extends Points {
  color: string;
  /** Its height goes up to this value. Left out, up to its highest point in view. */
  top?: number;
}

/** The name of a peak, written beside it. */
export interface PlaneSpot {
  x: number;
  y: number;
  text: string;
}

export interface PlaneLayer {
  sets: PlaneSet[];
  /** Over the plot, and to the left of it. */
  over?: Edge;
  beside?: Edge;
  /** Draw the diagonal, where both axes are of the same nucleus. */
  diagonal?: boolean;
  spots: PlaneSpot[];
  /** The upper axis has its lowest value at the bottom, as for diffusion. NMR shifts go the other way. */
  rising?: boolean;
  /** Lines across at these values of the axis upwards, with their names at the right end. */
  marks?: { y: number; text: string; color: string }[];
}

const PT = 72 / 2.54;

/** A line with only the first, last, highest and lowest of the points that fall on one place of the paper. */
function trace(p: Points, place: (x: number) => number, height: (y: number) => number, range: [number, number], put: (a: number, b: number) => string): string {
  let d = "";
  const [lo, hi] = [Math.min(...range), Math.max(...range)];
  let cell = NaN;
  let held: [number, number][] = [];
  const flush = () => {
    if (!held.length) return;
    const [low, high] = held.reduce(([a, b], q) => [q[1] < a[1] ? q : a, q[1] > b[1] ? q : b], [held[0], held[0]]);
    for (const q of [...new Set([held[0], low, high, held[held.length - 1]])].sort((a, b) => held.indexOf(a) - held.indexOf(b))) d += `${d ? "L" : "M"}${put(q[0], height(q[1]))}`;
    held = [];
  };
  for (let i = 0; i < p.x.length; i++) {
    if (p.x[i] < lo || p.x[i] > hi || !Number.isFinite(p.y[i])) continue;
    const at = place(p.x[i]);
    const c = Math.floor(at / 0.12);
    if (c !== cell) flush();
    cell = c;
    held.push([at, p.y[i]]);
  }
  flush();
  return d;
}

/** Which parts of the plot have lines in them, to find space for names and drawings. */
function occupied(a: { left: number; right: number; top: number; bottom: number }): { mark(b: Box): void; busy(b: Box): number } {
  const cell = 2;
  const [nx, ny] = [Math.ceil((a.right - a.left) / cell), Math.ceil((a.bottom - a.top) / cell)];
  const grid = new Uint8Array(nx * ny);
  const span = (from: number, to: number, start: number, n: number): [number, number] => [Math.max(0, Math.floor((from - start) / cell)), Math.min(n - 1, Math.floor((to - start) / cell))];
  return {
    mark(b) {
      const [i0, i1] = span(b.x, b.x + b.width, a.left, nx);
      const [j0, j1] = span(b.y, b.y + b.height, a.top, ny);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) grid[j * nx + i] = 1;
    },
    busy(b) {
      const [i0, i1] = span(b.x, b.x + b.width, a.left, nx);
      const [j0, j1] = span(b.y, b.y + b.height, a.top, ny);
      let sum = 0;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) sum += grid[j * nx + i];
      return sum;
    },
  };
}

export function drawPlane(layer: PlaneLayer, o: FigureOptions): Drawn {
  const [W, H, f] = [o.widthCm * PT, o.heightCm * PT, o.fontPt];
  const small = f * 0.92;
  const [tick, gap, lw] = [f * 0.35, f * 0.3, Math.max(0.5, f / 12)];
  const { sets } = layer;
  const across = (pick: "x" | "y"): [number, number] => {
    const all = sets.flatMap((s) => s.sheet[pick]);
    return all.length ? [Math.min(...all), Math.max(...all)] : [0, 1];
  };
  const ordered = (r: [number, number]): [number, number] => (r[0] === r[1] ? [r[0] - 0.5, r[1] + 0.5] : [Math.min(...r), Math.max(...r)]);
  const [xRange, yRange] = [ordered(o.xRange ?? across("x")), ordered(o.yRange ?? across("y"))];

  /* ---------- where everything goes ---------- */

  const base = H - (tick + gap + small + (o.xLabel ? gap * 1.2 + f * 1.15 : 0) + f * 0.3);
  const tall = layer.over || layer.beside ? Math.min(f * 5.5, Math.min(W, H) * 0.2) : 0;
  const head = Math.max(f * (o.letter ? 1.9 : 0.8), o.insetTop ?? 0);
  const top = layer.over ? Math.max(head, f * 0.5 + tall + f * 0.25) : head;
  const yt = (o.yStep !== undefined && stepped(yRange[0], yRange[1], o.yStep)) || atLeastTwo(yRange[0], yRange[1], Math.max(2, (base - top) / (f * 3.2)), (t) => ((base - top) * t.step) / (yRange[1] - yRange[0]) > small * 1.2);
  const yText = yt.major.map((v) => tickText(v, yt.decimals, yt.step));
  const numbers = tick + gap + Math.max(0, ...yText.map(textWidth)) * small + (o.yLabel ? f * 1.5 : 0) + f * 0.4;
  // a spectrum beside the plot takes the place of the axis, which then goes to the other side
  const onRight = layer.beside !== undefined;
  const left = Math.max(onRight ? f * 0.5 + tall + f * 0.25 : numbers, o.insetLeft ?? 0);
  const xTicks = (width: number) => (o.xStep !== undefined && stepped(xRange[0], xRange[1], o.xStep)) || atLeastTwo(xRange[0], xRange[1], Math.max(2, width / (f * 4)), (t) => (width * t.step) / (xRange[1] - xRange[0]) > small * (0.5 + Math.max(...t.major.map((v) => textWidth(tickText(v, t.decimals, t.step))))));
  // a panel without space for its letters doesn't turn the plot inside out
  const right = Math.max(left + f * 0.5, W - Math.max(onRight ? numbers : f * 1.1, o.insetRight ?? 0));
  const bottom = Math.max(top + f * 0.5, base);
  const xt = xTicks(right - left);
  const px = (x: number) => right - ((x - xRange[0]) / (xRange[1] - xRange[0])) * (right - left);
  const toX = (p: number) => xRange[0] + ((right - p) / (right - left)) * (xRange[1] - xRange[0]);
  const [low, high] = layer.rising ? yRange : [yRange[1], yRange[0]];
  const py = (y: number) => bottom - ((y - low) / (high - low)) * (bottom - top);
  const toY = (p: number) => low + ((bottom - p) / (bottom - top)) * (high - low);
  const area = { left, right, top, bottom };
  const inside = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.min(Math.max(v, lo), hi));

  /* ---------- lines ---------- */

  const id = o.id ?? "";
  const out: string[] = [`<defs><clipPath id="${id}plot"><rect x="${r2(left)}" y="${r2(top)}" width="${r2(right - left)}" height="${r2(bottom - top)}"/></clipPath></defs>`];
  const field = occupied(area);
  const lines: string[] = [];
  const islands: Box[] = [];
  const thick = Math.max(0.3, o.linePt * 0.42);
  const [edgeX, edgeY] = [Math.min(...xRange), Math.min(...yRange)];
  if (layer.diagonal) {
    const [a, b] = [Math.max(edgeX, edgeY), Math.min(xRange[1], yRange[1])];
    if (b > a) lines.push(`<path d="M${r2(px(a))} ${r2(py(a))}L${r2(px(b))} ${r2(py(b))}" stroke="#c4c8ce" stroke-width="0.5"/>`);
  }
  for (const s of sets) {
    const { sheet } = s;
    const place = (i: number, j: number): [number, number] => [px(sheet.x[0] + (i * (sheet.x[1] - sheet.x[0])) / (sheet.nx - 1)), py(sheet.y[0] + (j * (sheet.y[1] - sheet.y[0])) / (sheet.ny - 1))];
    const view = { i: xRange.map((v) => columnAt(sheet, v)), j: yRange.map((v) => rowAt(sheet, v)) };
    const seen = ({ box: [a, b, c, d] }: Contour["loops"][number]) => b >= view.i[0] && a <= view.i[1] && d >= view.j[0] && c <= view.j[1];
    for (const down of [false, true]) {
      if (down && s.upOnly) continue;
      const mine = contoursOf(sheet, s.levels).filter((c) => c.down === down);
      let d = "";
      mine.forEach((c, n) => {
        for (const loop of c.loops) {
          if (!seen(loop)) continue;
          d += outline(loop.points, place);
          if (n) continue;
          const [[x0, y0], [x1, y1]] = [place(loop.box[0], loop.box[2]), place(loop.box[1], loop.box[3])];
          const b = { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) };
          islands.push(b);
          field.mark(b);
        }
      });
      if (d) lines.push(`<path d="${d}" stroke="${esc(down ? s.under : s.color)}" stroke-width="${r2(thick)}"/>`);
    }
  }
  if (o.grid) out.push(`<path d="${xt.major.map((v) => `M${r2(px(v))} ${r2(top)}V${r2(bottom)}`).join("")}${yt.major.map((v) => `M${r2(left)} ${r2(py(v))}H${r2(right)}`).join("")}" stroke="#dfe3e8" stroke-width="0.5" fill="none"/>`);
  const noted = layNotes(o.notes ?? [], { left, right, top, bottom, px, py }, o.linePt, []);
  if (noted.some((n) => n.under)) out.push(`<g clip-path="url(#${id}plot)">${noted.map((n) => n.under).join("")}</g>`);
  const across_ = (layer.marks ?? []).filter((m) => m.y > yRange[0] && m.y < yRange[1]);
  if (across_.length) out.push(`<g fill="none">${across_.map((m) => `<path d="M${r2(left)} ${r2(py(m.y))}H${r2(right)}" stroke="${esc(m.color)}" stroke-width="0.6" stroke-dasharray="2.4 1.8"/>`).join("")}</g>`);
  out.push(`<g class="contours" clip-path="url(#${id}plot)" fill="none" stroke-linejoin="round">${lines.join("")}</g>`);

  /* ---------- the spectra along the axes ---------- */

  for (const [edge, along] of [[layer.over, "x"], [layer.beside, "y"]] as const) {
    if (!edge) continue;
    const range = along === "x" ? xRange : yRange;
    let most = edge.top ?? 0;
    if (edge.top === undefined) for (let i = 0; i < edge.x.length; i++) if (edge.x[i] >= range[0] && edge.x[i] <= range[1] && edge.y[i] > most) most = edge.y[i];
    if (!(most > 0)) continue;
    const foot = f * 0.25;
    // what goes below the baseline, or beyond the space, is cut off
    const reach = (v: number) => Math.min(Math.max((v / most) * (tall - f * 0.2), -foot * 0.8), tall);
    const start = tall * 0.04;
    const d = along === "x" ? trace(edge, px, reach, range, (a, b) => `${r2(a)} ${r2(top - foot - start - b)}`) : trace(edge, py, reach, range, (a, b) => `${r2(left - foot - start - b)} ${r2(a)}`);
    if (d) out.push(`<path class="edge" d="${d}" fill="none" stroke="${esc(edge.color)}" stroke-width="${r2(Math.max(0.4, o.linePt * 0.55))}" stroke-linejoin="round"/>`);
  }

  /* ---------- names, a key and drawings ---------- */

  const taken: Box[] = noted.flatMap((n) => (n.place.box && !n.place.hidden ? [n.place.box] : []));
  const names = across_.map((m) => {
    const width = textWidth(m.text) * small;
    const height = small * 1.1;
    const [first, last] = [right - width - small * 0.5, left + small * 0.5];
    // as far to the right as no peak and no other name is in the way
    const free = (q: Box) => q.y > top && q.y + height < bottom && ![...islands, ...taken].some((p) => p.x < q.x + width + small * 0.2 && p.x + p.width > q.x - small * 0.2 && p.y < q.y + height && p.y + p.height > q.y);
    let b = { x: first, y: py(m.y) - small * 1.15, width, height };
    search: for (let x = first; x >= last; x -= small * 0.5) for (const y of [py(m.y) - small * 1.15, py(m.y) + small * 0.1]) {
      if (!free({ x, y, width, height })) continue;
      b = { x, y, width, height };
      break search;
    }
    taken.push(b);
    return `<text x="${r2(b.x)}" y="${r2(b.y + small * 0.8)}" fill="${esc(m.color)}">${markup(m.text, small)}</text>`;
  });
  if (names.length) out.push(`<g font-size="${r2(small)}">${names.join("")}</g>`);
  out.push(spotNames(layer.spots.filter((s) => s.x >= xRange[0] && s.x <= xRange[1] && s.y >= yRange[0] && s.y <= yRange[1]).map((s) => ({ ...s, x: px(s.x), y: py(s.y) })), small, area, islands, taken));

  const entries = o.legend === "none" ? [] : sets.flatMap((s) => {
    const name = sets.length > 1 ? s.name : "";
    const of = (sign: string) => (name ? `, ${sign}` : sign);
    return s.signs && !s.upOnly ? [{ name, end: of(s.signs[0]), color: s.color }, { name, end: of(s.signs[1]), color: s.under }] : name ? [{ name, end: "", color: s.color }] : [];
  });
  if (entries.length) {
    const line = small * 1.3;
    const room = (right - left) * 0.55;
    const texts = entries.map((e) => {
      // only the name is shortened, never what the colour means
      if (textWidth(e.name + e.end) * small <= room) return e.name + e.end;
      let s = plain(e.name);
      while (s.length > 1 && textWidth(`${s}\u2026${e.end}`) * small > room) s = s.slice(0, -1);
      return `${s.trimEnd()}\u2026${e.end}`;
    });
    const dash = small * 1.1;
    const size = { width: dash + small * 0.4 + Math.max(...texts.map(textWidth)) * small, height: entries.length * line };
    const corners = { tr: [right - small * 0.6 - size.width, top + small * 0.5], tl: [left + small * 0.6, top + small * 0.5], bl: [left + small * 0.6, bottom - small * 0.5 - size.height], br: [right - small * 0.6 - size.width, bottom - small * 0.5 - size.height] } as const;
    const set = corners[o.legend as "tr"];
    const at = set ? { x: set[0], y: set[1] } : roomiest(size, area, field.busy, taken, small);
    taken.push({ ...size, x: at.x, y: at.y });
    out.push(`<g class="key" font-size="${r2(small)}">${entries.map((e, i) => {
      const mid = at.y + (i + 0.5) * line;
      const [rx, ry] = [dash / 2, small * 0.34];
      const ring = (k: number) => `<ellipse cx="${r2(at.x + rx)}" cy="${r2(mid)}" rx="${r2(rx * k)}" ry="${r2(ry * k)}"/>`;
      return `<g fill="none" stroke="${esc(e.color)}" stroke-width="${r2(Math.max(thick, 0.6))}">${ring(0.92)}${ring(0.45)}</g><text x="${r2(at.x + dash + small * 0.4)}" y="${r2(mid + small * 0.35)}">${markup(texts[i], small)}</text>`;
    }).join("")}</g>`);
  }

  const drawings = (o.drawings ?? []).map((d): Box => {
    const [width, height] = [Math.max(d.width, d.name ? textWidth(d.name) * small : 0), d.height + (d.name ? small * 1.35 : 0)];
    const b = d.at ? { width, height, x: inside(left + d.at[0] * (right - left) - width / 2, left, right - width), y: inside(top + d.at[1] * (bottom - top) - height / 2, top, bottom - height) } : roomiest({ width, height }, area, field.busy, taken, small);
    taken.push(b);
    const name = d.name ? `<text x="${r2(width / 2)}" y="${r2(height - small * 0.22)}" text-anchor="middle" font-size="${r2(small)}">${markup(d.name, small)}</text>` : "";
    out.push(`<g class="drawing" transform="translate(${r2(b.x)} ${r2(b.y)})"><g transform="translate(${r2((width - d.width) / 2)} 0)">${d.svg}</g>${name}</g>`);
    return { x: b.x, y: b.y, width, height };
  });
  out.push(...noted.flatMap((n) => n.between ?? []), ...noted.map((n) => n.over));

  /* ---------- the frame ---------- */

  const way = o.frame === "inside" ? -1 : 1;
  const side = onRight ? right : left;
  const outwards = (onRight ? 1 : -1) * way;
  const marks = [
    ...xt.major.map((v) => `M${r2(px(v))} ${r2(bottom)}v${r2(way * tick)}`),
    ...xt.minor.map((v) => `M${r2(px(v))} ${r2(bottom)}v${r2(way * tick * 0.55)}`),
    ...yt.major.map((v) => `M${r2(side)} ${r2(py(v))}h${r2(outwards * tick)}`),
    ...yt.minor.map((v) => `M${r2(side)} ${r2(py(v))}h${r2(outwards * tick * 0.55)}`),
  ].join("");
  out.push(`<path d="M${r2(left)} ${r2(top)}H${r2(right)}V${r2(bottom)}H${r2(left)}Z${marks}" fill="none" stroke="${INK}" stroke-width="${r2(lw)}"/>`);
  const off = (way < 0 ? 0 : tick) + gap;
  out.push(
    `<g font-size="${r2(small)}">`,
    ...xt.major.map((v) => `<text x="${r2(px(v))}" y="${r2(bottom + off + small * 0.76)}" text-anchor="middle">${markup(tickText(v, xt.decimals, xt.step), small)}</text>`),
    ...yt.major.map((v, i) => `<text x="${r2(side + (onRight ? off : -off))}" y="${r2(py(v) + small * 0.35)}"${onRight ? "" : ` text-anchor="end"`}>${markup(yText[i], small)}</text>`),
    `</g>`,
  );
  const fitted = (label: string, middle: number, long: number, from = 0) => {
    const size = Math.min(f, Math.max(f * 0.65, (long - from - f * 0.4) / textWidth(label)));
    const half = (textWidth(label) * size) / 2 + f * 0.2;
    return { size, at: inside(middle, from + half, long - half) };
  };
  if (o.xLabel) {
    const { size, at } = fitted(o.xLabel, (left + right) / 2, W);
    out.push(`<text x="${r2(at)}" y="${r2(H - f * 0.55)}" text-anchor="middle" font-size="${r2(size)}">${markup(o.xLabel, size)}</text>`);
  }
  if (o.yLabel) {
    // the letter of a panel stands over a title on the left
    const { size, at } = fitted(o.yLabel, (top + bottom) / 2, H, o.letter && !onRight ? f * 1.4 : 0);
    out.push(`<text transform="translate(${r2(onRight ? W - f * 0.55 : f * 1.25)} ${r2(at)}) rotate(-90)" text-anchor="middle" font-size="${r2(size)}">${markup(o.yLabel, size)}</text>`);
  }
  if (o.letter) out.push(`<text x="${r2(f * 0.4)}" y="${r2(f * 1.15)}" font-size="${r2(f * 1.15)}" font-weight="bold">${esc(o.letter)}</text>`);
  return { body: out.join(""), geometry: { width: W, height: H, left, right, top, bottom, xRange, yRange: [low, high], toX, px, py, toY, drawings, omitted: [], notes: noted.map((n) => n.place), beside: true } };
}

/** A closed line, without the points that nobody could tell from the one before. */
function outline(points: number[], place: (i: number, j: number) => [number, number]): string {
  let d = "";
  let last: [number, number] | null = null;
  let count = 0;
  for (let k = 0; k < points.length; k += 2) {
    const p = place(points[k], points[k + 1]);
    if (last && Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 0.16) continue;
    d += `${last ? "L" : "M"}${r2(p[0])} ${r2(p[1])}`;
    last = p;
    count++;
  }
  return count > 2 ? `${d}Z` : "";
}

/** Names beside their peaks, clear of other peaks and of each other. One that has to stand further off gets a thin line. */
function spotNames(spots: PlaneSpot[], size: number, a: { left: number; right: number; top: number; bottom: number }, islands: Box[], taken: Box[]): string {
  const hit = (b: Box, list: Box[]) => list.some((t) => b.x < t.x + t.width && b.x + b.width > t.x && b.y < t.y + t.height && b.y + b.height > t.y);
  const parts = spots.map((s) => {
    const own = islands.filter((b) => s.x >= b.x - 1 && s.x <= b.x + b.width + 1 && s.y >= b.y - 1 && s.y <= b.y + b.height + 1).sort((p, q) => p.width * p.height - q.width * q.height)[0] ?? { x: s.x - 2, y: s.y - 2, width: 4, height: 4 };
    const [width, height] = [textWidth(s.text) * size, size * 1.05];
    // a peak that runs far along an axis has its name at its middle
    const around = { x: Math.max(own.x, s.x - size * 1.5), y: Math.max(own.y, s.y - size * 1.5), r: Math.min(own.x + own.width, s.x + size * 1.5), b: Math.min(own.y + own.height, s.y + size * 1.5) };
    let best: { box: Box; cost: number; far: boolean } | null = null;
    for (const off of [size * 0.18, size * 0.9, size * 1.8]) {
      const [l, r, t, b] = [around.x - off - width, around.r + off, around.y - off - height, around.b + off];
      const [cx, cy] = [s.x - width / 2, s.y - height / 2];
      const places: [number, number][] = [[r, cy], [l, cy], [cx, t], [cx, b], [r, t], [l, t], [r, b], [l, b]];
      places.forEach(([x, y], i) => {
        const box = { x, y, width, height };
        const out = x < a.left + 1 || x + width > a.right - 1 || y < a.top + 1 || y + height > a.bottom - 1;
        const cost = (out ? 100 : 0) + (hit(box, taken) ? 60 : 0) + (hit(box, islands) ? 25 : 0) + off / size + i * 0.05;
        if (!best || cost < best.cost) best = { box, cost, far: off > size * 0.5 };
      });
      if (best!.cost < 20) break;
    }
    const { box, far } = best!;
    taken.push(box);
    const [ex, ey] = [Math.min(Math.max(s.x, box.x), box.x + box.width), Math.min(Math.max(s.y, box.y), box.y + box.height)];
    const lead = far ? `<path d="M${r2(s.x)} ${r2(s.y)}L${r2(ex)} ${r2(ey)}" stroke="#8a8a8a" stroke-width="0.4"/>` : "";
    const text = (more: string) => `<text x="${r2(box.x)}" y="${r2(box.y + size * 0.8)}"${more}>${markup(s.text, size)}</text>`;
    return { lead, text: `${text(` stroke="#ffffff" stroke-width="${r2(size * 0.28)}" stroke-linejoin="round"`)}${text("")}` };
  });
  if (!parts.length) return "";
  return `<g class="spots" font-size="${r2(size)}">${parts.map((p) => p.lead).join("")}${parts.map((p) => p.text).join("")}</g>`;
}
