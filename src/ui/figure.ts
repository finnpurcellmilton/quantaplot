/** Draws the panel at hand. */

import { autoY, offLog, renderFigure, wrap, type FigureOptions, type FrameStyle, type LegendPlace, type Series } from "../core/figure";
import { asOffset, plain } from "../core/ink";
import { againstPotential, headedLabel, mixed, ramanLabel, saysWhat, scaledTitle, unitsApart, yLabel } from "../core/labels";
import { dashFor, DISTINCT, GREY, isGrey, LINES, ordered, placesFor, rampOf, slot, tidyKey, type RampName } from "../core/palette";
import { figureHeight, hostsOf, insetSize, letterOn, panelSize, placeOf } from "../core/panels";
import { type Plate, renderPlate } from "../core/plate";
import { trusted } from "../core/infrared";
import { seriesIn, type What } from "../core/series";
import { nucleusText } from "../core/nmr";
import { beyond, hasNmr, windowOf, without } from "../core/nmrsignals";
import { blankOutside, divide, forCurves, normaliser, stackStep, toUnit, type Normalise, type Points } from "../core/process";
import { darkness } from "../core/dark";
import { bandNotes, ENDS, firstBand, type FirstBand } from "../core/firstband";
import { radiationOf } from "../core/powder";
import { commonTitle, unitsAcross } from "../core/series";
import { isPercent } from "../core/tauc";
import { curveName } from "../core/sweeps";
import { convertX, groupOf, isAngle, isFalling, isHeat, isNmr, isPhoton, isWide, X_LABEL } from "../core/units";
import { isSurvey } from "../core/photo";
import { isSizing, partWith } from "../core/sizing";
import { isSorption } from "../core/adsorption";
import { AMPERES, voltsLabel } from "../core/currents";
import { timeUnit } from "../core/lifetime";
import { sayNew } from "./aloud";
import { el } from "./dom";
import type { View } from "./panel";
import type { Trace } from "../core/trace";
import { isMeasured } from "../readers/named";
import { tells, type Shown } from "../core/writeup";
import { keysHere } from "./mac";
import { $, BARS, beside, IMAGE, inGroup, input, lower, now, on, paper, select, several, shown, TAB_CONTROLS, tidyNumber, val, VOLTS, type Paper } from "./now";
import { forFingers, pageNow } from "./pages";
import { asNew, controlsNow, drawWhole, each, insetNow, layout, letterAt, otherPanels, setControls, wholeFigure } from "./panels";
import { hasParts, leave } from "./pointer";
import { acrossLog, ampsOf, anything, asideNow, clash, clearOf, currentTitle, drawnAs, exoNow, filled, gapNow, goneNow, heats, heightOf, letterPt, marksOf, ownView, putAside, rightOf, setHeight, showAs, stacked, thermal, thermalTitle, unsigned, waveNow, waysOf } from "./scale";
import { createDrawing } from "./soon";
import { thinLine } from "./styling";
import { drafts, insets, jump, measure, micrographs, notes, past, structures, writeup } from "./tools";

/** Draw nothing but the figure again, while something on it moves. */
export function quick(): void {
  if (now.whole || !now.board) return;
  const { series, options, plate } = build();
  if (plate) {
    const { body, geometry: g } = renderPlate(plate, options);
    $("figure").innerHTML = wrap(body, { ...options, background: false }, g.width, g.height, plate.title); // every piece of text in it is escaped by renderPlate
    now.board = g;
    return;
  }
  const r = renderFigure(series, options);
  now.geometry = now.board = r.geometry;
  $("figure").innerHTML = r.svg; // every piece of text in it is escaped by renderFigure
}

/** What the caption and the methods need to know about the panel at hand. */
export function told(i: number): Shown {
  const { options, own, plate, series } = build();
  const list = own ? own.from : shown();
  const rights = own ? [] : shown().filter(rightOf);
  const bands = bandsNow();
  // readings without light matter for the scale of whatever goes by its highest value, and otherwise only where they are cut off
  const high = own ? [] : shown().filter((_, k) => series[k].counts && !bands[k] && now.normalise !== "none" && now.normalise !== "at");
  const dark = own ? [] : high.length ? high : running(series);
  const words = now.group === IMAGE ? micrographs.caption(plate) : own?.caption;
  const answers = now.group === IMAGE ? micrographs.answers() : measure.onFigure().map((m) => m.report);
  return {
    letter: letterAt(i),
    inset: several() && i > 0 && now.panels[i].inset !== undefined,
    part: own || now.group === IMAGE ? undefined : now.range,
    right: rights.length ? rights : undefined,
    gone: goneNow(),
    shaded: notes.unnamed("part"),
    boxes: notes.unnamed("box"),
    circles: notes.unnamed("ring"),
    // on a plot they often stand beside a text that says it
    arrows: plate ? notes.unnamed("arrow") : 0,
    ...(plate && { plate: { crop: plate.crop, part: plate.part } }),
    traces: list,
    unit: now.unit,
    normalise: own ? "none" : now.normalise,
    at: val("at") === "" ? undefined : Number(val("at")),
    dark: dark.length ? darkness(dark) : undefined,
    ...(!own && now.normalise === "band" && { bands }),
    rescaled: !own && on("jacobian") && list.some((t) => t.kind === "emission" && t.xUnit !== now.unit),
    strip: options.strip,
    labelled: !own && options.labels!.length > 0,
    structures: plate ? [] : structures.names(),
    own: words,
    doubts: words && tells(words, answers.flatMap((r) => r.results.map((v) => v.value))) ? answers.flatMap((r) => r.cautions) : undefined,
    together: own?.map !== undefined || own?.scene !== undefined,
    xrays: !own && now.group === "keV",
    powder: now.group === "xrd" ? { references: own ? [] : measure.chosen(), wavelength: waveNow() } : undefined,
    infrared: !own && now.group === "infrared",
    converted: own ? undefined : (["absorption", "transmittance"] as const).find((k) => list.some((t) => t.kind !== k && drawnAs(t).kind === k)),
    thermal: !own && thermal() ? { ...(heats().length && { exo: exoNow() }), labels: measure.labelling(list) } : undefined,
    particles: !own && list.some((t) => isSizing(t.kind)) ? { labels: measure.labelling(list) } : undefined,
    gas: !own && list.some((t) => isSorption(t.kind)) ? { hollow: list.some((t) => t.down) && series.some((s) => s.marks) } : undefined,
    flat: !own && (now.group === "infrared" || now.group === "xrd") && on("flat"),
    nmr: !own && isNmr(now.group) ? { ...measure.nmrMarked(), ...(Number(val("tall")) > 1 && { cut: true }) } : undefined,
    stacked: stacked(),
    barred: own ? [] : [...new Set(series.flatMap((s) => (s.marks && s.spread?.some((e) => e > 0) && s.shows) || []))],
  };
}

