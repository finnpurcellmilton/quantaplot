/** The axes and scales of the panel at hand, and what each trace is drawn as. */

import type { Series } from "../core/figure";
import { barCaption, type BarOptions, type BarStyle, type BarTrace, type ErrorBars, isStack, layBars, quantityIn, unitIn } from "../core/bars";
import { list as words, mixed, unitNow, unlike, yLabel } from "../core/labels";
import { ordered, placesFor, rampOf, slot } from "../core/palette";
import { insetFont } from "../core/panels";
import { type ShowAs, treated } from "../core/infrared";
import { radiationOf } from "../core/powder";
import { litParts } from "../core/dark";
import { suitsBands } from "../core/firstband";
import { darkIn } from "../core/process";
import { SINGLE, type XUnit } from "../core/types";
import { canWide, convertX, COPPER, groupOf, isNmr, isPhoton, isWide } from "../core/units";
import { type Amount, AMOUNTS, inAmounts, isSorption } from "../core/adsorption";
import { heatLabel } from "../core/thermal";
import type { Aside } from "../core/work";
import { AMPERES, ampsLabel, fittingUnit, isDensity, isMeasured } from "../core/currents";
import { seriesIn } from "../core/series";
import { xrdPeaks } from "../core/xrdpeaks";
import { type Style, STYLES } from "./map";
import { isPlane } from "./planes";
import type { View } from "./panel";
import type { Trace } from "../core/trace";
import { byName, look, nameOfCurve, rampNow, shared } from "./figure";
import { BARS, IMAGE, inGroup, input, lower, now, OHM, on, select, shown, val, VOLTS } from "./now";
import { impedances, measure, micrographs, planes } from "./tools";

export const anything = () => now.traces.length > 0 || micrographs.count() > 0;
/** Is there anything of the kind that the panel at hand shows? */
export const filled = () => (now.group === IMAGE ? micrographs.count() > 0 : inGroup().length > 0);
/** The kind to turn to where nothing of the last one is left: that of the first trace that is drawn. */
export const firstGroup = () => (now.traces.length ? groupOf(now.traces.find((t) => t.visible) ?? now.traces[0]) : IMAGE);
/** The plot of a tool that takes the place of the figure. */
export const ownView = (): View | null => (now.group === IMAGE ? micrographs.view() : now.group === BARS ? barsView() : (measure.view() ?? (isPlane(now.group) ? planes.view() : now.group === OHM ? impedances.view() : null)));
/** What the numbers on the axes are divided by, and so those in the boxes for their ends, as for k\u03a9. */
export const perNow = (): number => (now.group === OHM && !measure.view() ? impedances.per() : 1);

/** The colours of bars that have one each. A bar has that of the sample it is named after, where the figure shows it. */
function tintsOf(names: string[]): string[] {
  const colors = val("colors");
  const found = colors === "auto" ? seriesIn([names]) : null;
  if (found) return names.map((n) => ordered(found.names.indexOf(n), names.length, "heat"));
  if (colors !== "distinct" && colors !== "auto") return names.map((_, i) => ordered(i, names.length, rampOf(colors)));
  const samples = byName() ? now.traces.filter((t) => !t.cells && t.slot !== undefined) : [];
  const places = placesFor(names.map((name) => ({ name, group: BARS, kind: "" })), samples.map((t) => ({ name: nameOfCurve(t), group: groupOf(t), kind: t.kind, slot: t.slot })), true);
  return names.map((name, i) => samples.find((t) => t.color && nameOfCurve(t).trim() === name.trim())?.color ?? slot(places[i]).color);
}

/** The series of a bar chart as they are to be drawn, with the settings for all of them. */
export function barsNow(): { traces: BarTrace[]; options: BarOptions } {
  const list = shown();
  const ramp = rampNow();
  return {
    traces: list.map((t) => ({ label: t.name, color: look(t, ramp).color, cells: t.cells ?? [], given: t.given, right: rightOf(t), style: t.style })),
    options: {
      as: val("bars-as") as BarStyle,
      error: val("bars-error") as ErrorBars,
      order: val("bars-order") as BarOptions["order"],
      dots: on("bars-dots"),
      values: on("bars-values"),
      ...(on("bars-each") && list.length === 1 && { colors: tintsOf }),
    },
  };
}

