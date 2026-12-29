import { describe, renderBody, wrap, type Box, type Drawn, type FigureOptions, type Series } from "./figure";
import { markOf, partsOf, plateFrame, renderPlate, type Plate } from "./plate";

/* Several plots in one figure: rows of equal panels whose frames line up, with a letter on each. */

export type Letters = "a" | "(a)" | "A" | "none";

export interface Panel {
  series: Series[];
  options: FigureOptions;
  /** A micrograph takes the place of the plot. */
  plate?: Plate;
  /** As wide as the whole figure, in a row of its own. */
  wide?: boolean;
  /** Drawn small inside the panel before it, instead of beside it. */
  inset?: Inset;
}

export interface Inset {
  /** Its width as a share of that of the panel it is in. */
  size: number;
  /** Where its middle is, as shares of the plot's width and height. Left out, it goes where it covers no data. */
  at?: [number, number];
  /** Its height over its width. */
  ratio?: number;
}

export interface Layout {
  widthCm: number;
  /** Height of a panel in one column over its width. */
  ratio: number;
  columns: number;
  letters: Letters;
  fontPt: number;
}

const PT_PER_CM = 72 / 2.54;
/** Space between panels, in letter heights. The panels have margins of their own. */
const GAP = 0.7;

/** The letter of a panel in a caption, which has one even where the figure doesn't. */
export const letterOf = (i: number, letters: Letters): string => String.fromCharCode((letters === "A" ? 65 : 97) + (i % 26));
export const letterOn = (i: number, letters: Letters): string | undefined => (letters === "none" ? undefined : letters === "(a)" ? `(${letterOf(i, letters)})` : letterOf(i, letters));

/** The size of one panel as it stands in the figure. */
export function panelSize(l: Layout, wide = false): { widthCm: number; heightCm: number } {
  const gap = (GAP * l.fontPt) / PT_PER_CM;
  const one = (l.widthCm - (l.columns - 1) * gap) / l.columns;
  return { widthCm: wide ? l.widthCm : one, heightCm: one * l.ratio };
}

/** The row and the column of each panel that stands on its own. */
function placesOf(panels: Pick<Panel, "wide">[], columns: number): { row: number; column: number }[] {
  let [row, column] = [0, 0];
  return panels.map((p) => {
    if ((p.wide && column > 0) || column >= columns) [row, column] = [row + 1, 0];
    const at = { row, column };
    column = p.wide ? columns : column + 1;
    return at;
  });
}

/** How high the whole figure is, in cm. */
export function figureHeight(all: Pick<Panel, "wide" | "inset">[], l: Layout): number {
  const hosts = hostsOf(all);
  const own = all.filter((_, i) => hosts[i] < 0);
  const columns = own.length === 1 ? 1 : l.columns;
  const rows = (placesOf(own, columns).at(-1)?.row ?? 0) + 1;
  return rows * panelSize({ ...l, columns }).heightCm + ((rows - 1) * GAP * l.fontPt) / PT_PER_CM;
}

/** Letters in an inset are smaller than those around it, but still legible. */
export const insetFont = (fontPt: number): number => Math.max(fontPt * 0.85, Math.min(fontPt, 5));

/** The size of an inset in a panel this wide. */
export const insetSize = (i: Inset, widthCm: number, ratio = 0.76): { widthCm: number; heightCm: number } => ({ widthCm: widthCm * i.size, heightCm: widthCm * i.size * (i.ratio ?? ratio) });

/** The usual size of an inset. A new one is no smaller than this share, this many cm, and this many points between its axes, so that it can be read. */
export const INSET = 0.42;
const LEAST = { share: 0.28, cm: 2.6, between: 34 };

/** The size for the inset at place `i` when it is new: the largest, up to the usual one, that hides nothing while the axis around it stays as it is. */
export function sizeOfNew(all: Panel[], i: number, l: Layout): number {
  const hosts = hostsOf(all);
  const { widthCm, heightCm } = panelSize(l, all[hosts[i]].wide);
  const others = all.filter((_, k) => k === hosts[i] || (hosts[k] === hosts[i] && k !== i));
  const drawn = (more: Panel[]) => renderPanels([...others, ...more], { ...l, widthCm, ratio: heightCm / widthCm, columns: 1 });
  const axis = (f: Figure) => f.panels[0]?.geometry.yRange.join();
  const alone = axis(drawn([]));
  let best = INSET;
  for (let size = INSET; size === INSET || size >= Math.max(LEAST.share, LEAST.cm / widthCm); size = Number((size - 0.02).toFixed(2))) {
    const f = drawn([{ ...all[i], inset: { ...all[i].inset, size } }]);
    const own = f.panels.at(-1)?.geometry;
    if (size < INSET && own && own.right - own.left < LEAST.between) break;
    best = size;
    if (!f.boxes.at(-1)!.hits && axis(f) === alone) break;
  }
  return best;
}