/** The name of a trace, or of the curve that it is one way of. */
export const nameOfCurve = (t: Trace): string => (t.loop === undefined ? t.name : curveName(t.name));
/** Does a name have one colour in the whole figure? In work from before 0.35 each trace has one of its own. */
export const byName = (): boolean => input("by-name").checked;

/** Gives a colour to each trace on this panel that has none yet. The spectra of a scan have a ramp of their own. */
export function giveSlots(): void {
  const lacking = (t: Trace) => t.slot === undefined && t.scan === undefined && !isGrey(t);
  const groups = new Set(now.traces.filter((t) => t.visible && lacking(t)).map(groupOf));
  if (!groups.size) return;
  const curves = now.traces.filter((t) => (t.slot !== undefined || lacking(t)) && waysOf(t)[0] === t);
  for (const group of groups) {
    const all = curves.map((t) => ({ name: nameOfCurve(t), group: groupOf(t), kind: t.kind, slot: waysOf(t).find((o) => o.slot !== undefined)?.slot, ways: waysOf(t) }));
    const here = all.filter((q) => q.group === group && q.ways.some((o) => o.visible));
    placesFor(here, all.filter((q) => !here.includes(q)), byName()).forEach((slot, i) => here[i].ways.forEach((o) => (o.slot = slot)));
  }
}
/** All colours are given out again, in every panel. */
export function giveAgain(): void {
  for (const t of now.traces) t.slot = undefined;
  each(giveSlots);
}
/** A curve that got the name of others takes their colour, unless it has to differ from them. Says whether it did. */
export function renamed(t: Trace): boolean {
  const [ways, was] = [waysOf(t), t.slot];
  const alike = now.traces.filter((o) => !ways.includes(o) && o.slot !== undefined && nameOfCurve(o).trim() === nameOfCurve(t).trim());
  if (!byName() || was === undefined || !alike.length || alike.some((o) => o.slot === was)) return false;
  for (const o of ways) o.slot = undefined;
  each(giveSlots);
  if (alike.some((o) => o.slot === t.slot)) return true;
  for (const o of ways) o.slot = was;
  return false;
}

/** The cycles of a voltammogram that is alone on the figure, which are told apart then. */
function cyclesNow(): number[] | null {
  const list = shown();
  if (now.group !== VOLTS || !list.length || list[0].loop === undefined || list.some((t) => t.loop !== list[0].loop)) return null;
  const all = [...new Set(list.flatMap((t) => t.cycle ?? []))];
  return all.length > 1 ? all : null;
}
/** More cycles than this go from light to dark, and only the first and the last are in the key. */
const MANY = 6;

/** What a ramp of colours counts: each curve, or each name with its place in the palette. */
const stepOf = (t: Trace) => (byName() ? `${t.slot} ${nameOfCurve(t).trim()}` : (t.loop ?? t));
/**
 * The steps on this panel with their names, and those on each panel in the same colours that has one in common with it:
 * one ramp runs over all of them. `Unticked` also counts what is ticked in no panel, in the tab that it belongs to.
 */
function together(unticked: boolean): Map<unknown, string>[] {
  const others = otherPanels();
  const ticked = new Set([...now.traces.filter((t) => t.visible).map((t) => t.id), ...others.flatMap((p) => [...p.visible])]);
  const steps = (group: string, on: (t: Trace) => boolean) =>
    new Map(now.traces.filter((t) => groupOf(t) === group && t.slot !== undefined && t.scan === undefined && (on(t) || (unticked && !ticked.has(t.id)))).map((t) => [stepOf(t), nameOfCurve(t)] as const));
  const mine = [steps(now.group, (t) => t.visible)];
  let left = byName() ? others.filter((p) => p.colors === val("colors")).map((p) => steps(p.group, (t) => p.visible.has(t.id))) : [];
  // those that a panel brings in can be what the next one has in common
  for (let k = 0; k < mine.length; k++) {
    const joins = left.filter((o) => [...o.keys()].some((s) => mine[k].has(s)));
    mine.push(...joins);
    left = left.filter((o) => !joins.includes(o));
  }
  return mine;
}

interface Ramp {
  name: RampName;
  /** The place of each step, out of `n`. */
  at: Map<unknown, number>;
  n: number;
  /** What the names say, if that is why the page took a ramp by itself. */
  what?: What;
}
/** The ramp that this panel is drawn in, or null where every trace has a colour of its own. */
export function rampNow(): Ramp | null {
  const colors = val("colors");
  if (colors === "distinct") return null;
  if (colors !== "auto") {
    const mine = byName() ? new Set(together(false).flatMap((m) => [...m.keys()])) : null;
    const steps = mine ? [...new Set(now.traces.map(stepOf))].filter((s) => mine.has(s)) : [...new Set(shown().map(stepOf))];
    return { name: rampOf(colors), at: new Map(steps.map((s, i) => [s, i])), n: steps.length };
  }
  // with those that aren't ticked, so that no colour changes when one of a series is hidden
  for (const lists of [together(true), together(false)]) {
    const found = seriesIn(lists.map((m) => [...m.values()]));
    if (found) return { name: "heat", at: new Map(lists.flatMap((m) => [...m].map(([s, name]) => [s, found.names.indexOf(name)] as const))), n: found.names.length, what: found.what };
  }
  return null;
}