/** A bar chart takes the place of the usual plot, as the plots of the tools do. */
function barsView(): View | null {
  const list = shown();
  const { traces: of, options: o } = barsNow();
  const { names, series } = layBars(of, o);
  if (!names.length) return null;
  const titleOf = (right: boolean) => {
    const mine = list.filter((t) => rightOf(t) === right);
    return shared(mine.map((t) => t.yTitle)) || (mine.length === 1 ? mine[0].name : "");
  };
  const two = list.some(rightOf) && !isStack(o.as);
  const across = shared(list.map((t) => t.xTitle));
  const [yLabel, right] = [titleOf(false), two ? titleOf(true) : undefined];
  const sides = two ? [false, true].map((side) => list.filter((t) => rightOf(t) === side)) : [list];
  const mixed = sides.some((mine) => new Set(mine.flatMap((t) => unitIn(t.yTitle) ?? [])).size > 1);
  const cut = (heightOf("left")?.[0] ?? 0) > 0 || (two && (heightOf("right")?.[0] ?? 0) > 0);
  const bars = o.as !== "points" && o.as !== "line";
  return {
    series,
    names,
    xLabel: across,
    yLabel: o.as === "share" ? "Share (%)" : yLabel || "Value",
    right,
    ownUnit: true,
    ...(o.as === "share" && series.every((s) => s.y.every((v) => !(v < 0))) && { yRange: [0, 100] as [number, number] }),
    view: [0.5, names.length + 0.5],
    from: list,
    title: `${val("ylabel") || yLabel || "Values"} of ${names.slice(0, 12).join(", ")}${names.length > 12 ? " and others" : ""}${series.length > 1 ? `, for ${series.map((s) => s.label).join(", ")}` : ""}`,
    hint: "You can change the values under \u201cThe numbers\u201d.",
    warning: mixed ? (isStack(o.as) ? "These series are in different units, so they can\u2019t be stacked. Draw them side by side." : `The values on one axis are in different units, so their heights can\u2019t be compared. ${two ? "Draw" : "Use two vertical axes, or draw"} some of them in another panel.`) : !bars ? undefined : on("log") ? "Bars on a logarithmic axis have no natural beginning, so only their ends can be compared. Points show the same without that." : cut ? "The axis doesn\u2019t start at zero, so the lengths of the bars can\u2019t be compared. Points show the same without that." : undefined,
    caption: barCaption(of, o, { across: val("xlabel") || across, up: val("ylabel") || yLabel, right: right && (val("rlabel") || right) }) + (two ? ` Right axis: ${words(list.filter(rightOf).map((t) => (t.name === t.yTitle ? quantityIn(t.name) : t.name)))}.` : ""),
  };
}

/** What infrared traces are drawn as. Files in absorbance and in transmittance can only be compared in absorbance. */
export function showAs(): ShowAs {
  const chosen = val("as") as ShowAs;
  return chosen === "recorded" && mixed(shown().map((t) => t.kind)) ? "absorbance" : chosen;
}

/** A trace as it is drawn, before its units and scale change. */
export function drawnAs(t: Trace): Trace {
  if (isSorption(t.kind)) return { ...t, ...inAmounts(t, takenNow()) };
  if (t.kind === "dsc") return exoNow() === "down" ? { ...t, y: t.y.map((v) => -v) } : t;
  if (now.group === "infrared") return treated(t, showAs(), on("flat"));
  if (now.group !== "xrd" || !on("flat") || t.calculated) return t;
  const { under } = xrdPeaks(t);
  return { ...t, y: t.y.map((v, i) => v - under[i]) };
}
/** Angles are for the X-rays of the first pattern on the figure, in Å. */
export const waveNow = (): number => (now.group === "xrd" ? radiationOf(shown().find((t) => !t.calculated) ?? shown()[0] ?? {}).first : COPPER);
/** The unit that amounts of gas are given in: cm\u00b3 for a surface, by custom, and mmol for what a gas is stored or parted with. */
const takenNow = (): Amount => {
  const chosen = val("taken");
  return AMOUNTS.includes(chosen as Amount) ? (chosen as Amount) : now.group === "kPa" ? "mmol/g" : "cm3/g";
};
/** Points for a small table, whose readings are measurements of their own, as are those with an error or a name, and lines for scans. */
export function marksOf(t: Trace): Series["marks"] {
  const chosen = val("marks");
  if (chosen === "points" || chosen === "both") return chosen;
  // each reading of an isotherm took some minutes to settle
  if (chosen !== "line" && isSorption(t.kind) && t.x.length <= SINGLE) return "both";
  return chosen !== "line" && (t.samples || (t.xUnit === "other" && t.x.length <= 40) || ((t.errors || t.called) && t.x.length <= SINGLE)) ? "points" : undefined;
}
export const stacked = () => on("stack") && !on("log") && !ownView() && shown().length > 1 && !split();

