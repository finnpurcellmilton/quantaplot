import type { XUnit } from "./types";
import { atLeastTwo, CLOSE, logTicks, stepped, uneven } from "./ticks";
import { blankOutside, valueAt } from "./process";
import { convertX, isPhoton } from "./units";
import type { BarFill, GivenError } from "./bars";
import { fitNames, layNames, type NameRow, type Shortened } from "./names";
import { brightness, legible, wavelengthColor } from "./palette";
import { layNotes, type FigureNote, type NotePlace } from "./notes";
import { axisText, esc, FONT, INK, logTexts, markup, number, plain, r2, textWidth } from "./ink";
import { drawBar, drawMap, drawSpots, measureBar, type MapLayer } from "./map";
import { drawPlane, type PlaneLayer } from "./planedraw";
import { drawScene, type Scene } from "./scene";
import { roomiest } from "./space";

export { textWidth, writing } from "./ink";

export interface Series {
  label: string;
  color: string;
  dash: string;
  x: Float64Array;
  y: Float64Array;
  /** How far it was moved up to stand clear of the others. */
  shift?: number;
  /** The parts whose heights the axis is fitted to, where readings beside them are only noise. Those run out of the frame. */
  counts?: [number, number][];
  /** Higher readings don't make the axis longer. They run out of the frame. A logarithmic axis has space for them. */
  upTo?: number;
  /** Lines are cut off at this height, so that a tall one doesn't run through the trace above. */
  lid?: number;
  /** Left out of the key, because a label on the curve says what it is. */
  unnamed?: boolean;
  /** Drawn as columns this wide, which stand on zero with their left sides at `x`. */
  columns?: number;
  /** Drawn as a coloured area down to zero. */
  fill?: boolean;
  /** Drawn as points, with or without the line through them. */
  marks?: "points" | "both";
  /** How far error bars reach to either side of each point, and what that is, where it isn't the standard deviation. */
  spread?: Float64Array;
  shows?: GivenError | "given";
  /** What each point is, for reading it off. */
  names?: string[];
  /** Measured on the vertical axis on the right. */
  right?: boolean;
  /** Width of the line in points, where it isn't that of the others. */
  width?: number;
  /** Circle, square, triangle or diamond. Left out, each series gets another one. */
  shape?: number;
  /** Points are rings and not filled. */
  hollow?: boolean;
  /** The area under the line is tinted. */
  shade?: boolean;
  /** The tint reaches down to these heights and not to zero, as for a line that stands on a background. */
  over?: Float64Array;
  /** One way of a curve that runs back: which curve, whether it was recorded from right to left, and which time round. */
  way?: { of: number | string; down?: boolean; cycle?: number };
  /** Written after the name in the key, however much that is shortened. */
  suffix?: string;
  /** Where error bars end, for a series that was moved to the scale of the other axis. */
  reach?: { low: Float64Array; high: Float64Array };
  /** Drawn as bars around `x`, this wide, which begin at `base` and end at `y`. */
  bars?: { width: number; base: Float64Array; fill: BarFill; stacked: boolean };
  /** A colour for each bar. */
  tints?: string[];
  /** Single measurements, drawn small over what is made from them. */
  dots?: { x: Float64Array; y: Float64Array };
  /** Written over each point or bar, or in the bar where they are stacked. */
  texts?: string[];
  /** What else is known of each point, for the table that is saved: the frequency of an impedance. */
  beside?: { name: string; title: string; values: Float64Array };
}

/** How the frame is drawn: closed with its marks outside or inside, or the axes alone, or only the horizontal one. */
export type FrameStyle = "box" | "inside" | "axes" | "line";

/** A part of a trace and the area under it, marked under the trace as in NMR spectra. */
export interface Span {
  from: number;
  to: number;
  /** The area as a number. */
  text: string;
  /** Which of the series it belongs to. */
  of: number;
  /** Draw the line that rises with the area as well. */
  curve?: boolean;
}

/** A short name written on a curve, such as the position of a peak. */
export interface FigureLabel {
  x: number;
  y: number;
  text: string;
  /** Under the point, for a trough. */
  below?: boolean;
  /** Written upwards, as in infrared spectra, where bands crowd together. */
  upright?: boolean;
  /** Which of the series it belongs to. */
  of?: number;
  /** On whichever side of its point there is nothing else, and left out where there is no such side. */
  around?: boolean;
  color?: string;
  /** How much it matters. Where upright labels crowd, those that matter least are left out. */
  weight?: number;
}

/** Something drawn inside the plot, such as a molecule. Lengths are in points. */
export interface FigureDrawing {
  svg: string;
  width: number;
  height: number;
  /** Written underneath. */
  name?: string;
  /** Where its middle is, as shares of the plot's width and height. Left out, it goes where there is space. */
  at?: [number, number];
}

export type LegendPlace = "auto" | "along" | "tl" | "tr" | "bl" | "br" | "out" | "none";

export interface FigureOptions {
  widthCm: number;
  heightCm: number;
  fontPt: number;
  linePt: number;
  /** Points keep their size where they lie on each other, as they did until version 0.34. */
  largePoints?: boolean;
  xLabel: string;
  yLabel: string;
  /** Titles that somebody typed, which stay as they are. The others get the power of ten that the numbers need. */
  typed?: { x: boolean; y: boolean; right: boolean };
  xUnit: XUnit;
  /** Leave out to fit the data. */
  xRange?: [number, number];
  yRange?: [number, number];
  xReverse: boolean;
  /** A logarithmic horizontal axis, for sizes and for delays that run over many powers of ten. */
  xLog?: boolean;
  yLog: boolean;
  /** One unit is as long across as it is up, as for an impedance in its plane. An axis that has to run over more gets it at its far end, or at both for a part that somebody chose. */
  equal?: "end" | "both";
  /** The numbers on both axes are divided by this where they aren\u2019t logarithmic, such as 1000 for k\u03a9. */
  per?: number;
  /** Fit the vertical axis to the data instead of starting it at zero. */
  yFit?: boolean;
  /** Start at zero even where all is points, because they are readings of a spectrum or an isotherm. */
  yZero?: boolean;
  /** The lowest and highest values worth showing, when noise runs far beyond them. */
  yData?: [number, number];
  /** Numbers stop here, although the axis can go on to make space for labels: a transmittance can't be 125%. */
  yLimits?: [number, number];
  /** Leave the numbers off the vertical axis, because the traces were moved apart. */
  yBare?: boolean;
  legend: LegendPlace;
  /** A thin strip above the x axis in the colours of visible light. */
  strip: boolean;
  background: boolean;
  labels?: FigureLabel[];
  drawings?: FigureDrawing[];
  /** Where the lines of known crystals are, as rows of sticks under the plot. */
  references?: Reference[];
  /** How far the data lie from a fit, in standard deviations, drawn in a strip under the plot. A few separate points get a stick each. */
  residuals?: { x: Float64Array; y: Float64Array; sticks?: boolean };
  /** A letter above the top left corner, for one panel of several. */
  letter?: string;
  /** The least space beside the plot, in points, so that the frames of panels line up. */
  insetLeft?: number;
  insetRight?: number;
  /** Put before every id, because panels share one document. */
  id?: string;
  /** Heights in colour, which fill the plot under everything else. The two ranges are then those of the map. */
  map?: MapLayer;
  /** Heights in three dimensions, which take the place of the plot. */
  scene?: Scene;
  /** Two-dimensional NMR spectra, which take the place of the plot too. The two ranges are then those of their axes. */
  plane?: PlaneLayer;
  /** What the figure shows, for those who can't see it. Left out, the axes and traces say it. */
  title?: string;
  /** The vertical axis on the right, for the series that say so. It counts once other series are on the left. */
  right?: { label: string; range?: [number, number]; /** Whether it is logarithmic, where that isn\u2019t so for both. */ log?: boolean; /** Write both axes in the colours of their traces, if each has one. */ tint?: boolean };
  /** A second scale along the top, in another unit of the same axis or as the spacing d. */
  above?: { unit: XUnit | "d" | "um"; label: string; /** Of the X-rays, in \u00c5. */ wavelength?: number };
  /** A part of the horizontal axis that is left out. */
  gap?: [number, number];
  /** The steps between numbers, where the user chose them. */
  xStep?: number;
  yStep?: number;
  frame?: FrameStyle;
  grid?: boolean;
  /** Text, arrows and the like that the user put on it. */
  notes?: FigureNote[];
  /** The least space over the plot, in points, so that the frames of panels line up. */
  insetTop?: number;
  /** Names along the horizontal axis instead of numbers. The first one stands at 1. */
  names?: string[];
  /** Areas under parts of the traces. An empty list says that there can be some, as in an NMR spectrum. */
  spans?: Span[];
  /** Thin lines in the colour of a series, such as those under the peaks of a chromatogram. */
  unders?: Under[];
}

/** Lines through these places, which belong to one of the series. */
export interface Under {
  of: number;
  paths: [number, number][][];
}

/** The lines of one crystal. */
export interface Reference {
  name: string;
  color: string;
  /** `height` is a share of that of the strongest line, and `text` says which planes it comes from. */
  lines: { x: number; height: number; text: string }[];
}

/** Where the plot area is, in points, for the pointer layer on screen. */
export interface Geometry {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  xRange: [number, number];
  yRange: [number, number];
  toX(px: number): number;
  px(x: number): number;
  py(y: number): number;
  /** The value on the vertical axis, on the left, at a place on the paper. */
  toY?(p: number): number;
  /** Where each drawing went. `hits` is above 0 for one that covers something. */
  drawings: (Box & { hits?: number })[];
  /** Labels on the traces. */
  labels?: Box[];
  /** Upright labels that there was no space for. */
  omitted: string[];
  /** Labels at readings that run out of the frame, which went with them. */
  beyond?: string[];
  /** What was done to names that are too long, in the key, on the traces or along the axis. `missing` had no space at all. */
  names?: (Shortened & { missing?: number })[];
  /** Drawn in three dimensions, so a place on the paper isn't one on the axes. */
  solid?: boolean;
  /** What the axis on the right runs over, where there is one. */
  yRight?: [number, number];
  /** Which of the vertical axes are logarithmic, left and right. */
  logs?: [boolean, boolean];
  /** Where each note went. */
  notes?: NotePlace[];
  /** A key or a bar of colours takes up the space on the right. */
  beside?: boolean;
  /** The part of the horizontal axis that was left out. */
  gone?: [number, number];
}

/**
 * The highest place of a curve inside the frame, on the paper. Where a curve runs out of the frame, its highest point is outside, so one that
 * stays inside goes first.
 */
export function highestIn(series: readonly Series[], g: Geometry): [number, number] | null {
  let cut: [number, number] | null = null;
  for (const s of series) {
    let top: [number, number] | null = null;
    let leaves = false;
    for (let i = 0; i < s.x.length && !s.right; i++) {
      if (!(s.x[i] >= g.xRange[0] && s.x[i] <= g.xRange[1]) || (g.gone && s.x[i] > g.gone[0] && s.x[i] < g.gone[1])) continue;
      const y = g.py(s.y[i]);
      if (y < g.top - 0.5) leaves = true;
      else if (y < g.bottom + 0.5 && !(top && top[1] <= y)) top = [g.px(s.x[i]), y];
    }
    if (top && !leaves) return top;
    cut ??= top;
  }
  return cut;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const PT_PER_CM = 72 / 2.54;
function extent(series: Series[], pick: "x" | "y", within?: [number, number], positive = false): [number, number] | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of series) {
    for (let i = 0; i < s.x.length; i++) {
      if (within && (s.x[i] + (s.columns ?? 0) < within[0] || s.x[i] > within[1])) continue;
      const v = s[pick][i];
      if (positive && !(v > 0)) continue;
      const bar = pick === "y" && !positive && (s.marks || s.bars) ? s.spread?.[i] || 0 : 0;
      if (v - bar < lo) lo = v - bar;
      if (v + bar > hi) hi = v + bar;
      if (pick === "x" && s.columns) hi = Math.max(hi, v + s.columns);
    }
    if (pick === "y" && s.dots) for (const v of s.dots.y) if (!positive || v > 0) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
  }
  return lo <= hi ? [lo, hi] : null;
}

/** The range of a vertical axis. Points far from zero would lie in a thin strip of it, so they are fitted, unless the axis has to begin at `zero`. */
export function autoY(series: Series[], xRange: [number, number], log: boolean, fit = false, data?: [number, number], zero = false): [number, number] {
  const e = data && !log ? data : extent(series, "y", xRange, log);
  if (!e) return log ? [1, 10] : [0, 1];
  // less than a power of ten fills the plot as well
  if (log) return [e[0] * 0.8, Math.max(e[1] * (e[1] < e[0] * 10 ? 1.2 : 1.5), e[0] * 2)];
  const [lo, hi] = e;
  if (lo === hi) return lo === 0 ? [0, 1] : [Math.min(0, lo * 1.1), Math.max(0, hi * 1.1)];
  if (fit) return [lo - (hi - lo) * 0.06, hi + (hi - lo) * 0.06];
  if (!zero && (lo > hi / 3 || hi < lo / 3) && series.every((s) => s.marks && !s.bars)) return [lo - (hi - lo) * 0.08, hi + (hi - lo) * 0.08];
  const pad = (hi - Math.min(lo, 0)) * 0.06;
  // a point at zero would lie half under the frame
  if (lo >= 0 && series.some((s) => s.marks && s.y.some((y) => y < 0.03 * hi))) return [-pad * 0.75, hi + pad];
  return [lo >= 0 ? 0 : lo - pad, hi <= 0 ? pad : hi + pad];
}

/**
 * Draw a figure at its printed size. The same string is shown on screen and written to file,
 * so what you see is what the journal gets. All lengths are in points.
 */
export function renderFigure(series: Series[], o: FigureOptions): { svg: string; geometry: Geometry } {
  const { body, geometry } = renderBody(series, o);
  return { svg: wrap(body, o, geometry.width, geometry.height, describe(series, o)), geometry };
}

/** The same without the document around it, for putting several into one. */
export const renderBody = (series: Series[], o: FigureOptions): Drawn => (o.scene ? drawScene(o.scene, o) : o.plane ? drawPlane(o.plane, o) : draw(series.map((s) => thinned(s, o)), o, 0));

/** The width in points of a stretch of the axis in which nobody can tell one point from another. */
const HAIR = 0.1;