/** How a trace is drawn while the user leaves it to the page. */
function usualLook(t: Trace, ramp: Ramp | null): { color: string; dash: string } {
  const step = (i: number, n: number, name = ramp?.name) => ({ color: ordered(i, n, name), dash: "" });
  const cycles = shown().includes(t) ? cyclesNow() : null;
  if (cycles) return !ramp && cycles.length <= MANY ? slot(cycles.indexOf(t.cycle!)) : step(cycles.indexOf(t.cycle!), cycles.length);
  if (t.scan !== undefined) {
    const mates = now.traces.filter((o) => o.scan === t.scan);
    return step(mates.indexOf(t), mates.length, rampOf(val("colors")));
  }
  if (t.slot === undefined) return { color: GREY, dash: "" };
  const place = ramp?.at.get(stepOf(t));
  if (place !== undefined) return step(place, ramp!.n);
  return { ...slot(t.slot), dash: dashFor(t.slot, t.slot < DISTINCT.length ? [] : shown().map((o) => (o.color ? undefined : o.slot))) };
}
/** `Ramp` is worked out once where many traces are drawn. */
export function look(t: Trace, ramp = rampNow()): Pick<Series, "color" | "dash" | "width"> {
  const usual = usualLook(t, ramp);
  // a colour that was chosen by hand needs no dashes to be another one
  const dash = t.color && !input("old-colors").checked ? "" : usual.dash;
  return { color: t.color ?? usual.color, dash: t.style?.line ? LINES[t.style.line] : dash, width: t.style?.width ?? thinLine() };
}

/** Turn to another kind of traces. Each has its own axes, which are as they were left when somebody comes `back`. */
export function setGroup(g: string, back = false): void {
  measure.close();
  if (g !== now.group) {
    const { [g]: was, [now.group]: _, ...rest } = now.parked;
    now.parked = inGroup().length ? { ...rest, [now.group]: { ...asideNow(), normalise: now.normalise, normaliseChosen: now.normaliseChosen, controls: controlsNow(TAB_CONTROLS), rlabel: input("rlabel").value, above: select("above").value, ...(now.gap && { gap: now.gap }) } } : rest;
    now.group = g;
    [now.gap, now.halfGap] = [back ? was?.gap : undefined, ["", ""]];
    input("rlabel").value = was?.rlabel ?? "";
    select("above").value = was?.above ?? "";
    if (was) {
      putAside(was);
      if (was.controls) {
        setControls(was.controls);
        now.normaliseChosen = was.normaliseChosen === true;
        now.normalise = [...select("norm").options].some((o) => o.value === was.normalise) ? (was.normalise as Normalise) : "none";
      }
      // what was opened since could lie outside of the part that was in view
      if (!back) now.range = undefined;
      return;
    }
    for (const id of ["xlabel", "ylabel", "xstep", "ystep"]) input(id).value = "";
    asNew(TAB_CONTROLS);
    // NMR spectra on top of one another can't be read
    input("stack").checked = isNmr(g) && shown().length > 1;
    [now.normalise, now.normaliseChosen] = ["none", false];
  }
  now.range = undefined;
  const first = inGroup()[0];
  now.unit = g === IMAGE ? "other" : g === "photon" ? (first?.xUnit === "cm-1" ? "cm-1" : "nm") : (first?.xUnit ?? "nm");
  if (g === "ns") now.unit = timeUnit(Math.max(0, ...inGroup().map((t) => convertX(t.x[t.x.length - 1], t.xUnit, "ns")))).unit;
  input("log").checked = g === "ns";
  input("xlog").checked = isWide(now.unit);
}

/** The headings of the columns that these readings came from, where they say what was measured. */
const headsOf = (list: Trace[]): string[] => list.map((t) => t.yTitle?.trim() ?? "").map((h) => (saysWhat(h, now.unit !== "other", isMeasured) ? h : ""));

/** Those of them that run out of the figure, because nobody has set the axis. */
const running = (series: Series[]): Trace[] => shown().filter((t, i) => series[i].counts && !heightOf(rightOf(t) ? "right" : "left"));

/** The first bands of the absorption spectra, where these are what each of them is scaled to. */
const bandsNow = (): (FirstBand | undefined)[] => (now.normalise === "band" ? shown().map(firstBand) : []);

const WHAT: Record<What, string> = { concentration: "concentrations", time: "times", ph: "pH values", temperature: "temperatures", other: "numbers" };

/** What every trace says, if they agree. */
export const shared = (all: (string | undefined)[]): string => (all.length && all.every((s) => s === all[0]) ? (all[0] ?? "") : "");

/** What is drawn of some readings: their errors as bars, and their names for reading them off. */
const readings = ({ x, y, errors, called }: Points, { given }: Pick<Trace, "given">): Pick<Series, "x" | "y" | "spread" | "shows" | "names"> => ({
  x, y, ...(errors && { spread: errors, shows: given ?? "given" }), ...(called && { names: called }),
});