/** Sizes and delays run over many powers of ten, so their axis is logarithmic unless the user wants it otherwise. That of an isotherm can be. */
export const acrossLog = () => canAcross() && on("xlog");
/** A table with values below zero would lose them. A decay has some from before the pulse, which nobody misses. */
export const canAcross = () => canWide(now.unit) && (now.unit !== "other" || shown().every((t) => !t.x.some((v) => v < 0))) && (isWide(now.unit) || shown().some((t) => t.x.some((v) => v > 0)));

/** Curves of thermal analysis, against temperature or against time. */
export const thermal = () => now.group === "heat" || now.group === "mins";
export const heats = () => (thermal() && !ownView() ? shown().filter((t) => t.kind === "dsc") : []);
/** Which way heat that is set free points: as the user wants it, or as the program of the instrument draws it. */
export function exoNow(): "up" | "down" {
  const chosen = val("exo");
  const all = heats();
  return chosen === "up" || chosen === "down" ? chosen : all.length && all.every((t) => t.exo === "down") ? "down" : "up";
}
/** The title of a vertical axis for curves of thermal analysis, or nothing where they are of several kinds. */
export function thermalTitle(mine: Trace[]): string | undefined {
  if (!mine.length || !mine.every((t) => t.kind === mine[0].kind)) return undefined;
  const [{ kind }] = mine;
  if (kind === "dsc") return now.normalise === "none" && !unlike(mine) ? heatLabel(unitNow(mine[0]), exoNow()) : `${yLabel(["dsc"], now.normalise)}, exo ${exoNow()}`;
  return kind === "dtg" && now.unit === "K" ? yLabel(["dtg"], now.normalise).replace("\u00b0C", "K") : undefined;
}
/**
 * Sizes in nm and zeta potentials in mV can't be compared, so bars in a second unit get the axis on the right, until the
 * user chooses. What is opened later goes to the others of its unit.
 */
function unitsToSides(fresh: Trace[]): void {
  const all = shown();
  const unitOf = (t: Trace) => unitIn(t.yTitle);
  const units = new Set(all.map(unitOf));
  // "Catalyst (A)" and "Catalyst (C)" are no amperes and coulombs
  if (units.size !== 2 || units.has(undefined) || new Set(all.map((t) => quantityIn(t.yTitle!))).size < 2) return;
  for (const t of all) {
    if (!fresh.includes(t)) continue;
    const mate = all.find((o) => !fresh.includes(o) && unitOf(o) === unitOf(t));
    if (mate ? now.onRight.has(mate.id) : unitOf(t) !== unitOf(all[0]) && !now.onRight.has(all[0].id)) now.onRight.add(t.id);
  }
}

/** Mass is on the left and what else a thermobalance gives on the right, until the user chooses. */
export function toSides(fresh: Trace[]): void {
  if (now.group === BARS) return unitsToSides(fresh);
  if (!thermal()) return;
  const slopes = fresh.filter((t) => t.kind === "dtg" && shown().includes(t));
  if (slopes.length && shown().some((t) => t.kind === "tga")) {
    // a figure has two vertical axes, so the slope takes the place of the heat flow
    for (const t of shown()) if (t.kind !== "tga" && t.kind !== "dtg") t.visible = false;
    for (const t of slopes) now.onRight.add(t.id);
  }
  if (shown().some((t) => now.onRight.has(t.id))) return;
  const first = (["tga", "dsc", "temp"] as const).find((k) => shown().some((t) => t.kind === k));
  const other = (["dsc", "dtg", "temp"] as const).find((k) => k !== first && shown().some((t) => t.kind === k));
  if (other && fresh.some((t) => shown().includes(t))) for (const t of shown()) if (t.kind === other) now.onRight.add(t.id);
}

/** Is this trace measured on the right? That takes others on the left. */
export function rightOf(t: Trace): boolean {
  return now.onRight.has(t.id) && (now.group === BARS || !ownView()) && shown().some((o) => !now.onRight.has(o.id));
}
/** Are there two vertical axes? */
export const split = () => shown().some(rightOf);
/** Do traces on one axis measure different things? */
export const clash = () => (now.group === BARS ? differ() : [false, true].some((side) => unlike(shown().filter((t) => rightOf(t) === side))));
/** Do the series of a bar chart on one axis have different titles, such as a yield and a lifetime? */
const differ = () => !isStack(val("bars-as") as BarStyle) && [false, true].some((side) => new Set(shown().filter((t) => rightOf(t) === side).map((t) => t.yTitle ?? "")).size > 1);