/**
 * A trace with far more points than the figure has places for, such as an NMR spectrum, with only the first, last, highest
 * and lowest of those that fall on one place. It looks the same and takes a small part of the time and space.
 */
function thinned(s: Series, o: Pick<FigureOptions, "xRange" | "widthCm" | "xLog">): Series {
  const n = s.x.length;
  const places = Math.ceil((o.widthCm * PT_PER_CM) / HAIR);
  if (n < 5 * places || s.marks || s.columns || s.bars || s.spread || s.names) return s;
  const [a, b] = o.xLog ? (o.xRange?.every((v) => v > 0) ? o.xRange : [s.x.find((v) => v > 0) ?? 1, s.x[n - 1]]) : (o.xRange ?? [s.x[0], s.x[n - 1]]);
  let first = 0;
  let last = n - 1;
  while (first < n - 1 && s.x[first + 1] < a) first++;
  while (last > 0 && s.x[last - 1] > b) last--;
  if (last - first < 5 * places) return s;
  const keep: number[] = [];
  const placeOf = o.xLog ? (i: number) => Math.floor((Math.log(s.x[i] / a) / Math.log(b / a)) * places) : (i: number) => Math.floor(((s.x[i] - a) / (b - a)) * places);
  for (let i = first; i <= last; ) {
    const place = placeOf(i);
    let [low, high, end] = [i, i, i];
    for (; end < last && placeOf(end + 1) === place; end++) {
      if (!(s.y[end + 1] >= s.y[low])) low = end + 1;
      if (!(s.y[end + 1] <= s.y[high])) high = end + 1;
    }
    keep.push(...[...new Set([i, low, high, end])].sort((p, q) => p - q));
    i = end + 1;
  }
  return { ...s, x: Float64Array.from(keep, (i) => s.x[i]), y: Float64Array.from(keep, (i) => s.y[i]) };
}

export interface Drawn {
  body: string;
  geometry: Geometry;
}

/** How many of the readings in view have no place on a logarithmic axis. A point or a bar at zero would be gone without a word. */
export function offLog(series: readonly Series[], o: Pick<FigureOptions, "xLog" | "yLog" | "xRange">): number {
  const [from, to] = o.xRange ?? [-Infinity, Infinity];
  const off = (x: number, y: number) => Number.isFinite(y) && ((o.xLog && x <= 0) || (o.yLog && y <= 0 && x >= from && x <= to));
  return series.reduce((n, s) => n + s.x.filter((x, i) => off(x, s.y[i])).length, 0);
}

export const describe = (series: Series[], o: Pick<FigureOptions, "xLabel" | "yLabel" | "title">): string => plain(o.title ?? `${o.yLabel} against ${o.xLabel}: ${series.map((s) => s.label).join(", ")}`);

/** A document for drawings that measure `width` × `height` points. */
export function wrap(body: string, o: Pick<FigureOptions, "widthCm" | "heightCm" | "background">, width: number, height: number, title: string): string {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${r2(o.widthCm)}cm" height="${r2(o.heightCm)}cm" viewBox="0 0 ${r2(width)} ${r2(height)}" font-family="${FONT}" fill="${INK}">`,
    `<title>${esc(title)}</title>`,
    o.background ? `<rect width="${r2(width)}" height="${r2(height)}" fill="#ffffff"/>` : "",
    body,
    `</svg>`,
  ].join("");
}

/** Whether a logarithmic axis has numbers that would be long. */
const isLong = ([lo, hi]: [number, number], most = 2e5): boolean => hi >= most || lo < 5e-4 || (hi >= 1e5 && hi / lo > 1e5);

/** The only colour of these, if they have one. */
const oneColor = (list: Series[]): string | null => (list.length && list.every((s) => s.color === list[0].color) ? list[0].color : null);

