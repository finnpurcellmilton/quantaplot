/** What the page shows now: the traces, the panel at hand and its settings. The other parts of the page read and change it here. */

import type { Geometry, Reference, Series } from "../core/figure";
import type { Figure, Inset } from "../core/panels";
import type { Board } from "../core/notes";
import type { Normalise } from "../core/process";
import type { XUnit } from "../core/types";
import { groupOf, isNmr } from "../core/units";
import type { Aside, Parked } from "../core/work";
import type { Choice } from "../readers/sets";
import { isPlane, planeGroupName } from "./planes";
import type { Trace } from "../core/trace";
import type { PanelState } from "./panels";

/** What work is called until it is opened from a file. */
export const NEW_WORK = "work.quantaplot";

/** The state of the page. */
export const now: {
  traces: Trace[];
  nextId: number;
  /** Which group of traces is plotted; spectra and decays cannot share an axis. */
  group: string;
  unit: XUnit;
  range: [number, number] | undefined;
  /** Where the data began and ended when somebody typed only the other end of the axis. */
  untyped: [number?, number?];
  normalise: Normalise;
  /** Once the user has chosen how to normalise, the program stops choosing for them. */
  normaliseChosen: boolean;
  geometry: Geometry | null;
  /** What notes can stand on: the plot, or the picture. */
  board: Board | null;
  drawn: Series[];
  /** The rows of lines under the plot. */
  under: Reference[];
  /** The parts of the vertical axes that the user chose, by how the traces were scaled then: the numbers mean nothing in another scale. */
  heights: Record<string, [number, number]>;
  /** Ids of the traces that are measured on an axis of their own on the right. */
  onRight: Set<number>;
  /** The part of the horizontal axis that is left out. */
  gap: { unit: XUnit; part: [number, number] } | undefined;
  /** What was typed for it so far, while one end is missing. */
  halfGap: string[];
  /** How the other tabs were left. */
  parked: Record<string, Parked>;
  /** Settings of a panel that isn't on screen, while something is worked out for it. */
  borrowed: Controls | null;
  /** The panels of the figure, once there are two. The one at hand has its state in the fields around this one and on the page. */
  panels: { wide: boolean; state: PanelState | null; /** Drawn small inside the panel before it. */ inset?: Inset }[];
  active: number;
  /** Is the panel at hand as wide as the figure? */
  wideNow: boolean;
  /** Show all panels together, instead of the one at hand. */
  whole: boolean;
  /** Something was typed or chosen since the last save. Only opening files doesn't count: that is quickly done again. */
  unsaved: boolean;
  /** The settings of the ordinary figure, kept while a tool's own plot takes its place. */
  kept: Aside | null;
  /** While files are added to a table, the same is chosen from each. */
  following: { choice?: Choice; used?: string } | undefined;
  /** So many lots of files are being opened. What is there meanwhile is no step to go back to. */
  opening: number;
  /** Files that were opened last and gave nothing, with the reason. */
  lost: { name: string; why: string }[];
  /** Kinds of maps of which one was shown since files were last opened. */
  mapped: Set<string>;
  nextFile: number;
  /** The offer to bring back what was removed, which would throw away what was opened since. */
  regret: HTMLElement | undefined;
  /** Height over width of the panels, where the user leaves it to what is in them. */
  suited: number;
  dragFrom: number | null;
  /** Where the pointer was when it last turned a figure in 3D. */
  turning: { x: number; y: number; moved?: boolean } | null;
  workName: string;
  /** Is work being put on the page? Then it isn't all there yet. */
  restoring: boolean;
  /** The sizes that were last set for the user. */
  styled: string;
} = {
  traces: [],
  nextId: 1,
  group: "photon",
  unit: "nm",
  range: undefined,
  untyped: [],
  normalise: "none",
  normaliseChosen: false,
  geometry: null,
  board: null,
  drawn: [],
  under: [],
  heights: {},
  onRight: new Set<number>(),
  gap: undefined,
  halfGap: ["", ""],
  parked: {},
  borrowed: null,
  panels: [],
  active: 0,
  wideNow: false,
  whole: false,
  unsaved: false,
  kept: null,
  following: undefined,
  opening: 0,
  lost: [],
  mapped: new Set<string>(),
  nextFile: 1,
  regret: undefined,
  suited: 0.76,
  dragFrom: null,
  turning: null,
  workName: NEW_WORK,
  restoring: false,
  styled: "",
};

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const input = (id: string) => $<HTMLInputElement>(id);
export const select = (id: string) => $<HTMLSelectElement>(id);
/** The traces whose look is being changed in the list. */
export const styling = new Set<number>();
/** A figure at its printed size. */
export type Paper = Pick<Figure, "svg" | "widthCm" | "heightCm">;

