import { developDosy, dosyMap, firstRow, type DosyMap, type Rows } from "../core/dosy";
import { list } from "../core/labels";
import { nucleusText } from "../core/nmr";
import { hasNmr, without, type NmrTrace } from "../core/nmrsignals";
import { crossPeaks, developPlane, highest, levelAt, levelsFrom, lowest, onlySizes, sameNucleus, signed, skyline, tellsGroups, usualLevels, type Levels, type Sheet } from "../core/plane";
import type { Edge, PlaneLayer, PlaneSet, PlaneSpot } from "../core/planedraw";
import { keyNames, planeCaption, sortText } from "../core/planetext";
import { bestPlace, ceiling, dosyWindow, gridFrom, plainSpectrum, planeWindow, type Window2D } from "../core/planeview";
import type { Points } from "../core/process";
import type { Trace } from "../core/trace";
import { GAPS } from "../core/writeup";
import { el } from "./dom";
import type { View } from "./panel";

/* Two-dimensional NMR spectra and diffusion on the figure. They are always drawn as maps, so this is a plot of its own. */

export interface PlanesHost {
  /** Traces of the group at hand that are plotted, and all there are. */
  shown(): Trace[];
  all(): Trace[];
  color(t: Trace): string;
  value(id: string): string;
  on(id: string): boolean;
  range(): [number, number] | undefined;
  height(): [number, number] | undefined;
  /** Show these parts of the two axes, or the usual ones. */
  zoom(x: [number, number] | undefined, y: [number, number] | undefined): void;
  /** Peaks with their names, and lines at the coefficients of diffusion. */
  spots(): PlaneSpot[];
  marks(): NonNullable<PlaneLayer["marks"]>;
  pointed(x: number, y: number): void;
}

export const isPlane = (group: string): boolean => group.startsWith("2d ") || group.startsWith("dosy ");
/** "1H,13C 2D" and "DOSY", for the row of buttons over the figure. */
export const planeGroupName = (group: string): string => {
  const [kind, ...nuclei] = group.split(" ");
  return kind === "2d" ? `${nuclei.join(",")} 2D` : `${nuclei[0] === "1H" ? "" : `${nuclei[0]} `}DOSY`;
};

const UP = "\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079";
const raised = (s: string) => s.replace(/\^\{([^{}]*)\}/g, (_, t: string) => t.replace(/\d/g, (d) => UP[Number(d)]).replace(/[-\u2212]/g, "\u207b")).replace(/_\{([^{}]*)\}/g, "$1");
const minus = (s: string) => s.replace(/-(?=\d)/g, "\u2212");

const partsOf = (color: string) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
/** Half of a colour and half of white. */
const lighter = (color: string) => `#${partsOf(color).map((v) => Math.round((v + 255) / 2).toString(16).padStart(2, "0")).join("")}`;
/**
 * The colour of the peaks that point down where a map is alone: red beside a blue one, and blue beside all others. Red
 * looks like orange, and to one man in twelve like green.
 */
function under(color: string): string {
  const [r, g, b] = partsOf(color);
  return b > r && b >= g ? "#ec4647" : "#257de0";
}

/** What takes a while to work out, by the numbers it was worked out from. */
const kept = new WeakMap<object, Map<string, unknown>>();
function once<T>(of: object, key: string, make: () => T): T {
  let mine = kept.get(of);
  if (!mine) kept.set(of, (mine = new Map()));
  if (!mine.has(key)) {
    if (mine.size > 40) mine.clear();
    mine.set(key, make());
  }
  return mine.get(key) as T;
}
const numbers = new WeakMap<object, number>();
let next = 1;
const numberOf = (o: object): number => numbers.get(o) ?? (numbers.set(o, next), next++);

/** The map of a diffusion experiment, with the spectra behind it. */
export function dosyOf(t: Trace): { rows: Rows; map: DosyMap } {
  const rows = developDosy(t.dosy!);
  return { rows, map: once(rows, `map ${JSON.stringify([t.dosy!.pulse, t.dosy!.wait, t.dosy!.gap, t.dosy!.way, t.dosy!.shape, t.dosy!.lean, t.dosy!.how.strength, t.dosy!.nucleus])}`, () => dosyMap(t.dosy!, rows)) };
}
export const sheetOf = (t: Trace): Sheet => (t.plane ? developPlane(t.plane).sheet : dosyOf(t).map.sheet);
const usualOf = (s: Sheet): Levels => once(s.z, "levels", () => usualLevels(s));

/** How much higher the lowest line is for each step of the slider. */
const STEP = 1.25;
/** The lowest line of a map, for this place of the slider. */
export const leastOf = (s: Sheet, steps: number): number => usualOf(s).least * STEP ** steps;