/** `room` and `low` are the shares of the height kept clear above and below the data for the key and labels, and `even` has the ranges for scales that are equal. */
/** `keyed` is the key where its place was found already. */
function draw(given: Series[], o: FigureOptions & { keyed?: Key }, room: number, low = 0, even?: { x: [number, number]; y: [number, number]; round: number }): Drawn {
  const two = o.right !== undefined && given.some((s) => s.right) && given.some((s) => !s.right);
  const tints = two && o.right!.tint ? [oneColor(given.filter((s) => !s.right)), oneColor(given.filter((s) => s.right))] : [null, null];
  const tinted = tints[0] !== null && tints[1] !== null && tints[0] !== tints[1];
  /** The vertical axes only make space for the key or for labels while nobody has set them. */
  const fixed = o.yRange !== undefined || (two && o.right!.range !== undefined);
  let series = given;
  const W = o.widthCm * PT_PER_CM;
  const H = o.heightCm * PT_PER_CM;
  const f = o.fontPt;
  const small = f * 0.92;

  const xLog = o.xLog === true && !o.names;
  /** Places along the axis go by these numbers, which are the logarithms on a logarithmic axis. */
  const lx = xLog ? Math.log10 : (v: number) => v;
  const unlx = xLog ? (v: number) => 10 ** v : (v: number) => v;
  let xRange = o.xRange ?? extent(given, "x", undefined, xLog) ?? [0, 1];
  // a logarithmic axis has no place for zero
  if (xLog && !(xRange[0] > 0)) xRange = [Math.min(extent(given, "x", undefined, true)?.[0] ?? 1, xRange[1] > 0 ? xRange[1] / 10 : 1), xRange[1] > 0 ? xRange[1] : 10];
  // points stand clear of the frame, where a line would run into it
  if (!o.xRange && given.some((s) => s.marks)) {
    const [a, b] = xRange.map(lx);
    xRange = [unlx(a - (b - a) * 0.045), unlx(b + (b - a) * 0.045)];
  }
  if (xRange[0] === xRange[1]) xRange = xLog ? [xRange[0] / 2, xRange[1] * 2] : [xRange[0] - 0.5, xRange[1] + 0.5];
  if (even) xRange = even.x;
  const [x0, x1] = xRange.map(lx);
  const cut = o.gap && o.gap[0] > xRange[0] && o.gap[1] < xRange[1] && o.gap[0] < o.gap[1] ? o.gap : undefined;
  const gone = (x: number) => cut !== undefined && x > cut[0] && x < cut[1];
  /** What is left out of the horizontal axis doesn't count for the vertical one. */
  const seenOf = (list: Series[], log: boolean) => list.map((s) => (s.counts ? { ...s, ...blankOutside(s, s.counts) } : s)).map((s) => (s.upTo === undefined || log ? s : { ...s, y: s.y.map((v) => Math.min(v, s.upTo!)) })).map((s) => (cut ? { ...s, y: s.y.map((v, i) => (gone(s.x[i]) ? NaN : v)) } : s));
  const rLog = o.right?.log ?? o.yLog;
  const roomy = (r: [number, number], log: boolean): [number, number] => {
    if (low > 0) r = [r[1] - (r[1] - r[0]) / (1 - low), r[1]];
    if (room > 0) r = log ? [r[0], r[0] * (r[1] / r[0]) ** (1 / (1 - room))] : [r[0], r[0] + (r[1] - r[0]) / (1 - room)];
    if (log && !(r[0] > 0)) r = [Math.max(r[1], 1) / 1e4, Math.max(r[1], 1)];
    return r[0] === r[1] ? [r[0] - 0.5, r[1] + 0.5] : r;
  };
  const yRange = even?.y ?? roomy(o.yRange ?? autoY(seenOf(two ? given.filter((s) => !s.right) : given, o.yLog), xRange, o.yLog, o.yFit, o.yData, o.yZero), o.yLog);
  const yRight = two ? roomy(o.right!.range ?? autoY(seenOf(given.filter((s) => s.right), rLog), xRange, rLog, false, undefined, o.yZero), rLog) : undefined;
  /** The value on the left axis at the height of one on the right axis. From here on, everything is drawn against the left one. */
  const across = (v: number): number => {
    const [a, b] = yRight!;
    const share = !rLog ? (v - a) / (b - a) : v > 0 ? Math.log(v / a) / Math.log(b / a) : NaN;
    return o.yLog ? yRange[0] * (yRange[1] / yRange[0]) ** share : yRange[0] + share * (yRange[1] - yRange[0]);
  };
  if (two) series = given.map((s) => (s.right ? { ...s, y: s.y.map(across), reach: s.spread && { low: s.y.map((v, i) => across(v - s.spread![i])), high: s.y.map((v, i) => across(v + s.spread![i])) }, ...(s.bars && { bars: { ...s.bars, base: s.bars.base.map(across) } }), ...(s.dots && { dots: { x: s.dots.x, y: s.dots.y.map(across) } }), ...(!tinted && { suffix: " (right)" }) } : s));
  /** Lines end at both sides of the part that is left out. */
  const lines = cut ? series.map((s) => split(s, cut)) : series;
  /** The same with columns as zigzags that fill them, for finding space. */
  const solid = lines.map((s) => (s.columns ? filled(s, s.columns) : s.bars ? barred(s, o.yLog ? yRange[0] : undefined) : s));

  const tick = f * 0.45;
  const gap = f * 0.35;
  const style = o.frame ?? "box";
  /** How far the marks reach out of the frame. */
  const reach = style === "inside" ? 0 : tick;
  const top = Math.max(f * (o.letter ? 1.9 : 0.8), o.above ? f * 0.3 + (o.above.label ? f * 1.4 : 0) + small + gap + reach : 0, o.insetTop ?? 0);
  const piled = series.some((s) => s.bars?.stacked);
  // the key of stacked bars goes from the top to the bottom as they do
  const named = series.filter((s) => !s.unnamed);
  if (piled) named.reverse();
  /** Spectra that are moved apart can have their names on them, which is what is usual for NMR. */
  const onLines = (o.legend === "along" || (o.legend === "auto" && o.spans !== undefined)) && named.length > 1 && given.every((s) => s.shift !== undefined && !s.right);
  const legend = o.legend === "along" ? "auto" : o.legend;
  /** The key where it stands beside the plot, as far down as the paper goes. */
  const outside = (k: Key) => squeezed(k, H - top - small * 0.3, W * 0.42, small);
  const lay = (): Key => (legend === "out" ? outside : (k: Key) => k)(measureKey(named, small, W * 0.42));
  const key = !onLines && (named.length > 1 || named[0]?.columns) && legend !== "none" ? (o.keyed ?? lay()) : null;
  /** What a key beside the plot takes up. The gap before it is wider than the usual margin, so an axis on the right needs more. */
  const besides = key && legend === "out" ? key.width + f * (two ? 1.1 : 0.3) : 0;
  /** Names along the axis, laid out for about the width that the plot will have. */
  const names: NameRow | null = o.names?.length ? layNames(o.names, { small, tall: H * 0.42, left: Math.max(f * 3.6, o.insetLeft ?? 0), wide: W - Math.max(f * 4.4, o.insetLeft ?? 0) - Math.max(f * (two ? 4 : 1.1) + besides, o.insetRight ?? 0) }) : null;
  /** Where the horizontal axis is; the same as the bottom of the plot unless residuals come between. Without space for the letters it runs into them, because above the top it would turn the plot upside down. */
  const base = Math.max(top + f * 0.5, H - (reach + gap + (names?.height ?? small) + (o.xLabel ? gap * 1.2 + f * 1.15 : 0) + f * 0.3));
  const rows = o.references ?? [];
  const height = base - top;
  const wanted = { row: rows.length ? Math.min(f * 2, (height * 0.42) / rows.length) : 0, strip: 0, gap: 0 };
  if (o.residuals) Object.assign(wanted, { strip: Math.max(f * 3, (height - wanted.row * rows.length) * 0.2), gap: f * 0.6 });
  const between = wanted.row * rows.length + wanted.strip + wanted.gap;
  /** The rows of reference lines, and the strip of residuals with a gap above it. In a low panel they are lower, so that the plot keeps the larger part of the height. */
  const [row, under, gapOver] = [wanted.row, wanted.strip, wanted.gap].map((v) => (between > height * 0.48 ? (v * height * 0.48) / between : v));
  /** The rows of reference lines hang directly from the plot. */
  const shelf = base - under - gapOver;
  const bottom = shelf - row * rows.length;

  const per = o.per ?? 1;
  /** Round numbers for an axis on which every value is divided by `by`. */
  const divided = <T extends { major: number[]; minor: number[] }>(by: number, make: (over: number) => T): T => {
    const t = make(1 / by);
    return by === 1 ? t : { ...t, major: t.major.map((v) => v * by), minor: t.minor.map((v) => v * by) };
  };
  const upTo = (r: [number, number], log: boolean, step?: number, by = 1) => (log ? { ...logTicks(r[0], r[1], true), decimals: 0, step: 1 } : divided(by, (k) => (step !== undefined && stepped(k * r[0], k * r[1], k * step)) || atLeastTwo(k * r[0], k * r[1], Math.max(2, (bottom - top) / (f * 3.2)), (t) => ((bottom - top) * t.step) / (k * (r[1] - r[0])) > small * 1.2, series.some((s) => s.columns))));
  const yt = upTo(yRange, o.yLog, o.yStep, per);
  if (o.yStep !== undefined && ((bottom - top) * (yt.minor[1] - yt.minor[0])) / (yRange[1] - yRange[0]) < CLOSE) yt.minor = [];
  if (o.yLimits) for (const k of ["major", "minor"] as const) yt[k] = yt[k].filter((v) => v >= o.yLimits![0] && v <= o.yLimits![1]);
  if (o.yBare || style === "line") yt.major = yt.minor = [];
  // where both axes are logarithmic, their numbers are written in the same way
  const upText = (list: number[], r: [number, number]) => logTexts(list, xLog ? isLong(r, 1.01e4) : list.some((v) => v < 0.01 || v >= 1e4));
  const onY = axisText(o.yLog ? [] : yt.major.map((v) => v / per), yt, o.yLabel, o.typed?.y);
  const yText = o.yLog ? upText(yt.major, yRange) : onY.text;
  const yWidth = Math.max(0, ...yText.map(textWidth)) * small;
  const left = Math.max(f * 0.4 + (o.yLabel ? f * 1.5 : 0) + yWidth + gap + reach, o.insetLeft ?? 0);
  const rt = yRight ? upTo(yRight, rLog) : null;
  const atRight = rt && axisText(rLog ? [] : rt.major, rt, o.right!.label, o.typed?.right);
  const rText = rt ? (rLog ? upText(rt.major, yRight!) : atRight!.text) : [];
  /** What the axis on the right takes up beside the plot. */
  const side = rt ? reach + gap + Math.max(0, ...rText.map(textWidth)) * small + (o.right!.label ? f * 1.5 : 0) + f * 0.4 : 0;
  const bar = o.map?.bar ? measureBar(o.map, bottom - top, f, small) : null;
  let right = W - Math.max(Math.max(side, f * (bar ? 0.4 : 1.1)) + besides + (bar?.width ?? 0), o.insetRight ?? 0);

  /** The mark where the axis is broken, and how much of the axis is left. */
  const hole = cut ? f * 0.7 : 0;
  const [c0, c1] = cut ? cut.map(lx) : [0, 0];
  const spans = x1 - x0 - (c1 - c0);
  const xt = names ? { major: o.names!.map((_, i) => i + 1), minor: [] as number[], decimals: 0, step: 1 } : xLog ? { ...logTicks(xRange[0], xRange[1], true), decimals: 0, step: 1 } : divided(per, (k) => (o.xStep !== undefined && stepped(k * xRange[0], k * xRange[1], k * o.xStep)) || atLeastTwo(k * xRange[0], k * xRange[1], (Math.max(2, (right - left) / (f * 4)) * (xRange[1] - xRange[0])) / spans, (t) => ((right - left) * t.step) / (k * spans) > small * (0.5 + Math.max(...axisText(t.major, t, o.xLabel, o.typed?.x).text.map(textWidth)))));
  /** The numbers under the axis. */
  const onX = axisText(xLog || names ? [] : xt.major.map((v) => v / per), xt, o.xLabel, o.typed?.x);
  const xWords = new Map((xLog ? logTexts(xt.major, isLong(xRange)) : onX.text).map((t, i) => [xt.major[i], t]));
  const xNumbers = (list: number[]) => list.map((v) => xWords.get(v)!);
  if (!names && !xLog && o.xStep !== undefined && ((right - left) * (xt.minor[1] - xt.minor[0])) / spans < CLOSE) xt.minor = [];
  if (cut) for (const k of ["major", "minor"] as const) xt[k] = xt[k].filter((v) => !(v >= cut[0] && v <= cut[1]));
  // a long number at the end of the axis needs more room than the usual margin
  const end = xt.major[o.xReverse ? 0 : xt.major.length - 1];
  if (end !== undefined && !names && legend !== "out" && !bar) {
    const share = Math.abs(lx(end) - (o.xReverse ? x1 : x0)) / (x1 - x0);
    const half = (textWidth(xNumbers([end])[0]) * small) / 2 + f * 0.15;
    right = Math.min(right, left + (W - half - left) / Math.max(share, 1e-9));
  }
  right = Math.max(right, left + f * 0.5);
  if (o.equal && !xLog && !o.yLog && !cut && !names) {
    const each = [(xRange[1] - xRange[0]) / (right - left), (yRange[1] - yRange[0]) / (bottom - top)];
    // new numbers on the axes change how much space is left for the plot, so this takes a few rounds
    if (Math.abs(each[0] / each[1] - 1) > 0.002 && (even?.round ?? 0) < 6) {
      const longer = ([a, b]: [number, number], by: number, chosen: boolean): [number, number] => {
        const more = (b - a) * (by - 1);
        return chosen && o.equal === "both" ? [a - more / 2, b + more / 2] : [a, b + more];
      };
      const most = Math.max(...each);
      return draw(given, o, room, low, { x: longer(xRange, most / each[0], o.xRange !== undefined), y: longer(yRange, most / each[1], o.yRange !== undefined), round: (even?.round ?? 0) + 1 });
    }
  }

  const px = (value: number) => {
    const x = lx(value);
    if (cut) {
      const k = (right - left - hole) / spans;
      const p = x <= c0 ? (x - x0) * k : x >= c1 ? right - left - (x1 - x) * k : (c0 - x0) * k + (hole * (x - c0)) / (c1 - c0);
      return o.xReverse ? right - p : left + p;
    }
    const t = (x - x0) / (x1 - x0);
    return left + (o.xReverse ? 1 - t : t) * (right - left);
  };
  const toX = (p: number) => {
    if (cut) {
      const k = (right - left - hole) / spans;
      const q = o.xReverse ? right - p : p - left;
      const first = (c0 - x0) * k;
      return unlx(q <= first ? x0 + q / k : q >= first + hole ? x1 - (right - left - q) / k : c0 + ((q - first) / hole) * (c1 - c0));
    }
    const t = (p - left) / (right - left);
    return unlx(x0 + (o.xReverse ? 1 - t : t) * (x1 - x0));
  };
  /** The parts of the plot from side to side, left and right of a break. */
  const parts: [number, number][] = cut ? (() => { const [a, b] = [px(cut[0]), px(cut[1])].sort((p, q) => p - q); return [[left, a], [b, right]]; })() : [[left, right]];
  const ly = o.yLog ? Math.log10 : (v: number) => v;
  const [y0, y1] = [ly(yRange[0]), ly(yRange[1])];
  const py = (y: number) => bottom - ((ly(y) - y0) / (y1 - y0)) * (bottom - top);

  const toY = (p: number) => {
    const v = y0 + ((bottom - p) / (bottom - top)) * (y1 - y0);
    return o.yLog ? 10 ** v : v;
  };

  /** The axis is fitted to all that counts, so what lies above or below it runs out of the frame. Making room for its label would press the rest flat. */
  const runsOut = (l: FigureLabel) => !fixed && !l.upright && !l.around && l.x >= xRange[0] && l.x <= xRange[1] && (l.y > yRange[1] || l.y < yRange[0]);
  const onCurves = (o.labels ?? []).filter((l) => !gone(l.x)).map((l) => (two && l.of !== undefined && given[l.of]?.right ? { ...l, y: across(l.y) } : l));
  const labels = onCurves.filter((l) => !runsOut(l));
  /** The key, where its corner is known. */
  const keyBox = (): Box[] => {
    if (!key || legend === "auto" || legend === "out") return [];
    const [x, y] = spot(legend as Corner, key, { left, right, top, bottom, small });
    return [{ x, y, width: key.width, height: key.height }];
  };
  const noted = layNotes(o.notes ?? [], { left, right, top, bottom, px, py, gone }, o.linePt, keyBox());
  /** Labels stay with the values worth showing, however far noise runs beyond them. */
  const seen = (y: number) => py(o.yData && !o.yLog ? Math.min(Math.max(y, o.yData[0]), o.yData[1]) : y);
  const omitted: string[] = [];
  const beside: Tag[] = [
    ...textsOver(series, small, px, py, bottom),
    ...placeLabels(labels.filter((l) => !l.upright && !l.around), series, small, { left, right }, xRange, px, py),
    ...placeAround(labels.filter((l) => l.around), series, small, { left, right, top, bottom }, px, py),
  ];
  // upright numbers go around the names of the same signals
  const tags = [...beside, ...[false, true].flatMap((below) => placeUpright(labels.filter((l) => l.upright && Boolean(l.below) === below), series, small, { left, right }, xRange, px, seen, omitted, beside))];
  const areas = o.spans?.length ? laySpans(o.spans.filter((s) => s.to > xRange[0] && s.from < xRange[1]), series, small, { left, right, top, bottom }, px, py) : [];
  if (onLines) tags.push(...namesOn(named, small, { left, right }, px, py, [...tags, ...areas]));
  const over = top + small * 0.3 - Math.min(Infinity, ...tags.map((t) => t.y));
  if (over > 0.01 && !fixed && room < 0.5) return draw(given, o, 1 - (1 - room) * (1 - (over * 1.05) / (bottom - top)), low);
  // a key at the top moves up with the frame until the labels under it are clear of it
  const [box] = keyBox();
  const hidden = box && legend[0] === "t" ? box.y + box.height + small * 0.3 - Math.min(Infinity, ...tags.filter((t) => overlap(t, box, 3)).map((t) => t.y)) : 0;
  if (hidden > 0.01 && !fixed && room < 0.6) return draw(given, o, 1 - (1 - room) * (1 - (hidden * 1.05) / (bottom - top)), low);
  const past = Math.max(-Infinity, ...tags.map((t) => t.y + t.height), ...areas.map((s) => s.y + s.height)) - (bottom - small * 0.3);
  if (past > 0.01 && !fixed && !o.yLog && low < 0.5) return draw(given, o, room, 1 - (1 - low) * (1 - (past * 1.05) / (bottom - top)));

  // what would stand off the paper counts as left out
  for (const t of tags.filter((q) => q.y < 0)) omitted.push(tags.splice(tags.indexOf(t), 1)[0].text);

  const blocks = (o.drawings ?? []).map((d) => ({ ...d, width: Math.max(d.width, d.name ? textWidth(d.name) * small : 0), height: d.height + (d.name ? small * 1.35 : 0) }));
  const inside = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.min(Math.max(v, lo), hi));
  const placed = blocks.map(({ at, width, height }): Box | null => at ? { width, height, x: inside(left + at[0] * (right - left) - width / 2, left, right - width), y: inside(top + at[1] * (bottom - top) - height / 2, top, bottom - height) } : null);

  const written = takenBy(o.notes ?? [], noted.map((n) => n.place));
  const crossing = noted.flatMap(({ place: { ends, hidden } }, i): Box[] => {
    const { kind } = o.notes![i];
    return hidden ? [] : kind === "upright" ? [{ x: ends[0][0], y: top, width: 0, height: bottom - top }] : kind === "level" ? [{ x: left, y: ends[0][1], width: right - left, height: 0 }] : [];
  });
  /** The most that a key inside the plot can be high and wide. */
  const [tall, broad] = [bottom - top - small * 0.9, right - left - small * 1.2];
  if (key && !o.keyed && legend !== "out" && (legend === "auto" || !simple(key) || key.height > tall)) {
    // A key must not hide data. Use a clear corner, or make room above, or go outside.
    const taken = [...tags, ...written, ...placed.filter((b) => b !== null)];
    /** Long names can take more of the width, or more lines, where that hides nothing. */
    const [wide, wider] = simple(key) ? [] : [1, 2].map((lines) => measureKey(named, small, W * 0.7, lines));
    const ways = (simple(key) ? [key] : [...[wide, key, wider].filter(asGiven), key]).map((k) => columned(k, tall, W * 0.7, small)).filter((k) => k.height <= tall && k.width <= broad);
    const corners = ways.flatMap((k) =>
      (legend === "auto" ? (["tr", "tl", "br", "bl"] as const) : [legend as Corner]).map((c) => {
        const at = spot(c, k, { left, right, top, bottom, small });
        return { c, k, hits: covered(solid, k, at, px, py, taken), crossed: covered([], k, at, px, py, crossing) };
      }),
    );
    // a line of the user's own can cross the key where every other corner has data in it
    const clear = corners.find((k) => !k.hits && !k.crossed) ?? corners.find((k) => !k.hits);
    if (clear) return draw(given, { ...o, legend: clear.c, keyed: clear.k }, room, low);
    if (legend !== "auto") return draw(given, { ...o, keyed: ways.includes(key) ? key : (ways[0] ?? squeezed(key, tall, broad, small)) }, room, low);
    // beside a panel as narrow as this, the key would leave next to nothing of the plot
    const cramped = right - left - outside(key).width - f < W * 0.3;
    const flat = cramped ? measureKey(named, small, broad, 1) : simple(key) || !asGiven(wide) ? key : wide;
    const beyond = small * (tags.length ? 2.4 : 1.2);
    // over bars that all reach high, the space for the key would be most of the figure
    if (!fixed && (!o.yLog || !rLog) && !piled && flat.width <= broad && (flat.height + beyond) / (bottom - top) <= (cramped ? 0.7 : 0.35)) {
      // side by side, names keep the axis from running on far beyond the data
      const above = columned(flat, 0.2 * (bottom - top) - beyond, broad, small);
      const share = (above.height + beyond) / (bottom - top);
      let least: { hits: number; grown: Drawn } | undefined;
      for (const [corner, more] of [["tr", share], ["tl", share], ["tr", 1.8 * share], ["tl", 1.8 * share]] as const) {
        if (more > (cramped ? 0.7 : 0.5)) break;
        const grown = draw(given, { ...o, legend: corner, keyed: above }, 1 - (1 - room) * (1 - more), low);
        // the space over the data can have a note in it
        const g = grown.geometry;
        const [x, y] = spot(corner, above, { ...g, small });
        const words = [...takenBy(o.notes ?? [], g.notes ?? []), ...(g.labels ?? [])];
        const hits = cramped ? words.filter((b) => overlap(b, { x, y, width: above.width, height: above.height })).length : covered([], above, [x, y], px, py, words);
        if (!hits) return grown;
        if (cramped && hits < (least?.hits ?? Infinity)) least = { hits, grown };
      }
      // with nowhere else to go, the key hides as little as it can
      if (least) return least.grown;
    }
    return draw(given, { ...o, legend: "out", keyed: outside(key) }, room, low);
  }

  const keyAt = key && (legend === "out" ? ([right + side + f * 0.7, top] as [number, number]) : spot(legend as Corner, key, { left, right, top, bottom, small }));
  const drawings = placed.map((b) => ({ ...b!, hits: 0 }));
  if (blocks.length) {
    const still: Box[] = [...written];
    if (key && keyAt) still.push({ x: keyAt[0], y: keyAt[1], width: key.width, height: key.height });
    const taken = [...tags, ...still, ...placed.filter((b) => b !== null)];
    const area = { left, right, top, bottom: bottom - (o.strip ? f * 0.42 : 0) };
    const busy = crowding(solid, area, px, py);
    for (const [i, b] of blocks.entries()) {
      const own = placed[i];
      const free = own ? { ...own, hits: busy(own) + [...tags, ...still].filter((t) => overlap(t, own)).length } : roomiest(b, area, busy, taken, small);
      if (!own && free.hits && !fixed) {
        // the axis grows by as little as makes a free place, over the data or under them
        const [up, down] = [true, false].map((over) => {
          const [a, z] = [yRange, yRight ?? yRange].reduce(([p, q], r) => (r[0] / r[1] < p / q ? r : [p, q]));
          const most = over ? 1 - 0.38 / (1 - room) : o.yLog || rLog || !(a > 0) ? 0 : Math.min(a / z, 0.5);
          return least(most, (share) => {
            const at = (v: number) => (over ? bottom - (bottom - v) * (1 - share) : top + (v - top) * (1 - share));
            const moved = [...tags.map((t) => ({ ...t, y: at(t.y + t.height) - t.height })), ...taken.filter((t) => !tags.includes(t as Tag))];
            return !roomiest({ width: b.width + small, height: b.height + small }, area, crowding(solid, area, px, (v) => at(py(v))), moved, small).hits;
          });
        });
        if (Math.min(up, down) < 1) return up <= down ? draw(given, o, 1 - (1 - room) * (1 - up), low) : draw(given, o, room, 1 - (1 - low) * (1 - down));
      }
      drawings[i] = free;
      if (!own) taken.push(free);
    }
  }

  const out: string[] = [];
  const id = o.id ?? "";
  out.push(`<defs><clipPath id="${id}plot">${parts.map(([a, b]) => `<rect x="${r2(a)}" y="${r2(top)}" width="${r2(b - a)}" height="${r2(bottom - top)}"/>`).join("")}</clipPath>${under ? `<clipPath id="${id}under"><rect x="${r2(left)}" y="${r2(base - under)}" width="${r2(right - left)}" height="${r2(under)}"/></clipPath>` : ""}`);

  // the strip of visible colours
  let strip = "";
  if (o.strip && isPhoton(o.xUnit)) {
    const at = (nm: number) => px(convertX(nm, "nm", o.xUnit));
    const [a, b] = [at(380), at(750)];
    const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
    if (hi > left && lo < right) {
      const stops: [number, string][] = [];
      for (let nm = 380; nm <= 750; nm += 10) stops.push([(at(nm) - lo) / (hi - lo), wavelengthColor(nm)]);
      stops.sort((p, q) => p[0] - q[0]);
      out.push(
        `<linearGradient id="${id}visible" gradientUnits="userSpaceOnUse" x1="${r2(lo)}" x2="${r2(hi)}" y1="0" y2="0">`,
        ...stops.map(([t, c]) => `<stop offset="${r2(t * 100)}%" stop-color="${c}"/>`),
        `</linearGradient>`,
      );
      const h = f * 0.42;
      strip = `<rect x="${r2(lo)}" y="${r2(bottom - h)}" width="${r2(hi - lo)}" height="${r2(h)}" fill="url(#${id}visible)" clip-path="url(#${id}plot)"/>`;
    }
  }
  out.push(`</defs>`, strip);
  if (o.map) out.push(`<g clip-path="url(#${id}plot)">${drawMap(o.map, px, py, small)}</g>`);
  if (o.grid && !o.map) out.push(`<path d="${(names ? [] : xt.major).map((v) => `M${r2(px(v))} ${r2(top)}V${r2(bottom)}`).join("")}${yt.major.flatMap((v) => parts.map(([a, b]) => `M${r2(a)} ${r2(py(v))}H${r2(b)}`)).join("")}" stroke="#dfe3e8" stroke-width="0.5" fill="none"/>`);
  if (noted.some((n) => n.under)) out.push(`<g clip-path="url(#${id}plot)">${noted.map((n) => n.under).join("")}</g>`);

  // zero line, only when the data go through zero
  const zeroLine = (parts: [number, number][]) => `<path d="${parts.map(([a, b]) => `M${r2(a)} ${r2(py(0))}H${r2(b)}`).join("")}" stroke="${names ? INK : "#b5b5b5"}" stroke-width="0.5" fill="none"/>`;
  const zeroAt = !o.yLog && !o.spans && yRange[0] < 0 && yRange[1] > 0 && yRange[0] < -0.08 * yRange[1] ? out.push(zeroLine(parts)) - 1 : -1;

  // traces
  out.push(`<g clip-path="url(#${id}plot)" fill="none" stroke-linejoin="round" stroke-linecap="round">`);
  const pad = xLog ? 0 : (xRange[1] - xRange[0]) * 0.02;
  // areas lie under the lines
  for (const s of [...lines.filter((q) => q.fill), ...lines.filter((q) => !q.fill)]) {
    if (s.marks === "points") continue;
    if (s.bars) {
      out.push(drawBars(s, { px, py, bottom, linePt: o.linePt, small, log: o.yLog, id: `${id}fill${lines.indexOf(s)}` }));
      continue;
    }
    if (s.columns) {
      const d = Array.from(s.x, (x, i) => (s.y[i] > 0 ? `M${r2(px(x))} ${r2(bottom)}V${r2(py(s.y[i]))}H${r2(px(x + s.columns!))}V${r2(bottom)}Z` : "")).join("");
      out.push(`<path d="${d}" fill="${esc(s.color)}" fill-opacity="0.35" stroke="${esc(s.color)}" stroke-width="${r2(o.linePt * 0.75)}"/>`);
      continue;
    }
    let d = "";
    let pen = false;
    const runs: number[][] = [];
    for (let i = 0; i < s.x.length; i++) {
      const [x, y] = [s.x[i], s.y[i]];
      // keep one point either side of the view so that lines run to the frame
      const [before, after] = [s.x[i - 1] ?? x, s.x[i + 1] ?? x];
      const near = Math.max(before, x, after) >= xRange[0] - pad && Math.min(before, x, after) <= xRange[1] + pad;
      if (!near || !Number.isFinite(y) || (o.yLog && y <= 0) || (xLog && x <= 0)) {
        pen = false;
        continue;
      }
      // far outside the frame some renderers overflow, so stop just beyond it
      const cy = Math.min(Math.max(py(Math.min(y, s.lid ?? Infinity)), top - 1000), bottom + 1000);
      d += `${pen ? "L" : "M"}${r2(px(x))} ${r2(cy)}`;
      if (s.over) (pen ? runs[runs.length - 1] : (runs[runs.length] = [])).push(i);
      pen = true;
    }
    const thick = s.width ?? o.linePt;
    if (s.shade && s.over && !o.yLog) {
      const deep = (y: number) => r2(Math.min(Math.max(py(y), top - 1000), bottom + 1000));
      const around = runs.map((r) => `M${r.map((i) => `${r2(px(s.x[i]))} ${deep(s.y[i])}`).join("L")}L${[...r].reverse().map((i) => `${r2(px(s.x[i]))} ${deep(s.over![i])}`).join("L")}Z`).join("");
      if (around) out.push(`<path class="over" d="${around}" fill="${esc(s.color)}" fill-opacity="0.22" stroke="none"/>`);
    }
    if (d && (s.fill || (s.shade && !s.over)) && !o.yLog) {
      const zero = r2(Math.min(Math.max(py(s.right && two ? across(0) : (s.shift ?? 0)), top), bottom));
      const down = d.replace(/M([-\d.]+) ([-\d.]+)([^M]*)/g, (_, x: string, y: string, rest: string) => `M${x} ${zero}L${x} ${y}${rest}L${/([-\d.]+) [-\d.]+$/.exec(rest || `${x} ${y}`)![1]} ${zero}Z`);
      out.push(`<path d="${down}" fill="${esc(s.color)}" fill-opacity="${s.fill ? 0.3 : 0.18}" stroke="none"/>`);
    }
    if (d && (!s.fill || o.yLog)) out.push(`<path d="${d}" stroke="${esc(s.color)}" stroke-width="${thick}"${dashes(s.dash, thick)}/>`);
  }
  for (const u of o.unders ?? []) {
    const s = series[u.of];
    const deep = (y: number) => r2(Math.min(Math.max(py(two && given[u.of]?.right ? across(y) : y), top - 1000), bottom + 1000));
    const d = u.paths.filter((p) => p.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y) && (!o.yLog || y > 0))).map((p) => p.map(([x, y], i) => `${i ? "L" : "M"}${r2(px(x))} ${deep(y)}`).join("")).join("");
    if (s && d) out.push(`<path class="unders" d="${d}" stroke="${esc(s.color)}" stroke-width="${r2(Math.max(0.35, (s.width ?? o.linePt) * 0.5))}"/>`);
  }
  out.push(`</g>`);
  if (o.map?.spots.length) out.push(drawSpots(o.map.spots.filter((s) => s.x >= xRange[0] && s.x <= xRange[1] && s.y >= yRange[0] && s.y <= yRange[1]).map((s) => ({ ...s, x: px(s.x), y: py(s.y) })), small, { left, right, top, bottom }));
  // points go over every line, and whole where they stand on the frame
  const marked = series.filter((s) => s.marks);
  const inView = (x: number, y: number) => x >= left - 0.01 && x <= right + 0.01 && y >= top - 0.01 && y <= bottom + 0.01;
  for (const s of series) {
    if (!s.bars) continue;
    const half = Math.min((Math.abs(px(s.bars.width) - px(0)) * 0.5) / 2, small * 0.4);
    let d = "";
    for (let i = 0; i < s.x.length; i++) {
      const by = s.spread?.[i] ?? 0;
      if (!(by > 0) || !Number.isFinite(s.y[i]) || (o.yLog && s.y[i] <= 0)) continue;
      const [least, most] = s.reach ? [s.reach.low[i], s.reach.high[i]] : [s.y[i] - by, s.y[i] + by];
      const [x, low, high] = [px(s.x[i]), o.yLog && !(least > 0) ? bottom : py(least), py(most)];
      const [a, b] = [Math.max(high, top), Math.min(low, bottom)];
      if (a >= b) continue;
      // a bar that ends out of view has no end there
      d += `M${r2(x)} ${r2(b)}V${r2(a)}${high >= top - 0.01 ? `M${r2(x - half)} ${r2(a)}h${r2(2 * half)}` : ""}${low <= bottom + 0.01 ? `M${r2(x - half)} ${r2(b)}h${r2(2 * half)}` : ""}`;
    }
    const thick = Math.max(0.5, o.linePt * 0.75);
    // the thin bright rim keeps the lower half readable on a dark bar
    if (d) out.push(`<path d="${d}" stroke="#ffffff" stroke-opacity="0.6" stroke-width="${r2(thick * 2.4)}" fill="none"/><path d="${d}" stroke="${INK}" stroke-width="${r2(thick)}" fill="none"/>`);
  }
  for (const s of marked) steps.set(s, o.largePoints ? Infinity : usualStep(s.x.length, (i) => [px(s.x[i]), py(s.y[i])], inView));
  marked.forEach((s, k) => {
    const size = markSize(s, o);
    let bars = "";
    let d = "";
    for (let i = 0; i < s.x.length; i++) {
      if (o.yLog && s.y[i] <= 0) continue;
      const [x, y] = [px(s.x[i]), py(s.y[i])];
      if (!inView(x, y) || gone(s.x[i])) continue;
      const by = s.spread?.[i] ?? 0;
      if (by > 0) {
        const [least, most] = s.reach ? [s.reach.low[i], s.reach.high[i]] : [s.y[i] - by, s.y[i] + by];
        const low = o.yLog && !(least > 0) ? bottom : Math.min(py(least), bottom);
        const high = Math.max(py(most), top);
        bars += `M${r2(x)} ${r2(low)}V${r2(high)}M${r2(x - size)} ${r2(high)}h${r2(2 * size)}M${r2(x - size)} ${r2(low)}h${r2(2 * size)}`;
      }
      d += markPath(s.shape ?? k, x, y, size);
    }
    if (bars) out.push(`<path d="${bars}" stroke="${esc(s.color)}" stroke-width="${r2(Math.max(0.5, o.linePt * 0.75))}" fill="none"/>`);
    if (d) out.push(s.hollow ? `<path d="${d}" fill="#ffffff" stroke="${esc(s.color)}" stroke-width="${r2(size * 0.32)}"/>` : `<path d="${d}" fill="${esc(s.color)}" stroke="#ffffff" stroke-width="${r2(size * 0.18)}"/>`);
  });
  for (const s of series) {
    if (!s.dots) continue;
    const size = Math.max(f * 0.17, 0.9);
    const d = Array.from(s.dots.x, (x, i) => [px(x), py(s.dots!.y[i])]).filter(([x, y]) => inView(x, y)).map(([x, y]) => markPath(0, x, y, size)).join("");
    if (d) out.push(`<path class="dots" d="${d}" fill="#ffffff" fill-opacity="0.85" stroke="${s.bars ? INK : esc(s.color)}" stroke-width="${r2(size * 0.4)}"/>`);
  }
  for (const s of series) if (s.texts && s.bars?.stacked) out.push(textsIn(s, small, px, py));
  out.push(...noted.flatMap((n) => n.between ?? []));
  if (areas.length) out.push(`<g class="areas" font-size="${r2(small)}" text-anchor="middle">${areas.map((s) => s.svg).join("")}</g>`);
  // the zero line stops where a label stands on it
  const onZero = zeroAt < 0 || names ? [] : tags.filter((t) => t.y < py(0) && t.y + t.height > py(0));
  if (onZero.length) out[zeroAt] = zeroLine(onZero.reduce<[number, number][]>((left, t) => left.flatMap(([a, b]): [number, number][] => [[a, Math.min(b, t.x - small * 0.2)], [Math.max(a, t.x + t.width + small * 0.2), b]]).filter(([a, b]) => b > a), parts));
  if (tags.length) out.push(`<g font-size="${r2(small)}" text-anchor="middle">`, ...tags.map(leadOf), ...tags.map((t) => writeTag(t, small, t.crossed || tags.some((u) => alongLead(u).some((b) => overlap(t, b))))), `</g>`);

  for (const [i, d] of (o.drawings ?? []).entries()) {
    const b = drawings[i];
    const name = d.name ? `<text x="${r2(b.width / 2)}" y="${r2(b.height - small * 0.22)}" text-anchor="middle" font-size="${r2(small)}">${markup(d.name, small)}</text>` : "";
    out.push(`<g class="drawing" transform="translate(${r2(b.x)} ${r2(b.y)})"><g transform="translate(${r2((b.width - d.width) / 2)} 0)">${d.svg}</g>${name}</g>`);
  }

  if (noted.some((n) => n.over)) out.push(...noted.map((n) => n.over));

  // frame and ticks
  const lw = Math.max(0.5, f / 12);
  /** Marks go out of the frame, or into it. */
  const way = style === "inside" ? -1 : 1;
  const [inkL, inkR] = tinted ? [legible(tints[0]!), legible(tints[1]!)] : [INK, INK];
  let marks = "";
  let marksL = "";
  let marksR = "";
  for (const v of xt.major) marks += `M${r2(px(v))} ${r2(base)}v${r2(way * tick)}`;
  for (const v of xt.minor) marks += `M${r2(px(v))} ${r2(base)}v${r2(way * tick * 0.55)}`;
  for (const v of yt.major) marksL += `M${r2(left)} ${r2(py(v))}h${r2(-way * tick)}`;
  for (const v of yt.minor) marksL += `M${r2(left)} ${r2(py(v))}h${r2(-way * tick * 0.55)}`;
  const onRight = (v: number) => py(across(v));
  if (rt) {
    for (const v of rt.major) marksR += `M${r2(right)} ${r2(onRight(v))}h${r2(way * tick)}`;
    for (const v of rt.minor) marksR += `M${r2(right)} ${r2(onRight(v))}h${r2(way * tick * 0.55)}`;
  }

  // the scale along the top
  let above: ReturnType<typeof uneven>["major"] = [];
  if (o.above && !xLog) {
    const { unit, wavelength } = o.above;
    const spacing = unit === "d";
    const [own, by]: [XUnit, number] = unit === "um" ? ["nm", 1000] : unit === "d" ? ["q", 1] : [unit, 1];
    const back = (v: number) => convertX(spacing ? (2 * Math.PI) / v : v * by, own, o.xUnit, wavelength);
    const there = (x: number) => (spacing ? (2 * Math.PI) / convertX(x, o.xUnit, own, wavelength) : convertX(x, o.xUnit, own, wavelength) / by);
    const ends = xRange.map((x) => there(Math.max(x, (xRange[1] - xRange[0]) * 1e-3))).sort((a, b) => a - b);
    const stands = (v: number) => (gone(back(v)) ? NaN : px(back(v)));
    const inside = (at: number) => at >= left - 0.01 && at <= right + 0.01;
    const { major, minor } = uneven(ends[0], ends[1], stands, (text) => textWidth(text) * small + small * 0.9);
    above = major.filter((t) => inside(t.at));
    for (const t of above) marks += `M${r2(t.at)} ${r2(top)}v${r2(-way * tick)}`;
    for (const at of minor.filter(inside)) marks += `M${r2(at)} ${r2(top)}v${r2(-way * tick * 0.55)}`;
  }
  // marks on the sides without numbers, as many journals of physics have them
  if (style === "inside") {
    if (!o.above && !names) for (const v of [...xt.major, ...xt.minor]) marks += `M${r2(px(v))} ${r2(top)}v${r2(xt.major.includes(v) ? tick : tick * 0.55)}`;
    if (!rt) for (const v of [...yt.major, ...yt.minor]) marks += `M${r2(right)} ${r2(py(v))}h${r2(-(yt.major.includes(v) ? tick : tick * 0.55))}`;
  }
  const line = (d: string, color = INK) => (d ? `<path d="${d}" fill="none" stroke="${color}" stroke-width="${r2(lw)}"${style === "axes" ? ` stroke-linecap="square"` : ""}/>` : "");
  if (style === "box" && !cut && !tinted) out.push(line(`M${r2(left)} ${r2(top)}H${r2(right)}V${r2(bottom)}H${r2(left)}Z${marks}${marksL}${marksR}`));
  else {
    const flat = (y: number) => parts.map(([a, b]) => `M${r2(a)} ${r2(y)}H${r2(b)}`).join("");
    const slant = (y: number) => (cut ? [parts[0][1], parts[1][0]].map((x) => `M${r2(x - f * 0.18)} ${r2(y + f * 0.4)}L${r2(x + f * 0.18)} ${r2(y - f * 0.4)}`).join("") : "");
    const closed = style !== "axes" && style !== "line";
    out.push(
      line(`${flat(bottom)}${slant(bottom)}${closed || o.above ? `${flat(top)}${slant(top)}` : ""}${marks}`),
      line(style === "line" ? "" : `M${r2(left)} ${r2(top)}V${r2(bottom)}${marksL}`, inkL),
      line(closed || rt ? `M${r2(right)} ${r2(top)}V${r2(bottom)}${marksR}` : "", inkR),
    );
  }
  /** Numbers that would run into the one before are left out. Those that the program chooses never do. */
  const apart = (at: number[], half: number[]) => {
    let last = -Infinity;
    return at.map((_, i) => i).sort((i, j) => at[i] - at[j]).filter((i) => at[i] - half[i] >= last && ((last = at[i] + half[i]), true));
  };
  const xText = names ? [] : xNumbers(xt.major);
  const xShown = !names && (o.xStep !== undefined || cut || xLog) ? new Set(apart(xt.major.map(px), xText.map((t) => (textWidth(t) * small) / 2 + small * 0.12))) : null;
  // powers of ten may stand closer, up to where they would touch, because one number alone is no scale
  const yShown = o.yStep !== undefined || o.yLog ? new Set(apart(yt.major.map(py), yText.map(() => small * (o.yLog ? 0.45 : 0.5)))) : null;
  const ink = (color: string) => (color === INK ? "" : ` fill="${color}"`);
  out.push(
    `<g font-size="${r2(small)}">`,
    ...(names ? names.rows.map((r, i) => writeName(r, names.turn, px(i + 1), base + reach + gap, small)) : []),
    ...(names ? [] : xt.major).map((v, i) => (xShown && !xShown.has(i) ? "" : `<text x="${r2(px(v))}" y="${r2(base + reach + gap + small * 0.76)}" text-anchor="middle">${markup(xText[i], small)}</text>`)),
    ...yt.major.map((v, i) => (yShown && !yShown.has(i) ? "" : `<text x="${r2(left - reach - gap)}" y="${r2(py(v) + small * 0.35)}" text-anchor="end"${ink(inkL)}>${markup(yText[i], small)}</text>`)),
    ...(rt ? rt.major.map((v, i) => `<text x="${r2(right + reach + gap)}" y="${r2(onRight(v) + small * 0.35)}"${ink(inkR)}>${markup(rText[i], small)}</text>`) : []),
    ...above.map((t) => `<text x="${r2(t.at)}" y="${r2(top - reach - gap)}" text-anchor="middle">${markup(t.text, small)}</text>`),
    `</g>`,
  );
  /** The size of the title of an axis and where its middle is: that of the axis, or as near to it as fits on this part of the paper. */
  const fitted = (label: string, middle: number, from: number, to: number) => {
    const size = Math.min(f, Math.max(f * 0.65, (to - from - f * 0.4) / textWidth(label)));
    const half = (textWidth(label) * size) / 2 + f * 0.2;
    return { size, half, at: inside(middle, from + half, to - half) };
  };
  /** The title under the plot. In a small inset it reaches below those at the sides, which then end above it. */
  const foot = fitted(onX.title, (left + right) / 2, 0, W);
  /** From where to where a title at the side can go. The letter of a panel stands over the one on the left. */
  const reachOf = (x: number): [number, number] => [o.letter && x < W / 2 ? f * 1.4 : 0, o.xLabel && Math.abs(x - foot.at) < foot.half + f * 0.5 ? H - f * 1.3 : H];
  /** The title of the strip of residuals. Where the one of the plot would run into it, it goes down as far as it has to and can, and without space for both it is short. */
  const lower = ((middle: number) => {
    const [from, to] = reachOf(f * 1.25);
    const room = to - from - (o.yLabel ? textWidth(onY.title) * f * 0.65 + f * 0.8 : f * 0.4);
    const text = textWidth("Res. (\u03c3)") * small < room ? "Res. (\u03c3)" : "Res.";
    const half = (textWidth(text) * small) / 2 + f * 0.2;
    const over = o.yLabel ? ((t) => t.at + t.half - middle + half)(fitted(onY.title, (top + bottom) / 2, from, to)) : 0;
    return { text, half, at: Math.max(middle, Math.min(middle + over, to - half)) };
  })(base - under / 2);
  const upwards = (label: string, x: number, color: string) => {
    const [from, to] = reachOf(x);
    const { size, at } = fitted(label, (top + bottom) / 2, from, o.residuals && x < left ? Math.min(to, lower.at - lower.half) : to);
    return `<text transform="translate(${r2(x)} ${r2(at)}) rotate(-90)" text-anchor="middle" font-size="${r2(size)}"${ink(color)}>${markup(label, size)}</text>`;
  };
  const along = (label: string, y: number) => {
    const { size, at } = fitted(label, (left + right) / 2, 0, W);
    return `<text x="${r2(at)}" y="${r2(y)}" text-anchor="middle" font-size="${r2(size)}">${markup(label, size)}</text>`;
  };
  if (o.xLabel) out.push(along(onX.title, H - f * 0.55));
  if (o.above?.label) out.push(along(o.above.label, top - reach - gap - small - f * 0.35));
  if (o.yLabel) out.push(upwards(onY.title, f * 1.25, inkL));
  if (rt && o.right!.label) out.push(upwards(atRight!.title, right + side - f * 0.55, inkR));

  rows.forEach((r, i) => out.push(referenceRow(cut ? { ...r, lines: r.lines.filter((l) => !gone(l.x)) } : r, { left, right, top: bottom + i * row, bottom: bottom + (i + 1) * row, small: Math.min(small, Math.max(row * 0.62, Math.min(5, row * 0.9))), lw, linePt: o.linePt }, xRange, px)));
  if (o.residuals) out.push(residualStrip(o.residuals, series[0]?.color ?? INK, { left, right, top: base - under, bottom: base, f, small, tick: reach, gap, lw, linePt: o.linePt, id, title: lower, numbersTo: Math.max(...yt.major.filter((_, i) => !yShown || yShown.has(i)).map(py)) }, xRange, px));

  if (key && keyAt) out.push(drawKey(named, key, ...keyAt, small, o, (s) => marked.indexOf(s)));
  if (o.map && bar) out.push(drawBar(o.map, bar, right, top, bottom, f, small));
  if (o.letter) out.push(`<text x="${r2(f * 0.4)}" y="${r2(f * 1.15)}" font-size="${r2(f * 1.15)}" font-weight="bold">${esc(o.letter)}</text>`);
  return { body: out.join(""), geometry: { width: W, height: H, left, right, top, bottom, xRange, yRange, toX, px, py, toY, drawings, labels: tags, omitted, beyond: onCurves.filter(runsOut).map((l) => l.text), names: [key && { ...key, missing: named.length - key.rows.length }, names, onLines && lineNames(named, small, left, right)].filter((n) => !!n), notes: noted.map((n) => n.place), ...(yRight && { yRight, logs: [o.yLog, rLog] as [boolean, boolean] }), ...(cut && { gone: cut }), ...((bar || (key && legend === "out")) && { beside: true }) } };
}