/** The plot of the panel at hand. A micrograph needs `dpi` when its pixels have to be in the drawing. */
export function build(dpi?: number): { series: Series[]; options: FigureOptions; failed: string[]; own: View | null; plate: Plate | null } {
  const own = ownView();
  const list = own ? [] : shown().map(drawnAs);
  const scaled = on("jacobian");
  const kinds = list.map((t) => t.kind);
  const percent = list.some((t) => (t.kind === "transmittance" || t.kind === "reflectance") && isPercent(t));
  const wave = waveNow();
  const points = list.map((t) => toUnit(t, now.unit, scaled, wave));
  const rights = own ? [] : shown().map(rightOf);
  const amps = now.group === VOLTS && !own ? [false, true].map((side) => ampsOf(shown().filter((_, i) => rights[i] === side))) : [];
  const cycles = own ? null : cyclesNow();
  const two = own ? own.right !== undefined : rights.includes(true);
  const left = <T>(all: T[]) => all.filter((_, i) => !rights[i]);
  const gone = goneNow();
  const shifts = !own && isNmr(now.group);
  // an NMR spectrum is a few peaks and a long empty axis, and the solvent is often taller than all of the sample
  const own1D = shifts ? shown().filter(hasNmr) : [];
  const window = !now.range && own1D.length ? own1D.map(windowOf).reduce(([a, b], [c, d]) => [Math.min(a, c), Math.max(b, d)]) : !now.range && !own && now.unit === "mV" ? partWith(points) : undefined;
  const real = shifts ? points.map((p, i) => (hasNmr(list[i]) ? { x: p.x, y: without(list[i] as Trace & { nmr: NonNullable<Trace["nmr"]> }) } : p)) : points;
  /** What is left out doesn't count when a trace is scaled to its highest value. */
  const seen = gone ? real.map((p) => ({ x: p.x, y: p.y.map((v, i) => (p.x[i] > gone[0] && p.x[i] < gone[1] ? NaN : v)) })) : real;
  const clear = own ? [] : shown().map(clearOf);
  const at = val("at") === "" ? undefined : Number(val("at"));
  const bands = own ? [] : bandsNow();
  /** Somebody who zoomed in on the rise behind a band wants to see all of it. */
  const inSight = (b: FirstBand) => {
    const x = convertX(b.at, "nm", now.unit);
    return !(now.range && (x < now.range[0] || x > now.range[1])) && !(gone && x > gone[0] && x < gone[1]);
  };
  const failed: string[] = [];
  /** The values worth showing of each infrared trace, scaled as the trace is. */
  const within: [number, number][] = [];
  /** Both ways of an isotherm have points of one shape. */
  const solids = list.some((t) => isSorption(t.kind)) ? [...new Set(list.map((t) => t.loop ?? t.id))] : [];
  const view = now.range && now.group === "infrared" ? now.range.map((v) => convertX(v, now.unit, "cm-1")).sort((a, b) => a - b) : [];
  const ramp = rampNow();
  const alone = own ? [] : list.map((t, i) => bands[i]?.height ?? normaliser(clear[i] && now.normalise !== "at" ? blankOutside(seen[i], clear[i]) : seen[i], t.kind, now.normalise, now.range, at));
  const divisors = now.normalise === "max" ? forCurves(alone, list.map((t) => t.loop)) : alone;
  const series = own?.series ?? list.map((t, i): Series => {
    const by = divisors[i];
    if (by === null) failed.push(t.name);
    // a file that runs to 1 beside one that runs to 100
    const up = percent && now.normalise === "none" && (t.kind === "transmittance" || t.kind === "reflectance") && !isPercent(t) ? 0.01 : (AMPERES[amps[rights[i] ? 1 : 0] ?? ""] ?? 1);
    if (unsigned()) points[i] = { ...points[i], y: points[i].y.map(Math.abs) };
    if (shifts) {
      const [a, b] = now.range ?? window ?? [-Infinity, Infinity];
      let [lo, hi] = [0, 0];
      for (let k = 0; k < seen[i].x.length; k++) if (seen[i].x[k] >= a && seen[i].x[k] <= b) [lo, hi] = [Math.min(lo, seen[i].y[k] || 0), Math.max(hi, seen[i].y[k] || 0)];
      within.push([lo, hi || 1].map((v) => v / (by ?? 1) / (Number(val("tall")) || 1)) as [number, number]);
    }
    if (now.group === "infrared") within.push(trusted(t, view[0], view[1]).map((v) => v / ((by ?? 1) * up)) as [number, number]);
    // the first and the last spectrum of a scan say enough about those between them
    const mates = t.scan === undefined ? [] : list.filter((o) => o.scan === t.scan);
    const between = mates.length > 4 && t !== mates[0] && t !== mates[mates.length - 1];
    // a curve that runs back has one name in the key
    const ways = t.loop === undefined ? [t] : list.filter((o) => o.loop === t.loop);
    const { shape, hollow, shade, marks } = t.style ?? {};
    const first = cycles ? list.find((o) => o.cycle === t.cycle) : ways[0];
    const middle = cycles !== null && cycles.length > MANY && t.cycle !== cycles[0] && t.cycle !== cycles[cycles.length - 1];
    return { label: cycles ? `Cycle ${t.cycle}` : t.loop !== undefined ? curveName(ways[0].name) : t.name, ...look(shown()[i], ramp), ...readings(divide(points[i], (by ?? 1) * up), t), marks: marks ? (marks === "line" ? undefined : marks) : marksOf(t), ...((between || middle || t !== first) && { unnamed: true }), ...(rights[i] && { right: true }), ...(clear[i] && { counts: clear[i] }), ...(bands[i] && !stacked() && inSight(bands[i]!) && { upTo: ENDS }), shape: shape ?? (isSorption(t.kind) ? solids.indexOf(t.loop ?? t.id) : undefined), hollow: isSorption(t.kind) && t.down ? !hollow : hollow, shade, ...(t.loop !== undefined && { way: { of: t.loop, down: t.down, cycle: t.cycle } }) };
  });
  const apart = stacked();
  if (apart) {
    // lines of NMR spectra are so narrow that those of two spectra would cross, so each gets a height of its own
    const need = shifts ? 1.12 * Math.max(...within.map(([, hi]) => hi)) : stackStep(series.map((s) => (s.counts ? blankOutside(s, s.counts) : s)), now.range, within.length ? within : undefined);
    const step = (need * Math.max(0, Number(val("spacing")) || 0)) / 100;
    // the areas of a spectrum are written under it, which takes space from the one below
    const under = new Set(shifts ? measure.spans(list.map((_, i) => ({ trace: shown()[i], points: series[i] }))).map((s) => s.of) : []);
    under.delete(series.length - 1);
    const share = Math.min(0.5, (under.size * 3.6 * letterPt()) / Math.max(1, (panelSize(layout(), now.wideNow).heightCm * 72) / 2.54 - 4 * letterPt()));
    const more = under.size ? ((series.length * step * share) / (1 - share)) / under.size : 0;
    let shift = 0;
    for (let i = series.length - 1; i >= 0; i--) {
      if (under.has(i)) shift += more;
      series[i].shift = shift;
      shift += step;
    }
    series.forEach((s, i) => {
      s.y = s.y.map((v) => v + s.shift!);
      if (shifts && i) s.lid = s.shift! + 1.02 * within[i][1];
      if (within[i]) within[i] = [within[i][0] + s.shift!, within[i][1] + s.shift!];
    });
  }
  const legend = val("legend") as LegendPlace;
  // names that stand on the traces are needed on each of them
  if (!own && !(apart && !two && (legend === "along" || (legend === "auto" && shifts)))) tidyKey(series, byName());
  const yData = left(within).reduce<[number, number]>(([a, b], [lo, hi]) => [Math.min(a, lo), Math.max(b, hi)], [Infinity, -Infinity]);
  /** The title of a vertical axis that these traces share. */
  const wordsOf = (mine: Trace[]) => {
    if (now.group === VOLTS && mine.length) return currentTitle(mine);
    const said = thermal() && thermalTitle(mine);
    if (said) return said;
    const kinds = mine.map((t) => t.kind);
    const to100 = mine.some((t) => (t.kind === "transmittance" || t.kind === "reflectance") && isPercent(t));
    if (now.normalise === "none" && mine.some(scaledTitle)) return shared(mine.map(scaledTitle)) || "Signal (mixed units)";
    const unknown = kinds.length > 0 && kinds.every((k) => k === "other");
    if (now.group === "raman" && !mixed(kinds) && kinds.every((k) => k === "emission" || k === "other")) return ramanLabel(now.normalise);
    const headed = unknown && headedLabel(headsOf(mine), now.normalise);
    if (headed) return headed;
    if (unknown && now.normalise === "none" && !apart && mine.every((t) => againstPotential(t.xTitle))) return "Current";
    // a table can hold anything, and what is measured against a wavelength is an intensity
    return (unknown && now.unit === "other" && headedLabel(["Value"], now.normalise)) || yLabel(kinds, now.normalise, to100 && !apart, mine.map((t) => t.yUnit));
  };
  const titleOf = (mine: Trace[]) => (apart ? asOffset(wordsOf(mine)) : wordsOf(mine));
  const light = left(kinds).length > 0 && left(kinds).every((k) => k === "transmittance" || k === "reflectance");
  const references = own ? own.references : isAngle(now.unit) ? measure.references(now.unit, wave) : undefined;
  const l = layout();
  const host = hostsOf(now.panels)[now.active] ?? -1;
  const size = host < 0 ? panelSize(l, now.wideNow) : insetSize(insetNow()!, panelSize(l, now.panels[host].wide).widthCm, l.ratio);
  const around = own ? !own.ownUnit && !own.map && !own.scene : true;
  const above = val("above");
  const step = (id: string) => (Number(val(id)) > 0 ? Number(val(id)) * (own?.per ?? 1) : undefined);
  // rows of lines under a pattern would otherwise take their height from the plot
  if (!several() && select("ratio").value === "auto") size.heightCm += ((references?.length ?? 0) * 2 * (Number(input("font").value) || 8) * 2.54) / 72;
  const options: FigureOptions = {
    ...size,
    letter: beside() > 1 && host < 0 ? letterOn(placeOf(now.panels, now.active), l.letters) : undefined,
    fontPt: letterPt(),
    linePt: Number(input("line").value) || 1,
    largePoints: input("old-colors").checked,
    xLabel: val("xlabel") || own?.xLabel || (shifts && `${nucleusText(now.group.slice(4))} chemical shift (ppm)`) || (!own && now.unit === "other" && (shared(list.map((t) => t.xTitle)) || commonTitle(list.map((t) => t.xTitle ?? "")))) || (!own && now.unit === "V" && voltsLabel(list)) || X_LABEL[now.unit],
    yLabel: val("ylabel") || own?.yLabel || (shifts ? "" : titleOf(left(list))),
    typed: { x: !!val("xlabel"), y: !!val("ylabel"), right: !!val("rlabel") },
    ...(two && { right: { label: val("rlabel") || own?.right || titleOf(list.filter((_, i) => rights[i])), range: heightOf("right"), log: own?.rightLog, tint: on("tint") } }),
    equal: own?.equal,
    per: own?.per,
    ...(around && ABOVE[above] && offersAbove().includes(above) && { above: { unit: above as "nm", label: ABOVE[above], wavelength: wave } }),
    gap: gone,
    xStep: step("xstep"),
    yStep: step("ystep"),
    frame: (select("frame").value === "auto" ? (shifts ? "line" : "box") : select("frame").value) as FrameStyle,
    grid: input("grid").checked,
    notes: notes.drawn(),
    xUnit: own?.unit ?? now.unit,
    names: own?.names,
    xRange: own?.names || own?.unit ? own.view : (now.range ?? own?.view ?? window),
    // infrared and other wavenumber spectra run from high to low by convention, and so do chemical shifts and binding energies
    xReverse: !own?.unit && isFalling(now.unit),
    ...(shifts && { spans: measure.spans(list.map((_, i) => ({ trace: shown()[i], points: series[i] }))) }),
    xLog: own?.unit ? own.xLog === true : (!own || own.xLog === true) && acrossLog(),
    yLog: own?.yLog ?? on("log"),
    yFit: apart || (now.group === "infrared" && light) || own?.high || (!own && now.unit === "h") || (!own && now.unit === "BE" && !shown().some(isSurvey)) || (thermal() && left(kinds).every((k) => k === "dsc" || k === "temp")),
    yZero: !own && now.unit !== "other",
    yData: yData[0] < yData[1] ? yData : undefined,
    yLimits: light && now.group === "infrared" && now.normalise === "none" ? [0, yData[1] > (percent ? 115 : 1.15) ? Infinity : percent ? 100 : 1] : undefined,
    yBare: apart || shifts,
    legend,
    map: own?.map,
    scene: own?.scene,
    plane: own?.plane,
    title: own?.title,
    yRange: own?.yRange ?? heightOf("left") ?? own?.yView,
    strip: on("strip") && !own?.ownUnit && !own?.map && !own?.scene && isPhoton(now.unit) && now.group !== "infrared",
    background: true,
    residuals: own?.residuals,
    references,
    drawings: structures.drawings(),
    ...(!own && (now.unit === "min" || now.unit === "V" || isHeat(now.unit)) && { unders: measure.unders(list.map((_, i) => ({ trace: shown()[i], points: series[i] }))) }),
    labels: own ? own.labels : measure.labels(list.map((t, i) => ({ trace: shown()[i], as: t.kind, points: series[i] })), now.unit, scaled, wave),
  };
  return { series, options, failed, own, plate: now.group === IMAGE && !own ? micrographs.plate(options, dpi) : null };
}