export function createPlanes(host: PlanesHost) {
  const steps = () => Math.min(20, Math.max(-12, Number(host.value("plane-low")) || 0));
  const levelsOf = (s: Sheet): Levels => {
    const usual = usualOf(s);
    // no line can be higher than the highest peak
    return steps() ? levelsFrom(s, Math.min(usual.least * STEP ** steps(), 0.7 * Math.max(highest(s.z), -lowest(s.z)))) : usual;
  };
  const windowOf = (t: Trace): Window2D => (t.plane ? once(sheetOf(t).z, `window ${JSON.stringify([t.plane.how.moved, t.plane.nuclei])}`, () => planeWindow(sheetOf(t), t.plane!)) : once(dosyOf(t).rows, `window ${numberOf(dosyOf(t).map)}`, () => dosyWindow(t.dosy!, dosyOf(t).rows, dosyOf(t).map)));
  const join = (all: [number, number][]): [number, number] => [Math.min(...all.map((v) => v[0])), Math.max(...all.map((v) => v[1]))];
  const usualWindow = (of: Trace[]): Window2D => ({ x: join(of.map((t) => windowOf(t).x)), y: join(of.map((t) => windowOf(t).y)) });
  const whole = (of: Trace[]): Window2D => ({ x: join(of.map((t) => sheetOf(t).x)), y: join(of.map((t) => sheetOf(t).y)) });

  /** One-dimensional spectra that could go along an axis. */
  const candidates = (nucleus: string): (Trace & NmrTrace)[] => host.all().filter(hasNmr).filter((t) => t.nmr.nucleus === nucleus && t.scan === undefined);

  /** The loaded spectrum that belongs along an axis: one of the same solvent whose peaks are where those of the map are. */
  function fitting(t: Trace, along: "x" | "y"): Trace | undefined {
    if (!t.plane) return undefined;
    const p = t.plane;
    const nucleus = p.nuclei[along === "x" ? 0 : 1];
    const sheet = sheetOf(t);
    // spectra of other samples reach 0.4 for hydrogen and 0.3 for other nuclei if they may be moved, so more is asked then
    const [least, moved] = nucleus === "1H" ? [0.25, 0.5] : [0.15, 0.4];
    let best: { t: Trace; match: number } | undefined;
    for (const c of candidates(nucleus)) {
      if (p.solvent && c.nmr.solvent && p.solvent !== c.nmr.solvent) continue;
      const found = once(sheet.z, `match ${along} ${numberOf(c.y)} ${p.how.moved} ${c.nmr.how.moved}`, () => (plainSpectrum(c) ? bestPlace(sheet, along, c) : { by: 0, match: 0, here: 0 }));
      if (found.here <= least && found.match <= moved) continue;
      const match = Math.max(found.here, found.match - 0.1) + (c.name === t.name ? 0.15 : 0);
      if (!(best && best.match >= match)) best = { t: c, match };
    }
    return best?.t;
  }

  /** The spectra along the axes of a map: those that were chosen, or else those that fit. */
  const along = (t: Trace): (Trace | undefined)[] => (["x", "y"] as const).map((way, k) => candidates(t.plane?.nuclei[k] ?? "").find((c) => String(c.id) === host.value(k ? "plane-beside" : "plane-over")) ?? fitting(t, way));

  /** `cut` if something in it is taller than the space it has. */
  type Along = { edge?: Edge; from?: Trace; cut?: boolean };
  const highestIn = (x: ArrayLike<number>, y: ArrayLike<number>, range: [number, number]): number => {
    let top = 0;
    for (let i = 0; i < x.length; i++) if (x[i] >= range[0] && x[i] <= range[1] && y[i] > top) top = y[i];
    return top;
  };

  /** What is drawn along an axis: a spectrum that was loaded, or the outline of the map itself. */
  function edge(of: Trace[], along: "x" | "y", view: Window2D): Along {
    const [first] = of;
    const chosen = host.value(along === "x" ? "plane-over" : "plane-beside");
    if (chosen === "none") return {};
    const color = of.length > 1 ? host.color(first) : "#191919";
    const nucleus = first.plane?.nuclei[along === "x" ? 0 : 1];
    const from = chosen === "auto" ? fitting(first, along) : candidates(nucleus ?? "").find((t) => String(t.id) === chosen);
    const range = view[along];
    if (from && hasNmr(from)) {
      const own = once(from.y, `without ${from.nmr.how.moved} ${from.nmr.solvent}`, () => without(from));
      const top = ceiling(from.x, own, range) ?? highestIn(from.x, own, range);
      return { from, cut: top > 0 && highestIn(from.x, from.y, range) > 1.01 * top, edge: { x: from.x, y: from.y, color: "#191919", ...(top > 0 && { top }) } };
    }
    if (first.dosy && along === "x") {
      const { rows } = dosyOf(first);
      return { edge: { x: rows.x, y: firstRow(first.dosy, rows), color } };
    }
    const sheet = sheetOf(first);
    const across = along === "x" ? view.y : view.x;
    const line = once(sheet.z, `line ${along} ${across} ${sheet[along]}`, (): Points => skyline(sheet, along, across));
    const top = first.plane && lid(first, along, line, range);
    return { cut: top !== undefined && highestIn(line.x, line.y, range) > 1.01 * top, edge: { ...line, color, ...(top && { top }) } };
  }

  /** One signal that is far taller than all others, often of a solvent, is cut off so that the others can be seen. */
  function lid(t: Trace, along: "x" | "y", line: Points, range: [number, number]): number | undefined {
    const sheet = sheetOf(t);
    const peaks = once(sheet.z, `peaks ${t.plane!.how.moved}`, () => crossPeaks(sheet, t.plane!, usualOf(sheet).least, 300)).filter((q) => !q.ripple && q[along] >= range[0] && q[along] <= range[1]);
    const heights = peaks.map((q) => Math.abs(q.height)).sort((a, b) => b - a);
    return heights.length < 4 || heights[0] < 3 * heights[2] ? undefined : Math.min(highestIn(line.x, line.y, range), 1.3 * heights[2]);
  }

  const usable = () => host.shown().filter((t) => t.plane || t.dosy);
  const isDosy = (of: Trace[]) => of[0]?.dosy !== undefined;
  const same = (of: Trace[]) => of[0]?.plane !== undefined && sameNucleus(of[0].plane);

  function view(): View | null {
    const of = usable();
    if (!of.length) return null;
    const dosy = isDosy(of);
    const usual = usualWindow(of);
    const now: Window2D = { x: host.range() ?? usual.x, y: host.height() ?? usual.y };
    const alone = of.length === 1;
    const names = keyNames(of);
    const sets = of.map((t, k): PlaneSet => {
      const sheet = sheetOf(t);
      const color = host.color(t);
      const two = t.plane !== undefined && tellsGroups(t.plane);
      return { name: names[k], sheet, levels: levelsOf(sheet), color, under: alone ? under(color) : lighter(color), upOnly: !host.on("plane-down"), ...(two && { signs: ["CH, CH_{3}", "CH_{2}"] as [string, string] }) };
    });
    const [over, beside] = [edge(of, "x", now), edge(of, "y", now)];
    const nuclei = dosy ? [of[0].dosy!.nucleus] : of[0].plane!.nuclei;
    const title = (n: string) => `${nucleusText(n)} chemical shift (ppm)`;
    const layer: PlaneLayer = { sets, over: over.edge, beside: beside.edge, diagonal: same(of) && host.on("plane-diagonal"), spots: host.spots(), ...(dosy && { rising: true, marks: host.marks() }) };
    const digits = (n: string) => (n === "1H" ? 3 : 2);
    return {
      series: [],
      plane: layer,
      xLabel: title(nuclei[0]),
      yLabel: dosy ? "log_{10}(D / m^{2} s^{\u22121})" : title(nuclei[1]),
      ownUnit: true,
      view: usual.x,
      yView: usual.y,
      shape: 0.92,
      from: of,
      title: `${list([...new Set(of.map(sortText))]).replace(/\^\{(\d+)\}/g, "$1")} spectrum as contour lines${alone ? "" : `, for ${list(names)}`}`,
      caption: caption(of, sets, over, beside),
      hint: "Drag across a part of the figure to zoom in on it. Double-click to see everything, and again to go back to the peaks.",
      get sheet() {
        return { grid: gridFrom(sets[0].sheet, now), xLabel: title(nuclei[0]).replace(/\^\{(\d+)\}/, "$1"), yLabel: dosy ? "log10(D in m2/s)" : title(nuclei[1]).replace(/\^\{(\d+)\}/, "$1"), label: alone ? "Intensity" : `Intensity of ${names[0]}` };
      },
      read(x, y) {
        const rows: [string, string][] = [[raised(nucleusText(nuclei[0])), `${minus(x.toFixed(digits(nuclei[0])))} ppm`]];
        if (dosy) return [...rows, ["D", `${(10 ** (y + 10)).toPrecision(3)} \u00d7 10\u207b\u00b9\u2070 m\u00b2/s`]];
        rows.push([raised(nucleusText(nuclei[1])), `${minus(y.toFixed(digits(nuclei[1])))} ppm`]);
        for (const s of sets) rows.push([alone ? "Height" : s.name.replace(/[_^]\{([^{}]*)\}/g, "$1"), `${minus(((100 * levelAt(s.sheet, x, y)) / Math.max(highest(s.sheet.z), -lowest(s.sheet.z), 1e-300)).toPrecision(2))}%`]);
        return rows;
      },
      zoomed: (part) => host.zoom(host.range(), part),
      pointed: (x, y) => host.pointed(x, y),
      usual() {
        const all = whole(of);
        // from a part to the peaks, from there to all that was recorded, and back
        if (host.range() || host.height()) host.zoom(undefined, undefined);
        else host.zoom(all.x, all.y);
      },
    };
  }

  function caption(of: Trace[], sets: PlaneSet[], over: Along, beside: Along): string {
    const out = [planeCaption(of, { sample: GAPS.sample, medium: GAPS.medium })];
    const dosy = isDosy(of);
    if (of.some((t) => t.plane && tellsGroups(t.plane)) && host.on("plane-down")) out.push("CH_{2} peaks have the opposite sign to CH and CH_{3} peaks and are drawn in a second colour.");
    const rise = sets.map((s) => s.levels.by);
    if (sets.length) out.push(`Contour levels increase by a factor of ${Math.min(...rise).toFixed(1) === Math.max(...rise).toFixed(1) ? rise[0].toFixed(1) : `${Math.min(...rise).toFixed(1)} to ${Math.max(...rise).toFixed(1)}`}.`);
    const real = [{ t: over.from, where: "along the top" }, { t: beside.from, where: "on the left" }].filter((v): v is { t: Trace; where: string } => v.t !== undefined);
    if (dosy && over.edge) out.push("The trace at the top is the spectrum with the weakest gradient.");
    if (real.length) out.push(real.length === 2 && real[0].t === real[1].t ? `The ${nucleusText(real[0].t.nmr!.nucleus)} NMR spectrum is shown along both axes.` : `${real.map(({ t, where }, i) => `${i ? "the" : "The"} ${nucleusText(t.nmr!.nucleus)} NMR spectrum is shown ${where}`).join(", and ")}.`);
    const own = [!dosy && over.edge && !over.from && "at the top", beside.edge && !beside.from && "on the left"].filter(Boolean) as string[];
    if (own.length) out.push(`The trace${own.length > 1 ? "s" : ""} ${list(own)} ${own.length > 1 ? "are projections" : "is a projection"} of the 2D spectrum (highest absolute value${own.length > 1 ? "s" : ""} of each ${own.length > 1 ? "column and row" : own[0].includes("top") ? "column" : "row"}).`);
    if (over.cut || beside.cut) out.push(`The tallest signals ${over.cut && beside.cut ? "along both axes" : over.cut ? "along the top" : "on the left"} are truncated.`);
    return out.join(" ");
  }

  /** Fill in the settings that are only for these figures. */
  function controls(): void {
    const box = document.getElementById("f-plane")!;
    const of = usable();
    box.hidden = !of.length;
    if (!of.length) return;
    const dosy = isDosy(of);
    for (const [id, along] of [["plane-over", "x"], ["plane-beside", "y"]] as const) {
      const select = document.getElementById(id) as HTMLSelectElement;
      const nucleus = of[0].plane?.nuclei[along === "x" ? 0 : 1];
      const fit = fitting(of[0], along);
      const bare = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
      const own = dosy && along === "x" ? "The spectrum with the weakest gradient" : "Projection of the map";
      const options: [string, string][] = dosy ? [["auto", own], ["none", "Nothing"]] : [["auto", fit ? `Automatic (${bare(fit.name)})` : `Automatic (${own.toLowerCase()})`], ["own", own], ...candidates(nucleus!).map((t): [string, string] => [String(t.id), bare(t.name)]), ["none", "Nothing"]];
      const now = options.some(([v]) => v === select.value) ? select.value : "auto";
      select.replaceChildren(...options.map(([v, text]) => el("option", { value: v, textContent: text })));
      select.value = now;
    }
    document.getElementById("l-plane-down")!.hidden = !of.some((t) => t.plane && signed(t.plane) && !onlySizes(t.plane.sort));
    document.getElementById("l-plane-diagonal")!.hidden = !same(of);
  }

  /** The loaded spectra that are drawn along the axes of the first map. */
  function beside(): (Trace | undefined)[] {
    const of = usable();
    if (!of.length || !of[0].plane) return [];
    const now = usualWindow(of);
    return [edge(of, "x", now).from, edge(of, "y", now).from];
  }

  return { view, controls, beside, along, least: (t: Trace) => levelsOf(sheetOf(t)).least };
}