/** How far apart the points of a series are where it was drawn last, which the key has to know too. */
const steps = new WeakMap<Series, number>();
/** Half the width of a point, smaller where there are many, or where most of them would lie on the next one. Circles and squares still have to look different. */
function markSize(s: Series, o: Pick<FigureOptions, "fontPt" | "linePt">): number {
  const usual = o.fontPt * (s.x.length > 150 ? 0.13 : s.x.length > 50 ? 0.2 : 0.28);
  return Math.max(Math.min(usual, Math.max((steps.get(s) ?? Infinity) / 2, 0.6 * usual)), o.linePt * 0.9);
}

/** How far it usually is from one point to the next. */
function usualStep(n: number, at: (i: number) => [number, number], inView: (x: number, y: number) => boolean): number {
  const all: number[] = [];
  for (let i = 1; i < n; i++) {
    const [a, b] = [at(i - 1), at(i)];
    if (inView(...a) && inView(...b)) all.push(Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  return all.length ? all.sort((a, b) => a - b)[all.length >> 1] : Infinity;
}

/** A circle, square, triangle or diamond, so that series can be told apart without their colours. All cover the same area. */
function markPath(kind: number, x: number, y: number, r: number): string {
  const p = (points: [number, number][]) => `M${points.map(([a, b]) => `${r2(x + a * r)} ${r2(y + b * r)}`).join("L")}Z`;
  if (kind % 4 === 1) return p([[-0.89, -0.89], [0.89, -0.89], [0.89, 0.89], [-0.89, 0.89]]);
  if (kind % 4 === 2) return p([[0, -1.35], [1.25, 0.9], [-1.25, 0.9]]);
  if (kind % 4 === 3) return p([[0, -1.28], [1.28, 0], [0, 1.28], [-1.28, 0]]);
  return `M${r2(x - r)} ${r2(y)}a${r2(r)} ${r2(r)} 0 1 0 ${r2(2 * r)} 0a${r2(r)} ${r2(r)} 0 1 0 ${r2(-2 * r)} 0Z`;
}

/** Bars as lines close enough together for a box to notice them. */
function barred(s: Series, floor?: number): Series {
  const [x, y]: number[][] = [[], []];
  const { width, base } = s.bars!;
  s.x.forEach((at, i) => {
    if (!Number.isFinite(s.y[i])) return;
    const [from, to] = [floor ?? base[i], s.y[i] + (s.spread && s.spread[i] > 0 ? Math.sign(s.y[i] || 1) * s.spread[i] : 0)];
    for (let k = 0; k <= 8; k++) for (let j = 0; j <= 14; j++) {
      x.push(at + (k / 8 - 0.5) * width);
      y.push(from + ((to - from) * (k % 2 ? 14 - j : j)) / 14);
    }
    x.push(at);
    y.push(NaN);
  });
  return { ...s, x: Float64Array.from(x), y: Float64Array.from(y) };
}

interface BarFrame {
  px(v: number): number;
  py(v: number): number;
  bottom: number;
  linePt: number;
  small: number;
  log: boolean;
  id: string;
}

/** How a box in one of the ways of filling looks. Stripes need a pattern of their own colour. */
function fillOf(color: string, fill: BarFill, id: string, a: { linePt: number; small: number }): { defs: string; look: string; edge: number } {
  const edge = Math.max(0.5, a.linePt * 0.75);
  const line = ` stroke="${esc(color)}" stroke-width="${r2(edge)}"`;
  if (fill === "tint") return { defs: "", look: `fill="${esc(color)}" fill-opacity="0.35"${line}`, edge };
  if (fill === "open") return { defs: "", look: `fill="#ffffff"${line}`, edge };
  if (fill === "stripes") {
    const step = a.small * 0.5;
    return { defs: `<defs><pattern id="${id}" patternUnits="userSpaceOnUse" width="${r2(step)}" height="${r2(step)}" patternTransform="rotate(45)"><rect width="${r2(step)}" height="${r2(step)}" fill="#ffffff"/><path d="M0 0V${r2(step)}" stroke="${esc(color)}" stroke-width="${r2(step * 0.9)}"/></pattern></defs>`, look: `fill="url(#${id})"${line}`, edge };
  }
  return { defs: "", look: `fill="${esc(color)}" stroke="none"`, edge: 0 };
}

function drawBars(s: Series, a: BarFrame): string {
  const { width, base, fill } = s.bars!;
  const boxes = new Map<string, string>();
  const colors = [...new Set(s.tints ?? [s.color])];
  const looks = new Map(colors.map((c, i) => [c, fillOf(c, fill, `${a.id}-${i}`, a)]));
  s.x.forEach((x, i) => {
    if (!Number.isFinite(s.y[i]) || (a.log && s.y[i] <= 0) || s.y[i] === base[i]) return;
    const color = s.tints?.[i] ?? s.color;
    const { edge } = looks.get(color)!;
    const [l, r] = [a.px(x - width / 2) + edge / 2, a.px(x + width / 2) - edge / 2];
    const [to, from] = [Math.min(Math.max(a.py(s.y[i]), -2000), 4000), a.log ? a.bottom : a.py(base[i])];
    // the outline lies inside the bar, so that its end is where the value is
    const tip = to + (to < from ? edge / 2 : -edge / 2);
    boxes.set(color, `${boxes.get(color) ?? ""}M${r2(l)} ${r2(from)}V${r2(tip)}H${r2(r)}V${r2(from)}Z`);
  });
  return [...boxes].map(([c, d]) => `${looks.get(c)!.defs}<path class="bars" d="${d}" ${looks.get(c)!.look}/>`).join("");
}

/** The values over bars and points, clear of their error bars and of single measurements. All are turned where one is too wide for its place. */
function textsOver(series: Series[], size: number, px: (v: number) => number, py: (v: number) => number, bottom: number): Tag[] {
  const mine = series.filter((s) => s.texts && !s.bars?.stacked);
  if (!mine.length) return [];
  const places = mine.flatMap((s) => Array.from(s.x)).sort((a, b) => a - b);
  let pitch = Infinity;
  for (let i = 1; i < places.length; i++) if (places[i] - places[i - 1] > 1e-6) pitch = Math.min(pitch, px(places[i]) - px(places[i - 1]));
  const upright = mine.some((s) => s.texts!.some((t) => textWidth(t) * size > pitch - size * 0.15));
  return mine.flatMap((s) => s.texts!.flatMap((text, i): Tag[] => {
    if (!text || !Number.isFinite(py(s.y[i]))) return [];
    const under = s.bars !== undefined && py(s.y[i]) > py(s.bars.base[i]) + 0.01;
    const near = (x: number) => Math.abs(x - s.x[i]) < 0.5 * (s.bars?.width ?? 0.5);
    const ends = [py(s.y[i]), ...(s.spread && s.spread[i] > 0 ? (s.reach ? [s.reach.low[i], s.reach.high[i]] : [s.y[i] - s.spread[i], s.y[i] + s.spread[i]]).map(py) : []), ...(s.dots ? Array.from(s.dots.y).filter((_, k) => near(s.dots!.x[k])).map(py) : [])].filter(Number.isFinite);
    const [width, height] = upright ? [size * 1.12, textWidth(text) * size] : [textWidth(text) * size, size * 1.1];
    const off = size * (s.marks ? 0.5 : s.dots ? 0.3 : 0.2);
    const y = under ? Math.min(Math.max(...ends), bottom) + off : Math.min(...ends) - off - height;
    return [{ text, x: px(s.x[i]) - width / 2, y, width, height, ...(upright && { upright: true }) }];
  }));
}

/** The values in the parts of stacked bars, where there is space for them. */
function textsIn(s: Series, size: number, px: (v: number) => number, py: (v: number) => number): string {
  const { width, base, fill } = s.bars!;
  const wide = px(width) - px(0);
  const dark = fill === "solid" && brightness(s.color) < 0.3;
  const all = s.texts!.map((t, i) => {
    const [a, b] = [py(base[i]), py(s.y[i])];
    return !t || !(Math.abs(a - b) > size * 1.05) || textWidth(t) * size > wide - size * 0.2 ? "" : `<text x="${r2(px(s.x[i]))}" y="${r2((a + b) / 2 + size * 0.35)}">${markup(t, size)}</text>`;
  });
  return `<g font-size="${r2(size)}" text-anchor="middle" fill="${dark ? "#ffffff" : INK}">${all.join("")}</g>`;
}

/** A name under its bars: in one or more lines, or slanting or upright where names are long. */
function writeName(lines: string[], turn: number, x: number, y: number, size: number): string {
  if (!turn) return lines.map((l, i) => `<text x="${r2(x)}" y="${r2(y + size * (0.76 + i * 1.18))}" text-anchor="middle">${markup(l, size)}</text>`).join("");
  return `<text transform="translate(${r2(x + size * (turn === 90 ? 0.35 : 0.25))} ${r2(y + size * (turn === 90 ? 0 : 0.42))}) rotate(${-turn})" text-anchor="end">${markup(lines[0], size)}</text>`;
}

function filled(s: Series, width: number): Series {
  const [x, y]: number[][] = [[], []];
  s.x.forEach((from, i) => {
    for (let k = 0; k <= 12; k++) {
      x.push(from + (k * width) / 12, from + (k * width) / 12);
      y.push(...(k % 2 ? [s.y[i], 0] : [0, s.y[i]]));
    }
  });
  return { ...s, x: Float64Array.from(x), y: Float64Array.from(y) };
}

/** The same line without a part of its horizontal axis. It ends where that part begins, and goes on where it ends. */
function split(s: Series, [a, b]: [number, number]): Series {
  const [x, y]: number[][] = [[], []];
  const put = (p: number, q: number) => (x.push(p), y.push(q));
  const before = s.x.findLastIndex((v) => v <= a);
  const after = s.x.findIndex((v) => v >= b);
  for (let i = 0; i <= before; i++) put(s.x[i], s.y[i]);
  if (s.x[before] < a) put(a, valueAt(s, a));
  put((a + b) / 2, NaN);
  if (after >= 0 && s.x[after] > b) put(b, valueAt(s, b));
  if (after >= 0) for (let i = after; i < s.x.length; i++) put(s.x[i], s.y[i]);
  return { ...s, x: Float64Array.from(x), y: Float64Array.from(y) };
}

interface Strip {
  left: number;
  right: number;
  top: number;
  bottom: number;
  f: number;
  small: number;
  tick: number;
  gap: number;
  lw: number;
  linePt: number;
  id: string;
  /** Its title, and where the middle of that is. */
  title: { text: string; at: number };
  /** Where the lowest number of the axis above it is. */
  numbersTo: number;
}

function residualStrip(r: NonNullable<FigureOptions["residuals"]>, color: string, a: Strip, xRange: [number, number], px: (v: number) => number): string {
  let most = 0;
  let d = "";
  let dots = "";
  for (let i = 0; i < r.x.length; i++) if (Number.isFinite(r.y[i]) && r.x[i] >= xRange[0] && r.x[i] <= xRange[1]) most = Math.max(most, Math.abs(r.y[i]));
  const mark = most <= 5 ? 3 : Math.max(5, Number((most * 0.8).toPrecision(1)));
  const limit = Math.max(4.2, most * 1.05);
  const mid = (a.top + a.bottom) / 2;
  const py = (v: number) => mid - (v / limit) * ((a.bottom - a.top) / 2);
  for (let i = 0; i < r.x.length; i++) {
    if (!Number.isFinite(r.y[i]) || (r.x[i + 1] ?? r.x[i]) < xRange[0] || (r.x[i - 1] ?? r.x[i]) > xRange[1]) continue;
    if (r.sticks) {
      if (r.x[i] < xRange[0] || r.x[i] > xRange[1]) continue;
      const [x, y, size] = [px(r.x[i]), py(r.y[i]), Math.max(1, a.linePt * 1.4)];
      d += `M${r2(x)} ${r2(mid)}V${r2(y)}`;
      dots += `<circle cx="${r2(x)}" cy="${r2(y)}" r="${r2(size)}"/>`;
    } else d += `${d ? "L" : "M"}${r2(px(r.x[i]))} ${r2(py(r.y[i]))}`;
  }
  const values = [mark, 0, -mark];
  // in a low strip three numbers would stand on each other, and one says enough beside the line in the middle
  const kept: number[] = [];
  for (const v of [-mark, mark, 0]) if (py(v) - a.numbersTo > a.small * 0.72 && kept.every((k) => Math.abs(py(k) - py(v)) > a.small * 0.85)) kept.push(v);
  return [
    `<path d="M${r2(a.left)} ${r2(mid)}H${r2(a.right)}" stroke="#b5b5b5" stroke-width="0.5" fill="none"/>`,
    `<path d="${d}" stroke="${esc(color)}" stroke-width="${r2(a.linePt * 0.6)}" stroke-linejoin="round" fill="none" clip-path="url(#${a.id}under)"/>`,
    dots && `<g fill="${esc(color)}">${dots}</g>`,
    `<path d="M${r2(a.left)} ${r2(a.top)}H${r2(a.right)}V${r2(a.bottom)}H${r2(a.left)}Z${values.map((v) => `M${r2(a.left)} ${r2(py(v))}h${r2(-a.tick)}`).join("")}" fill="none" stroke="${INK}" stroke-width="${r2(a.lw)}"/>`,
    `<g font-size="${r2(a.small)}">${values.filter((v) => kept.includes(v)).map((v) => `<text x="${r2(a.left - a.tick - a.gap)}" y="${r2(py(v) + a.small * 0.35)}" text-anchor="end">${number(v, 0)}</text>`).join("")}</g>`,
    `<text transform="translate(${r2(a.f * 1.25)} ${r2(a.title.at)}) rotate(-90)" text-anchor="middle" font-size="${r2(a.small)}">${a.title.text}</text>`,
  ].join("");
}

/** Sticks for the lines of one crystal, with its name where it covers fewest of them. */
function referenceRow(r: Reference, a: Pick<Strip, "left" | "right" | "top" | "bottom" | "small" | "lw" | "linePt">, xRange: [number, number], px: (v: number) => number): string {
  const seen = r.lines.filter((l) => l.x >= xRange[0] && l.x <= xRange[1]);
  const tall = a.bottom - a.top;
  // weak lines have to stay visible, as they tell crystals apart
  const sticks = seen.map((l) => `M${r2(px(l.x))} ${r2(a.bottom)}V${r2(a.bottom - tall * 0.92 * Math.max(0.07, Math.min(1, l.height)))}`).join("");
  const width = textWidth(r.name) * a.small;
  const pad = a.small * 0.4;
  const under = (x: number) => seen.reduce((sum, l) => sum + (px(l.x) > x - 1 && px(l.x) < x + width + 1 ? 0.15 + l.height : 0), 0);
  const last = Math.max(a.left + pad, a.right - pad - width);
  const places = Array.from({ length: 13 }, (_, i) => (i % 2 ? a.left + pad + ((last - a.left - pad) * (i + 1)) / 24 : last - ((last - a.left - pad) * i) / 24));
  const x = [a.left + pad, last, ...places].reduce((best, p) => (under(p) < under(best) - 1e-6 ? p : best));
  const name = (more: string) => `<text x="${r2(x)}" y="${r2(a.top + a.small * 0.98)}" font-size="${r2(a.small)}"${more}>${markup(r.name, a.small)}</text>`;
  return [
    `<path d="${sticks}" stroke="${esc(r.color)}" stroke-width="${r2(Math.max(0.6, a.linePt * 0.8))}" fill="none"/>`,
    name(` stroke="#ffffff" stroke-width="${r2(a.small * 0.3)}" stroke-linejoin="round"`),
    name(""),
    `<path d="M${r2(a.left)} ${r2(a.top)}V${r2(a.bottom)}H${r2(a.right)}V${r2(a.top)}" fill="none" stroke="${INK}" stroke-width="${r2(a.lw)}"/>`,
  ].join("");
}

interface Tag extends Box {
  text: string;
  upright?: boolean;
  /** A thin line from the band to a label that had to move aside: straight on to the height `knee`, and then to the label. */
  lead?: { x: number; y: number; knee: number; to: [number, number] };
  color?: string;
  /** It stands on a line, which stops around the letters. */
  crossed?: boolean;
}

/** Drawn before any of the letters, so that a line never crosses the label of another band. */
const leadOf = ({ lead: l }: Tag): string => (l ? `<path d="M${r2(l.x)} ${r2(l.y)}V${r2(l.knee)}L${r2(l.to[0])} ${r2(l.to[1])}" stroke="#8a8a8a" stroke-width="0.4" fill="none"/>` : "");

/** What the two parts of such a line run through. */
const alongLead = ({ lead: l }: Tag): Box[] => (l ? [[l.x, l.y, l.x, l.knee], [l.x, l.knee, ...l.to]].map(([a, b, c, d]) => ({ x: Math.min(a, c), y: Math.min(b, d), width: Math.abs(a - c), height: Math.abs(b - d) })) : []);

function writeTag(t: Tag, size: number, crossed: boolean): string {
  const at = t.upright ? `transform="translate(${r2(t.x + t.width / 2 + size * 0.35)} ${r2(t.y + t.height / 2)}) rotate(-90)"` : `x="${r2(t.x + t.width / 2)}" y="${r2(t.y + size * 0.82)}"`;
  const text = (more: string) => `<text ${at}${more}>${markup(t.text, size)}</text>`;
  // white behind the letters, because in a crowd some have to stand on another trace or on the line of another label
  return `${t.upright || crossed ? text(` stroke="#ffffff" stroke-width="${r2(size * 0.35)}" stroke-linejoin="round"`) : ""}${text(t.color ? ` fill="${t.color}"` : "")}`;
}

/** How far an upright label may stand from its band, in label widths. Beyond that, lines cross and can't be followed. */
const ASTRAY = 2.5;

/** Where to put the middles of labels that are `width` wide, as near as possible to where they belong and in the same order. */
function spread(at: number[], width: number, lo: number, hi: number): number[] {
  // least squares with a smallest distance between neighbours: pool those that would overlap
  const pools: { sum: number; n: number }[] = [];
  at.forEach((v, i) => {
    pools.push({ sum: v - i * width, n: 1 });
    while (pools.length > 1 && pools.at(-2)!.sum / pools.at(-2)!.n > pools.at(-1)!.sum / pools.at(-1)!.n) {
      const last = pools.pop()!;
      pools.at(-1)!.sum += last.sum;
      pools.at(-1)!.n += last.n;
    }
  });
  const last = hi - width / 2 - (at.length - 1) * width;
  return pools.flatMap((p) => new Array<number>(p.n).fill(p.sum / p.n)).map((v, i) => Math.max(lo + width / 2, Math.min(v, last)) + i * width);
}

/**
 * Upright labels in a row beside their bands. Where bands are closer together than the letters are tall, the
 * labels spread out as little as they can, and a thin line leads back to the band. Where that isn't enough, the
 * labels of the weakest bands are left out.
 */
function placeUpright(labels: FigureLabel[], series: Series[], size: number, a: { left: number; right: number }, xRange: [number, number], px: (v: number) => number, py: (v: number) => number, omitted: string[], taken: Box[]): Tag[] {
  const out: Tag[] = [];
  const width = size * 1.12;
  const gap = size * 0.3;
  // the trace nearest to where its labels come from goes first, and those of the others go around them
  const depth = (of: number | undefined) => {
    const ys = labels.filter((l) => l.of === of && Number.isFinite(py(l.y))).map((l) => py(l.y));
    return ys.reduce((a, b) => a + b, 0) / Math.max(ys.length, 1);
  };
  for (const of of [...new Set(labels.map((l) => l.of))].sort((p, q) => (labels[0].below ? depth(p) - depth(q) : depth(q) - depth(p)))) {
    const before = out.length;
    const row = labels.filter((l) => l.of === of && l.x >= xRange[0] && l.x <= xRange[1] && Number.isFinite(py(l.y))).sort((p, q) => px(p.x) - px(q.x));
    let middle: number[];
    for (;;) {
      middle = spread(row.map((l) => px(l.x)), width, a.left, a.right);
      const off = middle.map((v, i) => Math.abs(v - px(row[i].x)));
      const worst = off.indexOf(Math.max(...off));
      if (!(off[worst] > ASTRAY * width)) break;
      // the crowd that pushed it: labels that touch, one after another
      let [i, j] = [worst, worst];
      while (i > 0 && middle[i] - middle[i - 1] < width * 1.001) i--;
      while (j < row.length - 1 && middle[j + 1] - middle[j] < width * 1.001) j++;
      // a label that has space around its own band isn't the one that makes the crowd
      const near = (k: number, o: number) => row[o] !== undefined && Math.abs(px(row[k].x) - px(row[o].x)) < width;
      const crowd = row.slice(i, j + 1).filter((_, k) => near(i + k, i + k - 1) || near(i + k, i + k + 1));
      const least = (crowd.length ? crowd : row.slice(i, j + 1)).reduce((p, q) => ((q.weight ?? 0) < (p.weight ?? 0) ? q : p));
      omitted.push(least.text);
      row.splice(row.indexOf(least), 1);
    }
    const own = of === undefined ? series : series.slice(of, of + 1);
    const all = row.map((l, i) => {
      const [at, x] = [px(l.x), middle[i]];
      return { text: l.text, at, x, tip: py(l.y), from: Math.min(at, x) - width / 2, to: Math.max(at, x) + width / 2, height: textWidth(l.text) * size };
    });
    /** 1 where labels stand under their bands, and -1 where they stand over them. */
    const way = labels[0].below ? 1 : -1;
    while (all.length) {
      // labels that share a part of the axis stand in one row. Their lines go straight past all bands of the row and only
      // then aside, so that none crosses a band or another line
      const crowd = all.splice(0, 1);
      while (all.length && all[0].from < Math.max(...crowd.map((l) => l.to)) - 0.01) crowd.push(...all.splice(0, 1));
      const [from, to] = [crowd[0].from, Math.max(...crowd.map((l) => l.to))];
      /** The furthest that the trace reaches towards the labels where they stand. */
      let edge = Math.max(...crowd.map((l) => way * l.tip));
      for (const s of own) for (let k = 0; k < s.x.length; k++) {
        const p = px(s.x[k]);
        if (p >= from && p <= to && Number.isFinite(s.y[k])) edge = Math.max(edge, way * py(s.y[k]));
      }
      const aside = Math.max(...crowd.map((l) => Math.abs(l.x - l.at)));
      const slope = size * Math.min(1.4, 0.45 + (0.35 * aside) / width);
      const led = aside > size * 0.12 || crowd.some((l) => edge - way * l.tip > size);
      /** The end of the labels that is nearest to the trace. */
      let start = edge + (led ? gap + slope : gap);
      const boxOf = (l: (typeof crowd)[number]): Box => ({ x: l.x - width / 2, y: way > 0 ? start : -start - l.height, width, height: l.height });
      const hit = () => [...taken, ...out.slice(0, before)].find((t) => crowd.map(boxOf).some((b) => t.x < b.x + width - 0.01 && t.x + t.width > b.x + 0.01 && t.y < b.y + b.height && t.y + t.height > b.y));
      for (let t = hit(); t; t = hit()) start = (way > 0 ? t.y + t.height : -t.y) + gap;
      for (const l of crowd) {
        const moved = led || start - way * l.tip > gap + size;
        const [y, end] = [way * l.tip + size * 0.12, start - size * 0.12];
        out.push({ text: l.text, upright: true, ...boxOf(l), lead: moved ? { x: l.at, y: way * y, knee: way * Math.max(y, end - slope), to: [l.x, way * end] } : undefined });
      }
    }
  }
  return out;
}

/**
 * The areas of parts of a trace: a bracket under the trace, as wide as the part, with the number under it. Where numbers
 * would touch, all are written upwards.
 */
function laySpans(spans: Span[], series: Series[], size: number, a: { left: number; right: number; top: number; bottom: number }, px: (v: number) => number, py: (v: number) => number): (Box & { svg: string })[] {
  return [...new Set(spans.map((s) => s.of))].flatMap((of) => {
    const s = series[of];
    if (!s) return [];
    const mine = spans.filter((q) => q.of === of).map((q) => ({ ...q, ends: [px(q.from), px(q.to)].map((v) => Math.min(Math.max(v, a.left), a.right)).sort((p, q) => p - q) as [number, number] })).sort((p, q) => p.ends[0] - q.ends[0]);
    const middle = mine.map((q) => (q.ends[0] + q.ends[1]) / 2);
    const flat = middle.every((v, i) => !i || v - middle[i - 1] > ((textWidth(mine[i].text) + textWidth(mine[i - 1].text)) / 2 + 0.4) * size);
    const at = flat ? middle : spread(middle, size * 1.05, a.left, a.right);
    const line = Math.min(Math.max(py(s.shift ?? 0), a.top), a.bottom) + size * 0.4;
    const largest = Math.max(...mine.map((q) => areaOf(s, q)));
    return mine.map((q, i) => {
      const [l, r] = q.ends;
      const wide = textWidth(q.text) * size;
      const start = line + size * 0.75;
      const lead = Math.abs(at[i] - middle[i]) > 0.5 ? `M${r2(middle[i])} ${r2(line + size * 0.3)}L${r2(at[i])} ${r2(start)}` : `M${r2(middle[i])} ${r2(line + size * 0.3)}V${r2(line + size * 0.55)}`;
      const bracket = `<path d="M${r2(l)} ${r2(line)}v${r2(size * 0.3)}H${r2(r)}v${r2(-size * 0.3)}${lead}" fill="none" stroke="${INK}" stroke-width="${r2(size * 0.06)}"/>`;
      const text = flat ? `<text x="${r2(at[i])}" y="${r2(start + size * 0.75)}">${markup(q.text, size)}</text>` : `<text transform="translate(${r2(at[i] + size * 0.35)} ${r2(start)}) rotate(-90)" text-anchor="end">${markup(q.text, size)}</text>`;
      return { svg: `${q.curve ? rising(s, q, largest, a, px, py) : ""}${bracket}${text}`, x: Math.min(l, at[i] - (flat ? wide : size) / 2), y: line, width: Math.max(r - l, flat ? wide : size), height: start + (flat ? size : wide) - line };
    });
  });
}

function areaOf(s: Series, q: Pick<Span, "from" | "to">): number {
  let sum = 0;
  for (let i = 1; i < s.x.length; i++) if (s.x[i] > q.from && s.x[i] <= q.to) sum += ((s.y[i] + s.y[i - 1]) / 2 - (s.shift ?? 0)) * (s.x[i] - s.x[i - 1]);
  return sum;
}

/** The line that rises with the area, from the left to the right. The largest area takes a third of the height. */
function rising(s: Series, q: Pick<Span, "from" | "to">, largest: number, a: { top: number; bottom: number }, px: (v: number) => number, py: (v: number) => number): string {
  if (!(largest > 0)) return "";
  const inside: number[] = [];
  for (let i = 1; i < s.x.length; i++) if (s.x[i] > q.from && s.x[i] <= q.to) inside.push(i);
  if (px(1) < px(0)) inside.reverse();
  const tall = (0.33 * (a.bottom - a.top)) / largest;
  const foot = py(s.shift ?? 0) - 0.1 * (a.bottom - a.top);
  let sum = 0;
  const d = inside.map((i, k) => {
    sum += ((s.y[i] + s.y[i - 1]) / 2 - (s.shift ?? 0)) * (s.x[i] - s.x[i - 1]);
    return `${k ? "L" : "M"}${r2(px(s.x[i]))} ${r2(Math.max(a.top, foot - sum * tall))}`;
  }).join("");
  return `<path class="rising" d="${d}" fill="none" stroke="#2e7d5b" stroke-width="0.6"/>`;
}

/** Boxes for the labels: over their points or just to one side, where they cover least, and stacked where they would overlap. */
function placeLabels(labels: FigureLabel[], series: Series[], size: number, a: { left: number; right: number }, xRange: [number, number], px: (v: number) => number, py: (v: number) => number): Tag[] {
  const out: Tag[] = [];
  const height = size * 1.1;
  /** A subscript hangs out of the box below. */
  const hangs = (text: string) => (text.includes("_{") ? size * 0.22 : 0);
  for (const l of [...labels].sort((p, q) => p.y - q.y)) {
    if (l.x < xRange[0] || l.x > xRange[1]) continue;
    const width = textWidth(l.text) * size;
    const start = l.below ? py(l.y) + size * 0.35 : py(l.y) - height - size * 0.25;
    const inside = (v: number) => Math.min(Math.max(v, a.left + size * 0.3), a.right - size * 0.3 - width);
    const crossed = (v: number) => series.reduce((n, s) => n + s.x.reduce((m, q, i) => m + Number(px(q) > v - 1 && px(q) < v + width + 1 && py(s.y[i]) > start - 1 && py(s.y[i]) < start + height + 1), 0), 0);
    const places = [0.5, 0.85, 0.15, 1.05, -0.05].map((share) => inside(px(l.x) - share * width));
    const hits = places.map(crossed);
    const x = places[hits.indexOf(Math.min(...hits))];
    let y = start;
    if (!Number.isFinite(y)) continue;
    const hit = () => out.find((t) => t.x < x + width + size * 0.3 && t.x + t.width > x - size * 0.3 && t.y < y + height + hangs(l.text) && t.y + t.height + hangs(t.text) > y);
    for (let t = hit(); t; t = hit()) y = l.below ? t.y + t.height + hangs(t.text) + 0.01 : t.y - height - hangs(l.text) - 0.01;
    out.push({ text: l.text, x, y, width, height });
  }
  return out;
}

/** Labels that touch their point from the side where they cover nothing. The first ones choose first. */
function placeAround(labels: FigureLabel[], series: Series[], size: number, a: { left: number; right: number; top: number; bottom: number }, px: (v: number) => number, py: (v: number) => number): Tag[] {
  const out: Tag[] = [];
  const height = size * 1.1;
  const dots = labels.length ? series.flatMap((s) => Array.from(s.x, (x, i) => [px(x), py(s.y[i])])).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y)) : [];
  for (const l of labels) {
    const [x, y, width] = [px(l.x), py(l.y), textWidth(l.text) * size];
    if (!(x >= a.left && x <= a.right && y >= a.top && y <= a.bottom)) continue;
    const gap = size * 0.5;
    const slant = gap * 0.75;
    const sides: [number, number][] = [
      [x - width / 2, y - gap - height],
      [x - slant - width, y - slant - height * 0.8],
      [x + slant, y - slant - height * 0.8],
      [x + gap, y - height / 2],
      [x - gap - width, y - height / 2],
      [x + slant, y + slant - height * 0.2],
      [x - width / 2, y + gap],
      [x - slant - width, y + slant - height * 0.2],
    ];
    const near = size * 0.3;
    const free = ([u, v]: [number, number]) =>
      u > a.left + 1 && u + width < a.right - 1 && v > a.top + 1 && v + height < a.bottom - 1 &&
      !dots.some(([p, q]) => p > u - near && p < u + width + near && q > v - near * 0.6 && q < v + height + near * 0.6) &&
      !out.some((t) => t.x < u + width + near && t.x + t.width > u - near && t.y < v + height && t.y + t.height > v);
    const at = sides.find(free);
    if (at) out.push({ text: l.text, x: at[0], y: at[1], width, height, ...(l.color && { color: legible(l.color) }) });
  }
  return out;
}

