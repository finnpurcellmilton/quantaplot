import type { Series } from "../core/figure";
import type { Points } from "../core/process";
import type { Spectrum, XUnit } from "../core/types";
import type { Report } from "../core/working";
import type { Trace } from "./trace";

/** What the measuring panel needs from the page. */
export interface Host {
  /** Traces in the group on screen, hidden ones included. */
  traces(): Trace[];
  /** Traces in every group. */
  all(): Trace[];
  look(t: Trace): { color: string; dash: string };
  /** Draw the figure again. */
  redraw(): void;
  /** A tool was opened or closed. */
  opened(tool: string | null): void;
  /** An answer changed without the figure changing. */
  measured(): void;
  add(spectra: Spectrum[]): void;
  /** The horizontal unit of the figure. */
  unit(): XUnit;
}

/** A plot that takes the figure's place while a tool is open. */
export interface View {
  series: Series[];
  yLabel: string;
  /** The part being fitted, marked on the plot. */
  range?: [number, number] | null;
  /** The part to show at first. */
  view?: [number, number];
  /** The tool sets the horizontal unit. */
  ownUnit?: boolean;
  residuals?: Points;
  hint?: string;
  /** What to write under it, with the gaps of the usual caption. */
  caption: string;
  /** The traces it was made from. */
  from: Trace[];
}

/** What a report needs to be written again later, when a trace may have a new name. */
export interface Remember {
  /** The same measurement of the same traces has the same key. */
  key: string;
  traces: Trace[];
  again(): Report | null;
}

/** Parts of the panel that every tool uses. */
export interface Parts {
  host: Host;
  form: HTMLElement;
  answer: HTMLElement;
  field(label: string, control: HTMLElement): HTMLElement;
  check(label: string, on: boolean, change: (on: boolean) => void): HTMLElement;
  /** A number box that refreshes only the answer, so it keeps its focus. */
  number(value: string, label: string, change: (v: string) => void, placeholder?: string): HTMLInputElement;
  pick(id: number | undefined, from: Trace[]): Trace;
  options(list: Trace[]): [string, string][];
  say(text: string): void;
  show(title: string, r: Report, m: Remember): void;
  /** Build the form and answer again, and the figure too. */
  again(): void;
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
}