/** Titles of a second scale along the top, and which ones the axis at hand can have. */
const ABOVE: Record<string, string> = { eV: "Photon energy (eV)", nm: "Wavelength (nm)", um: "Wavelength (\u03bcm)", "cm-1": "Wavenumber (cm^{-1})", d: "d (\u00c5)" };
export const offersAbove = (): string[] => (isAngle(now.unit) ? ["d"] : isPhoton(now.unit) ? (now.group === "infrared" ? ["um", "eV", "cm-1"] : ["eV", "nm", "cm-1"]).filter((u) => u !== now.unit && !(u === "um" && now.unit === "nm")) : []);

/** The figure as it is saved: the panel on screen, or all of them. */
export function figureNow(dpi: number, all = now.whole): Paper {
  finishDrawing();
  if (all) return wholeFigure(dpi);
  const { series, options, plate } = build(dpi);
  const { widthCm, heightCm } = options;
  if (!plate) return { svg: renderFigure(series, options).svg, widthCm, heightCm };
  const { body, geometry: g } = renderPlate(plate, options);
  return { svg: wrap(body, options, g.width, g.height, plate.title), widthCm, heightCm };
}
function suit(): void {
  now.suited = 0.76;
  const hosts = hostsOf(now.panels);
  const l = layout();
  const lettered = beside() > 1 && l.letters !== "none";
  // the letter stands above the picture, which leaves the picture a little less than its panel
  const [f, w] = [l.fontPt, (panelSize({ ...l, ratio: 1 }).widthCm * 72) / 2.54];
  const shapes = each((i) => ({ alone: !(hosts[i] >= 0), key: now.group === IMAGE ? micrographs.beside(w, f, lettered) : [0, 0], shape: now.group === IMAGE ? micrographs.shape() : (ownView()?.shape ?? null), wide: several() && now.panels[i].wide })).filter((s) => s.alone);
  const narrow = shapes.some((s) => !s.wide) ? shapes.filter((s) => !s.wide) : shapes;
  // a plot can take the shape of the pictures beside it, but not the other way round
  const wanted = narrow.flatMap((s) => (s.shape ? [{ shape: s.shape, key: s.key }] : []));
  if (!wanted.length) return;
  const limits = wanted.length < narrow.length ? [0.55, 1.05] : [0.3, 1.6];
  const mean = (v: (s: (typeof wanted)[number]) => number) => wanted.reduce((sum, s) => sum + v(s), 0) / wanted.length;
  const shape = Math.min(Math.max(mean((s) => s.shape), limits[0]), limits[1]);
  // and so does a colour bar beside it
  const [room, pad] = [mean((s) => s.key[0]), mean((s) => s.key[1])];
  now.suited = lettered ? (shape * (w - 0.8 * f - room) + 2.3 * f) / w : (shape * (w - room) + pad) / w;
}