type Corner = "tl" | "tr" | "bl" | "br";

interface Key extends Shortened {
  /** The lines of each name. */
  rows: string[][];
  /** Where each name begins, from the corner of the key. */
  at: [number, number][];
  /** How wide each name is, with its line. */
  wide: number[];
  /** Length of the line drawn beside each name. */
  dash: number;
  line: number;
  width: number;
  height: number;
}

/** Lay out the key in at most `most` points, with up to `lines` lines for each name. */
function measureKey(series: Series[], size: number, most: number, lines = 2): Key {
  const dash = size * 1.7;
  const beside = dash + size * 0.45;
  const line = size * 1.3;
  const names = fitNames(series.map(nameOf), (most - beside) / size, lines);
  const at: [number, number][] = [];
  let height = 0;
  for (const r of names.rows) {
    at.push([0, height]);
    height += line + (r.length - 1) * LEADING * size;
  }
  const wide = names.rows.map((r) => beside + Math.max(...r.map(textWidth)) * size);
  return { ...names, at, wide, dash, line, height, width: Math.max(...wide) };
}

/** The same key in `n` columns, one after the other from the top down. */
function inColumns(key: Key, n: number, size: number): Key {
  const each = Math.ceil(key.rows.length / n);
  const at: [number, number][] = [];
  let [x, width, height] = [0, 0, 0];
  key.rows.forEach((_, i) => {
    const first = i - (i % each);
    if (i && i === first) x = width + size * 1.2;
    at.push([x, key.at[i][1] - key.at[first][1]]);
    width = Math.max(width, x + key.wide[i]);
    height = Math.max(height, (key.at[i + 1]?.[1] ?? key.height) - key.at[first][1]);
  });
  return { ...key, at, width, height };
}