/** The panel that each one is drawn in, or -1 for those that stand on their own. The first always does. */
export function hostsOf(panels: Pick<Panel, "inset">[]): number[] {
  let host = 0;
  return panels.map((p, i) => (p.inset && i ? host : ((host = i), -1)));
}

/** Which letter a panel has, counting only those that stand on their own. An inset has that of the panel around it. */
export const placeOf = (panels: Pick<Panel, "inset">[], i: number): number => panels.slice(1, i + 1).filter((p) => !p.inset).length;

export interface Figure {
  svg: string;
  widthCm: number;
  heightCm: number;
  /** Its size in points, and where each panel is. */
  width: number;
  height: number;
  /** `hits` is above 0 for an inset that covers something of the plot around it. */
  boxes: (Box & { hits?: number })[];
  /** Where the plot or picture is in each that stands on its own, and in that around it for an inset. */
  areas: Box[];
  /** What was drawn in each. A micrograph has no axes. */
  panels: (Drawn | null)[];
}

export function renderPanels(all: Panel[], l: Layout): Figure {
  const hosts = hostsOf(all);
  /** Those that stand on their own, and where they are among all. */
  const own = all.flatMap((_, i) => (hosts[i] < 0 ? [i] : []));
  const lone = own.length === 1;
  if (lone) l = { ...l, columns: 1, letters: "none" };
  // a panel that shows a part of a picture is marked on the one that shows more of it
  for (const [part, whole] of partsOf(all.map((p) => p.plate), hosts)) {
    const name = hosts[part] < 0 ? (letterOn(placeOf(all, part), l.letters) ?? "") : "";
    all = all.map((p, i) => (i === whole ? { ...p, options: { ...p.options, notes: [...(p.options.notes ?? []), markOf(all[part].plate!.crop, name, (hosts[whole] < 0 ? l.fontPt : insetFont(l.fontPt)) * 0.92)] } } : p));
  }
  const small = all.map((p, i): (Drawn & { svg: string; width: number; height: number }) | null => {
    if (hosts[i] < 0) return null;
    const size = insetSize(p.inset!, panelSize(l, all[hosts[i]].wide).widthCm, l.ratio);
    const o: FigureOptions = { ...p.options, ...size, fontPt: insetFont(l.fontPt), background: false, letter: undefined, id: `p${i}-` };
    const drawn = p.plate ? { ...renderPlate(p.plate, o), geometry: null as never } : renderBody(p.series, o);
    const [width, height] = [size.widthCm * PT_PER_CM, size.heightCm * PT_PER_CM];
    return { ...drawn, width, height, svg: `<rect width="${width.toFixed(2)}" height="${height.toFixed(2)}" fill="#ffffff"/>${drawn.body}${p.plate ? `<rect width="${width.toFixed(2)}" height="${height.toFixed(2)}" fill="none" stroke="#ffffff" stroke-width="${(insetFont(l.fontPt) / 5).toFixed(2)}"/>` : ""}` };
  });
  const within = (host: number) => all.flatMap((_, i) => (hosts[i] === host ? [i] : []));
  const panels = own.map((k): Panel => ({ ...all[k], options: { ...all[k].options, drawings: [...(all[k].options.drawings ?? []), ...within(k).map((i) => ({ svg: small[i]!.svg, width: small[i]!.width, height: small[i]!.height, at: all[i].inset!.at }))] } }));
  const gap = GAP * l.fontPt;
  const places = placesOf(panels, l.columns);
  const size = panelSize(l);
  const [w, h] = [size.widthCm * PT_PER_CM, size.heightCm * PT_PER_CM];
  const options = panels.map((p, i): FigureOptions => ({ ...p.options, ...panelSize(l, p.wide), background: false, letter: letterOn(i, l.letters), id: `p${own[i]}-` }));

  // frames in one column share their left and right sides; a key that stands outside the frame keeps its space to itself
  const first = panels.map((p, i) => (p.plate ? null : renderBody(p.series, options[i])));
  const inset = (i: number) => first[i]!.geometry.width - first[i]!.geometry.right;
  const tight = (i: number) => !first[i]!.geometry.beside;
  const [left, right, top] = [new Map<number, number>(), new Map<number, number>(), new Map<number, number>()];
  const end = (i: number) => (panels[i].wide ? l.columns - 1 : places[i].column);
  panels.forEach((_, i) => {
    if (!first[i]) return;
    left.set(places[i].column, Math.max(left.get(places[i].column) ?? 0, first[i]!.geometry.left));
    if (tight(i)) right.set(end(i), Math.max(right.get(end(i)) ?? 0, inset(i)));
    // those in one row begin at the same height, also where one has a scale along its top
    if (!first[i]!.geometry.solid) top.set(places[i].row, Math.max(top.get(places[i].row) ?? 0, first[i]!.geometry.top));
  });
  const drawn = panels.map((p, i) => (p.plate ? null : renderBody(p.series, { ...options[i], insetLeft: left.get(places[i].column), insetRight: tight(i) ? right.get(end(i)) : undefined, insetTop: top.get(places[i].row) })));

  const boxes = panels.map((p, i): Box => ({ x: places[i].column * (w + gap), y: places[i].row * (h + gap), width: p.wide ? l.widthCm * PT_PER_CM : w, height: h }));
  const height = figureHeight(all, l) * PT_PER_CM;
  const whole = { widthCm: l.widthCm, heightCm: height / PT_PER_CM, background: true };
  const width = l.widthCm * PT_PER_CM;
  /** Where everything is, in the order it was given. */
  const placed: Figure["boxes"] = [];
  const areas: Box[] = [];
  const area = (i: number, g: { left: number; right: number; top: number; bottom: number }) => {
    for (const k of [own[i], ...within(own[i])]) areas[k] = { x: boxes[i].x + g.left, y: boxes[i].y + g.top, width: g.right - g.left, height: g.bottom - g.top };
  };
  const body = drawn.map((d, i) => {
    placed[own[i]] = boxes[i];
    const inside = within(own[i]);
    const at = (k: number, b: Box) => (placed[inside[k]] = { ...b, x: boxes[i].x + b.x, y: boxes[i].y + b.y });
    let more = "";
    let body: string;
    if (d) {
      body = d.body;
      area(i, d.geometry);
      inside.forEach((_, k) => at(k, d.geometry.drawings[(all[own[i]].options.drawings?.length ?? 0) + k]));
    } else {
      // a picture has no empty places, so an inset goes in its top right corner
      const plate = panels[i].plate!;
      const g = plateFrame(options[i], plate.room);
      area(i, g);
      const over = inside.map((n, k) => {
        const { width, height } = small[n]!;
        const [x, y] = all[n].inset!.at ?? [1, 0];
        const b = { width, height, x: Math.min(Math.max(g.left + x * (g.right - g.left) - width / 2, g.left), g.right - width), y: Math.min(Math.max(g.top + y * (g.bottom - g.top) - height / 2, g.top), g.bottom - height) };
        at(k, b);
        more += `<g class="drawing" transform="translate(${b.x.toFixed(2)} ${b.y.toFixed(2)})">${small[n]!.svg}</g>`;
        return b;
      });
      body = renderPlate(plate, options[i], over).body;
    }
    return `<g transform="translate(${boxes[i].x.toFixed(2)} ${boxes[i].y.toFixed(2)})">${body}${more}</g>`;
  }).join("");
  const title = all.map((p, i) => `${hosts[i] < 0 ? (lone ? "" : `(${letterOf(placeOf(all, i), l.letters)}) `) : "Inset: "}${p.plate ? p.plate.title : describe(p.series, p.options)}`).join("; ");
  const shown: (Drawn | null)[] = all.map((p, i) => (hosts[i] < 0 ? drawn[own.indexOf(i)] : p.plate ? null : small[i]));
  return { svg: wrap(body, whole, width, height, title), widthCm: whole.widthCm, heightCm: whole.heightCm, width, height, boxes: placed, areas, panels: shown };
}