/** Say how large the figure is on paper, when that is more than a journal prints, and when its plots are too low to be read. */
function tellSize(heightCm: number): void {
  const size = select("size").value;
  const nature = ["8.9", "18.3"].includes(size);
  // a slide has no page to fit on
  const tall = size !== "24" && heightCm > (nature ? 17.05 : 23.35);
  const l = layout();
  // numbers, titles and the letter of a panel take five and a half letters of the height, and a plot needs two
  const low = ((several() ? panelSize(l).heightCm : heightCm) * 72) / 2.54 < 7.5 * l.fontPt;
  const less = `too low for letters of ${l.fontPt} pt. Choose`;
  $("print-size").textContent = `${Number(size)} \u00d7 ${heightCm.toFixed(1)} cm in print`;
  $("dimensions").className = tall || low ? "warn" : "small";
  $("dimensions").textContent = `The ${several() ? "whole " : ""}figure is ${Number(size)} \u00d7 ${heightCm.toFixed(1)} cm.${tall ? (nature ? " Nature prints no more than 17 cm in height." : " Most journals print no more than 23 cm in height, with the caption.") : ""}${low ? (several() ? ` Its panels are ${less} fewer columns, a wider figure or smaller letters.` : ` That is ${less} a larger figure or smaller letters.`) : ""}`;
}

const drawing = createDrawing(paint);
export function draw(): void {
  past.note();
  drafts.note();
  drawing.now();
}
/** For a box while something is typed into it. Undo and drafts hear of each letter from the page itself. */
export function drawSoon(): void {
  drawing.soon();
}
/** Draw what still waits, before the figure or its caption is read, or something else is done than typing. */
export function finishDrawing(): void {
  drawing.finish();
}
for (const type of ["change", "beforeprint"]) addEventListener(type, finishDrawing);