/** The key in as few columns as make it no taller than `tall`, as long as they fit into `wide`. */
function columned(key: Key, tall: number, wide: number, size: number): Key {
  let best = key;
  for (let n = 2; n <= key.rows.length && best.height > tall; n++) {
    const k = inColumns(key, n, size);
    if (k.width > wide) break;
    best = k;
  }
  return best;
}

/** The same, but without the last names if there is no space for them, which the page says. */
function squeezed(key: Key, tall: number, wide: number, size: number): Key {
  const all = columned(key, tall, wide, size);
  if (all.height <= tall) return all;
  const columns = new Set(all.at.map(([x]) => x)).size;
  const each = key.at.filter((_, i) => (key.at[i + 1]?.[1] ?? key.height) <= tall).length;
  const n = Math.max(1, each) * columns;
  return inColumns({ ...key, rows: key.rows.slice(0, n), at: key.at.slice(0, n), height: key.at[n]?.[1] ?? key.height }, columns, size);
}

const nameOf = (s: Series) => s.label + (s.suffix ?? "");
/** From one line of a name to the next, in letter heights. */
const LEADING = 1.1;
/** Whether every name is whole. */
const asGiven = (n: Shortened) => !n.shared && !n.cut.length;
/** Whether every name is whole and on one line. */
const simple = (k: Key) => asGiven(k) && k.rows.every((r) => r.length === 1);

