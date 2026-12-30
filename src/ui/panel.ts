import type { FigureLabel, Reference, Series } from "../core/figure";
import type { Grid } from "../core/grid";
import { list } from "../core/labels";
import type { MapLayer } from "../core/map";
import type { Compound } from "../core/nmrsignals";
import type { PlaneLayer } from "../core/planedraw";
import type { Scene } from "../core/scene";
import type { Points } from "../core/process";
import type { Spectrum, XUnit } from "../core/types";
import type { Report } from "../core/working";
import type { Trace } from "../core/trace";

/** What the measuring panel needs from the page. */
export interface Host {
  /** Traces in the group on screen, hidden ones included. */
  traces(): Trace[];
  /** Traces in every group. */
  all(): Trace[];
  look(t: Trace): { color: string; dash: string; width?: number };
  /** Draw the figure again. */
  redraw(): void;
  /** Move an NMR spectrum by so many ppm, so that this peak is where it should be. */
  placed(t: Trace, by: number, name: string, should: number): void;
  /** A trace was treated in another way, so everything that is made from it changes. */
  changed(t: Trace): void;
  /** Put a trace on the figure that isn't ticked in the list. */
  reveal(t: Trace): void;
  /** A tool was opened or closed. */
  opened(tool: string | null): void;
  /** An answer changed without the figure changing. */
  measured(): void;
  add(spectra: Spectrum[]): void;
  /** Open files that only a measurement needs. Their traces are in the list, and not on the figure. */
  openAside(files: File[]): Promise<void>;
  /** The horizontal unit of the figure. */
  unit(): XUnit;
  /** Which kind of traces is on screen: spectra, decays and so on. */
  group(): string;
  /** Do something as if this kind of traces were on screen. */
  within(group: string, work: () => void): void;
  /** The part of the horizontal axis that is on screen, when the user zoomed in. */
  range(): [number, number] | undefined;
  /** Zoom out along the horizontal axis. */
  whole(): void;
  /** Draw nothing but the figure again, while something on it moves. */
  quick(): void;
  /** The height of the lowest contour of a two-dimensional spectrum on the figure. */
  least(t: Trace): number;
  /** The one-dimensional spectra along the axes of a two-dimensional one. */
  along(t: Trace): (Trace | undefined)[];
  /** How long both axes of the figure are, in their units. */
  view(): { x: number; y: number } | null;
  /** The tool that is open. */
  tool(): string | null;
  /** What the only structure on the figure says about the compound. */
  compound(): Compound | undefined;
}

/** A plot that takes the figure's place while a tool is open. */
export interface View {
  series: Series[];
  yLabel: string;
  /** Where the horizontal axis isn't one of those that traces have. */
  xLabel?: string;
  /** The part being fitted, marked on the plot. */
  range?: [number, number] | null;
  /** The part to show at first. */
  view?: [number, number];
  /** The tool sets the horizontal unit. */
  ownUnit?: boolean;
  /** Fit the vertical axis to the data instead of starting it at zero. */
  high?: boolean;
  residuals?: Points & { sticks?: boolean };
  /** Rows of lines under the plot. */
  references?: Reference[];
  labels?: FigureLabel[];
  hint?: string;
  /** What to write under it, with the gaps of the usual caption. */
  caption: string;
  /** The traces it was made from. */
  from: Trace[];

  /** Heights in colour or in three dimensions, which take the place of lines. */
  map?: MapLayer;
  scene?: Scene;
  /** Lines of equal height with a spectrum along each axis, for two-dimensional NMR. */
  plane?: PlaneLayer;
  /** What it shows, for those who can't see it. */
  title?: string;
  /** The part of the vertical axis to show. */
  yRange?: [number, number];
  /** The part of it to show at first. */
  yView?: [number, number];
  /** The unit of its horizontal axis, where that isn't the one of the figure. Such a plot is always shown whole. */
  unit?: XUnit;
  /** Whether its vertical axis is logarithmic, where the user can't choose that. */
  yLog?: boolean;
  /** Whether the axis on the right is, where it isn\u2019t as the other. */
  rightLog?: boolean;
  /** Both axes have one scale. */
  equal?: "end" | "both";
  /** The numbers on both axes are divided by this. */
  per?: number;
  /** Whether its horizontal axis is logarithmic where that of the figure is. */
  xLog?: boolean;
  /** What tells its vertical axis from that of other plots of the same tool. */
  scale?: string;
  /** Names along the horizontal axis instead of numbers, for a bar chart. */
  names?: string[];
  /** The title of the axis on the right, for the series that are measured there. */
  right?: string;
  /** Something the reader of the plot may be misled by. */
  warning?: string;
  /** The height over the width that suits it. */
  shape?: number;
  /** The heights as a table, for saving. */
  sheet?: { grid: Grid; xLabel: string; yLabel: string; label: string };
  /** What it says at a place on its two axes: names and values. */
  read?(x: number, y: number): [string, string][];
  /** A part of it was dragged over, from here to there on the vertical axis, or all of it is to be seen again. */
  zoomed?(part?: [number, number]): void;
  /** A place on it was clicked. */
  pointed?(x: number, y: number): void;
  /** It was turned by hand, by so many degrees, and may be moving still. */
  turned?(turn: number, tilt: number, done: boolean): void;
  /** Turn it back to where it started. */
  usual?(): void;
}