/**
 * Controls that each panel of a figure has for itself. The others hold for the whole figure. A new one belongs to one of
 * the two lists, or saved work and the other panels lose it. The lane `settings` of `scripts/smoke.mjs` finds one that doesn't.
 */
export const BAR_CONTROLS = ["bars-as", "bars-error", "bars-order", "bars-dots", "bars-values", "bars-each"];
export const PLANE_CONTROLS = ["plane-low", "plane-down", "plane-diagonal", "plane-over", "plane-beside"];
export const OHM_CONTROLS = ["ohms", "equal", "decades"];
export const OWN_CONTROLS = [...BAR_CONTROLS, ...PLANE_CONTROLS, ...OHM_CONTROLS, "as", "amps", "exo", "flat", "stack", "spacing", "log", "jacobian", "marks", "colors", "legend", "strip", "xlabel", "ylabel", "at", "rlabel", "tint", "above", "xstep", "ystep", "tall", "xlog", "taken"];
/** Of those of a panel, the ones that each of its tabs has for itself, beside its axes. */
export const TAB_CONTROLS = ["at", "stack", "spacing", "flat", "tall"];
export const SHARED_CONTROLS = ["size", "ratio", "font", "line", "dpi", "columns", "letters", "frame", "grid", "by-name", "old-colors", "one-column"];
/** Those that make up the look of a figure, and not what it shows. */
export const LOOK = [...SHARED_CONTROLS.filter((id) => id !== "by-name" && id !== "one-column"), ...BAR_CONTROLS.filter((id) => id !== "bars-order"), "colors", "legend", "strip", "tint", "marks"];
/** What controls stand at that are missing from work saved before they were there. */
export const NEWER: Controls = { "one-column": "", exo: "auto", amps: "auto", "plane-low": "0", "plane-down": true, "plane-diagonal": true, "plane-over": "auto", "plane-beside": "auto", ohms: "auto", equal: true, decades: false, "bars-as": "group", "bars-error": "auto", "bars-order": "given", "bars-dots": true, "bars-values": false, "bars-each": false, marks: "auto", rlabel: "", tint: true, above: "", xstep: "", ystep: "", frame: "box", grid: false, tall: "1", xlog: true, taken: "auto", "by-name": false, "old-colors": true, colors: "distinct" };
export type Controls = Record<string, string | boolean>;
export const several = () => now.panels.length > 1;
/** Panels that stand beside each other, and not in one another. */
export const beside = () => now.panels.filter((p, i) => !p.inset || !i).length;
export const val = (id: string): string => (now.borrowed ? String(now.borrowed[id] ?? "") : input(id).value);
export const on = (id: string): boolean => (now.borrowed ? now.borrowed[id] === true : input(id).checked);

const GROUP_NAME: Record<string, string> = { photon: "Spectra", infrared: "Infrared", raman: "Raman", ns: "Decays", keV: "EDX", xrd: "XRD", min: "Chromatograms", V: "Voltammetry", heat: "Thermal analysis", mins: "Against time", size: "Particle sizes", lag: "Correlograms", mV: "Zeta potential", "p/p0": "Gas adsorption", kPa: "Gas uptake", ohm: "Impedance", BE: "XPS", h: "Batteries", name: "Bar charts", image: "Micrographs", other: "Other" };
export const UNIT_NAME: Record<XUnit, string> = { nm: "nm", eV: "eV", "cm-1": "cm\u207b\u00b9", raman: "Raman shift", ns: "ns", us: "\u03bcs", ms: "ms", min: "min", keV: "keV", "2theta": "2\u03b8", q: "q", ppm: "ppm", V: "V", C: "\u00b0C", K: "K", mins: "min (oven)", size: "diameter, nm", lag: "delay, \u03bcs", mV: "mV", "p/p0": "p/p\u2080", kPa: "kPa", ohm: "Nyquist", Hz: "Bode", BE: "binding energy, eV", h: "h", name: "names", other: "unknown" };
/** NMR spectra are grouped by their nucleus. */
export const groupName = (g: string): string => (g === VOLTS && now.traces.filter((t) => t.xUnit === "V").every((t) => t.kind === "iv") ? "Current and voltage" : isNmr(g) ? `${g.slice(4)} NMR` : isPlane(g) ? planeGroupName(g) : GROUP_NAME[g]);

export const inGroup = () => now.traces.filter((t) => groupOf(t) === now.group);
export const shown = () => inGroup().filter((t) => t.visible);
/** Micrographs are a group of their own beside the kinds of traces. */
export const IMAGE = "image";
/** So are values that belong to names. */
export const BARS = "name";
/** Voltammograms, and the currents of devices against their voltage. */
export const VOLTS = "V";
/** Impedance spectra, in their plane or against the frequency. */
export const OHM = "ohm";

export const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const tidyNumber = (v: number) => String(Number(v.toPrecision(5)));

export const paper = $("paper");