/** Names that stand on the traces, each on one line. */
const lineNames = (series: Series[], size: number, left: number, right: number) => fitNames(series.map(nameOf), ((right - left) * 0.7) / size, 1);

/** The names of traces that are moved apart, each just over its line where that is flat, and in its colour. */
function namesOn(series: Series[], size: number, a: { left: number; right: number }, px: (v: number) => number, py: (v: number) => number, taken: Box[]): Tag[] {
  const labels = lineNames(series, size, a.left, a.right).rows.flat();
  const step = size / 2;
  const runs = series.map((s) => runOf(s, a, step, px, py));
  return series.map((s, k) => {
    const [width, height] = [textWidth(labels[k]) * size, size * 1.1];
    const { high } = runs[k];
    const line = py(s.shift ?? 0);
    const above = Math.max(-Infinity, ...series.map((o) => py(o.shift ?? 0)).filter((v) => v < line - 1));
    const place = (x: number): Box & { cost: number; hits: number } => {
      const from = Math.floor((x - a.left) / step);
      const to = from + Math.ceil(width / step) + 1;
      const top = Math.min(line, ...high.subarray(Math.max(0, from), to));
      let y = top - size * 0.35 - height;
      const hit = () => taken.find((t) => t.x < x + width + size * 0.3 && t.x + t.width > x - size * 0.3 && t.y < y + height + size * 0.2 && t.y + t.height > y - size * 0.2);
      for (let t = hit(); t; t = hit()) y = t.y - size * 0.25 - height;
      // the bands of the traces beside it can reach down or up to where the name would be
      const hits = runs.reduce((n, r, i) => n + (i === k ? 0 : r.high.subarray(Math.max(0, from), to).filter((h, j) => h < y + height && r.low[Math.max(0, from) + j] > y).length), 0);
      // over the labels of its own peaks is better than in the trace above
      return { x, y, width, height, hits, cost: (line - y - height) / size + (y < above ? 8 : 0) + (hits ? 10 + hits : 0) };
    };
    // on the left if there is room, or else on the right, or else wherever the line is lowest
    const [first, last] = [a.left + size * 0.3, a.right - width - size * 0.3];
    const all = [first, last, ...Array.from({ length: Math.max(0, Math.floor((last - first) / size)) }, (_, i) => first + (i + 1) * size)].map((x, i) => ({ ...place(x), i }));
    const best = all.reduce((p, q) => (q.cost < p.cost - 0.3 ? q : p));
    return { text: labels[k], x: best.x, y: best.y, width, height, color: legible(s.color), crossed: best.hits > 0 };
  });
}