/** The unit that the currents of these traces are drawn in, or null where they have none, or are scaled. */
export function ampsOf(mine: Trace[]): string | null {
  if (now.normalise !== "none" || !mine.length || !mine.every(isMeasured) || unlike(mine)) return null;
  const chosen = val("amps");
  if (Object.hasOwn(AMPERES, chosen)) return chosen;
  let highest = 0;
  for (const t of mine) for (const v of t.y) if (Math.abs(v) > highest) highest = Math.abs(v);
  return fittingUnit(highest, isDensity(mine[0]));
}
/** On a logarithmic axis a current is drawn without its sign. */
export const unsigned = () => now.group === VOLTS && on("log");
/** The title of a vertical axis for currents. */
export function currentTitle(mine: Trace[]): string {
  const [u, dense] = [ampsOf(mine), mine.length > 0 && mine.every(isDensity)];
  const title = now.normalise !== "none" || unlike(mine) ? yLabel(mine.map((t) => t.kind), now.normalise, false, mine.map(unitNow)) : ampsLabel(u, dense);
  return unsigned() ? `Absolute ${lower(title)}` : title;
}

/**
 * The parts of an absorption spectrum that set the scale, in the unit of the figure, where readings beside them would flatten it. There
 * no light came through. Nothing where all of it counts, as where somebody zoomed in on those readings.
 */
export function clearOf(t: Trace): [number, number][] | undefined {
  const dark = now.group === "photon" ? darkIn(t) : undefined;
  if (!dark || (dark.from === undefined && !dark.holes.length)) return undefined;
  const parts = litParts(dark).map((p) => p.map((v) => convertX(v, "nm", now.unit)).sort((a, b) => a - b) as [number, number]);
  const [a, b] = now.range ?? [-Infinity, Infinity];
  const gone = goneNow();
  /** The lowest and highest readings in view, and how many there are: those that count, and the others. */
  const [good, bad] = [[0, 0, 0], [0, 0, 0]];
  t.y.forEach((y, i) => {
    const x = convertX(t.x[i], t.xUnit, now.unit);
    if (x < a || x > b || (gone && x > gone[0] && x < gone[1]) || !Number.isFinite(y)) return;
    const all = parts.some(([from, to]) => x >= from && x <= to) ? good : bad;
    [all[0], all[1], all[2]] = [Math.min(all[0], y), Math.max(all[1], y), all[2] + 1];
  });
  return good[1] > 0 && good[2] >= bad[2] / 4 && (now.normalise === "area" || bad[0] < good[0] || bad[1] > good[1]) ? parts : undefined;
}

/** Says how the vertical axis is scaled now. */
export function scaleNow(): string {
  if (isPlane(now.group)) return ownView()?.scale ?? now.group;
  // the plane and the frequencies have nothing in common, and an axis in k\u03a9 is the same as one in \u03a9
  if (now.group === OHM && !measure.view()) return `${OHM} ${now.unit}`;
  if (now.group === BARS) return [BARS, isStack(val("bars-as") as BarStyle) ? val("bars-as") : "", on("log") ? "log" : ""].join("|");
  const own = ownView();
  const rescaled = isPhoton(now.unit) && on("jacobian") && shown().some((t) => t.kind === "emission");
  // before version 0.35 the noise counted too, so heights that were set then are for another scale
  const clear = !own && (now.normalise === "max" || now.normalise === "area") && shown().some(clearOf);
  return [own ? (measure.tool() ?? "own") : now.group, `${now.normalise}${clear ? " clear" : ""}`, now.normalise === "at" ? val("at") : "", now.group === "infrared" ? showAs() : "", on("flat") ? "flat" : "", stacked() ? `apart ${val("spacing")}` : "", on("log") ? "log" : "", rescaled || own ? now.unit : "", Number(val("tall")) !== 1 && isNmr(now.group) ? `tall ${val("tall")}` : "", now.group === VOLTS && !own ? [false, true].map((side) => ampsOf(shown().filter((t) => rightOf(t) === side))).join("/") : "", heats().length ? `exo ${exoNow()}` : "", !own && shown().some((t) => isSorption(t.kind)) ? takenNow() : ""].filter((q, i) => i < 8 || q).join("|");
}
export const heightOf = (side: "left" | "right"): [number, number] | undefined => now.heights[`${side}|${scaleNow()}`];
export function setHeight(side: "left" | "right", part: [number, number] | undefined): void {
  const { [`${side}|${scaleNow()}`]: _, ...rest } = now.heights;
  now.heights = part ? { ...rest, [`${side}|${scaleNow()}`]: part } : rest;
}
/** The part that is left out of what is in view. */
export function goneNow(): [number, number] | undefined {
  const part = gapNow();
  return part && !(now.range && (part[1] <= now.range[0] || part[0] >= now.range[1])) ? part : undefined;
}
/** The part that the user left out, in the unit of the figure. Plots of the tools show all. */
export function gapNow(): [number, number] | undefined {
  if (!now.gap || ownView() || now.group === IMAGE) return;
  const { unit: of, part } = now.gap;
  if (of === now.unit) return part;
  if (groupOf({ x: Float64Array.of(1), xUnit: of, kind: "emission" }) !== groupOf({ x: Float64Array.of(1), xUnit: now.unit, kind: "emission" })) return;
  return part.map((v) => convertX(v, of, now.unit, waveNow())).sort((a, b) => a - b) as [number, number];
}