function paint(): void {
  const any = anything() && (filled() || several());
  // on a phone the start page is long, and whoever chose an example far down it would find the figure above the window
  if (any && !$("empty").hidden) scrollTo(0, 0);
  $("empty").hidden = any;
  $("paper").hidden = !any;
  $("settings").hidden = !any;
  jump.shown(any && pageNow() === "figure");
  $("writeup").hidden = !any;
  $("clear").hidden = !anything() && !structures.count();
  $("add-bars").hidden = !any || now.whole;
  $("structures").hidden = !any && !structures.count();
  $("notes").hidden = !any || now.whole;
  drafts.render();
  if (!any) {
    notes.overlay((now.board = null));
    return structures.overlay(null);
  }
  measure.colours();
  if (select("ratio").value === "auto") suit();
  if (several()) tellSize(figureHeight(now.panels, layout()));
  if (now.whole) return drawWhole();
  insets.overlay(null);

  const { series, options, failed, own, plate } = build();
  if (!several()) tellSize(options.heightCm);
  document.querySelector("main")!.classList.toggle("plate", plate !== null);
  paper.parentElement!.style.setProperty("--wide", String(options.widthCm / options.heightCm));
  if (plate) return drawPlate(plate, options);
  micrographs.paint(options, null);
  $("hint").hidden = !series.length && !own;
  const r = renderFigure(series, options);
  now.geometry = r.geometry;
  now.drawn = series;
  now.under = options.references ?? [];
  $("figure").innerHTML = r.svg; // every piece of text in it is escaped by renderFigure
  structures.overlay(now.geometry);
  notes.overlay((now.board = now.geometry.solid ? null : now.geometry));
  $("notes").hidden = now.geometry.solid === true;
  // there is nothing to read under the pointer in three dimensions
  if (now.geometry.solid) leave();

  const beside = !now.range && !own && isNmr(now.group) && options.xRange ? beyond(shown().filter(hasNmr), options.xRange) : "";
  const added = [...(now.geometry.solid || !notes.count() ? [] : ["a note"]), ...(structures.count() ? ["a structure"] : [])];
  const mouse = own?.hint ?? `${now.panels[now.active]?.inset && now.active ? "This is the inset. Choose what it shows, for example by dragging across a part, then press \u201cWhole figure\u201d. " : ""}${beside}${measure.dragFits() && measure.dragDoes() ? `Dragging on the figure ${lower(measure.dragDoes())}.` : "Drag to zoom, or hold Shift for a box."} Double-click to see everything.${added.length ? ` Drag ${added.join(" or ")} to move it.` : ""}`;
  tellHow(mouse, KEYS[r.geometry.solid ? "solid" : own?.read ? "map" : hasParts() ? "plot" : "whole"]);
  const fit = $("fit");
  fit.hidden = !own?.range;
  if (own?.range) {
    // in percent, so that it stays put when the window is resized
    const g = r.geometry;
    const [a, b] = own.range.map((v) => Math.min(Math.max(g.px(v), g.left), g.right)).sort((p, q) => p - q);
    Object.assign(fit.style, { left: `${(100 * a) / g.width}%`, width: `${(100 * (b - a)) / g.width}%`, top: `${(100 * g.top) / g.height}%`, height: `${(100 * (g.bottom - g.top)) / g.height}%` });
  }

  const note = $("note");
  const kinds = own ? [] : shown().filter((t) => !rightOf(t)).map((t) => drawnAs(t).kind);
  const apart = (right: boolean) => unitsApart(headsOf(shown().filter((t) => t.kind === "other" && rightOf(t) === right)));
  const different = !own && now.group !== "infrared" && (clash() || apart(false) || apart(true));
  const messages: string[] = [];
  if (!own && now.group === "infrared" && val("as") === "recorded" && showAs() !== "recorded") messages.push("Shown as absorbance, because these files weren't all saved in the same units.");
  const left = now.geometry?.omitted ?? [];
  const band = now.group === "keV" || now.group === "xrd" || isNmr(now.group) ? "peak" : "band";
  if (left.length) messages.push(`There was no space to name ${left.length === 1 ? (band === "peak" ? left[0] : `the band at ${left[0]}`) : `${left.length} of the weaker ${band}s`}. Make the figure wider, zoom in, or tick fewer ${now.group === "keV" ? "elements" : `${band}s`}.`);
  for (const { shared, cut, missing } of now.geometry?.names ?? []) {
    if (missing) messages.push(`There was no space for ${missing} of the ${series.filter((s) => !s.unnamed).length} names. Make the figure larger, or tick fewer traces.`);
    if (shared) messages.push(`All names begin with \u201c${plain(shared).trim()}\u201d. The figure leaves that out, because the names are too long for it.`);
    if (cut.length) messages.push(`${cut.length === 1 ? "One name is" : `${cut.length} names are`} too long for the figure, so ${cut.length === 1 ? "it is cut. Make the figure wider or the name" : "they are cut. Make the figure wider or the names"} shorter.`);
  }
  if (!own && now.group === "xrd" && now.unit === "2theta") {
    const wave = waveNow();
    const moved = shown().filter((t) => Math.abs(radiationOf(t).first / wave - 1) > 1e-4);
    if (moved.length) messages.push(`Made with other X-rays, so moved to the angles where the same planes would show with \u03bb = ${wave.toFixed(4)} \u00c5: ${moved.map((t) => t.name).join(", ")}.`);
  }
  if (!series.length && !own) messages.push(several() ? "Nothing is plotted in this panel yet. Tick traces in the list, or open more files." : "Every trace is hidden. Tick one in the list to plot it.");
  if (own?.warning) messages.push(own.warning);
  if (failed.length) messages.push(`Not normalised, because there is no positive signal to divide by there: ${failed.length > 8 ? `${failed.length} traces` : failed.join(", ")}.`);
  else if (different && now.normalise === "none") messages.push("These traces are in different units, so their heights can't be compared. Normalise them, or use two vertical axes.");
  else if (different && !now.normaliseChosen) messages.push(`Normalised, because these traces are in different units. ${now.normalise === "band" ? "Each absorption spectrum is 1 at its first band, and each emission spectrum at its highest point. " : ""}You can also use two vertical axes.`);
  if (!own && now.normalise === "band") messages.push(...bandNotes(shown(), bandsNow()));
  const across = own || now.unit !== "other" ? [] : unitsAcross(shown().map((t) => t.xTitle ?? "")).filter(Boolean);
  if (across.length > 1) messages.push(`Along the horizontal axis, these traces are in different units (${across.map(plain).join(", ")}), so they can\u2019t be compared. Use a panel for each unit, or change the unit in one of the tables.`);
  const ramp = own && now.group !== BARS ? null : rampNow();
  if (ramp?.what && shown().some((t) => !t.color && ramp.at.has(stepOf(t)))) messages.push(`Coloured from blue to red by the ${WHAT[ramp.what]} in the names. You can choose other colours under Settings.`);
  // every decay has channels without counts, and the curves of a tool are no readings
  const lost = offLog(series, { ...options, yLog: options.yLog && now.group !== "ns" && (!own || own.names !== undefined) });
  if (lost) messages.push(`${lost === 1 ? "One reading at zero or below isn\u2019t" : `${lost} readings at zero or below aren\u2019t`} on the figure, because a logarithmic axis has no zero.`);
  const dark = own ? [] : running(series);
  /** What runs out of the frame, the button that shows it, and what the axis is fitted to then. */
  const outside: [said: string, button: string, all: (s: Series) => Series | undefined][] = [];
  if (dark.length) outside.push([`Absorbances ${darkness(dark)} jump or are impossible, usually because no light came through there. They don\u2019t set the scale, so they run out of the figure.`, "Show all readings", (s) => s.counts && s]);
  const counted = (s: Series): Series => (s.counts ? { ...s, ...blankOutside(s, s.counts) } : s);
  const { xRange, gone, beyond: names = [] } = r.geometry;
  const rises = (s: Series) => s.upTo !== undefined && counted(s).y.some((v, i) => v > (s.right ? r.geometry.yRight! : r.geometry.yRange)[1] && s.x[i] >= xRange[0] && s.x[i] <= xRange[1] && !(gone && s.x[i] > gone[0] && s.x[i] < gone[1]));
  if (series.some((s) => rises(s) && !heightOf(s.right ? "right" : "left"))) outside.push([`Stronger absorption beyond the first band runs out of the figure${names.length ? `, with the name${names.length > 1 ? `s of ${names.length} bands` : ` of the band at ${names[0]}`}` : ""}.`, "Show all of it", (s) => (s.upTo === undefined ? undefined : counted(s))]);
  note.textContent = messages.join(" ");
  sayNew([...messages, ...outside.map(([said]) => said)].join(" "), "note");
  for (const [said, button, all] of outside) note.append(` ${said} `, el("button", { type: "button", className: "link", textContent: button, onclick: () => {
    for (const side of ["left", "right"] as const) {
      const mine = series.filter((s) => (s.right ? "right" : "left") === side);
      if (mine.some(all)) setHeight(side, autoY(mine.map((s) => all(s) ?? s), xRange, on("log")));
    }
    now.unsaved = true;
    draw();
  } }));
  note.hidden = !messages.length && !outside.length;

  const per = own?.per ?? 1;
  input("x0").placeholder = tidyNumber(r.geometry.xRange[0] / per);
  input("x1").placeholder = tidyNumber(r.geometry.xRange[1] / per);
  // an end that nobody typed stays an empty box, with the number in grey
  input("x0").value = now.range && now.range[0] !== now.untyped[0] ? tidyNumber(now.range[0] / per) : "";
  input("x1").value = now.range && now.range[1] !== now.untyped[1] ? tidyNumber(now.range[1] / per) : "";
  const [low, high] = [own?.yRange ? undefined : heightOf("left"), heightOf("right")];
  const { yRight } = r.geometry;
  const yRange = [...r.geometry.yRange].sort((a, b) => a - b);
  for (const [id, v, set] of [["y0", yRange[0], low?.[0]], ["y1", yRange[1], low?.[1]], ["r0", yRight?.[0], high?.[0]], ["r1", yRight?.[1], high?.[1]]] as const) {
    input(id).placeholder = v === undefined ? "" : inShortNumber(v / per, (id[0] === "y" ? yRange : yRight!).map((e) => e / per), r.geometry.logs?.[id[0] === "y" ? 0 : 1] ?? options.yLog);
    input(id).value = set === undefined ? "" : tidyNumber(set / per);
  }
  const cutOut = gapNow();
  ["g0", "g1"].forEach((id, i) => {
    if (cutOut || document.activeElement !== input(id)) input(id).value = cutOut ? tidyNumber(cutOut[i]) : now.halfGap[i];
  });
  input("rlabel").placeholder = options.right?.label ?? "";
  input("xlabel").placeholder = input("xlabel").value ? X_LABEL[now.unit] : options.xLabel;
  input("ylabel").placeholder = !own && isNmr(now.group) ? "none" : now.group === VOLTS && !own && input("ylabel").value ? currentTitle(shown().filter((t) => !rightOf(t))) : thermal() && !own && input("ylabel").value && thermalTitle(shown().filter((t) => !rightOf(t))) ? thermalTitle(shown().filter((t) => !rightOf(t)))! : input("ylabel").value ? yLabel(kinds, now.normalise, false, shown().map((t) => t.yUnit)) : options.yLabel;
  writeup.render();
}

