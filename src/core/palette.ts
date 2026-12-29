import type { TraceStyle } from "./trace";

/**
 * Eight colours in a fixed order, some dark and some light, as that is a difference which colour-blind people see too.
 * Each has a contrast to white of 3 or more, so that thin lines are seen in print, and the first four differ the most.
 * tests/palette.test.ts works both out. After eight traces the colours come again, see `dashFor`.
 */
const EIGHT = ["#257de0", "#f45600", "#006146", "#701a62", "#b75685", "#8c0f0a", "#2aa468", "#1b3fc0"];

/** The eight until version 0.34. Work that was saved with them keeps them, and the ramps and dashes of that time. */
const UNTIL_034 = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];

/** The eight that are in use now. */
export let DISTINCT: readonly string[] = EIGHT;
export function oldColours(use: boolean): void {
  DISTINCT = use ? UNTIL_034 : EIGHT;
}
export const hasOldColours = (): boolean => DISTINCT === UNTIL_034;

export const DASHES = ["", "4 2", "1.2 1.6"];

/** Lines that the user can choose, as lengths of dashes and gaps in line widths. */
export const LINES = { solid: "", dashed: "4 2", dotted: "1.2 1.6", dashdot: "5 1.8 1.2 1.8" } as const;
export type LineName = keyof typeof LINES;

export function slot(i: number): { color: string; dash: string } {
  return { color: DISTINCT[i % DISTINCT.length], dash: DASHES[Math.floor(i / DISTINCT.length) % DASHES.length] };
}

/**
 * The line of the trace at place `i` of the palette: dashed only where its colour is on the same plot already. `drawn` has
 * the places of all that is drawn there. In a key a dashed line means something, so a colour alone is better if it will do.
 */
export function dashFor(i: number, drawn: readonly (number | undefined)[]): string {
  if (hasOldColours()) return slot(i).dash;
  const before = new Set(drawn.filter((o) => o !== undefined && o < i && (i - o) % DISTINCT.length === 0));
  return DASHES[before.size % DASHES.length];
}

/** What a place in the palette is given to: a trace, or a curve with all its ways. */
export interface Placed {
  name: string;
  /** The tab it is on, and what it measures. */
  group: string;
  kind: string;
  slot?: number;
}

/** The response of an instrument and a baseline belong to no sample, so they are grey and take no colour away from one. */
export const GREY = "#7a8494";
export const isGrey = (t: { name: string; kind: string }): boolean => t.kind === "irf" || /^\s*baseline(?![\s-]*(corr|sub))|\(baseline\)\s*$/i.test(t.name);

/**
 * Places in the palette for the traces that one panel shows in one tab. Those that have one keep it. `byName`, a name has
 * one place in the whole figure, so that a sample can be followed from panel to panel and from absorption to emission.
 * Two traces of one name and one kind still differ, and so do all the traces of a sample that is alone on its plot:
 * nothing else would tell them apart there.
 */
export function placesFor(here: readonly Placed[], elsewhere: readonly Placed[], byName: boolean): number[] {
  const nameOf = (t: Placed) => t.name.trim();
  const names = (list: readonly Placed[]) => new Set(list.map(nameOf)).size;
  const mine = here.map((t) => ({ ...t }));
  const had = mine.filter((t) => t.slot !== undefined);
  const alone = names(mine) < 2;
  // a sample that was alone until now has company, and its traces no longer need a colour each
  if (byName && !alone && had.length < mine.length && names(had) === 1) for (const t of had.slice(1)) t.slot = undefined;
  const lowest = (used: readonly Placed[]) => {
    const taken = new Set(used.map((t) => t.slot));
    let free = 0;
    while (taken.has(free)) free++;
    return free;
  };
  const all = [...mine, ...elsewhere];
  for (const t of mine) {
    if (t.slot !== undefined) continue;
    const near = new Set(mine.filter((o) => alone || o.kind === t.kind).map((o) => o.slot));
    const twin = byName && nameOf(t) ? all.find((o) => o.slot !== undefined && nameOf(o) === nameOf(t) && !near.has(o.slot)) : undefined;
    // with more names than colours, those of another tab are the ones to use again
    const free = byName ? lowest(all) : Infinity;
    t.slot = twin?.slot ?? (free < DISTINCT.length ? free : lowest(all.filter((o) => o.group === t.group)));
  }
  return mine.map((t) => t.slot!);
}

/** A trace as a look remembers it. Looks that were kept until version 0.34 have no names, only an order. */
export interface Remembered {
  name?: string;
  kind?: string;
  color?: string;
  slot?: number;
  style?: TraceStyle;
}

/**
 * What a look has for each of these traces: all of it for the same name and kind, the colour alone for something else
 * that was measured of the same sample, and nothing for a trace that it doesn't know.
 */