/** How high and how low a line runs in each piece of the axis, also where its readings lie far apart. */
function runOf(s: Series, a: { left: number; right: number }, step: number, px: (v: number) => number, py: (v: number) => number): { high: Float64Array; low: Float64Array } {
  const n = Math.ceil((a.right - a.left) / step) + 1;
  const [high, low] = [new Float64Array(n).fill(Infinity), new Float64Array(n).fill(-Infinity)];
  const mark = (x: number, y: number) => {
    const j = Math.floor((x - a.left) / step);
    if (j >= 0 && j < n) [high[j], low[j]] = [Math.min(high[j], y), Math.max(low[j], y)];
  };
  let last: [number, number] | null = null;
  for (let i = 0; i < s.x.length; i++) {
    const p: [number, number] = [px(s.x[i]), py(s.y[i])];
    if (!Number.isFinite(p[1])) {
      last = null;
      continue;
    }
    const parts = last ? Math.min(n, Math.ceil(Math.abs(p[0] - last[0]) / step)) : 1;
    for (let j = 1; j <= parts; j++) {
      const [x, y] = last ? [last[0] + ((p[0] - last[0]) * j) / parts, last[1] + ((p[1] - last[1]) * j) / parts] : p;
      mark(x, y);
    }
    // a steep line passes all heights between two readings
    if (last) mark(p[0], last[1]);
    last = p;
  }
  return { high, low };
}

/** What notes take up. An arrow is as good as a row of small boxes. */
const takenBy = (notes: FigureNote[], places: NotePlace[]): Box[] =>
  places.flatMap(({ ends, box }, i): Box[] => {
    if ((notes[i].kind === "box" || notes[i].kind === "ring") && ends.length === 2) {
      const [x, y, w, h] = [Math.min(ends[0][0], ends[1][0]), Math.min(ends[0][1], ends[1][1]), Math.abs(ends[0][0] - ends[1][0]), Math.abs(ends[0][1] - ends[1][1])];
      return [...(box ? [box] : []), { x, y, width: w, height: 1 }, { x, y: y + h - 1, width: w, height: 1 }, { x, y, width: 1, height: h }, { x: x + w - 1, y, width: 1, height: h }];
    }
    const [a, b] = notes[i].kind === "arrow" ? ends : [];
    return [...(box ? [box] : []), ...(b ? [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => ({ x: a[0] + t * (b[0] - a[0]) - 1, y: a[1] + t * (b[1] - a[1]) - 1, width: 2, height: 2 })) : [])];
  });

function spot(corner: Corner, key: Key, a: { left: number; right: number; top: number; bottom: number; small: number }): [number, number] {
  const inset = a.small * 0.6;
  return [corner[1] === "r" ? a.right - inset - key.width : a.left + inset, corner[0] === "t" ? a.top + inset : a.bottom - inset - key.height];
}

/** Side of the squares that the plot is divided into when looking for space, in points. */
const CELL = 2;

/** Counts, for any box, the squares of the plot that a curve passes through. */
function crowding(series: Series[], a: { left: number; right: number; top: number; bottom: number }, px: (v: number) => number, py: (v: number) => number): (b: Box) => number {
  const [nx, ny] = [Math.ceil((a.right - a.left) / CELL), Math.ceil((a.bottom - a.top) / CELL)];
  const sum = new Int32Array((nx + 1) * (ny + 1));
  const mark = (x: number, y: number) => {
    const [i, j] = [Math.floor((x - a.left) / CELL), Math.floor((y - a.top) / CELL)];
    if (i >= 0 && i < nx && j >= 0 && j < ny) sum[(j + 1) * (nx + 1) + i + 1] = 1;
  };
  for (const s of series) {
    let last: [number, number] | null = null;
    for (let i = 0; i < s.x.length; i++) {
      const p: [number, number] = [px(s.x[i]), Math.min(Math.max(py(s.y[i]), a.top - 9), a.bottom + 9)];
      if (!Number.isFinite(p[1])) {
        last = null;
        continue;
      }
      if (s.marks) for (const dx of [-3, 0, 3]) for (const dy of [-3, 0, 3]) mark(p[0] + dx, p[1] + dy);
      if (s.marks !== "points" && p[0] > a.left - 50 && p[0] < a.right + 50) {
        const steps = last ? Math.min(2000, Math.ceil(Math.hypot(p[0] - last[0], p[1] - last[1]) / CELL)) : 1;
        for (let k = 1; k <= steps; k++) mark(last ? last[0] + ((p[0] - last[0]) * k) / steps : p[0], last ? last[1] + ((p[1] - last[1]) * k) / steps : p[1]);
      }
      last = p;
    }
  }
  for (let j = 1; j <= ny; j++) for (let i = 1; i <= nx; i++) sum[j * (nx + 1) + i] += sum[(j - 1) * (nx + 1) + i] + sum[j * (nx + 1) + i - 1] - sum[(j - 1) * (nx + 1) + i - 1];
  const col = (x: number, up: (v: number) => number) => Math.min(Math.max(up((x - a.left) / CELL), 0), nx);
  const row = (y: number, up: (v: number) => number) => Math.min(Math.max(up((y - a.top) / CELL), 0), ny);
  return (b) => {
    const [i0, i1, j0, j1] = [col(b.x, Math.floor), col(b.x + b.width, Math.ceil), row(b.y, Math.floor), row(b.y + b.height, Math.ceil)];
    return sum[j1 * (nx + 1) + i1] - sum[j0 * (nx + 1) + i1] - sum[j1 * (nx + 1) + i0] + sum[j0 * (nx + 1) + i0];
  };
}

/** The least of the shares up to `most` that is enough, or 1 where none is. */
function least(most: number, enough: (share: number) => boolean): number {
  if (most < 0.02 || !enough(most)) return 1;
  let [no, yes] = [0, most];
  while (yes - no > 0.02) {
    const mid = (no + yes) / 2;
    if (enough(mid)) yes = mid;
    else no = mid;
  }
  return yes;
}

/** Whether two boxes come closer than `near`. */
const overlap = (a: Box, b: Box, near = 0): boolean => a.x < b.x + b.width + near && a.x + a.width > b.x - near && a.y < b.y + b.height + near && a.y + a.height > b.y - near;

/** Whether a straight line between two points goes through a box. For one point alone, they are the same. */
function through(x0: number, y0: number, x1: number, y1: number, b: Box): boolean {
  let [from, to] = [0, 1];
  for (const [at, by, low, high] of [[x0, x1 - x0, b.x, b.x + b.width], [y0, y1 - y0, b.y, b.y + b.height]]) {
    if (Math.max(at, at + by) <= low || Math.min(at, at + by) >= high) return false;
    if (!by) continue;
    const [a, z] = [(low - at) / by, (high - at) / by];
    from = Math.max(from, Math.min(a, z));
    to = Math.min(to, Math.max(a, z));
  }
  return from < to;
}

/** How many readings, lines between them, and labels the key would cover. */
function covered(series: Series[], key: Key, [x, y]: [number, number], px: (v: number) => number, py: (v: number) => number, tags: Box[]): number {
  const box = { x: x - 3, y: y - 3, width: key.width + 6, height: key.height + 6 };
  let n = tags.filter((t) => overlap(t, box)).length;
  for (const s of series) {
    let [p, q] = [NaN, NaN];
    for (let i = 0; i < s.x.length; i++) {
      const [x1, y1] = [px(s.x[i]), py(s.y[i])];
      const joined = Number.isFinite(q) && s.marks !== "points";
      if (Number.isFinite(y1) && through(joined ? p : x1, joined ? q : y1, x1, y1, box)) n++;
      [p, q] = [x1, y1];
    }
  }
  return n;
}

function drawKey(series: Series[], key: Key, x0: number, y: number, size: number, o: Pick<FigureOptions, "fontPt" | "linePt" | "id">, kind: (s: Series) => number): string {
  const { linePt } = o;
  const rows = series.slice(0, key.rows.length).map((s, i) => {
    const [x, mid] = [x0 + key.at[i][0], y + key.at[i][1] + key.line / 2];
    const point = s.marks ? `<path d="${markPath(s.shape ?? kind(s), x + key.dash / 2, mid, markSize(s, o))}" ${s.hollow ? `fill="#ffffff" stroke="${esc(s.color)}" stroke-width="${r2(markSize(s, o) * 0.32)}"` : `fill="${esc(s.color)}"`}/>` : "";
    const thick = s.width ?? linePt;
    const tint = s.shade ? `<rect x="${r2(x)}" y="${r2(mid)}" width="${r2(key.dash)}" height="${r2(size * 0.4)}" fill="${esc(s.color)}" fill-opacity="0.18"/>` : "";
    const own = s.bars && fillOf(s.color, s.bars.fill, `${o.id ?? ""}key${i}`, { linePt, small: size });
    return (
      (own ? `${own.defs}<rect x="${r2(x + own.edge / 2)}" y="${r2(mid - size * 0.36)}" width="${r2(key.dash - own.edge)}" height="${r2(size * 0.72)}" ${own.look}/>` : s.columns || s.fill ? `<rect x="${r2(x)}" y="${r2(mid - size * 0.32)}" width="${r2(key.dash)}" height="${r2(size * 0.64)}" fill="${esc(s.color)}" fill-opacity="0.35" stroke="${esc(s.color)}" stroke-width="${r2(linePt * 0.75)}"/>` : s.marks === "points" ? point : `${tint}<path d="M${r2(x)} ${r2(mid)}h${r2(key.dash)}" stroke="${esc(s.color)}" stroke-width="${r2(Math.max(thick, 1.2))}" fill="none"${dashes(s.dash, thick)}/>${point}`) +
      key.rows[i].map((t, k) => `<text x="${r2(x + key.dash + size * 0.45)}" y="${r2(mid + size * (0.35 + k * LEADING))}">${markup(t, size)}</text>`).join("")
    );
  });
  return `<g font-size="${r2(size)}">${rows.join("")}</g>`;
}

const dashes = (dash: string, linePt: number) => (dash ? ` stroke-dasharray="${dash.split(" ").map((v) => r2(Number(v) * linePt)).join(" ")}"` : "");
