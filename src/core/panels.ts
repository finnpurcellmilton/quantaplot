import { describe, renderBody, wrap, type Box, type Drawn, type FigureOptions, type Series } from "./figure";
import { renderPlate, type Plate } from "./plate";

/* Several plots in one figure: rows of equal panels whose frames line up, with a letter on each. */

export type Letters = "a" | "(a)" | "A" | "none";

export interface Panel {
  series: Series[];
  options: FigureOptions;
  /** A micrograph takes the place of the plot. */
  plate?: Plate;
  /** As wide as the whole figure, in a row of its own. */
  wide?: boolean;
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

export interface Figure {
  svg: string;
  widthCm: number;
  heightCm: number;
  /** Its size in points, and where each panel is. */
  width: number;
  height: number;
  boxes: Box[];
  /** What was drawn in each. A micrograph has no axes. */
  panels: (Drawn | null)[];
}

export function renderPanels(panels: Panel[], l: Layout): Figure {
  const gap = GAP * l.fontPt;
  const places: { row: number; column: number }[] = [];
  let [row, column] = [0, 0];
  for (const p of panels) {
    if ((p.wide && column > 0) || column >= l.columns) [row, column] = [row + 1, 0];
    places.push({ row, column });
    column = p.wide ? l.columns : column + 1;
  }
  const size = panelSize(l);
  const [w, h] = [size.widthCm * PT_PER_CM, size.heightCm * PT_PER_CM];
  const options = panels.map((p, i): FigureOptions => ({ ...p.options, ...panelSize(l, p.wide), background: false, letter: letterOn(i, l.letters), id: `p${i}-` }));

  // frames in one column share their left and right sides; a key that stands outside the frame keeps its space to itself
  const first = panels.map((p, i) => (p.plate ? null : renderBody(p.series, options[i])));
  const inset = (i: number) => first[i]!.geometry.width - first[i]!.geometry.right;
  const tight = (i: number) => inset(i) < 4 * l.fontPt;
  const [left, right] = [new Map<number, number>(), new Map<number, number>()];
  const end = (i: number) => (panels[i].wide ? l.columns - 1 : places[i].column);
  panels.forEach((_, i) => {
    if (!first[i]) return;
    left.set(places[i].column, Math.max(left.get(places[i].column) ?? 0, first[i]!.geometry.left));
    if (tight(i)) right.set(end(i), Math.max(right.get(end(i)) ?? 0, inset(i)));
  });
  const drawn = panels.map((p, i) => (p.plate ? null : renderBody(p.series, { ...options[i], insetLeft: left.get(places[i].column), insetRight: tight(i) ? right.get(end(i)) : undefined })));

  const boxes = panels.map((p, i): Box => ({ x: places[i].column * (w + gap), y: places[i].row * (h + gap), width: p.wide ? l.widthCm * PT_PER_CM : w, height: h }));
  const rows = (places.at(-1)?.row ?? 0) + 1;
  const height = rows * h + (rows - 1) * gap;
  const whole = { widthCm: l.widthCm, heightCm: height / PT_PER_CM, background: true };
  const width = l.widthCm * PT_PER_CM;
  const body = drawn.map((d, i) => `<g transform="translate(${boxes[i].x.toFixed(2)} ${boxes[i].y.toFixed(2)})">${d ? d.body : renderPlate(panels[i].plate!, options[i]).body}</g>`).join("");
  const title = panels.map((p, i) => `(${letterOf(i, l.letters)}) ${p.plate ? p.plate.title : describe(p.series, p.options)}`).join("; ");
  return { svg: wrap(body, whole, width, height, title), widthCm: whole.widthCm, heightCm: whole.heightCm, width, height, boxes, panels: drawn };
}