/** A micrograph: its pixels are painted on a canvas, and the drawing over it has everything else. */
function drawPlate(plate: Plate, options: FigureOptions): void {
  const { body, geometry: g } = renderPlate(plate, options);
  [now.geometry, now.drawn] = [null, []];
  $("figure").innerHTML = wrap(body, { ...options, background: false }, g.width, g.height, plate.title); // every piece of text in it is escaped by renderPlate
  micrographs.paint(options, g);
  structures.overlay(null);
  notes.overlay((now.board = g));
  for (const id of ["cross", "band", "fit", "note"]) $(id).hidden = true;
  $("structures").hidden = true;
  $("hint").hidden = false;
  tellHow(micrographs.hint(), KEYS.picture);
  writeup.render();
}
/** What the keys do on a figure. */
const KEYS = {
  plot: "The arrow keys read values, with Shift in larger steps. Enter sets one end of a part, and Enter again the other end. 0 shows everything.",
  whole: "The arrow keys read values.",
  map: "The arrow keys read values, with Shift in larger steps. Enter does what a click does. 0 shows everything.",
  solid: "The arrow keys turn it, with Shift in larger steps. 0 shows it from the usual side.",
  picture: "Plus and minus zoom, the arrow keys move the picture, and 0 shows all of it. Measuring on it needs a pointer.",
};
const how = { mouse: "", keys: "" };
const hint = document.createTextNode("");
/** Says under the figure what can be done with it, and `more` after that. For a screen reader it is called after what it shows, as the title inside it isn't read out. */
export function tellHow(mouse: string, keys: string, ...more: Node[]): void {
  Object.assign(how, { mouse: keysHere(forFingers(mouse)), keys });
  paper.setAttribute("aria-label", `Figure: ${$("figure").querySelector("title")?.textContent ?? ""}`);
  paper.setAttribute("aria-description", keys);
  $("hint").replaceChildren(hint, ...more);
  showHow();
}
/** With the keys for whoever came to the figure with them. */
export function showHow(): void {
  // a button behind it stays where it is, as the figure loses the focus while that is being pressed
  hint.data = paper.matches(":focus-visible") ? how.keys : how.mouse;
}
/** An end of an axis, without digits that nobody can see on it. */
function inShortNumber(v: number, ends: readonly number[], log: boolean): string {
  const step = 10 ** (Math.floor(Math.log10(Math.abs(ends[1] - ends[0]))) - 2);
  return tidyNumber(log || !(step > 0) ? v : Math.round(v / step) * step);
}