/** Scale traces that measure different things, until the user chooses. Infrared traces are converted instead. */
export function chooseScale(): void {
  const both = shown().some((t) => t.calculated) && shown().some((t) => !t.calculated);
  if (now.group === BARS) now.normalise = "none";
  // how tall NMR peaks are says nothing from one spectrum to the next
  else if (!now.normaliseChosen) now.normalise = both || (isNmr(now.group) && shown().length > 1) || (now.group !== "infrared" && clash()) ? (now.group === "photon" && !both && suitsBands(shown()) ? "band" : "max") : "none";
}

/** Tools with a plot of their own. */
const OWN_PLOT: ReadonlySet<string> = new Set(["gap", "bands", "g", "life", "pattern", "series", "transfer", "map", "rates", "tafel", "battery", "bet", "micro", "pores", "check", "circuit", "states", "atoms", "formula"]);
/** The horizontal axis of those for catalysts, batteries, gas adsorption and impedance, where the usual one is something else. */
export const AXIS_OF: Record<string, XUnit> = { tafel: "other", battery: "other", bet: "p/p0", micro: "other", pores: "size", check: "Hz", circuit: "Hz" };

export function restore(): void {
  if (!now.kept) return;
  putAside(now.kept);
  now.kept = null;
}

/** The settings of the ordinary figure that a tool's own plot, or another tab, has differently. */
export const asideNow = (): Aside => ({ unit: now.unit, range: now.range, log: input("log").checked, xlabel: input("xlabel").value, ylabel: input("ylabel").value, marks: isStyle(select("marks").value) ? "auto" : select("marks").value, xstep: input("xstep").value, ystep: input("ystep").value, xlog: input("xlog").checked });

export function putAside(a: Aside): void {
  ({ unit: now.unit, range: now.range } = a);
  input("log").checked = a.log;
  input("xlog").checked = a.xlog ?? isWide(a.unit);
  input("xlabel").value = a.xlabel;
  input("ylabel").value = a.ylabel;
  if ([...select("marks").options].some((o) => o.value === a.marks)) select("marks").value = a.marks!;
  input("xstep").value = a.xstep ?? "";
  input("ystep").value = a.ystep ?? "";
}

/** Make way for a tool's own plot, once it has something to plot. Until then the figure stays as it is. */
export function makeWay(): void {
  const tool = measure.tool();
  if (now.kept || tool === null || !OWN_PLOT.has(tool) || !measure.view()) return;
  now.kept = asideNow();
  // the unit of `axisOf`: the shapes of bands are simple against energy
  if (tool === "gap" || (tool === "bands" && now.group === "photon")) now.unit = "eV";
  if (tool === "bands" && now.group === "infrared") now.unit = "cm-1";
  if (tool === "pattern") now.unit = "2theta";
  if (tool === "transfer") now.unit = "nm";
  if (AXIS_OF[tool]) [now.unit, input("xlog").checked] = [AXIS_OF[tool], isWide(AXIS_OF[tool])];
  now.range = undefined;
  input("log").checked = tool === "life" || (tool === "formula" && inGroup().some((t) => t.kind === "decay"));
  input("xlabel").value = input("ylabel").value = input("xstep").value = input("ystep").value = "";
}

/** Is this a way of drawing many spectra together, and not one by one? */
export const isStyle = (v: string): v is Style => STYLES.some(([s]) => s === v);

/** What stands on the figure, for what belongs only to that: a kind of traces, or the plot of a tool. */
export function plotNamed(): string {
  return measure.view() ? measure.tool()! : now.group === OHM && !impedances.inPlane() ? `${OHM} Hz` : now.group;
}

/** Size of the letters in the panel at hand. */
export const letterPt = () => {
  const f = Number(input("font").value) || 8;
  return now.panels[now.active]?.inset && now.active ? insetFont(f) : f;
};

/** All ways of the curve that a trace is part of, or only the trace itself. */
export const waysOf = (t: Trace): Trace[] => (t.loop === undefined ? [t] : now.traces.filter((o) => o.loop === t.loop));