/** Which measurement an answer belongs to, as its tool says it. */
export interface Measured {
  /** The same measurement of the same traces has the same key. */
  key: string;
  /** What stands above its working. */
  title?: string;
  traces: Trace[];
  /** Cautions that the tool shows itself, where they are of more use. */
  above?: string[];
}

/**
 * All that is kept of a measurement, on the page as in saved work: its tool and settings, and which traces it is of.
 * Never the answer or a number from it, as the traces can be prepared in another way later. It is measured again instead.
 */
export interface Kept {
  tool: string;
  group: string;
  state: unknown;
  /** The ids of its traces, and the key that it had. Work that was saved by older versions doesn't have them. */
  of?: number[];
  key?: string;
}

/** A measurement that was made again, with what came out. */
export interface Made extends Measured {
  report: Report;
}

/** One that was in the text and can't be made any more. */
export interface Lost {
  what: string;
  why: string;
  forget(): void;
}

/** Parts of the panel that every tool uses. */
export interface Parts {
  host: Host;
  /** A measurement is being repeated on another trace, so a peak that was asked for has to be there. */
  strict: boolean;
  form: HTMLElement;
  answer: HTMLElement;
  field(label: string, control: HTMLElement): HTMLElement;
  check(label: string, on: boolean, change: (on: boolean) => void): HTMLElement;
  /** A number box that refreshes only the answer, so it keeps its focus. */
  number(value: string, label: string, change: (v: string) => void, placeholder?: string): HTMLInputElement;
  pick(id: number | undefined, from: Trace[]): Trace;
  /** The choices of a menu. A long name can be cut there, so it is no name for a result. */
  options(list: Trace[]): [string, string][];
  /** What the traces are called in results, in what is copied and in bar charts, where equal names are repeats of a sample. */
  wholeNames(list: Trace[]): string[];
  say(text: string): void;
  /** Put an answer on the page. Whatever is added to it stands above its working. Whoever keeps it keeps the tool and its settings, so everything that it depends on has to be in `state`. */
  show(title: string, r: Report, m: Measured): void;
  /** Take away what stands below this in the answer, and the working, to write them anew. */
  cut(after: Element): void;
  /** Fill in the answer again, and leave the form and the figure. */
  refresh(): void;
  /** Build the form and answer again, and the figure too. */
  again(): void;
  /** Build the form and answer again, and leave the figure. */
  rebuild(): void;
}

/** A tool kept in a file of its own. */
export interface ToolPanel {
  form(): void;
  result(): void;
  view(): View | null;
  dragFits(): boolean;
  /** A range was dragged across the plot, in the unit of the figure. */
  dragged(range: [number, number]): void;
  reset(): void;
  /** Its settings, for saving. Given the traces of a measurement, the choices of the program are written out too. */
  state(of?: Trace[]): object;
  load(saved: unknown): void;
  /** Go over to the settings of another panel of the figure, or to new ones, and hand back those that were in use. */
  swap(next?: unknown): unknown;
}

/** A trace as it is drawn: moved up where traces stand apart, turned over, or divided by its highest value where that was asked for. */
export type Drawn = { trace: Trace; points: { x: Float64Array; y: Float64Array; shift?: number } };

const numbers = new WeakMap<object, number>();
let counted = 0;
/** All of this in one line, to see whether any of it changed. Long lists are known by which ones they are, as they are never changed in place. */
export const lineOf = (what: unknown): string => JSON.stringify(what, (_, v) => (ArrayBuffer.isView(v) ? (numbers.get(v) ?? numbers.set(v, ++counted).get(v)) : v));

/** The band that was chosen at this place. Once its trace was prepared in another way, it stands a little elsewhere. */
export function bandAt<T>(all: T[], at: number | undefined, place: (band: T) => number, reach: number): T | undefined {
  if (at === undefined) return undefined;
  const far = (q: T) => Math.abs(place(q) - at);
  return all.filter((q) => far(q) <= reach).sort((a, b) => far(a) - far(b))[0];
}

/** What is said of a sample that has nothing at the place that was asked for: where its nearest ones are. `write` gives a place with its unit. */
export function nothingNear(what: string, at: number, places: number[], write: (v: number) => string): string {
  const all = [...new Set([...places].sort((a, b) => Math.abs(a - at) - Math.abs(b - at)).map(write))];
  return `It has no ${what} near ${write(at)}${!all.length ? "" : all.length > 2 ? `. The nearest are at ${list(all.slice(0, 2))}` : `, only at ${list(all)}`}.`;
}

/** From the readings to the height at which they are drawn. */
export function drawnAt(t: Trace, points: Drawn["points"]): (y: number) => number {
  let best = 0;
  for (let i = 1; i < t.y.length; i++) if (Math.abs(t.y[i]) > Math.abs(t.y[best])) best = i;
  const shift = points.shift ?? 0;
  const by = (points.y[best] - shift) / t.y[best];
  return (y) => (Number.isFinite(by) ? y * by : y) + shift;
}

/** Take saved settings over, except for any that don't look like the ones they replace. */
export function taken<T extends object>(own: T, saved: unknown): T {
  if (typeof saved !== "object" || saved === null) return own;
  const given = saved as Record<string, unknown>;
  const fits = (mine: unknown, v: unknown) => (mine === undefined ? v === null || typeof v === "number" || (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)) : typeof mine === typeof v && Array.isArray(mine) === Array.isArray(v) && v !== null);
  return Object.assign(own, Object.fromEntries(Object.entries(own).flatMap(([k, mine]) => (Object.hasOwn(given, k) && fits(mine, given[k]) ? [[k, given[k]]] : []))));
}