export function remembered(traces: readonly { name: string; kind: string; style?: TraceStyle }[], look: readonly Remembered[]): (Remembered | undefined)[] {
  const left = [...look];
  return traces.map((t) => {
    const same = left.findIndex((q) => q.name === t.name && q.kind === t.kind);
    if (same >= 0) return left.splice(same, 1)[0];
    const sample = look.filter((q) => q.name === t.name);
    // one more trace of a name and kind has to differ from the first
    return sample.length && sample.every((q) => q.kind !== t.kind) ? { ...sample[0], style: t.style } : undefined;
  });
}

/**
 * Leaves out of the key what tells a reader nothing: a trace without a name and, `once` samples have one colour, all but
 * the first trace of a sample.
 */
export function tidyKey(series: { label: string; color: string; unnamed?: boolean }[], once: boolean): void {
  const told = new Set<string>();
  for (const s of series) {
    const sample = `${s.color} ${s.label.trim()}`;
    if (!s.label.trim() || (once && told.has(sample))) s.unnamed = true;
    if (!s.unnamed) told.add(sample);
  }
}

/** For a series with an order: growth time, dose, temperature. No colour is so pale that its contrast to white is below 3. */
const RAMPS = {
  blue: ["#4796ef", "#257de0", "#1a62bb", "#124a94", "#0b2d60"],
  heat: ["#1d4fae", "#3a7bd5", "#6f86b8", "#9a7f93", "#c9784f", "#d9542b", "#a8201a"],
  viridis: ["#440154", "#482878", "#3e4a89", "#31688e", "#26828e", "#1f9e89"],
  grey: ["#111111", "#949494"],
};
/** Until version 0.34 three of them had a paler end, and the blue one had these ten steps for a series of any length. */
const RAMPS_034: typeof RAMPS = {
  blue: ["#84b9f3", "#6aabf1", "#519ced", "#338ced", "#257de0", "#2370cd", "#1b64be", "#1757ac", "#0f4a96", "#0e3d7e"],
  heat: RAMPS.heat,
  viridis: ["#440154", "#472d7b", "#3b528b", "#2c728e", "#21918c", "#28ae80", "#5ec962"],
  grey: ["#111111", "#a6a6a6"],
};
export type RampName = keyof typeof RAMPS;
export const rampOf = (name: string): RampName => (Object.hasOwn(RAMPS, name) ? (name as RampName) : "blue");

export function ordered(i: number, n: number, ramp: RampName = "blue"): string {
  const old = hasOldColours();
  if (old && ramp === "blue") return RAMPS_034.blue[n <= 1 ? 4 : Math.round((i * 9) / (n - 1))];
  const stops = (old ? RAMPS_034 : RAMPS)[ramp];
  const at = (n <= 1 ? 0 : i / (n - 1)) * (stops.length - 1);
  const k = Math.min(Math.floor(at), stops.length - 2);
  const part = (c: string, j: number) => parseInt(c.slice(j, j + 2), 16);
  return `#${[1, 3, 5].map((j) => Math.round(part(stops[k], j) + (at - k) * (part(stops[k + 1], j) - part(stops[k], j))).toString(16).padStart(2, "0")).join("")}`;
}

/** How bright a colour is, from 0 for black to 1 for white, as the rules for legible web pages count it. */
export function brightness(color: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The colour itself where it can be read as text on white, and otherwise a darker one of the same hue. */
export function legible(color: string): string {
  let [c, share] = [color, 1];
  while (1.05 / (brightness(c) + 0.05) < 4.5 && share > 0.05) {
    share -= 0.04;
    c = `#${[1, 3, 5].map((i) => Math.round(parseInt(color.slice(i, i + 2), 16) * share).toString(16).padStart(2, "0")).join("")}`;
  }
  return c;
}

/** A light shade of a colour, for what is on the figure but doesn’t count. */
export const pale = (color: string): string => `#${[1, 3, 5].map((i) => Math.round(255 - 0.38 * (255 - parseInt(color.slice(i, i + 2), 16))).toString(16).padStart(2, "0")).join("")}`;

/** Approximate screen colour of monochromatic light (after D. Bruton's piecewise fit). */
export function wavelengthColor(nm: number): string {
  let r = 0;
  let g = 0;
  let b = 0;
  if (nm >= 380 && nm < 440) [r, b] = [(440 - nm) / 60, 1];
  else if (nm < 490 && nm >= 440) [g, b] = [(nm - 440) / 50, 1];
  else if (nm < 510 && nm >= 490) [g, b] = [1, (510 - nm) / 20];
  else if (nm < 580 && nm >= 510) [r, g] = [(nm - 510) / 70, 1];
  else if (nm < 645 && nm >= 580) [r, g] = [1, (645 - nm) / 65];
  else if (nm >= 645 && nm <= 750) r = 1;
  const fade = nm < 420 ? 0.35 + (0.65 * (nm - 380)) / 40 : nm > 700 ? 0.35 + (0.65 * (750 - nm)) / 50 : 1;
  const c = (v: number) => Math.round(255 * (v * fade) ** 0.8).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}
